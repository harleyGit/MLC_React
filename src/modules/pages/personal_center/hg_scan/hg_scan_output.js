/** PDF 单卷上限；也用于在逐页编码时尽早退出，避免无界保留成品。 */
export const HG_SCAN_PDF_BYTES = 48 * 1024 * 1024;

/** 按页嵌入同次扫描编码的 JPEG。Blob 组合保留二进制，不用 Base64 或长图。 */
export function hgAssemblePDF(pages) {
  if (!pages.length) throw new Error("请选择导出的页面。");
  const parts = []; // 只包含 ASCII 结构或未经转码的 JPEG Blob。
  const offsets = [0]; // PDF 对象偏移单位为字节，首项保留给自由对象。
  let bytes = 0;
  const add = (part) => {
    parts.push(part);
    bytes += typeof part === "string" ? part.length : part.size;
    if (bytes > HG_SCAN_PDF_BYTES) throw new Error("PDF 超出单卷预算，请缩小体积或分段导出。");
  };
  const object = (id, ...contents) => {
    offsets[id] = bytes;
    add(`${id} 0 obj\n`);
    contents.forEach(add);
    add("\nendobj\n");
  };
  const precision = (number) => number.toFixed(2); // 物理页面和内容位置保留 0.01 pt。
  add("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  const children = pages.map((_, index) => `${3 + index * 3} 0 R`).join(" ");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${children}] >>`);
  for (const [index, page] of pages.entries()) {
    const { blob, width, height, points: [w, h] } = page; // JPEG 二进制、像素及纸型点数。
    const id = 3 + 3 * index;
    const scale = Math.min(w / width, h / height); // 纸型与内容比例不同时居中留白。
    const drawWidth = width * scale;
    const drawHeight = height * scale;
    const matrix = [drawWidth, 0, 0, drawHeight, (w - drawWidth) / 2, (h - drawHeight) / 2].map(precision).join(" ");
    const drawing = `q\n${matrix} cm\n/ScanImage Do\nQ\n`;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${precision(w)} ${precision(h)}] ` +
      `/Resources << /XObject << /ScanImage ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
    object(id + 1, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB ` +
      `/BitsPerComponent 8 /Filter /DCTDecode /Length ${blob.size} >>\nstream\n`, blob, "\nendstream");
    object(id + 2, `<< /Length ${drawing.length} >>\nstream\n${drawing}endstream`);
  }
  const xref = bytes;
  add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) add(`${String(offset).padStart(10, "0")} 00000 n \n`);
  add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

const hgZipCRC = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

/** 已压缩的 JPEG 逐份入 ZIP（store），只缓冲单份校验用字节，文件名由导出入口生成。 */
export async function hgAssembleScanZIP(files, signal) {
  if (!files.length || files.length > 30) throw new Error("请选择最多 30 张图片打包。");
  const parts = [], directory = [];
  const names = new Set();
  let offset = 0, directoryBytes = 0;
  for (const file of files) {
    if (names.has(file.name) || !/^scan-\d{2}\.jpg$/.test(file.name) || !file.size ||
        offset + file.size + directoryBytes + 160 > HG_SCAN_PDF_BYTES) throw new Error("图片包超出上限，请按页码分段导出。");
    names.add(file.name);
    let crc = 0xffffffff;
    const reader = file.stream().getReader();
    try {
      for (;;) {
        signal?.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        for (const byte of value) crc = hgZipCRC[(crc ^ byte) & 255] ^ (crc >>> 8);
      }
    } finally {
      await reader.cancel();
    }
    const name = new TextEncoder().encode(file.name);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(12, 0x21, true); // DOS 日期 1980-01-01，不写入文档或系统时间。
    local.setUint32(14, ~crc, true);
    local.setUint32(18, file.size, true);
    local.setUint32(22, file.size, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, file);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(local.buffer, 4, 26)); // 复用尺寸、时间和 CRC。
    entry.setUint32(42, offset, true);
    directory.push(entry.buffer, name);
    directoryBytes += 46 + name.length;
    offset += 30 + name.length + file.size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directoryBytes, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end.buffer], { type: "application/zip" });
}

/** 准备分享用 File：沿用参考示例的文件头、MIME、扩展名和非空检查。 */
export async function hgPrepareScanFile(blob, name) {
  if (!(blob instanceof Blob) || !blob.size || typeof name !== "string" || /[/\\]/u.test(name) ||
      Array.from(name).some((character) => character.charCodeAt(0) < 32)) {
    throw new TypeError("导出文件无效。");
  }
  const bytes = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  const starts = (expected) => expected.every((byte, index) => bytes[index] === byte);
  const valid = (blob.type === "image/jpeg" && /\.jpe?g$/i.test(name) && starts([255, 216, 255])) ||
    (blob.type === "image/png" && /\.png$/i.test(name) && starts([137, 80, 78, 71, 13, 10, 26, 10])) ||
    (blob.type === "application/pdf" && /\.pdf$/i.test(name) && starts([37, 80, 68, 70, 45])) ||
    (blob.type === "application/zip" && /\.zip$/i.test(name) && starts([80, 75, 3, 4]));
  if (!valid) throw new TypeError("导出文件的内容与格式不符。");
  return new File([blob], name, { type: blob.type });
}

/** 必须直接从点击事件调用；返回交给系统、取消或可用的降级方式。 */
export async function hgShareScanFiles(files, nav = globalThis.navigator) {
  const fallback = files.length > 1 ? "single" : "preview";
  try {
    if (typeof nav?.canShare !== "function" || typeof nav?.share !== "function" || !nav.canShare({ files })) return fallback;
    await nav.share({ files });
    return "handed";
  } catch (error) {
    if (error.name === "AbortError") return "cancel";
    if (error.name === "NotAllowedError") return "gesture";
    return fallback;
  }
}

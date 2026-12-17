/** 单输入体积和解码上限；同一时刻只处理一张。 */
export const HG_SCAN_INPUT_BYTES = 40 * 1024 * 1024;
export const HG_SCAN_INPUT_PIXELS = 13_000_000;
export const HG_SCAN_INPUT_EDGE = 8192;

/** 读取固定字节签名；不依赖后缀或浏览器声明的 MIME。 */
const hgHas = (bytes, signature, offset = 0) => signature.every((value, index) => bytes[offset + index] === value);
const hgText = (bytes, offset, count) => String.fromCharCode(...bytes.subarray(offset, offset + count));
const hgBytes = async (blob, offset, size) => new Uint8Array(await blob.slice(offset, offset + size).arrayBuffer());

/** 在浏览器分配像素缓冲区之前拒绝超限或无效尺寸。 */
export function hgCheckScanImageSize(width, height) {
  if (width < 2 || height < 2 || width > HG_SCAN_INPUT_EDGE || height > HG_SCAN_INPUT_EDGE ||
      width * height > HG_SCAN_INPUT_PIXELS || !Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error("图片像素尺寸超出本机扫描预算，请缩小原图后重新导入。");
  }
}

/** 读 JPEG SOF；浏览器解码时再根据 EXIF 应用 1–8 方向。 */
async function hgJPEGSize(blob) {
  const bytes = await hgBytes(blob, 0, 1024 * 1024); // 只读取有界的头部和元数据。
  const view = new DataView(bytes.buffer);
  let width = 0;
  let height = 0;
  for (let cursor = 2; cursor + 3 < bytes.length;) {
    if (bytes[cursor++] !== 255) break;
    while (bytes[cursor] === 255) cursor++;
    const tag = bytes[cursor++];
    if (tag === 0xda && width && height) return [width, height];
    if (cursor + 2 > bytes.length) break;
    const size = view.getUint16(cursor);
    if (size < 2 || cursor + size > bytes.length) break;
    if (tag === 0xe2 && hgText(bytes, cursor + 2, 4) === "MPF\0") throw new Error("请先从连拍文件中选择一张静态照片。");
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(tag) && size >= 8) {
      height = view.getUint16(cursor + 3);
      width = view.getUint16(cursor + 5);
    }
    cursor += size;
  }
  throw new Error("无法读取 JPEG 尺寸，请选择完整图片。");
}

/** 顺着容器边界查找帧控制块；跳过压缩负载，避免为探测复制整张图片。 */
async function hgPNGInfo(blob, header) {
  const view = new DataView(header.buffer);
  if (header.length < 33 || hgText(header, 12, 4) !== "IHDR" || view.getUint32(8) !== 13) throw new Error("PNG 文件头不完整。");
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  let imageData = false; // 必须至少有一个像素块及结束块。
  for (let offset = 33, count = 0; offset + 12 <= blob.size && count < 2048; count++) {
    const entry = await hgBytes(blob, offset, 8);
    const length = new DataView(entry.buffer).getUint32(0);
    const type = hgText(entry, 4, 4);
    offset += length + 12;
    if (offset > blob.size) break;
    if (["acTL", "fcTL", "fdAT"].includes(type)) return { animated: true };
    if (type === "IDAT") imageData = true;
    if (type === "IEND" && length === 0 && imageData && offset === blob.size) return { width, height };
  }
  throw new Error("PNG 数据不完整或超过容器读取限制。");
}

/** 支持有损、无损及扩展静态 WebP；明确拒绝动画及不完整 RIFF。 */
async function hgWebPInfo(blob, header) {
  const view = new DataView(header.buffer);
  if (view.getUint32(4, true) + 8 !== blob.size) throw new Error("WebP 文件大小与容器不符。");
  let width = 0;
  let height = 0;
  let image = false;
  let offset = 12;
  for (let count = 0; offset + 8 <= blob.size && count < 2048; count++) {
    const entry = await hgBytes(blob, offset, 18);
    const length = new DataView(entry.buffer).getUint32(4, true);
    const type = hgText(entry, 0, 4);
    offset += 8 + length + (length % 2);
    if (offset > blob.size) break;
    if (type === "ANIM" || type === "ANMF" || (type === "VP8X" && entry[8] & 2)) return { animated: true };
    if (type === "VP8X" && length >= 10) {
      width = 1 + entry[12] + (entry[13] << 8) + (entry[14] << 16);
      height = 1 + entry[15] + (entry[16] << 8) + (entry[17] << 16);
    }
    if (type === "VP8 " && length >= 10 && hgHas(entry, [157, 1, 42], 11)) {
      image = true;
      const data = new DataView(entry.buffer);
      const w = data.getUint16(14, true) & 0x3fff;
      const h = data.getUint16(16, true) & 0x3fff;
      hgCheckScanImageSize(w, h);
      width ||= w;
      height ||= h;
    }
    if (type === "VP8L" && length >= 5 && entry[8] === 47) {
      image = true;
      const bits = new DataView(entry.buffer).getUint32(9, true);
      const w = 1 + (bits & 0x3fff);
      const h = 1 + ((bits >>> 14) & 0x3fff);
      hgCheckScanImageSize(w, h);
      width ||= w;
      height ||= h;
    }
    if (offset === blob.size && image && width && height) return { width, height };
  }
  throw new Error("WebP 数据不完整或超过容器读取限制。");
}

/** 检查静态 HEIF/AVIF 的属性尺寸再试系统解码；不安装扩展，也不尝试处理序列。 */
async function hgHEIFInfo(blob, header) {
  const boxSize = new DataView(header.buffer).getUint32(0);
  if (boxSize < 16 || boxSize > header.length || boxSize % 4) return null;
  const brands = [hgText(header, 8, 4)]; // major brand 和兼容 brand，跳过 minor version。
  for (let offset = 16; offset < boxSize; offset += 4) brands.push(hgText(header, offset, 4));
  if (brands.some((brand) => ["msf1", "hevc", "hevx", "avis"].includes(brand))) return { animated: true };
  const mime = brands.includes("avif") ? "image/avif" : brands.some((brand) => ["heic", "heix", "mif1"].includes(brand)) ? "image/heic" : "";
  if (!mime) return null;
  const bytes = await hgBytes(blob, 0, 2 * 1024 * 1024);
  const view = new DataView(bytes.buffer);
  let largest = 0;
  let width = 0;
  let height = 0;

  /** 限定在标准属性盒，每层按声明长度前进。 */
  function inspect(start, end, depth) {
    for (let offset = start; offset + 8 <= end;) {
      const size = view.getUint32(offset);
      const type = hgText(bytes, offset + 4, 4);
      if (size < 8 || offset + size > end) break;
      if ((type === "meta" && depth === 0 && size >= 12) || (type === "iprp" && depth === 1) || (type === "ipco" && depth === 2)) {
        inspect(offset + (type === "meta" ? 12 : 8), offset + size, depth + 1);
      }
      if (type === "ispe" && depth === 3 && size === 20) {
        const w = view.getUint32(offset + 12);
        const h = view.getUint32(offset + 16);
        if (w !== 1 || h !== 1) hgCheckScanImageSize(w, h);
        if (w * h > largest) {
          largest = w * h;
          width = w;
          height = h;
        }
      }
      offset += size;
    }
  }
  inspect(0, bytes.length, 0);
  let offset = 0; // 查遍顶层盒，拒绝还带影片/序列的容器。
  for (let count = 0; offset + 8 <= blob.size && count < 128; count++) {
    const entry = await hgBytes(blob, offset, 16);
    const type = hgText(entry, 4, 4);
    const header = new DataView(entry.buffer);
    const shortSize = header.getUint32(0);
    const extended = shortSize === 1;
    if (extended && (entry.length < 16 || header.getUint32(8) !== 0)) break;
    // 接受合法 64 位盒长，以及以 EOF 结束、未声明长度的末尾媒体数据盒。
    const size = extended ? header.getUint32(12) : shortSize || (type === "mdat" ? blob.size - offset : 0);
    if (size < (extended ? 16 : 8) || offset + size > blob.size) break;
    if (type === "moov") return { animated: true };
    offset += size;
  }
  return { mime, width: offset === blob.size ? width : 0, height };
}

/** 返回格式能力；needsDecoder 表示还必须实际尝试系统解码才能视为可用。 */
export async function hgProbeScanInput(blob) {
  if (!blob?.size || blob.size > HG_SCAN_INPUT_BYTES) throw new Error("请选择非空且不超过 40 MiB 的文件。");
  const head = await hgBytes(blob, 0, 256);
  let info; // 已识别格式的尺寸、实际 MIME 与帧信息。
  if (hgHas(head, [255, 216, 255])) {
    const [width, height] = await hgJPEGSize(blob);
    info = { mime: "image/jpeg", width, height };
  } else if (hgHas(head, [137, 80, 78, 71, 13, 10, 26, 10])) {
    info = { mime: "image/png", ...(await hgPNGInfo(blob, head)) };
  } else if (hgText(head, 0, 4) === "RIFF" && hgText(head, 8, 4) === "WEBP") {
    info = { mime: "image/webp", ...(await hgWebPInfo(blob, head)) };
  } else if (hgText(head, 0, 5) === "%PDF-") {
    return { mime: "application/pdf", supportedLocal: true, requiresPack: null, supportsRemote: true,
      reason: "", pageCountKnown: false };
  } else if (hgHas(head, [73, 73, 42, 0]) || hgHas(head, [77, 77, 0, 42])) {
    return { mime: "image/tiff", supportedLocal: false, requiresPack: "TIFF", supportsRemote: true,
      reason: "需使用 TIFF 扩展选择要转换的页，或先在设备上另存 PNG。", pageCountKnown: false };
  } else if (hgText(head, 4, 4) === "ftyp") {
    info = await hgHEIFInfo(blob, head);
  }
  if (info?.animated || ["GIF87a", "GIF89a"].includes(hgText(head, 0, 6))) {
    return { supportedLocal: false, requiresPack: null, supportsRemote: false, reason: "暂不处理动图或照片序列，请先选取静态帧。", pageCountKnown: false };
  }
  if (info && !info.width) {
    return { mime: info.mime, supportedLocal: false, requiresPack: "HEIF", supportsRemote: true,
      reason: "本机无法确认 HEIF/AVIF 的尺寸，请转为 JPEG 或 PNG 后导入。", pageCountKnown: false };
  }
  if (!info) {
    return { supportedLocal: false, requiresPack: null, supportsRemote: false,
      reason: "格式不受支持，请导入 JPEG、PNG、静态 WebP 或 PDF。", pageCountKnown: false };
  }
  hgCheckScanImageSize(info.width, info.height);
  const needsDecoder = ["image/heic", "image/avif"].includes(info.mime);
  return { ...info, supportedLocal: !needsDecoder, needsDecoder, requiresPack: needsDecoder ? "HEIF" : null,
    supportsRemote: true, reason: needsDecoder ? "正在验证本机解码能力。" : "", pageCountKnown: !needsDecoder };
}

import { AnnotationMode, getDocument, GlobalWorkerOptions, PasswordResponses, PermissionFlag } from "pdfjs-dist/legacy/build/pdf.mjs";
import hgPDFWorker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { PDFArray, PDFDocument, PDFName } from "pdf-lib";
import { HG_SCAN_INPUT_BYTES, hgCheckScanImageSize } from "./hg_scan_image.js";
import { HG_SCAN_PDF_BYTES, hgAssemblePDF } from "./hg_scan_output.js";

GlobalWorkerOptions.workerSrc = hgPDFWorker; // 二进制仅交给同源且与离线包版本一致的 PDF.js Worker。

/** PDF 与口令只在内存启用。密码错误或用户取消后终止解析，不持久化密码。 */
async function hgWithScanPDF(blob, { signal, password }, action) {
  if (!blob?.size || blob.size > HG_SCAN_INPUT_BYTES) throw new Error("PDF 超出本机导入预算。");
  signal?.throwIfAborted();
  const bytes = await blob.arrayBuffer(); // 有界、仅用于该次 PDF.js 文档；Worker 转移后不复用。
  signal?.throwIfAborted();
  const task = getDocument({
    data: new Uint8Array(bytes), password, isEvalSupported: false, enableXfa: false, useSystemFonts: false,
    cMapUrl: "/scan/pdf/cmaps/", cMapPacked: true, standardFontDataUrl: "/scan/pdf/standard_fonts/",
    wasmUrl: "/scan/pdf/wasm/", iccUrl: "/scan/pdf/iccs/", useWorkerFetch: true,
    canvasMaxAreaInBytes: 52_000_000, maxImageSize: 13_000_000, stopAtErrors: true,
  });
  const abort = () => { void task.destroy().catch(() => {}); };
  signal?.addEventListener("abort", abort, { once: true });
  const needsPassword = new Promise((_, reject) => {
    task.onPassword = (_update, reason) => {
      const error = new Error(reason === PasswordResponses.INCORRECT_PASSWORD ? "PDF 口令不正确。" : "此 PDF 需要口令。");
      error.name = "ScanPDFPassword";
      reject(error);
    };
  });
  try {
    const pdf = await Promise.race([task.promise, needsPassword]);
    signal?.throwIfAborted();
    if (!pdf.numPages || pdf.numPages > 1000) throw new Error("PDF 页数超出本机浏览预算。");
    return await action(pdf);
  } catch (error) {
    signal?.throwIfAborted();
    if (error.name === "InvalidPDFException") throw new Error("PDF 结构无法解码，请检查文件完整性。");
    throw error;
  } finally {
    signal?.removeEventListener("abort", abort);
    await task.destroy().catch(() => {});
  }
}

/** 读取加密、签名、表单、附件与复制权限；受保护内容保持原件只读。 */
async function hgScanPDFPolicy(pdf) {
  const [{ info }, permissions, attachments] = await Promise.all([pdf.getMetadata(), pdf.getPermissions(), pdf.getAttachments()]);
  const restricted = permissions && !permissions.includes(PermissionFlag.COPY);
  const readOnly = !!(info?.EncryptFilterName || info?.IsSignaturesPresent || info?.IsAcroFormPresent || info?.IsXFAPresent ||
    info?.IsCollectionPresent || (attachments && Object.keys(attachments).length) || restricted);
  const copyAllowed = !readOnly && (!permissions || permissions.includes(PermissionFlag.ASSEMBLE));
  return { readOnly, copyAllowed };
}

/** 导入时验证真实页面结构；需要口令的 PDF 仍可作为原件保存，等本人打开预览再解锁。 */
export async function hgValidateScanPDF(source, signal) {
  try {
    await hgWithScanPDF(source, { signal }, (pdf) => pdf.getPage(1));
  } catch (error) {
    if (error.name !== "ScanPDFPassword") throw error;
  }
}

/** 将实际可见 CropBox 和页旋转投影到像素，预览控制长边，扫描图使用 200 ppi。 */
async function hgRasterScanPDFPage(pdf, number, preview, signal) {
  if (!Number.isInteger(number) || number < 1 || number > pdf.numPages) throw new Error("页码超出 PDF 范围。");
  signal?.throwIfAborted();
  const page = await pdf.getPage(number);
  const natural = page.getViewport({ scale: 200 / 72 });
  const multiplier = preview ? Math.min(1, 1200 / Math.max(natural.width, natural.height)) : 1;
  const viewport = page.getViewport({ scale: 200 / 72 * multiplier });
  const width = Math.max(2, Math.round(viewport.width));
  const height = Math.max(2, Math.round(viewport.height));
  hgCheckScanImageSize(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false, colorSpace: "srgb" });
  let rendering;
  const abort = () => rendering?.cancel();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    if (!context) throw new Error("当前浏览器无法渲染本机 PDF。");
    rendering = page.render({ canvas, canvasContext: context, viewport, annotationMode: AnnotationMode.DISABLE,
      transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0], background: "#fff" });
    await rendering.promise;
    signal?.throwIfAborted();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob?.size) throw new Error("无法编码 PDF 页的扫描图。");
    return blob;
  } finally {
    signal?.removeEventListener("abort", abort);
    page.cleanup();
    canvas.width = canvas.height = 0;
  }
}

/** 首次探测与按页查看都只渲染一张预览；打开原件不会修改数据。 */
export function hgPreviewScanPDF(source, number, options) {
  return hgWithScanPDF(source, options, async (pdf) => {
    const policy = await hgScanPDFPolicy(pdf);
    const preview = await hgRasterScanPDFPage(pdf, number, true, options.signal);
    return { ...policy, pages: pdf.numPages, preview };
  });
}

/** 使用同一解析上下文逐页生成扫描图，总字节超限时不把部分结果冒充全成功。 */
export function hgRasterScanPDF(source, numbers, options) {
  return hgWithScanPDF(source, options, async (pdf) => {
    if ((await hgScanPDFPolicy(pdf)).readOnly) throw new Error("此 PDF 含受保护内容，请保留原件。");
    let bytes = 0;
    const files = [];
    for (const number of numbers) {
      const blob = await hgRasterScanPDFPage(pdf, number, false, options.signal);
      bytes += blob.size;
      if (bytes > HG_SCAN_PDF_BYTES || blob.size > HG_SCAN_INPUT_BYTES) throw new Error("PDF 选页转图超出本机预算，请减少页数。");
      files.push(new File([blob], `PDF-第${number}页.png`, { type: "image/png" }));
    }
    return files;
  });
}

/** 二次检查原生页复制的安全边界；复杂对象即使可预览也不重新封装。 */
async function hgLoadCopyablePDF(blob, signal) {
  const policy = await hgWithScanPDF(blob, { signal }, hgScanPDFPolicy);
  if (!policy.copyAllowed) throw new Error("此 PDF 不支持可编辑页复制，请保留原件或独立导出扫描图。");
  const pdf = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false, throwOnInvalidObject: true });
  const complex = ["AcroForm", "Perms", "Names", "AA", "OpenAction", "AF", "Collection", "StructTreeRoot", "OCProperties"];
  const annotations = PDFName.of("Annots");
  if (pdf.isEncrypted || complex.some((name) => pdf.catalog.has(PDFName.of(name))) ||
      pdf.getPages().some(({ node }) => ["AA", "AF", "PresSteps", "Thumb"].some((name) => node.has(PDFName.of(name))) ||
        (node.lookupMaybe(annotations, PDFArray)?.size() ?? 0) > 0)) {
    throw new Error("此 PDF 含签名、标注、表单或其他复杂结构，只能作为原件保留。");
  }
  signal?.throwIfAborted();
  return pdf;
}

/** 选页保留可复制文字与原页面尺寸，生成新文件，原 PDF 字节保持原样。 */
export async function hgCopyScanPDF(source, numbers, signal) {
  const pdf = await hgLoadCopyablePDF(source, signal);
  if (numbers.some((page) => page < 1 || page > pdf.getPageCount())) throw new Error("页码超出 PDF 范围。");
  const copy = await PDFDocument.create({ updateMetadata: false });
  for (const page of await copy.copyPages(pdf, numbers.map((number) => number - 1))) copy.addPage(page);
  return hgSaveScanPDF(copy, signal);
}

/** 按扫描工作台项顺序合并普通 PDF 原生页与 JPEG 图像；只在混排时使用完整 PDF 序列化。 */
export async function hgMergeScanPDF(parts, signal) {
  const result = await PDFDocument.create({ updateMetadata: false });
  for (const part of parts) {
    signal?.throwIfAborted();
    if (part.pdf) {
      const source = await hgLoadCopyablePDF(part.pdf, signal);
      if (result.getPageCount() + source.getPageCount() > 1000) throw new Error("混排后 PDF 超过 1000 页。");
      for (const page of await result.copyPages(source, source.getPageIndices())) result.addPage(page);
    } else {
      const image = await result.embedJpg(await part.blob.arrayBuffer());
      const [width, height] = part.points;
      const scale = Math.min(width / image.width, height / image.height);
      const size = image.scale(scale);
      result.addPage(part.points).drawImage(image, { ...size, x: (width - size.width) / 2, y: (height - size.height) / 2 });
    }
  }
  return hgSaveScanPDF(result, signal);
}

async function hgSaveScanPDF(pdf, signal) {
  const bytes = await pdf.save();
  signal?.throwIfAborted();
  if (!bytes.length || bytes.length > HG_SCAN_PDF_BYTES) throw new Error("PDF 序列化超过本机单卷预算。");
  return new Blob([bytes], { type: "application/pdf" });
}

/** 离线包自检包含 PDF.js Worker 的实际解析与页面栅格化。 */
export async function hgSelfCheckScanPDF(signal) {
  // 创建内存中的普通 PDF；不接触本机已有草稿。
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg"));
  canvas.width = canvas.height = 0;
  if (!jpeg?.size) throw new Error("无法创建 PDF 自检样张。");
  const probe = hgAssemblePDF([{ blob: jpeg, width: 16, height: 16, points: [36, 36] }]);
  const { pages, preview } = await hgPreviewScanPDF(probe, 1, { signal });
  if (pages !== 1 || !preview.size) throw new Error("本机 PDF 解码自检未通过。");
}

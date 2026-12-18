import { hgBasicScanWarp, hgCheckQuad, hgScanRenderSize, hgUnit } from "./hg_scan_geometry.js";
import { hgFlattenScanPixels } from "./hg_scan_enhance.js";
import { hgCheckScanImageSize, hgProbeScanInput } from "./hg_scan_image.js";

const hgBasicBudget = 4_000_000; // 主线程只作有界的基础裁剪与导出，不执行 OpenCV 增强。

/** 此入口只在 Worker/OffscreenCanvas 不支持时加载。支持原件、手工透视和真实文件编码。 */
export async function hgRunBasicScan(type, payload, signal) {
  const inspect = type === "inspect";
  const source = inspect ? payload : payload.source;
  const info = inspect ? await hgProbeScanInput(source) : payload.page;
  if (inspect && (info.mime === "application/pdf" || (!info.supportedLocal && !info.needsDecoder))) return { info };
  signal.throwIfAborted();
  const url = URL.createObjectURL(source.slice(0, source.size, info.mime));
  const image = new Image();
  const canvases = [];
  const canvasOf = (width, height) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvases.push(canvas);
    return canvas;
  };
  try {
    image.src = url;
    await image.decode().catch(() => { throw new Error("浏览器无法解码该图片，请导入完整的静态文件。"); });
    signal.throwIfAborted();
    const { naturalWidth, naturalHeight } = image;
    hgCheckScanImageSize(naturalWidth, naturalHeight);
    if (inspect) {
      const thumbnail = hgDrawBasicSource(image, 144, canvasOf);
      return { info: { ...info, width: naturalWidth, height: naturalHeight, supportedLocal: true, requiresPack: null, reason: "" },
        thumbnail: await hgEncodeBasicCanvas(thumbnail), detection: null };
    }
    const { page, preview, includeSource = preview, compare, maxEdge, detail, type: mime = "image/png", quality = 0.94 } = payload;
    if (naturalWidth !== page.width || naturalHeight !== page.height || !hgCheckQuad(page.corners) ||
        ![0, 90, 180, 270].includes(page.rotation) || !Number.isFinite(maxEdge) || maxEdge < 2) {
      throw new Error("基础处理的原图方向、四角或输出尺寸无效。");
    }
    if (page.mode !== "original" && !preview) throw new Error("此浏览器只能基础裁剪，请选择原貌后导出。");
    const [width, height] = hgScanRenderSize(page, maxEdge, hgBasicBudget);
    if (!preview && (width * height >= hgBasicBudget - 4096 || naturalWidth * naturalHeight > hgBasicBudget) && maxEdge > 1800) {
      throw new Error("基础模式的高清像素超限，请选择缩小体积或使用支持 OpenCV 的浏览器。");
    }
    const sampled = hgDrawBasicSource(image, preview ? 1600 : maxEdge <= 1800 ? 1800 : Math.max(naturalWidth, naturalHeight), canvasOf);
    const ctx = canvasOf(width, height).getContext("2d", { alpha: mime !== "image/jpeg" });
    if (!ctx) throw new Error("无法打开基础裁剪画布。");
    const sourcePixels = sampled.getContext("2d").getImageData(0, 0, sampled.width, sampled.height);
    const pixels = ctx.createImageData(width, height);
    hgBasicScanWarp(sourcePixels, pixels, page);
    if (mime === "image/jpeg") hgFlattenScanPixels(pixels.data);
    ctx.putImageData(pixels, 0, 0);
    if (detail) {
      const w = Math.min(400, width), h = Math.min(400, height);
      const patch = canvasOf(w, h);
      patch.getContext("2d").drawImage(ctx.canvas, Math.round(hgUnit(detail[0]) * (width - w)),
        Math.round(hgUnit(detail[1]) * (height - h)), w, h, 0, 0, w, h);
      return { blob: await hgEncodeBasicCanvas(patch), width: w, height: h };
    }
    const original = includeSource ? await hgEncodeBasicCanvas(sampled) : null;
    const blob = await hgEncodeBasicCanvas(ctx.canvas, mime, quality);
    signal.throwIfAborted();
    return { blob, original, corrected: compare ? blob : null, width, height, needsCV: page.mode !== "original" };
  } finally {
    canvases.forEach((canvas) => { canvas.width = canvas.height = 0; });
    URL.revokeObjectURL(url);
  }
}

function hgDrawBasicSource(image, edge, canvasOf) {
  const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = canvasOf(Math.max(2, Math.round(image.naturalWidth * scale)), Math.max(2, Math.round(image.naturalHeight * scale)));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("此浏览器无法进行基础裁剪。");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function hgEncodeBasicCanvas(canvas, type = "image/png", quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => blob?.size && blob.type === type ? resolve(blob) : reject(new Error("图片编码失败。")), type, quality));
}

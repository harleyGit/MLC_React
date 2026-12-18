import { hgBasicScanWarp, hgCheckQuad, hgFullQuad, hgScanRenderSize, hgUnit } from "./hg_scan_geometry.js";
import { HG_SCAN_INPUT_PIXELS, hgCheckScanImageSize, hgProbeScanInput } from "./hg_scan_image.js";
import { hgAssemblePDF, hgPrepareScanFile } from "./hg_scan_output.js";
import { hgDetectScanCV, hgOpenScanCV, hgWarpScanCV } from "./hg_scan_opencv.js";
import { hgEnhanceScanCV, hgFlattenScanPixels } from "./hg_scan_enhance.js";
import { HG_SCAN_CV_BUILD, HG_SCAN_CV_RECIPE, hgScanRecipe } from "./hg_scan_recipes.js";

let hgCV; // undefined：尚未检测；null：当前 Worker 仅能进行基础处理。
let hgCVStart; // 每个 Worker 共享一次像素自检，重试由宿主新建 Worker。

/** 限定 WASM 初始化等待；只有真实像素自检通过才将引擎标为就绪。 */
async function hgStartCV() {
  if (!hgCVStart) {
    let timer;
    hgCVStart = Promise.race([
      hgOpenScanCV(), // 保持 {cv}，Emscripten 模块不能直接作为 Promise 的值。
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), 15_000); }),
    ]).catch(() => null).finally(() => clearTimeout(timer));
  }
  const opened = await hgCVStart;
  hgCV = opened?.cv ?? null;
  return opened;
}

/** 只接受合法 8 位 RGBA 缓冲；实时帧通过 transfer list 交给 Worker。 */
function hgGuide({ width, height, pixels }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || Math.min(width, height) < 2 ||
      Math.max(width, height) > 800 || !(pixels instanceof ArrayBuffer) || pixels.byteLength !== width * height * 4) {
    throw new Error("取景帧尺寸无效。");
  }
  return hgDetect(new ImageData(new Uint8ClampedArray(pixels), width, height));
}

async function hgDetect(sample) {
  const cv = (await hgStartCV())?.cv;
  return cv ? hgDetectScanCV(cv, sample) : { corners: null, issue: "engine", stable: false };
}

/** 创建只在 Worker 内短期持有的 sRGB 像素画布。 */
function hgCanvas(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
  if (!ctx) throw new Error("此浏览器无法进行本机像素处理。");
  return [canvas, ctx];
}

/** 浏览器解码负责 EXIF 方向与色彩转换；业务不再次旋转源图。 */
async function hgDecode(blob, info) {
  try {
    const bitmap = await createImageBitmap(blob.slice(0, blob.size, info.mime), { imageOrientation: "from-image" });
    try {
      hgCheckScanImageSize(bitmap.width, bitmap.height);
    } catch (error) {
      bitmap.close();
      throw error;
    }
    return bitmap;
  } catch (error) {
    if (error instanceof DOMException) {
      throw new Error(info.needsDecoder ? "当前浏览器无法解码此照片，请使用可选格式扩展、用相机拍摄或转为 JPEG。" : "无法解码图片，请选择完整的静态图片。");
    }
    throw error;
  }
}

/** 画在限定长边的临时画布上；尺寸始终保留方向归一后的宽高比。 */
function hgDrawSample(bitmap, edge) {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(2, Math.round(bitmap.width * scale));
  const height = Math.max(2, Math.round(bitmap.height * scale));
  const [canvas, ctx] = hgCanvas(width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  return [canvas, ctx];
}

/** 静态原件按方向重检至长边 1400 px；单独重新识别不重复编码缩略图。 */
async function hgInspectImage(source, detectOnly = false) {
  const info = await hgProbeScanInput(source);
  if (info.mime === "application/pdf" || (!info.supportedLocal && !info.needsDecoder)) return { info };
  const bitmap = await hgDecode(source, info);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    const [sample, ctx] = hgDrawSample(bitmap, 1400);
    let detection;
    try {
      detection = await hgDetect(ctx.getImageData(0, 0, sample.width, sample.height));
    } finally {
      sample.width = sample.height = 0;
    }
    if (detectOnly) return detection;
    const [thumb] = hgDrawSample(bitmap, 144);
    try {
      return { info: { ...info, width, height, supportedLocal: true, requiresPack: null, reason: "" },
        detection, thumbnail: await thumb.convertToBlob({ type: "image/png" }) };
    } finally {
      thumb.width = thumb.height = 0;
    }
  } finally {
    bitmap.close();
  }
}

const hgLuma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** 以邻近纸面高分位样本估计光照场。局部强色、铅笔暗部和大阴影只用保守增益。 */
function hgPaperField({ data, width, height }) {
  const fields = new Float32Array(64);
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      const values = [];
      for (let dy = 0; dy < 12; dy++) {
        const y = Math.min(height - 1, Math.floor((row + (dy + 0.5) / 12) * height / 8));
        for (let dx = 0; dx < 12; dx++) {
          const x = Math.min(width - 1, Math.floor((column + (dx + 0.5) / 12) * width / 8));
          const index = (y * width + x) * 4;
          const [r, g, b] = data.subarray(index, index + 3);
          if (data[index + 3] > 240 && Math.max(r, g, b) - Math.min(r, g, b) <= 32) values.push(hgLuma(r, g, b));
        }
      }
      values.sort((a, b) => a - b);
      fields[row * 8 + column] = values.length >= 12 ? values[Math.floor((values.length - 1) * 0.84)] : 240;
    }
  }
  return fields;
}

/** scan-web-v2 旧草稿继续使用原滤镜；参数及像素语义不隐式迁移。 */
function hgApplyLegacyRecipe(pixels, { mode, strength }, flatten) {
  if ((mode === "original" || (mode === "photo" && !strength)) && !flatten) return false;
  const { data, width, height } = pixels;
  const paper = mode === "document" || mode === "exam" || mode === "gray" || mode === "bw";
  const fields = paper ? hgPaperField(pixels) : null;
  let colorMarks = false;
  for (let y = 0, index = 0; y < height; y++) {
    const fy = 7 * hgUnit(8 * (y / height - 1 / 16) / 7);
    const top = Math.min(6, Math.floor(fy));
    for (let x = 0; x < width; x++, index += 4) {
      let r = data[index];
      let g = data[index + 1];
      let b = data[index + 2];
      const alpha = data[index + 3] / 255;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (alpha > 0.9 && chroma >= 36) colorMarks = true;
      const value = hgLuma(r, g, b);
      if (paper) {
        const fx = 7 * hgUnit(8 * (x / width - 1 / 16) / 7);
        const left = Math.min(6, Math.floor(fx));
        const above = fields[top * 8 + left] * (left + 1 - fx) + fields[top * 8 + left + 1] * (fx - left);
        const below = fields[(top + 1) * 8 + left] * (left + 1 - fx) + fields[(top + 1) * 8 + left + 1] * (fx - left);
        const background = above * (top + 1 - fy) + below * (fy - top);
        const protection = hgUnit(1 - chroma / 48) * hgUnit((value - 64) / 100);
        const boost = hgUnit((240 / Math.max(background, 100) - 1) / 0.3) * 0.3;
        const lift = Math.min(250 - Math.max(r, g, b), value * boost * strength * protection);
        if (lift > 0) {
          r += lift;
          g += lift;
          b += lift;
        }
        if (mode === "gray") r = g = b = hgLuma(r, g, b);
        if (mode === "bw") {
          const threshold = Math.max(35, Math.min(235, background - 8 - (1 - strength) * 32));
          r = g = b = value < threshold ? 0 : 255;
        }
      } else if (mode === "photo" && strength) {
        const lift = strength * 10 * Math.sin(value * Math.PI / 255) * (1 - chroma / 255);
        r += lift;
        g += lift;
        b += lift;
      }
      data[index] = flatten ? 255 * (1 - alpha) + r * alpha : r;
      data[index + 1] = flatten ? 255 * (1 - alpha) + g * alpha : g;
      data[index + 2] = flatten ? 255 * (1 - alpha) + b * alpha : b;
      if (flatten) data[index + 3] = 255;
    }
  }
  return colorMarks;
}

/** 从不可变原件生成预览或导出字节，画布和位图只存活于单次任务。 */
async function hgRenderImage({ source, page, type = "image/png", quality = 0.94, maxEdge, preview, includeSource = preview, compare, detail }) {
  if (!hgCheckQuad(page.corners) || ![0, 90, 180, 270].includes(page.rotation) || !(maxEdge >= 2 && Number.isFinite(maxEdge))) {
    throw new Error("四角、方向或输出尺寸无效。");
  }
  const modern = page.pipeline === HG_SCAN_CV_RECIPE;
  const recipe = modern ? hgScanRecipe(page) : page;
  const cv = (await hgStartCV())?.cv;
  // 预览仍可进入手动裁剪；缺少增强运行时的页面不能以原貌冒充最终成品。
  const needsCV = modern && recipe.mode !== "original" && !cv;
  if (needsCV && !preview) throw new Error("OpenCV 未就绪，无法导出此滤镜。可重试引擎或切换到原貌后导出。");
  const bitmap = await hgDecode(source, { mime: page.mime });
  let sourceCanvas;
  let output;
  let inset;
  try {
    if (bitmap.width !== page.width || bitmap.height !== page.height) throw new Error("原图方向或像素尺寸发生变化，请重新导入。");
    const [width, height] = hgScanRenderSize(page, maxEdge, HG_SCAN_INPUT_PIXELS);
    const [canvas, ctx] = hgCanvas(width, height);
    output = canvas;
    const fullFrame = page.rotation === 0 &&
      page.corners.every(([x, y], index) => x === Number(index === 1 || index === 2) && y === Number(index > 1));
    let sampleContext;
    if (includeSource || !fullFrame || !modern) {
      const edge = preview ? 1600 : Math.max(bitmap.width, bitmap.height);
      [sourceCanvas, sampleContext] = hgDrawSample(bitmap, edge);
    }
    // 全幅直接使用浏览器抗混叠缩放；手工/自动四角才走单应采样。
    let pixels;
    if (fullFrame) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(modern ? bitmap : sourceCanvas, 0, 0, width, height);
      pixels = ctx.getImageData(0, 0, width, height);
    } else {
      pixels = ctx.createImageData(width, height);
      const input = sampleContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
      if (cv) hgWarpScanCV(cv, input, pixels, page.corners, page.rotation);
      else hgBasicScanWarp(input, pixels, page);
    }
    bitmap.close();
    const original = includeSource ? await sourceCanvas.convertToBlob({ type: "image/png" }) : null;
    if (sourceCanvas) sourceCanvas.width = sourceCanvas.height = 0;
    // 矫正原貌与成品共享一次几何采样；取景原图单独保留给四角编辑。
    let corrected = null;
    if (compare && page.mode !== "original") {
      if (!fullFrame) ctx.putImageData(pixels, 0, 0);
      corrected = await canvas.convertToBlob({ type: "image/png" });
    }
    const flatten = type === "image/jpeg";
    let information = { colorMarks: false, limited: false };
    if (needsCV) {
      if (flatten) hgFlattenScanPixels(pixels.data);
    } else if (modern && cv) information = hgEnhanceScanCV(cv, pixels, recipe, flatten);
    else information.colorMarks = hgApplyLegacyRecipe(pixels, recipe, flatten || ["document", "exam", "gray", "bw"].includes(recipe.mode));
    ctx.putImageData(pixels, 0, 0);
    if (detail) {
      const w = Math.min(width, 400);
      const h = Math.min(height, 400);
      const x = Math.round(hgUnit(detail[0]) * (width - w));
      const y = Math.round(hgUnit(detail[1]) * (height - h));
      const [patch, patchContext] = hgCanvas(w, h);
      inset = patch;
      patchContext.drawImage(canvas, x, y, w, h, 0, 0, w, h);
      return { blob: await patch.convertToBlob({ type: "image/png" }), width: w, height: h };
    }
    const blob = await canvas.convertToBlob({ type, quality });
    return { blob, original, corrected: compare ? corrected ?? blob : null, ...information, width, height, needsCV };
  } finally {
    bitmap.close();
    if (sourceCanvas) sourceCanvas.width = sourceCanvas.height = 0;
    if (output) output.width = output.height = 0;
    if (inset) inset.width = inset.height = 0;
  }
}

/** 离线自检真做一次透视、JPEG 编码、解码和 PDF 封装。只使用生成的小图。 */
async function hgSelfCheck() {
  if (!await hgStartCV()) throw new Error("OpenCV 像素自检未通过，离线包未标记为就绪。");
  const [canvas, ctx] = hgCanvas(24, 18);
  let source;
  try {
    ctx.fillStyle = "#913724";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    source = await canvas.convertToBlob({ type: "image/png" });
  } finally {
    canvas.width = canvas.height = 0;
  }
  const corners = hgFullQuad();
  corners[0] = [0.12, 0.08];
  const page = { width: 24, height: 18, mime: "image/png", mode: "original", strength: 0, rotation: 90, corners };
  const rendered = await hgRenderImage({ source, page, type: "image/jpeg", maxEdge: 64 });
  const bitmap = await createImageBitmap(rendered.blob);
  try {
    if (bitmap.width !== rendered.width || bitmap.height !== rendered.height) throw new Error("JPEG 自检尺寸不符。");
  } finally {
    bitmap.close();
  }
  await hgPrepareScanFile(hgAssemblePDF([{ ...rendered, points: [595.28, 841.89] }]), "self-check.pdf");
  return true;
}

const hgTasks = {
  inspect: hgInspectImage, detect: (source) => hgInspectImage(source, true), guide: hgGuide, render: hgRenderImage,
  selfCheck: hgSelfCheck, init: async () => !!await hgStartCV(),
};

// 消息回显任务标识，调用方只有在请求、页 ID 与修订都匹配时才会接收产物。
self.onmessage = async ({ data: { type, requestId, pageId, revision, engineBuild, payload } }) => {
  const tag = { requestId, pageId, revision, engineBuild: HG_SCAN_CV_BUILD };
  try {
    if (engineBuild !== HG_SCAN_CV_BUILD || !Object.hasOwn(hgTasks, type)) throw new Error("扫描 Worker 版本不匹配。");
    if (!["guide", "init"].includes(type) && (typeof OffscreenCanvas !== "function" || typeof createImageBitmap !== "function" ||
        typeof OffscreenCanvas.prototype.convertToBlob !== "function")) {
      self.postMessage({ ...tag, engine: "unavailable", basic: true, error: "此浏览器的 Worker 缺少本机图像画布。" });
      return;
    }
    const result = await hgTasks[type](payload);
    self.postMessage({ ...tag, result, engine: hgCV ? "ready" : hgCV === null ? "unavailable" : "idle" });
  } catch (error) {
    self.postMessage({ ...tag, engine: hgCV ? "ready" : "unavailable",
      error: error instanceof Error ? error.message : "图像处理失败。" });
  }
};

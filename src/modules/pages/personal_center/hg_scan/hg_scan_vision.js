import { hgFullQuad, hgProjectQuad, hgScanDimensions, hgUnit } from "./hg_scan_geometry.js";
import { HG_SCAN_INPUT_PIXELS, hgCheckScanImageSize, hgProbeScanInput } from "./hg_scan_image.js";
import { hgAssemblePDF, hgPrepareScanFile } from "./hg_scan_output.js";
import { hgDetectScanEdges } from "./hg_scan_edges.js";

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
      throw new Error(info.needsDecoder ? "当前浏览器无法解码此照片，请用相机拍摄或转为 JPEG。" : "无法解码图片，请选择完整的静态图片。");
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

/** 低分辨率静态检测与缩略图；照片模式由调用方保留全幅。 */
async function hgInspectImage(source) {
  const info = await hgProbeScanInput(source);
  if (!info.supportedLocal && !info.needsDecoder) return { info };
  const bitmap = await hgDecode(source, info);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    const [sample, ctx] = hgDrawSample(bitmap, 640);
    const detection = hgDetectScanEdges(ctx.getImageData(0, 0, sample.width, sample.height));
    sample.width = sample.height = 0;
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

/** 取景图已在相机组件缩小；结果只供建议，静态照片仍独立检测。 */
async function hgGuide(source) {
  const bitmap = await createImageBitmap(source);
  try {
    const [sample, ctx] = hgDrawSample(bitmap, 640);
    try {
      return hgDetectScanEdges(ctx.getImageData(0, 0, sample.width, sample.height));
    } finally {
      sample.width = sample.height = 0;
    }
  } finally {
    bitmap.close();
  }
}

/** 反向双线性采样合并透视、缩放与四分之一圈旋转，透明像素使用预乘颜色混合。 */
function hgWarp(source, dest, corners, rotation) {
  const [a, b, c, d, e, f, g, h] = hgProjectQuad(corners);
  const { width: sw, height: sh, data: from } = source;
  const { width, height, data: to } = dest;
  const maps = {
    0: [0, 1, 0, 0, 0, 1], 90: [0, 0, 1, 1, -1, 0],
    180: [1, -1, 0, 1, 0, -1], 270: [1, 0, -1, 0, 1, 0],
  };
  const [u0, ux, uy, v0, vx, vy] = maps[rotation]; // 由目标归一坐标回映到矫正但未旋转的方形。
  for (let y = 0, index = 0; y < height; y++) {
    const uBase = u0 + uy * y / (height - 1);
    const vBase = v0 + vy * y / (height - 1);
    for (let x = 0; x < width; x++, index += 4) {
      const u = uBase + ux * x / (width - 1);
      const v = vBase + vx * x / (width - 1);
      const weight = g * u + h * v + 1;
      const px = hgUnit((a * u + b * v + c) / weight) * (sw - 1);
      const py = hgUnit((d * u + e * v + f) / weight) * (sh - 1);
      const sx = Math.floor(px);
      const sy = Math.floor(py);
      const dx = px - sx;
      const dy = py - sy;
      const left = (sy * sw + sx) * 4;
      const right = left + (sx + 1 < sw ? 4 : 0);
      const down = sy + 1 < sh ? sw * 4 : 0;
      const wa = (1 - dx) * (1 - dy) * from[left + 3];
      const wb = dx * (1 - dy) * from[right + 3];
      const wc = (1 - dx) * dy * from[left + down + 3];
      const wd = dx * dy * from[right + down + 3];
      const alpha = wa + wb + wc + wd;
      if (!alpha) continue;
      for (let channel = 0; channel < 3; channel++) {
        const l = left + channel;
        const r = right + channel;
        to[index + channel] = (from[l] * wa + from[r] * wb + from[l + down] * wc + from[r + down] * wd) / alpha;
      }
      to[index + 3] = alpha;
    }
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

/** 模式直接作用在本次从原件重采样的像素，不叠加此前预览或滤镜结果。 */
function hgApplyRecipe(pixels, { mode, strength }, flatten) {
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
async function hgRenderImage({ source, page, type = "image/png", quality = 0.94, maxEdge, preview, detail }) {
  const bitmap = await hgDecode(source, { mime: page.mime });
  let sourceCanvas;
  let output;
  let inset;
  try {
    if (bitmap.width !== page.width || bitmap.height !== page.height) throw new Error("原图方向或像素尺寸发生变化，请重新导入。");
    const [targetWidth, targetHeight] = hgScanDimensions(page);
    const limit = Math.min(1, maxEdge / Math.max(targetWidth, targetHeight),
      Math.sqrt(HG_SCAN_INPUT_PIXELS / (targetWidth * targetHeight)));
    const width = Math.max(2, Math.round(targetWidth * limit));
    const height = Math.max(2, Math.round(targetHeight * limit));
    const sampleEdge = preview ? 1600 : Math.max(bitmap.width, bitmap.height);
    const [sample, sampleContext] = hgDrawSample(bitmap, sampleEdge);
    sourceCanvas = sample;
    bitmap.close();
    const [canvas, ctx] = hgCanvas(width, height);
    output = canvas;
    const fullFrame = page.rotation === 0 &&
      page.corners.every(([x, y], index) => x === Number(index === 1 || index === 2) && y === Number(index > 1));
    // 全幅直接使用浏览器抗混叠缩放；手工/自动四角才走单应采样。
    let pixels;
    if (fullFrame) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(sample, 0, 0, width, height);
      pixels = ctx.getImageData(0, 0, width, height);
    } else {
      pixels = ctx.createImageData(width, height);
      hgWarp(sampleContext.getImageData(0, 0, sample.width, sample.height), pixels, page.corners, page.rotation);
    }
    const original = preview ? await sample.convertToBlob({ type: "image/png" }) : null;
    sample.width = sample.height = 0;
    const flatten = type === "image/jpeg" || ["document", "exam", "gray", "bw"].includes(page.mode);
    const colorMarks = hgApplyRecipe(pixels, page, flatten);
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
    return { blob: await canvas.convertToBlob({ type, quality }), original, colorMarks, width, height };
  } finally {
    bitmap.close();
    if (sourceCanvas) sourceCanvas.width = sourceCanvas.height = 0;
    if (output) output.width = output.height = 0;
    if (inset) inset.width = inset.height = 0;
  }
}

/** 离线自检真做一次透视、JPEG 编码、解码和 PDF 封装。只使用生成的小图。 */
async function hgSelfCheck() {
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

const hgTasks = { inspect: hgInspectImage, guide: hgGuide, render: hgRenderImage, selfCheck: hgSelfCheck };

// 消息回显任务标识，调用方只有在请求、页 ID 与修订都匹配时才会接收产物。
self.onmessage = async ({ data: { type, requestId, pageId, revision, payload } }) => {
  const tag = { requestId, pageId, revision };
  try {
    if (typeof OffscreenCanvas !== "function" || typeof createImageBitmap !== "function") {
      throw new Error("当前浏览器缺少离线图像能力，请尝试较新的 Safari、Chrome 或 Edge。");
    }
    const result = await hgTasks[type](payload);
    self.postMessage({ ...tag, result });
  } catch (error) {
    self.postMessage({ ...tag, error: error instanceof Error ? error.message : "图像处理失败。" });
  }
};

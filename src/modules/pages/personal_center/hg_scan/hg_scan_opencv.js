import hgOpenCVModule from "@techstark/opencv-js";
import { hgCheckQuad } from "./hg_scan_geometry.js";
import { hgDetectScanEdges } from "./hg_scan_edges.js";
import { hgEnhanceScanCV } from "./hg_scan_enhance.js";
import { HG_SCAN_CV_BUILD, hgScanRecipe } from "./hg_scan_recipes.js";

const hgRotations = {
  0: [0, 1, 2, 3], 90: [1, 2, 3, 0], 180: [2, 3, 0, 1], 270: [3, 0, 1, 2],
};
let hgRuntime; // 一个 Dedicated Worker 只初始化一次内置的 OpenCV WASM。

/** OpenCV 仅在扫描 Worker 内加载；构建产物带有 WASM，不访问 CDN。 */
export function hgOpenScanCV() {
  hgRuntime ??= new Promise((resolve, reject) => {
    // Emscripten 返回带有 then 的模块本身。外层对象防止 Promise 再次把已初始化模块当作 thenable 展开。
    if (typeof hgOpenCVModule.Mat === "function") resolve({ cv: hgOpenCVModule });
    else if (typeof hgOpenCVModule.then === "function") hgOpenCVModule.then((cv) => resolve({ cv }), reject);
    else hgOpenCVModule.onRuntimeInitialized = () => resolve({ cv: hgOpenCVModule });
  }).then(({ cv }) => {
    if (!cv.getBuildInformation().includes(`General configuration for OpenCV ${HG_SCAN_CV_BUILD} `)) {
      throw new Error("OpenCV 运行版本与离线包不匹配。");
    }
    hgCheckScanCVPixels(cv);
    return { cv };
  });
  return hgRuntime;
}

/** 对取景和静态照片使用同一排序。每条边须有覆盖且内外亮度不同，避免把页内表格当纸边。 */
export function hgDetectScanCV(cv, image) {
  if (Math.min(image.width, image.height) < 32) return { corners: null, issue: "corners", stable: false };
  const scope = [];
  const keep = (mat) => { scope.push(mat); return mat; };
  try {
    const rgba = keep(cv.matFromImageData(image));
    const gray = keep(new cv.Mat());
    const edges = keep(new cv.Mat());
    const kernel = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
    const contours = keep(new cv.MatVector());
    const hierarchy = keep(new cv.Mat());
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    const blur = keep(new cv.Mat());
    const polygon = keep(new cv.Mat());
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
    const { width, height } = image;
    const frameArea = width * height;
    const candidates = [];
    for (const [low, high] of [[45, 135], [12, 36]]) {
      cv.Canny(blur, edges, low, high);
      cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kernel);
      cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
      for (let index = 0; index < contours.size(); index++) {
        const curve = contours.get(index);
        try {
          const area = Math.abs(cv.contourArea(curve)) / frameArea;
          if (area < 0.10 || area > 0.96) continue;
          const perimeter = cv.arcLength(curve, true);
          for (const epsilon of [0.015, 0.023, 0.032]) {
            cv.approxPolyDP(curve, polygon, epsilon * perimeter, true);
            if (polygon.rows !== 4 || !cv.isContourConvex(polygon)) continue;
            const points = Array.from({ length: 4 }, (_, corner) => [
              polygon.data32S[corner * 2] / (width - 1), polygon.data32S[corner * 2 + 1] / (height - 1),
            ]);
            const corners = hgOrderScanCorners(points, width, height);
            if (!corners) continue;
            hgKeepScanCandidate(candidates, hgScoreScanQuad(gray.data, width, height, corners));
            break;
          }
        } finally {
          curve.delete();
        }
      }
      if (candidates[0]?.score >= 0.67) break;
    }
    // 亮度分区补足闭合轮廓不足的白纸、暗纸；同样须通过四条边的证据门槛。
    if (!candidates.length) {
      const region = hgDetectScanEdges(image);
      if (region.corners) hgKeepScanCandidate(candidates, hgScoreScanQuad(gray.data, width, height, region.corners));
    }
    const [best, second] = candidates;
    if (!best || (second && best.score - second.score < 0.06)) return { corners: null, issue: "corners", stable: false };
    const issue = best.area < 0.45 ? "far" : hgScanPaperQuality(gray.data, width, height, best.corners);
    return { ...best, issue, stable: !issue && best.score >= 0.67 && best.area <= 0.92 };
  } finally {
    scope.reverse().forEach((mat) => mat.delete());
  }
}

/** 以质心建立屏幕顺时针顺序，用源像素中的上边定位首角。 */
function hgOrderScanCorners(points, width, height) {
  const [cx, cy] = points.reduce(([cx, cy], [x, y]) => [cx + x / 4, cy + y / 4], [0, 0]);
  const sorted = [...points].sort(([x, y], [a, b]) => Math.atan2(y - cy, x - cx) - Math.atan2(b - cy, a - cx));
  let top = -1;
  let topCenter = 1;
  for (const [index, [x, y]] of sorted.entries()) {
    const [nx, ny] = sorted[(index + 1) % 4];
    const center = (y + ny) / 2;
    if ((nx - x) * width > 0.7 * Math.abs(ny - y) * height && center < topCenter) {
      top = index;
      topCenter = center;
    }
  }
  if (top < 0) return null;
  const corners = [...sorted.slice(top), ...sorted.slice(0, top)];
  return hgCheckQuad(corners) ? corners : null;
}

/** 对应角点近邻视为同一页面，避免 Canny 的内外双线造成候选竞争。最多保留八个不同候选。 */
function hgKeepScanCandidate(candidates, candidate) {
  if (!candidate) return;
  const duplicate = candidates.findIndex(({ corners }) => corners.every(([x, y], index) =>
    Math.hypot(x - candidate.corners[index][0], y - candidate.corners[index][1]) < 0.025));
  if (duplicate >= 0) {
    if (candidates[duplicate].score >= candidate.score) return;
    candidates.splice(duplicate, 1);
  }
  candidates.push(candidate);
  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 8) candidates.pop();
}

/** 在轮廓法线两侧采样，要求四边都能将纸面与背景分开；评分是排序依据。 */
function hgScoreScanQuad(gray, width, height, corners) {
  const margin = Math.min(...corners.flatMap(([x, y]) => [x, y, 1 - x, 1 - y]));
  const step = Math.max(3, 0.014 * Math.min(width, height));
  if (margin < Math.max(0.015, (step + 0.5) / Math.min(width - 1, height - 1))) return null;
  const points = corners.map(([x, y]) => [x * (width - 1), y * (height - 1)]);
  const sample = (x, y) => gray[Math.round(y) * width + Math.round(x)];
  let area = 0, support = 0, contrast = 0, rightAngles = 0;
  const polarities = [];
  for (let index = 0; index < 4; index++) {
    const [x, y] = points[index];
    const [u, v] = points[(index + 1) % 4];
    const [lastX, lastY] = points[(index + 3) % 4];
    const dx = u - x, dy = v - y, length = Math.hypot(dx, dy);
    const sine = (dx * (lastY - y) - dy * (lastX - x)) / (length * Math.hypot(lastX - x, lastY - y));
    if (sine < 0.35 || length < 0.09 * Math.min(width, height)) return null;
    rightAngles += sine / 4;
    area += (x * v - y * u) / (2 * (width - 1) * (height - 1));
    const nx = -dy / length * step, ny = dx / length * step;
    let positive = 0, negative = 0, difference = 0;
    for (let i = 0; i < 20; i++) {
      const t = 0.1 + i * 0.8 / 19;
      const sx = x + dx * t, sy = y + dy * t;
      const delta = sample(sx + nx, sy + ny) - sample(sx - nx, sy - ny);
      if (delta >= 6) positive++;
      if (delta <= -6) negative++;
      difference += Math.min(45, Math.abs(delta));
    }
    const edgeSupport = Math.max(positive, negative) / 20;
    if (edgeSupport < 0.60) return null;
    polarities.push(positive >= negative);
    support += edgeSupport / 4;
    contrast += difference / 80;
  }
  if (area < 0.10 || area > 0.96 || !polarities.every((direction) => direction === polarities[0])) return null;
  const score = 0.30 * Math.min(1, area / 0.65) + 0.35 * support * Math.min(1, contrast / 16) +
    0.20 * rightAngles + 0.15 * Math.min(1, margin / 0.08);
  return score >= 0.47 ? { corners, area, score } : null;
}

/** 清晰度只采样四角内部的正文区，空白页不凭外边框触发自动拍摄。 */
function hgScanPaperQuality(gray, width, height, corners) {
  const [a, b, c, d] = corners;
  let detail = 0, highlights = 0;
  for (let row = 0; row < 40; row++) {
    const v = 0.12 + row * 0.76 / 39;
    for (let col = 0; col < 48; col++) {
      const u = 0.12 + col * 0.76 / 47;
      const x = Math.round(((1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0])) * (width - 1));
      const y = Math.round(((1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1])) * (height - 1));
      const i = y * width + x;
      detail += Math.abs(4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width]);
      if (gray[i] >= 254) highlights++;
    }
  }
  const sharpness = detail / 1920;
  return highlights >= 768 && highlights <= 1632 && sharpness < 5 ? "glare" : sharpness < 2.8 ? "blur" : "";
}

/** 把透视、输出尺寸和旋转合成一次 OpenCV 重采样；对透明图先预乘 Alpha，避免边缘染色。 */
export function hgWarpScanCV(cv, source, output, corners, rotation) {
  const scope = [];
  const keep = (mat) => { scope.push(mat); return mat; };
  try {
    const src = keep(cv.matFromImageData(source));
    const dest = keep(new cv.Mat());
    const sourcePoints = keep(cv.matFromArray(4, 1, cv.CV_32FC2,
      corners.flatMap(([x, y]) => [x * (source.width - 1), y * (source.height - 1)])));
    const destCorners = [[0, 0], [output.width - 1, 0], [output.width - 1, output.height - 1], [0, output.height - 1]];
    const destPoints = keep(cv.matFromArray(4, 1, cv.CV_32FC2, hgRotations[rotation].flatMap((index) => destCorners[index])));
    const transform = keep(cv.getPerspectiveTransform(sourcePoints, destPoints));
    let transparent = false;
    const input = src.data;
    for (let index = 0; index < input.length; index += 4) {
      const alpha = input[index + 3] / 255;
      if (alpha === 1) continue;
      transparent = true;
      for (let channel = 0; channel < 3; channel++) input[index + channel] = Math.round(input[index + channel] * alpha);
    }
    cv.warpPerspective(src, dest, transform, new cv.Size(output.width, output.height), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
    output.data.set(dest.data);
    if (transparent) {
      for (let index = 0; index < output.data.length; index += 4) {
        const alpha = output.data[index + 3] / 255;
        if (alpha === 0 || alpha === 1) continue;
        for (let channel = 0; channel < 3; channel++) output.data[index + channel] /= alpha;
      }
    }
  } finally {
    scope.reverse().forEach((mat) => mat.delete());
  }
}

/** 四个色标验证旋转映射与实际插值，再验证灰阶和自适应二值化写回像素。 */
function hgCheckScanCVPixels(cv) {
  const source = new ImageData(64, 64);
  const colors = [[230, 30, 20], [25, 210, 50], [80, 50, 220], [230, 210, 40]];
  for (let y = 0, i = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++, i += 4) {
      const color = colors[y < 32 ? Number(x >= 32) : 3 - Number(x >= 32)];
      source.data[i] = color[0];
      source.data[i + 1] = color[1];
      source.data[i + 2] = color[2];
      source.data[i + 3] = 255;
    }
  }
  const output = new ImageData(42, 48);
  hgWarpScanCV(cv, source, output, [[0.12, 0.1], [0.9, 0.14], [0.85, 0.9], [0.08, 0.88]], 90);
  const samples = [0, 41, 42 * 48 - 1, 42 * 47];
  if (!samples.every((pixel, i) => colors[(i + 3) % 4].every((v, ch) => output.data[pixel * 4 + ch] === v))) {
    throw new Error("OpenCV 透视像素自检失败。");
  }
  hgEnhanceScanCV(cv, output, hgScanRecipe({ mode: "gray", strength: 0, sharpen: 0 }), false);
  if (output.data[0] === colors[3][0] || output.data[0] !== output.data[2]) throw new Error("OpenCV 灰度自检失败。");
  hgEnhanceScanCV(cv, output, hgScanRecipe({ mode: "bw", strength: 0 }), false);
  const values = new Set(output.data.filter((_, i) => i % 4 === 0));
  if (values.size !== 2 || !values.has(0) || !values.has(255)) throw new Error("OpenCV 黑白自检失败。");
}

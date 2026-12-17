import hgOpenCVModule from "@techstark/opencv-js";
import { hgCheckQuad } from "./hg_scan_geometry.js";
import { hgDetectScanEdges } from "./hg_scan_edges.js";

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
  });
  return hgRuntime;
}

/** 对同一静态图或取景帧使用 Canny 闭合轮廓与亮度区域双路寻找四角。 */
export async function hgDetectScanCV(image) {
  const { cv } = await hgOpenScanCV();
  const region = hgDetectScanEdges(image); // 独立亮度候选和正文清晰度证据。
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
    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
    cv.Canny(gray, edges, 45, 135);
    cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kernel);
    cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    let best = null;
    const frameArea = image.width * image.height; // 采样画布的像素面积。
    for (let index = 0; index < contours.size(); index++) {
      const curve = contours.get(index);
      const polygon = new cv.Mat();
      try {
        const area = Math.abs(cv.contourArea(curve)) / frameArea;
        if (area < 0.18 || area > 0.95 || (best && area <= best.area)) continue;
        cv.approxPolyDP(curve, polygon, 0.02 * cv.arcLength(curve, true), true);
        if (polygon.rows !== 4 || !cv.isContourConvex(polygon)) continue;
        const points = Array.from({ length: 4 }, (_, corner) => [
          polygon.data32S[corner * 2] / (image.width - 1), polygon.data32S[corner * 2 + 1] / (image.height - 1),
        ]);
        const corners = hgOrderScanCorners(points);
        if (corners) best = { corners, area };
      } finally {
        polygon.delete();
        curve.delete();
      }
    }
    if (!best) return { ...region, stable: false };
    const agreed = region.corners && best.corners.every(([x, y], index) =>
      Math.hypot(x - region.corners[index][0], y - region.corners[index][1]) < 0.05);
    // 两路差异明显时允许人工选择，但不可由单路结果触发自动快门。
    return { corners: best.corners, area: best.area, issue: agreed ? region.issue : "corners",
      stable: !!agreed && region.stable && best.area >= 0.45 && best.area <= 0.92 };
  } finally {
    scope.reverse().forEach((mat) => mat.delete());
  }
}

/** 以质心建立屏幕顺时针顺序，以实际朝右的上边定位首角；不使用 x+y 猜点。 */
function hgOrderScanCorners(points) {
  if (points.some(([x, y]) => Math.min(x, y, 1 - x, 1 - y) < 0.015)) return null;
  const [cx, cy] = points.reduce(([cx, cy], [x, y]) => [cx + x / 4, cy + y / 4], [0, 0]);
  const sorted = [...points].sort(([x, y], [a, b]) => Math.atan2(y - cy, x - cx) - Math.atan2(b - cy, a - cx));
  let top = -1;
  let topCenter = 1;
  for (const [index, [x, y]] of sorted.entries()) {
    const [nx, ny] = sorted[(index + 1) % 4];
    const center = (y + ny) / 2;
    if (nx - x >= Math.max(Math.abs(ny - y), 0.08) && center < topCenter) {
      top = index;
      topCenter = center;
    }
  }
  if (top < 0) return null;
  const corners = [...sorted.slice(top), ...sorted.slice(0, top)];
  return hgCheckQuad(corners) ? corners : null;
}

/** 把透视、输出尺寸和旋转合成一次 OpenCV 重采样；对透明图先预乘 Alpha，避免边缘染色。 */
export async function hgWarpScanCV(source, output, corners, rotation) {
  const { cv } = await hgOpenScanCV();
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

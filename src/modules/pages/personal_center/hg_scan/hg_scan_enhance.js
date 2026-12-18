import { hgUnit } from "./hg_scan_geometry.js";
import { hgScanUsesPaper } from "./hg_scan_recipes.js";

/** 先合成白纸再测量光照，避免透明区域的隐藏 RGB 被当成阴影或笔迹。 */
export function hgFlattenScanPixels(data) {
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] === 255) continue;
    const alpha = data[index + 3] / 255;
    const white = 255 * (1 - alpha);
    data[index] = Math.round(data[index] * alpha + white);
    data[index + 1] = Math.round(data[index + 1] * alpha + white);
    data[index + 2] = Math.round(data[index + 2] * alpha + white);
    data[index + 3] = 255;
  }
}

/** 形态学闭运算补齐细字后平滑；只保留降采样光照场，不再分配整页背景。 */
function hgScanLightField(cv, gray, keep) {
  const scale = Math.min(1, 768 / Math.max(gray.cols, gray.rows));
  const width = Math.max(2, Math.round(gray.cols * scale));
  const height = Math.max(2, Math.round(gray.rows * scale));
  const radius = Math.max(1, Math.round(Math.min(width, height) * 0.015));
  const field = keep(new cv.Mat());
  const kernel = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(radius * 2 + 1, radius * 2 + 1)));
  cv.resize(gray, field, new cv.Size(width, height), 0, 0, cv.INTER_AREA);
  cv.morphologyEx(field, field, cv.MORPH_CLOSE, kernel);
  cv.GaussianBlur(field, field, new cv.Size(0, 0), Math.max(0.8, radius * 0.8));
  return field;
}

/** scan-cv-v1：只对亮度加有限偏移，彩笔保留 RGB 通道差；黑白是显式的破坏性呈现。 */
export function hgEnhanceScanCV(cv, pixels, recipe, flatten) {
  const { mode, strength, sharpen, brightness, contrast } = recipe;
  const { data, width, height } = pixels;
  const paper = hgScanUsesPaper(mode);
  if (paper || flatten) hgFlattenScanPixels(data);
  if (mode === "original" || (mode === "photo" && !sharpen && !brightness && !contrast)) return { colorMarks: false };

  const scope = [];
  const keep = (mat) => { scope.push(mat); return mat; };
  try {
    const gray = keep(new cv.Mat());
    const rgba = cv.matFromImageData(pixels);
    try {
      cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    } finally {
      rgba.delete();
    }
    const field = paper && strength ? hgScanLightField(cv, gray, keep) : null;
    const soft = sharpen ? keep(new cv.Mat()) : null;
    if (soft) {
      const sigma = Math.max(0.5, Math.min(1.6, Math.max(width, height) / 1800));
      cv.GaussianBlur(gray, soft, new cv.Size(sigma <= 0.9 ? 3 : 5, sigma <= 0.9 ? 3 : 5), sigma);
    }
    const light = gray.data;
    const smooth = soft?.data;
    const background = field?.data;
    const fieldWidth = field?.cols ?? 1;
    const fieldHeight = field?.rows ?? 1;
    const exam = mode === "exam";
    const mono = mode === "gray" || mode === "bw";
    let colorMarks = false;
    let limited = 0; // 背景重度不足的像素数；仅作提醒，不作为内容通过的判定。
    for (let y = 0, pixel = 0, index = 0; y < height; y++) {
      const fy = y * (fieldHeight - 1) / (height - 1);
      const row = Math.floor(fy);
      const lower = Math.min(row + 1, fieldHeight - 1);
      const dy = fy - row;
      for (let x = 0; x < width; x++, pixel++, index += 4) {
        const r = data[index], g = data[index + 1], b = data[index + 2];
        const high = Math.max(r, g, b), low = Math.min(r, g, b);
        const chroma = high - low;
        const value = light[pixel];
        const colorProtection = hgUnit(1 - chroma / 36) * (data[index + 3] / 255);
        if (chroma >= 36 && data[index + 3] > 240) colorMarks = true;
        let delta = 0;
        if (background) {
          const fx = x * (fieldWidth - 1) / (width - 1);
          const col = Math.floor(fx);
          const right = Math.min(col + 1, fieldWidth - 1);
          const dx = fx - col;
          const above = (1 - dx) * background[row * fieldWidth + col] + dx * background[row * fieldWidth + right];
          const below = (1 - dx) * background[lower * fieldWidth + col] + dx * background[lower * fieldWidth + right];
          const base = (1 - dy) * above + dy * below;
          const gain = Math.max(0, Math.min(0.45, 240 / Math.max(base, 32) - 1));
          const ink = hgUnit((value - 64) / 105) * (1 - (exam ? 0.8 : 0.55) * hgUnit((base - value) / 32));
          delta = value * gain * strength * ink * colorProtection;
          if (base < 128) limited++;
        }
        if (smooth) {
          const edge = value - smooth[pixel];
          if (Math.abs(edge) >= 3) delta += Math.max(-9, Math.min(9, edge * sharpen)) * (mono ? 1 : colorProtection);
        }
        delta += 24 * brightness + 0.22 * contrast * (value - 128);
        if (mono) {
          const adjusted = Math.round(Math.max(0, Math.min(255, value + delta)));
          if (mode === "bw") light[pixel] = adjusted;
          data[index] = data[index + 1] = data[index + 2] = adjusted;
        } else {
          // 相同的偏移量保留通道差，任何通道都不会被增强推到饱和之外。
          const adjusted = Math.round(Math.max(-low, Math.min(255 - high, delta)));
          data[index] = r + adjusted;
          data[index + 1] = g + adjusted;
          data[index + 2] = b + adjusted;
        }
      }
    }
    if (mode === "bw") {
      const mask = keep(new cv.Mat());
      const block = Math.max(3, Math.min(61, Math.round(Math.min(width, height) * 0.031) | 1));
      cv.adaptiveThreshold(gray, mask, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, 9);
      const binary = mask.data;
      for (let i = 0; i < binary.length; i++) data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = binary[i];
    }
    return { colorMarks, limited: limited > width * height * 0.15 };
  } finally {
    scope.reverse().forEach((mat) => mat.delete());
  }
}

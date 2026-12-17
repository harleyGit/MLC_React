import { hgCheckQuad } from "./hg_scan_geometry.js";

/** 单行每个连通区仅留两端，单调链求凸包后去掉最不显著的顶点。 */
function hgFitOutline(left, right, width, height) {
  const points = [];
  for (let y = 0; y < height; y++) {
    if (left[y] > right[y]) continue;
    points.push([left[y], y]);
    if (right[y] !== left[y]) points.push([right[y], y]);
  }
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (ordered) => {
    const chain = [];
    for (const point of ordered) {
      while (chain.length >= 2 && cross(chain.at(-2), chain.at(-1), point) <= 0) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  const hull = [...half(points), ...half(points.reverse())];
  if (hull.length < 4) return null;
  while (hull.length > 4) {
    let least = Infinity;
    let remove = -1;
    for (let index = 0; index < hull.length; index++) {
      const change = cross(hull.at(index - 1), hull[index], hull[(index + 1) % hull.length]);
      if (change < least) {
        least = change;
        remove = index;
      }
    }
    hull.splice(remove, 1);
  }
  // 找朝右的上边；严重旋转或近似菱形时保留全图交给手动确认。
  const corners = hull.map(([x, y]) => [x / (width - 1), y / (height - 1)]);
  let top = -1;
  let topCenter = 1;
  for (let index = 0; index < 4; index++) {
    const [x, y] = corners[index];
    const [u, v] = corners[(index + 1) % 4];
    if (u - x < Math.abs(v - y) || u - x < 0.08 || (v + y) / 2 >= topCenter) continue;
    topCenter = (v + y) / 2;
    top = index;
  }
  if (top < 0) return null;
  const ordered = [...corners.slice(top), ...corners.slice(0, top)];
  if (!hgCheckQuad(ordered) || ordered.some(([x, y]) => Math.min(x, y, 1 - x, 1 - y) < 0.015)) return null;
  const area = ordered.reduce((sum, [x, y], index) => {
    const [u, v] = ordered[(index + 1) % 4];
    return sum + x * v - y * u;
  }, 0) / 2;
  return area >= 0.18 && area <= 0.95 ? { corners: ordered, area } : null;
}

/** 分离亮纸/暗纸两个方向的最大连通区，候选须远离画面边缘且具有稳定的轮廓填充率。 */
function hgRegionCandidate(gray, width, height, threshold, bright) {
  const size = width * height;
  const seen = new Uint8Array(size);
  const queue = new Int32Array(size); // 有界在检测画布，任一像素至多入队一次。
  const left = new Int16Array(height);
  const right = new Int16Array(height);
  const visit = (index, tail) => {
    if (seen[index]) return tail;
    seen[index] = 1;
    if ((gray[index] >= threshold) === bright) queue[tail++] = index;
    return tail;
  };
  let best = null;
  for (let index = 0; index < size; index++) {
    let tail = visit(index, 0);
    if (!tail) continue;
    left.fill(width);
    right.fill(-1);
    for (let head = 0; head < tail; head++) {
      const current = queue[head];
      const x = current % width;
      const y = (current - x) / width;
      left[y] = Math.min(left[y], x);
      right[y] = Math.max(right[y], x);
      if (x) tail = visit(current - 1, tail);
      if (x + 1 < width) tail = visit(current + 1, tail);
      if (y) tail = visit(current - width, tail);
      if (y + 1 < height) tail = visit(current + width, tail);
    }
    if (tail < size * 0.12 || tail > size * 0.95) continue;
    const outline = hgFitOutline(left, right, width, height);
    if (!outline) continue;
    const fill = tail / (size * outline.area);
    if (fill < 0.66 || fill > 1.15) continue;
    const score = outline.area * Math.min(fill, 1);
    if (!best || score > best.score) best = { ...outline, score };
  }
  return best;
}

/** 仅给出候选和保守的模糊/反光提示；阈值依采样画布，仍须在真实设备校准。 */
export function hgDetectScanEdges({ data, width, height }) {
  const gray = new Uint8Array(width * height);
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let index = 0, pos = 0; index < gray.length; index++, pos += 4) {
    const value = data[pos + 3] < 16 ? 255 : (77 * data[pos] + 150 * data[pos + 1] + 29 * data[pos + 2]) >> 8;
    gray[index] = value;
    total += value;
    histogram[value]++;
  }
  let weight = 0;
  let sum = 0;
  let greatest = 0;
  let threshold = 128;
  for (let value = 0; value < 255; value++) {
    weight += histogram[value];
    sum += histogram[value] * value;
    if (!weight || weight === gray.length) continue;
    const other = gray.length - weight;
    const separation = weight * other * (sum / weight - (total - sum) / other) ** 2;
    if (separation > greatest) {
      greatest = separation;
      threshold = value + 1;
    }
  }
  const light = hgRegionCandidate(gray, width, height, threshold, true);
  const dark = hgRegionCandidate(gray, width, height, threshold, false);
  const best = !dark || (light && light.score >= dark.score) ? light : dark;
  const ambiguous = light && dark && Math.abs(light.score - dark.score) < 0.08;
  if (!best || ambiguous) return { corners: null, issue: "corners", stable: false };

  // 在候选内部正文区采样，不以纸的外边缘充当清晰正文。
  let sourceDetail = 0;
  let count = 0;
  let highlights = 0;
  const x1 = Math.ceil(Math.max(best.corners[0][0], best.corners[3][0]) * width + width * 0.05);
  const x2 = Math.floor(Math.min(best.corners[1][0], best.corners[2][0]) * width - width * 0.05);
  const y1 = Math.ceil(Math.max(best.corners[0][1], best.corners[1][1]) * height + height * 0.05);
  const y2 = Math.floor(Math.min(best.corners[2][1], best.corners[3][1]) * height - height * 0.05);
  for (let y = y1; y < y2; y += 3) {
    for (let x = x1; x < x2; x += 3) {
      const index = y * width + x;
      sourceDetail += Math.abs(gray[index] * 4 - gray[index - 1] - gray[index + 1] - gray[index - width] - gray[index + width]);
      if (gray[index] === 255) highlights++;
      count++;
    }
  }
  const reflection = count > 0 && highlights / count > 0.4 && highlights / count < 0.85 && sourceDetail / count < 5;
  const blurry = !count || sourceDetail / count < 2.8;
  const issue = reflection ? "glare" : blurry ? "blur" : "";
  return { corners: best.corners, area: best.area, issue, stable: !issue && best.area >= 0.45 && best.area <= 0.92 };
}

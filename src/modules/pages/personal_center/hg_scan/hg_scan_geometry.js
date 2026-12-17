/** 全幅四角，方向归一后以像素中心计，左上开始顺时针。每次返回可独立编辑的副本。 */
export function hgFullQuad() {
  return [[0, 0], [1, 0], [1, 1], [0, 1]];
}

/** 校验范围、最短边、凸性、方向和面积。按设计包 reference/scan-core.mjs 的约束。 */
export function hgCheckQuad(corners) {
  if (!Array.isArray(corners) || corners.length !== 4 ||
      !corners.every((point) => Array.isArray(point) && point.length === 2 &&
        point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1))) return false;
  let area = 0; // 归一化坐标中的二倍有向面积；屏幕 Y 轴向下。
  for (let index = 0; index < 4; index++) {
    const [x, y] = corners[index]; // 当前角点。
    const [a, b] = corners[(index + 1) % 4]; // 下一角点。
    const [c, d] = corners[(index + 2) % 4]; // 用相邻两边判断凸性。
    if (Math.hypot(a - x, b - y) < 0.01 || (a - x) * (d - b) - (b - y) * (c - a) <= 1e-8) return false;
    area += x * b - y * a;
  }
  return area >= 0.01;
}

/** 将视口 CSS 像素逆变换到原图。transform 是预览盒到输入坐标的二维仿射矩阵，可含平移、缩放和旋转。 */
export function hgPointerToUV({
  x, y, width, height, boxWidth, boxHeight, fit = "contain", mirror = false, transform, clamp = false,
}) {
  if (![x, y, width, height, boxWidth, boxHeight].every(Number.isFinite) ||
      width < 2 || height < 2 || boxWidth <= 0 || boxHeight <= 0 || !["contain", "cover"].includes(fit)) return null;
  if (transform) {
    const [a, b, c, d, offsetX, offsetY] = transform; // CSS matrix(a,b,c,d,tx,ty) 顺序。
    const det = a * d - b * c; // 行列式为零时无法回映。
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12 || !Number.isFinite(offsetX + offsetY)) return null;
    const localX = x - offsetX;
    const localY = y - offsetY;
    x = (d * localX - c * localY) / det;
    y = (a * localY - b * localX) / det;
  }
  if (!clamp && (x < 0 || y < 0 || x > boxWidth || y > boxHeight)) return null;
  const scale = (fit === "cover" ? Math.max : Math.min)(boxWidth / width, boxHeight / height);
  const px = (x - (boxWidth - width * scale) / 2) / scale;
  const py = (y - (boxHeight - height * scale) / 2) / scale;
  if (!clamp && (px < 0 || py < 0 || px > width || py > height)) return null;
  const u = hgUnit((px - 0.5) / (width - 1));
  return [mirror ? 1 - u : u, hgUnit((py - 0.5) / (height - 1))];
}

/** 把归一化坐标限制在闭区间 [0,1]。 */
export function hgUnit(value) {
  return Math.min(1, Math.max(0, value));
}

/** 由已校验的四角计算单位方形到源四边形的逆采样单应性；最后一个系数隐含为 1。 */
export function hgProjectQuad(corners) {
  if (!hgCheckQuad(corners)) throw new Error("四角须从左上开始顺时针围成有效区域。");
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners;
  const ax = x1 - x2;
  const ay = y1 - y2;
  const bx = x3 - x2;
  const by = y3 - y2;
  const cx = x0 - x1 + x2 - x3;
  const cy = y0 - y1 + y2 - y3;
  const det = ax * by - bx * ay;
  const g = (cx * by - bx * cy) / det;
  const h = (ax * cy - cx * ay) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}

/** 依对边像素长度估算矫正尺寸，再应用裁切后的顺时针旋转；不为纸型强拉伸。 */
export function hgScanDimensions(page) {
  const { corners, width, height, rotation } = page; // 方向归一像素尺寸与裁切配方。
  const distance = (a, b) => Math.hypot((a[0] - b[0]) * (width - 1), (a[1] - b[1]) * (height - 1));
  const [a, b, c, d] = corners;
  const w = Math.max(2, Math.min(width + height, Math.round(Math.max(distance(a, b), distance(d, c))) + 1));
  const h = Math.max(2, Math.min(width + height, Math.round(Math.max(distance(a, d), distance(b, c))) + 1));
  return rotation % 180 ? [h, w] : [w, h];
}

/** 标准纸型短边和长边，单位 mm；source 与 custom 由页数据决定。 */
export const HG_SCAN_PAPER_MM = Object.freeze({
  A4: [210, 297], A3: [297, 420], B5: [176, 250], "JIS B5": [182, 257], Letter: [215.9, 279.4],
});

/** 返回 PDF 页面点数。原比例采用估算 200 ppi，自定义纸型按用户给定方向。 */
export function hgPaperPoints(paper, width, height, custom) {
  if (paper === "source") return [width * 72 / 200, height * 72 / 200];
  if (paper === "custom") return custom.map((mm) => mm * 72 / 25.4);
  const size = HG_SCAN_PAPER_MM[paper] ?? HG_SCAN_PAPER_MM.A4; // 缺省纸型为 A4，由图像比例决定横竖。
  return (width > height ? [...size].reverse() : size).map((mm) => mm * 72 / 25.4);
}

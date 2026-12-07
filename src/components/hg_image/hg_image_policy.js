/**
 * @typedef {Object} HGImageFocalPoint
 * @property {number} [x=0.5] 水平焦点，0 为左边，1 为右边；越界值截到 0～1。
 * @property {number} [y=0.5] 垂直焦点，0 为顶部，1 为底部；越界值截到 0～1。
 */

/**
 * @typedef {Object} HGImageSource
 * @property {string} url 原图或唯一可用资源地址；缺失时显示占位，不猜测资源路径。
 * @property {string} [assetId] 媒体资源 ID；缺省时使用地址和缩略图候选识别资源变更。
 * @property {number} [width] 原图宽度（px）；未知、省略或非正数时自动策略不裁剪。
 * @property {number} [height] 原图高度（px）；未知、省略或非正数时自动策略不裁剪。
 * @property {Record<number, string>} [variants] 宽度（真实像素）到同一资源缩略图 URL；缺省/空对象使用原图。
 * @property {'auto'|'contain'|'cover'} [fit='auto'] 显式 contain/cover 优先于自动判断；管理/审核始终 contain。
 * @property {HGImageFocalPoint} [focalPoint] 缺省或无有效坐标时以图片中心为锚点。
 */

/** 普通商品只在近方图且允许裁剪时采用 cover；未知尺寸、管理和审核一律完整展示。 */
export function hgResolveImageFit(hgImage, hgMode) {
  if (hgMode === "management" || hgMode === "review") return "contain";
  if (hgImage?.fit === "cover" || hgImage?.fit === "contain") return hgImage.fit;
  const { width, height } = hgImage ?? {}; // 未提供可信正数尺寸时不依赖浏览器下载后改布局。
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return "contain";
  const hgRatio = width / height; // 横纵比无单位；两端均含在近方图区间内。
  return hgRatio >= 0.8 && hgRatio <= 1.25 ? "cover" : "contain";
}

/** 将资源焦点转换为 object-position 百分比；缺省沿用中心点。 */
export function hgResolveImagePosition(hgFocalPoint) {
  const hgPercent = (hgValue) => (Number.isFinite(hgValue) ? Math.min(1, Math.max(0, hgValue)) : 0.5) * 100;
  return `${hgPercent(hgFocalPoint?.x)}% ${hgPercent(hgFocalPoint?.y)}%`;
}

/** 列表资源只接受根相对路径和 HTTP(S)；不接收内嵌、带凭据或协议不明的地址。 */
export function hgImageUrl(hgValue) {
  const hgUrl = typeof hgValue === "string" ? hgValue.trim() : ""; // 空地址不会发起任何图片请求。
  if (!hgUrl || /[\s\\]/.test(hgUrl)) return "";
  if (hgUrl.startsWith("/") && !hgUrl.startsWith("//")) return hgUrl;
  if (!/^https?:\/\//i.test(hgUrl)) return "";
  try {
    const hgParsed = new URL(hgUrl); // 验证绝对地址，不重写可能包含签名的路径和查询参数。
    return hgParsed.hostname && !hgParsed.username && !hgParsed.password ? hgUrl : "";
  } catch {
    return "";
  }
}

/** 构造浏览器可解析的 srcSet；每个有效像素宽度只取一个候选，不把逗号注入候选分隔符。 */
export function hgImageSrcSet(hgVariants) {
  if (!hgVariants || typeof hgVariants !== "object" || Array.isArray(hgVariants)) return "";
  return Object.entries(hgVariants)
    .filter(([hgWidth]) => /^[1-9]\d*$/.test(hgWidth) && Number.isSafeInteger(Number(hgWidth)))
    .sort(([hgLeft], [hgRight]) => Number(hgLeft) - Number(hgRight))
    .flatMap(([hgWidth, hgCandidate]) => {
      const hgUrl = hgImageUrl(hgCandidate); // 不合法的候选不影响原图或其他缩略图。
      return hgUrl && !hgUrl.includes(",") ? [`${hgUrl} ${hgWidth}w`] : [];
    })
    .join(", ");
}

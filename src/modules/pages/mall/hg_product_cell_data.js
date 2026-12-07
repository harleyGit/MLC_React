import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";

/** 少量商品随页面自然排版；较长的商家页限制可视高度，使用 CollectionView 的变高复用池。 */
export function hgMerchantProductViewport(hgCount) {
  return hgCount > 4 ? "min(64dvh, 36rem)" : undefined;
}

/**
 * 适配列表已有的 imageURLs 或已发布 SKU 的 imageURL。可选 mainImage 只能为同一图片补充元数据；
 * 不访问待审/草稿接口，也不将其它资源的缩略图、尺寸或焦点套用到选中的 SKU。
 * @returns {import("../../../components/hg_image/hg_image_policy.js").HGImageSource|null}
 */
export function hgProductImage(hgProduct, hgSKU) {
  const hgSource = hgSKU?.imageURL ? hgSKU : hgProduct; // 完整选中的 SKU 主图优先，其余仍使用列表首图。
  const hgMainImage = hgSource?.mainImage; // 后端暂未提供；新协议可为同一授权资源提供结构化信息。
  const hgUrl = normalizeVideoCoverUrl(hgSource?.imageURL || hgSource?.imageURLs?.[0] || hgMainImage?.url);
  if (!hgUrl) return null;
  if (!hgMainImage || normalizeVideoCoverUrl(hgMainImage.url) !== hgUrl) return { url: hgUrl };
  const hgVariants = Object.entries(hgMainImage.variants ?? {}).map(([hgWidth, hgVariant]) =>
    [hgWidth, typeof hgVariant === "string" ? normalizeVideoCoverUrl(hgVariant) : ""]
  ); // 与原图走相同媒体路径归一化；最终格式与宽度由 HGAdaptiveImage 校验。
  return { ...hgMainImage, url: hgUrl, variants: Object.fromEntries(hgVariants) };
}

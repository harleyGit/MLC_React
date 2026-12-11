import { hgImageUrl } from "../../../../components/hg_image/hg_image_policy.js";
import { normalizeVideoCoverUrl } from "../../bilibili/hg_bili_media_url.js";

/** 读取已授权资源的原图和真实宽度候选；历史图允许没有衍生信息。 */
export function hgCommerceImageSource(hgURL, hgMedia = {}) {
  if (!hgURL) return null;
  const hgInfo = hgMedia?.[hgURL]; // 由商品发布版本提供的元数据。
  return {
    url: hgImageUrl(normalizeVideoCoverUrl(hgURL)),
    width: hgInfo?.width,
    height: hgInfo?.height,
    variants: Object.fromEntries(Object.entries(hgInfo?.variants || {}).map(([hgWidth, hgPath]) => [
      hgWidth, hgImageUrl(normalizeVideoCoverUrl(hgPath)),
    ])),
    fit: "contain",
  };
}

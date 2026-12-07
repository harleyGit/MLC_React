import React from "react";
import HGAdaptiveImage from "../hg_image/hg_adaptive_image.jsx";

const hgGridSizes = "auto, (min-width: 1440px) 16vw, (min-width: 1024px) 20vw, (min-width: 768px) 25vw, (min-width: 480px) 33vw, 50vw"; // 懒加载优先取真实盒宽，其他浏览器按列数回退。
const hgManagementSizes = "auto, (max-width: 359px) 96vw, 144px"; // 不支持 auto 时按最大桌面缩略图，或窄屏通栏宽度回退。

/**
 * 同一图片策略供消费者卡片与授权商家列表使用，组件不读取草稿或审核接口。
 * @param {object} props 商品图片展示配置。
 * @param {import("../hg_image/hg_image_policy.js").HGImageSource|null} [props.image=null] 此场景已授权的主图，缺省显示占位。
 * @param {string} [props.alt='商品主图'] 商品主图的可访问名称。
 * @param {'grid'|'management'|'review'|'masonry'} [props.mode='grid'] management/review 不裁剪。
 * @param {boolean} [props.priority=false] 为首屏少数主图请求高优先级。
 * @param {string} [props.sizes] 可覆盖主图的 HTML sizes；缺省按场景选择网格或小缩略图估算。
 * @param {string} [props.aria-label='暂无商品图片'] 图片占位的可访问名称。
 */
export default function HGProductMedia({
  image = null, // HGImageSource；缺省表示没有可展示的资源。
  alt = "商品主图", // 使用商品标题区分不同主图；缺省使用通用名称。
  mode = "grid", // management/review 保持整图；grid/masonry 按近方图策略。
  priority = false, // 默认懒加载；少数首屏关键图才开启。
  sizes = undefined, // 缺省按 mode 选取回退估算；懒加载优先由 auto 使用真实宽度。
  "aria-label": hgPlaceholderLabel = "暂无商品图片", // 空图/失败占位可访问名称。
}) {
  const hgIsManagement = mode === "management" || mode === "review"; // 管理端默认使用较小缩略图候选，不影响裁剪策略。
  return <HGAdaptiveImage image={image} alt={alt} mode={mode} priority={priority}
    sizes={sizes ?? (hgIsManagement ? hgManagementSizes : hgGridSizes)} placeholderLabel={hgPlaceholderLabel} />;
}

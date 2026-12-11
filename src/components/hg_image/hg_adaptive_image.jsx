import React from "react";
import HGIconPage from "../hg_icon/hg_icon_page.jsx";
import { hgImageSrcSet, hgImageUrl, hgResolveImageFit, hgResolveImagePosition } from "./hg_image_policy.js";
import styles from "./hg_adaptive_image.module.css";

/** 单个资源的加载状态；由外层资源 key 隔离，避免旧图片失败污染新主图。 */
class HGImageResource extends React.PureComponent {
  state = {
    hgStatus: "loading", // loading 预留骨架、loaded 展示图片、error 展示不可用占位。
    hgOriginalOnly: false, // 缩略图加载失败后只尝试一次同一资源的原图。
    hgRetryCount: 0, // 用户点击重试时重挂 img，保持原 URL 的缓存语义。
  };

  hgOnLoad = () => this.setState({ hgStatus: "loaded" });

  hgOnError = () => this.setState(({ hgOriginalOnly }) =>
    this.props.hgSrcSet && !hgOriginalOnly
      ? { hgStatus: "loading", hgOriginalOnly: true }
      : { hgStatus: "error", hgOriginalOnly }
  );
  hgRetry = () => this.setState(({ hgRetryCount }) => ({
    hgStatus: "loading", hgOriginalOnly: true, hgRetryCount: hgRetryCount + 1,
  }));

  /** 加载失败只替换图片盒，外层卡片大小和其它信息不受影响。 */
  render() {
    const { hgUrl, hgSrcSet, alt, aspectRatio, sizes, priority, placeholderLabel, hgFit, hgPosition, retry } = this.props; // 图片配置由 HGAdaptiveImage 验证并提供。
    const { hgStatus, hgOriginalOnly, hgRetryCount } = this.state;
    const hgUnavailable = !hgUrl || hgStatus === "error"; // URL 缺失直接占位，不挂载空 src 图片。
    const hgResponsive = !hgOriginalOnly && Boolean(hgSrcSet); // 原图重试不再传入失败的候选集。
    return (
      <div className={styles.frame} data-status={hgUnavailable ? "error" : hgStatus} style={{ aspectRatio }}>
        {hgUnavailable ? (
          <span className={styles.placeholder} role="img" aria-label={placeholderLabel}>
            <HGIconPage type="image-broken" />
          </span>
        ) : (
          <img
            key={`${hgOriginalOnly}-${hgRetryCount}`}
            src={hgUrl}
            srcSet={hgResponsive ? hgSrcSet : undefined}
            sizes={hgResponsive ? sizes : undefined}
            alt={alt}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            decoding="async"
            draggable={false}
            onLoad={this.hgOnLoad}
            onError={this.hgOnError}
            style={{ objectFit: hgFit, objectPosition: hgPosition }}
          />
        )}
        {hgUnavailable && hgUrl && retry && <button className={styles.retry} type="button" onClick={this.hgRetry}>重试图片</button>}
      </div>
    );
  }
}

/**
 * 公共图片盒：固定比例占位，原生 lazy/srcSet；下载与解码不参与布局计算。
 * @param {object} props 图片展示配置。
 * @param {import("./hg_image_policy.js").HGImageSource|null} [props.image=null] 资源协议，缺省显示占位。
 * @param {string} [props.alt='图片'] 可访问名称；空字符串表示装饰图片。
 * @param {'grid'|'management'|'review'|'masonry'} [props.mode='grid'] management/review 始终 contain。
 * @param {string|number} [props.aspectRatio='1 / 1'] CSS 宽高比；加载中、加载成功与失败保持同尺寸。
 * @param {string} [props.sizes='auto, 320px'] 传给 srcSet 的展示宽度；没有候选时忽略。
 * @param {boolean} [props.priority=false] 首屏少量图使用 eager/high。
 * @param {string} [props.placeholderLabel='暂无图片'] 缺图/失败时的辅助技术文案。
 * @param {boolean} [props.retry=false] 图片失败时是否允许直接重试，不能在按钮内部开启。
 * @param {boolean} [props.allowLocalPreview=false] 仅上传端自有本地对象 URL 可开启，服务端地址维持同一白名单。
 */
export default function HGAdaptiveImage({
  image = null, // 媒体资源协议 HGImageSource；null/无 URL 显示图片占位。
  alt = "图片", // 图片可访问名称；空字符串表示图片为装饰。
  mode = "grid", // 默认按网格图片策略；management/review 强制 contain，masonry 沿用网格适配。
  aspectRatio = "1 / 1", // CSS 宽高比，默认方形；不得由图片加载事件修改。
  sizes = "auto, 320px", // srcSet 的 CSS 宽度；auto 用于原生懒加载，不支持时回退 320px。
  priority = false, // 仅少数首屏关键图传 true，使用 eager/high。
  placeholderLabel = "暂无图片", // 未配置或加载失败时的可访问名称。
  retry = false, // 卡片缩略图保持默认，仅大图可开启重试操作。
  allowLocalPreview = false, // 限制本地 blob 只用于商家展示自己选择的文件。
}) {
  /** @type {import("./hg_image_policy.js").HGImageSource|null} */
  const hgImage = image; // 只读媒体描述；不存在时仍保留相同尺寸的图片盒。
  const hgUrl = allowLocalPreview && typeof hgImage?.url === "string" && hgImage.url.startsWith("blob:")
    ? hgImage.url : hgImageUrl(hgImage?.url); // 未通过校验时不向浏览器设置 src。
  const hgSrcSet = hgUrl ? hgImageSrcSet(hgImage?.variants) : ""; // 无原始资源时不读取孤立候选。
  const hgResourceKey = JSON.stringify([hgImage?.assetId, hgUrl, hgSrcSet]); // 资源/候选变更时重置加载与失败状态。
  return (
    <HGImageResource
      key={hgResourceKey}
      hgUrl={hgUrl}
      hgSrcSet={hgSrcSet}
      alt={alt}
      aspectRatio={aspectRatio}
      sizes={sizes}
      priority={priority}
      placeholderLabel={placeholderLabel}
      retry={retry}
      hgFit={hgResolveImageFit(hgImage, mode)}
      hgPosition={hgResolveImagePosition(hgImage?.focalPoint)}
    />
  );
}

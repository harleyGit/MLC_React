import React from "react";
import { hgImageSrcSet } from "../../../../components/hg_image/hg_image_policy.js";
import { hgCommerceImageSource } from "./hg_product_image_source.js";
import styles from "./hg_product_detail_content.module.css";

/** 详情长图使用真实像素尺寸预留比例；未登记尺寸的历史图自然缩放。 */
export class HGDetailContentImage extends React.PureComponent {
  state = {
    hgError: false, // 地址无法展示时显示等比例占位。
    hgOriginalOnly: false, // 衍生图加载失败后仅自动回退原图一次。
    hgAttempt: 0, // 用户重试重挂 img，不改变资源地址或缓存键。
  };

  hgRetry = () => this.setState(({ hgAttempt }) => ({ hgAttempt: hgAttempt + 1, hgError: false, hgOriginalOnly: true }));

  render() {
    const { hgSource, hgAlt, hgOnOpen } = this.props; // 解码尺寸和 URL 都来自同一张已授权资源。
    const { hgError, hgOriginalOnly, hgAttempt } = this.state;
    const hgSrcSet = hgOriginalOnly ? "" : hgImageSrcSet(hgSource?.variants);
    if (hgError || !hgSource?.url) {
      return <div className={styles.unavailable} role="status">
        无法展示：{hgAlt}{hgSource?.url && <button type="button" onClick={this.hgRetry}>重试图片</button>}
      </div>;
    }
    const hgImage = <img key={`${hgOriginalOnly}-${hgAttempt}`} src={hgSource.url} srcSet={hgSrcSet || undefined}
      sizes={hgSrcSet ? "(min-width: 1008px) 960px, 100vw" : undefined}
      width={hgSource.width} height={hgSource.height} alt={hgAlt} loading="lazy" decoding="async"
      onError={() => this.setState(hgSrcSet ? { hgOriginalOnly: true } : { hgError: true })} />;
    return hgOnOpen ? <button className={styles.imageButton} type="button" onClick={(e) => hgOnOpen(hgSource, hgAlt, e.currentTarget)}
      aria-label={`放大${hgAlt}`}>{hgImage}</button> : hgImage;
  }
}

/** 商家预览、审核和线上详情共享售后说明，说明不代表交易端已判定资格。 */
export function HGProductServiceText({ hgProduct }) {
  const hgDelivery = hgProduct.presentation?.delivery; // 历史版本及数字权益没有物流配置。
  const hgAfterSales = hgProduct.presentation?.afterSales;
  return <div className={styles.text}>
    {hgProduct.productType === "MEMBERSHIP_CARD" && <p>数字权益，通过账号领取和使用，无需物流配送。</p>}
    {hgDelivery && <p>发货地：{hgDelivery.dispatchRegion} · 预计 {hgDelivery.dispatchDays} 天内发货
      {hgDelivery.weightGram > 0 ? ` · 商品重量 ${hgDelivery.weightGram} 克` : ""}</p>}
    {hgAfterSales && <p>{hgAfterSales}</p>}
    <p>实际配送、退换货条件及服务资格以结算、订单和适用平台规则为准。</p>
  </div>;
}

/** 属性参数来自已发布展示快照，过滤隐藏项目，纯文本、不执行任何配置。 */
export function HGProductSpecifications({ hgProduct, hgResolveSource, hgOnOpen }) {
  const hgFields = (hgProduct.attributeDisplay || []).filter((hgField) => !hgField.hidden); // 预览与线上遵循同一可见性。
  const hgSource = hgResolveSource || ((hgURL) => hgCommerceImageSource(hgURL, hgProduct.presentation?.media));
  if (!hgFields.length) return <p className={styles.text}>暂无商品规格参数。</p>;
  const hgGroups = new Map(); // 组和组内参数沿用商品快照中的顺序。
  for (const hgAttr of hgFields) {
    const hgGroup = hgAttr.group || "";
    if (!hgGroups.has(hgGroup)) hgGroups.set(hgGroup, []);
    hgGroups.get(hgGroup).push(hgAttr);
  }
  const hgRenderFields = (hgRows) => <dl className={styles.parameters}>{hgRows.map((hgAttr) => <div key={hgAttr.name}>
    <dt>{hgAttr.name}</dt>
    <dd>{hgAttr.media ? hgAttr.values.map((hgURL) => <HGDetailContentImage key={hgURL} hgSource={hgSource(hgURL)}
      hgAlt={hgAttr.name} hgOnOpen={hgOnOpen} />) : <>{hgAttr.values.join("、")}{hgAttr.unit ? ` ${hgAttr.unit}` : ""}</>}</dd>
  </div>)}</dl>;
  if (hgGroups.size === 1 && hgGroups.has("")) return hgRenderFields(hgFields);
  return <div className={styles.specGroups}>{[...hgGroups].map(([hgGroup, hgRows]) => <section key={hgGroup}>
    <h3>{hgGroup || "其他商品参数"}</h3>
    {hgRenderFields(hgRows)}
  </section>)}</div>;
}

/** 安全渲染版本化 JSON 块；从不接受 HTML、内联样式字符串、外部 iframe 或事件处理器。 */
export default class HGProductDetailContent extends React.PureComponent {
  renderImage(hgURL, hgAlt) {
    const { hgProduct, hgResolveSource, hgOnOpen } = this.props;
    const hgSource = hgResolveSource ? hgResolveSource(hgURL) : hgCommerceImageSource(hgURL, hgProduct.presentation?.media);
    return <HGDetailContentImage key={hgSource?.url || hgURL} hgSource={hgSource} hgAlt={hgAlt} hgOnOpen={hgOnOpen} />;
  }

  renderBlock(hgBlock) {
    const { hgProduct, hgResolveSource, hgOnOpen, hgOnPlayVideo } = this.props; // 预览可提供本地已选择文件的解析器。
    const hgProps = hgBlock.props || {};
    const hgAlign = ["left", "center", "right"].includes(hgProps.align) ? hgProps.align : undefined;
    const hgAlt = hgProps.alt || `${hgProduct.title || "商品"}详情图`;
    switch (hgBlock.type) {
      case "heading":
        return hgProps.level === 3 ? <h3>{hgProps.text}</h3> : <h2>{hgProps.text}</h2>;
      case "paragraph":
        return <p className={styles.text} data-align={hgAlign}>{hgProps.text}</p>;
      case "image":
        return this.renderImage(hgProps.imageURL, hgAlt);
      case "image_text":
        return <div className={styles.imageText}>{this.renderImage(hgProps.imageURL, hgAlt)}
          <p className={styles.text} data-align={hgAlign}>{hgProps.text}</p></div>;
      case "image_grid":
        return <div className={styles.imageGrid}>{(hgProps.imageURLs || []).map((hgURL, hgIndex) => (
          <div key={`${hgURL}-${hgIndex}`}>{this.renderImage(hgURL, `${hgAlt} ${hgIndex + 1}`)}</div>
        ))}</div>;
      case "feature_list":
        return <ul>{(hgProps.items || []).map((hgItem, hgIndex) => <li key={`${hgIndex}-${hgItem}`}>{hgItem}</li>)}</ul>;
      case "video":
        return hgProduct.presentation?.videoSubmissionId && hgOnPlayVideo
          ? <button type="button" className={styles.videoButton} onClick={hgOnPlayVideo}>播放商品视频</button> : null;
      case "specifications":
        return <HGProductSpecifications hgProduct={hgProduct} hgResolveSource={hgResolveSource} hgOnOpen={hgOnOpen} />;
      case "service_guarantee":
        return <HGProductServiceText hgProduct={hgProduct} />;
      case "divider":
        return <hr />;
      case "spacer":
        return <div aria-hidden="true" data-height={[8, 16, 24, 32].includes(hgProps.height) ? hgProps.height : 16} className={styles.spacer} />;
      default:
        return null;
    }
  }

  render() {
    const { hgProduct } = this.props;
    const hgDocument = hgProduct.presentation?.document; // 无装修文档的历史商品仍显示原纯文本介绍。
    const hgGap = [0, 8, 16, 24, 32].includes(hgDocument?.gap) ? hgDocument.gap : 0;
    return <div className={styles.content} data-gap={hgGap}>
      {hgDocument?.schemaVersion === 1 && hgDocument.blocks?.length
        ? hgDocument.blocks.map((hgBlock) => <div key={hgBlock.blockId} className={styles.block}>{this.renderBlock(hgBlock)}</div>)
        : <p className={styles.text}>{hgProduct.description || "商家暂未填写商品详情。"}</p>}
    </div>;
  }
}

import React from "react";
import styles from "./hg_product_cell.module.css";

/**
 * 信息区只消费格式化数据；商品 ID 与审核状态不进入消费侧 DOM。
 * @param {object} props 商品信息展示配置。
 * @param {import("./hg_product_cell_contract.js").HGProductPresentation|null} [props.product=null] 展示模型；缺省不渲染。
 * @param {boolean} [props.management=false] 是否显示编号、状态和图片数量。
 * @param {React.ReactNode} [props.titleContent=null] 替换默认标题用的链接或按钮。
 */
export default function HGProductInformation({
  product = null, // HGProductPresentation；默认 null 表示没有可展示商品。
  management = false, // true 才显示 ID、审核状态和图片数量。
  titleContent = null, // 默认使用商品名称；传入原生链接或按钮时保留其键盘语义。
}) {
  if (!product) return null;
  const { productId, title, eyebrow, description, price, priceUnit, detail, imageCount, status } = product; // 字段的缺省与作用见 HGProductPresentation。
  const hgStatus = management && status?.label ? status : null; // 状态徽标仅在管理模式使用。
  /** 等浏览器完成原生焦点定位后选中完整编号；节点被复用或焦点已移动时不抢焦点。 */
  const hgSelectId = (hgEvent) => {
    const hgInput = hgEvent.currentTarget;
    queueMicrotask(() => {
      if (hgInput.ownerDocument.activeElement === hgInput) hgInput.setSelectionRange(0, hgInput.value.length);
    });
  };
  return (
    <div className={styles.information}>
      {!management && eyebrow && <p className={styles.eyebrow} title={eyebrow}>{eyebrow}</p>}
      <div className={styles.heading}>
        <h3 className={styles.title} title={title}>{titleContent ?? title}</h3>
        {hgStatus && <span className={styles.badge} data-tone={hgStatus.tone ?? "neutral"}>{hgStatus.label}</span>}
      </div>
      {management && productId && (
        <input
          className={styles.productId}
          value={productId}
          readOnly
          title={productId}
          aria-label="商品 ID（可复制）"
          onFocus={hgSelectId}
          onClick={hgSelectId}
        />
      )}
      {description && <p className={styles.description}>{description}</p>}
      {(price || detail || (management && imageCount)) && (
        <div className={styles.meta}>
          {price && <strong className={styles.price}>{price}{priceUnit && <small>{priceUnit}</small>}</strong>}
          {detail && <small>{detail}</small>}
          {management && imageCount && <small>{imageCount}</small>}
        </div>
      )}
    </div>
  );
}

import React from "react";
import HGProductGallery from "./hg_product_gallery.jsx";
import styles from "./hg_product_detail_layout.module.css";

/** 与买家端使用同一容器尺度；预览面积较小时自动按容器折叠。 */
export function HGProductDetailFrame({ children }) {
  return <div className={styles.page}>{children}</div>;
}

/** 统一图片区域和商品信息双栏；购买能力由实际页面负责。 */
export function HGProductOverview({ hgProduct, hgSKU, hgResolveSource, hgOnPlay, children }) {
  return <div className={styles.overview}>
    <HGProductGallery hgProduct={hgProduct} hgPreferredImage={hgSKU?.imageURL} hgResolveSource={hgResolveSource} hgOnPlay={hgOnPlay} />
    <div className={styles.purchase}>{children}</div>
  </div>;
}

/** 次级区域在窄屏下保留店铺入口并折叠为单列。 */
export function HGProductLowerLayout({ hgSidebar, children }) {
  return <div className={styles.lower}>{hgSidebar}{children}</div>;
}

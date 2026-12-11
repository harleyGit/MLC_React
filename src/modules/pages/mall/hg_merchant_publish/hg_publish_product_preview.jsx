import React from "react";
import HGCommercePurchasePanel from "../hg_commerce_buyer_detail/hg_commerce_purchase_panel.jsx";
import HGProductDetailContent, { HGProductServiceText, HGProductSpecifications } from "../hg_commerce_product_content/hg_product_detail_content.jsx";
import { HGProductDetailFrame, HGProductOverview } from "../hg_commerce_product_content/hg_product_detail_layout.jsx";
import HGProductImageViewer from "../hg_commerce_product_content/hg_product_image_viewer.jsx";
import { hgMatchedSKU, hgRestoreSKUSelection } from "../hg_commerce_sku.js";
import styles from "../hg_commerce_studio.module.css";

/** 商家预览使用正式详情的相册、价格与装修渲染；所有动作只改变本地预览。 */
export default class HGPublishProductPreview extends React.Component {
  state = {
    hgSelection: null, // 空表示尚未在预览中切换，沿用配置中的默认款。
    hgImagePreview: null, // 点击详情长图打开高清查看，不改变编辑草稿。
  };

  render() {
    const { hgProduct, hgOptions, hgResolveSource, hgOnPlay } = this.props;
    const hgSelection = this.state.hgSelection ?? hgRestoreSKUSelection(hgOptions).values;
    const hgSKU = hgMatchedSKU(hgOptions, hgSelection);
    const hgOpenImage = (hgSource, hgAlt, hgTrigger) => this.setState({ hgImagePreview: { hgSource, hgAlt, hgTrigger } });
    return <HGProductDetailFrame>
      <HGProductOverview hgProduct={hgProduct} hgSKU={hgSKU} hgResolveSource={hgResolveSource} hgOnPlay={hgOnPlay}>
        <HGCommercePurchasePanel hgProduct={hgProduct} hgOptions={hgOptions} hgSelection={hgSelection} hgPreview hgResolveSource={hgResolveSource}
          hgOnSelection={(hgValues) => this.setState({ hgSelection: hgValues })} hgSKU={hgSKU}
          hgActions={<p className={styles.muted}>商家预览，不创建订单、不预占库存。</p>} />
      </HGProductOverview>
      <section className={`${styles.surface} ${styles.stack}`} aria-label="商品详细资料">
        <HGProductDetailContent hgProduct={hgProduct} hgResolveSource={hgResolveSource} hgOnOpen={hgOpenImage} hgOnPlayVideo={hgOnPlay} />
        <HGProductSpecifications hgProduct={hgProduct} hgResolveSource={hgResolveSource} hgOnOpen={hgOpenImage} />
        <HGProductServiceText hgProduct={hgProduct} />
      </section>
      {this.state.hgImagePreview && <HGProductImageViewer hgSource={this.state.hgImagePreview.hgSource}
        hgAlt={this.state.hgImagePreview.hgAlt} hgAllowLocal
        hgOnClose={() => {
          const hgTrigger = this.state.hgImagePreview.hgTrigger;
          this.setState({ hgImagePreview: null }, () => hgTrigger?.focus());
        }} />}
    </HGProductDetailFrame>;
  }
}

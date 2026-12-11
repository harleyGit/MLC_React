import React from "react";
import HGProductDetailContent, { HGProductServiceText, HGProductSpecifications } from "../hg_commerce_product_content/hg_product_detail_content.jsx";
import styles from "../hg_commerce_studio.module.css";
import detail from "./hg_commerce_buyer_detail.module.css";

const hgTabs = ["商品详情", "规格参数", "商品评价", "售后保障"];

/** 进入内容视口才读取装修正文；其它分页始终基于已审核摘要。 */
export default class HGCommerceDetailTabs extends React.Component {
  state = { hgTab: 0 }; // 默认显示商品详情。
  hgPanel = React.createRef(); // 内容接近视口时加载长图配置。
  hgTabButtons = []; // 键盘左右导航时将焦点移动至新的活动 Tab。
  hgObserver = null; // 卸载后销毁资源观察器。

  componentDidMount() {
    if (typeof IntersectionObserver === "undefined" || !this.hgPanel.current) {
      this.props.hgOnLoad?.();
      return;
    }
    this.hgObserver = new IntersectionObserver(([hgEntry]) => {
      if (!hgEntry.isIntersecting) return;
      this.hgObserver?.disconnect();
      this.props.hgOnLoad?.();
    }, { rootMargin: "220px" });
    this.hgObserver.observe(this.hgPanel.current);
  }

  componentWillUnmount() { this.hgObserver?.disconnect(); }

  hgKeys = (hgEvent) => {
    const hgKey = hgEvent.key;
    const hgTab = this.state.hgTab;
    const hgNext = hgKey === "Home" ? 0 : hgKey === "End" ? hgTabs.length - 1
      : hgKey === "ArrowLeft" ? (hgTab + hgTabs.length - 1) % hgTabs.length
      : hgKey === "ArrowRight" ? (hgTab + 1) % hgTabs.length : null;
    if (hgNext == null) return;
    hgEvent.preventDefault();
    this.setState({ hgTab: hgNext }, () => this.hgTabButtons[hgNext]?.focus());
  };

  renderContent() {
    const { hgProduct, hgOnOpenImage, hgOnVideo, hgContentLoading, hgContentError, hgOnLoad } = this.props;
    switch (this.state.hgTab) {
      case 1:
        return <HGProductSpecifications hgProduct={hgProduct} hgOnOpen={hgOnOpenImage} />;
      case 2:
        return <p className={styles.muted}>当前没有可展示的人民币商品评价。</p>;
      case 3:
        return <HGProductServiceText hgProduct={hgProduct} />;
      default:
        return <>
          {hgContentLoading && <p role="status" className={styles.muted}>正在读取商品详情图文…</p>}
          {hgContentError && <div className={styles.row}>
            <p role="alert" className={styles.error}>{hgContentError}</p>
            <button className={styles.secondary} type="button" onClick={hgOnLoad}>重新读取图文</button>
          </div>}
          <HGProductDetailContent hgProduct={hgProduct} hgOnOpen={hgOnOpenImage} hgOnPlayVideo={hgOnVideo} />
        </>;
    }
  }

  render() {
    const { hgTab } = this.state;
    return <section className={`${styles.surface} ${detail.content}`} ref={this.hgPanel} aria-label="商品详细资料">
      <div role="tablist" aria-label="商品资料分类" className={detail.tabs} onKeyDown={this.hgKeys}>
        {hgTabs.map((hgLabel, hgIndex) => <button key={hgLabel} ref={(hgNode) => { this.hgTabButtons[hgIndex] = hgNode; }}
          type="button" role="tab" id={`hg-product-tab-${hgIndex}`} aria-selected={hgIndex === hgTab}
          aria-controls="hg-product-tabpanel" tabIndex={hgIndex === hgTab ? 0 : -1}
          onClick={() => this.setState({ hgTab: hgIndex })}>{hgLabel}</button>)}
      </div>
      <div id="hg-product-tabpanel" role="tabpanel" aria-labelledby={`hg-product-tab-${hgTab}`} className={detail.tabContent} tabIndex={0}>
        {this.renderContent()}
      </div>
    </section>;
  }
}

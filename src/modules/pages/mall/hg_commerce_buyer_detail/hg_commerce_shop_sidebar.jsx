import React from "react";
import { Link } from "react-router-dom";
import HGAdaptiveImage from "../../../../components/hg_image/hg_adaptive_image.jsx";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import { hgCommerceImageSource } from "../hg_commerce_product_content/hg_product_image_source.js";
import { hgCentToYuan } from "../hg_commerce_amount.js";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceVM from "../hg_commerce_vm.js";
import detail from "./hg_commerce_buyer_detail.module.css";

/** 不在首屏加载店铺列表；窄屏折为与内容同宽，保留完整可访问入口。 */
export default class HGCommerceShopSidebar extends React.Component {
  state = {
    hgProducts: null, // null 代表未查，空数组代表没有其它公开商品。
    hgLoading: false, // 点击店铺入口后开始加载。
    hgError: "", // 读取失败可在该区重试。
  };
  hgSeq = 0; // 商品路由更新时独立卸载，由父级版本 key 隔离。
  componentWillUnmount() { this.hgSeq += 1; }

  hgLoad = async () => {
    const hgSequence = ++this.hgSeq;
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgPage = await HGCommerceVM.shopRecommendations(this.props.hgProduct.productId);
      if (hgSequence === this.hgSeq) this.setState({ hgProducts: hgPage?.list || [] });
    } catch (hgError) {
      if (hgSequence === this.hgSeq) this.setState({ hgError: hgError.message || "暂时无法读取店铺商品。" });
    } finally {
      if (hgSequence === this.hgSeq) this.setState({ hgLoading: false });
    }
  };

  render() {
    const { hgProducts, hgLoading, hgError } = this.state;
    return <aside className={`${styles.surface} ${styles.stack}`} aria-label="商品店铺">
      <h2>{this.props.hgProduct.shopName || "MLC 商城"}</h2>
      <button className={styles.secondary} type="button" disabled={hgLoading} onClick={this.hgLoad}>
        {hgLoading ? "读取店铺中…" : hgProducts ? "刷新同店推荐" : "查看同店商品"}
      </button>
      {hgError && <p role="alert" className={styles.error}>{hgError}</p>}
      {hgProducts?.length === 0 && <p className={styles.muted}>暂时没有其他在售推荐。</p>}
      {!!hgProducts?.length && <ul className={detail.shopList}>{hgProducts.map((hgItem) => (
        <li key={hgItem.productId}>
          <Link className={detail.shopItem} to={ROUTE_PATH.COMMERCE_DETAIL.replace(":productId", encodeURIComponent(hgItem.productId))}>
            <HGAdaptiveImage image={hgCommerceImageSource(hgItem.imageURLs?.[0])} alt="" sizes="56px" />
            <span>{hgItem.title}{hgItem.minPriceCent > 0 && <strong className={styles.price}>{hgCentToYuan(hgItem.minPriceCent)}</strong>}</span>
          </Link>
        </li>
      ))}</ul>}
    </aside>;
  }
}

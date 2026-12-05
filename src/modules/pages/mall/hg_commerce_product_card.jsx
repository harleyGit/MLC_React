import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import HGIconPage from "../../../components/hg_icon/hg_icon_page";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import HGCommerceVM from "./hg_commerce_vm.js";
import HGCommerceSKUSelector from "./hg_commerce_sku_selector.jsx";
import { hgCentToYuan } from "./hg_commerce_amount.js";
import { hgMatchedSKU, hgRestoreSKUSelection, hgSelectedSKULabel, hgWithSkuId } from "./hg_commerce_sku.js";
import styles from "./hg_commerce_studio.module.css";

const hgMatrixTTL = 30_000; // 仅卡片内复用矩阵，库存最多延迟 30 秒；详情会重新获取。

/** 消费侧卡片先展示摘要，用户打开「选规格」才查询单件 SKU 矩阵。 */
export default class HGCommerceProductCard extends React.Component {
  static defaultProps = {
    hgProduct: null, // 当前页的一件真实 SPU 摘要，缺省不渲染。
  };
  state = {
    hgOpen: false, // 快捷规格默认折叠。
    hgOptions: null, // 仅当前卡片使用的有界 SKU 缓存。
    hgSelection: {}, // 当前卡片内选中的维度和值。
    hgLoading: false, // 首次获取规格时的 loading。
    hgError: "", // 空表示请求无错误。
    hgNotice: "", // 所选规格失效后的提示。
  };
  hgMounted = false; // 卸载的卡片不接收过期请求。
  hgExpires = 0; // 尚未成功读取时为 0。
  componentDidMount() { this.hgMounted = true; }
  componentWillUnmount() { this.hgMounted = false; }

  hgToggle = async () => {
    if (this.state.hgOpen) {
      this.setState({ hgOpen: false });
      return;
    }
    this.setState({ hgOpen: true, hgError: "" });
    if (this.state.hgLoading || Date.now() < this.hgExpires) return; // 重开同一个卡片时复用短 TTL。
    const hgProductID = this.props.hgProduct.productId;
    this.setState({ hgLoading: true });
    try {
      const hgOptions = await HGCommerceVM.skuOptions(hgProductID);
      if (!this.hgMounted) return;
      const hgPrior = hgMatchedSKU(this.state.hgOptions, this.state.hgSelection); // 刷新时尽量恢复原 SKU。
      const hgRestored = hgRestoreSKUSelection(hgOptions, hgPrior?.skuId || this.props.hgProduct.matchedSkuId);
      this.hgExpires = Date.now() + hgMatrixTTL;
      this.setState({ hgOptions, hgSelection: hgRestored.values, hgNotice: hgRestored.notice });
    } catch (hgException) {
      if (this.hgMounted) this.setState({ hgError: hgException.message });
    } finally {
      if (this.hgMounted) this.setState({ hgLoading: false });
    }
  };

  render() {
    const { hgProduct } = this.props;
    const { hgOpen, hgOptions, hgSelection, hgLoading, hgError, hgNotice } = this.state;
    if (!hgProduct) return null;
    const hgSKU = hgMatchedSKU(hgOptions, hgSelection); // 完整匹配后才替换摘要价格和主图。
    const hgCover = hgSKU?.imageURL || hgProduct.imageURLs?.[0];
    const hgChosen = hgSelectedSKULabel(hgOptions, hgSelection);
    const hgPrice = hgSKU?.priceCent ?? hgProduct.minPriceCent;
    const hgPath = ROUTE_PATH.COMMERCE_DETAIL.replace(":productId", encodeURIComponent(hgProduct.productId));
    const hgLink = hgWithSkuId(hgPath, hgSKU || { skuId: hgProduct.matchedSkuId }); // 筛选结果直接打开命中的 SKU，不必先展开矩阵。
    return <article className={`${styles.surface} ${styles.catalogCard}`}>
      <Link to={hgLink} className={styles.cardCoverLink} aria-label={`查看 ${hgProduct.title} 的详情`}>
        {hgCover ? <img className={styles.catalogCover} src={normalizeVideoCoverUrl(hgCover)} alt={`${hgProduct.title} 主图`} loading="lazy" /> : <div className={`${styles.catalogCover} ${styles.placeholder}`} role="img" aria-label="暂无商品图片"><HGIconPage type="image-broken" /></div>}
      </Link>
      <div className={`${styles.stack} ${styles.cardBody}`}>
        <p className={styles.muted}>{hgProduct.shopName || "商城店铺"} · {hgProduct.productType === "MEMBERSHIP_CARD" ? "会员权益" : "实物商品"}</p>
        <h3><Link to={hgLink}>{hgProduct.title}</Link></h3>
        <div className={styles.row}>
          <strong className={styles.price}>{hgPrice > 0 ? hgCentToYuan(hgPrice) : "暂无可售价格"}{!hgSKU && hgProduct.maxPriceCent > hgPrice ? " 起" : ""}</strong>
          {hgSKU && <small className={styles.muted}>{hgSKU.disabled ? "已停售" : hgSKU.available ? "有货" : "已售罄"}</small>}
        </div>
        {hgChosen && <p className={styles.muted}>已选：{hgChosen}</p>}
        <div className={styles.row}><button type="button" className={styles.secondary} aria-expanded={hgOpen} onClick={this.hgToggle}>{hgOpen ? "收起规格" : "快捷选规格"}</button><Link to={hgLink} className={styles.primary}>查看详情</Link></div>
        {hgOpen && <>
          {hgLoading && <p role="status" className={styles.muted}>正在读取规格…</p>}
          {hgNotice && <p role="status" className={styles.muted}>{hgNotice}</p>}
          {hgError && <p role="alert" className={styles.error}>{hgError}，可收起后重试。</p>}
          {!hgError && !hgLoading && (hgOptions?.dimensions.length ?
            <HGCommerceSKUSelector hgOptions={hgOptions} hgSelection={hgSelection} hgOnChange={(hgValues) => this.setState({ hgSelection: hgValues, hgNotice: "" })} /> :
            <p className={styles.muted}>默认规格</p>)}
        </>}
      </div>
    </article>;
  }
}

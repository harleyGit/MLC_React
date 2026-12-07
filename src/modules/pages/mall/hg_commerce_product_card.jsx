import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import HGProductCell from "../../../components/hg_product/hg_product_cell.jsx";
import { hgProductPresentation } from "../../../components/hg_product/hg_product_cell_contract.js";
import HGCommerceVM from "./hg_commerce_vm.js";
import HGCommerceSKUSelector from "./hg_commerce_sku_selector.jsx";
import { hgCentToYuan } from "./hg_commerce_amount.js";
import { hgMatchedSKU, hgRestoreSKUSelection, hgSelectedSKULabel, hgWithSkuId } from "./hg_commerce_sku.js";
import { hgProductImage } from "./hg_product_cell_data.js";
import styles from "./hg_commerce_studio.module.css";

const hgMatrixTTL = 30_000; // 仅卡片内复用矩阵，库存最多延迟 30 秒；详情会重新获取。

/** 消费侧卡片先展示摘要，用户打开「选规格」才查询单件 SKU 矩阵。 */
export default class HGCommerceProductCard extends React.PureComponent {
  static defaultProps = {
    hgProduct: null, // 当前页的一件真实 SPU 摘要，缺省不渲染。
    hgPriority: false, // 默认懒加载；目录仅为第一页少量关键图传 true。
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

  /** 继续在业务卡片内打开授权的 SKU 矩阵；通用商品 Cell 不发起请求。 */
  renderSKUControls(hgLink) {
    const { hgOpen, hgOptions, hgSelection, hgLoading, hgError, hgNotice } = this.state;
    const hgChosen = hgSelectedSKULabel(hgOptions, hgSelection); // 空字符串表示尚未选中任何规格值。
    return (
      <div className={styles.skuCardControls}>
        {hgChosen && <p className={styles.muted}>已选：{hgChosen}</p>}
        <div className={styles.row}>
          <button type="button" className={styles.secondary} aria-expanded={hgOpen} onClick={this.hgToggle}>
            {hgOpen ? "收起规格" : "快捷选规格"}
          </button>
          <Link to={hgLink} className={styles.primary}>查看详情</Link>
        </div>
        {hgOpen && <>
          {hgLoading && <p role="status" className={styles.muted}>正在读取规格…</p>}
          {hgNotice && <p role="status" className={styles.muted}>{hgNotice}</p>}
          {hgError && <p role="alert" className={styles.error}>{hgError}，可收起后重试。</p>}
          {!hgError && !hgLoading && (hgOptions?.dimensions.length ?
            <HGCommerceSKUSelector hgOptions={hgOptions} hgSelection={hgSelection} hgOnChange={(hgValues) => this.setState({ hgSelection: hgValues, hgNotice: "" })} /> :
            <p className={styles.muted}>默认规格</p>)}
        </>}
      </div>
    );
  }

  render() {
    const { hgProduct, hgPriority } = this.props;
    const { hgOptions, hgSelection } = this.state;
    if (!hgProduct) return null;
    const hgSKU = hgMatchedSKU(hgOptions, hgSelection); // 完整匹配后才替换摘要价格和主图。
    const hgPrice = hgSKU?.priceCent ?? hgProduct.minPriceCent; // 接口金额单位为分；格式化不参与结算。
    const hgPriceText = hgPrice > 0
      ? `${hgCentToYuan(hgPrice)}${!hgSKU && hgProduct.maxPriceCent > hgPrice ? " 起" : ""}`
      : "暂无可售价格";
    const hgPath = ROUTE_PATH.COMMERCE_DETAIL.replace(":productId", encodeURIComponent(hgProduct.productId));
    const hgLink = hgWithSkuId(hgPath, hgSKU || { skuId: hgProduct.matchedSkuId }); // 筛选结果直接打开命中的 SKU。
    const hgDisplay = hgProductPresentation({
      productId: hgProduct.productId,
      title: hgProduct.title,
      eyebrow: `${hgProduct.shopName || "商城店铺"} · ${hgProduct.productType === "MEMBERSHIP_CARD" ? "会员权益" : "实物商品"}`,
      description: hgProduct.subtitle,
      price: hgPriceText,
      detail: hgSKU ? hgSKU.disabled ? "已停售" : hgSKU.available ? "有货" : "已售罄" : "",
      image: hgProductImage(hgProduct, hgSKU),
    }); // 消费侧只读取公开摘要与已发布规格的主图。
    return <HGProductCell product={hgDisplay} to={hgLink} priority={hgPriority}>
      {this.renderSKUControls(hgLink)}
    </HGProductCell>;
  }
}

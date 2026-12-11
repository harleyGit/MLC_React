/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-11-07 18:00:00
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-11-07 18:00:00
 * @FilePath: /MLC_React/src/modules/pages/mall/hg_product_detail_page.jsx
 * @Description: 商品详情独立路由页（PC 端），对标拼多多商品详情布局；数据与购买链路复用 HGMallCatalog。
 */
import React, { Component } from "react";
import HGMallCatalog from "./hg_mall_catalog.jsx";
import HGCommerceBuyerDetail from "./hg_commerce_buyer_detail/hg_commerce_buyer_detail.jsx";
import styles from "./hg_ products.module.css";

/**
 * HGProductDetailPage 商品详情路由页外壳。
 * 职责：读取路由参数 productId 并交给 HGMallCatalog 的路由详情模式渲染；
 * 不在此处复制请求链或商品状态，商品不存在/下架等异常由目录组件统一提示。
 * 边界：本页仅服务买家视角；商家工作台的详情交互仍在个人中心内联展示。
 */
class HGProductDetailPage extends Component {
  static defaultProps = {
    params: undefined, // 路由注入 productId；无默认值，不发空查询。
    location: undefined, // 路由注入 query；缺省时不指定默认 SKU。
    pageNavigator: undefined, // 详情返回导航，缺省使用普通链接。
    navigate: undefined, // WithNavigation 注入；同步当前 SKU 时不改商品路由。
    hgCurrency: "MLC_COIN", // 旧商品详情为 M 币，人民币路由显式传入 CNY。
  };
  /** 路由参数是唯一数据入口；缺少参数时不再发起请求，直接给出可返回目录的空态。 */
  renderDetail() {
    const hgProductId = (this.props.params?.productId || "").trim();
    if (!hgProductId) {
      return (
        <div className={styles.shopContent}>
          <p className={styles.shopSubtitle}>
            缺少商品编号，请从商品列表重新进入详情页。
          </p>
        </div>
      );
    }
    if (this.props.hgCurrency === "CNY") {
      const hgSKU = new URLSearchParams(this.props.location?.search).get("skuId") || ""; // 列表携带的 SKU ID，只用于恢复选择。
      return <HGCommerceBuyerDetail hgProductId={hgProductId} hgPreferredSKU={hgSKU} hgPageNavigator={this.props.pageNavigator}
        hgOnSKUChange={this.hgSyncSKU} />;
    }
    // M 币商品仍复用原购买和订单链，不跨币种解释业务 ID。
    return (
      <HGMallCatalog hgInitialView="catalog" hgProductId={hgProductId} />
    );
  }

  /** URL 只写稳定 SKU，不保存价格或数量。使用 replace 避免一次挑选产生多条历史记录。 */
  hgSyncSKU = (hgSKU) => {
    const { navigate, location } = this.props;
    if (!navigate || !location) return;
    const hgQuery = new URLSearchParams(location.search);
    if ((hgQuery.get("skuId") || "") === hgSKU) return;
    if (hgSKU) hgQuery.set("skuId", hgSKU);
    else hgQuery.delete("skuId");
    navigate({ pathname: location.pathname, search: hgQuery.toString(), hash: location.hash }, {
      replace: true, preventScrollReset: true, state: location.state,
    });
  };

  render() {
    return <div className={styles.shopPage}>{this.renderDetail()}</div>;
  }
}

export default HGProductDetailPage;

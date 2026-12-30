import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import { hgCentToYuan } from "./hg_commerce_amount.js";
import { hgMembershipType, hgWithSkuId } from "./hg_commerce_sku.js";
import styles from "./hg_commerce_studio.module.css";
import HGCommerceVM from "./hg_commerce_vm.js";

const hgCartKey = (item) => `${item.productId}:${item.skuId}`; // 同商品不同 SKU 的条目独立。

/** 购物车不预占库存；正式支付未开通，流程按 SKU 单独结算。 */
export default class HGCommerceCartPage extends React.Component {
  state = {
    hgItems: [], // 本人购物车最多 50 款。
    hgLoading: true, // 请求中避免误示空购物车。
    hgBusy: false, // 数量修改期间禁止重复请求。
    hgError: "", // 查询或写入错误，空表示无阻塞。
    hgFormalEnabled: false, // 只有服务端已装配正式渠道才显示实物结算。
    hgCheckoutKey: "", // 手机用户选中的单个结算条目；缺省取第一个可结算条目。
  };
  hgSequence = 0; // 每次载入和卸载使旧响应失效。
  hgFlight = false; // 快速点击使用同一写门闩。
  hgMounted = false; // 能力请求完成时页面可能已卸载。
  componentDidMount() {
    this.hgMounted = true;
    this.hgLoad();
    void this.hgCheckoutCapability();
  }
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgSequence += 1;
  }

  hgCheckoutCapability = async () => {
    if (!["pre", "release"].includes(import.meta.env.MODE)) return;
    try {
      const hgCapability = await HGCommerceVM.checkoutCapabilities(); // 运行环境及适配器状态来自后端。
      if (this.hgMounted)
        this.setState({ hgFormalEnabled: hgCapability?.enabled === true });
    } catch {
      /* 不影响购物车的常规操作。 */
    }
  };

  hgLoad = async () => {
    const hgSequence = ++this.hgSequence;
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgItems = await HGCommerceVM.cart();
      if (hgSequence === this.hgSequence)
        this.setState({ hgItems: hgItems || [] });
    } catch (hgException) {
      if (hgSequence === this.hgSequence)
        this.setState({ hgError: hgException.message });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgLoading: false });
    }
  };

  hgSetQuantity = async (hgItem, hgNumber) => {
    if (this.hgFlight) return;
    const hgSequence = this.hgSequence;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "" });
    try {
      await HGCommerceVM.setCart(hgItem.productId, hgItem.skuId, hgNumber);
      if (hgSequence === this.hgSequence) {
        this.setState({ hgBusy: false });
        await this.hgLoad();
      }
    } catch (hgException) {
      if (hgSequence === this.hgSequence)
        this.setState({ hgError: hgException.message, hgBusy: false });
    } finally {
      this.hgFlight = false;
    }
  };

  /** 正式/结算依旧按 SKU 单独跳转，服务器重新计算金额和库存。 */
  hgCheckoutLink = (item) => {
    if (!item.available) return null;
    const debug = import.meta.env.MODE === "debug";
    if (
      !debug &&
      (!this.state.hgFormalEnabled || item.productType === hgMembershipType)
    )
      return null;
    const path = debug
      ? ROUTE_PATH.COMMERCE_DEBUG_TRADE
      : ROUTE_PATH.COMMERCE_CHECKOUT;
    const query = new URLSearchParams({
      productId: item.productId,
      quantity: String(item.quantity),
    });
    // debug 工作台根据商品类型决定是否需要收货地址。
    if (debug && item.productType) query.set("productType", item.productType);
    return {
      href: hgWithSkuId(`${path}?${query}`, item),
      title: debug ? "debug API 测试" : "正式结算",
    };
  };

  renderItem(hgItem, hgCheckoutItem) {
    const hgMember = hgItem.productType === hgMembershipType;
    const hgProductLink = hgWithSkuId(
      ROUTE_PATH.COMMERCE_DETAIL.replace(
        ":productId",
        encodeURIComponent(hgItem.productId)
      ),
      hgItem
    );
    const checkout = this.hgCheckoutLink(hgItem);
    const hgSpecs = Object.values(hgItem.specs || {}).join(" / ") || "默认规格";
    return (
      <article
        key={hgCartKey(hgItem)}
        className={`${styles.surface} ${styles.row} ${styles.split} ${styles.cartItem}`}
      >
        <div className={styles.stack}>
          <h2>{hgItem.title || "商品已下架"}</h2>
          <p className={styles.muted}>
            {hgSpecs} · {hgItem.available ? "可选购" : "当前不可购买或库存不足"}
          </p>
          {!!hgItem.priceCent && (
            <strong className={styles.price}>
              {hgCentToYuan(hgItem.priceCent)} / 件
            </strong>
          )}
        </div>
        <div className={styles.row}>
          <label className={styles.field}>
            数量
            <select
              value={hgItem.quantity}
              disabled={this.state.hgBusy || !hgItem.priceCent || hgMember}
              onChange={(hgEvent) =>
                this.hgSetQuantity(hgItem, Number(hgEvent.target.value))
              }
            >
              {Array.from(
                { length: hgMember ? 1 : 10 },
                (_, hgIndex) => hgIndex + 1
              ).map((hgAmount) => (
                <option key={hgAmount}>{hgAmount}</option>
              ))}
            </select>
          </label>
          {hgItem.title && (
            <Link to={hgProductLink} className={styles.secondary}>
              商品详情
            </Link>
          )}
          {checkout && (
            <>
              <Link
                to={checkout.href}
                className={`${styles.primary} ${styles.cartDesktopCheckout}`}
              >
                {checkout.title}
              </Link>
              <label className={styles.cartChoice}>
                <input
                  type="radio"
                  name="hg-cart-checkout"
                  checked={hgCheckoutItem === hgItem}
                  onChange={() =>
                    this.setState({ hgCheckoutKey: hgCartKey(hgItem) })
                  }
                />
                {import.meta.env.MODE === "debug" ? "测试此商品" : "结算此商品"}
              </label>
            </>
          )}
          <button
            type="button"
            className={styles.danger}
            disabled={this.state.hgBusy}
            onClick={() => this.hgSetQuantity(hgItem, 0)}
          >
            移除
          </button>
        </div>
      </article>
    );
  }

  /** 底栏只操作所选 SKU；购物车没有跨商品合并下单协议。 */
  renderCheckoutBar(item) {
    const checkout = item && this.hgCheckoutLink(item);
    if (!checkout) return null;
    return (
      <aside className={styles.cartCheckoutBar} aria-label={checkout.title}>
        <span>
          {item.title} · {item.quantity} 件
        </span>
        <Link to={checkout.href} className={styles.primary}>
          {checkout.title}
        </Link>
      </aside>
    );
  }

  render() {
    const { hgItems, hgLoading, hgError } = this.state;
    const checkoutItems = hgItems.filter(this.hgCheckoutLink); // 依实时可售状态筛选，移除后不会残留失效入口。
    const checkoutItem =
      checkoutItems.find(
        (item) => hgCartKey(item) === this.state.hgCheckoutKey
      ) ?? checkoutItems[0];
    return (
      <main
        className={`${styles.studio} ${styles.detailPage}`}
        aria-label="人民币商城购物车"
      >
        <header className={styles.hero}>
          <div>
            <span className={styles.eyebrow}>MLC 商城</span>
            <h1>我的购物车</h1>
            <p className={styles.muted}>
              添加商品不会占用库存，结算以实时价格及库存为准。
            </p>
          </div>
          <nav className={styles.row} aria-label="购物车导航">
            {this.state.hgFormalEnabled && (
              <Link
                className={styles.secondary}
                to={ROUTE_PATH.COMMERCE_CHECKOUT}
              >
                我的正式订单
              </Link>
            )}
            <Link className={styles.secondary} to={ROUTE_PATH.PRODUCTS}>
              继续逛商城
            </Link>
          </nav>
        </header>
        {hgError && (
          <p role="alert" className={styles.error}>
            {hgError}{" "}
            <button
              type="button"
              className={styles.secondary}
              onClick={this.hgLoad}
            >
              重新读取
            </button>
          </p>
        )}
        {hgLoading ? (
          <p role="status" className={styles.surface}>
            正在读取购物车…
          </p>
        ) : hgItems.length ? (
          hgItems.map((hgItem) => this.renderItem(hgItem, checkoutItem))
        ) : (
          !hgError && (
            <p className={styles.surface}>
              暂未添加商品，可在详情选中规格后加入。
            </p>
          )
        )}
        {!hgLoading && this.renderCheckoutBar(checkoutItem)}
      </main>
    );
  }
}

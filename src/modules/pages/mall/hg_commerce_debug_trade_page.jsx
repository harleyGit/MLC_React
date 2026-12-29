import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import { hgCentToYuan } from "./hg_commerce_amount.js";
import HGCommerceVM from "./hg_commerce_vm.js";
import { hgSecureRequestId } from "./hg_mall_security.js";
import styles from "./hg_merchant_center.module.css";

/** 仅在 Vite debug 模式展示隔离 SIMULATED 操作；后端仍独立校验环境、JWT、IAM 与订单归属。 */
export default class HGCommerceDebugTradePage extends React.Component {
  state = {
    hgProduct: null, // 下单参数由入口传入，包含商品 ID 和商品类型；null 表示未选择商品。
    hgSKU: "", // 入口传入的 SKU ID，缺失时由买家补填。
    hgQuantity: "1", // 实物购买件数为 1–10，会员卡固定一份。
    hgAddress: "", // 实物报价所需的本人收货地址业务 ID，由买家填写。
    hgQuote: null, // 服务端报价；null 表示尚未确认或输入已变化。
    hgApplyMembership: false, // 实物购物默认不使用会员优惠。
    hgQuoteCoins: "", // 只读 M 币试算数量；空表示不试算，不传给建单。
    hgMemberships: [], // 已验签支付开通的本人权益，按需读取。
    hgOrders: [], // 本人最多20笔订单；默认空。
    hgMerchantProduct: "", // 盘点所需本店商品 ID，默认空。
    hgMerchantSKU: "", // 盘点所需 SKU 编码，默认空。
    hgStock: null, // 本店权威库存与版本；null 表示尚未按 SKU 查询。
    hgDelta: "", // 人工盘点的有符号整数件数文本，空时不可提交。
    hgReason: "", // 人工盘点依据，空时不可提交。
    hgOrderID: "", // 管理员按单收款/对账的订单 ID，默认空。
    hgReconciliation: null, // 单订单只读对账结果；null 表示尚未查询。
    hgBusy: false, // 当前写请求门闩；true 时禁止重复提交。
    hgError: "", // 当前操作错误文案，空表示无错误。
    hgNotice: "", // 当前成功反馈，空表示无成功提示。
  };
  hgMounted = false; // 卸载后不再写入 React state。
  hgFlight = false; // 同步写门闩，不依赖异步 setState 阻止重复点击。
  hgPendingCreate = null; // 结果未知时保留原正文与幂等键供原样重试；成功后清除。

  componentDidMount() {
    this.hgMounted = true;
    if (import.meta.env.MODE !== "debug") return;
    const hgQuery = new URLSearchParams(this.props.location?.search || ""); // 商品详情或购物车传入的下单参数，价格由服务端报价。
    const productId = hgQuery.get("productId")?.trim(); // 直接打开工作台时只展示订单及其他操作。
    if (productId) {
      const productType = hgQuery.get("productType"); // 会员卡无需收货地址，旧链接默认按实物处理。
      const hgQuantity = hgQuery.get("quantity"); // 仅接受 1–10 件的实物购买数量。
      this.setState({
        hgProduct: { productId, productType },
        hgSKU: hgQuery.get("skuId")?.trim() || "",
        hgQuantity:
          productType !== "MEMBERSHIP_CARD" && /^(?:[1-9]|10)$/.test(hgQuantity)
            ? hgQuantity
            : "1",
      });
    }
    this.hgWrite(this.hgRefreshOrders, "");
  }
  componentWillUnmount() {
    this.hgMounted = false;
  }

  /** 串行处理交易操作和订单刷新，失败时保留建单草稿与幂等键。 */
  hgWrite = async (hgAction, hgSuccess) => {
    if (this.hgFlight) return;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const hgResult = await hgAction(); // 操作成功才允许展示结果；入账结果由服务端返回。
      if (this.hgMounted)
        this.setState({
          hgNotice:
            typeof hgSuccess === "function" ? hgSuccess(hgResult) : hgSuccess,
        });
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({
          hgError: hgError?.message || "操作失败，请核对订单状态后重试",
        });
    } finally {
      this.hgFlight = false;
      if (this.hgMounted) this.setState({ hgBusy: false });
    }
  };

  hgRefreshOrders = async () => {
    const hgPage = await HGCommerceVM.orders(); // 仅刷新本人最新20笔订单。
    if (this.hgMounted) this.setState({ hgOrders: hgPage?.list || [] });
  };

  hgQuoteOrder = () =>
    this.hgWrite(async () => {
      const hgQuantity = Number(this.state.hgQuantity); // 文本数量仅在符合有界整数时转换。
      const hgMember = this.state.hgProduct?.productType === "MEMBERSHIP_CARD";
      if (
        !this.state.hgQuantity.trim() ||
        !Number.isInteger(hgQuantity) ||
        hgQuantity < 1 ||
        hgQuantity > 10 ||
        !this.state.hgProduct ||
        (!hgMember && !this.state.hgAddress) ||
        !this.state.hgSKU
      )
        throw new Error("请完整选择规格、数量和所需的本人地址");
      const hgCoinInput = this.state.hgQuoteCoins.trim(); // 仅试算请求支持 M 币。
      if (
        !hgMember &&
        hgCoinInput &&
        (!/^(?:0|[1-9]\d{0,5})$/.test(hgCoinInput) ||
          Number(hgCoinInput) > 100000)
      )
        throw new Error("M 币试算数量须为 0–100000 整币");
      const hgBody = {
        productId: this.state.hgProduct.productId,
        skuId: this.state.hgSKU,
        addressId: hgMember ? "" : this.state.hgAddress,
        quantity: hgMember ? 1 : hgQuantity,
        expectedCent: 1,
        requestId: hgSecureRequestId(),
        ...(hgMember
          ? { membership: true }
          : {
              ...(this.state.hgApplyMembership
                ? { applyMembership: true }
                : {}),
              ...(Number(hgCoinInput) > 0
                ? { previewCoins: Number(hgCoinInput) }
                : {}),
            }),
      }; // 试算金额来自服务端，客户端不计算订单价格。
      const hgQuote = await HGCommerceVM.quote(hgBody); // 返回金额后必须再次明确下单。
      if (this.hgMounted) this.setState({ hgQuote });
    }, "服务端报价已返回；这不是已锁库存或已支付");

  hgCreateOrder = () =>
    this.hgWrite(async () => {
      if (!this.state.hgQuote && !this.hgPendingCreate)
        throw new Error("请先读取服务端报价");
      if (!this.hgPendingCreate) {
        const hgQuote = this.state.hgQuote; // 只有服务端响应的整数分金额可参与建单。
        if (!Number.isSafeInteger(hgQuote.totalCent) || hgQuote.totalCent <= 0)
          throw new Error("报价格式无效，请重新试算");
        const hgMember =
          this.state.hgProduct?.productType === "MEMBERSHIP_CARD";
        this.hgPendingCreate = {
          productId: hgQuote.productId,
          skuId: hgQuote.skuId,
          quantity: hgQuote.quantity,
          addressId: hgMember ? "" : this.state.hgAddress,
          expectedCent: hgQuote.totalCent,
          requestId: hgSecureRequestId(),
          ...(hgMember
            ? { membership: true }
            : this.state.hgApplyMembership
            ? { applyMembership: true }
            : {}),
        };
      }
      await HGCommerceVM.order(this.hgPendingCreate);
      this.hgPendingCreate = null;
      if (this.hgMounted) this.setState({ hgQuote: null });
      await this.hgRefreshOrders();
    }, "已预占库存；待渠道确认，不代表真实付款");

  /** 输入变化立即作废报价；创建结果未知时冻结输入，防止同一请求键对应不同订单正文。 */
  hgSetOrderInput = (hgKey, hgValue) => {
    if (this.hgPendingCreate) return;
    this.setState({ [hgKey]: hgValue, hgQuote: null, hgError: "" });
  };

  hgOrderAction = (hgOrder, hgAction) =>
    this.hgWrite(
      async () => {
        if (hgAction === "payment") await HGCommerceVM.pay(hgOrder.orderId);
        else if (hgAction === "cancel")
          await HGCommerceVM.cancel(hgOrder.orderId);
        else if (hgAction === "refund")
          await HGCommerceVM.refund(hgOrder.orderId);
        await this.hgRefreshOrders();
      },
      hgAction === "payment"
        ? "仅创建待回调的支付尝试，请管理员再确认收款"
        : "订单状态已更新"
    );

  hgLoadStock = () =>
    this.hgWrite(async () => {
      const hgStock = await HGCommerceVM.stock(
        this.state.hgMerchantProduct.trim(),
        this.state.hgMerchantSKU.trim()
      ); // 版本来自本店权威库存。
      if (this.hgMounted) this.setState({ hgStock });
    }, "已读取本店库存与版本");

  hgAdjustStock = () =>
    this.hgWrite(async () => {
      const hgDelta = Number(this.state.hgDelta); // 仅接受有界整数件数，不读取建议库存。
      if (
        !this.state.hgDelta.trim() ||
        !Number.isInteger(hgDelta) ||
        hgDelta === 0 ||
        Math.abs(hgDelta) > 100000 ||
        !this.state.hgStock ||
        !this.state.hgReason.trim()
      )
        throw new Error("请输入盘点件数、依据并先查询库存版本");
      await HGCommerceVM.adjustStock({
        productId: this.state.hgMerchantProduct.trim(),
        skuCode: this.state.hgMerchantSKU.trim(),
        delta: hgDelta,
        expectedVersion: this.state.hgStock.version,
        reason: this.state.hgReason.trim(),
      });
      const hgStock = await HGCommerceVM.stock(
        this.state.hgMerchantProduct.trim(),
        this.state.hgMerchantSKU.trim()
      ); // 重新读取权威版本。
      if (this.hgMounted) this.setState({ hgStock, hgDelta: "", hgReason: "" });
    }, "库存盘点与审计已提交");

  hgSettle = () =>
    this.hgWrite(
      () => HGCommerceVM.settle(this.state.hgOrderID.trim()), // 服务端签名，前端永不接触密钥。
      (hgResult) => `渠道处理结果：${hgResult.result}；请查询订单对账结果`
    );

  hgReconcile = () =>
    this.hgWrite(async () => {
      const hgReconciliation = await HGCommerceVM.reconcile(
        this.state.hgOrderID.trim()
      ); // 只读检测，不覆盖库存或订单。
      if (this.hgMounted) this.setState({ hgReconciliation });
    }, "账本对账已完成");

  hgLoadMemberships = () =>
    this.hgWrite(async () => {
      const hgMemberships = await HGCommerceVM.myMemberships(); // 权益绑定已验签的本人交易，不读取其他买家。
      if (this.hgMounted) this.setState({ hgMemberships: hgMemberships || [] });
    }, "已刷新本人会员权益");

  renderBuyer() {
    const {
      hgProduct,
      hgSKU,
      hgQuantity,
      hgAddress,
      hgQuote,
      hgOrders,
      hgBusy,
      hgApplyMembership,
      hgQuoteCoins,
      hgMemberships,
    } = this.state;
    const hgMember = hgProduct?.productType === "MEMBERSHIP_CARD"; // 会员商品只购买一份，不读取发货地址作为下单条件。
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <h2>买家 · debug 订单</h2>
        </div>
        <div className={styles.sectionBody}>
          {hgProduct && (
            <>
              <p style={{ overflowWrap: "anywhere" }}>商品 ID {hgProduct.productId}</p>
              <label className={styles.field} htmlFor="commerce-debug-sku">
                SKU ID
                <input
                  id="commerce-debug-sku"
                  disabled={hgBusy || !!this.hgPendingCreate}
                  value={hgSKU}
                  onChange={(hgEvent) =>
                    this.hgSetOrderInput("hgSKU", hgEvent.target.value.trim())
                  }
                />
              </label>
              {hgMember ? (
                <p>会员权益订单不需要收货地址，每笔开通或续期一份。</p>
              ) : (
                <>
                  <label htmlFor="commerce-debug-qty">件数（1-10）</label>
                  <input
                    id="commerce-debug-qty"
                    type="number"
                    min="1"
                    max="10"
                    value={hgQuantity}
                    disabled={hgBusy || !!this.hgPendingCreate}
                    onChange={(hgEvent) =>
                      this.hgSetOrderInput("hgQuantity", hgEvent.target.value)
                    }
                  />
                  <label className={styles.field} htmlFor="commerce-debug-address">
                    本人收货地址 ID
                    <input
                      id="commerce-debug-address"
                      value={hgAddress}
                      disabled={hgBusy || !!this.hgPendingCreate}
                      onChange={(hgEvent) =>
                        this.hgSetOrderInput("hgAddress", hgEvent.target.value.trim())
                      }
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={hgApplyMembership}
                      disabled={hgBusy || !!this.hgPendingCreate}
                      onChange={(hgEvent) =>
                        this.hgSetOrderInput(
                          "hgApplyMembership",
                          hgEvent.target.checked
                        )
                      }
                    />{" "}
                    使用本店会员优惠
                  </label>
                  <label>
                    试算 M 币（可选，不扣币）
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      value={hgQuoteCoins}
                      disabled={hgBusy || !!this.hgPendingCreate}
                      onChange={(hgEvent) =>
                        this.hgSetOrderInput(
                          "hgQuoteCoins",
                          hgEvent.target.value
                        )
                      }
                    />
                  </label>
                </>
              )}
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={hgBusy || !!this.hgPendingCreate}
                  onClick={this.hgQuoteOrder}
                >
                  获取服务端报价
                </button>
                <button
                  type="button"
                  className={styles.btn}
                  disabled={hgBusy || (!hgQuote && !this.hgPendingCreate)}
                  onClick={this.hgCreateOrder}
                >
                  {this.hgPendingCreate ? "原样重试建单" : "确认预占库存"}
                </button>
              </div>
              {hgQuote && (
                <p role="status">
                  {hgQuote.title} · {hgQuote.skuCode} · 报价 {hgCentToYuan(hgQuote.totalCent)}
                  ；库存可能随时变化，确认后才创建待支付订单。
                </p>
              )}
              {hgQuote?.membershipDiscountCent > 0 && (
                <p>
                  本店会员优惠：−{hgCentToYuan(hgQuote.membershipDiscountCent)}
                </p>
              )}
              {hgQuote?.membershipPlan && (
                <p>
                  权益有效期 {hgQuote.membershipPlan.durationDays}{" "}
                  天；付款前请核对方案版本 V{hgQuote.membershipPlan.version}。
                </p>
              )}
              {hgQuote?.coinEstimateCent != null && (
                <p>
                  当前 M 币余额 {hgQuote.coinBalance}，最多可估算抵扣{" "}
                  {hgCentToYuan(hgQuote.coinEstimateCent)}；订单不会扣减 M 币。
                </p>
              )}
            </>
          )}
          <div className={styles.actions}>
            <Link to={ROUTE_PATH.COMMERCE_PRODUCTS}>选择人民币商品</Link>
            <button
              type="button"
              className={styles.btnGhost}
              disabled={hgBusy}
              onClick={() => this.hgWrite(this.hgRefreshOrders, "已刷新本人订单")}
            >
              刷新本人订单
            </button>
            <button
              type="button"
              className={styles.btnGhost}
              disabled={hgBusy}
              onClick={this.hgLoadMemberships}
            >
              查询我的权益
            </button>
          </div>
          {hgMemberships.map((hgGrant) => (
            <p key={hgGrant.orderId}>
              {hgGrant.level} · 店铺 {hgGrant.merchantId} ·{" "}
              {hgGrant.revoked
                ? "已撤销"
                : `${new Date(hgGrant.startsAt).toLocaleString()} 至 ${new Date(
                    hgGrant.endsAt
                  ).toLocaleString()}`}
            </p>
          ))}
          {hgOrders.map((hgOrder) => (
            <article key={hgOrder.orderId} className={styles.pendingPanel}>
              <strong>
                {hgOrder.title} · {hgOrder.orderId}
              </strong>
              <p>
                {hgCentToYuan(hgOrder.totalCent)} · 状态 {hgOrder.status}
                （1待支付 / 2已付 / 3已发货 / 5取消 / 6退款）
              </p>
              <div className={styles.actions}>
                {hgOrder.status === 1 && (
                  <>
                    <button
                      type="button"
                      className={styles.btn}
                      disabled={hgBusy}
                      onClick={() => this.hgOrderAction(hgOrder, "payment")}
                    >
                      创建支付尝试
                    </button>
                    <button
                      type="button"
                      className={styles.btnGhost}
                      disabled={hgBusy}
                      onClick={() => this.hgOrderAction(hgOrder, "cancel")}
                    >
                      取消预占
                    </button>
                  </>
                )}
                {hgOrder.status === 2 && (
                  <button
                    type="button"
                    className={styles.btnGhost}
                    disabled={hgBusy}
                    onClick={() => this.hgOrderAction(hgOrder, "refund")}
                  >
                    未发货退款
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
    );
  }

  renderMerchant() {
    const {
      hgMerchantProduct,
      hgMerchantSKU,
      hgStock,
      hgDelta,
      hgReason,
      hgBusy,
    } = this.state;
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <h2>商家 · 库存盘点</h2>
        </div>
        <div className={styles.sectionBody}>
          <label htmlFor="commerce-debug-product">本店商品 ID</label>
          <input
            id="commerce-debug-product"
            value={hgMerchantProduct}
            onChange={(e) =>
              this.setState({
                hgMerchantProduct: e.target.value,
                hgStock: null,
              })
            }
          />
          <label htmlFor="commerce-debug-sku-code">当前公开 SKU 编码</label>
          <input
            id="commerce-debug-sku-code"
            value={hgMerchantSKU}
            onChange={(e) =>
              this.setState({ hgMerchantSKU: e.target.value, hgStock: null })
            }
          />
          <button
            type="button"
            className={styles.btnGhost}
            disabled={hgBusy}
            onClick={this.hgLoadStock}
          >
            读取本人库存版本
          </button>
          {hgStock && (
            <p>
              可售 {hgStock.available} 件 · 预占 {hgStock.reserved} 件 · 已售{" "}
              {hgStock.sold} 件 · 版本 {hgStock.version}
            </p>
          )}
          <label htmlFor="commerce-debug-delta">盘点增减件数</label>
          <input
            id="commerce-debug-delta"
            type="number"
            value={hgDelta}
            onChange={(e) => this.setState({ hgDelta: e.target.value })}
          />
          <label htmlFor="commerce-debug-reason">盘点依据（审计）</label>
          <input
            id="commerce-debug-reason"
            maxLength="256"
            value={hgReason}
            onChange={(e) => this.setState({ hgReason: e.target.value })}
          />
          <button
            type="button"
            className={styles.btn}
            disabled={hgBusy || !hgStock}
            onClick={this.hgAdjustStock}
          >
            按版本确认盘点
          </button>
        </div>
      </section>
    );
  }

  renderAdmin() {
    const { hgOrderID, hgReconciliation, hgBusy } = this.state;
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <h2>审核员 · 隔离渠道</h2>
        </div>
        <div className={styles.sectionBody}>
          <p>
            仅拥有审核权限的账号可触发服务器端签名收款；无需也不得在浏览器输入回调密钥。此流程与支付宝、微信无关。
          </p>
          <label htmlFor="commerce-debug-order-id">待操作订单 ID</label>
          <input
            id="commerce-debug-order-id"
            value={hgOrderID}
            onChange={(e) =>
              this.setState({
                hgOrderID: e.target.value,
                hgReconciliation: null,
              })
            }
          />
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.btn}
              disabled={hgBusy || !hgOrderID.trim()}
              onClick={this.hgSettle}
            >
              收款并验签入账
            </button>
            <button
              type="button"
              className={styles.btnGhost}
              disabled={hgBusy || !hgOrderID.trim()}
              onClick={this.hgReconcile}
            >
              只读对账
            </button>
          </div>
          {hgReconciliation && (
            <p role="status">
              订单 {hgReconciliation.orderId}：
              {hgReconciliation.drift
                ? "检测到漂移，请人工排查"
                : "账本未检测到漂移"}
              ；订单状态 {hgReconciliation.orderStatus}，退款状态{" "}
              {hgReconciliation.refundStatus}。
            </p>
          )}
        </div>
      </section>
    );
  }

  render() {
    if (import.meta.env.MODE !== "debug")
      return (
        <main className={styles.page}>
          隔离交易仅在 debug 构建中可用，正式渠道尚未开放。
        </main>
      );
    const { hgError, hgNotice } = this.state; // 操作反馈只展示文本，不包含用户或渠道秘密。
    return (
      <main className={styles.page} aria-label="生产人民币 debug 隔离交易">
        <section className={styles.panel}>
          <div className={styles.head}>
            <h1>人民币商品 · debug 交易</h1>
          </div>
          <p className={styles.desc}>
            仅隔离测试：SIMULATED 不是真实支付宝/微信支付，pre/prod
            不开放。订单金额均由服务端重算。
          </p>
          {hgError && (
            <p role="alert" className={styles.errorBar}>
              {hgError}
            </p>
          )}
          {hgNotice && (
            <p role="status" className={styles.noticeBar}>
              {hgNotice}
            </p>
          )}
          {this.renderBuyer()}
          {this.renderMerchant()}
          {this.renderAdmin()}
        </section>
      </main>
    );
  }
}

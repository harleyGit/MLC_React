import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import { hgCentToYuan } from "./hg_commerce_amount.js";
import styles from "./hg_commerce_studio.module.css";
import HGCommerceVM from "./hg_commerce_vm.js";
import { hgSecureRequestId } from "./hg_mall_security.js";

const hgOrderLabels = {
  1: "待支付",
  2: "待发货",
  3: "已发货",
  4: "已完成",
  5: "已关闭",
  6: "已退款",
  7: "已支付，待成团",
  8: "退款处理中",
}; // 只映射 Go 订单状态，不在浏览器推进付款。

/** 正式人民币结算仅展示服务端确认的金额和订单状态，不调用入口。 */
export default class HGCommerceCheckoutPage extends React.Component {
  static defaultProps = {
    location: undefined, // 路由提供商品、SKU 或拼单入口；缺省展示本人订单。
  };

  state = {
    hgAvailable: false, // 未配置正式渠道时只展示关闭提示。
    hgChannel: "", // 由正式结算能力接口返回，兼容尚未返回渠道的旧服务。
    hgLoading: true, // 首次读取能力、规格和本人地址。
    hgCoinsAllowed: false, // 是否提供 M 币抵扣，默认不显示抵扣输入。
    hgProduct: null, // 已公开实物摘要；null 表示只显示订单。
    hgSKU: null, // 当前规格；无可售规格时禁用下单。
    hgGroups: [], // 当前 SKU 的招募中团，最多 20 个。
    hgAddresses: [], // 本人已登记地址；空表示未登记。
    hgAddress: "", // 本次选择的本人地址 ID。
    hgQuantity: "1", // 单买件数文本，1–10；拼单固定一件。
    hgPurchaseType: "single", // 单买、开团、参团三选一。
    hgGroupID: "", // 仅参团使用。
    hgCoins: "", // 用户希望抵扣的整币数，空表示不用。
    hgQuote: null, // 服务端确认的正文及报价；输入变化后作废。
    hgOrder: null, // 当前打开的本人正式订单。
    hgOrders: [], // 本人订单当前页，最多 20 行。
    hgNext: "", // 后续页游标；空表示没有后续。
    hgRedirect: "", // 临时托管付款页地址；不写持久化存储。
    hgSellerMode: false, // 入口来自商家工作台；后端仍检查本店归属及发货权限。
    hgCarrier: "", // 本店人工填写的承运商名称，未填时不能发货。
    hgTracking: "", // 本店人工填写的运单号，未填时不能发货。
    hgNotice: "", // 分享或发货成功提示；空表示无需提示。
    hgBusy: false, // 正在执行下单或状态同步。
    hgError: "", // 当前失败提示；无错误为空。
  };

  hgSeq = 0; // 仅保留最近挂载的路由读取结果。
  hgFlight = false; // 阻止用户重复执行有副作用的动作。
  hgPending = null; // 建单结果不明时固定同一正文和幂等键。
  componentDidMount() {
    void this.hgLoad();
  }
  componentDidUpdate(hgPrevious) {
    if (hgPrevious.location?.search !== this.props.location?.search)
      void this.hgLoad();
  }
  componentWillUnmount() {
    this.hgSeq += 1;
  }

  hgLoad = async () => {
    const hgSeq = ++this.hgSeq; // 路由切换淘汰旧的地址和报价。
    this.hgPending = null;
    this.setState({
      hgLoading: true,
      hgBusy: false,
      hgAvailable: false,
      hgProduct: null,
      hgSKU: null,
      hgGroups: [],
      hgOrder: null,
      hgRedirect: "",
      hgQuote: null,
      hgError: "",
      hgNotice: "",
      hgSellerMode: false,
      hgCarrier: "",
      hgTracking: "",
    });
    try {
      if (!["pre", "release"].includes(import.meta.env.MODE)) return;
      const hgCapabilities = await HGCommerceVM.checkoutCapabilities(); // 仅后端确认后才加载正式交易数据。
      if (hgSeq !== this.hgSeq || !hgCapabilities?.enabled) return;
      const hgParams = new URLSearchParams(this.props.location?.search || ""); // 分享或购物车只带业务标识。
      if (hgParams.get("view") === "seller") {
        const hgPage = await HGCommerceVM.sellerOrders(); // 已付且可履约的本店订单，不能读取其他店铺。
        if (hgSeq === this.hgSeq)
          this.setState({
            hgAvailable: true,
            hgSellerMode: true,
            hgOrders: hgPage.list || [],
            hgNext: hgPage.hasMore ? hgPage.nextCursor : "",
          });
        return;
      }
      const hgID = hgParams.get("productId");
      const [hgPage, hgProduct, hgOptions, hgAddresses] = await Promise.all([
        HGCommerceVM.checkoutOrders(),
        hgID ? HGCommerceVM.summary(hgID) : null,
        hgID ? HGCommerceVM.skuOptions(hgID) : null,
        hgID ? HGCommerceVM.addresses() : [],
      ]);
      if (hgSeq !== this.hgSeq) return;
      const hgPreferred = hgParams.get("skuId") || hgOptions?.defaultSkuId; // 不把失效选择换成另一规格。
      const hgSKU =
        hgProduct?.productType === "PHYSICAL" &&
        hgProduct.publishedVersion === hgOptions?.publishedVersion
          ? hgOptions.skus?.find(
              (hgItem) =>
                hgItem.skuId === hgPreferred &&
                hgItem.available &&
                !hgItem.disabled
            ) || null
          : null;
      const hgGroupID = hgParams.get("groupId") || "";
      const hgGroups = hgSKU
        ? await HGCommerceVM.checkoutGroups(hgID, hgSKU.skuId)
        : []; // 仅查当前选中规格的团。
      if (hgSeq !== this.hgSeq) return;
      const hgQuantity = hgParams.get("quantity") || "1";
      const hgPurchaseType = hgGroupID
        ? "group_join"
        : hgParams.get("purchaseType") === "group_create" &&
          hgSKU?.groupPriceCent
        ? "group_create"
        : "single";
      this.setState({
        hgAvailable: true,
        hgChannel: hgCapabilities.channel || "",
        hgCoinsAllowed: hgCapabilities.coins === true,
        hgProduct,
        hgSKU,
        hgGroups,
        hgAddresses,
        hgAddress:
          (hgAddresses.find((hgRecord) => hgRecord.isDefault) || hgAddresses[0])
            ?.addressId || "",
        hgPurchaseType,
        hgGroupID,
        hgQuantity: /^(?:[1-9]|10)$/.test(hgQuantity) ? hgQuantity : "1",
        hgCoins: "",
        hgOrders: hgPage.list || [],
        hgNext: hgPage.hasMore ? hgPage.nextCursor : "",
      });
    } catch (hgException) {
      if (hgSeq === this.hgSeq)
        this.setState({ hgError: hgException.message || "正式结算暂不可用。" });
    } finally {
      if (hgSeq === this.hgSeq) this.setState({ hgLoading: false });
    }
  };

  hgRun = async (hgAction) => {
    if (this.hgFlight) return;
    const hgSeq = this.hgSeq; // 卸载或切换商品后忽略旧结果。
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const hgPatch = await hgAction(hgSeq); // 更换路由时调用方也不能清空新请求的幂等键。
      if (hgSeq === this.hgSeq) this.setState(hgPatch);
    } catch (hgException) {
      if (hgSeq === this.hgSeq)
        this.setState({
          hgError: hgException?.message || "请求失败，请核对状态后重试。",
        });
    } finally {
      this.hgFlight = false;
      if (hgSeq === this.hgSeq) this.setState({ hgBusy: false });
    }
  };

  hgChange = (hgPatch) => {
    if (!this.hgPending)
      this.setState({ ...hgPatch, hgQuote: null, hgError: "" });
  };

  hgPreview = () =>
    this.hgRun(async () => {
      const {
        hgProduct,
        hgSKU,
        hgAddress,
        hgQuantity,
        hgPurchaseType,
        hgGroupID,
        hgCoins,
      } = this.state;
      const hgQuantityValue =
        hgPurchaseType === "single" ? Number(hgQuantity) : 1;
      const hgCoinsValue = Number(hgCoins || "0"); // 只接受整枚，实际可用金额由服务端计算。
      if (
        !hgSKU ||
        !hgAddress ||
        !Number.isInteger(hgQuantityValue) ||
        hgQuantityValue < 1 ||
        hgQuantityValue > 10 ||
        !/^\d{0,6}$/.test(hgCoins) ||
        hgCoinsValue > 100000 ||
        (hgPurchaseType === "group_join" && !hgGroupID)
      )
        throw new Error("请确认本人地址、购买数量、M 币数量及所选拼单。");
      const hgBody = {
        productId: hgProduct.productId,
        skuId: hgSKU.skuId,
        quantity: hgQuantityValue,
        addressId: hgAddress,
        purchaseType: hgPurchaseType,
        ...(hgGroupID && hgPurchaseType === "group_join"
          ? { groupId: hgGroupID }
          : {}),
        redeemCoins: hgCoinsValue,
      };
      const hgQuote = await HGCommerceVM.checkoutPreview(hgBody);
      return { hgQuote: { hgBody, hgQuote } };
    });

  hgCreate = () =>
    this.hgRun(async (hgSeq) => {
      if (!this.hgPending) {
        const { hgQuote, hgBody } = this.state.hgQuote;
        this.hgPending = {
          ...hgBody,
          redeemCoins: hgQuote.redeemCoins,
          expectedCent: hgQuote.totalCent,
          requestId: hgSecureRequestId(),
        };
      }
      let hgOrder;
      try {
        hgOrder = await HGCommerceVM.checkoutCreate(this.hgPending);
      } catch (hgException) {
        if (
          hgSeq === this.hgSeq &&
          [400, 403, 409, 422].includes(hgException.status)
        ) {
          this.hgPending = null;
          this.setState({ hgQuote: null });
        }
        throw hgException;
      }
      if (hgSeq === this.hgSeq) this.hgPending = null;
      return { hgOrder, hgRedirect: "", hgQuote: null };
    });

  hgAction = (hgAction) =>
    this.hgRun(async () => {
      const hgID = this.state.hgOrder.orderId; // 所有动作由 Go 校验同一买家。
      if (hgAction === "pay") {
        const hgResult = await HGCommerceVM.checkoutPayment(hgID);
        const hgURL = new URL(hgResult.redirectURL);
        if (hgURL.protocol !== "https:" || hgURL.username || hgURL.password)
          throw new Error("付款页地址无效。");
        return { hgRedirect: hgURL.href };
      }
      const hgOrder = await (hgAction === "cancel"
        ? HGCommerceVM.checkoutCancel(hgID)
        : hgAction === "refund"
        ? HGCommerceVM.checkoutRefund(hgID)
        : HGCommerceVM.checkoutRefresh(hgID));
      return { hgOrder, hgRedirect: "" };
    });

  hgLoadOrders = (hgCursor = "") =>
    this.hgRun(async () => {
      const hgPage = await (this.state.hgSellerMode
        ? HGCommerceVM.sellerOrders(hgCursor)
        : HGCommerceVM.checkoutOrders(hgCursor)); // 不累加历史订单页。
      return {
        hgOrders: hgPage.list || [],
        hgNext: hgPage.hasMore ? hgPage.nextCursor : "",
      };
    });

  renderInputs() {
    const {
      hgProduct,
      hgSKU,
      hgGroups,
      hgAddresses,
      hgAddress,
      hgQuantity,
      hgPurchaseType,
      hgGroupID,
      hgCoins,
      hgCoinsAllowed,
      hgBusy,
      hgQuote,
    } = this.state;
    if (!hgProduct) return null;
    if (!hgSKU)
      return (
        <p className={styles.surface}>
          所选规格已变更或无可售库存，请返回商品详情重新选择。
        </p>
      );
    const hgDisabled = hgBusy || Boolean(this.hgPending); // 幂等重试时不能修改正文。
    const hgCanGroup =
      hgGroups.length > 0 ||
      hgSKU.groupPriceCent > 0 ||
      hgPurchaseType === "group_join";
    return (
      <section className={`${styles.surface} ${styles.stack}`}>
        <h2>{hgProduct.title}</h2>
        <div className={styles.grid}>
          <label className={styles.field}>
            购买方式
            <select
              value={hgPurchaseType}
              disabled={hgDisabled}
              onChange={(e) =>
                this.hgChange({ hgPurchaseType: e.target.value, hgGroupID: "" })
              }
            >
              <option value="single">单独购买</option>
              {hgSKU.groupPriceCent > 0 && (
                <option value="group_create">发起拼单</option>
              )}
              {hgCanGroup && <option value="group_join">加入拼单</option>}
            </select>
          </label>
          {hgPurchaseType === "group_join" && (
            <label className={styles.field}>
              拼单
              <select
                value={hgGroupID}
                disabled={hgDisabled}
                onChange={(e) => this.hgChange({ hgGroupID: e.target.value })}
              >
                <option value="">选择可参加的团</option>
                {hgGroupID &&
                  !hgGroups.some(
                    (hgGroup) => hgGroup.groupId === hgGroupID
                  ) && <option value={hgGroupID}>分享的拼单</option>}
                {hgGroups.map((hgGroup) => (
                  <option key={hgGroup.groupId} value={hgGroup.groupId}>
                    {hgCentToYuan(hgGroup.unitCent)} · 已付{" "}
                    {hgGroup.paidMembers}/{hgGroup.targetMembers}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={styles.field}>
            收货地址
            <select
              value={hgAddress}
              disabled={hgDisabled}
              onChange={(e) => this.hgChange({ hgAddress: e.target.value })}
            >
              <option value="">请选择本人地址</option>
              {hgAddresses.map((hgItem) => (
                <option key={hgItem.addressId} value={hgItem.addressId}>
                  {hgItem.region} · {hgItem.detailAddress}
                </option>
              ))}
            </select>
          </label>
          {hgPurchaseType === "single" && (
            <label className={styles.field}>
              购买件数
              <input
                type="number"
                min={1}
                max={10}
                step={1}
                value={hgQuantity}
                disabled={hgDisabled}
                onChange={(e) => this.hgChange({ hgQuantity: e.target.value })}
              />
            </label>
          )}
          {hgCoinsAllowed && (
            <label className={styles.field}>
              试算抵扣 M 币
              <input
                inputMode="numeric"
                maxLength={6}
                value={hgCoins}
                disabled={hgDisabled}
                onChange={(e) => this.hgChange({ hgCoins: e.target.value })}
              />
            </label>
          )}
        </div>
        {hgPurchaseType !== "single" && (
          <p className={styles.muted}>
            每人一件，付款后才计算成团人数；到期未成团会原路退款。
          </p>
        )}
        <div className={styles.row}>
          <button
            type="button"
            disabled={hgDisabled}
            onClick={this.hgPreview}
            className={styles.secondary}
          >
            试算应付金额
          </button>
          {hgQuote && (
            <>
              <strong className={styles.price}>
                {hgCentToYuan(hgQuote.hgQuote.totalCent)}
              </strong>
              <span>确认时扣除 {hgQuote.hgQuote.redeemCoins} M 币</span>
              <button
                type="button"
                disabled={hgBusy}
                onClick={this.hgCreate}
                className={styles.primary}
              >
                {this.hgPending ? "按原请求重试" : "确认金额并创建订单"}
              </button>
            </>
          )}
        </div>
      </section>
    );
  }

  renderOrder() {
    const { hgOrder, hgBusy, hgRedirect, hgChannel } = this.state;
    // 只展示已装配的正式渠道，旧版本没有渠道字段时沿用通用入口。
    const hgPaymentLabel =
      hgChannel === "WECHAT"
        ? "微信支付"
        : hgChannel === "ALIPAY"
        ? "支付宝支付"
        : "获取正式付款入口";
    if (!hgOrder) return null;
    const hgGroup = hgOrder.group; // 无团时不展示拼单人数或分享入口。
    const hgShare = hgGroup
      ? `${ROUTE_PATH.COMMERCE_CHECKOUT}?${new URLSearchParams({
          productId: hgGroup.productId,
          skuId: hgGroup.skuId,
          groupId: hgGroup.groupId,
        })}`
      : "";
    return (
      <section
        className={`${styles.surface} ${styles.stack}`}
        aria-label="当前订单"
      >
        <h2>
          {hgOrder.closing && hgOrder.status === 1
            ? "关闭对账中"
            : hgOrderLabels[hgOrder.status]}
        </h2>
        <p>
          {hgCentToYuan(hgOrder.amountCent)} · 抵扣 {hgOrder.redeemCoins} M 币 ·{" "}
          {hgOrder.orderId}
        </p>
        {hgGroup && (
          <p>
            已确认付款 {hgGroup.paidMembers}/{hgGroup.targetMembers} 人。
            {hgGroup.status === 1 && hgGroup.paidMembers > 0 && (
              <button
                type="button"
                className={styles.secondary}
                onClick={() =>
                  this.hgRun(async () => {
                    await navigator.clipboard.writeText(
                      new URL(hgShare, window.location.origin).href
                    );
                    return { hgNotice: "已复制拼单邀请链接。" };
                  })
                }
              >
                复制拼单邀请链接
              </button>
            )}
          </p>
        )}
        <div className={styles.row}>
          {hgOrder.status === 1 && !hgOrder.closing && (
            <>
              <button
                type="button"
                className={styles.primary}
                disabled={hgBusy}
                onClick={() => this.hgAction("pay")}
              >
                {hgPaymentLabel}
              </button>
              <button
                type="button"
                className={styles.secondary}
                disabled={hgBusy}
                onClick={() => this.hgAction("cancel")}
              >
                取消待付订单
              </button>
            </>
          )}
          {hgRedirect && hgOrder.status === 1 && !hgOrder.closing && (
            <a
              href={hgRedirect}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.primary}
            >
              打开渠道付款页
            </a>
          )}
          <button
            type="button"
            className={styles.secondary}
            disabled={hgBusy}
            onClick={() => this.hgAction("refresh")}
          >
            查询支付或退款状态
          </button>
          {hgOrder.status === 2 && (
            <button
              type="button"
              className={styles.danger}
              disabled={hgBusy}
              onClick={() => {
                if (window.confirm("确认申请整笔未发货订单退款？"))
                  this.hgAction("refund");
              }}
            >
              申请未发货退款
            </button>
          )}
        </div>
      </section>
    );
  }

  renderSellerOrder() {
    const { hgOrder, hgCarrier, hgTracking, hgBusy } = this.state;
    if (!hgOrder) return null;
    return (
      <section
        className={`${styles.surface} ${styles.stack}`}
        aria-label="本店正式订单发货"
      >
        <h2>
          {hgOrder.title} · {hgOrderLabels[hgOrder.status]}
        </h2>
        <p>
          {hgOrder.receiverName} · {hgOrder.receiverPhone} ·{" "}
          {hgOrder.receiverAddress}
        </p>
        {hgOrder.status === 2 && (
          <form
            className={`${styles.grid} ${styles.row}`}
            onSubmit={(hgEvent) => {
              hgEvent.preventDefault();
              void this.hgRun(async () => {
                await HGCommerceVM.ship({
                  orderId: hgOrder.orderId,
                  carrier: hgCarrier.trim(),
                  trackingNumber: hgTracking.trim(),
                });
                const [hgOrderNow, hgPage] = await Promise.all([
                  HGCommerceVM.sellerOrderDetail(hgOrder.orderId),
                  HGCommerceVM.sellerOrders(),
                ]);
                return {
                  hgOrder: hgOrderNow,
                  hgOrders: hgPage.list || [],
                  hgNext: hgPage.hasMore ? hgPage.nextCursor : "",
                  hgCarrier: "",
                  hgTracking: "",
                  hgNotice: "已登记本店发货。",
                };
              });
            }}
          >
            <label className={styles.field}>
              承运商
              <input
                maxLength={64}
                required
                value={hgCarrier}
                onChange={(hgEvent) =>
                  this.setState({ hgCarrier: hgEvent.target.value })
                }
              />
            </label>
            <label className={styles.field}>
              运单号
              <input
                maxLength={128}
                pattern={"[A-Za-z0-9_.\\-]+"}
                required
                value={hgTracking}
                onChange={(hgEvent) =>
                  this.setState({ hgTracking: hgEvent.target.value })
                }
              />
            </label>
            <button
              type="submit"
              className={styles.primary}
              disabled={hgBusy || !hgCarrier.trim() || !hgTracking.trim()}
            >
              确认发货
            </button>
          </form>
        )}
      </section>
    );
  }

  renderOrders() {
    const { hgOrders, hgNext, hgBusy, hgSellerMode } = this.state;
    return (
      <section className={`${styles.surface} ${styles.stack}`}>
        <div className={`${styles.row} ${styles.split}`}>
          <h2>{hgSellerMode ? "本店正式订单" : "我的正式订单"}</h2>
          <button
            type="button"
            className={styles.secondary}
            disabled={hgBusy}
            onClick={() => this.hgLoadOrders()}
          >
            重新读取
          </button>
        </div>
        {!hgOrders.length && <p className={styles.muted}>本页暂无订单。</p>}
        {hgOrders.map((hgItem) => (
          <div className={`${styles.row} ${styles.split}`} key={hgItem.orderId}>
            <span>
              {hgItem.title} · {hgOrderLabels[hgItem.status]}
            </span>
            <button
              type="button"
              className={styles.secondary}
              disabled={hgBusy}
              onClick={() =>
                this.hgRun(async () => ({
                  hgOrder: await (hgSellerMode
                    ? HGCommerceVM.sellerOrderDetail(hgItem.orderId)
                    : HGCommerceVM.checkoutDetail(hgItem.orderId)),
                  hgRedirect: "",
                  hgCarrier: "",
                  hgTracking: "",
                }))
              }
            >
              查看订单
            </button>
          </div>
        ))}
        {hgNext && (
          <button
            type="button"
            className={styles.secondary}
            disabled={hgBusy}
            onClick={() => this.hgLoadOrders(hgNext)}
          >
            下一页
          </button>
        )}
      </section>
    );
  }

  render() {
    const { hgAvailable, hgLoading, hgError, hgNotice, hgSellerMode } =
      this.state;
    return (
      <main
        className={`${styles.studio} ${styles.detailPage}`}
        aria-label="正式人民币结算"
      >
        <header className={styles.hero}>
          <div>
            <span className={styles.eyebrow}>MLC 商城 · CNY</span>
            <h1>人民币结算</h1>
          </div>
          <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_PRODUCTS}>
            返回目录
          </Link>
        </header>
        {hgError && (
          <p className={styles.error} role="alert">
            {hgError}
          </p>
        )}
        {hgNotice && (
          <p className={styles.notice} role="status">
            {hgNotice}
          </p>
        )}
        {hgLoading ? (
          <p role="status" className={styles.surface}>
            正在读取交易资料…
          </p>
        ) : hgAvailable ? (
          <>
            {hgSellerMode ? (
              this.renderSellerOrder()
            ) : (
              <>
                {this.renderInputs()}
                {this.renderOrder()}
              </>
            )}
            {this.renderOrders()}
          </>
        ) : (
          <p className={styles.surface}>
            当前环境未装配正式人民币支付渠道，不能创建订单或扣减 M 币。
          </p>
        )}
      </main>
    );
  }
}

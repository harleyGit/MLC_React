import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page.jsx";
import { HGPermissionGate } from "../../../iam/hg_permission.jsx";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes.js";
import HGAddressBookVM from "../../user/address/hg_address_book_vm.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgSimSync } from "../hg_trade/hg_sim_sync.js";
import sim from "../hg_trade/hg_sim_trade.module.css";
import {
  hgSimCommandKey,
  hgSimID,
  hgSimIDPattern,
  hgSimWaybillNo,
  hgSimLabels,
  hgSimLatest,
  hgSimMoney,
  hgSimTime,
} from "../hg_trade/hg_sim_trade_model.js";
import { HGSimItem, HGSimPager, HGSimState } from "../hg_trade/hg_sim_trade_view.jsx";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";

const hgDispatchActions = {
  pack: { path: "pack", label: "确认打包" },
  pickup: { path: "pickups", label: "预约取件" },
  waybill: { path: "waybills", label: "登记手工运单" },
  cancelPickup: { path: "pickups/cancel", label: "撤销未揽收运单" },
}; // 服务端操作名与相应的命令路径保持一致。
const hgBeforeCarrier = new Set([
  "WAIT_PACK",
  "PACKED",
  "PICKUP_REQUESTED",
  "WAIT_PICKUP",
  "PICKUP_FAILED",
]);

/** 发货抽屉按订单即时查证；只有明确请求并由 Go 记审计后才短暂展示收件原文。 */
export default class HGSimDispatch extends React.Component {
  state = {
    order: null, // 权威履约摘要，不含收件原文。
    track: null, // 当前有效运单及一页轨迹。
    pickupAddress: null, // 仅保留默认地址 ID 和展示地址，null 表示当前没有可用默认地址。
    pickupLoading: false, // 进入预约或从地址管理返回后重新核验默认地址。
    pickupError: false, // 区分地址接口失败与未设置地址。
    waybillNo: "", // 手工运单表单当前值，打开时生成，可编辑或刷新。
    cursor: "", // 同一有效运单的轨迹页。
    receiver: null, // 临时解封，隐藏/换状态/关闭后立即清除。
    action: "", // 当前打开的命令表单。
    busy: false, // 单次写入或审计解封在途。
    loading: true, // 尚未读取详情。
    error: "", // 详情或命令失败。
    notice: "", // 已受理等反馈。
  };
  scope = null; // 抽屉私有生命周期。
  read = null; // 读取详情和轨迹的最新序列。
  pickupRead = null; // 预约表单自己的地址请求，关闭或切换动作时取消。
  receiverRead = null; // 允许隐藏标签时取消审计解封的在途读取。
  receiverTimer = null; // 原文最多停留 60 秒。
  sync = null; // 退出抽屉清理通知、提交后恢复补读。
  flight = false; // 同一帧不重复发命令。
  commands = new Map(); // 不含地址和身份信息的原履约请求键。

  componentDidMount() {
    this.scope = new AbortController();
    this.sync = hgSimSync(this.load);
    document.addEventListener("visibilitychange", this.hideIfBackground);
    window.addEventListener("blur", this.hideReceiver);
    window.addEventListener("focus", this.refreshPickupAddress);
  }
  componentWillUnmount() {
    this.scope?.abort();
    this.read?.abort();
    this.pickupRead?.abort();
    this.receiverRead?.abort();
    clearTimeout(this.receiverTimer);
    this.sync?.stop();
    document.removeEventListener("visibilitychange", this.hideIfBackground);
    window.removeEventListener("blur", this.hideReceiver);
    window.removeEventListener("focus", this.refreshPickupAddress);
  }

  request(method, path, body, signal = this.scope.signal) {
    return HGSimTradeVM.request(
      method,
      `/merchant/${path}`,
      { shopId: this.props.shopId, ...body },
      { owner: this.props.owner, signal }
    );
  }

  load = async (force = false) => {
    if (this.flight && !force) return true;
    const orderId = this.props.orderId;
    const cursor = this.state.cursor;
    this.read?.abort();
    const read = new AbortController(); // 更换轨迹页或刷新时丢弃之前的结果。
    this.read = read;
    try {
      const [order, track] = await Promise.all([
        this.request("get", "orders/detail", { orderId }, read.signal),
        this.request(
          "get",
          "orders/logistics",
          { orderId, cursor },
          read.signal
        ),
      ]);
      if (read.signal.aborted) return false;
      if (
        order.version !== this.state.order?.version ||
        !order.allowedActions?.includes("receiver")
      )
        this.hideReceiver();
      this.setState((state) => ({
        order: hgSimLatest(state.order, order),
        track: hgSimLatest(state.track, track),
        loading: false,
      }));
      return ["PICKUP_REQUESTED", "WAIT_PICKUP", "SHIPPING"].includes(
        order.fulfillmentStatus
      );
    } catch (error) {
      if (!read.signal.aborted) {
        this.hideReceiver();
        this.setState({
          loading: false,
          error: error.message || "无法读取履约详情。",
          ...(error.status === 403 || error.status === 404
            ? { order: null, track: null }
            : {}),
        });
      }
      return !read.signal.aborted && ![403, 404].includes(error.status);
    }
  };

  hideIfBackground = () => {
    if (document.hidden) this.hideReceiver();
  };
  hideReceiver = () => {
    this.receiverRead?.abort();
    clearTimeout(this.receiverTimer);
    if (this.state.receiver) this.setState({ receiver: null });
  };

  reveal = async () => {
    const order = this.state.order;
    if (
      this.flight ||
      !order?.allowedActions?.includes("receiver") ||
      !hgBeforeCarrier.has(order.fulfillmentStatus)
    )
      return;
    this.hideReceiver();
    const read = new AbortController(); // 不允许隐藏窗口后才到达的原文重新出现。
    this.receiverRead = read;
    this.flight = true;
    this.setState({ busy: true, error: "" });
    try {
      const receiver = await this.request(
        "post",
        "fulfillment/receiver",
        { orderId: order.orderId },
        read.signal
      );
      if (
        !read.signal.aborted &&
        !document.hidden &&
        this.state.order?.version === order.version
      ) {
        this.setState({ receiver });
        this.receiverTimer = setTimeout(this.hideReceiver, 60_000);
      }
    } catch (error) {
      if (!read.signal.aborted)
        this.setState({ error: error.message || "收件信息解封失败。" });
    } finally {
      this.flight = false;
      if (!this.scope.signal.aborted) this.setState({ busy: false });
    }
  };

  /** 预约打开或从地址簿返回时，只读取当前店主的默认地址。 */
  refreshPickupAddress = async () => {
    if (this.state.action !== "pickup" || this.flight) return;
    this.pickupRead?.abort();
    const hgRead = new AbortController(); // 地址请求独立于订单轮询，切换操作时丢弃旧结果。
    this.pickupRead = hgRead;
    this.setState({ pickupLoading: true, pickupError: false });
    try {
      const hgAddresses = await HGAddressBookVM.listAddresses(
        HGSimTradeVM.options("get", { owner: this.props.owner, signal: hgRead.signal })
      ); // 本人地址簿，筛选后只保留预约所需字段。
      if (hgRead.signal.aborted) return;
      const hgDefault = hgAddresses.find((hgAddress) => hgAddress.isDefault && hgSimID(hgAddress.addressId)); // 必须显式设为默认。
      this.setState({
        pickupAddress: hgDefault ? { id: hgDefault.addressId, text: `${hgDefault.region} ${hgDefault.detailAddress}` } : null,
        pickupLoading: false,
      });
    } catch {
      if (!hgRead.signal.aborted) this.setState({ pickupAddress: null, pickupLoading: false, pickupError: true });
    }
  };

  /** 选择履约动作时清理旧地址读取，手工运单首次打开即生成。 */
  openAction = (action) => {
    if (action === this.state.action) return;
    this.pickupRead?.abort();
    this.setState({
      action,
      error: "",
      pickupAddress: null,
      pickupLoading: action === "pickup",
      pickupError: false,
      waybillNo: action === "waybill" ? hgSimWaybillNo() : "",
    }, this.refreshPickupAddress);
  };

  /** 更换可编辑的模拟运单号，提交前保留在当前表单。 */
  refreshWaybillNo = () => {
    const hgWaybill = hgSimWaybillNo(this.state.waybillNo); // 避免刷新后仍显示同一单号。
    this.setState({ waybillNo: hgWaybill });
  };

  /** 提交当前动作，预约只传默认地址标识，由 Go 校验归属。 */
  submit = async (event) => {
    event.preventDefault();
    const { action, order, track, pickupAddress, pickupLoading, waybillNo } = this.state; // 当前表单提交快照。
    if (this.flight || !order?.allowedActions?.includes(action)) return;
    const fields = new FormData(event.currentTarget); // 表单只包含对应操作需要的字段。
    const body = { orderId: order.orderId, version: order.version }; // 服务端按订单版本受理。
    const path = `fulfillment/${hgDispatchActions[action].path}`; // 路由固定到已授权动作。
    if (action === "waybill") body.waybillNo = waybillNo.trim();
    if (action === "cancelPickup") body.shipmentId = track.shipment.shipmentId;
    if (action === "pickup") {
      if (pickupLoading || !pickupAddress) return;
      const start = new Date(String(fields.get("start"))); // 本地输入转换为带 UTC 的线协议。
      const end = new Date(String(fields.get("end"))); // 结束需晚于开始，窗口最多八小时。
      if (!(end > start) || end - start > 8 * 3_600_000) {
        this.setState({ error: "取件结束时间须晚于开始时间，预约时间窗最多八小时。" });
        return;
      }
      body.pickupAddressId = pickupAddress.id;
      body.windowStart = start.toISOString();
      body.windowEnd = end.toISOString();
    }
    body.requestId = hgSimCommandKey(this.commands, path, body);
    this.hideReceiver();
    this.flight = true;
    this.setState({ busy: true, error: "", notice: "" });
    try {
      await this.request("post", path, body);
      if (!this.scope.signal.aborted)
        this.setState({
          action: "",
          pickupAddress: null,
          waybillNo: "",
          cursor: "",
          notice:
            action === "pickup"
              ? "取件预约已受理，等待承运商确认，尚未揽收。"
              : "操作已受理，正在读取最新履约状态。",
        });
    } catch (error) {
      if (!this.scope.signal.aborted)
        this.setState({
          error: error.message || "操作结果待查询；重提相同内容会使用原请求。",
        });
    } finally {
      this.flight = false;
      if (!this.scope.signal.aborted)
        this.setState({ busy: false }, () => {
          this.sync?.recheck();
          if (action === "pickup") void this.refreshPickupAddress();
        });
    }
  };

  renderShipment() {
    const { track, cursor, busy } = this.state;
    const shipment = track?.shipment;
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <h3>可信物流</h3>
        {shipment ? (
          <>
            <p>
              {shipment.carrierCode === "MLC_DEMO" ? "MLC 快递" : "手工运单"} ·{" "}
              {shipment.waybillNo || "等待分配运单号"}
            </p>
            <p>
              包裹 <HGSimState value={shipment.status} /> · 预约{" "}
              {hgSimLabels[shipment.pickupStatus] || shipment.pickupStatus}
            </p>
            {shipment.failureCode && (
              <p role="status">预约失败：{shipment.failureCode}。</p>
            )}
            {shipment.windowStart && (
              <p>
                取件时间：{hgSimTime(shipment.windowStart)} —{" "}
                {hgSimTime(shipment.windowEnd)}
              </p>
            )}
            {track.events.length > 0 && (
              <ol className={sim.timeline}>
                {track.events.map((entry) => (
                  <li key={entry.eventId}>
                    <HGSimState value={entry.type} />
                    <time>{hgSimTime(entry.occurredAt)}</time>
                  </li>
                ))}
              </ol>
            )}
            <HGSimPager
              cursor={cursor}
              next={track.nextCursor}
              loading={busy}
              onPage={(value) =>
                this.setState({ cursor: value }, () => this.sync?.recheck())
              }
            />
          </>
        ) : (
          <p>暂无有效运单。</p>
        )}
        <p>录单和预约只到待取件；可信物流确认揽收后才进入运输。</p>
      </section>
    );
  }

  /** 没有默认地址时引导去地址簿，返回此页后自动刷新并保留时间表单。 */
  renderPickupAddress() {
    const { pickupAddress, pickupLoading, pickupError } = this.state; // 默认地址的读取结果。
    if (pickupLoading) return <p role="status">正在读取默认取件地址…</p>;
    if (pickupError) return (
      <div className={sim.bar}>
        <p role="alert">暂时无法读取默认地址。</p>
        <button type="button" className={styles.secondary} onClick={this.refreshPickupAddress}>重试</button>
      </div>
    );
    if (pickupAddress) return <p>默认取件地址：{pickupAddress.text}</p>;
    return (
      <div className={sim.bar}>
        <p>请先在地址簿设置默认地址。</p>
        <Link className={styles.secondary} to={ROUTE_PATH.ADDRESS_BOOK} target="_blank" rel="noopener noreferrer">
          去设置默认地址
        </Link>
      </div>
    );
  }

  /** 手工录单支持自动填充、编辑和刷新；模拟单号需提交后才登记。 */
  renderWaybillFields() {
    const { waybillNo, busy } = this.state; // 当前单号与提交门闩。
    return (
      <div className={`${styles.field} ${sim.waybillField}`}>
        <label htmlFor="hg-sim-waybill-no">运单号</label>
        <div className={sim.waybillRow}>
          <input
            id="hg-sim-waybill-no"
            name="waybillNo"
            maxLength={64}
            pattern={hgSimIDPattern}
            required
            disabled={busy}
            value={waybillNo}
            onChange={(hgEvent) => this.setState({ waybillNo: hgEvent.target.value })}
          />
          <button type="button" className={styles.secondary} disabled={busy} onClick={this.refreshWaybillNo}>
            刷新单号
          </button>
        </div>
        <small>模拟运单号，仅用于模拟物流。</small>
      </div>
    );
  }

  renderCommand() {
    const { action, busy, track, order, pickupAddress, pickupLoading } = this.state; // 操作表单及当前可用地址。
    const actions = (order.allowedActions || []).filter(
      (name) =>
        hgDispatchActions[name] &&
        (name !== "cancelPickup" ||
          (hgBeforeCarrier.has(order.fulfillmentStatus) && track?.shipment))
    );
    return (
      <HGPermissionGate
        permission={HG_PERMISSIONS.MALL_ORDER_SHIP}
        scopeType="shop"
        scopeId={this.props.shopId}
      >
        <div className={sim.bar}>
          {actions.map((name) => (
            <button
              key={name}
              className={styles.secondary}
              type="button"
              disabled={busy}
              onClick={() => this.openAction(name)}
            >
              {hgDispatchActions[name].label}
            </button>
          ))}
        </div>
        {actions.includes(action) && (
          <form
            key={action}
            className={`${styles.box} ${styles.stack}`}
            onSubmit={this.submit}
          >
            {action === "pickup" && (
              <>
                {this.renderPickupAddress()}
                <p>请填写本地时间，预约窗口最多八小时。</p>
                <label className={styles.field}>
                  取件开始
                  <input name="start" type="datetime-local" required />
                </label>
                <label className={styles.field}>
                  取件结束
                  <input name="end" type="datetime-local" required />
                </label>
              </>
            )}
            {action === "waybill" && this.renderWaybillFields()}
            {action === "cancelPickup" && (
              <p>撤销当前运单后可重新安排取件；原运单及历史保留。</p>
            )}
            <button
              className={styles.primary}
              type="submit"
              disabled={busy || (action === "pickup" && (pickupLoading || !pickupAddress))}
            >
              确认提交履约动作
            </button>
          </form>
        )}
      </HGPermissionGate>
    );
  }

  renderReceiver() {
    const { order, busy, receiver } = this.state;
    const canView =
      order.allowedActions?.includes("receiver") &&
      hgBeforeCarrier.has(order.fulfillmentStatus);
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <h3>收货信息</h3>
        <p>
          默认遮蔽。仅在备货和取件期间有履约权限的店主可解封，读取会记录审计。
        </p>
        {canView && (
          <HGPermissionGate
            permission={HG_PERMISSIONS.MALL_ORDER_SHIP}
            scopeType="shop"
            scopeId={this.props.shopId}
          >
            {receiver ? (
              <div className={sim.privacy}>
                <p>
                  {receiver.receiverName} · {receiver.receiverPhone}
                </p>
                <p>
                  {receiver.region} {receiver.detailAddress}
                </p>
                {receiver.remark && <p>备注：{receiver.remark}</p>}
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={this.hideReceiver}
                >
                  遮蔽收件人
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={styles.secondary}
                disabled={busy}
                onClick={this.reveal}
              >
                查看买家订单临时信息
              </button>
            )}
          </HGPermissionGate>
        )}
      </section>
    );
  }

  render() {
    const { order, loading, error, notice } = this.state;
    return (
      <HGModalPage
        visible
        title="本店履约"
        desktopMode="drawer"
        mobileMode="fullscreen"
        onClose={this.props.onClose}
      >
        <div className={`${styles.studio} ${styles.stack} ${sim.trade}`}>
          {loading && <p role="status">正在读取履约详情…</p>}
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          {order && (
            <>
              <p>
                {order.orderId} · <HGSimState value={order.fulfillmentStatus} />
              </p>
              <HGSimItem order={order} />
              <p>
                应付 {hgSimMoney(order.amountMinor)} · 结算{" "}
                <HGSimState value={order.settlementStatus} />
              </p>
              {this.renderReceiver()}
              {this.renderCommand()}
              {this.renderShipment()}
            </>
          )}
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              this.setState({ error: "" });
              this.sync?.recheck();
            }}
          >
            刷新履约详情
          </button>
        </div>
      </HGModalPage>
    );
  }
}

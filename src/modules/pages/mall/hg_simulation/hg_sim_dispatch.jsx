import React from "react";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page.jsx";
import { HGPermissionGate } from "../../../iam/hg_permission.jsx";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes.js";
import styles from "../hg_commerce_studio.module.css";
import { hgSimSync } from "./hg_sim_sync.js";
import sim from "./hg_sim_trade.module.css";
import {
  hgSimCommandKey,
  hgSimIDPattern,
  hgSimLabels,
  hgSimLatest,
  hgSimMoney,
  hgSimTime,
} from "./hg_sim_trade_model.js";
import { HGSimItem, HGSimPager, HGSimState } from "./hg_sim_trade_view.jsx";
import HGSimTradeVM from "./hg_sim_trade_vm.jsx";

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
    point: null, // 店铺取件点，空标签表示未设置。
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
  }
  componentWillUnmount() {
    this.scope?.abort();
    this.read?.abort();
    this.receiverRead?.abort();
    clearTimeout(this.receiverTimer);
    this.sync?.stop();
    document.removeEventListener("visibilitychange", this.hideIfBackground);
    window.removeEventListener("blur", this.hideReceiver);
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
      const [order, track, point] = await Promise.all([
        this.request("get", "orders/detail", { orderId }, read.signal),
        this.request(
          "get",
          "orders/logistics",
          { orderId, cursor },
          read.signal
        ),
        this.request("get", "pickup-point", {}, read.signal),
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
        point,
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

  submit = async (event) => {
    event.preventDefault();
    const { action, order, track } = this.state;
    if (!order || this.flight) return;
    const fields = new FormData(event.currentTarget); // 表单只包含对应操作需要的字段。
    const body = { orderId: order.orderId, version: order.version };
    let path = "pickup-point";
    if (action === "point") {
      delete body.orderId;
      delete body.version;
      body.label = String(fields.get("label")).trim();
    } else {
      if (!order.allowedActions?.includes(action)) return;
      path = `fulfillment/${hgDispatchActions[action].path}`;
      if (action === "waybill")
        body.waybillNo = String(fields.get("waybillNo")).trim();
      if (action === "cancelPickup")
        body.shipmentId = track.shipment.shipmentId;
      if (action === "pickup") {
        const start = new Date(String(fields.get("start"))); // 本地输入转换为带 UTC 的线协议。
        const end = new Date(String(fields.get("end")));
        if (!(end > start) || end - start > 8 * 3_600_000) {
          this.setState({
            error: "取件结束时间须晚于开始时间，预约时间窗最多八小时。",
          });
          return;
        }
        body.windowStart = start.toISOString();
        body.windowEnd = end.toISOString();
      }
      body.requestId = hgSimCommandKey(this.commands, path, body);
    }
    this.hideReceiver();
    this.flight = true;
    this.setState({ busy: true, error: "", notice: "" });
    try {
      await this.request("post", path, body);
      if (!this.scope.signal.aborted)
        this.setState({
          action: "",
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
        this.setState({ busy: false }, () => this.sync?.recheck());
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

  renderCommand() {
    const { action, busy, track, point, order } = this.state;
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
          <button
            className={styles.secondary}
            type="button"
            disabled={busy}
            onClick={() => this.setState({ action: "point", error: "" })}
          >
            设置默认取件点
          </button>
          {actions.map((name) => (
            <button
              key={name}
              className={styles.secondary}
              type="button"
              disabled={busy}
              onClick={() => this.setState({ action: name, error: "" })}
            >
              {hgDispatchActions[name].label}
            </button>
          ))}
        </div>
        {action && (action === "point" || actions.includes(action)) && (
          <form
            key={action}
            className={`${styles.box} ${styles.stack}`}
            onSubmit={this.submit}
          >
            {action === "point" && (
              <label className={styles.field}>
                取件点标签
                <input
                  name="label"
                  maxLength={100}
                  defaultValue={point?.label || ""}
                  required
                />
              </label>
            )}
            {action === "pickup" && (
              <>
                <p>
                  取件点：{point?.label || "尚未设置默认取件点"}
                  。请填写本地时间，预约窗口最多八小时。
                </p>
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
            {action === "waybill" && (
              <label className={styles.field}>
                运单号
                <input
                  name="waybillNo"
                  maxLength={64}
                  pattern={hgSimIDPattern}
                  required
                />
              </label>
            )}
            {action === "cancelPickup" && (
              <p>撤销当前运单后可重新安排取件；原运单及历史保留。</p>
            )}
            <button
              className={styles.primary}
              type="submit"
              disabled={busy || (action === "pickup" && !point?.label)}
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
                审计解封收件信息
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

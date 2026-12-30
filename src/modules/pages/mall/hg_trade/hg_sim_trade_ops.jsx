import React from "react";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector.jsx";
import { HGIAMContext } from "../../../iam/hg_iam_provider.jsx";
import styles from "../hg_commerce_studio.module.css";
import sim from "./hg_sim_trade.module.css";
import {
  hgSimCommandKey,
  hgSimIDPattern,
  hgSimLabels,
  hgSimMoney,
  hgSimTime,
} from "./hg_sim_trade_model.js";
import { HGSimPager, HGSimState } from "./hg_sim_trade_view.jsx";
import HGSimTradeVM from "./hg_sim_trade_vm.jsx";

const hgCarrierStates = [
  "CARRIER_ACCEPTED",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
]; // 仅已登记运单的受信事件类型。

export default function HGSimTradeOps({ selectedKey }) {
  return (
    <HGIAMContext.Consumer>
      {({ snapshot }) => (
        <HGSimOpsLookup
          key={snapshot?.user_id}
          owner={snapshot?.user_id}
          carrier={selectedKey === "mall_sim_logistics"}
        />
      )}
    </HGIAMContext.Consumer>
  );
}

/** 独立的承运商和 readonly 售后入口使用各自的权限，均不显示收货原文。 */
class HGSimOpsLookup extends React.Component {
  state = {
    id: "", // 最近已提交的订单或工单业务号。
    result: null, // 当前运单及轨迹页，或运营售后摘要。
    cursor: "", // 仅当前运单的轨迹游标。
    type: "CARRIER_ACCEPTED", // 承运商明确选择的事件。
    error: "", // 只展示公开业务提示。
    notice: "", // 服务端返回的受理结果。
    loading: false, // 查证在途。
    busy: false, // 写入在途。
  };
  scope = null; // 账号离开后不更新此页。
  read = null; // 最近一次查询，不接受更早响应。
  flight = false; // 防重复点击。
  commands = new Map(); // 保留相同物流事件的请求键。

  componentDidMount() {
    this.scope = new AbortController();
  }
  componentWillUnmount() {
    this.scope?.abort();
    this.read?.abort();
  }

  request(method, path, body, signal = this.scope.signal) {
    return HGSimTradeVM.request(method, `/ops/${path}`, body, {
      signal,
      owner: this.props.owner,
    });
  }

  load = async (id, cursor = "") => {
    this.read?.abort();
    const read = new AbortController();
    const carrier = this.props.carrier;
    this.read = read;
    this.setState({ id, cursor, result: null, loading: true, error: "" });
    try {
      const result = carrier
        ? await this.request(
            "get",
            "logistics",
            { orderId: id, cursor },
            read.signal
          )
        : await this.request(
            "get",
            "after-sales/detail",
            { afterSaleId: id },
            read.signal
          );
      if (!read.signal.aborted) this.setState({ result, loading: false });
    } catch (error) {
      if (!read.signal.aborted)
        this.setState({
          loading: false,
          error: error.message || "暂无法读取工单或物流。",
        });
    }
  };

  submitTracking = async (event) => {
    event.preventDefault();
    const { id, type, result } = this.state;
    const shipment = result?.shipment;
    if (!shipment?.waybillNo || this.flight) return;
    const fields = new FormData(event.currentTarget); // 业务发生时间由授权承运商填写。
    const time = new Date(String(fields.get("occurredAt")));
    if (!Number.isFinite(time.getTime())) return;
    const body = {
      type,
      occurredAt: time.toISOString(),
      shipmentId: shipment.shipmentId,
      waybillNo: shipment.waybillNo,
      carrierCode: shipment.carrierCode,
    };
    const eventId = hgSimCommandKey(this.commands, "logistics/events", body);
    this.flight = true;
    this.setState({ busy: true, notice: "", error: "" });
    try {
      await this.request("post", "logistics/events", { ...body, eventId });
      if (!this.scope.signal.aborted) {
        this.setState({ notice: "事件已受理，正在核对当前运单轨迹。" });
        void this.load(id);
      }
    } catch (error) {
      if (!this.scope.signal.aborted)
        this.setState({ error: error.message || "事件结果待查询。" });
    } finally {
      this.flight = false;
      if (!this.scope.signal.aborted) this.setState({ busy: false });
    }
  };

  renderCarrier(result) {
    const { shipment, events, nextCursor } = result;
    const { id, type, cursor, busy } = this.state;
    return (
      <>
        {shipment ? (
          <p>
            {shipment.carrierCode} · {shipment.waybillNo || "待分配单号"} ·{" "}
            <HGSimState value={shipment.status} />
          </p>
        ) : (
          <p>暂无有效运单。</p>
        )}
        {events.length > 0 && (
          <ol className={sim.timeline}>
            {events.map((entry) => (
              <li key={entry.eventId}>
                <HGSimState value={entry.type} />{" "}
                <time>{hgSimTime(entry.occurredAt)}</time>
              </li>
            ))}
          </ol>
        )}
        <HGSimPager
          cursor={cursor}
          next={nextCursor}
          loading={busy}
          onPage={(value) => this.load(id, value)}
        />
        {shipment?.waybillNo && shipment.status !== "DELIVERED" && (
          <form className={sim.bankControls} onSubmit={this.submitTracking}>
            <label className={styles.field} htmlFor="hg-sim-carrier-type">
              可信事件
              <HGDropdownSelector
                id="hg-sim-carrier-type"
                value={type}
                disabled={busy}
                options={hgCarrierStates.map((value) => ({
                  value,
                  label: hgSimLabels[value],
                }))}
                onChange={(value) => this.setState({ type: value })}
              />
            </label>
            <label className={styles.field}>
              发生时间（本地）
              <input
                name="occurredAt"
                type="datetime-local"
                step="1"
                required
              />
            </label>
            <button className={styles.primary} type="submit" disabled={busy}>
              登记可信轨迹
            </button>
          </form>
        )}
      </>
    );
  }

  render() {
    const carrier = this.props.carrier;
    const { result, loading, busy, notice, error } = this.state;
    return (
      <section
        className={`${styles.studio} ${styles.surface} ${styles.stack} ${sim.trade}`}
      >
        <h1>{carrier ? "承运商" : "售后核对"}</h1>
        <p>
          {carrier
            ? "只针对当前运单；由可信事件推进揽收、运输和签收。"
            : "按售后工单查看资金及处理状态。"}
        </p>
        <form
          className={sim.bankControls}
          onSubmit={(event) => {
            event.preventDefault();
            this.setState({ notice: "" });
            void this.load(
              String(new FormData(event.currentTarget).get("id")).trim()
            );
          }}
        >
          <label className={styles.field}>
            {carrier ? "订单号" : "售后工单"}
            <input name="id" maxLength={64} pattern={hgSimIDPattern} required />
          </label>
          <button
            className={styles.secondary}
            type="submit"
            disabled={loading || busy}
          >
            查询
          </button>
        </form>
        {loading && <p role="status">正在读取记录…</p>}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {result &&
          (carrier ? (
            this.renderCarrier(result)
          ) : (
            <div className={styles.box}>
              <p>
                {result.afterSaleId} · 订单 {result.orderId} ·{" "}
                <HGSimState value={result.status} />
              </p>
              <p>
                {result.quantity} 件 · {hgSimMoney(result.amountMinor)}
              </p>
              {result.exception && <p>人工核对原因：{result.exception}</p>}
              {result.refundId && <p>原路退款：{result.refundId}</p>}
            </div>
          ))}
      </section>
    );
  }
}

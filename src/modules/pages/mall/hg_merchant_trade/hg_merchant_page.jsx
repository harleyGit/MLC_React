import React from "react";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector.jsx";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page.jsx";
import { hgEvaluateAccess } from "../../../iam/hg_access_evaluator.js";
import { HGIAMContext } from "../../../iam/hg_iam_provider.jsx";
import { HGPermissionGate } from "../../../iam/hg_permission.jsx";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes.js";
import styles from "../hg_commerce_studio.module.css";
import HGMallVM from "../hg_mall_vm.js";
import HGSimDispatch from "./hg_dispatch.jsx";
import { hgSimSync } from "../hg_trade/hg_sim_sync.js";
import sim from "../hg_trade/hg_sim_trade.module.css";
import {
  hgSimCommandKey,
  hgSimID,
  hgSimIDPattern,
  hgSimLabels,
  hgSimMoney,
  hgSimTime,
} from "../hg_trade/hg_sim_trade_model.js";
import { HGSimPager, HGSimState } from "../hg_trade/hg_sim_trade_view.jsx";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";

const hgSections = [
  ["orders", "订单与发货"],
  ["after-sales", "售后审核"],
  ["settlements", "结算流水"],
]; // 使用路由已声明的本店资源名。
const hgStates = [
  "",
  "WAIT_PACK",
  "PACKED",
  "PICKUP_REQUESTED",
  "WAIT_PICKUP",
  "PICKUP_FAILED",
  "SHIPPING",
  "DELIVERED",
];
const hgSaleActions = {
  approve: "同意申请",
  receiveReturn: "验收已退回商品",
  reject: "拒绝售后",
};

/** 只以既有本人商家审核结果确定店铺，不从地址栏接受 shopId。 */
export default class HGSimMerchantPage extends React.Component {
  static contextType = HGIAMContext; // 授权变更实时取消工作台挂载。
  state = { merchant: null, loading: true, error: "" }; // 状态未知时不挂载本店页面。
  scope = null; // 读取本人商家资格的单次请求。
  componentDidMount() {
    void this.load();
  }
  componentWillUnmount() {
    this.scope?.abort();
  }

  load = async () => {
    this.scope?.abort();
    const scope = new AbortController(); // 重新核验时取消旧结果。
    this.scope = scope;
    this.setState({ loading: true, error: "" });
    try {
      const merchant = await HGMallVM.request(
        "get",
        "MALL_MERCHANT",
        {},
        HGSimTradeVM.options("get", {
          owner: this.props.owner,
          signal: scope.signal,
        })
      );
      if (!scope.signal.aborted) this.setState({ merchant, loading: false });
    } catch (error) {
      if (!scope.signal.aborted)
        this.setState({
          loading: false,
          error: error.message || "无法核验本人店铺。",
        });
    }
  };

  render() {
    const { merchant, loading, error } = this.state;
    if (loading) return <p role="status">正在核验本人店铺…</p>;
    if (error)
      return (
        <p role="alert">
          {error}{" "}
          <button
            type="button"
            className={styles.secondary}
            onClick={this.load}
          >
            重试
          </button>
        </p>
      );
    if (merchant?.status !== 1 || !hgSimID(merchant.merchantId))
      return <p role="status">已审核店主才可处理本店交易。</p>;
    const { snapshot, status, refresh } = this.context;
    if (status === "loading") return <p role="status">正在核验本店权限…</p>;
    if (status === "error")
      return (
        <p role="alert">
          本店权限暂无法核验。{" "}
          <button type="button" className={styles.secondary} onClick={refresh}>
            重试权限查询
          </button>
        </p>
      );
    const access = hgEvaluateAccess(snapshot, {
      permission: HG_PERMISSIONS.MALL_ORDER_READ,
      scopeType: "shop",
      scopeId: merchant.merchantId,
    });
    return access.allowed ? (
      <HGSimShopWorkspace owner={this.props.owner} merchant={merchant} />
    ) : (
      <p role="alert">没有读取本店订单的权限。</p>
    );
  }
}

/** 工作台只保留当前游标页，批量打包逐单授权、逐单报告，并受页与数量上限约束。 */
class HGSimShopWorkspace extends React.Component {
  state = {
    section: "orders", // 当前右侧业务视图。
    status: "", // 履约筛选项，空查全部。
    search: "", // 筛选表单输入，未提交时不请求。
    query: "", // 已验证的订单精确搜索条件。
    cursor: "", // 同店铺与筛选的当前游标。
    page: null, // 当前有界服务端结果。
    loading: true, // 无首屏结果，或正在更换筛选。
    error: "", // 权威读失败提示。
    notice: "", // 完成的单项命令提示。
    busy: false, // 阻止并发改变批量选择或审核表单。
    checked: [], // 本页选中的可打包订单 ID，最多 20。
    batch: [], // 逐单命令结果，最多 20 条。
    orderId: "", // 当前发货抽屉业务 ID。
    review: null, // 当前售后版本与操作；关闭即释放。
  };
  scope = null; // 页面级命令取消。
  read = null; // 当前筛选读取。
  sync = null; // 可见、通知和售后动作后的补读。
  flight = false; // 同一帧的命令门闩。
  commands = new Map(); // 原命令非认证载荷与请求键。

  componentDidMount() {
    this.scope = new AbortController();
    this.sync = hgSimSync(this.load);
  }
  componentWillUnmount() {
    this.scope?.abort();
    this.read?.abort();
    this.sync?.stop();
  }

  request(method, suffix, body, signal = this.scope.signal) {
    return HGSimTradeVM.request(
      method,
      `/merchant/${suffix}`,
      { shopId: this.props.merchant.merchantId, ...body },
      { owner: this.props.owner, signal }
    );
  }

  load = async (force = false) => {
    if (this.flight && !force) return true;
    const { section, cursor, query, status } = this.state;
    this.read?.abort();
    const read = new AbortController(); // 新筛选使前一页失效。
    this.read = read;
    try {
      const page = await this.request(
        "get",
        section,
        section === "orders" ? { cursor, orderId: query, status } : { cursor },
        read.signal
      );
      if (!read.signal.aborted)
        this.setState({ page, loading: false, error: "" });
      return (
        (section === "orders" &&
          page.items.some(
            (item) => item.fulfillmentStatus === "PICKUP_REQUESTED"
          )) ||
        (section === "after-sales" &&
          page.items.some((sale) => sale.status === "REFUND_PENDING")) ||
        (section === "settlements" &&
          page.items.some((settlement) => settlement.status === "ELIGIBLE"))
      );
    } catch (error) {
      if (!read.signal.aborted)
        this.setState({
          page: null,
          loading: false,
          error: error.message || "暂时无法读取本店业务。",
        });
      return false;
    }
  };

  filter(patch) {
    this.read?.abort();
    this.setState(
      {
        cursor: "",
        page: null,
        error: "",
        loading: true,
        checked: [],
        batch: [],
        ...patch,
      },
      () => this.sync?.recheck()
    );
  }

  command(suffix, body) {
    const requestId = hgSimCommandKey(this.commands, suffix, body); // 未知结果重试为原命令。
    return this.request("post", suffix, { ...body, requestId });
  }

  packSelected = async () => {
    if (this.flight) return;
    const { checked, page } = this.state;
    const orders =
      page?.items
        .filter(
          (order) =>
            checked.includes(order.orderId) &&
            order.allowedActions?.includes("pack")
        )
        .slice(0, 20) || [];
    if (!orders.length) return;
    this.flight = true;
    this.setState({ busy: true, batch: [], notice: "" });
    const batch = []; // 同一次操作的每单结果，不以总成功掩盖失败。
    try {
      for (const { orderId, version } of orders) {
        if (this.scope.signal.aborted) break;
        try {
          await this.command("fulfillment/pack", { orderId, version });
          batch.push({ orderId, ok: true, note: "已打包" });
        } catch (error) {
          batch.push({
            orderId,
            ok: false,
            note: error.message || "结果待核对，请刷新原订单。",
          });
        }
      }
    } finally {
      this.flight = false;
      if (!this.scope.signal.aborted) {
        this.setState({
          busy: false,
          batch,
          checked: batch
            .filter((result) => !result.ok)
            .map((result) => result.orderId),
        });
        this.sync?.recheck();
      }
    }
  };

  submitReview = async (event) => {
    event.preventDefault();
    const { review } = this.state;
    if (this.flight || !review) return;
    const { afterSaleId, version } = review.sale;
    const fields = new FormData(event.currentTarget); // 工单或拒绝原因均只通过权限接口提交。
    const body = { afterSaleId, version, decision: review.decision };
    if (review.decision === "receiveReturn")
      body.proofRef = String(fields.get("proofRef")).trim();
    if (review.decision === "reject")
      body.reason = String(fields.get("reason")).trim();
    this.flight = true;
    this.setState({ busy: true, notice: "" });
    try {
      const sale = await this.command("after-sales/review", body);
      if (!this.scope.signal.aborted)
        this.setState({
          review: null,
          notice: `售后当前状态：${hgSimLabels[sale.status] || sale.status}`,
        });
    } catch (error) {
      if (!this.scope.signal.aborted)
        this.setState((state) => ({
          review: state.review && {
            ...state.review,
            error: error.message || "结果待核对；重试相同内容会使用原请求。",
          },
        }));
    } finally {
      this.flight = false;
      if (!this.scope.signal.aborted) {
        this.setState({ busy: false });
        this.sync?.recheck();
      }
    }
  };

  renderOrderFilters() {
    const { query, search, status, busy, checked } = this.state;
    return (
      <>
        <form
          className={sim.bankControls}
          onSubmit={(event) => {
            event.preventDefault();
            const value = search.trim(); // 已提交的精确单号，空恢复列表。
            if (!value || hgSimID(value)) this.filter({ query: value });
          }}
        >
          <label className={styles.field}>
            订单号
            <input
              maxLength={64}
              pattern={hgSimIDPattern}
              value={search}
              onChange={(event) =>
                this.setState({ search: event.target.value })
              }
            />
          </label>
          <label className={styles.field} htmlFor="hg-sim-merchant-state">
            履约状态
            <HGDropdownSelector
              id="hg-sim-merchant-state"
              value={status}
              disabled={busy}
              options={hgStates.map((value) => ({
                value,
                label: hgSimLabels[value] || "全部履约状态",
              }))}
              onChange={(value) => this.filter({ status: value || "" })}
            />
          </label>
          <button type="submit" className={styles.secondary} disabled={busy}>
            查询本店订单
          </button>
          {query && (
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => this.filter({ query: "", search: "" })}
            >
              清除订单号
            </button>
          )}
        </form>
        <HGPermissionGate
          permission={HG_PERMISSIONS.MALL_ORDER_SHIP}
          scopeType="shop"
          scopeId={this.props.merchant.merchantId}
        >
          <button
            className={styles.secondary}
            type="button"
            disabled={busy || !checked.length}
            onClick={this.packSelected}
          >
            批量确认打包（{checked.length}/20）
          </button>
        </HGPermissionGate>
      </>
    );
  }

  renderOrders(items) {
    const { busy, checked } = this.state;
    return (
      <div
        className={sim.table}
        role="region"
        aria-label="已付订单"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>订单号</th>
              <th>商品</th>
              <th>应付</th>
              <th>履约</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.orderId}>
                <td>{item.orderId}</td>
                <td>
                  {item.title} × {item.remainingQuantity}
                </td>
                <td>{hgSimMoney(item.amountMinor)}</td>
                <td>
                  <HGSimState value={item.fulfillmentStatus} />
                </td>
                <td>
                  <div className={sim.bar}>
                    <button
                      className={styles.secondary}
                      type="button"
                      disabled={busy}
                      onClick={() => this.setState({ orderId: item.orderId })}
                    >
                      查看履约
                    </button>
                    {item.allowedActions?.includes("pack") && (
                      <HGPermissionGate
                        permission={HG_PERMISSIONS.MALL_ORDER_SHIP}
                        scopeType="shop"
                        scopeId={this.props.merchant.merchantId}
                      >
                        <label className={sim.checkTarget}>
                          <input
                            type="checkbox"
                            aria-label={`选择打包 ${item.orderId}`}
                            disabled={
                              busy ||
                              (checked.length >= 20 &&
                                !checked.includes(item.orderId))
                            }
                            checked={checked.includes(item.orderId)}
                            onChange={(event) =>
                              this.setState({
                                checked: event.target.checked
                                  ? [...checked, item.orderId]
                                  : checked.filter((id) => id !== item.orderId),
                              })
                            }
                          />
                        </label>
                      </HGPermissionGate>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  renderSale(sale) {
    const next =
      sale.status === "REQUESTED"
        ? "approve"
        : sale.status === "WAIT_RETURN"
        ? "receiveReturn"
        : "";
    const canReject = next || sale.status === "MANUAL_REVIEW";
    const busy = this.state.busy;
    const review = (decision) => () =>
      this.setState({ review: { sale, decision, error: "" } });
    return (
      <article
        key={sale.afterSaleId}
        className={`${styles.box} ${styles.stack}`}
      >
        <strong>
          {sale.afterSaleId} · <HGSimState value={sale.status} />
        </strong>
        <p>
          订单 {sale.orderId} · {sale.quantity} 件 ·{" "}
          {hgSimMoney(sale.amountMinor)}
        </p>
        <p>{sale.reason}</p>
        {sale.requiresReturn && <p>已揽收，按退货工单办理。</p>}
        {sale.exception && <p>异常：{sale.exception}</p>}
        {sale.refundId && <p>已入账退款单：{sale.refundId}</p>}
        {canReject && (
          <HGPermissionGate
            permission={HG_PERMISSIONS.MALL_AFTER_SALE_REVIEW}
            scopeType="shop"
            scopeId={this.props.merchant.merchantId}
          >
            <div className={sim.bar}>
              {next && (
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={review(next)}
                >
                  {hgSaleActions[next]}
                </button>
              )}
              <button
                className={styles.secondary}
                type="button"
                disabled={busy}
                onClick={review("reject")}
              >
                {hgSaleActions.reject}
              </button>
            </div>
          </HGPermissionGate>
        )}
      </article>
    );
  }

  renderSettlements(items) {
    return (
      <div
        className={sim.table}
        role="region"
        aria-label="店铺结算"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>结算单 / 订单号</th>
              <th>实付</th>
              <th>已退</th>
              <th>结算净额</th>
              <th>状态 / 入账时间</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.settlementId}>
                <td>
                  {row.settlementId}
                  <br />
                  {row.orderId}
                </td>
                <td>{hgSimMoney(row.grossMinor)}</td>
                <td>{hgSimMoney(row.refundMinor)}</td>
                <td>{hgSimMoney(row.netMinor)}</td>
                <td>
                  <HGSimState value={row.status} />
                  <br />
                  {hgSimTime(row.settledAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  renderReview() {
    const { review, busy } = this.state;
    return (
      review && (
        <HGPermissionGate
          permission={HG_PERMISSIONS.MALL_AFTER_SALE_REVIEW}
          scopeType="shop"
          scopeId={this.props.merchant.merchantId}
        >
          <HGModalPage
            visible
            title={hgSaleActions[review.decision]}
            onClose={() => this.setState({ review: null })}
            closable={!busy}
            maskClosable={false}
          >
            <form
              className={`${styles.studio} ${styles.stack}`}
              onSubmit={this.submitReview}
            >
              <p>
                工单 {review.sale.afterSaleId} ·{" "}
                {hgSimMoney(review.sale.amountMinor)}
              </p>
              {review.decision === "receiveReturn" && (
                <label className={styles.field}>
                  核验通过的内部退货工单
                  <input
                    name="proofRef"
                    maxLength={64}
                    pattern={hgSimIDPattern}
                    required
                  />
                </label>
              )}
              {review.decision === "reject" && (
                <label className={styles.field}>
                  拒绝原因
                  <textarea name="reason" maxLength={240} required />
                </label>
              )}
              {review.error && <p role="alert">{review.error}</p>}
              <button className={styles.primary} type="submit" disabled={busy}>
                提交售后审核
              </button>
            </form>
          </HGModalPage>
        </HGPermissionGate>
      )
    );
  }

  render() {
    const {
      section,
      orderId,
      cursor,
      page,
      error,
      loading,
      busy,
      notice,
      batch,
    } = this.state;
    const rows = page?.items || [];
    return (
      <section className={`${styles.surface} ${styles.stack}`}>
        <h2>{this.props.merchant.shopName}</h2>
        <nav className={sim.bar} aria-label="本店交易视图">
          {hgSections.map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={styles.secondary}
              aria-pressed={section === value}
              disabled={busy}
              onClick={() => this.filter({ section: value })}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className={styles.secondary}
            disabled={busy}
            onClick={() => this.sync?.recheck()}
          >
            刷新本店数据
          </button>
        </nav>
        {section === "orders" && this.renderOrderFilters()}
        {notice && <p role="status">{notice}</p>}
        {batch.length > 0 && (
          <ul aria-label="批量打包结果" role="status">
            {batch.map((entry) => (
              <li key={entry.orderId}>
                {entry.orderId} · {entry.ok ? "成功" : "未确认"}：{entry.note}
              </li>
            ))}
          </ul>
        )}
        {loading && <p role="status">正在读取本店数据…</p>}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {page && !rows.length && <p>本页暂无符合条件的记录。</p>}
        {rows.length > 0 &&
          (section === "orders"
            ? this.renderOrders(rows)
            : section === "after-sales"
            ? rows.map((sale) => this.renderSale(sale))
            : this.renderSettlements(rows))}
        <HGSimPager
          cursor={cursor}
          next={page?.nextCursor}
          loading={loading || busy}
          onPage={(value) => this.filter({ cursor: value })}
        />
        {orderId && (
          <HGSimDispatch
            key={orderId}
            orderId={orderId}
            owner={this.props.owner}
            shopId={this.props.merchant.merchantId}
            onClose={() =>
              this.setState({ orderId: "" }, () => this.sync?.recheck())
            }
          />
        )}
        {this.renderReview()}
      </section>
    );
  }
}

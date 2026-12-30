import React from "react";
import { Link } from "react-router-dom";
import HGCollectionView from "../../../../components/hg_collection_view/hg_collection_view.jsx";
import { HG_COLLECTION_LAYOUT } from "../../../../components/hg_collection_view/hg_collection_view_contract.js";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector.jsx";
import HGFilterBar from "../../../../components/hg_filter_bar/hg_filter_bar.jsx";
import HGIconPage from "../../../../components/hg_icon/hg_icon_page.jsx";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgSecureRequestId } from "../hg_mall_security.js";
import { hgSimSync } from "../hg_trade/hg_sim_sync.js";
import sim from "../hg_trade/hg_sim_trade.module.css";
import {
  hgSimLabels,
  hgSimLatest,
  hgSimMoney,
  hgSimRoute,
  hgSimTime,
} from "../hg_trade/hg_sim_trade_model.js";
import { HGSimAmount, HGSimItem, HGSimState } from "../hg_trade/hg_sim_trade_view.jsx";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";

const hgTabs = [
  ["", "全部"],
  ["PENDING_PAYMENT", "待支付"],
  ["PAID", "待发货"],
  ["SHIPPING", "待收货"],
  ["DELIVERED", "已签收"],
  ["COMPLETED", "已完成"],
  ["REFUNDED", "全额退款"],
  ["CLOSED", "已关闭"],
]; // 服务端主状态过滤。

/** 状态下拉候选项；value 与筛选请求的主状态一一对应，空串表示不过滤。 */
const hgStatusOptions = hgTabs.map(([value, label]) => ({ value, label }));

/** 订单接口按服务端游标分页且不接受每页条数；该值只用于满足分页回调契约。 */
const HG_SIM_ORDER_PAGE_SIZE = 20;

const hgSteps = [
  ["PENDING_PAYMENT", "待支付"],
  ["PAID", "待发货"],
  ["SHIPPING", "运输中"],
  ["DELIVERED", "已签收"],
  ["COMPLETED", "交易完成"],
]; // 进度只根据当前主状态显示。

/** 本人订单列表、详情和物流共享受权状态，不把消息提示当作业务结果。 */
export default class HGSimOrderPage extends React.Component {
  state = {
    page: null, // 当前有界订单页或轨迹页。
    order: null, // 当前本人订单详情。
    sale: null, // 当前或最近售后详情。
    status: "", // 列表当前服务端状态筛选。
    search: "", // 精确查单输入文本。
    query: "", // 已提交的订单号过滤条件。
    cursor: "", // 当前页面起点，由主库签名。
    pageNo: 1, // 列表当前展示页码，从 1 起；由 HGCollectionView 游标分页驱动。
    cursors: [""], // 各页起始游标；cursors[pageNo - 1] 为当前页，首页为空串。
    error: "", // 最近一次读取或命令的可展示错误。
    loading: true, // 首次内容等待。
    busy: false, // 正在提交有副作用的命令。
    action: "", // 用户明确发起的确认动作。
  };
  scope = new AbortController(); // 离开路由后废弃所有结果。
  read = null; // 当前列表/详情读取，替换筛选时取消旧请求。
  write = false; // 提交门闩。
  saleDraft = null; // 本页原售后请求，网络错误时保持同一请求及正文。
  dialog = React.createRef(); // 确认取消、收货及售后的焦点范围。
  sync = null; // 离开本人订单后清理刷新。

  componentDidMount() {
    this.scope = new AbortController();
    this.sync = hgSimSync(this.refresh);
  }
  componentWillUnmount() {
    this.sync?.stop();
    this.scope.abort();
    this.read?.abort();
  }

  request(method, path, params, signal = this.scope.signal) {
    return HGSimTradeVM.request(method, path, params, {
      owner: this.props.owner,
      signal,
    });
  }

  refresh = async () => {
    const { orderId, view } = this.props;
    const { status, query, cursor } = this.state;
    this.read?.abort();
    const read = new AbortController();
    this.read = read;
    try {
      if (view === "logistics") {
        const page = await this.request(
          "get",
          "/orders/logistics",
          { orderId, cursor },
          read.signal
        );
        if (!read.signal.aborted)
          this.setState((state) => ({ page: hgSimLatest(state.page, page) }));
        return page.shipment?.status !== "DELIVERED";
      }
      if (view === "order") {
        const order = await this.request(
          "get",
          "/orders/detail",
          { orderId },
          read.signal
        );
        if (read.signal.aborted) return false;
        this.setState((state) => ({ order: hgSimLatest(state.order, order) }));
        if (order.afterSaleId) {
          const sale = await this.request(
            "get",
            "/orders/after-sales/detail",
            { afterSaleId: order.afterSaleId },
            read.signal
          );
          if (!read.signal.aborted)
            this.setState((state) =>
              state.order?.afterSaleId !== sale.afterSaleId
                ? null
                : {
                    sale:
                      state.sale?.afterSaleId === sale.afterSaleId
                        ? hgSimLatest(state.sale, sale)
                        : sale,
                  }
            );
        }
        return (
          !["COMPLETED", "CLOSED", "REFUNDED"].includes(order.status) ||
          ["REQUESTED", "WAIT_RETURN", "REFUND_PENDING"].includes(
            order.afterSaleStatus
          ) ||
          order.settlementStatus === "ELIGIBLE"
        );
      }
      const page = await this.request(
        "get",
        "/orders",
        { status, orderId: query, cursor },
        read.signal
      );
      if (read.signal.aborted) return false;
      if (!Array.isArray(page?.items)) throw new Error("订单列表响应异常，请重试。");
      this.setState((state) => {
        const cursors = state.cursors.slice(0, state.pageNo); // 只保留已确认的页起点。
        if (page.nextCursor) cursors[state.pageNo] = page.nextCursor; // 记录下一页起点。
        return { page, cursors, error: "" };
      });
      return page.items.some((item) => item.allowedActions?.includes("pay"));
    } catch (error) {
      if (!read.signal.aborted)
        this.setState({ error: error.message || "暂时无法读取订单。" });
      return !read.signal.aborted && error.status !== 404;
    } finally {
      if (!read.signal.aborted) this.setState({ loading: false });
    }
  };

  /** 筛选条件变化时回到首页重新读取；patch 内的 cursor 优先于默认首页游标。 */
  filter(patch) {
    this.read?.abort();
    this.setState(
      {
        cursor: "",
        pageNo: 1,
        cursors: [""],
        ...patch,
        loading: true,
        page: null,
        error: "",
      },
      () => {
        void this.refresh();
      }
    );
  }

  /**
   * 游标分页翻页：只接受已取得游标的相邻页，避免跳到不存在的页。
   * 约束：页码来自 HGCollectionView 的 onChange；接口按服务端游标分页，pageSize 不参与查询。
   * @param {number} pageNo 目标页码，从 1 起。
   * @returns {void}
   */
  turnPage = (pageNo) => {
    const { cursors, pageNo: current } = this.state;
    if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo === current) return;
    const cursor = cursors[pageNo - 1];
    if (cursor === undefined) return;
    this.read?.abort();
    this.setState(
      {
        cursor,
        pageNo,
        cursors: cursors.slice(0, pageNo),
        loading: true,
        page: null,
        error: "",
      },
      () => {
        void this.refresh();
      }
    );
  };

  open = (action) => {
    this.setState({ action }, () => this.dialog.current?.showModal());
  };

  submit = async (event) => {
    event.preventDefault();
    if (this.write) return;
    const { order, action } = this.state;
    const fields = new FormData(event.currentTarget); // 仅当前申请中的件数与理由。
    const body = { orderId: order.orderId };
    this.write = true;
    this.setState({ busy: true, error: "" });
    try {
      if (action === "requestAfterSale") {
        if (!this.saleDraft) {
          this.saleDraft = {
            ...body,
            requestId: hgSecureRequestId(),
            quantity: Number(fields.get("quantity")),
            reason: String(fields.get("reason")).trim(),
          };
        }
        const sale = await this.request(
          "post",
          "/orders/after-sales",
          this.saleDraft
        );
        this.saleDraft = null;
        if (!this.scope.signal.aborted) this.setState({ sale });
      } else if (action === "confirmReceipt") {
        await this.request("post", "/orders/confirm-receipt", {
          ...body,
          version: order.version,
        });
      } else {
        await this.request("post", "/orders/cancel", body);
      }
      this.dialog.current?.close();
    } catch (error) {
      if ([400, 403, 404, 409, 422].includes(error.status) && error.errorKey)
        this.saleDraft = null;
      if (!this.scope.signal.aborted)
        this.setState({
          error: error.message || "操作结果待确认，请查询订单后再继续。",
        });
      this.dialog.current?.close();
    } finally {
      this.write = false;
      if (!this.scope.signal.aborted) {
        this.setState({ busy: false });
        this.sync?.recheck();
      }
    }
  };

  /** 订单卡片：状态、时间、商品、金额与详情入口；跨页复用由订单号 key 隔离子状态。 */
  renderOrderCard = (order) => (
    <article className={`${styles.surface} ${styles.stack}`}>
      <div className={`${sim.bar} ${styles.split}`}>
        <HGSimState value={order.status} />
        <time>{hgSimTime(order.createdAt)}</time>
      </div>
      <HGSimItem order={order} />
      <div className={`${sim.bar} ${styles.split}`}>
        <HGSimAmount minor={order.amountMinor} />
        <span>{order.orderId}</span>
        <Link
          className={styles.secondary}
          to={hgSimRoute(ROUTE_PATH.COMMERCE_SIM_ORDER, order.orderId)}
        >
          订单详情
        </Link>
      </div>
    </article>
  );

  renderList() {
    const { page, status, search, query, pageNo, loading } = this.state; // 当前页、筛选条件和读取状态。
    const items = page?.items ?? []; // 成功返回的本人订单，首次读取前为空。
    const hgEmptyText = query
      ? "未找到符合条件的本人订单。请核对订单号、订单状态和下单账号。商家请在「我的订单 → 商家订单」中查询。"
      : "当前页没有符合条件的订单。"; // 精确查询为空时提示查询范围，不透露其他账号的订单是否存在。
    return (
      <>
        <section className={`${styles.surface} ${styles.stack}`}>
          {/* 两条工具条同行水平对齐：标题在左、控件在右，各自按文案总宽收缩。 */}
          <div className={sim.filterRow}>
            <HGFilterBar title="订单状态" htmlFor="hg-sim-order-status">
              <HGDropdownSelector
                id="hg-sim-order-status"
                className={sim.statusSelect}
                value={status}
                options={hgStatusOptions}
                onChange={(value) => this.filter({ status: value || "" })}
              />
            </HGFilterBar>
            <HGFilterBar
              title="按订单号精确查询"
              htmlFor="hg-sim-order-query"
              onSubmit={(event) => {
                event.preventDefault();
                this.filter({ query: search.trim() });
              }}
            >
              <input
                id="hg-sim-order-query"
                value={search}
                maxLength={64}
                onChange={(event) =>
                  this.setState({ search: event.target.value })
                }
              />
              {/* 图标按钮保留可读的名称与悬停提示，触摸目标沿用工具条 44px 下限。 */}
              <button
                type="submit"
                className={styles.secondary}
                aria-label="按订单号查找"
                title="按订单号查找"
              >
                <HGIconPage type="search" />
              </button>
              {query && (
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => this.filter({ search: "", query: "" })}
                >
                  清空
                </button>
              )}
            </HGFilterBar>
          </div>
        </section>
        {/* 请求失败时只展示错误和重试入口，避免把失败误报成空订单。 */}
        {this.state.error && !page ? (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => this.setState({ loading: true, error: "" }, this.refresh)}
          >
            重新查询
          </button>
        ) : (
          <HGCollectionView
            items={items}
            getKey={(order) => order.orderId}
            renderCell={this.renderOrderCard}
            loading={loading}
            fillHeight={false}
            layout={HG_COLLECTION_LAYOUT.LIST}
            align="left"
            resetKey={`${status}|${query}`}
            pageKey={pageNo}
            ariaLabel="本人订单列表"
            emptyText={hgEmptyText}
            pagination={{
              mode: "cursor",
              current: pageNo,
              pageSize: HG_SIM_ORDER_PAGE_SIZE,
              hasPreviousPage: pageNo > 1,
              hasNextPage: Boolean(page?.nextCursor),
            }}
            onChange={({ current }) => this.turnPage(current)}
          />
        )}
      </>
    );
  }

  renderPager(cursor) {
    const { page } = this.state;
    return (
      <div className={sim.bar}>
        {cursor && (
          <button
            className={styles.secondary}
            type="button"
            onClick={() => this.filter({ cursor: "" })}
          >
            返回首页
          </button>
        )}
        {page?.nextCursor && (
          <button
            className={styles.secondary}
            type="button"
            onClick={() => this.filter({ cursor: page.nextCursor })}
          >
            下一页
          </button>
        )}
      </div>
    );
  }

  renderOrder() {
    const { order, sale, busy } = this.state;
    if (!order) return null;
    const actions = order.allowedActions || []; // 不在 Web 推断履约、收货或取消的权限。
    const step = hgSteps.findIndex(([value]) => value === order.status);
    return (
      <>
        {step >= 0 && (
          <ol className={sim.steps}>
            {hgSteps.map(([value, label], index) => (
              <li
                key={value}
                aria-current={index === step ? "step" : undefined}
              >
                {index < step ? "✓ " : ""}
                {label}
              </li>
            ))}
          </ol>
        )}
        <div className={sim.cols}>
          <section className={`${styles.surface} ${styles.stack}`}>
            <h2>
              <HGSimState value={order.status} />
            </h2>
            <p>
              {order.orderId} · {hgSimTime(order.createdAt)}
            </p>
            <HGSimItem order={order} />
            {order.address && (
              <div className={styles.box}>
                <strong>收货快照</strong>
                <p>
                  {order.address.receiverName} · {order.address.receiverPhone}
                </p>
                <p>
                  {order.address.region} {order.address.detailAddress}
                </p>
                {order.address.remark && <p>备注：{order.address.remark}</p>}
              </div>
            )}
            <div className={sim.bar}>
              {actions.includes("pay") && (
                <Link
                  className={styles.primary}
                  to={hgSimRoute(
                    ROUTE_PATH.COMMERCE_SIM_CASHIER,
                    order.paymentId
                  )}
                >
                  继续付款
                </Link>
              )}
              {actions.includes("logistics") && (
                <Link
                  className={styles.secondary}
                  to={hgSimRoute(
                    ROUTE_PATH.COMMERCE_SIM_LOGISTICS,
                    order.orderId
                  )}
                >
                  查看物流
                </Link>
              )}
              {actions.includes("cancel") && (
                <button
                  className={styles.danger}
                  type="button"
                  disabled={busy}
                  onClick={() => this.open("cancel")}
                >
                  取消订单
                </button>
              )}
              {actions.includes("confirmReceipt") && (
                <button
                  className={styles.primary}
                  type="button"
                  disabled={busy}
                  onClick={() => this.open("confirmReceipt")}
                >
                  确认收货
                </button>
              )}
              {actions.includes("requestAfterSale") && (
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={() => this.open("requestAfterSale")}
                >
                  {this.saleDraft ? "重试原售后请求" : "申请售后"}
                </button>
              )}
            </div>
          </section>
          <section className={`${styles.surface} ${styles.stack}`}>
            <h2>资金与履约</h2>
            <dl className={sim.facts}>
              <dt>应付</dt>
              <dd>
                <HGSimAmount minor={order.amountMinor} />
              </dd>
              <dt>已退款</dt>
              <dd>{hgSimMoney(order.refundedMinor)}</dd>
              <dt>付款</dt>
              <dd>
                <HGSimState value={order.paymentStatus} />
              </dd>
              <dt>履约</dt>
              <dd>
                <HGSimState value={order.fulfillmentStatus} />
              </dd>
              <dt>结算</dt>
              <dd>
                <HGSimState value={order.settlementStatus} />
              </dd>
              {order.afterSaleStatus && (
                <>
                  <dt>售后</dt>
                  <dd>
                    <HGSimState value={order.afterSaleStatus} />
                  </dd>
                </>
              )}
            </dl>
            {sale && sale.afterSaleId === order.afterSaleId && (
              <div className={styles.box}>
                <strong>售后 {sale.afterSaleId}</strong>
                <p>
                  {sale.reason} · {sale.quantity} 件 ·{" "}
                  {hgSimMoney(sale.amountMinor)}
                </p>
                {sale.status === "MANUAL_REVIEW" && (
                  <p>请联系商城运营核对工单；资金尚未退回。</p>
                )}
                {sale.status === "WAIT_RETURN" && (
                  <p>请与本店办理退货，商家验收后处理退款。</p>
                )}
                {sale.reviewNote && <p>{sale.reviewNote}</p>}
                {sale.refundId && <p>退款单 {sale.refundId}</p>}
              </div>
            )}
          </section>
        </div>
        {this.renderDialog(order)}
      </>
    );
  }

  renderDialog(order) {
    const { action, busy } = this.state;
    const title = {
      requestAfterSale: "申请售后",
      confirmReceipt: "确认已收到商品",
      cancel: "确认取消待付订单",
    }[action];
    return (
      <dialog
        ref={this.dialog}
        className={`${styles.studio} ${sim.dialog}`}
        aria-labelledby="hg-sim-order-action"
      >
        <form key={action} className={styles.stack} onSubmit={this.submit}>
          <h2 id="hg-sim-order-action">{title}</h2>
          {action === "requestAfterSale" ? (
            <>
              <label className={styles.field}>
                申请件数
                <input
                  name="quantity"
                  type="number"
                  min={1}
                  max={order.remainingQuantity}
                  defaultValue={this.saleDraft?.quantity || 1}
                  required
                  readOnly={Boolean(this.saleDraft)}
                />
              </label>
              <label className={styles.field}>
                申请理由
                <textarea
                  name="reason"
                  maxLength={240}
                  required
                  defaultValue={this.saleDraft?.reason || ""}
                  readOnly={Boolean(this.saleDraft)}
                />
              </label>
              <p>以服务端核算金额及审核结果为准。</p>
            </>
          ) : (
            <p>
              {action === "confirmReceipt"
                ? "确认后交易完成；通过售后和结算校验后才向店铺拨款。"
                : "关闭后这笔订单无法继续支付。"}
            </p>
          )}
          <div className={sim.bar}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => this.dialog.current.close()}
            >
              返回
            </button>
            <button type="submit" className={styles.primary} disabled={busy}>
              确认
            </button>
          </div>
        </form>
      </dialog>
    );
  }

  renderLogistics() {
    const { page, cursor } = this.state;
    if (!page) return null;
    const shipment = page.shipment; // 只展示当前有效代次。
    return (
      <section className={`${styles.surface} ${styles.stack}`}>
        <Link
          to={hgSimRoute(ROUTE_PATH.COMMERCE_SIM_ORDER, this.props.orderId)}
        >
          返回订单详情
        </Link>
        {shipment ? (
          <>
            <h2>
              <HGSimState value={shipment.status} />
            </h2>
            <p>
              来源：
              {shipment.carrierCode === "MLC_DEMO" ? "MLC 快递" : "手工运单"}
            </p>
            <p>运单号：{shipment.waybillNo || "等待分配"}</p>
            {shipment.waybillNo && (
              <div>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(shipment.waybillNo)
                      .catch(() =>
                        this.setState({ error: "无法复制，请选择运单号复制。" })
                      )
                  }
                >
                  复制运单号
                </button>
              </div>
            )}
          </>
        ) : (
          <p>暂无有效运单。</p>
        )}
        {page.events.length ? (
          <ol className={sim.timeline}>
            {page.events.map((entry) => (
              <li key={entry.eventId}>
                <strong>{hgSimLabels[entry.type] || entry.type}</strong>
                <time>{hgSimTime(entry.occurredAt)}</time>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.muted}>承运商尚未提供可展示的轨迹。</p>
        )}
        {this.renderPager(cursor)}
      </section>
    );
  }

  render() {
    const { view } = this.props;
    const { loading, error } = this.state;
    return (
      <>
        {loading && <p role="status">正在读取权威订单数据…</p>}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {view === "list"
          ? this.renderList()
          : view === "order"
          ? this.renderOrder()
          : this.renderLogistics()}
      </>
    );
  }
}

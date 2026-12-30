import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgSecureRequestId } from "../hg_mall_security.js";
import { hgSimSync } from "../hg_trade/hg_sim_sync.js";
import sim from "../hg_trade/hg_sim_trade.module.css";
import {
  hgSimLatest,
  hgSimMoney,
  hgSimReadPending,
  hgSimRoute,
  hgSimSavePending,
  hgSimSeconds,
  hgSimSufficient,
} from "../hg_trade/hg_sim_trade_model.js";
import { HGSimAmount, HGSimState } from "../hg_trade/hg_sim_trade_view.jsx";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";
import HGPaymentMethods from "./hg_payment_methods.jsx";
import ui from "./hg_cashier.module.css";

const hgCardChannel = "MLC_BANK_CARD"; // 仅银行卡允许打开本站支付密码框。
const hgCardErrors = {
  PAYMENT_PIN_INVALID: "支付密码错误。",
  PAYMENT_PIN_REQUIRED: "请先设置 MLC 银行卡支付密码。",
  PAYMENT_CARD_FROZEN: "MLC 银行卡已冻结。",
  PAYMENT_BALANCE_INSUFFICIENT: "MLC 银行卡余额不足。",
}; // 保持原业务码，统一银行卡对用户的名称。

const hgDefinitivePayment = new Set([
  "PAYMENT_PIN_INVALID",
  "PAYMENT_PIN_LOCKED",
  "PAYMENT_PIN_REQUIRED",
  "PAYMENT_CHALLENGE_INVALID",
  "PAYMENT_BALANCE_INSUFFICIENT",
  "PAYMENT_CARD_FROZEN",
  "PAYMENT_ORDER_EXPIRED",
  "COMMON_RATE_LIMITED",
]); // 权威响应才可将当前尝试显示为明确拒绝。

/** 本人收银台与结果页共享权威查询；输入仅存在表单 DOM 和单次请求正文。 */
export default class HGCashierPage extends React.Component {
  state = {
    payment: null, // 本人权威付款单、支付方式与银行卡摘要。
    selected: "", // 只在本页保存选中渠道，首屏使用服务端首个可用项。
    loading: true, // 尚未读取首屏。
    busy: false, // 正在提交一次卡激活或付款请求。
    pending: null, // 非秘密尝试 ID 和恢复窗口。
    error: "", // 支付、开卡和尝试查询的业务提示。
    readError: "", // 收银台查询失败时暂停操作，成功补读后清除。
    remaining: 0, // 仅用于提示，服务端时钟决定有效性。
  };
  scope = new AbortController(); // 路由或账号变更取消在途读取。
  dialog = React.createRef(); // 浏览器原生模态，Escape 不取消服务端付款。
  pinInput = React.createRef(); // 无受控 state，提交前立即清空。
  pending = null; // 同一帧查询与按钮共享的尝试引用。
  busy = false; // 防止一拍发生多次提交。
  receivedAt = 0; // 最近接受服务端快照的单调毫秒。
  sync = null; // 本人通知及重连补读清理。
  clock = null; // 可见倒计时。
  read = 0; // 更晚请求优先，旧收银台响应不能覆盖较新的余额。
  authorization = null; // 仅在弹窗打开时保留一次性授权，关闭即清除。
  attemptId = ""; // 签发响应不确定时在本页复用同一尝试号。

  componentDidMount() {
    this.scope = new AbortController();
    this.pending = hgSimReadPending(this.pendingScope());
    this.setState({ pending: this.pending });
    this.sync = hgSimSync(this.refresh);
    this.clock = setInterval(this.tick, 500);
  }

  componentWillUnmount() {
    this.scope.abort();
    this.sync?.stop();
    clearInterval(this.clock);
    this.clearAuthorization();
  }

  pendingScope() {
    return `payment.${this.props.owner}.${this.props.paymentId}`;
  }

  request(method, path, body) {
    return HGSimTradeVM.request(method, path, body, {
      signal: this.scope.signal,
      owner: this.props.owner,
    });
  }

  savePending(pending) {
    this.pending = pending;
    hgSimSavePending(this.pendingScope(), pending?.id, pending?.until);
    if (!this.scope.signal.aborted) this.setState({ pending });
  }

  tick = () => {
    if (!document.hidden && this.state.payment?.status === "READY") {
      const payment = this.state.payment;
      const remaining = hgSimSeconds(
        payment.expiresAt,
        payment.serverNow,
        performance.now() - this.receivedAt
      );
      if (remaining !== this.state.remaining) {
        this.setState({ remaining });
        if (!remaining) {
          this.dialog.current?.close();
          this.sync?.recheck();
        }
      }
    }
  };

  refresh = async (force = false) => {
    if (this.busy && !force) return true;
    const read = ++this.read;
    const scope = this.scope;
    const { paymentId, result } = this.props;
    try {
      const snapshot = await this.request(
        "get",
        result ? "/payments/detail" : "/payments/cashier",
        { paymentId }
      );
      if (scope.signal.aborted || read !== this.read) return false;
      if (snapshot?.paymentId !== paymentId || !/^[1-9]\d{0,19}$/.test(snapshot.version)) {
        this.setState({ readError: "支付单信息不完整，请重新查询。" });
        return true;
      }
      // 补读成功只清除查询错误，保留支付拒绝等业务提示。
      if (this.state.readError) this.setState({ readError: "" });
      const latest = hgSimLatest(this.state.payment, snapshot);
      if (latest === snapshot) {
        this.receivedAt = performance.now();
        const methods = snapshot.channels || []; // 结果页只回传实际方式，无候选项。
        this.setState((previous) => ({
          payment: snapshot,
          selected: previous.selected || methods.find((item) => item.enabled === true)?.code || methods[0]?.code || "",
          remaining: hgSimSeconds(snapshot.expiresAt, snapshot.serverNow, 0),
        }));
        if (this.authorization && !this.matchesAuthorization(snapshot)) {
          this.dialog.current?.close();
          this.clearAuthorization();
        }
      }
      if (latest.status === "PAID" || latest.status === "CLOSED") {
        this.savePending(null);
        this.setState({ error: "" });
        this.dialog.current?.close();
        return false;
      }
      const pending = this.pending;
      if (pending && !this.busy) await this.readAttempt(pending);
      return true;
    } catch (error) {
      if (scope.signal.aborted || read !== this.read) return false;
      // 浏览器的资源加载错误没有业务码，沿用现有退避机制重新查询。
      const retryable =
        error.type === "UNKNOWN" || error.type === "TIMEOUT" || error.status >= 500;
      this.setState({
        readError: retryable
          ? "暂时无法读取付款状态，正在自动重试。"
          : error.message || "暂不能查询付款状态，请重新查询。",
      });
      return retryable;
    } finally {
      if (!scope.signal.aborted && read === this.read && this.state.loading)
        this.setState({ loading: false });
    }
  };

  readAttempt = async (pending) => {
    const { paymentId } = this.props;
    try {
      const attempt = await this.request("get", "/payments/attempts", {
        paymentId,
        attemptId: pending.id,
      });
      if (this.scope.signal.aborted || this.pending !== pending) return;
      if (attempt.status === "REJECTED") {
        const labels = {
          1503005: "支付密码错误。",
          1503006: "密码暂时锁定，请稍后重试。",
          1503007: "原支付授权已失效。",
          1503008: "卡余额不足。",
          1503009: "银行卡已冻结。",
        };
        this.savePending(null);
        this.setState({
          error: labels[attempt.code] || `支付尝试已拒绝（${attempt.code}）。`,
        });
      }
    } catch (error) {
      if (this.scope.signal.aborted || this.pending !== pending) return;
      if (error.status !== 404)
        this.setState({ error: "原支付尝试暂时无法查询，请稍后重试。" });
      else if (Date.now() >= pending.until) {
        // 原挑战已失效且新查询仍未找到记录，继续走最新权威收银台。
        this.savePending(null);
        this.setState({
          error: "原授权已到期，未查询到已提交的尝试。请核对当前收银台。",
        });
      }
    }
  };

  /** 不按展示名称分支；选择外部渠道时绝不沿用内卡扣款逻辑。 */
  canPay() {
    const { payment, remaining, selected } = this.state; // 本页选择、服务器付款事实和倒计时。
    const method = payment?.channels?.find((item) => item.code === selected); // 选项消失时停用。
    return (
      selected === hgCardChannel &&
      method?.enabled === true &&
      method.action === "PIN_REQUIRED" &&
      payment.currency === "CNY" &&
      payment?.status === "READY" &&
      payment.acceptNew &&
      remaining > 0 &&
      payment.pinReady &&
      !payment.card?.frozen &&
      hgSimSufficient(payment.card, payment.amountMinor) &&
      !this.pending &&
      !this.state.readError &&
      !this.busy
    );
  }

  erasePIN = () => {
    if (this.pinInput.current) this.pinInput.current.value = "";
  };

  /** 关闭弹窗及切换方式都清理授权，避免旧卡或旧金额继续提交。 */
  clearAuthorization = () => {
    this.erasePIN();
    this.authorization = null;
  };

  /** 提交前再次核对当前支付快照与签发响应。 */
  matchesAuthorization(payment) {
    const grant = this.authorization; // 仅限当前页面的单次挑战。
    return grant && payment.status === "READY" && payment.acceptNew && payment.pinReady &&
      payment.channels?.some((item) => item.code === hgCardChannel && item.enabled && item.action === "PIN_REQUIRED") &&
      !payment.card?.frozen && hgSimSufficient(payment.card, payment.amountMinor) &&
      grant.cardId === payment.card?.cardId && grant.version === payment.version &&
      grant.orderId === payment.orderId && grant.amountMinor === payment.amountMinor &&
      grant.currency === payment.currency && performance.now() < grant.deadline;
  }

  /** 预览方式不发请求，已提交的未知结果优先查证。 */
  selectChannel = (selected) => {
    if (this.busy || this.pending) return;
    this.clearAuthorization();
    this.attemptId = "";
    this.setState({ selected, error: "" });
  };

  /** 先取得本人订单的一次性授权，再允许输入 MLC 银行卡密码。 */
  authorize = async () => {
    if (!this.canPay()) return;
    const { payment, selected } = this.state; // 固定此次点击所依据的支付单及方式。
    const scope = this.scope; // 路由切换后不能打开旧订单弹窗。
    this.busy = true;
    this.setState({ busy: true, error: "" });
    try {
      this.attemptId ||= hgSecureRequestId();
      const started = performance.now(); // 从请求发起时计算保守授权时限。
      const grant = await this.request("post", "/payments/challenges", {
        paymentId: payment.paymentId,
        cardId: payment.card.cardId,
        channel: selected,
        attemptId: this.attemptId,
      });
      if (scope.signal.aborted) return;
      this.authorization = {
        ...grant,
        attemptId: this.attemptId,
        version: payment.version,
        cardId: payment.card.cardId,
        deadline: started + Date.parse(grant.expiresAt) - Date.parse(grant.serverNow),
      };
      this.attemptId = "";
      if (!grant.challengeId || !this.matchesAuthorization(this.state.payment)) {
        this.clearAuthorization();
        this.setState({ error: "付款信息已变化，请重新核对。" });
        return;
      }
      this.dialog.current?.showModal();
      this.pinInput.current?.focus();
    } catch (error) {
      if (scope.signal.aborted) return;
      if (error.status >= 400 && error.status < 500) this.attemptId = "";
      this.setState({ error: hgCardErrors[error.errorKey] || error.message || "未能取得支付授权，请重试。" });
    } finally {
      this.busy = false;
      if (!scope.signal.aborted) this.setState({ busy: false });
    }
  };

  closeOnEscape = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    this.clearAuthorization();
    this.dialog.current?.close();
  };

  activate = async () => {
    if (this.busy) return;
    this.busy = true;
    this.setState({ busy: true, error: "" });
    try {
      await this.request("post", "/bank/card/activate", {});
      await this.refresh(true);
    } catch (error) {
      if (!this.scope.signal.aborted)
        this.setState({ error: error.message || "开卡结果待查询。" });
    } finally {
      this.busy = false;
      if (!this.scope.signal.aborted) this.setState({ busy: false });
    }
  };

  submit = async (event) => {
    event.preventDefault();
    if (this.busy) return;
    if (!this.canPay() || !this.matchesAuthorization(this.state.payment)) {
      this.clearAuthorization();
      this.dialog.current?.close();
      this.setState({ error: "支付授权已失效，请重新确认。" });
      this.sync?.recheck();
      return;
    }
    let pin = this.pinInput.current?.value || ""; // 仅本次调用栈使用。
    this.erasePIN();
    if (!/^\d{6}$/.test(pin)) {
      this.setState({ error: "支付密码必须为六位数字。" });
      return;
    }
    // 关闭弹窗只清除输入；下方状态区承载在途反馈。
    const { attemptId, challengeId, cardId } = this.authorization; // 只提交已核对的原授权。
    this.clearAuthorization();
    this.dialog.current?.close();
    this.busy = true;
    this.setState({ busy: true, error: "" });
    const paymentId = this.props.paymentId;
    try {
      this.savePending({ id: attemptId, until: Date.now() + 135_000 });
      const write = this.request("post", "/payments/confirm", {
        paymentId,
        cardId,
        channel: this.state.selected,
        challengeId,
        attemptId,
        pin,
      });
      pin = "";
      const payment = await write;
      if (!this.scope.signal.aborted && payment.status === "PAID") {
        this.savePending(null);
        this.props.navigate(
          hgSimRoute(ROUTE_PATH.COMMERCE_SIM_RESULT, paymentId),
          { replace: true }
        );
      }
    } catch (error) {
      if (this.scope.signal.aborted) return;
      if (hgDefinitivePayment.has(error.errorKey)) {
        this.savePending(null);
        this.setState({ error: hgCardErrors[error.errorKey] || error.message || "未能确认该次付款。" });
      } else {
        this.setState({
          error: "支付响应未确认，正在通过原支付尝试核对结果。",
        });
      }
    } finally {
      pin = "";
      this.busy = false;
      if (!this.scope.signal.aborted) {
        this.setState({ busy: false });
        this.sync?.recheck();
      }
    }
  };

  renderDialog(payment) {
    return (
      <dialog
        ref={this.dialog}
        className={`${styles.studio} ${sim.dialog}`}
        aria-labelledby="hg-sim-pin-title"
        onClose={this.clearAuthorization}
        onCancel={this.clearAuthorization}
        onKeyDown={this.closeOnEscape}
      >
        <form className={styles.stack} onSubmit={this.submit}>
          <h2 id="hg-sim-pin-title">输入支付密码</h2>
          <p>
            MLC 银行卡尾号 {payment.card?.last4} ·{" "}
            <HGSimAmount minor={payment.amountMinor} />
          </p>
          <label className={styles.field}>
            六位 MLC 支付密码
            <input
              ref={this.pinInput}
              type="password"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoComplete="off"
            />
          </label>
          <div className={sim.bar}>
            <button
              className={styles.secondary}
              type="button"
              onClick={() => this.dialog.current.close()}
            >
              关闭
            </button>
            <button className={styles.primary} type="submit">
              提交付款
            </button>
          </div>
        </form>
      </dialog>
    );
  }

  /** 只有 MLC 银行卡展示余额、开户及密码管理。 */
  renderCard(payment) {
    const { card, pinReady, acceptNew } = payment; // 本人卡、支付密码状态及服务端开关。
    return (
      <>
          {card ? (
            <div className={styles.box}>
              <strong>尾号 {card.last4}</strong>
              <p>可用余额 {hgSimMoney(card.balanceMinor)}</p>
              {card.frozen && <p role="status">卡已冻结。</p>}
              {!hgSimSufficient(card, payment.amountMinor) && (
                <p role="status">余额不足。</p>
              )}
            </div>
          ) : (
            <button
              className={styles.secondary}
              type="button"
              disabled={!acceptNew || this.state.busy || !!this.state.pending || Boolean(this.state.readError)}
              onClick={this.activate}
            >
              激活本人卡
            </button>
          )}
          <Link className={ui.link} to={ROUTE_PATH.COMMERCE_SIM_CARD}>
            {pinReady ? "查看账户或重置支付密码" : "设置支付密码"}
          </Link>
      </>
    );
  }

  /** 占位渠道允许查看开通状态，付款按钮始终由选中方式及权威状态共同控制。 */
  renderReady(payment) {
    const { busy, pending, remaining, selected } = this.state; // 操作状态、待查尝试、剩余秒数和预览方式。
    const methods = payment.channels || []; // 只渲染服务端下发的方式。
    const method = methods.find((item) => item.code === selected); // 未选中时不提供默认扣款路径。
    return (
      <div className={sim.cols}>
        <section className={styles.surface}>
          <HGPaymentMethods methods={methods} selected={selected}
            locked={busy || !!pending} onChange={this.selectChannel} />
        </section>
        <section className={`${styles.surface} ${styles.stack}`}>
          <h2>{method?.name || "请选择支付方式"}</h2>
          {selected === hgCardChannel && method && this.renderCard(payment)}
          {!method?.enabled && (
            <p role="status">{method?.disabledReason || "当前方式不可用"}，请更换支付方式。</p>
          )}
          <p className={ui.timer}>
            剩余支付时间 {String(Math.floor(remaining / 60)).padStart(2, "0")}:
            {String(remaining % 60).padStart(2, "0")}
          </p>
          {!remaining && <p role="status">支付时间已到，正在核对订单状态。</p>}
          {pending && <p role="status">正在核对原尝试，请勿重新付款。</p>}
          <button
            className={`${styles.primary} ${ui.pay}`}
            type="button"
            disabled={busy || !this.canPay()}
            onClick={this.authorize}
          >
            {busy ? "正在处理…" : pending ? "正在核对付款" :
              method?.enabled ? `确认支付 ${hgSimMoney(payment.amountMinor)}` : "暂不可支付"}
          </button>
        </section>
        {selected === hgCardChannel && this.renderDialog(payment)}
      </div>
    );
  }

  /** 商品、付款及退款均来自订单快照，退款进度独立于支付终态。 */
  renderSummary(payment) {
    const paid = payment.status === "PAID"; // 只采信服务端确认的已付款状态。
    return (
      <section className={`${styles.surface} ${ui.summary}`}>
        <div className={styles.stack}>
          <h2>
            {paid ? "支付成功" : payment.status === "CLOSED" ? "付款已关闭" :
              this.state.pending ? "付款结果核对中" : <HGSimState value={payment.status} />}
          </h2>
          {payment.title && <strong>{payment.title} × {payment.quantity}</strong>}
          <p className={styles.muted}>订单 {payment.orderId}</p>
          {paid && payment.channel === hgCardChannel && <p>付款方式：MLC 银行卡</p>}
          {payment.afterSaleStatus && <p>售后：<HGSimState value={payment.afterSaleStatus} /></p>}
          {payment.refundedMinor && payment.refundedMinor !== "0" && (
            <p>已退款 {hgSimMoney(payment.refundedMinor)}</p>
          )}
          <div className={sim.bar}>
            <Link className={styles.secondary} to={hgSimRoute(ROUTE_PATH.COMMERCE_SIM_ORDER, payment.orderId)}>
              查看订单
            </Link>
            {this.props.result && payment.status === "READY" && !this.state.pending && (
              <Link className={styles.secondary} to={hgSimRoute(ROUTE_PATH.COMMERCE_SIM_CASHIER, payment.paymentId)}>
                返回收银台
              </Link>
            )}
          </div>
        </div>
        <div>
          <p className={styles.muted}>{paid ? "实付金额" : "应付金额"}</p>
          <HGSimAmount minor={payment.amountMinor} />
        </div>
      </section>
    );
  }

  render() {
    const { payment, loading, busy, error, readError } = this.state; // 查询错误与支付反馈独立展示。
    return (
      <div className={`${styles.stack} ${ui.cashier}`}>
        <ol className={sim.steps}>
          <li>确认订单</li>
          <li aria-current="step">支付</li>
          <li>等待发货</li>
        </ol>
        {loading && <p role="status">正在核对付款状态…</p>}
        {readError && (
          <p role="alert" className={styles.error}>
            {readError}
          </p>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {payment && this.renderSummary(payment)}
        {!this.props.result &&
          payment?.status === "READY" &&
          this.renderReady(payment)}
        <div>
          <button
            className={styles.secondary}
            type="button"
            disabled={busy}
            onClick={() => {
              // 用户主动查询只补读一次，后台标签仍暂停定时轮询。
              if (document.hidden) void this.refresh(true);
              else this.sync?.recheck();
            }}
          >
            刷新支付状态
          </button>
        </div>
      </div>
    );
  }
}

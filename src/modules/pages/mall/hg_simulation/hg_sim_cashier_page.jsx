import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgSecureRequestId } from "../hg_mall_security.js";
import { hgSimSync } from "./hg_sim_sync.js";
import sim from "./hg_sim_trade.module.css";
import {
  hgSimLatest,
  hgSimMoney,
  hgSimReadPending,
  hgSimRoute,
  hgSimSavePending,
  hgSimSeconds,
  hgSimSufficient,
} from "./hg_sim_trade_model.js";
import { HGSimAmount, HGSimState } from "./hg_sim_trade_view.jsx";
import HGSimTradeVM from "./hg_sim_trade_vm.jsx";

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
export default class HGSimCashierPage extends React.Component {
  state = {
    payment: null, // 本人权威付款单，可能附虚拟卡。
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
    this.erasePIN();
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
      if (remaining !== this.state.remaining) this.setState({ remaining });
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
      // 补读成功只清除查询错误，保留支付拒绝等业务提示。
      if (this.state.readError) this.setState({ readError: "" });
      const latest = hgSimLatest(this.state.payment, snapshot);
      if (latest === snapshot) {
        this.receivedAt = performance.now();
        this.setState({
          payment: snapshot,
          remaining: hgSimSeconds(snapshot.expiresAt, snapshot.serverNow, 0),
        });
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

  canPay() {
    const { payment, remaining } = this.state;
    return (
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

  closeOnEscape = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    this.erasePIN();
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
    if (!this.canPay()) return;
    let pin = this.pinInput.current?.value || ""; // 仅本次调用栈使用。
    this.erasePIN();
    if (!/^\d{6}$/.test(pin)) {
      this.setState({ error: "支付密码必须为六位数字。" });
      return;
    }
    // 关闭弹窗只清除输入；下方状态区承载在途反馈。
    this.dialog.current?.close();
    this.busy = true;
    this.setState({ busy: true, error: "" });
    const paymentId = this.props.paymentId;
    const cardId = this.state.payment.card.cardId;
    let attempted = false; // 只有发出 confirm 后才需保留未知结果。
    try {
      const challenge = await this.request("post", "/payments/challenges", {
        paymentId,
        cardId,
      });
      const attemptId = hgSecureRequestId();
      this.savePending({ id: attemptId, until: Date.now() + 135_000 });
      attempted = true;
      const write = this.request("post", "/payments/confirm", {
        paymentId,
        cardId,
        challengeId: challenge.challengeId,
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
      if (!attempted || hgDefinitivePayment.has(error.errorKey)) {
        this.savePending(null);
        this.setState({ error: error.message || "未能确认该次付款。" });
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
        onClose={this.erasePIN}
        onCancel={this.erasePIN}
        onKeyDown={this.closeOnEscape}
      >
        <form className={styles.stack} onSubmit={this.submit}>
          <h2 id="hg-sim-pin-title">输入支付密码</h2>
          <p>
            虚拟卡尾号 {payment.card?.last4} ·{" "}
            <HGSimAmount minor={payment.amountMinor} />
          </p>
          <label className={styles.field}>
            六位 PIN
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

  renderReady(payment) {
    const { card, pinReady, acceptNew } = payment;
    const { busy, pending, remaining } = this.state;
    return (
      <div className={sim.cols}>
        <section className={`${styles.surface} ${styles.stack}`}>
          <h2>付款方式</h2>
          {card ? (
            <div className={styles.box}>
              <strong>MLC 虚拟银行卡 · 尾号 {card.last4}</strong>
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
              disabled={!acceptNew || busy || Boolean(this.state.readError)}
              onClick={this.activate}
            >
              激活本人卡
            </button>
          )}
          <Link to={ROUTE_PATH.COMMERCE_SIM_CARD}>
            {pinReady ? "查看账户或重置 PIN" : "设置支付密码"}
          </Link>
        </section>
        <section className={`${styles.surface} ${styles.stack}`}>
          <h2>支付确认</h2>
          <p>付款后货款暂存订单担保账户。</p>
          <p className={sim.code}>
            剩余时间 {Math.floor(remaining / 60)}:
            {String(remaining % 60).padStart(2, "0")}
          </p>
          {!acceptNew && <p role="status">当前暂停接受新付款。</p>}
          {pending && <p role="status">正在核对原尝试，请勿重新付款。</p>}
          <button
            className={styles.primary}
            type="button"
            disabled={!this.canPay()}
            onClick={() => this.dialog.current.showModal()}
          >
            确认付款
          </button>
        </section>
        {this.renderDialog(payment)}
      </div>
    );
  }

  render() {
    const { payment, pending, loading, busy, error, readError } = this.state; // 查询错误与支付反馈独立展示。
    return (
      <div className={styles.stack}>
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
        {payment && (
          <section className={`${styles.surface} ${styles.stack}`}>
            <h2>
              {payment.status === "PAID" ? (
                "支付成功"
              ) : payment.status === "CLOSED" ? (
                "付款已关闭"
              ) : pending ? (
                "付款结果核对中"
              ) : (
                <HGSimState value={payment.status} />
              )}
            </h2>
            <HGSimAmount minor={payment.amountMinor} />
            <p className={styles.muted}>订单 {payment.orderId}</p>
            <div className={sim.bar}>
              <Link
                className={styles.secondary}
                to={hgSimRoute(ROUTE_PATH.COMMERCE_SIM_ORDER, payment.orderId)}
              >
                查看订单
              </Link>
              {this.props.result && payment.status === "READY" && !pending && (
                <Link
                  className={styles.secondary}
                  to={hgSimRoute(
                    ROUTE_PATH.COMMERCE_SIM_CASHIER,
                    payment.paymentId
                  )}
                >
                  返回收银台
                </Link>
              )}
            </div>
          </section>
        )}
        {!this.props.result &&
          payment?.status === "READY" &&
          this.renderReady(payment)}
        <div>
          <button
            className={styles.secondary}
            type="button"
            disabled={busy}
            onClick={() => this.sync?.recheck()}
          >
            查询权威状态
          </button>
        </div>
      </div>
    );
  }
}

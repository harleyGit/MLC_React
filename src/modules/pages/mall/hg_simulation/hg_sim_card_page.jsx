import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import styles from "../hg_commerce_studio.module.css";
import sim from "./hg_sim_trade.module.css";
import HGSimTradeVM from "./hg_sim_trade_vm.jsx";
import { HGSimAmount } from "./hg_sim_trade_view.jsx";
import { hgSimMoney, hgSimTime } from "./hg_sim_trade_model.js";
import { hgSimSync } from "./hg_sim_sync.js";

/** 虚拟卡和 PIN 与 M 币钱包独立；密码与动态码为不受控表单输入，只发送一次。 */
export default class HGSimCardPage extends React.Component {
  state = {
    card: null, // 本人已激活的卡；没有时为空。
    pin: null, // 服务端是否已有 PIN 的只读状态。
    page: null, // 本卡一页模拟分录。
    cursor: "", // 当前流水页起点。
    loading: true, // 首次读取状态。
    busy: false, // 开卡或保存 PIN 正在进行。
    error: "", // 可展示的业务失败。
    notice: "", // 设置成功或刷新后的提示。
  };
  scope = new AbortController(); // 退出页面清理在途 API。
  form = React.createRef(); // 直接清理 DOM 密码字段。
  dialog = React.createRef(); // 复用浏览器的键盘焦点范围。
  stopSync = null; // 本人钱包通知监听。
  busy = false; // 同帧提交保护。
  read = 0; // 防止翻页时旧流水覆盖新结果。

  componentDidMount() {
    this.scope = new AbortController();
    this.stopSync = hgSimSync(this.refresh, "wallet");
  }
  componentWillUnmount() {
    this.stopSync?.();
    this.scope.abort();
    this.form.current?.reset();
  }

  request(method, path, body) {
    return HGSimTradeVM.request(method, path, body, { signal: this.scope.signal, owner: this.props.owner });
  }

  refresh = async () => {
    const seq = ++this.read;
    try {
      const card = await this.request("get", "/bank/card", {}).catch((error) => {
        if (error.status === 404) return null;
        throw error;
      });
      const [pin, page] = card ? await Promise.all([
        this.request("get", "/bank/pin", {}),
        this.request("get", "/bank/card/entries", { cardId: card.cardId, cursor: this.state.cursor }),
      ]) : [null, null];
      if (!this.scope.signal.aborted && seq === this.read) this.setState({ card, pin, page });
    } catch (error) {
      if (!this.scope.signal.aborted && seq === this.read) this.setState({ error: error.message || "虚拟卡信息暂不可读。" });
    } finally {
      if (!this.scope.signal.aborted && seq === this.read) this.setState({ loading: false });
    }
    return false;
  };

  activate = () => this.perform("/bank/card/activate", {}, "虚拟卡已激活。");

  savePIN = (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget); // 非受控输入不进入组件状态。
    const payload = { currentPassword: fields.get("currentPassword"), mfaCode: fields.get("mfaCode"), newPin: fields.get("newPin") };
    event.currentTarget.reset();
    this.dialog.current.close();
    return this.perform(this.state.pin?.enrolled ? "/bank/pin/reset" : "/bank/pin/enroll", payload, "模拟 PIN 已生效，请返回收银台。");
  };

  async perform(path, payload, notice) {
    if (this.busy) return;
    this.busy = true;
    this.setState({ busy: true, error: "", notice: "" });
    try {
      await this.request("post", path, payload);
      if (!this.scope.signal.aborted) this.setState({ notice });
    } catch (error) {
      if (!this.scope.signal.aborted) this.setState({ error: error.message || "操作结果未确认，请刷新账户。" });
    } finally {
      this.busy = false;
      if (!this.scope.signal.aborted) {
        this.setState({ busy: false });
        void this.refresh();
      }
    }
  }

  renderLedger() {
    const { page, cursor } = this.state;
    const names = { INIT: "首次发放", PAYMENT: "订单付款", REFUND: "原路退款", ADJUST: "审批调账" };
    return <section className={`${styles.surface} ${styles.stack}`}>
      <h2>本人流水</h2>
      {page?.items.length ? <div className={sim.table} role="region" aria-label="模拟卡流水" tabIndex={0}>
        <table><thead><tr><th>类型</th><th>变动</th><th>余额</th><th>入账时间</th></tr></thead>
          <tbody>{page.items.map((row) => <tr key={row.version}>
            <td>{names[row.kind] || row.kind}</td><td>{hgSimMoney(row.deltaMinor)}</td>
            <td>{hgSimMoney(row.balanceAfterMinor)}</td><td>{hgSimTime(row.createdAt)}</td>
          </tr>)}</tbody></table>
      </div> : <p className={styles.muted}>本页无分录。</p>}
      <div className={sim.bar}>
        {cursor && <button className={styles.secondary} onClick={() => this.setState({ cursor: "" }, this.refresh)}>返回首页</button>}
        {page?.nextCursor && <button className={styles.secondary} onClick={() => this.setState({ cursor: page.nextCursor }, this.refresh)}>下一页</button>}
      </div>
    </section>;
  }

  renderPIN() {
    return <dialog ref={this.dialog} className={`${styles.studio} ${sim.dialog}`} aria-labelledby="hg-sim-pin-settings"
      onClose={() => this.form.current?.reset()}>
      <form ref={this.form} className={styles.stack} onSubmit={this.savePIN}>
        <h2 id="hg-sim-pin-settings">{this.state.pin?.enrolled ? "重置模拟支付密码" : "设置模拟支付密码"}</h2>
        <label className={styles.field}>当前登录密码<input type="password" name="currentPassword" autoComplete="current-password" required maxLength={256} /></label>
        <label className={styles.field}>身份验证动态码<input name="mfaCode" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} /></label>
        <label className={styles.field}>新的六位模拟 PIN<input type="password" name="newPin" inputMode="numeric" autoComplete="off" required pattern="[0-9]{6}" maxLength={6} /></label>
        <div className={sim.bar}><button className={styles.secondary} type="button" onClick={() => this.dialog.current.close()}>返回</button>
          <button className={styles.primary} type="submit">保存模拟 PIN</button></div>
      </form>
    </dialog>;
  }

  render() {
    const { card, pin, busy, loading, error, notice } = this.state;
    return <>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {loading && <p role="status">正在读取本人虚拟卡…</p>}
      <div className={sim.cols}>
        <section className={`${styles.surface} ${styles.stack}`}>
          <h2>{card ? `MLC 虚拟卡 · 尾号 ${card.last4}` : "本人虚拟卡"}</h2>
          {card ? <>
            <p>可用余额 <HGSimAmount minor={card.balanceMinor} /></p>
            <p>{card.frozen ? "已冻结支出" : "可用于独立模拟订单"} · 发放策略 {card.policyVersion}</p>
            <button className={styles.secondary} type="button" disabled={busy || !pin} onClick={() => this.dialog.current.showModal()}>
              {pin?.enrolled ? "重置模拟 PIN" : "设置模拟支付密码"}</button>
            <Link to={`${ROUTE_PATH.USER_CENTER}?menu=security_mfa`}>管理安全中心 MFA</Link>
          </> : <button className={styles.primary} disabled={busy || loading || !this.props.acceptNew} type="button" onClick={this.activate}>激活本人模拟卡</button>}
          <button className={styles.secondary} type="button" disabled={busy} onClick={this.refresh}>刷新账户</button>
        </section>
        {card && this.renderLedger()}
      </div>
      {card && this.renderPIN()}
    </>;
  }
}

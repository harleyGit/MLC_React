import React from "react";
import { HGIAMContext } from "../../../iam/hg_iam_provider.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgSimTime } from "../hg_trade/hg_sim_trade_model.js";
import { HGSimPager } from "../hg_trade/hg_sim_trade_view.jsx";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";
import trade from "../hg_trade/hg_sim_trade.module.css";

const hgScopes = { ORDER: "订单", ACCOUNT: "账户", LEDGER: "分录", EVENT: "事件" }; // 未知核对范围保留服务端标识。

/** IAM 身份或策略版本变化时丢弃原账号的工单、请求和签名游标。 */
export default function HGReconcilePage() {
  return (
    <HGIAMContext.Consumer>
      {({ snapshot }) => snapshot?.user_id && (
        <HGReconcileCases
          key={`${snapshot.user_id}:${snapshot.policy_version}`}
          owner={snapshot.user_id}
        />
      )}
    </HGIAMContext.Consumer>
  );
}

/** 只读展示已授权的支付渠道和未解决异常，禁止在核对页直接调整资金。 */
class HGReconcileCases extends React.Component {
  state = {
    page: null, // 当前页最多 50 个异常及服务端渠道摘要。
    cursor: "", // 仅当前主体可用，空表示首页。
    error: "", // 仅展示公开错误。
    loading: true, // 查询中禁用翻页。
  };
  scope = null; // 仅接受最近一次查询。

  componentDidMount() {
    void this.load("");
  }

  componentWillUnmount() {
    this.scope?.abort();
  }

  /** 服务端决定续页边界；失败时保留请求游标以便重试。 */
  load = async (cursor) => {
    this.scope?.abort();
    const scope = new AbortController(); // 切换账号、离开页面或重新请求时取消。
    this.scope = scope;
    this.setState({ loading: true, error: "", cursor, page: null });
    try {
      const page = await HGSimTradeVM.request("get", "/ops/reconcile/cases", { cursor }, {
        signal: scope.signal, owner: this.props.owner,
      });
      if (!scope.signal.aborted) this.setState({ page, loading: false });
    } catch (error) {
      if (!scope.signal.aborted)
        this.setState({ error: error.message || "暂时无法读取对账异常。", loading: false });
    }
  };

  /** 只给出站点级受理状态，不展示凭证引用和任何商户资料。 */
  renderChannels(channels) {
    return (
      <section className={`${styles.surface} ${styles.stack}`}>
        <h2>支付渠道</h2>
        <div className={styles.grid}>
          {channels.map((channel) => (
            <div className={styles.box} key={channel.code}>
              <strong>{channel.name}</strong>
              <p className={styles.muted}>{channel.enabled ? "可受理" : channel.disabledReason || "暂停受理"}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  /** 同一个业务标识可能出现在不同核对范围中，使用组合键。 */
  renderCases(page) {
    return (
      <section className={`${styles.surface} ${styles.stack}`}>
        <h2>待核对异常</h2>
        {page.items.length ? (
          <div className={trade.table}>
            <table aria-label="待核对异常">
              <thead><tr><th>范围</th><th>业务标识</th><th>异常码</th><th>首次发现</th><th>最近发现</th></tr></thead>
              <tbody>
                {page.items.map((issue) => (
                  <tr key={`${issue.scope}:${issue.subject}`}>
                    <td>{hgScopes[issue.scope] || issue.scope}</td>
                    <td>{issue.subject}</td><td>{issue.reason}</td>
                    <td>{hgSimTime(issue.firstAt)}</td><td>{hgSimTime(issue.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p role="status">本页暂无待核对异常。</p>}
        <HGSimPager cursor={this.state.cursor} next={page.nextCursor} loading={this.state.loading} onPage={this.load} />
      </section>
    );
  }

  render() {
    const { page, cursor, loading, error } = this.state; // 当前页和读取反馈。
    return (
      <main className={`${styles.studio} ${styles.fitContent}`} aria-label="支付对账">
        <header className={styles.hero}>
          <h1>支付对账</h1>
          <button type="button" className={styles.secondary} disabled={loading} onClick={() => this.load(cursor)}>
            {error ? "重新读取" : "刷新"}
          </button>
        </header>
        {loading && <p role="status">正在读取对账结果…</p>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {page?.channels?.length > 0 && this.renderChannels(page.channels)}
        {page && this.renderCases(page)}
      </main>
    );
  }
}

import React from "react";
import HGButtonPage from "../../../../../components/hg_button/hg_button_page.jsx";
import HGEmptyState from "../../../../../components/hg_empty_state/hg_empty_state.jsx";
import HGMembershipsVM from "./hg_memberships_vm.jsx";
import styles from "./hg_memberships.module.css";

/** 账号设置中的本人店铺会员权益，按服务端顺序展示各次开通和续期记录。 */
export default class HGMembershipsPage extends React.Component {
  state = {
    hgGrants: [], // 当前账号最近的权益记录，查询成功后为空时展示空态。
    hgLoading: true, // 首次加载、刷新及重试期间禁用重复请求。
    hgError: "", // 查询失败的提示，空字符串表示没有错误。
  };
  hgRequest = null; // 当前查询的取消控制器，离开菜单时终止。

  componentDidMount() {
    this.hgLoad();
  }

  componentWillUnmount() {
    this.hgRequest?.abort();
  }

  /** 只接受本次查询的结果，切换菜单后忽略迟到的响应。 */
  hgLoad = async () => {
    this.hgRequest?.abort();
    const hgRequest = new AbortController(); // 每次查询独立控制取消和结果归属。
    this.hgRequest = hgRequest;
    this.setState({ hgLoading: true, hgError: "", hgGrants: [] });
    try {
      const hgGrants = await HGMembershipsVM.load(hgRequest.signal); // 仅本次返回的本人权益。
      if (!hgRequest.signal.aborted) this.setState({ hgGrants, hgLoading: false });
    } catch (hgError) {
      if (!hgRequest.signal.aborted) {
        this.setState({ hgLoading: false, hgError: hgError.message || "会员权益读取失败，请重试。" });
      }
    }
  };

  /** 撤销优先于有效期，生效区间与服务端一致，含起点、不含终点。 */
  renderGrant(hgGrant, hgNow) {
    const hgStart = new Date(hgGrant.startsAt); // UTC 时间转换为用户本地时间。
    const hgEnd = new Date(hgGrant.endsAt); // 到期时刻起不再享受优惠。
    // 状态仅用于展示，实际优惠由服务端核验。
    let hgStatus = "生效中";
    if (hgGrant.revoked) hgStatus = "已撤销";
    else if (hgNow < hgStart) hgStatus = "未生效";
    else if (hgNow >= hgEnd) hgStatus = "已过期";
    const hgLevel = hgGrant.level === "standard" ? "普通会员" :
      hgGrant.level === "premium" ? "高级会员" : hgGrant.level; // 自定义等级保留商家原始名称。
    return (
      <li key={hgGrant.orderId} className={styles.grant}>
        <div className={styles.heading}>
          <strong>{hgLevel}</strong>
          <span className={hgStatus === "生效中" ? styles.active : styles.status}>{hgStatus}</span>
        </div>
        <p>店铺 ID {hgGrant.merchantId}</p>
        <p>会员折扣 {hgGrant.discountBps / 1000} 折</p>
        <p>有效期 {hgStart.toLocaleString()} 至 {hgEnd.toLocaleString()}</p>
      </li>
    );
  }

  renderContent() {
    const { hgGrants, hgLoading, hgError } = this.state; // 当前查询的记录、加载和失败状态。
    if (hgLoading) return <p role="status">正在查询会员权益…</p>;
    if (hgError) return <p role="alert">{hgError}</p>;
    if (!hgGrants.length) return <HGEmptyState text="暂无会员权益" />;
    const hgNow = Date.now(); // 同一批记录使用同一时间判断有效期。
    return <ul className={styles.list}>{hgGrants.map((hgGrant) => this.renderGrant(hgGrant, hgNow))}</ul>;
  }

  render() {
    const { hgLoading, hgError } = this.state; // 加载时锁定按钮，失败时提供重试。
    return (
      <section className={styles.page} aria-label="我的会员权益">
        <div className={styles.heading}>
          <h3>我的会员权益</h3>
          <HGButtonPage type="default" loading={hgLoading} onClick={this.hgLoad}>
            {hgError ? "重试" : "刷新"}
          </HGButtonPage>
        </div>
        {this.renderContent()}
      </section>
    );
  }
}

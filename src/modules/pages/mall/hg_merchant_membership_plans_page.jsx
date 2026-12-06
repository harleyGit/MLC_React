import React from "react";
import HGCommerceMembershipPlans from "./hg_commerce_membership_plans.jsx";
import HGMallVM from "./hg_mall_vm.js";
import styles from "./hg_merchant_center.module.css";

/** 本店会员权益方案子页；直达时也要确认商家已获批，才能加载方案。 */
export default class HGMerchantMembershipPlansPage extends React.Component {
  state = {
    hgLoading: true, // 首次进入或重试时正在核对商家状态。
    hgApproved: false, // 只有已获取到获批状态时才挂载方案编辑器。
    hgError: "", // 资格查询失败文案；为空时区分载入中和未获批。
  };
  hgSequence = 0; // 请求序号；卸载后或重试时忽略旧响应。

  componentDidMount() {
    this.hgLoadStatus();
  }

  componentWillUnmount() {
    this.hgSequence += 1;
  }

  /** 商家状态由同一授权接口读取；失败时不展示为确定未获批。 */
  hgLoadStatus = async () => {
    const hgSequence = ++this.hgSequence; // 仅当前资格请求可以决定是否加载方案。
    this.setState({ hgLoading: true, hgApproved: false, hgError: "" });
    try {
      const hgMerchant = await HGMallVM.merchant(); // 本人店铺；未入驻时可能没有记录。
      if (hgSequence === this.hgSequence) {
        this.setState({ hgApproved: hgMerchant?.status === 1, hgLoading: false });
      }
    } catch (hgError) {
      if (hgSequence === this.hgSequence) {
        this.setState({
          hgLoading: false,
          hgError: hgError?.message || "读取商家状态失败，请重试",
        });
      }
    }
  };

  /** 未挂载编辑器时展示状态；读取失败保留明确的重试入口。 */
  renderStatus() {
    const { hgLoading, hgError } = this.state; // 无错误且非加载态表示商家尚未获批。
    if (hgLoading) {
      return <p role="status" className={styles.loading}>正在读取商家状态...</p>;
    }
    if (hgError) {
      return (
        <>
          <p role="alert" className={styles.errorBar}>{hgError}</p>
          <button type="button" className={styles.btnGhost} onClick={this.hgLoadStatus}>
            重试读取
          </button>
        </>
      );
    }
    return (
      <div className={styles.empty}>
        完成「商家入驻申请」并通过审核后，即可在这里管理会员权益方案。
      </div>
    );
  }

  render() {
    if (this.state.hgApproved) return <HGCommerceMembershipPlans />;
    return (
      <section className={`${styles.page} ${styles.panel}`} aria-label="店铺会员方案">
        <div className={styles.head}>
          <h2>店铺会员权益方案</h2>
        </div>
        {this.renderStatus()}
      </section>
    );
  }
}

import React from "react";
import HGAdaptiveImage from "../../../../components/hg_image/hg_adaptive_image.jsx";
import { HGInputTextArea } from "../../../../components/hg_input/hg_input_page.jsx";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page.jsx";
import studio from "../hg_commerce_studio.module.css";
import HGCommerceVM from "../hg_commerce_vm.js";
import { hgProductImage } from "../hg_product_cell_data.js";
import styles from "./hg_merchant_review.module.css";

const hgReasonLimit = 200; // 封禁原因按 Unicode 码点计数，包含标点和换行。

/** 每次打开绑定一条待审记录，关闭后销毁本次原因及错误提示。 */
export default class HGMerchantBanModal extends React.Component {
  state = {
    hgReason: "", // 仅本次封禁使用的纯文本，去除首尾空白后必须非空。
    hgBusy: false, // 提交期间锁定输入、取消和关闭操作。
    hgError: "", // 写入失败时保留原因，允许在原弹窗内重试。
  };
  hgFlight = false; // 同步拦截 React 更新前的重复提交。
  hgMounted = false; // 离开审核页后忽略迟到的响应。

  componentDidMount() {
    this.hgMounted = true;
  }

  componentWillUnmount() {
    this.hgMounted = false;
  }

  /** 只提交当前行的商品编号与原因，封禁成功后由列表重新读取队列。 */
  hgSubmit = async () => {
    const hgReason = this.state.hgReason.trim(); // 去除空白后的审计原因。
    if (this.hgFlight || !hgReason || [...hgReason].length > hgReasonLimit) return;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "" });
    try {
      await HGCommerceVM.ban(this.props.hgProduct.productId, hgReason);
      if (this.hgMounted) this.props.hgOnSuccess();
    } catch (hgError) {
      if (this.hgMounted) {
        this.setState({ hgBusy: false, hgError: hgError.message || "商品封禁失败，请重试。" });
      }
    } finally {
      this.hgFlight = false;
    }
  };

  /** 提交期间禁止通过遮罩、Escape 或取消按钮关闭。 */
  hgCancel = () => {
    if (!this.hgFlight) this.props.hgOnCancel();
  };

  renderFooter() {
    const { hgBusy, hgReason } = this.state; // 写入期间锁定按钮，空白原因不可提交。
    return (
      <div className={styles.actions}>
        <button type="button" className={studio.secondary} disabled={hgBusy} onClick={this.hgCancel}>
          取消
        </button>
        <button
          type="button"
          className={studio.danger}
          disabled={hgBusy || !hgReason.trim()}
          onClick={this.hgSubmit}
        >
          {hgBusy ? "提交中…" : "提交"}
        </button>
      </div>
    );
  }

  render() {
    const { hgProduct } = this.props; // 操作列选中的商品，使用待审版本的首图和名称。
    const { hgReason, hgBusy, hgError } = this.state; // 当前原因、提交状态和服务端反馈。
    return (
      <HGModalPage
        visible
        title="封禁商品"
        closable={!hgBusy}
        onClose={this.hgCancel}
        footer={this.renderFooter()}
      >
        <div className={`${studio.studio} ${styles.banBody}`}>
          <div className={styles.product}>
            <div className={styles.thumbnail}>
              <HGAdaptiveImage image={hgProductImage(hgProduct)} mode="review" sizes="72px" alt={hgProduct.title} />
            </div>
            <div>
              <strong>{hgProduct.title}</strong>
              <p className={studio.muted}>商品编号 {hgProduct.productId}</p>
            </div>
          </div>
          <p>封禁后商品无法产生新订单，历史订单仍保留。</p>
          <div className={studio.stack}>
            <label htmlFor="hg-merchant-ban-reason">封禁原因</label>
            <HGInputTextArea
              id="hg-merchant-ban-reason"
              value={hgReason}
              maxLength={hgReasonLimit}
              countCodePoints
              disabled={hgBusy}
              placeholder="请输入封禁原因"
              onChange={(hgEvent) => this.setState({ hgReason: hgEvent.target.value, hgError: "" })}
            />
          </div>
          {hgError && <p role="alert" className={studio.error}>{hgError}</p>}
        </div>
      </HGModalPage>
    );
  }
}

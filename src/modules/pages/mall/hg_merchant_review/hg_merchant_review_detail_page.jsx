import React from "react";
import { Link } from "react-router-dom";
import { HGInputTextArea } from "../../../../components/hg_input/hg_input_page.jsx";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import { hgCentToYuan } from "../hg_commerce_amount.js";
import HGProductDetailContent from "../hg_commerce_product_content/hg_product_detail_content.jsx";
import {
  HGProductDetailFrame,
  HGProductOverview,
} from "../hg_commerce_product_content/hg_product_detail_layout.jsx";
import studio from "../hg_commerce_studio.module.css";
import HGCommerceVM from "../hg_commerce_vm.js";
import styles from "./hg_merchant_review.module.css";
import HGMerchantReviewVM from "./hg_merchant_review_vm.js";

/** 完整资料页按商品编号和待审版本挂载，切换版本时清空旧审核决定。 */
export default class HGMerchantReviewDetailPage extends React.Component {
  state = {
    hgReviewDetail: null, // 已完成版本校验的完整资料；加载失败时保持空值。
    hgLoading: true, // 首次读取和重试期间禁止审核。
    hgReason: "", // 驳回理由，最多 256 字；通过时发送空字符串。
    hgBusy: false, // 正在提交审核结果。
    hgError: "", // 加载或写入错误，写入失败保留已输入的原因。
  };
  hgSequence = 0; // 离开详情时丢弃迟到的响应。
  hgFlight = false; // 确保一次只提交一个审核决定。

  componentDidMount() {
    this.hgLoad();
  }

  componentWillUnmount() {
    this.hgSequence += 1;
  }

  /** 审核入口仅展示服务端的待审快照。 */
  hgLoad = async () => {
    const hgSequence = ++this.hgSequence; // 本次读取的身份。
    const { hgProductId, hgVersion } = this.props; // 列表传入的商品编号和版本字符串。
    this.setState({ hgLoading: true, hgError: "", hgReviewDetail: null });
    try {
      const hgReviewDetail = await HGMerchantReviewVM.hgDetail(
        hgProductId,
        hgVersion
      );
      if (hgSequence === this.hgSequence)
        this.setState({ hgReviewDetail, hgLoading: false });
    } catch (hgError) {
      if (hgSequence === this.hgSequence) {
        this.setState({
          hgLoading: false,
          hgError: hgError.message || "完整待审资料加载失败。",
        });
      }
    }
  };

  /** 只提交已展示的待审版本，由服务端再次核验乐观锁和审核权限。 */
  hgReview = async (hgApprove) => {
    if (this.hgFlight) return;
    const { hgReviewDetail, hgReason } = this.state; // 已读快照和审核员输入的原因。
    if (!hgReviewDetail) {
      this.setState({ hgError: "请先打开当前版本的完整审核资料。" });
      return;
    }
    if (!hgApprove && !hgReason.trim()) return;
    const hgSequence = this.hgSequence; // 离页后不再触发返回队列的导航。
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "" });
    try {
      await HGCommerceVM.review(
        hgReviewDetail.productId,
        hgApprove,
        hgApprove ? "" : hgReason.trim(),
        hgReviewDetail.version
      );
      if (hgSequence === this.hgSequence) {
        this.props.hgOnReviewed(
          hgApprove ? "商品审核已通过。" : "商品已驳回。"
        );
      }
    } catch (hgError) {
      if (hgSequence === this.hgSequence) {
        this.setState({
          hgBusy: false,
          hgError: hgError.message || "审核提交失败，请重试。",
        });
      }
    } finally {
      this.hgFlight = false;
    }
  };

  /** 核对商家自定义销售属性名称及标准归类。 */
  renderReviewSpecValues(hgValues) {
    if (!hgValues?.length) return null;
    return (
      <section className={studio.stack} aria-label="待审自定义属性值">
        <h3>待审自定义属性值</h3>
        <ul>
          {hgValues.map(
            ({ attributeId, attributeName, valueId, label, standardLabel }) => (
              <li key={`${attributeId}:${valueId}`}>
                {attributeName}：{label} · 标准归类：{standardLabel || "未映射"}
              </li>
            )
          )}
        </ul>
      </section>
    );
  }

  /** 保留审核所需的完整属性和 SKU，包含未在买家页面显示的属性。 */
  renderSpecifications(hgProduct) {
    return (
      <section className={`${studio.surface} ${studio.stack}`}>
        {!!hgProduct.attributeDisplay?.length && <h3>商品属性</h3>}
        {hgProduct.attributeDisplay?.map((hgAttr) => (
          <p key={hgAttr.name}>
            {hgAttr.name}：{hgAttr.values.join("、")}
            {hgAttr.unit ? ` ${hgAttr.unit}` : ""}
          </p>
        ))}
        {this.renderReviewSpecValues(hgProduct.reviewSpecValues)}
        <h3>销售规格</h3>
        <ul>
          {(hgProduct.skus || []).map((hgSKU) => (
            <li key={hgSKU.skuId}>
              {hgSKU.skuCode} ·{" "}
              {Object.entries(hgSKU.specs || {})
                .map(([hgKey, hgValue]) => `${hgKey}：${hgValue}`)
                .join("、") || "默认规格"}{" "}
              · {hgCentToYuan(hgSKU.priceCent)} · 库存建议 {hgSKU.initialStock}{" "}
              件
            </li>
          ))}
        </ul>
      </section>
    );
  }

  /** 详情中的视频入口指向本次提交的关联稿件。 */
  renderProduct(hgProduct) {
    const hgVideoId = hgProduct.presentation?.videoSubmissionId; // 未关联稿件时隐藏入口。
    return (
      <HGProductDetailFrame>
        <HGProductOverview hgProduct={hgProduct}>
          <div className={studio.stack}>
            <h2>{hgProduct.title}</h2>
            <p>{hgProduct.subtitle}</p>
            <p>商品编号 {hgProduct.productId}</p>
            <p>
              商家编号 {hgProduct.merchantId} · 类目 {hgProduct.categoryId}
            </p>
            {hgVideoId && (
              <Link
                to={ROUTE_PATH.BILI_VIDEO_CONTENT.replace(
                  ":contentKey",
                  encodeURIComponent(hgVideoId)
                )}
              >
                查看待审商品关联视频
              </Link>
            )}
          </div>
        </HGProductOverview>
        <HGProductDetailContent hgProduct={hgProduct} />
        {this.renderSpecifications(hgProduct)}
        {this.renderDecision()}
      </HGProductDetailFrame>
    );
  }

  renderDecision() {
    const { hgReason, hgBusy, hgError } = this.state; // 当前审核表单及提交反馈。
    return (
      <section
        className={`${studio.surface} ${studio.stack}`}
        aria-label="审核决定"
      >
        <label htmlFor="hg-merchant-reject-reason">驳回原因</label>
        <HGInputTextArea
          id="hg-merchant-reject-reason"
          value={hgReason}
          maxLength={256}
          countCodePoints
          disabled={hgBusy}
          placeholder="驳回时必填"
          onChange={(hgEvent) =>
            this.setState({ hgReason: hgEvent.target.value })
          }
        />
        {hgError && (
          <p className={studio.error} role="alert">
            {hgError}
          </p>
        )}
        <div className={studio.row}>
          <button
            type="button"
            className={studio.primary}
            disabled={hgBusy}
            onClick={() => this.hgReview(true)}
          >
            审核通过
          </button>
          <button
            type="button"
            className={studio.danger}
            disabled={hgBusy || !hgReason.trim()}
            onClick={() => this.hgReview(false)}
          >
            驳回
          </button>
        </div>
      </section>
    );
  }

  render() {
    const { hgReviewDetail, hgLoading, hgError } = this.state; // 完整资料或读取失败提示。
    return (
      <main
        className={`${studio.studio} ${styles.page}`}
        aria-label="完整待审资料"
      >
        <div className={studio.row}>
          <Link to={this.props.hgListURL} className={studio.secondary}>
            返回审核商品
          </Link>
        </div>
        {hgLoading && <p role="status">正在加载完整待审资料…</p>}
        {!hgReviewDetail && hgError && (
          <div className={studio.row}>
            <p className={studio.error} role="alert">
              {hgError}
            </p>
            <button
              type="button"
              className={studio.secondary}
              onClick={this.hgLoad}
            >
              重试
            </button>
          </div>
        )}
        {hgReviewDetail && this.renderProduct(hgReviewDetail)}
      </main>
    );
  }
}

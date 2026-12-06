import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import { hgBuildSubMenuUrl } from "../../../components/hg_navigation/hg_sub_nav.js";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import { USER_CENTER_MENU_KEYS } from "../user/user_center/hg_user_center_vm.jsx";
import HGMallVM from "./hg_mall_vm.js";
import styles from "./hg_merchant_center.module.css";

// 仅迁移原有三项文字资料；价格、库存、图片与订单快照不在本表单修改。
const hgEditFields = [
  { hgKey: "title", hgLabel: "商品名称", hgMaxLength: 128, hgRequired: true },
  { hgKey: "summary", hgLabel: "简介", hgMaxLength: 512, hgRequired: true },
  { hgKey: "description", hgLabel: "商品介绍", hgMaxLength: 4096, hgRequired: false },
];
const hgProductListURL = hgBuildSubMenuUrl(
  ROUTE_PATH.USER_CENTER,
  USER_CENTER_MENU_KEYS.MERCHANT_PRODUCTS
); // 编辑页返回 M 币列表的站内地址。

/** 本人已上架 M 币商品的资料编辑页；提交内容进入审核，不直接修改公开商品。 */
export default class HGMerchantProductEditPage extends React.Component {
  static defaultProps = {
    hgProductId: "", // 由个人中心从 URL 提供业务编号；空值或超过 64 字符时不发请求。
  };

  state = {
    hgProduct: null, // 本人当前可编辑的商品快照；null 时不展示表单。
    hgEditForm: { title: "", summary: "", description: "" }, // 加载快照后初始化的待审纯文本；未编辑时等于现有资料。
    hgLoading: true, // 正在读取商家资格及商品详情。
    hgBusy: false, // 提交中禁用本页面的表单及返回入口。
    hgSubmitted: false, // 服务端确认受理后显示结果，不再提交同一表单。
    hgError: "", // 查询或提交失败的提示；空字符串表示没有错误。
  };
  hgSequence = 0; // 卸载后拒绝读取、提交的迟到响应。
  hgWriteFlight = false; // 同步拦截重复提交；成功后锁定，失败后允许重试。

  componentDidMount() {
    this.hgLoadProduct();
  }

  componentWillUnmount() {
    this.hgSequence += 1;
  }

  /** 直达编辑页时也先核对商家资格，再查本人商品及其可编辑状态。 */
  hgLoadProduct = async () => {
    const { hgProductId } = this.props; // 只用 URL 编号定位；商品内容和状态不信任导航参数。
    const hgSequence = ++this.hgSequence; // 读取失败重试时只接受最新结果。
    if (!hgProductId || hgProductId.length > 64) {
      this.setState({
        hgLoading: false,
        hgError: "商品编号无效，请返回商品列表重新选择。",
      });
      return;
    }
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgMerchant = await HGMallVM.merchant(); // 未获批商家不能读取编辑表单的商品详情。
      if (hgSequence !== this.hgSequence) return;
      if (hgMerchant?.status !== 1)
        throw new Error("完成「商家入驻申请」并通过审核后，才可编辑商品。");
      const hgProduct = await HGMallVM.mineDetail(hgProductId); // 授权查询由服务端按本人和编号核对。
      if (hgSequence !== this.hgSequence) return;
      if (
        hgProduct?.productId !== hgProductId ||
        hgProduct.status !== 1 ||
        hgProduct.lifecycleStatus !== 1
      )
        throw new Error("该商品当前不可编辑，请返回列表确认商品状态。");
      this.setState({
        hgProduct,
        hgEditForm: {
          title: hgProduct.title ?? "",
          summary: hgProduct.summary ?? "",
          description: hgProduct.description ?? "",
        },
      });
    } catch (hgError) {
      if (hgSequence === this.hgSequence)
        this.setState({ hgError: hgError?.message || "读取商品资料失败，请重试" });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgLoading: false });
    }
  };

  /** 按原协议提交本人商品资料审核；失败时保留输入供重试。 */
  hgSubmitEdit = async (hgEvent) => {
    hgEvent.preventDefault();
    const { hgProduct, hgEditForm } = this.state; // 只有通过授权详情读取后才有可提交的商品。
    if (!hgProduct || this.hgWriteFlight) return;
    this.hgWriteFlight = true;
    const hgSequence = this.hgSequence; // 保留本次提交归属的页面身份。
    this.setState({ hgBusy: true, hgError: "" });
    try {
      await HGMallVM.stageEdit({ productId: hgProduct.productId, ...hgEditForm });
      if (hgSequence === this.hgSequence)
        this.setState({ hgSubmitted: true, hgBusy: false });
    } catch (hgError) {
      this.hgWriteFlight = false;
      if (hgSequence === this.hgSequence) {
        this.setState({
          hgBusy: false,
          hgError: hgError?.message || "提交商品资料失败，请重试",
        });
      }
    }
  };

  /** 展示可编辑商品的公开快照；缩略图等比适配，不裁掉边缘。 */
  renderEditHead(hgProduct) {
    return (
      <div className={styles.editHead}>
        {hgProduct.imageURLs?.length ? (
          <img
            className={`${styles.editThumb} ${styles.coinEditThumb}`}
            src={normalizeVideoCoverUrl(hgProduct.imageURLs[0])}
            alt={`${hgProduct.title} 封面`}
          />
        ) : (
          <div className={`${styles.editThumb} ${styles.coverEmpty}`} aria-hidden="true" />
        )}
        <div className={styles.editHeadInfo}>
          <h3>{hgProduct.title}</h3>
          <span className={styles.productNo}>{hgProduct.productId}</span>
          <div className={styles.editStatusLine}>
            <span className={`${styles.badge} ${styles.badgeOn}`}>已上架</span>
            <span className={styles.formHint}>价格、库存与订单快照不会改变</span>
          </div>
        </div>
      </div>
    );
  }

  /** 编辑字段沿用原输入上限及必填规则；字数提示不影响表单校验。 */
  renderField({ hgKey, hgLabel, hgMaxLength, hgRequired }) {
    const hgValue = this.state.hgEditForm[hgKey]; // 当前字段的纯文本，尚未输入时为空字符串。
    const HGField = hgKey === "title" ? "input" : "textarea"; // 标题单行，简介与介绍允许换行。
    return (
      <label key={hgKey} className={styles.field}>
        <span className={styles.fieldLabel}>
          <span>
            {hgLabel}
            {hgRequired && <span className={styles.req} aria-hidden="true">*</span>}
          </span>
          <span
            aria-hidden="true"
            className={`${styles.fieldCount} ${
              hgValue.length >= hgMaxLength - 10 ? styles.fieldCountWarn : ""
            }`}
          >
            {hgValue.length}/{hgMaxLength}
          </span>
        </span>
        <HGField
          required={hgRequired}
          maxLength={hgMaxLength}
          value={hgValue}
          disabled={this.state.hgBusy}
          onChange={(hgEvent) => {
            const hgText = hgEvent.target.value; // 只写入当前表单，不改变已公开快照。
            this.setState((hgState) => ({
              hgEditForm: { ...hgState.hgEditForm, [hgKey]: hgText },
            }));
          }}
        />
      </label>
    );
  }

  /** 审核前保持商品原资料，只提交当前表单的文字修改。 */
  renderEditForm(hgProduct) {
    return (
      <form className={styles.editPanel} onSubmit={this.hgSubmitEdit}>
        {this.renderEditHead(hgProduct)}
        <p className={styles.formHint}>
          审核通过前，商品沿用当前公开资料；修改内容经管理员审核后才对外展示。
        </p>
        {hgEditFields.map((hgField) => this.renderField(hgField))}
        <div className={styles.actions}>
          <button type="submit" className={styles.btn} disabled={this.state.hgBusy}>
            {this.state.hgBusy ? "正在提交…" : "提交修改审核"}
          </button>
        </div>
      </form>
    );
  }

  render() {
    const { hgProduct, hgLoading, hgBusy, hgSubmitted, hgError } = this.state; // 当前商品和本次读写状态，不从 URL 取表单数据。
    const { hgProductId } = this.props; // 仅有效编号的读失败提供重试。
    const hgCanRetry = !hgProduct && !hgLoading && hgError && hgProductId && hgProductId.length <= 64; // 无商品时可重新读取，不覆盖提交失败的表单。
    return (
      <main className={styles.page} aria-label="M 币商品资料编辑">
        <section className={styles.panel}>
          <div className={styles.head}>
            <h2>编辑 M 币商品资料</h2>
            {!hgBusy && (
              <Link className={styles.btnGhost} to={hgProductListURL}>
                返回 M 币商品管理
              </Link>
            )}
          </div>
          {hgLoading && <p role="status" className={styles.loading}>正在读取商品资料...</p>}
          {hgError && <p role="alert" className={styles.errorBar}>{hgError}</p>}
          {hgCanRetry && (
            <button type="button" className={styles.btnGhost} onClick={this.hgLoadProduct}>重试读取</button>
          )}
          {hgSubmitted ? (
            <p role="status" className={styles.noticeBar}>商品资料修改已提交审核，审核前原资料继续展示。</p>
          ) : hgProduct && this.renderEditForm(hgProduct)}
        </section>
      </main>
    );
  }
}

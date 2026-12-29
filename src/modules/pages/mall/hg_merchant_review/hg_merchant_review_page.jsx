import React from "react";
import { Link } from "react-router-dom";
import HGAdaptiveImage from "../../../../components/hg_image/hg_adaptive_image.jsx";
import { hgTableColumns, hgTableProps } from "../../../../components/hg_table/hg_table_contract.js";
import HGTablePage from "../../../../components/hg_table/hg_table_page.jsx";
import { hgCentToYuan } from "../hg_commerce_amount.js";
import HGProductImageViewer from "../hg_commerce_product_content/hg_product_image_viewer.jsx";
import studio from "../hg_commerce_studio.module.css";
import { HGMaxMallBackPages } from "../hg_mall_cursor.js";
import { hgProductImage } from "../hg_product_cell_data.js";
import HGMerchantBanModal from "./hg_merchant_ban_modal.jsx";
import styles from "./hg_merchant_review.module.css";
import HGMerchantReviewVM from "./hg_merchant_review_vm.js";

const hgPageSize = 20; // 服务端待审游标页的最大商品数。

/** 平台审核队列。商品摘要只用于核对和封禁，审核决定在完整资料页提交。 */
export default class HGMerchantReviewPage extends React.Component {
  state = {
    hgRows: [], // 当前成功读取的待审页，缺省或空响应均为空数组。
    hgCurrent: 1, // 展示页号从 1 开始，仅供 HGTable 使用。
    hgCursors: [""], // 已读页面的请求游标，末尾为当前页，首页为空字符串。
    hgNext: "", // 服务端下一页游标，空字符串表示结束。
    hgLoading: true, // 首次载入及翻页期间锁定行操作。
    hgError: "", // 读取失败时保留上次成功页，允许重试。
    hgNotice: this.props.hgNotice || "", // 审核或封禁成功后的提示，离开队列时清除。
    hgPreview: null, // 被点击的商品主图，null 表示未打开查看器。
    hgBanProduct: null, // 弹窗锁定的整行商品，null 表示未选择。
  };
  hgSequence = 0; // 卸载或新请求使旧响应失效。
  hgRetry = null; // 最近失败的目标页，重试时保留其游标和页号。

  componentDidMount() {
    this.hgLoad();
  }

  componentWillUnmount() {
    this.hgSequence += 1;
  }

  /** 只有读取成功才切换页号和游标，翻页失败时原表格仍可浏览。 */
  hgLoad = async (hgCurrent = 1, hgCursors = [""]) => {
    const hgSequence = ++this.hgSequence; // 本次读取身份。
    const hgCursor = hgCursors.at(-1); // 只发送目标页的请求游标。
    this.hgRetry = null;
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgPage = await HGMerchantReviewVM.hgPending(hgCursor); // 待审摘要及后续游标。
      if (hgSequence !== this.hgSequence) return;
      const hgNext = hgPage?.nextCursor; // 防止重复游标造成循环翻页。
      this.setState({
        hgRows: Array.isArray(hgPage?.list) ? hgPage.list : [],
        hgCurrent,
        hgCursors,
        hgNext: hgPage?.hasMore && typeof hgNext === "string" && hgNext !== hgCursor ? hgNext : "",
        hgLoading: false,
      });
    } catch (hgError) {
      if (hgSequence !== this.hgSequence) return;
      this.hgRetry = { hgCurrent, hgCursors };
      this.setState({ hgLoading: false, hgError: hgError.message || "待审商品加载失败。" });
    }
  };

  /** 仅支持相邻页，限制向前回看的历史长度。 */
  hgChangePage = ({ current }) => {
    const { hgLoading, hgCurrent, hgCursors, hgNext } = this.state; // 当前页及相邻游标。
    if (hgLoading) return;
    if (current === hgCurrent + 1 && hgNext) {
      this.hgLoad(current, [...hgCursors, hgNext].slice(-(HGMaxMallBackPages + 1)));
    } else if (current === hgCurrent - 1 && hgCursors.length > 1) {
      this.hgLoad(current, hgCursors.slice(0, -1));
    }
  };

  /** 封禁成功先移除旧操作目标，再从首页刷新，避免重试时再次封禁。 */
  hgOnBanned = () => {
    this.setState({
      hgBanProduct: null,
      hgRows: [],
      hgCurrent: 1,
      hgCursors: [""],
      hgNext: "",
      hgNotice: "商品已封禁，历史订单仍保留。",
    });
    this.hgLoad();
  };

  /** 只读取当前版本主图；缺图时使用公共占位，不打开空预览。 */
  renderImage(hgItem) {
    const hgSource = hgProductImage(hgItem); // 归一化后的主图，缺图时为 null。
    const hgImage = <HGAdaptiveImage image={hgSource} alt={hgItem.title} mode="review" sizes="72px" />;
    if (!hgSource) return <div className={styles.thumbnail}>{hgImage}</div>;
    return (
      <button
        type="button"
        className={styles.thumbnail}
        aria-label={`放大${hgItem.title}商品图片`}
        disabled={this.state.hgLoading}
        onClick={() => this.setState({ hgPreview: { hgSource, hgAlt: hgItem.title } })}
      >
        {hgImage}
      </button>
    );
  }

  /** 最后一列操作使用同一行的业务编号，详情通过站内链接支持刷新和返回。 */
  renderActions(hgItem) {
    return (
      <div className={styles.actions}>
        <Link className={studio.secondary} to={this.props.hgDetailURL(hgItem)}>详情</Link>
        <button
          type="button"
          className={studio.danger}
          disabled={this.state.hgLoading}
          onClick={() => this.setState({ hgBanProduct: hgItem })}
        >
          封禁
        </button>
      </div>
    );
  }

  renderTable() {
    const { hgRows, hgLoading, hgCurrent, hgCursors, hgNext, hgError } = this.state; // 表格数据、页位置和读取状态。
    const hgColumns = hgTableColumns([
      { title: "商品图片", key: "image", width: 104, render: (_, hgItem) => this.renderImage(hgItem) },
      { title: "商品名称", dataIndex: "title", align: "left", width: 240, responsive: { priority: 1 } },
      { title: "商品编号", dataIndex: "productId", align: "left", width: 200 },
      { title: "商家编号", dataIndex: "merchantId", align: "left", width: 180 },
      { title: "最低价", dataIndex: "minPriceCent", width: 112, render: hgCentToYuan },
      { title: "操作", key: "actions", width: 180, render: (_, hgItem) => this.renderActions(hgItem) },
    ]); // 手机卡片复用同一组字段和操作。
    return (
      <HGTablePage
        {...hgTableProps({
          columns: hgColumns,
          rowKey: "productId",
          dataSource: hgRows,
          loading: hgLoading,
          fillHeight: false,
          mobileMode: "card",
          empty: hgError || hgLoading ? null : <p className={studio.muted}>当前暂无待审商品</p>,
          pagination: {
            mode: "cursor",
            current: hgCurrent,
            pageSize: hgPageSize,
            hasPreviousPage: hgCursors.length > 1,
            hasNextPage: Boolean(hgNext),
          },
          onChange: this.hgChangePage,
        })}
      />
    );
  }

  render() {
    const { hgError, hgNotice, hgPreview, hgBanProduct } = this.state; // 当前反馈及互斥的图片、封禁弹层。
    return (
      <main className={`${studio.studio} ${styles.page}`} aria-label="审核商品">
        <h2>待审人民币商品</h2>
        {hgNotice && <p className={studio.notice} role="status">{hgNotice}</p>}
        {hgError && (
          <div className={studio.row}>
            <p className={studio.error} role="alert">{hgError}</p>
            <button
              type="button"
              className={studio.secondary}
              onClick={() => this.hgLoad(this.hgRetry?.hgCurrent, this.hgRetry?.hgCursors)}
            >
              重试
            </button>
          </div>
        )}
        {this.renderTable()}
        {hgPreview && (
          <HGProductImageViewer {...hgPreview} hgOnClose={() => this.setState({ hgPreview: null })} />
        )}
        {hgBanProduct && (
          <HGMerchantBanModal
            hgProduct={hgBanProduct}
            hgOnCancel={() => this.setState({ hgBanProduct: null })}
            hgOnSuccess={this.hgOnBanned}
          />
        )}
      </main>
    );
  }
}

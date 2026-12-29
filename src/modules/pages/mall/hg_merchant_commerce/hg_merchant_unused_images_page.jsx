import React from "react";
import HGEmptyState from "../../../../components/hg_empty_state/hg_empty_state.jsx";
import HGAdaptiveImage from "../../../../components/hg_image/hg_adaptive_image.jsx";
import { hgTableColumns, hgTableProps } from "../../../../components/hg_table/hg_table_contract.js";
import HGTablePage from "../../../../components/hg_table/hg_table_page.jsx";
import HGProductImageViewer from "../hg_commerce_product_content/hg_product_image_viewer.jsx";
import { hgCommerceImageSource } from "../hg_commerce_product_content/hg_product_image_source.js";
import studio from "../hg_commerce_studio.module.css";
import HGCommerceVM, { HG_UNUSED_IMAGE_PAGE_SIZE } from "../hg_commerce_vm.js";
import styles from "./hg_merchant_commerce.module.css";

const hgTimeFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
}); // 将服务端 UTC 时间显示为浏览器本地时间。

/** 旧图可能没有更新时间，单独保留登记时间便于核对。 */
function hgRenderTime(hgValue) {
  const hgTime = Date.parse(hgValue); // ISO 时间转换为毫秒，空值或无效值为 NaN。
  return Number.isFinite(hgTime) ? (
    <time dateTime={hgValue}>{hgTimeFormat.format(hgTime)}</time>
  ) : "未记录";
}

/** 本人未绑定的人民币商品图。只在清理成功后移除对应记录，失败时保留重试入口。 */
export default class HGMerchantUnusedImagesPage extends React.Component {
  state = {
    hgRows: [], // 当前页未绑定图片，含等待重试的清理记录。
    hgImageSizes: new Map(), // 当前页未提供尺寸的图片，按原图 URL 缓存浏览器读到的像素尺寸。
    hgCursors: [""], // 已访问页的请求位置，首页为空字符串，末项对应当前页。
    hgNext: "", // 下一页位置，空表示末页。
    hgLoading: true, // 首次读取及翻页时锁定表格操作。
    hgCleaning: "", // 当前清理的原图 URL，空表示没有写入。
    hgPreview: null, // 选中的原图和替代文字，关闭预览时清空。
    hgReadError: "", // 读取失败保留已显示的页和重试目标。
    hgCleanError: "", // 清理失败保留当前行，允许重新提交。
    hgNotice: "", // 最近一次清理成功提示。
  };
  hgSequence = 0; // 卸载或新请求使先前响应失效。
  hgRetryCursors = null; // 最近一次失败的目标位置，空值表示无需重试。
  hgCleaning = false; // 同步拦截重复点击，避免 React 更新前再次发送删除请求。

  componentDidMount() {
    this.hgLoad([""]);
  }

  componentWillUnmount() {
    this.hgSequence += 1;
  }

  /** 只在目标页读取成功后推进页码。清理或并发变更导致空尾页时退回前一页。 */
  hgLoad = async (hgCursors) => {
    const hgSequence = ++this.hgSequence; // 本次读取身份。
    const hgCursor = hgCursors.at(-1); // 空字符串代表第一批。
    this.hgRetryCursors = null;
    this.setState({ hgLoading: true, hgReadError: "" });
    try {
      const hgPage = await HGCommerceVM.unusedImagePage(hgCursor); // VM 统一新版游标页和旧版 URL 列表。
      if (hgSequence !== this.hgSequence) return;
      if (!Array.isArray(hgPage?.list)) throw new Error("未使用商品图列表格式异常，请重试。");
      if (!hgPage.list.length && hgCursors.length > 1) {
        return this.hgLoad(hgCursors.slice(0, -1));
      }
      const hgNext = hgPage.nextCursor; // 仅使用下一页的有效位置，避免重复读取当前页。
      this.setState(({ hgImageSizes }) => ({
        hgRows: hgPage.list,
        // 刷新时已加载的图片可能不会重新触发测量，只保留结果页仍显示的尺寸。
        hgImageSizes: new Map(hgPage.list
          .filter(({ imageURL }) => hgImageSizes.has(imageURL))
          .map(({ imageURL }) => [imageURL, hgImageSizes.get(imageURL)])),
        hgCursors,
        hgNext: hgPage.hasMore && typeof hgNext === "string" && hgNext !== hgCursor ? hgNext : "",
        hgLoading: false,
      }));
    } catch (hgError) {
      if (hgSequence !== this.hgSequence) return;
      this.hgRetryCursors = hgCursors;
      this.setState({ hgLoading: false, hgReadError: hgError.message || "未使用商品图加载失败。" });
    }
  };

  /** HGTable 只发出相邻页号，前后翻页都使用已保存的游标。 */
  hgChangePage = ({ current }) => {
    const { hgCursors, hgNext, hgLoading } = this.state; // 当前游标栈、后续位置和读取状态。
    if (hgLoading || this.hgCleaning) return;
    this.setState({ hgNotice: "", hgCleanError: "" });
    if (current === hgCursors.length + 1 && hgNext) {
      this.hgLoad([...hgCursors, hgNext]);
    } else if (current === hgCursors.length - 1 && current > 0) {
      this.hgLoad(hgCursors.slice(0, -1));
    }
  };

  /** 每次只清理选中的原图。服务端完成对象和数据库删除后才显示成功。 */
  hgClean = async (hgItem) => {
    if (this.hgCleaning || this.state.hgLoading) return;
    const hgTarget = hgItem.id ? `商品图 ${hgItem.id}` : "这张商品图"; // 旧版只有原图 URL，确认文案允许缺少编号。
    if (!window.confirm(`确定清理${hgTarget}？原图及缩略图将永久删除。`)) return;
    const hgSequence = this.hgSequence; // 离开页面后忽略迟到的成功或失败响应。
    this.hgCleaning = true;
    this.setState({ hgCleaning: hgItem.imageURL, hgCleanError: "", hgNotice: "" });
    try {
      await HGCommerceVM.deleteImage(hgItem.imageURL);
      if (hgSequence !== this.hgSequence) return;
      this.setState(({ hgRows }) => ({
        hgRows: hgRows.filter((hgRow) => hgRow.imageURL !== hgItem.imageURL),
        hgCleaning: "",
        hgNotice: "商品图已清理。",
      }));
      // 刷新失败时也不再显示已清理的图片，避免误发第二次删除。
      this.hgLoad(this.state.hgCursors);
    } catch (hgError) {
      if (hgSequence === this.hgSequence) {
        this.setState({ hgCleaning: "", hgCleanError: hgError.message || "清理失败，请重试。" });
      }
    } finally {
      this.hgCleaning = false;
    }
  };

  /** 缺少服务端尺寸时，复用已经加载的原图测量，避免把衍生图的像素数记成原图尺寸。 */
  hgMeasureOriginal(hgEvent, hgURL) {
    const { src, currentSrc, naturalWidth: width, naturalHeight: height } = hgEvent.target; // 原图地址、实际加载地址及像素尺寸。
    if (currentSrc !== src || !width || !height) return;
    this.setState(({ hgImageSizes, hgRows }) => {
      if (hgImageSizes.has(hgURL) || !hgRows.some(({ imageURL }) => imageURL === hgURL)) return null;
      return { hgImageSizes: new Map(hgImageSizes).set(hgURL, { width, height }) };
    });
  }

  /** 缩略图优先使用衍生资源，旧图使用原图缩放；查看器始终打开原图。 */
  renderImage(hgItem) {
    const hgSource = hgItem.deleting ? null : hgCommerceImageSource(hgItem.imageURL, {
      [hgItem.imageURL]: hgItem.imageInfo,
    }); // 删除中可能只剩部分对象，使用占位图。
    const hgAlt = hgItem.id ? `商品图 ${hgItem.id}` : "商品图"; // 旧版响应没有编号，仍提供预览名称。
    const hgImage = <HGAdaptiveImage image={hgSource} alt={hgAlt} mode="management" sizes="72px" />;
    if (!hgSource?.url) return <div className={styles.thumbnail}>{hgImage}</div>;
    const hgHasSize = hgSource.width > 0 && hgSource.height > 0; // 新版提供原图尺寸时直接使用服务端记录。
    return (
      <button
        type="button"
        className={styles.thumbnail}
        aria-label={`查看${hgAlt}原图`}
        disabled={this.state.hgLoading || !!this.state.hgCleaning}
        onLoad={hgHasSize ? undefined : (hgEvent) => this.hgMeasureOriginal(hgEvent, hgItem.imageURL)}
        onClick={() => this.setState({ hgPreview: { hgSource, hgAlt } })}
      >
        {hgImage}
      </button>
    );
  }

  renderTable() {
    const { hgRows, hgImageSizes, hgCursors, hgNext, hgLoading, hgCleaning, hgReadError } = this.state; // 当前页、已读取的尺寸、翻页位置和读写状态。
    const hgColumns = hgTableColumns([
      { title: "缩略图", key: "image", width: 104, render: (_, hgItem) => this.renderImage(hgItem) },
      { title: "图片编号", dataIndex: "id", width: 124, responsive: { priority: 1 }, render: (hgID) => hgID || "未记录" },
      {
        title: "尺寸（像素）",
        dataIndex: "imageInfo",
        width: 148,
        render: (hgInfo, hgItem) => {
          const hgSize = hgInfo?.width > 0 && hgInfo?.height > 0 ? hgInfo : hgImageSizes.get(hgItem.imageURL); // 缺失时使用已加载原图的像素尺寸。
          return hgSize ? `${hgSize.width} × ${hgSize.height}` : "—";
        },
      },
      { title: "登记时间", dataIndex: "createdAt", width: 190, render: hgRenderTime },
      { title: "更新时间", dataIndex: "updatedAt", width: 190, render: hgRenderTime },
      { title: "状态", dataIndex: "deleting", width: 100, render: (hgDeleting) => hgDeleting ? "待清理" : "未使用" },
      {
        title: "操作",
        key: "actions",
        width: 128,
        render: (_, hgItem) => (
          <button
            type="button"
            className={studio.danger}
            disabled={hgLoading || !!hgCleaning}
            onClick={() => this.hgClean(hgItem)}
          >
            {hgCleaning === hgItem.imageURL ? "清理中…" : hgItem.deleting ? "重试清理" : "清理"}
          </button>
        ),
      },
    ]); // 手机卡片和桌面表格使用相同的字段与操作。
    return (
      <HGTablePage
        {...hgTableProps({
          columns: hgColumns,
          dataSource: hgRows,
          rowKey: "imageURL", // 原图 URL 在新旧接口中都能唯一定位记录。
          fillHeight: false,
          mobileMode: "card",
          loading: hgLoading || !!hgCleaning,
          empty: hgReadError || hgLoading ? <span /> : <HGEmptyState text="暂无未使用商品图" />,
          pagination: {
            mode: "cursor",
            current: hgCursors.length,
            pageSize: HG_UNUSED_IMAGE_PAGE_SIZE,
            hasPreviousPage: hgCursors.length > 1,
            hasNextPage: Boolean(hgNext),
          },
          onChange: this.hgChangePage,
        })}
      />
    );
  }

  render() {
    const { hgReadError, hgCleanError, hgNotice, hgPreview } = this.state; // 错误、成功提示及当前预览。
    return (
      <main className={`${studio.studio} ${styles.unusedImages}`} aria-label="未使用商品图">
        <h2>未使用商品图</h2>
        {hgNotice && <p role="status" className={studio.notice}>{hgNotice}</p>}
        {hgCleanError && <p role="alert" className={studio.error}>{hgCleanError}</p>}
        {hgReadError && (
          <div className={studio.row}>
            <p role="alert" className={studio.error}>{hgReadError}</p>
            <button type="button" className={studio.secondary} onClick={() => this.hgLoad(this.hgRetryCursors)}>
              重试
            </button>
          </div>
        )}
        {this.renderTable()}
        {hgPreview && (
          <HGProductImageViewer {...hgPreview} hgOnClose={() => this.setState({ hgPreview: null })} />
        )}
      </main>
    );
  }
}

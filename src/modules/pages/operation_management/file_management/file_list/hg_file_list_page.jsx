import React, { Component } from "react";
import HGButtonPage from "../../../../../components/hg_button/hg_button_page";
import { hgMessage as message } from "../../../../../components/hg_message/hg_message_page";
import HGModalPage from "../../../../../components/hg_modal/hg_modal_page";
import HGSelectPage from "../../../../../components/hg_select/hg_select_page";
import {
  hgTableColumns,
  hgTableProps,
} from "../../../../../components/hg_table/hg_table_contract";
import HGTablePage from "../../../../../components/hg_table/hg_table_page";
import { hgEvaluateAccess } from "../../../../../modules/iam/hg_access_evaluator";
import { HGIAMContext } from "../../../../../modules/iam/hg_iam_provider";
import { HG_PERMISSIONS } from "../../../../../modules/iam/hg_permission_codes";
import HGFileManagementVM, {
  HG_MEDIA_INVENTORY_PAGE_SIZE,
} from "../hg_file_management_vm";
import styles from "./hg_file_list.module.css";

// 最多保留最近 100 页的入口游标，不缓存全站记录。
const hgCursorHistoryLimit = 100;

const hgKindOptions = [
  { value: "", label: "全部种类" },
  { value: "image", label: "图片" },
  { value: "video", label: "视频" },
  { value: "audio", label: "音频" },
  { value: "file", label: "文件" },
]; // 服务端在游标分页前按类别筛选，不能只筛本页结果。

const hgSourceLabels = {
  new: "新媒体",
  legacy_mall: "旧商城图片",
  legacy_video: "旧视频文件",
  legacy_avatar: "旧用户头像",
  legacy_im: "旧 IM 私有附件",
}; // 旧来源仅允许查看元数据；不提供预览、下载、删除或业务引用。

/** 独立盘点页；每行可查看元数据，预览、下载和删除仅针对独立授权的新媒体。 */
class HGFileListPage extends Component {
  static contextType = HGIAMContext; // 控制操作入口；最终由后端逐请求重新授权。

  state = {
    kind: "", // 空字符串表示全部种类；其它值为 image/video/audio/file。
    items: [], // 后端返回的当前页最多 20 条元数据；不缓存全站文件。
    cursors: [""], // 最近至多 100 页的入口游标；切换种类后清空。
    historyBase: 0, // cursors[0] 对应的绝对页码，避免深分页时内存无限增长。
    pageIndex: 0, // 当前绝对页码从 0 开始，可继续向后翻至完整来源末尾。
    nextCursor: "", // 为空表示当前筛选范围已遍历到底。
    loading: true, // 首次挂载或列表请求中禁用重复翻页。
    error: "", // 列表查询错误；有错时不展示过期结果。
    preview: null, // 当前弹窗的数据；null 表示关闭，URL 只保留在打开的弹窗中。
    downloadingId: null, // 正在申请下载地址的文件 UUID；null 表示空闲，不追踪浏览器下载进度。
    detail: null, // 正在查看的记录元数据；null 表示详情弹窗关闭。
    deleteTarget: null, // 待二次确认的单个新资源；null 表示未选择。
    deleting: false, // 正在提交删除，禁止翻页、退出确认弹窗或重复提交。
    deleteError: "", // 删除失败提示；空字符串表示尚无错误。
    undoingId: null, // 正在撤销的资源 UUID；null 表示未发起撤销。
    previewAvailable: false, // 后端启用封存读签名，供预览和下载；仍须检查独立授权及记录状态。
    deleteAvailable: false, // 后端启用异步清理；仍须检查独立授权及记录状态。
  };
  hgMounted = false; // 页面卸载后停止状态更新。
  hgRequest = 0; // 最新列表请求序号，避免旧响应覆盖新筛选。
  hgAbort = null; // 当前列表请求取消信号；切换筛选或卸载时中断。
  hgPreviewAbort = null; // 当前预览请求；关闭、翻页或卸载时取消并清理签名。
  hgDownloadAbort = null; // 当前下载签名请求；翻页、切换筛选或卸载时取消。
  hgUndoAbort = null; // 当前撤销请求；卸载时取消，非空时拒绝重复操作。
  hgUndoExpiryTimer = null; // 当前页下一次撤销到期的定时器；没有有效窗口时为 null。

  componentDidMount() {
    this.hgMounted = true;
    this.loadInventory("", "", 0);
  }
  componentDidUpdate(_props, previousState) {
    if (previousState.items !== this.state.items) this.scheduleUndoExpiry();
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgAbort?.abort();
    this.hgRequest += 1;
    this.hgPreviewAbort?.abort();
    this.hgDownloadAbort?.abort();
    this.hgUndoAbort?.abort();
    clearTimeout(this.hgUndoExpiryTimer);
  }

  /** 只定时刷新当前页的按钮，不轮询后台清理状态。 */
  scheduleUndoExpiry = () => {
    clearTimeout(this.hgUndoExpiryTimer);
    this.hgUndoExpiryTimer = null;
    const now = Date.now(); // 浏览器时间仅用于界面提示，撤销由服务端裁决。
    const deadlines = this.state.items // 当前页有效的服务端截止时间，单位 Unix 毫秒。
      .filter((item) => HGFileManagementVM.canUndoAdminDelete(item, now))
      .map((item) => item.undo_until_ms);
    if (deadlines.length === 0) return;
    this.hgUndoExpiryTimer = setTimeout(() => {
      this.forceUpdate();
      this.scheduleUndoExpiry();
    }, Math.min(Math.min(...deadlines) - now, 15 * 60 * 1000));
  };

  /** 列表由服务端先过滤再分页；任何失败均清空旧结果，不将其伪装成当前类别。 */
  loadInventory = async (kind, cursor, pageIndex) => {
    if (this.state.deleting || this.hgUndoAbort) return;
    this.closePreview();
    this.hgDownloadAbort?.abort();
    this.hgDownloadAbort = null;
    this.hgAbort?.abort();
    this.hgAbort = new AbortController();
    const request = ++this.hgRequest; // 只接收本次请求的结果和错误。
    this.setState((state) => ({
      kind,
      loading: true,
      error: "",
      items: [],
      nextCursor: "",
      downloadingId: null,
      detail: null,
      deleteTarget: null,
      pageIndex,
      cursors: (pageIndex > 0 && kind === state.kind
        ? [...state.cursors.slice(0, pageIndex - state.historyBase), cursor]
        : [cursor]
      ).slice(-hgCursorHistoryLimit),
      historyBase:
        pageIndex > 0 && kind === state.kind
          ? Math.max(state.historyBase, pageIndex - hgCursorHistoryLimit + 1)
          : 0,
    }));
    try {
      const result = await HGFileManagementVM.getInventory(
        kind,
        cursor,
        this.hgAbort.signal
      );
      if (this.hgMounted && request === this.hgRequest)
        this.setState({
          items: result.items,
          nextCursor: result.next_cursor,
          previewAvailable: result.preview_available === true,
          deleteAvailable: result.delete_available === true,
        });
    } catch (error) {
      if (
        this.hgMounted &&
        request === this.hgRequest &&
        error.name !== "AbortError"
      ) {
        this.setState({ error: error.message || "媒体列表暂不可用" });
      }
    } finally {
      if (this.hgMounted && request === this.hgRequest)
        this.setState({ loading: false });
    }
  };

  /** 表格回调为 1 基页码，只接受相邻且有入口游标的页。 */
  handlePageChange = ({ current }) => {
    const { kind, pageIndex, cursors, historyBase, nextCursor, loading } =
      this.state;
    if (loading) return;
    const target = current - 1; // 组件内部的 0 基页码。
    if (target === pageIndex + 1 && nextCursor)
      return this.loadInventory(kind, nextCursor, target);
    if (target === pageIndex - 1 && target >= historyBase)
      return this.loadInventory(kind, cursors[target - historyBase], target);
  };

  closePreview = () => {
    this.hgPreviewAbort?.abort();
    this.hgPreviewAbort = null;
    this.setState({ preview: null });
  };

  /** IAM 快照只预判可见入口，状态和引用可能在交互期间变化。 */
  canUsePermission = (permission) =>
    hgEvaluateAccess(this.context?.snapshot, { permission }).allowed;

  /** 返回预览或下载的禁用原因；不传行时只检查环境和权限。空字符串表示可发起请求。 */
  getReadUnavailableReason = (item) => {
    if (item && item.source !== "new") return "旧链路资源仅可查看详情。";
    if (!this.state.previewAvailable)
      return "当前环境未启用媒体读取，无法预览或下载。";
    if (!this.canUsePermission(HG_PERMISSIONS.MEDIA_ASSET_PREVIEW)) {
      return "缺少预览或下载权限（media:asset:preview）。";
    }
    if (!item) return "";
    if (item.status !== "ready") return "资源未处于已审核可用状态。";
    if (!HGFileManagementVM.canAdminActOn(item)) {
      return "该资源的用途或归属不符合预览或下载条件。";
    }
    return "";
  };

  /** 返回删除的禁用原因；是否有业务引用、是否处于保护期仍由服务端判定。 */
  getDeleteUnavailableReason = (item) => {
    if (item && item.source !== "new") return "旧链路资源仅可查看详情。";
    if (!this.state.deleteAvailable)
      return "当前环境未启用媒体清理，无法删除。";
    if (!this.canUsePermission(HG_PERMISSIONS.MEDIA_ASSET_DELETE)) {
      return "缺少删除权限（media:asset:delete）。";
    }
    if (item && !HGFileManagementVM.canAdminDelete(item)) {
      return "该资源的用途、归属或审核状态不符合删除条件。";
    }
    return "";
  };

  canPreview = (item) =>
    ["image", "video", "audio"].includes(item.kind) &&
    !this.getReadUnavailableReason(item);

  canDownload = (item) =>
    item.kind === "file" && !this.getReadUnavailableReason(item);

  canDelete = (item) => !this.getDeleteUnavailableReason(item);

  /** 只传新媒体标识，服务端重新核验归属、审核状态和用途。 */
  handlePreview = async (item) => {
    if (!this.canPreview(item)) return;
    this.closePreview();
    const abort = new AbortController(); // 仅这个弹窗可接收本次签名结果。
    this.hgPreviewAbort = abort;
    this.setState({ preview: { kind: item.kind } });
    try {
      const url = await HGFileManagementVM.getAdminPreview(item, abort.signal);
      if (!abort.signal.aborted)
        this.setState({ preview: { url, kind: item.kind } });
    } catch (error) {
      if (!abort.signal.aborted)
        this.setState({
          preview: {
            error:
              error.message ||
              "资源暂不可预览。音视频须为本人未绑定的已审核上传。",
          },
        });
    }
  };

  /** 仅把短时地址交给浏览器下载，不在页面缓存签名或将文件读进内存。 */
  handleDownload = async (item) => {
    if (this.hgDownloadAbort || !this.canDownload(item)) return;
    const abort = new AbortController(); // 同时仅允许申请一个下载地址，过期响应不能触发下载。
    this.hgDownloadAbort = abort;
    this.setState({ downloadingId: item.id });
    try {
      const url = await HGFileManagementVM.getAdminDownloadURL(
        item,
        abort.signal
      ); // 列表不会携带此地址。
      if (abort.signal.aborted) return;
      const link = document.createElement("a"); // 对象存储的 Content-Disposition 负责跨域时的下载语义。
      link.href = url;
      link.download = "";
      link.rel = "noreferrer";
      link.hidden = true;
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
      }
    } catch (error) {
      if (!abort.signal.aborted)
        message.error(error.message || "文件暂不可下载。");
    } finally {
      if (!abort.signal.aborted) {
        this.hgDownloadAbort = null;
        this.setState({ downloadingId: null });
      }
    }
  };

  /** 忽略已经关闭或替换的媒体加载错误，避免晚到事件重新打开弹窗。 */
  handleMediaError = (url) => {
    this.setState(({ preview }) =>
      preview?.url === url
        ? {
            preview: {
              error:
                "媒体暂不可用、授权已过期或浏览器不支持此格式。请关闭后重新预览。",
            },
          }
        : null
    );
  };

  closeDelete = () => {
    if (!this.state.deleting)
      this.setState({ deleteTarget: null, deleteError: "" });
  };

  /** 二次确认后才发起请求；超时不自动重提，服务端会按资产状态去重。 */
  handleDelete = async () => {
    const { deleteTarget, deleting } = this.state; // 仅提交打开确认前选定的记录。
    if (!deleteTarget || deleting || this.hgUndoAbort || !this.canDelete(deleteTarget)) return;
    this.setState({ deleting: true, deleteError: "" });
    try {
      const result = await HGFileManagementVM.requestAdminDelete(deleteTarget);
      if (!this.hgMounted) return;
      this.setState(({ items }) => ({
        deleteTarget: null,
        items: items.map((item) =>
          item.source === "new" && item.id === result.asset_id
            ? { ...item, status: result.status, undo_until_ms: result.undo_until_ms }
            : item
        ),
      }));
      message.success(
        result.status === "deleted" ? "资源已清理"
          : result.undo_until_ms ? "已提交删除，可在 15 分钟内撤销" : "已提交删除，等待后台清理"
      );
    } catch (error) {
      if (this.hgMounted)
        this.setState({
          deleteError:
            error.message || "未能确认删除结果，请重新进入列表核对状态。",
        });
    } finally {
      if (this.hgMounted) this.setState({ deleting: false });
    }
  };

  /** 撤销成功后恢复该行的真实状态；失败不把资源伪装成可用。 */
  handleUndoDelete = async (item) => {
    if (this.hgUndoAbort || this.state.deleting || this.getDeleteUnavailableReason() ||
        !HGFileManagementVM.canUndoAdminDelete(item)) return;
    const abort = new AbortController(); // 与此行请求绑定，卸载后不更新页面。
    this.hgUndoAbort = abort;
    this.setState({ undoingId: item.id });
    try {
      const result = await HGFileManagementVM.undoAdminDelete(item, abort.signal);
      if (abort.signal.aborted) return;
      this.setState(({ items }) => ({
        items: items.map((row) => row.source === "new" && row.id === result.asset_id
          ? { ...row, status: result.status, undo_until_ms: undefined } : row),
      }));
      message.success("已撤销删除，文件保留");
    } catch (error) {
      if (!abort.signal.aborted) message.error(error.message || "撤销删除失败，请重新查看资源状态。");
    } finally {
      if (!abort.signal.aborted) {
        this.hgUndoAbort = null;
        this.setState({ undoingId: null });
      }
    }
  };

  renderFilters() {
    const { kind, deleting, undoingId } = this.state; // 空种类表示全部；有写入请求时不切页。
    return (
      <div className={styles.filterBar}>
        <label>
          媒体种类{" "}
          <HGSelectPage
            value={kind}
            options={hgKindOptions}
            disabled={deleting || undoingId !== null}
            onChange={(value) => this.loadInventory(value || "", "", 0)}
          />
        </label>
      </div>
    );
  }

  renderActionHint() {
    const { loading, error } = this.state; // 列表加载中或失败时不展示上一次请求的能力提示。
    if (loading || error) return null;
    const readHint = this.getReadUnavailableReason(); // 只展示全页共有的读取阻碍。
    const deleteHint = this.getDeleteUnavailableReason(); // 单行限制在操作按钮和详情内说明。
    if (!readHint && !deleteHint) return null;
    return (
      <p className={styles.pageDesc}>
        {readHint} {deleteHint}
      </p>
    );
  }

  renderActions(item) {
    // 只在当前文件的签名请求中显示加载，其余文件同时禁用，防止重复触发浏览器下载。
    const { downloadingId, undoingId, deleting } = this.state;
    const isFile = item.kind === "file"; // 普通文件只提供下载，不打开媒体预览弹窗。
    const readReason = this.getReadUnavailableReason(item); // 空值表示该行可发起读取。
    const deleteReason = this.getDeleteUnavailableReason(item); // 空值表示该行可打开删除确认。
    const showUndo = undoingId === item.id || HGFileManagementVM.canUndoAdminDelete(item); // 只替换仍可撤销的行。
    const actionReason = showUndo ? this.getDeleteUnavailableReason() : deleteReason; // 撤销共享操作权限，不检查 ready/failed。
    return (
      <div className={styles.rowActions}>
        <HGButtonPage
          size="small"
          onClick={() => this.setState({ detail: item })}
        >
          详情
        </HGButtonPage>
        <span
          title={readReason || undefined}
          aria-disabled={Boolean(readReason)}
        >
          <HGButtonPage
            size="small"
            loading={isFile && downloadingId === item.id}
            disabled={Boolean(readReason) || (isFile && downloadingId !== null)}
            onClick={() =>
              isFile ? this.handleDownload(item) : this.handlePreview(item)
            }
          >
            {isFile ? "下载" : "预览"}
          </HGButtonPage>
        </span>
        <span
          title={actionReason || undefined}
          aria-disabled={Boolean(actionReason)}
        >
          <HGButtonPage
            size="small"
            danger={!showUndo}
            loading={undoingId === item.id}
            disabled={Boolean(actionReason) || undoingId !== null || deleting}
            onClick={() => showUndo ? this.handleUndoDelete(item) : this.openDelete(item)}
          >
            {showUndo ? "撤销删除" : "删除"}
          </HGButtonPage>
        </span>
      </div>
    );
  }

  /** 禁用的行即使收到点击事件，也不打开删除确认。 */
  openDelete = (item) => {
    if (!this.hgUndoAbort && this.canDelete(item))
      this.setState({ deleteTarget: item, deleteError: "" });
  };

  /** 操作放在首列，窄屏不必先拖动横向滚动条。 */
  hgColumns = hgTableColumns([
    {
      title: "来源",
      dataIndex: "source",
      width: 124,
      render: (value) => hgSourceLabels[value],
    },
    { title: "来源内 ID", dataIndex: "id", width: 292, align: "left" },
    {
      title: "种类",
      dataIndex: "kind",
      width: 74,
      render: (value) =>
        hgKindOptions.find((option) => option.value === value)?.label || value,
    },
    {
      title: "业务用途",
      dataIndex: "purpose",
      minWidth: 130,
    },
    {
      title: "声明类型",
      dataIndex: "mime_type",
      minWidth: 140,
      render: (value) => value || "未登记",
    },
    {
      title: "登记大小",
      dataIndex: "file_size",
      width: 100,
      render: (value) =>
        value ? HGFileManagementVM.formatFileSize(value) : "未知",
    },
    {
      title: "状态",
      dataIndex: "status",
      minWidth: 110,
      render: (value) =>
        value?.startsWith("legacy:") ? `旧链路：${value.slice(7)}` : value,
    },
    {
      title: "操作",
      key: "action",
      width: 230,
      render: (_, item) => this.renderActions(item),
    },
  ]);

  renderInventory() {
    const {
      kind,
      items,
      loading,
      error,
      pageIndex,
      historyBase,
      cursors,
      nextCursor,
      deleting,
      undoingId,
    } = this.state;
    return (
      <>
        {error && (
          <div className={styles.filterBar} role="alert">
            <span>{error}</span>
            <HGButtonPage
              onClick={() =>
                this.loadInventory(
                  kind,
                  cursors[pageIndex - historyBase],
                  pageIndex
                )
              }
            >
              重试
            </HGButtonPage>
          </div>
        )}
        <HGTablePage
          {...hgTableProps({
            columns: this.hgColumns,
            dataSource: items,
            rowKey: (item) => `${item.source}:${item.id}`, // 不同来源的 ID 可能相同。
            loading,
            pagination: {
              mode: "cursor",
              current: pageIndex + 1,
              pageSize: HG_MEDIA_INVENTORY_PAGE_SIZE,
              hasPreviousPage: !deleting && undoingId === null && pageIndex > historyBase,
              hasNextPage: !deleting && undoingId === null && Boolean(nextCursor),
            },
            onChange: this.handlePageChange,
          })}
        />
      </>
    );
  }

  renderPreview() {
    const { preview } = this.state; // 未授权或已关闭时不挂载任何媒体 URL。
    if (!preview) return null;
    return (
      <HGModalPage
        visible
        title="媒体预览"
        onClose={this.closePreview}
        cancelText="关闭"
        onCancel={this.closePreview}
      >
        {this.renderPreviewBody(preview)}
      </HGModalPage>
    );
  }

  renderPreviewBody({ url, kind, error }) {
    if (error) return <p role="alert">{error}</p>;
    if (!url) return <p role="status">正在申请预览…</p>;
    const onError = () => this.handleMediaError(url); // 只处理当前临时地址的失败。
    if (kind === "video")
      return (
        <video
          className={styles.previewMedia}
          src={url}
          controls
          playsInline
          preload="metadata"
          onError={onError}
          aria-label="视频预览"
        />
      );
    if (kind === "audio")
      return (
        <audio
          className={styles.previewMedia}
          src={url}
          controls
          preload="metadata"
          onError={onError}
          aria-label="音频预览"
        />
      );
    return (
      <img
        className={styles.previewMedia}
        src={url}
        alt="已审核图片预览"
        referrerPolicy="no-referrer"
        onError={onError}
      />
    );
  }

  renderDetail() {
    const { detail } = this.state; // 本行的既有元数据，不请求任何旧对象地址。
    if (!detail) return null;
    const close = () => this.setState({ detail: null }); // 仅关闭只读详情。
    // 合并相同原因，触屏和键盘用户无需使用悬停也可查看不可用原因。
    const actionReasons = [
      ...new Set(
        [
          this.getReadUnavailableReason(detail),
          this.getDeleteUnavailableReason(detail),
        ].filter(Boolean)
      ),
    ];
    return (
      <HGModalPage
        visible
        title="资源详情"
        onClose={close}
        cancelText="关闭"
        onCancel={close}
      >
        <dl className={styles.details}>
          {this.hgColumns
            .filter((column) => column.dataIndex)
            .map((column) => {
              const value = detail[column.dataIndex]; // 与列表复用标题和值的格式。
              return (
                <div key={column.dataIndex}>
                  <dt>{column.title}</dt>
                  <dd>
                    {column.render ? column.render(value, detail) : value}
                  </dd>
                </div>
              );
            })}
        </dl>
        {actionReasons.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
      </HGModalPage>
    );
  }

  renderDelete() {
    const { deleteTarget, deleting, deleteError } = this.state;
    if (!deleteTarget) return null;
    return (
      <HGModalPage
        visible
        title="确认删除资源"
        closable={!deleting}
        onClose={this.closeDelete}
        footer={
          <div className={styles.rowActions}>
            <HGButtonPage disabled={deleting} onClick={this.closeDelete}>
              取消
            </HGButtonPage>
            <HGButtonPage
              danger
              loading={deleting}
              disabled={!this.canDelete(deleteTarget)}
              onClick={this.handleDelete}
            >
              提交删除
            </HGButtonPage>
          </div>
        }
      >
        <p>资源 ID：{deleteTarget.id}</p>
        <p>
          提交后资源不可再引用，15 分钟内可在列表撤销。到期未撤销，后台将删除文件和资源记录。
        </p>
        {deleteError && <p role="alert">{deleteError}</p>}
      </HGModalPage>
    );
  }

  render() {
    return (
      <>
        {this.renderFilters()}
        {this.renderActionHint()}
        {this.renderInventory()}
        {this.renderPreview()}
        {this.renderDetail()}
        {this.renderDelete()}
      </>
    );
  }
}

export default HGFileListPage;

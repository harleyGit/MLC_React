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
import { hgGetMediaSceneOptions } from "../../../../../modules/net_handle/hg_media_scene_options.jsx";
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
  legacy_mall: "M 币商品图片",
  legacy_video: "旧视频文件",
  legacy_avatar: "旧用户头像",
  legacy_im: "旧 IM 私有附件",
  legacy_commerce: "人民币商品图片",
  legacy_commerce_category: "商城类目图片",
}; // 旧来源默认仅展示元数据；仅站内头像另有预览入口，不开放下载或删除。

const hgInventorySceneLabels = {
  user_avatar: "用户头像",
  product_main: "商品主图",
  category_image: "商城类目图片",
  video_source: "视频源文件",
  chat_image: "聊天图片",
  chat_video: "聊天视频",
  chat_audio: "聊天音频",
  chat_file: "聊天附件",
}; // 旧资产仍可盘点，不能因这些用途未注册或已停用上传就从筛选项中移除。

/** 只把服务端标记的本人资料头像当成「本人当前头像」；该标记不影响媒体权限。 */
const hgIsOwnProfileAvatar = (item) =>
  item.source === "legacy_avatar" && item.owned_by_me === true;

/** 独立盘点页；站内当前头像可单独预览，其他旧来源仅查看元数据。 */
class HGFileListPage extends Component {
  static contextType = HGIAMContext; // 控制操作入口；最终由后端逐请求重新授权。

  state = {
    kind: "", // 空字符串表示全部种类；其它值为 image/video/audio/file。
    purpose: "", // 空字符串表示全部场景；其它值是用于分页前精确查询的场景编码。
    scenes: [], // 接口当前批的最多 50 个场景，加上可能保留的一个已选项。
    sceneCursor: "", // 当前场景选项批次的入口游标；空值为首批，不是资产游标。
    sceneNext: "", // 下一批场景的游标；空值表示没有更多场景选项。
    sceneLoading: false, // 是否正在请求选项；历史场景和列表不必等待。
    sceneError: "", // 选项拉取失败提示；不覆盖资产查询错误。
    items: [], // 后端返回的当前页最多 20 条元数据；不缓存全站文件。
    cursors: [""], // 最近至多 100 页的入口游标；切换任一筛选后清空。
    historyBase: 0, // cursors[0] 对应的绝对页码，避免深分页时内存无限增长。
    pageIndex: 0, // 当前绝对页码从 0 开始，可继续向后翻至完整来源末尾。
    nextCursor: "", // 为空表示当前筛选范围已遍历到底。
    loading: true, // 首次挂载或列表请求中禁用重复翻页。
    error: "", // 列表查询错误；有错时不展示过期结果。
    preview: null, // 当前弹窗的数据；null 表示关闭，签名或临时 Blob URL 只保留在打开的弹窗中。
    downloadingId: null, // 正在申请下载地址的文件 UUID；null 表示空闲，不追踪浏览器下载进度。
    detail: null, // 正在查看的记录元数据；null 表示详情弹窗关闭。
    deleteTarget: null, // 待二次确认的单个新资源；null 表示未选择。
    deleting: false, // 正在提交删除，禁止翻页、退出确认弹窗或重复提交。
    deleteError: "", // 删除失败提示；空字符串表示尚无错误。
    undoingId: null, // 正在撤销的资源 UUID；null 表示未发起撤销。
    previewAvailable: false, // 后端启用封存读签名，供预览和下载；仍须检查独立授权及记录状态。
    avatarPreviewAvailable: false, // 后端注册站内头像预览入口；不依赖封存读签名。
    hgAvatarAccess: null, // 当前展示快照的复核结果；null 未核验，status 为 loading/allowed/denied/error。
    deleteAvailable: false, // 后端启用异步清理；仍须检查独立授权及记录状态。
  };
  hgMounted = false; // 页面卸载后停止状态更新。
  hgRequest = 0; // 最新列表请求序号，避免旧响应覆盖新筛选。
  hgAbort = null; // 当前列表请求取消信号；切换筛选或卸载时中断。
  hgSceneAbort = null; // 场景批次请求可取消，与列表请求互不影响。
  hgPreviewAbort = null; // 当前预览请求；关闭、翻页或卸载时取消。
  hgAvatarPreviewURL = null; // 由当前头像弹窗持有的 Blob URL；关闭、换行或卸载时释放。
  hgDownloadAbort = null; // 当前下载签名请求；翻页、切换筛选或卸载时取消。
  hgUndoAbort = null; // 当前撤销请求；卸载时取消，非空时拒绝重复操作。
  hgUndoExpiryTimer = null; // 当前页下一次撤销到期的定时器；没有有效窗口时为 null。

  componentDidMount() {
    this.hgMounted = true;
    this.loadInventory("", "", 0);
    this.loadScenes("");
  }
  componentDidUpdate(_props, previousState) {
    if (previousState.items !== this.state.items) this.scheduleUndoExpiry();
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgAbort?.abort();
    this.hgSceneAbort?.abort();
    this.hgRequest += 1;
    this.hgPreviewAbort?.abort();
    this.hgReleaseAvatarPreviewURL();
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

  /** 在线场景沿用文件管理接口；翻场景选项批次时保留正在查询的选项与资产结果。 */
  loadScenes = async (cursor) => {
    this.hgSceneAbort?.abort();
    const request = new AbortController(); // 只接收最新的选项批次。
    this.hgSceneAbort = request;
    this.setState({ sceneLoading: true, sceneError: "" });
    try {
      const page = await hgGetMediaSceneOptions(cursor, request.signal);
      if (this.hgMounted && !request.signal.aborted)
        this.setState(({ purpose, scenes }) => {
          const selected = scenes.find(({ value }) => value === purpose); // 跨批次保留正在使用的自定义场景。
          const retained =
            selected && !page.items.some(({ value }) => value === purpose);
          return {
            scenes: retained ? [selected, ...page.items] : page.items,
            sceneCursor: cursor,
            sceneNext: page.next_cursor,
          };
        });
    } catch (error) {
      if (this.hgMounted && !request.signal.aborted)
        this.setState({ sceneError: error.message || "场景选项暂不可用" });
    } finally {
      if (this.hgMounted && !request.signal.aborted)
        this.setState({ sceneLoading: false });
    }
  };

  /** 服务端先应用两种筛选再分页；清空旧结果，不将其伪装成当前筛选。 */
  loadInventory = async (kind, cursor, pageIndex, purpose = "") => {
    if (this.state.deleting || this.hgUndoAbort) return;
    this.closePreview();
    this.hgDownloadAbort?.abort();
    this.hgDownloadAbort = null;
    this.hgAbort?.abort();
    this.hgAbort = new AbortController();
    const hgSignal = this.hgAbort.signal; // 列表和头像预览权限复核共享离页或切换筛选的取消信号。
    const request = ++this.hgRequest; // 只接收本次请求的结果和错误。
    this.setState((state) => {
      const continuing =
        pageIndex > 0 && kind === state.kind && purpose === state.purpose; // 游标历史只在同一组筛选内复用。
      return {
        kind,
        purpose,
        loading: true,
        error: "",
        items: [],
        nextCursor: "",
        downloadingId: null,
        detail: null,
        deleteTarget: null,
        pageIndex,
        cursors: (continuing
          ? [...state.cursors.slice(0, pageIndex - state.historyBase), cursor]
          : [cursor]
        ).slice(-hgCursorHistoryLimit),
        historyBase: continuing
          ? Math.max(state.historyBase, pageIndex - hgCursorHistoryLimit + 1)
          : 0,
      };
    });
    try {
      const result = await HGFileManagementVM.getInventory(
        kind,
        cursor,
        hgSignal,
        purpose
      );
      if (this.hgMounted && request === this.hgRequest) {
        this.setState({
          items: result.items,
          nextCursor: result.next_cursor,
          previewAvailable: result.preview_available === true,
          avatarPreviewAvailable: result.avatar_preview_available === true,
          deleteAvailable: result.delete_available === true,
        });
        if (
          result.avatar_preview_available === true &&
          result.items.some(HGFileManagementVM.canAdminPreviewAvatar)
        ) {
          void this.hgCheckAvatarAccess(hgSignal);
        }
      }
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

  /** 主动刷新时也可重试权限复核；翻页复用同一快照已完成的结果。 */
  handleRefreshInventory = () => {
    const { kind, purpose } = this.state; // 保留当前种类和场景，重新查询第一页。
    this.setState({ hgAvatarAccess: null }, () =>
      this.loadInventory(kind, "", 0, purpose)
    );
  };

  /** 表格回调为 1 基页码，只接受相邻且有入口游标的页。 */
  handlePageChange = ({ current }) => {
    const {
      kind,
      purpose,
      pageIndex,
      cursors,
      historyBase,
      nextCursor,
      loading,
    } = this.state;
    if (loading) return;
    const target = current - 1; // 组件内部的 0 基页码。
    if (target === pageIndex + 1 && nextCursor)
      return this.loadInventory(kind, nextCursor, target, purpose);
    if (target === pageIndex - 1 && target >= historyBase)
      return this.loadInventory(
        kind,
        cursors[target - historyBase],
        target,
        purpose
      );
  };

  closePreview = () => {
    this.hgPreviewAbort?.abort();
    this.hgPreviewAbort = null;
    this.hgReleaseAvatarPreviewURL();
    this.setState({ preview: null });
  };

  /** 只有站内头像会生成 Blob URL；不要撤销新媒体的签名地址。 */
  hgReleaseAvatarPreviewURL() {
    if (!this.hgAvatarPreviewURL) return;
    URL.revokeObjectURL(this.hgAvatarPreviewURL);
    this.hgAvatarPreviewURL = null;
  }

  /** IAM 快照只预判可见入口，状态和引用可能在交互期间变化。 */
  canUsePermission = (permission) =>
    hgEvaluateAccess(this.context?.snapshot, { permission }).allowed;

  /**
   * 仅在缓存缺少预览权时复核，不刷新整个 IAM 页面树。
   * @param {AbortSignal} hgSignal 与触发复核的列表请求共用，忽略切换账号或离页后的响应。
   */
  hgCheckAvatarAccess = async (hgSignal) => {
    const hgCached = this.context?.snapshot; // 仅用于绑定当前账号与授权快照，不以角色名称放行。
    const hgCheck = this.state.hgAvatarAccess; // 已完成的检查只复用于同一个展示快照。
    if (
      !hgCached?.user_id ||
      !this.canUsePermission(HG_PERMISSIONS.MEDIA_INVENTORY_READ) ||
      this.canUsePermission(HG_PERMISSIONS.MEDIA_ASSET_PREVIEW) ||
      (hgCheck?.snapshot === hgCached && hgCheck.status !== "loading")
    )
      return;
    const hgIsCurrent = () =>
      this.hgMounted && !hgSignal.aborted && this.context?.snapshot === hgCached;
    this.setState({ hgAvatarAccess: { snapshot: hgCached, status: "loading" } });
    try {
      const hgFresh = await HGFileManagementVM.getAvatarPreviewAccess(hgSignal); // 后端当前登录人的权威投影。
      if (!hgIsCurrent()) return;
      const hgExpiresAt = Date.parse(hgFresh?.expires_at); // 复核只在权威快照有效期内可用，单位毫秒。
      if (
        hgFresh?.user_id !== hgCached.user_id ||
        !Number.isSafeInteger(hgFresh.policy_version) ||
        hgFresh.policy_version < hgCached.policy_version ||
        !Array.isArray(hgFresh.grants) ||
        !Number.isFinite(hgExpiresAt) ||
        hgExpiresAt <= Date.now()
      ) {
        throw new Error("无法确认当前账号的头像预览权限");
      }
      const hgAllowed = [
        HG_PERMISSIONS.MEDIA_INVENTORY_READ,
        HG_PERMISSIONS.MEDIA_ASSET_PREVIEW,
      ].every((permission) => hgEvaluateAccess(hgFresh, { permission }).allowed); // 两项都须为全局有效授权。
      this.setState({
        hgAvatarAccess: {
          snapshot: hgCached,
          status: hgAllowed ? "allowed" : "denied",
          expiresAt: hgExpiresAt,
        },
      });
    } catch {
      if (hgIsCurrent()) this.setState({ hgAvatarAccess: { snapshot: hgCached, status: "error" } });
    }
  };

  /** 返回预览或下载的禁用原因；不传行时只检查环境和权限。空字符串表示可发起请求。 */
  getReadUnavailableReason = (item) => {
    if (item?.source === "legacy_avatar") {
      if (!this.state.avatarPreviewAvailable)
        return "当前后端未启用站内头像预览。";
      if (!HGFileManagementVM.canAdminPreviewAvatar(item))
        return "该头像记录不支持预览。";
      if (this.canUsePermission(HG_PERMISSIONS.MEDIA_INVENTORY_READ)) {
        if (this.canUsePermission(HG_PERMISSIONS.MEDIA_ASSET_PREVIEW)) return "";
        const hgCheck = this.state.hgAvatarAccess; // 不接受上一个账号或授权快照的复核结果。
        if (hgCheck && hgCheck.snapshot === this.context?.snapshot) {
          if (hgCheck.status === "allowed" && hgCheck.expiresAt > Date.now())
            return "";
          if (hgCheck.status === "loading") return "正在核验头像预览权限。";
          if (hgCheck.status === "error")
            return "暂时无法核验头像预览权限，请刷新列表重试。";
        }
      }
      return "头像预览需要媒体盘点及预览权限（media:inventory:read、media:asset:preview）。";
    }
    if (item && item.source !== "new") return "旧链路资源仅可查看详情。";
    if (!this.state.previewAvailable)
      return this.state.avatarPreviewAvailable
        ? "当前环境未启用新媒体预览或下载。"
        : "当前环境未启用媒体读取，无法预览或下载。";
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
    if (item?.source === "legacy_avatar") return "旧头像不支持管理端删除。";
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

  /** 仅按来源内标识点击读取；站内头像走独立字节接口，新媒体仍用封存签名。 */
  handlePreview = async (item) => {
    if (!this.canPreview(item)) return;
    this.closePreview();
    const abort = new AbortController(); // 仅这个弹窗可接收本次预览结果。
    const hgAvatar = item.source === "legacy_avatar"; // 比较来源而不是本人标记。
    this.hgPreviewAbort = abort;
    this.setState({ preview: { kind: item.kind, hgAvatar } });
    try {
      const hgResult = hgAvatar
        ? await HGFileManagementVM.getAdminAvatarPreview(item, abort.signal)
        : await HGFileManagementVM.getAdminPreview(item, abort.signal); // 本地图片字节或封存临时 URL。
      if (abort.signal.aborted) return;
      const url = hgAvatar ? URL.createObjectURL(hgResult) : hgResult;
      if (hgAvatar) this.hgAvatarPreviewURL = url;
      this.setState({ preview: { url, kind: item.kind, hgAvatar } });
    } catch (error) {
      if (!abort.signal.aborted)
        this.setState({
          preview: {
            hgAvatar,
            error:
              error.message ||
              (hgAvatar
                ? "头像暂不可预览，请重试。"
                : "资源暂不可预览。音视频须为本人未绑定的已审核上传。"),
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
              hgAvatar: preview.hgAvatar,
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
    if (
      !deleteTarget ||
      deleting ||
      this.hgUndoAbort ||
      !this.canDelete(deleteTarget)
    )
      return;
    this.setState({ deleting: true, deleteError: "" });
    try {
      const result = await HGFileManagementVM.requestAdminDelete(deleteTarget);
      if (!this.hgMounted) return;
      this.setState(({ items }) => ({
        deleteTarget: null,
        items: items.map((item) =>
          item.source === "new" && item.id === result.asset_id
            ? {
                ...item,
                status: result.status,
                undo_until_ms: result.undo_until_ms,
              }
            : item
        ),
      }));
      message.success(
        result.status === "deleted"
          ? "资源已清理"
          : result.undo_until_ms
          ? "已提交删除，可在 15 分钟内撤销"
          : "已提交删除，等待后台清理"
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
    if (
      this.hgUndoAbort ||
      this.state.deleting ||
      this.getDeleteUnavailableReason() ||
      !HGFileManagementVM.canUndoAdminDelete(item)
    )
      return;
    const abort = new AbortController(); // 与此行请求绑定，卸载后不更新页面。
    this.hgUndoAbort = abort;
    this.setState({ undoingId: item.id });
    try {
      const result = await HGFileManagementVM.undoAdminDelete(
        item,
        abort.signal
      );
      if (abort.signal.aborted) return;
      this.setState(({ items }) => ({
        items: items.map((row) =>
          row.source === "new" && row.id === result.asset_id
            ? { ...row, status: result.status, undo_until_ms: undefined }
            : row
        ),
      }));
      message.success("已撤销删除，文件保留");
    } catch (error) {
      if (!abort.signal.aborted)
        message.error(error.message || "撤销删除失败，请重新查看资源状态。");
    } finally {
      if (!abort.signal.aborted) {
        this.hgUndoAbort = null;
        this.setState({ undoingId: null });
      }
    }
  };

  sceneLabel = (value) =>
    (Object.hasOwn(hgInventorySceneLabels, value)
      ? hgInventorySceneLabels[value]
      : this.state.scenes.find((scene) => scene.value === value)?.label) ||
    value;

  renderSceneFilter(disabled) {
    const {
      kind,
      purpose,
      scenes,
      sceneCursor,
      sceneNext,
      sceneLoading,
      sceneError,
    } = this.state; // 选项分页独立于当前资产翻页。
    const values = new Set([
      "",
      ...Object.keys(hgInventorySceneLabels),
      ...scenes.map(({ value }) => value),
      purpose,
    ]); // 去重且当前选中项始终可显示。
    const options = Array.from(values, (value) => ({
      value,
      label: value ? this.sceneLabel(value) : "全部场景",
    }));
    return (
      <>
        <label className={styles.filterField}>
          文件场景
          <HGSelectPage
            value={purpose}
            options={options}
            disabled={disabled}
            onChange={(value) => this.loadInventory(kind, "", 0, value || "")}
          />
        </label>
        {sceneCursor && (
          <HGButtonPage
            disabled={disabled || sceneLoading}
            onClick={() => this.loadScenes("")}
          >
            返回首批场景
          </HGButtonPage>
        )}
        {sceneNext && (
          <HGButtonPage
            disabled={disabled || sceneLoading}
            onClick={() => this.loadScenes(sceneNext)}
          >
            更多场景
          </HGButtonPage>
        )}
        {sceneLoading && <span role="status">正在读取场景…</span>}
        {sceneError && (
          <span className={styles.sceneError} role="alert">
            {sceneError}{" "}
            <HGButtonPage
              disabled={disabled || sceneLoading}
              onClick={() => this.loadScenes(sceneCursor)}
            >
              重试场景
            </HGButtonPage>
          </span>
        )}
      </>
    );
  }

  renderFilters() {
    const { kind, purpose, loading, deleting, undoingId } = this.state; // 两个筛选可分别清空；有写入请求时不切页。
    const disabled = deleting || undoingId !== null; // 后端操作期间保留当前列表与条件。
    return (
      <div className={styles.filterBar}>
        <label className={styles.filterField}>
          媒体种类
          <HGSelectPage
            value={kind}
            options={hgKindOptions}
            disabled={disabled}
            onChange={(value) =>
              this.loadInventory(value || "", "", 0, purpose)
            }
          />
        </label>
        {this.renderSceneFilter(disabled)}
        <HGButtonPage
          disabled={disabled || loading}
          onClick={this.handleRefreshInventory}
        >
          刷新列表
        </HGButtonPage>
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
    const showUndo =
      undoingId === item.id || HGFileManagementVM.canUndoAdminDelete(item); // 只替换仍可撤销的行。
    const actionReason = showUndo
      ? this.getDeleteUnavailableReason()
      : deleteReason; // 撤销共享操作权限，不检查 ready/failed。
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
            onClick={() =>
              showUndo ? this.handleUndoDelete(item) : this.openDelete(item)
            }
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

  /** 只显示本人头像的文件名文本；保留来源 ID，不拼接文件链接。 */
  renderInventoryIdentifier(hgID, hgItem) {
    const hgName = hgIsOwnProfileAvatar(hgItem) && hgItem.file_name; // 未识别的旧地址或其他来源没有文件名。
    if (typeof hgName !== "string" || !hgName) return hgID;
    return (
      <span className={styles.avatarIdentifier}>
        {hgID}
        <span className={styles.avatarFileName}>{hgName}</span>
      </span>
    );
  }

  /** 来源与标识列同时用于列表和详情；旧资源的操作限制保持不变。 */
  hgColumns = hgTableColumns([
    {
      title: "来源",
      dataIndex: "source",
      width: 124,
      render: (value, item) =>
        hgIsOwnProfileAvatar(item) ? "本人当前头像" : hgSourceLabels[value],
    },
    {
      title: "来源内 ID / 文件名",
      dataIndex: "id",
      width: 292,
      align: "left",
      render: (value, item) => this.renderInventoryIdentifier(value, item),
    },
    {
      title: "种类",
      dataIndex: "kind",
      width: 74,
      render: (value) =>
        hgKindOptions.find((option) => option.value === value)?.label || value,
    },
    {
      title: "文件场景",
      dataIndex: "scene",
      minWidth: 130,
      render: (value, item) =>
        this.sceneLabel(value || item.purpose) || "未登记",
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
      purpose,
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
                  pageIndex,
                  purpose
                )
              }
            >
              重试
            </HGButtonPage>
          </div>
        )}
        <HGTablePage
          {...hgTableProps({
            columns: [...this.hgColumns], // 表格会缓存行；权限和预览能力变化时刷新当前最多 20 行的操作按钮。
            dataSource: items,
            rowKey: (item) => `${item.source}:${item.id}`, // 不同来源的 ID 可能相同。
            loading,
            pagination: {
              mode: "cursor",
              current: pageIndex + 1,
              pageSize: HG_MEDIA_INVENTORY_PAGE_SIZE,
              hasPreviousPage:
                !deleting && undoingId === null && pageIndex > historyBase,
              hasNextPage:
                !deleting && undoingId === null && Boolean(nextCursor),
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
        title={preview.hgAvatar ? "用户头像预览" : "媒体预览"}
        onClose={this.closePreview}
        cancelText="关闭"
        onCancel={this.closePreview}
      >
        {this.renderPreviewBody(preview)}
      </HGModalPage>
    );
  }

  renderPreviewBody({ url, kind, error, hgAvatar }) {
    if (error) return <p role="alert">{error}</p>;
    if (!url)
      return (
        <p role="status">{hgAvatar ? "正在读取头像…" : "正在申请预览…"}</p>
      );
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
        alt={hgAvatar ? "用户当前头像" : "已审核图片预览"}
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
          提交后资源不可再引用，15
          分钟内可在列表撤销。到期未撤销，后台将删除文件和资源记录。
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

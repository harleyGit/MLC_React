import React from "react";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path";
import HGScanCapture from "../../../../components/hg_scan/hg_scan_capture.jsx";
import HGScanCrop from "../../../../components/hg_scan/hg_scan_crop.jsx";
import HGScanPages from "../../../../components/hg_scan/hg_scan_pages.jsx";
import HGScanExport from "../../../../components/hg_scan/hg_scan_export.jsx";
import HGScanPDFEditor from "../../../../components/hg_scan/hg_scan_pdf_editor.jsx";
import HGScanCloud from "../../../../components/hg_scan/hg_scan_cloud.jsx";
import HGScanCodecs from "../../../../components/hg_scan/hg_scan_codecs.jsx";
import styles from "../../../../components/hg_scan/hg_scan.module.css";
import { HGScanEngine } from "./hg_scan_engine.js";
import {
  HG_SCAN_CLOUD, HG_SCAN_DRAFT_BYTES, HG_SCAN_LEGACY_PIPELINE, HG_SCAN_MAX_PAGES, HG_SCAN_MODES, HG_SCAN_PIPELINE,
  hgChangeScanHistory, hgCreateScanPage, hgScanSourceKeys, hgUsesMobileShare,
} from "./hg_scan_vm.js";
import { HG_SCAN_PAPER_MM, hgPaperPoints, hgScanDimensions } from "./hg_scan_geometry.js";
import { hgAssemblePDF, hgPrepareScanFile, HG_SCAN_PDF_BYTES } from "./hg_scan_output.js";
import { hgDeleteScanDrafts, hgListScanDrafts, hgOpenScanDrafts, hgReadScanDraft, hgSaveScanDraft } from "./hg_scan_drafts.js";
import { hgCheckScanOffline } from "./hg_scan_offline.js";
import { HG_SCAN_CODECS } from "./hg_scan_codecs.js";

const hgModes = Object.entries(HG_SCAN_MODES).map(([value, mode]) => ({ value, label: mode.label }));
const hgPapers = [{ value: "source", label: "原比例" }, ...Object.keys(HG_SCAN_PAPER_MM).map((value) => ({ value, label: value })),
  { value: "custom", label: "自定义" }];
const hgInputAccept = ".jpg,.jpeg,.png,.webp,.heic,.heif,.avif,.pdf,image/jpeg,image/png,image/webp,application/pdf";
const hgCollator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });

/** 独立扫描工作台：持有任务、页序、历史和本机草稿，不依赖主站路由或登录提供器。 */
export default class HGScanPage extends React.Component {
  state = {
    pages: [], // 本次草稿当前页序，不含 Blob 字节。
    active: "", // 被选中的 pageId；空代表无选中页。
    historyFlags: { undo: false, redo: false }, // 最近一版历史的撤销/重做按钮状态。
    preview: null, // 当前三元组匹配的原图、矫正图及彩色笔迹提示。
    editor: "crop", // crop/result/compare，显示不同的工作区。
    camera: false, // 摄像头在用户主动打开后才挂载。
    busy: "", // import/export/detail/offline/drafts 或空；单任务执行。
    error: "", // 当前用例的公开错误。文件名只在本机界面显示。
    issues: [], // 有界的逐文件失败原因，保留至用户确认。
    banner: "", // 可恢复的操作说明。
    available: false, // 能打开本机草稿库。
    temporary: false, // true 时不会写入此文档内容。
    draftId: "", // 当前本机草稿标识。
    saved: "尚未写入草稿", // 仅在 IndexedDB 完整提交后提示已存。
    drafts: [], // 当前身份的本机草稿摘要。
    offline: "", // 离线包已通过检查的构建 ID。
    storage: "", // 本设备的可用空间估算；不可得时为空。
    online: navigator.onLine, // 只作提示，不拿它判定某次请求是否成功。
    prepared: null, // 当前导出快照的 File[]，未准备或失效时为 null。
    detail: null, // 高清核对区的本地 URL。
    detailPoint: [0.5, 0.5], // 核对窗口在矫正页中的相对位置。
  };
  hgEngine = new HGScanEngine(); // 大像素任务串行，在取消时释放 Worker。
  hgSources = new Map(); // pageId → 不可变原件及可再生缩略图 Blob。
  hgThumbs = new Map(); // pageId → 当前显示缩略图的 Object URL。
  hgHistory = { pages: [], undo: [], redo: [] }; // 同步接受事件，React 状态只渲染已发布版本。
  hgRevision = 0; // 当前文档内递增；撤销历史的内容会得到新修订。
  hgMounted = false;
  hgPreview = null; // 当前空闲预览的 AbortController。
  hgPreviewURLs = []; // 正在显示的结果与源图本地 URL。
  hgPreviewTimer = null; // 滑动强度和快速切页时合并渲染。
  hgDetailURL = ""; // 高清核对局部地址。
  hgAction = null; // 单次交互操作及其控制器。
  hgDB = null; // 当前标签页使用的草稿库连接。
  hgWrites = Promise.resolve(); // 为同一标签页排序草稿写入，以免覆盖较新的参数。
  hgDraft = null; // 当前草稿 id、已提交 version、写入受阻原因和临时模式。

  componentDidMount() {
    this.hgMounted = true;
    this.hgSetDraft(false);
    window.addEventListener("online", this.hgNetwork);
    window.addEventListener("offline", this.hgNetwork);
    window.addEventListener("keydown", this.hgShortcuts);
    window.addEventListener("paste", this.hgPaste);
    window.addEventListener("beforeunload", this.hgUnload);
    void this.hgLoadStorage();
  }

  componentDidUpdate(_previousProps, previous) {
    const prior = previous.pages.find((page) => page.pageId === previous.active);
    const next = this.hgActivePage();
    const changed = prior?.pageId !== next?.pageId || prior?.revision !== next?.revision;
    const needsPreview = this.state.preview?.pageId !== next?.pageId || this.state.preview?.revision !== next?.revision;
    if (previous.camera !== this.state.camera || changed || (previous.busy && !this.state.busy && needsPreview)) {
      this.hgSchedulePreview(prior?.pageId !== next?.pageId || this.state.camera, changed);
    }
  }

  componentWillUnmount() {
    this.hgMounted = false;
    window.removeEventListener("online", this.hgNetwork);
    window.removeEventListener("offline", this.hgNetwork);
    window.removeEventListener("keydown", this.hgShortcuts);
    window.removeEventListener("paste", this.hgPaste);
    window.removeEventListener("beforeunload", this.hgUnload);
    this.hgAction?.controller.abort();
    this.hgClearPreview();
    this.hgEngine.close();
    this.hgThumbs.forEach((url) => URL.revokeObjectURL(url));
    const db = this.hgDB;
    const writes = this.hgWrites; // 已排队的页保存完毕后再关闭此标签页连接。
    void writes.finally(() => db?.close());
  }

  /** 加载索引不读图片，存储不可用时仍允许用户拍摄和导出。 */
  async hgLoadStorage() {
    try {
      const db = await hgOpenScanDrafts();
      if (!this.hgMounted) {
        db.close();
        return;
      }
      this.hgDB = db;
      this.setState({ available: true });
      await this.hgRefreshDrafts();
    } catch {
      if (this.hgMounted) this.setState({ saved: "本机草稿不可用；此窗口关闭后，未导出的页面将丢失。" });
    }
    if (!this.hgMounted) return;
    void this.hgEstimateSpace();
    if (!this.hgAction && !this.hgHistory.pages.length) this.hgPrepareOffline(false);
  }

  /** 浏览器的空间值仅作估算；实际配额以原子写入结果为准。 */
  async hgEstimateSpace() {
    try {
      const space = await navigator.storage?.estimate();
      if (this.hgMounted && space?.quota) {
        this.setState({ storage: `站点空间约余 ${Math.max(0, Math.floor((space.quota - space.usage) / (1024 * 1024)))} MiB` });
      }
    } catch { /* 不能估算时仍允许显式保存。 */ }
  }

  async hgRefreshDrafts() {
    if (!this.hgDB) return;
    const drafts = await hgListScanDrafts(this.hgDB, this.props.scope);
    if (this.hgMounted) this.setState({ drafts });
  }

  /** 只缓存静态资源，成功与否均不影响草稿。用户可单独请求浏览器保留草稿。 */
  hgPrepareOffline = (install) => {
    if (this.hgAction) return;
    if (install) {
      this.setState({ offline: "" });
      void navigator.storage?.persist?.().catch(() => {});
    }
    void this.hgRun("offline", async (signal) => {
      const offline = await hgCheckScanOffline(this.hgEngine, signal, install, this.hgDB);
      if (this.hgMounted && !signal.aborted) this.setState({ offline: offline || "" });
    });
  };

  hgNetwork = () => this.setState({ online: navigator.onLine });

  /** 有未提交的文档时提供常规浏览器离开提示，不尝试在退出阶段补写。 */
  hgUnload = (event) => {
    if (!this.hgHasUnsaved()) return;
    event.preventDefault();
    event.returnValue = true;
  };

  hgHasUnsaved() {
    return this.hgHistory.pages.length > 0 && (this.hgDraft?.temporary || this.hgDraft?.committed !== this.hgHistory);
  }

  hgActivePage() {
    return this.state.pages.find((page) => page.pageId === this.state.active);
  }

  /** 取消旧预览及高清核对，下一次观测从不可变源图开始。 */
  hgClearPreview() {
    clearTimeout(this.hgPreviewTimer);
    this.hgPreview?.abort();
    this.hgPreview = null;
    this.hgPreviewURLs.forEach((url) => URL.revokeObjectURL(url));
    this.hgPreviewURLs = [];
    if (this.hgDetailURL) URL.revokeObjectURL(this.hgDetailURL);
    this.hgDetailURL = "";
  }

  hgSchedulePreview(resetImage, resetDetail) {
    if (resetImage) {
      this.hgClearPreview();
      this.setState({ preview: null, detail: null });
    } else {
      clearTimeout(this.hgPreviewTimer);
      this.hgPreview?.abort();
      this.hgPreview = null;
      if (resetDetail && this.hgDetailURL) {
        URL.revokeObjectURL(this.hgDetailURL);
        this.hgDetailURL = "";
        this.setState({ detail: null });
      }
    }
    const page = this.hgActivePage();
    const source = this.hgSources.get(page?.pageId)?.blob;
    if (this.state.camera || this.hgAction || !source || page.mime === "application/pdf") return;
    const controller = new AbortController();
    this.hgPreview = controller;
    this.hgPreviewTimer = setTimeout(async () => {
      try {
        const result = await this.hgEngine.run("render", { source, page, maxEdge: 1440, preview: true },
          { signal: controller.signal, pageId: page.pageId, revision: page.revision });
        const current = this.hgActivePage();
        if (!this.hgMounted || controller.signal.aborted || current?.pageId !== page.pageId || current.revision !== page.revision) return;
        this.hgPreviewURLs.forEach((url) => URL.revokeObjectURL(url));
        const image = URL.createObjectURL(result.blob);
        const original = URL.createObjectURL(result.original);
        this.hgPreviewURLs = [image, original];
        this.setState({ preview: { image, original, colorMarks: result.colorMarks, pageId: page.pageId, revision: page.revision } });
      } catch (error) {
        if (this.hgMounted && !controller.signal.aborted) this.setState({ error: error.message });
      }
    }, 100);
  }

  /** 资源密集或读写草稿的动作在同一页串行；取消时释放在途 Worker。 */
  async hgRun(kind, task) {
    if (this.hgAction) return;
    clearTimeout(this.hgPreviewTimer);
    this.hgPreview?.abort();
    this.hgPreview = null;
    const controller = new AbortController();
    this.hgAction = { kind, controller };
    this.setState({ busy: kind, error: "" });
    try {
      return await task(controller.signal);
    } catch (error) {
      if (this.hgMounted && !controller.signal.aborted) this.setState({ error: error.message });
    } finally {
      this.hgAction = null;
      if (this.hgMounted) this.setState({ busy: "" });
    }
  }

  /** PDF 编辑与格式扩展复用工作台的独占预算，避免和大图导出同时分配像素。 */
  hgPDFWork = (task) => this.hgRun("pdf", task);
  hgCodecWork = (task) => this.hgRun("codec", task);

  /** 新建草稿和另存副本使用独立 UUID；临时会话不落盘。 */
  hgSetDraft(temporary, id = crypto.randomUUID(), version = 0, committed = null) {
    this.hgDraft = { id, version, temporary, committed, conflict: false, pending: null, saving: false };
    this.setState({
      draftId: id, temporary, saved: version ? "已存本机" : temporary ? "临时模式，关闭时丢失" : "尚未写入草稿",
    });
  }

  /** 版本冲突时保留内存页，由用户选择另存。其他错误可用同一个期望版本重试。 */
  hgQueueSave = () => {
    const draft = this.hgDraft;
    if (draft.temporary || !this.hgDB || draft.conflict) return;
    const db = this.hgDB;
    const scope = this.props.scope;
    // 保留一份在途和一份最新快照。拖动滑杆时不为每个事件堆积一份 Blob 索引。
    draft.pending = { history: this.hgHistory, sources: new Map(this.hgSources) };
    this.setState({ saved: "正在保存到本机…" });
    if (draft.saving) return;
    draft.saving = true;
    this.hgWrites = this.hgWrites.then(async () => {
      try {
        while (draft.pending) {
          const { history, sources } = draft.pending;
          draft.pending = null;
          const { version } = await hgSaveScanDraft(db, scope, draft.id, draft.version, history, sources);
          draft.version = version;
          draft.committed = history;
          if (this.hgMounted && this.hgDraft === draft && this.hgHistory === history) {
            this.setState({ saved: "已存本机" });
            await this.hgRefreshDrafts().catch(() => {});
            void this.hgEstimateSpace();
          }
        }
      } catch (error) {
        draft.pending = null;
        draft.conflict = error.name === "ScanDraftConflict";
        if (this.hgMounted && this.hgDraft === draft) {
          const saved = draft.conflict ? error.message : "草稿未保存；本页仍在内存。可先导出或释放本机空间后重试。";
          this.setState({ saved });
        }
      } finally {
        draft.saving = false;
      }
    });
  };

  /** 仅在内存事务换页后清除已没有历史引用的 Blob 和 URL。 */
  hgPruneSources() {
    const retained = hgScanSourceKeys(this.hgHistory);
    for (const pageId of this.hgSources.keys()) {
      if (retained.has(pageId)) continue;
      this.hgSources.delete(pageId);
      const url = this.hgThumbs.get(pageId);
      if (url) URL.revokeObjectURL(url);
      this.hgThumbs.delete(pageId);
    }
  }

  /** 广播一次已计算好的页序/参数版本。任何编辑都会取消正在生成的导出并清除旧成品。 */
  hgPublish(history, active = this.state.active, save = true) {
    this.hgResetOutput();
    this.hgHistory = history;
    this.hgPruneSources();
    const { pages, undo, redo } = history;
    this.setState({
      pages, active: pages.some((page) => page.pageId === active) ? active : pages[0]?.pageId || "",
      historyFlags: { undo: !!undo.length, redo: !!redo.length },
    });
    if (save) this.hgQueueSave();
  }

  /** 导入或重开时，缩略图 URL 不与原件缓存混用。 */
  hgSetSource(pageId, source) {
    this.hgSources.set(pageId, source);
    if (source.thumbnail?.size) this.hgThumbs.set(pageId, URL.createObjectURL(source.thumbnail));
  }

  /** JPEG/PNG/WebP 等逐文件探测和落盘，失败不丢掉已接收的合法页。 */
  hgImport = (files, note = "") => {
    if (!files.length || this.hgAction) return;
    this.setState({ camera: false, issues: [], banner: note, editor: "crop" });
    void this.hgRun("import", async (signal) => {
      const issues = [];
      let count = 0;
      for (const file of files.slice(0, HG_SCAN_MAX_PAGES)) {
        if (this.hgHistory.pages.length >= HG_SCAN_MAX_PAGES) {
          issues.push("一次草稿最多 30 页，剩余文件未导入。");
          break;
        }
        const used = [...this.hgSources.values()].reduce((total, source) => total + source.blob.size, 0);
        if (used + file.size > HG_SCAN_DRAFT_BYTES) {
          issues.push(`${file.name || "未命名文件"}：超出单草稿原件上限，请另开草稿分批处理。`);
          continue;
        }
        try {
          const result = await this.hgEngine.run("inspect", file, { signal });
          signal.throwIfAborted();
          if (result.info.mime === "application/pdf") {
            const tail = await file.slice(-4096).text();
            if (!/%%EOF[\s\0]*$/u.test(tail)) throw new Error("PDF 文件未完整结束，无法作为原件交付。");
            const { hgValidateScanPDF } = await import("./hg_scan_pdf.js");
            await hgValidateScanPDF(file, signal);
          } else if (!result.info.supportedLocal) {
            throw new Error(result.info.reason);
          }
          signal.throwIfAborted();
          const page = hgCreateScanPage(file, result, ++this.hgRevision);
          this.hgSetSource(page.pageId, { blob: file, thumbnail: result.thumbnail });
          const history = hgChangeScanHistory(this.hgHistory, [...this.hgHistory.pages, page]);
          this.hgPublish(history, page.pageId);
          count++;
        } catch (error) {
          signal.throwIfAborted();
          issues.push(`${file.name || "未命名文件"}：${error.message}`);
        }
      }
      if (files.length > HG_SCAN_MAX_PAGES) issues.push("本次选择超过 30 个文件，其余文件未处理。");
      if (this.hgMounted) this.setState({ issues, banner: [note, count ? `已导入 ${count} 项。` : ""].filter(Boolean).join(" ") });
    });
  };

  /** 文件选择、拖入、粘贴都进入同一个字节探测入口。 */
  hgChoose = (event) => {
    const files = Array.from(event.target.files);
    event.target.value = "";
    this.hgImport(files);
  };
  hgDrop = (event) => {
    event.preventDefault();
    this.hgImport(Array.from(event.dataTransfer.files));
  };
  hgPaste = (event) => {
    if (event.target?.closest?.("input,textarea,[contenteditable]") || this.state.camera) return;
    const images = Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith("image/"));
    if (!images.length || this.hgAction) return;
    event.preventDefault();
    this.hgImport(images);
  };

  /** 切页只更新视图；修改配方、页序和删除进入撤销历史。 */
  hgSelect = (pageId) => {
    if (this.hgEditingLocked()) return;
    this.setState({ active: pageId, editor: "crop", error: "" });
  };
  hgEdit = (change) => {
    const active = this.hgActivePage();
    if (!active || active.mime === "application/pdf" || this.hgEditingLocked()) return;
    const pages = this.hgHistory.pages.map((page) =>
      page.pageId === active.pageId ? { ...page, ...change, revision: ++this.hgRevision } : page);
    this.hgPublish(hgChangeScanHistory(this.hgHistory, pages));
  };
  hgMove = (offset) => {
    if (this.hgEditingLocked()) return;
    const pages = [...this.hgHistory.pages];
    const index = pages.findIndex((page) => page.pageId === this.state.active);
    const destination = index + offset;
    if (index < 0 || destination < 0 || destination >= pages.length) return;
    [pages[index], pages[destination]] = [pages[destination], pages[index]];
    this.hgPublish(hgChangeScanHistory(this.hgHistory, pages));
  };
  hgDelete = () => {
    if (this.hgEditingLocked()) return;
    this.hgPublish(hgChangeScanHistory(this.hgHistory, this.hgHistory.pages.filter((page) => page.pageId !== this.state.active)));
  };
  hgSort = () => {
    if (this.hgEditingLocked()) return;
    const pages = [...this.hgHistory.pages].sort((a, b) => hgCollator.compare(a.name, b.name));
    this.hgPublish(hgChangeScanHistory(this.hgHistory, pages));
  };
  hgCopyRecipe = () => {
    const selected = this.hgActivePage();
    if (!selected || selected.mime === "application/pdf" || this.hgEditingLocked()) return;
    const { mode, strength } = selected;
    const pages = this.hgHistory.pages.map((page) => page === selected || page.mime === "application/pdf"
      ? page : { ...page, mode, strength, revision: ++this.hgRevision });
    this.hgPublish(hgChangeScanHistory(this.hgHistory, pages));
  };

  /** 用新修订恢复历史图像配方，旧 Worker 结果不会覆盖撤销后的页面。 */
  hgUndo = (forward = false) => {
    const { pages, undo, redo } = this.hgHistory;
    const next = forward ? redo.at(-1) : undo.at(-1);
    if (!next || this.hgEditingLocked()) return;
    this.hgPublish({
      pages: next.map((page) => ({ ...page, revision: ++this.hgRevision })),
      undo: forward ? [...undo, pages] : undo.slice(0, -1),
      redo: forward ? redo.slice(0, -1) : [...redo, pages],
    });
  };

  hgEditingLocked() {
    return this.hgAction?.kind === "import" || this.hgAction?.kind === "drafts";
  }

  hgShortcuts = (event) => {
    if (event.defaultPrevented || event.target?.closest?.("input,textarea,select,[contenteditable]") || this.state.camera) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      this.hgUndo(event.shiftKey);
    }
  };

  /** 先等当前落盘队列结束，再切换/删除文档，避免后台写入重建被清除的草稿。 */
  hgOpenDraft = (id) => {
    if (id === this.hgDraft?.id || !this.hgDB || this.hgAction) return;
    if (this.hgHasUnsaved() && !window.confirm("当前有未保存的页面，确定切换草稿？")) return;
    void this.hgRun("drafts", async (signal) => {
      await this.hgWrites;
      const { record, sources } = await hgReadScanDraft(this.hgDB, this.props.scope, id);
      signal.throwIfAborted();
      const retained = [record.history.pages, ...record.history.undo, ...record.history.redo].flat();
      if (retained.some(({ pipeline }) => pipeline !== HG_SCAN_PIPELINE && pipeline !== HG_SCAN_LEGACY_PIPELINE)) {
        throw new Error("这份草稿使用了不同版本的图像引擎，请用创建时的版本打开。");
      }
      const needsNewEngine = retained.some(({ pipeline }) => pipeline === HG_SCAN_LEGACY_PIPELINE);
      if (needsNewEngine && !window.confirm("这份草稿来自旧版图像引擎。是否保留四角和原件，用新版重新渲染并另存本机副本？")) return;
      const upgrade = (pages) => pages.map((page) => ({ ...page, pipeline: HG_SCAN_PIPELINE }));
      const history = needsNewEngine ? {
        pages: upgrade(record.history.pages), undo: record.history.undo.map(upgrade), redo: record.history.redo.map(upgrade),
      } : record.history;
      this.hgResetDocument();
      this.hgRevision = Math.max(0, ...retained.map((page) => page.revision));
      if (needsNewEngine) this.hgSetDraft(false);
      else this.hgSetDraft(false, record.id, record.version, history);
      for (const [pageId, source] of sources) this.hgSetSource(pageId, source);
      this.hgPublish(history, "", needsNewEngine);
    });
  };

  /** 清空内存工作台但不删除数据库中已经提交的草稿。 */
  hgResetDocument() {
    this.hgClearPreview();
    this.hgThumbs.forEach((url) => URL.revokeObjectURL(url));
    this.hgThumbs.clear();
    this.hgSources.clear();
    this.hgRevision = 0;
    this.setState({ editor: "crop", issues: [], detail: null, preview: null, banner: "", camera: false });
  }

  hgNewDraft = (temporary) => {
    if (this.hgAction) return;
    if (this.hgHasUnsaved() && !window.confirm("当前有未保存的页面，确定新建扫描？")) return;
    this.hgResetDocument();
    this.hgSetDraft(temporary);
    this.hgPublish({ pages: [], undo: [], redo: [] }, "", false);
  };

  hgSaveCopy = () => {
    if (!this.hgDB || !this.hgHistory.pages.length || this.hgAction) return;
    this.hgSetDraft(false);
    this.hgQueueSave();
  };

  hgClearDrafts = (all) => {
    if (!this.hgDB || this.hgAction || !window.confirm(all
      ? "删除本机当前档案的全部草稿和工作台页面？此操作不能撤销。"
      : "删除这份本机草稿和工作台页面？此操作不能撤销。")) return;
    void this.hgRun("drafts", async (signal) => {
      await this.hgWrites;
      signal.throwIfAborted();
      await hgDeleteScanDrafts(this.hgDB, this.props.scope, all ? undefined : this.hgDraft.id);
      signal.throwIfAborted();
      this.hgResetDocument();
      this.hgSetDraft(false);
      this.hgPublish({ pages: [], undo: [], redo: [] }, "", false);
      await this.hgRefreshDrafts();
    });
  };

  hgResetOutput = () => {
    if (this.hgAction?.kind === "export") this.hgAction.controller.abort();
    this.setState({ prepared: null });
  };

  /** 仅在用户同意上传副本后，从选中的源图预先烘焙方向和裁切，保留后续云端增强参数。 */
  hgCloudCopy = async (page, source, signal) => {
    signal.throwIfAborted();
    if (this.hgAction || !this.hgHistory.pages.some((candidate) => candidate === page)) throw new Error("扫描页已变更，请重新确认云端范围。");
    const abort = () => {
      if (this.hgAction?.kind === "cloud-copy") this.hgAction.controller.abort();
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      const result = await this.hgRun("cloud-copy", (localSignal) => this.hgEngine.run("render", {
        source, page: { ...page, mode: "original", strength: 0 }, type: "image/png",
        maxEdge: Math.max(...hgScanDimensions(page)),
      }, { signal: localSignal, pageId: page.pageId, revision: page.revision }));
      signal.throwIfAborted();
      if (!result) throw new Error("没有生成可上传的副本。");
      return result;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  };

  /** 只返回草稿已存的不可变源 Blob；云端面板不会改写它。 */
  hgCloudSource = (pageId) => this.hgSources.get(pageId)?.blob;

  /** 拍摄的高清核对区同样从不可变原件重采样，且仅用于当前页修订。 */
  hgRenderDetail = () => {
    const page = this.hgActivePage();
    const source = this.hgSources.get(page?.pageId)?.blob;
    if (!source || page.mime === "application/pdf") return;
    const detail = this.state.detailPoint;
    void this.hgRun("detail", async (signal) => {
      const result = await this.hgEngine.run("render", { source, page, maxEdge: Math.max(...hgScanDimensions(page)), detail },
        { signal, pageId: page.pageId, revision: page.revision });
      signal.throwIfAborted();
      if (this.hgActivePage() !== page) return;
      if (this.hgDetailURL) URL.revokeObjectURL(this.hgDetailURL);
      this.hgDetailURL = URL.createObjectURL(result.blob);
      this.setState({ detail: { url: this.hgDetailURL, width: result.width, height: result.height } });
    });
  };

  /** 捕获页序、配方与原件快照；每次只编码一页，并按累计字节预算退出。 */
  hgPrepare = ([first, last], format, quality) => {
    this.hgResetOutput();
    if (this.hgAction) return;
    const snapshot = this.hgHistory.pages.slice(first - 1, last).map((page) => ({ page, source: this.hgSources.get(page.pageId)?.blob }));
    void this.hgRun("export", async (signal) => {
      if (snapshot.length === 1 && snapshot[0].page.mime === "application/pdf") {
        const source = snapshot[0].source;
        const original = await hgPrepareScanFile(source.slice(0, source.size, "application/pdf"), "scan-original.pdf");
        signal.throwIfAborted();
        this.setState({ prepared: [original] });
        return;
      }
      const rendered = [];
      const files = [];
      let bytes = 0;
      const type = format === "png" ? "image/png" : "image/jpeg";
      for (const [offset, { page, source }] of snapshot.entries()) {
        if (!source) throw new Error("此范围包含缺失原件。");
        if (page.mime === "application/pdf") {
          if (format !== "pdf") throw new Error("含 PDF 原生页的范围须选 PDF 输出。");
          bytes += source.size;
          if (bytes > HG_SCAN_PDF_BYTES) throw new Error("合并范围超出本机 PDF 体积上限。");
          rendered.push({ pdf: source });
          continue;
        }
        const maxEdge = quality === "compact" ? 1800 : Math.max(...hgScanDimensions(page));
        const result = await this.hgEngine.run("render", {
          source, page, type, maxEdge, quality: quality === "compact" ? 0.85 : page.mode === "photo" ? 0.95 : 0.94,
        }, { signal, pageId: page.pageId, revision: page.revision });
        bytes += result.blob.size;
        if (bytes > HG_SCAN_PDF_BYTES) throw new Error("准备的文件超出体积上限。请缩小体积或按页码分段导出。");
        if (format === "pdf") {
          const [w, h] = hgScanDimensions(page);
          rendered.push({ ...result, points: hgPaperPoints(page.paper, w, h, page.customPaper) });
        } else {
          files.push(await hgPrepareScanFile(result.blob, `scan-${String(first + offset).padStart(2, "0")}.${format === "png" ? "png" : "jpg"}`));
        }
      }
      if (format === "pdf") {
        const blob = rendered.some((part) => part.pdf)
          ? await (await import("./hg_scan_pdf.js")).hgMergeScanPDF(rendered, signal) : hgAssemblePDF(rendered);
        files.push(await hgPrepareScanFile(blob, `scan-${first}-${last}.pdf`));
      }
      signal.throwIfAborted();
      this.setState({ prepared: files });
    });
  };

  renderHeader() {
    const { offline, online, storage, busy } = this.state;
    return (
      <header className={styles.header}>
        <div><p className={styles.eyebrow}>MLC 工具</p><h1>扫描工作台</h1>
          <p>拍摄或导入，调整四角和页序，在这台设备上输出图片与 PDF。</p></div>
        <div className={styles.statuses}>
          <span>本机处理</span><span>{online ? "在线" : "当前离线"}</span>
          <span>{offline ? `离线包已就绪 · ${offline.slice(0, 8)}` : "离线包未验证"}</span>
          {storage && <span>{storage}</span>}
          <button type="button" disabled={!!busy || this.state.camera} onClick={() => this.hgPrepareOffline(true)}>准备离线使用</button>
          <a href={ROUTE_PATH.USER_CENTER}>个人中心</a>
        </div>
      </header>
    );
  }

  renderIntake() {
    const { busy, camera, pages, issues, banner, error, historyFlags } = this.state;
    const blocked = !!busy || pages.length >= HG_SCAN_MAX_PAGES;
    return (
      <section className={styles.panel} onDragOver={(event) => event.preventDefault()} onDrop={this.hgDrop} aria-label="导入页面">
        <div className={styles.actions}>
          <button type="button" data-primary disabled={blocked || camera} onClick={() => this.setState({ camera: true })}>相机扫描</button>
          <label className={styles.file}>从相册或文件导入<input type="file" accept={hgInputAccept}
            multiple disabled={blocked} onChange={this.hgChoose} /></label>
          {hgUsesMobileShare() && <label className={styles.file}>系统相机<input type="file" accept="image/*" capture="environment"
            disabled={blocked} onChange={this.hgChoose} /></label>}
          {busy === "import" && <button type="button" onClick={() => this.hgAction?.controller.abort()}>停止本次导入</button>}
          <button type="button" disabled={!historyFlags.undo || busy === "import"} onClick={() => this.hgUndo()}>撤销</button>
          <button type="button" disabled={!historyFlags.redo || busy === "import"} onClick={() => this.hgUndo(true)}>重做</button>
        </div>
        <p className={styles.muted}>也可拖入多张图片或粘贴截图。每个输入上限 40 MiB，图片最大 1300 万像素。PDF 可在本机预览、选页或导出原件。</p>
        {banner && <p role="status">{banner}</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {issues.length > 0 && <div role="alert" className={styles.error}><p>以下文件未导入：</p><ul>
          {issues.map((issue, index) => <li key={index}>{issue}</li>)}
        </ul><button type="button" onClick={() => this.setState({ issues: [] })}>已查看失败项</button></div>}
      </section>
    );
  }

  renderDrafts() {
    const { available, drafts, draftId, saved, busy, temporary, pages } = this.state;
    return (
      <details className={styles.panel} open={drafts.length > 0 && pages.length === 0 ? true : undefined}>
        <summary>本机草稿 <span className={styles.muted}>· {saved}</span></summary>
        <p className={styles.muted}>草稿按此浏览器的当前档案区分，清除网站数据会移除草稿。共享设备用完后可在这里清除。</p>
        <div className={styles.actions}>
          <button type="button" disabled={!!busy} onClick={() => this.hgNewDraft(false)}>新建草稿</button>
          <button type="button" disabled={!!busy} onClick={() => this.hgNewDraft(true)}>不留草稿的临时扫描</button>
          {available && pages.length > 0 && (
            <>
              {!temporary && !this.hgDraft?.conflict && <button type="button" disabled={!!busy} onClick={this.hgQueueSave}>保存本机草稿</button>}
              <button type="button" disabled={!!busy} onClick={this.hgSaveCopy}>另存本机副本</button>
              {!temporary && <button type="button" disabled={!!busy} onClick={() => this.hgClearDrafts(false)}>清除当前草稿</button>}
            </>
          )}
          {drafts.length > 0 && <button type="button" disabled={!!busy} onClick={() => this.hgClearDrafts(true)}>清除当前档案的草稿</button>}
        </div>
        {drafts.length > 0 && <ul className={styles.drafts}>{drafts.map((draft) => (
          <li key={draft.id}><button type="button" disabled={!!busy || draftId === draft.id} onClick={() => this.hgOpenDraft(draft.id)}>
            {new Date(draft.updated).toLocaleString()} · {draft.pages} 项{draft.id === draftId ? "（当前）" : " · 继续"}
          </button></li>
        ))}</ul>}
      </details>
    );
  }

  renderRecipe(page) {
    return (
      <section className={styles.panel} aria-label="扫描设置">
        <h2>本页设置</h2>
        <div className={styles.fields}>
          <label htmlFor="hg-scan-mode">滤镜</label>
          <HGDropdownSelector id="hg-scan-mode" value={page.mode} options={hgModes} onChange={(mode) => this.hgEdit({ mode, strength: HG_SCAN_MODES[mode].strength })} />
          <label htmlFor="hg-scan-strength">强度</label>
          <input id="hg-scan-strength" type="range" min="0" max="1" step="0.05" value={page.strength}
            disabled={page.mode === "original"} onChange={(event) => this.hgEdit({ strength: +event.target.value })} />
          <label htmlFor="hg-scan-paper">纸型</label>
          <HGDropdownSelector id="hg-scan-paper" value={page.paper} options={hgPapers} onChange={(paper) => this.hgEdit({ paper })} />
          {page.paper === "custom" && [0, 1].map((side) => (
            <React.Fragment key={side}>
              <label htmlFor={`hg-scan-paper-${side}`}>{side ? "高度" : "宽度"} (mm)</label>
              <input id={`hg-scan-paper-${side}`} key={`${page.pageId}:${page.customPaper[side]}`} type="number" min="25" max="650" step="0.1" defaultValue={page.customPaper[side]}
                onBlur={(event) => {
                  const value = event.target.valueAsNumber;
                  if (value >= 25 && value <= 650) this.hgEdit({ customPaper: page.customPaper.map((mm, index) => index === side ? value : mm) });
                  else event.target.value = page.customPaper[side];
                }} />
            </React.Fragment>
          ))}
        </div>
        <button type="button" onClick={() => this.hgEdit({ rotation: (page.rotation + 90) % 360 })}>顺时针旋转 90°</button>
        {page.mode === "bw" && <p className={styles.muted}>黑白会丢失颜色和浅笔迹，试卷建议用“试卷”或“原貌”。</p>}
      </section>
    );
  }

  renderEditor(page) {
    const { preview, editor, detail, detailPoint, busy } = this.state;
    if (page.mime === "application/pdf") return <HGScanPDFEditor key={page.pageId} name={page.name}
      source={this.hgSources.get(page.pageId)?.blob} availablePages={HG_SCAN_MAX_PAGES - this.state.pages.length}
      onImport={this.hgImport} onWork={this.hgPDFWork} disabled={!!busy} />;
    return (
      <section className={styles.panel} aria-label="图像编辑">
        <h2>图像编辑 <small>{page.width} × {page.height} px</small></h2>
        <div className={styles.actions}>
          {[["crop", "确认四角"], ["result", "矫正预览"], ["compare", "对比原图"]].map(([mode, label]) => (
            <button key={mode} type="button" aria-pressed={editor === mode} onClick={() => this.setState({ editor: mode })}>{label}</button>
          ))}
        </div>
        {!preview ? <p role="status">{busy ? "图像任务正在处理…" : "正在生成原图和矫正预览…"}</p> : (
          <>
            {editor === "crop" && <HGScanCrop key={page.pageId} imageUrl={preview.original} page={page}
              onCommit={(corners) => this.hgEdit({ corners, manualCrop: true })} />}
            {editor !== "crop" && (
              <div className={styles.compare}>
                {editor === "compare" && <figure><img src={preview.original} alt="源图预览" /><figcaption>原图</figcaption></figure>}
                {preview.revision === page.revision ? (
                  <figure><img src={preview.image} alt="矫正后图像" /><figcaption>矫正预览{preview.colorMarks && " · 可能含彩色笔迹"}</figcaption></figure>
                ) : <p role="status">正在生成当前修订的矫正预览…</p>}
              </div>
            )}
            {editor === "crop" && <p className={styles.muted}>{page.manualCrop ? "已确认四角。" : page.candidate
              ? "已检测到边框，可应用后核对；当前仍保留全图。" : "未确定边框，可手工拖动或保留全图。"}</p>}
          </>
        )}
        <details className={styles.detail}>
          <summary>高清局部核对</summary>
          <div className={styles.actions}>
            {[0, 1].map((side) => <label key={side}>{side ? "上下" : "左右"} <input type="range" min="0" max="1" step="0.05"
              value={detailPoint[side]} onChange={(event) => this.setState({
                detailPoint: detailPoint.map((value, index) => index === side ? +event.target.value : value),
              })} /></label>)}
            <button type="button" disabled={!!busy} onClick={this.hgRenderDetail}>从原图生成局部</button>
          </div>
          {detail && <img src={detail.url} className={styles.detailImage} width={detail.width} height={detail.height} alt="来自源像素的高清矫正局部" />}
        </details>
      </section>
    );
  }

  render() {
    const { pages, active, busy, camera, prepared } = this.state;
    const page = this.hgActivePage();
    return (
      <main className={styles.shell}>
        {this.renderHeader()}
        {this.renderIntake()}
        {camera && <HGScanCapture onCapture={(file, note) => this.hgImport([file], note)} onClose={() => this.setState({ camera: false })} />}
        {this.renderDrafts()}
        {Object.keys(HG_SCAN_CODECS).length > 0 && <HGScanCodecs offline={this.state.offline}
          availablePages={HG_SCAN_MAX_PAGES - pages.length} disabled={!!busy || camera}
          online={this.state.online} onImport={this.hgImport} onWork={this.hgCodecWork} />}
        {HG_SCAN_CLOUD && <HGScanCloud scope={this.props.scope} db={this.hgDB} pages={pages} active={page}
          getSource={this.hgCloudSource} onPrepareCopy={this.hgCloudCopy} onImport={this.hgImport}
          online={this.state.online} disabled={!!busy || camera} />}
        {!camera && page && (
          <div className={styles.workspace}>
            <HGScanPages pages={pages} active={active} thumbnails={this.hgThumbs} onSelect={this.hgSelect}
              onMove={this.hgMove} onDelete={this.hgDelete} onSort={this.hgSort} onCopy={this.hgCopyRecipe} disabled={this.hgEditingLocked()} />
            {this.renderEditor(page)}
            <div className={styles.outputs}>
              {page.mime !== "application/pdf" && this.renderRecipe(page)}
              <HGScanExport pages={pages} prepared={prepared} busy={!!busy} preparing={busy === "export"}
                onPrepare={this.hgPrepare} onReset={this.hgResetOutput} />
            </div>
          </div>
        )}
        {!camera && !page && <section className={`${styles.panel} ${styles.empty}`}><h2>从第一张开始</h2><p>选择相机扫描，或把纸张照片拖到上方。</p></section>}
      </main>
    );
  }
}

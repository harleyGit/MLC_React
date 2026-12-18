import React from "react";
import { ROUTE_PATH } from "../hg_navigation/hg_route_path";
import { hgIMOwner } from "../../modules/storage/hg_im_session.js";
import { HG_SCAN_CLOUD_CV, HG_SCAN_OCR, hgUsesMobileShare } from "../../modules/pages/personal_center/hg_scan/hg_scan_vm.js";
import { HG_SCAN_CV_RECIPE, hgScanRecipe, hgScanUsesPaper } from "../../modules/pages/personal_center/hg_scan/hg_scan_recipes.js";
import { hgFullQuad } from "../../modules/pages/personal_center/hg_scan/hg_scan_geometry.js";
import { HG_SCAN_INPUT_BYTES, hgProbeScanInput } from "../../modules/pages/personal_center/hg_scan/hg_scan_image.js";
import { hgPrepareScanFile, hgShareScanFiles } from "../../modules/pages/personal_center/hg_scan/hg_scan_output.js";
import { hgScanCloudReceipt } from "../../modules/pages/personal_center/hg_scan/hg_scan_drafts.js";
import {
  hgCloudID, hgCreateScanCloud, hgDeleteScanCloud, hgDownloadScanCloud, hgUploadScanCloud, hgWaitScanCloud,
} from "../../modules/pages/personal_center/hg_scan/hg_scan_cloud.js";
import HGScanCompare from "./hg_scan_compare.jsx";
import styles from "./hg_scan.module.css";

const hgCloudResultNames = {
  "image/jpeg": "云端扫描.jpg", "image/png": "云端扫描.png", "application/pdf": "云端扫描.pdf",
};
const hgCloudErrors = {
  geometry_mismatch: "云端归一后的源尺寸不一致，请使用去元数据的裁切副本重试。",
  unsupported_format: "云端未启用该格式。",
  resource_exhausted: "云端资源不足，可减少页数或缩小原件重试。",
  decode_failed: "云端无法解码此文件。",
  page_invalid: "所选源页不存在。",
  ocr_unavailable: "OCR 未完成。可另行生成无 OCR PDF，或保留本机结果。",
  timeout: "云端处理超时。原件仍保留在本机。",
};
const hgCloudPapers = new Set(["source", "A4", "A3", "Letter"]);

/**
 * 独立的云端同意、任务恢复、结果对比及清除入口。pages 由本机工作台持有，
 * getSource 和 onPrepareCopy 提供快照，不从云端修改现有草稿。
 */
export default class HGScanCloud extends React.Component {
  state = {
    expanded: false, // 无主动操作时不发云端请求。
    mode: "enhance", // enhance/pdf/ocr/inspect，分别处理当前图像、普通/搜索 PDF 或外部格式。
    original: false, // 默认发送去元数据裁切副本；用户可明确选择原件。
    professional: false, // 仅新配方纸张模式启用较高精度的两尺度光照估计。
    file: null, // 可选兼容转换输入，仅在内存保存。
    selectedPage: 1, // inspect 列表中选中的可转换源页。
    receipt: null, // 本次同意的任务/输入 UUID，关闭再开可查询或清除。
    status: "", // 向用户显示公开的作业状态和本机回退。
    busy: false, // 同一时刻一个用户主动请求。
    result: null, // 经校验的 File 及 Blob URL，不覆盖本机来源。
    manifest: null, // 云端 inspect 返回的有界源页清单。
    ocrFallback: false, // 本次云端 OCR 明确失败后，可主动用已经上传的原件重建普通 PDF。
    error: "", // 不提示内部对象路径、令牌或数据库错误。
  };
  hgController = null; // 在途上传/查询/下载的取消句柄。
  hgPreviewURL = ""; // 当前云端结果 URL。
  hgLocalURL = ""; // 既有本机同修订成品或裁切副本，独立持有以便比较旧修订。
  hgLocalLabel = ""; // 区分本机已增强成品和未增强上传副本。
  hgPlan = null; // 可在同一会话以原参数及幂等键重试的内存快照。
  hgDeleteAfterJob = false; // 主动取消在途请求后，只接续一次已经确认的删除。
  hgOwner = hgIMOwner(); // 本地缓存隔离；服务端 JWT 和 IAM 才授权。
  hgAlive = false;

  componentDidMount() {
    this.hgAlive = true;
    if (this.props.db) void this.hgRestore();
    window.addEventListener("online", this.hgResumeDelete);
  }

  componentDidUpdate(previous) {
    if (previous.db !== this.props.db && this.props.db && !this.hgController) void this.hgRestore();
  }

  componentWillUnmount() {
    this.hgAlive = false;
    this.hgController?.abort();
    window.removeEventListener("online", this.hgResumeDelete);
    this.hgReleaseURLs();
  }

  hgReleaseURLs() {
    for (const url of [this.hgPreviewURL, this.hgLocalURL]) if (url) URL.revokeObjectURL(url);
    this.hgPreviewURL = "";
    this.hgLocalURL = this.hgLocalLabel = "";
  }

  /** 离线恢复只读取 UUID，不上传或查询。已明确授权的删除可在重联时重试。 */
  async hgRestore() {
    if (!this.hgOwner || !this.props.db) return;
    try {
      const receipt = await hgScanCloudReceipt(this.props.db, this.props.scope);
      if (!this.hgAlive || this.hgController || !receipt || receipt.expires <= Date.now()) return;
      this.setState({ receipt }, this.hgResumeDelete);
    } catch { /* 存储禁用时仍可按内存回执管理本次云端结果。 */ }
  }

  async hgRemember(receipt) {
    if (this.props.db) await hgScanCloudReceipt(this.props.db, this.props.scope, receipt, this.state.receipt?.key);
    if (this.hgAlive) this.setState({ receipt });
  }

  /** 仅选择当前页增强；批量 PDF 按草稿顺序处理图像页。 */
  hgSelectedPages(mode) {
    if (mode === "inspect") return [];
    return mode === "enhance" ? [this.props.active].filter(Boolean) : this.props.pages;
  }

  /** 整个 PDF 作业只有一个算法版本；新旧配方混排时由本人先升级或保留本机结果。 */
  hgCloudRecipe(pages, mode) {
    const modern = HG_SCAN_CLOUD_CV && pages.some((page) => page.pipeline === HG_SCAN_CV_RECIPE);
    const mixed = modern && pages.some((page) => page.pipeline !== HG_SCAN_CV_RECIPE);
    const professional = modern && mode === "enhance" && (pages[0].mode === "original" || hgScanUsesPaper(pages[0].mode));
    const unsupportedPaper = !modern && mode !== "enhance" && pages.some(({ paper }) => !hgCloudPapers.has(paper));
    return { modern, mixed, professional, unsupportedPaper };
  }

  async hgRunCloud(task) {
    if (!this.hgOwner || this.hgOwner !== hgIMOwner() || this.hgController) return;
    const controller = new AbortController();
    this.hgController = controller;
    this.setState({ busy: true, error: "" });
    try {
      await task(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted && this.hgAlive) {
        this.setState({ error: error.status === 401 ? "登录已失效，请在个人中心登录后恢复任务；本机扫描仍可继续。"
          : error.status === 403 ? "当前账号没有相应的扫描云端权限。"
            : error.message || "云端未确认结果，可重新查询或清除本批文件。" });
      }
    } finally {
      this.hgController = null;
      if (this.hgAlive) this.setState({ busy: false });
      if (this.hgDeleteAfterJob) {
        this.hgDeleteAfterJob = false;
        this.hgResumeDelete();
      }
    }
  }

  /** 此方法仅从明确同意上传的按钮调用，或在该按钮后重放相同参数。 */
  hgStart = () => {
    const { receipt, mode, original, file, professional } = this.state;
    if (receipt || !navigator.onLine || this.props.disabled) return;
    const pages = this.hgSelectedPages(mode);
    if (mode !== "inspect" && (!pages.length || pages.some((page) => page.mime === "application/pdf"))) return;
    if (mode === "inspect" && !file) return;
    const recipe = this.hgCloudRecipe(pages, mode);
    if (recipe.mixed || recipe.unsupportedPaper) return;
    const local = mode === "enhance" ? this.props.getPreview?.(pages[0]) : null;
    void this.hgRunCloud(async (signal) => {
      this.hgReleaseURLs();
      const payloads = [];
      const parameters = [];
      for (const page of mode === "inspect" ? [] : pages) {
        signal.throwIfAborted();
        const source = this.props.getSource(page.pageId);
        if (!source) throw new Error("原件已被删除，请重新确认。");
        const baked = original ? null : await this.props.onPrepareCopy(page, source, signal);
        const id = crypto.randomUUID();
        payloads.push({ id, blob: baked?.blob || source });
        const toDocument = page.mode === "original" && mode === "enhance";
        const rendering = toDocument ? { ...page, mode: "document", strength: 0.8, sharpen: undefined } : page;
        const effective = recipe.modern ? hgScanRecipe(rendering) : rendering;
        parameters.push({
          inputId: id, sourcePage: 1, revision: page.revision, orientedWidth: baked?.width ?? page.width,
          orientedHeight: baked?.height ?? page.height, corners: baked ? hgFullQuad() : page.corners,
          rotation: baked ? 0 : page.rotation, mode: effective.mode, strength: effective.strength,
          paper: mode === "enhance" ? "source" : page.paper,
          ...(recipe.modern ? {
            enhancement: { sharpen: effective.sharpen, brightness: effective.brightness, contrast: effective.contrast,
              profile: professional && recipe.professional ? "professional" : "standard" },
            ...(mode !== "enhance" && page.paper === "custom" ? { paperMm: page.customPaper } : {}),
          } : {}),
        });
        if (mode === "enhance" && (local || baked?.blob)) {
          this.hgLocalURL = URL.createObjectURL(local || baked.blob);
          this.hgLocalLabel = local ? "本机同修订结果" : "本机矫正原貌";
        }
      }
      if (mode === "inspect") {
        const info = await hgProbeScanInput(file);
        if (!info.supportsRemote || !info.mime) throw new Error(info.reason || "此格式不支持云端转换。");
        payloads.push({ id: crypto.randomUUID(), blob: file });
      }
      if (payloads.some(({ blob }) => blob.size > HG_SCAN_INPUT_BYTES)) throw new Error("云端单输入上限为 40 MiB，请先缩小或分批。");
      if (payloads.reduce((size, source) => size + source.blob.size, 0) > 150 * 1024 * 1024) throw new Error("本批原件超出 150 MiB，请分批提交。");
      const next = { key: crypto.randomUUID(), inputIds: payloads.map(({ id }) => id), jobId: "",
        expires: Date.now() + 25 * 60 * 60_000, cleanup: false, allPages: mode === "pdf" || mode === "ocr",
        pages: pages.map(({ pageId, revision }) => ({ pageId, revision })) };
      const spec = mode === "inspect" ? { operation: "inspect", pipeline: "scan-v1", inputId: next.inputIds[0] } :
        { operation: "render", pipeline: recipe.modern ? HG_SCAN_CV_RECIPE : "scan-v1", pages: parameters,
          output: { format: mode === "enhance" ? "png" : "pdf", ppi: 300, ocr: mode === "ocr" } };
      signal.throwIfAborted();
      this.hgPlan = { payloads, spec, receipt: next };
      await this.hgRemember(next);
      await this.hgSubmit(this.hgPlan, signal);
    });
  };

  async hgSubmit(plan, signal) {
    for (const { id, blob } of plan.payloads) {
      signal.throwIfAborted();
      this.setState({ status: "正在上传本人确认的文件…" });
      await hgUploadScanCloud(this.hgOwner, id, blob, signal);
    }
    const job = await hgCreateScanCloud(this.hgOwner, plan.receipt.key, plan.spec, signal);
    signal.throwIfAborted();
    const receipt = { ...plan.receipt, jobId: hgCloudID(job.jobId), expires: Date.parse(job.expiresAt) || plan.receipt.expires };
    await this.hgRemember(receipt);
    await this.hgWatch(receipt, signal);
  }

  /** 只恢复已提交任务；如果没有服务器 ID，仅在原内存快照存在时可用同一组 UUID 重放。 */
  hgResume = () => {
    const { receipt } = this.state;
    if (!receipt || receipt.cleanup || !navigator.onLine) return;
    if (receipt.jobId) {
      void this.hgRunCloud((signal) => this.hgWatch(receipt, signal));
    } else if (this.hgPlan?.receipt.key === receipt.key) {
      void this.hgRunCloud((signal) => this.hgSubmit(this.hgPlan, signal));
    }
  };

  async hgWatch(receipt, signal) {
    const job = await hgWaitScanCloud(this.hgOwner, receipt.jobId, signal, (next) => {
      this.setState({ status: `云端作业 ${next.state === "queued" ? "排队中" : `进度 ${next.progress}%`}` });
    });
    if (job.state !== "succeeded") {
      if (job.errorKey) {
        if (job.errorKey === "ocr_unavailable" && this.hgPlan?.receipt.key === receipt.key && this.hgPlan.spec.output?.ocr) {
          this.setState({ ocrFallback: true });
        }
        const message = hgCloudErrors[job.errorKey] || "云端作业未完成。本机草稿仍可导出。";
        throw new Error(job.failedPage ? `所选第 ${job.failedPage} 页：${message}` : message);
      }
      this.setState({ status: "该云端作业已撤销或关闭。" });
      return;
    }
    const blob = await hgDownloadScanCloud(this.hgOwner, job, signal);
    signal.throwIfAborted();
    if (job.operation === "inspect") {
      const manifest = JSON.parse(await blob.text());
      if (!Array.isArray(manifest.pages) || !manifest.pages.length || manifest.pages.length > 1000 ||
        !manifest.pages.every((page, index) => page.sourcePage === index + 1 && typeof page.decodable === "boolean")) {
        throw new Error("云端返回的页清单不符合扫描协议。");
      }
      this.setState({ manifest: manifest.pages, selectedPage: 1, status: `已检查 ${manifest.pages.length} 页，选择后再转换。` });
      return;
    }
    const name = hgCloudResultNames[blob.type];
    if (!name) throw new Error("云端结果类型不在扫描协议中。");
    const file = await hgPrepareScanFile(blob, name);
    signal.throwIfAborted();
    if (this.hgPreviewURL) URL.revokeObjectURL(this.hgPreviewURL);
    this.hgPreviewURL = URL.createObjectURL(file);
    this.setState({ manifest: null, ocrFallback: false, result: { file, url: this.hgPreviewURL },
      status: "结果已校验，可对比后保存或作为新页导入。" });
  }

  /** 本人点击后复用原输入和参数，只关闭 OCR；不重传原件，不改变本地草稿。 */
  hgSubmitWithoutOCR = () => {
    const { receipt, ocrFallback } = this.state;
    const plan = this.hgPlan;
    if (!ocrFallback || !receipt || receipt.cleanup || plan?.receipt.key !== receipt.key || !navigator.onLine) return;
    void this.hgRunCloud(async (signal) => {
      const job = await hgCreateScanCloud(this.hgOwner, `${receipt.key}.no-ocr`,
        { ...plan.spec, output: { ...plan.spec.output, ocr: false } }, signal);
      signal.throwIfAborted();
      const next = { ...receipt, jobId: hgCloudID(job.jobId) };
      await this.hgRemember(next);
      this.setState({ ocrFallback: false });
      await this.hgWatch(next, signal);
    });
  };

  /** 用户明确选择源页才创建兼容转换任务，未选择其他页不会自动转换或导入。 */
  hgConvert = () => {
    const { receipt, selectedPage, manifest } = this.state;
    if (!receipt || !manifest?.[selectedPage - 1]?.decodable || !navigator.onLine) return;
    void this.hgRunCloud(async (signal) => {
      const job = await hgCreateScanCloud(this.hgOwner, `${receipt.key}.p${selectedPage}`,
        { operation: "convert", pipeline: "scan-v1", inputId: receipt.inputIds[0], sourcePage: selectedPage }, signal);
      signal.throwIfAborted();
      const next = { ...receipt, jobId: hgCloudID(job.jobId) };
      // 输入撤销会作废此输入的所有早期 inspect/convert 任务。
      await this.hgRemember(next);
      await this.hgWatch(next, signal);
    });
  };

  /** 用户选择清除后先记本地回执，即便当前断网也不丢掉待清理对象。 */
  hgDelete = () => {
    if (!this.state.receipt || !window.confirm("撤销本批扫描云端副本与结果？本机草稿会保留。")) return;
    this.hgController?.abort();
    const receipt = { ...this.state.receipt, cleanup: true };
    this.hgReleaseURLs();
    this.setState({ receipt, result: null, manifest: null, ocrFallback: false, status: "等待清除云端副本。" }, () => {
      void this.hgRemember(receipt).then(() => {
        if (this.hgController) this.hgDeleteAfterJob = true;
        else this.hgResumeDelete();
      }).catch((error) => this.setState({ error: error.message }));
    });
  };

  hgResumeDelete = () => {
    const { receipt } = this.state;
    if (!receipt?.cleanup || !navigator.onLine || this.hgController) return;
    void this.hgRunCloud(async (signal) => {
      await hgDeleteScanCloud(this.hgOwner, receipt, signal);
      await this.hgRemember(null);
      this.hgPlan = null;
      this.setState({ status: "云端访问已撤销，服务端将按清理队列回收文件。" });
    });
  };

  renderConsent() {
    const { mode, original, file, busy, professional } = this.state;
    const pages = this.hgSelectedPages(mode);
    const hasPDF = pages.some((page) => page.mime === "application/pdf");
    const recipe = this.hgCloudRecipe(pages, mode);
    const estimate = mode === "inspect" ? file?.size : pages.reduce((total, page) => total + (this.props.getSource(page.pageId)?.size || 0), 0);
    const invalid = mode === "inspect" ? !file : !pages.length || hasPDF || recipe.unsupportedPaper || recipe.mixed;
    return (
      <>
        <div className={styles.actions}>
          <button type="button" aria-pressed={mode === "enhance"} onClick={() => this.setState({ mode: "enhance" })}>当前页云端增强</button>
          <button type="button" aria-pressed={mode === "pdf"} onClick={() => this.setState({ mode: "pdf" })}>全部图像生成普通 PDF</button>
          {HG_SCAN_OCR && <button type="button" aria-pressed={mode === "ocr"} onClick={() => this.setState({ mode: "ocr" })}>全部图像生成可搜索 PDF</button>}
          <button type="button" aria-pressed={mode === "inspect"} onClick={() => this.setState({ mode: "inspect" })}>兼容格式转换</button>
        </div>
        {mode === "inspect" ? (
          <label className={styles.file}>选择待转换文件
            <input type="file" aria-label="待转换文件" accept=".heic,.heif,.avif,.tif,.tiff,.pdf,.png,.jpeg,.jpg,.webp"
              onChange={(event) => this.setState({ file: event.target.files[0] || null })} />
          </label>
        ) : <label><input type="checkbox" checked={original} onChange={(event) => this.setState({ original: event.target.checked })} />
          上传原件（可能包含裁切外内容、定位和相机元数据）</label>}
        {recipe.professional && <p><label><input type="checkbox" checked={professional}
          onChange={(event) => this.setState({ professional: event.target.checked })} />
          专业光照估计（针对复杂阴影，生成可选候选，建议与本机放大核对）</label></p>}
        <p>将上传{mode === "inspect" ? "选中的整份原文件" : original ? ` ${pages.length} 张原件` : ` ${pages.length} 张去元数据的裁切副本`}。
          {estimate > 0 && `所选原件约 ${Math.ceil(estimate / 1024)} KiB。`}
          仅用于本次任务，云端最多保留 24 小时，可在此主动清除。本机原件不会替换。</p>
        {mode === "ocr" && <p>识别使用简体中文和英文。文字用于搜索与复制，可能包含误识别，不会改写可见文字。</p>}
        {hasPDF && <p>PDF 原件可在本机选页转图，再将所选图片加入仅含图像的草稿；兼容转换会上传整份文件。</p>}
        {recipe.unsupportedPaper && <p>旧版云端 PDF 支持 A4、A3、Letter 和原比例；其他纸型可在本机导出。</p>}
        {recipe.mixed && <p>所选含新旧两种配方，请先升级旧配方页，或在本机导出。</p>}
        {!recipe.modern && mode !== "inspect" && pages.some((page) => page.pipeline === HG_SCAN_CV_RECIPE) &&
          <p>当前云端仅开放旧版配方；亮度、对比度与清晰度的新版调整只用于本机。</p>}
        {!this.props.online && <p>云端处理需要联网；仍可继续本机扫描和导出。</p>}
        <button type="button" data-primary disabled={busy || invalid || this.props.disabled || !this.props.online}
          onClick={this.hgStart}>确认上传并开始</button>
        {busy && <button type="button" onClick={() => this.hgController?.abort()}>暂停本次准备</button>}
      </>
    );
  }

  renderCloudResult() {
    const { result, receipt } = this.state;
    if (!result) return null;
    const image = result.file.type.startsWith("image/");
    const current = this.props.pages;
    const prior = receipt?.pages ?? [];
    const same = (page, { pageId, revision }) => page?.pageId === pageId && page?.revision === revision;
    const older = receipt?.allPages ? prior.length !== current.length || prior.some((page, index) => !same(current[index], page)) :
      prior.some((page) => !current.some((candidate) => same(candidate, page)));
    return (
      <>
        {older && <p role="status">此候选来自较早的扫描修订，当前草稿没有替换。</p>}
        {image ? <HGScanCompare key={result.url} after={result.url} afterLabel="云端候选扫描件"
          before={this.hgLocalURL || null} beforeLabel={this.hgLocalLabel} />
          : <a href={result.url} target="_blank" rel="noreferrer">打开云端 PDF</a>}
        <div className={styles.actions}>
          {image && <button type="button" disabled={this.props.disabled} onClick={() => {
            if (!older || window.confirm("将较早修订的云端候选作为新页导入？")) this.props.onImport([result.file]);
          }}>作为新页导入</button>}
          <button type="button" onClick={() => this.setState({ expanded: false })}>保留本机结果</button>
          {hgUsesMobileShare() ? <button type="button" onClick={() => {
            void hgShareScanFiles([result.file]).then((state) => this.hgAlive && this.setState({ status: state === "handed"
              ? "已交给系统处理。" : "未完成分享，文件仍可从本地预览。" }));
          }}>交给系统分享</button> : <a className={styles.button} href={result.url} download={result.file.name}>下载云端结果</a>}
        </div>
      </>
    );
  }

  render() {
    const { expanded, receipt, busy, manifest, selectedPage, status, error, ocrFallback } = this.state;
    return (
      <section className={styles.panel} aria-label="可选云端扫描">
        <button type="button" aria-expanded={expanded} onClick={() => this.setState({ expanded: !expanded })}>
          {expanded ? "折叠云端处理" : "可选：云端增强、OCR 或格式转换"}
        </button>
        {expanded && (!this.hgOwner ? <p>云端处理需要登录。<a href={ROUTE_PATH.LOGIN} target="_blank" rel="noreferrer">打开登录页</a></p> : (
          <>
            {!receipt ? this.renderConsent() : (
              <div className={styles.actions}>
                {busy && !receipt.cleanup && <button type="button" onClick={() => this.hgController?.abort()}>暂停上传或查询</button>}
                {!receipt.cleanup && <button type="button" disabled={busy || !this.props.online || (!receipt.jobId && !this.hgPlan)}
                  onClick={this.hgResume}>继续查询或重试本次提交</button>}
                {ocrFallback && <button type="button" disabled={busy || !this.props.online} onClick={this.hgSubmitWithoutOCR}>
                  用已上传副本生成无 OCR PDF
                </button>}
                {receipt.cleanup ? <button type="button" disabled={busy || !this.props.online} onClick={this.hgResumeDelete}>重试清除云端副本</button>
                  : <button type="button" onClick={this.hgDelete}>清除云端副本</button>}
              </div>
            )}
            {manifest && !receipt?.cleanup && (
              <div className={styles.actions}>
                <label>转换源页 <input type="number" min="1" max={manifest.length} value={selectedPage}
                  onChange={(event) => this.setState({ selectedPage: Number(event.target.value) })} /></label>
                <button type="button" disabled={busy || !this.props.online || !manifest[selectedPage - 1]?.decodable}
                  onClick={this.hgConvert}>转换所选一页</button>
              </div>
            )}
            {this.renderCloudResult()}
            {status && <p role="status">{status}</p>}
            {error && <p role="alert" className={styles.error}>{error}</p>}
          </>
        ))}
      </section>
    );
  }
}

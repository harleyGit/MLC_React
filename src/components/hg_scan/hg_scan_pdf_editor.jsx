import React from "react";
import { hgWithAbortSignals } from "../../utils/hg_abort_signals.js";
import styles from "./hg_scan.module.css";

/**
 * 本机 PDF 页选取。source 是不可变 Blob；onImport 接收新派生文件，原件仍保留在草稿。
 * 不把口令写入 React 状态，也不把源 PDF 交给云端。
 */
export default class HGScanPDFEditor extends React.Component {
  state = {
    total: 0, // PDF 页数，0 表示尚未打开。
    page: 1, // 当前预览页，1 起计。
    start: "1", // 选择范围的首项，保留输入过程中的空值。
    end: "1", // 选择范围的末项。
    preview: "", // 当前预览 Blob URL，只在编辑器存活。
    readOnly: false, // 签名、附件、表单或权限限制要求保留原件。
    copyAllowed: false, // 普通未加密 PDF 允许尝试保留文字复制。
    askingPassword: false, // 口令仅在本人提交时传给本机解析器。
    pending: false, // 预览、复制与栅格化同一时刻只做一项。
    error: "", // 在本页展示的可恢复错误。
  };
  hgPasswordInput = React.createRef(); // 浏览器自动填充关闭，不随页选操作保存。
  hgPassword = ""; // 暂存当前文件的已输入口令，离开该页时清除。
  hgJob = null; // 页面当前 PDF 任务，卸载时中止。
  hgURL = ""; // 当前预览的对象地址。

  componentWillUnmount() {
    this.hgJob?.abort();
    this.hgPassword = "";
    if (this.hgURL) URL.revokeObjectURL(this.hgURL);
  }

  /** PDF.js 与 pdf-lib 均从独立离线资源按需加载。 */
  async hgRun(task) {
    if (this.hgJob || this.props.disabled) return;
    const controller = new AbortController();
    this.hgJob = controller;
    this.setState({ pending: true, error: "" });
    try {
      return await this.props.onWork((workspace) => hgWithAbortSignals([controller.signal, workspace], async (signal) => {
        try {
          const helpers = await import("../../modules/pages/personal_center/hg_scan/hg_scan_pdf.js");
          signal.throwIfAborted();
          return await task(helpers, { signal, password: this.hgPassword });
        } catch (error) {
          if (!signal.aborted) {
            if (error.name === "ScanPDFPassword") this.hgPassword = "";
            this.setState({ error: error.message || "本机 PDF 处理失败。", askingPassword: error.name === "ScanPDFPassword" });
          }
        }
      }));
    } finally {
      this.hgJob = null;
      if (!controller.signal.aborted) this.setState({ pending: false });
    }
  }

  hgPreview = (page) => this.hgRun(async ({ hgPreviewScanPDF }, options) => {
    const result = await hgPreviewScanPDF(this.props.source, page, options);
    options.signal.throwIfAborted();
    if (this.hgURL) URL.revokeObjectURL(this.hgURL);
    this.hgURL = URL.createObjectURL(result.preview);
    this.setState({ total: result.pages, readOnly: result.readOnly, copyAllowed: result.copyAllowed,
      page, preview: this.hgURL, askingPassword: false });
  });

  /** 从不将 PDF 密码交给云端或浏览器草稿存储。 */
  hgUnlock = (event) => {
    event.preventDefault();
    const input = this.hgPasswordInput.current;
    if (!input?.value || this.state.pending || this.props.disabled) return;
    this.hgPassword = input.value;
    input.value = "";
    void this.hgPreview(this.state.page);
  };

  hgRange() {
    const first = Number(this.state.start);
    const last = Number(this.state.end);
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first ||
        last > this.state.total || last - first >= Math.min(30, this.props.availablePages)) return null;
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
  }

  /** 选页生成新 PDF 或新图像；两个入口都要求再次验证文档和范围。 */
  hgApply = async (raster) => {
    const pages = this.hgRange();
    if (!pages || this.state.readOnly || (!raster && !this.state.copyAllowed)) return;
    const derived = await this.hgRun(async ({ hgCopyScanPDF, hgRasterScanPDF }, options) => {
      const files = raster ? await hgRasterScanPDF(this.props.source, pages, options) :
        [new File([await hgCopyScanPDF(this.props.source, pages, options.signal)], `PDF-选页-${pages[0]}-${pages.at(-1)}.pdf`,
          { type: "application/pdf" })];
      options.signal.throwIfAborted();
      return files;
    });
    if (derived) this.props.onImport(derived);
  };

  renderControls() {
    const { total, page, pending, preview, readOnly, copyAllowed, start, end } = this.state;
    const locked = pending || this.props.disabled;
    return (
      <>
        <div className={styles.actions}>
          <button type="button" disabled={locked || page <= 1} onClick={() => this.hgPreview(page - 1)}>上一页</button>
          <span>第 {page} / {total} 页</span>
          <button type="button" disabled={locked || page >= total} onClick={() => this.hgPreview(page + 1)}>下一页</button>
        </div>
        <img className={styles.exportImage} src={preview} alt={`PDF 第 ${page} 页预览`} />
        {readOnly ? <p>此文件包含受保护内容，保留原件。</p> : (
          <>
            <p className={styles.muted}>复制选页保留原生文字；转为扫描图后可裁切和增强，但新图片不保留文字层。两种操作都保留原 PDF。</p>
            <div className={styles.fields}>
              <label htmlFor="hg-pdf-first">起始页</label>
              <input id="hg-pdf-first" type="number" min="1" max={total} value={start} onChange={(event) => this.setState({ start: event.target.value })} />
              <label htmlFor="hg-pdf-last">结束页</label>
              <input id="hg-pdf-last" type="number" min="1" max={total} value={end} onChange={(event) => this.setState({ end: event.target.value })} />
            </div>
            <div className={styles.actions}>
              <button type="button" disabled={locked || !this.hgRange() || !copyAllowed} onClick={() => this.hgApply(false)}>保留文字复制选页</button>
              <button type="button" disabled={locked || !this.hgRange()} onClick={() => this.hgApply(true)}>选页转为可编辑扫描图</button>
            </div>
          </>
        )}
      </>
    );
  }

  render() {
    const { askingPassword, pending, total, error } = this.state;
    return (
      <section className={styles.panel} aria-label="PDF 选页">
        <h2>PDF 原件</h2><p>{this.props.name}</p>
        {!total && !askingPassword && <button type="button" disabled={pending || this.props.disabled} onClick={() => this.hgPreview(1)}>打开本机 PDF 预览</button>}
        {askingPassword && (
          <form onSubmit={this.hgUnlock} className={styles.actions}>
            <label htmlFor="hg-pdf-password">PDF 口令</label>
            <input id="hg-pdf-password" type="password" autoComplete="off" ref={this.hgPasswordInput} maxLength={128} />
            <button type="submit" disabled={pending || this.props.disabled}>在本机解锁</button>
          </form>
        )}
        {total > 0 && this.renderControls()}
        {pending && <p role="status">正在本机处理 PDF…</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </section>
    );
  }
}

import React from "react";
import HGDropdownSelector from "../hg_dropdown_selector/hg_dropdown_selector";
import { hgShareScanFiles, HG_SCAN_PDF_BYTES } from "../../modules/pages/personal_center/hg_scan/hg_scan_output.js";
import { hgPaperPoints, hgScanDimensions } from "../../modules/pages/personal_center/hg_scan/hg_scan_geometry.js";
import { hgUsesMobileShare } from "../../modules/pages/personal_center/hg_scan/hg_scan_vm.js";
import styles from "./hg_scan.module.css";

const hgFormats = [{ value: "pdf", label: "多页 PDF" }, { value: "jpeg", label: "JPEG 图片" }, { value: "png", label: "PNG 图片" }];
const hgPPIs = [150, 200, 300, 600].map((ppi) => ({ value: String(ppi), label: `${ppi} PPI` }));
const hgQualities = [{ value: "original", label: "原始像素（不放大）" }, { value: "compact", label: "缩小体积（最长边至多 1800 px）" }];
const hgShareMessages = {
  handed: "已交给系统处理；保存图片后请在照片中核对。",
  cancel: "分享已取消或没有可用目标，准备好的文件仍可重试。",
  gesture: "系统未允许分享。请在顶层 Safari 或 Chrome 页面重新点按。",
  preview: "浏览器不支持直接分享此文件。可打开本地预览，用系统菜单分享；图片也可长按保存。",
  single: "系统不接受这批文件，请用上一张/下一张逐张保存。",
};

/** 导出选择范围语义：空为全部，单个正整数或一个连续范围。 */
function hgExportRange(value, count) {
  if (!value.trim()) return [1, count];
  const match = value.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
  if (!match) return null;
  const first = Number(match[1]);
  const last = Number(match[2] || match[1]);
  return first >= 1 && last >= first && last <= count ? [first, last] : null;
}

/**
 * 导出面板拥有准备按钮、文件 Blob URL 与系统分享。props.pages 是当前顺序；
 * onPrepare 产生 File 后才允许在独立点击中启动系统分享。
 */
export default class HGScanExport extends React.Component {
  state = {
    format: "pdf", // pdf/jpeg/png；桌面也支持 zip。
    quality: "original", // 图像上限策略，不会静默降低。
    range: "", // 空表示全部，否则用 1 起始的页号/连续范围。
    ppi: "300", // PDF 固定纸型的目标密度；从不放大源图。
    index: 0, // 已准备组内的当前分享/下载文件。
    previews: [], // 和 prepared 字节一致的一组页面级 Blob URL。
    showing: false, // 用户主动打开当前图片的长按预览。
    message: "", // Web Share 的公开结果与降级提示。
  };
  hgMobile = hgUsesMobileShare(); // 页面生命周期固定手机/桌面导出交互。
  hgURLs = []; // 仅持有当前 File 的 URL；更换成品或离开时释放。
  hgMounted = false; // 分享面板回调可能晚于 React 卸载。
  hgShareToken = 0; // 只显示当前 File 或该批次的分享结果。

  componentDidMount() {
    this.hgMounted = true;
    this.hgUpdateFiles();
  }

  componentDidUpdate(previous) {
    if (previous.prepared !== this.props.prepared) this.hgUpdateFiles();
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgURLs.forEach((url) => URL.revokeObjectURL(url));
  }

  /** 根据最近一次准备结果生成 URL，旧系统面板可独立持有已经交给系统的 File。 */
  hgUpdateFiles() {
    this.hgShareToken++;
    this.hgURLs.forEach((url) => URL.revokeObjectURL(url));
    this.hgURLs = (this.props.prepared || []).map((file) => URL.createObjectURL(file));
    this.setState({ index: 0, previews: this.hgURLs, showing: false, message: "" });
  }

  /** 参数改变立即取消旧的待分享字节，生成顺序和文件名由页面快照决定。 */
  hgSet = (change) => {
    this.props.onReset();
    this.setState(change);
  };

  /** 在点击当前调用栈内执行 Web Share；同一个 PDF 作为真实附件交给系统。 */
  hgShare = (batch) => {
    const { prepared } = this.props;
    const files = batch ? prepared : [prepared?.[this.state.index]];
    if (!files?.length || !files.every(Boolean)) return;
    const token = ++this.hgShareToken;
    void hgShareScanFiles(files).then((result) => {
      if (this.hgMounted && token === this.hgShareToken) {
        this.setState({ message: hgShareMessages[result], showing: result === "preview" });
      }
    });
  };

  /** 选择范围和格式，主动展示 PDF 原样直出与透明合成边界。 */
  renderOptions(range, selected, pdfSource) {
    const { format, quality, ppi } = this.state;
    const hasPDF = selected.some((page) => page.mime === "application/pdf");
    const pdf = hasPDF || format === "pdf";
    const canPrepare = !!range && !this.props.busy;
    const paper = selected.find((page) => page.mime !== "application/pdf");
    const size = paper && hgPaperPoints(paper.paper, ...hgScanDimensions(paper), paper.customPaper)
      .map((point) => (point * 25.4 / 72).toFixed(1)).join(" × ");
    return (
      <>
        <div className={styles.fields}>
          <label htmlFor="hg-scan-range">页码范围</label>
          <input id="hg-scan-range" value={this.state.range} placeholder={`全部（1–${this.props.pages.length}）`}
            onChange={(event) => this.hgSet({ range: event.target.value })} maxLength={12} aria-invalid={!range} />
          {!hasPDF && (
            <>
              <label htmlFor="hg-scan-format">输出</label>
              <HGDropdownSelector id="hg-scan-format" options={this.hgMobile ? hgFormats : [...hgFormats, { value: "zip", label: "JPEG 批量 ZIP" }]}
                value={format} onChange={(value) => this.hgSet({ format: value })} />
              <label htmlFor="hg-scan-quality">体积</label>
              <HGDropdownSelector id="hg-scan-quality" options={hgQualities} value={quality} onChange={(value) => this.hgSet({ quality: value })} />
            </>
          )}
          {pdf && !pdfSource && selected.some((page) => page.mime !== "application/pdf" && page.paper !== "source") && <>
            <label htmlFor="hg-scan-ppi">目标密度</label>
            <HGDropdownSelector id="hg-scan-ppi" options={hgPPIs} value={ppi} onChange={(value) => this.hgSet({ ppi: value })} />
          </>}
        </div>
        {!range && <p role="alert">请输入有效页码或连续范围，例如 1-5。</p>}
        {hasPDF && !pdfSource && <p>按工作台顺序合并为 PDF。普通 PDF 保留原生页与文字，签名、密码、表单或复杂结构须单独导出原件。</p>}
        {pdfSource ? <p>直接交付字节未改动的 PDF 原件，可能仍包含原有元数据、签名、附件或表单。</p> : (
          <>
            {pdf && paper && <p>范围内首张纸型：{size} mm{paper.paper === "source" ? "（按 200 ppi 估算）" : "，等比留白，不放大"}。
              单卷最多 {HG_SCAN_PDF_BYTES / (1024 * 1024)} MiB，超限可分段选择页码导出。</p>}
            {format !== "png" && <p className={styles.muted}>透明区域用白底合成；从原件重新绘制，图片定位等原件元数据不会写入。</p>}
            {format === "png" && <p className={styles.muted}>原貌或照片模式可保留透明背景，纸张滤镜会合成白底。</p>}
          </>
        )}
        <button type="button" disabled={!canPrepare} data-primary onClick={() => this.props.onPrepare(range, hasPDF ? "pdf" : format, quality, Number(ppi))}>
          {this.props.preparing ? "正在准备文件…" : pdfSource ? "准备 PDF 原件" : "准备导出文件"}
        </button>
      </>
    );
  }

  /** 移动端只提供系统分享和预览；桌面可下载选中的单张或 PDF。 */
  renderPrepared() {
    const { index, previews, showing, message } = this.state;
    const { prepared } = this.props;
    const file = prepared?.[index];
    const url = previews[index];
    if (!file || !url) return null;
    const pdf = file.type === "application/pdf";
    const image = file.type.startsWith("image/");
    return (
      <div className={styles.prepared}>
        <p role="status">{file.name} · {Math.max(1, Math.round(file.size / 1024))} KiB{prepared.length > 1 && ` · ${index + 1}/${prepared.length}`}</p>
        <div className={styles.actions}>
          {prepared.length > 1 && (
            <>
              <button type="button" disabled={!index} onClick={() => this.setState({ index: index - 1 })}>上一张</button>
              <button type="button" disabled={index === prepared.length - 1} onClick={() => this.setState({ index: index + 1 })}>下一张</button>
            </>
          )}
          {this.hgMobile ? (
            <>
              <button type="button" data-primary onClick={() => this.hgShare(false)}>{pdf ? "分享 PDF" : "保存图片到照片"}</button>
              {!pdf && prepared.length > 1 && prepared.length <= 5 && <button type="button" onClick={() => this.hgShare(true)}>批量交给系统</button>}
            </>
          ) : <a className={styles.button} href={url} download={file.name}>下载{pdf ? " PDF" : image ? "图片" : " ZIP"}</a>}
          {pdf ? <a href={url} target="_blank" rel="noopener noreferrer">在浏览器预览 PDF</a>
            : image && <button type="button" onClick={() => this.setState({ showing: !showing })}>{showing ? "关闭图片预览" : "查看可长按的图片"}</button>}
        </div>
        {this.hgMobile && pdf && <p className={styles.muted}>可在系统分享面板选择“信息”；收件人和发送由你确认。</p>}
        {message && <p role="status">{message}</p>}
        {image && showing && <img className={styles.exportImage} src={url} alt="已准备图片，可以长按保存" />}
      </div>
    );
  }

  render() {
    const { pages } = this.props;
    const range = hgExportRange(this.state.range, pages.length);
    const selected = range ? pages.slice(range[0] - 1, range[1]) : [];
    const pdfSource = selected.length === 1 && selected[0].mime === "application/pdf";
    return (
      <section className={styles.panel} aria-label="导出扫描件">
        <h2>导出</h2>
        {this.renderOptions(range, selected, pdfSource)}
        {this.renderPrepared()}
      </section>
    );
  }
}

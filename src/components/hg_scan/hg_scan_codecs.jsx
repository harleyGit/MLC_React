import React from "react";
import { hgWithAbortSignals } from "../../utils/hg_abort_signals.js";
import { HG_SCAN_CODECS, hgRunScanCodec } from "../../modules/pages/personal_center/hg_scan/hg_scan_codecs.js";
import { hgScanCodecPack } from "../../modules/pages/personal_center/hg_scan/hg_scan_offline.js";
import { HG_SCAN_DRAFT_BYTES } from "../../modules/pages/personal_center/hg_scan/hg_scan_vm.js";
import styles from "./hg_scan.module.css";

/** 本机格式扩展的安装、预检与选页。只导入所选源页的 PNG，磁盘原文件不变。 */
export default class HGScanCodecs extends React.Component {
  state = {
    packs: {}, // 各格式的已缓存状态和发布包字节数。
    selection: null, // 用户选定的源文件和页清单，只在本标签内存持有。
    first: 1, // 转换首项，按源文件页码从 1 起算。
    last: 1, // 转换末项，不默认选择全部页。
    busy: false, // 当前独占的安装、枚举或转换。
    error: "", // 可恢复的格式或资源提示。
  };
  hgTask = null; // 当前扩展动作；关闭工作台时停止处理。
  hgRead = null; // 标记当前标签查询到的包状态，避免更早的查询覆盖新结果。

  componentDidMount() {
    void this.hgReadPacks();
  }

  componentDidUpdate(previous) {
    if (previous.offline !== this.props.offline && this.props.offline) void this.hgReadPacks();
  }

  componentWillUnmount() {
    this.hgTask?.abort();
    this.hgRead?.abort();
  }

  /** 更新本机包信息，不触发任何下载。 */
  async hgReadPacks() {
    this.hgRead?.abort();
    const controller = new AbortController();
    this.hgRead = controller;
    try {
      const packs = await Promise.all(Object.keys(HG_SCAN_CODECS).map(async (kind) =>
        [kind, await hgScanCodecPack("codecStatus", kind)]));
      if (!controller.signal.aborted && !this.hgTask) this.setState({ packs: Object.fromEntries(packs) });
    } catch { /* 基础离线包还不可用时，保留安装提示。 */ }
  }

  /** 同一标签只处理一个扩展任务，避免和相机、导出同时占用解码预算。 */
  async hgRun(task) {
    if (this.hgTask || this.props.disabled) return;
    const controller = new AbortController();
    this.hgTask = controller;
    this.setState({ busy: true, error: "" });
    try {
      return await this.props.onWork((workspace) => hgWithAbortSignals([controller.signal, workspace], async (signal) => {
        try {
          return await task(signal);
        } catch (error) {
          if (!signal.aborted) this.setState({ error: error.message });
        }
      }));
    } finally {
      this.hgTask = null;
      if (!controller.signal.aborted) this.setState({ busy: false });
    }
  }

  hgInstall = (kind) => this.hgRun(async (signal) => {
    let pack = await hgScanCodecPack("codecInstall", kind);
    signal.throwIfAborted();
    try {
      await hgRunScanCodec(kind, { action: "selfCheck" }, signal);
      pack = await hgScanCodecPack("codecConfirm", kind);
      if (!pack.installed) throw new Error("扩展缓存已变化，请重新安装。");
      signal.throwIfAborted();
    } catch (error) {
      if (!signal.aborted) {
        await hgScanCodecPack("codecRemove", kind);
        this.setState(({ packs }) => ({ packs: { ...packs, [kind]: { ...pack, installed: false } } }));
      }
      throw error;
    }
    this.setState(({ packs }) => ({ packs: { ...packs, [kind]: pack } }));
  });

  hgRemove = (kind) => this.hgRun(async (signal) => {
    const pack = await hgScanCodecPack("codecRemove", kind);
    signal.throwIfAborted();
    this.setState(({ packs, selection }) => ({ packs: { ...packs, [kind]: pack },
      selection: selection?.kind === kind ? null : selection }));
  });

  hgInspect = (kind, file) => this.hgRun(async (signal) => {
    if (!file) return;
    this.setState({ selection: null });
    const pages = await hgRunScanCodec(kind, { action: "inspect", file }, signal);
    signal.throwIfAborted();
    this.setState({ selection: { kind, file, pages }, first: 1, last: 1 });
  });

  hgRange() {
    const { selection, first, last } = this.state;
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first ||
        last > selection.pages.length || last - first + 1 > this.props.availablePages) return null;
    const pages = selection.pages.slice(first - 1, last);
    return pages.every(({ decodable }) => decodable) ? pages : null;
  }

  hgConvert = async () => {
    const derived = await this.hgRun(async (signal) => {
      const range = this.hgRange();
      if (!range) return;
      const { kind, file } = this.state.selection;
      const files = [];
      let total = 0;
      for (let index = 0; index < range.length; index++) {
        const page = this.state.first + index;
        const png = await hgRunScanCodec(kind, { action: "decode", file, page }, signal);
        total += png.size;
        if (total > HG_SCAN_DRAFT_BYTES) throw new Error("选择的源页超出单草稿预算，请分批转换。");
        files.push(new File([png], `${file.name}-第${page}页.png`, { type: "image/png" }));
      }
      signal.throwIfAborted();
      this.setState({ selection: null });
      return files;
    });
    if (derived) this.props.onImport(derived, "已在本机转换所选源页。");
  };

  renderRange(locked) {
    const { selection, first, last } = this.state;
    return (
      <div className={styles.actions}>
        <span role="status">已识别 {selection.pages.length} 页，其中 {selection.pages.filter(({ decodable }) => decodable).length} 页可转换。</span>
        <label>扩展起始页 <input type="number" disabled={locked} value={first} min="1" max={selection.pages.length}
          onChange={(event) => this.setState({ first: Number(event.target.value) })} /></label>
        <label>扩展结束页 <input type="number" disabled={locked} value={last} min="1" max={selection.pages.length}
          onChange={(event) => this.setState({ last: Number(event.target.value) })} /></label>
        <button type="button" disabled={locked || !this.hgRange()} onClick={this.hgConvert}>导入扩展所选页</button>
      </div>
    );
  }

  renderPack(kind, { label, accept }, locked) {
    const pack = this.state.packs[kind];
    return (
      <div key={kind} className={styles.actions}>
        <strong>{label} 扩展</strong>
        {pack?.installed ? (
          <>
            <label className={styles.file}>选择 {label} 文件<input type="file" accept={accept} aria-label={`选择 ${label} 文件`}
              disabled={locked} onChange={(event) => {
                const [file] = event.target.files;
                event.target.value = "";
                void this.hgInspect(kind, file);
              }} /></label>
            <button type="button" disabled={locked} onClick={() => this.hgRemove(kind)}>移除 {label} 扩展</button>
          </>
        ) : <button type="button" disabled={locked || !pack || !this.props.online}
          onClick={() => this.hgInstall(kind)}>安装 {label} 扩展{pack && `（${Math.ceil(pack.bytes / 1024)} KiB）`}</button>}
      </div>
    );
  }

  render() {
    const { selection, busy, error } = this.state;
    const locked = busy || this.props.disabled;
    return (
      <details className={styles.panel}>
        <summary>可选本机格式扩展</summary>
        <p>扩展单独下载，准备后可离线选页转换 PNG。转换使用本机浏览器，保留设备上的原件，不含原文件元数据。</p>
        {!this.props.offline && <p>请先准备基础离线包。</p>}
        {Object.entries(HG_SCAN_CODECS).map(([kind, pack]) => this.renderPack(kind, pack, locked))}
        {selection && this.renderRange(locked)}
        {busy && <p role="status">正在本机准备扩展或处理文件…</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </details>
    );
  }
}

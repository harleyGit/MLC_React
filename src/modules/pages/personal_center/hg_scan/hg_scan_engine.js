import { HG_SCAN_CV_BUILD } from "./hg_scan_recipes.js";

/** 单个工作台只有一个重像素任务；取消时停止 Worker，释放在途原图和缓冲区。 */
export class HGScanEngine {
  hgWorker = null; // 懒创建，可在一次任务完成后复用。
  hgPending = null; // 最多一个未完成的任务，拥有终止及清理函数。
  hgRequest = 0; // 此引擎实例内单调递增。
  hgStatus = "idle"; // idle/loading/ready/unavailable，只在真实自检后发布 ready。
  hgBasic = false; // 运行时缺少 Worker 画布时单独启用有界的 DOM Canvas 路径。

  constructor(onStatus = () => {}) {
    this.hgOnStatus = onStatus; // 主线程拥有进度文字；Worker 不访问页面。
  }

  hgUpdateStatus(status) {
    if (status === this.hgStatus) return;
    this.hgStatus = status;
    this.hgOnStatus(status);
  }

  /** 只对缺少 Worker/画布的浏览器降级，不因无效原件或算法错误重走解码。 */
  async run(type, payload, options = {}) {
    options.signal?.throwIfAborted();
    if (this.hgPending) throw new Error("正在处理另一页，请稍候。");
    const basicType = type === "inspect" || type === "render" || type === "detect";
    if (this.hgBasic && basicType) return this.hgRunBasic(type, payload, options.signal);
    try {
      return await this.hgRunWorker(type, payload, options);
    } catch (error) {
      if (!error.hgBasic || !basicType || options.signal?.aborted) throw error;
      this.hgBasic = true;
      return this.hgRunBasic(type, payload, options.signal);
    }
  }

  /** 结果须与请求、页面、修订和构建匹配。transfer 仅用于独占的取景缓冲。 */
  hgRunWorker(type, payload, { signal, pageId = "", revision = 0, transfer = [] }) {
    return new Promise((resolve, reject) => {
      if (!this.hgWorker) {
        this.hgUpdateStatus("loading");
        try {
          this.hgWorker = new Worker(new URL("./hg_scan_vision.js", import.meta.url), { type: "module" });
        } catch (error) {
          this.hgUpdateStatus("unavailable");
          reject(Object.assign(new Error("浏览器无法启动扫描 Worker。"), { hgBasic: true, cause: error }));
          return;
        }
      }
      const worker = this.hgWorker;
      const requestId = ++this.hgRequest;
      const finish = (error, value) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        this.hgPending = null;
        if (error) reject(error);
        else resolve(value);
      };
      const stop = (error) => {
        worker.terminate();
        this.hgWorker = null;
        this.hgUpdateStatus(error?.name === "AbortError" ? "idle" : "unavailable");
        finish(error);
      };
      const abort = () => stop(signal.reason);
      const timer = setTimeout(() => stop(new Error("图像处理超时，请减小图片或分批处理。")), 30_000);
      this.hgPending = stop;
      signal?.addEventListener("abort", abort, { once: true });
      worker.onerror = (event) => {
        event.preventDefault();
        stop(Object.assign(new Error("浏览器无法加载扫描引擎，请重新准备离线资源。"), { hgBasic: this.hgStatus === "loading" }));
      };
      worker.onmessageerror = () => stop(new Error("图像结果无法读取。"));
      worker.onmessage = ({ data }) => {
        if (data.requestId !== requestId || data.pageId !== pageId || data.revision !== revision) return;
        if (data.engineBuild !== HG_SCAN_CV_BUILD) {
          stop(new Error("扫描引擎构建已变更，请重新打开工作台。"));
          return;
        }
        this.hgUpdateStatus(data.engine);
        finish(data.error ? Object.assign(new Error(data.error), { hgBasic: data.basic }) : null, data.result);
      };
      try {
        worker.postMessage({ type, requestId, pageId, revision, engineBuild: HG_SCAN_CV_BUILD, payload }, transfer);
      } catch (error) {
        stop(error);
      }
    });
  }

  /** 基础处理同样串行，预览切页或卸载时丢弃迟到结果；不会宣称离线自检或自动找边通过。 */
  async hgRunBasic(type, payload, signal) {
    this.hgUpdateStatus("unavailable");
    if (type === "detect") return { corners: null, stable: false, issue: "engine" };
    signal?.throwIfAborted();
    const controller = new AbortController();
    const stop = (error) => {
      controller.abort(error);
      if (this.hgPending === stop) this.hgPending = null;
    };
    const abort = () => stop(signal.reason);
    this.hgPending = stop;
    signal?.addEventListener("abort", abort, { once: true });
    try {
      const { hgRunBasicScan } = await import("./hg_scan_basic.js");
      const result = await hgRunBasicScan(type, payload, controller.signal);
      controller.signal.throwIfAborted();
      return result;
    } finally {
      signal?.removeEventListener("abort", abort);
      if (this.hgPending === stop) this.hgPending = null;
    }
  }

  /** 挂载周期结束时取消任务，或释放空闲 Worker。 */
  close() {
    if (this.hgPending) this.hgPending(new DOMException("扫描已关闭", "AbortError"));
    else this.hgWorker?.terminate();
    this.hgWorker = null;
    this.hgBasic = false;
    this.hgUpdateStatus("idle");
  }
}

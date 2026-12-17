/** 单个工作台只有一个重像素任务；取消时停止 Worker，释放在途原图和缓冲区。 */
export class HGScanEngine {
  hgWorker = null; // 懒创建，可在一次任务完成后复用。
  hgPending = null; // 最多一个未完成的任务，拥有终止及清理函数。
  hgRequest = 0; // 此引擎实例内单调递增。

  /** pageId/revision 对于探测和自检为空；结果必须与同一次请求的三元组匹配。 */
  run(type, payload, { signal, pageId = "", revision = 0 } = {}) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (this.hgPending) return Promise.reject(new Error("正在处理另一页，请稍候。"));
    return new Promise((resolve, reject) => {
      this.hgWorker ??= new Worker(new URL("./hg_scan_vision.js", import.meta.url), { type: "module" });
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
        finish(error);
      };
      const abort = () => stop(signal.reason);
      const timer = setTimeout(() => stop(new Error("图像处理超时，请减小图片或分批处理。")), 30_000);
      this.hgPending = stop;
      signal?.addEventListener("abort", abort, { once: true });
      worker.onerror = (event) => {
        event.preventDefault();
        stop(new Error("浏览器无法加载扫描引擎，请重新准备离线资源。"));
      };
      worker.onmessageerror = () => stop(new Error("图像结果无法读取。"));
      worker.onmessage = ({ data }) => {
        if (data.requestId !== requestId || data.pageId !== pageId || data.revision !== revision) return;
        finish(data.error ? new Error(data.error) : null, data.result);
      };
      try {
        worker.postMessage({ type, requestId, pageId, revision, payload });
      } catch (error) {
        stop(error);
      }
    });
  }

  /** 挂载周期结束时取消任务，或释放空闲 Worker。 */
  close() {
    if (this.hgPending) this.hgPending(new DOMException("扫描已关闭", "AbortError"));
    else this.hgWorker?.terminate();
    this.hgWorker = null;
  }
}

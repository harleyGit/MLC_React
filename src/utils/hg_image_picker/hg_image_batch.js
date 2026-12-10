import { hgProcessImage } from "../../components/hg_image_crop/hg_image_processing.js";
import { HG_LOCAL_IMAGE_TYPES } from "../../components/hg_image_crop/hg_image_source_formats.js";

/** 本地批处理优先在独立线程执行；浏览器或 CSP 不支持时按相同规则有限串行降级。 */
export function hgCreateImageBatch(hgSignal) {
  let hgWorker = null; // 一个批次至多使用一个 Worker，处理完、取消或离页即释放。
  if (typeof Worker === "function" && typeof OffscreenCanvas === "function") {
    try {
      hgWorker = new Worker(new URL("./hg_image_worker.js", import.meta.url), { type: "module" });
    } catch {
      // 例如旧浏览器或 CSP 禁止 Worker；使用同一个同步 Canvas 引擎有界处理。
    }
  }
  const hgClose = () => {
    hgWorker?.terminate();
    hgWorker = null;
  };
  return {
    close: hgClose,
    async process(hgFile, hgPolicy, hgSlots) {
      hgSignal.throwIfAborted();
      // SVG 需要独立 XML 文档与 Image；部分浏览器仅能用 Image 解码 AVIF。
      if (hgWorker && !HG_LOCAL_IMAGE_TYPES.includes(hgFile.type)) {
        const hgInstance = hgWorker; // 当前任务持有此实例；失败后不会继续复用。
        const hgResponse = await new Promise((hgResolve, hgReject) => {
          const hgCleanup = () => {
            hgInstance.onmessage = hgInstance.onerror = hgInstance.onmessageerror = null;
            hgSignal.removeEventListener("abort", hgAbort);
          };
          const hgAbort = () => {
            hgCleanup();
            hgClose();
            hgReject(hgSignal.reason);
          };
          const hgUnavailable = (hgEvent) => {
            hgEvent?.preventDefault();
            hgCleanup();
            hgResolve({ supported: false });
          };
          hgSignal.addEventListener("abort", hgAbort, { once: true });
          hgInstance.onmessage = (hgEvent) => {
            hgCleanup();
            hgResolve(hgEvent.data);
          };
          hgInstance.onerror = hgInstance.onmessageerror = hgUnavailable;
          try {
            hgInstance.postMessage({ file: hgFile, policy: hgPolicy, slots: hgSlots });
          } catch {
            hgUnavailable();
          }
        });
        hgSignal.throwIfAborted();
        if (hgResponse.error) throw new Error(hgResponse.error);
        if (hgResponse.result) return hgResponse.result;
        hgClose(); // 降级后本批不再尝试同一个不支持的 Worker。
      }
      return hgProcessImage(hgFile, hgPolicy, hgSlots, hgSignal);
    },
  };
}

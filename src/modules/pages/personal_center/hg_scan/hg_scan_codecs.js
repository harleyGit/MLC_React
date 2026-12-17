/** 只给显式启用的构建暴露启动入口；基础包不加载这些 Worker 的代码。 */
export const HG_SCAN_CODECS = {
  ...(import.meta.env?.VITE_SCAN_CODEC_HEIF === "true" ? {
    heif: { label: "HEIF / AVIF", accept: ".heic,.heif,.avif",
      worker: () => new Worker(new URL("./hg_scan_codec_heif.js", import.meta.url), { type: "module" }) },
  } : {}),
  ...(import.meta.env?.VITE_SCAN_CODEC_TIFF === "true" ? {
    tiff: { label: "TIFF", accept: ".tif,.tiff",
      worker: () => new Worker(new URL("./hg_scan_codec_tiff.js", import.meta.url), { type: "module" }) },
  } : {}),
};

/** 一次调用一个短命 Worker，成功、失败、超时或退出均释放解码内存。 */
export function hgRunScanCodec(kind, payload, signal) {
  signal.throwIfAborted();
  const worker = HG_SCAN_CODECS[kind].worker();
  return new Promise((resolve, reject) => {
    const settle = (error, value) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    };
    const abort = () => settle(signal.reason);
    const timer = setTimeout(() => settle(new Error("扩展解码超时，请缩小图像或分批转换。")), 30_000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => settle(data.error ? new Error(data.error) : null, data.value);
    worker.onerror = () => settle(new Error("扩展 Worker 无法启动，请检查离线包。"));
    worker.onmessageerror = () => settle(new Error("无法读取扩展 Worker 的结果。"));
    try {
      worker.postMessage(payload);
    } catch (error) {
      settle(error);
    }
  });
}

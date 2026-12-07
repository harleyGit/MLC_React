import { hgProcessImage } from "../../components/hg_image_crop/hg_image_processing.js";

// 每个批次的 Worker 串行接收源图，不接触任何业务请求、凭据或预览地址。
self.onmessage = async ({ data: { file, policy, slots } }) => {
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") {
    self.postMessage({ supported: false });
    return;
  }
  try {
    self.postMessage({ result: await hgProcessImage(file, policy, slots) });
  } catch (hgError) {
    self.postMessage({ error: hgError?.message || "图片处理失败。" });
  }
};

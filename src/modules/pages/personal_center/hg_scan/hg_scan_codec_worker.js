import { HG_SCAN_INPUT_BYTES, hgCheckScanImageSize } from "./hg_scan_image.js";

/** 为单次可取消的格式任务编码 PNG；方向只在此处烘焙，丢弃原文件元数据。 */
export async function hgCodecPNG(pixels, width, height, orientation = 1) {
  hgCheckScanImageSize(width, height);
  if (pixels.length !== width * height * 4) throw new Error("解码尺寸与像素数据不一致。");
  const raw = new OffscreenCanvas(width, height);
  const context = raw.getContext("2d", { colorSpace: "srgb" });
  const swapsAxes = orientation >= 5;
  const out = orientation === 1 ? raw : new OffscreenCanvas(swapsAxes ? height : width, swapsAxes ? width : height);
  try {
    context.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length), width, height), 0, 0);
    if (out !== raw) {
      const transforms = [
        null, null, [-1, 0, 0, 1, width, 0], [-1, 0, 0, -1, width, height], [1, 0, 0, -1, 0, height],
        [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, height, 0], [0, -1, -1, 0, height, width], [0, -1, 1, 0, 0, width],
      ];
      const rotated = out.getContext("2d", { colorSpace: "srgb" });
      rotated.setTransform(...transforms[orientation]);
      rotated.drawImage(raw, 0, 0);
    }
    const blob = await out.convertToBlob({ type: "image/png" });
    if (!blob.size || blob.size > HG_SCAN_INPUT_BYTES) throw new Error("转换图片超出单页预算。");
    return blob;
  } finally {
    out.width = out.height = raw.width = raw.height = 0;
  }
}

/** 格式 Worker 只处理单个本地 Blob；消息无账号、路径、URL 或下载能力。 */
export function hgServeScanCodec({ selfCheck, inspect, decode }) {
  self.onmessage = async ({ data }) => {
    try {
      const { action, file, page } = data;
      if (action === "selfCheck") {
        await selfCheck();
        self.postMessage({ value: true });
        return;
      }
      if (!(file instanceof Blob) || !file.size || file.size > HG_SCAN_INPUT_BYTES) {
        throw new Error("请选择非空且不超过 40 MiB 的文件。");
      }
      const value = action === "inspect" ? await inspect(file) : await decode(file, page);
      self.postMessage({ value });
    } catch (error) {
      self.postMessage({ error: error instanceof Error ? error.message : "格式扩展不能解码该页。" });
    }
  };
}

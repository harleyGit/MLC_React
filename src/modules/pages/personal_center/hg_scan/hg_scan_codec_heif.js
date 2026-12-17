import hgLibHEIF from "libheif-js/libheif-wasm/libheif-bundle.mjs";
import { HG_SCAN_INPUT_BYTES, hgCheckScanImageSize, hgProbeScanInput } from "./hg_scan_image.js";
import { hgCodecPNG, hgServeScanCodec } from "./hg_scan_codec_worker.js";

// 本地生成的 32 × 32 单主图色板，验证实际 WASM 解码而非仅检查导出函数。
const hgHEIFSample = "AAAAJGZ0eXBoZWljAAAAAG1pZjFNaVBybWlhZk1pSEJoZWljAAABem1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAADnBpdG0AAAAAAAEAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAANppcHJwAAAAumlwY28AAAATY29scm5jbHgAAgACAAaAAAAAcmh2Y0MBA3AAAACwAAAAAAAe8AD8/fj4AAALA6AAAQAXQAEMAf//A3AAAAMAsAAAAwAAAwAecCShAAEAJEIBAQNwAAADALAAAAMAAAMAHqAUIEHAgwjiHuRZVNwICBqQCKIAAQAJRAHAYXLIQFMkAAAAFGlzcGUAAAAAAAAAIAAAACAAAAAJaXJvdAAAAAAQcGl4aQAAAAADCAgIAAAAGGlwbWEAAAAAAAAAAQABBYGCA4QFAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAAa4AAAA8AAAAAW1kYXQAAAAAAAAATAAAADgoAa+i8kaBfMX+C7//75fsutN9X/+658j0rsv2VPdMsmf6IPnD/+EbENFPvveCL2FfgrcISbIrgA==";

/** 每个 Worker 只为一次请求启动；结束时销毁整个实例以回收 WASM 堆及容器上下文。 */
async function hgInspectHEIF(file, render) {
  const info = await hgProbeScanInput(file);
  if (!["image/heic", "image/avif"].includes(info.mime) || !info.width) {
    throw new Error(info.reason || "扩展只接受可辨认尺寸的静态 HEIF/AVIF。");
  }
  if (info.mime === "image/avif") return hgDecodeAVIF(file, render);
  const lib = await hgLibHEIF();
  const decoder = new lib.HeifDecoder();
  const images = decoder.decode(new Uint8Array(await file.arrayBuffer()));
  if (images.length !== 1) throw new Error("需要且仅支持一个主图；请先明确选取静态照片。");
  const [image] = images;
  const width = image.get_width();
  const height = image.get_height();
  hgCheckScanImageSize(width, height);
  if (!render) return [{ width, height, decodable: true }];
  const target = { data: new Uint8ClampedArray(width * height * 4), width, height };
  const pixels = await new Promise((resolve, reject) => image.display(target, (decoded) => {
    if (decoded) resolve(decoded.data);
    else reject(new Error("HEIF 主图解码失败。"));
  }));
  return hgCodecPNG(pixels, width, height);
}

/** AVIF 使用当前浏览器的原生解码与色彩管理；本包的 HEVC WASM 专用于 HEIC。 */
async function hgDecodeAVIF(file, render) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file.slice(0, file.size, "image/avif"), { imageOrientation: "from-image" });
  } catch {
    throw new Error("本机浏览器无法解码这张 AVIF，可先转为 PNG 或选择已开放的云端转换。");
  }
  let canvas;
  try {
    const { width, height } = bitmap;
    hgCheckScanImageSize(width, height);
    if (!render) return [{ width, height, decodable: true }];
    canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d", { colorSpace: "srgb" }).drawImage(bitmap, 0, 0);
    const png = await canvas.convertToBlob({ type: "image/png" });
    if (!png.size || png.size > HG_SCAN_INPUT_BYTES) throw new Error("AVIF 转图超出单页预算。");
    return png;
  } finally {
    bitmap.close();
    if (canvas) canvas.width = canvas.height = 0;
  }
}

hgServeScanCodec({
  inspect: (file) => hgInspectHEIF(file, false),
  decode: (file, page) => {
    if (page !== 1) throw new Error("HEIF 扩展只支持第一个且唯一的主图。");
    return hgInspectHEIF(file, true);
  },
  selfCheck: async () => {
    const sample = new Blob([Uint8Array.from(atob(hgHEIFSample), (value) => value.charCodeAt(0))]);
    const png = await hgInspectHEIF(sample, true);
    const bitmap = await createImageBitmap(png);
    const valid = bitmap.width === 32 && bitmap.height === 32;
    bitmap.close();
    if (!valid) throw new Error("HEIF 扩展自检尺寸不一致。");
  },
});

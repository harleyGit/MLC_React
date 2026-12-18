/** 浏览器与 GoCV 对照的算法版本。scan-web-v2 草稿和 scan-v1 作业保留过去的像素语义。 */
export const HG_SCAN_CV_RECIPE = "scan-cv-v1";
export const HG_SCAN_CV_BUILD = "4.12.0";

/** strength 是去阴影强度；sharpen 是清晰度，均为 [0,1]。照片默认不校正纸面。 */
export const HG_SCAN_CV_MODES = Object.freeze({
  original: { label: "原貌", strength: 0, sharpen: 0 },
  document: { label: "智能文档", strength: 0.8, sharpen: 0.25 },
  exam: { label: "试卷", strength: 0.45, sharpen: 0.2 },
  photo: { label: "照片", strength: 0, sharpen: 0.1 },
  gray: { label: "灰度", strength: 0.45, sharpen: 0.16 },
  bw: { label: "黑白", strength: 0.8, sharpen: 0 },
});

/** 仅纸张模式估计光照，并将透明像素合成白底。 */
export function hgScanUsesPaper(mode) {
  return mode === "document" || mode === "exam" || mode === "gray" || mode === "bw";
}

/** 参数缺省值同时用于旧草稿升级、Worker 调度和云端请求；显式的零保留。 */
export function hgScanRecipe(page) {
  const { mode, strength } = page;
  const defaults = HG_SCAN_CV_MODES[mode];
  if (!Object.hasOwn(HG_SCAN_CV_MODES, mode)) throw new Error("未知的扫描滤镜。");
  const sharpen = page.sharpen ?? defaults.sharpen;
  const brightness = page.brightness ?? 0;
  const contrast = page.contrast ?? 0;
  if (!Number.isFinite(strength) || strength < 0 || strength > 1 ||
      !Number.isFinite(sharpen) || sharpen < 0 || sharpen > 1 ||
      !Number.isFinite(brightness) || Math.abs(brightness) > 1 ||
      !Number.isFinite(contrast) || Math.abs(contrast) > 1) throw new Error("扫描增强参数超出范围。");
  return mode === "original" ? { mode, strength: 0, sharpen: 0, brightness: 0, contrast: 0 }
    : { mode, strength: hgScanUsesPaper(mode) ? strength : 0, sharpen: mode === "bw" ? 0 : sharpen, brightness, contrast };
}

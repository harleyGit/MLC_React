import { hgFullQuad } from "./hg_scan_geometry.js";
import { HG_SCAN_CV_RECIPE, HG_SCAN_CV_MODES } from "./hg_scan_recipes.js";

/** @typedef {[number, number]} HGScanUV 方向归一后以像素中心计的坐标，两个分量均在 [0,1]。 */
/**
 * @typedef {object} HGScanPageRecord
 * @property {string} pageId 草稿中的页 ID，和不可变源 Blob 使用同一个随机 ID。
 * @property {number} revision 本草稿中单调递增的配方版本，首版至少为 1。
 * @property {string} name 本机文件显示名，不用于导出名或路径。
 * @property {string} mime 由输入探测识别的真实类型。
 * @property {number} width 方向归一后宽度（像素）；PDF 原件直出时为 0。
 * @property {number} height 方向归一后高度（像素）；PDF 原件直出时为 0。
 * @property {HGScanUV[]} corners 从左上开始顺时针；PDF 原件无裁切。
 * @property {HGScanUV[]|null} candidate 静态源图检测候选；用户必须主动应用。
 * @property {boolean} manualCrop 已人工应用或确认过四角；默认全幅。
 * @property {number} rotation 矫正后顺时针旋转，可为 0/90/180/270。
 * @property {string} mode original/document/exam/photo/gray/bw。
 * @property {number} strength 滤镜强度 [0,1]，original 恒为 0。
 * @property {number} [sharpen] 新配方清晰度 [0,1]；缺省按模式，旧配方忽略。
 * @property {number} [brightness] 新配方亮度 [-1,1]，缺省 0。
 * @property {number} [contrast] 新配方对比度 [-1,1]，缺省 0。
 * @property {string} paper 输出纸型；source 为原比例，custom 由下方尺寸指定。
 * @property {[number, number]} customPaper 自定义实际宽高，单位 mm。
 * @property {string} pipeline 记录所用引擎版本，参数旧版不会被隐式迁移。
 */

/** 本机参数与附加操作的有界预算；进程启动时不依赖后端配置。 */
export const HG_SCAN_MAX_PAGES = 30;
export const HG_SCAN_DRAFT_BYTES = 150 * 1024 * 1024;
export const HG_SCAN_HISTORY_LIMIT = 12;
export const HG_SCAN_LOCAL = import.meta.env?.VITE_SCAN_LOCAL !== "false";
export const HG_SCAN_AUTO_CAPTURE = import.meta.env?.VITE_SCAN_AUTO_CAPTURE === "true";
export const HG_SCAN_CLOUD = import.meta.env?.VITE_SCAN_CLOUD === "true";
export const HG_SCAN_CLOUD_CV = import.meta.env?.VITE_SCAN_CLOUD_CV === "true"; // 新云端配方单独灰度，需 API 和隔离镜像支持。
export const HG_SCAN_OCR = import.meta.env?.VITE_SCAN_OCR === "true";
export const HG_SCAN_PIPELINE = HG_SCAN_CV_RECIPE;
export const HG_SCAN_PREVIOUS_PIPELINE = "scan-web-v2"; // 保持原透视与旧滤镜配方，允许单页显式升级。
export const HG_SCAN_LEGACY_PIPELINE = "scan-web-v1"; // 早期浏览器几何版；重开时需本人确认后另存。
export const HG_SCAN_MODES = Object.freeze({
  original: { label: "原貌", strength: 0 },
  document: { label: "彩色文档", strength: 0.8 },
  exam: { label: "试卷", strength: 0.45 },
  photo: { label: "照片", strength: 0 },
  gray: { label: "灰度", strength: 0.45 },
  bw: { label: "黑白", strength: 0.5 },
});

/** 构造新页：即使检测到候选，也保留全幅等用户确认。PDF 原件走独立直出路径。 */
export function hgCreateScanPage(file, { info, detection }, revision, preset = "original") {
  const pdf = info.mime === "application/pdf";
  const mode = pdf ? "original" : preset === "id" ? "document" : preset;
  return {
    pageId: crypto.randomUUID(), revision, name: file.name || "相机照片", mime: info.mime,
    width: pdf ? 0 : info.width, height: pdf ? 0 : info.height,
    corners: hgFullQuad(), candidate: detection?.corners ?? null, manualCrop: false,
    rotation: 0, mode, strength: preset === "id" ? 0.35 : HG_SCAN_CV_MODES[mode].strength,
    paper: "source", customPaper: [210, 297], pipeline: HG_SCAN_PIPELINE,
  };
}

/** 返回当前页序和撤销历史仍然引用的原件 ID，避免事务写入悬空页或过早删除。 */
export function hgScanSourceKeys(history) {
  return new Set([history.pages, ...history.undo, ...history.redo].flatMap((pages) => pages.map((page) => page.pageId)));
}

/** 记录一次可撤销的页序或配方操作，新修改使旧重做分支失效。 */
export function hgChangeScanHistory(history, pages) {
  return { pages, undo: [...history.undo, history.pages].slice(-HG_SCAN_HISTORY_LIMIT), redo: [] };
}

/** 手机/iPad 使用保存到相册与系统分享；桌面浏览器提供显式文件下载。 */
export function hgUsesMobileShare(nav = navigator) {
  return /Android|iPhone|iPad|iPod/i.test(nav.userAgent) ||
    (/Macintosh/i.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

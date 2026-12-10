import { HG_IMAGE_MAX_EDGE } from "../../components/hg_image_crop/hg_image_processing.js";
import { HG_LOCAL_IMAGE_TYPES } from "../../components/hg_image_crop/hg_image_source_formats.js";

export const HG_IMAGE_MIB = 1024 * 1024; // 文件场景的字节数转换为 MiB。
export const HG_PRODUCT_IMAGE_LIMIT = 5; // 当前 CNY 和 M 币发布接口均以 5 张为上限。
const hgRasterTypes = ["image/jpeg", "image/png", "image/webp"]; // 可读取真实图片头且可用 Canvas 输出的格式。
const hgMaxScenePages = 10; // 最多读 500 条；异常游标不无限查询。
const hgStandardEditor = {
  width: HG_IMAGE_MAX_EDGE, height: HG_IMAGE_MAX_EDGE, count: 1,
  fitModes: ["contain", "cover"], shape: "rect", shapes: ["rect"],
  background: "#ffffff", outputMiB: 3, rotation: true,
  allowBackground: false, split: false, flip: false, sortable: false, cover: false, safeArea: false,
};

// 编辑用途不是授权：category/portrait/white 对接现有 product_main 的格式和文件上限，
// 不伪造尚未注册的服务器 purpose，也不在该场景缺失或停用时放开选择。
const hgProfiles = {
  user_avatar: {
    width: 512, height: 512, fitModes: ["cover"], shape: "round", shapes: ["round", "rect", "ellipse"],
    background: null, flip: true, outputMiB: 1,
  },
  user_cover: { width: 800, height: 450 },
  shop_logo: { width: 512, height: 512 },
  product_main: { count: 10, sortable: true, cover: true, allowBackground: true, safeArea: true },
  product_portrait: { scene: "product_main", width: 600, count: 5, sortable: true, allowBackground: true, safeArea: true },
  product_white: { scene: "product_main", fitModes: ["contain"], safeArea: true },
  product_sku: { outputMiB: 2, allowBackground: true, safeArea: true },
  product_detail: { fitModes: ["original"], count: 30, outputMiB: 5, sortable: true, split: true, background: null },
  category_image: { scene: "product_main", outputMiB: 5 },
};

/** 查找指定业务场景，而不是选择第一个可用场景或拼接 localhost 地址。 */
export async function hgFindImageScene(hgPurpose, hgGetPage, hgSignal) {
  const hgProfile = Object.hasOwn(hgProfiles, hgPurpose) ? hgProfiles[hgPurpose] : null;
  if (!hgProfile) throw new Error("未设置受支持的图片编辑场景。");
  const hgCode = hgProfile.scene ?? hgPurpose; // 后端实际已注册的编码。
  let hgCursor = ""; // 从首批启用场景开始；只读取服务端给出的游标。
  for (let hgPageIndex = 0; hgPageIndex < hgMaxScenePages; hgPageIndex += 1) {
    hgSignal?.throwIfAborted();
    const hgPage = await hgGetPage(hgCursor, hgSignal);
    hgSignal?.throwIfAborted();
    const hgScene = hgPage.items.find((hgItem) => hgItem.value === hgCode && hgItem.enabled);
    if (hgScene) return hgScene;
    if (!hgPage.next_cursor) throw new Error("该图片上传场景未启用，请联系管理员或重试。");
    if (hgPage.next_cursor <= hgCursor) throw new Error("文件场景游标无效，请重试。");
    hgCursor = hgPage.next_cursor;
  }
  throw new Error("未能在场景查询范围内确认该用途，请联系管理员。");
}

/** 接口规则限制上传成品；业务可显式开启本地源图转码，不扩大成品白名单或场景上限。 */
export function hgImagePickerPolicy(hgPurpose, hgScene, hgMaxCount, hgLocalSourceConversion = false) {
  const hgProfile = Object.hasOwn(hgProfiles, hgPurpose) ? hgProfiles[hgPurpose] : null;
  if (!hgProfile || !hgScene?.enabled || hgScene.value !== (hgProfile.scene ?? hgPurpose)) {
    throw new Error("图片上传场景不可用。");
  }
  const hgPolicy = { ...hgStandardEditor, ...hgProfile }; // 尺寸、模式、排序仅由受支持的编辑用途决定。
  const hgMimes = hgRasterTypes.filter((hgType) => hgScene.mimes.includes(hgType)); // 仅成品 MIME，由场景授权。
  if (!hgMimes.length) throw new Error("此场景未开放可编辑的 JPEG、PNG 或 WebP 格式。");
  return {
    ...hgPolicy,
    label: hgScene.label,
    mimes: hgMimes,
    sourceMimes: hgLocalSourceConversion ? [...hgMimes, ...HG_LOCAL_IMAGE_TYPES] : hgMimes,
    localSourceConversion: hgLocalSourceConversion, // 默认关闭，旧调用者保持原解码范围。
    sourceMax: Math.min(hgScene.max, 10 * HG_IMAGE_MIB), // 原文件大小上限与输出上限分开。
    outputMax: Math.min(hgScene.max, hgPolicy.outputMiB * HG_IMAGE_MIB),
    count: Number.isInteger(hgMaxCount) && hgMaxCount > 0 ? Math.min(hgMaxCount, hgPolicy.count) : hgPolicy.count,
  };
}

export function hgValidateImageFile(hgFile, hgPolicy) {
  if (!hgPolicy.sourceMimes.includes(hgFile.type)) throw new Error("文件格式不符合此上传场景。");
  if (hgFile.size < 1) throw new Error("图片文件为空。");
  if (hgFile.size > hgPolicy.sourceMax) throw new Error(`原图超过此场景的 ${hgPolicy.sourceMax / HG_IMAGE_MIB} MiB 上限。`);
}

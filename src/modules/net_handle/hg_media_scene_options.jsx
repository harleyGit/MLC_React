import { HGMANAGER_API } from "../api/hg_api_constants.jsx";
import hgNet from "./hg_net_manager_vm.jsx";

export const HG_SCENE_OPTION_LIMIT = 50; // 后端允许的单批选项数；游标空字符串为首页。
const hgSceneCode = /^[a-z][a-z0-9_]{0,31}$/; // 与 Go 场景及游标业务编码对齐。
const hgMIME = /^[a-z][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

/** 公开选项及管理查询共用基础字段，不让存储元数据参与文件选择。 */
export function hgValidMediaScene(hgItem) {
  return typeof hgItem?.value === "string" && hgSceneCode.test(hgItem.value) && typeof hgItem.label === "string" &&
    typeof hgItem.module === "string" && Array.isArray(hgItem.mimes) && hgItem.mimes.length > 0 &&
    hgItem.mimes.every((hgType) => typeof hgType === "string" && hgMIME.test(hgType)) &&
    Number.isSafeInteger(hgItem.max) && hgItem.max > 0 && typeof hgItem.enabled === "boolean";
}

export function hgCheckMediaScenePage(hgPage, hgSize, hgAdmin) {
  if (!Array.isArray(hgPage?.items) || hgPage.items.length > hgSize || typeof hgPage.next_cursor !== "string" ||
      (hgPage.next_cursor && !hgSceneCode.test(hgPage.next_cursor)) || hgPage.items.some((hgItem) =>
        !hgValidMediaScene(hgItem) || (hgAdmin ? !Number.isSafeInteger(hgItem.config_version) || hgItem.config_version < 1 : !hgItem.enabled))) {
    throw new Error("文件场景响应不符合协议");
  }
  return hgPage;
}

/** 同源、签名、JWT 请求；与文件管理页共用，业务页不需要运维权限。 */
export async function hgGetMediaSceneOptions(hgCursor, hgSignal) {
  const hgPage = await hgNet.get(HGMANAGER_API.MEDIA_SCENES, { cursor: hgCursor, limit: HG_SCENE_OPTION_LIMIT }, {
    signal: hgSignal, timeout: 12000,
  });
  return hgCheckMediaScenePage(hgPage, HG_SCENE_OPTION_LIMIT, false);
}

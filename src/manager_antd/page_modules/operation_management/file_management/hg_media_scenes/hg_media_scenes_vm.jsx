import hgNet from "../../../../net_handle/hg_net_manager_vm";
import { HGMANAGER_API } from "../../../../api/hg_api_constants";

export const HG_SCENE_LIMIT = 20; // 场景管理表格固定页大小。
export const HG_SCENE_OPTION_LIMIT = 50; // 单次加载的启用选项上限。
export const HG_SCENE_MIB = 1024 * 1024; // 字节数换算；不用 32 位位运算。
export const HG_SCENE_MODULES = Object.freeze([
  { value: "user", label: "用户" },
  { value: "shop", label: "商城" },
  { value: "merchant", label: "商家" },
  { value: "chat", label: "聊天" },
  { value: "video", label: "视频" },
  { value: "comment", label: "评论" },
  { value: "dynamic", label: "动态" },
  { value: "support", label: "客服" },
  { value: "marketing", label: "营销" },
  { value: "notification", label: "通知" },
  { value: "operation", label: "运维" },
  { value: "system", label: "系统" },
]);

const hgSceneCode = /^[a-z][a-z0-9_]{0,31}$/;
const hgCustomSceneCode = /^custom_[a-z0-9_]{1,25}$/;
const hgMIME = /^[a-z][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

/** 后端公开选项及管理记录共用基础字段；内部存储字段不参与上传。 */
function hgValidScene(item) {
  return typeof item?.value === "string" && hgSceneCode.test(item.value) && typeof item.label === "string" &&
    typeof item.module === "string" && Array.isArray(item.mimes) && item.mimes.length > 0 &&
    item.mimes.every((mime) => typeof mime === "string" && hgMIME.test(mime)) &&
    Number.isSafeInteger(item.max) && item.max > 0 && typeof item.enabled === "boolean";
}

function hgCheckPage(page, size, admin) {
  if (!Array.isArray(page?.items) || page.items.length > size || typeof page.next_cursor !== "string" ||
      (page.next_cursor && !hgSceneCode.test(page.next_cursor)) || page.items.some((item) =>
        !hgValidScene(item) || (admin ? !Number.isSafeInteger(item.config_version) || item.config_version < 1 : item.enabled !== true))) {
    throw new Error("文件场景响应不符合协议");
  }
  return page;
}

export default class HGMediaScenesVM {
  static getOptions = async (cursor, signal) => hgCheckPage(await hgNet.get(
    HGMANAGER_API.MEDIA_SCENES, { cursor, limit: HG_SCENE_OPTION_LIMIT }, { signal, timeout: 12000 }
  ), HG_SCENE_OPTION_LIMIT, false);

  static getList = async (filters, cursor, signal) => hgCheckPage(await hgNet.get(
    HGMANAGER_API.MEDIA_ADMIN_SCENE_LIST, { ...filters, cursor, limit: HG_SCENE_LIMIT }, { signal, timeout: 12000 }
  ), HG_SCENE_LIMIT, true);

  static async getDetail(purpose, signal) {
    if (!hgSceneCode.test(purpose)) throw new Error("场景编码无效");
    const result = await hgNet.get(HGMANAGER_API.MEDIA_ADMIN_SCENE_DETAIL, { purpose }, { signal, timeout: 12000 });
    if (!hgValidScene(result) || result.value !== purpose || !Number.isSafeInteger(result.config_version) || result.config_version < 1) {
      throw new Error("文件场景详情不符合协议");
    }
    return result;
  }

  /** 创建与修改共用表单；修改时只提交可编辑字段和回填版本，不能更改模块或编码。 */
  static async save(form, version) {
    const label = form.label.trim();
    const mimes = form.mimeText.split(/[\s,，]+/).filter(Boolean);
    const max = Number(form.maxMiB) * HG_SCENE_MIB;
    if (!label || [...label].length > 128 || mimes.length < 1 || mimes.length > 16 ||
        mimes.some((mime) => !hgMIME.test(mime)) || mimes.length !== new Set(mimes).size ||
        !Number.isSafeInteger(max) || max < 1 || max > 300 * HG_SCENE_MIB) {
      throw new Error("请填写名称、互不重复的 MIME 类型及有效大小（最大 300 MiB，实际受审核类型限制）");
    }
    const payload = { purpose: form.purpose, label, mimes, max, enabled: form.enabled };
    const url = version ? HGMANAGER_API.MEDIA_ADMIN_SCENE_UPDATE : HGMANAGER_API.MEDIA_ADMIN_SCENE_CREATE;
    if (version) {
      payload.config_version = version;
    } else {
      if (!hgCustomSceneCode.test(form.purpose) || !HG_SCENE_MODULES.some((item) => item.value === form.module)) {
        throw new Error("请选择所属模块，场景编码以 custom_ 开头，最多 32 位小写字母、数字或下划线");
      }
      payload.module = form.module;
    }
    if (await hgNet.post(url, payload, { timeout: 12000 }) !== true) throw new Error("无法确认场景保存结果");
  }

  static async remove(scene) {
    if (await hgNet.post(HGMANAGER_API.MEDIA_ADMIN_SCENE_DELETE,
      { purpose: scene.value, config_version: scene.config_version }, { timeout: 12000 }) !== true) {
      throw new Error("无法确认场景删除结果，请重新查询");
    }
  }
}

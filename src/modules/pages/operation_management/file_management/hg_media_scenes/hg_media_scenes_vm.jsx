import hgNet from "../../../../net_handle/hg_net_manager_vm";
import { HGMANAGER_API } from "../../../../api/hg_api_constants";

export const HG_SCENE_LIMIT = 20; // 场景管理表格固定页大小。
export const HG_SCENE_OPTION_LIMIT = 50; // 单次加载的启用选项上限。
export const HG_SCENE_MIB = 1024 * 1024; // 字节数换算；不用 32 位位运算。
export const HG_SCENE_CUSTOM_PREFIX = "custom_"; // 自定义场景保留命名空间，不能覆盖内置用途。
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

// 仅用于还未注册 /rules 的后端，字节上限对应旧版隔离上传审核白名单。
const hgLegacyReviewerLimits = Object.freeze({
  "application/pdf": 128 * HG_SCENE_MIB,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": 128 * HG_SCENE_MIB,
  "application/zip": 128 * HG_SCENE_MIB,
  "audio/aac": 128 * HG_SCENE_MIB,
  "audio/mp4": 128 * HG_SCENE_MIB,
  "audio/mpeg": 128 * HG_SCENE_MIB,
  "audio/ogg": 128 * HG_SCENE_MIB,
  "image/jpeg": 10 * HG_SCENE_MIB,
  "image/png": 10 * HG_SCENE_MIB,
  "image/webp": 10 * HG_SCENE_MIB,
  "video/mp4": 300 * HG_SCENE_MIB,
  "video/quicktime": 300 * HG_SCENE_MIB,
});

/** 固定前缀不放在输入框里；粘贴现成编码时去掉一份前缀，提交时统一加回。 */
export function hgScenePurposeSuffix(value) {
  const text = value.trim(); // 忽略用户复制时带入的前后空白。
  return text.startsWith(HG_SCENE_CUSTOM_PREFIX) ? text.slice(HG_SCENE_CUSTOM_PREFIX.length) : text;
}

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

  /** 获取 MIME 白名单与可选的中文展示名；仅后端明确未注册接口时返回 null。 */
  static async getRules(purpose, signal) {
    const params = purpose ? { purpose } : {};
    let rules;
    try {
      rules = await hgNet.get(HGMANAGER_API.MEDIA_ADMIN_SCENE_RULES, params, { signal, timeout: 12000 });
    } catch (error) {
      if (!signal?.aborted && error?.status === 404 && error.code === 100005) return null;
      throw error;
    }
    if (!Array.isArray(rules) || !rules.length || rules.length > 32 || rules.some((rule) =>
      typeof rule?.mime_type !== "string" || !hgMIME.test(rule.mime_type) ||
      (rule.label !== undefined && (typeof rule.label !== "string" || !rule.label.trim())) ||
      !Number.isSafeInteger(rule.max) || rule.max < 1) ||
      new Set(rules.map((rule) => rule.mime_type)).size !== rules.length) {
      throw new Error("文件场景规则响应不符合协议");
    }
    return rules;
  }

  /** 旧后端仍在保存时校验；内置场景只允许保留现有类型且不能提高上限。 */
  static getLegacyRules(scene) {
    const builtIn = scene && !hgCustomSceneCode.test(scene.value);
    const mimes = builtIn ? scene.mimes : Object.keys(hgLegacyReviewerLimits);
    return mimes.filter((mime) => Object.hasOwn(hgLegacyReviewerLimits, mime)).map((mime) => ({
      mime_type: mime,
      max: builtIn ? Math.min(scene.max, hgLegacyReviewerLimits[mime]) : hgLegacyReviewerLimits[mime],
    }));
  }

  /** 创建与修改共用表单；修改时只提交可编辑字段和回填版本，不能更改模块或编码。 */
  static async save(form, version, rules) {
    const purpose = version ? form.purpose : HG_SCENE_CUSTOM_PREFIX + hgScenePurposeSuffix(form.purpose);
    const label = form.label.trim();
    const mimes = form.mimes;
    const max = Number(form.maxMiB) * HG_SCENE_MIB;
    if (version ? !hgSceneCode.test(purpose) : !hgCustomSceneCode.test(purpose)) {
      throw new Error(version ? "场景编码无效，请重新加载详情" : "请填写场景编码后缀：1～25 位小写字母、数字或下划线");
    }
    if (!label || [...label].length > 128) throw new Error("请填写场景名称，最多 128 个字符");
    if (!version && !HG_SCENE_MODULES.some((item) => item.value === form.module)) {
      throw new Error("请选择所属模块");
    }
    if (!Array.isArray(mimes) || mimes.length < 1 || mimes.length > 16 ||
        mimes.some((mime) => typeof mime !== "string" || !hgMIME.test(mime)) ||
        mimes.length !== new Set(mimes).size) {
      throw new Error("请从下拉列表选择 1～16 个不重复的 MIME 类型");
    }
    if (mimes.includes("image/pdf")) {
      throw new Error("PDF 的 MIME 是 application/pdf；若仅上传图片，请移除 image/pdf");
    }
    if (!Number.isSafeInteger(max) || max < 1) {
      throw new Error("请填写有效的文件大小上限，须能换算成整数个字节");
    }
    const caps = mimes.map((mime) => rules.find((rule) => rule.mime_type === mime)?.max || 0);
    if (caps.includes(0)) throw new Error("所选 MIME 类型不被该场景支持，请查看允许类型列表");
    const limit = Math.max(...caps);
    if (max > limit) {
      throw new Error(`所选文件类型的场景上限最多为 ${limit / HG_SCENE_MIB} MiB`);
    }
    const payload = { purpose, label, mimes, max, enabled: form.enabled };
    const url = version ? HGMANAGER_API.MEDIA_ADMIN_SCENE_UPDATE : HGMANAGER_API.MEDIA_ADMIN_SCENE_CREATE;
    if (version) {
      payload.config_version = version;
    } else {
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

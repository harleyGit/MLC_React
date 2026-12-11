import { HGMANAGER_API } from "../../../api/hg_api_constants";
import HGNet from "../../../net_handle/hg_net_manager_vm";
import HGScopeTypeVM from "../scope_type/hg_scope_type_vm";

/** 每页最多读取 20 条，HGTable 只用已知游标翻页。 */
export const HG_SCOPE_RESOURCE_PAGE_SIZE = 20;

/**
 * @typedef {Object} HGScopeResourceKind
 * @property {string} label 稳定中文类型名。
 * @property {string} [field] 创建时专用的元数据字段；缺省表示无需补充。
 * @property {boolean} [readOnly] 归原业务管理的旧类型，缺省可创建真实业务实体。
 */

/** @type {Readonly<Record<string, HGScopeResourceKind>>} */
export const HG_SCOPE_RESOURCE_KINDS = Object.freeze({
  creator: { label: "创作者空间", field: "ownerUserId" },
  organization: { label: "业务组织" },
  environment: { label: "运维环境", field: "code" },
  crawler_project: { label: "爬虫项目", field: "organizationId" },
  content_channel: { label: "内容频道", field: "organizationId" },
  region: { label: "运营区域", field: "code" },
  shop: { label: "店铺", readOnly: true },
  org: { label: "旧版组织", readOnly: true },
});

/**
 * @typedef {Object} HGScopeResourceRow
 * @property {string} id 业务标识；跨来源可能重复。
 * @property {string} name 资源名称，旧数据可能为空。
 * @property {string} scopeType 类型编码，与授权 scopeType 一致。
 * @property {0|1} status 0 已停用、1 启用。
 * @property {'business'|'legacy'|'merchant'} source 业务资源、旧 IAM 登记或商城商家。
 */

/** 判断类型是否是本管理页可维护的业务实体；旧店铺和组织保持只读。 */
export function hgCanManageScopeResourceType(hgType) {
  return Object.hasOwn(HG_SCOPE_RESOURCE_KINDS, hgType) && !HG_SCOPE_RESOURCE_KINDS[hgType].readOnly;
}

/** 作用域资源页面的管理请求；授权页继续使用原候选协议。 */
export default class HGScopeResourceVM {
  /** 列表筛选在服务端完成；初次响应未包含管理字段时不把旧候选误显示为可操作数据。 */
  static list = async (hgFilters, hgCursor, hgSignal) => {
    const hgPage = await HGNet.get(HGMANAGER_API.IAM_SCOPE_RESOURCE_LIST, {
      view: "management", scopeType: hgFilters.scopeType, status: hgFilters.status,
      cursor: hgCursor, pageSize: HG_SCOPE_RESOURCE_PAGE_SIZE,
    }, { signal: hgSignal }); // 管理游标不与原候选接口混用。
    if (!Array.isArray(hgPage?.list) || hgPage.list.length > HG_SCOPE_RESOURCE_PAGE_SIZE || typeof hgPage.hasMore !== "boolean" ||
        (hgPage.hasMore && (typeof hgPage.nextCursor !== "string" || !hgPage.nextCursor || hgPage.nextCursor === hgCursor)) ||
        hgPage.list.some((hgRow) => typeof hgRow?.id !== "string" || !hgRow.id || typeof hgRow.name !== "string" ||
          !Object.hasOwn(HG_SCOPE_RESOURCE_KINDS, hgRow.scopeType) || ![0, 1].includes(hgRow.status) ||
          !["business", "legacy", "merchant"].includes(hgRow.source))) {
      throw new Error("作用域资源列表响应无效，请重试");
    }
    return hgPage;
  };

  /** 新建只显示已启用的六类业务类型；有界读取字典，不因字典排序截掉可选类型。 */
  static createTypes = async (hgSignal) => {
    const hgTypes = new Map(); // 六种业务编码最多各保留一条，包含停用状态以判断是否已读全。
    let hgCursor = 0; // 首次查询从字典起点开始。
    for (let hgIndex = 0; hgIndex < 10; hgIndex += 1) {
      const hgPage = await HGScopeTypeVM.list(hgCursor, hgSignal); // 单次最多读取 50 条字典项。
      if (!Array.isArray(hgPage?.list) || typeof hgPage.hasMore !== "boolean") {
        throw new Error("作用域类型目录响应无效，请重试");
      }
      for (const hgType of hgPage.list) {
        if (hgCanManageScopeResourceType(hgType?.code)) hgTypes.set(hgType.code, hgType);
      }
      if (hgTypes.size === 6 || !hgPage.hasMore) {
        return [...hgTypes.values()].filter((hgType) => hgType.status === 1);
      }
      if (!hgPage.nextCursor || String(hgPage.nextCursor) === String(hgCursor)) break;
      hgCursor = hgPage.nextCursor;
    }
    throw new Error("未能完整读取可创建的作用域类型，请重试");
  };

  /** 编辑依赖权威详情，不用列表中的同名资源回填。 */
  static detail = async (hgType, hgID, hgSignal) => {
    if (!hgCanManageScopeResourceType(hgType) || !hgID || hgID.length > 64) {
      throw new Error("缺少有效的作用域类型或资源 ID");
    }
    const hgItem = await HGNet.get(HGMANAGER_API.IAM_BUSINESS_SCOPE_DETAIL,
      { scopeType: hgType, scopeId: hgID }, { signal: hgSignal }); // 后端复核权威实体及管理权限。
    if (hgItem?.id !== hgID || hgItem?.scopeType !== hgType ||
        ![0, 1].includes(hgItem.status) || typeof hgItem.name !== "string") {
      throw new Error("作用域资源详情响应无效，请重试");
    }
    return hgItem;
  };

  /** 新建把归属、编码交给服务端验证，不提交 ID 或状态。 */
  static create = async (hgResource, hgSignal) => {
    const hgItem = await HGScopeTypeVM.registerResource(hgResource, hgSignal); // 复用兼容的写入适配。
    if (!hgItem?.id) throw new Error("未确认创建结果，请先刷新列表");
    return hgItem;
  };

  /** 编辑只发送可改字段与原名，拒绝覆盖并发改名或更改归属。 */
  static update = async (hgItem, hgName, hgSignal) => {
    const hgResult = await HGNet.post(HGMANAGER_API.IAM_BUSINESS_SCOPE_UPDATE, {
      scopeType: hgItem.scopeType, scopeId: hgItem.id, name: hgName, expectedName: hgItem.name,
    }, { signal: hgSignal }); // 只在服务端确认更新后返回列表。
    if (hgResult?.updated !== true) throw new Error("未确认更新结果，请重新加载详情");
  };

  /** 停用使授权失效，资源记录和绑定均保留。 */
  static remove = async (hgItem, hgSignal) => {
    const hgResult = await HGScopeTypeVM.disableResource(hgItem.scopeType, hgItem.id, hgSignal); // 拒绝把未知结果显示成已停用。
    if (hgResult?.disabled !== true) throw new Error("未确认停用结果，请刷新列表");
  };

  /**
   * 仅从确认操作调用永久删除；服务端复核权限、停用状态与引用。
   * @param {HGScopeResourceRow} hgItem - 已停用的业务资源快照。
   * @param {AbortSignal} hgSignal - 离开页面时停止等待，不代表服务端回滚。
   */
  static purge = async (hgItem, hgSignal) => {
    const hgResult = await HGNet.post(HGMANAGER_API.IAM_BUSINESS_SCOPE_DELETE, {
      scopeType: hgItem.scopeType,
      scopeId: hgItem.id,
      confirm: true,
    }, { signal: hgSignal }); // 必须收到服务端明确回执才刷新列表。
    if (hgResult?.deleted !== true) throw new Error("未确认永久删除结果，请刷新列表");
  };
}

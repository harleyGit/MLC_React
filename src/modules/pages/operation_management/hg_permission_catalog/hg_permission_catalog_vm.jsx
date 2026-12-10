import { HGMANAGER_API } from "../../../api/hg_api_constants";
import HGNet from "../../../net_handle/hg_net_manager_vm";

/** 管理列表每页请求条数；下一页由服务端返回真实游标，不估计总量。 */
export const HG_PERMISSION_CATALOG_PAGE_SIZE = 20;
/** 输入限制与 IAM 权限目录接口一致；编码只允许保留的自定义命名空间。 */
export const HG_PERMISSION_CATALOG_CODE = "custom:[a-z][a-z0-9_]*:[a-z][a-z0-9_]*";
const hgPermissionID = /^[1-9]\d*$/; // 主键、版本和续页游标保留十进制字符串。

/**
 * @typedef {Object} HGPermissionCatalogItem
 * @property {string} id 目录主键，十进制字符串。
 * @property {string} version 目录版本，更新或删除时回传。
 * @property {string} code 稳定权限编码，创建后只读。
 * @property {string} description 用途说明，历史条目可空。
 * @property {string} example 纯文本使用场景示例，空表示未维护。
 * @property {boolean} custom 是否为可删除的自定义来源；有引用时仍禁止删除。
 * @property {boolean} inUse 是否被角色或绑定引用。
 */

/** 权限目录请求只维护定义与说明，不触发授权快照刷新。 */
export default class HGPermissionCatalogVM {
  /**
   * @param {string} hgKeyword 已提交的搜索词；空值搜索全部。
   * @param {string} hgCursor 服务端返回的续页 ID；空字符串表示首页。
   * @param {AbortSignal} hgSignal 页面取消信号。
   * @returns {Promise<{list: HGPermissionCatalogItem[], nextCursor: string, hasMore: boolean}>}
   */
  static list = async (hgKeyword, hgCursor, hgSignal) => {
    const hgPage = await HGNet.get(HGMANAGER_API.IAM_PERMISSION_CATALOG_LIST, {
      keyword: hgKeyword, cursor: hgCursor, pageSize: HG_PERMISSION_CATALOG_PAGE_SIZE,
    }, { signal: hgSignal }); // 不以客户端当前页数据代替服务端搜索。
    if (!Array.isArray(hgPage?.list) || typeof hgPage.hasMore !== "boolean" ||
        (hgPage.hasMore && !hgPermissionID.test(hgPage.nextCursor))) {
      throw new Error("权限列表响应无效，请重试");
    }
    return hgPage;
  };

  /**
   * @param {string} hgID 路由携带的目录主键；不接受权限编码。
   * @param {AbortSignal} hgSignal 路由变更或页面卸载时取消。
   * @returns {Promise<HGPermissionCatalogItem>}
   */
  static detail = async (hgID, hgSignal) => {
    if (!hgPermissionID.test(hgID)) throw new Error("缺少有效的权限 ID");
    const hgItem = await HGNet.get(HGMANAGER_API.IAM_PERMISSION_CATALOG_DETAIL, { id: hgID }, { signal: hgSignal }); // 保存必须使用当前详情版本。
    if (hgItem?.id !== hgID || !hgPermissionID.test(hgItem.version)) {
      throw new Error("权限详情响应无效，请重试");
    }
    return hgItem;
  };

  /**
   * @param {Partial<HGPermissionCatalogItem>} hgDraft 编辑时带 id 和 version；新建时仅提交编码、说明和示例。
   * @param {AbortSignal} hgSignal 用于停止等待，取消后不假定后端已回滚。
   * @returns {Promise<{id: string}>}
   */
  static save = (hgDraft, hgSignal) => {
    const { id, version, code, description, example } = hgDraft; // 只透传当前命令的字段，不提交来源或引用状态。
    return id
      ? HGNet.post(HGMANAGER_API.IAM_PERMISSION_CATALOG_UPDATE, { id, version, description, example }, { signal: hgSignal })
      : HGNet.post(HGMANAGER_API.IAM_PERMISSION_CATALOG_CREATE, { code, description, example }, { signal: hgSignal });
  };

  /**
   * @param {HGPermissionCatalogItem} hgItem 被明确确认的行，携带当时看到的目录版本。
   * @param {AbortSignal} hgSignal 用于停止等待，是否删除以重新查询为准。
   * @returns {Promise<{id: string}>}
   */
  static remove = (hgItem, hgSignal) => HGNet.post(HGMANAGER_API.IAM_PERMISSION_CATALOG_DELETE, {
    id: hgItem.id, version: hgItem.version,
  }, { signal: hgSignal });
}

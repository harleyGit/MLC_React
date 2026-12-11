import { HGMANAGER_API } from "../../../api/hg_api_constants";
import HGNet from "../../../net_handle/hg_net_manager_vm";

/**
 * IAM 作用域字典中用于管理员授权的类型。
 * @typedef {Object} HGGrantScopeType
 * @property {string} code - 提交授权时使用的稳定编码。
 * @property {string} name - 服务端配置的显示名称。
 * @property {boolean} requiresScopeId - 是否须填写已登记的资源 ID。
 * @property {number} status - 1 为启用，0 为停用。
 */

// 字典允许启用尚未接入授权校验的类型；仅保留审批接口支持的编码，不用此集合生成选项。
const HG_ASSIGNABLE_SCOPE_TYPES = new Set([
  "global", "shop", "org", "creator", "organization", "environment",
  "crawler_project", "content_channel", "region",
]);

/** 授权申请草稿；目标用户由列表传入，不属于可编辑字段。 */
export const HG_INITIAL_GRANT_FORM = {
  /** 按勾选顺序记录未提交的 IAM 角色 ID 字符串；空数组表示未选择。 @type {string[]} */
  roleIds: [],
  scopeType: "global", // 延续全局默认值，仅当接口返回可用的全局类型时才生效。
  scopeId: "", // 所选类型要求的已登记资源 ID；全局时为空。
  expiresAt: "", // 浏览器本地日期时间；空值表示不设失效时间。
  mfaCode: "", // 申请人的 6 位一次性动态码；不持久化。
};

/** 分配管理员角色的 IAM 读取与申请提交；最终授权与去重由服务端校验。 */
export default class HGAdminRoleManageVM {
  /** 每次只读取一页角色；首页游标为 0，后续沿用服务端游标。 */
  static fetchRoles = (hgCursor, hgSignal) =>
    HGNet.get(HGMANAGER_API.IAM_ROLE_LIST, { cursor: hgCursor, pageSize: 100 }, { signal: hgSignal });

  /**
   * 读取一页作用域字典，返回可用于授权申请的选项及下一页游标。
   * @param {0|string} hgCursor - 首页传 0，续页使用服务端字符串游标。
   * @param {AbortSignal} hgSignal - 页面卸载时取消读取。
   * @returns {Promise<{list: HGGrantScopeType[], nextCursor: string}>} 空游标表示已读完。
   */
  static fetchScopeTypes = async (hgCursor, hgSignal) => {
    const hgResult = await HGNet.get(
      HGMANAGER_API.IAM_SCOPE_TYPE_LIST,
      { pageSize: 50, cursor: hgCursor },
      { signal: hgSignal }
    ); // 字典页包含启用和停用项，不能直接作为可授权选项。
    const hgNextCursor = hgResult?.hasMore ? hgResult.nextCursor : ""; // 不转换字符串游标，避免丢失精度。
    if (
      !Array.isArray(hgResult?.list) ||
      (hgResult.hasMore &&
        (typeof hgNextCursor !== "string" ||
          !hgNextCursor ||
          hgNextCursor === String(hgCursor) ||
          !hgResult.list.length))
    ) {
      throw new Error("作用域列表响应无效");
    }
    return {
      list: hgResult.list.filter(
        (hgScope) =>
          hgScope?.status === 1 &&
          HG_ASSIGNABLE_SCOPE_TYPES.has(hgScope.code) &&
          typeof hgScope.name === "string" &&
          hgScope.name.trim() &&
          typeof hgScope.requiresScopeId === "boolean"
      ), // 名称与资源 ID 要求均来自服务端。
      nextCursor: hgNextCursor,
    };
  };

  /**
   * 校验草稿与当前可选作用域；服务端仍负责校验资源是否有效。
   * @param {typeof HG_INITIAL_GRANT_FORM} hgForm - 本次授权草稿。
   * @param {HGGrantScopeType[]} hgScopeTypes - 当前已加载的可授权类型。
   * @returns {string} 首条提示；空字符串表示通过前端校验。
   */
  static validateGrant = (hgForm, hgScopeTypes) => {
    if (!hgForm.roleIds.length) return "请至少选择一个角色";
    const hgScope = hgScopeTypes.find((hgType) => hgType.code === hgForm.scopeType); // 未出现在可选目录中时不提交。
    if (!hgScope) return "请选择可用的作用域";
    if (hgScope.requiresScopeId && !hgForm.scopeId.trim()) return "请填写作用域资源 ID";
    if (hgForm.expiresAt) {
      const hgExpiresAt = Date.parse(hgForm.expiresAt); // 本地时间换算为毫秒；必须晚于当前时间。
      if (!Number.isFinite(hgExpiresAt) || hgExpiresAt <= Date.now()) return "失效时间必须晚于当前时间";
    }
    if (!/^\d{6}$/.test(hgForm.mfaCode)) return "请输入 6 位 MFA 验证码";
    return "";
  };

  /**
   * 通过现有 IAM 接口为一个角色发起审批；每次请求只消费本次动态码。
   * @param {typeof HG_INITIAL_GRANT_FORM} hgForm - 当次草稿，沿用作用域和有效期设置。
   * @param {string} hgUserId - 列表选中的目标管理员业务 ID。
   * @param {string} hgRoleId - 本次申请的单个角色 ID。
   * @returns {Promise<{approvalId: string, status: "pending"}>} 待审批回执，不是生效绑定。
   */
  static grant = async (hgForm, hgUserId, hgRoleId) => {
    const hgApproval = await HGNet.post(HGMANAGER_API.IAM_BINDING_GRANT, {
      userId: hgUserId, // 目标管理员业务 ID，不从表单取值。
      roleId: hgRoleId, // 仅提交角色 ID，不携带自选权限。
      scopeType: hgForm.scopeType, // 绑定使用字典返回的稳定编码。
      scopeId: hgForm.scopeType === "global" ? "" : hgForm.scopeId.trim(), // 全局时必须为空。
      expiresAt: hgForm.expiresAt ? new Date(hgForm.expiresAt).toISOString() : null, // UTC 时间；null 表示长期有效。
      mfaCode: hgForm.mfaCode, // 仅用于本次申请的六位动态码。
    }); // 服务端保存申请，审批前不会写入角色绑定。
    if (
      hgApproval?.status !== "pending" ||
      typeof hgApproval.approvalId !== "string" ||
      !/^[1-9]\d*$/.test(hgApproval.approvalId)
    ) {
      throw new Error("未能确认申请回执，请先在管理员列表核对待审批申请");
    }
    return hgApproval;
  };
}

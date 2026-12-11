import { HGMANAGER_API } from "../../../api/hg_api_constants";
import HGNet from "../../../net_handle/hg_net_manager_vm";

/** 授权申请草稿；目标用户由列表传入，不属于可编辑字段。 */
export const HG_INITIAL_GRANT_FORM = {
  /** 按勾选顺序记录未提交的 IAM 角色 ID 字符串；空数组表示未选择。 @type {string[]} */
  roleIds: [],
  scopeType: "global", // 作用域默认全局，可选择 shop 或 org。
  scopeId: "", // 店铺或组织的业务 ID；全局时为空。
  expiresAt: "", // 浏览器本地日期时间；空值表示不设失效时间。
  mfaCode: "", // 申请人的 6 位一次性动态码；不持久化。
};

/** 分配管理员角色的 IAM 读取与申请提交；最终授权与去重由服务端校验。 */
export default class HGAdminRoleManageVM {
  /** 每次只读取一页角色；首页游标为 0，后续沿用服务端游标。 */
  static fetchRoles = (hgCursor, hgSignal) =>
    HGNet.get(HGMANAGER_API.IAM_ROLE_LIST, { cursor: hgCursor, pageSize: 100 }, { signal: hgSignal });

  /** 仅校验申请格式；返回首条提示，空字符串表示可提交。 */
  static validateGrant = (hgForm) => {
    if (!hgForm.roleIds.length) return "请至少选择一个角色";
    if (hgForm.scopeType !== "global" && !hgForm.scopeId.trim()) return "请填写组织作用域 ID";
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
      scopeType: hgForm.scopeType, // 绑定的作用域类型，沿用全局、店铺或组织。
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

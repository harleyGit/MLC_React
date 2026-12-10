import { HGMANAGER_API } from "../../../api/hg_api_constants";
import HGNet from "../../../net_handle/hg_net_manager_vm";

/** 授权申请草稿；目标用户由列表传入，不属于可编辑字段。 */
export const HG_INITIAL_GRANT_FORM = {
  roleId: "", // IAM 角色 ID 字符串；空值表示未选择。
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

  /** 读取角色目录与已生效权限，用于只读预览，不修改角色的权限配置。 */
  static fetchRolePermissions = (hgRoleId, hgSignal) =>
    HGNet.get(HGMANAGER_API.IAM_PERMISSION_LIST, { roleId: hgRoleId }, { signal: hgSignal });

  /** 仅校验申请格式；返回首条提示，空字符串表示可提交。 */
  static validateGrant = (hgForm) => {
    if (!hgForm.roleId) return "请选择授予角色";
    if (hgForm.scopeType !== "global" && !hgForm.scopeId.trim()) return "请填写组织作用域 ID";
    if (hgForm.expiresAt) {
      const hgExpiresAt = Date.parse(hgForm.expiresAt); // 本地时间换算为毫秒；必须晚于当前时间。
      if (!Number.isFinite(hgExpiresAt) || hgExpiresAt <= Date.now()) return "失效时间必须晚于当前时间";
    }
    if (!/^\d{6}$/.test(hgForm.mfaCode)) return "请输入 6 位 MFA 验证码";
    return "";
  };

  /** 提交单个作用域的授权审批申请；响应是申请回执，不是生效绑定。 */
  static grant = (hgForm, hgUserId) => HGNet.post(HGMANAGER_API.IAM_BINDING_GRANT, {
    userId: hgUserId, // 目标管理员业务 ID，来自列表路由而非表单。
    roleId: String(hgForm.roleId),
    scopeType: hgForm.scopeType,
    scopeId: hgForm.scopeType === "global" ? "" : hgForm.scopeId.trim(),
    expiresAt: hgForm.expiresAt ? new Date(hgForm.expiresAt).toISOString() : null,
    mfaCode: hgForm.mfaCode,
  });
}

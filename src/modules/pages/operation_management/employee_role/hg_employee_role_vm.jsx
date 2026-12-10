import { HGMANAGER_API } from "../../../api/hg_api_constants";
import HGNet from "../../../net_handle/hg_net_manager_vm";

export const HG_APPROVAL_PAGE_SIZE = 20; // 审批接口单页上限；页码映射和表格分页必须与请求保持一致。

/** IAM 独立审批队列；新授权申请由管理员列表的角色管理页负责。 */
export default class HGEmployeeRoleVM {
  /** 按 id 游标读取待审批队列。 */
  static fetchApprovals = (cursor = 0) => HGNet.get(HGMANAGER_API.IAM_APPROVAL_LIST, { cursor, pageSize: HG_APPROVAL_PAGE_SIZE });
  /** 审批人输入一次性验证码后裁决申请。 */
  static decideApproval = (id, mfaCode, approve) => HGNet.post(approve ? HGMANAGER_API.IAM_APPROVAL_APPROVE : HGMANAGER_API.IAM_APPROVAL_REJECT, { id: String(id), mfaCode });
}

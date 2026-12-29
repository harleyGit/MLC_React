import { HGMANAGER_API } from "../../../../api/hg_api_constants.jsx";
import HGNet from "../../../../net_handle/hg_net_manager_vm.jsx";

/** 仅查询登录账号的店铺权益，身份由服务端从会话获取。 */
export default class HGMembershipsVM {
  /** 离开菜单时取消请求，避免缓存个人权益或将异常响应展示为空列表。 */
  static async load(signal) {
    const hgGrants = await HGNet.get(HGMANAGER_API.COMMERCE_MY_MEMBERSHIPS, {}, {
      signal,
      privateRequest: true,
    }); // 服务端按到期时间倒序返回最多 50 条记录。
    if (!Array.isArray(hgGrants)) throw new Error("会员权益数据格式异常，请重试。");
    return hgGrants;
  }
}

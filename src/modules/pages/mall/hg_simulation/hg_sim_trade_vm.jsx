import { HGMANAGER_API } from "../../../api/hg_api_constants.jsx";
import { hgCurrentIAMUser } from "../../../iam/hg_iam_session.js";
import HGNet from "../../../net_handle/hg_net_manager_vm.jsx";

/** 同一签名组内仅请求隔离 API；写请求不在会话续签层重放。 */
export default class HGSimTradeVM {
  /** 钱包、收银台和地址请求都绑定发起者；账号切换后不签发旧页面的命令。 */
  static options(method, { signal, owner = hgCurrentIAMUser() } = {}) {
    const validateRequest = () => {
      if (!owner || owner !== hgCurrentIAMUser())
        throw new DOMException("账号已切换", "AbortError");
    };
    return {
      businessEnvelope: true,
      privateRequest: true,
      skipAuthRefresh: method === "post",
      timeout: 8500,
      signal,
      validateRequest,
    };
  }

  static request(method, path, params, scope) {
    return HGNet[method](
      HGMANAGER_API.COMMERCE_SIMULATION + path,
      params,
      this.options(method, scope)
    );
  }

  static capabilities(options) {
    return this.request("get", "/capabilities", {}, options);
  }
}

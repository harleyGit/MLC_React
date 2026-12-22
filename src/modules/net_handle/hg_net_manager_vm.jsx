/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-01-31 16:32:04
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-04-18 11:00:00
 * @FilePath: /MLC_React/src/modules/net_handle/hg_net_manager_vm.jsx
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import HGNetManager from "../../api/hg_net_manager";
import { HGMANAGER_API } from "../api/hg_api_constants";
import { hgNotifyIAMChanged } from "../../modules/iam/hg_iam_events";

// 仅已成功的 IAM 写入会改变展示；MFA 和只读/预判接口不应引发额外权限查询。
const HG_IAM_MUTATION_PATHS = new Set([
  HGMANAGER_API.IAM_ROLE_CREATE,
  HGMANAGER_API.IAM_ROLE_UPDATE,
  HGMANAGER_API.IAM_ROLE_DISABLE,
  HGMANAGER_API.IAM_ROLE_PERMISSIONS,
  HGMANAGER_API.IAM_SCOPE_TYPE_CREATE,
  HGMANAGER_API.IAM_SCOPE_TYPE_UPDATE,
  HGMANAGER_API.IAM_SCOPE_TYPE_DISABLE,
  HGMANAGER_API.IAM_BINDING_GRANT,
  HGMANAGER_API.IAM_BINDING_GRANT_DIRECT,
  HGMANAGER_API.IAM_BINDING_GRANT_DIRECT_BATCH,
  HGMANAGER_API.IAM_BINDING_REVOKE,
  HGMANAGER_API.IAM_APPROVAL_APPROVE,
  HGMANAGER_API.IAM_APPROVAL_REJECT,
]);

class HGNetManagerVM extends HGNetManager {
  /** 仅 IAM 变更接口成功后广播刷新；预判、MFA 与只读接口不触发写后同步。 */
  post(path, body, options = {}) {
    const request = super.post(path, body, options);
    if (!HG_IAM_MUTATION_PATHS.has(path)) return request;
    return request.then((result) => {
      hgNotifyIAMChanged();
      return result;
    });
  }

  /* 获取当前登录用户信息 */
  getUserProfile = () => {
    return this.get(HGMANAGER_API.PROFILE);
  };

  /* 获取用户列表 */
  getUserDataList = ({ pageSize, pageNum, cursor, keyword }) => {
    const params = { pageSize };

    // 新接口使用 cursor 分页；未传时默认首页 cursor=0。
    params.cursor = Number.isFinite(Number(cursor)) ? Number(cursor) : 0;

    // 兼容保留 pageNum，便于后端或日志侧定位当前前端页码。
    if (Number.isFinite(Number(pageNum))) {
      params.pageNum = Number(pageNum);
    }

    // 仅在有搜索词时携带 keyword，避免 query 出现 keyword=undefined。
    if (keyword) {
      params.keyword = keyword;
    }

    return this.get(HGMANAGER_API.UserList, params);
  };

  /* 登录 */
  postUserLogin = ({ phone, password }) => {
    return this.post(HGMANAGER_API.LOGIN, { phone, password });
  };

  // 发送手机验证码。
  // verifyToken 来自点选验证码 /verify_click_captcha 的返回值。
  // 后端 send_code 会校验该 token，并在校验通过后一次性删除 token，防止绕过点选验证码重复刷短信。
  sendCode({ phone, verifyToken }) {
    const params = { phone };
    // 兼容调用方：只有走点选验证码流程时才携带 verifyToken。
    // 不把 undefined 放进 URL query，避免请求变成 verifyToken=undefined 并被后端当作无效 token。
    if (verifyToken) {
      params.verifyToken = verifyToken;
    }
    return this.get(HGMANAGER_API.SEND_CODE, params);
  }

  // 发送邮箱验证码。
  // 与手机验证码一致，verifyToken 是点选验证码通过后的前置安全凭证。
  sendEmailCode({ email, verifyToken }) {
    const params = { email };
    // 仅在真实存在 token 时追加 query 参数，保持 URL 干净，也避免后端误判。
    if (verifyToken) {
      params.verifyToken = verifyToken;
    }
    return this.post(HGMANAGER_API.SEND_EMAIL_CODE, params, { timeout: 10_000 });
  }

  // 注册新用户
  registerNewUser({ userName, phone, code, password }) {
    return this.post(HGMANAGER_API.REGISTER_NEW_USER, {
      userName,
      phone,
      code,
      password,
    });
  }

  // 邮箱注册新用户
  registerNewUserWithEmail({ userName, email, code, password }) {
    return this.post(HGMANAGER_API.REGISTER_WITH_EMAIL, {
      userName,
      email,
      code,
      password,
    });
  }

  // 更新用户资料
  // userId 可选：传入时按 query user_id 定位目标用户（对齐 Go parseUpdateUserID：query 优先，缺省回退 JWT 本人）。
  updateUserProfile({ userId, nickname, signature, gender, birth_month, avatar_url }) {
    const body = {};
    if (nickname !== undefined) {
      body.nickname = nickname;
    }
    if (signature !== undefined) {
      body.signature = signature;
    }
    if (gender !== undefined) {
      body.gender = gender;
    }
    if (birth_month !== undefined && birth_month !== "") {
      // Go 的 HGUpdateUserProfileReqDTO 接收带格式声明的 birth_date，而非 birth_month。
      body.birth_date = { value: birth_month, format: /^\d{4}-\d{2}$/.test(birth_month) ? "year-month" : "date" };
    }
    if (avatar_url !== undefined) {
      body.avatar_url = avatar_url;
    }
    const url = userId
      ? `${HGMANAGER_API.PROFILE_UPDATE}?user_id=${encodeURIComponent(userId)}`
      : HGMANAGER_API.PROFILE_UPDATE;
    return this.put(url, body);
  }

  // 管理员直接更新他人账号联系方式；后端检查专用写权限并在事务内记录审计。
  updateUserSecurityForAdmin({ userId, phone, email }) {
    if (!userId) {
      throw new Error("缺少目标用户 ID");
    }
    const body = {};
    if (phone !== undefined) body.phone = phone;
    if (email !== undefined) body.email = email;
    return this.put(`${HGMANAGER_API.SECURITY_UPDATE_API_PATH}?user_id=${encodeURIComponent(userId)}`, body);
  }

  // 删除用户（按 user_id）。
  // 后端仅允许删除无关联的他人账号，并在删除时撤销会话；失败时由页面展示错误。
  deleteUser(userId) {
    // 关联校验跨多个权威表，超时须覆盖服务端有界事务及会话撤销，避免提交后前端误报超时。
    return this.delete(HGMANAGER_API.PROFILE_USER_DELETE, { params: { user_id: userId }, timeout: 25000 });
  }

  // 上传头像（二进制流方式）
  uploadAvatar(imageData, ext = "png", signal) {
    // 通过 query 参数传递图片格式
    return this.post(`${HGMANAGER_API.AVATAR_UPLOAD}?ext=${ext}`, imageData, {
      headers: {
        "Content-Type": "application/octet-stream",
      },
      signal,
    });
  }

  // 获取用户头像
  getAvatar() {
    return this.get(HGMANAGER_API.AVATAR_UPLOAD);
  }

  // 获取本人收货地址列表；后端按 id 倒序返回，单用户最多 20 条。
  getAddressList(options) {
    return this.get(HGMANAGER_API.PROFILE_ADDRESSES, undefined, options);
  }

  // 新增本人收货地址；第一条地址由后端自动设为默认地址。
  createAddress(addressBody, options) {
    return this.post(HGMANAGER_API.PROFILE_ADDRESSES, addressBody, options);
  }

  // 修改本人收货地址：接口以 query id 定位，请求体为全量字段，不改变默认状态。
  updateAddress(id, addressBody) {
    return this.put(`${HGMANAGER_API.PROFILE_ADDRESS_DETAIL}?id=${encodeURIComponent(id)}`, addressBody);
  }

  // 删除本人收货地址；删除默认地址后由后端在同一事务内重新选定默认地址。
  deleteAddress(id) {
    return this.delete(HGMANAGER_API.PROFILE_ADDRESS_DETAIL, { params: { id } });
  }

  // 设置默认地址：接口只认 query id，空对象作为请求体以保证签名内容与实际请求一致。
  setDefaultAddress(id) {
    return this.put(`${HGMANAGER_API.PROFILE_ADDRESS_DEFAULT}?id=${encodeURIComponent(id)}`, {});
  }

  uploadVideoFile({ file, submissionId, partNumber }) {
    const formData = new FormData();
    if (submissionId) {
      formData.append("submissionId", submissionId);
    }
    formData.append("partNumber", String(partNumber || 1));
    // 小字段先于 file 写入，后端可流式读取 multipart，避免大文件被缓存到临时目录。
    formData.append("file", file);

    return this.post(HGMANAGER_API.VIDEO_UPLOAD_FILE, formData, {
      timeout: 10 * 60 * 1000,
    });
  }

  saveVideoDraft(body) {
    return this.post(HGMANAGER_API.VIDEO_UPLOAD_DRAFT, body);
  }

  submitVideo(body) {
    return this.post(HGMANAGER_API.VIDEO_UPLOAD_SUBMIT, body);
  }

  // 发送忘记密码验证码
  sendResetPasswordCode({ phone }) {
    return this.get(HGMANAGER_API.SEND_RESET_PASSWORD_CODE, {
      phone,
    });
  }

  // 重置密码
  resetPassword({ phone, code, new_password }) {
    return this.post(HGMANAGER_API.RESET_PASSWORD, {
      phone,
      code,
      new_password,
    });
  }

  // 获取点选验证码
  getClickCaptcha() {
    return this.get(HGMANAGER_API.CLICK_CAPTCHA);
  }

  // 验证点选验证码
  verifyClickCaptcha({ captchaId, points }) {
    return this.post(HGMANAGER_API.VERIFY_CLICK_CAPTCHA, {
      captchaId,
      points,
    });
  }
}

// 创建一个默认实例
const HGNet = new HGNetManagerVM();
export default HGNet; // 单例导出

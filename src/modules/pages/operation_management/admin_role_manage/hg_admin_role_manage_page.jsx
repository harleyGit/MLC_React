import React, { Component } from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import HGInputPage from "../../../../components/hg_input/hg_input_page";
import { hgMessage as message } from "../../../../components/hg_message/hg_message_page";
import HGPageHeaderPage from "../../../../components/hg_page_header/hg_page_header_page";
import { HGAuthButton } from "../../../../modules/iam/hg_permission";
import { HG_PERMISSIONS } from "../../../../modules/iam/hg_permission_codes";
import styles from "./hg_admin_role_manage.module.css";
import HGAdminRoleManageVM, { HG_INITIAL_GRANT_FORM } from "./hg_admin_role_manage_vm";

// /bindings/grant 业务码与 Go IAM 错误映射保持一致；仅展示可操作的公开提示。
const HG_GRANT_ERROR_TOAST = {
  404009: "当前账号尚未绑定 MFA，请先绑定验证器",
  404010: "当前账号的 MFA 尚未启用，请先完成验证",
  404011: "MFA 验证码错误或已过期，请输入当前动态码",
  404012: "MFA 验证码已使用，请等待下一组动态码",
  404013: "MFA 尝试次数过多，请稍后再试",
  404014:
    "目标不是活动管理员：请核对 ID，先在「添加管理员」中开通并启用；普通用户的非超管角色请走即时授权",
};

/** 管理员角色管理页；只为所选目标申请授权，审批及撤销仍使用原入口。 */
class HGAdminRoleManagePage extends Component {
  static defaultProps = {
    hgUserId: "", // 管理员列表传入的业务用户 ID；缺省时不加载或提交。
    onBack: undefined, // 运维容器注入的返回回调；缺省时不显示返回按钮。
  };

  state = {
    hgForm: { ...HG_INITIAL_GRANT_FORM }, // 当前未提交的角色、作用域、有效期及动态码。
    hgRoles: [], // 已加载的角色选项；空数组表示尚无可选择项。
    hgRoleCursor: "", // 下一页角色游标；空字符串表示没有续页。
    hgRolesLoading: false, // 角色选项正在加载，包含首页与续页。
    hgRoleError: "", // 角色页读取失败提示；空字符串表示无错误。
    hgRolePermissions: [], // 当前所选角色已生效的业务权限；不参与表单提交。
    hgSelectedPermission: "", // 当前预览的权限编码；空字符串表示未选。
    hgPermissionLoading: false, // 所选角色的权限目录正在加载。
    hgPermissionError: "", // 权限预览加载失败提示；空字符串表示无错误。
    hgGranting: false, // 提交在途时暂时禁用表单。
  };

  hgMounted = false; // 页面生命周期标记；离页后忽略写入回执。
  hgRoleRequest = null; // 当前角色分页请求；为 null 时才允许发起下一次查询。
  hgPermissionRequest = null; // 当前角色权限请求；切换角色时取消旧请求。
  hgGranting = false; // 同步提交锁；防止 React 更新按钮之前重复使用同一动态码。

  /** 只有管理员列表提供了目标 ID，才读取授权表单所需的角色目录。 */
  componentDidMount() {
    this.hgMounted = true;
    if (this.props.hgUserId) void this.hgLoadRoles();
  }

  /** 授予角色变化时刷新权限预览；角色权限不参与授权申请。 */
  componentDidUpdate(_hgPreviousProps, hgPreviousState) {
    if (hgPreviousState.hgForm.roleId !== this.state.hgForm.roleId) {
      void this.hgLoadRolePermissions(this.state.hgForm.roleId);
    }
  }

  /** 离开或切换目标时取消两类只读请求；不假设已提交的授权申请会被撤回。 */
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgRoleRequest?.abort();
    this.hgPermissionRequest?.abort();
    this.hgRoleRequest = null;
    this.hgPermissionRequest = null;
  }

  /** 更新可编辑字段；从非全局切回全局时清除资源 ID。 */
  hgSetField = (hgField, hgValue) => {
    if (this.hgGranting) return;
    this.setState(({ hgForm }) => ({
      hgForm: {
        ...hgForm,
        [hgField]: hgValue,
        ...(hgField === "scopeType" && hgValue === "global" ? { scopeId: "" } : {}),
      },
    }));
  };

  /** 按游标加载角色选项；同一时刻只请求一页，失败可重读原页。 */
  hgLoadRoles = async (hgCursor = 0) => {
    if (!this.hgMounted || !this.props.hgUserId || this.hgRoleRequest) return;
    const hgRequest = new AbortController(); // 当前游标的查询身份，离页时取消。
    this.hgRoleRequest = hgRequest;
    this.setState({ hgRolesLoading: true, hgRoleError: "" });
    try {
      const hgResult = await HGAdminRoleManageVM.fetchRoles(hgCursor, hgRequest.signal); // 角色列表及服务端续页游标。
      if (hgRequest.signal.aborted) return;
      const hgNextCursor = hgResult?.hasMore ? String(hgResult.nextCursor ?? "") : ""; // 不将服务端游标转换为数字。
      if (
        !Array.isArray(hgResult?.list) ||
        (hgResult.hasMore && (!hgNextCursor || hgNextCursor === String(hgCursor) || !hgResult.list.length))
      ) {
        throw new Error("角色列表响应无效");
      }
      this.setState(({ hgRoles }) => ({
        hgRoles: hgCursor ? [...hgRoles, ...hgResult.list] : hgResult.list,
        hgRoleCursor: hgNextCursor,
      }));
    } catch {
      if (!hgRequest.signal.aborted) this.setState({ hgRoleError: "角色列表加载失败，请重试" });
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgRoleRequest = null;
        this.setState({ hgRolesLoading: false });
      }
    }
  };

  /** 只预览服务端标记为已生效的权限；晚到的旧角色响应不可覆盖。 */
  hgLoadRolePermissions = async (hgRoleId) => {
    this.hgPermissionRequest?.abort();
    this.hgPermissionRequest = null;
    this.setState({
      hgRolePermissions: [],
      hgSelectedPermission: "",
      hgPermissionLoading: Boolean(hgRoleId),
      hgPermissionError: "",
    });
    if (!hgRoleId) return;
    const hgRequest = new AbortController(); // 当前角色及重试请求独立于上一条查询。
    this.hgPermissionRequest = hgRequest;
    try {
      const hgResult = await HGAdminRoleManageVM.fetchRolePermissions(hgRoleId, hgRequest.signal); // 权限目录及已生效编码。
      if (hgRequest.signal.aborted) return;
      if (!Array.isArray(hgResult?.list) || !Array.isArray(hgResult?.selected)) {
        throw new Error("角色权限响应格式无效");
      }
      const hgSelected = new Set(hgResult.selected); // 目录中未登记的编码不展示为可选预览项。
      this.setState({ hgRolePermissions: hgResult.list.filter((hgItem) => hgSelected.has(hgItem.code)) });
    } catch {
      if (!hgRequest.signal.aborted) this.setState({ hgPermissionError: "业务权限加载失败，请重试" });
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgPermissionRequest = null;
        this.setState({ hgPermissionLoading: false });
      }
    }
  };

  /** 为路由指定的管理员提交申请；提交时清除一次性码，失败保留其他输入。 */
  hgGrantRole = async () => {
    const { hgUserId } = this.props; // 目标始终来自当前列表项，不从表单取值。
    if (!this.hgMounted || !hgUserId || this.hgGranting) return;
    const { hgForm } = this.state; // 点击时的草稿快照，包含本次请求的一次性码。
    const hgValidationError = HGAdminRoleManageVM.validateGrant(hgForm); // 非空提示表示未通过格式校验。
    if (hgValidationError) {
      message.error(hgValidationError);
      return;
    }
    this.hgGranting = true;
    this.setState({ hgGranting: true, hgForm: { ...hgForm, mfaCode: "" } });
    try {
      const hgApproval = await HGAdminRoleManageVM.grant(hgForm, hgUserId); // 回执编号不是角色绑定 ID。
      if (!this.hgMounted) return;
      this.setState({ hgForm: { ...HG_INITIAL_GRANT_FORM } });
      message.success(
        `授权申请${hgApproval?.approvalId ? ` #${hgApproval.approvalId}` : ""}已提交，等待另一名管理员审批`
      );
    } catch (hgError) {
      if (this.hgMounted) {
        message.error(HG_GRANT_ERROR_TOAST[hgError?.code] || hgError?.message || "授权申请失败");
      }
    } finally {
      this.hgGranting = false;
      if (this.hgMounted) this.setState({ hgGranting: false });
    }
  };

  /** 渲染角色选择与手动续页；当前页失败时保留已加载的角色。 */
  renderRoleField() {
    const {
      hgForm, // 当前申请草稿中的角色 ID 用于选中下拉项。
      hgRoles, // 已加载的角色列表。
      hgRoleCursor, // 续页或失败重试的游标，空值时重试首页。
      hgRolesLoading, // 正在加载时禁用继续分页。
      hgRoleError, // 空值表示无加载错误。
    } = this.state;
    return (
      <div className={styles.field}>
        <label className={styles.label} htmlFor="hg-iam-role-id">授予角色</label>
        <select
          id="hg-iam-role-id"
          className={styles.control}
          value={hgForm.roleId}
          disabled={!hgRoles.length}
          onChange={(hgEvent) => this.hgSetField("roleId", hgEvent.target.value)}
        >
          <option value="">
            {hgRolesLoading && !hgRoles.length ? "角色加载中..." : "请选择角色"}
          </option>
          {hgRoles.map((hgRole) => (
            <option key={hgRole.id} value={String(hgRole.id)}>
              {hgRole.name}（{hgRole.code}）
            </option>
          ))}
        </select>
        {hgRoleError && <span role="alert" className={styles.errorText}>{hgRoleError}</span>}
        {!hgRolesLoading && !hgRoleError && !hgRoles.length && <span>暂无可分配的角色</span>}
        {(hgRoleCursor || hgRoleError) && (
          <div>
            <HGButtonPage size="small" loading={hgRolesLoading} onClick={() => this.hgLoadRoles(hgRoleCursor || 0)}>
              {hgRoleError ? "重试" : "加载更多角色"}
            </HGButtonPage>
          </div>
        )}
      </div>
    );
  }

  /** 渲染与当前角色一致的权限预览，选择权限不会改变申请内容。 */
  renderRolePermissions() {
    const {
      hgForm, // 当前所选的角色是权限查询对象。
      hgRolePermissions, // 仅服务端标记为已生效的权限。
      hgSelectedPermission, // 当前预览项编码。
      hgPermissionLoading, // 查询未完成时禁用权限预览。
      hgPermissionError, // 空值表示无错误。
    } = this.state;
    const hgPlaceholder = !hgForm.roleId ? "请先选择角色" :
      hgPermissionLoading ? "业务权限加载中" :
      hgPermissionError || (hgRolePermissions.length ? "查看该角色的业务权限" : "该角色暂无业务权限");
    return (
      <div className={styles.field}>
        <label className={styles.label} htmlFor="hg-iam-role-permission">业务权限（随角色授予，仅查看）</label>
        <select
          id="hg-iam-role-permission"
          className={styles.control}
          value={hgSelectedPermission}
          onChange={(hgEvent) => this.setState({ hgSelectedPermission: hgEvent.target.value })}
          disabled={!hgForm.roleId || hgPermissionLoading || Boolean(hgPermissionError) || !hgRolePermissions.length}
        >
          <option value="">{hgPlaceholder}</option>
          {hgRolePermissions.map((hgPermission) => (
            <option key={hgPermission.code} value={hgPermission.code}>
              {hgPermission.description || hgPermission.code}（{hgPermission.code}）
            </option>
          ))}
        </select>
        {hgPermissionError && (
          <div>
            <span role="alert" className={styles.errorText}>{hgPermissionError}</span>
            <HGButtonPage type="link" size="small" onClick={() => this.hgLoadRolePermissions(hgForm.roleId)}>
              重试
            </HGButtonPage>
          </div>
        )}
      </div>
    );
  }

  /** 全局无需资源 ID，店铺/组织必须指定已登记的业务 ID。 */
  renderScopeFields() {
    const { hgForm } = this.state; // 申请中的作用域类型与资源 ID。
    return (
      <>
        <label className={styles.field}>
          <span className={styles.label}>作用域</span>
          <select
            id="hg-iam-scope-type"
            value={hgForm.scopeType}
            onChange={(hgEvent) => this.hgSetField("scopeType", hgEvent.target.value)}
            className={styles.control}
          >
            <option value="global">全局</option>
            <option value="shop">店铺</option>
            <option value="org">组织</option>
          </select>
        </label>
        {hgForm.scopeType !== "global" && (
          <label className={styles.field}>
            <span className={styles.label}>组织 / 店铺 ID</span>
            <HGInputPage
              value={hgForm.scopeId}
              onChange={(hgEvent) => this.hgSetField("scopeId", hgEvent.target.value)}
              placeholder="已登记的店铺/组织 ID"
            />
          </label>
        )}
      </>
    );
  }

  /** 保留原授权申请表单，目标 ID 只读，提交仍使用 IAM 授权按钮。 */
  renderGrantForm() {
    const { hgUserId } = this.props; // 列表传入的目标管理员业务 ID。
    const {
      hgForm, // 当前待提交草稿，包含失效时间和 MFA 动态码。
      hgGranting, // 申请在途时冻结字段及提交按钮。
    } = this.state;
    return (
      <HGCardPage title="分配管理员角色权限">
        <p className={styles.adminPrerequisite}>
          目标用户必须是已启用的管理员，才能提交授权申请。申请审批通过后角色才会生效。
        </p>
        <fieldset className={styles.formGrid} disabled={hgGranting} aria-label="授权申请表单">
          <label className={styles.field}>
            <span className={styles.label}>目标管理员用户 ID</span>
            <input id="hg-iam-user-id" className={styles.control} value={hgUserId} readOnly />
          </label>
          {this.renderRoleField()}
          {this.renderRolePermissions()}
          {this.renderScopeFields()}
          <label className={styles.field}>
            <span className={styles.label}>失效时间（可选）</span>
            <input
              id="hg-iam-expires-at"
              type="datetime-local"
              value={hgForm.expiresAt}
              onChange={(hgEvent) => this.hgSetField("expiresAt", hgEvent.target.value)}
              className={styles.control}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>申请人 MFA 验证码</span>
            <input
              id="hg-iam-grant-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={hgForm.mfaCode}
              onChange={(hgEvent) => this.hgSetField("mfaCode", hgEvent.target.value)}
              placeholder="授予角色时必填，6 位动态码"
              className={styles.control}
            />
          </label>
        </fieldset>
        <div className={styles.submitRow}>
          <HGAuthButton
            permission={HG_PERMISSIONS.IAM_GRANT}
            onClick={this.hgGrantRole}
            disabled={hgGranting}
          >
            {hgGranting ? "提交中..." : "提交授权申请"}
          </HGAuthButton>
        </div>
      </HGCardPage>
    );
  }

  render() {
    const {
      hgUserId, // 缺少目标时不展示授权表单。
      onBack, // 有来源则回上一项，直达时由容器回管理员列表。
    } = this.props;
    return (
      <div>
        <HGPageHeaderPage
          title="角色管理"
          extra={onBack && <HGButtonPage onClick={onBack} disabled={this.state.hgGranting}>返回</HGButtonPage>}
        />
        {hgUserId ? this.renderGrantForm() : (
          <p role="alert">缺少目标管理员用户 ID，请从管理员列表选择「角色管理」进入。</p>
        )}
      </div>
    );
  }
}

/** 仅接收列表传入的历史项数据；目标变化时重新挂载，隔离表单、验证码和请求。 */
export default function HGAdminRoleManageRoute({
  location, // 运维容器注入的路由位置；直接打开网址时可能没有列表传参。
  onBack, // 运维容器注入的历史返回回调。
}) {
  const hgUserId = location?.state?.userId; // 列表行的业务用户 ID，不作为权限凭证。
  const hgTarget = typeof hgUserId === "string" ? hgUserId.trim() : ""; // 只接受列表使用的非空字符串标识。
  return <HGAdminRoleManagePage key={hgTarget} hgUserId={hgTarget} onBack={onBack} />;
}

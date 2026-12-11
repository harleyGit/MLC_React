import React, { Component } from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import { HGCheckboxGroup } from "../../../../components/hg_checkbox/hg_checkbox_page";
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
    hgForm: { ...HG_INITIAL_GRANT_FORM }, // 当前待提交的角色队列、作用域、有效期及动态码。
    hgRoles: [], // 已加载的角色选项；空数组表示尚无可选择项。
    hgRoleCursor: "", // 下一页角色游标；空字符串表示没有续页。
    hgRolesLoading: false, // 角色选项正在加载，包含首页与续页。
    hgRoleError: "", // 角色页读取失败提示；空字符串表示无错误。
    hgGranting: false, // 提交在途时暂时禁用表单。
  };

  hgMounted = false; // 页面生命周期标记；离页后忽略写入回执。
  hgRoleRequest = null; // 当前角色分页请求；为 null 时才允许发起下一次查询。
  hgGranting = false; // 同步提交锁；防止 React 更新按钮之前重复使用同一动态码。

  /** 只有管理员列表提供了目标 ID，才读取授权表单所需的角色目录。 */
  componentDidMount() {
    this.hgMounted = true;
    if (this.props.hgUserId) void this.hgLoadRoles();
  }

  /** 离开或切换目标时取消角色目录查询；不假设已提交的授权申请会被撤回。 */
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgRoleRequest?.abort();
    this.hgRoleRequest = null;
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

  /** 每次用一个新动态码申请首个待提交角色；收到回执后才移除该角色。 */
  hgGrantRole = async () => {
    const { hgUserId } = this.props; // 目标始终来自当前列表项，不从表单取值。
    if (!this.hgMounted || !hgUserId || this.hgGranting) return;
    const { hgForm } = this.state; // 点击时的草稿快照，包含本次请求的一次性码。
    const hgValidationError = HGAdminRoleManageVM.validateGrant(hgForm); // 非空提示表示未通过格式校验。
    if (hgValidationError) {
      message.error(hgValidationError);
      return;
    }
    const [hgRoleId, ...hgRemainingRoleIds] = hgForm.roleIds; // 本次申请队首；其他角色等待后续动态码。
    const hgClearedForm = { ...hgForm, mfaCode: "" }; // 提交后立即清空动态码，失败也不能自动重放。
    this.hgGranting = true;
    this.setState({ hgGranting: true, hgForm: hgClearedForm });
    try {
      const { approvalId } = await HGAdminRoleManageVM.grant(hgForm, hgUserId, hgRoleId); // 待审批申请编号，不是角色绑定 ID。
      if (!this.hgMounted) return;
      this.setState({
        hgForm: hgRemainingRoleIds.length
          ? { ...hgClearedForm, roleIds: hgRemainingRoleIds }
          : { ...HG_INITIAL_GRANT_FORM },
      });
      message.success(`授权申请 #${approvalId} 已提交，等待审批`);
    } catch (hgError) {
      if (this.hgMounted) {
        message.error(HG_GRANT_ERROR_TOAST[hgError?.code] || hgError?.message || "授权申请失败");
      }
    } finally {
      this.hgGranting = false;
      if (this.hgMounted) this.setState({ hgGranting: false });
    }
  };

  /** 使用受控复选框组选择待申请角色；翻页及重试不清除已有选择。 */
  renderRoleField() {
    const {
      hgForm, // 按勾选顺序保存待提交的角色 ID。
      hgRoles, // 已加载的角色列表。
      hgRoleCursor, // 续页或失败重试的游标，空值时重试首页。
      hgRolesLoading, // 正在加载时禁用继续分页。
      hgRoleError, // 空值表示无加载错误。
      hgGranting, // 申请提交中禁止切换角色。
    } = this.state;
    const hgRoleOptions = hgRoles.map((hgRole) => ({
      value: String(hgRole.id), // 保留 IAM 字符串 ID 的完整精度。
      label: `${hgRole.name}（${hgRole.code}）`, // 同名角色可用编码区分。
    }));
    const hgNextRole = hgRoleOptions.find((hgRole) => hgRole.value === hgForm.roleIds[0]); // 队首即下次实际提交的角色。
    return (
      <div className={styles.field} role="group" aria-labelledby="hg-iam-role-label">
        <span id="hg-iam-role-label" className={styles.label}>授予角色（可多选）</span>
        {hgRoleOptions.length > 0 && (
          <HGCheckboxGroup
            options={hgRoleOptions}
            value={hgForm.roleIds}
            disabled={hgGranting}
            onChange={(hgRoleIds) => this.hgSetField("roleIds", hgRoleIds)}
          />
        )}
        {hgNextRole && (
          <span role="status">待提交 {hgForm.roleIds.length} 个角色，本次申请：{hgNextRole.label}</span>
        )}
        {hgRolesLoading && !hgRoles.length && <span role="status">角色加载中...</span>}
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

  /** 目标 ID 只读；授予完整角色权限仍须经 IAM 审批，不在前端修改权限。 */
  renderGrantForm() {
    const { hgUserId } = this.props; // 列表传入的目标管理员业务 ID。
    const {
      hgForm, // 当前待提交草稿，包含失效时间和 MFA 动态码。
      hgGranting, // 申请在途时冻结字段及提交按钮。
    } = this.state;
    return (
      <HGCardPage title="分配管理员角色权限">
        <p className={styles.adminPrerequisite}>
          目标用户须是已启用的管理员。可勾选多个角色，每次提交一个角色并使用新的 MFA 动态码；
          审批通过后，目标管理员获得该角色在所选作用域内的权限。
        </p>
        <fieldset className={styles.formGrid} disabled={hgGranting} aria-label="授权申请表单">
          <label className={styles.field}>
            <span className={styles.label}>目标管理员用户 ID</span>
            <input id="hg-iam-user-id" className={styles.control} value={hgUserId} readOnly />
          </label>
          {this.renderRoleField()}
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

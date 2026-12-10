/* IAM 独立审批队列；管理员角色授权申请从管理员列表的「角色管理」进入。 */
import React, { Component } from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import { hgMessage as message } from "../../../../components/hg_message/hg_message_page";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page";
import HGTablePage from "../../../../components/hg_table/hg_table_page";
import { hgTableColumns } from "../../../../components/hg_table/hg_table_contract";
import { hgCurrentIAMUser, hgGetIAMSnapshot } from "../../../../modules/iam/hg_iam_session";
import { HGAuthButton } from "../../../../modules/iam/hg_permission";
import { HG_PERMISSIONS } from "../../../../modules/iam/hg_permission_codes";
import styles from "./hg_employee_role.module.css";
import HGEmployeeRoleVM, { HG_APPROVAL_PAGE_SIZE } from "./hg_employee_role_vm";

class HGEmployeeRolePage extends Component {
  constructor(props) {
    super(props);
    this.hgMounted = false; // 页面挂载标记，阻止异步响应在卸载后写入敏感状态。
    this.hgApprovalRequest = 0; // 审批游标请求序号，避免刷新后被旧页响应覆盖。
    this.hgApprovalDeciding = false; // 裁决提交同步锁；卸载或请求结束后释放。
    this.state = {
      queueApprovalCode: "", // 当前审批弹窗的一次性动态码；关闭或提交立即清空。
      queueApprovalTarget: null, // 当前待裁决的 {id, approve}；null 表示审批弹窗关闭。
      approvalDeciding: false, // 裁决请求是否进行中；期间禁用其他行的操作。
      approvals: [], // 当前审批页数据；空数组表示当前页无待审批申请。
      approvalCursorByPage: { 1: 0 }, // 页码到服务端游标映射；首页固定从 0 开始。
      approvalCurrentPage: 1, // 当前审批表格页码，从 1 开始。
      approvalTotal: 0, // 供表格显示下一页的最小条数，不是服务端精确总数。
      approvalLoading: false, // 审批队列是否正在加载。
    };
  }

  /** 进入审批页时读取最新的待处理申请，包括从角色管理页提交的申请。 */
  componentDidMount() {
    this.hgMounted = true;
    this.loadApprovals(1);
  }

  /** 离开审批页后忽略未完成的队列查询。 */
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgApprovalRequest += 1;
  }

  /** 页码映射为后端游标，服务端不提供精确 total，仅合成允许下一页的最小数量。 */
  loadApprovals = (page = 1) => {
    const cursor = this.state.approvalCursorByPage[page]; // 仅允许访问首页或已知游标的页面。
    if (cursor === undefined) return;
    const request = ++this.hgApprovalRequest;
    this.setState({ approvalLoading: true });
    HGEmployeeRoleVM.fetchApprovals(cursor)
      .then((result) => {
        if (!this.hgMounted || request !== this.hgApprovalRequest) return;
        const rows = result?.list || []; // 当前游标页的原始审批数据；不拼接旧页。
        const hasNext = Boolean(result?.hasMore && result?.nextCursor); // 缺少游标时不展示不可达的下一页。
        this.setState((previous) => ({
          approvals: rows,
          approvalCurrentPage: page,
          approvalTotal: (page - 1) * HG_APPROVAL_PAGE_SIZE + rows.length + (hasNext ? 1 : 0),
          approvalCursorByPage: hasNext
            ? { ...previous.approvalCursorByPage, [page + 1]: result.nextCursor }
            : previous.approvalCursorByPage,
        }));
      })
      .catch(() => {
        if (this.hgMounted && request === this.hgApprovalRequest)
          message.error("待审批列表加载失败");
      })
      .finally(() => {
        if (this.hgMounted && request === this.hgApprovalRequest)
          this.setState({ approvalLoading: false });
      });
  };

  /** 仅切换已获得游标的页面；页容量与后端固定值保持一致。 */
  handleApprovalPageChange = ({ current }) => {
    if (this.state.approvalLoading) return;
    this.loadApprovals(current);
  };

  /** 完成裁决或发生审批冲突后重建游标链，避免旧页重复或漏行。 */
  reloadApprovals = () => {
    this.setState({ approvalCursorByPage: { 1: 0 } }, () => this.loadApprovals(1));
  };

  /** 普通管理员不能自审；快照仅供提前提示，超管资格仍由服务端事务内复核。 */
  openQueueApproval = (item, approve) => {
    if (this.hgApprovalDeciding) return;
    const actor = hgCurrentIAMUser(); // 当前会话账号仅用于提示；空值交由服务端鉴权。
    const roles = actor === item.applicantId ? hgGetIAMSnapshot()?.roles : null; // 当前账号的展示角色；缺失时不拦截请求。
    if (actor && actor === item.applicantId && Array.isArray(roles) && !roles.includes("super_admin")) {
      message.error("不能审批本人提交的申请，请由另一名有审批权限的管理员处理");
      return;
    }
    this.setState({ queueApprovalTarget: { id: item.id, approve }, queueApprovalCode: "" });
  };

  /** 取消审批时丢弃动态码，不发起裁决请求。 */
  closeQueueApproval = () => {
    if (this.hgApprovalDeciding) return;
    this.setState({ queueApprovalTarget: null, queueApprovalCode: "" });
  };

  /** 弹窗关闭后提交一次性 MFA；最终权限、申请人与审批人关系仍由服务端复核。 */
  decideQueueApproval = () => {
    const { queueApprovalTarget, queueApprovalCode } = this.state; // 本次裁决快照，避免异步期间读取下一次输入。
    if (!queueApprovalTarget || this.hgApprovalDeciding) return;
    if (!/^\d{6}$/.test(queueApprovalCode)) {
      message.error("请输入审批人的 6 位 MFA 验证码");
      return;
    }
    this.hgApprovalDeciding = true;
    this.setState(
      { queueApprovalTarget: null, queueApprovalCode: "", approvalDeciding: true },
      () => {
        HGEmployeeRoleVM.decideApproval(queueApprovalTarget.id, queueApprovalCode, queueApprovalTarget.approve)
          .then(() => {
            if (!this.hgMounted) return;
            message.success(queueApprovalTarget.approve ? "审批通过并已生效" : "申请已拒绝");
            this.reloadApprovals();
          })
          .catch((error) => {
            if (!this.hgMounted) return;
            if (error?.code === 100009) {
              message.error("审批冲突：请核对申请人、审批有效期、目标授权或角色版本；列表将重新加载");
              this.reloadApprovals();
              return;
            }
            message.error(error?.message || "审批失败");
          })
          .finally(() => {
            this.hgApprovalDeciding = false;
            if (this.hgMounted) this.setState({ approvalDeciding: false });
          });
      }
    );
  };

  /** 授权与角色权限变更共享列表，按协议字段分别展开为可读列。 */
  renderApprovals = () => {
    const columns = hgTableColumns([
      { title: "申请单", dataIndex: "id", width: 120 },
      { title: "申请人", dataIndex: "applicantId", width: 160 },
      { title: "操作", dataIndex: "action", width: 180 },
      {
        title: "目标管理员 ID",
        key: "targetUserId",
        dataIndex: "payload",
        width: 180,
        render: (payload) => payload?.userId || "—",
      },
      {
        title: "角色 ID",
        key: "targetRoleId",
        dataIndex: "payload",
        width: 120,
        render: (payload) => payload?.roleId ?? "—",
      },
      {
        title: "作用域",
        key: "targetScopeType",
        dataIndex: "payload",
        width: 120,
        render: (payload) => payload?.scopeType || "—",
      },
      {
        title: "作用域 ID",
        key: "targetScopeId",
        dataIndex: "payload",
        width: 160,
        render: (payload) => payload?.scopeId || "—",
      },
      {
        title: "授权到期",
        key: "grantExpiresAt",
        dataIndex: "payload",
        width: 180,
        render: (payload) => payload?.expiresAt ? new Date(payload.expiresAt).toLocaleString() : "—",
      },
      {
        title: "权限编码",
        key: "rolePermissions",
        dataIndex: "payload",
        minWidth: 240,
        render: (payload) => Array.isArray(payload?.permissions)
          ? <span className={styles.approvalPermissions}>{payload.permissions.join("、") || "清空权限"}</span>
          : "—",
      },
      {
        title: "角色版本",
        key: "roleVersion",
        dataIndex: "payload",
        width: 120,
        render: (payload) => payload?.version ?? "—",
      },
      {
        title: "审批截止",
        dataIndex: "expiresAt",
        width: 180,
        render: (expiresAt) => new Date(expiresAt).toLocaleString(),
      },
      {
        title: "裁决",
        key: "decision",
        width: 180,
        render: (_, item) => (
          <div className={styles.approvalActions}>
            <HGAuthButton
              allOf={[HG_PERMISSIONS.IAM_GRANT, HG_PERMISSIONS.IAM_APPROVE]}
              disabled={this.state.approvalDeciding}
              onClick={() => this.openQueueApproval(item, true)}
            >
              批准
            </HGAuthButton>
            <HGAuthButton
              allOf={[HG_PERMISSIONS.IAM_GRANT, HG_PERMISSIONS.IAM_APPROVE]}
              danger
              disabled={this.state.approvalDeciding}
              onClick={() => this.openQueueApproval(item, false)}
            >
              拒绝
            </HGAuthButton>
          </div>
        ),
      },
    ]);
    return (
      <div className={styles.formItem}>
        <h3>角色权限改变后待审批授权</h3>
        <HGTablePage
          rowKey="id"
          columns={columns}
          dataSource={this.state.approvals}
          loading={this.state.approvalLoading}
          fillHeight={false}
          align="left"
          pagination={{
            current: this.state.approvalCurrentPage,
            pageSize: HG_APPROVAL_PAGE_SIZE,
            total: this.state.approvalTotal,
          }}
          onChange={this.handleApprovalPageChange}
        />
        <p className={styles.approvalPaginationHint}>审批接口未提供总数；分页器中的条数仅用于提示是否可以翻到下一页。</p>
      </div>
    );
  };

  /** 只在选中一条申请后显示 MFA 输入；取消或确认均不保留动态码。 */
  renderApprovalModal = () => {
    const { queueApprovalTarget, queueApprovalCode } = this.state;
    if (!queueApprovalTarget) return null;
    return (
      <HGModalPage
        visible
        title={`${queueApprovalTarget.approve ? "批准" : "拒绝"}申请单 #${queueApprovalTarget.id}`}
        onClose={this.closeQueueApproval}
        footer={null}
      >
        <form onSubmit={(event) => { event.preventDefault(); this.decideQueueApproval(); }}>
          <label className={styles.field}>
            <span className={styles.label}>审批人 MFA 验证码</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              value={queueApprovalCode}
              onChange={(event) => this.setState({ queueApprovalCode: event.target.value })}
              placeholder="请输入 6 位动态码"
              className={styles.control}
            />
          </label>
          <div className={styles.submitRow}>
            <HGButtonPage onClick={this.closeQueueApproval}>取消</HGButtonPage>
            <HGAuthButton
              allOf={[HG_PERMISSIONS.IAM_GRANT, HG_PERMISSIONS.IAM_APPROVE]}
              danger={!queueApprovalTarget.approve}
              type="submit"
            >
              确认{queueApprovalTarget.approve ? "批准" : "拒绝"}
            </HGAuthButton>
          </div>
        </form>
      </HGModalPage>
    );
  };

  render() {
    return (
      <div className={styles.employeeRoleContainer}>
        <h2 className={styles.formTitle}>管理员工角色</h2>
        {this.renderApprovals()}
        {this.renderApprovalModal()}
      </div>
    );
  }
}

export default HGEmployeeRolePage;

import React from "react";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector.jsx";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page.jsx";
import { hgEvaluateAccess } from "../../../iam/hg_access_evaluator.js";
import { HGIAMContext } from "../../../iam/hg_iam_provider.jsx";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes.js";
import styles from "../hg_commerce_studio.module.css";
import sim from "../hg_trade/hg_sim_trade.module.css";
import {
  hgSimCommandKey,
  hgSimID,
  hgSimIDPattern,
  hgSimMoney,
  hgSimTime,
} from "../hg_trade/hg_sim_trade_model.js";
import { HGSimPager } from "../hg_trade/hg_sim_trade_view.jsx";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";

const hgBankKinds = { ADJUST: "调账", POLICY: "开户策略", FREEZE: "卡状态" };
const hgBankStates = {
  PENDING: "待审批",
  APPLIED: "已生效",
  STALE: "已过期或失效",
  REJECTED: "已拒绝",
};

/** 运维接口以当前活动账号为范围；离开账号界面即销毁列表、命令和凭证表单。 */
export default function HGSimBankOps() {
  return (
    <HGIAMContext.Consumer>
      {({ snapshot }) => (
        <HGSimBankWorkspace
          key={snapshot?.user_id}
          owner={snapshot?.user_id}
          snapshot={snapshot}
        />
      )}
    </HGIAMContext.Consumer>
  );
}

class HGSimBankWorkspace extends React.Component {
  state = {
    tab: "cards", // 卡账户/策略和审批队列各使用独立的服务器游标。
    userId: "", // 卡账户查询输入。
    last4: "", // 四位尾号查询输入，与用户 ID 互斥。
    filters: {}, // 已确认的查询输入，不使用未提交的草稿。
    status: "PENDING", // 审批队列默认待审批。
    cursor: "", // 已签名的当前页游标。
    page: null, // 最多 50 行的服务端卡或审批页。
    policy: null, // 当前开户策略版本；读取失败时禁用策略修改。
    detail: null, // 流水/审批弹层的资源上下文，不含身份验证因子。
    detailError: "", // 当前弹层读写错误，关闭后清空。
    loading: true, // 等待有界列表。
    busy: false, // 强验证命令在途。
    error: "", // 列表检索错误。
    notice: "", // 仅展示服务端返回的审批事实。
  };
  scope = null; // 页面按账号销毁请求。
  read = null; // 最近列表查询，切页即取消。
  detailRead = null; // 弹层关闭取消流水/审批读取。
  flight = false; // 防止同一帧重复提交强验证。
  commands = new Map(); // 原审批命令键，不保存密码或动态码。

  componentDidMount() {
    this.scope = new AbortController();
    void this.load();
  }
  componentWillUnmount() {
    this.scope?.abort();
    this.read?.abort();
    this.detailRead?.abort();
  }

  can(code) {
    const snapshot = this.props.snapshot;
    return (
      snapshot?.roles?.includes("super_admin") &&
      hgEvaluateAccess(snapshot, { permission: code }).allowed
    );
  }

  request(method, path, body, signal = this.scope.signal) {
    return HGSimTradeVM.request(method, `/ops/bank/${path}`, body, {
      signal,
      owner: this.props.owner,
    });
  }

  load = async () => {
    const { tab, cursor, status, filters } = this.state;
    this.read?.abort();
    const read = new AbortController(); // 只保留最新的列表及策略。
    this.read = read;
    this.setState({ loading: true, error: "" });
    try {
      if (tab === "cards") {
        const [page, policy] = await Promise.all([
          this.request("get", "cards", { ...filters, cursor }, read.signal),
          this.request("get", "policy", {}, read.signal),
        ]);
        if (!read.signal.aborted)
          this.setState({ page, policy, loading: false });
      } else {
        const page = await this.request(
          "get",
          "approvals",
          { status, cursor },
          read.signal
        );
        if (!read.signal.aborted) this.setState({ page, loading: false });
      }
    } catch (error) {
      if (!read.signal.aborted)
        this.setState({
          page: null,
          policy: null,
          loading: false,
          error: error.message || "无法查询银行。",
        });
    }
  };

  filter(patch) {
    this.read?.abort();
    this.setState(
      { cursor: "", page: null, error: "", loading: true, ...patch },
      this.load
    );
  }

  closeDetail = () => {
    if (this.flight) return;
    this.detailRead?.abort();
    this.setState({ detail: null, detailError: "" });
  };

  loadDetail = async (detail) => {
    this.detailRead?.abort();
    const read = new AbortController(); // 只接受本次打开资源的结果。
    this.detailRead = read;
    this.setState({
      detail: { ...detail, loading: true, data: null },
      detailError: "",
    });
    try {
      const data =
        detail.type === "entries"
          ? await this.request(
              "get",
              "entries",
              { accountId: detail.card.accountId, cursor: detail.cursor || "" },
              read.signal
            )
          : await this.request(
              "get",
              "approvals/detail",
              { approvalId: detail.approvalId },
              read.signal
            );
      if (!read.signal.aborted)
        this.setState({ detail: { ...detail, data, loading: false } });
    } catch (error) {
      if (!read.signal.aborted)
        this.setState({
          detail: { ...detail, loading: false, data: null },
          detailError: error.message || "该记录暂不可读。",
        });
    }
  };

  openRequest(kind, target) {
    if (!this.can(HG_PERMISSIONS.MALL_SIM_BANK_REQUEST)) return;
    this.setState({
      detail: { type: "request", kind, target },
      detailError: "",
    });
  }

  submit = async (event) => {
    event.preventDefault();
    const { detail } = this.state;
    const decision = detail?.type === "approval"; // 只允许不同超管裁决，服务端再次核对当前权威资格。
    if (
      this.flight ||
      !detail ||
      !this.can(
        decision
          ? HG_PERMISSIONS.MALL_SIM_BANK_APPROVE
          : HG_PERMISSIONS.MALL_SIM_BANK_REQUEST
      )
    )
      return;
    if (
      decision &&
      (detail.data?.requesterId === this.props.owner ||
        detail.data?.status !== "PENDING")
    )
      return;
    const form = event.currentTarget; // DOM 非受控密码框，不进入 React state。
    const fields = new FormData(form);
    const secret = {
      currentPassword: fields.get("currentPassword"),
      mfaCode: fields.get("mfaCode"),
    };
    fields.delete("currentPassword");
    fields.delete("mfaCode");
    form.elements.currentPassword.value = "";
    form.elements.mfaCode.value = "";
    const url = decision ? "approvals/decide" : "approvals";
    const body = decision
      ? { approvalId: detail.approvalId, decision: fields.get("decision") }
      : this.requestBody(detail, fields);
    if (!body) {
      this.setState({
        detailError:
          "请核对工单、原因和分。调账不能为零，开户不能为负，绝对值上限为 5000000 分。",
      });
      return;
    }
    const requestId = hgSimCommandKey(this.commands, url, body); // 只对非认证字段生成稳定请求标识。
    this.flight = true;
    this.setState({ busy: true, detailError: "", notice: "" });
    try {
      const write = this.request("post", url, {
        ...body,
        ...secret,
        requestId,
      });
      secret.currentPassword = "";
      secret.mfaCode = "";
      const result = await write;
      if (!this.scope.signal.aborted)
        this.setState({
          detail: null,
          notice: `${result.approvalId} · ${
            hgBankStates[result.status] || result.status
          }`,
        });
    } catch (error) {
      if (!this.scope.signal.aborted)
        this.setState({
          detailError:
            error.message || "结果待查证；同一内容可使用原请求键重试。",
        });
    } finally {
      secret.currentPassword = "";
      secret.mfaCode = "";
      this.flight = false;
      if (!this.scope.signal.aborted) {
        this.setState({ busy: false });
        void this.load();
      }
    }
  };

  requestBody({ kind, target }, fields) {
    const ticket = String(fields.get("ticket")).trim(); // 唯一运营工单。
    const reason = String(fields.get("reason")).trim(); // 审批公开理由，不使用 HTML。
    const raw = kind === "FREEZE" ? "0" : String(fields.get("minor")).trim();
    const minor = Number(raw); // 上限 5000000 分，不存在浮点金额换算。
    if (
      !hgSimID(ticket) ||
      !reason ||
      !/^-?\d{1,7}$/.test(raw) ||
      Math.abs(minor) > 5_000_000 ||
      (kind === "ADJUST" && minor === 0) ||
      (kind === "POLICY" && minor < 0)
    )
      return null;
    return {
      kind,
      ticket,
      reason,
      valueMinor: String(minor),
      expectedVersion: target.version,
      expectedControlVersion: kind === "POLICY" ? "0" : target.controlVersion,
      ...(kind === "POLICY" ? {} : { accountId: target.accountId }),
      ...(kind === "POLICY"
        ? { flag: fields.has("enabled") }
        : kind === "FREEZE"
        ? { flag: !target.frozen }
        : {}),
    };
  }

  renderFilters() {
    const { userId, last4 } = this.state;
    return (
      <form
        className={sim.bankControls}
        onSubmit={(event) => {
          event.preventDefault();
          this.filter({
            filters: { userId: userId.trim(), last4: last4.trim() },
          });
        }}
      >
        <label className={styles.field}>
          用户 ID
          <input
            name="userId"
            value={userId}
            maxLength={64}
            pattern={hgSimIDPattern}
            onChange={(event) =>
              this.setState({ userId: event.target.value, last4: "" })
            }
          />
        </label>
        <label className={styles.field}>
          卡尾号
          <input
            name="last4"
            value={last4}
            inputMode="numeric"
            maxLength={4}
            pattern="[0-9]{4}"
            onChange={(event) =>
              this.setState({ last4: event.target.value, userId: "" })
            }
          />
        </label>
        <button type="submit" className={styles.secondary}>
          查询卡
        </button>
      </form>
    );
  }

  renderCards(items) {
    const canRequest = this.can(HG_PERMISSIONS.MALL_SIM_BANK_REQUEST);
    return (
      <div
        className={sim.table}
        role="region"
        aria-label="银行账户"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>用户 ID</th>
              <th>卡尾号</th>
              <th>余额</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((card) => (
              <tr key={card.cardId}>
                <td>{card.userId}</td>
                <td>{card.last4}</td>
                <td>{hgSimMoney(card.balanceMinor)}</td>
                <td>{card.frozen ? "已冻结支出" : "正常"}</td>
                <td>
                  <div className={sim.bar}>
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => this.loadDetail({ type: "entries", card })}
                    >
                      查看流水
                    </button>
                    {canRequest && (
                      <>
                        <button
                          type="button"
                          className={styles.secondary}
                          onClick={() => this.openRequest("ADJUST", card)}
                        >
                          申请调账
                        </button>
                        <button
                          type="button"
                          className={styles.secondary}
                          onClick={() => this.openRequest("FREEZE", card)}
                        >
                          {card.frozen ? "申请解冻" : "申请冻结"}
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  renderApprovals(items) {
    return (
      <div
        className={sim.table}
        role="region"
        aria-label="MLC 银行卡审批队列"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>工单</th>
              <th>类型</th>
              <th>状态</th>
              <th>截止时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.approvalId}>
                <td>{item.ticket}</td>
                <td>{hgBankKinds[item.kind]}</td>
                <td>{hgBankStates[item.status]}</td>
                <td>{hgSimTime(item.expiresAt)}</td>
                <td>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() =>
                      this.loadDetail({
                        type: "approval",
                        approvalId: item.approvalId,
                      })
                    }
                  >
                    查看审批
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  renderMFA(busy) {
    return (
      <>
        <label className={styles.field}>
          当前登录密码
          <input
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            maxLength={256}
            disabled={busy}
            required
          />
        </label>
        <label className={styles.field}>
          身份验证动态码
          <input
            name="mfaCode"
            type="password"
            inputMode="numeric"
            maxLength={6}
            pattern="[0-9]{6}"
            autoComplete="one-time-code"
            disabled={busy}
            required
          />
        </label>
      </>
    );
  }

  renderRequest({ kind, target }) {
    const busy = this.state.busy;
    return (
      <form className={styles.stack} onSubmit={this.submit}>
        <p>
          {kind === "POLICY"
            ? "策略只影响尚未开户用户。"
            : `账户 ${target.accountId} · 当前余额 ${hgSimMoney(
                target.balanceMinor
              )}`}
        </p>
        <label className={styles.field}>
          运营工单号
          <input
            name="ticket"
            maxLength={64}
            pattern={hgSimIDPattern}
            required
          />
        </label>
        <label className={styles.field}>
          申请原因
          <textarea name="reason" maxLength={240} required />
        </label>
        {kind !== "FREEZE" && (
          <label className={styles.field}>
            {kind === "ADJUST" ? "变动额（分，可为负）" : "初始额（分）"}
            <input
              name="minor"
              pattern="-?[0-9]{1,7}"
              maxLength={8}
              defaultValue={kind === "POLICY" ? target.initialMinor : ""}
              required
            />
          </label>
        )}
        {kind === "POLICY" && (
          <label className={sim.bar}>
            <input
              name="enabled"
              type="checkbox"
              defaultChecked={target.enabled}
            />
            允许新卡开户
          </label>
        )}
        {kind === "FREEZE" && (
          <p>
            申请{target.frozen ? "解除冻结" : "冻结支出"}
            ；原路退款仍遵循交易规则。
          </p>
        )}
        {this.renderMFA(busy)}
        <button type="submit" className={styles.primary} disabled={busy}>
          提交独立审批申请
        </button>
      </form>
    );
  }

  renderApproval(approval) {
    const busy = this.state.busy;
    const isMine = approval.requesterId === this.props.owner;
    const canDecide =
      approval.status === "PENDING" &&
      !isMine &&
      this.can(HG_PERMISSIONS.MALL_SIM_BANK_APPROVE);
    return (
      <>
        <p>
          {hgBankKinds[approval.kind]} · {hgBankStates[approval.status]} · 工单{" "}
          {approval.ticket}
        </p>
        <p>{approval.reason}</p>
        <p>
          {approval.kind === "FREEZE"
            ? approval.flag
              ? "冻结支出"
              : "解除冻结"
            : hgSimMoney(approval.valueMinor)}
        </p>
        <p>
          发起人 {approval.requesterId}
          {approval.approverId ? ` · 裁决人 ${approval.approverId}` : ""} · 截止{" "}
          {hgSimTime(approval.expiresAt)}
        </p>
        {isMine && approval.status === "PENDING" && (
          <p>自己的申请须由另一位有权活动超管审批。</p>
        )}
        {canDecide && (
          <form className={styles.stack} onSubmit={this.submit}>
            <fieldset disabled={busy}>
              <legend>裁决</legend>
              <label>
                <input type="radio" name="decision" value="approve" required />{" "}
                同意
              </label>{" "}
              <label>
                <input type="radio" name="decision" value="reject" required />{" "}
                拒绝
              </label>
            </fieldset>
            {this.renderMFA(busy)}
            <button className={styles.primary} type="submit" disabled={busy}>
              提交独立裁决
            </button>
          </form>
        )}
      </>
    );
  }

  renderEntries(detail) {
    const { data, cursor } = detail;
    return (
      <>
        <p>
          账户 {detail.card.accountId} · MLC 银行卡尾号 {detail.card.last4}
        </p>
        {data.items.length ? (
          <div
            className={sim.table}
            role="region"
            aria-label="银行分录"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>类型</th>
                  <th>变动</th>
                  <th>变动后</th>
                  <th>时间</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.version}>
                    <td>{row.kind}</td>
                    <td>{hgSimMoney(row.deltaMinor)}</td>
                    <td>{hgSimMoney(row.balanceAfterMinor)}</td>
                    <td>{hgSimTime(row.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>无可展示分录。</p>
        )}
        <HGSimPager
          cursor={cursor}
          next={data.nextCursor}
          loading={false}
          onPage={(value) =>
            this.loadDetail({
              type: "entries",
              card: detail.card,
              cursor: value,
            })
          }
        />
      </>
    );
  }

  renderDetail() {
    const { detail, detailError, busy } = this.state;
    if (!detail) return null;
    const title =
      detail.type === "entries"
        ? "卡流水"
        : detail.type === "approval"
        ? "银行审批详情"
        : `${hgBankKinds[detail.kind]}申请`;
    return (
      <HGModalPage
        visible
        title={title}
        onClose={this.closeDetail}
        closable={!busy}
        maskClosable={false}
      >
        <div className={`${styles.studio} ${styles.stack} ${sim.trade}`}>
          {detail.loading && <p role="status">正在读取审计数据…</p>}
          {detailError && <p role="alert">{detailError}</p>}
          {detail.type === "request" &&
            this.can(HG_PERMISSIONS.MALL_SIM_BANK_REQUEST) &&
            this.renderRequest(detail)}
          {detail.data &&
            (detail.type === "entries"
              ? this.renderEntries(detail)
              : this.renderApproval(detail.data))}
          {!detail.data && detailError && detail.type !== "request" && (
            <button
              className={styles.secondary}
              type="button"
              onClick={() => this.loadDetail(detail)}
            >
              重试读取
            </button>
          )}
        </div>
      </HGModalPage>
    );
  }

  render() {
    const { tab, status, loading, error, notice, policy, page, cursor } =
      this.state;
    const cards = tab === "cards";
    return (
      <section
        className={`${styles.studio} ${styles.surface} ${styles.stack} ${sim.trade}`}
      >
        <header>
          <h1>MLC 银行卡管理</h1>
          <p>仅处理人民币；任何余额或策略变更都须独立超管复核。</p>
        </header>
        <nav className={sim.bar} aria-label="MLC 银行卡视图">
          <button
            type="button"
            className={styles.secondary}
            aria-pressed={cards}
            onClick={() => this.filter({ tab: "cards" })}
          >
            卡与开户策略
          </button>
          <button
            type="button"
            className={styles.secondary}
            aria-pressed={!cards}
            onClick={() => this.filter({ tab: "approvals" })}
          >
            审批队列
          </button>
          <button
            type="button"
            className={styles.secondary}
            onClick={this.load}
          >
            刷新银行卡数据
          </button>
        </nav>
        {cards && policy && (
          <div className={styles.box}>
            <h2>开户策略</h2>
            <p>
              初始余额 {hgSimMoney(policy.initialMinor)} ·{" "}
              {policy.enabled ? "可开户" : "暂停开户"}
            </p>
            {this.can(HG_PERMISSIONS.MALL_SIM_BANK_REQUEST) && (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => this.openRequest("POLICY", policy)}
              >
                申请变更开户策略
              </button>
            )}
          </div>
        )}
        {cards ? (
          this.renderFilters()
        ) : (
          <label className={styles.field} htmlFor="hg-sim-bank-state">
            审批状态
            <HGDropdownSelector
              id="hg-sim-bank-state"
              value={status}
              options={Object.entries(hgBankStates).map(([value, label]) => ({
                value,
                label,
              }))}
              onChange={(value) => this.filter({ status: value || "PENDING" })}
            />
          </label>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {loading ? (
          <p role="status">正在读取银行数据…</p>
        ) : (
          page &&
          (page.items.length ? (
            cards ? (
              this.renderCards(page.items)
            ) : (
              this.renderApprovals(page.items)
            )
          ) : (
            <p>本页无符合条件的记录。</p>
          ))
        )}
        <HGSimPager
          cursor={cursor}
          next={page?.nextCursor}
          loading={loading}
          onPage={(value) => this.filter({ cursor: value })}
        />
        {this.renderDetail()}
      </section>
    );
  }
}

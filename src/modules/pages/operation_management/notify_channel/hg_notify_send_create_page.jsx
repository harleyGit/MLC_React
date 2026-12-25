import React from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector";
import HGInputPage from "../../../../components/hg_input/hg_input_page";
import { hgMessage as message } from "../../../../components/hg_message/hg_message_page";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page";
import HGTablePage from "../../../../components/hg_table/hg_table_page";
import { hgEvaluateAccess } from "../../../iam/hg_access_evaluator";
import { HGIAMContext } from "../../../iam/hg_iam_provider";
import { hgCurrentIAMUser } from "../../../iam/hg_iam_session";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes";
import styles from "./hg_notify_channel.module.css";
import HGNotifyChannelVM, {
  TEMPLATE_CATEGORY_LABELS,
} from "./hg_notify_channel_vm";
import {
  hgBuildSendCommand,
  hgDefaultSendVariables,
  hgValidateSendInput,
  hgValidateSendSchedule,
} from "./hg_notify_send_contract.js";

/** 初始发送草稿及弹窗状态；换账号时全部清空，不跨页保存接收人或变量。 */
const HG_EMPTY_SEND_STATE = {
  templates: [], // 当前页已取得的发布快照；空数组表示尚未读取或没有记录。
  templateCursor: "", // 下一页发布版游标；空字符串表示无更多记录。
  templatesLoading: false, // 查询模板时禁用下拉和刷新，等待当前页读取结束。
  sendForm: {
    templateId: "", // 已选模板 ID；空字符串表示未选择，不展示变量输入区。
    recipients: [], // 用户目录确认的接收人 {id,name}；仅提交 ID，最多 100 人。
    variables: {}, // 模板变量名到填写值的映射；切换模板时整体重置，避免跨模板串值。
    scheduleType: "immediate", // 默认立即发送；scheduled 表示定时，必须经另一管理员审批。
    scheduledAt: "", // 本地 datetime-local 值；空字符串表示未选择定时时刻。
  },
  recipientPickerOpen: false, // 仅点击选择接收人时打开弹窗，关闭不会发送通知。
  recipientRows: [], // 已加载的目录用户；仅保留 ID 与展示名，不保留联系方式。
  recipientCursor: "", // 下一页用户游标；空字符串表示没有可查询的下一页。
  recipientLoading: false, // 用户目录查询中，禁用重复翻页。
  recipientError: "", // 目录读取失败提示；空字符串表示无错误。
  recipientDraft: [], // 弹窗跨页暂存的选择；确认前不改变发送表单。
  sending: false, // 正在提交任务时预览弹窗禁止关闭。
  previewOpen: false, // 发送预览弹窗开关；确认后才持久化任务。
  lastTaskResult: "", // 最近一次任务受理文案；空字符串表示尚无已受理任务。
};

/** 独立创建通知任务：选择模板、指定接收人、预览并提交，不读取本人记录或审批队列。 */
export default class HGNotifySendCreatePage extends React.Component {
  static contextType = HGIAMContext; // 页面可用性由当前账号的 IAM 快照决定，最终授权在服务端。
  static defaultProps = {
    /** 运维布局注入的返回回调；缺省时不展示返回入口。 @type {(() => void)|undefined} */
    onBack: undefined,
  };

  state = {
    ...HG_EMPTY_SEND_STATE,
    dataOwner: hgCurrentIAMUser(), // 草稿所属账号；空字符串表示未登录。
  };

  hgMounted = false; // 卸载后不接受异步回写。
  hgOwner = this.state.dataOwner; // 同步记录账号切换，早于 React 状态提交。
  hgTemplateAutoLoaded = false; // 每次进入或切换账号只自动尝试读取一次模板。
  hgTemplateRequest = null; // 模板读取请求标记；null 表示没有在途读取。
  hgRecipientSequence = 0; // 用户目录请求代数；关窗、换账号或卸载后忽略旧响应。
  hgRequest = null; // 发送内容指纹与幂等键；结果未知时保留，修改内容或成功后清除。
  hgSendRequest = null; // 正在提交的请求标记；null 表示没有在途提交。

  componentDidMount() {
    this.hgMounted = true;
    window.addEventListener("hg:auth-changed", this.hgOnAuthChanged);
    window.addEventListener("storage", this.hgOnAuthChanged);
    this.hgOnAuthChanged();
    this.hgTryAutoLoadTemplates();
  }

  /** 等当前账号的 IAM 快照就绪后再首次读取发布版。 */
  componentDidUpdate() {
    this.hgTryAutoLoadTemplates();
  }

  componentWillUnmount() {
    this.hgMounted = false;
    window.removeEventListener("hg:auth-changed", this.hgOnAuthChanged);
    window.removeEventListener("storage", this.hgOnAuthChanged);
    this.hgInvalidateRequests();
  }

  /** 离开页面或切换账号时作废旧请求及重试键，不允许迟到响应回填草稿。 */
  hgInvalidateRequests = () => {
    this.hgTemplateAutoLoaded = false;
    this.hgTemplateRequest = null;
    this.hgRecipientSequence += 1;
    this.hgRequest = null;
    this.hgSendRequest = null;
  };

  hgOnAuthChanged = () => {
    const owner = hgCurrentIAMUser(); // 会话仅用于隔离草稿和请求，不作为授权依据。
    if (owner === this.hgOwner) return;
    this.hgOwner = owner;
    this.hgInvalidateRequests();
    this.setState({ ...HG_EMPTY_SEND_STATE, dataOwner: owner });
  };

  /** 只允许属于当前登录人的 IAM 快照授权发送页内操作。 */
  hgCan = (permission) => {
    const { dataOwner } = this.state; // 账号标记与草稿同时更新。
    const snapshot = this.context?.snapshot; // 权限尚未就绪时可能没有快照。
    return (
      this.context?.status === "ready" &&
      dataOwner !== "" &&
      dataOwner === this.hgOwner &&
      dataOwner === hgCurrentIAMUser() &&
      snapshot?.user_id === dataOwner &&
      hgEvaluateAccess(snapshot, { permission }).allowed
    );
  };

  /** 按钮触发的权限失败给出明确提示，不发起请求。 */
  hgRequire = (permission) => {
    if (this.hgCan(permission)) return true;
    message.warning(`当前账号没有 ${permission} 权限`);
    return false;
  };

  /** 仅当前挂载页和请求所属的登录人可接收异步结果。 */
  hgIsOwnerCurrent = (owner) =>
    this.hgMounted && owner === this.hgOwner && owner === hgCurrentIAMUser();

  /** 发送页自动查一次模板，无读取权限时由表单说明，失败后支持手动重试。 */
  hgTryAutoLoadTemplates = () => {
    if (
      this.hgTemplateAutoLoaded ||
      !this.hgCan(HG_PERMISSIONS.NOTIFICATION_SEND_CREATE)
    )
      return;
    this.hgTemplateAutoLoaded = true;
    return this.handleQueryTemplates({ silent: true });
  };

  /**
   * 刷新或按游标读取已发布模板；本地模式使用示例。silent 为 true 时只提示查询失败，
   * 游标为空表示刷新首页，非空时只追加选项，不改变已选模板。
   */
  handleQueryTemplates = async ({ silent = false, cursor = "" } = {}) => {
    if (
      !this.hgMounted ||
      this.hgTemplateRequest ||
      this.state.sending ||
      this.state.previewOpen
    )
      return;
    if (
      silent
        ? !this.hgCan(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ)
        : !this.hgRequire(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ)
    )
      return;
    if (!HGNotifyChannelVM.isRemote()) {
      const templates = HGNotifyChannelVM.buildDemoTemplates(); // 不请求远端模板。
      this.setState({ templates });
      if (!silent)
        message.success(`已加载 ${templates.length} 个示例模板（本地数据）`);
      return;
    }
    const request = { owner: this.hgOwner }; // 同步阻止重复读取，不采用旧账号的结果。
    this.hgTemplateRequest = request;
    this.setState({ templatesLoading: true });
    try {
      const { list: templates, nextCursor } =
        await HGNotifyChannelVM.fetchPublishedTemplates(cursor); // 发布快照及续页游标。
      if (
        this.hgTemplateRequest !== request ||
        !this.hgIsOwnerCurrent(request.owner)
      )
        return;
      if (cursor) {
        this.setState((state) => ({
          templates: [...state.templates, ...templates],
          templateCursor: nextCursor,
        }));
        return;
      }
      const selected = this.state.sendForm.templateId; // 未选择时不保留任何历史重试键。
      const previous = this.state.templates.find(
        (item) => item.templateId === selected
      ); // 刷新前的发布快照。
      const current = templates.find((item) => item.templateId === selected); // 同一模板的当前快照，可能未出现在首页。
      if (
        !previous ||
        !current ||
        previous.version !== current.version ||
        JSON.stringify(previous) !== JSON.stringify(current)
      )
        this.hgRequest = null;
      this.setState((state) => ({
        templates,
        templateCursor: nextCursor,
        sendForm:
          HGNotifyChannelVM.isSendable(current) &&
          previous?.version === current?.version
            ? state.sendForm
            : { ...state.sendForm, templateId: "", variables: {} },
      }));
      if (!silent)
        message.success(
          `已读取 ${templates.length} 个发布版${
            nextCursor ? "；可按需加载更多" : ""
          }`
        );
    } catch (error) {
      if (
        this.hgTemplateRequest === request &&
        this.hgIsOwnerCurrent(request.owner)
      )
        message.error(
          error?.message || (cursor ? "加载更多模板失败" : "已发布模板加载失败")
        );
    } finally {
      if (this.hgTemplateRequest === request) {
        this.hgTemplateRequest = null;
        this.setState({ templatesLoading: false });
      }
    }
  };

  /** 下一页仅沿用服务端返回的游标，空游标表示已到末页。 */
  hgLoadMoreTemplates = () => {
    const { templateCursor } = this.state;
    if (templateCursor)
      return this.handleQueryTemplates({ cursor: templateCursor });
  };

  /** 选择模板时只填入规则声明的合法默认变量，避免跨模板串值或误发示例内容。 */
  handleSelectTemplate = (templateId) => {
    if (templateId === this.state.sendForm.templateId) return;
    this.hgRequest = null;
    this.setState((state) => ({
      sendForm: {
        ...state.sendForm,
        templateId: templateId || "",
        variables: hgDefaultSendVariables(
          state.templates.find((item) => item.templateId === templateId)
        ),
      },
    }));
  };

  /** 更改发送时间等基础字段后，下一次提交须使用新的幂等键。 */
  changeSendForm = (field, value) => {
    this.hgRequest = null;
    this.setState((state) => ({
      sendForm: { ...state.sendForm, [field]: value },
    }));
  };

  /** 只更新对应变量名，不影响其他已填写的变量。 */
  changeVariable = (name, value) => {
    this.hgRequest = null;
    this.setState((state) => ({
      sendForm: {
        ...state.sendForm,
        variables: { ...state.sendForm.variables, [name]: value },
      },
    }));
  };

  /** 点击选择按钮后才读取用户目录；发送表单只接受经用户目录确认的 ID。 */
  hgOpenRecipientPicker = () => {
    if (
      this.state.sending ||
      this.state.previewOpen ||
      !this.hgRequire(HG_PERMISSIONS.USER_READ)
    )
      return;
    this.setState(
      (state) => ({
        recipientPickerOpen: true,
        recipientDraft: [...state.sendForm.recipients],
        recipientRows: [],
        recipientCursor: "",
        recipientError: "",
      }),
      () => this.hgLoadRecipients(true)
    );
  };

  /** 按需读取一页用户；刷新从首页重读，翻页使用当前续页游标。 */
  hgLoadRecipients = (refresh = false) => {
    if (
      !this.state.recipientPickerOpen ||
      this.state.recipientLoading ||
      (!refresh && !this.state.recipientCursor)
    )
      return;
    const sequence = ++this.hgRecipientSequence; // 关窗或切换账号后不采用旧数据。
    const owner = this.hgOwner; // 目录请求所属的管理员账号。
    const cursor = refresh ? "" : this.state.recipientCursor; // 空字符串请求首页。
    const hgIsCurrent = () =>
      this.hgIsOwnerCurrent(owner) &&
      this.state.recipientPickerOpen &&
      sequence === this.hgRecipientSequence;
    this.setState({ recipientLoading: true, recipientError: "" });
    return HGNotifyChannelVM.fetchRecipientUsers(cursor)
      .then((page) => {
        if (!hgIsCurrent()) return;
        this.setState((state) => ({
          recipientRows: refresh
            ? page.list
            : [...state.recipientRows, ...page.list],
          recipientCursor: page.nextCursor,
          recipientLoading: false,
        }));
      })
      .catch((error) => {
        if (hgIsCurrent())
          this.setState({
            recipientLoading: false,
            recipientError: error?.message || "用户列表加载失败",
          });
      });
  };

  /** 表格跨页多选只保存 ID 与展示名，最多 100 人；取消弹窗不提交草稿。 */
  hgChangeRecipientDraft = (keys, rows) => {
    if (keys.length > 100) {
      message.warning("一次最多选择 100 位接收用户");
      return;
    }
    this.setState((state) => ({
      recipientDraft: keys
        .map(
          (id) =>
            rows.find((item) => item.id === id) ||
            state.recipientDraft.find((item) => item.id === id)
        )
        .filter(Boolean),
    }));
  };

  /** 确认所选用户才写入发送表单；请求结果未知时不因无变化重置幂等键。 */
  hgConfirmRecipients = () => {
    const recipients = this.state.recipientDraft; // 本次确认的接收人，可能为空。
    if (
      JSON.stringify(recipients) !==
      JSON.stringify(this.state.sendForm.recipients)
    )
      this.hgRequest = null;
    this.setState((state) => ({ sendForm: { ...state.sendForm, recipients } }));
    this.hgCloseRecipientPicker();
  };

  /** 关闭弹窗并丢弃待选列表和过期请求，不影响已确认的收件人。 */
  hgCloseRecipientPicker = () => {
    this.hgRecipientSequence += 1;
    this.setState({
      recipientPickerOpen: false,
      recipientRows: [],
      recipientCursor: "",
      recipientError: "",
      recipientDraft: [],
      recipientLoading: false,
    });
  };

  /** 删除已确认的接收人；后续预览和提交都只读取剩余 ID。 */
  hgRemoveRecipient = (id) => {
    this.hgRequest = null;
    this.setState((state) => ({
      sendForm: {
        ...state.sendForm,
        recipients: state.sendForm.recipients.filter((item) => item.id !== id),
      },
    }));
  };

  /** 返回当前选中的可发送发布版；未选中或不可发送时返回 null。 */
  getSelectedTemplate = () => {
    const { templates, sendForm } = this.state; // 从已读取的发布快照解析选择，不查草稿。
    return (
      templates.find(
        (item) =>
          item.templateId === sendForm.templateId &&
          HGNotifyChannelVM.isSendable(item)
      ) || null
    );
  };

  /** 返回首个校验错误，空字符串表示通过；校验规则沿用服务端发送契约。 */
  validateSendForm = () => {
    const { sendForm } = this.state; // 当前管理员填写的接收人、变量和发送时间。
    const template = this.getSelectedTemplate(); // 未选模板时由契约给出提示。
    return (
      hgValidateSendInput(
        template,
        sendForm.recipients.map((item) => item.id),
        sendForm.variables
      ) || hgValidateSendSchedule(sendForm.scheduleType, sendForm.scheduledAt)
    );
  };

  /** 打开预览弹窗；校验失败仅提示，不产生任何请求。 */
  handlePreviewSend = () => {
    if (!this.hgRequire(HG_PERMISSIONS.NOTIFICATION_SEND_CREATE)) return;
    const error = this.validateSendForm(); // 非空时给出当前最先需要修正的字段。
    if (error) {
      message.warning(error);
      return;
    }
    this.setState({ previewOpen: true });
  };

  /** 关闭预览弹窗；提交中禁止关闭，避免任务创建状态与界面不一致。 */
  closePreview = () => {
    if (!this.state.sending) this.setState({ previewOpen: false });
  };

  /** 按现有 HGCommand 协议构造请求，接收人只传 ID，不传展示名。 */
  buildSendPayload = () => {
    const { sendForm } = this.state; // 与预览共用的已确认表单。
    const template = this.getSelectedTemplate(); // 调用前须通过模板与表单校验。
    return hgBuildSendCommand(
      template,
      sendForm.recipients.map((item) => item.id),
      sendForm.variables,
      sendForm.scheduleType,
      sendForm.scheduledAt
    );
  };

  /** 确认发送：本地模式只展示结果，真实任务在提交受理后回显 ID。 */
  submitSendTask = async () => {
    if (
      !this.hgMounted ||
      this.hgSendRequest ||
      !this.hgRequire(HG_PERMISSIONS.NOTIFICATION_SEND_CREATE)
    )
      return;
    const validation = this.validateSendForm(); // 提交前复核，失败不创建任务。
    if (validation) {
      message.warning(validation);
      return;
    }
    const payload = this.buildSendPayload(); // 既有发送指令，也是幂等键绑定的内容。
    if (!HGNotifyChannelVM.isRemote()) {
      const result = HGNotifyChannelVM.buildSendDemoResult(payload); // 本地生成，不写服务端。
      this.setState({
        previewOpen: false,
        lastTaskResult: `任务 ${result.taskId} 已创建（示例数据）：状态 ${result.status}，预计接收 ${result.estimatedRecipients} 人`,
      });
      message.success("发送任务已提交（示例数据），Worker 将在后台异步投递");
      return;
    }
    const fingerprint = JSON.stringify(payload); // 相同内容重试复用同一幂等键。
    if (!this.hgRequest || this.hgRequest.fingerprint !== fingerprint) {
      this.hgRequest = {
        fingerprint,
        requestId: `send-${crypto.randomUUID()}`,
      };
    }
    const request = { owner: this.hgOwner }; // 防止重复提交，旧请求也不能解除当前提交锁。
    this.hgSendRequest = request;
    this.setState({ sending: true });
    const hgIsCurrent = () =>
      this.hgSendRequest === request && this.hgIsOwnerCurrent(request.owner);
    try {
      const result =
        (await HGNotifyChannelVM.createSendTask({
          ...payload,
          requestId: this.hgRequest.requestId,
        })) || {}; // 成功只代表受理，不代表送达。
      if (!hgIsCurrent()) return;
      this.hgRequest = null;
      this.setState({
        previewOpen: false,
        lastTaskResult: `任务 ${result.taskId || "--"} 已受理：${
          result.status || "pending"
        }，共 ${result.estimatedRecipients ?? payload.userIds.length} 人`,
      });
      message.success(
        result.status === "pending_approval"
          ? "任务已保存，须由另一名授权管理员审批后才能投递"
          : "任务已持久化；pending 不代表通知已送达"
      );
    } catch (error) {
      if (hgIsCurrent())
        message.error(
          error?.message || "请求结果未知，请保持当前内容重试（复用同一幂等键）"
        );
    } finally {
      if (this.hgSendRequest === request) {
        this.hgSendRequest = null;
        this.setState({ sending: false });
      }
    }
  };

  /** 已确认的接收人逐行展示；无接收人时保留选择入口，不渲染空表格。 */
  renderAudienceFields = () => {
    const { sendForm, sending, previewOpen } = this.state; // 预览和提交期间不允许修改已选用户。
    const hasRecipients = sendForm.recipients.length > 0; // 已选择时展示人数与移除操作。
    return (
      <div className={styles.fullField}>
        <div className={styles.sendToolbar}>
          <strong>
            {hasRecipients
              ? `接收用户（${sendForm.recipients.length}/100）`
              : "接收用户"}
          </strong>
          <HGButtonPage
            disabled={sending || previewOpen}
            onClick={this.hgOpenRecipientPicker}
          >
            {hasRecipients ? "追加接收用户" : "选择接收用户"}
          </HGButtonPage>
          {!hasRecipients ? (
            <span className={styles.fieldHint}>
              尚未选择接收用户；仅可选择目录中 1–100 位明确用户。
            </span>
          ) : null}
        </div>
        {hasRecipients ? (
          <>
            <HGTablePage
              rowKey="id"
              pagination={false}
              dataSource={sendForm.recipients}
              columns={[
                {
                  title: "接收用户（用户名 + 用户 ID）",
                  dataIndex: "name",
                  render: (name, row) => `${name}（${row.id}）`,
                },
                {
                  title: "操作",
                  dataIndex: "id",
                  render: (id) => (
                    <HGButtonPage
                      size="small"
                      disabled={sending || previewOpen}
                      onClick={() => this.hgRemoveRecipient(id)}
                    >
                      移除
                    </HGButtonPage>
                  ),
                },
              ]}
            />
            <span className={styles.fieldHint}>
              仅选择用户目录中的现有用户；不会按角色、分群或全站发送。
            </span>
          </>
        ) : null}
      </div>
    );
  };

  /** 目录弹窗只展示公开用户名和业务 user_id，跨页选择须确认后才写入表单。 */
  renderRecipientPicker = () => {
    if (!this.state.recipientPickerOpen) return null;
    const {
      recipientRows,
      recipientDraft,
      recipientLoading,
      recipientError,
      recipientCursor,
    } = this.state; // 当前目录查询状态和暂存选择，不等于已确认收件人。
    return (
      <HGModalPage
        visible
        title="选择接收用户"
        size="large"
        onClose={this.hgCloseRecipientPicker}
        footer={
          <>
            <HGButtonPage onClick={this.hgCloseRecipientPicker}>
              取消
            </HGButtonPage>
            <HGButtonPage type="primary" onClick={this.hgConfirmRecipients}>
              确认选择（{recipientDraft.length}/100）
            </HGButtonPage>
          </>
        }
      >
        <p className={styles.fieldHint}>
          多选后确认；跨页已选用户会保留。此操作不会发送通知。
        </p>
        {recipientError ? (
          <p role="alert">
            {recipientError}{" "}
            <HGButtonPage onClick={() => this.hgLoadRecipients(true)}>
              重试
            </HGButtonPage>
          </p>
        ) : null}
        <HGTablePage
          rowKey="id"
          pagination={false}
          loading={recipientLoading}
          dataSource={recipientRows}
          rowSelection={{
            type: "checkbox",
            selectedRowKeys: recipientDraft.map((item) => item.id),
            onChange: this.hgChangeRecipientDraft,
          }}
          columns={[
            { title: "用户名", dataIndex: "name" },
            { title: "用户 ID", dataIndex: "id" },
          ]}
        />
        {recipientCursor ? (
          <HGButtonPage
            loading={recipientLoading}
            onClick={() => this.hgLoadRecipients()}
          >
            加载更多用户
          </HGButtonPage>
        ) : null}
        {recipientDraft.length ? (
          <p className={styles.fieldHint}>
            已选择：
            {recipientDraft
              .map((item) => `${item.name}（${item.id}）`)
              .join("、")}
          </p>
        ) : null}
      </HGModalPage>
    );
  };

  /** 展示模板原文和填入当前变量的文案；无变量默认值时保留占位符。 */
  renderSelectedTemplate = (template) => {
    const rendered = HGNotifyChannelVM.renderTemplate(
      template,
      this.state.sendForm.variables
    ); // 本地预览文案，实际发送由服务端渲染。
    return (
      <section className={styles.templateSummary} aria-label="已选择模板内容">
        <strong>
          {template.templateName} · {template.templateCode} · v
          {template.version}
        </strong>
        <span>标题模板：{template.titleTemplate}</span>
        <span>正文模板：{template.bodyTemplate}</span>
        <span>发送标题：{this.renderPreviewText(rendered.title)}</span>
        <span>发送正文：{this.renderPreviewText(rendered.content)}</span>
        <span className={styles.fieldHint}>
          变量未声明默认值时请填写后再预览；最终内容仍由服务端校验和渲染。
        </span>
      </section>
    );
  };

  /** 只为 variablesSchema 中声明的变量生成输入项，切换模板时不复用旧输入。 */
  renderVariableFields = (template) => {
    const schemaEntries = Object.entries(template.variablesSchema || {}); // 无白名单字段时不展示输入区。
    if (!schemaEntries.length) return null;
    const { sendForm } = this.state; // 每个变量以当前填写值为准，缺省显示空输入框。
    return (
      <div
        key={`variables-${template.templateId}`}
        className={styles.fullField}
      >
        <span className={styles.fieldGroupTitle}>
          模板变量（按白名单声明填写）
        </span>
        <div className={styles.variableGrid}>
          {schemaEntries.map(([name, rule]) => (
            <label key={name}>
              {name}
              {rule.required ? "（必填）" : "（可选）"}
              <HGInputPage
                value={sendForm.variables[name] ?? ""}
                maxLength={rule.max_length || 256}
                onChange={(event) =>
                  this.changeVariable(name, event.target.value)
                }
              />
              <span className={styles.fieldHint}>
                纯文本 · 最长 {rule.max_length || 256} 字符
              </span>
            </label>
          ))}
        </div>
        <span className={styles.fieldHint}>
          变量值对所有接收人相同；目前不读取或合并用户昵称等个人资料。请勿填写密码、验证码或令牌。
        </span>
      </div>
    );
  };

  /** 发送通知任务卡片：选择发布版、指定用户、填写变量并设定发送时间。 */
  renderSendSection = () => {
    const {
      templates,
      templatesLoading,
      sendForm,
      lastTaskResult,
      sending,
      previewOpen,
      templateCursor,
    } = this.state; // 表单及当前模板查询状态，查询或提交中限制会破坏预览的操作。
    const template = this.getSelectedTemplate(); // 必须选中可发送版本才能预览。
    const sendableCount = templates.filter(HGNotifyChannelVM.isSendable).length; // 仅符合站内发送约束的专用发布版可选。
    const generalCount = templates.filter(
      (item) => item.publicationStatus === "published_general"
    ).length; // 通用发布版可查看但不可直接创建发送任务。
    const templateOptions = templates.map((item) => {
      const sendable = HGNotifyChannelVM.isSendable(item); // 不隐藏无发送资格的发布记录。
      const reason = // 不可发送选项需解释下一步或限制。
        item.publicationStatus === "published_general"
          ? "仅通用发布，需复核发布供站内发送"
          : "不符合站内发送要求";
      return {
        value: item.templateId,
        label: `${item.titleTemplate}（${item.templateCode} · v${
          item.version
        }）${sendable ? "" : `（${reason}）`}`,
        disabled: !sendable,
      };
    });
    const templatePlaceholder = templatesLoading // 区分读取中、已有可选模板和暂无可选模板。
      ? "正在读取模板…"
      : sendableCount
      ? "选择已发布站内模板"
      : "暂无可发送模板，可刷新或前往「模板复核发布」";
    return (
      <HGCardPage
        title="发送通知任务"
        extra={
          <span className={styles.cardExtraText}>
            仅选择当前已发布的纯站内模板，投递 1–100
            位明确用户；营销与定时任务需另一人审批
          </span>
        }
      >
        {template ? this.renderSelectedTemplate(template) : null}
        <div className={styles.sendGrid}>
          <label className={styles.fullField}>
            通知模板（单选）
            <div className={styles.templatePickerRow}>
              <HGDropdownSelector
                className={styles.templateSelect}
                value={sendForm.templateId || undefined}
                options={templateOptions}
                disabled={templatesLoading || sending || previewOpen}
                placeholder={templatePlaceholder}
                onChange={(value) => this.handleSelectTemplate(value)}
              />
              <HGButtonPage
                size="small"
                loading={templatesLoading}
                disabled={sending || previewOpen}
                onClick={() => this.handleQueryTemplates()}
              >
                刷新模板
              </HGButtonPage>
              {templateCursor ? (
                <HGButtonPage
                  size="small"
                  loading={templatesLoading}
                  onClick={this.hgLoadMoreTemplates}
                >
                  加载更多
                </HGButtonPage>
              ) : null}
            </div>
            <span className={styles.fieldHint}>
              {templatesLoading
                ? "正在读取服务端模板…"
                : templates.length
                ? `已读取 ${
                    templates.length
                  } 个模板，符合发送要求 ${sendableCount} 个；${
                    generalCount
                      ? `其中 ${generalCount} 个仅通用发布，符合站内发送要求的版本可在「模板复核发布」处理；`
                      : ""
                  }不可发送的模板已标注原因。`
                : !this.hgCan(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ)
                ? `当前账号缺少 ${HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ} 权限，无法读取已发布模板；请申请授权。`
                : "尚未读取到模板，可点击“刷新模板”重试。"}
            </span>
          </label>
          <label>
            发送时间
            <HGDropdownSelector
              value={sendForm.scheduleType}
              options={[
                { value: "immediate", label: "立即发送" },
                { value: "scheduled", label: "定时发送（需审批）" },
              ]}
              onChange={(value) => this.changeSendForm("scheduleType", value)}
            />
          </label>
          {sendForm.scheduleType === "scheduled" ? (
            <label>
              定时发送时间（本地时间，未来 30 天内）
              <input
                className={styles.datetimeInput}
                type="datetime-local"
                value={sendForm.scheduledAt}
                onChange={(event) =>
                  this.changeSendForm("scheduledAt", event.target.value)
                }
              />
            </label>
          ) : null}
          {this.renderAudienceFields()}
          {template ? this.renderVariableFields(template) : null}
        </div>

        <div className={styles.sendActions}>
          <HGButtonPage
            type="primary"
            disabled={!template}
            onClick={this.handlePreviewSend}
          >
            预览并确认发送
          </HGButtonPage>
          {lastTaskResult ? (
            <span className={styles.taskResult}>{lastTaskResult}</span>
          ) : null}
        </div>
      </HGCardPage>
    );
  };

  /** 未填写的 {{name}} 变量保留占位并高亮，必填项在预览前校验。 */
  renderPreviewText = (text) =>
    String(text)
      .split(/(\{\{\s*[a-zA-Z_][a-zA-Z0-9_]*\s*\}\})/g)
      .map((part, index) =>
        /^\{\{\s*[a-zA-Z_][a-zA-Z0-9_]*\s*\}\}$/.test(part) ? (
          <mark key={index} className={styles.previewVar}>
            {part}
          </mark>
        ) : (
          part
        )
      );

  /** 消息中心展示文案，并说明审批要求；仅确认按钮提交任务。 */
  renderSendPreviewModal = () => {
    const { previewOpen, sendForm, sending } = this.state; // 提交期间保持本次预览可见。
    if (!previewOpen) return null;
    const template = this.getSelectedTemplate(); // 无有效发布版时不允许确认。
    if (!template) return null;
    const payload = this.buildSendPayload(); // 预览使用与提交一致的接收人数量。
    const rendered = HGNotifyChannelVM.renderTemplate(
      template,
      sendForm.variables
    ); // 浏览器预览，不代表服务端最终内容。
    return (
      <HGModalPage
        visible
        title="发送预览与确认"
        size="large"
        closable={!sending}
        onClose={this.closePreview}
        footer={
          <>
            <HGButtonPage disabled={sending} onClick={this.closePreview}>
              取消
            </HGButtonPage>
            <HGButtonPage
              type="primary"
              loading={sending}
              onClick={this.submitSendTask}
            >
              确认发送
            </HGButtonPage>
          </>
        }
      >
        <div className={styles.warningBar}>
          发送后无法撤回已入箱的通知；请确认接收人和文案均已审核。
        </div>
        <div className={styles.previewCard}>
          <div className={styles.previewHead}>
            <span className={styles.previewCategory}>
              {TEMPLATE_CATEGORY_LABELS[template.category] || template.category}
            </span>
            <span className={styles.previewTime}>
              {sendForm.scheduleType === "scheduled"
                ? sendForm.scheduledAt.replace("T", " ")
                : "立即发送"}
            </span>
          </div>
          <h4 className={styles.previewTitle}>
            {this.renderPreviewText(rendered.title)}
          </h4>
          <p className={styles.previewBody}>
            {this.renderPreviewText(rendered.content)}
          </p>
          <span className={styles.previewFoot}>MLC 平台官方通知</span>
        </div>
        <ul className={styles.previewMeta}>
          <li>
            模板：{template.templateName}（{template.templateCode} · v
            {template.version}）
          </li>
          <li>投递渠道：{template.channels.join(" + ") || "未声明"}</li>
          <li>接收范围：指定用户（{payload.userIds.length} 人）</li>
          <li>
            发送方式：
            {sendForm.scheduleType === "scheduled"
              ? `定时 ${sendForm.scheduledAt.replace("T", " ")}（本地时间）`
              : "立即投递"}
            ；仅站内信
          </li>
          <li>
            审批：
            {template.category === "marketing" ||
            sendForm.scheduleType === "scheduled"
              ? "需另一名管理员批准后才会调度"
              : "模板已发布，系统类任务创建后直接调度"}
          </li>
        </ul>
        <p className={styles.formFooter}>
          预览由浏览器本地渲染，正式内容以服务端为准；网络结果不明时保留本次幂等键重试。
        </p>
      </HGModalPage>
    );
  };

  render() {
    if (!this.hgCan(HG_PERMISSIONS.NOTIFICATION_SEND_CREATE)) return null;
    return (
      <div className={`${styles.container} ${styles.sendPage}`}>
        {this.props.onBack ? (
          <HGButtonPage
            className={styles.sendPageAction}
            disabled={this.state.sending}
            onClick={this.props.onBack}
          >
            返回发送通知
          </HGButtonPage>
        ) : null}
        {this.renderSendSection()}
        {this.renderRecipientPicker()}
        {this.renderSendPreviewModal()}
      </div>
    );
  }
}

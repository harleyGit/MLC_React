import React from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import { hgMessage as message } from "../../../../components/hg_message/hg_message_page";
import {
  hgTableColumns,
  hgTableProps,
} from "../../../../components/hg_table/hg_table_contract.js";
import HGTablePage from "../../../../components/hg_table/hg_table_page";
import { hgEvaluateAccess } from "../../../iam/hg_access_evaluator";
import { HGIAMContext } from "../../../iam/hg_iam_provider";
import { hgCurrentIAMUser } from "../../../iam/hg_iam_session";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes";
import styles from "./hg_notify_channel.module.css";
import HGNotifyChannelVM from "./hg_notify_channel_vm";
import { hgIsSendPublishCandidate } from "./hg_notify_send_contract.js";

/** 挂载或换账号时的列表初始态；所有更新替换数组，不改写共享默认值。 */
const HG_EMPTY_PUBLISH_LIST = {
  templates: [], // 已加载的最新模板快照；空数组表示尚未加载或没有记录。
  nextCursor: "", // 服务端下一页游标；空字符串表示没有下一页。
  loading: false, // 是否读取列表；刷新、翻页和发布不并行。
  loadError: "", // 列表失败保留原记录；空字符串表示无错误。
  publishingId: "", // 当前提交的模板 ID；空字符串表示没有发布请求。
};

/** 复核标题、正文、变量和版本；发布仅使模板可用于站内发送，不创建发送任务。 */
export default class HGNotifyTemplatePublishPage extends React.Component {
  static contextType = HGIAMContext; // 登录会话的 IAM 展示快照；接口授权仍由服务端判定。

  state = {
    ...HG_EMPTY_PUBLISH_LIST,
    owner: hgCurrentIAMUser(), // 列表所属的账号；空字符串为无有效登录，不读取或展示记录。
  };

  hgOwner = this.state.owner; // 同步追踪账号事件，防止同一批更新中遗漏切换。
  hgPending = null; // 当前列表或发布请求标记；null 表示空闲，换账号或卸载时作废。
  hgAutoLoaded = false; // 当前挂载与账号是否已自动读取首屏；失败时由用户主动重试。

  componentDidMount() {
    window.addEventListener("hg:auth-changed", this.hgOnAuthChanged);
    window.addEventListener("storage", this.hgOnAuthChanged);
    this.hgOnAuthChanged();
    this.hgTryAutoLoad();
  }

  componentDidUpdate() {
    this.hgTryAutoLoad();
  }

  componentWillUnmount() {
    window.removeEventListener("hg:auth-changed", this.hgOnAuthChanged);
    window.removeEventListener("storage", this.hgOnAuthChanged);
    this.hgPending = null;
    this.hgAutoLoaded = false;
  }

  /** 换账号时同时清除游标、文案和请求标记，旧响应不得回填。 */
  hgOnAuthChanged = () => {
    const owner = hgCurrentIAMUser(); // 当前 JWT 的账号标识，仅用于隔离页面状态。
    if (owner === this.hgOwner) return;
    this.hgOwner = owner;
    this.hgPending = null;
    this.hgAutoLoaded = false;
    this.setState({ ...HG_EMPTY_PUBLISH_LIST, owner });
  };

  /** 仅读取与本页数据所属账号一致的有效 IAM 快照。 */
  hgCan = (permission) => {
    const snapshot = this.context?.snapshot; // 授权未就绪时没有可用快照。
    const { owner } = this.state; // 数据归属与列表一起切换，避免旧记录在新会话中渲染。
    return (
      this.context?.status === "ready" &&
      owner !== "" &&
      owner === hgCurrentIAMUser() &&
      snapshot?.user_id === owner &&
      hgEvaluateAccess(snapshot, { permission }).allowed
    );
  };

  /** IAM 就绪后自动加载一次；本地示例模式没有复核数据，也不访问接口。 */
  hgTryAutoLoad = () => {
    if (
      this.hgAutoLoaded ||
      !HGNotifyChannelVM.isRemote() ||
      !this.hgCan(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ)
    )
      return;
    this.hgAutoLoaded = true;
    this.hgLoadTemplates();
  };

  /** 只接纳仍属于当前账号及页面的请求；身份标记也区分切出再切回。 */
  hgIsCurrentRequest = (request) =>
    this.hgPending === request && request.owner === hgCurrentIAMUser();

  /** 刷新重读首屏，继续加载沿用服务端游标；某页没有符合项不意味着没有下一页。 */
  hgLoadTemplates = async (append = false) => {
    if (
      this.hgPending ||
      !HGNotifyChannelVM.isRemote() ||
      !this.hgCan(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ)
    )
      return;
    const cursor = append ? this.state.nextCursor : ""; // 首屏不传游标。
    if (append && !cursor) return;
    const request = { owner: this.state.owner }; // 独占请求标记，防止同步重复点击。
    this.hgPending = request;
    this.setState({ loading: true, loadError: "" });
    try {
      // 复核使用最新快照（默认接口），不是发送选择器的已发布快照。
      const page = await HGNotifyChannelVM.fetchTemplates(undefined, cursor);
      if (!this.hgIsCurrentRequest(request)) return;
      this.setState((state) => ({
        templates: append ? [...state.templates, ...page.list] : page.list,
        nextCursor: page.nextCursor,
      }));
    } catch (error) {
      if (this.hgIsCurrentRequest(request))
        this.setState({
          loadError: error?.message || "待复核模板加载失败，请重试",
        });
    } finally {
      if (this.hgPending === request) {
        this.hgPending = null;
        this.setState({ loading: false });
      }
    }
  };

  /** 按表格所见版本提交；服务端核对当前版本与自审资格，失败后保留原行供核对。 */
  hgPublishTemplate = async (template) => {
    if (
      this.hgPending ||
      !HGNotifyChannelVM.isRemote() ||
      !this.hgCan(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ) ||
      !this.hgCan(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_PUBLISH) ||
      !this.state.templates.includes(template) ||
      !hgIsSendPublishCandidate(template)
    )
      return;
    const owner = this.state.owner; // 确认期间如果会话变化，不使用新账号提交该操作。
    if (
      !window.confirm(
        `确认发布模板 ${template.templateName} v${template.version} 供站内发送？仅超级管理员可自审，其他账号须另一人复核。`
      ) ||
      owner !== hgCurrentIAMUser()
    )
      return;

    const request = { owner }; // 同一时间只发布一行，结果未返回前禁止重复提交。
    this.hgPending = request;
    this.setState({ publishingId: template.templateId });
    try {
      await HGNotifyChannelVM.publishTemplate(
        template.templateId,
        template.version
      );
      if (!this.hgIsCurrentRequest(request)) return;
      // 发布已成功；即使随后刷新失败，也不再提供对同一行的发布操作。
      this.setState((state) => ({
        templates: state.templates.filter(
          (item) => item.templateId !== template.templateId
        ),
      }));
      message.success("模板已发布，可在「发送通知」中选用");
    } catch (error) {
      if (this.hgIsCurrentRequest(request))
        message.error(error?.message || "发布失败，请核对模板版本和创建人");
      return;
    } finally {
      if (this.hgPending === request) {
        this.hgPending = null;
        this.setState({ publishingId: "" });
      }
    }
    return this.hgLoadTemplates();
  };

  /** 表格中按原文展示模板，保留换行；变量只显示声明名，不渲染或执行模板。 */
  hgGetColumns = (canPublish) =>
    hgTableColumns([
      {
        title: "模板",
        dataIndex: "templateName",
        minWidth: 140,
        align: "left",
        render: (name, item) => (
          <div className={styles.publishCell}>
            <strong>{name}</strong>
            <span className={styles.publishHint}>{item.templateCode}</span>
          </div>
        ),
      },
      {
        title: "版本",
        dataIndex: "version",
        width: 72,
        render: (version) => `v${version}`,
      },
      {
        title: "状态",
        dataIndex: "publicationStatus",
        width: 144,
        render: (status) =>
          status === "published_general"
            ? "仅通用发布，尚不可发送"
            : "待复核草稿",
      },
      {
        title: "模板文案",
        key: "copy",
        minWidth: 220,
        align: "left",
        render: (_, item) => (
          <div className={styles.publishCell}>
            <strong>{item.titleTemplate}</strong>
            <span>{item.bodyTemplate}</span>
            <span className={styles.publishHint}>
              变量声明：
              {Object.keys(item.variablesSchema || {}).join("、") || "无"}
            </span>
          </div>
        ),
      },
      {
        title: "操作",
        key: "actions",
        width: 168,
        render: (_, item) =>
          canPublish ? this.renderPublishAction(item) : "—",
      },
    ]);

  /** 发布中仅当前行转为加载态，其他行和列表操作也暂时不可用。 */
  renderPublishAction = (template) => {
    const { loading, publishingId } = this.state; // 读取列表时不允许对可能过期的版本操作。
    return (
      <HGButtonPage
        size="small"
        type="primary"
        disabled={loading || Boolean(publishingId)}
        loading={publishingId === template.templateId}
        onClick={() => this.hgPublishTemplate(template)}
      >
        {template.publicationStatus === "published_general"
          ? "复核发布供站内发送"
          : "复核并发布"}
      </HGButtonPage>
    );
  };

  /** 表头刷新重置游标，继续加载按钮保留原服务端游标；复核权限不足时仅展示详情。 */
  renderPublishSection = () => {
    const { templates, nextCursor, loading, loadError, publishingId } =
      this.state; // 当前账号的列表和操作进度。
    const remote = HGNotifyChannelVM.isRemote(); // 本地模式不提供任何写操作。
    const canPublish =
      remote && this.hgCan(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_PUBLISH); // 读取权限不蕴含发布权限。
    const candidates = templates.filter(hgIsSendPublishCandidate); // 仅在当前已加载的快照中筛选；分页仍以原游标为准。
    return (
      <HGCardPage
        title="查询通知模板"
        extra={
          remote ? (
            <HGButtonPage
              size="small"
              loading={loading}
              disabled={Boolean(publishingId)}
              onClick={() => this.hgLoadTemplates()}
            >
              刷新模板
            </HGButtonPage>
          ) : null
        }
      >
        <p className={styles.publishHint}>
          {remote
            ? "仅可发布符合要求的最新站内纯文本版本；仅超级管理员可自审。发布模板不会发送通知。"
            : "本地示例模式不开放模板复核发布。"}
        </p>
        {remote && !canPublish ? (
          <p className={styles.publishHint}>
            当前账号仅可查看，发布需要{" "}
            {HG_PERMISSIONS.NOTIFICATION_TEMPLATE_PUBLISH} 权限。
          </p>
        ) : null}
        {loadError ? (
          <p role="alert" className={styles.publishError}>
            {loadError}
          </p>
        ) : null}
        {!loading && !loadError && !candidates.length && remote ? (
          <p
            role="status"
            className={styles.publishHint}
          >
            <span className={styles.publishWarning}>
              用于后台查看模板文案、版本和发布状态，供编辑和复核。它既包含草稿，也包含已发布模板，不查历史版本，也不会发送通知。
            </span>
            <br />
            已加载的记录中没有待复核的站内模板{nextCursor ? "，可继续加载" : ""}
            。
          </p>
        ) : null}
        <HGTablePage
          {...hgTableProps({
            rowKey: "templateId",
            columns: this.hgGetColumns(canPublish),
            dataSource: candidates,
            loading,
            fillHeight: false,
            pagination: false,
          })}
        />
        {nextCursor ? (
          <div className={styles.publishPagination}>
            <HGButtonPage
              loading={loading}
              disabled={Boolean(publishingId)}
              onClick={() => this.hgLoadTemplates(true)}
            >
              加载更多待复核模板
            </HGButtonPage>
          </div>
        ) : null}
      </HGCardPage>
    );
  };

  render() {
    if (this.context?.status !== "ready") return null;
    return this.hgCan(HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ) ? (
      this.renderPublishSection()
    ) : (
      <p role="alert">当前会话没有读取通知模板的权限。</p>
    );
  }
}

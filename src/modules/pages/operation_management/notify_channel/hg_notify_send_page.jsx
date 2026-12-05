import React from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import HGEmptyState from "../../../../components/hg_empty_state/hg_empty_state";
import HGInputPage from "../../../../components/hg_input/hg_input_page";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page";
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
import HGNotifyChannelVM, {
  HG_NOTIFY_TASK_PAGE_SIZE,
} from "./hg_notify_channel_vm";

/** 本人记录只保存最近 100 页的入口游标，不缓存前页记录。 */
const HG_TASK_CURSOR_HISTORY_LIMIT = 100;

/** 这些任务仍有未完成的投递；后端会再次核对状态和所有权。 */
const HG_TASK_CANCELLABLE_STATUSES = new Set([
  "pending",
  "queued",
  "leased",
  "pending_approval",
]);

/** 本人记录与进度弹窗的初始状态，切换账号时整体清空。 */
const HG_EMPTY_TASK_RECORDS = {
  tasks: [], // 当前页的任务摘要；不包含接收人或变量。
  taskCursors: [""], // 可返回页的入口游标；空字符串是首页。
  taskCursorBase: 0, // 当前保留的第一条游标对应的零基页码。
  taskPageIndex: 0, // 当前页的零基页码，对表格传入时加一。
  taskCursor: "", // 服务端返回的续页游标；空字符串表示没有下一页。
  tasksLoaded: false, // 至少成功读取过一次后才展示“暂无记录”。
  tasksLoading: false, // 查询任一页时暂时禁止翻页。
  taskListError: "", // 列表读取失败提示；空字符串表示无错误。
  taskModalOpen: false, // 仅由查看进度操作打开弹窗。
  taskIdInput: "", // 弹窗内查询的任务 ID；空字符串表示未输入。
  task: null, // 服务端任务详情；null 表示尚未取得。
  taskLoading: false, // 当前任务详情读取中。
  taskError: "", // 查询或取消失败提示；空字符串表示无错误。
  taskCancelling: false, // 取消剩余投递请求中，不允许关闭弹窗或切换任务。
};

/** 发送通知入口负责本人记录查询和进度，创建任务通过独立页面完成。 */
export default class HGNotifySendPage extends React.Component {
  static contextType = HGIAMContext; // 当前账号的权限用于决定可查询、取消或进入创建页。
  static defaultProps = {
    /** 运维布局注入的子页跳转；缺省时不展示创建入口。 @type {((key: string) => void)|undefined} */
    pushPage: undefined,
  };

  state = {
    ...HG_EMPTY_TASK_RECORDS,
    dataOwner: hgCurrentIAMUser(), // 当前记录所属账号；空字符串表示没有有效会话。
  };

  hgOwner = this.state.dataOwner; // 同步标记当前登录人，早于列表状态切换。
  hgMounted = false; // 卸载后不接受查询或取消结果。
  hgTasksRequest = null; // 当前列表请求标记；null 表示可发起新的查询。
  hgTaskRequest = null; // 当前详情请求标记；关窗、换任务或切账号时作废。
  hgTaskCancelRequest = null; // 取消请求的同步锁；null 表示没有在途取消。

  componentDidMount() {
    this.hgMounted = true;
    window.addEventListener("hg:auth-changed", this.hgOnAuthChanged);
    window.addEventListener("storage", this.hgOnAuthChanged);
    this.hgOnAuthChanged();
    this.hgTryAutoLoadTasks();
  }

  /** 首次进入及返回本页时，等待 IAM 就绪后自动读取最新记录。 */
  componentDidUpdate() {
    this.hgTryAutoLoadTasks();
  }

  componentWillUnmount() {
    this.hgMounted = false;
    window.removeEventListener("hg:auth-changed", this.hgOnAuthChanged);
    window.removeEventListener("storage", this.hgOnAuthChanged);
    this.hgInvalidateTaskRequests();
  }

  /** 当前列表、详情或取消的响应不能回填已离开的页面或另一账号。 */
  hgInvalidateTaskRequests = () => {
    this.hgTasksRequest = null;
    this.hgTaskRequest = null;
    this.hgTaskCancelRequest = null;
  };

  hgOnAuthChanged = () => {
    const owner = hgCurrentIAMUser(); // 账号切换时不复用原列表及游标。
    if (owner === this.hgOwner) return;
    this.hgOwner = owner;
    this.hgInvalidateTaskRequests();
    this.setState({ ...HG_EMPTY_TASK_RECORDS, dataOwner: owner });
  };

  /** 只按当前登录人的 IAM 快照展示记录和操作，真正的授权与所有权由服务端复核。 */
  hgCan = (permission) => {
    const { dataOwner } = this.state; // 身份标记和当前列表同时更新。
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

  /** 读取本人记录的权限独立于发送权限；示例模式不读取真实记录。 */
  hgCanReadTasks = () =>
    HGNotifyChannelVM.isRemote() &&
    this.hgCan(HG_PERMISSIONS.NOTIFICATION_SEND_READ);

  /** IAM 就绪后读取首屏；等待权限时丢弃过期结果，查询失败由用户主动重试。 */
  hgTryAutoLoadTasks = () => {
    const { tasksLoaded, taskListError } = this.state; // 完成首屏或出现明确错误后不自动重试。
    if (tasksLoaded || taskListError || !this.hgCanReadTasks()) return;
    return this.hgLoadTasks();
  };

  /** 任务请求不能在离开页面、换用户或权限失效后回填。 */
  hgIsTaskRequestCurrent = (request, activeRequest) =>
    request === activeRequest &&
    this.hgMounted &&
    request.owner === this.hgOwner &&
    this.hgCanReadTasks();

  /** 服务端游标单页读取；失败停在原页，不把新旧页混在一起。 */
  hgLoadTasks = async (cursor = "", index = 0) => {
    if (
      !this.hgMounted ||
      this.hgTasksRequest ||
      this.hgTaskCancelRequest ||
      !this.hgCanReadTasks()
    )
      return;
    const request = { owner: this.hgOwner }; // 当前在途列表请求的唯一标记。
    this.hgTasksRequest = request;
    this.setState({ tasksLoading: true, taskListError: "" });
    try {
      const page = await HGNotifyChannelVM.taskPage(cursor); // 仅查询当前账号的目标页。
      if (!this.hgIsTaskRequestCurrent(request, this.hgTasksRequest)) return;
      const next = page?.nextCursor ?? ""; // 服务端无续页时返回空串。
      if (
        !Array.isArray(page?.list) ||
        page.list.length > HG_NOTIFY_TASK_PAGE_SIZE ||
        typeof next !== "string" ||
        (next &&
          (!/^[1-9]\d*$/.test(next) || next === cursor || !page.list.length))
      ) {
        throw new Error("发送记录响应格式错误");
      }
      this.setState((state) => ({
        tasks: page.list,
        tasksLoaded: true,
        taskCursor: next,
        taskPageIndex: index,
        taskCursors:
          index === 0
            ? [""]
            : [
                ...state.taskCursors.slice(0, index - state.taskCursorBase),
                cursor,
              ].slice(-HG_TASK_CURSOR_HISTORY_LIMIT),
        taskCursorBase:
          index === 0
            ? 0
            : Math.max(
                state.taskCursorBase,
                index - HG_TASK_CURSOR_HISTORY_LIMIT + 1
              ),
      }));
    } catch (error) {
      if (this.hgIsTaskRequestCurrent(request, this.hgTasksRequest))
        this.setState({ taskListError: error?.message || "查询发送记录失败" });
    } finally {
      if (this.hgTasksRequest === request) {
        this.hgTasksRequest = null;
        this.setState({ tasksLoading: false });
      }
    }
  };

  /** HGTable 使用一基页码；只允许用已知游标翻相邻页。 */
  hgTurnTaskPage = ({ current }) => {
    const { taskPageIndex, taskCursorBase, taskCursors, taskCursor } =
      this.state; // 当前页及相邻页的入口。
    const target = current - 1; // 服务端只接收游标，不发送这个页码。
    if (target === taskPageIndex + 1 && taskCursor)
      return this.hgLoadTasks(taskCursor, target);
    if (target === taskPageIndex - 1 && target >= taskCursorBase)
      return this.hgLoadTasks(taskCursors[target - taskCursorBase], target);
  };

  /** 从表格行或弹窗输入查询本人任务；详情接口还会校验所有权。 */
  hgLoadTask = async (id = this.state.taskIdInput) => {
    if (!this.hgMounted || !this.hgCanReadTasks() || this.hgTaskCancelRequest)
      return;
    if (typeof id !== "string" || !/^[1-9]\d{0,19}$/.test(id)) {
      this.setState({ taskError: "请输入有效的任务 ID" });
      return;
    }
    const request = { owner: this.hgOwner }; // 后发的详情请求替换这个标记。
    this.hgTaskRequest = request;
    this.setState({
      taskModalOpen: true,
      taskIdInput: id,
      task: null,
      taskLoading: true,
      taskError: "",
    });
    try {
      const task = await HGNotifyChannelVM.taskDetail(id); // 仅为该任务 ID 接收服务端详情。
      if (!this.hgIsTaskRequestCurrent(request, this.hgTaskRequest)) return;
      if (task?.taskId !== id) throw new Error("任务详情响应格式错误");
      this.setState({ task });
    } catch (error) {
      if (this.hgIsTaskRequestCurrent(request, this.hgTaskRequest))
        this.setState({ taskError: error?.message || "查询任务失败" });
    } finally {
      if (this.hgTaskRequest === request) {
        this.hgTaskRequest = null;
        this.setState({ taskLoading: false });
      }
    }
  };

  /** 修改任务 ID 时丢弃旧进度，不让迟到响应覆盖新输入。 */
  hgChangeTaskId = (event) => {
    if (this.hgTaskCancelRequest) return;
    this.hgTaskRequest = null;
    this.setState({
      taskIdInput: event.target.value,
      task: null,
      taskLoading: false,
      taskError: "",
    });
  };

  /** 关闭进度弹窗时清除详情；取消剩余投递期间暂不允许关窗。 */
  hgCloseTaskSection = () => {
    if (this.hgTaskCancelRequest) return;
    this.hgTaskRequest = null;
    this.setState({
      taskModalOpen: false,
      task: null,
      taskIdInput: "",
      taskLoading: false,
      taskError: "",
    });
  };

  /** 取消只阻止剩余投递；确认成功后查询同一任务和当前列表页。 */
  hgCancelTask = async () => {
    const { task, dataOwner, taskModalOpen } = this.state; // 当前已查询的本人任务，未打开详情不能取消。
    if (
      !this.hgMounted ||
      !taskModalOpen ||
      !HG_TASK_CANCELLABLE_STATUSES.has(task?.status) ||
      this.hgTaskCancelRequest ||
      !this.hgCanReadTasks() ||
      !this.hgCan(HG_PERMISSIONS.NOTIFICATION_SEND_CANCEL) ||
      !window.confirm(`确认取消任务 ${task.taskId}？已投递的通知无法撤回。`) ||
      dataOwner !== hgCurrentIAMUser()
    )
      return;

    const request = { owner: dataOwner }; // 同步阻止重复提交和切换当前任务。
    this.hgTaskCancelRequest = request;
    this.setState({ taskCancelling: true, taskError: "" });
    try {
      await HGNotifyChannelVM.cancelTask(task.taskId);
      if (!this.hgIsTaskRequestCurrent(request, this.hgTaskCancelRequest))
        return;
    } catch (error) {
      if (this.hgIsTaskRequestCurrent(request, this.hgTaskCancelRequest))
        this.setState({
          taskError: error?.message || "取消失败，请刷新任务状态",
        });
      return;
    } finally {
      if (this.hgTaskCancelRequest === request) {
        this.hgTaskCancelRequest = null;
        this.setState({ taskCancelling: false });
      }
    }
    const { taskPageIndex, taskCursorBase, taskCursors } = this.state; // 保留当前页，不跳回首页。
    return Promise.all([
      this.hgLoadTask(task.taskId),
      this.hgLoadTasks(
        taskCursors[taskPageIndex - taskCursorBase],
        taskPageIndex
      ),
    ]);
  };

  /** 展示本人任务摘要；任务 ID 和模板 ID 不转换为数字。 */
  hgTaskColumns = hgTableColumns([
    { title: "任务 ID", dataIndex: "taskId", minWidth: 145 },
    {
      title: "模板版本",
      dataIndex: "templateVersion",
      minWidth: 145,
      render: (version, task) => `${task.templateId} v${version}`,
    },
    { title: "任务状态", dataIndex: "status", minWidth: 110 },
    {
      title: "已处理 / 接收人数",
      key: "progress",
      minWidth: 130,
      render: (_, task) => `${task.processed} / ${task.total}`,
    },
    {
      title: "创建时间",
      dataIndex: "createdAt",
      minWidth: 155,
      render: (createdAt) =>
        createdAt ? new Date(createdAt).toLocaleString("zh-CN") : "--",
    },
    {
      title: "操作",
      key: "actions",
      width: 110,
      render: (_, task) => (
        <HGButtonPage size="small" onClick={() => this.hgLoadTask(task.taskId)}>
          查看进度
        </HGButtonPage>
      ),
    },
  ]);

  /** 区分权限、加载失败和真实空列表。 */
  renderTaskListEmpty = (canReadTasks) => {
    const {
      dataOwner,
      tasksLoaded,
      tasksLoading,
      taskListError,
      taskPageIndex,
    } = this.state; // 只有查询成功且结果为空时才提示暂无记录。
    if (!HGNotifyChannelVM.isRemote())
      return <HGEmptyState text="本地示例模式不读取真实发送记录" />;
    if (!canReadTasks) {
      if (!this.context || this.context.status === "loading") {
        return (
          <p role="status" className={styles.fieldHint}>
            正在核验读取权限…
          </p>
        );
      }
      if (
        this.context?.status !== "ready" ||
        !dataOwner ||
        this.context.snapshot?.user_id !== dataOwner ||
        hgCurrentIAMUser() !== dataOwner
      ) {
        return (
          <p role="alert" className={styles.taskError}>
            登录状态或权限信息不可用，请刷新页面后重试。
          </p>
        );
      }
      return (
        <p role="status" className={styles.fieldHint}>
          查看本人发送记录需要 {HG_PERMISSIONS.NOTIFICATION_SEND_READ} 权限。
        </p>
      );
    }
    if (tasksLoading || (!tasksLoaded && !taskListError)) {
      return (
        <p role="status" className={styles.fieldHint}>
          正在查询本人发送记录…
        </p>
      );
    }
    if (taskListError) {
      return (
        <HGEmptyState
          text="尚未取得发送记录"
          description="可点击「查询/刷新记录」重试。"
        />
      );
    }
    return (
      <HGEmptyState
        text={taskPageIndex === 0 ? "暂无本人发送记录" : "当前页没有发送记录"}
      />
    );
  };

  /** 在发送页展示游标分页列表；未授权时不渲染任务数据和操作。 */
  renderTaskList = () => {
    const canReadTasks = this.hgCanReadTasks(); // 读取权限不受创建权限影响。
    const {
      tasks,
      taskPageIndex,
      taskCursorBase,
      taskCursor,
      tasksLoading,
      taskListError,
    } = this.state; // 当前页数据、游标及查询状态。
    return (
      <HGCardPage
        title="本人发送记录"
        extra={
          canReadTasks ? (
            <HGButtonPage
              loading={tasksLoading}
              onClick={() => this.hgLoadTasks()}
            >
              查询/刷新记录
            </HGButtonPage>
          ) : null
        }
      >
        {canReadTasks && taskListError ? (
          <p role="alert" className={styles.taskError}>
            {taskListError}
          </p>
        ) : null}
        <HGTablePage
          {...hgTableProps({
            rowKey: "taskId",
            fillHeight: false,
            scroll: { y: 360 }, // 表体最多 360px，保持列表卡片高度有界。
            dataSource: canReadTasks ? tasks : [],
            columns: this.hgTaskColumns,
            loading: canReadTasks && tasksLoading,
            pagination: canReadTasks
              ? {
                  mode: "cursor",
                  current: taskPageIndex + 1,
                  pageSize: HG_NOTIFY_TASK_PAGE_SIZE,
                  hasPreviousPage: taskPageIndex > taskCursorBase,
                  hasNextPage: Boolean(taskCursor),
                }
              : false,
            onChange: canReadTasks ? this.hgTurnTaskPage : undefined,
          })}
          empty={this.renderTaskListEmpty(canReadTasks)}
        />
        <p className={styles.fieldHint}>
          仅显示当前账号通过「发送通知」创建的任务，不含渠道试发送。
          已处理包含营销偏好拒收，不代表实际送达；失败任务需人工排查。
        </p>
      </HGCardPage>
    );
  };

  /** 显示服务端进度与取消入口，不回显接收用户或变量。 */
  renderTaskDetail = () => {
    const { task, taskCancelling } = this.state; // 详情未取得时不展示计数或取消按钮。
    if (!task) return null;
    return (
      <div className={styles.taskDetail}>
        <span>
          任务 {task.taskId} · 模板 {task.templateId} v{task.templateVersion}
        </span>
        <span>
          状态：{task.status} · 已处理 {task.processed}/{task.total} ·
          当前连续失败 {task.attempts} 次
          {task.scheduledAt
            ? ` · 计划时间 ${new Date(task.scheduledAt).toLocaleString(
                "zh-CN"
              )}`
            : ""}
        </span>
        <span className={styles.fieldHint}>
          已处理包含营销偏好拒收，不代表已送达或已读；failed
          须人工排查，暂不支持自动重试。
        </span>
        {this.hgCan(HG_PERMISSIONS.NOTIFICATION_SEND_CANCEL) &&
          HG_TASK_CANCELLABLE_STATUSES.has(task.status) && (
            <HGButtonPage
              danger
              loading={taskCancelling}
              onClick={this.hgCancelTask}
            >
              取消剩余投递
            </HGButtonPage>
          )}
      </div>
    );
  };

  /** 行内“查看进度”打开弹窗；可修改本人任务 ID 重新查询，不替换列表。 */
  renderTaskSection = () => {
    const {
      taskModalOpen,
      taskIdInput,
      taskLoading,
      taskError,
      taskCancelling,
    } = this.state; // 关窗后不保留任务输入或详情。
    if (!taskModalOpen || !this.hgCanReadTasks()) return null;
    return (
      <HGModalPage
        visible
        title="发送任务进度"
        size="large"
        closable={!taskCancelling}
        onClose={this.hgCloseTaskSection}
        footer={
          <HGButtonPage
            disabled={taskCancelling}
            onClick={this.hgCloseTaskSection}
          >
            关闭
          </HGButtonPage>
        }
      >
        <p className={styles.fieldHint}>
          仅可按本人任务 ID 查询；请保存任务 ID。
        </p>
        <div className={styles.sendToolbar}>
          <HGInputPage
            value={taskIdInput}
            maxLength={20}
            placeholder="输入本人任务 ID"
            disabled={taskCancelling}
            onChange={this.hgChangeTaskId}
          />
          <HGButtonPage
            loading={taskLoading}
            disabled={taskCancelling}
            onClick={() => this.hgLoadTask()}
          >
            查询进度
          </HGButtonPage>
        </div>
        {taskLoading ? <p role="status">正在查询发送进度…</p> : null}
        {taskError ? (
          <p role="alert" className={styles.taskError}>
            {taskError}
          </p>
        ) : null}
        {this.renderTaskDetail()}
      </HGModalPage>
    );
  };

  /** 紧凑页头介绍本人记录，创建任务由页面左上角独立入口承接。 */
  renderSendHero = () => (
    <div className={`${styles.hero} ${styles.heroSend}`}>
      <div className={styles.heroMain}>
        <span className={styles.heroTag}>NOTIFICATION / SEND TASKS</span>
        <h2 className={styles.heroTitle}>发送通知</h2>
      </div>
      <p className={styles.heroDesc}>查看当前账号的发送记录与任务进度。</p>
    </div>
  );

  /** 点击时重新核验创建权限；任务表单独立挂载，不随列表预先读取模板。 */
  hgOpenSendCreate = () => {
    if (this.hgCan(HG_PERMISSIONS.NOTIFICATION_SEND_CREATE))
      return this.props.pushPage?.("system_notify_send_create");
  };

  /** 只读账号不展示入口；在左上角使用现有主题主按钮。 */
  renderCreateTaskAction = () => {
    if (
      !this.props.pushPage ||
      !this.hgCan(HG_PERMISSIONS.NOTIFICATION_SEND_CREATE)
    )
      return null;
    return (
      <HGButtonPage
        type="primary"
        className={styles.sendPageAction}
        onClick={this.hgOpenSendCreate}
      >
        发送通知任务
      </HGButtonPage>
    );
  };

  render() {
    return (
      <div className={`${styles.container} ${styles.sendPage}`}>
        {this.renderSendHero()}
        {this.renderCreateTaskAction()}
        {this.renderTaskList()}
        {this.renderTaskSection()}
      </div>
    );
  }
}

import React from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import HGEmptyState from "../../../../components/hg_empty_state/hg_empty_state";
import {
  hgTableColumns,
  hgTableProps,
} from "../../../../components/hg_table/hg_table_contract.js";
import HGTablePage from "../../../../components/hg_table/hg_table_page";
import { hgCurrentIAMUser } from "../../../iam/hg_iam_session";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes";
import styles from "./hg_notify_channel.module.css";
import HGNotifyChannelPage from "./hg_notify_channel_page";
import HGNotifyChannelVM, { HG_NOTIFY_TASK_PAGE_SIZE } from "./hg_notify_channel_vm";

/** 发送通知和本人发送记录在本页展示，不读取审批队列或渠道概览。 */
export default class HGNotifySendPage extends HGNotifyChannelPage {
  static defaultProps = {
    ...HGNotifyChannelPage.defaultProps,
    hgView: "send", // 仅加载发送页数据；有创建权限才显示发送表单。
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
    const { dataOwner, tasksLoaded, tasksLoading, taskListError, taskPageIndex } =
      this.state; // 只有查询成功且结果为空时才提示暂无记录。
    if (!HGNotifyChannelVM.isRemote())
      return <HGEmptyState text="本地示例模式不读取真实发送记录" />;
    if (!canReadTasks) {
      if (!this.context || this.context.status === "loading") {
        return (
          <p role="status" className={styles.fieldHint}>正在核验读取权限…</p>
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
        <p role="status" className={styles.fieldHint}>正在查询本人发送记录…</p>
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
            <HGButtonPage loading={tasksLoading} onClick={() => this.hgLoadTasks()}>
              查询/刷新记录
            </HGButtonPage>
          ) : null
        }
      >
        {canReadTasks && taskListError ? (
          <p role="alert" className={styles.taskError}>{taskListError}</p>
        ) : null}
        <HGTablePage
          {...hgTableProps({
            rowKey: "taskId",
            fillHeight: false,
            scroll: { y: 360 }, // 表体最多 360px，避免遮住下方发送表单。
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

  /** 记录只读账号的页头不引导创建任务；高度随内容自适应且上限 100px，描述以竖分隔线并排展示。 */
  renderSendHero = (canCreateTasks) => (
    <div className={`${styles.hero} ${styles.heroSend}`}>
      <div className={styles.heroMain}>
        <span className={styles.heroTag}>NOTIFICATION / SEND TASKS</span>
        <h2 className={styles.heroTitle}>发送通知</h2>
      </div>
      <p className={styles.heroDesc}>
        {canCreateTasks
          ? "选择已发布的站内模板，预览后向明确指定的用户创建发送任务；营销和定时任务须由另一名管理员审批。"
          : "查看当前账号的发送记录与任务进度。"}
      </p>
    </div>
  );

  render() {
    const canCreateTasks = this.hgCanCreateTasks(); // 仅有读取权限时不渲染发送和选人操作。
    return (
      <div className={`${styles.container} ${styles.sendPage}`}>
        {this.renderSendHero(canCreateTasks)}
        {this.renderTaskList()}
        {canCreateTasks ? this.renderSendSection() : null}
        {canCreateTasks ? this.renderRecipientPicker() : null}
        {canCreateTasks ? this.renderSendPreviewModal() : null}
        {this.renderTaskSection()}
      </div>
    );
  }
}

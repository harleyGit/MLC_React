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
import HGNotifyChannelVM, {
  HG_NOTIFY_TASK_PAGE_SIZE,
} from "./hg_notify_channel_vm";

/** 初始审核状态；账号切换时同时丢弃旧列表、游标和未审核文案。 */
const HG_EMPTY_REVIEWS = {
  reviews: [], // 已加载的他人待审任务摘要；不含接收人和变量。
  reviewCursor: "", // 后端下一页游标，空字符串表示无更多记录。
  reviewsLoading: false, // 读取列表中；完成前不能继续取页或复核。
  reviewDetail: null, // 当前待审任务的服务端渲染文案；null 表示未打开。
  reviewDetailLoading: false, // 读取复核详情中；没有详情不能提交审批。
  approving: false, // 提交审批中；提交结果返回前不允许切换任务。
  reviewError: "", // 列表、详情或审批失败的提示，空字符串表示无错误。
};

/** 管理另一名管理员的待审核通知，审批后仍由后台按计划投递。 */
export default class HGNotifySendReviewPage extends React.Component {
  static contextType = HGIAMContext; // 展示用 IAM 快照；后端仍有审批与禁止自审校验。

  state = {
    ...HG_EMPTY_REVIEWS,
    owner: hgCurrentIAMUser(), // 当前列表所属账号；空字符串表示未登录。
  };

  hgOwner = this.state.owner; // 同步记录账号切换，避免事件在同一批状态更新中丢失。
  hgPending = null; // 当前读或写请求标记；离开页面或换账号时作废。
  hgAutoLoaded = false; // 本次会话是否已经自动查询，失败后仅手动重试。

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

  /** 账号更换时清除旧文案，进行中的请求不得写回新页面状态。 */
  hgOnAuthChanged = () => {
    const owner = hgCurrentIAMUser(); // JWT 账号仅用于将状态与登录人隔离。
    if (owner === this.hgOwner) return;
    this.hgOwner = owner;
    this.hgPending = null;
    this.hgAutoLoaded = false;
    this.setState({ ...HG_EMPTY_REVIEWS, owner });
  };

  /** 菜单和页面内操作都要求与当前登录人匹配的审批权限。 */
  hgCanReview = () => {
    const { owner } = this.state; // 列表身份标记与数据一起更新。
    const snapshot = this.context?.snapshot; // 未就绪或已失效时没有可用授权。
    return (
      this.context?.status === "ready" &&
      owner !== "" &&
      owner === hgCurrentIAMUser() &&
      snapshot?.user_id === owner &&
      hgEvaluateAccess(snapshot, {
        permission: HG_PERMISSIONS.NOTIFICATION_SEND_APPROVE,
      }).allowed
    );
  };

  /** 进入子页且权限就绪后读取首屏；不预取接收人、已发布模板或渠道数据。 */
  hgTryAutoLoad = () => {
    if (
      this.hgAutoLoaded ||
      !HGNotifyChannelVM.isRemote() ||
      !this.hgCanReview()
    )
      return;
    this.hgAutoLoaded = true;
    this.hgLoadReviews();
  };

  /** 返回结果必须属于仍有审批权限的原账号及本次请求。 */
  hgIsCurrentRequest = (request) =>
    this.hgPending === request &&
    request.owner === this.state.owner &&
    this.hgCanReview();

  /** 首次及刷新重读首页，加载更多沿用服务端游标。 */
  hgLoadReviews = async (append = false) => {
    if (this.hgPending || !HGNotifyChannelVM.isRemote() || !this.hgCanReview())
      return;
    const cursor = append ? this.state.reviewCursor : ""; // 空游标为首屏。
    if (append && !cursor) return;
    const request = { owner: this.state.owner }; // 同步锁定本次读取。
    this.hgPending = request;
    this.setState({
      reviewsLoading: true,
      reviewDetail: null,
      reviewError: "",
    });
    try {
      const page = await HGNotifyChannelVM.reviewPage(cursor);
      if (!this.hgIsCurrentRequest(request)) return;
      if (
        !Array.isArray(page?.list) ||
        page.list.length > HG_NOTIFY_TASK_PAGE_SIZE ||
        (page.nextCursor && page.nextCursor === cursor)
      )
        throw new Error("待审记录格式错误");
      this.setState((state) => ({
        reviews: append ? [...state.reviews, ...page.list] : page.list,
        reviewCursor: page.nextCursor || "",
      }));
    } catch (error) {
      if (this.hgIsCurrentRequest(request))
        this.setState({ reviewError: error?.message || "待审记录查询失败" });
    } finally {
      if (this.hgPending === request) {
        this.hgPending = null;
        this.setState({ reviewsLoading: false });
      }
    }
  };

  /** 查看列表中选中的任务；复核文案只能来自该任务的服务端详情。 */
  hgOpenReview = async (id) => {
    if (
      this.hgPending ||
      !HGNotifyChannelVM.isRemote() ||
      !this.hgCanReview() ||
      !this.state.reviews.some((item) => item.taskId === id)
    )
      return;
    const request = { owner: this.state.owner }; // 不让旧详情覆盖新的账号。
    this.hgPending = request;
    this.setState({
      reviewDetail: null,
      reviewDetailLoading: true,
      reviewError: "",
    });
    try {
      const item = await HGNotifyChannelVM.reviewDetail(id);
      if (!this.hgIsCurrentRequest(request)) return;
      if (item?.taskId !== id || item.status !== "pending_approval")
        throw new Error("待审状态已变化，请刷新待审记录");
      this.setState({ reviewDetail: item });
    } catch (error) {
      if (this.hgIsCurrentRequest(request))
        this.setState({ reviewError: error?.message || "复核文案读取失败" });
    } finally {
      if (this.hgPending === request) {
        this.hgPending = null;
        this.setState({ reviewDetailLoading: false });
      }
    }
  };

  /** 仅在用户确认当前文案后提交；服务端再次校验作者和发布版本。 */
  hgApproveTask = async () => {
    const { owner, reviewDetail } = this.state; // 审批只提交已查看的待审任务 ID。
    if (
      this.hgPending ||
      !reviewDetail ||
      !HGNotifyChannelVM.isRemote() ||
      !this.hgCanReview() ||
      !window.confirm("确认放行该任务？已入箱通知不可撤回。") ||
      owner !== hgCurrentIAMUser()
    )
      return;

    const request = { owner }; // 请求返回前不会重复提交。
    this.hgPending = request;
    this.setState({ approving: true, reviewError: "" });
    try {
      await HGNotifyChannelVM.approveTask(reviewDetail.taskId);
      if (!this.hgIsCurrentRequest(request)) return;
      this.setState((state) => ({
        reviewDetail: null,
        reviews: state.reviews.filter(
          (item) => item.taskId !== reviewDetail.taskId
        ),
      }));
      message.success("审批完成，任务将在计划时间后由后台处理");
    } catch (error) {
      if (this.hgIsCurrentRequest(request)) {
        this.setState({
          reviewError:
            error?.message || "审批结果不明，请刷新待审记录核对，不要重复提交",
        });
      }
      return;
    } finally {
      if (this.hgPending === request) {
        this.hgPending = null;
        this.setState({ approving: false });
      }
    }
    return this.hgLoadReviews();
  };

  /** 待审核列表只展示任务、模板和接收人数，服务端正文单独读取。 */
  hgReviewColumns = hgTableColumns([
    { title: "任务 ID", dataIndex: "taskId", minWidth: 140 },
    {
      title: "模板版本",
      dataIndex: "templateVersion",
      minWidth: 145,
      render: (version, row) => `${row.templateId} v${version}`,
    },
    { title: "接收人数", dataIndex: "total", width: 100 },
    {
      title: "操作",
      key: "actions",
      width: 120,
      render: (_, item) => (
        <HGButtonPage
          size="small"
          disabled={
            this.state.reviewsLoading ||
            this.state.reviewDetailLoading ||
            this.state.approving
          }
          onClick={() => this.hgOpenReview(item.taskId)}
        >
          复核文案
        </HGButtonPage>
      ),
    },
  ]);

  /** 复核只显示服务端最终文案和计划时间，不暴露用户 ID 或变量值。 */
  renderReviewDetail = () => {
    const { reviewDetail, reviewDetailLoading, approving } = this.state; // 未选择任务时不占据详情区。
    if (reviewDetailLoading) return <p role="status">正在读取服务端文案…</p>;
    if (!reviewDetail) return null;
    return (
      <div className={styles.taskDetail}>
        <strong>
          任务 {reviewDetail.taskId} · {reviewDetail.category}
        </strong>
        <span>
          接收人数：{reviewDetail.total}；计划时间：
          {reviewDetail.scheduledAt
            ? new Date(reviewDetail.scheduledAt).toLocaleString("zh-CN")
            : "审批后立即"}
        </span>
        <strong>{reviewDetail.title}</strong>
        <p className={styles.reviewCopy}>{reviewDetail.body}</p>
        <span className={styles.fieldHint}>
          文案已按任务变量由服务端渲染；接收用户 ID 不在此页展示。
        </span>
        <HGButtonPage
          type="primary"
          loading={approving}
          onClick={this.hgApproveTask}
        >
          确认审批并调度
        </HGButtonPage>
      </div>
    );
  };

  /** 提供实时列表、刷新和复核入口；任何读取都不会自动发起审批。 */
  renderApprovalSection = () => {
    const {
      reviews,
      reviewCursor,
      reviewsLoading,
      reviewDetailLoading,
      approving,
      reviewError,
    } = this.state; // 队列及当前请求状态。
    const busy = reviewDetailLoading || approving; // 文案读取或审批时不替换列表。
    return (
      <HGCardPage
        title="待审核通知"
        extra={
          <HGButtonPage
            loading={reviewsLoading}
            disabled={busy}
            onClick={() => this.hgLoadReviews()}
          >
            查询待审任务
          </HGButtonPage>
        }
      >
        <p className={styles.fieldHint}>
          双人审批：仅可复核其他管理员创建的待审通知。【比如：运营 A
          创建了一条明早 10 点发的活动通知。运营 B
          打开「待审核」页面，页面调用这个接口，B 就能看到这条任务。B
          核对文案并点「通过」后，系统才会按计划发送。A
          看不到自己创建的任务，因为创建和审批必须由不同的人完成。】
        </p>
        {reviewError ? (
          <p role="alert" className={styles.taskError}>
            {reviewError}
          </p>
        ) : null}
        <HGTablePage
          {...hgTableProps({
            rowKey: "taskId",
            fillHeight: false,
            pagination: false,
            loading: reviewsLoading,
            columns: this.hgReviewColumns,
            dataSource: reviews,
          })}
        />
        {reviewCursor ? (
          <div className={styles.sendActions}>
            <HGButtonPage
              loading={reviewsLoading}
              disabled={busy}
              onClick={() => this.hgLoadReviews(true)}
            >
              加载更多待审
            </HGButtonPage>
          </div>
        ) : null}
        {this.renderReviewDetail()}
      </HGCardPage>
    );
  };

  render() {
    if (this.context?.status !== "ready") return null;
    if (!this.hgCanReview())
      return <p role="alert">当前会话没有审批通知的权限。</p>;
    if (!HGNotifyChannelVM.isRemote())
      return <p className={styles.fieldHint}>本地示例模式不开放通知审批。</p>;
    return this.renderApprovalSection();
  }
}

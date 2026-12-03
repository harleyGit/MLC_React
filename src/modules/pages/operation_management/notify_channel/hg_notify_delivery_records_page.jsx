import React from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import { hgTableColumns, hgTableProps } from "../../../../components/hg_table/hg_table_contract.js";
import HGTablePage from "../../../../components/hg_table/hg_table_page";
import { hgEvaluateAccess } from "../../../iam/hg_access_evaluator";
import { HGIAMContext } from "../../../iam/hg_iam_provider";
import { hgCurrentIAMUser } from "../../../iam/hg_iam_session";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes";
import styles from "./hg_notify_channel.module.css";
import HGNotifyChannelVM from "./hg_notify_channel_vm";
import HGNotifyDeliveryRecordsVM, { HG_NOTIFY_DELIVERY_PAGE_SIZE } from "./hg_notify_delivery_records_vm";

/** 只保留最近 100 页的入口游标；记录本身仅保存当前页，刷新可回到首页。 */
const HG_DELIVERY_CURSOR_HISTORY_LIMIT = 100;

/** 列表初始态；账号切换或失去权限时清空，不改写默认数组。 */
const HG_EMPTY_DELIVERY_LIST = {
  rows: [], // 当前页的投递摘要；空数组表示未读取或当页无记录。
  cursors: [""], // 当前页及可回退各页的入口游标，首页使用空字符串。
  cursorBase: 0, // 已裁剪的历史页数，和游标条数共同决定当前页码。
  nextCursor: "", // 服务端续页游标；空字符串表示没有下一页。
  loaded: false, // 是否曾成功读取，用于区分空态与首屏失败。
  loading: false, // 有列表请求进行中时禁用翻页和刷新。
  failure: null, // 最近失败的页码、请求游标和提示文案；null 时没有可重试失败。
};

/** 仅显示已入箱的元信息；后端 templateCode 对应通知分类，不代表可发送模板版本。 */
const hgDeliveryColumns = hgTableColumns([
  { title: "投递 ID", dataIndex: "deliveryId", minWidth: 140 },
  {
    title: "来源事件", dataIndex: "eventId", minWidth: 180, align: "left",
    render: (value) => value || "—",
  },
  {
    title: "渠道 / 分类", dataIndex: "channel", minWidth: 130,
    render: (value, item) =>
      `${value === "in_app" ? "站内信" : value || "—"} · ${item.templateCode || "—"}`,
  },
  { title: "接收人", dataIndex: "receiverId", minWidth: 120, render: (value) => value || "—" },
  {
    title: "状态", dataIndex: "status", width: 90,
    render: (status) => (
      <span className={`${styles.statusPill} ${status === "sent" ? styles.statusSent : styles.statusPending}`}>
        {status === "sent" ? "已入箱" : status || "—"}
      </span>
    ),
  },
  {
    title: "入箱时间", dataIndex: "createdAt", minWidth: 160,
    render: HGNotifyDeliveryRecordsVM.formatCreatedAt,
  },
]);

/** 运维侧的只读站内投递记录页；与通知渠道、本人发送任务和用户消息收件箱分开。 */
export default class HGNotifyDeliveryRecordsPage extends React.Component {
  static contextType = HGIAMContext; // 匹配当前账号的展示权限；服务端仍负责接口授权。

  state = {
    ...HG_EMPTY_DELIVERY_LIST,
    owner: hgCurrentIAMUser(), // 当前列表所属账号；空字符串表示没有有效会话。
  };

  hgOwner = this.state.owner; // 同步记录会话切换，阻止同一批状态更新中旧账号回填。
  hgRequest = null; // 当前列表 AbortController；null 表示没有在途查询。

  componentDidMount() {
    window.addEventListener("hg:auth-changed", this.hgSyncAccess);
    window.addEventListener("storage", this.hgSyncAccess);
    this.hgSyncAccess();
  }

  componentDidUpdate() {
    this.hgSyncAccess();
  }

  componentWillUnmount() {
    window.removeEventListener("hg:auth-changed", this.hgSyncAccess);
    window.removeEventListener("storage", this.hgSyncAccess);
    this.hgCancelRequest();
  }

  /** 账户变更、权限撤销或离开页面时取消请求，并让迟到结果失效。 */
  hgCancelRequest = () => {
    const request = this.hgRequest; // 先清除请求标记，即使取消后仍收到响应也不接纳。
    this.hgRequest = null;
    request?.abort();
  };

  /** 仅使用属于当前登录人的有效全局投递查询授权。 */
  hgCanRead = () => {
    const { owner } = this.state; // 列表身份与列表数据一起提交。
    const snapshot = this.context?.snapshot; // 未就绪或已过期的授权不能读取记录。
    return this.context?.status === "ready" && Boolean(owner) &&
      owner === this.hgOwner && owner === hgCurrentIAMUser() &&
      snapshot?.user_id === owner &&
      hgEvaluateAccess(snapshot, { permission: HG_PERMISSIONS.NOTIFICATION_DELIVERY_READ }).allowed;
  };

  /** IAM 就绪后自动读取首页；首次失败由用户重试，不自动轮询。 */
  hgSyncAccess = () => {
    const owner = hgCurrentIAMUser(); // JWT 登录人仅用于会话隔离。
    if (owner !== this.hgOwner) {
      this.hgOwner = owner;
      this.hgCancelRequest();
      this.setState({ ...HG_EMPTY_DELIVERY_LIST, owner });
      return;
    }
    const { loaded, loading, failure } = this.state; // 判断是否已尝试首屏或需要清理已读记录。
    if (!this.hgCanRead()) {
      if (this.hgRequest || loaded || loading || failure) {
        this.hgCancelRequest();
        this.setState(HG_EMPTY_DELIVERY_LIST);
      }
      return;
    }
    if (!loaded && !loading && !failure) this.hgLoadPage();
  };

  /** 请求成功才改变当前页；失败保留原页，重试使用失败该页的入口游标。 */
  hgLoadPage = async (cursor = "", current = 1) => {
    if (this.hgRequest || this.state.loading || !this.hgCanRead() || !HGNotifyChannelVM.isRemote())
      return;
    const request = new AbortController(); // 同步阻止重复点击，并透传请求取消信号。
    this.hgRequest = request;
    this.setState({ loading: true, failure: null });
    try {
      const page = await HGNotifyDeliveryRecordsVM.fetchPage(cursor, request.signal); // 仅请求目标页。
      if (this.hgRequest !== request || !this.hgCanRead()) return;
      this.setState((state) => ({
        rows: page.list,
        nextCursor: page.nextCursor,
        loaded: true,
        // 回退时截断之后的旧游标；重新前进只用刚读到的续页游标。
        cursors: current === 1 ? [""] : [
          ...state.cursors.slice(0, current - state.cursorBase - 1), cursor,
        ].slice(-HG_DELIVERY_CURSOR_HISTORY_LIMIT),
        cursorBase: current === 1 ? 0 : Math.max(state.cursorBase, current - HG_DELIVERY_CURSOR_HISTORY_LIMIT),
      }));
    } catch (error) {
      if (this.hgRequest !== request || !this.hgCanRead()) return;
      if (error?.status === 401 || error?.status === 403) {
        this.setState({
          ...HG_EMPTY_DELIVERY_LIST,
          failure: { cursor: "", current: 1, message: "登录状态或读取权限已失效，请重新核验后重试。" },
        });
      } else {
        this.setState({
          failure: { cursor, current, message: error?.message || "站内通知记录加载失败" },
        });
      }
    } finally {
      if (this.hgRequest === request) {
        this.hgRequest = null;
        this.setState({ loading: false });
      }
    }
  };

  /** 表格只提供相邻页；上一页重读已访问游标，下一页采用当前响应游标。 */
  hgTurnPage = ({ current: target }) => {
    const { cursors, cursorBase, nextCursor } = this.state; // 当前已成功读取页面的游标信息。
    const current = cursorBase + cursors.length; // 表格页码从 1 开始。
    if (target === current + 1 && nextCursor) return this.hgLoadPage(nextCursor, target);
    if (target === current - 1 && target > cursorBase)
      return this.hgLoadPage(cursors[target - cursorBase - 1], target);
  };

  /** 失败时只给出可理解的提示，重试不丢失目标页。 */
  renderFailure = () => {
    const { failure } = this.state; // null 表示无需展示重试入口。
    if (!failure) return null;
    return (
      <div className={styles.deliveryError}>
        <span role="alert">{failure.message}</span>
        <HGButtonPage size="small" onClick={() => this.hgLoadPage(failure.cursor, failure.current)}>
          重试
        </HGButtonPage>
      </div>
    );
  };

  /** 复用通用表格的游标模式，不构造总数，也不在前端累积或切分记录。 */
  renderDeliveryTable = () => {
    const { rows, loaded, failure, loading, cursors, cursorBase, nextCursor } = this.state; // 当前页及相邻游标。
    if (!loaded)
      return failure ? null : <p className={styles.deliveryHint} role="status">正在读取站内通知记录…</p>;
    return (
      <HGTablePage
        {...hgTableProps({
          rowKey: "deliveryId",
          columns: hgDeliveryColumns,
          dataSource: rows,
          loading,
          fillHeight: false,
          pagination: {
            mode: "cursor",
            current: cursorBase + cursors.length,
            pageSize: HG_NOTIFY_DELIVERY_PAGE_SIZE,
            hasPreviousPage: cursors.length > 1,
            hasNextPage: Boolean(nextCursor),
          },
          onChange: this.hgTurnPage,
        })}
        empty={<p role="status">暂无站内通知记录</p>}
      />
    );
  };

  render() {
    if (this.context?.status !== "ready") return null;
    if (!this.hgCanRead()) return <p role="alert">当前会话没有读取站内通知记录的权限。</p>;
    if (!HGNotifyChannelVM.isRemote())
      return <HGCardPage title="站内通知记录"><p className={styles.deliveryHint}>本地示例模式不读取真实通知记录。</p></HGCardPage>;
    return (
      <HGCardPage
        title="站内通知记录"
        extra={
          <HGButtonPage size="small" loading={this.state.loading} onClick={() => this.hgLoadPage()}>
            刷新记录
          </HGButtonPage>
        }
      >
        <p className={styles.deliveryHint}>
          每页 {HG_NOTIFY_DELIVERY_PAGE_SIZE} 条，按最新入箱顺序查询。仅展示已写入消息中心的站内通知，不代表已读；外部渠道和重试记录不在此列。
        </p>
        {this.renderFailure()}
        {this.renderDeliveryTable()}
      </HGCardPage>
    );
  }
}

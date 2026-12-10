import React, { Component } from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGPageHeaderPage from "../../../../components/hg_page_header/hg_page_header_page";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page";
import HGTablePage from "../../../../components/hg_table/hg_table_page";
import { hgTableColumns, hgTableProps } from "../../../../components/hg_table/hg_table_contract";
import { hgMessage } from "../../../../components/hg_message/hg_message_page";
import { HGIAMContext } from "../../../iam/hg_iam_provider";
import { HGAuthButton } from "../../../iam/hg_permission";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes";
import { hgCanWritePermissionCatalog } from "../../../iam/hg_menu_access";
import HGPermissionCatalogVM, { HG_PERMISSION_CATALOG_PAGE_SIZE } from "./hg_permission_catalog_vm";
import styles from "./hg_permission_catalog.module.css";

const hgCursorHistoryLimit = 20; // 只保留最近访问页的入口游标，不缓存历史数据。

/** 角色管理下的 IAM 权限目录：搜索、分页、进入表单和确认删除相互独立。 */
export default class HGPermissionCatalogPage extends Component {
  static contextType = HGIAMContext; // 仅用于显示写入入口，不能替代服务端授权。
  static defaultProps = {
    pushPage: undefined, // 运维容器注入隐藏子页导航；缺省时不显示新建或编辑。
  };

  state = {
    hgKeyword: "", // 搜索框草稿；空字符串表示全部。
    hgFilter: "", // 已提交的搜索词，翻页期间保持不变。
    hgRows: [], // 只保留当前页的目录记录。
    hgCursors: [""], // 当前和可回退页的游标，空字符串用于首页。
    hgPage: 1, // HGTable 页码从 1 开始，不代表有准确总页数。
    hgNext: "", // 服务端续页游标；空时禁止向后翻。
    hgLoading: true, // 初次加载或重新查询中。
    hgError: "", // 列表错误，空字符串表示无需提示。
    hgDeleteTarget: null, // 已从表格选中的待确认行；null 时关闭对话框。
    hgDeleting: false, // 删除进行中，阻止重复操作。
    hgDeleteError: "", // 删除失败后留在确认框中的文案。
  };
  hgListRequest = null; // 当前列表查询，搜索切换或卸载时取消。
  hgDeleteRequest = null; // 本次删除的唯一在途请求；同步防重。

  componentDidMount() { void this.hgLoad("", [""], 1); }

  componentWillUnmount() {
    this.hgListRequest?.abort();
    this.hgDeleteRequest?.abort();
  }

  /** 查询只接收最新请求的结果；失败后可用相同游标重试。 */
  hgLoad = async (hgFilter, hgCursors, hgPage) => {
    this.hgListRequest?.abort();
    const hgRequest = new AbortController(); // 只用于此次查询。
    this.hgListRequest = hgRequest;
    this.setState({ hgFilter, hgCursors, hgPage, hgLoading: true, hgRows: [], hgNext: "", hgError: "" });
    try {
      const hgResult = await HGPermissionCatalogVM.list(hgFilter, hgCursors.at(-1), hgRequest.signal); // 当前页的入口游标。
      if (!hgRequest.signal.aborted) this.setState({ hgRows: hgResult.list, hgNext: hgResult.hasMore ? hgResult.nextCursor : "" });
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgError: hgError.message || "权限列表加载失败，请重试" });
    } finally {
      if (!hgRequest.signal.aborted) this.setState({ hgLoading: false });
    }
  };

  /** 搜索按钮、回车和清空都从首页开始，避免复用其它关键词的游标。 */
  hgSearch = (hgEvent) => {
    hgEvent.preventDefault();
    if (!this.hgDeleteRequest) void this.hgLoad(this.state.hgKeyword.trim(), [""], 1);
  };

  hgClear = () => {
    if (this.hgDeleteRequest) return;
    this.setState({ hgKeyword: "" });
    void this.hgLoad("", [""], 1);
  };

  /** HGTable 只允许用已知游标向前或向后翻一页。 */
  hgTurn = ({ current: hgTarget }) => {
    const { hgFilter, hgCursors, hgPage, hgNext, hgLoading } = this.state; // 已提交过滤、当前页和可用游标。
    if (hgLoading || this.hgDeleteRequest) return;
    if (hgTarget === hgPage + 1 && hgNext) {
      void this.hgLoad(hgFilter, [...hgCursors, hgNext].slice(-hgCursorHistoryLimit), hgTarget);
    } else if (hgTarget === hgPage - 1 && hgCursors.length > 1) {
      void this.hgLoad(hgFilter, hgCursors.slice(0, -1), hgTarget);
    }
  };

  hgCloseDelete = () => {
    if (!this.hgDeleteRequest) this.setState({ hgDeleteTarget: null, hgDeleteError: "" });
  };

  /** 确认后提交条目及版本；成功重新读首个搜索页，失败不乐观移除表格行。 */
  hgConfirmDelete = async () => {
    const { hgDeleteTarget, hgFilter } = this.state; // 操作目标和删除后刷新条件。
    if (!hgDeleteTarget?.custom || hgDeleteTarget.inUse || this.hgDeleteRequest ||
        !hgCanWritePermissionCatalog(this.context?.snapshot)) return;
    const hgRequest = new AbortController(); // 删除请求与列表查询相互独立。
    this.hgDeleteRequest = hgRequest;
    this.setState({ hgDeleting: true, hgDeleteError: "" });
    try {
      await HGPermissionCatalogVM.remove(hgDeleteTarget, hgRequest.signal);
      if (!hgRequest.signal.aborted) {
        this.setState({ hgDeleteTarget: null });
        hgMessage.success("权限已删除");
        void this.hgLoad(hgFilter, [""], 1);
      }
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgDeleteError: hgError.message || "未确认删除结果，请重新查询" });
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgDeleteRequest = null;
        this.setState({ hgDeleting: false });
      }
    }
  };

  renderSearch() {
    const { hgKeyword, hgDeleting } = this.state; // 搜索草稿和写入时的禁用状态。
    return (
      <form role="search" className={styles.toolbar} onSubmit={this.hgSearch}>
        <label className={styles.searchField}>搜索权限
          <input className={styles.input} type="search" value={hgKeyword} maxLength={128} disabled={hgDeleting}
            placeholder="输入权限编码、说明或示例" onChange={(hgEvent) => this.setState({ hgKeyword: hgEvent.target.value })} />
        </label>
        <HGButtonPage htmlType="submit" disabled={hgDeleting}>搜索</HGButtonPage>
        <HGButtonPage disabled={hgDeleting} onClick={this.hgClear}>清空</HGButtonPage>
      </form>
    );
  }

  renderActions(hgRow) {
    if (!hgCanWritePermissionCatalog(this.context?.snapshot)) return "只读";
    const hgDeleteReason = !hgRow.custom ? "系统权限不可删除" : hgRow.inUse ? "权限仍被引用，不可删除" : ""; // 先显示已知限制，后端仍会实时复核。
    return (
      <div className={styles.actions}>
        {this.props.pushPage && <HGAuthButton appearance="link" permission={HG_PERMISSIONS.IAM_GRANT} disabled={this.state.hgDeleting}
          onClick={() => this.props.pushPage("role_permission_catalog_edit", { id: hgRow.id })}>编辑</HGAuthButton>}
        <HGAuthButton appearance="link" permission={HG_PERMISSIONS.IAM_GRANT} danger
          disabled={Boolean(hgDeleteReason) || this.state.hgDeleting} title={hgDeleteReason || undefined}
          aria-label={hgDeleteReason ? `删除：${hgDeleteReason}` : `删除 ${hgRow.code}`}
          onClick={() => this.setState({ hgDeleteTarget: hgRow, hgDeleteError: "" })}>删除</HGAuthButton>
      </div>
    );
  }

  hgColumns = hgTableColumns([
    { title: "权限编码", dataIndex: "code", minWidth: 190, align: "left", render: (hgValue) => <code className={styles.cell}>{hgValue}</code> },
    { title: "用途说明", dataIndex: "description", minWidth: 155, align: "left", render: (hgValue) => <span className={styles.cell}>{hgValue || "—"}</span> },
    { title: "使用示例", dataIndex: "example", minWidth: 185, align: "left", render: (hgValue) => <span className={styles.cell}>{hgValue || "未填写"}</span> },
    { title: "来源", dataIndex: "custom", width: 76, render: (hgValue) => hgValue ? "自定义" : "系统" },
    { title: "操作", key: "actions", width: 120, render: (_hgValue, hgRow) => this.renderActions(hgRow) },
  ]); // 列固定；按当前授权和记录状态渲染行操作。

  renderTable() {
    const { hgRows, hgPage, hgCursors, hgNext, hgLoading, hgDeleting } = this.state; // 当前页数据与翻页边界。
    return <HGTablePage {...hgTableProps({
      columns: this.hgColumns, dataSource: hgRows, rowKey: "id", loading: hgLoading, fillHeight: false,
      pagination: {
        mode: "cursor", current: hgPage, pageSize: HG_PERMISSION_CATALOG_PAGE_SIZE,
        hasPreviousPage: !hgLoading && !hgDeleting && hgCursors.length > 1,
        hasNextPage: !hgLoading && !hgDeleting && Boolean(hgNext),
      },
      onChange: this.hgTurn,
    })} />;
  }

  renderDeleteDialog() {
    const { hgDeleteTarget, hgDeleting, hgDeleteError } = this.state; // 仅显示待确认记录，不展示或修改角色关系。
    if (!hgDeleteTarget) return null;
    return (
      <HGModalPage visible title="删除权限" closable={!hgDeleting} onClose={this.hgCloseDelete}
        footer={<div className={styles.actions}>
          <HGButtonPage disabled={hgDeleting} onClick={this.hgCloseDelete}>取消</HGButtonPage>
          <HGButtonPage danger loading={hgDeleting} onClick={this.hgConfirmDelete}>确认删除</HGButtonPage>
        </div>}>
        <p>确认删除「{hgDeleteTarget.code}」？只允许删除未被角色或绑定引用的自定义权限。</p>
        {hgDeleteError && <p role="alert" className={styles.error}>{hgDeleteError}</p>}
      </HGModalPage>
    );
  }

  render() {
    const { hgError, hgFilter, hgCursors, hgPage } = this.state; // 失败时重试同一查询，不清空搜索条件。
    const hgCanCreate = this.props.pushPage && hgCanWritePermissionCatalog(this.context?.snapshot); // 只有具备维护资格的账号看到新建入口。
    return (
      <section className={styles.page}>
        <HGPageHeaderPage title="权限管理" description="维护 IAM 权限编码的用途和示例。新建权限不会自动授权。"
          extra={hgCanCreate ? <HGButtonPage type="primary" disabled={this.state.hgDeleting}
            onClick={() => this.props.pushPage("role_permission_catalog_create")}>新建权限</HGButtonPage> : null} />
        {this.renderSearch()}
        {hgError && <div className={styles.actions}>
          <p role="alert" className={styles.error}>{hgError}</p>
          <HGButtonPage onClick={() => this.hgLoad(hgFilter, hgCursors, hgPage)}>重试</HGButtonPage>
        </div>}
        {this.renderTable()}
        {this.renderDeleteDialog()}
      </section>
    );
  }
}

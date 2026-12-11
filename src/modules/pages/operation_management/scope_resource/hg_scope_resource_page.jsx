import React, { Component } from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import HGIconPage from "../../../../components/hg_icon/hg_icon_page";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page";
import HGPageHeaderPage from "../../../../components/hg_page_header/hg_page_header_page";
import HGTablePage from "../../../../components/hg_table/hg_table_page";
import { hgTableColumns, hgTableProps } from "../../../../components/hg_table/hg_table_contract";
import { hgMessage } from "../../../../components/hg_message/hg_message_page";
import { HGIAMContext } from "../../../iam/hg_iam_provider";
import { hgCanOpenOperation } from "../../../iam/hg_menu_access";
import HGScopeResourceVM, {
  HG_SCOPE_RESOURCE_KINDS,
  HG_SCOPE_RESOURCE_PAGE_SIZE,
  hgCanManageScopeResourceType,
} from "./hg_scope_resource_vm";
import styles from "./hg_scope_resource.module.css";

const hgEmptyFilters = Object.freeze({ scopeType: "", status: "" }); // 空类型和状态都表示不限制结果。
const hgSourceLabel = Object.freeze({ business: "业务实体", legacy: "旧 IAM 登记", merchant: "商城入驻" }); // 不同来源可能使用同一 ID。
const hgCursorHistoryLimit = 24; // 前端只保留相邻历史游标，不保存所有页数据。

/** 「角色管理 → 作用域资源」管理列表；资源与授权范围分开维护。 */
export default class HGScopeResourcePage extends Component {
  static contextType = HGIAMContext; // 显示入口使用同一权限判断，后端仍严格鉴权。
  static defaultProps = {
    pushPage: undefined, // 运维壳注入表单子页导航；未注入则不显示导航按钮。
  };

  state = {
    hgFilters: hgEmptyFilters, // 当前服务端过滤；变更后从第一页开始。
    hgRows: [], // 仅当前页的资源；切换页时清空防止旧行误操作。
    hgCursors: [""], // 首页游标为空，历史仅保存到容量上限。
    hgPage: 1, // HGTable 当前页，从 1 开始；不计算资源总数。
    hgNext: "", // 为空时没有可用的续页。
    hgLoading: true, // 首次查询、切换或刷新在途。
    hgError: "", // 当前列表错误；空串不显示。
    hgDeleteTarget: null, // 停用或永久删除的目标快照；关闭确认框时置空。
    hgDeleting: false, // 停用或永久删除在途时禁用相关控件。
    hgDeleteError: "", // 确认框内的失败提示；失败不移除行。
  };
  hgListRequest = null; // 可取消的最新列表请求。
  hgDeleteRequest = null; // 单次资源写操作的同步防重复锁。

  componentDidMount() { void this.hgLoad(hgEmptyFilters, [""], 1); }

  componentWillUnmount() {
    this.hgListRequest?.abort();
    this.hgDeleteRequest?.abort();
  }

  /** 按服务端游标加载；取消旧请求，网络错误不伪装成空结果。 */
  hgLoad = async (hgFilters, hgCursors, hgPage) => {
    this.hgListRequest?.abort();
    const hgRequest = new AbortController(); // 仅当前请求允许写入表格。
    this.hgListRequest = hgRequest;
    this.setState({ hgFilters, hgCursors, hgPage, hgRows: [], hgNext: "", hgLoading: true, hgError: "" });
    try {
      const hgResult = await HGScopeResourceVM.list(hgFilters, hgCursors.at(-1), hgRequest.signal); // 刷新沿用当前的入口游标。
      if (!hgRequest.signal.aborted) {
        this.setState({ hgRows: hgResult.list, hgNext: hgResult.hasMore ? hgResult.nextCursor : "" });
      }
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgError: hgError?.message || "作用域资源列表加载失败" });
    } finally {
      if (!hgRequest.signal.aborted) this.setState({ hgLoading: false });
    }
  };

  /** 筛选变化后废弃原游标；已加载状态不是本地过滤源。 */
  hgFilter = (hgField, hgValue) => {
    if (this.hgDeleteRequest) return;
    void this.hgLoad({ ...this.state.hgFilters, [hgField]: hgValue }, [""], 1);
  };

  hgReload = () => {
    const { hgFilters, hgCursors, hgPage } = this.state; // 重试失败页时保留筛选和翻页位置。
    if (!this.hgDeleteRequest) void this.hgLoad(hgFilters, hgCursors, hgPage);
  };

  /** 只允许 HGTable 使用已知的相邻游标翻页。 */
  hgTurn = ({ current: hgTarget }) => {
    const { hgFilters, hgCursors, hgPage, hgNext, hgLoading } = this.state; // 当前页和前后游标。
    if (hgLoading || this.hgDeleteRequest || this.state.hgDeleteTarget) return;
    if (hgTarget === hgPage + 1 && hgNext) {
      void this.hgLoad(hgFilters, [...hgCursors, hgNext].slice(-hgCursorHistoryLimit), hgTarget);
    } else if (hgTarget === hgPage - 1 && hgCursors.length > 1) {
      void this.hgLoad(hgFilters, hgCursors.slice(0, -1), hgTarget);
    }
  };

  hgCloseDelete = () => {
    if (!this.hgDeleteRequest) this.setState({ hgDeleteTarget: null, hgDeleteError: "" });
  };

  /** 启用项只停用，已停用项可永久删除；确认后仍由后端复核当前状态和权限。 */
  hgConfirmDelete = async () => {
    const {
      hgDeleteTarget, // 仅允许提交确认框中的单条业务资源。
      hgFilters, // 成功后在相同筛选下重新查询第一页。
    } = this.state;
    if (hgDeleteTarget?.source !== "business" || ![0, 1].includes(hgDeleteTarget.status) || this.hgDeleteRequest ||
        !hgCanOpenOperation(this.context?.snapshot, "role_scope_resource")) return;
    const hgPermanent = hgDeleteTarget.status === 0; // 仅在确认的是已停用项时发起永久删除。
    const hgRequest = new AbortController(); // 停止等待不代表后端已经回滚。
    this.hgDeleteRequest = hgRequest;
    this.setState({ hgDeleting: true, hgDeleteError: "" });
    try {
      if (hgPermanent) {
        await HGScopeResourceVM.purge(hgDeleteTarget, hgRequest.signal);
      } else {
        await HGScopeResourceVM.remove(hgDeleteTarget, hgRequest.signal);
      }
      if (!hgRequest.signal.aborted) {
        this.setState({ hgDeleteTarget: null });
        hgMessage.success(hgPermanent ? "资源已永久删除" : "资源已停用，历史授权保留");
        void this.hgLoad(hgFilters, [""], 1);
      }
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgDeleteError: hgError?.message || "未确认操作结果，请刷新列表后重试" });
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgDeleteRequest = null;
        this.setState({ hgDeleting: false });
      }
    }
  };

  renderAdd() {
    if (!this.props.pushPage || !hgCanOpenOperation(this.context?.snapshot, "role_scope_resource_create")) return null;
    const hgType = this.state.hgFilters.scopeType; // 可创建类型可以作为表单初值；旧类型不传入。
    return (
      <HGButtonPage type="primary" disabled={this.state.hgDeleting}
        onClick={() => this.props.pushPage("role_scope_resource_create", hgCanManageScopeResourceType(hgType) ? { scopeType: hgType } : {})}>
        <HGIconPage type="plus" style={{ color: "inherit", marginInlineEnd: 6 }} /> 添加资源
      </HGButtonPage>
    );
  }

  renderFilters() {
    const { hgFilters, hgLoading, hgDeleteTarget } = this.state; // 已生效的筛选菜单和交互状态。
    return (
      <div className={styles.toolbar} role="group" aria-label="筛选作用域资源">
        <label className={styles.filter}>作用域类型
          <select className={styles.control} value={hgFilters.scopeType} disabled={Boolean(hgDeleteTarget)}
            onChange={(hgEvent) => this.hgFilter("scopeType", hgEvent.target.value)}>
            <option value="">全部类型</option>
            {Object.entries(HG_SCOPE_RESOURCE_KINDS).map(([hgType, hgKind]) =>
              <option key={hgType} value={hgType}>{hgKind.label}</option>)}
          </select>
        </label>
        <label className={styles.filter}>资源状态
          <select className={styles.control} value={hgFilters.status} disabled={Boolean(hgDeleteTarget)}
            onChange={(hgEvent) => this.hgFilter("status", hgEvent.target.value)}>
            <option value="">全部状态</option>
            <option value="1">启用</option>
            <option value="0">已停用</option>
          </select>
        </label>
        <HGButtonPage disabled={hgLoading || Boolean(hgDeleteTarget)} onClick={this.hgReload}>刷新</HGButtonPage>
      </div>
    );
  }

  /** 旧 IAM 和商城资源只读；业务资源按状态提供停用或永久删除入口。 */
  renderActions(hgRow) {
    if (hgRow.source !== "business") return <span className={styles.muted}>只读</span>;
    const hgCanManage = hgCanOpenOperation(this.context?.snapshot, "role_scope_resource"); // 快照须同时具备两项全局权限。
    const hgDisabled = this.state.hgDeleting || !hgCanManage; // 权限不足或资源写操作在途时禁用按钮。
    const hgActive = hgRow.status === 1; // 已停用的业务资源不再编辑。
    const hgActionLabel = hgActive ? "停用" : "永久删除"; // 两条路径明确区分，避免把停用当物理删除。
    return (
      <div className={styles.rowActions}>
        {this.props.pushPage && (
          <HGButtonPage appearance="link" disabled={hgDisabled || !hgActive} aria-label={`编辑 ${hgRow.name}`}
            onClick={() => this.props.pushPage("role_scope_resource_edit", { scopeType: hgRow.scopeType, scopeId: hgRow.id })}>编辑</HGButtonPage>
        )}
        <HGButtonPage appearance="link" danger disabled={hgDisabled} aria-label={`${hgActionLabel} ${hgRow.name}`}
          onClick={() => this.setState({ hgDeleteTarget: hgRow, hgDeleteError: "" })}>{hgActionLabel}</HGButtonPage>
      </div>
    );
  }

  hgColumns = hgTableColumns([
    { title: "资源名称", dataIndex: "name", align: "left", minWidth: 155,
      render: (hgName) => <span className={styles.resourceName}>{hgName || "未命名"}</span> },
    { title: "作用域类型", dataIndex: "scopeType", width: 114,
      render: (hgType) => <span className={styles.typeTag}>{HG_SCOPE_RESOURCE_KINDS[hgType]?.label || hgType}</span> },
    { title: "资源 ID", dataIndex: "id", align: "left", minWidth: 180,
      render: (hgID) => <code className={styles.resourceID}>{hgID}</code> },
    { title: "来源", dataIndex: "source", width: 103, render: (hgSource) => hgSourceLabel[hgSource] },
    { title: "状态", dataIndex: "status", width: 89,
      render: (hgStatus) => <span className={hgStatus === 1 ? styles.activeTag : styles.inactiveTag}>{hgStatus === 1 ? "启用" : "已停用"}</span> },
    // 固定列宽为两个按钮、间距及表格单元格内边距留足空间。
    { title: "操作", key: "actions", width: 196, render: (_hgValue, hgRow) => this.renderActions(hgRow) },
  ]); // 表格列稳定；行主键另含来源，避免旧店铺与商城记录混用。

  renderTable() {
    const { hgRows, hgLoading, hgError, hgPage, hgCursors, hgNext, hgDeleteTarget } = this.state; // 当前页及翻页边界。
    if (hgError) return <p className={styles.error} role="alert">{hgError}</p>;
    return (
      <>
        {!hgLoading && hgRows.length === 0 && <p className={styles.empty} role="status">没有符合筛选条件的作用域资源。</p>}
        <HGTablePage {...hgTableProps({
          columns: this.hgColumns, dataSource: hgRows,
          rowKey: (hgRow) => `${hgRow.source}:${hgRow.scopeType}:${hgRow.id}`,
          loading: hgLoading, fillHeight: false,
          pagination: {
            mode: "cursor", current: hgPage, pageSize: HG_SCOPE_RESOURCE_PAGE_SIZE,
            hasPreviousPage: !hgLoading && !hgDeleteTarget && hgCursors.length > 1,
            hasNextPage: !hgLoading && !hgDeleteTarget && Boolean(hgNext),
          },
          onChange: this.hgTurn,
        })} />
      </>
    );
  }

  renderDeleteDialog() {
    const {
      hgDeleteTarget, // 管理员刚选中的目标记录；关闭时为空。
      hgDeleting, // 写操作在途时不可关闭或重复确认。
      hgDeleteError, // 服务端拒绝时保留确认框及错误提示。
    } = this.state;
    if (!hgDeleteTarget) return null;
    const hgPermanent = hgDeleteTarget.status === 0; // 已停用项的确认文案须说明不可恢复。
    const hgActionLabel = hgPermanent ? "永久删除" : "停用"; // 与表格中选中的操作保持一致。
    const hgCanManage = hgCanOpenOperation(this.context?.snapshot, "role_scope_resource"); // 等待确认时权限可能已变化。
    return (
      <HGModalPage visible title={`${hgActionLabel}作用域资源`} closable={!hgDeleting} onClose={this.hgCloseDelete}
        footer={<div className={styles.actions}>
          <HGButtonPage disabled={hgDeleting} onClick={this.hgCloseDelete}>取消</HGButtonPage>
          <HGButtonPage type="primary" danger loading={hgDeleting} disabled={!hgCanManage} onClick={this.hgConfirmDelete}>
            确认{hgActionLabel}
          </HGButtonPage>
        </div>}>
        {hgPermanent ? (
          <p>确认永久删除「{hgDeleteTarget.name}」？此操作不可恢复。仅无历史角色绑定、无业务引用的已停用资源可删除。</p>
        ) : (
          <p>确认停用「{hgDeleteTarget.name}」？该资源将不再可用于授权，资源记录和历史绑定将保留。</p>
        )}
        {!hgPermanent && hgDeleteTarget.scopeType === "organization" &&
          <p className={styles.muted}>仍有启用项目或频道的组织不能停用。</p>}
        {hgDeleteError && <p className={styles.error} role="alert">{hgDeleteError}</p>}
      </HGModalPage>
    );
  }

  render() {
    return (
      <section className={styles.page}>
        <HGPageHeaderPage title="作用域资源"
          description="管理角色可以绑定到哪些业务对象。店铺和旧组织由原业务维护，在此仅供查看。"
          extra={this.renderAdd()} />
        <HGCardPage title="资源目录" className={styles.listCard}>
          {this.renderFilters()}
          {this.renderTable()}
        </HGCardPage>
        {this.renderDeleteDialog()}
      </section>
    );
  }
}

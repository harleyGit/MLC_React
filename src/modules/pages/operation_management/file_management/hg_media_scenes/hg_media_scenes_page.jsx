import React, { Component } from "react";
import HGButtonPage from "../../../../../components/hg_button/hg_button_page";
import { hgMessage } from "../../../../../components/hg_message/hg_message_page";
import HGModalPage from "../../../../../components/hg_modal/hg_modal_page";
import HGDropdownSelector from "../../../../../components/hg_dropdown_selector/hg_dropdown_selector";
import HGTablePage from "../../../../../components/hg_table/hg_table_page";
import { hgTableColumns, hgTableProps } from "../../../../../components/hg_table/hg_table_contract";
import { HGIAMContext } from "../../../../../modules/iam/hg_iam_provider";
import { hgCanOpenOperation } from "../../../../../modules/iam/hg_menu_access";
import HGMediaScenesVM, { HG_SCENE_LIMIT, HG_SCENE_MIB, HG_SCENE_MODULES } from "./hg_media_scenes_vm";
import styles from "./hg_media_scenes.module.css";

const hgEditor = "resource_media_scene_edit"; // 同一个隐藏路由负责新建与编辑。
const hgModules = [{ value: "", label: "所有模块" }, ...HG_SCENE_MODULES]; // 空值不限制模块。
const hgHistoryLimit = 100; // 仅保留最近 100 页的入口游标。

/** 运维场景目录，独立于对象存储是否启用。 */
export default class HGMediaScenesPage extends Component {
  static contextType = HGIAMContext; // 仅用于预测编辑按钮的可见性。
  static defaultProps = {
    pushPage: undefined, // 运维布局注入的隐藏子页导航，未注入时不显示新建和编辑入口。
  };

  state = {
    module: "", // 筛选表单的模块，空代表全部。
    prefix: "", // 筛选表单的编码前缀，空代表不限。
    filters: { module: "", prefix: "" }, // 当前已提交的过滤条件，避免翻页时使用未提交的输入。
    items: [], // 当前页，不缓存历史记录。
    cursors: [""], // 已访问分页的入口游标，空字符串仅用于首页。
    historyBase: 0, // 游标历史起点对应的零基页号。
    index: 0, // 零基当前页号。
    next: "", // 服务端返回的续页起点。
    loading: true, // 列表读取期间禁止翻页。
    error: "", // 列表失败文案。
    target: null, // 待确认删除的配置，null 表示未打开确认框。
    deleting: false, // 删除请求期间禁止重复提交。
    deleteError: "", // 确认框内的失败文案。
  };
  hgMounted = false; // 页面卸载后不更新状态。
  hgRequest = null; // 当前列表 AbortController，新的查询取消旧查询。

  componentDidMount() {
    this.hgMounted = true;
    this.load(this.state.filters, "", 0);
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgRequest?.abort();
  }

  canWrite = () => hgCanOpenOperation(this.context?.snapshot, hgEditor);

  /** 只接收当前请求结果；换筛选或回首页会丢弃旧游标。 */
  load = async (filters, cursor, index) => {
    this.hgRequest?.abort();
    const request = new AbortController(); // 从点击到响应期间唯一。
    this.hgRequest = request;
    this.setState((state) => ({
      filters, items: [], loading: true, error: "", next: "", index,
      cursors: (index === 0 ? [cursor] : [...state.cursors.slice(0, index - state.historyBase), cursor]).slice(-hgHistoryLimit),
      historyBase: index === 0 ? 0 : Math.max(state.historyBase, index - hgHistoryLimit + 1),
    }));
    try {
      const page = await HGMediaScenesVM.getList(filters, cursor, request.signal);
      if (!request.signal.aborted) this.setState({ items: page.items, next: page.next_cursor });
    } catch (error) {
      if (!request.signal.aborted) this.setState({ error: error.message || "文件场景查询失败" });
    } finally {
      if (!request.signal.aborted) this.setState({ loading: false });
    }
  };

  search = (event) => {
    event.preventDefault();
    const { module, prefix, deleting } = this.state;
    if (!deleting) return this.load({ module, prefix: prefix.trim().toLowerCase() }, "", 0);
  };

  turn = ({ current }) => {
    const { filters, index, cursors, historyBase, next, loading, deleting } = this.state;
    if (loading || deleting) return;
    const target = current - 1; // 表格对外页码从 1 开始。
    if (target === index + 1 && next) return this.load(filters, next, target);
    if (target === index - 1 && target >= historyBase) return this.load(filters, cursors[target - historyBase], target);
  };

  closeDelete = () => {
    if (!this.state.deleting) this.setState({ target: null, deleteError: "" });
  };

  /** 删除只停用配置和保留编码；成功后重新读取首页，不从前端猜测删除结果。 */
  confirmDelete = async () => {
    const { target, deleting, filters } = this.state;
    if (!target || deleting || !this.canWrite()) return;
    this.setState({ deleting: true, deleteError: "" });
    try {
      await HGMediaScenesVM.remove(target);
      if (!this.hgMounted) return;
      this.setState({ target: null });
      hgMessage.success("场景已删除，已有文件不受影响");
      this.load(filters, "", 0);
    } catch (error) {
      if (this.hgMounted) this.setState({ deleteError: error.message || "删除未确认，请重新查询配置" });
    } finally {
      if (this.hgMounted) this.setState({ deleting: false });
    }
  };

  renderFilters() {
    const { module, prefix, deleting } = this.state;
    return (
      <form className={styles.toolbar} onSubmit={this.search}>
        <label>所属模块 <HGDropdownSelector options={hgModules} value={module}
          onChange={(value) => this.setState({ module: value || "" })} /></label>
        <label>场景编码 <input className={styles.input} value={prefix} maxLength={32} placeholder="按编码前缀查询"
          onChange={(event) => this.setState({ prefix: event.target.value })} /></label>
        <HGButtonPage htmlType="submit" disabled={deleting}>查询</HGButtonPage>
        {this.canWrite() && this.props.pushPage &&
          <HGButtonPage type="primary" onClick={() => this.props.pushPage(hgEditor)}>新建场景</HGButtonPage>}
      </form>
    );
  }

  renderRowActions(item) {
    if (!this.canWrite()) return "只读";
    return (
      <div className={styles.actions}>
        {this.props.pushPage && <HGButtonPage size="small" disabled={this.state.deleting}
          onClick={() => this.props.pushPage(hgEditor, { purpose: item.value })}>编辑</HGButtonPage>}
        <HGButtonPage size="small" danger disabled={this.state.deleting}
          onClick={() => this.setState({ target: item, deleteError: "" })}>删除</HGButtonPage>
      </div>
    );
  }

  hgColumns = hgTableColumns([
    { title: "场景名称", dataIndex: "label", minWidth: 180, align: "left" },
    { title: "场景编码", dataIndex: "value", minWidth: 180, align: "left" },
    { title: "所属模块", dataIndex: "module", width: 86, render: (value) => HG_SCENE_MODULES.find((item) => item.value === value)?.label || value },
    { title: "文件类型", dataIndex: "mimes", minWidth: 240, align: "left", render: (value) => value.join(" / ") },
    { title: "大小上限", dataIndex: "max", width: 110, render: (value) => `${value / HG_SCENE_MIB} MiB` },
    { title: "启用状态", dataIndex: "enabled", width: 86, render: (value) => value ? "启用" : "停用" },
    { title: "操作", key: "actions", width: 144, render: (_, item) => this.renderRowActions(item) },
  ]);

  renderTable() {
    const { items, index, next, historyBase, loading, deleting } = this.state;
    return <HGTablePage {...hgTableProps({
      columns: this.hgColumns, rowKey: "value", dataSource: items, loading,
      pagination: {
        mode: "cursor", current: index + 1, pageSize: HG_SCENE_LIMIT,
        hasPreviousPage: !deleting && index > historyBase, hasNextPage: !deleting && Boolean(next),
      },
      onChange: this.turn,
    })} />;
  }

  renderDelete() {
    const { target, deleting, deleteError } = this.state;
    if (!target) return null;
    return (
      <HGModalPage visible title="删除文件场景" closable={!deleting} onClose={this.closeDelete}
        footer={<div className={styles.actions}>
          <HGButtonPage disabled={deleting} onClick={this.closeDelete}>取消</HGButtonPage>
          <HGButtonPage danger loading={deleting} onClick={this.confirmDelete}>确认删除</HGButtonPage>
        </div>}>
        <p>删除「{target.label}」后不能再按此场景申请上传，场景编码也不可复用。已有文件不会删除。</p>
        {deleteError && <p role="alert">{deleteError}</p>}
      </HGModalPage>
    );
  }

  render() {
    return (
      <section className={styles.page}>
        <h2>文件场景分类</h2>
        <p className={styles.description}>
          管理隔离上传的用途、文件类型和大小上限。每页 {HG_SCENE_LIMIT} 条，超过一页可在表格底部翻页。
          调整场景不会迁移已有文件。
        </p>
        {this.renderFilters()}
        {this.state.error && <p role="alert">{this.state.error}</p>}
        {this.renderTable()}
        {this.renderDelete()}
      </section>
    );
  }
}

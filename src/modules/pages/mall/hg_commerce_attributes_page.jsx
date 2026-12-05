import React from "react";
import HGTablePage from "../../../components/hg_table/hg_table_page";
import { hgTableColumns, hgTableProps } from "../../../components/hg_table/hg_table_contract.js";
import { HGIAMContext } from "../../iam/hg_iam_provider";
import { hgCanOpenOperation } from "../../iam/hg_menu_access.js";
import HGCommerceVM from "./hg_commerce_vm.js";
import { hgAttributeTypeLabels } from "./hg_commerce_attribute_form.js";
import styles from "./hg_commerce_studio.module.css";

const hgPageSize = 20; // 与服务端 keyset 页大小一致。

/** 运维商品属性库；分页组件只管理交互，页面不从首屏全量切片。 */
export default class HGCommerceAttributesPage extends React.Component {
  static contextType = HGIAMContext; // 当前账号 IAM 快照，实际读写仍经服务端检查。
  static defaultProps = {
    pushPage: undefined, // 运维壳注入的历史栈导航；没注入则不显示新建和编辑入口。
  };

  state = {
    hgRows: [], // 服务端当前页定义。
    hgCursors: [""], // 已读取页的起始游标；空字符串表示第一页。
    hgNext: "", // 下一页起点；空表示无后续。
    hgLoading: true, // 首次读取时显示加载状态。
    hgKeyword: "", // 可编辑搜索词，提交前不会重置分页。
    hgQuery: "", // 当前页绑定的名称/编码前缀，空为不限。
    hgEnabledOnly: false, // 当前搜索是否只纳入启用属性。
    hgPendingDelete: null, // 需确认停用的行；null 不执行任何写入。
    hgDeleting: false, // 等待权威删除响应，禁止重复提交。
    hgNotice: "", // 操作成功反馈。
    hgError: "", // 查询或写入失败提示。
  };
  hgSequence = 0; // 卸载或查询参数改变时使旧响应失效。

  componentDidMount() { void this.hgLoad(); }
  componentWillUnmount() { this.hgSequence += 1; }

  /** 指定游标栈和条件读取；网络失败时保留上一页翻页位置。 */
  hgLoad = async (hgCursors = this.state.hgCursors, hgQuery = this.state.hgQuery, hgEnabledOnly = this.state.hgEnabledOnly) => {
    const hgID = ++this.hgSequence; // 本次读取身份。
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgPage = await HGCommerceVM.attributePage(hgCursors.at(-1), hgQuery, hgEnabledOnly);
      if (hgID === this.hgSequence) {
        if (!hgPage.list.length && hgCursors.length > 1 && !hgPage.nextCursor) {
          await this.hgLoad(hgCursors.slice(0, -1), hgQuery, hgEnabledOnly);
          return;
        }
        this.setState({ hgRows: hgPage.list, hgNext: hgPage.nextCursor, hgCursors, hgQuery, hgEnabledOnly });
      }
    } catch (hgError) {
      if (hgID === this.hgSequence) this.setState({ hgError: hgError.message || "商品属性读取失败" });
    } finally {
      if (hgID === this.hgSequence) this.setState({ hgLoading: false });
    }
  };

  hgChangePage = ({ current }) => {
    const { hgCursors, hgNext, hgLoading, hgDeleting } = this.state; // 仅允许从最新页向相邻页移动。
    if (hgLoading || hgDeleting) return;
    if (current === hgCursors.length + 1 && hgNext) void this.hgLoad([...hgCursors, hgNext]);
    if (current === hgCursors.length - 1) void this.hgLoad(hgCursors.slice(0, -1));
  };

  hgCan = (hgKey) => hgCanOpenOperation(this.context?.snapshot, hgKey);

  /** 停用后的版本由后端更新，刷新时仍沿用当前搜索条件与页。 */
  hgDelete = async () => {
    const { hgDeleting, hgPendingDelete } = this.state; // 不信任显示名称来定位写入。
    if (hgDeleting || !hgPendingDelete) return;
    const hgSeq = this.hgSequence; // 卸载后不回填旧结果。
    this.setState({ hgDeleting: true, hgNotice: "", hgError: "" });
    try {
      await HGCommerceVM.deleteAttribute(hgPendingDelete.attributeId, hgPendingDelete.version);
      if (hgSeq === this.hgSequence) {
        this.setState({ hgPendingDelete: null, hgDeleting: false, hgNotice: "属性已停用，历史商品与模板不受影响。" });
        await this.hgLoad();
      }
    } catch (hgError) {
      if (hgSeq === this.hgSequence) this.setState({ hgDeleting: false, hgError: hgError.message || "停用失败，请重新查询属性版本" });
    }
  };

  renderToolbar() {
    const { hgKeyword, hgEnabledOnly, hgLoading, hgDeleting } = this.state; // 控件与当前请求启用状态。
    return <form className={styles.row} role="search" onSubmit={(hgEvent) => {
      hgEvent.preventDefault();
      void this.hgLoad([""], hgKeyword.trim(), hgEnabledOnly);
    }}>
      <label className={styles.field}>属性名称或编码<input type="search" maxLength={32} value={hgKeyword}
        onChange={(hgEvent) => this.setState({ hgKeyword: hgEvent.target.value })} placeholder="输入名称或编码前缀" /></label>
      <button type="submit" className={styles.secondary} disabled={hgLoading || hgDeleting}>查询</button>
      <label className={styles.checkbox}><input type="checkbox" checked={hgEnabledOnly} disabled={hgLoading || hgDeleting}
        onChange={(hgEvent) => { void this.hgLoad([""], hgKeyword.trim(), hgEvent.target.checked); }} /> 仅已启用</label>
    </form>;
  }

  renderActions(hgRow) {
    const hgEditable = this.hgCan("mall_commerce_attribute_edit"); // 只决定展示能力，不代替 API 授权。
    if (!hgEditable) return "—";
    return <div className={styles.row}>
      {this.props.pushPage && <button type="button" className={styles.secondary} aria-label={`编辑${hgRow.name}`}
        onClick={() => this.props.pushPage("mall_commerce_attribute_edit", { attributeId: hgRow.attributeId })}>编辑</button>}
      <button type="button" className={styles.danger} aria-label={`删除${hgRow.name}`} disabled={!hgRow.enabled || this.state.hgDeleting}
        onClick={() => this.setState({ hgPendingDelete: hgRow, hgError: "", hgNotice: "" })}>删除</button>
    </div>;
  }

  renderDelete() {
    const { hgPendingDelete, hgDeleting } = this.state; // 确认信息不改变现有商品。
    if (!hgPendingDelete) return null;
    return <section className={`${styles.box} ${styles.stack}`} aria-labelledby="hg-attribute-delete-title">
      <h2 id="hg-attribute-delete-title">停用「{hgPendingDelete.name}」？</h2>
      <p className={styles.muted}>删除只会停用该属性。已发布模板、SKU 和历史订单继续保留原值。</p>
      <div className={styles.row}>
        <button type="button" className={styles.danger} disabled={hgDeleting} onClick={this.hgDelete}>{hgDeleting ? "处理中…" : "确认停用"}</button>
        <button type="button" className={styles.secondary} disabled={hgDeleting} onClick={() => this.setState({ hgPendingDelete: null })}>取消</button>
      </div>
    </section>;
  }

  renderTable() {
    const { hgRows, hgCursors, hgNext, hgLoading } = this.state; // 列表与相邻页导航状态。
    const hgColumns = hgTableColumns([
      { title: "属性", dataIndex: "name", minWidth: 150, align: "left", render: (hgName, hgRow) => <><strong>{hgName}</strong><br /><code>{hgRow.code}</code></> },
      { title: "数据类型", dataIndex: "dataType", minWidth: 90, render: (hgType) => hgAttributeTypeLabels[hgType] || hgType },
      { title: "标准值", dataIndex: "optionCount", minWidth: 75, render: (hgCount) => hgCount ?? 0 },
      { title: "状态", dataIndex: "enabled", minWidth: 80, render: (hgEnabled) => hgEnabled ? "已启用" : "已停用" },
      { title: "操作", key: "actions", minWidth: 170, align: "left", render: (_, hgRow) => this.renderActions(hgRow) },
    ]); // 固定最小列宽，窄屏仅在表格内横向滚动。
    return <HGTablePage {...hgTableProps({
      columns: hgColumns, dataSource: hgRows, rowKey: "attributeId", loading: hgLoading, fillHeight: false,
      pagination: { mode: "cursor", current: hgCursors.length, pageSize: hgPageSize, hasPreviousPage: hgCursors.length > 1, hasNextPage: Boolean(hgNext) },
      onChange: this.hgChangePage,
    })} />;
  }

  render() {
    const { hgNotice, hgError } = this.state; // 权威状态提示。
    return <main className={styles.studio} aria-label="商品属性库">
      <header className={styles.hero}>
        <div><span className={styles.eyebrow}>商城运维 · 公共字典</span><h1>商品属性</h1><p className={styles.muted}>集中维护可复用的属性与标准值；属性在商品里的用途由类目模板决定。</p></div>
        {this.props.pushPage && this.hgCan("mall_commerce_attribute_create") && <button type="button" className={styles.primary}
          onClick={() => this.props.pushPage("mall_commerce_attribute_create")}>新建属性</button>}
      </header>
      {hgError && <p className={styles.error} role="alert">{hgError}</p>}
      {hgNotice && <p className={styles.notice} role="status">{hgNotice}</p>}
      {this.renderDelete()}
      <section className={`${styles.surface} ${styles.stack}`}>{this.renderToolbar()}{this.renderTable()}</section>
    </main>;
  }
}

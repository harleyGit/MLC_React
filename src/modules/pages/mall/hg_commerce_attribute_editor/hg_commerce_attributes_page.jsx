import React from "react";
import HGAdaptiveFilter from "../../../../components/hg_layout/hg_adaptive_filter";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector";
import {
  hgTableColumns,
  hgTableProps,
} from "../../../../components/hg_table/hg_table_contract.js";
import HGTablePage from "../../../../components/hg_table/hg_table_page";
import { HGIAMContext } from "../../../iam/hg_iam_provider";
import { hgCanOpenOperation } from "../../../iam/hg_menu_access.js";
import { hgAttributeTypeLabels } from "./hg_commerce_attribute_form.js";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceVM from "../hg_commerce_vm.js";
import editor from "./hg_commerce_attribute_editor.module.css";

const hgPageSize = 20; // 与服务端 keyset 页大小一致。
const hgInitialFilters = { groupCode: "", dataType: "", status: "" }; // 空条件保留旧的全集查询。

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
    hgFilters: hgInitialFilters, // 搜索表单正在编辑的分组、类型、启停状态。
    hgAppliedFilters: hgInitialFilters, // 当前分页游标对应的条件。
    hgGroups: [], // 字典分组，首次加载失败仍可按其它条件查询。
    hgReferences: null, // 当前展示引用的属性、结果页和错误；null 表示关闭面板。
    hgPendingDelete: null, // 需确认停用的行；null 不执行任何写入。
    hgDeleting: false, // 等待权威删除响应，禁止重复提交。
    hgNotice: "", // 操作成功反馈。
    hgError: "", // 查询或写入失败提示。
  };
  hgSequence = 0; // 卸载或查询参数改变时使旧响应失效。
  hgReferenceSequence = 0; // 引用面板关闭或切换后丢弃在途结果。
  hgMounted = false; // 分组是独立请求，不与搜索竞态共用序列。

  componentDidMount() {
    this.hgMounted = true;
    void this.hgLoad();
    void HGCommerceVM.attributeGroups()
      .then((hgGroups) => {
        if (this.hgMounted) this.setState({ hgGroups });
      })
      .catch(() => {
        /* 其它搜索条件仍可用。 */
      });
  }
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgSequence += 1;
    this.hgReferenceSequence += 1;
  }

  /** 指定游标栈和条件读取；网络失败时保留上一页翻页位置。 */
  hgLoad = async (
    hgCursors = this.state.hgCursors,
    hgQuery = this.state.hgQuery,
    hgFilters = this.state.hgAppliedFilters
  ) => {
    const hgID = ++this.hgSequence; // 本次读取身份。
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgPage = await HGCommerceVM.attributePage(
        hgCursors.at(-1),
        hgQuery,
        hgFilters.status === "enabled",
        hgFilters
      );
      if (hgID === this.hgSequence) {
        if (!hgPage.list.length && hgCursors.length > 1 && !hgPage.nextCursor) {
          await this.hgLoad(hgCursors.slice(0, -1), hgQuery, hgFilters);
          return;
        }
        this.setState({
          hgRows: hgPage.list,
          hgNext: hgPage.nextCursor,
          hgCursors,
          hgQuery,
          hgAppliedFilters: hgFilters,
        });
      }
    } catch (hgError) {
      if (hgID === this.hgSequence)
        this.setState({ hgError: hgError.message || "商品属性读取失败" });
    } finally {
      if (hgID === this.hgSequence) this.setState({ hgLoading: false });
    }
  };

  hgChangePage = ({ current }) => {
    const { hgCursors, hgNext, hgLoading, hgDeleting } = this.state; // 仅允许从最新页向相邻页移动。
    if (hgLoading || hgDeleting) return;
    if (current === hgCursors.length + 1 && hgNext)
      void this.hgLoad([...hgCursors, hgNext]);
    if (current === hgCursors.length - 1)
      void this.hgLoad(hgCursors.slice(0, -1));
  };

  hgCan = (hgKey) => hgCanOpenOperation(this.context?.snapshot, hgKey);

  /** 引用预览按游标读取，一个面板只保留当前一页。 */
  hgLoadReferences = async (hgRow, hgCursor = "") => {
    const hgSeq = ++this.hgReferenceSequence;
    this.setState({
      hgReferences: { hgRow, hgLoading: true, hgPage: null, hgError: "" },
    });
    try {
      const hgPage = await HGCommerceVM.attributeReferences(
        hgRow.attributeId,
        hgCursor
      );
      if (hgSeq === this.hgReferenceSequence)
        this.setState({ hgReferences: { hgRow, hgPage } });
    } catch (hgError) {
      if (hgSeq === this.hgReferenceSequence)
        this.setState({ hgReferences: { hgRow, hgError: hgError.message } });
    }
  };

  /** 停用后的版本由后端更新，刷新时仍沿用当前搜索条件与页。 */
  hgDelete = async () => {
    const { hgDeleting, hgPendingDelete } = this.state; // 不信任显示名称来定位写入。
    if (hgDeleting || !hgPendingDelete) return;
    const hgSeq = this.hgSequence; // 卸载后不回填旧结果。
    this.setState({ hgDeleting: true, hgNotice: "", hgError: "" });
    try {
      await HGCommerceVM.deleteAttribute(
        hgPendingDelete.attributeId,
        hgPendingDelete.version
      );
      if (hgSeq === this.hgSequence) {
        this.setState({
          hgPendingDelete: null,
          hgDeleting: false,
          hgNotice: "属性已停用，历史商品与模板不受影响。",
        });
        await this.hgLoad();
      }
    } catch (hgError) {
      if (hgSeq === this.hgSequence)
        this.setState({
          hgDeleting: false,
          hgError: hgError.message || "停用失败，请重新查询属性版本",
        });
    }
  };

  /** 用独立的表单值编辑筛选，提交时才应用并从第一页查询。 */
  renderToolbar() {
    const { hgKeyword, hgGroups, hgFilters, hgLoading, hgDeleting } =
      this.state; // 控件与当前请求启用状态。
    const hgDropdowns = [
      {
        key: "groupCode",
        label: "分组",
        options: [
          { value: "", label: "全部分组" },
          ...hgGroups.map(({ code, name }) => ({ value: code, label: name })),
        ],
      },
      {
        key: "dataType",
        label: "类型",
        options: [
          { value: "", label: "全部类型" },
          ...Object.entries(hgAttributeTypeLabels).map(([value, label]) => ({
            value,
            label,
          })),
        ],
      },
      {
        key: "status",
        label: "状态",
        options: [
          { value: "", label: "全部状态" },
          { value: "enabled", label: "已启用" },
          { value: "disabled", label: "已停用" },
        ],
      },
    ]; // key 对应请求字段，每组的首个空值选项表示不限。
    return (
      <form
        className={`${styles.row} ${editor.attributeToolbar}`}
        role="search"
        onSubmit={(hgEvent) => {
          hgEvent.preventDefault();
          void this.hgLoad([""], hgKeyword.trim(), hgFilters);
        }}
      >
        <label className={`${styles.field} ${editor.attributeKeyword}`}>
          属性名称或编码
          <input
            type="search"
            maxLength={32}
            value={hgKeyword}
            onChange={(hgEvent) =>
              this.setState({ hgKeyword: hgEvent.target.value })
            }
            placeholder="输入名称或编码前缀"
          />
        </label>
        {hgDropdowns.map(({ key, label, options }) => {
          const hgId = `hg-attribute-filter-${key}`; // 标签只关联触发按钮。
          return (
            <div className={`${styles.field} ${editor.attributeFilter}`} key={key}>
              <label htmlFor={hgId}>{label}</label>
              <HGDropdownSelector
                id={hgId}
                options={options}
                value={hgFilters[key]}
                placeholder={options[0].label}
                onChange={(hgValue) =>
                  this.setState(({ hgFilters: hgCurrentFilters }) => ({
                    hgFilters: { ...hgCurrentFilters, [key]: hgValue },
                  }))
                }
              />
            </div>
          );
        })}
        <button
          type="submit"
          className={styles.secondary}
          disabled={hgLoading || hgDeleting}
        >
          查询
        </button>
      </form>
    );
  }

  /** 用单行按钮组保留操作顺序，交给表格按内容计算列宽。 */
  renderActions(hgRow) {
    const hgEditable = this.hgCan("mall_commerce_attribute_edit"); // 只决定展示能力，不代替 API 授权。
    const hgCopyable =
      this.props.pushPage && this.hgCan("mall_commerce_attribute_create");
    if (!hgEditable && !hgCopyable) return "—";
    return (
      <div className={`${styles.row} ${editor.attributeActions}`}>
        {hgEditable && this.props.pushPage && (
          <button
            type="button"
            className={styles.secondary}
            aria-label={`编辑${hgRow.name}`}
            onClick={() =>
              this.props.pushPage("mall_commerce_attribute_edit", {
                attributeId: hgRow.attributeId,
              })
            }
          >
            编辑
          </button>
        )}
        {hgCopyable && (
          <button
            type="button"
            className={styles.secondary}
            aria-label={`复制${hgRow.name}`}
            onClick={() =>
              this.props.pushPage("mall_commerce_attribute_create", {
                copyFrom: hgRow.attributeId,
              })
            }
          >
            复制
          </button>
        )}
        {hgEditable && (
          <button
            type="button"
            className={styles.danger}
            aria-label={`停用${hgRow.name}`}
            disabled={!hgRow.enabled || this.state.hgDeleting}
            onClick={() =>
              this.setState({
                hgPendingDelete: hgRow,
                hgError: "",
                hgNotice: "",
              })
            }
          >
            停用
          </button>
        )}
      </div>
    );
  }

  renderReferences() {
    const hgReferences = this.state.hgReferences; // 点击引用计数后才加载。
    if (!hgReferences) return null;
    const { hgRow, hgLoading, hgPage, hgError } = hgReferences;
    return (
      <section
        className={`${styles.box} ${styles.stack}`}
        aria-labelledby="hg-attribute-reference-title"
      >
        <div className={`${styles.row} ${styles.split}`}>
          <h2 id="hg-attribute-reference-title">
            「{hgRow.name}」直接引用类目
          </h2>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              this.hgReferenceSequence += 1;
              this.setState({ hgReferences: null });
            }}
          >
            关闭
          </button>
        </div>
        {hgLoading && <p role="status">正在读取引用…</p>}
        {hgError && (
          <p className={styles.error} role="alert">
            {hgError}
          </p>
        )}
        {hgPage &&
          (hgPage.list.length ? (
            <ul>
              {hgPage.list.map((hgItem) => (
                <li key={hgItem.categoryId}>
                  {hgItem.name} · {hgItem.categoryId}
                  {hgItem.sale ? " · 销售规格" : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p>暂无直接引用。</p>
          ))}
        {hgPage?.nextCursor && (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => this.hgLoadReferences(hgRow, hgPage.nextCursor)}
          >
            下一页
          </button>
        )}
      </section>
    );
  }

  renderDelete() {
    const { hgPendingDelete, hgDeleting } = this.state; // 确认信息不改变现有商品。
    if (!hgPendingDelete) return null;
    return (
      <section
        className={`${styles.box} ${styles.stack}`}
        aria-labelledby="hg-attribute-delete-title"
      >
        <h2 id="hg-attribute-delete-title">停用「{hgPendingDelete.name}」？</h2>
        <p className={styles.muted}>
          删除只会停用该属性。已发布模板、SKU 和历史订单继续保留原值。
        </p>
        <div className={styles.row}>
          <button
            type="button"
            className={styles.danger}
            disabled={hgDeleting}
            onClick={this.hgDelete}
          >
            {hgDeleting ? "处理中…" : "确认停用"}
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={hgDeleting}
            onClick={() => this.setState({ hgPendingDelete: null })}
          >
            取消
          </button>
        </div>
      </section>
    );
  }

  renderTable() {
    const { hgRows, hgCursors, hgNext, hgLoading } = this.state; // 列表与相邻页导航状态。
    const hgColumns = hgTableColumns([
      {
        title: "属性",
        dataIndex: "name",
        minWidth: 150,
        align: "left",
        render: (hgName, hgRow) => (
          <>
            <strong>{hgName}</strong>
            <br />
            <code>{hgRow.code}</code>
          </>
        ),
      },
      {
        title: "数据类型",
        dataIndex: "dataType",
        minWidth: 90,
        render: (hgType) => hgAttributeTypeLabels[hgType] || hgType,
      },
      {
        title: "SKU 可用",
        dataIndex: "skuCapable",
        minWidth: 90,
        render: (hgValue) => (hgValue ? "是" : "否"),
      },
      {
        title: "引用类目",
        dataIndex: "referenceCount",
        minWidth: 90,
        render: (hgCount, hgRow) =>
          hgCount ? (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => this.hgLoadReferences(hgRow)}
            >
              {hgCount > 100 ? "100+" : hgCount}
            </button>
          ) : (
            0
          ),
      },
      {
        title: "标准值",
        dataIndex: "optionCount",
        minWidth: 75,
        render: (hgCount) => hgCount ?? 0,
      },
      {
        title: "状态",
        dataIndex: "enabled",
        minWidth: 80,
        render: (hgEnabled) => (hgEnabled ? "已启用" : "已停用"),
      },
      {
        title: "操作",
        key: "actions",
        minWidth: 170, // 空列表的下限；有记录时按按钮组的实际宽度撑开。
        align: "left",
        render: (_, hgRow) => this.renderActions(hgRow),
      },
    ]); // 保留最小列宽，容器放不下各列时仅在表格内横向滚动。
    return (
      <HGTablePage
        {...hgTableProps({
          columns: hgColumns,
          dataSource: hgRows,
          rowKey: "attributeId",
          loading: hgLoading,
          fillHeight: false,
          pagination: {
            mode: "cursor",
            current: hgCursors.length,
            pageSize: hgPageSize,
            hasPreviousPage: hgCursors.length > 1,
            hasNextPage: Boolean(hgNext),
          },
          onChange: this.hgChangePage,
        })}
      />
    );
  }

  render() {
    const { hgNotice, hgError } = this.state; // 权威状态提示。
    return (
      <main
        className={`${styles.studio} ${styles.fitContent}`}
        aria-label="商品属性库"
      >
        <header className={`${styles.hero} ${editor.attributeLibraryHeader}`}>
          <h1>商品属性</h1>
          {this.props.pushPage &&
            this.hgCan("mall_commerce_attribute_create") && (
              <button
                type="button"
                className={styles.primary}
                onClick={() =>
                  this.props.pushPage("mall_commerce_attribute_create")
                }
              >
                新建属性
              </button>
            )}
          <p className={styles.muted}>
            维护公共属性和标准值，类目模板决定具体用途。
          </p>
        </header>
        {hgError && (
          <p className={styles.error} role="alert">
            {hgError}
          </p>
        )}
        {hgNotice && (
          <p className={styles.notice} role="status">
            {hgNotice}
          </p>
        )}
        {this.renderDelete()}
        {this.renderReferences()}
        <section className={`${styles.surface} ${styles.stack}`}>
           <HGAdaptiveFilter title="筛选商品属性">{this.renderToolbar()}</HGAdaptiveFilter>
          {this.renderTable()}
        </section>
      </main>
    );
  }
}

import React from "react";
import styles from "./hg_table.module.css";
import { hgCollectionOffsets, hgCollectionStart } from "../hg_collection_view/hg_collection_layout.js";
import HGEmptyState from "../hg_empty_state/hg_empty_state.jsx";
import { syncHorizontalScroll } from "./hg_table_scroll.js";
import { hgStartDrag, hgMoveDrag } from "../hg_drag_scroll/hg_drag_scroll.js";
import { HGReorder } from "../hg_drag_scroll/hg_reorder.js";
import hgReorderStyles from "../hg_drag_scroll/hg_reorder.module.css";
import {
  HG_TABLE_COLUMN_DEFAULTS,
  HG_TABLE_PAGINATION_DEFAULTS,
  hgTableColumns,
  hgNormalizeTableAlign,
} from "./hg_table_contract.js";

/**
 * 默认行高（px）。
 */
const ROW_HEIGHT = 48;

/**
 * sectionHeader 默认高度（px）。
 */
const SECTION_HEADER_HEIGHT = 40;

/**
 * sectionFooter 默认高度（px）。
 */
const SECTION_FOOTER_HEIGHT = 32;

/**
 * 上下缓冲行数。
 */
const BUFFER_ROWS = 5;

/** 填充模式首次测量前的表体估算高度（px），不用于自然高度列表。 */
const FILL_BODY_ESTIMATE = 500;
const HG_MEASURED_MIN_ROWS = 60; // 固定列宽的长自动行高表默认窗口化，小表省去测高成本。
const HG_MEASURED_OVERSCAN = ROW_HEIGHT * BUFFER_ROWS; // 自动行高的预渲染缓冲（px），不假设实际行高。

/**
 * @typedef {'left'|'center'|'right'} HGTableAlign
 * 表格支持的水平对齐枚举；非法值统一回落到 center。
 */

/**
 * @typedef {Object} HGTableColumn
 * @property {React.Key} [key] 列的稳定标识；缺省依次使用 dataIndex 或 title。
 * @property {React.ReactNode} [title] 表头内容。
 * @property {string} [dataIndex] 当前列读取的记录字段。
 * @property {number} [width] 固定列宽（px）；自然行高下缺省列宽由实际内容撑开。
 * @property {number} [minWidth] 弹性列最小宽度（px）。
 * @property {HGTableAlign} [align] 当前列标题和内容的水平对齐；优先级高于 HGTablePage.align。
 * @property {HGTableAlign} [titleAlign] 仅覆盖当前列表头对齐；优先级高于当前列 align。
 * @property {(value: any, record: any, index: number) => React.ReactNode} [render] 当前列内容渲染函数。
 */

/**
 * 虚拟行类型枚举。
 * 职责：标识 flatten 后每行的渲染类型。
 */
const ROW_TYPE = {
  SECTION_HEADER: "sectionHeader",
  CELL: "cell",
  SECTION_FOOTER: "sectionFooter",
};

/**
 * 将 sections 数组 flatten 为虚拟行列表。
 * 职责：将多 section 数据展平为 [{type, sectionIndex, rowIndex?, height, ...}]，
 *       同时计算每行的累计偏移量，用于虚拟滚动定位。
 * @param {Array} sections - section 数组。
 * @returns {{ items: Array, totalHeight: number, sectionMetas: Array }} 展平后的行列表、总高度与 section 元数据。
 */
function flattenSections(sections) {
  const items = [];
  const sectionMetas = [];
  let cumulativeTop = 0;

  sections.forEach((section, sIdx) => {
    const headerHeight = section.headerHeight || SECTION_HEADER_HEIGHT;
    const footerHeight = section.footerHeight || SECTION_FOOTER_HEIGHT;
    const showHeader = section.header !== undefined && section.header !== null && section.header !== false;
    const showFooter = section.footer !== undefined && section.footer !== null && section.footer !== false;

    const sectionStart = cumulativeTop;
    let sectionEnd = cumulativeTop;
    let headerItem = null;

    if (showHeader) {
      headerItem = {
        type: ROW_TYPE.SECTION_HEADER,
        sectionIndex: sIdx,
        height: headerHeight,
        top: cumulativeTop,
        data: section,
      };
      items.push(headerItem);
      cumulativeTop += headerHeight;
    }

    const rows = section.data || [];
    rows.forEach((record, rIdx) => {
      items.push({
        type: ROW_TYPE.CELL,
        sectionIndex: sIdx,
        rowIndex: rIdx,
        height: ROW_HEIGHT,
        top: cumulativeTop,
        record,
        data: section,
      });
      cumulativeTop += ROW_HEIGHT;
    });

    if (showFooter) {
      items.push({
        type: ROW_TYPE.SECTION_FOOTER,
        sectionIndex: sIdx,
        height: footerHeight,
        top: cumulativeTop,
        data: section,
      });
      cumulativeTop += footerHeight;
    }

    sectionEnd = cumulativeTop;
    sectionMetas.push({
      index: sIdx,
      section,
      start: sectionStart,
      end: sectionEnd,
      headerHeight: showHeader ? headerHeight : 0,
      footerHeight: showFooter ? footerHeight : 0,
      hasHeader: showHeader,
      hasFooter: showFooter,
    });
  });

  return { items, totalHeight: cumulativeTop, sectionMetas };
}

/**
 * 二分查找：找到第一个 top + height > scrollTop 的 item 索引。
 * @param {Array} items - flatten 后的行列表。
 * @param {number} scrollTop - 当前滚动偏移。
 * @returns {number} 可见区域起始索引。
 */
function findStartIndex(items, scrollTop) {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].top + items[mid].height <= scrollTop) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(0, lo);
}

/** 表头和表体共用列宽；内容宽度未启用时沿用虚拟表格的弹性列。 */
function getColumnStyle(col, isHeader = false, hgContentWidth) {
  // 自然行高用共同的内容宽度作为伸展基准；剩余空间继续分给弹性列。
  const hgFlexStyle = hgContentWidth === undefined
    ? { flex: "1 0 0" }
    : { "--hg-table-column-basis": `${hgContentWidth}px` };
  const widthStyle = col.width
    ? { width: col.width, flex: `0 0 ${col.width}px` }
    : { ...hgFlexStyle, minWidth: col.minWidth ?? 0 }; // 显式最小宽度始终生效。
  const requestedAlign = isHeader ? col.titleAlign ?? col.align : col.align; // 标题未单独配置时沿用列对齐方式。
  const align = hgNormalizeTableAlign(requestedAlign); // 缺省或非法值统一居中。
  return isHeader
    ? { ...widthStyle, textAlign: align }
    : { ...widthStyle, textAlign: align, justifyContent: { left: "flex-start", center: "center", right: "flex-end" }[align] };
}

/**
 * sectionHeader 行组件（PureComponent）。
 * 职责：渲染 section 头部区域。
 */
/**
 * @typedef {object} HGTableSectionProps
 * @property {Object|null} section 必传，无默认值；父表格提供的分组，null 表示该槽无内容。
 * @property {Array<any>} columns 必传，无默认值；传给分组 header/footer 渲染函数的列定义。
 */
/** @extends {React.PureComponent<HGTableSectionProps>} */
class VirtualSectionHeader extends React.PureComponent {
  render() {
    const { section, columns } = this.props;
    if (!section) return null;

    const header = section.header;
    if (typeof header === "function") {
      return <div className={styles.sectionHeader}>{header(section, columns)}</div>;
    }
    return <div className={styles.sectionHeader}>{header}</div>;
  }
}

/**
 * sectionFooter 行组件（PureComponent）。
 * 职责：渲染 section 尾部区域。
 */
/** @extends {React.PureComponent<HGTableSectionProps>} */
class VirtualSectionFooter extends React.PureComponent {
  render() {
    const { section, columns } = this.props;
    if (!section) return null;

    const footer = section.footer;
    if (typeof footer === "function") {
      return <div className={styles.sectionFooter}>{footer(section, columns)}</div>;
    }
    return <div className={styles.sectionFooter}>{footer}</div>;
  }
}

/**
 * 单行组件（PureComponent）。
 * 职责：渲染一行中所有单元格。以 poolIndex 为 key 实现 React 级 cell 复用。
 */
/**
 * @typedef {object} HGTableRowProps
 * @property {Array<any>} columns 必传，无默认值；父表格传入包含选择列的最终列定义。
 * @property {Object|null} record 必传，无默认值；null 表示复用池中的空槽。
 * @property {number} rowIndex 必传，无默认值；真实数据行号，从 0 开始。
 * @property {number} [stripeIndex] 默认使用 rowIndex；分组序号相同的行使用相同斑马纹。
 * @property {boolean} [autoRowHeight=false] 默认固定行高，true 允许内容换行撑高。
 * @property {number[]} [hgContentColumnWidths=undefined] 自然行高模式共享的列内容宽度（px）；缺省使用虚拟列表列宽，空数组表示尚未测量。
 * @property {boolean} [selected=false] 默认未选中，true 使用选中底色。
 * @property {Function} [onSelect] 默认 undefined 不响应行选择；传入后点击非交互内容可选中行。
 * @property {React.ReactNode} [rowAction] 默认 undefined 不渲染行尾操作。
 * @property {boolean} [reserveRowAction=false] 默认不预留行尾区域；父表格有操作列时统一开启。
 * @property {boolean} [hgMobileCard=false] 自然行高的非分组表可在手机端用同一行显示字段标签。
 * @property {ReturnType<HGReorder["hgBind"]>} [hgReorder] 当前行的拖动把手和落点事件；不可移动时为空。
 */
/** @extends {React.PureComponent<HGTableRowProps>} */
class VirtualRow extends React.PureComponent {
  render() {
    // stripeIndex 缺省为实际行号；分组时可由表格注入同一根节点的序号，让父子行共用背景色。
    // reserveRowAction 即使叶子行没有按钮，也保持与表头相同的末列宽度。
    const { columns, record, rowIndex, stripeIndex = rowIndex, autoRowHeight, hgContentColumnWidths, selected, onSelect, rowAction, reserveRowAction } = this.props;
    const { hgReorder } = this.props; // 只有本行参与排序时才会绑定拖放事件。
    const { hgMobileCard } = this.props;
    if (!record) return <div className={styles.row} />;

    return (
      // autoRowHeight 开启时，行不再依赖固定 48px 高度，由单元格内容自然撑开。
      <div
        {...hgReorder?.hgRowProps}
        // 默认按实际行号交替；分组时按调用方提供的根节点序号着色，避免子行与父行颜色不同。
        className={`${styles.row} ${styles.dataRow} ${stripeIndex % 2 === 1 ? styles.stripedRow : ""} ${autoRowHeight ? styles.autoHeightRow : ""} ${selected ? styles.selectedRow : ""} ${onSelect ? styles.selectableRow : ""} ${reserveRowAction ? styles.actionRow : ""}`}
        onClick={onSelect ? (event) => {
          // 行内操作及选择控件自行处理点击，避免冒泡后再次切换选中状态。
          if (!event.target.closest("button, input, a, select, textarea, label")) {
            onSelect(record);
          }
        } : undefined}
      >
        {columns.map((col, hgIndex) => {
          const value = record[col.dataIndex];
          const rendered = col.hgReorder
            ? hgReorder?.hgHandleProps && (
                <button type="button" className={hgReorderStyles.handle} {...hgReorder.hgHandleProps}>⠿</button>
              )
            : col.render ? col.render(value, record, rowIndex) : value;
          const hgAutoWidth = hgContentColumnWidths !== undefined && !col.width; // 无固定宽度时，该单元格才参与测量。
          const hgMobileLabel = hgMobileCard ? col.responsive?.mobileLabel ?? col.title : null;
          return (
            <div
              key={col.key || col.dataIndex || col.title}
              // autoHeightCell 负责取消省略号和单行限制，让长字段按列宽换行完整展示。
              className={`${styles.cell} ${autoRowHeight ? styles.autoHeightCell : ""} ${hgAutoWidth ? styles.autoWidthCell : ""}`}
              style={getColumnStyle(col, false, hgAutoWidth ? hgContentColumnWidths[hgIndex] ?? 0 : undefined)}
              data-mobile-hidden={hgMobileCard && col.responsive?.mobileVisible === false ? "true" : undefined}
              data-mobile-primary={hgMobileCard && col.responsive?.priority === 1 ? "true" : undefined}
            >
              {typeof hgMobileLabel === "string" && hgMobileLabel && <span className={styles.cardLabel}>{hgMobileLabel}</span>}
              {rendered}
            </div>
          );
        })}
        {rowAction && <span className={styles.rowAction}>{rowAction}</span>}
      </div>
    );
  }
}

/**
 * 自定义表格组件，替代 antd Table。
 *
 * 类似 UITableView 的视口窗口：固定行高复用槽位；自动行高窗口使用业务 key
 * 保留前后窗口共有的行以及至多一个有焦点的离屏行。自然高度依旧支持完整内容测宽。
 *
 * Section 支持：
 *   - sections prop：[{header?, footer?, data: [...], headerHeight?, footerHeight?}]
 *   - header/footer 可为 string 或 (section, columns) => ReactNode
 *   - header/footer 可选显示，不传则不渲染
 *   - 多 section 时自动 flatten 为 sectionHeader/cell/footer 混合虚拟列表
 *   - sectionHeader 吸顶：滚动时当前 section 的 header 固定在顶部
 *   - sectionFooter 吸底：滚动时当前 section 的 footer 固定在底部
 *
 * 输入：columns, dataSource, sections, rowKey, loading, pagination, onChange, width, height, scroll, fillHeight, align, rowSelection, renderRowAction, getRowStripeIndex, rowHover。
 * rowHover：数据行是否在鼠标悬浮时改变背景，默认 true；false 时保留原有背景及选中态。
 * getRowStripeIndex(record, rowIndex)：可选斑马纹分组序号，同组行共用底色；缺省使用数据行号。
 * align：全部列的默认水平对齐，left/center/right，默认 center。
 * columns[].align：覆盖当前列的标题与内容水平对齐；titleAlign 可继续单独覆盖标题。
 * renderRowAction(record, rowIndex)：可选行尾操作，控件不超过 32px；不占表格列，配置后统一预留行尾宽度。
 * rowSelection：{type: "radio" | "checkbox", selectedRowKeys: [], onChange(keys, rows)}；由调用方持有选择状态。
 * fillHeight 说明：默认开启；表格作为父级弹性布局的子项占满剩余高度，
 *                  表体高度由 ResizeObserver 实测（容器高度扣除表头与分页器）或弹性布局决定，
 *                  随窗口/父级高度动态变化；显式 height 约束表格整体，scroll.y 优先约束表体。
 * width/height 说明：数字单位为 px，也支持 CSS 长度；仅内容超过指定宽高后，表体才出现对应滚动。
 *
 * @example
 * // 全表左对齐，但“金额”列仍由 columns[].align 以最高优先级右对齐。
 * <HGTablePage
 *   align="left"
 *   columns={[
 *     { title: "角色", dataIndex: "name" },
 *     { title: "金额", dataIndex: "amount", align: "right" },
 *   ]}
 * />
 * @extends {React.Component<import("./hg_table_contract.js").HGTableProps>}
 */
class HGTablePage extends React.Component {
  /** JavaScript columns 配置辅助函数；点击可查看 columns[] 全部属性、默认值与作用。 */
  static configureColumns = hgTableColumns;

  /** columns[] 子属性默认值与用途的可跳转入口；业务配置可使用 hgTableColumns 获得编辑器提示。 */
  static columnDefaultProps = HG_TABLE_COLUMN_DEFAULTS;

  /** pagination 子属性默认值与用途的可跳转入口。 */
  static paginationDefaultProps = HG_TABLE_PAGINATION_DEFAULTS;

  /** 可选属性默认值；数据与选择状态始终由调用方拥有。 */
  static defaultProps = {
    /** 列定义，默认 [] 不显示业务列；使用 configureColumns/hgTableColumns 可跳转查看子属性。 @type {ReturnType<typeof hgTableColumns>} */
    columns: [],
    /** 普通表格行数据，默认 [] 展示空态；传 sections 时改用分组数据。 @type {Array<any>} */
    dataSource: [],
    /** 分组配置，默认 undefined 使用 dataSource；数组（含 []）启用分组，header/footer 可为节点或渲染函数。 @type {Array<{data?: Array<any>, header?: React.ReactNode|Function, footer?: React.ReactNode|Function, headerHeight?: number, footerHeight?: number}>|undefined} */
    sections: undefined,
    /** 行主键字段或函数，默认 undefined 回退索引；动态列表应传稳定业务主键。 @type {string|((record: any) => React.Key)|undefined} */
    rowKey: undefined,
    /** 默认不显示加载遮罩；true 覆盖表格区域。 */
    loading: false,
    /** 默认不显示分页；对象中 current/pageSize/total 分别默认 1/10/0，由页面管理数据。 @type {false|{current?: number, pageSize?: number, total?: number, showSizeChanger?: boolean, showQuickJumper?: boolean}} */
    pagination: false,
    /** 分页变化通知 {current, pageSize, total}，默认 undefined 不通知；组件不自行请求或切片。 @type {((page: {current: number, pageSize: number, total: number}) => void)|undefined} */
    onChange: undefined,
    /** 表格整体宽度（px 或 CSS 长度）；默认 undefined 由样式铺满父级宽度。 @type {number|string|undefined} */
    width: undefined,
    /** 表格整体高度（px 或 CSS 长度），包含表头、表体和分页；默认 undefined 使用 fillHeight。 @type {number|string|undefined} */
    height: undefined,
    /** 默认 undefined 随父级填充；y 为显式表体高度（px），优先于填充；横向范围由列宽决定。 @type {{x?: number, y?: number}|undefined} */
    scroll: undefined,
    /** 默认填满父级可用宽高；无父级高度时保留 500px 表体；false 且无 scroll.y 时随内容展开。 */
    fillHeight: true,
    /** 默认按内容撑开未指定宽度的列并允许文本换行；false 使用 48px 固定行高复用池，sections 始终使用分组复用池。 */
    autoRowHeight: true,
    /** 自动行高窗口化：默认 undefined 仅在固定列宽且至少 60 行的有界表体启用；true 允许弹性列使用 width/minWidth，不再用离屏内容测宽；false 保留原测宽。 @type {boolean|undefined} */
    virtual: undefined,
    /** 全部列默认水平居中；columns[].align 优先，其次使用本属性，最后回落到 center。 @type {HGTableAlign} */
    align: "center",
    /** 默认开启数据行悬浮底色，false 保留斑马纹和选中底色。 */
    rowHover: true,
    /** 默认 undefined 不显示选择列；type 默认单选，selectedRowKeys 与 onChange(keys, rows) 由页面受控。 @type {{type?: 'radio'|'checkbox', selectedRowKeys?: Array<React.Key>, onChange?: (keys: Array<React.Key>, rows: Array<any>) => void}|undefined} */
    rowSelection: undefined,
    /** 行尾操作渲染函数，默认 undefined 不预留操作区；控件尺寸不超过 32px。 @type {((record: any, index: number) => React.ReactNode)|undefined} */
    renderRowAction: undefined,
    /** 缺省关闭；提供 onMove 时在最后一列显示排序把手。 @type {import("../hg_drag_scroll/hg_reorder.js").HGReorderOptions|undefined} */
    reorder: undefined,
    /** 缺省关闭；仅普通自动行高表中同一批稳定业务行换序时播放动画。 */
    animateRowReorder: false,
    /** 斑马纹分组序号，默认 undefined 使用数据行号；返回相同序号可让父子行共用底色。 @type {((record: any, index: number) => number)|undefined} */
    getRowStripeIndex: undefined,
    /** 空态占位节点，默认 undefined 使用内置插画空态；传入 ReactNode 可覆盖。 @type {React.ReactNode|undefined} */
    empty: undefined,
    /** 根容器附加样式类，默认空字符串，仅保留组件样式。 */
    className: "",
    /** 默认列方向局部滚动；card 适用于自然行高的有界分页数据。 @type {"scroll"|"card"} */
    mobileMode: "scroll",
  };

  hgReorder = null; // 排序开启时创建；落点不能跨表或分组。
  hgRowMotions = new Set(); // 正在播放的行过渡；用于快速连续重排时从当前视觉位置接续。

  /** 用当前行所属的完整数据数组校验落点；普通表格省略分组索引。 */
  hgBindReorder = (hgItems, hgIndex, hgSection) => {
    if (!this.props.reorder?.onMove) return undefined;
    this.hgReorder ??= new HGReorder();
    return this.hgReorder.hgBind(this.props.reorder, hgItems, hgIndex, hgSection);
  };

  constructor(props) {
    super(props);
    this.state = {
      offset: 0, // 固定行高虚拟列表的起始行索引；0 表示从首行开始。
      scrollTop: 0, // section 列表的纵向滚动位置（px）；初始为顶部。
      fillBodyHeight: null, // 填充模式（fillHeight）下实测的表体可用高度；null 表示尚未完成首次测量。
      hgContentColumnWidths: [], // 自然行高时，表头与当前行中各弹性列的最大最小内容宽度（px）；空表示未测量。
      hgMeasuredTop: 0, // 自动行高窗口位置（px）；只在可见区间变化或锚点补偿时更新。
      hgMeasuredVersion: 0, // 可见行实测高度发生变化时递增，通知 React 更新画布。
    };
    this.scrollRef = React.createRef(); // 当前表体滚动节点；挂载前 current 为 null。
    // 表头与表体独立滚动，以 ref 同步像素位置而不触发 React 重渲染。
    this.headerRef = React.createRef(); // 表头横向滚动节点；与表体同步位置。
    this.containerRef = React.createRef(); // 表格根容器；填充模式据此测量可用高度。
    this.paginationRef = React.createRef(); // 分页器节点；填充模式测高时需扣除其占位。
    this.hgDrag = null; // 当前鼠标拖动身份；null 表示没有正在拖动表体。
    this.hgSuppressClick = false; // 拖动后屏蔽该手势触发的行内链接误点击。
    this.hgMeasuredHeights = new Map(); // 当前数据集的业务 key 到实测行高（px）；离开数据集后清理。
    this.hgMeasuredLayout = null; // 当前数据/行 key 的累计偏移缓存；滚动时二分查找，不逐行计算。
    this.hgMeasuredWidth = 0; // 当前画布宽度（px）；改宽后此前文字折行的测高失效。
    this.hgObservedRows = new Set(); // 唯一 ResizeObserver 正在观察的自动行高窗口节点。
    this.hgSectionLayout = null; // 对同一 sections 引用只展开一次，滚动不反复拼接分组行。
    this.hgColumnCache = null; // 仅列、选择和相关数据变更时重建列；PureComponent 行可跳过无效渲染。
  }

  /** 监听表体可视宽度变化，包含窗口缩放及纵向滚动条出现/消失。 */
  componentDidMount() {
    if (typeof ResizeObserver !== "undefined") {
      this.hgResizeObserver = new ResizeObserver(() => {
        this.hgMeasureContentColumns();
        this.hgRefreshScrollLayout();
        if (this.hgUsesMeasuredRows()) this.hgSyncMeasuredRows();
      });
      // 填充模式需跟踪容器高度：窗口缩放或父级高度变化时重算表体可用高度。
      this.hgContainerResizeObserver = new ResizeObserver(this.hgMeasureFillHeight);
    }
    this.hgObserveScrollBody();
    this.hgMeasureContentColumns();
    if (this.hgUsesMeasuredRows()) this.hgSyncMeasuredRows();
  }

  /** 在 DOM 换序前记录旧位置；非重排更新不读取行布局。 */
  getSnapshotBeforeUpdate(hgPreviousProps) {
    const { animateRowReorder, dataSource, rowKey, autoRowHeight, pagination } = this.props;
    if (!animateRowReorder || !rowKey || rowKey !== hgPreviousProps.rowKey || autoRowHeight === false ||
        this.isSectionMode() || this.hgUsesMeasuredRows() ||
        dataSource === hgPreviousProps.dataSource || dataSource?.length !== hgPreviousProps.dataSource?.length ||
        pagination?.current !== hgPreviousProps.pagination?.current) return null;

    const hgContent = this.scrollRef.current?.firstElementChild; // 普通表体内的直属稳定行。
    if (!hgContent?.classList.contains(styles.autoHeightBodyInner) ||
        hgContent.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null;
    const hgOldKeys = hgPreviousProps.dataSource.map(this.getRowKey);
    const hgNewKeys = dataSource.map(this.getRowKey);
    const hgKeySet = new Set(hgOldKeys);
    if (hgKeySet.size !== hgOldKeys.length || new Set(hgNewKeys).size !== hgKeySet.size ||
        !hgNewKeys.every((hgKey) => hgKeySet.has(hgKey)) ||
        hgNewKeys.every((hgKey, hgIndex) => hgKey === hgOldKeys[hgIndex])) return null;

    const hgTop = hgContent.getBoundingClientRect().top; // 相对表体取值，排除页面滚动造成的位移。
    return new Map(Array.from(hgContent.children, (hgRow) => [hgRow, hgRow.getBoundingClientRect().top - hgTop]));
  }

  /** 用新旧实测位置做平移，原有焦点、行选择和数据顺序跟随同一个 DOM 节点。 */
  hgAnimateRowReorder(hgPreviousTops) {
    this.hgCancelRowMotions();
    const hgContent = this.scrollRef.current.firstElementChild;
    const hgTop = hgContent.getBoundingClientRect().top;
    const hgMoves = Array.from(hgContent.children, (hgRow) => ({
      hgRow,
      hgDelta: hgPreviousTops.get(hgRow) - (hgRow.getBoundingClientRect().top - hgTop),
    })); // 批量完成布局读取后再写动画，避免逐行触发重排。
    for (const { hgRow, hgDelta } of hgMoves) {
      if (!Number.isFinite(hgDelta) || Math.abs(hgDelta) < 1 || !hgRow.animate) continue;
      const hgMotion = hgRow.animate(
        [{ transform: `translateY(${hgDelta}px)` }, { transform: "none" }],
        { duration: 240, easing: "cubic-bezier(.2, .7, .3, 1)" }
      );
      this.hgRowMotions.add(hgMotion);
      hgMotion.onfinish = () => this.hgRowMotions.delete(hgMotion);
    }
  }

  /** 换序、关掉动画或卸载时释放本表启动的 Web Animations。 */
  hgCancelRowMotions() {
    for (const hgMotion of this.hgRowMotions) hgMotion.cancel();
    this.hgRowMotions.clear();
  }

  /** 数据、列及模式更新后，重新绑定可能更换的表体并对齐位置。 */
  componentDidUpdate(hgPreviousProps = this.props, hgPreviousState, hgPreviousTops) {
    if (hgPreviousProps.dataSource !== this.props.dataSource || hgPreviousProps.sections !== this.props.sections ||
        hgPreviousProps.pagination?.current !== this.props.pagination?.current ||
        !this.props.reorder?.onMove) this.hgReorder?.hgCancel();
    else this.hgReorder?.hgSyncVisuals();
    if (hgPreviousTops) this.hgAnimateRowReorder(hgPreviousTops);
    else if (!this.props.animateRowReorder && this.hgRowMotions.size) this.hgCancelRowMotions();
    this.hgObserveScrollBody();
    if (hgPreviousProps !== this.props) this.hgMeasureContentColumns();
    if (!this.hgUsesMeasuredRows()) {
      if (this.hgMeasuredLayout) this.hgClearMeasuredRows();
      return;
    }
    const hgBody = this.scrollRef.current;
    if (hgPreviousProps.pagination?.current !== this.props.pagination?.current && hgBody) {
      hgBody.scrollTop = 0;
      if (this.state.hgMeasuredTop) this.setState({ hgMeasuredTop: 0 });
    }
    if (hgPreviousProps.rowKey !== this.props.rowKey) {
      this.hgMeasuredHeights.clear();
      this.hgMeasuredLayout = null;
      this.setState((hgState) => ({ hgMeasuredVersion: hgState.hgMeasuredVersion + 1 }));
    } else if (hgPreviousProps.dataSource !== this.props.dataSource && this.hgMeasuredHeights.size) {
      const hgKeys = new Set(this.props.dataSource.map(this.getRowKey)); // 数据换页时释放离开本数据集的高度。
      for (const hgKey of this.hgMeasuredHeights.keys()) if (!hgKeys.has(hgKey)) this.hgMeasuredHeights.delete(hgKey);
    }
    this.hgSyncMeasuredRows();
  }

  /** 卸载后停止尺寸监听，避免访问已移除的滚动节点。 */
  componentWillUnmount() {
    this.hgCancelRowMotions();
    this.hgReorder?.hgCancel();
    this.hgDrag = null;
    this.hgResizeObserver?.disconnect();
    this.hgContainerResizeObserver?.disconnect();
    this.hgClearMeasuredRows();
  }

  /** 仅在表体节点更换时重建监听，不在每次虚拟列表更新时重复订阅。 */
  hgObserveScrollBody = () => {
    const body = this.scrollRef.current;
    const hgContent = this.hgUsesContentColumns() ? body?.firstElementChild : null; // 自然表体内容变化也可能改变列宽。
    if (body !== this.hgObservedBody || hgContent !== this.hgObservedContent) {
      this.hgResizeObserver?.disconnect();
      this.hgObservedRows.clear(); // 重建监听时旧窗口节点不再由观察器持有。
      if (body) this.hgResizeObserver?.observe(body);
      if (hgContent) this.hgResizeObserver?.observe(hgContent);
      this.hgObservedBody = body;
      this.hgObservedContent = hgContent;
    }
    // 填充或显式整体高度下按需监听容器节点；节点更换（如模式切换）时重建监听。
    const container = this.containerRef.current;
    const usesContainerHeight = this.hgUsesContainerHeight(); // scroll.y 只约束表体，不测量整体剩余高度。
    if (container !== this.hgObservedContainer || usesContainerHeight !== this.hgObservedFill) {
      this.hgContainerResizeObserver?.disconnect();
      if (container && usesContainerHeight)
        this.hgContainerResizeObserver?.observe(container);
      this.hgObservedContainer = container;
      this.hgObservedFill = usesContainerHeight;
    }
    this.hgRefreshScrollLayout();
    this.hgMeasureFillHeight();
  };

  /**
   * 填充模式测高：容器实际高度扣除表头与分页器后即为表体可用高度。
   * 约束：仅 fillHeight 开启时执行；测量值未变化时不更新 state，
   *       避免 ResizeObserver 回调与 setState 形成死循环。
   */
  hgMeasureFillHeight = () => {
    if (!this.hgUsesContainerHeight()) return;
    // 直接测量 CSS 分配后的表体，避免分页换行、边框或小容器导致高度相加溢出。
    const nextHeight = this.scrollRef.current?.clientHeight;
    if (!nextHeight) return;
    if (nextHeight !== this.state.fillBodyHeight) {
      this.setState({ fillBodyHeight: nextHeight });
    }
  };

  /** 显式滚动高度优先；其余场景默认由父级区域决定表体大小。 */
  hgFillsParent = () => Boolean(this.props.fillHeight && this.props.height == null && !this.props.scroll?.y);

  /** 分组、虚拟表体、拖放与固定行高依赖二维表格坐标，继续局部滚动。 */
  hgSupportsMobileCard = () => this.props.mobileMode === "card" && this.props.autoRowHeight !== false &&
    !this.isSectionMode() && !this.props.reorder?.onMove && !this.hgUsesMeasuredRows();

  /** 默认填充或显式整体高度都由容器向表体分配剩余空间；scroll.y 仍单独约束表体。 */
  hgUsesContainerHeight = () => Boolean(this.props.height != null || this.hgFillsParent());

  /** 窗口化要求有界表体；默认只优化固定列宽长表，其它消费者不自动更改列宽语义。 */
  hgUsesMeasuredRows = () => {
    const { autoRowHeight, virtual, scroll, dataSource, columns } = this.props;
    return Boolean(autoRowHeight && !this.isSectionMode() && (scroll?.y || this.hgUsesContainerHeight()) &&
      (virtual === true || (virtual === undefined && dataSource?.length >= HG_MEASURED_MIN_ROWS &&
        columns?.length > 0 && columns.every(({ width }) => width > 0))));
  };

  /** 仅测量完整挂载的自然行高列表，避免虚拟滚动时列宽随可见行跳变。 */
  hgUsesContentColumns = () => Boolean(this.props.autoRowHeight && !this.isSectionMode() && !this.hgUsesMeasuredRows());

  /** 卸载或离开变高窗口时释放 DOM 与测量缓存。 */
  hgClearMeasuredRows = () => {
    this.hgObservedRows.forEach((hgRow) => this.hgResizeObserver?.unobserve(hgRow));
    this.hgObservedRows.clear();
    this.hgMeasuredHeights.clear();
    this.hgMeasuredLayout = null;
    this.hgMeasuredWidth = 0;
  };

  /** 偏移只依赖当前数据、行标识和实测高度，不依赖逐像素滚动位置。 */
  hgMeasuredOffsets = () => {
    const { dataSource, rowKey } = this.props;
    if (!this.hgMeasuredLayout || this.hgMeasuredLayout.dataSource !== dataSource || this.hgMeasuredLayout.rowKey !== rowKey) {
      this.hgMeasuredLayout = { dataSource, rowKey, offsets: hgCollectionOffsets(dataSource, this.getRowKey, this.hgMeasuredHeights, ROW_HEIGHT) };
    }
    return this.hgMeasuredLayout.offsets;
  };

  /** 同一批行高变化只补偿一次首个可见行之前的累计高度，避免键盘或滚轮过程中跳动。 */
  hgSyncMeasuredRows = () => {
    const hgBody = this.scrollRef.current;
    const hgCanvas = hgBody?.firstElementChild;
    if (!hgCanvas?.classList.contains(styles.measuredCanvas) || !hgCanvas.clientWidth) return;
    const hgOffsets = this.hgMeasuredOffsets(); // 用提交前的偏移定位锚点，不按已经变化的行高猜测。
    const hgAnchor = hgCollectionStart(hgOffsets, hgBody.scrollTop);
    const hgWidthChanged = this.hgMeasuredWidth !== hgCanvas.clientWidth;
    if (hgWidthChanged) {
      this.hgMeasuredWidth = hgCanvas.clientWidth;
      this.hgMeasuredHeights.clear();
    }
    const hgRows = new Set(hgCanvas.children); // 只有窗口内的行会被监听和测量。
    for (const hgNode of this.hgObservedRows) if (!hgRows.has(hgNode)) this.hgResizeObserver?.unobserve(hgNode);
    const { dataSource } = this.props;
    let hgChanged = hgWidthChanged;
    let hgDelta = 0; // 首个可见行之前的高度差（px）。
    for (const hgNode of hgRows) {
      if (!this.hgObservedRows.has(hgNode)) this.hgResizeObserver?.observe(hgNode);
      const hgIndex = Number(hgNode.dataset.hgRowIndex);
      if (!Number.isInteger(hgIndex) || !dataSource[hgIndex]) continue;
      const hgKey = this.getRowKey(dataSource[hgIndex], hgIndex);
      if (String(hgKey) !== hgNode.dataset.hgRowKey) continue;
      const hgHeight = Math.ceil(hgNode.getBoundingClientRect().height);
      if (!hgHeight || this.hgMeasuredHeights.get(hgKey) === hgHeight) continue;
      this.hgMeasuredHeights.set(hgKey, hgHeight);
      hgChanged = true;
      if (hgIndex < hgAnchor) hgDelta += hgHeight - (hgOffsets[hgIndex + 1] - hgOffsets[hgIndex]);
    }
    this.hgObservedRows = hgRows;
    if (!hgChanged) return;
    this.hgMeasuredLayout = null;
    // 改宽会使离屏估高整体失效，用首个可见行的新偏移接续原滚动位置。
    if (hgWidthChanged) hgDelta = this.hgMeasuredOffsets()[hgAnchor] - hgOffsets[hgAnchor];
    if (hgDelta) hgBody.scrollTop += hgDelta;
    this.setState((hgState) => ({ hgMeasuredTop: hgBody.scrollTop, hgMeasuredVersion: hgState.hgMeasuredVersion + 1 }));
  };

  /** 通过累计偏移定位窗口首尾，分页数据缩短时不会停在无记录的旧索引。 */
  hgMeasuredRange = (hgOffsets, hgScrollTop) => {
    const hgCount = hgOffsets.length - 1;
    const hgHeight = this.getBodyHeight();
    const hgTop = Math.min(hgScrollTop, Math.max(0, hgOffsets[hgCount] - hgHeight));
    const hgBottom = hgTop + hgHeight + HG_MEASURED_OVERSCAN;
    const hgLast = hgCollectionStart(hgOffsets, hgBottom);
    return {
      start: hgCollectionStart(hgOffsets, Math.max(0, hgTop - HG_MEASURED_OVERSCAN)),
      end: Math.min(hgCount, hgOffsets[hgLast] >= hgBottom ? hgLast : hgLast + 1),
    };
  };

  /** 以最小内容宽度测量单元格：普通文字仍能换行，不换行的组合控件则整体撑开列。 */
  hgMeasureContentColumns = () => {
    if (!this.hgUsesContentColumns()) return;
    const hgTable = this.containerRef.current; // 测量样式只能作用于本表格，且必须在本次读取后恢复。
    const hgHeaderRow = this.headerRef.current?.firstElementChild; // 列序与自然行一致，包含固定的选择列。
    const hgBody = this.scrollRef.current; // 尚未可见时不采集宽度，等尺寸监听在可见时重测。
    if (!hgTable || !hgHeaderRow || !hgBody?.clientWidth) return;

    const hgColumnIndexes = []; // 只读取未声明 width 的列。
    Array.from(hgHeaderRow.children).forEach((hgCell, hgIndex) => {
      if (hgCell.classList.contains(styles.autoWidthCell)) hgColumnIndexes.push(hgIndex);
    });
    if (!hgColumnIndexes.length) return;
    const hgContent = hgBody.firstElementChild; // 空态不含数据行，但表头自身也参与撑宽。
    const hgWidths = Array(hgHeaderRow.children.length).fill(0); // 按真实列位置保存跨行最大值，固定列保持 0。
    const hgRows = hgContent?.classList.contains(styles.autoHeightBodyInner)
      ? [hgHeaderRow, ...hgContent.children]
      : [hgHeaderRow];
    hgTable.classList.add(styles.measuringColumns);
    try {
      hgRows.forEach((hgRow) => {
        hgColumnIndexes.forEach((hgIndex) => {
          // 按边框盒向上取整，保留内边距和子像素宽度，不裁掉最后一个控件。
          const hgWidth = Math.ceil(hgRow.children[hgIndex].getBoundingClientRect().width);
          hgWidths[hgIndex] = Math.max(hgWidths[hgIndex], hgWidth);
        });
      });
    } finally {
      hgTable.classList.remove(styles.measuringColumns);
    }

    const hgPrevious = this.state.hgContentColumnWidths; // 等宽时不更新，避免测量与 ResizeObserver 反复触发。
    if (hgWidths.length !== hgPrevious.length || hgWidths.some((hgWidth, hgIndex) => hgWidth !== hgPrevious[hgIndex])) {
      this.setState({ hgContentColumnWidths: hgWidths });
    }
  };

  /** 表头使用表体的可视宽度，使两端最大横滚范围相同且列保持像素对齐。 */
  hgRefreshScrollLayout = () => {
    const body = this.scrollRef.current;
    const header = this.headerRef.current;
    if (!body || !header || body.clientWidth === 0) return;
    const width = `${body.clientWidth}px`;
    if (header.style.width !== width) header.style.width = width;
    this.syncScrollPosition(body, header);
    this.hgMeasureFillHeight();
  };

  /**
   * 判断是否使用 sections 模式。
   * @returns {boolean}
   */
  isSectionMode = () => {
    return Array.isArray(this.props.sections);
  };

  /**
   * 获取行唯一 key。
   */
  getRowKey = (record, index) => {
    const { rowKey } = this.props;
    if (typeof rowKey === "function") return rowKey(record);
    if (typeof rowKey === "string" && record[rowKey] !== undefined)
      return String(record[rowKey]);
    return String(index);
  };

  /** 分组行按调用方的组序号着色；未配置或返回空值时仍按真实行号交替。 */
  getStripeIndex = (record, rowIndex) => this.props.getRowStripeIndex?.(record, rowIndex) ?? rowIndex;

  /** 获取当前数据行；section 模式也与普通表体共用同一选择契约。 */
  getSelectionRows = () => {
    const { dataSource = [], sections } = this.props;
    return Array.isArray(sections) ? sections.flatMap((section) => section.data || []) : dataSource;
  };

  /** 受控选择变更：只提交 key 与对应行，不在表格内部保存业务选择。 */
  handleSelectRow = (record) => {
    const { rowSelection } = this.props;
    if (!rowSelection) return;
    const rows = this.getSelectionRows();
    const key = this.getRowKey(record, rows.indexOf(record));
    const selectedKeys = rowSelection.selectedRowKeys || [];
    const nextKeys = rowSelection.type === "checkbox"
      ? selectedKeys.includes(key) ? selectedKeys.filter((item) => item !== key) : [...selectedKeys, key]
      : [key];
    rowSelection.onChange?.(nextKeys, rows.filter((row, index) => nextKeys.includes(this.getRowKey(row, index))));
  };

  /** 多选表头仅操作当前表格数据，保留不在当前数据中的已选 key。 */
  handleSelectAll = (checked) => {
    const { rowSelection } = this.props;
    const rows = this.getSelectionRows();
    const selectedKeys = rowSelection.selectedRowKeys || [];
    const keys = rows.map((row, index) => this.getRowKey(row, index));
    const nextKeys = checked
      ? [...new Set([...selectedKeys, ...keys])]
      : selectedKeys.filter((key) => !keys.includes(key));
    rowSelection.onChange?.(nextKeys, rows.filter((row, index) => nextKeys.includes(this.getRowKey(row, index))));
  };

  /** 仅在开启对应功能时追加选择列或排序列，表头和所有表体共用结果。 */
  getColumns = () => {
    const { columns = [], rowSelection, dataSource, sections, rowKey } = this.props;
    const hgCanReorder = Boolean(this.props.reorder?.onMove); // 回调存在时预留末列，隐藏个别行把手也不改变列宽。
    const tableAlign = hgNormalizeTableAlign(this.props.align); // 非法组件级值不向单元格透传，统一回落到居中。
    const hgCache = this.hgColumnCache;
    if (hgCache?.columns === columns && hgCache.tableAlign === tableAlign && hgCache.rowSelection === rowSelection &&
        hgCache.hgCanReorder === hgCanReorder &&
        (!rowSelection || (hgCache.dataSource === dataSource && hgCache.sections === sections && hgCache.rowKey === rowKey))) return hgCache.value;
    const hgUnchanged = columns.every(({ align }) => align === hgNormalizeTableAlign(align, tableAlign));
    const hgAligned = hgUnchanged ? columns : columns.map((column) => ({
      ...column, align: hgNormalizeTableAlign(column.align, tableAlign),
    }));
    const alignedColumns = hgCanReorder
      ? [...hgAligned, { key: "hg-reorder", title: "排序", width: 72, align: "center", hgReorder: true }]
      : hgAligned;
    this.hgColumnCache = { columns, tableAlign, rowSelection, dataSource, sections, rowKey, hgCanReorder, value: alignedColumns };
    if (!rowSelection) return alignedColumns;
    const rows = this.getSelectionRows();
    const selectedKeys = rowSelection.selectedRowKeys || [];
    const hgSelectedKeys = new Set(selectedKeys); // 大表滚动与全选不重复逐行查找选中集合。
    const hgKeyByRow = new Map(); // 保持旧 indexOf 行为：相同记录对象重复出现时，首个索引优先。
    const allKeys = rows.map((row, index) => {
      const hgKey = this.getRowKey(row, index);
      if (!hgKeyByRow.has(row)) hgKeyByRow.set(row, hgKey);
      return hgKey;
    });
    const selectedCount = allKeys.filter((key) => hgSelectedKeys.has(key)).length;
    const multiple = rowSelection.type === "checkbox";
    this.hgColumnCache.value = [{
      key: "hg-selection",
      width: 56,
      align: tableAlign,
      title: multiple ? (
        <input
          type="checkbox"
          aria-label="全选"
          checked={allKeys.length > 0 && selectedCount === allKeys.length}
          ref={(input) => { if (input) input.indeterminate = selectedCount > 0 && selectedCount < allKeys.length; }}
          disabled={allKeys.length === 0}
          onChange={(event) => this.handleSelectAll(event.target.checked)}
        />
      ) : "选择",
      render: (_, record) => {
        const key = hgKeyByRow.get(record);
        return (
          <input
            type={multiple ? "checkbox" : "radio"}
            aria-label={`选择 ${key}`}
            checked={hgSelectedKeys.has(key)}
            onChange={() => this.handleSelectRow(record)}
          />
        );
      },
    }, ...alignedColumns];
    return this.hgColumnCache.value;
  };

  /** 分组数据变更才重建元数据；只读引用是缓存键。 */
  hgSections = () => {
    const { sections = [] } = this.props;
    if (!this.hgSectionLayout || this.hgSectionLayout.sections !== sections) {
      this.hgSectionLayout = { sections, value: flattenSections(sections) };
    }
    return this.hgSectionLayout.value;
  };

  /**
   * 获取表体可视区域高度。
   * 填充模式优先使用实测可用高度；显式滚动优先使用 scroll.y。
   * 未约束高度的固定行/分组表按数据总高度撑开，供复用池完整渲染。
   */
  getBodyHeight = () => {
    const { scroll, fillHeight } = this.props;
    const { fillBodyHeight } = this.state;
    if (scroll?.y) return scroll.y;
    if (this.hgUsesContainerHeight() && fillBodyHeight) return fillBodyHeight;
    // 填充模式首次测量前保留适当的复用池估值，避免只渲染缓冲区内的行。
    if (fillHeight || this.props.height != null) return FILL_BODY_ESTIMATE;
    return this.isSectionMode()
      ? this.hgSections().totalHeight
      : (this.props.dataSource?.length ?? 0) * ROW_HEIGHT;
  };

  /**
   * 计算表头与表体共同使用的最小列宽。
   * 单元格为 border-box，显式 width 已包含 padding；自然行高使用实测内容宽度，
   * 首次测量前和虚拟列表使用 120px 估算，显式 minWidth 可以提高下限。
   * 行尾操作不参与列布局，需额外预留末列间距、按钮尺寸及右侧间距。
   */
  getTotalColumnsWidth = (columns = this.getColumns()) => {
    const DEFAULT_COL_WIDTH = 120; // 尚无可用实测值时的最小估算宽度（px）。
    const hgWidths = this.hgUsesContentColumns() ? this.state.hgContentColumnWidths : null; // 虚拟行不使用此前的自然行高测量。
    const columnsWidth = columns.reduce((sum, col, hgIndex) => {
      const w = col.width ? Number(col.width) : Math.max(hgWidths?.[hgIndex] || DEFAULT_COL_WIDTH, Number(col.minWidth) || 0);
      return sum + w;
    }, 0);
    return columnsWidth + (this.props.renderRowAction ? 68 : 0); // 末列间距 20px、按钮 32px、右间距 16px。
  };

  /**
   * 滚动事件处理（sections 模式）。
   * 职责：计算虚拟行偏移量与滚动位置，触发 React 更新。
   */
  handleSectionScroll = (e) => {
    if (!this.shouldHandleScroll(e)) return;
    const { scrollTop } = e.currentTarget;
    const { items } = this.hgSections();

    this.syncScrollPosition(e.currentTarget, this.headerRef.current);

    const startIdx = findStartIndex(items, scrollTop - ROW_HEIGHT * BUFFER_ROWS);
    const stateUpdate = {};
    if (startIdx !== this.state.offset) {
      stateUpdate.offset = startIdx;
    }
    if (scrollTop !== this.state.scrollTop) {
      stateUpdate.scrollTop = scrollTop;
    }
    if (Object.keys(stateUpdate).length > 0) {
      this.setState(stateUpdate);
    }
  };

  /**
   * 滚动事件处理（dataSource 模式）。
   * 职责：计算行偏移量，触发 React 更新复用池中每行显示的数据。
   */
  handleScroll = (e) => {
    if (!this.shouldHandleScroll(e)) return;
    const { scrollTop } = e.currentTarget;
    const { dataSource = [] } = this.props;
    const totalCount = dataSource.length;
    const bodyHeight = this.getBodyHeight();

    this.syncScrollPosition(e.currentTarget, this.headerRef.current);

    const poolSize = Math.ceil(bodyHeight / ROW_HEIGHT) + BUFFER_ROWS * 2;
    const maxOffset = Math.max(0, totalCount - poolSize);
    const rawOffset = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - BUFFER_ROWS);
    const newOffset = Math.min(rawOffset, maxOffset);

    if (newOffset !== this.state.offset) {
      this.setState({ offset: newOffset });
    }
  };

  /**
   * 横向滚动同步处理（自然行高模式）。
   * 职责：只同步表头与表体的横向位置，不触发固定行高虚拟滚动计算。
   */
  handleAutoRowHeightScroll = (e) => {
    if (!this.shouldHandleScroll(e)) return;

    // 自然行高模式只需要同步横向位置；纵向高度交给浏览器文档流自然计算。
    this.syncScrollPosition(e.currentTarget, this.headerRef.current);
  };

  /** 横向同步仍走原链路；纵向在窗口首尾真正变化时才更新 React。 */
  hgOnMeasuredScroll = (event) => {
    if (!this.shouldHandleScroll(event)) return;
    const hgBody = event.currentTarget;
    this.syncScrollPosition(hgBody, this.headerRef.current);
    const hgOffsets = this.hgMeasuredOffsets();
    const hgPrevious = this.hgMeasuredRange(hgOffsets, this.state.hgMeasuredTop);
    const hgNext = this.hgMeasuredRange(hgOffsets, hgBody.scrollTop);
    if (hgPrevious.start !== hgNext.start || hgPrevious.end !== hgNext.end) this.setState({ hgMeasuredTop: hgBody.scrollTop });
  };

  /**
   * 处理表头横向滚动事件。
   * 职责：只响应 headerWrap 自身的滚动，避免嵌套可滚动节点冒泡造成错误同步。
   */
  handleHeaderScroll = (e) => {
    if (!this.shouldHandleScroll(e)) return;
    this.syncScrollPosition(e.currentTarget, this.scrollRef.current);
  };

  /**
   * 只处理容器自身事件；脚本同步产生的事件由相等位置检查避免重复写入。
   */
  shouldHandleScroll = (e) => {
    return e.currentTarget === e.target;
  };

  /**
   * 双向同步两个横向滚动容器，并按目标容器的最大范围钳制位置。
   */
  syncScrollPosition = (source, target) => {
    if (!source || !target) return;

    syncHorizontalScroll(source, target);
  };

  /** 表体拖动优先滚动自身，触底或触顶后继续滚动整个页面。 */
  hgOnPointerDown = (event) => {
    this.hgSuppressClick = false;
    this.hgDrag = hgStartDrag(event);
  };

  hgOnPointerMove = (event) => {
    if (hgMoveDrag(event, this.hgDrag)) this.hgSuppressClick = true;
  };

  hgOnPointerEnd = (event) => {
    if (this.hgDrag?.id === event.pointerId) this.hgDrag = null;
  };

  /** 鼠标拖动表体中的链接或图片时不启动浏览器原生拖拽。 */
  hgOnDragStart = (event) => {
    if (this.hgDrag) event.preventDefault();
  };

  hgOnClickCapture = (event) => {
    if (!this.hgSuppressClick) return;
    this.hgSuppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  /** 表头和所有表体模式共用纵向拖动；分页控件保持原有点击行为。 */
  hgBodyDragProps = () => ({
    onPointerDown: this.hgOnPointerDown,
    onPointerMove: this.hgOnPointerMove,
    onPointerUp: this.hgOnPointerEnd,
    onPointerCancel: this.hgOnPointerEnd,
    onLostPointerCapture: this.hgOnPointerEnd,
    onDragStart: this.hgOnDragStart,
    onClickCapture: this.hgOnClickCapture,
  });

  /**
   * 触发外部分页变更回调。
   */
  emitChange = (page, size) => {
    const { pagination, onChange } = this.props;
    const total = pagination && pagination.mode !== "cursor" ? pagination.total || 0 : 0;
    if (onChange) onChange({ current: page, pageSize: size, total });
  };

  /**
   * 渲染 loading 遮罩层。
   */
  renderLoading = () => {
    const { loading } = this.props;
    if (!loading) return null;
    return (
      <div className={styles.loadingOverlay}>
        <div className={styles.spinner} />
      </div>
    );
  };

  /** 游标不提供总数或任意页跳转；发出相邻页码，由业务页持有实际游标。 */
  renderCursorPagination = ({
    current = HG_TABLE_PAGINATION_DEFAULTS.current, // 从 1 开始的当前页码。
    pageSize = HG_TABLE_PAGINATION_DEFAULTS.pageSize, // 回调使用的每页条数，组件不截取结果。
    hasPreviousPage = HG_TABLE_PAGINATION_DEFAULTS.hasPreviousPage, // 缺少前页游标时不允许回退。
    hasNextPage = HG_TABLE_PAGINATION_DEFAULTS.hasNextPage, // 缺少后页游标时不允许前进。
  }) => {
    const { loading } = this.props; // 请求期间两侧按钮都不可操作。
    return (
      <nav className={styles.pagination} ref={this.paginationRef} aria-label="表格分页">
        <button type="button" className={styles.pageBtn} aria-label="上一页"
          disabled={loading || current <= 1 || !hasPreviousPage}
          onClick={() => this.emitChange(current - 1, pageSize)}>‹</button>
        <span className={styles.totalText} aria-current="page">第 {current} 页</span>
        <button type="button" className={styles.pageBtn} aria-label="下一页"
          disabled={loading || !hasNextPage}
          onClick={() => this.emitChange(current + 1, pageSize)}>›</button>
      </nav>
    );
  };

  /**
   * 渲染分页器。
   */
  renderPagination = () => {
    const { pagination } = this.props;
    if (pagination === false || !pagination) return null;
    if (pagination.mode === "cursor") return this.renderCursorPagination(pagination);

    const {
      current = 1,
      pageSize = 10,
      total = 0,
      showSizeChanger = false,
      showQuickJumper = false,
    } = pagination;

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const handleChangePage = (page) => {
      if (page < 1 || page > totalPages || page === current) return;
      this.emitChange(page, pageSize);
    };

    const handleSizeChange = (size) => {
      this.emitChange(1, size);
    };

    const getPageNumbers = () => {
      const pages = [];
      if (totalPages <= 7) {
        for (let i = 1; i <= totalPages; i++) pages.push(i);
      } else {
        pages.push(1);
        if (current > 3) pages.push("...");
        const start = Math.max(2, current - 1);
        const end = Math.min(totalPages - 1, current + 1);
        for (let i = start; i <= end; i++) pages.push(i);
        if (current < totalPages - 2) pages.push("...");
        pages.push(totalPages);
      }
      return pages;
    };

    const startItem = total > 0 ? (current - 1) * pageSize + 1 : 0;
    const endItem = Math.min(current * pageSize, total);

    return (
      <div className={styles.pagination} ref={this.paginationRef}>
        <span className={styles.totalText}>
          {total > 0 ? `${startItem}-${endItem} / ${total}` : `共 0 条`}
        </span>
        {showSizeChanger && (
          <select
            className={styles.sizeChanger}
            value={pageSize}
            onChange={(e) => handleSizeChange(Number(e.target.value))}
          >
            {[10, 20, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size} 条/页
              </option>
            ))}
          </select>
        )}
        <button
          className={styles.pageBtn}
          disabled={current <= 1}
          onClick={() => handleChangePage(current - 1)}
        >
          ‹
        </button>
        {getPageNumbers().map((page, idx) =>
          page === "..." ? (
            <span key={`ellipsis-${idx}`} className={styles.ellipsis}>
              ···
            </span>
          ) : (
            <button
              key={page}
              className={`${styles.pageBtn} ${page === current ? styles.pageBtnActive : ""}`}
              onClick={() => handleChangePage(page)}
            >
              {page}
            </button>
          )
        )}
        <button
          className={styles.pageBtn}
          disabled={current >= totalPages}
          onClick={() => handleChangePage(current + 1)}
        >
          ›
        </button>
        {showQuickJumper && (
          <span className={styles.quickJumper}>
            跳至
            <input
              className={styles.quickInput}
              type="number"
              min={1}
              max={totalPages}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const val = Number(e.target.value);
                  if (val >= 1 && val <= totalPages) {
                    handleChangePage(val);
                    e.target.value = "";
                  }
                }
              }}
            />
            页
          </span>
        )}
      </div>
    );
  };

  /**
   * 渲染空态占位图。
   * 职责：无数据时用统一插画替代裸文本；调用方可通过 empty 覆盖，默认使用内置 HGEmptyState。
   */
  renderEmpty = (totalWidth) => {
    const { empty } = this.props;
    return (
      <div className={styles.emptyCell} style={{ minWidth: totalWidth }}>
        {empty ?? <HGEmptyState text="暂无数据" />}
      </div>
    );
  };

  /**
   * 渲染表头。
   */
  renderHeader = () => {
    const columns = this.getColumns();
    const totalWidth = this.getTotalColumnsWidth(columns);
    const hgWidths = this.hgUsesContentColumns() ? this.state.hgContentColumnWidths : null; // 与自然行高表体共用同一组宽度。
    const reserveRowAction = Boolean(this.props.renderRowAction); // 与表体一致，末列伸缩但保留行尾按钮区域。
    return (
      <div className={styles.headerWrap} ref={this.headerRef} onScroll={this.handleHeaderScroll}
        onLoadCapture={hgWidths ? this.hgMeasureContentColumns : undefined} {...this.hgBodyDragProps()}>
        {/*
          表头必须采用“外层 100% 可视宽度 + 内层 totalWidth 总列宽”的结构。
          这样 headerWrap 才会拥有真实横向滚动空间，表体滚动时设置 scrollLeft 才能移动 title 行。
        */}
        <div className={`${styles.row} ${reserveRowAction ? styles.actionRow : ""}`} style={{ minWidth: totalWidth }}>
          {columns.map((col, hgIndex) => {
            const hgAutoWidth = hgWidths !== null && !col.width; // 显式宽度不受表头内容影响。
            return (
              <div
                key={col.key || col.dataIndex || col.title}
                className={`${styles.headerCell} ${hgAutoWidth ? styles.autoWidthCell : ""}`}
                style={getColumnStyle(col, true, hgAutoWidth ? hgWidths[hgIndex] ?? 0 : undefined)}
              >
                {col.title}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  /**
   * 渲染 sections 模式表体（虚拟滚动，变高行，支持吸顶/吸底）。
   *
   * 实现：
   *   - flattenSections 将多 section 展平为 [{type, top, height, ...}] 列表；
   *   - 二分查找 findStartIndex 定位可见区域起始行；
   *   - 按 poolSize 渲染复用池，每行 absolute 定位到对应 top；
   *   - sectionHeader/footer 使用专用组件渲染，cell 使用 VirtualRow；
   *   - 吸顶：当 section header 滚出顶部时，sticky 固定在可视区域顶部；
   *   - 吸底：当 section footer 滚出底部时，sticky 固定在可视区域底部。
   */
  renderSectionBody = () => {
    const { rowSelection, renderRowAction } = this.props;
    const columns = this.getColumns();
    const selectionRows = rowSelection ? this.getSelectionRows() : []; // 仅在启用选择时展平，供 section 行 key 对齐。
    const { scrollTop } = this.state;
    const bodyHeight = this.getBodyHeight();
    const { items, totalHeight, sectionMetas } = this.hgSections();
    const totalWidth = this.getTotalColumnsWidth(columns);

    if (items.length === 0) {
      return (
        <div className={styles.bodyWrap} style={this.props.scroll?.y || this.hgUsesContainerHeight() ? { height: bodyHeight } : undefined} ref={this.scrollRef} onScroll={this.handleSectionScroll} {...this.hgBodyDragProps()}>
          {this.renderEmpty(totalWidth)}
        </div>
      );
    }

    const hgTop = Math.min(scrollTop, Math.max(0, totalHeight - bodyHeight)); // 切换分组或缩短数据时避免旧 offset 越界。
    const hgStart = findStartIndex(items, hgTop - HG_MEASURED_OVERSCAN);
    const hgBottom = hgTop + bodyHeight + HG_MEASURED_OVERSCAN;
    const hgLast = findStartIndex(items, hgBottom);
    const hgEnd = items[hgLast]?.top < hgBottom ? hgLast + 1 : hgLast;
    const visibleItems = items.slice(hgStart, hgEnd);

    // 计算当前需要 sticky 的 header 和 footer
    let stickyHeader = null;
    let stickyFooter = null;

    for (let i = 0; i < sectionMetas.length; i++) {
      const meta = sectionMetas[i];
      const sectionBottom = meta.end;
      const sectionTop = meta.start;

      // 吸顶逻辑：section header 已经滚出顶部，但 section 还在可视区域内
      if (meta.hasHeader && hgTop > sectionTop && hgTop < sectionBottom - meta.footerHeight) {
        stickyHeader = {
          section: meta.section,
          sectionIndex: meta.index,
          height: meta.headerHeight,
        };
      }

      // 吸底逻辑：section footer 已经滚出底部，但 section 还在可视区域内
      if (meta.hasFooter) {
        const footerTop = sectionBottom - meta.footerHeight;
        const viewportBottom = hgTop + bodyHeight;
        if (footerTop > hgTop && footerTop > viewportBottom - meta.footerHeight && sectionTop < viewportBottom) {
          stickyFooter = {
            section: meta.section,
            sectionIndex: meta.index,
            height: meta.footerHeight,
          };
        }
      }
    }

    return (
      <div
        className={styles.bodyWrap}
        style={this.props.scroll?.y || this.hgUsesContainerHeight() ? { height: bodyHeight } : undefined}
        ref={this.scrollRef}
        onScroll={this.handleSectionScroll}
        {...this.hgBodyDragProps()}
      >
        {/* Sticky Section Header */}
        {stickyHeader && (
          <div
            className={styles.stickyHeader}
            style={{ height: stickyHeader.height, minWidth: totalWidth }}
          >
            <VirtualSectionHeader section={stickyHeader.section} columns={columns} />
          </div>
        )}

        {/* Sticky Section Footer */}
        {stickyFooter && (
          <div
            className={styles.stickyFooter}
            style={{ height: stickyFooter.height, minWidth: totalWidth }}
          >
            <VirtualSectionFooter section={stickyFooter.section} columns={columns} />
          </div>
        )}

        <div className={styles.virtualSpacer} style={{ height: totalHeight, minWidth: totalWidth }}>
          {visibleItems.map((item) => {
            const key = `${item.type}-${item.sectionIndex}-${item.type === ROW_TYPE.CELL ? this.getRowKey(item.record, item.rowIndex) : "s"}`;

            if (item.type === ROW_TYPE.SECTION_HEADER) {
              return (
                <div
                  key={key}
                  className={styles.poolRow}
                  style={{ top: item.top, height: item.height, minWidth: totalWidth }}
                >
                  <VirtualSectionHeader section={item.data} columns={columns} />
                </div>
              );
            }

            if (item.type === ROW_TYPE.SECTION_FOOTER) {
              return (
                <div
                  key={key}
                  className={styles.poolRow}
                  style={{ top: item.top, height: item.height, minWidth: totalWidth }}
                >
                  <VirtualSectionFooter section={item.data} columns={columns} />
                </div>
              );
            }

            // cell
            return (
              <div
                key={key}
                className={styles.poolRow}
                style={{ top: item.top, height: item.height, minWidth: totalWidth }}
              >
                <VirtualRow
                  columns={columns}
                  record={item.record}
                  rowIndex={item.rowIndex}
                  stripeIndex={this.getStripeIndex(item.record, item.rowIndex)}
                  selected={rowSelection?.selectedRowKeys?.includes(this.getRowKey(item.record, selectionRows.indexOf(item.record)))}
                  onSelect={rowSelection ? this.handleSelectRow : undefined}
                  rowAction={renderRowAction?.(item.record, item.rowIndex)}
                  reserveRowAction={Boolean(renderRowAction)}
                  hgReorder={this.hgBindReorder(item.data.data, item.rowIndex, item.sectionIndex)}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  /**
   * 渲染 dataSource 模式表体（原有虚拟滚动，固定行高）。
   */
  renderBody = () => {
    const { dataSource = [], rowSelection, renderRowAction } = this.props;
    const columns = this.getColumns();
    const { offset } = this.state;
    const bodyHeight = this.getBodyHeight();
    const totalCount = dataSource.length;
    const totalHeight = totalCount * ROW_HEIGHT;
    const poolSize = Math.ceil(bodyHeight / ROW_HEIGHT) + BUFFER_ROWS * 2;
    const hgBounded = Boolean(this.props.scroll?.y || this.hgUsesContainerHeight()); // 自然高度模式不做窗口切片。
    const hgStart = hgBounded ? Math.min(offset, Math.max(0, totalCount - poolSize)) : 0;
    const totalWidth = this.getTotalColumnsWidth(columns);

    if (totalCount === 0) {
      return (
        <div className={styles.bodyWrap} style={this.props.scroll?.y || this.hgUsesContainerHeight() ? { height: bodyHeight } : undefined} ref={this.scrollRef} onScroll={this.handleScroll} {...this.hgBodyDragProps()}>
          {this.renderEmpty(totalWidth)}
        </div>
      );
    }

    return (
      <div
        className={styles.bodyWrap}
        style={this.props.scroll?.y || this.hgUsesContainerHeight() ? { height: bodyHeight } : undefined}
        ref={this.scrollRef}
        onScroll={this.handleScroll}
        {...this.hgBodyDragProps()}
      >
        <div className={styles.virtualSpacer} style={{ height: totalHeight, minWidth: totalWidth }}>
          {Array.from({ length: hgBounded ? Math.min(poolSize, totalCount) : totalCount }, (_, poolIdx) => {
            const dataIdx = hgStart + poolIdx;
            const inBounds = dataIdx >= 0 && dataIdx < totalCount;
            const record = inBounds ? dataSource[dataIdx] : null;
            return (
              <div
                key={record && this.props.reorder?.onMove ? this.getRowKey(record, dataIdx) : dataIdx % poolSize}
                className={styles.poolRow}
                style={{
                  top: inBounds ? dataIdx * ROW_HEIGHT : -ROW_HEIGHT,
                  height: ROW_HEIGHT,
                  minWidth: totalWidth,
                  visibility: record ? "visible" : "hidden",
                }}
              >
                <VirtualRow
                  key={record ? this.getRowKey(record, dataIdx) : undefined}
                  columns={columns}
                  record={record}
                  rowIndex={dataIdx}
                  stripeIndex={record ? this.getStripeIndex(record, dataIdx) : dataIdx}
                  selected={record && rowSelection?.selectedRowKeys?.includes(this.getRowKey(record, dataIdx))}
                  onSelect={rowSelection ? this.handleSelectRow : undefined}
                  rowAction={record ? renderRowAction?.(record, dataIdx) : null}
                  reserveRowAction={Boolean(renderRowAction)}
                  hgReorder={record ? this.hgBindReorder(dataSource, dataIdx) : undefined}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  /**
   * 自然行高表体在填充模式下的样式。
   * 职责：fillHeight 开启时不再使用固定像素 maxHeight，改为弹性占满容器剩余高度；
   *       关闭时仅在显式指定 scroll.y 时限制表体高度，其他情况由内容撑开。
   */
  hgAutoBodyStyle = () => {
    const { fillHeight, scroll } = this.props;
    if (scroll?.y) return { maxHeight: scroll.y };
    return fillHeight || this.props.height != null
      ? { flex: `1 1 ${FILL_BODY_ESTIMATE}px`, minHeight: 0 }
      : undefined;
  };

  /** 自动行高窗口共享表头列宽与已有行组件；只挂载可见区、缓冲区和可能的焦点行。 */
  renderMeasuredBody = () => {
    const { dataSource, rowSelection, renderRowAction } = this.props;
    if (!dataSource.length) return this.renderAutoRowHeightBody();
    const hgColumns = this.getColumns(); // 不从部分可见数据反推列宽，避免滚动时宽度抖动。
    const hgTotalWidth = this.getTotalColumnsWidth(hgColumns);
    const hgOffsets = this.hgMeasuredOffsets();
    const { start, end } = this.hgMeasuredRange(hgOffsets, this.state.hgMeasuredTop);
    const hgIndexes = Array.from({ length: end - start }, (_, hgOffset) => start + hgOffset);
    const hgBody = this.scrollRef.current;
    const hgFocused = hgBody?.ownerDocument.activeElement?.closest("[data-hg-row-index]");
    if (hgFocused && hgBody.contains(hgFocused)) {
      const hgIndex = Number(hgFocused.dataset.hgRowIndex); // 保留焦点控件，但最多额外挂载一行。
      if (dataSource[hgIndex] && (hgIndex < start || hgIndex >= end) &&
          String(this.getRowKey(dataSource[hgIndex], hgIndex)) === hgFocused.dataset.hgRowKey) {
        if (hgIndex < start) hgIndexes.unshift(hgIndex);
        else hgIndexes.push(hgIndex);
      }
    }
    return (
      <div className={`${styles.bodyWrap} ${styles.measuredBody}`} style={this.hgAutoBodyStyle()}
        ref={this.scrollRef} tabIndex={0} aria-label="表格数据" onScroll={this.hgOnMeasuredScroll} {...this.hgBodyDragProps()}>
        <div className={`${styles.virtualSpacer} ${styles.measuredCanvas}`} style={{ height: hgOffsets.at(-1), minWidth: hgTotalWidth }}>
          {hgIndexes.map((hgIndex) => {
            const hgRecord = dataSource[hgIndex];
            const hgKey = this.getRowKey(hgRecord, hgIndex); // 保持重叠窗口行和内部控件的身份。
            return (
              <div key={hgKey} className={styles.measuredSlot} style={{ top: hgOffsets[hgIndex] }}
                data-hg-row-index={hgIndex} data-hg-row-key={String(hgKey)}>
                <VirtualRow
                  columns={hgColumns}
                  record={hgRecord}
                  rowIndex={hgIndex}
                  stripeIndex={this.getStripeIndex(hgRecord, hgIndex)}
                  autoRowHeight
                  selected={rowSelection?.selectedRowKeys?.includes(hgKey)}
                  onSelect={rowSelection ? this.handleSelectRow : undefined}
                  rowAction={renderRowAction?.(hgRecord, hgIndex)}
                  reserveRowAction={Boolean(renderRowAction)}
                  hgReorder={this.hgBindReorder(dataSource, hgIndex)}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  /**
   * 渲染自然行高表体。
   * 职责：用于少量分页数据需要完整换行展示的场景，避免固定行高虚拟列表裁切内容。
   */
  renderAutoRowHeightBody = () => {
    const { dataSource = [], rowSelection, renderRowAction } = this.props;
    const columns = this.getColumns();
    const hgBodyStyle = this.hgAutoBodyStyle();
    // 表体内层宽度必须和表头内层宽度一致，否则横向滚动距离与 title 列无法对齐。
    const totalWidth = this.getTotalColumnsWidth(columns);

    if (dataSource.length === 0) {
      return (
        <div
          className={`${styles.bodyWrap} ${styles.autoHeightBodyWrap}`}
          style={hgBodyStyle}
          ref={this.scrollRef}
          tabIndex={0}
          role="region"
          aria-label="表格数据"
          onScroll={this.handleAutoRowHeightScroll}
          {...this.hgBodyDragProps()}
        >
          {this.renderEmpty(totalWidth)}
        </div>
      );
    }

    return (
      <div
        className={`${styles.bodyWrap} ${styles.autoHeightBodyWrap}`}
        style={hgBodyStyle}
        ref={this.scrollRef}
        onScroll={this.handleAutoRowHeightScroll}
        onLoadCapture={this.hgMeasureContentColumns}
        {...this.hgBodyDragProps()}
      >
        {/*
          autoHeightBodyInner 是实际被横向滚动的内容层。
          minWidth 使用列总宽度撑开表体，宽容器内则与表头一样填满可视区域。
        */}
        <div className={styles.autoHeightBodyInner} style={{ minWidth: totalWidth }}>
          {dataSource.map((record, rowIndex) => (
            <VirtualRow
              key={this.getRowKey(record, rowIndex)}
              columns={columns}
              record={record}
              rowIndex={rowIndex}
              stripeIndex={this.getStripeIndex(record, rowIndex)}
              autoRowHeight
              hgContentColumnWidths={this.hgUsesContentColumns() ? this.state.hgContentColumnWidths : undefined}
              selected={rowSelection?.selectedRowKeys?.includes(this.getRowKey(record, rowIndex))}
              onSelect={rowSelection ? this.handleSelectRow : undefined}
              rowAction={renderRowAction?.(record, rowIndex)}
              reserveRowAction={Boolean(renderRowAction)}
              hgReorder={this.hgBindReorder(dataSource, rowIndex)}
              hgMobileCard={this.hgSupportsMobileCard()}
            />
          ))}
        </div>
      </div>
    );
  };

  render() {
    // 默认开启自然行高：表格字段超出列宽时换行展示，避免固定行高虚拟列表裁切长内容。
    // fillHeight：填充模式开关，开启后容器作为父级弹性子项占满剩余高度，表体高度随容器动态变化。
    // rowHover：默认开启行悬浮背景；关闭时不覆盖斑马纹或分组底色。
    const { className = "", width, height, autoRowHeight = true, rowHover = true } = this.props; // 兼容直接实例化；JSX 默认值与用途见 defaultProps。
    const fillHeight = this.hgFillsParent(); // 显式 scroll.y 时保持固定视口，不拉伸外层。
    const usesContainerHeight = this.hgUsesContainerHeight(); // 显式整体高度也让表体占满扣除表头、分页后的剩余区域。
    const useSections = this.isSectionMode();
    const tableClassName = `${styles.tableContainer} ${usesContainerHeight ? styles.boundedHeightContainer : ""} ${fillHeight ? styles.fillContainer : ""} ${height != null ? styles.explicitHeightContainer : ""} ${autoRowHeight ? styles.autoHeightTableContainer : ""} ${rowHover ? styles.hoverRows : ""} ${this.hgSupportsMobileCard() ? styles.mobileCard : ""} ${className}`;
    const tableStyle = width == null && height == null ? undefined : {
      ...(width == null ? {} : { width }),
      ...(height == null ? {} : { height }),
    };

    return (
      <div className={tableClassName} style={tableStyle} ref={this.containerRef}>
        {this.renderLoading()}
        {!useSections && this.renderHeader()}
        {useSections
          ? this.renderSectionBody()
          : autoRowHeight
            ? this.hgUsesMeasuredRows() ? this.renderMeasuredBody() : this.renderAutoRowHeightBody()
            : this.renderBody()}
        {this.renderPagination()}
      </div>
    );
  }
}

export default HGTablePage;

import React from "react";
import { hgMoveDrag, hgStartDrag } from "../hg_drag_scroll/hg_drag_scroll.js";
import { HGReorder } from "../hg_drag_scroll/hg_reorder.js";
import hgReorderStyles from "../hg_drag_scroll/hg_reorder.module.css";
import {
  hgCollectionOffsets,
  hgCollectionStart,
} from "./hg_collection_layout.js";
import styles from "./hg_collection_view.module.css";
import {
  HG_COLLECTION_PAGINATION_DEFAULTS,
  hgCollectionPagination,
  hgNormalizeCollectionAlign,
} from "./hg_collection_view_contract.js";

const HG_OVERSCAN = 240; // 可视区域上下额外预渲染的像素，减少快速滚动时的空白。
const HG_LOAD_THRESHOLD = 120; // 距底部不足此像素数时触发下一页。
const HG_PULL_THRESHOLD = 70; // 触摸从顶部下拉超过此像素数才刷新。

/**
 * @typedef {'left'|'center'|'right'} HGCollectionAlign
 * CollectionView cell 支持的水平对齐枚举；非法值统一回落到 center。
 */

/**
 * @typedef {object} HGCollectionViewProps
 * @property {Array<any>} [items=[]] 列表数据，按数组顺序展示；缺省显示空态，组件不会请求或修改数据。
 * @property {boolean} [fillHeight=true] 默认填满父级可用宽高；false 且未传 height 时由内容撑高。
 * @property {number|string} [width] 列表整体宽度，数字单位为 px；缺省铺满父级宽度。
 * @property {number|string} [height] 列表整体高度，数字单位为 px；优先于 fillHeight，分页与状态栏包含在该高度内。
 * @property {import("./hg_collection_view_contract.js").HGCollectionLayout} [layout] 单列 list 或网格 grid；省略时保留原自然高度列宽推断。
 * @property {number} [columnMinWidth] grid 的最小列宽（px），默认按容器断点分列；省略 layout 时仍兼容自然高度的旧网格用法。
 * @property {HGCollectionAlign} [align="center"] cell 内容的水平对齐；非法值回落到居中。
 * @property {boolean} [loading=false] true 展示加载提示，并阻止重复触底或下拉请求。
 * @property {boolean} [hasMore=false] true 且提供 onLoadMore 时允许触底加载下一批数据。
 * @property {false|import("./hg_collection_view_contract.js").HGCollectionPaginationConfig} [pagination=false] 受控页码或相邻游标分页；启用时关闭触底加载。
 * @property {(page: import("./hg_collection_view_contract.js").HGCollectionPageChange) => void} [onChange] 翻页回调；调用方负责维护页码和数据。
 * @property {() => void} [onLoadMore] 触底追加数据回调；缺省不自动加载。
 * @property {() => void} [onRefresh] 顶部下拉超过 70px 后触发；缺省不刷新。
 * @property {string|number} [resetKey] 数据集身份；变化时回到顶部并清除高度缓存。
 * @property {string|number} [pageKey] 展示页身份；变化时仅回到顶部并保留高度缓存。
 * @property {string} [ariaLabel="列表"] 辅助技术读取的列表名称，业务页面应按场景覆盖。
 * @property {React.ReactNode} [emptyText="暂无数据"] 无记录且未加载时的占位内容。
 * @property {React.ReactNode} [empty] 无记录且未加载时的占位图/节点；传入后优先于 emptyText 展示。
 * @property {React.ReactNode} [loadedText="已加载全部订单"] 非分页列表全部加载完成后的提示。
 * @property {(item: any, index: number) => React.Key} getKey 必传，无默认值；返回稳定业务主键，重排和复用时用于隔离子组件状态。
 * @property {(item: any, index: number) => React.ReactNode} renderCell 必传，无默认值；定义任意 Cell 内容，不决定外层行列布局。
 * @property {import("../hg_drag_scroll/hg_reorder.js").HGReorderOptions} [reorder] 受控条目排序；缺省无把手，仅移动当前 items 数组中的条目。
 */

/** 与上一次窗口共有的卡片保持组件身份；只有数据或调用方 props 变更才调用 renderCell。 */
class HGCollectionSlotContent extends React.PureComponent {
  render() {
    const { hgItem, hgIndex, hgRenderCell } = this.props; // 索引为数据位置，槽的编号不参与业务回调。
    return hgRenderCell(hgItem, hgIndex);
  }
}

/**
 * 类似 UICollectionView：单列在有界视口使用变高复用池；网格适合有界分页，按容器宽度分列。
 * 默认填满父级分配的区域；父级没有高度约束时使用 520px 视口基准，slot 按池索引复用 DOM。
 * 显式 width/height 约束列表整体尺寸；只有内容超出可视宽高时才由内部视口滚动。
 * 子组件以业务 key 隔离状态，不能跨订单复用业务状态。
 * 数据、游标及网络错误均由调用方管理；视口模式仅缓存当前挂载期间的高度。
 * 可选 pagination 使用受控页码和每页条数；分页时不再触底自动加载，避免重复翻页。
 *
 * @example
 * // 从 hg_collection_view_contract.js 导入 HG_COLLECTION_LAYOUT。
 * <HGCollectionView
 *   layout={HG_COLLECTION_LAYOUT.GRID}
 *   fillHeight={false}
 *   align="left"
 *   items={roles}
 *   getKey={(role) => role.id}
 *   renderCell={(role) => <RoleCard role={role} />}
 * />
 * @extends {React.Component<HGCollectionViewProps>}
 */
export default class HGCollectionView extends React.Component {
  /** JavaScript pagination 配置辅助函数；点击可查看全部字段与用途。 */
  static configurePagination = hgCollectionPagination;

  /** pagination 子属性默认值与用途的可跳转入口；业务配置可使用 hgCollectionPagination 获得编辑器提示。 */
  static paginationDefaultProps = HG_COLLECTION_PAGINATION_DEFAULTS;

  /** 可选属性默认值；仅省略或传 undefined 时采用，null 保留调用方语义。 */
  static defaultProps = {
    /** 列表数据，按数组顺序展示；默认 [] 显示空态，不在组件内请求或修改数据。 @type {Array<any>} */
    items: [],
    /** 默认撑满父级可用宽高；false 且未传 height 时由内容撑高。 */
    fillHeight: true,
    /** 列表整体宽度（px 或 CSS 长度）；默认 undefined 由样式铺满父级宽度。 @type {number|string|undefined} */
    width: undefined,
    /** 列表整体高度（px 或 CSS 长度），包含状态栏和分页；优先于 fillHeight，默认 undefined 使用父级区域。 @type {number|string|undefined} */
    height: undefined,
    /** 默认不加载；true 展示加载提示并阻止重复触底/下拉请求。 */
    loading: false,
    /** 默认没有后续数据；true 且提供 onLoadMore 时允许触底加载。 */
    hasMore: false,
    /** 受控分页配置；默认 false 隐藏分页；使用 configurePagination/hgCollectionPagination 可跳转查看子属性。 @type {false|ReturnType<typeof hgCollectionPagination>} */
    pagination: false,
    /** 翻页回调，返回 {current, pageSize}；默认 undefined，由调用方维护分页数据。 @type {((page: import("./hg_collection_view_contract.js").HGCollectionPageChange) => void)|undefined} */
    onChange: undefined,
    /** 触底追加数据回调；默认 undefined 不自动加载，失败重试由页面负责。 @type {(() => void)|undefined} */
    onLoadMore: undefined,
    /** 顶部下拉超过 70px 后触发；默认 undefined 不刷新。 @type {(() => void)|undefined} */
    onRefresh: undefined,
    /** 数据集身份；变化时回到顶部并清除高度缓存，默认 undefined 不主动重置。 @type {string|number|undefined} */
    resetKey: undefined,
    /** 展示页身份；变化时仅回到顶部并保留高度缓存，默认 undefined 不切页。 @type {string|number|undefined} */
    pageKey: undefined,
    /** 辅助技术读取的列表名称，默认“列表”，业务页面可覆盖。 */
    ariaLabel: "列表",
    /** 无记录且未加载时的占位文案，默认“暂无数据”。 @type {React.ReactNode} */
    emptyText: "暂无数据",
    /** 无记录且未加载时的占位图/节点，默认 undefined 回落到 emptyText；传入 ReactNode 可展示插画空态。 @type {React.ReactNode} */
    empty: undefined,
    /** 非分页列表全部加载完成后的提示，默认沿用订单场景文案。 @type {React.ReactNode} */
    loadedText: "已加载全部订单",
    /** 排列方式；默认 undefined：有界视口或不传列宽时使用单列，兼容无固定高度时的旧列宽推断。显式 layout 不改变 renderCell。 @type {import("./hg_collection_view_contract.js").HGCollectionLayout|undefined} */
    layout: undefined,
    /** 网格最小列宽（正数 px）；默认 undefined 在显式 grid 中使用容器断点。list 忽略此值；未指定 layout 的旧用法仅在自然高度时生效。 @type {number|undefined} */
    columnMinWidth: undefined,
    /** cell 内容默认水平居中；支持 left/center/right，非法值回落到 center。 @type {HGCollectionAlign} */
    align: "center",
    /** 缺省关闭；提供 onMove 时在可移动条目尾部放置把手。 @type {import("../hg_drag_scroll/hg_reorder.js").HGReorderOptions|undefined} */
    reorder: undefined,
  };

  state = {
    hgScrollTop: 0, // 当前纵向滚动像素，初始在顶部。
    hgViewportHeight: 520, // 视口测量高度（px）；挂载前用默认高度估算可见池。
    hgLayoutVersion: 0, // 测量结果变化时递增，促使偏移量重新计算。
  };

  hgViewport = React.createRef(); // 本组件的滚动容器；卸载后不再访问。
  hgSlots = new Map(); // 池编号到 DOM 节点的映射，只保存当前挂载的节点。
  hgSlotRefs = new Map(); // 池编号到稳定 ref 回调，避免每次滚动解绑尺寸观察。
  hgHeights = new Map(); // 业务 key 到含间距实测高度（px）的映射，卸载及刷新时清空。
  hgLayout = null; // 当前 items/getKey 与累计偏移的缓存；滚动不重算全量偏移。
  hgPoolSize = 0; // 本轮数据需要的最大 slot 数量，数据重置时归零。
  hgLastLoadLength = -1; // 最近一次自动加载对应的数据量，避免同长度重复请求。
  hgTouchStart = null; // 顶部触摸起点 Y（px）；null 表示没有待识别的下拉手势。
  hgPullDistance = 0; // 当前手势向下距离（px），松手时判断是否刷新。
  hgObservedWidth = 0; // 当前容器宽度（px）；改变时旧的变高测量不再有效。
  hgDrag = null; // 当前鼠标拖动身份；null 表示没有按住表体。
  hgReorder = null; // 排序开启时创建，和视口拖拽滚动独立。
  hgSuppressClick = false; // 拖动结束后仅屏蔽由本次手势产生的误点击。
  hgLoadSentinel = null; // 自然高度模式的触底标记；未挂载时为 null。
  hgLoadVisible = false; // 标记是否进入页面可视区，仅在自然高度模式用于触底加载。

  componentDidMount() {
    if (this.hgUsesRowWindow() && typeof ResizeObserver !== "undefined") {
      this.hgObserver = new ResizeObserver(this.hgOnResize);
      if (this.hgViewport.current)
        this.hgObserver.observe(this.hgViewport.current);
      this.hgSlots.forEach((node) => this.hgObserver.observe(node));
    }
    if (this.hgUsesRowWindow()) {
      this.hgSyncSize();
      this.hgMeasureSlots(this.hgSlots.values());
    }
    this.hgObserveLoadMore();
    this.hgCheckLoadMore();
  }

  /** 复用槽换序时浏览器可能清掉焦点；记录实际节点，不能把焦点转给另一个商品。 */
  getSnapshotBeforeUpdate() {
    const node = this.hgViewport.current;
    const focused = node?.ownerDocument?.activeElement;
    return focused && focused !== node && node.contains(focused)
      ? focused
      : null;
  }

  componentDidUpdate(prevProps, prevState = this.state, hgFocused = null) {
    if (prevProps.items !== this.props.items || prevProps.pageKey !== this.props.pageKey ||
        prevProps.resetKey !== this.props.resetKey || prevProps.layout !== this.props.layout ||
        !this.props.reorder?.onMove) this.hgReorder?.hgCancel();
    else this.hgReorder?.hgSyncVisuals();
    const hgUsesRowWindow = this.hgUsesRowWindow(); // 只有单列有界视口需要订阅行高变化。
    if (this.hgUsesRowWindow(prevProps) !== hgUsesRowWindow) {
      this.hgObserver?.disconnect();
      this.hgObserver = undefined;
      this.hgHeights.clear();
      this.hgLayout = null;
      this.hgPoolSize = 0;
      this.hgLoadVisible = false;
      this.hgLoadObserver?.disconnect();
      this.hgLoadObserver = undefined;
      if (hgUsesRowWindow && typeof ResizeObserver !== "undefined") {
        this.hgObserver = new ResizeObserver(this.hgOnResize);
        if (this.hgViewport.current)
          this.hgObserver.observe(this.hgViewport.current);
        this.hgSlots.forEach((node) => this.hgObserver.observe(node));
      }
    }
    if (prevProps.items !== this.props.items && this.hgHeights.size) {
      const hgKeys = new Set(this.props.items.map(this.props.getKey)); // 仅在新数据到达时遍历，不保留旧游标页的测量。
      for (const key of this.hgHeights.keys())
        if (!hgKeys.has(key)) this.hgHeights.delete(key);
    }
    this.hgObserveLoadMore();
    this.hgKeepFocus(hgFocused);
    if (
      prevProps.resetKey !== this.props.resetKey ||
      prevProps.layout !== this.props.layout
    ) {
      this.hgHeights.clear();
      this.hgLayout = null;
      this.hgPoolSize = 0;
      this.hgLastLoadLength = -1;
      this.hgTouchStart = null;
      if (this.hgViewport.current) this.hgViewport.current.scrollTop = 0;
      this.setState((state) => ({
        hgScrollTop: 0,
        hgLayoutVersion: state.hgLayoutVersion + 1,
      }));
      return;
    }
    if (prevProps.pageKey !== this.props.pageKey) {
      if (this.hgViewport.current) this.hgViewport.current.scrollTop = 0;
      this.setState({ hgScrollTop: 0 });
      return;
    }
    if (hgUsesRowWindow) {
      this.hgSyncSize();
      if (
        prevProps !== this.props ||
        prevState.hgScrollTop !== this.state.hgScrollTop ||
        prevState.hgViewportHeight !== this.state.hgViewportHeight ||
        prevState.hgLayoutVersion !== this.state.hgLayoutVersion
      ) {
        this.hgMeasureSlots(this.hgSlots.values());
      }
    }
    this.hgCheckLoadMore();
  }

  componentWillUnmount() {
    this.hgReorder?.hgCancel();
    this.hgDrag = null;
    this.hgObserver?.disconnect();
    this.hgLoadObserver?.disconnect();
    this.hgSlots.clear();
    this.hgSlotRefs.clear();
    this.hgHeights.clear();
    this.hgLayout = null;
  }

  /** 填充或显式高度使用内部滚动；只有明确关闭填充且无高度时随内容展开。 */
  hgUsesViewport = (props = this.props) =>
    Boolean(props.fillHeight || props.height != null);

  /** 网格使用 CSS 排列；即使有限高也不套用仅支持单列的行高计算。 */
  hgUsesRowWindow = (props = this.props) =>
    this.hgUsesViewport(props) && props.layout !== "grid";

  /** slot 引用只在实际节点更换时更新监听；业务子组件随 key 更换而重新挂载。 */
  hgSetSlot = (index, node) => {
    const previous = this.hgSlots.get(index);
    if (previous === node) return;
    if (previous) this.hgObserver?.unobserve(previous);
    if (node) {
      this.hgSlots.set(index, node);
      this.hgObserver?.observe(node);
    } else this.hgSlots.delete(index);
  };

  /** 自然高度列表使用页面视口的底部标记触发加载，避免无内部滚动条时一次性请求全部页。 */
  hgObserveLoadMore = () => {
    if (
      this.hgUsesViewport() ||
      this.props.pagination ||
      !this.props.onLoadMore
    ) {
      this.hgLoadObserver?.disconnect();
      this.hgLoadObserver = undefined;
      this.hgLoadVisible = false;
      return;
    }
    if (
      typeof IntersectionObserver === "undefined" ||
      !this.hgLoadSentinel ||
      this.hgLoadObserver
    )
      return;
    this.hgLoadObserver = new IntersectionObserver(
      (entries) => {
        this.hgLoadVisible = entries[0]?.isIntersecting ?? false;
        this.hgCheckLoadMore();
      },
      { rootMargin: `0px 0px ${HG_LOAD_THRESHOLD}px 0px` }
    );
    this.hgLoadObserver.observe(this.hgLoadSentinel);
  };

  hgSlotRef = (index) => {
    if (!this.hgSlotRefs.has(index))
      this.hgSlotRefs.set(index, (node) => this.hgSetSlot(index, node));
    return this.hgSlotRefs.get(index);
  };

  /** 视口宽度变化后清除旧高度；cell 尺寸变化时修正顶部锚点避免列表跳动。 */
  hgOnResize = (entries) => {
    if (entries.some(({ target }) => target === this.hgViewport.current))
      this.hgSyncSize();
    this.hgMeasureSlots(
      entries.flatMap(({ target }) =>
        target === this.hgViewport.current ? [] : [target]
      )
    );
  };

  hgSyncSize = () => {
    const node = this.hgViewport.current;
    if (!node) return;
    if (node.clientWidth !== this.hgObservedWidth) {
      this.hgObservedWidth = node.clientWidth;
      this.hgHeights.clear();
      this.hgLayout = null;
      this.setState((state) => ({
        hgLayoutVersion: state.hgLayoutVersion + 1,
      }));
    }
    if (
      node.clientHeight &&
      node.clientHeight !== this.state.hgViewportHeight
    ) {
      this.setState({ hgViewportHeight: node.clientHeight });
    }
  };

  /** 只在数据或实测高度变化时构建偏移；滚动通过二分定位。 */
  hgOffsets = () => {
    const { items, getKey } = this.props;
    if (
      !this.hgLayout ||
      this.hgLayout.items !== items ||
      this.hgLayout.getKey !== getKey
    ) {
      this.hgLayout = {
        items,
        getKey,
        offsets: hgCollectionOffsets(items, getKey, this.hgHeights),
      };
    }
    return this.hgLayout.offsets;
  };

  hgMeasureSlot = (node) => this.hgMeasureSlots([node]);

  /** 批量采集当前窗口的尺寸，一批只修正一次滚动锚点和布局。 */
  hgMeasureSlots = (nodes) => {
    const { items, getKey } = this.props;
    const hgOffsets = this.hgOffsets();
    const hgViewport = this.hgViewport.current;
    const hgAnchor = hgCollectionStart(hgOffsets, hgViewport?.scrollTop ?? 0); // 只补偿当前首个可见卡片之前的高度变化。
    let hgDelta = 0;
    let hgChanged = false;
    for (const node of nodes) {
      const hgIndex = Number(node.dataset.index);
      if (!Number.isInteger(hgIndex) || hgIndex < 0 || hgIndex >= items.length)
        continue;
      const hgKey = getKey(items[hgIndex], hgIndex);
      if (String(hgKey) !== node.dataset.key) continue;
      const hgHeight = Math.ceil(node.getBoundingClientRect().height);
      if (hgHeight <= 0 || this.hgHeights.get(hgKey) === hgHeight) continue;
      this.hgHeights.set(hgKey, hgHeight);
      hgChanged = true;
      if (hgIndex < hgAnchor)
        hgDelta += hgHeight - (hgOffsets[hgIndex + 1] - hgOffsets[hgIndex]);
    }
    if (!hgChanged) return;
    this.hgLayout = null;
    if (hgViewport && hgDelta) hgViewport.scrollTop += hgDelta;
    this.setState((state) => ({
      hgScrollTop: hgViewport?.scrollTop ?? state.hgScrollTop,
      hgLayoutVersion: state.hgLayoutVersion + 1,
    }));
  };

  /** 焦点仍属于原业务节点时恢复，不用已复用槽的第一个控件冒充原焦点。 */
  hgKeepFocus = (hgNode) => {
    const hgViewport = this.hgViewport.current;
    if (
      hgNode &&
      hgViewport?.contains(hgNode) &&
      hgNode.ownerDocument.activeElement === hgNode.ownerDocument.body
    ) {
      hgNode.focus({ preventScroll: true });
    }
  };

  /** 用数据长度作为自动请求门闩；失败后由页面的错误重试按钮显式重试。 */
  hgCheckLoadMore = () => {
    const { items, hasMore, loading, onLoadMore, pagination } = this.props;
    const node = this.hgViewport.current;
    if (
      pagination ||
      !node ||
      !items.length ||
      !hasMore ||
      loading ||
      !onLoadMore ||
      this.hgLastLoadLength === items.length
    )
      return;
    // IO 回调之后列表可能已变长；每次请求前复核标记位置，避免旧的可见状态连续拉取远处的页。
    const sentinelTop = this.hgLoadSentinel?.getBoundingClientRect?.().top;
    const naturalBottomVisible =
      this.hgLoadVisible &&
      (sentinelTop == null ||
        typeof window === "undefined" ||
        sentinelTop <= window.innerHeight + HG_LOAD_THRESHOLD);
    if (
      !this.hgUsesViewport()
        ? naturalBottomVisible
        : node.scrollHeight - node.scrollTop - node.clientHeight <=
          HG_LOAD_THRESHOLD
    ) {
      this.hgLastLoadLength = items.length;
      onLoadMore();
    }
  };

  hgOnScroll = (event) => {
    if (event.target !== event.currentTarget || !this.hgUsesViewport()) return;
    if (!this.hgUsesRowWindow()) {
      this.hgCheckLoadMore();
      return;
    }
    const hgScrollTop = event.currentTarget.scrollTop; // 同一窗口内的像素滚动无需触发 React。
    const hgOffsets = this.hgOffsets();
    const hgBefore = this.hgSlotRange(hgOffsets, this.state.hgScrollTop);
    const hgAfter = this.hgSlotRange(hgOffsets, hgScrollTop);
    if (hgBefore.start !== hgAfter.start || hgBefore.end !== hgAfter.end)
      this.setState({ hgScrollTop });
    this.hgCheckLoadMore();
  };

  /** 鼠标拖动列表：保留内部虚拟滚动，到边界时把余量传给页面。 */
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

  /** 按住链接或图片拖动时避免浏览器原生拖拽抢走纵向手势。 */
  hgOnDragStart = (event) => {
    if (this.hgDrag) event.preventDefault();
  };

  hgOnClickCapture = (event) => {
    if (!this.hgSuppressClick) return;
    this.hgSuppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  hgOnTouchStart = (event) => {
    // 页面尚未回到顶部时，向下拖动应先滚动页面，而非误触发列表刷新。
    const pageTop =
      this.hgViewport.current?.ownerDocument?.scrollingElement?.scrollTop ?? 0;
    this.hgTouchStart =
      this.hgViewport.current?.scrollTop === 0 &&
      pageTop === 0 &&
      !this.props.loading
        ? event.touches[0].clientY
        : null;
    this.hgPullDistance = 0;
  };

  hgOnTouchMove = (event) => {
    if (this.hgTouchStart !== null) {
      this.hgPullDistance = Math.max(
        0,
        event.touches[0].clientY - this.hgTouchStart
      );
    }
  };

  hgOnTouchEnd = () => {
    if (
      this.hgTouchStart !== null &&
      this.hgPullDistance >= HG_PULL_THRESHOLD &&
      !this.props.loading
    ) {
      this.props.onRefresh?.();
    }
    this.hgTouchStart = null;
    this.hgPullDistance = 0;
  };

  /** 系统取消触摸（如来电或切换手势）时不应触发刷新。 */
  hgOnTouchCancel = () => {
    this.hgTouchStart = null;
    this.hgPullDistance = 0;
  };

  /** 归一化 cell 水平对齐值，避免向样式透传无效枚举。 */
  hgCellAlign = () => hgNormalizeCollectionAlign(this.props.align);

  /** 二分定位首尾窗口；数据缩短时钳制到新页的合法位置。 */
  hgSlotRange = (offsets, scrollTop) => {
    const hgCount = offsets.length - 1;
    if (!hgCount) return { start: 0, end: 0 };
    const hgTop = Math.min(
      scrollTop,
      Math.max(0, offsets[hgCount] - this.state.hgViewportHeight)
    );
    const hgBottom = hgTop + this.state.hgViewportHeight + HG_OVERSCAN;
    const hgLast = hgCollectionStart(offsets, hgBottom);
    return {
      start: hgCollectionStart(offsets, Math.max(0, hgTop - HG_OVERSCAN)),
      end: offsets[hgLast] >= hgBottom ? hgLast : hgLast + 1,
    };
  };

  /** 所有布局按业务索引绑定排序，不把复用池编号当作操作目标。 */
  hgBindReorder = (hgIndex) => {
    if (!this.props.reorder?.onMove) return undefined;
    this.hgReorder ??= new HGReorder();
    return this.hgReorder.hgBind(this.props.reorder, this.props.items, hgIndex);
  };

  /** 未启用排序时保留卡片原有子树；启用后把手紧随卡片内容。 */
  renderReorderContent(hgContent, hgHandleProps) {
    if (!hgHandleProps) return hgContent;
    return (
      <>
        {hgContent}
        <div className={styles.reorderTail}>
          <button type="button" className={hgReorderStyles.handle} {...hgHandleProps}>⠿</button>
        </div>
      </>
    );
  }

  /** 保留前后窗口共有的业务节点，只让离开窗口的槽承载新数据；DOM 顺序仍按业务索引排序。 */
  renderSlots = (offsets) => {
    const { items, getKey, renderCell } = this.props;
    const { start, end } = this.hgSlotRange(offsets, this.state.hgScrollTop);
    const hgIndexes = Array.from(
      { length: end - start },
      (_, hgOffset) => start + hgOffset
    );
    const hgFocused =
      this.hgViewport.current?.ownerDocument?.activeElement?.closest?.(
        "[data-hg-collection-slot]"
      );
    if (hgFocused && this.hgViewport.current.contains(hgFocused)) {
      const hgIndex = Number(hgFocused.dataset.index); // 一次最多保留一个拥有焦点的离屏槽。
      if (
        hgIndex >= 0 &&
        hgIndex < items.length &&
        (hgIndex < start || hgIndex >= end) &&
        String(getKey(items[hgIndex], hgIndex)) === hgFocused.dataset.key
      ) {
        if (hgIndex < start) hgIndexes.unshift(hgIndex);
        else hgIndexes.push(hgIndex);
      }
    }
    const hgEntries = hgIndexes.map((index) => ({
      index,
      item: items[index],
      key: getKey(items[index], index),
    }));
    const hgPrevious = new Map(
      Array.from(this.hgSlots, ([slot, node]) => [node.dataset.key, slot])
    );
    this.hgPoolSize = Math.min(
      items.length,
      Math.max(this.hgPoolSize, hgEntries.length)
    );
    const hgUsed = new Set(
      hgEntries
        .map(({ key }) => hgPrevious.get(String(key)))
        .filter((slot) => slot < this.hgPoolSize)
    );
    const hgFree = Array.from(
      { length: this.hgPoolSize },
      (_, slot) => slot
    ).filter((slot) => !hgUsed.has(slot));
    const hgAlign = this.hgCellAlign();
    return hgEntries.map(({ index, item, key }) => {
      const hgSlot = hgPrevious.get(String(key)); // 若本记录仍在槽池中，继续保留已挂载子组件。
      const slot = hgUsed.has(hgSlot) ? hgSlot : hgFree.shift();
      const hgReorder = this.hgBindReorder(index); // 按真实数据位置移动，不使用池编号。
      return (
        <div
          {...hgReorder?.hgRowProps}
          key={slot}
          ref={this.hgSlotRef(slot)}
          className={styles.slot}
          role="listitem"
          aria-posinset={index + 1}
          aria-setsize={items.length}
          data-hg-collection-slot=""
          data-index={index}
          data-key={String(key)}
          style={{
            top: offsets[index],
            textAlign: hgAlign,
          }}
        >
          <React.Fragment key={key}>
            {this.renderReorderContent(
              // 调用方可能闭包引用忙碌、权限等状态；整组 props 变更仍须刷新卡片。
              <HGCollectionSlotContent
                hgItem={item}
                hgIndex={index}
                hgRenderCell={renderCell}
                hgRenderContext={this.props}
              />,
              hgReorder?.hgHandleProps
            )}
          </React.Fragment>
        </div>
      );
    });
  };

  /** 网格和自然高度单列都按文档流排列；兼容旧调用方仅传最小列宽。 */
  renderNaturalSlots = () => {
    const { items, getKey, renderCell, columnMinWidth, layout } = this.props;
    const hgAlign = this.hgCellAlign(); // 对齐只需归一化一次。
    const hgGrid = layout === "grid"; // 仅决定外层槽位的排列，不限制 Cell 类型。
    const slots = items.map((item, index) => {
      const hgReorder = this.hgBindReorder(index); // 网格按数组顺序插入，与列数无关。
      return (
        <div
          {...hgReorder?.hgRowProps}
          key={getKey(item, index)}
          className={hgGrid ? styles.gridSlot : styles.naturalSlot}
          role="listitem"
          style={{ textAlign: hgAlign }}
        >
          {this.renderReorderContent(renderCell(item, index), hgReorder?.hgHandleProps)}
        </div>
      );
    });
    if (hgGrid) {
      // 自定义列宽仍能在更窄的容器里收缩为一列，不撑出横向滚动条。
      const hgGridStyle =
        Number.isFinite(columnMinWidth) && columnMinWidth > 0
          ? {
              gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${columnMinWidth}px), 1fr))`,
            }
          : undefined;
      return (
        <div className={styles.responsiveGrid} style={hgGridStyle}>
          {slots}
        </div>
      );
    }
    if (layout != null || !columnMinWidth) return slots;
    return (
      <div
        className={styles.naturalGrid}
        style={{
          gridTemplateColumns: `repeat(auto-fill, minmax(${columnMinWidth}px, 1fr))`,
        }}
      >
        {slots}
      </div>
    );
  };

  /** 游标场景只展示相邻翻页；空页仍可能有下一游标。 */
  renderCursorPagination = (pagination) => {
    const { current, pageSize } = pagination;
    const { onChange, loading } = this.props;
    const { hasPreviousPage, hasNextPage, nextLabel, hideOnSinglePage } = {
      ...HG_COLLECTION_PAGINATION_DEFAULTS,
      ...pagination,
    };
    if (
      hideOnSinglePage !== false &&
      !hasPreviousPage &&
      !hasNextPage &&
      current === 1
    )
      return null;
    return (
      <nav className={styles.pagination} aria-label="列表分页">
        <button
          type="button"
          disabled={loading || !hasPreviousPage}
          onClick={() => onChange?.({ current: current - 1, pageSize })}
        >
          上一页
        </button>
        <span aria-current="page">第 {current} 页</span>
        <button
          type="button"
          disabled={loading || !hasNextPage}
          onClick={() => onChange?.({ current: current + 1, pageSize })}
        >
          {nextLabel ?? HG_COLLECTION_PAGINATION_DEFAULTS.nextLabel}
        </button>
      </nav>
    );
  };

  /** 页码来自调用方，只有已加载的记录或服务端 hasMore 才允许继续翻页。 */
  renderPagination = () => {
    const { pagination, onChange, loading } = this.props;
    if (!pagination) return null;
    if (pagination.mode === "cursor")
      return this.renderCursorPagination(pagination);
    const { current, pageSize, loadedCount, hasMore } = pagination;
    const pageCount = Math.max(
      current,
      Math.ceil(loadedCount / pageSize) + (hasMore ? 1 : 0),
      1
    );
    const pages = [];
    for (let page = 1; page <= pageCount; page += 1) {
      if (page === 1 || page === pageCount || Math.abs(page - current) <= 1)
        pages.push(page);
      else if (pages.at(-1) !== "...") pages.push("...");
    }
    const canNext = hasMore || loadedCount > current * pageSize;
    return (
      <nav className={styles.pagination} aria-label="列表分页">
        <span>
          已加载 {loadedCount} 条{hasMore ? "，还有更多" : ""}
        </span>
        <label className={styles.pageSize}>
          每页
          <select
            value={pageSize}
            disabled={loading}
            onChange={(event) =>
              onChange?.({ current: 1, pageSize: Number(event.target.value) })
            }
          >
            {[10, 20, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size} 条
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={loading || current <= 1}
          onClick={() => onChange?.({ current: current - 1, pageSize })}
        >
          上一页
        </button>
        {pages.map((page, index) =>
          page === "..." ? (
            <span key={`gap-${index}`}>…</span>
          ) : (
            <button
              key={page}
              type="button"
              aria-label={`第 ${page} 页`}
              aria-current={page === current ? "page" : undefined}
              disabled={
                loading ||
                page === current ||
                (page > current &&
                  !hasMore &&
                  (page - 1) * pageSize >= loadedCount)
              }
              onClick={() => onChange?.({ current: page, pageSize })}
            >
              {page}
            </button>
          )
        )}
        <button
          type="button"
          disabled={loading || !canNext}
          onClick={() => onChange?.({ current: current + 1, pageSize })}
        >
          下一页
        </button>
      </nav>
    );
  };

  render() {
    const {
      items,
      loading,
      hasMore,
      pagination,
      width,
      height,
      fillHeight,
      layout,
      ariaLabel,
      emptyText,
      empty,
      loadedText, // 默认值和用途统一见 defaultProps。
    } = this.props;
    const usesViewport = this.hgUsesViewport(); // 有界时由列表自身滚动。
    const usesRowWindow = this.hgUsesRowWindow(); // 多列网格不进入单列复用路径。
    const fillsParent = fillHeight && height == null; // 显式 height 优先，避免被父级弹性拉伸。
    const hasExplicitHeight = height != null; // 显式高度约束列表整体，分页与状态栏从中分配空间。
    const offsets = usesRowWindow ? this.hgOffsets() : null; // 仅单列复用池需要累计偏移。
    const containerStyle =
      width == null && height == null
        ? undefined
        : {
            ...(width == null ? {} : { width }),
            ...(height == null ? {} : { height }),
          };
    return (
      <div
        className={`${styles.container} ${
          fillsParent ? styles.fillContainer : ""
        } ${hasExplicitHeight ? styles.explicitHeightContainer : ""} ${
          layout === "grid" ? styles.gridContainer : ""
        }`}
        style={containerStyle}
      >
        <div
          ref={this.hgViewport}
          className={`${styles.viewport} ${
            fillsParent ? styles.fillViewport : ""
          } ${hasExplicitHeight ? styles.explicitHeightViewport : ""} ${
            usesViewport ? "" : styles.naturalViewport
          } ${usesRowWindow ? styles.virtualViewport : ""}`}
          tabIndex={0}
          role="list"
          aria-label={ariaLabel}
          aria-busy={!!loading}
          onScroll={this.hgOnScroll}
          onPointerDown={this.hgOnPointerDown}
          onPointerMove={this.hgOnPointerMove}
          onPointerUp={this.hgOnPointerEnd}
          onPointerCancel={this.hgOnPointerEnd}
          onLostPointerCapture={this.hgOnPointerEnd}
          onDragStart={this.hgOnDragStart}
          onClickCapture={this.hgOnClickCapture}
          onTouchStart={this.hgOnTouchStart}
          onTouchMove={this.hgOnTouchMove}
          onTouchEnd={this.hgOnTouchEnd}
          onTouchCancel={this.hgOnTouchCancel}
        >
          {!usesRowWindow ? (
            this.renderNaturalSlots()
          ) : (
            <div
              className={styles.spacer}
              style={{ height: offsets[items.length] }}
            >
              {this.renderSlots(offsets)}
            </div>
          )}
          {!items.length && (loading || empty != null || emptyText != null) && (
            <div
              className={styles.status}
              role={loading ? "status" : undefined}
            >
              {loading ? "加载中…" : empty ?? emptyText}
            </div>
          )}
          {!usesViewport && !pagination && (
            <div
              ref={(node) => {
                this.hgLoadSentinel = node;
              }}
              aria-hidden="true"
            />
          )}
        </div>
        {items.length > 0 &&
          !pagination &&
          (loading || hasMore || loadedText != null) && (
            <div className={styles.status} role="status">
              {loading
                ? "加载中…"
                : hasMore
                ? "上滑加载更多 · 顶部下拉刷新"
                : loadedText}
            </div>
          )}
        {pagination && loading && items.length > 0 && (
          <div className={styles.status} role="status">
            加载中…
          </div>
        )}
        {this.renderPagination()}
      </div>
    );
  }
}

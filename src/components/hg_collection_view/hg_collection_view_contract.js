/**
 * @typedef {'left'|'center'|'right'} HGCollectionAlign
 * CollectionView cell 支持的水平对齐枚举。
 */

/** 排列方式与 renderCell 无关；调用方可用同一 Cell 或按场景传不同 JSX。 */
export const HG_COLLECTION_LAYOUT = Object.freeze({
  /** 单列条目；有界视口使用变高复用池。 */
  LIST: "list",
  /** 响应式卡片网格；单页卡片按文档流排列，不使用单列复用池。 */
  GRID: "grid",
});

/** @typedef {'list'|'grid'} HGCollectionLayout */

/**
 * @typedef {Object} HGCollectionPagination
 * @property {'numbered'} [mode='numbered'] 默认按当前已加载条数计算可跳转的页号。
 * @property {number} current 当前页码，从 1 开始，无组件内默认值。
 * @property {number} pageSize 每页条数，无组件内默认值。
 * @property {number} loadedCount 当前已加载记录数，无组件内默认值。
 * @property {boolean} hasMore 服务端是否仍有后续数据，无组件内默认值。
 */

/**
 * @typedef {Object} HGCollectionCursorPagination
 * @property {'cursor'} mode 按相邻游标分页，不展示总数、跳页和每页条数选择。
 * @property {number} current 当前展示页码，从 1 开始，无默认值。
 * @property {number} pageSize 服务端每页约定上限，原样提供给翻页回调；无默认值。
 * @property {boolean} [hasPreviousPage=false] 可使用已有前页游标；缺省或无游标时不能向前翻。
 * @property {boolean} [hasNextPage=false] 服务端存在有效下一页游标；即使当前结果为空也可继续。
 * @property {string} [nextLabel='下一页'] 下一页按钮文案；默认“下一页”。
 * @property {boolean} [hideOnSinglePage=true] 默认只有一页时隐藏分页栏；false 仍展示当前页及禁用的前后页按钮。
 */

/** @typedef {HGCollectionPagination|HGCollectionCursorPagination} HGCollectionPaginationConfig */
/** @typedef {{current: number, pageSize: number}} HGCollectionPageChange 页码从 1 开始；游标管理完全由调用方负责。 */

/** 分页对象字段说明入口；null 表示调用方必须提供，组件不会猜测业务值。 */
export const HG_COLLECTION_PAGINATION_DEFAULTS = Object.freeze({
  mode: "numbered",
  current: null,
  pageSize: null,
  loadedCount: null,
  hasMore: null,
  hasPreviousPage: false,
  hasNextPage: false,
  nextLabel: "下一页",
  hideOnSinglePage: true,
});

/** CollectionView 允许的对齐值。 */
export const HG_COLLECTION_ALIGN_VALUES = Object.freeze([
  "left",
  "center",
  "right",
]);

/**
 * 为 JavaScript 页面提供可跳转、可补全的分页配置入口；不修改调用方对象。
 * @param {HGCollectionPaginationConfig} pagination 受控分页配置。
 * @returns {HGCollectionPaginationConfig} 原始分页配置。
 */
export function hgCollectionPagination(pagination) {
  return pagination;
}

/**
 * 归一化 cell 对齐值。
 * @param {unknown} align 调用方输入。
 * @returns {HGCollectionAlign} 合法对齐值，非法值回落到 center。
 */
export function hgNormalizeCollectionAlign(align) {
  return HG_COLLECTION_ALIGN_VALUES.includes(align) ? align : "center";
}

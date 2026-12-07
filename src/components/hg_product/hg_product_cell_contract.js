/**
 * @typedef {'grid'|'management'|'masonry'} HGProductMode
 * management 展示管理资料而不裁剪主图；masonry 当前沿用 grid 的展示策略。
 */

/** @typedef {'row'|'card'} HGProductCellLayout row 为图文横排（窄容器堆叠），card 为上图下文；不控制权限或网格列数。 */

/**
 * @typedef {Object} HGProductStatus
 * @property {string} label 已本地化的状态文案；空或缺省不显示。
 * @property {'positive'|'pending'|'negative'|'neutral'} [tone='neutral'] 仅作视觉提示，不作为权限依据。
 */

/**
 * @typedef {Object} HGProductPresentation
 * @property {string} productId 稳定的商品业务 ID，所有操作均以它作为回调参数；消费侧不展示。
 * @property {string} title 商品名称，最多显示两行。
 * @property {string} [eyebrow] 消费侧店铺、商品类型等提示，空值不显示。
 * @property {string} [description] 列表简介，空值不显示；最多两行。
 * @property {string} [price] 已按币种格式化的展示金额或无价提示；不在 Cell 中做金额换算。
 * @property {string} [priceUnit] 独立货币单位，例如 M币；空值表示金额文本已包含单位或无需单位。
 * @property {string} [detail] 价格旁的次要信息（如库存状态）；空值不显示。
 * @property {string} [imageCount] 管理端的图片数量说明；消费侧忽略，缺省不显示。
 * @property {HGProductStatus} [status] 管理端的业务状态，消费侧忽略；缺省不显示。
 * @property {import("../hg_image/hg_image_policy.js").HGImageSource|null} [image] 此场景已经授权读取的主图；空值显示占位。
 */

/**
 * @typedef {Object} HGProductPermissions
 * @property {boolean} [edit=false] 仅 true 显示编辑入口，仍须提供编辑链接或回调。
 * @property {boolean} [review=false] 仅 true 且提供回调时显示待审图片入口。
 * @property {boolean} [archive=false] 仅 true 且提供回调时显示归档入口；页面须二次确认。
 */

/** @callback HGProductAction
 * @param {string} productId 当前商品业务 ID；禁止用槽位索引作为操作目标。
 */

/**
 * 商品 Cell 展示配置入口；不复制、不转换已有输入，也不为缺失的业务字段填入假数据。
 * @param {HGProductPresentation} product 当前展示模型。
 * @returns {HGProductPresentation} 原始展示模型。
 */
export function hgProductPresentation(product) {
  return product;
}

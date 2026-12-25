/** 与商城下单流程共用的会话键，核对订单后才能清除。 */
export const hgPendingBuyKey = "mlc.mall.pending-buy";

/**
 * 校验待付款列表的游标响应，避免空页或重复游标触发连续补页。
 * @param {object} hgPageData 服务端返回的 list、hasMore 和 nextCursor。
 * @param {boolean} hgAppend 是否在当前列表后追加一页。
 * @param {string} hgRequestCursor 本次请求的原始游标，首屏为空字符串。
 * @returns {object} 可用于展示和继续翻页的订单页，追加空页视为末页。
 */
export function hgNormalizePendingPage(hgPageData, hgAppend, hgRequestCursor) {
  if (
    !Array.isArray(hgPageData?.list) ||
    typeof hgPageData?.hasMore !== "boolean" ||
    typeof hgPageData?.nextCursor !== "string"
  ) {
    throw new Error("待支付订单响应异常");
  }
  if (hgAppend && !hgPageData.list.length) {
    return { ...hgPageData, hasMore: false, nextCursor: "" };
  }
  if (
    hgPageData.hasMore &&
    (!hgPageData.nextCursor || (hgAppend && hgPageData.nextCursor === hgRequestCursor))
  ) {
    throw new Error("待支付订单游标异常");
  }
  return hgPageData;
}

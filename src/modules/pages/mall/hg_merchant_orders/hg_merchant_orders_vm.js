import { hgOrderPushCursor } from "../hg_mall_order_pagination.js";

/**
 * 校验商家授权订单页，成功后一起更新列表和翻页历史。
 * @param {object} hgResponse 服务端返回的 list、hasMore 和 nextCursor。
 * @param {string[]} hgCursors 已知页的原始游标，首项为空字符串。
 * @param {number} hgPage 目标页码，从 1 起，仅允许已知页。
 */
export function hgMerchantOrderPageState(hgResponse, hgCursors, hgPage) {
  if (
    !Array.isArray(hgResponse?.list) ||
    typeof hgResponse?.hasMore !== "boolean" ||
    typeof hgResponse?.nextCursor !== "string" ||
    (hgResponse.hasMore && !hgResponse.nextCursor)
  ) {
    throw new Error("商品订单响应异常");
  }
  return {
    hgOrders: hgResponse.list,
    hgPage,
    hgCursors: hgOrderPushCursor(
      hgCursors,
      hgPage,
      hgResponse.hasMore ? hgResponse.nextCursor : ""
    ),
  };
}

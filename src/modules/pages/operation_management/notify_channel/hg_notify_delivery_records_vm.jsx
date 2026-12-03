import { HGMANAGER_API } from "../../../api/hg_api_constants";
import HGNet from "../../../net_handle/hg_net_manager_vm";

/** 每次请求最多读取 20 条；接口不返回总条数。 */
export const HG_NOTIFY_DELIVERY_PAGE_SIZE = 20;

/** MySQL 驱动可接受的最大主键；游标和投递 ID 都用字符串，避免 JS 整数精度丢失。 */
const HG_MAX_DELIVERY_ID = 9_223_372_036_854_775_807n;
const hgIsDeliveryId = (value) =>
  typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) &&
  BigInt(value) <= HG_MAX_DELIVERY_ID;

/** 服务端文本缺省时返回空字符串，由表格展示占位符。 */
const hgDeliveryText = (value) => typeof value === "string" ? value : "";

/** 站内通知记录只读 VM；仅返回投递摘要，不保留通知正文。 */
export default class HGNotifyDeliveryRecordsVM {
  /** 空游标读取最新一页；续页使用服务端返回的倒序主键，不传页码。 */
  static fetchPage = async (cursor = "", signal) => {
    if (cursor !== "" && !hgIsDeliveryId(cursor))
      throw new Error("站内通知记录游标无效");

    const { list, nextCursor } = await HGNet.get(
      HGMANAGER_API.ADMIN_NOTIFY_DELIVERIES,
      { pageSize: HG_NOTIFY_DELIVERY_PAGE_SIZE, ...(cursor ? { cursor } : {}) },
      { signal }
    ) ?? {}; // 无响应或异常结构不当作空列表。
    if (!Array.isArray(list) || list.length > HG_NOTIFY_DELIVERY_PAGE_SIZE ||
        list.some((item) => !hgIsDeliveryId(item?.deliveryId)))
      throw new Error("站内通知记录响应格式错误");
    if (nextCursor !== "" && (
      !hgIsDeliveryId(nextCursor) || nextCursor !== list.at(-1)?.deliveryId ||
      (cursor && BigInt(nextCursor) >= BigInt(cursor))
    ))
      throw new Error("站内通知记录下一页游标无效");

    return {
      list: list.map((item) => ({
        deliveryId: item.deliveryId,
        eventId: hgDeliveryText(item.eventId),
        receiverId: hgDeliveryText(item.receiverId),
        channel: hgDeliveryText(item.channel),
        templateCode: hgDeliveryText(item.templateCode),
        status: hgDeliveryText(item.status),
        createdAt: hgDeliveryText(item.createdAt),
      })),
      nextCursor,
    };
  };

  /** 将服务端入箱时间转为本地时间；空值或无效时间展示占位符。 */
  static formatCreatedAt = (value) => {
    if (typeof value !== "string" || !value) return "—";
    const date = new Date(value); // 服务端返回带时区的日期字符串。
    return Number.isFinite(date.getTime())
      ? date.toLocaleString("zh-CN", { hour12: false })
      : "—";
  };
}

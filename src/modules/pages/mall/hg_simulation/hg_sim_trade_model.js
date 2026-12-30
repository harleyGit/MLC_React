import { hgSecureRequestId } from "../hg_mall_security.js";

/** 交易只接受稳定业务 ID；不把用户输入当作路径或价格。 */
export const hgSimID = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
export const hgSimIDPattern = String.raw`[A-Za-z0-9_\-]{1,64}`; // 浏览器 pattern 使用 Unicode v 模式，需要转义连字符。

/** 生成 SF 开头的模拟运单号；当前值仅用于确保刷新立即换号。 */
export function hgSimWaybillNo(hgPrevious = "") {
  const hgWords = globalThis.crypto.getRandomValues(new Uint32Array(2)); // 两段随机值共同生成 13 位数字。
  const hgDigits = BigInt(hgWords[0] % 1_000_000) * 10_000_000n + BigInt(hgWords[1] % 10_000_000); // 不携带订单或账号资料。
  const hgFormat = (hgNumber) => `SF${String(hgNumber).padStart(13, "0")}`; // 保留前导零，输出固定长度。
  const hgWaybill = hgFormat(hgDigits); // 随机候选单号。
  return hgWaybill === hgPrevious
    ? hgFormat((hgDigits + 1n) % 10_000_000_000_000n)
    : hgWaybill;
}

/** 路由只替换第一个业务 ID 参数。 */
export const hgSimRoute = (route, value) =>
  route.replace(/:\w+/, encodeURIComponent(value));

/** 人民币分由后端以十进制字符串返回，显示时不丢失整数精度。 */
export function hgSimMoney(minor) {
  if (typeof minor !== "string" || !/^-?\d{1,19}$/.test(minor)) return "—";
  const amount = BigInt(minor); // 精确分，负数只在流水中显示。
  const magnitude = amount < 0n ? -amount : amount;
  return `${amount < 0n ? "−" : ""}¥${(magnitude / 100n).toLocaleString(
    "zh-CN"
  )}.${String(magnitude % 100n).padStart(2, "0")}`;
}

/** 只比较来自本次权威查询的余额和金额；无可核对余额时拒绝展开 PIN。 */
export function hgSimSufficient(card, amount) {
  return (
    typeof card?.balanceMinor === "string" &&
    typeof amount === "string" &&
    /^\d{1,19}$/.test(card.balanceMinor) &&
    /^[1-9]\d{0,18}$/.test(amount) &&
    BigInt(card.balanceMinor) >= BigInt(amount)
  );
}

/** 倒计时使用服务端时间和单调经过时间，归零仅触发权威查询。 */
export function hgSimSeconds(expires, serverNow, elapsed) {
  const remaining =
    Date.parse(expires) - Date.parse(serverNow) - Math.max(0, elapsed);
  return Number.isFinite(remaining)
    ? Math.max(0, Math.ceil(remaining / 1000))
    : 0;
}

/** 同一页面只用更高或同版本的快照；版本是无符号 64 位十进制字符串。 */
export function hgSimLatest(previous, next) {
  if (!next) return previous;
  if (
    !previous ||
    !/^\d{1,20}$/.test(previous.version) ||
    !/^\d{1,20}$/.test(next.version)
  )
    return next;
  return BigInt(next.version) < BigInt(previous.version) ? previous : next;
}

/** 仅持久化恢复所需的非敏感标识和保留时间，作用域已由调用方绑定到账号。 */
export function hgSimReadPending(scope) {
  try {
    const value = JSON.parse(sessionStorage.getItem(`mlc.sim.${scope}`));
    return hgSimID(value?.id) && Number.isFinite(value?.until) ? value : null;
  } catch {
    return null;
  }
}

export function hgSimSavePending(scope, id, until = 0) {
  try {
    const key = `mlc.sim.${scope}`;
    if (!id) sessionStorage.removeItem(key);
    else if (hgSimID(id) && Number.isFinite(until))
      sessionStorage.setItem(key, JSON.stringify({ id, until }));
  } catch {
    // 存储禁用时仍能在当前页面按原键查证。
  }
}

/** 从 ISO 时间识别无效值，格式化为用户本地时间。 */
export function hgSimTime(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toLocaleString("zh-CN") : "—";
}

/** 履约及售后每次按原版本单笔受理；传输未知时保留原键，只保存非认证参数，最多记 50 笔。 */
export function hgSimCommandKey(commands, path, body) {
  const key = JSON.stringify([path, body]);
  let requestId = commands.get(key);
  if (!requestId) {
    requestId = hgSecureRequestId();
    if (commands.size >= 50) commands.delete(commands.keys().next().value);
    commands.set(key, requestId);
  }
  return requestId;
}

/** 稳定状态名映射；未知值原样显示，不猜测业务结果。 */
export const hgSimLabels = Object.freeze({
  PENDING_PAYMENT: "待支付",
  READY: "待支付",
  PAID: "已支付",
  CLOSED: "已关闭",
  REFUNDED: "已退款",
  SHIPPING: "运输中",
  DELIVERED: "已签收",
  COMPLETED: "交易完成",
  WAIT_PACK: "待打包",
  PACKED: "已打包",
  PICKUP_REQUESTED: "预约处理中",
  WAIT_PICKUP: "待取件",
  PICKUP_FAILED: "预约失败",
  CREATED: "待揽收",
  CARRIER_ACCEPTED: "已揽收",
  IN_TRANSIT: "运输中",
  OUT_FOR_DELIVERY: "派送中",
  ELIGIBLE: "待结算",
  SETTLED: "已结算",
  NOT_ELIGIBLE: "未达结算条件",
  CANCELLED: "已撤销",
  REQUESTED: "待商家审核",
  WAIT_RETURN: "待退货验收",
  REFUND_PENDING: "退款处理中",
  MANUAL_REVIEW: "待人工核对",
  REJECTED: "已拒绝",
});

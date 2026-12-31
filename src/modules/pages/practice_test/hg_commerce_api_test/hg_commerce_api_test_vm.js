import { HGMANAGER_API } from "../../../api/hg_api_constants.jsx";
import HGCommerceVM from "../../mall/hg_commerce_vm.js";
import { hgSecureRequestId } from "../../mall/hg_mall_security.js";

// 报价和建单共用商品参数，金额单位为分。请求标识每次打开弹窗时生成，重试沿用原值。
const hgPurchaseFields = [
  "productId",
  "skuId",
  "quantity",
  "addressId",
  "membership",
  "applyMembership",
  "expectedCent",
  "requestId",
];
const hgStockFields = ["productId", "skuCode"]; // 库存按公开 SKU 编码定位，区别于下单的 SKU ID。

/** 表格、弹窗与实际调用共用接口定义。key 对应 API 常量，fields 限定可提交的参数。 */
export const HG_COMMERCE_APIS = [
  {
    key: "COMMERCE_ORDERS",
    method: "GET",
    name: "查询本人订单",
    purpose: "按游标读取本人最近的订单，每页最多 20 笔。游标留空查询首页。",
    fields: ["cursor"],
    call: ({ cursor }) => HGCommerceVM.orders(cursor),
  },
  {
    key: "COMMERCE_QUOTE",
    method: "POST",
    name: "获取服务端报价",
    purpose:
      "核对商品、规格和可售库存，计算应付金额。可试算会员优惠和 M 币抵扣，不预占库存。",
    fields: [...hgPurchaseFields, "previewCoins"],
    call: (body) => HGCommerceVM.quote(body),
  },
  {
    key: "COMMERCE_ORDER_CREATE",
    method: "POST",
    name: "建单并预占库存",
    purpose:
      "按服务端报价复核金额，创建待支付订单并预占库存。相同请求标识用于原样重试。",
    fields: hgPurchaseFields,
    call: (body) => HGCommerceVM.order(body),
  },
  {
    key: "COMMERCE_ORDER_PAY",
    method: "POST",
    name: "创建模拟支付尝试",
    purpose: "为本人待支付订单创建模拟支付记录，等待审核员确认收款。",
    fields: ["orderId"],
    call: ({ orderId }) => HGCommerceVM.pay(orderId),
  },
  {
    key: "COMMERCE_ORDER_CANCEL",
    method: "POST",
    name: "取消未付款订单",
    purpose: "关闭本人待支付订单并释放该订单预占的库存。",
    fields: ["orderId"],
    call: ({ orderId }) => HGCommerceVM.cancel(orderId),
  },
  {
    key: "COMMERCE_ORDER_REFUND",
    method: "POST",
    name: "未发货退款",
    purpose:
      "对本人已通过模拟渠道付款且尚未发货的订单办理退款，更新订单和库存。",
    fields: ["orderId"],
    call: ({ orderId }) => HGCommerceVM.refund(orderId),
  },
  {
    key: "COMMERCE_STOCK",
    method: "GET",
    name: "查询本店库存",
    purpose:
      "按商品 ID 和 SKU 编码读取本店可售、预占、已售件数及当前库存版本。",
    fields: hgStockFields,
    call: ({ productId, skuCode }) => HGCommerceVM.stock(productId, skuCode),
  },
  {
    key: "COMMERCE_STOCK_ADJUST",
    method: "POST",
    name: "提交库存盘点",
    purpose:
      "按查询到的版本增减本店可售库存，写入盘点依据和审计记录。版本冲突时需重新查询。",
    fields: [...hgStockFields, "expectedVersion", "delta", "reason"],
    call: (body) => HGCommerceVM.adjustStock(body),
  },
  {
    key: "COMMERCE_SIM_SETTLE",
    method: "POST",
    name: "模拟收款入账",
    purpose: "审核员按订单触发服务端模拟收款、验签和入账，更新支付及订单状态。",
    fields: ["orderId"],
    call: ({ orderId }) => HGCommerceVM.settle(orderId),
  },
  {
    key: "COMMERCE_SIM_RECONCILE",
    method: "GET",
    name: "单笔订单对账",
    purpose:
      "审核员只读核对订单、支付、库存预占和退款记录，检查账本是否存在差异。",
    fields: ["orderId"],
    call: ({ orderId }) => HGCommerceVM.reconcile(orderId),
  },
].map((api) => ({ ...api, path: HGMANAGER_API[api.key] }));

// 仅在弹窗中展示的参数说明，布尔值和整数在提交前按后端协议转换。
export const HG_FIELD_LABELS = {
  cursor: "分页游标（可空）",
  productId: "商品 ID",
  skuId: "SKU ID",
  skuCode: "SKU 编码",
  quantity: "购买数量（1–10）",
  addressId: "本人收货地址 ID（会员卡留空）",
  membership: "购买会员卡（true / false）",
  applyMembership: "使用会员优惠（true / false）",
  expectedCent: "预期金额（分）",
  requestId: "请求标识",
  previewCoins: "试算 M 币（0–100000）",
  orderId: "订单 ID",
  expectedVersion: "库存版本",
  delta: "增减件数（非零整数）",
  reason: "盘点依据",
};

/** 只取当前弹窗所需字段，已确认的报价和盘点版本仅在当前页面内复用。 */
export function hgDefaults(api, search, context) {
  const query = new URLSearchParams(search); // 旧入口可回填商品和规格，价格只来自报价或手填。
  const membership = query.get("productType") === "MEMBERSHIP_CARD"; // 会员卡固定一份。
  const values = {
    productId: query.get("productId"),
    skuId: query.get("skuId"),
    quantity: membership ? 1 : query.get("quantity") || 1,
    membership,
    applyMembership: false,
    previewCoins: 0,
    delta: 0,
    orderId: context.orderId,
    ...context.stock,
  };
  if (api.key === "COMMERCE_QUOTE") values.expectedCent = 1; // 报价协议占位值，不代表实际价格。
  if (api.key === "COMMERCE_ORDER_CREATE") Object.assign(values, context.quote);
  if (api.fields.includes("requestId")) values.requestId = hgSecureRequestId();
  return Object.fromEntries(
    api.fields.map((field) => [field, String(values[field] ?? "")])
  );
}

/** 只保存下一次调用需要的参数，避免将试算 M 币传入建单。 */
export function hgNextContext(context, api, params, result) {
  if (api.key === "COMMERCE_QUOTE") {
    const {
      productId,
      skuId,
      quantity,
      addressId,
      membership,
      applyMembership,
    } = params; // 报价对应的购买条件。
    return {
      ...context,
      quote: {
        productId,
        skuId,
        quantity,
        addressId,
        membership,
        applyMembership,
        expectedCent: result.totalCent,
      },
    };
  }
  if (api.key === "COMMERCE_ORDER_CREATE")
    return { ...context, orderId: result.orderId };
  if (api.key === "COMMERCE_ORDERS" && !context.orderId)
    return { ...context, orderId: result?.list?.[0]?.orderId };
  if (api.key === "COMMERCE_STOCK") {
    return {
      ...context,
      stock: { ...params, expectedVersion: result.version },
    };
  }
  if (api.key === "COMMERCE_STOCK_ADJUST") return { ...context, stock: null }; // 盘点后旧版本失效。
  return context;
}

/** 校验输入文本，避免空值被转换为零，或将布尔值作为字符串提交。 */
export function hgParams(api, draft) {
  const params = {}; // 仅包含本行接口的查询参数或 JSON 正文。
  for (const field of api.fields) {
    const value = draft[field].trim(); // 用户输入的文本，保留 ID 前导零。
    if (!value && field !== "cursor" && field !== "addressId")
      throw new Error(`请填写 ${field}`);
    if (["membership", "applyMembership"].includes(field)) {
      if (!["true", "false"].includes(value))
        throw new Error(`${field} 请填 true 或 false`);
      params[field] = value === "true";
    } else if (
      [
        "quantity",
        "expectedCent",
        "previewCoins",
        "expectedVersion",
        "delta",
      ].includes(field)
    ) {
      const number = Number(value); // 所有数字参数均为安全整数。
      if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(number))
        throw new Error(`${field} 请填写整数`);
      params[field] = number;
    } else params[field] = value;
  }
  if (
    params.membership &&
    (params.quantity !== 1 ||
      params.addressId ||
      params.applyMembership ||
      params.previewCoins)
  ) {
    throw new Error("会员卡限购一份，地址留空，关闭会员优惠及 M 币试算。");
  }
  if (params.membership === false && !params.addressId)
    throw new Error("请填写本人收货地址 ID。");
  if (params.quantity < 1 || params.quantity > 10)
    throw new Error("购买数量须为 1–10 件。");
  if (params.expectedCent < 1 || params.expectedCent > 10000000000)
    throw new Error("请填写有效的预期金额（分）。");
  if (params.previewCoins < 0 || params.previewCoins > 100000)
    throw new Error("M 币须为 0–100000 整币。");
  if (params.expectedVersion < 1) throw new Error("请先查询库存版本。");
  if (params.delta === 0 || Math.abs(params.delta) > 100000)
    throw new Error("盘点增减量须为 ±1–100000 件。");
  if (params.reason?.length > 256) throw new Error("盘点依据最多 256 字符。");
  return params;
}

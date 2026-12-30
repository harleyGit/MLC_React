import { transformSync } from "@swc/core";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import React from "react";
import * as hgSubNav from "../../../components/hg_navigation/hg_sub_nav.js";
import { HG_PERMISSIONS } from "../../iam/hg_permission_codes.js";
import { HGFormatCoin } from "./hg_mall_amount.js";
import * as hgPendingOrdersVM from "./hg_mall_pending_orders/hg_mall_pending_orders_vm.js";
import * as hgMerchantOrdersVM from "./hg_merchant_orders/hg_merchant_orders_vm.js";
import { HG_COLLECTION_LAYOUT } from "../../../components/hg_collection_view/hg_collection_view_contract.js";
import {
  HG_MALL_ORDER_PAGE_SIZE,
  hgOrderCursorAt,
  hgOrderPushCursor,
  hgOrderTotalCount,
} from "./hg_mall_order_pagination.js";

/** 执行实际 JSX 页面；网络、路由与样式只用可控替身，不访问本地服务。 */
function hgPage(hgPath, hgVM, hgProps = {}) {
  const hgModule = { exports: {} }; // 接收编译后的页面模块，避免运行浏览器请求链。
  const hgCode = transformSync(
    readFileSync(new URL(hgPath, import.meta.url), "utf8"),
    {
      filename: hgPath,
      jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
      module: { type: "commonjs" },
    }
  ).code; // 只将当前真实组件转换成 Node 可执行的 CommonJS，不改写业务实现。
  runInNewContext(hgCode, {
    module: hgModule,
    exports: hgModule.exports,
    require: (hgDependency) => {
      if (hgDependency === "react") return React;
      if (hgDependency === "react-router-dom") return { Link: "a" };
      if (hgDependency.includes("hg_sub_nav")) return hgSubNav;
      if (hgDependency.endsWith("hg_permission_codes.js"))
        return { HG_PERMISSIONS };
      if (hgDependency.endsWith("hg_permission.jsx"))
        return { HGPermissionGate: "HGPermissionGate" };
      if (hgDependency.endsWith("hg_sim_entry.jsx"))
        return { default: "HGSimEntry", __esModule: true };
      if (
        hgDependency.includes("hg_router_path") ||
        hgDependency.includes("hg_route_path")
      )
        return {
          ROUTE_PATH: {
            WALLET: "/account/wallet",
            MALL_ORDER_DETAIL: "/mall/orders/:orderId",
            EDIT_USER_INFO: "/account/setting",
            USER_CENTER: "/account/center",
          },
        };
      if (hgDependency.endsWith("hg_merchant_orders_vm.js")) return hgMerchantOrdersVM;
      if (hgDependency.endsWith("hg_collection_view_contract.js")) return { HG_COLLECTION_LAYOUT };
      if (hgDependency.endsWith("hg_collection_view.jsx"))
        return { default: "HGCollectionView", __esModule: true };
      if (hgDependency.endsWith("hg_mall_order_page.jsx"))
        return { default: "HGMallOrderPage", __esModule: true };
      if (hgDependency.endsWith("hg_mall_pending_orders_vm.js"))
        return hgPendingOrdersVM;
      if (hgDependency.endsWith("hg_mall_vm.js"))
        return { default: hgVM, __esModule: true };
      if (hgDependency.endsWith("hg_mall_amount.js")) return { HGFormatCoin };
      if (hgDependency.endsWith("hg_mall_security.js"))
        return { hgSecureRequestId: () => "test-request-id" };
      if (hgDependency.endsWith("hg_mall_order_pagination.js"))
        return {
          HG_MALL_ORDER_PAGE_SIZE,
          hgOrderCursorAt,
          hgOrderPushCursor,
          hgOrderTotalCount,
        };
      if (hgDependency.includes("hg_side_menu_page"))
        return { default: "HGSideMenuPage", __esModule: true };
      if (hgDependency.includes("hg_side_menu_vm"))
        return { default: { findPathToKey: () => [] }, __esModule: true };
      if (hgDependency.includes("hg_mall_pending_orders_page"))
        return { default: "HGMallPendingOrdersPage", __esModule: true };
      if (hgDependency.includes("hg_mall_paid_orders_page"))
        return { default: "HGMallPaidOrdersPage", __esModule: true };
      if (hgDependency.includes("hg_mall_catalog"))
        return { default: "HGMallCatalog", __esModule: true };
      if (hgDependency.includes("hg_merchant_apply_page"))
        return { default: "HGMerchantApplyPage", __esModule: true };
      if (hgDependency.includes("hg_user_center_vm"))
        return {
          default: { getDefaultSelectedKey: () => "unpaid" },
          USER_CENTER_MENU_ITEMS: [
            {
              key: "orders",
              label: "我的订单",
              children: [
                { key: "unpaid", label: "待付款" },
                { key: "review", label: "评价" },
              ],
            },
            { key: "merchant", label: "商家入驻申请" },
          ],
          USER_CENTER_MENU_KEYS: {
            UNPAID: "unpaid",
            REVIEW: "review",
            MERCHANT: "merchant",
          },
          __esModule: true,
        };
      return { default: {}, __esModule: true };
    },
  });
  const hgInstance = new hgModule.exports.default(hgProps); // 真实类组件实例，手动控制生命周期。
  hgInstance.setState = (hgUpdate) => {
    hgInstance.state = {
      ...hgInstance.state,
      ...(typeof hgUpdate === "function"
        ? hgUpdate(hgInstance.state)
        : hgUpdate),
    };
  };
  return hgInstance;
}

function hgText(hgNode) {
  if (Array.isArray(hgNode)) return hgNode.map(hgText).join("");
  if (React.isValidElement(hgNode)) return hgText(hgNode.props.children);
  return hgNode == null || typeof hgNode === "boolean" ? "" : String(hgNode);
}

/** 遍历真实 React 元素树，检查列表链接在买家与商家视图的目标路由。 */
function hgLinks(hgNode) {
  if (Array.isArray(hgNode)) return hgNode.flatMap(hgLinks);
  if (!React.isValidElement(hgNode)) return [];
  return [
    ...(hgNode.type === "a" ? [hgNode.props.to] : []),
    ...hgLinks(hgNode.props.children),
  ];
}

/** 遍历元素树收集组件类型，用于断言页面装配了哪些区块。 */
function hgTypes(hgNode) {
  if (Array.isArray(hgNode)) return hgNode.flatMap(hgTypes);
  if (!React.isValidElement(hgNode)) return [];
  return [hgNode.type, ...hgTypes(hgNode.props.children)];
}

/** 在元素树中查找第一个指定类型的元素。 */
function hgFind(hgNode, hgType) {
  if (Array.isArray(hgNode)) {
    for (const hgChild of hgNode) {
      const hgFound = hgFind(hgChild, hgType);
      if (hgFound) return hgFound;
    }
    return null;
  }
  if (!React.isValidElement(hgNode)) return null;
  if (hgNode.type === hgType) return hgNode;
  return hgFind(hgNode.props.children, hgType);
}

/** 等待 SWC 转换后包含 await/finally 的页面查询完成。 */
async function hgFlush() {
  for (let hgIndex = 0; hgIndex < 8; hgIndex++) await Promise.resolve();
}

/** 订单金额和收件信息只用于测试替身，绝不连接真实资产服务。 */
const hgPending = {
  orderId: "MORD_1",
  title: "测试商品",
  skuTitle: "规格",
  quantity: 2,
  unitAmount: 50,
  amount: 100,
  tradeStatus: 1,
  shippingStatus: 0,
  receiverName: "测试收件人",
  receiverPhone: "13800000000",
  receiverAddress: "测试地址",
  expiresAt: "2026-10-24T12:00:00Z",
};

test("本店订单在当前列表展开详情，翻页使用原始游标并收起旧详情", async () => {
  const hgCalls = []; // 记录前翻和回翻实际提交的游标。
  const hgInstance = hgPage(
    "hg_merchant_orders/hg_merchant_orders_page.jsx",
    {
      merchantOrders: async (hgCursor) => {
        hgCalls.push(hgCursor);
        return {
          list: [{ ...hgPending, orderId: hgCursor ? "MORD_2" : "MORD_3", tradeStatus: 2 }],
          hasMore: !hgCursor,
          nextCursor: hgCursor ? "" : "cursor-2",
        };
      },
    },
    { hgMerchant: { status: 1 } }
  );
  hgInstance.componentDidMount();
  await hgFlush();
  const hgList = () => hgFind(hgInstance.render(), "HGCollectionView").props; // 最新列表受控参数。
  const hgCard = () => hgList().renderCell(hgList().items[0]); // 当前页首张真实卡片。
  assert.equal(hgList().pagination.mode, "cursor");
  assert.equal(hgList().pagination.hideOnSinglePage, false);
  assert.equal(hgList().pagination.hasNextPage, true);
  assert.deepEqual(hgLinks(hgCard()), []);
  hgFind(hgCard(), "button").props.onClick();
  const hgDetail = hgFind(hgCard(), "HGMallOrderPage"); // 内嵌详情只接收订单号，不传列表快照。
  assert.equal(hgDetail.props.hgMerchantOrderId, "MORD_3");
  const hgEmbedded = hgPage("hg_mall_order_page.jsx", {
    merchantOrderDetail: async (hgOrderId) => ({ ...hgPending, orderId: hgOrderId, tradeStatus: 2 }),
  }, hgDetail.props);
  hgEmbedded.componentDidMount();
  await hgFlush();
  assert.match(hgText(hgEmbedded.render()), /MORD_3/);
  assert.deepEqual(hgLinks(hgEmbedded.render()), []);
  hgEmbedded.componentWillUnmount();
  await hgList().onChange({ current: 2 });
  assert.equal(hgList().pagination.hasPreviousPage, true);
  assert.equal(hgList().pagination.hasNextPage, false);
  assert.equal(hgFind(hgCard(), "HGMallOrderPage"), null);
  await hgList().onChange({ current: 1 });
  assert.deepEqual(hgCalls, ["", "cursor-2", ""]);
  hgInstance.componentWillUnmount();
});

test("待付款与评价两页操作列打开本人详情", () => {
  const hgPaidPage = hgPage("hg_mall_paid_orders_page.jsx", {}, {});
  hgPaidPage.state.hgOrders = [
    { ...hgPending, orderId: "MORD_2", tradeStatus: 2 },
  ];
  const hgPendingPage = hgPage("hg_mall_pending_orders/hg_mall_pending_orders_page.jsx", {}, {});
  hgPendingPage.state.hgOrders = [hgPending];
  // 卡片由业务页面渲染；详情路径仍只携带订单号。
  assert.deepEqual(
    [
      ...hgLinks(hgPaidPage.renderOrderCard(hgPaidPage.state.hgOrders[0])),
      ...hgLinks(
        hgPendingPage.renderOrderCard(hgPendingPage.state.hgOrders[0])
      ),
    ].sort(),
    ["/mall/orders/MORD_1", "/mall/orders/MORD_2"]
  );
});

test("已支付商品触底追加原始游标；刷新重新从第一页读取并清理旧订单", async () => {
  const hgCalls = []; // 记录服务端收到的原始游标，确认未被本地改写成数字页码。
  const hgInstance = hgPage("hg_mall_paid_orders_page.jsx", {
    orders: async (hgCursor) => {
      hgCalls.push(hgCursor);
      return hgCursor === "CURSOR_2"
        ? {
            list: [{ ...hgPending, orderId: "MORD_9" }],
            hasMore: false,
            nextCursor: "",
          }
        : { list: [hgPending], hasMore: true, nextCursor: "CURSOR_2" };
    },
  });
  hgInstance.componentDidMount();
  await hgFlush();
  assert.equal(hgInstance.state.hgOrders.length, 1);
  assert.equal(hgInstance.state.hgNextCursor, "CURSOR_2");

  hgInstance.hgLoadMore();
  hgInstance.hgLoadMore(); // 同步门闩防止重复请求同一游标。
  await hgFlush();
  assert.deepEqual(hgCalls, ["", "CURSOR_2"]);
  assert.deepEqual(
    [...hgInstance.state.hgOrders].map((hgOrder) => hgOrder.orderId),
    ["MORD_1", "MORD_9"]
  );
  assert.equal(hgInstance.state.hgHasMore, false);

  hgInstance.hgRefreshOrders();
  await hgFlush();
  assert.deepEqual(hgCalls, ["", "CURSOR_2", ""]);
  assert.deepEqual(
    [...hgInstance.state.hgOrders].map((hgOrder) => hgOrder.orderId),
    ["MORD_1"]
  );
  assert.equal(hgInstance.state.hgResetKey, 2);
  hgInstance.componentWillUnmount();
});

test("待付款追加空页时保留已有卡片并停止加载", async () => {
  const hgCalls = []; // 游标所指订单已支付或超时后，避免继续请求同一空页。
  const hgInstance = hgPage("hg_mall_pending_orders/hg_mall_pending_orders_page.jsx", {
    pendingOrders: async (hgCursor) => {
      hgCalls.push(hgCursor);
      return hgCursor
        ? { list: [], hasMore: false, nextCursor: "" }
        : { list: [hgPending], hasMore: true, nextCursor: "PENDING_2" };
    },
  });
  hgInstance.componentDidMount();
  await hgFlush();
  hgInstance.hgLoadMore();
  await hgFlush();
  assert.deepEqual(hgCalls, ["", "PENDING_2"]);
  assert.equal(hgInstance.state.hgOrders.length, 1);
  assert.equal(hgInstance.state.hgHasMore, false);
  hgInstance.componentWillUnmount();
});

test("订单追加失败可重试；写操作遇到在途读取时强制刷新并丢弃旧响应", async () => {
  let hgReject; // 过期请求延迟返回，不借助真实网络或定时器。
  const hgCalls = []; // 只检查服务端原始游标，不记录敏感订单字段。
  const hgInstance = hgPage("hg_mall_pending_orders/hg_mall_pending_orders_page.jsx", {
    pendingOrders: (hgCursor) => {
      hgCalls.push(hgCursor);
      if (hgCalls.length === 2)
        return Promise.reject(new Error("网络暂不可用"));
      if (hgCalls.length === 4)
        return new Promise((resolve) => {
          hgReject = resolve;
        });
      return Promise.resolve({
        list: [hgPending],
        hasMore: true,
        nextCursor: hgCalls.length === 3 ? "PENDING_3" : "PENDING_2",
      });
    },
    pay: async () => {},
  });
  hgInstance.componentDidMount();
  await hgFlush();
  hgInstance.hgLoadMore();
  await hgFlush();
  assert.match(hgInstance.state.hgError, /网络暂不可用/);
  hgInstance.hgLoadMore();
  await hgFlush();
  assert.equal(hgInstance.state.hgError, "");
  hgInstance.hgLoadMore();
  await hgFlush();
  await hgInstance.hgPay("MORD_1");
  hgReject({
    list: [{ ...hgPending, orderId: "STALE" }],
    hasMore: false,
    nextCursor: "",
  });
  await hgFlush();
  assert.deepEqual(hgCalls, ["", "PENDING_2", "PENDING_2", "PENDING_3", ""]);
  assert.deepEqual(
    [...hgInstance.state.hgOrders].map((hgOrder) => hgOrder.orderId),
    ["MORD_1"]
  );
  hgInstance.componentWillUnmount();
});

test("严格模式卸载重挂后重新读取首屏，卸载前的慢响应不能覆盖新订单", async () => {
  let hgResolveOld; // 仅暂存测试替身的旧查询回调，避免依赖真实网络。
  let hgCalls = 0; // 首屏请求次数，初始为零。
  const hgInstance = hgPage("hg_mall_paid_orders_page.jsx", {
    orders: () => {
      hgCalls += 1;
      if (hgCalls === 1)
        return new Promise((resolve) => {
          hgResolveOld = resolve;
        });
      return Promise.resolve({
        list: [{ ...hgPending, orderId: "NEW" }],
        hasMore: false,
        nextCursor: "",
      });
    },
  });
  hgInstance.componentDidMount();
  hgInstance.componentWillUnmount();
  hgInstance.componentDidMount();
  await hgFlush();
  hgResolveOld({ list: [hgPending], hasMore: false, nextCursor: "" });
  await hgFlush();
  assert.equal(hgCalls, 2);
  assert.equal(hgInstance.state.hgOrders[0].orderId, "NEW");
  hgInstance.componentWillUnmount();
});

test("已支付订单可选每页 10/20/50 条，跨服务端游标补页且上一页只读已缓存数据", async () => {
  const hgOrders = Array.from({ length: 73 }, (_, index) => ({
    ...hgPending,
    orderId: `MORD_${index}`,
  }));
  const hgCalls = []; // 记录原始游标，验证每页条数没有发给固定 20 条的服务端接口。
  const hgInstance = hgPage("hg_mall_paid_orders_page.jsx", {
    orders: async (cursor) => {
      hgCalls.push(cursor);
      const start = Number(cursor || 0);
      const next = start + 20;
      return {
        list: hgOrders.slice(start, next),
        hasMore: next < hgOrders.length,
        nextCursor: next < hgOrders.length ? String(next) : "",
      };
    },
  });
  hgInstance.componentDidMount();
  await hgFlush();
  assert.equal(hgInstance.state.hgPageSize, 20);
  await hgInstance.hgPageChange({ current: 1, pageSize: 50 });
  assert.deepEqual(hgCalls, ["", "20", "40"]);
  assert.equal(hgInstance.hgVisibleOrders().length, 50);
  assert.equal(hgInstance.state.hgPage, 1);
  await hgInstance.hgPageChange({ current: 2, pageSize: 50 });
  assert.deepEqual(hgCalls, ["", "20", "40", "60"]);
  assert.equal(hgInstance.hgVisibleOrders().length, 23);
  assert.equal(hgInstance.state.hgPage, 2);
  await hgInstance.hgPageChange({ current: 1, pageSize: 50 });
  assert.equal(hgCalls.length, 4);
  assert.equal(hgInstance.hgVisibleOrders().length, 50);
  await hgInstance.hgPageChange({ current: 1, pageSize: 10 });
  assert.equal(hgInstance.hgVisibleOrders().length, 10);
  await hgInstance.hgPageChange({ current: 8, pageSize: 10 });
  assert.equal(hgInstance.hgVisibleOrders().length, 3);
  await hgInstance.hgPageChange({ current: 9, pageSize: 10 });
  assert.equal(hgInstance.state.hgPage, 8); // 不允许跳到不存在的第九页。
  hgInstance.hgRefreshOrders();
  await hgFlush();
  assert.equal(hgInstance.state.hgPage, 1);
  assert.equal(hgInstance.state.hgPageSize, 10); // 刷新保留用户选择的每页条数。
  hgInstance.componentWillUnmount();
});

test("待付款选择每页 100 条时请求失败可按目标页重试，不误把部分订单当作整页", async () => {
  let hgFail = true; // 第二个服务端游标首次失败，重试时返回同一授权页。
  const hgOrders = Array.from({ length: 45 }, (_, index) => ({
    ...hgPending,
    orderId: `P_${index}`,
  }));
  const hgCalls = []; // 仅记录游标，不记录收件信息。
  const hgInstance = hgPage("hg_mall_pending_orders/hg_mall_pending_orders_page.jsx", {
    pendingOrders: async (cursor) => {
      hgCalls.push(cursor);
      if (cursor === "20" && hgFail) {
        hgFail = false;
        throw new Error("网络断开");
      }
      const start = Number(cursor || 0);
      const next = start + 20;
      return {
        list: hgOrders.slice(start, next),
        hasMore: next < hgOrders.length,
        nextCursor: next < hgOrders.length ? String(next) : "",
      };
    },
  });
  hgInstance.componentDidMount();
  await hgFlush();
  await hgInstance.hgPageChange({ current: 1, pageSize: 100 });
  assert.match(hgInstance.state.hgError, /网络断开/);
  assert.equal(hgInstance.state.hgPageSize, 20);
  assert.equal(hgInstance.state.hgOrders.length, 20);
  assert.deepEqual(
    { ...hgInstance.hgPageTarget },
    { current: 1, pageSize: 100 }
  );
  await hgInstance.renderError().props.children[2].props.onClick();
  assert.deepEqual(hgCalls, ["", "20", "20", "40"]);
  assert.equal(hgInstance.state.hgPageSize, 100);
  assert.equal(hgInstance.hgVisibleOrders().length, 45);
  hgInstance.componentWillUnmount();
});

test("个人中心增加商家入驻申请菜单并展示商家工作台", () => {
  const hgInstance = hgPage(
    "../user/user_center/hg_user_center_page.jsx",
    {},
    {}
  );
  //  Router 注入新的 location，不能再通过组件本地状态伪造导航。
  hgInstance.props = {
    location: { search: "" },
    navigate: (href) => {
      hgInstance.props = {
        ...hgInstance.props,
        location: new URL(href, "https://hg.invalid"),
      };
    },
  };
  const hgTree = hgInstance.render();
  const hgTypesList = hgTypes(hgTree);
  assert.ok(hgTypesList.includes("HGSideMenuPage"));
  assert.ok(hgTypesList.includes("HGMallPendingOrdersPage")); // 默认选中「待付款」。
  const hgMenu = hgFind(hgTree, "HGSideMenuPage");
  assert.equal(hgMenu.props.selectedKey, "unpaid");
  const hgOrdersMenu = hgMenu.props.menuItems[0];
  assert.equal(hgOrdersMenu.label, "我的订单");
  assert.deepEqual(
    [...hgOrdersMenu.children].map((hgItem) => `${hgItem.key}:${hgItem.label}`),
    ["unpaid:待付款", "review:评价"]
  );
  assert.equal(hgMenu.props.menuItems[1].label, "商家入驻申请");

  // 切到「评价」后内容区换成已支付商品页。
  hgInstance.handleMenuSelect("review");
  assert.ok(hgTypes(hgInstance.render()).includes("HGMallPaidOrdersPage"));

  // 商家入驻申请菜单直接渲染独立申请页，固定为仅申请卡片模式，不经过商城聚合页。
  hgInstance.handleMenuSelect("merchant");
  const hgMerchant = hgFind(hgInstance.render(), "HGMerchantApplyPage");
  assert.equal(hgMerchant.props.hgApplyOnly, true);
});

test("本人详情从待支付快照打开，点击继续支付后重读服务端已支付状态", async () => {
  let hgPaid = false; // 支付结果由替身服务端控制，初始未付款。
  let hgPayCalls = 0; // 检查点击造成的支付请求数，初始零次。
  const hgInstance = hgPage(
    "hg_mall_order_page.jsx",
    {
      orderDetail: async (hgId) => {
        assert.equal(hgId, "MORD_1");
        return { ...hgPending, tradeStatus: hgPaid ? 2 : 1 };
      },
      pay: async (hgId) => {
        assert.equal(hgId, "MORD_1");
        hgPayCalls += 1;
        hgPaid = true;
      },
    },
    { params: { orderId: "MORD_1" }, location: { search: "" } }
  );
  hgInstance.componentDidMount();
  await hgFlush();
  assert.match(hgText(hgInstance.renderOrder()), /收货地址：测试地址/);
  assert.match(hgText(hgInstance.renderOrder()), /继续支付 M币/);
  await hgInstance.hgPay();
  assert.equal(hgPayCalls, 1);
  assert.equal(hgInstance.state.hgOrder.tradeStatus, 2);
  assert.doesNotMatch(hgText(hgInstance.renderOrder()), /继续支付 M币/);
  assert.equal(
    hgInstance.render().props.children.props.children[0].props.to,
    "/account/center"
  );
  hgInstance.componentWillUnmount();
});

test("商家详情只访问本店已付款接口，未付款详情不得提供支付入口", async () => {
  const hgInstance = hgPage(
    "hg_mall_order_page.jsx",
    {
      orderDetail: () => assert.fail("商家不应调用买家待支付详情"),
      merchantOrderDetail: async () => ({
        ...hgPending,
        tradeStatus: 3,
        shippingStatus: 1,
        carrier: "测试承运商",
        trackingNumber: "TEST.1",
      }),
      pay: () => assert.fail("商家不能支付买家订单"),
    },
    { params: { orderId: "MORD_1" }, location: { search: "?merchant=1" } }
  );
  hgInstance.componentDidMount();
  await hgFlush();
  assert.match(hgText(hgInstance.renderOrder()), /TEST.1/);
  assert.doesNotMatch(hgText(hgInstance.renderOrder()), /继续支付/);
  assert.deepEqual(hgLinks(hgInstance.render()), []);
  hgInstance.componentWillUnmount();
});

test("支付响应丢失时以本人详情复核结果，避免把已扣币误报为失败", async () => {
  let hgPaid = false; // 服务端已经提交但支付响应丢失时，点查仍可确认真实状态。
  const hgInstance = hgPage(
    "hg_mall_order_page.jsx",
    {
      orderDetail: async () => ({ ...hgPending, tradeStatus: hgPaid ? 2 : 1 }),
      pay: async () => {
        hgPaid = true;
        throw new Error("网络断开");
      },
    },
    { params: { orderId: "MORD_1" }, location: { search: "" } }
  );
  hgInstance.componentDidMount();
  await hgFlush();
  await hgInstance.hgPay();
  assert.equal(hgInstance.state.hgError, "");
  assert.equal(hgInstance.state.hgOrder.tradeStatus, 2);
  assert.match(hgInstance.state.hgNotice, /核对消费记录/);
  hgInstance.componentWillUnmount();
});

test("消费记录按游标读取所有已付款商品，显示退款但不查询充值或待支付列表", async () => {
  const hgCalls = []; // 查询参数记录，用来验证服务端原始游标没有被转成 JS 数字。
  const hgInstance = hgPage("../user/wallet/hg_wallet_spending_page.jsx", {
    orders: async (hgCursor) => {
      hgCalls.push(hgCursor);
      return hgCursor
        ? {
            list: [
              {
                ...hgPending,
                orderId: "MORD_2",
                shippingStatus: 3,
                tradeStatus: 7,
              },
            ],
            hasMore: false,
            nextCursor: "",
          }
        : {
            list: [{ ...hgPending, tradeStatus: 2 }],
            hasMore: true,
            nextCursor: "900719925474099312345",
          };
    },
    pendingOrders: () => assert.fail("待支付预留不能计入消费记录"),
  });
  hgInstance.componentDidMount();
  await hgFlush();
  assert.match(hgText(hgInstance.renderOrders()), /支出 100 M币/);
  hgInstance.hgNextPage();
  await hgFlush();
  assert.deepEqual(hgCalls, ["", "900719925474099312345"]);
  assert.match(hgText(hgInstance.renderOrders()), /已全额退款/);
  hgInstance.hgPreviousPage();
  await hgFlush();
  assert.deepEqual(hgCalls, ["", "900719925474099312345", ""]);
  hgInstance.componentWillUnmount();
});

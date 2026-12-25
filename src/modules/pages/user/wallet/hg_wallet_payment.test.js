import { transformSync } from "@swc/core";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import React from "react";
import HGWalletVM, * as HGWalletExports from "./hg_wallet_vm.js";

const hgPending = {
  orderId: "order-1",
  status: "pending",
  paymentAvailable: true,
  paymentMode: "platform_debug",
  availableMethods: ["platform_debug"],
  serverTime: "2026-01-01T00:00:00Z",
  expiresAt: "2026-01-01T00:10:00Z",
};
const hgPaid = {
  ...hgPending,
  status: "paid",
  paymentAvailable: false,
  availableMethods: [],
  serverTime: "2026-01-02T00:00:00Z",
  paidAt: "2026-01-01T00:01:00Z",
  balanceAfter: "90071992547409931234",
};

async function hgFlushBalance() {
  await Promise.resolve();
  await Promise.resolve();
}

/** 执行真实 JSX 类组件，只替换浏览器依赖、网络和时钟；不复制业务实现。 */
function hgLoadPage(hgName, hgVM, hgProps = {}) {
  hgVM = {
    getRechargeRecords: async () => ({
      list: [],
      nextCursor: "",
      hasMore: false,
    }),
    errorMessage: HGWalletVM.errorMessage,
    ...hgVM,
  };
  const hgTimers = new Map();
  const hgEvents = new Map();
  const hgMessages = [];
  const hgNavigationCalls = [];
  let hgID = 0;
  const hgModule = { exports: {} };
  const hgCode = transformSync(
    readFileSync(new URL(hgName, import.meta.url), "utf8"),
    {
      filename: hgName,
      jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
      module: { type: "commonjs" },
    }
  ).code;
  runInNewContext(hgCode, {
    module: hgModule,
    exports: hgModule.exports,
    URLSearchParams,
    Date,
    setTimeout: (hgFn) => {
      hgTimers.set(++hgID, hgFn);
      return hgID;
    },
    clearTimeout: (hgTimer) => hgTimers.delete(hgTimer),
    setInterval: () => ++hgID,
    clearInterval: () => {},
    window: {
      addEventListener: (hgType, hgFn) => hgEvents.set(hgType, hgFn),
      removeEventListener: (hgType) => hgEvents.delete(hgType),
    },
    require: (hgPath) => {
      if (hgPath.startsWith(".")) {
        const hgURL = new URL(hgPath, new URL(hgName, import.meta.url));
        assert.ok(
          existsSync(hgURL) || existsSync(new URL(`${hgURL}.jsx`)),
          `依赖不存在：${hgPath}`
        );
      }
      if (hgPath === "react") return React;
      if (hgPath.endsWith("hg_wallet_vm.js"))
        return { ...HGWalletExports, default: hgVM, __esModule: true };
      if (hgPath === "react-router-dom") return { Link: "a" };
      if (hgPath.includes("hg_router_path"))
        return {
          ROUTE_PATH: {
            WALLET: "/account/wallet",
            WALLET_RECHARGE: "/account/wallet/recharge",
            WALLET_RECORDS: "/account/wallet/records",
            WALLET_SPENDING: "/account/wallet/spending",
          },
        };
      if (hgPath.endsWith("hg_wallet_records_page.jsx"))
        return "hg-wallet-records";
      if (hgPath.includes("hg_page_registry"))
        return {
          PAGE: { WALLET: "WALLET", WALLET_RECHARGE: "WALLET_RECHARGE" },
        };
      if (hgPath.includes("hg_message_page"))
        return {
          hgMessage: { success: (hgMessage) => hgMessages.push(hgMessage) },
        };
      if (hgPath.includes("hg_user_profile_storage"))
        return { getUserProfile: () => ({}) };
      return {};
    },
  });
  const hgPage = new hgModule.exports.default({
    ...hgModule.exports.default.defaultProps,
    location: { search: "?orderId=order-1" },
    pageNavigation: {
      params: { orderId: "order-1" },
      success: (hgResult) => {
        hgNavigationCalls.push(["success", hgResult]);
        return true;
      },
      cancel: () => {
        hgNavigationCalls.push(["cancel"]);
        return true;
      },
      error: (hgError) => {
        hgNavigationCalls.push(["error", hgError]);
        return true;
      },
    },
    pageNavigator: {
      open: (hgOptions) => hgNavigationCalls.push(["open", hgOptions]),
    },
    ...hgProps,
  });
  hgPage.setState = (hgState) => {
    hgPage.state = {
      ...hgPage.state,
      ...(typeof hgState === "function"
        ? hgState(hgPage.state, hgPage.props)
        : hgState),
    };
  };
  hgPage.hgGeneration = {};
  hgPage.hgMounted = true;
  hgPage.state.hgOrder = hgPending;
  hgPage.state.hgNow = Date.parse(hgPending.serverTime);
  return { hgPage, hgTimers, hgEvents, hgMessages, hgNavigationCalls };
}

/** 展开 React 元素树，断言真实 render 输出而非源码字符串。 */
function hgText(hgNode) {
  if (Array.isArray(hgNode)) return hgNode.map(hgText).join("");
  if (React.isValidElement(hgNode)) return hgText(hgNode.props.children);
  return hgNode == null || typeof hgNode === "boolean" ? "" : String(hgNode);
}

/** 从真实页头取得返回 Link，验证绑定及浏览器默认行为。 */
function hgWalletBackLink(hgPage) {
  return hgPage.render().props.children[0].props.children[0];
}

/** 普通左键，允许用修饰键或 target 覆盖浏览器事件。 */
function hgClick(hgOverrides = {}) {
  return {
    button: 0,
    currentTarget: { target: "" },
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...hgOverrides,
  };
}

test("wallet recharge callback only notifies globally after source unmount", async () => {
  let hgBalanceCalls = 0;
  const { hgPage, hgNavigationCalls, hgMessages } = hgLoadPage(
    "hg_wallet_page.jsx",
    {
      getBalance: async () => {
        hgBalanceCalls++;
        return { balance: "42" };
      },
    }
  );
  hgPage.componentDidMount();
  await hgFlushBalance();
  hgPage.handleRecharge();
  const hgOptions = hgNavigationCalls[0][1];
  assert.equal(hgOptions.page, "WALLET_RECHARGE");
  assert.equal(hgOptions.params.source, "wallet");
  hgPage.componentWillUnmount();
  hgPage.setState = () => assert.fail("卸载后不应更新钱包实例");
  hgOptions.onSuccess({ orderId: "order-1", status: "paid" });
  hgOptions.onCancel?.();
  hgOptions.onError?.(new Error("navigation"));
  await hgFlushBalance();
  assert.equal(hgBalanceCalls, 1);
  assert.equal(hgMessages.length, 1);
  assert.match(hgMessages[0], /充值成功/);
});

test("paid stays visible until header return completes the session", async () => {
  const { hgPage, hgNavigationCalls } = hgLoadPage(
    "hg_wallet_recharge_page.jsx",
    {
      payOrderIfAvailable: async () => hgPaid,
      refreshBalanceAfterConfirmedPayment: async () => ({ balance: "42" }),
    }
  );
  await hgPage.hgPay();
  await hgFlushBalance();
  assert.equal(hgNavigationCalls.length, 0);
  assert.match(hgText(hgPage.renderPaymentModal()), /充值成功/);
  const hgLink = hgWalletBackLink(hgPage);
  assert.equal(hgLink.props.to, "/account/wallet");
  const hgEvent = hgClick();
  await hgLink.props.onClick(hgEvent);
  assert.equal(hgEvent.defaultPrevented, true);
  assert.equal(hgNavigationCalls.length, 1);
  assert.equal(hgNavigationCalls[0][0], "success");
  assert.deepEqual(
    { ...hgNavigationCalls[0][1] },
    { orderId: "order-1", status: "paid" }
  );
});

test("unpaid return cancels even when local notice claims success", async () => {
  for (const hgOrder of [
    null,
    hgPending,
    { ...hgPending, status: "expired" },
  ]) {
    const { hgPage, hgNavigationCalls } = hgLoadPage(
      "hg_wallet_recharge_page.jsx",
      {}
    );
    hgPage.state.hgOrder = hgOrder;
    hgPage.state.hgNotice = "充值成功";
    await hgWalletBackLink(hgPage).props.onClick(hgClick());
    assert.deepEqual(hgNavigationCalls, [["cancel"]]);
  }
});

test("direct entry falls back to replace wallet when success or cancel returns false", async () => {
  for (const hgOrder of [hgPending, hgPaid]) {
    const { hgPage, hgNavigationCalls } = hgLoadPage(
      "hg_wallet_recharge_page.jsx",
      {}
    );
    hgPage.state.hgOrder = hgOrder;
    const hgMethod = hgOrder.status === "paid" ? "success" : "cancel";
    let hgFinishes = 0;
    hgPage.props.pageNavigation[hgMethod] = () => {
      hgFinishes++;
      return false;
    };
    await hgWalletBackLink(hgPage).props.onClick(hgClick());
    assert.equal(hgFinishes, 1);
    assert.equal(hgNavigationCalls.length, 1);
    assert.equal(hgNavigationCalls[0][0], "open");
    assert.deepEqual(
      { ...hgNavigationCalls[0][1] },
      { page: "WALLET", replace: true }
    );
  }
});

test("header Link preserves modifiers, non-left buttons, targets and prevented clicks", async () => {
  const { hgPage, hgNavigationCalls } = hgLoadPage(
    "hg_wallet_recharge_page.jsx",
    {}
  );
  const hgLink = hgWalletBackLink(hgPage);
  for (const hgOverrides of [
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
    { button: 2 },
    { currentTarget: { target: "_blank" } },
    { defaultPrevented: true },
  ]) {
    const hgEvent = hgClick(hgOverrides);
    hgEvent.preventDefault = () => assert.fail("应保留普通链接行为");
    await hgLink.props.onClick(hgEvent);
  }
  assert.equal(hgNavigationCalls.length, 0);
});

test("async false fallback waits for completion and ignores repeated clicks", async () => {
  for (const hgOrder of [hgPending, hgPaid]) {
    let hgResolve;
    let hgFinishes = 0;
    const { hgPage, hgNavigationCalls } = hgLoadPage(
      "hg_wallet_recharge_page.jsx",
      {}
    );
    hgPage.state.hgOrder = hgOrder;
    const hgMethod = hgOrder.status === "paid" ? "success" : "cancel";
    hgPage.props.pageNavigation[hgMethod] = () => {
      if (++hgFinishes > 1) return false;
      return new Promise((hgDone) => {
        hgResolve = hgDone;
      });
    };
    const hgLink = hgWalletBackLink(hgPage);
    const hgFirstEvent = hgClick();
    const hgSecondEvent = hgClick();
    const hgFirst = hgLink.props.onClick(hgFirstEvent);
    const hgSecond = hgLink.props.onClick(hgSecondEvent);
    assert.equal(hgFirstEvent.defaultPrevented, true);
    assert.equal(hgSecondEvent.defaultPrevented, true);
    await hgSecond;
    assert.equal(hgFinishes, 1);
    assert.equal(hgNavigationCalls.length, 0);
    hgResolve(false);
    await hgFirst;
    assert.equal(hgNavigationCalls.length, 1);
    assert.equal(hgNavigationCalls[0][0], "open");
    assert.deepEqual(
      { ...hgNavigationCalls[0][1] },
      { page: "WALLET", replace: true }
    );
    assert.equal(hgPage.hgReturning, false);
  }
});

test("async return skips fallback after unmount and always clears the guard", async () => {
  let hgResolve;
  const { hgPage, hgNavigationCalls } = hgLoadPage(
    "hg_wallet_recharge_page.jsx",
    {}
  );
  hgPage.props.pageNavigation.cancel = () =>
    new Promise((hgDone) => {
      hgResolve = hgDone;
    });
  const hgReturn = hgPage.hgBackToWallet(hgClick());
  hgPage.componentWillUnmount();
  hgResolve(false);
  await hgReturn;
  assert.equal(hgNavigationCalls.length, 0);
  assert.equal(hgPage.hgReturning, false);
  hgPage.props.pageNavigation.cancel = async () => {
    throw new Error("navigation failed");
  };
  await assert.rejects(hgPage.hgBackToWallet(hgClick()), /navigation failed/);
  assert.equal(hgPage.hgReturning, false);
});

test("route and retry read navigation params; query errors retain session for retry", async () => {
  let hgFail = true;
  const hgIDs = [];
  const { hgPage, hgNavigationCalls } = hgLoadPage(
    "hg_wallet_recharge_page.jsx",
    {
      errorMessage: HGWalletVM.errorMessage,
      getRechargeOrderDetail: async (hgID) => {
        hgIDs.push(hgID);
        if (hgFail) throw new Error("查询失败");
        return hgPaid;
      },
      refreshBalanceAfterConfirmedPayment: async () => ({ balance: "42" }),
    }
  );
  hgPage.props.pageNavigation.params.orderId = "navigation-order";
  hgPage.componentDidMount();
  await hgFlushBalance();
  assert.match(hgPage.state.hgError, /查询失败/);
  assert.match(hgText(hgPage.render()), /重新查询/);
  assert.equal(hgNavigationCalls.length, 0);
  hgFail = false;
  hgPage.hgRetry();
  await hgFlushBalance();
  assert.deepEqual(hgIDs, ["navigation-order", "navigation-order"]);
  assert.equal(hgPage.state.hgOrder.status, "paid");
  assert.equal(hgNavigationCalls.length, 0);
  hgPage.componentWillUnmount();
});

test("payment and confirmation errors preserve session and original order for retry", async () => {
  const { hgPage, hgNavigationCalls } = hgLoadPage(
    "hg_wallet_recharge_page.jsx",
    {
      errorMessage: HGWalletVM.errorMessage,
      payOrderIfAvailable: async () => {
        throw new Error("付款超时");
      },
      getRechargeOrderDetail: async () => {
        throw new Error("查询失败");
      },
    }
  );
  await hgPage.hgPay();
  assert.equal(hgNavigationCalls.length, 0);
  assert.equal(hgPage.state.hgOrder.orderId, "order-1");
  assert.equal(hgPage.state.hgBusy, false);
  assert.match(hgText(hgPage.renderPaymentModal()), /重新查询/);
});

test("VM requires all capabilities and never falls back from third party", async () => {
  class HGTestVM extends HGWalletVM {
    static hgRequest(...hgArgs) {
      this.hgCalls.push(hgArgs);
      return Promise.resolve(hgPaid);
    }
    static hgCalls = [];
  }
  for (const hgOrder of [
    { ...hgPending, paymentAvailable: false },
    { ...hgPending, paymentMode: "unavailable" },
    { ...hgPending, availableMethods: [] },
    { ...hgPending, availableMethods: undefined },
  ])
    await assert.rejects(HGTestVM.payOrderIfAvailable(hgOrder), /暂未配置/);
  for (const hgMethod of ["wechat", "alipay"])
    await assert.rejects(
      HGTestVM.payOrderIfAvailable(hgPending, hgMethod),
      /不会转为/
    );
  assert.equal(HGTestVM.hgCalls.length, 0);
  assert.equal(await HGTestVM.payOrderIfAvailable(hgPending), hgPaid);
  assert.equal(await HGTestVM.payOrderIfAvailable(hgPending), hgPaid);
  assert.deepEqual(
    HGTestVM.hgCalls,
    Array(2).fill([
      "post",
      "WALLET_RECHARGE_PAY",
      { orderId: "order-1", paymentMethod: "platform_debug" },
    ])
  );
});

test("mobile paid/replay refreshes live string balance and remains successful after expiry", async () => {
  let hgPays = 0;
  let hgBalances = 0;
  const { hgPage, hgTimers } = hgLoadPage("hg_wallet_recharge_page.jsx", {
    payOrderIfAvailable: async () => {
      hgPays++;
      return hgPaid;
    },
    refreshBalanceAfterConfirmedPayment: async () => {
      hgBalances++;
      return { balance: "90071992547409939999" };
    },
  });
  hgPage.hgApplyOrder(hgPending);
  assert.equal(hgTimers.size, 1);
  await hgPage.hgPay();
  await hgFlushBalance();
  assert.equal(hgPage.state.hgOrder.status, "paid");
  assert.equal(hgPage.state.hgBalance, "90071992547409939999");
  assert.equal(hgBalances, 1);
  assert.equal(hgTimers.size, 0);
  await hgPage.hgPay();
  assert.equal(hgPays, 1);
  assert.match(hgText(hgPage.renderOrder()), /充值成功/);
  assert.doesNotMatch(hgText(hgPage.renderOrder()), /已过期/);
});

test("desktop polling paid stops timers and refreshes balance", async () => {
  const { hgPage, hgTimers } = hgLoadPage("hg_wallet_recharge_page.jsx", {
    getRechargeOrderDetail: async () => hgPaid,
    refreshBalanceAfterConfirmedPayment: async () => ({
      balance: "12345678901234567890",
    }),
  });
  hgPage.hgApplyOrder(hgPending);
  await hgPage.hgLoadDetail("order-1", hgPage.hgGeneration);
  await hgFlushBalance();
  assert.equal(hgTimers.size, 0);
  assert.equal(hgPage.state.hgBalance, "12345678901234567890");
});

test("timeout/500 confirms original order without new order or automatic repay", async () => {
  for (const hgStatus of [undefined, 500]) {
    const hgCalls = [];
    const { hgPage, hgTimers } = hgLoadPage("hg_wallet_recharge_page.jsx", {
      errorMessage: HGWalletVM.errorMessage,
      payOrderIfAvailable: async (hgOrder) => {
        hgCalls.push(["pay", hgOrder.orderId]);
        throw { status: hgStatus, message: "timeout" };
      },
      getRechargeOrderDetail: async (hgID) => {
        hgCalls.push(["detail", hgID]);
        return hgPaid;
      },
      refreshBalanceAfterConfirmedPayment: async () => ({ balance: "42" }),
    });
    await hgPage.hgPay();
    await hgFlushBalance();
    assert.deepEqual(hgCalls, [
      ["pay", "order-1"],
      ["detail", "order-1"],
    ]);
    assert.equal(hgPage.state.hgOrder.status, "paid");
    assert.equal(hgPage.state.hgBalance, "42");
    assert.equal(hgTimers.size, 0);
  }
});

test("stale polling cannot replace paid and duplicate query remains single flight", async () => {
  let hgResolve;
  let hgDetails = 0;
  const { hgPage, hgTimers } = hgLoadPage("hg_wallet_recharge_page.jsx", {
    getRechargeOrderDetail: () => {
      hgDetails++;
      return new Promise((hgDone) => {
        hgResolve = hgDone;
      });
    },
    payOrderIfAvailable: async () => hgPaid,
    refreshBalanceAfterConfirmedPayment: async () => ({ balance: "42" }),
  });
  const hgQuery = hgPage.hgLoadDetail("order-1", hgPage.hgGeneration);
  await hgPage.hgLoadDetail("order-1", hgPage.hgGeneration);
  assert.equal(hgDetails, 1);
  await hgPage.hgPay();
  hgResolve(hgPending);
  await hgQuery;
  assert.equal(hgPage.state.hgOrder.status, "paid");
  assert.equal(hgTimers.size, 0);
});

test("disabled order does not pay; third party UI remains disabled", async () => {
  const { hgPage } = hgLoadPage("hg_wallet_recharge_page.jsx", {});
  hgPage.state.hgOrder = { ...hgPending, availableMethods: [] };
  await hgPage.hgPay();
  const hgModal = hgPage.renderPaymentModal();
  const hgButtons = [];
  const hgVisit = (hgNode) => {
    if (Array.isArray(hgNode)) return hgNode.forEach(hgVisit);
    if (!React.isValidElement(hgNode)) return;
    if (hgNode.type === "button") hgButtons.push(hgNode);
    hgVisit(hgNode.props.children);
  };
  hgVisit(hgModal);
  for (const hgLabel of [
    "微信支付（未接入）",
    "支付宝（未接入）",
    "充值（仅debug）",
  ]) {
    assert.equal(
      hgButtons.find((hgButton) => hgText(hgButton) === hgLabel)?.props
        .disabled,
      true
    );
  }
  assert.match(hgText(hgModal), /当前后端未开启充值/);
});

test("wallet return refreshes string balance and removes browser listeners", async () => {
  let hgCalls = 0;
  const { hgPage, hgEvents } = hgLoadPage("hg_wallet_page.jsx", {
    getBalance: async () => ({
      balance: String(++hgCalls) + "0071992547409931234",
    }),
  });
  hgPage.componentDidMount();
  await Promise.resolve();
  const hgFirst = hgPage.state.hgBalance;
  hgEvents.get("pageshow")();
  await Promise.resolve();
  assert.notEqual(hgPage.state.hgBalance, hgFirst);
  assert.equal(typeof hgPage.state.hgBalance, "string");
  hgPage.componentWillUnmount();
  assert.equal(hgEvents.size, 0);
});

test("unavailable old order explains recreation while debug order offers requery", () => {
  const { hgPage } = hgLoadPage("hg_wallet_recharge_page.jsx", {});
  hgPage.state.hgOrder = {
    ...hgPending,
    paymentMode: "unavailable",
    paymentAvailable: false,
    availableMethods: [],
  };
  assert.match(hgText(hgPage.renderPaymentModal()), /该订单创建时未开启充值/);
  assert.match(hgText(hgPage.renderPaymentModal()), /返回充值中心创建新订单/);
  hgPage.state.hgOrder = {
    ...hgPending,
    paymentAvailable: false,
    availableMethods: [],
  };
  assert.match(hgText(hgPage.renderPaymentModal()), /当前后端未开启充值/);
  assert.match(hgText(hgPage.renderPaymentModal()), /重新查询原订单/);
});

test("payment button shows a short Chinese reason for each non-payable order state", () => {
  const { hgPage } = hgLoadPage("hg_wallet_recharge_page.jsx", {});
  const hgCases = [
    [{ ...hgPending, status: "paid" }, /订单已入账，不能重复充值/],
    [
      { ...hgPending, expiresAt: "2025-12-31T23:59:59Z" },
      /订单已过期，请返回充值中心创建新订单/,
    ],
    [
      { ...hgPending, paymentAvailable: false, availableMethods: [] },
      /当前后端未开启充值/,
    ],
    [
      {
        ...hgPending,
        paymentMode: "unavailable",
        paymentAvailable: false,
        availableMethods: [],
      },
      /该订单创建时未开启充值/,
    ],
  ];
  for (const [hgOrder, hgReason] of hgCases) {
    hgPage.state.hgOrder = hgOrder;
    const hgModal = hgPage.renderPaymentModal();
    assert.match(hgText(hgModal), hgReason);
    const hgButton = [];
    const hgVisit = (hgNode) => {
      if (Array.isArray(hgNode)) return hgNode.forEach(hgVisit);
      if (!React.isValidElement(hgNode)) return;
      if (hgNode.type === "button" && hgText(hgNode) === "充值（仅debug）")
        hgButton.push(hgNode);
      hgVisit(hgNode.props.children);
    };
    hgVisit(hgModal);
    assert.equal(hgButton[0]?.props.disabled, true);
  }
});

test("capability requery enables only the original capable pending order", async () => {
  let hgResult = {
    ...hgPending,
    paymentAvailable: false,
    availableMethods: [],
  };
  let hgPays = 0;
  const { hgPage } = hgLoadPage("hg_wallet_recharge_page.jsx", {
    getRechargeOrderDetail: async () => hgResult,
    payOrderIfAvailable: async () => {
      hgPays++;
      return hgPaid;
    },
    refreshBalanceAfterConfirmedPayment: async () => ({ balance: "42" }),
  });
  hgPage.state.hgOrder = hgResult;
  await hgPage.hgLoadDetail("order-1", hgPage.hgGeneration);
  await hgPage.hgPay();
  assert.equal(hgPays, 0);
  hgResult = hgPending;
  await hgPage.hgLoadDetail("order-1", hgPage.hgGeneration);
  assert.equal(hgPage.state.hgOrder.orderId, "order-1");
  await hgPage.hgPay();
  assert.equal(hgPays, 1);
});

test("failed detail remains blocked during retry then recovers on original order", async () => {
  let hgResolve;
  let hgPays = 0;
  const { hgPage } = hgLoadPage("hg_wallet_recharge_page.jsx", {
    getRechargeOrderDetail: () =>
      new Promise((hgDone) => {
        hgResolve = hgDone;
      }),
    payOrderIfAvailable: async () => {
      hgPays++;
      return hgPaid;
    },
    refreshBalanceAfterConfirmedPayment: async () => ({ balance: "42" }),
  });
  hgPage.state.hgError = "timeout";
  hgPage.hgRetry();
  assert.equal(hgPage.state.hgError, "timeout");
  assert.match(hgText(hgPage.renderPaymentModal()), /先重新查询原订单/);
  await hgPage.hgPay();
  assert.equal(hgPays, 0);
  hgResolve(hgPending);
  await hgFlushBalance();
  assert.equal(hgPage.state.hgError, "");
  assert.equal(hgPage.state.hgOrder.orderId, "order-1");
  const hgRecoveredModal = hgPage.renderPaymentModal();
  const hgRecoveredButton = [];
  const hgVisit = (hgNode) => {
    if (Array.isArray(hgNode)) return hgNode.forEach(hgVisit);
    if (!React.isValidElement(hgNode)) return;
    if (hgNode.type === "button" && hgText(hgNode) === "充值（仅debug）")
      hgRecoveredButton.push(hgNode);
    hgVisit(hgNode.props.children);
  };
  hgVisit(hgRecoveredModal);
  assert.equal(hgRecoveredButton[0]?.props.disabled, false);
  await hgPage.hgPay();
  assert.equal(hgPays, 1);
});

test("QR and balance errors do not block a capable pending order", async () => {
  let hgPays = 0;
  const { hgPage } = hgLoadPage("hg_wallet_recharge_page.jsx", {
    payOrderIfAvailable: async () => {
      hgPays++;
      return hgPaid;
    },
    refreshBalanceAfterConfirmedPayment: async () => ({ balance: "42" }),
  });
  hgPage.state.hgQRError = "QR failed";
  hgPage.state.hgBalanceError = "balance failed";
  await hgPage.hgPay();
  assert.equal(hgPays, 1);
});

/** 记录夹具使用大整数十进制字符串，避免测试自身提前丢失精度。 */
const hgRecord = {
  orderId: "record-1",
  title: "测试充值",
  currency: "CNY",
  payAmount: "900719925474099312345",
  totalCoin: "900719925474099312345",
  status: "pending",
  paymentMode: "platform_debug",
  createdAt: "2026-01-01T00:00:00Z",
};

test("充值记录的待支付订单可直达原订单详情；钱包消费记录进入独立页面", () => {
  const { hgPage: hgRecords } = hgLoadPage("hg_wallet_records_page.jsx", {});
  const hgPendingLink = hgRecords
    .renderRecord({ ...hgRecord, orderId: "order/1" })
    .props.children[0].props.children.at(-1);
  assert.equal(
    hgPendingLink.props.to,
    "/account/wallet/recharge?orderId=order%2F1"
  );
  assert.match(hgText(hgPendingLink), /继续支付/);
  const { hgPage: hgWallet } = hgLoadPage("hg_wallet_page.jsx", {});
  const hgSpendingLink =
    hgWallet.renderQuickServices().props.children[1].props.children[1];
  assert.equal(hgSpendingLink.props.to, "/account/wallet/spending");
  assert.match(hgText(hgSpendingLink), /消费记录/);
});

/** 等待包含 then/catch/finally 的记录请求完成。 */
async function hgFlushRecords() {
  for (let hgIndex = 0; hgIndex < 8; hgIndex++) await Promise.resolve();
}

test("钱包最近记录最多 50 条，查看全部使用独立路由链接", async () => {
  const hgCalls = [];
  const hgRows = Array.from({ length: 50 }, (_, hgIndex) => ({
    ...hgRecord,
    orderId: `record-${hgIndex}`,
  }));
  const { hgPage } = hgLoadPage(
    "hg_wallet_records_page.jsx",
    {
      getRechargeRecords: async (hgCursor, hgSize) => {
        hgCalls.push([hgCursor, hgSize]);
        return {
          list: hgRows,
          hasMore: true,
          nextCursor: "900719925474099312345",
        };
      },
    },
    { hgPreview: true }
  );
  hgPage.componentDidMount();
  await hgFlushRecords();
  assert.equal(hgPage.state.hgRecords.length, 50);
  assert.deepEqual(hgCalls, [["", 50]]);
  assert.doesNotMatch(
    hgText(hgPage.renderTransactionRecords()),
    /上一页|下一页/
  );
  assert.match(
    hgText(hgPage.renderTransactionRecords()),
    /9007199254740993123.45/
  );
  assert.match(hgText(hgPage.renderTransactionRecords()), /待支付/);
  assert.doesNotMatch(hgText(hgPage.renderTransactionRecords()), /已入账/);
  const hgLink =
    hgPage.renderTransactionRecords().props.children[0].props.children[1];
  assert.equal(hgLink.type, "a");
  assert.equal(hgLink.props.to, "/account/wallet/records");
  assert.match(hgText(hgLink), /查看全部/);
  assert.equal(hgLink.props.onClick, undefined, "不拦截链接来切换当前钱包模式");
  hgPage.hgLoadNextRecords();
  assert.deepEqual(hgCalls, [["", 50]], "预览不在钱包中翻页");
  hgPage.componentWillUnmount();
});

test("独立记录页默认显示全部记录，可通过原始游标翻页和返回钱包", async () => {
  const hgCalls = [];
  const { hgPage } = hgLoadPage("hg_wallet_records_page.jsx", {
    getBalance: () => assert.fail("记录页不请求钱包余额"),
    getRechargeRecords: async (hgCursor, hgSize) => {
      hgCalls.push([hgCursor, hgSize]);
      return {
        list: [hgRecord],
        hasMore: !hgCursor,
        nextCursor: hgCursor ? "" : "900719925474099312345",
      };
    },
  });
  assert.equal(hgPage.props.hgPreview, false);
  assert.equal(hgPage.props.hgRefreshKey, 0);
  hgPage.componentDidMount();
  await hgFlushRecords();
  assert.match(hgText(hgPage.render()), /全部充值记录，每页 50 条/);
  assert.doesNotMatch(hgText(hgPage.render()), /账户余额|快捷服务|查看全部/);
  assert.equal(
    hgPage.renderHeader().props.children[0].props.to,
    "/account/wallet"
  );
  hgPage.hgLoadNextRecords();
  hgPage.hgLoadNextRecords();
  await hgFlushRecords();
  assert.equal(hgPage.state.hgRecordsPage, 2);
  assert.equal(hgPage.state.hgRecordsHasMore, false);
  hgPage.hgLoadPreviousRecords();
  await hgFlushRecords();
  assert.equal(hgPage.state.hgRecordsPage, 1);
  assert.deepEqual(hgCalls, [
    ["", 50],
    ["900719925474099312345", 50],
    ["", 50],
  ]);
  hgPage.componentWillUnmount();
});

test("记录页失败时重试原游标，空页仍保留分页导航", async () => {
  let hgFail = true;
  const hgCalls = [];
  const { hgPage } = hgLoadPage("hg_wallet_records_page.jsx", {
    getRechargeRecords: async (hgCursor) => {
      hgCalls.push(hgCursor);
      if (hgCursor && hgFail) throw new Error("网络失败");
      return {
        list: [],
        nextCursor: hgCursor ? "" : "opaque",
        hasMore: !hgCursor,
      };
    },
  });
  hgPage.componentDidMount();
  await hgFlushRecords();
  assert.match(hgText(hgPage.renderTransactionRecords()), /本页暂无充值记录/);
  assert.match(hgText(hgPage.renderTransactionRecords()), /上一页/);
  assert.match(hgText(hgPage.renderTransactionRecords()), /下一页/);
  hgPage.hgLoadNextRecords();
  await hgFlushRecords();
  assert.match(hgText(hgPage.renderTransactionRecords()), /网络失败.*重新加载/);
  hgFail = false;
  hgPage.hgRetryRecords();
  await hgFlushRecords();
  assert.deepEqual(hgCalls, ["", "opaque", "opaque"]);
  assert.equal(hgPage.state.hgRecordsPage, 2);
  assert.equal(hgPage.state.hgRecordsError, "");
  hgPage.componentWillUnmount();
});

test("记录页重新获得焦点时重置游标，忽略过期响应及卸载后的错误", async () => {
  const hgPendingRecords = [];
  const { hgPage, hgEvents } = hgLoadPage("hg_wallet_records_page.jsx", {
    getRechargeRecords: (hgCursor) =>
      new Promise((resolve, reject) =>
        hgPendingRecords.push({ resolve, reject, hgCursor })
      ),
  });
  hgPage.componentDidMount();
  hgPendingRecords[0].resolve({
    list: [hgRecord],
    nextCursor: "opaque",
    hasMore: true,
  });
  await hgFlushRecords();
  hgPage.hgLoadNextRecords();
  hgEvents.get("focus")();
  assert.equal(hgPendingRecords[1].hgCursor, "opaque");
  assert.equal(hgPendingRecords[2].hgCursor, "");
  hgPendingRecords[2].resolve({
    list: [{ ...hgRecord, orderId: "fresh" }],
    nextCursor: "new",
    hasMore: true,
  });
  await hgFlushRecords();
  hgPendingRecords[1].resolve({
    list: [hgRecord],
    nextCursor: "stale",
    hasMore: true,
  });
  await hgFlushRecords();
  assert.equal(hgPage.state.hgRecords[0].orderId, "fresh");
  assert.equal(hgPage.state.hgRecordsPage, 1);
  assert.deepEqual([...hgPage.state.hgRecordsCursorHistory], [""]);
  assert.equal(hgPage.state.hgRecordsNextCursor, "new");
  hgPage.hgLoadNextRecords();
  hgPage.componentWillUnmount();
  hgPage.setState = () => assert.fail("卸载后不应更新记录");
  hgPendingRecords[3].reject(new Error("late error"));
  await hgFlushRecords();
  assert.equal(hgEvents.size, 0);
});

test("记录卸载后忽略成功响应，非 paid 状态不显示已入账", async () => {
  let hgResolve;
  const { hgPage } = hgLoadPage("hg_wallet_records_page.jsx", {
    getRechargeRecords: () =>
      new Promise((resolve) => {
        hgResolve = resolve;
      }),
  });
  hgPage.componentDidMount();
  await hgFlushRecords();
  for (const hgStatus of [
    "pending",
    "expired",
    "cancelled",
    "processing",
    "refunding",
    "refunded",
  ]) {
    hgPage.state.hgRecordsLoading = false;
    hgPage.state.hgRecords = [{ ...hgRecord, status: hgStatus }];
    assert.doesNotMatch(
      hgText(hgPage.renderTransactionRecords()),
      /已入账|\+900/
    );
  }
  hgPage.componentWillUnmount();
  hgPage.setState = () => assert.fail("卸载后不应更新记录");
  hgResolve({ list: [hgRecord], nextCursor: "", hasMore: false });
  await hgFlushRecords();
});

test("钱包刷新同步更新余额与预览刷新版本，预览收到新版本后重读首页", async () => {
  let hgBalances = 0;
  const hgCalls = [];
  const { hgPage: hgWallet } = hgLoadPage("hg_wallet_page.jsx", {
    getBalance: async () => ({ balance: String(++hgBalances) }),
  });
  hgWallet.componentDidMount();
  const hgPreview = hgWallet.renderTransactionRecords();
  assert.equal(hgPreview.props.hgPreview, true);
  assert.equal(hgPreview.props.hgRefreshKey, 0);
  const { hgPage: hgRecords } = hgLoadPage(
    "hg_wallet_records_page.jsx",
    {
      getRechargeRecords: async (hgCursor) => {
        hgCalls.push(hgCursor);
        return { list: [], hasMore: false, nextCursor: "" };
      },
    },
    hgPreview.props
  );
  hgRecords.componentDidMount();
  await hgFlushRecords();
  hgWallet.hgRefreshWallet();
  const hgPrevious = hgRecords.props;
  hgRecords.props = hgWallet.renderTransactionRecords().props;
  hgRecords.componentDidUpdate(hgPrevious);
  await hgFlushRecords();
  assert.equal(hgWallet.state.hgBalance, "2");
  assert.equal(hgWallet.state.hgRecordsRefreshKey, 1);
  assert.deepEqual(hgCalls, ["", ""]);
  hgWallet.componentWillUnmount();
  hgRecords.componentWillUnmount();
});

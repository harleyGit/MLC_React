import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { hgOpenBrowser } from "./hg_browser_fixture.mjs";

const build = process.argv[2];
assert.ok(build, "传入预发布构建目录");
const live =
  process.env.MLC_SIM_TRADE_BUYER_SCENARIO &&
  JSON.parse(process.env.MLC_SIM_TRADE_BUYER_SCENARIO);
const cart = new Map([["sku-blue", 1]]); // 本次浏览器的隔离购物车，便于验证提交与结算使用同一规格。
const writes = [];
let productState = "ready"; // 商品请求可分别注入失败、空列表和成功。
let simEnabled = false; // 独立接口只在买家用例中打开。
let simPaid = false; // 本夹具的权威付款状态，不作为后端验收证据。
let simConfirmCalls = 0; // 用以核对刷新和关闭弹层不会重发命令。
const hgCashierChannels = [
  ["MLC_BANK_CARD", "MLC 银行卡"], ["ALIPAY", "支付宝支付"],
  ["WECHAT_PAY", "微信支付"], ["UNIONPAY", "银联支付"], ["BANK_CARD", "其他银行卡"],
].map(([code, name], index) => ({
  code, name, enabled: index === 0, action: index === 0 ? "PIN_REQUIRED" : "NONE",
  disabledReason: index === 0 ? "" : "暂未开通",
})); // 与 debug 返回的渠道能力契约一致，不实际访问外部渠道。
let hgAttempt = ""; // 只记录非敏感尝试号，核对授权与提交是否同一次。
let simShop = false; // 仅 UI 夹具使用，真实店铺与权限另有隔离集成。
const simPacked = new Set(); // 记下已受理打包，用于验证页面不会把冲突行当成已打包。
const simPackCalls = []; // 记录非敏感业务 ID，断言逐单提交。
const browser = await hgOpenBrowser(
  build,
  live
    ? {
        liveOrigin: live.origin,
        initScript: `if (!localStorage.getItem("manager_token")) localStorage.setItem("manager_token", ${JSON.stringify(
          live.token
        )});`,
      }
    : {
        api(url, request) {
          const simulation = "/api/v1/commerce/simulation";
          if (simShop && url.pathname === "/api/v1/mall/merchant") {
            return {
              result: {
                status: 1,
                merchantId: "SIM-SHOP",
                shopName: "响应式夹具店铺",
              },
            };
          }
          if (url.pathname.startsWith(`${simulation}/`)) {
            if (!simEnabled) return { status: 404 };
            const path = url.pathname.slice(simulation.length);
            const payment = {
              paymentId: "SIMPAY-TEST",
              orderId: "SIMORDER-TEST",
              amountMinor: "599900",
              currency: "CNY",
              title: "收银台测试商品",
              quantity: 1,
              channel: simPaid ? "MLC_BANK_CARD" : "",
              status: simPaid ? "PAID" : "READY",
              version: simPaid ? "2" : "1",
              expiresAt: new Date(Date.now() + 120_000).toISOString(),
              serverNow: new Date().toISOString(),
              simulation: true,
            };
            switch (path) {
              case "/capabilities":
                return { result: { simulation: true, acceptNew: true } };
              case "/quotes":
                return {
                  result: {
                    quoteId: "SIMQUOTE-TEST",
                    title: "隔离手机",
                    quantity: 1,
                    specs: { 颜色: "冰川白" },
                    expiresAt: payment.expiresAt,
                    serverNow: payment.serverNow,
                    breakdown: {
                      subtotalMinor: "599900",
                      shippingMinor: "0",
                      discountMinor: "0",
                      amountMinor: "599900",
                    },
                  },
                };
              case "/orders":
                return {
                  result: {
                    orderId: payment.orderId,
                    paymentId: payment.paymentId,
                  },
                };
              case "/payments/cashier":
                return {
                  result: {
                    ...payment,
                    channels: hgCashierChannels,
                    acceptNew: true,
                    pinReady: true,
                    card: {
                      cardId: "SIMCARD-TEST",
                      balanceMinor: "5000000",
                      last4: "1024",
                      frozen: false,
                    },
                  },
                };
              case "/payments/challenges": {
                const { channel, attemptId } = JSON.parse(request.postData);
                assert.equal(channel, "MLC_BANK_CARD");
                assert.ok(attemptId);
                hgAttempt = attemptId;
                return { result: { ...payment, challengeId: "a".repeat(64) } };
              }
              case "/payments/confirm": {
                const { channel, attemptId } = JSON.parse(request.postData);
                assert.equal(channel, "MLC_BANK_CARD");
                assert.equal(attemptId, hgAttempt);
                simConfirmCalls++;
                simPaid = true;
                return { status: 503, message: "夹具：已提交但响应中断" };
              }
              case "/payments/detail":
                return { result: payment };
              case "/ops/reconcile/cases":
                return { result: {
                  channels: hgCashierChannels,
                  items: url.searchParams.get("cursor") ? [] : [{
                    scope: "ORDER", subject: "CHECK001", reason: "PAYMENT_LEDGER",
                    firstAt: payment.serverNow, lastAt: payment.serverNow,
                  }],
                  nextCursor: url.searchParams.get("cursor") ? "" : "fixture-next",
                } };
              case "/merchant/orders":
                return url.searchParams.get("cursor")
                  ? { result: { items: [], nextCursor: "" } }
                  : {
                      result: {
                        items: ["SIMPACKED", "SIMCONFLICT"].map((orderId) => ({
                          orderId,
                          title: `测试打包 ${orderId}`,
                          remainingQuantity: 1,
                          amountMinor: "599900",
                          fulfillmentStatus: simPacked.has(orderId)
                            ? "PACKED"
                            : "WAIT_PACK",
                          version: "2",
                          allowedActions: simPacked.has(orderId)
                            ? []
                            : ["pack"],
                        })),
                        nextCursor: "sim-fixture-next",
                      },
                    };
              case "/merchant/fulfillment/pack": {
                const { orderId } = JSON.parse(request.postData);
                simPackCalls.push(orderId);
                if (orderId === "SIMCONFLICT")
                  return { status: 409, message: "夹具：订单状态已变化" };
                simPacked.add(orderId);
                return { result: { orderId } };
              }
              default:
                return { status: 404 };
            }
          }
          if (url.pathname === "/api/v1/commerce/products") {
            if (productState === "error")
              return { status: 503, message: "夹具：商品列表暂不可用" };
            if (productState === "empty")
              return { result: { list: [], hasMore: false } };
          }
          if (url.pathname === "/api/v1/commerce/cart/items") {
            if (request.method === "POST") {
              const entry = JSON.parse(request.postData);
              writes.push(entry);
              if (entry.quantity > 0) cart.set(entry.skuId, entry.quantity);
              else cart.delete(entry.skuId);
              return { result: {} };
            }
            return {
              result: [...cart].map(([skuId, quantity]) => ({
                skuId,
                quantity,
                productId: "123",
                title: "响应式商品 123",
                productType: "PHYSICAL",
                priceCent: 1599,
                available: true,
                specs: { color: skuId === "sku-green" ? "绿色" : "蓝色" },
              })),
            };
          }
          if (url.pathname === "/api/v1/commerce/checkout/preview") {
            const order = JSON.parse(request.postData);
            return {
              result: { totalCent: 1599 * order.quantity, redeemCoins: 0 },
            };
          }
          return undefined;
        },
      }
);
const shopTabs = 'nav[aria-label="手机主导航"]';
const drawer = '[aria-label="打开导航"]';
const byText = (
  selector,
  text
) => `Array.from(document.querySelectorAll(${JSON.stringify(selector)}))
  .find(node => node.textContent.trim() === ${JSON.stringify(text)})`;
const clickText = async (selector, text) => {
  await browser.wait(byText(selector, text));
  await browser.evaluate(`(() => {
    const target = ${byText(selector, text)};
    target.scrollIntoView({ block: "center", inline: "nearest" });
    target.setAttribute("data-responsive-click", "true");
  })()`);
  await browser.click('[data-responsive-click="true"]');
  await browser.evaluate(
    'document.querySelector("[data-responsive-click]")?.removeAttribute("data-responsive-click")'
  );
};

async function hgBuyerAgainstGo() {
  try {
    await browser.resize(1440, 900);
    await browser.navigate(
      `/mall/commerce/${live.product}?skuId=${live.sku}`,
      byText("a", "立即购买")
    );
    await clickText("a", "立即购买");
    await browser.wait(
      `${byText("button", "确认金额并提交订单")}?.disabled === false`
    );
    assert.equal(
      await browser.evaluate('document.body.innerText.includes("¥5,999.00")'),
      true
    );
    await clickText("button", "确认金额并提交订单");
    const committed = (operation) =>
      browser.evaluate(`fetch("/__hg_trade_committed?operation=${operation}",
      { cache: "no-store" }).then(response => response.ok)`);
    await browser.wait(
      'document.body.innerText.includes("暂未确认建单结果")',
      12_000
    );
    assert.equal(await committed("order"), true);
    // 后端已提交、连接实际关闭；重开同一路径只能查询原请求。
    const checkout = await browser.evaluate(
      "location.pathname + location.search"
    );
    await browser.navigate(
      checkout,
      'location.pathname.includes("/simulation/cashier/") && document.body.innerText.includes("激活本人卡")'
    );
    const cashier = await browser.evaluate("location.pathname");
    await clickText("button", "激活本人卡");
    await browser.wait(
      `!${byText("button", "激活本人卡")} && ${byText("a", "设置支付密码")}`
    );
    await clickText("a", "设置支付密码");
    await browser.wait(
      `${byText("button", "设置支付密码")}?.disabled === false`
    );
    await clickText("button", "设置支付密码");
    for (const [name, value] of Object.entries({
      currentPassword: live.password,
      mfaCode: live.mfa,
      newPin: live.pin,
    })) {
      await browser.click(`dialog[open] [name="${name}"]`);
      await browser.type(value);
    }
    await clickText("dialog[open] button", "保存 PIN");
    await browser.wait('document.body.innerText.includes("支付密码已生效")');
    await browser.navigate(
      cashier,
      `${byText("button", "确认支付 ¥5,999.00")}?.disabled === false`
    );
    const enterPIN = async (pin) => {
      await clickText("button", "确认支付 ¥5,999.00");
      await browser.wait('document.querySelector("dialog[open] input[type=password]")');
      await browser.click("dialog[open] input[type=password]");
      await browser.type(pin);
      await clickText("dialog[open] button", "提交付款");
    };
    await enterPIN("000001");
    await browser.wait(
      'document.querySelector("main [role=alert]")?.textContent.includes("密码错误")'
    );

    const result = cashier.replace("/cashier/", "/payment/");
    assert.equal(
      await browser.evaluate(
        `Boolean(window.hgTradePeer = window.open(${JSON.stringify(
          result
        )}, "hg-trade-peer"))`,
        true
      ),
      true
    );
    await browser.foreground();
    // 第二个同源标签持有同一个支付 ID，以自己的页面状态补读，不交叉写入 PIN。
    await enterPIN(live.pin);
    await browser.wait(
      `document.body.innerText.includes("付款结果核对中") &&
      ${byText(
        "button",
        "刷新支付状态"
      )}?.disabled === false && !document.querySelector("dialog[open]")`,
      12_000
    );
    assert.equal(await committed("payment"), true);
    assert.equal(
      await browser.evaluate(`${byText("button", "正在核对付款")}.disabled`),
      true
    );
    assert.equal(
      await browser.evaluate(
        `Object.keys(sessionStorage).some(key => key.startsWith("mlc.sim.payment."))`
      ),
      true
    );
    assert.equal(
      await browser.evaluate(
        `JSON.stringify({ ...localStorage, ...sessionStorage }).includes(${JSON.stringify(
          live.pin
        )})`
      ),
      false
    );
    // 读请求仍被暂停时，页面必须保持“结果未知”，不能自行判定成功或失败。
    assert.equal(
      await browser.evaluate('document.body.innerText.includes("支付成功")'),
      false
    );
    await browser.evaluate(
      'fetch("/__hg_trade_reconnect", { method: "POST" }).then(response => response.ok)'
    );
    // 直接在当前标签恢复读取，避免新标签的读取请求早于恢复指令到达。
    await browser.wait('document.body.innerText.includes("支付成功")', 12_000);
    // 用命名窗口重新取得页面引用，实际在另一标签重新打开权威结果。
    await browser.evaluate(
      `window.hgTradePeer = window.open(${JSON.stringify(
        result
      )}, "hg-trade-peer"); true`,
      true
    );
    await browser.foreground();
    await browser.wait(`window.hgTradePeer?.document.body?.innerText.includes("支付成功") ||
      Boolean(Array.from(window.hgTradePeer?.document.querySelectorAll("button") || [])
        .find(button => button.textContent === "刷新支付状态"))`);
    // 第二个标签也必须从服务端核实已付款，包括后台标签手动刷新时。
    await browser.evaluate(`Array.from(window.hgTradePeer.document.querySelectorAll("button"))
      .find(button => button.textContent === "刷新支付状态")?.click(); true`);
    await browser.wait('window.hgTradePeer?.document.body?.innerText.includes("支付成功")', 12_000);
    await browser.evaluate("window.hgTradePeer.close(); true");

    await clickText("a", "查看订单");
    await browser.wait(byText("button", "申请售后"));
    assert.equal(
      await browser.evaluate(`Boolean(${byText("button", "确认收货")})`),
      false
    );
    assert.equal(
      await browser.evaluate(`Boolean(${byText("a", "查看物流")})`),
      false
    );
    const orderPath = await browser.evaluate("location.pathname");
    await browser.navigate(
      `${orderPath}/logistics`,
      'document.body.innerText.includes("暂无有效运单")'
    );
    await clickText("a", "返回订单详情");
    await clickText("button", "申请售后");
    await browser.click("dialog[open] textarea");
    await browser.type("隔离浏览器售后验证");
    await clickText("dialog[open] button", "确认");
    await browser.wait('document.body.innerText.includes("待商家审核")');
    if (live.staff) await hgStaffAgainstGo(orderPath);
    assert.deepEqual(browser.exceptions, []);
    console.log(
      "通过：真实 Go 签名/JWT/MySQL/Redis 的买家下单、提交断线恢复、开卡与 MFA 设 PIN、错误 PIN、付款未知、双标签补读及售后。"
    );
  } finally {
    await browser.close();
  }
}

async function hgStaffAgainstGo(orderPath) {
  const merchant = "/mall/simulation/merchant"; // 实际商城工作台地址。
  const bank = "/operation?menu=mall_sim_bank"; // 现有运维壳里的菜单页。
  const orderId = orderPath.split("/").at(-1);
  const sheet = '[role="dialog"]';
  const hasText = (text) =>
    `document.body.innerText.includes(${JSON.stringify(text)})`;
  const enter = async (selector, value) => {
    await browser.click(selector);
    await browser.type(value);
  };
  const activateActor = (token) =>
    browser.evaluate(
      `localStorage.setItem("manager_token", ${JSON.stringify(token)}); true`
    );
  const setTime = (name, minutes = 0) =>
    browser.evaluate(`(() => {
    const date = new Date(Date.now() + ${minutes} * 60_000);
    const field = document.querySelector('input[name="${name}"]');
    field.value = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, field.step === "1" ? 19 : 16);
    return true;
  })()`);
  const enterMFA = async ({ password, seed }) => {
    const time = Buffer.alloc(8); // 标准 TOTP 的 30 秒时间步；仅使用本次临时运营主体。
    time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const hash = createHmac("sha1", Buffer.from(seed, "hex"))
      .update(time)
      .digest();
    const code = (
      (hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff) %
      1_000_000
    )
      .toString()
      .padStart(6, "0");
    await enter(`${sheet} input[name=currentPassword]`, password);
    await enter(`${sheet} input[name=mfaCode]`, code);
  };
  const openApproval = async () => {
    const row = `Array.from(document.querySelectorAll('[aria-label="MLC 银行卡审批队列"] tbody tr'))
      .find(row => row.cells[0].textContent === ${JSON.stringify(
        live.ticket
      )})`;
    await browser.wait(row);
    await browser.evaluate(`(() => {
      const button = ${row}.querySelector("button");
      button.scrollIntoView({ block: "center" });
      button.dataset.hgTestApproval = "true";
    })()`);
    await browser.click("[data-hg-test-approval=true]");
    await browser.wait(
      `${hasText(
        live.ticket
      )} && Boolean(document.querySelector(${JSON.stringify(sheet)}))`
    );
  };

  // 买家直达商家和银行页均看不到业务操作。
  await browser.navigate(merchant, hasText("已审核店主才可处理"));
  await browser.navigate(
    bank,
    'document.querySelector("[role=alert] h1")?.textContent === "403"'
  );
  await activateActor(live.staff.seller);
  await browser.navigate(merchant, byText("button", "查看履约"));
  for (const width of [1440, 1024, 390, 320]) {
    await browser.resize(width, 900);
    assert.equal(
      await browser.evaluate(
        "document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"
      ),
      true
    );
  }
  await browser.resize(1440, 900);
  await clickText("button", "售后审核");
  await clickText("button", "拒绝售后");
  await enter(`${sheet} textarea[name=reason]`, "本次隔离售后审核");
  await clickText(`${sheet} button`, "提交售后审核");
  await browser.wait(hasText("售后当前状态：已拒绝"));
  await clickText("button", "订单与发货");
  await browser.wait(
    "document.querySelector('input[aria-label^=\"选择打包 \"]')"
  );
  await browser.click('input[aria-label^="选择打包 "]');
  await clickText("button", "批量确认打包（1/20）");
  await browser.wait(hasText("成功：已打包"));
  await clickText("button", "查看履约");
  await browser.wait(byText(`${sheet} button`, "查看买家订单临时信息"));
  assert.equal(await browser.evaluate(hasText("本机验收地址")), false);
  await clickText(`${sheet} button`, "查看买家订单临时信息");
  await browser.wait(hasText("本机验收地址"));
  await clickText(`${sheet} button`, "遮蔽收件人");
  assert.equal(await browser.evaluate(hasText("本机验收地址")), false);
  await clickText(`${sheet} button`, "登记手工运单");
  const hgWaybillInput = `${sheet} input[name=waybillNo]`; // 自动填入并可刷新的模拟单号。
  const hgReadWaybill = () => browser.evaluate(`document.querySelector(${JSON.stringify(hgWaybillInput)}).value`);
  const hgFirstWaybill = await hgReadWaybill(); // 初始生成的号用于断言刷新确实换号。
  assert.match(hgFirstWaybill, /^SF\d{13}$/);
  await clickText(`${sheet} button`, "刷新单号");
  const hgRefreshedWaybill = await hgReadWaybill(); // 刷新后仍符合模拟号格式。
  assert.match(hgRefreshedWaybill, /^SF\d{13}$/);
  assert.notEqual(hgRefreshedWaybill, hgFirstWaybill);
  // 提交当次取件窗口，等后台分配模拟运单后再继续。
  const bookPickup = async () => {
    await clickText(`${sheet} button`, "预约取件");
    await browser.wait(
      `${hasText("本机验收取件地址")} && ${byText(`${sheet} button`, "确认提交履约动作")}?.disabled === false`
    );
    await setTime("start", 60);
    await setTime("end", 120);
    await clickText(`${sheet} button`, "确认提交履约动作");
    await browser.wait(hasText("尚未揽收"));
    await browser.wait(hasText("MLC 快递 · DEMO-"), 10_000);
  };
  await bookPickup();
  // 真实撤销并重约，让签名验收同时覆盖旧代次迟到事件。
  await clickText(`${sheet} button`, "撤销未揽收运单");
  await clickText(`${sheet} button`, "确认提交履约动作");
  await browser.wait(
    `!${hasText("MLC 快递 · DEMO-")} && ${byText(
      `${sheet} button`,
      "预约取件"
    )}`
  );
  await bookPickup();
  await browser.key("Escape");
  await browser.wait("!document.querySelector('[role=\"dialog\"]')");

  // 真正独立的承运商账号提交可信事件；店主的预约不能直接确认收货。
  await activateActor(live.staff.requester.token);
  await browser.navigate(
    "/operation?menu=mall_sim_logistics",
    'document.querySelector("h1")?.textContent === "承运商"'
  );
  // 展开真实运维菜单，检查三个入口均可点击，不能只凭直达路由判断菜单可见。
  const hgMenu = 'nav[aria-label="栏目导航"] button';
  await clickText(hgMenu, "商城");
  for (const hgTitle of ["MLC 银行卡管理", "售后核对", "承运商"]) {
    await clickText(hgMenu, hgTitle);
    await browser.wait(
      `document.querySelector("h1")?.textContent === ${JSON.stringify(hgTitle)}`
    );
  }
  await enter("input[name=id]", orderId);
  await clickText("button", "查询");
  await browser.wait(hasText("MLC_DEMO · DEMO-"));
  for (const [next, label] of [
    ["已揽收", ""],
    ["运输中", "运输中"],
    ["派送中", "派送中"],
  ]) {
    if (label) {
      await browser.click("#hg-sim-carrier-type");
      await clickText("button", label);
    }
    await setTime("occurredAt");
    await clickText("button", "登记可信轨迹");
    await browser.wait(
      `Array.from(document.querySelectorAll("ol li strong")).some(node => node.textContent === ${JSON.stringify(
        next
      )})`
    );
  }
  // 签收由测试承运商服务带独立渠道签名走 Go HTTP 路由，浏览器不持有渠道密钥。
  assert.equal(
    await browser.evaluate(
      'fetch("/__hg_trade_signed_delivery", { method: "POST" }).then(response => response.status)'
    ),
    204
  );
  await clickText("button", "查询");
  await browser.wait(
    'Array.from(document.querySelectorAll("ol li strong")).some(node => node.textContent === "已签收")'
  );
  await activateActor(live.token);
  await browser.navigate(orderPath, byText("button", "确认收货"));
  await clickText("button", "确认收货");
  await clickText("dialog[open] button", "确认");
  await browser.wait(hasText("已结算"), 12_000);
  await activateActor(live.staff.seller);
  await browser.navigate(merchant, byText("button", "结算流水"));
  await clickText("button", "结算流水");
  await browser.wait(hasText("已结算"));

  await activateActor(live.staff.requester.token);
  await browser.navigate(
    bank,
    "Boolean(document.querySelector('[aria-label=\"银行账户\"] tbody tr'))"
  );
  await enter("input[name=userId]", live.buyer);
  await browser.wait(
    `document.querySelector("input[name=userId]").value === ${JSON.stringify(
      live.buyer
    )}`
  );
  await clickText("button", "查询卡");
  await browser.wait(
    `document.querySelectorAll('[aria-label="银行账户"] tbody tr').length === 1 && ${hasText(
      live.buyer
    )}`
  );
  await clickText("button", "查看流水");
  await browser.wait(hasText("44,001.00"));
  await browser.key("Escape");
  await clickText("button", "申请调账");
  await enter(`${sheet} input[name=ticket]`, live.ticket);
  await enter(`${sheet} textarea[name=reason]`, "隔离双人调账验收");
  await enter(`${sheet} input[name=minor]`, "1000");
  await enterMFA(live.staff.requester);
  await clickText(`${sheet} button`, "提交独立审批申请");
  await browser.wait(`!document.querySelector(${JSON.stringify(sheet)}) &&
    Array.from(document.querySelectorAll('[role="status"]')).some(node => node.innerText.includes("待审批"))`);
  await clickText("button", "审批队列");
  await openApproval();
  await browser.wait(hasText("自己的申请须由另一位"));
  assert.equal(
    await browser.evaluate(`Boolean(${byText("button", "提交独立裁决")})`),
    false
  );
  await activateActor(live.staff.approver.token);
  await browser.navigate(bank, byText("button", "审批队列"));
  assert.equal(
    await browser.evaluate(`Boolean(${byText("button", "申请变更开户策略")})`),
    false
  );
  await clickText("button", "审批队列");
  await openApproval();
  await browser.wait(byText(`${sheet} button`, "提交独立裁决"));
  await browser.click(`${sheet} input[value=approve]`);
  await enterMFA(live.staff.approver);
  await clickText(`${sheet} button`, "提交独立裁决");
  await browser.wait(`!document.querySelector(${JSON.stringify(sheet)}) &&
    Array.from(document.querySelectorAll('[role="status"]')).some(node => node.innerText.includes("已生效"))`);
  console.log(
    "通过：店铺作用域、审计解封、批量打包、取件、可信物流、买家签收与真实结算、售后审核、两名超管 TOTP 调账与自批门禁。"
  );
}

async function hgFixtureInteractions() {
  try {
    await browser.resize(1440, 900);
    await browser.navigate(
      "/mall/commerce",
      "document.querySelector('main[aria-label=\"人民币商品目录\"]')"
    );
    await browser.wait(
      "document.querySelector('a[href=\"/mall/commerce/123\"]')"
    );
    assert.equal(
      await browser.evaluate(
        `getComputedStyle(document.querySelector(${JSON.stringify(
          shopTabs
        )})).display`
      ),
      "none"
    );
    assert.equal(
      await browser.evaluate(
        "document.querySelectorAll('header a[href=\"/operation\"]')[0]?.getClientRects().length"
      ),
      1
    );
    await browser.click('header a[href="/operation"]');
    await browser.wait(
      'location.pathname === "/operation" && document.querySelector("nav[aria-label=栏目导航]")?.getClientRects().length'
    );
    await browser.click('header a[href="/products"]');
    await browser.wait(
      'location.pathname === "/products" && document.body.innerText.includes("响应式商品 123")'
    );
    await browser.navigate(
      "/mall/commerce",
      "document.querySelector('a[href=\"/mall/commerce/123\"]')"
    );
    const desktopCounts = browser.requests.length; // 切换布局时不再加载商品、类目和 IAM 快照。
    for (const [width, padding, mode] of [
      [767, "12px", "mobile"],
      [768, "20px", "tablet"],
      [1024, "24px", "desktop"],
    ]) {
      await browser.resize(width, 844);
      const measured = await browser.evaluate(`({
      padding: getComputedStyle(document.documentElement).getPropertyValue("--hg-page-padding").trim(),
      tab: getComputedStyle(document.querySelector(${JSON.stringify(
        shopTabs
      )})).display !== "none",
      drawer: document.querySelector(${JSON.stringify(
        drawer
      )}).getClientRects().length > 0,
    })`);
      assert.deepEqual(measured, {
        padding,
        tab: mode === "mobile",
        drawer: mode !== "desktop",
      });
    }
    assert.equal(browser.requests.length, desktopCounts);

    await browser.resize(390, 844);
    await browser.click(drawer);
    await browser.wait(
      'document.querySelector(\'[role="dialog"][aria-label="站点导航"]\')'
    );
    assert.equal(
      await browser.evaluate("document.documentElement.style.overflow"),
      "hidden"
    );
    await browser.key("Escape");
    await browser.wait(
      '!document.querySelector(\'[role="dialog"][aria-label="站点导航"]\')'
    );
    assert.equal(
      await browser.evaluate("document.documentElement.style.overflow"),
      ""
    );
    assert.equal(
      await browser.evaluate(
        "document.activeElement.getAttribute('aria-label')"
      ),
      "打开导航"
    );
    await browser.tap(drawer);
    await browser.wait(
      'document.querySelector(\'[role="dialog"][aria-label="站点导航"]\')'
    );
    await browser.resize(1024, 900);
    await browser.wait(
      '!document.querySelector(\'[role="dialog"][aria-label="站点导航"]\')'
    );
    assert.equal(
      await browser.evaluate("document.documentElement.style.overflow"),
      ""
    );
    await browser.resize(390, 844);

    await clickText("button", "类目与筛选");
    assert.equal(
      await browser.evaluate(`document.querySelector('[aria-label="类目与筛选"][role="dialog"]')
    .parentElement.dataset.mobileMode`),
      "bottom-sheet"
    );
    await clickText('[role="dialog"] button', "数码产品");
    await clickText('[role="dialog"] button', "完成");
    await browser.wait("!document.querySelector('[role=\"dialog\"]')");
    await browser.wait(
      "document.querySelector('a[href=\"/mall/commerce/123\"]')"
    );
    await browser.click('a[href="/mall/commerce/123"]');
    await browser.wait(`location.pathname === "/mall/commerce/123" &&
    document.querySelector('[aria-label="人民币商品详情"]')?.innerText.includes("响应式商品 123")`);
    assert.equal(
      await browser.evaluate(
        `Boolean(document.querySelector(${JSON.stringify(shopTabs)}))`
      ),
      false
    );
    await clickText("button", "已选：蓝色");
    await clickText('[role="dialog"] button', "绿色");
    await clickText('[role="dialog"] button', "完成");
    await browser.wait('document.body.innerText.includes("已选：绿色")');
    await browser.resize(820, 1180, true);
    assert.equal(
      await browser.evaluate('document.body.innerText.includes("已选：绿色")'),
      true
    );
    await browser.resize(844, 390, true);
    assert.equal(
      await browser.evaluate('document.body.innerText.includes("已选：绿色")'),
      true
    );
    await browser.resize(390, 844);
    await clickText('[aria-label="快捷购买"] button', "加入购物车");
    await browser.wait('document.body.innerText.includes("已加入购物车")');
    assert.equal(
      browser.calls.filter(
        ({ method, path }) => method === "POST" && path.endsWith("/cart/items")
      ).length,
      1
    );
    assert.deepEqual(writes, [
      { productId: "123", skuId: "sku-green", quantity: 1, keepExisting: true },
    ]);
    await browser.navigate(
      "/mall/commerce/cart",
      "document.querySelector('[aria-label=\"购物车结算\"] a')"
    );
    await browser.tap("article:nth-of-type(2) input[type=radio]");
    const checkout = await browser.evaluate(
      'document.querySelector(\'[aria-label="购物车结算"] a\').getAttribute("href")'
    );
    assert.ok(
      checkout.includes("productId=123") &&
        checkout.includes("skuId=sku-green") &&
        checkout.includes("quantity=1")
    );
    await browser.tap('[aria-label="购物车结算"] a');
    await clickText("button", "试算应付金额");
    await browser.wait(
      'document.querySelector(\'[aria-label="正式人民币结算"]\')?.innerText.includes("确认金额并创建订单")'
    );
    assert.ok(
      await browser.evaluate(
        'document.querySelector(\'[aria-label="正式人民币结算"]\').innerText.includes("15.99")'
      )
    );

    // 实际浏览器检查 PC/窄屏界面、Esc 和丢响应后只查询；接口响应为隔离 UI 夹具。
    simEnabled = true;
    await browser.resize(1440, 900);
    await browser.navigate(
      "/mall/commerce/123?skuId=sku-blue",
      byText("a", "立即购买")
    );
    await clickText("a", "立即购买");
    await browser.wait(
      'Boolean(document.querySelector("main h1")?.textContent === "确认订单")'
    );
    await browser.wait(
      `${byText("button", "确认金额并提交订单")}?.disabled === false`
    );
    const noOverflow =
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1";
    for (const width of [1440, 1024, 768, 390, 320]) {
      await browser.resize(width, 900);
      assert.equal(
        await browser.evaluate(noOverflow),
        true,
        `确认订单 ${width}px 无页面溢出`
      );
    }
    await clickText("button", "确认金额并提交订单");
    await browser.wait(`${byText("button", "确认支付 ¥5,999.00")}?.disabled === false`);
    await clickText("button", "确认支付 ¥5,999.00");
    await browser.wait(
      'document.querySelector("dialog[open] input[type=password]")'
    );
    await browser.click("dialog[open] input[type=password]");
    await browser.type("000001");
    await browser.key("Escape");
    await browser.wait('!document.querySelector("dialog[open]")');
    assert.equal(simConfirmCalls, 0);
    await clickText("button", "确认支付 ¥5,999.00");
    await browser.wait('document.querySelector("dialog[open] input[type=password]")');
    assert.equal(
      await browser.evaluate(
        'document.querySelector("dialog[open] input").value'
      ),
      ""
    );
    await browser.click("dialog[open] input[type=password]");
    await browser.type("000001");
    await clickText("dialog[open] button", "提交付款");
    await browser.wait('document.body.innerText.includes("支付成功")');
    await browser.navigate(
      "/mall/simulation/payment/SIMPAY-TEST",
      'document.body.innerText.includes("支付成功")'
    );
    assert.equal(simConfirmCalls, 1);
    assert.equal(
      await browser.evaluate(
        'JSON.stringify({ ...localStorage, ...sessionStorage }).includes("000001")'
      ),
      false
    );
    assert.equal(await browser.evaluate(noOverflow), true);
    await browser.resize(1024, 900);
    // 未审核账号通过个人中心直达时也必须先核验店主资格。
    await browser.navigate(
      "/account/center?menu=sim_merchant_orders",
      'document.body.innerText.includes("已审核店主才可处理")'
    );
    simShop = true;
    await browser.navigate(
      "/account/center?menu=merchant_orders",
      'document.body.innerText.includes("响应式夹具店铺")'
    );
    assert.equal(await browser.evaluate(`Boolean(${byText("button, a", "本店交易")})`), false);
    await clickText("nav button", "我的订单");
    await clickText("nav button", "商家订单");
    await browser.wait(byText("button", "查看履约"));
    assert.equal(await browser.evaluate("location.pathname + location.search"), "/account/center?menu=sim_merchant_orders");
    for (const width of [1440, 1024, 768, 390, 320]) {
      await browser.resize(width, 900);
      assert.equal(await browser.evaluate(noOverflow), true);
    }
    await browser.resize(1024, 900);
    await browser.navigate(
      "/mall/simulation/merchant",
      byText("button", "查看履约")
    );
    for (const orderId of ["SIMPACKED", "SIMCONFLICT"])
      await browser.click(`input[aria-label="选择打包 ${orderId}"]`);
    await clickText("button", "批量确认打包（2/20）");
    await browser.wait(
      "document.querySelector('[aria-label=\"批量打包结果\"]')?.children.length === 2"
    );
    assert.deepEqual(simPackCalls, ["SIMPACKED", "SIMCONFLICT"]);
    assert.equal(
      await browser.evaluate(
        'document.body.innerText.includes("成功：已打包") && document.body.innerText.includes("订单状态已变化")'
      ),
      true
    );
    await clickText("button", "下一页");
    await browser.wait(
      'document.body.innerText.includes("本页暂无符合条件的记录")'
    );
    await clickText("button", "返回首页");
    await browser.wait(byText("button", "查看履约"));
    simShop = false;
    simEnabled = false;
    await browser.resize(390, 900); // 后续既有栏目导航、筛选及软键盘验证使用手机布局。

    productState = "error";
    await browser.navigate(
      "/mall/commerce",
      'document.body.innerText.includes("重试读取商品")'
    );
    productState = "empty";
    await clickText("button", "重试读取商品");
    await browser.wait('document.body.innerText.includes("暂无已上架商品")');
    productState = "ready";

    await browser.navigate(
      "/crawler?menu=crawler_tasks",
      'document.body.innerText.includes("测试采集任务")'
    );
    await browser.wait('document.body.innerText.includes("测试采集任务")');
    assert.equal(
      await browser.evaluate(
        "Boolean(document.querySelector('[data-mobile-primary=\"true\"]'))"
      ),
      true
    );
    await clickText("button", "栏目导航");
    assert.equal(
      await browser.evaluate(
        'Boolean(document.querySelector(\'[role="dialog"][aria-label="栏目导航"]\'))'
      ),
      true
    );
    await browser.key("Escape");

    await browser.navigate(
      "/operation?menu=mall_commerce_attributes",
      'document.body.innerText.includes("筛选商品属性")'
    );
    await clickText("button", "筛选商品属性");
    await browser.click("#hg-attribute-filter-groupCode");
    await browser.wait(
      'document.querySelectorAll("[role=dialog]").length === 2'
    );
    await browser.key("Escape");
    await browser.wait(
      'document.querySelectorAll("[role=dialog]").length === 1'
    );
    assert.equal(
      await browser.evaluate("document.documentElement.style.overflow"),
      "hidden"
    );
    await browser.key("Escape");
    await browser.wait('!document.querySelector("[role=dialog]")');
    assert.equal(
      await browser.evaluate("document.documentElement.style.overflow"),
      ""
    );

    await browser.navigate(
      "/bilibili/douga",
      'document.body.innerText.includes("响应式视频 10")'
    );
    const columns = await browser.evaluate(
      `getComputedStyle(document.querySelector('div[class^="_videoGrid_"]')).gridTemplateColumns.split(" ").length`
    );
    assert.equal(columns, 2);
    await browser.evaluate(
      "window.scrollTo(0, document.documentElement.scrollHeight)"
    );
    await browser.wait('document.body.innerText.includes("响应式视频 12")');
    assert.equal(
      await browser.evaluate(
        'document.body.innerText.includes("响应式视频 1")'
      ),
      true
    );
    assert.equal(
      browser.calls.filter(({ path }) => path === "/api/v1/video_upload/list")
        .length,
      2
    );

    await browser.navigate(
      "/test?menu=image_picker",
      'document.querySelector(\'input[type="file"]\')?.accept.includes("image/png")'
    );
    await browser.evaluate(`new Promise(resolve => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 720;
    const context = canvas.getContext("2d");
    context.fillStyle = "#174997";
    context.fillRect(0, 0, 720, 720);
    canvas.toBlob(blob => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], "responsive-crop.png", { type: "image/png" }));
      const input = document.querySelector('input[type="file"]');
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      resolve(true);
    }, "image/png");
  })`);
    const crop = 'dialog[open] [aria-label^="图片编辑区域"]';
    await browser.wait(`document.querySelector(${JSON.stringify(crop)})`);
    const midpoint = await browser.evaluate(`(() => {
    const panel = document.querySelector(${JSON.stringify(crop)});
    panel.scrollIntoView({ block: "center" });
    const { x, y, width, height } = panel.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  })()`);
    const fingers = (distance) => [
      { x: midpoint.x - distance, y: midpoint.y, id: 1 },
      { x: midpoint.x + distance, y: midpoint.y, id: 2 },
    ];
    await browser.touch("touchStart", fingers(20));
    await browser.touch("touchMove", fingers(34));
    await browser.touch("touchEnd");
    await browser.wait(
      `parseInt(document.querySelector("dialog[open] output").innerText, 10) > 100`
    );
    await clickText("dialog[open] button", "确认图片");
    await browser.wait(
      'document.querySelector(\'[aria-label="导出结果"] h3\')?.innerText.includes("1 张")'
    );
    assert.equal(
      await browser.evaluate("document.documentElement.style.overflow"),
      ""
    );

    // 可视区域 API 的键盘变化；真实系统键盘另走 Safari 验收。
    await browser.navigate(
      "/login",
      "Boolean(document.querySelector('input[type=password]'))"
    );
    const keyboard = await browser.evaluate(`new Promise(resolve => {
    const viewport = window.visualViewport;
    document.querySelector('input[type=password]').focus();
    Object.defineProperty(viewport, "height", { value: 480, configurable: true });
    viewport.dispatchEvent(new Event("resize"));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const result = { keyboard: document.documentElement.dataset.hgKeyboard, height: getComputedStyle(document.activeElement).fontSize };
      document.activeElement.blur();
      delete viewport.height;
      viewport.dispatchEvent(new Event("resize"));
      resolve(result);
    }));
  })`);
    assert.deepEqual(keyboard, { keyboard: "open", height: "16px" });
    await browser.navigate(
      "/products?__guest",
      'location.pathname === "/login"'
    );
    assert.equal(await browser.evaluate("location.pathname"), "/login");
    assert.deepEqual(browser.exceptions, []);
  } finally {
    await browser.close();
  }

  const guest = await hgOpenBrowser(build);
  try {
    guest.access(false);
    await guest.resize(390, 844);
    await guest.navigate(
      "/operation",
      'document.querySelector("[role=alert] h1")?.textContent === "403"'
    );
    await guest.click(drawer);
    assert.equal(
      await guest.evaluate(
        'Boolean(document.querySelector(\'[aria-label="全部栏目"] a[href="/operation"]\'))'
      ),
      false
    );
    assert.equal(
      await guest.evaluate(
        'Boolean(document.querySelector(\'[aria-label="全部栏目"] a[href="/crawler"]\'))'
      ),
      false
    );
  } finally {
    await guest.close();
  }
  console.log(
    "通过：三端与桌面导航、嵌套滚动锁、商城筛选和 SKU、加购与报价、结算响应式 / PIN / 失联查证、空态和重试、采集卡片、视频流、触屏裁剪、可视键盘及 IAM 负向场景。"
  );
}

/** 单独验证 debug 收银台，复用签名请求、真实路由及断线夹具，不访问任何支付机构。 */
async function hgCashierInteractions() {
  simEnabled = true;
  const pay = "确认支付 ¥5,999.00"; // 固定夹具的权威价格。
  const pin = 'dialog[open] input[type="password"]'; // 仅 MLC 银行卡可见。
  const choose = async (code) => {
    const selector = `input[value="${code}"]`; // 将目标滚到可视区中部，避开移动端固定导航。
    await browser.evaluate(`document.querySelector('${selector}').scrollIntoView({ block: "center", behavior: "instant" })`);
    await browser.tap(selector);
    await browser.wait(`document.querySelector('${selector}').checked`);
  };
  try {
    await browser.resize(1440, 900);
    await browser.navigate("/mall/commerce/cart", byText("a", "去结算"));
    const checkout = await browser.evaluate(`${byText("a", "去结算")}.getAttribute("href")`);
    assert.ok(checkout.includes("productId=123") && checkout.includes("skuId=sku-blue") && checkout.includes("quantity=1"));
    await clickText("a", "去结算");
    await browser.wait(`${byText("button", "确认金额并提交订单")}?.disabled === false`);
    await clickText("button", "确认金额并提交订单");
    await browser.wait(`${byText("button", pay)}?.disabled === false`);
    assert.deepEqual(await browser.evaluate(`Array.from(document.querySelectorAll('input[name="paymentChannel"]'), node => node.value)`),
      hgCashierChannels.map(({ code }) => code));
    for (const width of [1440, 1024, 1023, 768, 767, 390, 320]) {
      await browser.resize(width, 900);
      assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"), true, `收银台 ${width}px 溢出`);
    }
    for (const { code } of hgCashierChannels.slice(1)) {
      await choose(code);
      await browser.wait(`${byText("button", "暂不可支付")}?.disabled === true`);
      assert.equal(await browser.evaluate(`document.querySelector('input[type="password"]') === null`), true);
    }
    assert.equal(browser.calls.filter(({ method, path }) => method === "POST" && path.includes("/payments/")).length, 0);
    await choose("MLC_BANK_CARD");
    await clickText("button", pay);
    await browser.wait(`document.querySelector('${pin}')`);
    await browser.type("000001");
    await browser.key("Escape");
    await browser.wait('!document.querySelector("dialog[open]")');
    assert.equal(simConfirmCalls, 0);
    await clickText("button", pay);
    await browser.wait(`document.querySelector('${pin}')?.value === ""`);
    await browser.type("000001");
    await clickText("dialog[open] button", "提交付款");
    await browser.wait('document.body.innerText.includes("支付成功")');
    await browser.navigate("/mall/simulation/payment/SIMPAY-TEST", 'document.body.innerText.includes("付款方式：MLC 银行卡")');
    assert.equal(simConfirmCalls, 1);
    assert.equal(await browser.evaluate('JSON.stringify({...sessionStorage, ...localStorage}).includes("000001")'), false);
    await browser.resize(1440, 900);
    await browser.navigate("/operation?menu=mall_payment_reconcile", 'document.body.innerText.includes("PAYMENT_LEDGER")');
    assert.equal(await browser.evaluate('document.body.innerText.includes("银联支付")'), true);
    await clickText("button", "下一页");
    await browser.wait('document.body.innerText.includes("本页暂无待核对异常")');
    await clickText("button", "返回首页");
    await browser.wait('document.body.innerText.includes("PAYMENT_LEDGER")');
    assert.equal(browser.calls.filter(({ path, method }) => path.endsWith("/ops/reconcile/cases") && method !== "GET").length, 0);
    assert.deepEqual(browser.exceptions, []);
    console.log("通过：购物车 SKU、报价下单、收银台 7 档宽度、五种方式、占位保护、关闭清空、提交断线补读、结果页及只读对账翻页。");
  } catch (error) {
    console.error("收银台检查位置", browser.calls.slice(-5), browser.exceptions);
    throw error;
  } finally {
    await browser.close();
  }
}

if (live) await hgBuyerAgainstGo();
else if (process.argv.includes("--cashier")) await hgCashierInteractions();
else await hgFixtureInteractions();

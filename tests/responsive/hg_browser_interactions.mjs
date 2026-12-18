import assert from "node:assert/strict";
import { hgOpenBrowser } from "./hg_browser_fixture.mjs";

const build = process.argv[2];
assert.ok(build, "传入预发布构建目录");
const cart = new Map([["sku-blue", 1]]); // 本次浏览器的隔离购物车，便于验证提交与结算使用同一规格。
const writes = [];
let productState = "ready"; // 商品请求可分别注入失败、空列表和成功。
const browser = await hgOpenBrowser(build, {
  api(url, request) {
    if (url.pathname === "/api/v1/commerce/products") {
      if (productState === "error") return { status: 503, message: "夹具：商品列表暂不可用" };
      if (productState === "empty") return { result: { list: [], hasMore: false } };
    }
    if (url.pathname === "/api/v1/commerce/cart/items") {
      if (request.method === "POST") {
        const entry = JSON.parse(request.postData);
        writes.push(entry);
        if (entry.quantity > 0) cart.set(entry.skuId, entry.quantity);
        else cart.delete(entry.skuId);
        return { result: {} };
      }
      return { result: [...cart].map(([skuId, quantity]) => ({
        skuId, quantity, productId: "123", title: "响应式商品 123", productType: "PHYSICAL",
        priceCent: 1599, available: true, specs: { color: skuId === "sku-green" ? "绿色" : "蓝色" },
      })) };
    }
    if (url.pathname === "/api/v1/commerce/checkout/preview") {
      const order = JSON.parse(request.postData);
      return { result: { totalCent: 1599 * order.quantity, redeemCoins: 0 } };
    }
    return undefined;
  },
});
const shopTabs = 'nav[aria-label="手机主导航"]';
const drawer = '[aria-label="打开导航"]';
const byText = (selector, text) => `Array.from(document.querySelectorAll(${JSON.stringify(selector)}))
  .find(node => node.textContent.trim() === ${JSON.stringify(text)})`;
const clickText = async (selector, text) => {
  await browser.wait(byText(selector, text));
  await browser.evaluate(`(() => {
    ${byText(selector, text)}.setAttribute("data-responsive-click", "true");
  })()`);
  await browser.click('[data-responsive-click="true"]');
  await browser.evaluate('document.querySelector("[data-responsive-click]")?.removeAttribute("data-responsive-click")');
};

try {
  await browser.resize(1440, 900);
  await browser.navigate("/mall/commerce", 'document.querySelector(\'main[aria-label="人民币商品目录"]\')');
  await browser.wait('document.querySelector(\'a[href="/mall/commerce/123"]\')');
  assert.equal(await browser.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(shopTabs)})).display`), "none");
  assert.equal(await browser.evaluate('document.querySelectorAll(\'header a[href="/operation"]\')[0]?.getClientRects().length'), 1);
  await browser.click('header a[href="/operation"]');
  await browser.wait('location.pathname === "/operation" && document.querySelector("nav[aria-label=栏目导航]")?.getClientRects().length');
  await browser.click('header a[href="/products"]');
  await browser.wait('location.pathname === "/products" && document.body.innerText.includes("响应式商品 123")');
  await browser.navigate("/mall/commerce", 'document.querySelector(\'a[href="/mall/commerce/123"]\')');
  const desktopCounts = browser.requests.length; // 切换布局时不再加载商品、类目和 IAM 快照。
  for (const [width, padding, mode] of [[767, "12px", "mobile"], [768, "20px", "tablet"], [1024, "24px", "desktop"]]) {
    await browser.resize(width, 844);
    const measured = await browser.evaluate(`({
      padding: getComputedStyle(document.documentElement).getPropertyValue("--hg-page-padding").trim(),
      tab: getComputedStyle(document.querySelector(${JSON.stringify(shopTabs)})).display !== "none",
      drawer: document.querySelector(${JSON.stringify(drawer)}).getClientRects().length > 0,
    })`);
    assert.deepEqual(measured, { padding, tab: mode === "mobile", drawer: mode !== "desktop" });
  }
  assert.equal(browser.requests.length, desktopCounts);

  await browser.resize(390, 844);
  await browser.click(drawer);
  await browser.wait('document.querySelector(\'[role="dialog"][aria-label="站点导航"]\')');
  assert.equal(await browser.evaluate("document.documentElement.style.overflow"), "hidden");
  await browser.key("Escape");
  await browser.wait('!document.querySelector(\'[role="dialog"][aria-label="站点导航"]\')');
  assert.equal(await browser.evaluate("document.documentElement.style.overflow"), "");
  assert.equal(await browser.evaluate("document.activeElement.getAttribute('aria-label')"), "打开导航");
  await browser.tap(drawer);
  await browser.wait('document.querySelector(\'[role="dialog"][aria-label="站点导航"]\')');
  await browser.resize(1024, 900);
  await browser.wait('!document.querySelector(\'[role="dialog"][aria-label="站点导航"]\')');
  assert.equal(await browser.evaluate("document.documentElement.style.overflow"), "");
  await browser.resize(390, 844);

  await clickText("button", "类目与筛选");
  assert.equal(await browser.evaluate(`document.querySelector('[aria-label="类目与筛选"][role="dialog"]')
    .parentElement.dataset.mobileMode`), "bottom-sheet");
  await clickText('[role="dialog"] button', "数码产品");
  await clickText('[role="dialog"] button', "完成");
  await browser.wait('!document.querySelector(\'[role="dialog"]\')');
  await browser.wait('document.querySelector(\'a[href="/mall/commerce/123"]\')');
  await browser.click('a[href="/mall/commerce/123"]');
  await browser.wait(`location.pathname === "/mall/commerce/123" &&
    document.querySelector('[aria-label="人民币商品详情"]')?.innerText.includes("响应式商品 123")`);
  assert.equal(await browser.evaluate(`Boolean(document.querySelector(${JSON.stringify(shopTabs)}))`), false);
  await clickText("button", "已选：蓝色");
  await clickText('[role="dialog"] button', "绿色");
  await clickText('[role="dialog"] button', "完成");
  await browser.wait('document.body.innerText.includes("已选：绿色")');
  await browser.resize(820, 1180, true);
  assert.equal(await browser.evaluate('document.body.innerText.includes("已选：绿色")'), true);
  await browser.resize(844, 390, true);
  assert.equal(await browser.evaluate('document.body.innerText.includes("已选：绿色")'), true);
  await browser.resize(390, 844);
  await clickText('[aria-label="快捷购买"] button', "加入购物车");
  await browser.wait('document.body.innerText.includes("已加入购物车")');
  assert.equal(browser.calls.filter(({ method, path }) => method === "POST" && path.endsWith("/cart/items")).length, 1);
  assert.deepEqual(writes, [{ productId: "123", skuId: "sku-green", quantity: 1, keepExisting: true }]);
  await browser.navigate("/mall/commerce/cart", 'document.querySelector(\'[aria-label="购物车结算"] a\')');
  await browser.tap('article:nth-of-type(2) input[type=radio]');
  const checkout = await browser.evaluate('document.querySelector(\'[aria-label="购物车结算"] a\').getAttribute("href")');
  assert.ok(checkout.includes("productId=123") && checkout.includes("skuId=sku-green") && checkout.includes("quantity=1"));
  await browser.tap('[aria-label="购物车结算"] a');
  await clickText("button", "试算应付金额");
  await browser.wait('document.querySelector(\'[aria-label="正式人民币结算"]\')?.innerText.includes("确认金额并创建订单")');
  assert.ok(await browser.evaluate('document.querySelector(\'[aria-label="正式人民币结算"]\').innerText.includes("15.99")'));

  productState = "error";
  await browser.navigate("/mall/commerce", 'document.body.innerText.includes("重试读取商品")');
  productState = "empty";
  await clickText("button", "重试读取商品");
  await browser.wait('document.body.innerText.includes("暂无已上架商品")');
  productState = "ready";

  await browser.navigate("/crawler?menu=crawler_tasks", 'document.body.innerText.includes("测试采集任务")');
  await browser.wait('document.body.innerText.includes("测试采集任务")');
  assert.equal(await browser.evaluate('Boolean(document.querySelector(\'[data-mobile-primary="true"]\'))'), true);
  await clickText("button", "栏目导航");
  assert.equal(await browser.evaluate('Boolean(document.querySelector(\'[role="dialog"][aria-label="栏目导航"]\'))'), true);
  await browser.key("Escape");

  await browser.navigate("/operation?menu=mall_commerce_attributes", 'document.body.innerText.includes("筛选商品属性")');
  await clickText("button", "筛选商品属性");
  await browser.click("#hg-attribute-filter-groupCode");
  await browser.wait('document.querySelectorAll("[role=dialog]").length === 2');
  await browser.key("Escape");
  await browser.wait('document.querySelectorAll("[role=dialog]").length === 1');
  assert.equal(await browser.evaluate("document.documentElement.style.overflow"), "hidden");
  await browser.key("Escape");
  await browser.wait('!document.querySelector("[role=dialog]")');
  assert.equal(await browser.evaluate("document.documentElement.style.overflow"), "");

  await browser.navigate("/bilibili/douga", 'document.body.innerText.includes("响应式视频 10")');
  const columns = await browser.evaluate(`getComputedStyle(document.querySelector('div[class^="_videoGrid_"]')).gridTemplateColumns.split(" ").length`);
  assert.equal(columns, 2);
  await browser.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)");
  await browser.wait('document.body.innerText.includes("响应式视频 12")');
  assert.equal(await browser.evaluate('document.body.innerText.includes("响应式视频 1")'), true);
  assert.equal(browser.calls.filter(({ path }) => path === "/api/v1/video_upload/list").length, 2);

  await browser.navigate("/test?menu=image_picker", 'document.querySelector(\'input[type="file"]\')?.accept.includes("image/png")');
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
  await browser.wait(`parseInt(document.querySelector("dialog[open] output").innerText, 10) > 100`);
  await clickText("dialog[open] button", "确认图片");
  await browser.wait('document.querySelector(\'[aria-label="导出结果"] h3\')?.innerText.includes("1 张")');
  assert.equal(await browser.evaluate("document.documentElement.style.overflow"), "");

  // 模拟可视区域 API 的键盘变化；真实系统键盘另走 Safari 验收。
  await browser.navigate("/login", "Boolean(document.querySelector('input[type=password]'))");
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
  await browser.navigate("/products?__guest", 'location.pathname === "/login"');
  assert.equal(await browser.evaluate('location.pathname'), "/login");
  assert.deepEqual(browser.exceptions, []);
} finally {
  await browser.close();
}

const guest = await hgOpenBrowser(build);
try {
  guest.access(false);
  await guest.resize(390, 844);
  await guest.navigate("/operation", 'document.querySelector("[role=alert] h1")?.textContent === "403"');
  await guest.click(drawer);
  assert.equal(await guest.evaluate('Boolean(document.querySelector(\'[aria-label="全部栏目"] a[href="/operation"]\'))'), false);
  assert.equal(await guest.evaluate('Boolean(document.querySelector(\'[aria-label="全部栏目"] a[href="/crawler"]\'))'), false);
} finally {
  await guest.close();
}
console.log("通过：三端与桌面导航、嵌套滚动锁、商城筛选和 SKU、加购与报价、空态和重试、采集卡片、视频流、触屏裁剪、可视键盘及 IAM 负向场景。");

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hgOpenBrowser } from "./hg_browser_fixture.mjs";

const hgDirectory = process.argv[2]; // npm run build:pre 对应的静态目录。
assert.ok(hgDirectory, "传入预发布构建目录");
const hgAudit = process.argv.includes("--audit"); // 基线只采样证据，不应用新 UI 断言。
const hgWidths = [320, 375, 390, 430, 480, 767, 768, 820, 1024, 1280, 1440, 1920, 2560];
const hgRouter = readFileSync(new URL("../../src/modules/router/hg_router.jsx", import.meta.url), "utf8");
const hgPaths = readFileSync(new URL("../../src/components/hg_navigation/hg_route_path.jsx", import.meta.url), "utf8");
const hgPathsByKey = new Map([...hgPaths.matchAll(/^\s+(\w+): "(\/[^"]*)"/gm)].map(([, key, path]) => [key, path]));
const hgRouteKeys = new Set([...hgRouter.matchAll(/path:\s*ROUTE_PATH\.(\w+)/g)].map((match) => match[1]));
hgRouteKeys.add("SCAN"); // 平级 HTML 入口并非 createBrowserRouter 的子路由。
const hgRoutes = [...hgRouteKeys].map((key) => hgPathsByKey.get(key).replace(/:(\w+)/g, (_, param) => {
  if (param === "contentType") return "video";
  if (["userId", "uid"].includes(param)) return "responsive-fixture";
  return "123";
}));
hgRoutes.push("/bilibili/content/channel/123"); // 同一路由的频道视图布局不同。
if (process.argv.includes("--menus")) {
  const hgSrc = (path) => readFileSync(new URL(`../../src/modules/pages/${path}`, import.meta.url), "utf8");
  const hgPageMap = (path) => [...(hgSrc(path).match(/const PAGE_MAP = \{([\s\S]*?)^\};/m)?.[1] || "")
    .matchAll(/^\s{2}(\w+):/gm)].map((match) => match[1]);
  for (const [base, source] of [
    ["/operation", "operation_management/hg_operation_management_page.jsx"],
    ["/crawler", "crawler_platform/hg_crawler_platform_page.jsx"],
    ["/test", "practice_test/hg_test_module_page.jsx"],
  ]) {
    for (const key of hgPageMap(source)) hgRoutes.push(`${base}?menu=${key}`);
  }
  for (const [base, source, constant] of [
    ["/account/center", "user/user_center/hg_user_center_vm.jsx", "USER_CENTER_MENU_KEYS"],
    ["/account/setting", "user/edit_user_info/hg_edit_user_page_vm.jsx", "MENU_KEYS"],
    ["/personal/center", "personal_center/hg_content_center_vm.jsx", "MENU_KEY"],
  ]) {
    const keys = hgSrc(source).split(`const ${constant} = {`)[1].split("};")[0];
    for (const [, key] of keys.matchAll(/^\s+\w+: "([\w_]+)"/gm)) {
      if (["scan", "order"].includes(key)) continue; // 扫描已单测独立入口；order 为不可跳转的导航分组。
      hgRoutes.push(`${base}?menu=${key}`);
    }
  }
  // 同一结算路由用 query 区分买家试算和商家发货列表，不能只测默认订单页。
  hgRoutes.push("/mall/commerce/checkout?productId=123&skuId=sku-blue&quantity=1", "/mall/commerce/checkout?view=seller");
}

const hgBrowser = await hgOpenBrowser(hgDirectory);
const hgFailures = [];
const hgDesktop = {};
try {
  for (const path of hgRoutes) {
    await hgBrowser.resize(1440, 900);
    const hgBeforeErrors = hgBrowser.exceptions.length;
    try {
      await hgBrowser.navigate(path);
      if (/^\/(operation|crawler)(\?|$)/.test(path)) {
        await hgBrowser.wait('Boolean(document.querySelector("[class*=operationContainer], [class*=_platform_]"))');
      }
      hgDesktop[path] = await hgBrowser.evaluate(`({
        title: document.querySelector("main h1, h1, h2, form")?.textContent?.trim().slice(0, 65) || "",
        mainWidth: Math.round(document.querySelector("main")?.getBoundingClientRect().width || 0),
      })`);
      if (hgDesktop[path].title === "Unexpected Application Error!") {
        const error = await hgBrowser.evaluate('document.querySelector("#root h3")?.textContent');
        throw new Error(error || "路由渲染失败");
      }
      const hgRouteFailure = await hgBrowser.evaluate('Boolean(document.querySelector("[data-hg-route-failure]"))');
      if (hgRouteFailure) throw new Error("路由呈现加载失败页");
      const hgForbidden = await hgBrowser.evaluate('document.querySelector("main [role=alert] h1")?.textContent === "403"');
      if (hgForbidden) throw new Error("夹具缺少路由准入授权");
      const offsets = [];
      for (const width of hgWidths) {
        const height = width < 768 ? 844 : 900;
        await hgBrowser.resize(width, height);
        const measured = await hgBrowser.evaluate(`(() => {
          if (document.querySelector("[data-hg-route-failure]") ||
              document.querySelector("#root h2")?.textContent === "Unexpected Application Error!") {
            return { error: document.querySelector("#root h3")?.textContent || "路由渲染失败" };
          }
          const root = document.documentElement;
          const width = Math.min(root.clientWidth, ${width});
          const content = [...document.querySelectorAll("main, [class*=contentWrapper]")].find(node =>
            node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1);
          const candidates = (root.scrollWidth > width + 1 || content) ? [...document.querySelectorAll("#root *")]
            .filter(node => node.getBoundingClientRect().right > width + 1 && node.getBoundingClientRect().width > 0)
            .slice(0, 6).map(node => (node.getAttribute("class") || node.tagName).split(" ")[0]) : [];
          return { root: root.scrollWidth - width, content: content ? content.scrollWidth - content.clientWidth : 0, candidates };
        })()`);
        if (measured.error) throw new Error(measured.error);
        if (measured.root > 1 || measured.content > 1) offsets.push({ width, ...measured });
      }
      if (offsets.length) hgFailures.push({ path, offsets });
      for (const exception of hgBrowser.exceptions.slice(hgBeforeErrors)) hgFailures.push({ path, exception });
    } catch (error) {
      hgFailures.push({ path, error: error.message.split("\n")[0] });
    }
  }
} finally {
  await hgBrowser.close();
}
console.log(JSON.stringify({ routes: hgRoutes.length, widths: hgWidths, desktop: hgDesktop, failures: hgFailures, exceptions: hgBrowser.exceptions }, null, 2));
if (!hgAudit) {
  assert.deepEqual(hgBrowser.exceptions, [], "路由不得抛出未捕获异常");
  assert.deepEqual(hgFailures, [], "全部路由与宽度不得出现页面级横向溢出");
}

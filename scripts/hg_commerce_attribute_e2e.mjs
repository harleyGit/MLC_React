import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// 由 Go 路由验收进程传入临时令牌与签名配置；只接受环回测试地址，不读取真实本地账号。
const root = fileURLToPath(new URL("../", import.meta.url));
const temp = await mkdtemp(join(process.env.MLC_COMMERCE_TEST_TEMP || tmpdir(), "commerce-attribute-e2e-"));
const { createServer, normalizePath } = await import(new URL("../node_modules/vite/dist/node/index.js", import.meta.url));
const { default: react } = await import(`${root}/node_modules/@vitejs/plugin-react-swc/index.js`);
const entry = normalizePath(join(root, "__attribute_authenticated.jsx")); // 与 Vite 规范化后的 ID 一致。
const source = `
import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import Operation from "/src/modules/pages/operation_management/hg_operation_management_page.jsx";
import TemplateEditor from "/src/modules/pages/mall/hg_commerce_template_editor.jsx";
import MerchantPublish from "/src/modules/pages/mall/hg_merchant_publish_page.jsx";
import Catalog from "/src/modules/pages/mall/hg_commerce_catalog_page.jsx";
import { HGIAMContext } from "/src/modules/iam/hg_iam_provider.jsx";
import { TOKEN_KEY } from "/src/modules/auth/hg_auth";
import { ROUTE_PATH } from "/src/components/hg_navigation/hg_route_path";
import { hgBuildSubMenuUrl } from "/src/components/hg_navigation/hg_sub_nav";
import HGThemeUtils from "/src/utils/HGThemeUtils.jsx";
import "/src/index.css";
const scenario = new URLSearchParams(location.search).get("scenario") ?? "attributes";
const { token, snapshot, fixture } = await fetch("/__attribute-session?scenario=" + scenario).then(r => r.json());
localStorage.setItem(TOKEN_KEY, token);
const initial = hgBuildSubMenuUrl(ROUTE_PATH.OPERATION_MANAGEMENT, "mall_commerce_attributes");
function Page() {
  const location = useLocation();
  const navigate = useNavigate();
  return <HGIAMContext.Provider value={{ status:"ready", snapshot }}>
    <Operation location={location} navigate={navigate} pageNavigator={{ back: (fallback) => navigate(fallback), returnTo: navigate }} />
  </HGIAMContext.Provider>;
}
HGThemeUtils.applyTheme();
const content = {
  attributes: <Page />,
  template: <TemplateEditor hgCategory={{ categoryId: fixture.categoryId, name: fixture.categoryName }} />,
  merchant: <MerchantPublish hgMerchant={{ merchantId: fixture.merchantId, status: 1 }} />,
  buyer: <Catalog />,
};
createRoot(document.querySelector("#root")).render(<MemoryRouter initialEntries={[initial]}>{content[scenario]}</MemoryRouter>);
`;
const api = new URL(process.env.MLC_ATTRIBUTE_TEST_API);
assert.equal(api.protocol, "http:");
assert.equal(api.hostname, "127.0.0.1");
const fixture = JSON.parse(process.env.MLC_ATTRIBUTE_TEST_SCENARIO);
const sessions = new Map([
  ["attributes", process.env.MLC_ATTRIBUTE_TEST_TOKEN],
  ["template", process.env.MLC_ATTRIBUTE_TEST_TOKEN],
  ["merchant", process.env.MLC_ATTRIBUTE_TEST_SELLER],
  ["buyer", process.env.MLC_ATTRIBUTE_TEST_BUYER],
]);
assert([...sessions.values()].every(Boolean), "三个隔离会话必须由 Go 夹具签发");
const vite = await createServer({
  root, configFile: false, envDir: false, appType: "custom", mode: "debug", logLevel: "error",
  cacheDir: `${temp}/attribute-auth-vite`,
  server: { host: "127.0.0.1", port: 0, strictPort: true, hmr: false, watch: null,
    proxy: { "/api/v1/commerce": { target: api.origin, changeOrigin: true } } },
  plugins: [react(), {
    name: "attribute-authenticated-ui",
    resolveId(id) { if (id === "/__attribute_authenticated.jsx") return entry; },
    load(id) { if (id === entry) return source; },
    configureServer(server) { server.middlewares.use(async (req, res, next) => {
      const request = new URL(req.url, "http://127.0.0.1");
      if (request.pathname === "/__attribute-session") {
        const scenario = request.searchParams.get("scenario");
        const token = sessions.get(scenario);
        if (!token) { res.statusCode = 404; res.end(); return; }
        const snapshot = scenario === "attributes" ? JSON.parse(process.env.MLC_ATTRIBUTE_TEST_VIEW) : null;
        res.setHeader("content-type", "application/json");
        res.setHeader("cache-control", "no-store");
        res.end(JSON.stringify({ token, snapshot, fixture }));
        return;
      }
      if (request.pathname !== "/__attribute-ui") return next();
      res.setHeader("content-type", "text/html;charset=utf-8");
      res.end(await server.transformIndexHtml(req.url, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/__attribute_authenticated.jsx"></script></html>`));
    }); },
  }],
});
await vite.listen(0);
const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
const profile = await mkdtemp(`${temp}/attribute-chrome-`);
const chromePath = process.env.MLC_COMMERCE_TEST_CHROME ||
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "chromium");
const chrome = spawn(chromePath, [
  "--headless=new", "--remote-debugging-port=0", "--disable-background-networking", "--no-first-run", `--user-data-dir=${profile}`, "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });
let ws;
let scenarioError;
try {
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome 启动超时")), 8000);
    chrome.on("error", reject);
    chrome.stderr.on("data", (buf) => {
      const match = /DevTools listening on ws:\/\/([^/\s]+)/.exec(buf.toString());
      if (match) { clearTimeout(timer); resolve(`http://${match[1]}`); }
    });
  });
  const targets = await fetch(`${endpoint}/json/list`).then((r) => r.json());
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, { once: true }); ws.addEventListener("error", reject, { once: true }); });
  const responses = new Map();
  const navigation = new Map(); // 按 Chrome loader ID 保存已加载事件或本次导航的等待回调。
  const failures = [];
  let count = 0;
  ws.addEventListener("message", (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.method === "Runtime.exceptionThrown") failures.push(msg.params.exceptionDetails.text);
    if (msg.method === "Page.lifecycleEvent" && msg.params.name === "load") {
      const loader = msg.params.loaderId;
      navigation.get(loader)?.();
      navigation.set(loader, null);
    }
    if (msg.method === "Network.responseReceived") {
      const { url, status } = msg.params.response;
      if (url.includes("/api/v1/commerce/") && status >= 400) failures.push(`${new URL(url).pathname}: ${status}`);
    }
    responses.get(msg.id)?.(msg);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++count;
    const timer = setTimeout(() => reject(new Error(`CDP ${method} 超时`)), 11000);
    responses.set(id, (msg) => { clearTimeout(timer); responses.delete(id); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const wait = async (expr) => {
    const ok = await evaluate(`new Promise(resolve => {
      if (${expr}) return resolve(true);
      const observer = new MutationObserver(() => { if (${expr}) { clearTimeout(timer); observer.disconnect(); resolve(true); } });
      const timer = setTimeout(() => { observer.disconnect(); resolve(false); }, 8500);
      observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true});
    })`);
    if (!ok) throw new Error(`未达到 ${expr}\n${await evaluate("document.body.innerText.slice(-1800)")}\n${failures.join("\n")}`);
  };
  const bodyHas = (value) => `document.body.innerText.includes(${JSON.stringify(value)})`;
  const byLabel = (text) => `[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")===${JSON.stringify(text)})`;
  const byText = (text) => `[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`;
  const click = async (selector) => { await wait(`Boolean(${selector})`); await evaluate(`${selector}.click()`); };
  const change = (selector, val) => evaluate(`(()=>{
    const input = ${selector}; if (!input) throw new Error("未找到输入框");
    Object.getOwnPropertyDescriptor(input.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,"value").set.call(input,${JSON.stringify(val)});
    input.dispatchEvent(new Event("input",{bubbles:true}));
  })()`);
  const field = (text) => `[...document.querySelectorAll("label")].find(l=>l.textContent.trim().startsWith(${JSON.stringify(text)}))?.querySelector("input,textarea")`;
  const open = async (scenario, ready) => {
    const { loaderId, errorText } = await send("Page.navigate", { url: `${origin}/__attribute-ui?scenario=${scenario}` });
    assert.ok(loaderId && !errorText, `Chrome 未能打开验收场景：${scenario}`);
    if (!navigation.has(loaderId)) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          navigation.delete(loaderId);
          reject(new Error(`Chrome 场景加载超时：${scenario}`));
        }, 10000);
        navigation.set(loaderId, () => { clearTimeout(timer); resolve(); });
      });
    }
    navigation.delete(loaderId); // 新文档就绪后才查询 DOM，不把监听挂在上一个场景。
    await wait(`location.search === "?scenario=${scenario}" && document.readyState !== "loading" && (${ready})`);
  };
  await send("Page.enable");
  await send("Page.setLifecycleEventsEnabled", { enabled: true });
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, mobile: false, deviceScaleFactor: 1 });
  await open("attributes", `Boolean(${byText("新建属性")})`);
  await wait(`${byLabel("下一页")} && !${byLabel("下一页")}.disabled`);
  await click(byLabel("下一页"));
  await wait(`${byLabel("上一页")} && !${byLabel("上一页")}.disabled`);
  await click(byLabel("上一页"));
  await click(byText("新建属性"));
  await wait(`Boolean(${field("名称")})`);
  await change(field("名称"), "浏览器验收属性甲");
  await change(field("编码"), process.env.MLC_ATTRIBUTE_TEST_CODE);
  await change(field("默认值"), "浏览器填写的默认值");
  await click(byText("保存属性"));
  await wait(`Boolean(${byText("新建属性")})`);
  await change('document.querySelector(\'input[type="search"]\')', process.env.MLC_ATTRIBUTE_TEST_CODE);
  await click(byText("查询"));
  await click(byLabel("编辑浏览器验收属性甲"));
  await wait(`${field("默认值")}?.value === "浏览器填写的默认值"`);
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 });
  await change(field("名称"), "浏览器验收属性乙");
  await click(byText("保存属性"));
  await wait(bodyHas("商品属性已保存。"));
  await click(byText("返回列表"));
  await wait(`Boolean(${byText("新建属性")})`);
  await change('document.querySelector(\'input[type="search"]\')', process.env.MLC_ATTRIBUTE_TEST_CODE);
  await click(byText("查询"));
  await click(byLabel("删除浏览器验收属性乙"));
  await click(byText("确认停用"));
  await wait(bodyHas("已停用"));
  console.log("Chrome 1280/390：运维菜单、真实代理与签名、HGTable 翻页、新建默认值、编辑回填及停用通过。");

  await open("template", `Boolean(${field("覆盖默认值")})`);
  const newDefault = "浏览器发布的新品牌默认";
  await change(field("覆盖默认值"), newDefault);
  await click(byText("校验并预览继承结果"));
  await wait(bodyHas("编译结果：品牌"));
  await click(byText("保存新版本"));
  await wait(bodyHas("模板草稿已保存"));
  await click(byText("发布此版本"));
  await wait(bodyHas("模板已发布"));
  await click(byText("读取历史"));
  await click(byText("V2 · 已发布"));
  await wait(bodyHas("V2：品牌"));

  await open("merchant", `${field("品牌")}?.value === ${JSON.stringify(newDefault)}`);
  assert.equal(await evaluate(bodyHas("类目模板 V3")), true);
  const merchantValue = "商家修改后的品牌";
  await change(field("品牌"), merchantValue);
  await click(byText("下一步"));
  await click(byText("上一步"));
  await wait(`${field("品牌")}?.value === ${JSON.stringify(merchantValue)}`);
  console.log("Chrome：编译、保存、发布和读取历史；商家读取 V3，其默认品牌可编辑且折返步骤不丢失。");

  const fixtureButtons = (text) => `[...document.querySelectorAll('form[aria-label="精确规格筛选"] button')].find(b=>b.textContent.trim()===${JSON.stringify(text)})`;
  await open("buyer", `Boolean(${byText(fixture.categoryName)})`);
  await click(byText(fixture.categoryName));
  await wait(`${bodyHas(fixture.splitTitle)} && Boolean(${fixtureButtons("黑色")})`);
  await click(fixtureButtons("黑色"));
  await click(fixtureButtons("L"));
  await click(byText("应用规格筛选"));
  await wait(`${bodyHas(fixture.matchedTitle)} && !${bodyHas(fixture.splitTitle)}`);
  const matchedLink = await evaluate(`[...document.querySelectorAll("h3 a")].find(a=>a.textContent===${JSON.stringify(fixture.matchedTitle)})?.getAttribute("href")`);
  assert.equal(new URL(matchedLink, origin).searchParams.get("skuId"), fixture.expectedSkuId);
  await click(fixtureButtons("白色"));
  await click(byText("应用规格筛选"));
  await wait(`${bodyHas(fixture.matchedTitle)} && ${bodyHas(fixture.splitTitle)}`);
  console.log("Chrome：跨两款 SKU 不误命中，颜色同维 OR 恢复命中，商品链接携带真实 matchedSkuId。");
  assert.deepEqual(failures, []);
} catch (error) {
  scenarioError = error;
  throw error;
} finally {
  ws?.close();
  try {
    if (chrome.pid && chrome.exitCode == null && chrome.signalCode == null) {
      const closed = once(chrome, "close");
      chrome.kill();
      const deadline = setTimeout(() => chrome.kill("SIGKILL"), 3000);
      try { await closed; } finally { clearTimeout(deadline); }
    }
    await vite.close();
  } finally {
    try {
      await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); // 等待残留浏览器子进程释放本次临时目录。
    } catch (cleanupError) {
      if (!scenarioError) throw cleanupError;
      console.error(`Chrome 临时目录清理失败：${cleanupError.code || "未知错误"}`);
    }
  }
}

import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { resolve, extname, sep, join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { HG_PERMISSIONS } from "../../src/modules/iam/hg_permission_codes.js";

const hgTypes = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};
const hgUser = "responsive-fixture";
const hgProducts = ["123", "124", "125", "126"].map((productId) => ({
  productId, title: `响应式商品 ${productId}`, productType: "PHYSICAL", publishedVersion: 1,
  imageURLs: ["/mlc.png"], shopName: "测试商店", minPriceCent: 1599, maxPriceCent: 1799,
}));
const hgSKU = (skuId, color) => ({
  skuId, priceCent: 1599, inventory: 10, available: true, disabled: false, values: { color },
});

/** 静态构建仅在回环地址提供；不加载 Vite 代理或任何业务环境。 */
export async function hgServeBuild(hgDirectory, { fixtures = false, probeScript = "", onProbe } = {}) {
  const root = resolve(hgDirectory);
  await stat(join(root, "index.html"));
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      const path = decodeURIComponent(url.pathname);
      if (fixtures && onProbe && path === "/__hg_responsive_probe") {
        onProbe(url.searchParams);
        response.writeHead(204).end();
        return;
      }
      if (fixtures && path === "/__hg_responsive_fixture.js") {
        response.writeHead(200, { "Content-Type": "text/javascript" }).end(`${hgSeedSession}\n${probeScript}`);
        return;
      }
      if (fixtures && hgIsAPI(path)) {
        const result = hgResponse(url, true, request.method);
        response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ code: 200, result, data: result }));
        return;
      }
      const file = resolve(root, `.${path}`);
      if (file !== root && !file.startsWith(`${root}${sep}`)) {
        response.writeHead(404).end();
        return;
      }
      const asset = extname(path) ? file : join(root, path === "/scan/" ? "scan/index.html" : "index.html");
      const info = await stat(asset);
      if (!info.isFile()) throw new Error("不是文件");
      response.writeHead(200, { "Content-Type": hgTypes[extname(asset)] || "application/octet-stream" });
      if (fixtures && extname(asset) === ".html") {
        const html = await readFile(asset, "utf8");
        response.end(html.replace("</head>", '<script src="/__hg_responsive_fixture.js"></script></head>'));
      } else {
        createReadStream(asset).pipe(response);
      }
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

const hgIsAPI = (path) => path.startsWith("/api/v1/") || path.startsWith("/admin/v1/");
// 无有效签名的占位 JWT 只写入本次测试的回环源。
const hgSeedSession = `if (location.search.includes("__guest")) localStorage.clear();
else localStorage.setItem("manager_token", "fixture." + btoa(JSON.stringify({
  uid: ${JSON.stringify(hgUser)}, exp: Math.floor(Date.now() / 1000) + 3600
})) + ".invalid");`;

/** 使用现有 Chrome 和 Node WebSocket；无需安装浏览器框架或依赖。 */
async function hgLaunchChrome(directory) {
  const binary = process.env.HG_CHROME_BIN || (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "chromium");
  const browser = spawn(binary, [
    "--headless=new", "--disable-background-networking", "--disable-sync", "--no-first-run", "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--remote-debugging-port=0", `--user-data-dir=${directory}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  const debuggerURL = new Promise((resolveURL, reject) => {
    let output = "";
    browser.stderr.on("data", (chunk) => {
      output = (output + chunk).slice(-4096);
      const match = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+)/.exec(output);
      if (match) resolveURL(match[1].replace("ws:", "http:"));
    });
    browser.once("error", reject);
    browser.once("exit", (code) => reject(new Error(`Chrome 已退出：${code}`)));
  });
  const timeout = AbortSignal.timeout(12_000);
  const stop = () => { if (browser.exitCode === null) browser.kill(); };
  timeout.addEventListener("abort", stop, { once: true });
  try {
    const address = await debuggerURL;
    const pages = await fetch(`${address}/json/list`, { signal: timeout }).then((response) => response.json());
    return { browser, debuggerSocket: pages.find((page) => page.type === "page").webSocketDebuggerUrl };
  } catch (error) {
    stop();
    throw error;
  } finally {
    timeout.removeEventListener("abort", stop);
  }
}

/** CDP 仅连接本次启动的本地浏览器，按消息 id 配对应答。 */
async function hgConnect(address) {
  const socket = new WebSocket(address);
  await new Promise((resolveOpen, reject) => {
    socket.addEventListener("open", resolveOpen, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener("message", ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (id) {
      const callback = pending.get(id);
      pending.delete(id);
      callback?.(error, result);
    } else {
      listeners.get(method)?.(params);
    }
  });
  socket.addEventListener("close", () => {
    pending.forEach((callback) => callback({ message: "浏览器连接关闭" }));
    pending.clear();
  });
  return {
    send(method, params) {
      return new Promise((resolveCall, reject) => {
        const id = ++sequence;
        pending.set(id, (error, result) => error ? reject(new Error(`${method}: ${error.message}`)) : resolveCall(result));
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    on: (method, callback) => listeners.set(method, callback),
    close: () => socket.close(),
  };
}

/** API 仅返回隔离页面所需的最小样本；交易、Socket 及外站请求一律不出浏览器。 */
function hgResponse(url, access, method) {
  const path = url.pathname;
  if (path === "/api/v1/iam/me/access") {
    return { user_id: hgUser, roles: [], policy_version: 1, expires_at: "2099-01-01T00:00:00.000Z",
      grants: access ? Object.values(HG_PERMISSIONS).map((permission) => ({ permission, scope_type: "global" })) : [] };
  }
  if (path.endsWith("/profile")) return { user_id: hgUser, nickname: "响应式测试用户" };
  if (path === "/api/v1/commerce/categories") {
    return url.searchParams.get("parentId") ? [] : [{ categoryId: "sample", name: "数码产品", depth: 1 }];
  }
  if (path === "/api/v1/commerce/admin/attributes/groups") return [{ code: "demo", name: "示例分组" }];
  if (path === "/api/v1/commerce/admin/attributes/detail") {
    return { attributeId: "123", title: "测试属性", name: "测试属性", code: "color", dataType: "enum", groupCode: "demo", options: [], values: [], version: 1 };
  }
  if (path === "/api/v1/commerce/products") return { list: hgProducts, hasMore: false };
  if (path === "/api/v1/commerce/products/detail") return hgProducts[0];
  if (path === "/api/v1/commerce/products/sku-options") {
    return {
      publishedVersion: 1, defaultSkuId: "sku-blue",
      dimensions: [{ attributeId: "color", name: "颜色", values: [{ id: "blue", label: "蓝色" }, { id: "green", label: "绿色" }] }],
      skus: [hgSKU("sku-blue", "blue"), hgSKU("sku-green", "green")],
    };
  }
  if (path === "/api/v1/commerce/cart/items") {
    return method === "GET" ? [{ ...hgProducts[0], ...hgSKU("sku-blue", "blue"), quantity: 1, specs: { color: "蓝色" } }] : {};
  }
  if (path === "/api/v1/commerce/checkout/capabilities") return { enabled: true };
  if (path === "/api/v1/commerce/checkout/groups") return [];
  if (path === "/api/v1/profile/addresses" && method === "GET") return [{
    addressId: "fixture-address", region: "示例地区", detailAddress: "示例地址", isDefault: true,
  }];
  if (path === "/api/v1/media/scenes") return {
    items: [{ value: "product_main", label: "商品主图", module: "shop", max: 2_000_000, enabled: true, mimes: ["image/png"] }],
    next_cursor: "",
  };
  if (path === "/api/v1/video_upload/list") {
    const next = url.searchParams.get("cursor") === "video-next";
    return {
      videos: Array.from({ length: next ? 2 : 10 }, (_, index) => ({
        videoId: String(index + (next ? 11 : 1)), title: `响应式视频 ${index + (next ? 11 : 1)}`, coverUrl: "/mlc.png",
      })),
      hasMore: !next, nextCursor: next ? "" : "video-next",
    };
  }
  if (path === "/api/v1/ops/crawler/tasks/list") {
    return { list: [{ id: 1, name: "测试采集任务", platform: "bilibili", enabled: false, maxItems: 20, configuration: {} }] };
  }
  if (path === "/api/v1/iam/me/realtime") return null;
  return { items: [], list: [], records: [], rows: [], total: 0, next_cursor: "", nextCursor: "" };
}

/** 默认使用静态夹具；传入真实 Go 地址时所有 API 请求均由该回环服务接管。 */
export async function hgOpenBrowser(hgDirectory, { api, initScript = "", liveOrigin } = {}) {
  if (liveOrigin && !/^http:\/\/127\.0\.0\.1:\d+$/.test(liveOrigin)) throw new Error("只允许隔离回环 Go 地址");
  const { server, origin } = liveOrigin ? { origin: liveOrigin } : await hgServeBuild(hgDirectory);
  const profile = await mkdtemp(join(process.env.HG_TMP_DIR || tmpdir(), "mlc-responsive-chrome-"));
  let chrome;
  let cdp;
  const close = async () => {
    cdp?.close();
    if (chrome?.exitCode === null && !chrome.signalCode) {
      const exited = once(chrome, "exit");
      chrome.kill();
      await exited;
    }
    if (server) await new Promise((done) => server.close(done));
    await rm(profile, { recursive: true, force: true, maxRetries: 2 });
  };
  try {
    const started = await hgLaunchChrome(profile);
    chrome = started.browser;
    cdp = await hgConnect(started.debuggerSocket);
    let access = true; // 每次切换权限样本后重新打开文档，保留真实路由守卫行为。
    const requests = [];
    const calls = [];
    const exceptions = [];
    cdp.on("Runtime.exceptionThrown", ({ exceptionDetails }) => {
      exceptions.push(exceptionDetails.exception?.description?.split("\n")[0] || exceptionDetails.text);
    });
    cdp.on("Fetch.requestPaused", (event) => {
      const { requestId, request } = event;
      const url = new URL(request.url);
      if (liveOrigin) {
        const action = url.origin === origin ? "Fetch.continueRequest" : "Fetch.failRequest";
        const params = url.origin === origin ? { requestId } : { requestId, errorReason: "BlockedByClient" };
        void cdp.send(action, params).catch(() => {});
        return;
      }
      if (hgIsAPI(url.pathname)) {
        if (request.method !== "OPTIONS") {
          requests.push(url.pathname);
          calls.push({ method: request.method, path: url.pathname });
        }
        const override = request.method !== "OPTIONS" && api?.(url, request, origin);
        const status = override?.status ?? 200;
        const result = override ? override.result : hgResponse(url, access, request.method);
        const body = Buffer.from(JSON.stringify({ code: status, data: result, result, message: override?.message })).toString("base64");
        const headers = Object.entries(request.headers);
        const requestedHeaders = headers.find(([name]) => name.toLowerCase() === "access-control-request-headers")?.[1] || "Content-Type";
        void cdp.send("Fetch.fulfillRequest", {
          requestId, responseCode: request.method === "OPTIONS" ? 204 : status, body: request.method === "OPTIONS" ? "" : body,
          responseHeaders: [
            { name: "Content-Type", value: "application/json" },
            { name: "Access-Control-Allow-Origin", value: origin },
            { name: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
            { name: "Access-Control-Allow-Headers", value: requestedHeaders },
            { name: "Access-Control-Allow-Credentials", value: "true" },
          ],
        }).catch(() => {});
      } else if (url.origin === origin) {
        void cdp.send("Fetch.continueRequest", { requestId }).catch(() => {});
      } else {
        void cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
      }
    });
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    // 真实回环请求不经 CDP 拦截，浏览器直接观察连接中断。
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: liveOrigin ? "https://*" : "*" }] });
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `if (location.origin === ${JSON.stringify(origin)}) { ${liveOrigin ? "" : hgSeedSession}\n${initScript} }`,
    });
    const evaluate = async (expression, userGesture = false) => {
      const value = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture });
      if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);
      return value.result.value;
    };
    const wait = (predicate, timeout = 4500) => evaluate(`new Promise((resolve, reject) => {
      const end = performance.now() + ${timeout};
      function check() {
        if (${predicate}) resolve(true);
        else if (performance.now() >= end) reject(new Error("视图等待超时"));
        else requestAnimationFrame(check);
      }
      check();
    })`);
    const pointFor = (selector) => evaluate(`(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node) throw new Error("找不到控件：" + ${JSON.stringify(selector)});
      node.scrollIntoView({ block: "nearest", inline: "nearest" });
      const { x, y, width, height } = node.getBoundingClientRect();
      if (!width || !height) throw new Error("控件不可见：" + ${JSON.stringify(selector)});
      const point = { x: x + width / 2, y: y + height / 2 };
      if (!node.contains(document.elementFromPoint(point.x, point.y))) throw new Error("控件被遮挡：" + ${JSON.stringify(selector)});
      return point;
    })()`);
    return {
      requests, calls, exceptions, close, evaluate, wait,
      access: (value) => { access = value; },
      foreground: () => cdp.send("Page.bringToFront"),
      async navigate(path, ready = `document.querySelector("#root")?.innerText.length > 4
        && ![...document.querySelectorAll('[class*="_inlineRoot_"]')].some(node => /^正在加载.*[.。…]$/.test(node.innerText.trim()))`) {
        const loaded = new Promise((done) => cdp.on("Page.loadEventFired", done));
        await cdp.send("Page.navigate", { url: `${origin}${path}` });
        await loaded;
        await wait(ready);
      },
      async resize(width, height, mobile = width < 768) {
        await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
        await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: 3 });
        await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
      },
      async key(key) {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key });
      },
      type: (text) => cdp.send("Input.insertText", { text }),
      touch: (type, touchPoints = []) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints }),
      async tap(selector) {
        const point = await pointFor(selector);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      },
      async click(selector) {
        const point = await pointFor(selector);
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...point });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...point });
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/* global hgScanBuild */
const hgCachePrefix = "hg-scan-static-";
const hgCacheName = hgCachePrefix + hgScanBuild.id;
const hgEntries = new Map(hgScanBuild.entries.map((entry) => [entry.path, entry]));
const hgPacks = new Map(Object.entries(hgScanBuild.packs));
const hgCodecPaths = new Map([...hgPacks].flatMap(([kind, entries]) => entries.map(({ path }) => [path, kind])));
const hgCodecCacheName = (kind) => `${hgCacheName}-codec-${kind}`; // 当前构建使用确切版本，不覆盖旧页面的包。
const hgPackMarker = "/scan/.hg-codec-ready"; // 全部项验签并写入后才允许 Worker 请求。
const hgPackChecked = "/scan/.hg-codec-checked"; // 页面完成实际解码自检后才向使用者显示已安装。
const hgPackInstalls = new Map(); // 每个可选包只接受一个安装事务。
const hgShell = "/scan/index.html";
const hgPredecessors = "/scan/.hg-predecessors"; // 缓存内部索引，绝不经 fetch 拦截返回。
let hgPreparation = null; // 安装与手动修复共享在途校验。

/** 只取固定同源路径，不携带身份；逐项验证解压后的实际字节。 */
async function hgFetchVerified(entry) {
  const response = await fetch(entry.path, { cache: "reload", credentials: "omit", redirect: "error" });
  if (!response.ok || response.type !== "basic") throw new Error("离线资源未能获取。");
  const bytes = await response.clone().arrayBuffer();
  if (bytes.byteLength !== entry.size) throw new Error("离线资源字节数不符。");
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (hex !== entry.sha256) throw new Error("离线资源校验失败。");
  return response;
}

/** 安装或修复构建包；已校验的缓存不因某个资源失败被整体清除。 */
function hgPrepareCache(repair) {
  hgPreparation ??= (async () => {
    const previous = repair ? [] : (await caches.keys()).filter((key) => key.startsWith(hgCachePrefix) && key !== hgCacheName);
    const cache = await caches.open(hgCacheName);
    for (const entry of hgEntries.values()) {
      if (!repair || !(await cache.match(entry.path))) await cache.put(entry.path, await hgFetchVerified(entry));
    }
    if (!repair) await cache.put(hgPredecessors, new Response(JSON.stringify(previous)));
  })().finally(() => { hgPreparation = null; });
  return hgPreparation;
}

self.addEventListener("install", (event) => {
  event.waitUntil(hgPrepareCache(false).catch(async (error) => {
    await caches.delete(hgCacheName);
    throw error;
  }));
});

// 保留 waiting 语义，活动编辑页仍由旧版控制。新 Worker 激活后才能申请控制页面。
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && (url.pathname === "/scan/" || url.pathname === hgShell)) {
    event.respondWith(caches.open(hgCacheName).then(async (cache) => (await cache.match(hgShell)) ?? fetch(request)));
    return;
  }
  if (url.search || request.headers.has("Authorization") || request.headers.has("Range")) return;
  const codec = hgCodecPaths.get(url.pathname);
  if (codec) {
    event.respondWith((async () => {
      const cache = await caches.open(hgCodecCacheName(codec));
      const installed = await cache.match(hgPackMarker);
      return (installed && await cache.match(url.pathname)) || new Response(null, { status: 503 });
    })());
    return;
  }
  if (!hgEntries.has(url.pathname)) return;
  event.respondWith(caches.open(hgCacheName).then(async (cache) => (await cache.match(url.pathname)) ?? fetch(request)));
});

/** 只在用户要求时下载构建声明的可选资源；不接受页面提供 URL 或校验值。 */
async function hgCodecPack(kind, action) {
  const entries = hgPacks.get(kind);
  if (!entries) throw new Error("此构建未启用所选格式扩展。");
  const cacheName = hgCodecCacheName(kind);
  if (action === "codecInstall" && !hgPackInstalls.has(kind)) {
    hgPackInstalls.set(kind, (async () => {
      const cache = await caches.open(cacheName);
      await cache.delete(hgPackMarker);
      await cache.delete(hgPackChecked);
      for (const entry of entries) await cache.put(entry.path, await hgFetchVerified(entry));
      await cache.put(hgPackMarker, new Response(hgScanBuild.id));
    })().catch(async () => {
      await caches.delete(cacheName);
      throw new Error("扩展资源不完整或校验失败。");
    }).finally(() => { hgPackInstalls.delete(kind); }));
  }
  await hgPackInstalls.get(kind);
  if (action === "codecRemove") await caches.delete(cacheName);
  const cache = await caches.has(cacheName) && await caches.open(cacheName);
  const prepared = !!(cache && await cache.match(hgPackMarker) &&
    (await Promise.all(entries.map(({ path }) => cache.match(path)))).every(Boolean));
  if (action === "codecConfirm" && prepared) await cache.put(hgPackChecked, new Response(hgScanBuild.id));
  return { installed: prepared && !!await cache.match(hgPackChecked), bytes: entries.reduce((total, entry) => total + entry.size, 0) };
}

self.addEventListener("message", (event) => {
  const port = event.ports[0]; // 独立端口对应发起该次准备的页面。
  const action = event.data?.scanOffline;
  if (!port || !["inspect", "repair", "confirmed", "codecStatus", "codecInstall", "codecConfirm", "codecRemove"].includes(action)) return;
  event.waitUntil((async () => {
    try {
      if (action.startsWith("codec")) {
        port.postMessage(await hgCodecPack(event.data.pack, action));
        return;
      }
      if (action === "repair") await hgPrepareCache(true);
      const cache = await caches.open(hgCacheName);
      for (const path of hgEntries.keys()) {
        if (!(await cache.match(path))) throw new Error("本机离线资源缺失，请联网修复。");
      }
      if (action === "confirmed" && event.data.id === hgScanBuild.id) {
        // 只清理本次安装之前的版本，不能删除更新中或 waiting 的下一版资源。
        const record = await cache.match(hgPredecessors);
        if (record) await Promise.all((await record.json()).map((key) => caches.delete(key)));
      }
      port.postMessage({ id: hgScanBuild.id });
    } catch {
      port.postMessage({ error: "离线资源不完整，请连接网络后重新准备。" });
    } finally {
      port.close();
    }
  })());
});

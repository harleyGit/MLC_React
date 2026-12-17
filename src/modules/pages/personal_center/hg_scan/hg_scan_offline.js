import { hgRecordScanBuild } from "./hg_scan_drafts.js";

/** 向实际控制本页的扫描 Service Worker 请求验证，不把浏览器 ready 等同于离线就绪。 */
function hgOfflineMessage(controller, scanOffline, id, pack) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => {
      channel.port1.close();
      reject(new Error("离线资源检查超时，请重试。"));
    }, 45_000);
    channel.port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      channel.port1.close();
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    try {
      controller.postMessage({ scanOffline, id, pack }, [channel.port2]);
    } catch (error) {
      clearTimeout(timer);
      channel.port1.close();
      channel.port2.close();
      reject(error);
    }
  });
}

/** 若有根作用域 SW，只使用 /scan/ 自己的控制者。 */
function hgScanController() {
  const controller = navigator.serviceWorker?.controller;
  return controller && new URL(controller.scriptURL).pathname === "/scan/hg_scan_sw.js" ? controller : null;
}

/** 安装首版时等待同作用域控制；若失败则如实显示未准备。 */
function hgWaitForScanController(sw, registration) {
  const current = hgScanController();
  if (current) return Promise.resolve(current);
  return new Promise((resolve, reject) => {
    const installer = registration.installing;
    function finish(error) {
      clearTimeout(timer);
      sw.removeEventListener("controllerchange", check);
      installer?.removeEventListener("statechange", check);
      if (error) reject(error);
      else resolve(hgScanController());
    }
    function check() {
      if (hgScanController()) finish();
      else if (installer?.state === "redundant") finish(new Error("离线包安装失败，已保留此前可用的资源。"));
    }
    const timer = setTimeout(() => finish(new Error("离线包未能取得页面控制。请检查浏览器设置或重开扫描页。")), 60_000);
    sw.addEventListener("controllerchange", check);
    installer?.addEventListener("statechange", check);
    check();
  });
}

/** 准备/检查离线包，图像 Worker 自检通过才显示就绪。不会发业务请求。 */
export async function hgCheckScanOffline(engine, signal, install, db) {
  if (!globalThis.isSecureContext || !navigator.serviceWorker || !globalThis.caches || !import.meta.env.PROD) {
    if (install) throw new Error("离线准备需要通过 HTTPS 或 localhost 打开的构建版页面。");
    return null;
  }
  const sw = navigator.serviceWorker;
  let controller = hgScanController();
  if (!install && !controller) return null;
  if (install) {
    // 首次安装前也验证当前页面加载的 Worker，避免在不具备离线像素能力的浏览器安装新包。
    if (!controller) await engine.run("selfCheck", {}, { signal });
    const registration = await sw.register("/scan/hg_scan_sw.js", { scope: "/scan/", updateViaCache: "none" });
    controller = await hgWaitForScanController(sw, registration);
  }
  signal.throwIfAborted();
  const { id } = await hgOfflineMessage(controller, install ? "repair" : "inspect");
  await engine.run("selfCheck", {}, { signal });
  const { hgSelfCheckScanPDF } = await import("./hg_scan_pdf.js");
  await hgSelfCheckScanPDF(signal);
  signal.throwIfAborted();
  if (db) {
    await hgRecordScanBuild(db, id);
    signal.throwIfAborted();
    await hgOfflineMessage(controller, "confirmed", id);
  }
  return id;
}

/** 扩展资源只能由当前 /scan/ 构建下载；读取状态既不创建草稿，也不发送图像。 */
export function hgScanCodecPack(action, kind) {
  const controller = hgScanController();
  if (!controller) return Promise.reject(new Error("请先准备基础离线包。"));
  return hgOfflineMessage(controller, action, undefined, kind);
}


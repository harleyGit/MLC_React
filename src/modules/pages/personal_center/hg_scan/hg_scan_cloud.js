import { hgIMOwner } from "../../../storage/hg_im_session.js";
import { HG_SCAN_INPUT_BYTES } from "./hg_scan_image.js";
import { HG_SCAN_PDF_BYTES } from "./hg_scan_output.js";

const hgScanCloudBase = "/api/v1/scan"; // 同源项目 API 调用，离线 SW 不拦截。
const hgUUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

/** 只从固定协议字段取 UUID；路由不由文件名或用户提供的 URL 拼接。 */
export function hgCloudID(id) {
  if (typeof id !== "string" || !hgUUID.test(id)) throw new Error("云端回执标识无效。");
  return id;
}

/** 复用 MLC 请求签名与 JWT，开启 v2 信封；身份变化后作废整次操作。 */
async function hgCloudRequest(owner, path, options) {
  const validateRequest = () => {
    if (!owner || owner !== hgIMOwner()) throw new Error("登录档案已变更，本机草稿仍可使用。");
  };
  validateRequest();
  const { default: net } = await import("../../../../api/HttpManagerV1.js");
  return net.request({ url: `${hgScanCloudBase}${path}`, skipAuthRefresh: true, businessEnvelope: true,
    timeout: 10_000, ...options, validateRequest, privateRequest: true });
}

/** 底层上传、结果下载承诺同一个 SHA-256 实体口径。 */
async function hgScanChecksum(blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 仅在确认后调用。相同 inputId 以同字节重放，取消不自动换 UUID。 */
export async function hgUploadScanCloud(owner, id, source, signal) {
  if (!source?.size || source.size > HG_SCAN_INPUT_BYTES) throw new Error("云端单文件上限为 40 MiB。");
  const digest = await hgScanChecksum(source);
  signal.throwIfAborted();
  const receipt = await hgCloudRequest(owner, `/inputs/${hgCloudID(id)}`, {
    method: "PUT", headers: { "X-Content-SHA256": digest }, body: source, signal, timeout: 65_000,
  });
  if (receipt.inputId !== id || receipt.bytes !== source.size || receipt.sha256 !== digest) {
    throw new Error("云端上传回执与本机输入不一致。");
  }
}

export function hgCreateScanCloud(owner, key, spec, signal) {
  return hgCloudRequest(owner, "/jobs", { method: "POST", headers: { "Idempotency-Key": key }, body: spec, signal });
}

/** 只轮询可见、在线的标签页，等待与网络查询可由同一 AbortSignal 取消。 */
function hgCloudWait(delay, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

export async function hgWaitScanCloud(owner, id, signal, onStatus) {
  let interval = 1000; // 由 1 秒逐步退避到 8 秒，另加短抖动。
  const deadline = performance.now() + 12 * 60_000;
  while (performance.now() < deadline) {
    signal.throwIfAborted();
    if (document.hidden || !navigator.onLine) {
      await hgCloudWait(1000, signal);
      continue;
    }
    try {
      const job = await hgCloudRequest(owner, `/jobs/${hgCloudID(id)}`, { signal });
      if (job.jobId !== id) throw new Error("云端任务回执标识不一致。");
      onStatus(job);
      if (!["queued", "running"].includes(job.state)) return job;
    } catch (error) {
      if (![429, 503].includes(error.status)) throw error;
      const retry = Number(error.retryAfter);
      if (Number.isFinite(retry) && retry > 0) interval = Math.max(interval, Math.min(retry * 1000, 30_000));
    }
    const jitter = interval + Math.floor(Math.random() * 250);
    await hgCloudWait(jitter, signal);
    interval = Math.min(interval * 2, 8000);
  }
  throw new Error("已暂停查询；可继续查询现有任务或清除云端副本。");
}

/** 下载前验证可用上限，下载后复核长度、MIME 与 SHA-256，未验证文件不能进入草稿。 */
export async function hgDownloadScanCloud(owner, job, signal) {
  const maximum = job.operation === "inspect" ? 512 << 10 : HG_SCAN_PDF_BYTES;
  if (!Number.isSafeInteger(job.resultBytes) || job.resultBytes < 1 || job.resultBytes > maximum) {
    throw new Error("云端结果超出浏览器的文件预算，请分批处理。");
  }
  const { blob, headers } = await hgCloudRequest(owner, `/jobs/${hgCloudID(job.jobId)}/result`, {
    signal, timeout: 65_000, responseType: "bytes", maxResponseBytes: job.resultBytes,
  });
  const type = headers.get("Content-Type")?.split(";")[0];
  const digest = await hgScanChecksum(blob);
  signal.throwIfAborted();
  if (blob.size !== job.resultBytes || Number(headers.get("Content-Length")) !== job.resultBytes ||
      type !== job.resultMime || digest !== job.resultSha256 || headers.get("X-Content-SHA256") !== digest) {
    throw new Error("云端文件的类型、长度或校验和不一致，请重新查询。");
  }
  return blob;
}

/** 只撤销该批上传与任务；服务端 404/410 意味着本次回执已不可访问。 */
export async function hgDeleteScanCloud(owner, receipt, signal) {
  const routes = [
    ...(receipt.jobId ? [`/jobs/${hgCloudID(receipt.jobId)}`] : []),
    ...receipt.inputIds.map((id) => `/inputs/${hgCloudID(id)}`),
  ];
  for (const path of routes) {
    try {
      await hgCloudRequest(owner, path, { method: "DELETE", signal });
    } catch (error) {
      if (![404, 410].includes(error.status)) throw error;
    }
  }
}

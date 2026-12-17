/* global Buffer */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const hgHTML = "scan/index.html";
const hgPublic = ["scan/hg_scan.webmanifest", "scan/hg_scan_icon.svg", "mlc.png"];
const hgTemplate = new URL("./src/modules/pages/personal_center/hg_scan/hg_scan_sw.js", import.meta.url);
const hgSHA256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** 从 Vite 实际输出生成扫描资源白名单，沿 HTML 和递归 chunk 引用收集同源资源。 */
function hgScanAssets(bundle) {
  const entry = bundle[hgHTML];
  if (!entry || typeof entry.source !== "string") throw new Error("缺少扫描 HTML 构建入口。");
  const files = new Map();
  const all = new Set(Object.keys(bundle));

  function visit(name) {
    if (files.has(name) || !all.has(name)) return;
    const file = bundle[name];
    const content = file.type === "chunk" ? file.code : file.source;
    files.set(name, content);
    if (file.type === "chunk") {
      const metadata = file.viteMetadata;
      [...file.imports, ...file.dynamicImports, ...(metadata?.importedCss ?? []), ...(metadata?.importedAssets ?? [])].forEach(visit);
    }
    if (typeof content === "string") {
      // Vite 的 Worker URL 和构建期 preload 也可能以相对/绝对字面量内嵌在输出中。
      for (const match of content.matchAll(/(?:\/|["'`])((?:(?:scan\/)?assets\/)?[\w.-]+-[\w-]{6,}\.[a-z0-9]+)/g)) {
        const candidate = match[1];
        visit(candidate);
        visit(`assets/${candidate}`);
      }
    }
  }

  visit(hgHTML);
  if (![...files.keys()].some((name) => name.startsWith("scan/assets/hg_scan_vision-"))) {
    throw new Error("扫描离线白名单未找到 Vite 生成的图像 Worker。");
  }
  for (const name of hgPublic) files.set(name, readFileSync(new URL(`./public/${name}`, import.meta.url)));
  return [...files]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, bytes]) => ({ path: `/${name}`, size: Buffer.byteLength(bytes), sha256: hgSHA256(bytes) }));
}

/** 只有构建版生成 SW；开发服务器的热更新和源码不进入浏览器离线缓存。 */
export default function hgScanBuild() {
  let enabled = true; // 本地入口关闭时不要求输出 Worker，也不替换浏览器已有的离线包。
  return {
    name: "hg-scan-offline",
    enforce: "post",
    apply: "build",
    configResolved(config) {
      enabled = config.env.VITE_SCAN_LOCAL !== "false";
    },
    transformIndexHtml(html, { path }) {
      if (path !== "/scan/index.html") return;
      const content = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; " +
        "worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
      return [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content }, injectTo: "head-prepend" }];
    },
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        if (!enabled) return;
        const entries = hgScanAssets(bundle);
        const worker = readFileSync(hgTemplate, "utf8");
        const id = hgSHA256(JSON.stringify(entries) + worker).slice(0, 20);
        this.emitFile({
          type: "asset", fileName: "scan/hg_scan_sw.js",
          source: `const hgScanBuild = ${JSON.stringify({ id, entries })};\n${worker}`,
        });
      },
    },
  };
}

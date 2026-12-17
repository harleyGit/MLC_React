/* global Buffer */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

const hgHTML = "scan/index.html";
const hgPublic = ["scan/hg_scan.webmanifest", "scan/hg_scan_icon.svg", "mlc.png"];
const hgTemplate = new URL("./src/modules/pages/personal_center/hg_scan/hg_scan_sw.js", import.meta.url);
const hgSHA256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hgPDFResources = ["cmaps", "standard_fonts", "wasm", "iccs"];
const hgPDFPackage = new URL("./node_modules/pdfjs-dist/", import.meta.url);
const hgCodecLicenses = {
  heif: ["libheif-js/libheif-wasm/LICENSE"],
  tiff: ["utif/LICENSE", "pako/LICENSE"],
};

const hgAssetReceipt = (name, bytes) => ({ path: `/${name}`, size: Buffer.byteLength(bytes), sha256: hgSHA256(bytes) });

/** 可选编解码 Worker 与许可证各自成包；默认构建不发布未开通的解码器。 */
function hgCodecAssets(plugin, bundle, enabled) {
  const packs = {};
  for (const [kind, active] of Object.entries(enabled)) {
    const names = Object.keys(bundle).filter((name) => name.startsWith(`scan/codecs/hg_scan_codec_${kind}-`));
    if (!active) {
      for (const name of names) delete bundle[name];
      continue;
    }
    if (names.length !== 1) throw new Error(`缺少扫描扩展的单文件 Worker: ${kind}`);
    const entries = names.map((name) => hgAssetReceipt(name, bundle[name].source));
    for (const license of hgCodecLicenses[kind]) {
      const fileName = `scan/codecs/${kind}/${license.split("/")[0]}-LICENSE`;
      const source = readFileSync(new URL(`./node_modules/${license}`, import.meta.url));
      plugin.emitFile({ type: "asset", fileName, source });
      entries.push(hgAssetReceipt(fileName, source));
    }
    packs[kind] = entries;
  }
  return packs;
}

/** 只公开 PDF.js 锁定版本的静态字体、CMap、色彩配置和解码 WASM。 */
function hgPDFStaticFiles() {
  const files = new Map();
  for (const folder of hgPDFResources) {
    const directory = new URL(`${folder}/`, hgPDFPackage);
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isFile()) files.set(`scan/pdf/${folder}/${entry.name}`, readFileSync(new URL(entry.name, directory)));
    }
  }
  files.set("scan/pdf/LICENSE", readFileSync(new URL("LICENSE", hgPDFPackage)));
  files.set("scan/licenses/pdf-lib-LICENSE", readFileSync(new URL("./node_modules/pdf-lib/LICENSE.md", import.meta.url)));
  files.set("scan/licenses/opencv-js-LICENSE", readFileSync(new URL("./node_modules/@techstark/opencv-js/LICENSE", import.meta.url)));
  return files;
}

/** 从 Vite 实际输出生成扫描资源白名单，沿 HTML 和递归 chunk 引用收集同源资源。 */
function hgScanAssets(bundle, pdfFiles) {
  const entry = bundle[hgHTML];
  if (!entry || typeof entry.source !== "string") throw new Error("缺少扫描 HTML 构建入口。");
  const files = new Map();
  const all = new Set(Object.keys(bundle));

  function visit(name) {
    if (files.has(name) || !all.has(name) || name.startsWith("scan/codecs/")) return;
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
  if (![...files.keys()].some((name) => name.startsWith("scan/assets/hg_scan_pdf_worker-"))) {
    throw new Error("扫描离线白名单未找到 PDF.js Worker。");
  }
  for (const [name, bytes] of pdfFiles) files.set(name, bytes);
  for (const name of hgPublic) files.set(name, readFileSync(new URL(`./public/${name}`, import.meta.url)));
  return [...files]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, bytes]) => hgAssetReceipt(name, bytes));
}

/** 只有构建版生成 SW；开发服务器的热更新和源码不进入浏览器离线缓存。 */
export default function hgScanBuild() {
  let enabled = true; // 本地入口关闭时不要求输出 Worker，也不替换浏览器已有的离线包。
  let codecFlags = {}; // 发布构建显式设定；各扩展可以独立停止发布。
  return {
    name: "hg-scan-offline",
    enforce: "post",
    configureServer(server) {
      const files = hgPDFStaticFiles(); // 开发模式也只提供固定白名单，无需 CDN 和本机目录映射。
      server.middlewares.use((request, reply, next) => {
        if (request.method !== "GET") return next();
        const name = request.url?.split("?")[0].slice(1);
        const bytes = files.get(name);
        if (!bytes) return next();
        reply.setHeader("Content-Type", name.endsWith(".wasm") ? "application/wasm" :
          name.endsWith(".js") ? "application/javascript" : "application/octet-stream");
        reply.end(bytes);
      });
    },
    configResolved(config) {
      enabled = config.env.VITE_SCAN_LOCAL !== "false";
      codecFlags = {
        heif: enabled && config.env.VITE_SCAN_CODEC_HEIF === "true",
        tiff: enabled && config.env.VITE_SCAN_CODEC_TIFF === "true",
      };
    },
    transformIndexHtml: {
      order: "post",
      handler(html, { path, server }) {
        if (path !== "/scan/index.html") return;
        // 等 Vite 注入 React Fast Refresh，再只放行这段开发脚本的哈希。
        const hgRefresh = server && html.match(/<script type="module">(\s*import \{ injectIntoGlobalHook \} from "\/@react-refresh";[\s\S]*?)<\/script>/)?.[1];
        const hgScripts = hgRefresh ? `'self' 'sha256-${createHash("sha256").update(hgRefresh).digest("base64")}'` : "'self'";
        const content = `default-src 'self'; script-src ${hgScripts}; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; ` +
          "worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
        return [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content }, injectTo: "head-prepend" }];
      },
    },
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const packs = hgCodecAssets(this, bundle, codecFlags);
        if (!enabled) return;
        const pdfFiles = hgPDFStaticFiles();
        for (const [fileName, source] of pdfFiles) this.emitFile({ type: "asset", fileName, source });
        const entries = hgScanAssets(bundle, pdfFiles);
        const worker = readFileSync(hgTemplate, "utf8");
        const id = hgSHA256(JSON.stringify({ entries, packs }) + worker).slice(0, 20);
        this.emitFile({
          type: "asset", fileName: "scan/hg_scan_sw.js",
          source: `const hgScanBuild = ${JSON.stringify({ id, entries, packs })};\n${worker}`,
        });
      },
    },
  };
}

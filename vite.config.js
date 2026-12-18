/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2025-09-11 09:31:27
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-04-18 11:00:00
 * @FilePath: /MLC_React/vite.config.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 *
 * Vite: 本地代理
 */
import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import domainDetectMiddleware, { domainDetectProxy } from "./proxy_until.js";
import hgWalletDevPlugin from "./hg_wallet_dev.js";
import hgScanBuild from "./hg_scan_build.js";

// https://vite.dev/config/
export default defineConfig({
  // BrowserRouter 使用站点根路径；深层网址直达时资源也必须从根路径加载。
  base: "/",
  plugins: [react(), domainDetectMiddleware(), hgWalletDevPlugin(), hgScanBuild()],
  build: {
    // Vite 7 默认 Safari 16.4；主站语法降级到适配规格的 Safari 16 基线。
    target: ["chrome107", "edge107", "firefox104", "safari16"],
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        scan: fileURLToPath(new URL("./scan/index.html", import.meta.url)),
      },
      output: {
        assetFileNames: ({ names }) => names.includes("pdf.worker.min.mjs")
          ? "scan/assets/hg_scan_pdf_worker-[hash][extname]" : "assets/[name]-[hash][extname]",
      },
    },
  },
  worker: {
    rollupOptions: {
      output: {
        // 新建 Worker 从脚本 URL 选择 SW；扫描脚本必须在 /scan/ 控制范围内。
        entryFileNames: ({ name }) => {
          if (name.startsWith("hg_scan_codec_")) return "scan/codecs/[name]-[hash].js";
          return name === "hg_scan_vision" ? "scan/assets/[name]-[hash].js" : "assets/[name]-[hash].js";
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5174,
    strictPort: true,
    proxy: {
      // 管理端通知接口由业务端口承载，权限由后端 IAM 检查。
      "/admin/v1/notification": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },
      // 域名检测的同源 DNS 代理，与本地原生诊断接口共用配置入口。
      ...domainDetectProxy,

      // 公网IP信息获取
      "/ipai": {
        target: "https://ipapi.co/json",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ipai/, ""),
      },

      // 后端上传文件静态资源
      "/uploads": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },

      // 更具体的 WebSocket 路径必须排在 /api/v1 前，确保 Upgrade 请求进入 gnet 8081。
      "/api/v1/video_danmaku/ws": {
        target: "ws://localhost:8081",
        ws: true,
        changeOrigin: true,
      },

      // Crawler 管理 API 由独立 hg_crawler 服务提供，避免转发到主服务 8080 后返回 404。
      "/api/v1/crawler": {
        target: "http://localhost:8090",
        changeOrigin: true,
      },

      // 后端新版 API 路径
      "/api/v1": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },

      // 其他 /api 调用（保留）
      "/api": {
        target: "https://itango.tencent.com/out/itango/myip",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },

      // 历史路径（兼容）
      "/auth": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },

      "/user": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },
    },
  },
});

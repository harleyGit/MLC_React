const HG_SIGN_STRIP_PREFIXES = [
  "/api/v1/im",
  "/api/v1/admin/notification", // 管理端模板独立路由组；Go 在验签前剥离该前缀。
  "/api/v1/notifications",
  "/api/v1/notification",
  "/admin/v1/notification",
  "/api/v1/auth",
  "/api/v1/user",
  "/api/v1/profile",
  "/api/v1/video_upload",
  "/api/v1/video_interactions",
  "/api/v1/video_comments",
  "/api/v1/video_danmaku",
  "/api/v1/bilibili",
  "/api/v1/iam",
  "/api/v1/ops",
  "/api/v1/wallet",
  "/api/v1/recharge",
  "/api/v1/mall",
  "/api/v1/commerce", // 生产 CNY 商品独立模块；缺失会导致 commerce 全部请求签名路径与后端不一致而被拒。
  "/api/v1/media", // 与 Go 媒体模块 StripPrefix 对齐；盘点请求须按 /admin/assets/list 验签。
  "/api/v1/scan", // 扫描服务先 StripPrefix，再使用同一套签名校验。
  "/api/v1/test",
  "/auth",
  "/user",
  "/profile",
  "/video_upload",
  "/bilibili",
  "/ops",
  "/test",
];

/**
 * 对齐 Go 根路由的 StripPrefix 行为，返回参与请求签名的模块内路径。
 * @param {string} path 完整 API 路径。
 * @returns {string} 去除已注册模块前缀后的签名路径。
 */
export function normalizeSignPath(path = "") {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  for (const prefix of HG_SIGN_STRIP_PREFIXES) {
    if (cleanPath === prefix) return "/";
    if (cleanPath.startsWith(`${prefix}/`)) return cleanPath.slice(prefix.length);
  }

  return cleanPath;
}

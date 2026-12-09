import hgNet from "../../../net_handle/hg_net_manager_vm"; // 请求层默认导出单例，不可再次 new。
import { HGMANAGER_API } from "../../../api/hg_api_constants";
import { hgIMEndpoint } from "../../../net_handle/hg_im_endpoint";

export const HG_MEDIA_INVENTORY_PAGE_SIZE = 20; // 服务端游标每页固定 20 条。
const hgUUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const hgInventorySceneCode = /^[a-z][a-z0-9_]{0,31}$/; // 与后端场景编码校验一致；盘点也接受有效的历史编码。
const hgInventorySources = new Set([
  "new", "legacy_mall", "legacy_video", "legacy_avatar", "legacy_im", "legacy_commerce", "legacy_commerce_category",
]); // 旧来源不开放下载；站内头像预览和少量旧图清理有独立规则。
const hgLegacyShopImages = new Set(["legacy_mall", "legacy_commerce", "legacy_commerce_category"]); // 与本地旧图清理的来源白名单一致。
const hgInventoryNumericID = (value) => typeof value === "string" &&
  /^[1-9]\d{0,19}$/.test(value) && (value.length < 20 || value <= "18446744073709551615"); // 规范的 uint64 主键字符串。
// 与后端本人低敏图片用途一致；仅用于展示入口，最终仍由后端重新核验。
const hgOwnerPreviewPurposes = new Set([
  "user_avatar", "user_cover", "product_main", "product_detail", "product_sku",
  "shop_logo", "video_cover", "comment_image", "marketing_poster",
]);
// 新媒体音视频草稿允许原上传者尝试操作；业务引用、归属和审核状态由服务端判定。
const hgDraftAVPurposes = new Set(["video_source", "comment_video", "chat_audio", "chat_video"]);
const hgAvatarPreviewMaxBytes = 10 * 1024 * 1024; // 与旧头像上传上限一致；不接收无限响应体。
const hgAvatarPreviewMIMEs = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]); // 仅接受 Go 返回的站内头像图片类别。

/** 本人媒体操作：页面不能指定 owner、对象键或审核状态。 */
export default class HGFileManagementVM {
  static formatFileSize(bytes) {
    return Number.isFinite(bytes) && bytes >= 0 ? `${(bytes / 1024 / 1024).toFixed(2)} MB` : "--";
  }

  /** 按服务端返回的场景进行界面预检；init 仍以数据库当前配置为准。 */
  static validateFile(file, scene) {
    if (!scene?.enabled || !file || !scene.mimes.includes(file.type) || file.size < 1 || file.size > scene.max) {
      throw new Error("业务用途、文件类型或大小不符合上传策略");
    }
  }

  /** 顺序执行；完成仅表示进入待审核，不代表可以引用。 */
  static async uploadFile(file, scene, hgOnInit, hgSignal) {
    HGFileManagementVM.validateFile(file, scene);
    if (!globalThis.crypto?.subtle || !globalThis.crypto.randomUUID) {
      throw new Error("上传需要 HTTPS 或 localhost 安全上下文");
    }
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    hgSignal?.throwIfAborted();
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const session = await hgNet.post(HGMANAGER_API.MEDIA_UPLOAD_INIT, {
      purpose: scene.value, mime_type: file.type, file_size: file.size, sha256, idempotency_key: crypto.randomUUID(),
    }, { signal: hgSignal, timeout: 15000 });
    if (!hgUUID.test(session?.asset_id) || !hgUUID.test(session?.upload_id) || session.status !== "pending" ||
        session.method !== "PUT" || session.required_headers?.["Content-Type"] !== file.type || !session.upload_url) {
      throw new Error("媒体上传凭据不符合协议");
    }
    hgOnInit?.(session.asset_id); // PUT 或完成确认失败时仍可按 ID 点查真实状态。
    hgSignal?.throwIfAborted();
    const target = hgIMEndpoint(session.upload_url, false); // 仅信任服务端预签名 URL；不向其传 JWT。
    const response = await fetch(target, {
      method: "PUT", body: file, headers: { "Content-Type": file.type }, credentials: "omit", redirect: "error", signal: hgSignal,
    });
    if (!response.ok) throw new Error("隔离区上传失败；对象未进入审核，稍后可重新申请");
    hgSignal?.throwIfAborted();
    const complete = await hgNet.post(HGMANAGER_API.MEDIA_UPLOAD_COMPLETE, { upload_id: session.upload_id }, { signal: hgSignal, timeout: 15000 });
    if (complete?.asset_id !== session.asset_id || complete?.status !== "processing") {
      throw new Error("完成确认未进入审核；请通过资源 ID 查询真实状态");
    }
    return session.asset_id;
  }

  /** 点查本人资源；全站盘点不能代替当前上传者的授权。 */
  static async getAsset(assetID) {
    if (!hgUUID.test(assetID)) throw new Error("请输入有效的资源 ID");
    const asset = await hgNet.get(HGMANAGER_API.MEDIA_ASSET_STATUS, { asset_id: assetID });
    if (asset?.asset_id !== assetID || typeof asset.status !== "string") throw new Error("资源状态响应不合法");
    return asset;
  }

  /** 种类和场景均在服务端分页前筛选；显式空场景查询新版盘点的所有来源。 */
  static async getInventory(kind = "", cursor = "", signal, purpose = "") {
    if (!["", "image", "video", "audio", "file"].includes(kind) ||
        typeof purpose !== "string" || (purpose && !hgInventorySceneCode.test(purpose)) ||
        typeof cursor !== "string" || cursor.length > 90) {
      throw new Error("媒体种类、场景或分页游标不合法");
    }
    const params = { kind, purpose, cursor, limit: HG_MEDIA_INVENTORY_PAGE_SIZE }; // 即使场景为空也声明新版盘点；换筛选时传空游标。
    const result = await hgNet.get(HGMANAGER_API.MEDIA_ADMIN_INVENTORY,
      params, { signal, timeout: 12000 });
    if (!Array.isArray(result?.items) || result.items.length > HG_MEDIA_INVENTORY_PAGE_SIZE || typeof result.next_cursor !== "string" || result.next_cursor.length > 90 ||
        result.items.some((item) => !hgInventorySources.has(item?.source) ||
          !["image", "video", "audio", "file"].includes(item?.kind) || (kind && kind !== item.kind) ||
          typeof item.id !== "string" || (purpose && purpose !== item.scene))) {
      throw new Error("媒体盘点响应不符合协议");
    }
    return result;
  }

  static canPreviewImage(asset) {
    return asset?.status === "ready" && typeof asset.mime_type === "string" &&
      asset.mime_type.startsWith("image/") && hgOwnerPreviewPurposes.has(asset.purpose);
  }

  /** 预判新媒体操作入口，绝不等价于服务端授权；旧头像另有只读预览。 */
  static canAdminActOn(asset) {
    return asset?.source === "new" && hgUUID.test(asset.id) &&
      (asset.kind === "file"
        ? asset.owned_by_me === true && (
          (asset.purpose === "chat_file" && ["application/pdf", "application/zip"].includes(asset.mime_type)) ||
          (asset.purpose === "support_evidence" && asset.mime_type === "application/pdf")
        )
        : hgOwnerPreviewPurposes.has(asset.purpose) || asset.owned_by_me === true && hgDraftAVPurposes.has(asset.purpose));
  }

  /** 区分已经预约和尚可申请的记录；有业务引用不改变原权限与审核条件。 */
  static isDeletionPending(hgAsset) {
    return hgAsset?.deletion_pending === true || hgAsset?.status === "deleting";
  }

  /** 普通文件仅对已审核资源开放；图片和音视频也可申请删除审核失败的文件。 */
  static canAdminDelete(asset) {
    return HGFileManagementVM.canAdminActOn(asset) &&
      !HGFileManagementVM.isDeletionPending(asset) &&
      (asset.status === "ready" || (asset.kind !== "file" && asset.status === "failed"));
  }

  /** 只区分已实现清理的旧商城图片来源，不能据此认定可操作。 */
  static isLegacyShopImage(hgAsset) {
    return hgLegacyShopImages.has(hgAsset?.source) && hgAsset.kind === "image";
  }

  /** 仅本人已完成上传且没被其他清理领取的旧图片；后端按权威行复查。 */
  static canAdminDeleteLegacyImage(hgAsset) {
    return HGFileManagementVM.isLegacyShopImage(hgAsset) && hgInventoryNumericID(hgAsset.id) &&
      hgAsset.owned_by_me === true && !HGFileManagementVM.isDeletionPending(hgAsset) &&
      (["legacy:1", "legacy:2"].includes(hgAsset.status) ||
        hgAsset.source === "legacy_mall" && hgAsset.status === "legacy:4");
  }

  /** 只对本人已封存、且直传及审核已结束的旧附件开放。 */
  static canAdminDeleteLegacyIM(hgAsset) {
    return hgAsset?.source === "legacy_im" && typeof hgAsset.id === "string" &&
      /^[0-9A-F]{32}$/.test(hgAsset.id) && hgAsset.owned_by_me === true &&
      !HGFileManagementVM.isDeletionPending(hgAsset) && hgAsset.legacy_im_cleanup_ready === true &&
      ["legacy:ready", "legacy:deleted"].includes(hgAsset.status);
  }

  /** 旧头像使用来源内数字 ID；不把本人标记当作授权，也不复用新媒体操作资格。 */
  static canAdminPreviewAvatar(hgItem) {
    return hgItem?.source === "legacy_avatar" && hgItem.kind === "image" &&
      hgInventoryNumericID(hgItem.id);
  }

  /**
   * 读取当前登录账号的权限快照，供盘点复核读取、删除和撤销操作，不修改 IAM 展示缓存。
   * @param {AbortSignal} hgSignal 当前列表请求的信号；离页或切换筛选时取消。
   */
  static getInventoryActionAccess(hgSignal) {
    return hgNet.get(HGMANAGER_API.IAM_ME_ACCESS, {}, {
      signal: hgSignal, headers: { "Cache-Control": "no-store" },
    });
  }

  /** 只向已签名的同站接口请求有界图片字节，不接受服务端或列表传入的外链。 */
  static async getAdminAvatarPreview(hgItem, hgSignal) {
    if (!HGFileManagementVM.canAdminPreviewAvatar(hgItem)) throw new Error("该头像记录不支持预览");
    try {
      const hgResult = await hgNet.get(HGMANAGER_API.MEDIA_ADMIN_AVATAR_PREVIEW, { avatar_id: hgItem.id }, {
        signal: hgSignal, timeout: 12000, responseType: "bytes", maxResponseBytes: hgAvatarPreviewMaxBytes,
      });
      const hgBlob = hgResult?.blob; // 由共享请求层限量读取；界面仅在弹窗打开期间保留。
      if (hgResult?.status !== 200 || !(hgBlob instanceof Blob) ||
          !hgAvatarPreviewMIMEs.has(hgBlob.type) || hgBlob.size < 1 || hgBlob.size > hgAvatarPreviewMaxBytes) {
        throw new Error("头像预览响应不是受支持的图片");
      }
      return hgBlob;
    } catch (hgError) {
      if (hgError?.status === 404) throw new Error("站内头像文件不存在或不可读，外链头像不支持预览。");
      throw hgError;
    }
  }

  /** 申请管理预览；只接受与列表 MIME 对应的短时受信地址。 */
  static async getAdminPreview(asset, signal) {
    if (!HGFileManagementVM.canAdminActOn(asset) || asset.status !== "ready" ||
        !["image", "video", "audio"].includes(asset.kind)) throw new Error("该资源不支持预览");
    const result = await hgNet.get(HGMANAGER_API.MEDIA_ADMIN_PREVIEW, { asset_id: asset.id }, { signal, timeout: 12000 });
    const expiresIn = asset.kind === "image" ? 30 : 300; // 允许音视频在短时窗口内分段读取。
    if (!result?.preview_url || result.mime_type !== asset.mime_type ||
        !result.mime_type.startsWith(`${asset.kind}/`) || result.expires_in !== expiresIn) {
      throw new Error("媒体预览响应不符合协议");
    }
    return hgIMEndpoint(result.preview_url, false);
  }

  /** 下载地址只在点击时申请；服务端重新校验未绑定业务，并签入附件响应头。 */
  static async getAdminDownloadURL(asset, signal) {
    if (!HGFileManagementVM.canAdminActOn(asset) || asset.kind !== "file" || asset.status !== "ready") {
      throw new Error("该资源不支持下载");
    }
    // 附件读授权保持短时有效，并要求响应类型与当前行匹配。
    const result = await hgNet.get(HGMANAGER_API.MEDIA_ADMIN_DOWNLOAD,
      { asset_id: asset.id }, { signal, timeout: 12000 });
    if (!result?.download_url || result.mime_type !== asset.mime_type || result.expires_in !== 30) {
      throw new Error("媒体下载响应不符合协议");
    }
    return hgIMEndpoint(result.download_url, false);
  }

  /** 只预约来源内单个资源；schedule_only 让尚未升级的服务器拒绝旧同步删除。 */
  static async requestAdminDelete(asset) {
    if (HGFileManagementVM.isLegacyShopImage(asset) || asset?.source === "legacy_im") {
      const hgIM = asset.source === "legacy_im"; // 私有附件和商城图片按来源走各自清理入口。
      const hgEligible = hgIM ? HGFileManagementVM.canAdminDeleteLegacyIM(asset) : HGFileManagementVM.canAdminDeleteLegacyImage(asset);
      if (!hgEligible) throw new Error("该旧资源当前不支持删除");
      const hgResult = await hgNet.post(hgIM ? HGMANAGER_API.MEDIA_ADMIN_LEGACY_IM_DELETE : HGMANAGER_API.MEDIA_ADMIN_LEGACY_IMAGE_DELETE,
        { id: asset.id, ...(hgIM ? {} : { source: asset.source }), schedule_only: true }, { timeout: 12000 });
      if (hgResult?.source !== asset.source || hgResult.id !== asset.id || hgResult.status !== "deleting") {
        throw new Error("未能确认旧资源删除预约，请刷新列表核对");
      }
      return hgResult;
    }
    if (!HGFileManagementVM.canAdminDelete(asset)) {
      throw new Error("该资源当前不支持删除");
    }
    const result = await hgNet.post(HGMANAGER_API.MEDIA_ADMIN_DELETE, { asset_id: asset.id, schedule_only: true }, { timeout: 12000 });
    if (result?.asset_id !== asset.id || !["deleting", "deleted"].includes(result.status)) {
      throw new Error("未能确认删除结果，请重新进入列表核对资源状态");
    }
    return result;
  }

  /** 新旧管理预约均使用服务端截止时间；不把自动清理或其他人的旧资源识别为可撤销。 */
  static canUndoAdminDelete(asset, now = Date.now()) {
    if (!HGFileManagementVM.isDeletionPending(asset)) return false;
    const hgLegacyOwn = asset.owned_by_me === true &&
      (HGFileManagementVM.isLegacyShopImage(asset) && hgInventoryNumericID(asset.id) ||
        asset.source === "legacy_im" && /^[0-9A-F]{32}$/.test(asset.id)); // 仅原上传者可撤销旧资源。
    return (hgLegacyOwn || HGFileManagementVM.canAdminActOn(asset)) &&
      Number.isSafeInteger(asset.undo_until_ms) && asset.undo_until_ms > now;
  }

  /** 截止时间由服务端签发给当前删除申请；后端仍使用数据库时间复核。 */
  static async undoAdminDelete(asset, signal) {
    if (!HGFileManagementVM.canUndoAdminDelete(asset)) throw new Error("撤销期限已过或资源不可撤销");
    if (asset.source !== "new") {
      const hgIM = asset.source === "legacy_im"; // 沿各来源原授权入口撤销，不能跨来源。
      const hgResult = await hgNet.post(
        hgIM ? HGMANAGER_API.MEDIA_ADMIN_LEGACY_IM_UNDO : HGMANAGER_API.MEDIA_ADMIN_LEGACY_IMAGE_UNDO,
        { id: asset.id, ...(hgIM ? {} : { source: asset.source }), undo_until_ms: asset.undo_until_ms },
        { signal, timeout: 12000 }
      );
      if (hgResult?.source !== asset.source || hgResult.id !== asset.id || hgResult.status !== "restored") {
        throw new Error("未能确认旧资源撤销结果，请刷新列表核对");
      }
      return hgResult;
    }
    const result = await hgNet.post(HGMANAGER_API.MEDIA_ADMIN_UNDO_DELETE,
      { asset_id: asset.id, undo_until_ms: asset.undo_until_ms }, { signal, timeout: 12000 });
    if (result?.asset_id !== asset.id || !["ready", "failed"].includes(result.status)) {
      throw new Error("未能确认撤销结果，请重新进入列表核对资源状态");
    }
    return result;
  }

  /** 下载授权仅供本人且已审核的低敏图片，后台不拥有跨用户预览权限。 */
  static async getImagePreviewURL(assetID, signal) {
    if (!hgUUID.test(assetID)) throw new Error("请输入有效的资源 ID");
    const result = await hgNet.get(HGMANAGER_API.MEDIA_ASSET_DOWNLOAD, { asset_id: assetID }, { signal });
    if (!result?.download_url || result.expires_in !== 30) throw new Error("私有读取授权不可用");
    return hgIMEndpoint(result.download_url, false);
  }

  static async previewImage(asset) {
    if (!HGFileManagementVM.canPreviewImage(asset)) throw new Error("仅可打开本人已审核的低敏图片");
    window.open(await HGFileManagementVM.getImagePreviewURL(asset.asset_id), "_blank", "noopener,noreferrer");
  }
}

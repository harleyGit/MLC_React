import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { transformSync } from "@swc/core";
import { hgTableColumns, hgTableProps } from "../../../../../components/hg_table/hg_table_contract.js";
import { hgEvaluateAccess } from "../../../../../modules/iam/hg_access_evaluator.js";
import { HG_PERMISSIONS } from "../../../../../modules/iam/hg_permission_codes.js";

const hgRequire = createRequire(import.meta.url);
const hgID = "6de54632-12ea-47b4-9bee-5034decf22e8";
const hgReadyImage = { source: "new", id: hgID, status: "ready", kind: "image", mime_type: "image/jpeg", purpose: "user_avatar", scene: "user_avatar" };
const hgReadyVideo = { ...hgReadyImage, id: "6de54632-12ea-47b4-9bee-5034decf22e9", kind: "video", mime_type: "video/mp4", purpose: "video_source", scene: "video_source", owned_by_me: true };
const hgReadyFile = { ...hgReadyImage, id: "6de54632-12ea-47b4-9bee-5034decf22e0", kind: "file", mime_type: "application/pdf", purpose: "support_evidence", scene: "support_evidence", owned_by_me: true };
const hgInventoryEndpoint = "/api/v1/media/admin/assets/list";
const hgScenesEndpoint = "/api/v1/media/scenes";
const hgPreviewEndpoint = "/api/v1/media/admin/assets/preview";
const hgAvatarPreviewEndpoint = "/api/v1/media/admin/avatars/preview";
const hgDownloadEndpoint = "/api/v1/media/admin/assets/download";
const hgDeleteEndpoint = "/api/v1/media/admin/assets/delete";
const hgUndoEndpoint = "/api/v1/media/admin/assets/delete/undo";
const hgDownloadResponse = { download_url: "https://store.example.invalid/file", mime_type: hgReadyFile.mime_type, expires_in: 30 };

/** 加载实际页面与 VM，只替换样式、UI 叶子节点和请求传输层。 */
function hgLoadModule(file, dependencies, hgDocument) {
  const { code } = transformSync(readFileSync(new URL(file, import.meta.url), "utf8"), {
    jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
    module: { type: "commonjs" },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", "document", code)((name) => {
    if (name in dependencies) return dependencies[name];
    if (name === "react") return hgRequire(name);
    if (name.endsWith(".css")) return {};
    if (name.startsWith("../../../../../components/")) return () => null;
    throw new Error(`未知依赖：${name}`);
  }, module, module.exports, hgDocument);
  return module.exports;
}

function hgCreatePage(get, post, { hgDocument, onError } = {}) {
  const vm = hgLoadModule("../hg_file_management_vm.jsx", {
    "../../../net_handle/hg_net_manager_vm": { get, post },
    "../../../api/hg_api_constants": { HGMANAGER_API: { MEDIA_ADMIN_INVENTORY: hgInventoryEndpoint, MEDIA_ADMIN_PREVIEW: hgPreviewEndpoint, MEDIA_ADMIN_AVATAR_PREVIEW: hgAvatarPreviewEndpoint, MEDIA_ADMIN_DOWNLOAD: hgDownloadEndpoint, MEDIA_ADMIN_DELETE: hgDeleteEndpoint, MEDIA_ADMIN_UNDO_DELETE: hgUndoEndpoint } },
    "../../../net_handle/hg_im_endpoint": hgLoadModule("../../../../net_handle/hg_im_endpoint.jsx", {}),
  });
  const sceneOptions = hgLoadModule("../../../../net_handle/hg_media_scene_options.jsx", {
    "./hg_net_manager_vm.jsx": { get },
    "../api/hg_api_constants.jsx": { HGMANAGER_API: { MEDIA_SCENES: hgScenesEndpoint } },
  });
  const { default: Page } = hgLoadModule("./hg_file_list_page.jsx", {
    "../hg_file_management_vm": vm,
    "../../../../../components/hg_table/hg_table_contract": { hgTableColumns, hgTableProps },
    "../../../../../components/hg_message/hg_message_page": { hgMessage: { success() {}, error: onError } },
    "../../../../../modules/iam/hg_access_evaluator": { hgEvaluateAccess },
    "../../../../../modules/iam/hg_iam_provider": { HGIAMContext: hgRequire("react").createContext(null) },
    "../../../../../modules/iam/hg_permission_codes": { HG_PERMISSIONS },
    "../../../../../modules/net_handle/hg_media_scene_options.jsx": sceneOptions,
  }, hgDocument);
  const page = new Page({});
  page.setState = (next) => { page.state = { ...page.state, ...(typeof next === "function" ? next(page.state) : next) }; };
  page.hgMounted = true;
  page.context = { snapshot: {
    expires_at: new Date(Date.now() + 30_000).toISOString(),
    grants: [HG_PERMISSIONS.MEDIA_INVENTORY_READ, HG_PERMISSIONS.MEDIA_ASSET_PREVIEW, HG_PERMISSIONS.MEDIA_ASSET_DELETE]
      .map((permission) => ({ permission, scope_type: "global", scope_id: "" })),
  } };
  page.setState({ previewAvailable: true, deleteAvailable: true });
  return page;
}

test("盘点使用服务端游标分页，换种类或场景清空游标，同一组合才可翻页", async () => {
  const requests = [];
  const oldAvatar = { source: "legacy_avatar", id: "12", kind: "image", purpose: "legacy_avatar", scene: "user_avatar", status: "legacy:unverified" };
  const page = hgCreatePage(async (url, params) => {
    requests.push({ url, ...params });
    if (params.purpose === "user_avatar") {
      return {
        items: params.kind === "audio" ? [] : [oldAvatar],
        next_cursor: params.kind === "image" && !params.cursor ? "image:user_avatar:3:12" : "",
      };
    }
    return { items: params.kind === "audio" ? [] : [hgReadyImage], next_cursor: params.cursor || params.kind ? "" : "::0:" + hgID };
  });
  const table = () => page.renderInventory().props.children[1].props;
  await page.loadInventory("", "", 0);
  assert.deepEqual(table().pagination, { mode: "cursor", current: 1, pageSize: 20, hasPreviousPage: false, hasNextPage: true });
  assert.deepEqual(table().dataSource, [hgReadyImage]);
  table().onChange({ current: 4 });
  assert.equal(requests.length, 1);

  await table().onChange({ current: 2 });
  assert.deepEqual(table().pagination, { mode: "cursor", current: 2, pageSize: 20, hasPreviousPage: true, hasNextPage: false });
  await table().onChange({ current: 1 });
  await page.loadInventory("audio", "", 0);
  assert.deepEqual(requests, [
    { url: hgInventoryEndpoint, kind: "", purpose: "", cursor: "", limit: 20 },
    { url: hgInventoryEndpoint, kind: "", purpose: "", cursor: "::0:" + hgID, limit: 20 },
    { url: hgInventoryEndpoint, kind: "", purpose: "", cursor: "", limit: 20 },
    { url: hgInventoryEndpoint, kind: "audio", purpose: "", cursor: "", limit: 20 },
  ]);
  assert.deepEqual(table().dataSource, []);
  assert.equal(table().pagination.hasPreviousPage, false);

  const selectScene = () => page.renderSceneFilter(false).props.children[0].props.children[1].props;
  const selectKind = () => page.renderFilters().props.children[0].props.children[1].props;
  await selectScene().onChange("user_avatar");
  assert.equal(table().pagination.current, 1);
  assert.deepEqual(table().dataSource, []);
  await selectKind().onChange("image");
  assert.deepEqual(table().dataSource, [oldAvatar]);
  assert.equal(page.hgColumns.find((column) => column.dataIndex === "scene").render(oldAvatar.scene, oldAvatar), "用户头像");
  await table().onChange({ current: 2 });
  await selectKind().onChange("");
  assert.equal(table().pagination.current, 1);
  assert.deepEqual(requests.slice(4), [
    { url: hgInventoryEndpoint, kind: "audio", purpose: "user_avatar", cursor: "", limit: 20 },
    { url: hgInventoryEndpoint, kind: "image", purpose: "user_avatar", cursor: "", limit: 20 },
    { url: hgInventoryEndpoint, kind: "image", purpose: "user_avatar", cursor: "image:user_avatar:3:12", limit: 20 },
    { url: hgInventoryEndpoint, kind: "", purpose: "user_avatar", cursor: "", limit: 20 },
  ]);
});

test("场景选项按接口分批，切换批次不清除已选场景；新旧商城来源可展示但旧图不能预览", async () => {
  const calls = [];
  const scene = (value, label) => ({ value, label, module: "shop", mimes: ["image/png"], max: 1024, enabled: true });
  const page = hgCreatePage(async (url, params) => {
    calls.push({ url, ...params });
    if (url === hgScenesEndpoint) {
      return params.cursor
        ? { items: [scene("product_main", "商品图")], next_cursor: "" }
        : { items: [scene("custom_photo", "活动图片")], next_cursor: "custom_photo" };
    }
    return { items: params.purpose === "product_main"
      ? ["legacy_mall", "legacy_commerce"].map((source) => ({ source, id: "1", kind: "image", purpose: source, scene: "product_main" }))
      : params.purpose === "category_image"
        ? [{ source: "legacy_commerce_category", id: "1", kind: "image", purpose: "legacy_commerce_category", scene: "category_image" }]
        : [], next_cursor: "" };
  });
  const selectScene = () => page.renderSceneFilter(false).props.children[0].props.children[1].props;
  await page.loadScenes("");
  await selectScene().onChange("custom_photo");
  await page.loadScenes("custom_photo");
  assert.equal(selectScene().value, "custom_photo");
  assert.equal(selectScene().options.find(({ value }) => value === "custom_photo").label, "活动图片");
  assert.ok(selectScene().options.some(({ value }) => value === "category_image"));
  await selectScene().onChange("product_main");
  assert.deepEqual(page.state.items.map(({ source }) => source), ["legacy_mall", "legacy_commerce"]);
  assert.ok(page.state.items.every((item) => !page.canPreview(item) && !page.canDelete(item)));
  await selectScene().onChange("category_image");
  assert.deepEqual(page.state.items.map(({ source }) => source), ["legacy_commerce_category"]);
  assert.equal(page.canPreview(page.state.items[0]), false);
  assert.deepEqual(calls.filter(({ url }) => url === hgScenesEndpoint), [
    { url: hgScenesEndpoint, cursor: "", limit: 50 },
    { url: hgScenesEndpoint, cursor: "custom_photo", limit: 50 },
  ]);
});

test("表格始终显示操作：图片和视频显示预览，普通文件显示下载，旧资源禁用并说明原因", async () => {
  const hgOwnAvatar = {
    source: "legacy_avatar", id: "12", kind: "image", purpose: "legacy_avatar", scene: "user_avatar",
    status: "legacy:unverified", owned_by_me: true,
    file_name: "hg_user_20260101120000012345678_000001_0123456789abcdef.webp",
  };
  const hgOtherAvatar = { ...hgOwnAvatar, id: "9", owned_by_me: false }; // 即使回包误带文件名，也不在页面展示。
  const rows = [hgReadyImage, hgReadyVideo, hgReadyFile, { ...hgReadyFile, source: "legacy_im" }, hgOwnAvatar, hgOtherAvatar];
  const page = hgCreatePage(async () => ({ items: rows, next_cursor: "", preview_available: true, delete_available: true }));
  await page.loadInventory("", "", 0);
  const table = page.renderInventory().props.children[1].props;
  const action = table.columns.find((column) => column.key === "action");
  const hgSource = table.columns.find((column) => column.dataIndex === "source");
  const hgIdentifier = table.columns.find((column) => column.dataIndex === "id");
  assert.equal(hgSource.render(hgOwnAvatar.source, hgOwnAvatar), "本人当前头像");
  assert.equal(hgSource.render(hgOtherAvatar.source, hgOtherAvatar), "旧用户头像");
  const [hgOwnID, hgFileNameNode] = hgIdentifier.render(hgOwnAvatar.id, hgOwnAvatar).props.children;
  assert.equal(hgOwnID, hgOwnAvatar.id);
  assert.equal(hgFileNameNode.type, "span");
  assert.equal(hgFileNameNode.props.children, hgOwnAvatar.file_name);
  assert.equal(hgIdentifier.render(hgOtherAvatar.id, hgOtherAvatar), hgOtherAvatar.id);
  action.render(null, hgOwnAvatar).props.children[0].props.onClick();
  const hgDetails = page.renderDetail().props.children[0].props.children;
  const hgDetailIdentifier = hgDetails.find((field) => field.key === "id").props.children[1].props.children;
  assert.equal(hgDetailIdentifier.props.children[1].props.children, hgOwnAvatar.file_name);
  assert.deepEqual(table.dataSource.map((item) => {
    const [detail, read, remove] = action.render(null, item).props.children;
    return [detail.props.children, read.props.children.props.children, read.props.children.props.disabled,
      remove.props.children.props.children, remove.props.children.props.disabled];
  }), [
    ["详情", "预览", false, "删除", false],
    ["详情", "预览", false, "删除", false],
    ["详情", "下载", false, "删除", false],
    ["详情", "下载", true, "删除", true],
    ["详情", "预览", true, "删除", true],
    ["详情", "预览", true, "删除", true],
  ]);
  for (const item of [
    { ...hgReadyFile, owned_by_me: false },
    { ...hgReadyFile, status: "failed" },
    { ...hgReadyFile, purpose: "user_identity" },
  ]) {
    const [, read, remove] = action.render(null, item).props.children;
    assert.equal(read.props.children.props.disabled, true);
    assert.equal(remove.props.children.props.disabled, true);
    assert.ok(read.props.title);
    assert.ok(remove.props.title);
  }
  page.context.snapshot.grants = [];
  const [, read, remove] = action.render(null, hgReadyFile).props.children;
  assert.match(read.props.title, /media:asset:preview/);
  assert.match(remove.props.title, /media:asset:delete/);
  assert.equal(read.props.children.props.disabled, true);
  assert.equal(remove.props.children.props.disabled, true);
});

test("后端未启用媒体操作时，表格保留按钮，页面与详情说明原因且不发出操作请求", async () => {
  const calls = [];
  const page = hgCreatePage(async (url) => {
    calls.push(url);
    return { items: [hgReadyFile], next_cursor: "", preview_available: false, delete_available: false };
  });
  await page.loadInventory("", "", 0);
  const [detail, read, remove] = page.renderActions(hgReadyFile).props.children;
  assert.equal(read.props.children.props.disabled, true);
  assert.equal(remove.props.children.props.disabled, true);
  assert.match(read.props.title, /未启用媒体读取/);
  assert.match(remove.props.title, /未启用媒体清理/);
  assert.match(page.renderActionHint().props.children.join(""), /未启用媒体读取.+未启用媒体清理/);
  detail.props.onClick();
  assert.deepEqual(page.renderDetail().props.children[1].map((hint) => hint.props.children),
    [read.props.title, remove.props.title]);
  await read.props.children.props.onClick();
  remove.props.children.props.onClick();
  assert.equal(page.renderDelete(), null);
  assert.deepEqual(calls, [hgInventoryEndpoint]);
});

test("双权限可预览他人的站内头像，不依赖封存签名，关闭释放图片", async () => {
  const hgAvatar = { source: "legacy_avatar", id: "9", kind: "image", purpose: "legacy_avatar", scene: "user_avatar", status: "legacy:unverified" };
  const hgReadCalls = [];
  const hgBlob = new Blob(["测试图片字节"], { type: "image/png" });
  const page = hgCreatePage(async (url, params, options) => {
    if (url === hgInventoryEndpoint) return {
      items: [hgAvatar], next_cursor: "", avatar_preview_available: true, preview_available: false, delete_available: true,
    };
    hgReadCalls.push({ url, params, options });
    return { blob: hgBlob, status: 200 };
  });
  await page.loadInventory("", "", 0, "user_avatar");
  const [, hgRead, hgRemove] = page.renderActions(hgAvatar).props.children;
  assert.equal(hgRead.props.children.props.disabled, false);
  assert.equal(hgRemove.props.children.props.disabled, true);
  assert.equal(page.canDownload({ ...hgAvatar, kind: "file" }), false);
  assert.equal(hgReadCalls.length, 0);
  await hgRead.props.children.props.onClick();
  assert.equal(hgReadCalls.length, 1);
  assert.equal(hgReadCalls[0].url, hgAvatarPreviewEndpoint);
  assert.deepEqual(hgReadCalls[0].params, { avatar_id: "9" });
  assert.equal(hgReadCalls[0].options.responseType, "bytes");
  assert.equal(hgReadCalls[0].options.maxResponseBytes, 10 * 1024 * 1024);
  const hgURL = page.state.preview.url;
  assert.match(hgURL, /^blob:/);
  assert.equal(page.renderPreview().props.title, "用户头像预览");
  assert.equal(page.renderPreview().props.children.props.alt, "用户当前头像");
  page.closePreview();
  assert.equal(hgReadCalls[0].options.signal.aborted, true);
  assert.equal(page.state.preview, null);
  await assert.rejects(fetch(hgURL));

  // 两项权限均由现有 IAM 预判；藏按钮之外，直接调用页面处理函数也不得发起请求。
  const hgGrants = page.context.snapshot.grants;
  const hgOldColumns = page.renderInventory().props.children[1].props.columns;
  for (const hgPermission of [HG_PERMISSIONS.MEDIA_INVENTORY_READ, HG_PERMISSIONS.MEDIA_ASSET_PREVIEW]) {
    page.context.snapshot.grants = hgGrants.filter((grant) => grant.permission !== hgPermission);
    assert.notEqual(page.renderInventory().props.children[1].props.columns, hgOldColumns);
    assert.equal(page.canPreview(hgAvatar), false);
    assert.match(page.getReadUnavailableReason(hgAvatar), /media:inventory:read.*media:asset:preview/);
    await page.handlePreview(hgAvatar);
  }
  assert.equal(hgReadCalls.length, 1);
});

test("头像缺失或外链提示无法读取，关闭后忽略迟到响应", async () => {
  const hgAvatar = { source: "legacy_avatar", id: "9", kind: "image", purpose: "legacy_avatar", scene: "user_avatar" };
  let hgFinish;
  let hgSignal;
  const page = hgCreatePage(async (url, _params, options) => {
    if (url === hgInventoryEndpoint) return { items: [hgAvatar], next_cursor: "", avatar_preview_available: true };
    if (!hgSignal) {
      hgSignal = options.signal;
      throw { status: 404, message: "文件不存在" };
    }
    hgSignal = options.signal;
    return new Promise((resolve) => { hgFinish = resolve; });
  });
  await page.loadInventory("", "", 0, "user_avatar");
  await page.handlePreview(hgAvatar);
  assert.match(page.state.preview.error, /不存在或不可读.*外链头像不支持/);
  assert.equal(page.hgAvatarPreviewURL, null);
  const hgPending = page.handlePreview(hgAvatar);
  page.closePreview();
  assert.equal(hgSignal.aborted, true);
  hgFinish({ blob: new Blob(["测试图片"], { type: "image/webp" }), status: 200 });
  await hgPending;
  assert.equal(page.state.preview, null);
  assert.equal(page.hgAvatarPreviewURL, null);
});

test("点击文件下载时才申请签名，并交给浏览器下载，不打开预览", async () => {
  const calls = [];
  let finish;
  let clicked = 0;
  let removed = 0;
  const link = { click() { clicked++; }, remove() { removed++; } };
  const page = hgCreatePage((url, params) => {
    calls.push({ url, params });
    return new Promise((resolve) => { finish = resolve; });
  }, undefined, { hgDocument: {
    createElement(tag) { assert.equal(tag, "a"); return link; },
    body: { appendChild(node) { assert.equal(node, link); } },
  } });
  const download = page.renderActions(hgReadyFile).props.children[1].props.children;
  assert.equal(download.props.children, "下载");
  assert.equal(calls.length, 0);
  const pending = download.props.onClick();
  await download.props.onClick();
  assert.deepEqual(calls, [{ url: hgDownloadEndpoint, params: { asset_id: hgReadyFile.id } }]);
  assert.equal(page.renderActions(hgReadyFile).props.children[1].props.children.props.loading, true);
  finish(hgDownloadResponse);
  await pending;
  assert.equal(clicked, 1);
  assert.equal(removed, 1);
  assert.equal(link.href, hgDownloadResponse.download_url);
  assert.equal(link.download, "");
  assert.equal(link.rel, "noreferrer");
  assert.equal(page.state.downloadingId, null);
  assert.equal(page.state.preview, null);
});

test("拒绝非 HTTPS／不匹配的下载授权；切换筛选取消签名且旧响应不会触发下载", async () => {
  const errors = [];
  let finish;
  let signal;
  const page = hgCreatePage((url, _params, options) => {
    if (url === hgInventoryEndpoint) return { items: [], next_cursor: "" };
    signal = options.signal;
    return new Promise((resolve) => { finish = resolve; });
  }, undefined, { onError: (error) => errors.push(error) });
  let attempt = page.handleDownload(hgReadyFile);
  finish({ ...hgDownloadResponse, download_url: "http://store.example.invalid/file" });
  await attempt;
  assert.match(errors[0], /HTTPS/);
  attempt = page.handleDownload(hgReadyFile);
  finish({ ...hgDownloadResponse, mime_type: "application/zip" });
  await attempt;
  assert.match(errors[1], /响应不符合协议/);

  attempt = page.handleDownload(hgReadyFile);
  await page.loadInventory("image", "", 0);
  assert.equal(signal.aborted, true);
  finish(hgDownloadResponse);
  await attempt;
  assert.equal(page.state.downloadingId, null);
  assert.equal(errors.length, 2);
});

test("管理端预览真正获取签名，并使用图片、视频、音频播放器", async () => {
  let requests = 0;
  let media = hgReadyImage;
  const page = hgCreatePage(async (url, params) => {
    requests++;
    assert.equal(url, hgPreviewEndpoint);
    assert.deepEqual(params, { asset_id: hgID });
    return { preview_url: "https://store.example.invalid/media", mime_type: media.mime_type, expires_in: media.kind === "image" ? 30 : 300 };
  });
  await page.handlePreview({ ...hgReadyImage, source: "legacy_im" });
  await page.handlePreview({ ...hgReadyImage, purpose: "user_identity" });
  assert.equal(requests, 0);
  for (const [kind, mime, purpose, tag] of [
    ["image", "image/jpeg", "user_avatar", "img"],
    ["video", "video/mp4", "video_source", "video"],
    ["audio", "audio/mpeg", "chat_audio", "audio"],
  ]) {
    media = { ...hgReadyImage, kind, mime_type: mime, purpose, owned_by_me: true };
    await page.handlePreview(media);
    assert.equal(page.renderPreview().props.children.type, tag);
  }
  assert.equal(requests, 3);
  await page.handlePreview({ ...media, owned_by_me: false });
  assert.equal(requests, 3);
  assert.equal(page.state.preview.url, "https://store.example.invalid/media");
  page.closePreview();
  page.handleMediaError("https://store.example.invalid/media");
  assert.equal(page.state.preview, null);
});

test("服务端拒绝读取时不生成预览地址，关闭弹窗会取消未完成的签名请求", async () => {
  let finish;
  let signal;
  const page = hgCreatePage(async (_url, _params, options) => {
    signal = options.signal;
    return new Promise((resolve, reject) => { finish = { resolve, reject }; });
  });
  const denied = page.handlePreview(hgReadyImage);
  finish.reject(new Error("无权读取"));
  await denied;
  assert.match(page.state.preview.error, /无权读取/);
  assert.equal(page.state.preview.url, undefined);

  const canceled = page.handlePreview(hgReadyImage);
  page.closePreview();
  assert.equal(signal.aborted, true);
  finish.resolve({ preview_url: "https://store.example.invalid/image", mime_type: "image/jpeg", expires_in: 30 });
  await canceled;
  assert.equal(page.state.preview, null);
});

test("所有行可看详情；有权限的新资源二次确认后才发出删除请求", async () => {
  const legacy = { ...hgReadyImage, source: "legacy_mall" };
  const calls = [];
  let finish;
  const page = hgCreatePage(undefined, (url, params) => {
    calls.push({ url, params });
    return new Promise((resolve) => { finish = resolve; });
  });
  page.setState({ items: [legacy, hgReadyImage] });
  const [detail, legacyPreview, legacyDelete] = page.renderActions(legacy).props.children;
  assert.equal(legacyPreview.props.children.props.disabled, true);
  assert.equal(legacyDelete.props.children.props.disabled, true);
  assert.match(legacyPreview.props.title, /旧链路资源/);
  assert.match(legacyDelete.props.title, /旧链路资源/);
  detail.props.onClick();
  assert.equal(page.renderDetail().props.title, "资源详情");
  page.renderDetail().props.onClose();
  assert.equal(page.renderDetail(), null);

  const deleteButton = page.renderActions(hgReadyImage).props.children[2].props.children;
  deleteButton.props.onClick();
  assert.equal(calls.length, 0);
  const confirmButton = page.renderDelete().props.footer.props.children[1];
  const deletion = confirmButton.props.onClick();
  await confirmButton.props.onClick();
  assert.deepEqual(calls, [{ url: hgDeleteEndpoint, params: { asset_id: hgID } }]);
  const undoUntil = Date.now() + 900_000;
  finish({ asset_id: hgID, status: "deleting", undo_until_ms: undoUntil });
  await deletion;
  assert.equal(page.state.items[0].status, "ready");
  assert.equal(page.state.items[1].status, "deleting");
  assert.equal(page.state.items[1].undo_until_ms, undoUntil);
  assert.equal(page.renderActions(page.state.items[1]).props.children[2].props.children.props.children, "撤销删除");
  assert.equal(page.renderDelete(), null);

  page.context.snapshot.grants = [];
  const [, read, remove] = page.renderActions(hgReadyImage).props.children;
  assert.equal(read.props.children.props.disabled, true);
  assert.equal(remove.props.children.props.disabled, true);
});

test("刷新后可撤销当前删除申请，只提交一次并恢复服务端返回的状态", async () => {
  const pending = { ...hgReadyImage, status: "deleting", undo_until_ms: Date.now() + 300_000 };
  const calls = [];
  let finish;
  const page = hgCreatePage(async () => ({
    items: [pending], next_cursor: "", preview_available: true, delete_available: true,
  }), (url, params) => {
    calls.push({ url, params });
    return new Promise((resolve) => { finish = resolve; });
  });
  await page.loadInventory("", "", 0);
  const button = (row) => page.renderActions(row).props.children[2].props.children.props;
  assert.equal(button({ ...pending, undo_until_ms: Date.now() - 1 }).children, "删除");
  assert.equal(button({ ...pending, undo_until_ms: undefined }).disabled, true);
  const undo = button(page.state.items[0]);
  assert.equal(undo.children, "撤销删除");
  const request = undo.onClick();
  await undo.onClick();
  assert.deepEqual(calls, [{ url: hgUndoEndpoint, params: { asset_id: hgID, undo_until_ms: pending.undo_until_ms } }]);
  assert.equal(button(pending).loading, true);
  finish({ asset_id: hgID, status: "failed" });
  await request;
  assert.equal(page.state.items[0].status, "failed");
  assert.equal(page.state.items[0].undo_until_ms, undefined);
});

test("撤销必须有删除权限；后端拒绝时不伪造恢复状态", async () => {
  const pending = { ...hgReadyImage, status: "deleting", undo_until_ms: Date.now() + 10_000 };
  const errors = [];
  let requests = 0;
  const page = hgCreatePage(undefined, async () => {
    requests++;
    throw new Error("撤销期限已过");
  }, { onError: (error) => errors.push(error) });
  page.setState({ items: [pending] });
  const grants = page.context.snapshot.grants;
  page.context.snapshot.grants = [];
  await page.handleUndoDelete(pending);
  assert.equal(requests, 0);
  page.context.snapshot.grants = grants;
  await page.handleUndoDelete(pending);
  assert.equal(requests, 1);
  assert.equal(page.state.items[0].status, "deleting");
  assert.deepEqual(errors, ["撤销期限已过"]);
});

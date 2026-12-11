import assert from "node:assert/strict";
import test from "node:test";
import { hgNewPublishDraft, hgPublishPresentation, hgPublishWorkspaceSnapshot, hgReadWorkspaceForm, hgWorkspaceSectionDigest, hgWorkspaceSections } from "./hg_publish_contract.js";

test("自动保存不包含本地文件和临时 URL，已上传素材保留稳定引用", () => {
  const hgDraft = hgNewPublishDraft();
  hgDraft.media = [{ key: "pending", preview: "blob:test", file: {} }, { key: "ready", url: "/asset.jpg", preview: "blob:asset" }];
  const hgResult = hgPublishWorkspaceSnapshot({ hgDraft, hgTemplate: { templateVersion: 7 }, hgBatch: {} });
  assert.deepEqual(hgResult.draft.media, [{ key: "ready", url: "/asset.jpg", name: undefined }]);
  assert.equal(hgResult.templateVersion, 7);
  assert.equal(JSON.stringify(hgResult).includes("blob:"), false);
});

test("待发布文档只提交安全素材映射，并保留图文块顺序", () => {
  const hgDraft = hgNewPublishDraft();
  hgDraft.media = [{ key: "ready" }];
  hgDraft.galleryAlt = { ready: "细节图", gone: "旧图" };
  hgDraft.document.blocks = [
    { blockId: "t1", type: "heading", props: { text: "概览", level: 2 } },
    { blockId: "t2", type: "image", props: { imageURL: "ready", alt: "正面" } },
  ];
  const hgResult = hgPublishPresentation(hgDraft, new Map([["ready", "/asset.jpg"]]), [], new Set());
  assert.deepEqual(hgResult.galleryAlt, { "/asset.jpg": "细节图" });
  assert.deepEqual(hgResult.document.blocks.map(({ blockId }) => blockId), ["t1", "t2"]);
  assert.equal(hgResult.document.blocks[1].props.imageURL, "/asset.jpg");
});

test("分段工作稿恢复锁定模板以及既有 SKU，只替换实际变化的字段所在段", () => {
  const hgDraft = hgNewPublishDraft();
  hgDraft.title = "原商品名称";
  hgDraft.edits = { "[]": { price: "123.00" } };
  const hgLegacy = hgPublishWorkspaceSnapshot({
    hgDraft, hgBatch: { stock: "5" }, hgTemplate: { templateVersion: 8, templateFingerprint: "fixed-template" },
  });
  const hgRestored = hgReadWorkspaceForm({ form: hgLegacy, basic: { title: "新商品名称", selections: { fake: ["anything"] } } });
  assert.equal(hgRestored.draft.title, "新商品名称");
  assert.deepEqual(hgRestored.draft.selections, {});
  assert.deepEqual(hgRestored.draft.edits, hgDraft.edits);
  assert.equal(hgRestored.templateVersion, 8);
  assert.equal(hgRestored.templateFingerprint, "fixed-template");
  assert.deepEqual(hgReadWorkspaceForm(hgWorkspaceSections(hgRestored)), hgRestored);
  const hgOriginalMedia = { media: [{ key: "1", url: "/cover.jpg" }, { key: "2", url: "/next.jpg" }] };
  const hgDatabaseMedia = { media: [{ url: "/cover.jpg", key: "1" }, { url: "/next.jpg", key: "2" }] };
  assert.equal(hgWorkspaceSectionDigest(hgOriginalMedia), hgWorkspaceSectionDigest(hgDatabaseMedia));
  assert.notEqual(hgWorkspaceSectionDigest(hgOriginalMedia), hgWorkspaceSectionDigest({ media: hgDatabaseMedia.media.toReversed() }));
});

import assert from "node:assert/strict";
import test from "node:test";
import { hgNewPublishDraft, hgPublishPresentation, hgPublishWorkspaceSnapshot } from "./hg_publish_contract.js";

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

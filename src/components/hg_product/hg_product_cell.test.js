import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { transformSync } from "@swc/core";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as HGReactRouter from "react-router-dom";
import * as hgImagePolicy from "../hg_image/hg_image_policy.js";
import { hgProductImage } from "../../modules/pages/mall/hg_product_cell_data.js";

/** 只转换组件及其本地组件依赖；CSS Modules 替身保留类名，完全不触发网络。 */
function hgLoadProductComponent(hgFile) {
  const hgModule = { exports: {} };
  const hgRequire = createRequire(hgFile);
  const { code: hgCode } = transformSync(readFileSync(hgFile, "utf8"), {
    filename: hgFile.pathname,
    jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
    module: { type: "commonjs" },
  });
  new Function("require", "module", "exports", hgCode)((hgName) => {
    if (hgName.endsWith(".css")) return { __esModule: true, default: new Proxy({}, { get: (_, hgKey) => hgKey }) };
    if (hgName === "react-router-dom") return HGReactRouter;
    if (hgName.endsWith("hg_image_policy.js")) return hgImagePolicy;
    if (hgName.startsWith(".") && hgName.endsWith(".jsx")) return hgLoadProductComponent(new URL(hgName, hgFile));
    return hgRequire(hgName);
  }, hgModule, hgModule.exports);
  return hgModule.exports;
}

const { default: HGProductCell } = hgLoadProductComponent(new URL("./hg_product_cell.jsx", import.meta.url));
const { default: HGAdaptiveImage } = hgLoadProductComponent(new URL("../hg_image/hg_adaptive_image.jsx", import.meta.url));

test("管理端全部 contain、网格只裁剪近方图，焦点和显式策略按契约生效", () => {
  const { hgResolveImageFit, hgResolveImagePosition } = hgImagePolicy;
  for (const [width, height] of [[800, 800], [1920, 1080], [1080, 1920], [8000, 800], [800, 8000], [64, 64]]) {
    assert.equal(hgResolveImageFit({ width, height, fit: "cover" }, "management"), "contain");
    assert.equal(hgResolveImageFit({ width, height }, "grid"), width === height ? "cover" : "contain");
  }
  assert.equal(hgResolveImageFit({}, "grid"), "contain");
  assert.equal(hgResolveImageFit({ width: 80, height: 100 }, "grid"), "cover");
  assert.equal(hgResolveImageFit({ width: 125, height: 100 }, "grid"), "cover");
  assert.equal(hgResolveImageFit({ width: 800, height: 800, fit: "contain" }, "grid"), "contain");
  assert.equal(hgResolveImagePosition({ x: -1, y: 1.8 }), "0% 100%");
  assert.equal(hgResolveImagePosition({ x: NaN }), "50% 50%");
});

test("只使用授权主图的匹配元数据；原图兼容、候选宽度去除无效值", () => {
  const hgItem = {
    imageURLs: ["uploads/product.webp"],
    mainImage: { url: "/uploads/product.webp", width: 1000, height: 800, variants: { 160: "uploads/160.webp" } },
  };
  assert.deepEqual(hgProductImage(hgItem).variants, { 160: "/uploads/160.webp" });
  assert.deepEqual(hgProductImage(hgItem, { imageURL: "/sku.webp" }), { url: "/sku.webp" });
  assert.deepEqual(hgProductImage({ ...hgItem, mainImage: { url: "/other.webp", width: 1000 } }), { url: "/uploads/product.webp" });
  assert.equal(hgProductImage({ imageURLs: [] }), null);
  assert.equal(hgImagePolicy.hgImageSrcSet({
    320: "/320.webp", 160: "/160.webp", "0120": "/120.webp", "2.5": "/bad.webp",
    480: "https://bad:credential@example.test/pic.webp",
    640: "data:image/png;base64,foo", 720: "/a.webp,/b.webp",
  }), "/160.webp 160w, /320.webp 320w");
});

test("图片失败时缩略图只回退一次，切换主图更换资源状态且比例不变", () => {
  const hgImage = { url: "/original.webp", variants: { 160: "/160.webp" } };
  const hgElement = HGAdaptiveImage({ image: hgImage, alt: "测试商品" });
  const hgResource = new hgElement.type(hgElement.props); // 直接驱动图片的异步 DOM 事件处理器。
  hgResource.setState = (hgChange) => {
    hgResource.state = { ...hgResource.state, ...(typeof hgChange === "function" ? hgChange(hgResource.state) : hgChange) };
  };
  const hgFirst = hgResource.render();
  assert.equal(hgFirst.props.style.aspectRatio, "1 / 1");
  assert.equal(hgFirst.props.children.props.loading, "lazy");
  assert.equal(hgFirst.props.children.props.decoding, "async");
  assert.equal(hgFirst.props.children.props.srcSet, "/160.webp 160w");
  hgResource.hgOnError();
  assert.equal(hgResource.render().props.children.props.srcSet, undefined);
  hgResource.hgOnError();
  const hgFailed = hgResource.render();
  assert.equal(hgFailed.props.children.props.role, "img");
  assert.equal(hgFailed.props.style.aspectRatio, hgFirst.props.style.aspectRatio);
  assert.notEqual(HGAdaptiveImage({ image: { ...hgImage, url: "/new.webp" } }).key, hgElement.key);
});

test("消费侧不展示管理资料；管理操作默认拒绝，授权回调只收到商品业务 ID", () => {
  const hgProduct = { productId: "PRD_TEST", title: "商品", status: { label: "待审" }, imageCount: "0/5 张图片", price: "123", priceUnit: "M币" };
  const hgRender = (hgProps) => renderToStaticMarkup(React.createElement(HGReactRouter.MemoryRouter, null,
    React.createElement(HGProductCell, { product: hgProduct, ...hgProps })));
  const hgConsumer = hgRender({ permissions: { archive: true }, onArchive: () => {} });
  assert.doesNotMatch(hgConsumer, /PRD_TEST|待审|归档商品|张图片/);
  assert.match(hgConsumer, /aria-label="暂无商品图片"/);
  const hgManagement = hgRender({ mode: "management", onArchive: () => {} });
  assert.match(hgManagement, /PRD_TEST/);
  assert.match(hgManagement, /aria-label="商品 ID（可复制）"/);
  assert.doesNotMatch(hgManagement, /归档商品/);
  const hgCalls = [];
  const hgCard = new HGProductCell({ ...HGProductCell.defaultProps, product: hgProduct, mode: "management",
    permissions: { archive: true }, onArchive: (hgId) => hgCalls.push(hgId) });
  const hgButton = () => React.Children.toArray(hgCard.renderActions().props.children)[0];
  hgButton().props.onClick();
  hgCard.props = { ...hgCard.props, busy: true };
  assert.equal(hgButton().props.disabled, true);
  assert.equal(hgButton().props.onClick, undefined);
  assert.deepEqual(hgCalls, ["PRD_TEST"]);
});

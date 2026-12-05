import test from "node:test";
import assert from "node:assert/strict";
import { hgBuildSkuMatrix, hgMatchedSKU, hgRestoreDraftMatrix, hgRestoreSKUSelection, hgSkuKey, hgSKUValueState, hgTemplateDefaults, hgWithSkuId } from "./hg_commerce_sku.js";

/** 最小模板夹具，规格值 ID 不依赖展示标签。 */
function hgAttr(hgID, hgCount) {
  return {
    attributeId: hgID, name: hgID, kind: "sale", required: true,
    defaultValues: Array.from({ length: hgCount }, (_, hgIndex) => `v${hgIndex}`),
  };
}

test("笛卡尔积精确生成 18 款，组合身份不依赖维度顺序；超过上限不分配矩阵", () => {
  const attributes = [hgAttr("color", 3), hgAttr("ram", 2), hgAttr("capacity", 3)];
  const hgSelected = hgTemplateDefaults({ attributes });
  const { rows, problem } = hgBuildSkuMatrix(attributes, hgSelected);
  assert.equal(problem, "");
  assert.equal(rows.length, 18);
  assert.equal(new Set(rows.map((hgRow) => hgRow.key)).size, 18);
  assert.equal(hgSkuKey([...rows[0].pairs].reverse()), rows[0].key);
  assert.equal(hgBuildSkuMatrix([], {}).rows[0].label, "默认规格");
  const hgLarge = [hgAttr("a", 20), hgAttr("b", 20), hgAttr("c", 20)];
  assert.match(hgBuildSkuMatrix(hgLarge, hgTemplateDefaults({ attributes: hgLarge })).problem, /8000.*500/);
});

test("续编保留稀疏矩阵、价格、库存状态和稳定 SKU ID", () => {
  const attributes = [hgAttr("color", 2), hgAttr("size", 2)];
  const hgBlack = [{ attributeId: "color", valueId: "v0" }, { attributeId: "size", valueId: "v0" }];
  const hgWhite = [{ attributeId: "color", valueId: "v1" }, { attributeId: "size", valueId: "v1" }];
  const { selections, edits } = hgRestoreDraftMatrix({ skus: [
    { skuId: "one", skuCode: "BLACK", specPairs: hgBlack, initialStock: 7, stockInitialized: true, priceCent: 999 },
    { skuId: "two", skuCode: "WHITE", specPairs: hgWhite, initialStock: 10, priceCent: 1001 },
  ] }, { attributes });
  const hgRows = hgBuildSkuMatrix(attributes, selections).rows;
  assert.equal(hgRows.length, 4);
  assert.equal(hgRows.filter((hgRow) => edits[hgRow.key].excluded).length, 2);
  assert.equal(edits[hgSkuKey(hgBlack)].id, "one");
  assert.equal(edits[hgSkuKey(hgBlack)].price, "9.99");
  assert.equal(edits[hgSkuKey(hgBlack)].stockInitialized, true);
});

test("买家规格区分售罄、停售、缺组合，并使用 URL 恢复同一个 SKU", () => {
  const hgOptions = { defaultSkuId: "black", dimensions: [hgAttr("color", 3), hgAttr("size", 3)], skus: [
    { skuId: "black", values: { color: "v0", size: "v0" }, available: true, disabled: false },
    { skuId: "white", values: { color: "v1", size: "v0" }, available: false, disabled: false },
    { skuId: "blue", values: { color: "v2", size: "v1" }, available: false, disabled: true },
  ] };
  const hgSelection = hgRestoreSKUSelection(hgOptions).values;
  assert.equal(hgSKUValueState(hgOptions, hgSelection, "color", "v1"), "sold_out");
  assert.equal(hgSKUValueState(hgOptions, hgSelection, "color", "v2"), "nonexistent");
  assert.equal(hgSKUValueState(hgOptions, {}, "color", "v2"), "disabled");
  assert.equal(hgMatchedSKU(hgOptions, { color: "v0" }), null);
  assert.equal(hgWithSkuId("/mall/commerce/test", hgMatchedSKU(hgOptions, hgSelection)), "/mall/commerce/test?skuId=black");
  const hgSold = hgRestoreSKUSelection(hgOptions, "white");
  assert.match(hgSold.notice, /售罄/);
  assert.equal(hgMatchedSKU(hgOptions, hgSold.values).skuId, "white");
  assert.deepEqual(hgRestoreSKUSelection(hgOptions, "removed").values, {});
});

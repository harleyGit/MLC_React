import assert from "node:assert/strict";
import test from "node:test";
import { hgBuildSkuMatrix, hgMatchedSKU, hgPreviewSkuOptions, hgRestoreDraftMatrix, hgSkuKey } from "../hg_commerce_sku.js";
import {
  hgTemplateChangeRole, hgTemplateDiff, hgTemplateDirty, hgTemplateEditorReducer,
  hgTemplateRows, hgTemplateSKUScale, hgTemplateWriteBody,
} from "./hg_commerce_template_model.js";

// 通用测试属性；值 ID 不由界面名称推断。
const hgColor = { attributeId: "color", name: "颜色", dataType: "enum", kind: "sale", inputType: "color_select", maxValues: 10,
  options: [{ id: "dark", label: "曜石", hex: "#222222" }, { id: "light", label: "冰川" }, { id: "blue", label: "晴空" }] };
const hgCapacity = { attributeId: "capacity", name: "容量", dataType: "enum", kind: "sale", inputType: "multi_select",
  options: [{ id: "a", label: "128GB" }, { id: "b", label: "256GB" }, { id: "c", label: "512GB" }] };

const hgLatest = { categoryId: "CAT_TEST", productType: "PHYSICAL", templateVersion: 4, draftRevision: 1, published: false,
  attributes: [hgColor, hgCapacity], rules: { bindings: [{ rule: { attributeId: "color", kind: "sale" } }, { rule: { attributeId: "capacity", kind: "sale" } }] } };

test("保存回执只推进修订及已确认序号，保留在途编辑与其他属性", () => {
  const hgLoaded = hgTemplateEditorReducer(null, { type: "load", latest: hgLatest });
  const [hgBinding, hgOther] = hgLoaded.draft.hgBindings;
  const hgModify = (hgState, name) => hgTemplateEditorReducer(hgState, { type: "change", draft: {
    ...hgState.draft, hgBindings: [{ ...hgBinding, name }, hgOther],
  } });
  const hgSent = hgModify(hgLoaded, "机身颜色");
  const hgMore = hgModify(hgSent, "外观颜色");
  const hgSaved = hgTemplateEditorReducer(hgMore, { type: "saved", edit: hgSent.edit, latest: { ...hgLatest, draftRevision: 2 } });
  assert.equal(hgSaved.draft.hgBindings[0].name, "外观颜色");
  assert.equal(hgSaved.draft.hgBindings[1], hgOther);
  assert.equal(hgSaved.latest.draftRevision, 2);
  assert.equal(hgTemplateDirty(hgSaved), true);
  const hgRequest = hgTemplateWriteBody(hgSaved.latest, hgSaved.draft, 3);
  assert.equal(hgRequest.expectedVersion, 4);
  assert.equal(hgRequest.expectedRevision, 2);
  assert.equal(hgRequest.restoreFromVersion, 3);
  assert.equal(hgRequest.rules.bindings[0].rule.name, "外观颜色");
});

test("字典引用、继承和销售角色校验定位到稳定属性 ID", () => {
  const { draft } = hgTemplateEditorReducer(null, { type: "load", latest: hgLatest });
  const hgRow = { ...draft.hgBindings[0], optionPolicy: "whitelist", hgOptionsText: "dark\ndark" };
  assert.throws(() => hgTemplateWriteBody(hgLatest, { ...draft, hgBindings: [hgRow] }),
    (hgError) => hgError.hgIssue.attributeId === "color" && hgError.hgIssue.field === "hgOptionsText");
  assert.deepEqual(hgTemplateChangeRole({ inputType: "select", maxValues: 1 }, "sale", "enum"), {
    kind: "sale", inputType: "", hiddenInDetail: false, maxValues: 2, forced: false,
  });
  const hgRows = hgTemplateRows(draft, [hgCapacity, { attributeId: "weight", name: "重量", sortOrder: 10 }], hgLatest.attributes);
  assert.equal(hgRows.filter(({ attributeId }) => attributeId === "capacity").length, 1);
  assert.equal(hgRows.find(({ attributeId }) => attributeId === "weight").hgInherited, true);
});

test("发布差异区分显示调整与 SKU 角色、有效选项和策略变化", () => {
  const hgBefore = { attributes: [{ ...hgColor, kind: "detail" }, hgCapacity] };
  const hgResult = hgTemplateDiff(hgBefore, { attributes: [hgColor, hgCapacity], minSaleDimensions: 2 });
  assert.equal(hgResult.changed.length, 1);
  assert.equal(hgResult.skuChanged, true);
  assert.deepEqual(hgResult.policyChanges, [{ label: "最少销售维度", before: 0, after: 2 }]);
  assert.equal(hgTemplateDiff(hgBefore, { attributes: [{ ...hgBefore.attributes[0], name: "新名称" }, hgCapacity] }).skuChanged, false);
  assert.equal(hgTemplateSKUScale([{ ...hgColor, optionCount: 3 }, hgCapacity]).total, 9);
});

test("2×3 去重生成六款，增加或调整顺序保留稳定 SKU 的价、库存和图片", () => {
  const attributes = [hgColor, hgCapacity];
  const hgSelections = { color: ["dark", "light", "dark"], capacity: ["a", "b", "c"] };
  const hgMatrix = hgBuildSkuMatrix(attributes, hgSelections, { minSaleDimensions: 2, maxSkuCount: 6 });
  assert.equal(hgMatrix.rows.length, 6);
  assert.equal(new Set(hgMatrix.rows.map(({ key }) => key)).size, 6);
  const hgProduct = { skus: hgMatrix.rows.map(({ pairs }, hgIndex) => ({
    specPairs: pairs, skuId: `sku-${hgIndex}`, priceCent: 8900 + hgIndex, initialStock: hgIndex + 1, imageURL: `/shop/${hgIndex}.jpg`,
  })) };
  const { edits } = hgRestoreDraftMatrix(hgProduct, { attributes });
  const hgMore = hgBuildSkuMatrix([...attributes].reverse(), { ...hgSelections, color: ["blue", "dark", "light"] });
  assert.equal(hgMore.rows.length, 9);
  assert.match(hgBuildSkuMatrix(attributes, { ...hgSelections, color: ["blue", "dark", "light"] }, { maxSkuCount: 6 }).problem, /9.*6/);
  for (const [hgIndex, hgRow] of hgMatrix.rows.entries()) {
    const hgExisting = hgMore.rows.find(({ key }) => key === hgSkuKey(hgRow.pairs));
    assert.ok(hgExisting);
    assert.equal(edits[hgExisting.key].id, `sku-${hgIndex}`);
    assert.equal(edits[hgExisting.key].price, ((8900 + hgIndex) / 100).toFixed(2));
    assert.equal(edits[hgExisting.key].stock, String(hgIndex + 1));
    assert.equal(edits[hgExisting.key].imageKey, `/shop/${hgIndex}.jpg`);
  }
  const hgPreview = hgPreviewSkuOptions(attributes, hgMatrix.rows,
    ({ key }) => ({ priceCent: Math.round(Number(edits[key].price) * 100), available: true }));
  assert.equal(hgMatchedSKU(hgPreview, { color: "light", capacity: "c" }).priceCent, 8905);
  assert.equal(hgBuildSkuMatrix(attributes, {}, { disableSaleDimensions: true }).rows[0].key, "[]");
});

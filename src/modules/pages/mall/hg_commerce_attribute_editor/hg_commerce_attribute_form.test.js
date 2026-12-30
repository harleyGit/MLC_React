import assert from "node:assert/strict";
import test from "node:test";
import { hgAttributePayload, hgNewAttribute } from "./hg_commerce_attribute_form.js";
import { hgActivePublishAttributes, hgPublishingDefinitions, hgUpgradePublishSelections } from "../hg_commerce_publish_attributes.js";
import { hgBuildSkuMatrix } from "../hg_commerce_sku.js";

test("新建属性预填通用类型并允许编辑默认；写请求不带表格或本地行字段", () => {
  const hgDraft = hgNewAttribute();
  assert.equal(hgDraft.groupCode, "general");
  assert.equal(hgDraft.dataType, "string");
  assert.equal(hgDraft.enabled, true);
  const hgBody = hgAttributePayload({
    ...hgDraft, attributeId: "ATTR_EDIT", version: 3, code: "color", name: "外观", dataType: "enum",
    defaultValues: ["blue"], optionCount: 1, options: [{ id: "blue", label: "蓝色", hex: "", enabled: true, hgKey: 1 }],
  });
  assert.equal(hgBody.version, 3);
  assert.deepEqual(hgBody.defaultValues, ["blue"]);
  assert.deepEqual(hgBody.options, [{ id: "blue", label: "蓝色", hex: "", enabled: true }]);
  assert.equal(hgBody.optionCount, undefined);
});

test("模板条件、稳定私有规格及升级仅迁移可用 ID", () => {
  const hgTemplate = { attributes: [
    { attributeId: "network", kind: "basic", inputType: "select", options: [{ id: "5g" }] },
    { attributeId: "band", kind: "compliance", conditions: { visibleWhen: { attributeId: "network", operator: "eq", value: "5g" },
      requiredWhen: { attributeId: "network", operator: "contains", value: "5g" } } },
  ] };
  const hgPrivate = { dimensions: [{ attributeId: "dim_box", name: "包装" }], values: [{ attributeId: "dim_box", id: "cv_premium", label: "礼盒" }] };
  const hgFields = hgPublishingDefinitions(hgTemplate, hgPrivate);
  assert.equal(hgActivePublishAttributes(hgFields, {}).some((hgField) => hgField.attributeId === "band"), false);
  const hgSelection = { network: ["5g"], dim_box: ["cv_premium"] };
  const hgActive = hgActivePublishAttributes(hgFields, hgSelection);
  assert.equal(hgActive.find((hgField) => hgField.attributeId === "band").required, true);
  const hgSKU = hgBuildSkuMatrix(hgActive, hgSelection);
  assert.equal(hgSKU.rows[0].label, "礼盒");
  assert.deepEqual(hgSKU.rows[0].pairs, [{ attributeId: "dim_box", valueId: "cv_premium" }]);
  assert.deepEqual(hgUpgradePublishSelections({ network: ["old"], dim_box: ["cv_premium"] }, hgFields).network, []);
});

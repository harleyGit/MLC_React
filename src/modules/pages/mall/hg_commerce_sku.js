import { hgYuanToCent } from "./hg_commerce_amount.js";
import { hgActivePublishAttributes, hgPublishingDefinitions, hgEmptyPrivateSpecs, hgMeasurementSkuValue, hgPublishValueChoices, hgPublishValueLimit } from "./hg_commerce_publish_attributes.js";
import { HGCreateSkuSpecKey, hgGenerateSkuCombinations, hgSkuKey as hgDraftSkuKey, hgSpecValueKey } from "../../../components/hg_sku_generator/hg_sku_generator.js";

/** 草稿值先使用兼容工作稿的键；保存时服务端把每款转换成当前商品的规格实例组合。 */
export function hgSkuKey(hgPairs) {
  return hgDraftSkuKey(hgPairs.map((hgPair) => ({ ...hgPair, valueId: hgMeasurementSkuValue(hgPair.valueId) })));
}

export const hgSkuLimit = 500; // 服务端允许的最大规范化 SKU 数。
export const hgPhysicalType = "PHYSICAL"; // 兼容现有人民币实物类型协议。
export const hgMembershipType = "MEMBERSHIP_CARD"; // 使用版本化权益方案，不等同于 M 币展示会员。
export const hgDefaultSkuFields = Object.freeze({ price: "99.00", groupPrice: "", stock: "10" }); // 输入默认：人民币元、无拼单价、10 件初始库存。

/** 值 ID 转回可读标签，不能用显示文本代替标准枚举 ID 提交。 */
export function hgAttributeLabel(hgDefinition, hgValue) {
  return hgDefinition?.hgPrivateValues?.find((hgOption) => hgOption.id === hgValue)?.label
    ?? hgDefinition?.options?.find((hgOption) => hgOption.id === hgValue)?.label
    ?? (hgValue.startsWith("custom:") ? hgValue.slice(7) : hgValue === "true" ? "是" : hgValue === "false" ? "否" : hgValue);
}

/** 先计算组合数量再展开，超限不分配大数组；无销售规格生成一个默认 SKU。 */
export function hgBuildSkuMatrix(hgDefinitions, hgSelections, hgLimits = {}) {
  const hgSale = hgLimits.disableSaleDimensions ? [] : hgDefinitions.filter((hgItem) => hgItem.kind === "sale"); // 禁用规格仍有一个默认 SKU。
  const hgMissing = hgSale.find((hgItem) => hgItem.required && !(hgSelections[hgItem.attributeId]?.length)); // 缺少必选维度时不生成空组合。
  if (hgMissing) return { rows: [], problem: `请选择${hgMissing.name}` };
  const hgDimensions = hgSale.filter((hgItem) => hgSelections[hgItem.attributeId]?.length); // 未启用的可选维度不参与。
  if (hgDimensions.length < (hgLimits.minSaleDimensions || 0)) return { rows: [], problem: `至少启用 ${hgLimits.minSaleDimensions} 个销售规格维度` };
  const hgDimensionLimit = hgLimits.maxSaleDimensions || 5; // 已发布模板可收紧平台上限。
  const hgCombinationLimit = hgLimits.maxSkuCount || hgSkuLimit;
  if (hgDimensions.length > hgDimensionLimit) return { rows: [], problem: `最多启用 ${hgDimensionLimit} 个销售规格维度` };
  const hgOptions = hgDimensions.map(({ attributeId }) =>
    [...new Map(hgSelections[attributeId].map((hgValue) => [hgSpecValueKey(hgMeasurementSkuValue(hgValue)), hgValue])).values()]);
  const hgTooFew = hgDimensions.find((hgItem, hgIndex) => hgOptions[hgIndex].length < (hgItem.minValues || 0));
  if (hgTooFew) return { rows: [], problem: `${hgTooFew.name}至少选择 ${hgTooFew.minValues} 项` };
  const hgTooMany = hgDimensions.find((hgItem, hgIndex) => (hgItem.maxValues || hgItem.valuePolicy) && hgOptions[hgIndex].length > hgPublishValueLimit(hgItem));
  if (hgTooMany) return { rows: [], problem: `${hgTooMany.name}最多选择 ${hgPublishValueLimit(hgTooMany)} 项` };
  const { hgTotal, hgCombinations } = hgGenerateSkuCombinations(hgDimensions.map(
    ({ attributeId }, hgIndex) => ({ attributeId, values: hgOptions[hgIndex] })
  ), hgCombinationLimit);
  if (hgTotal > hgCombinationLimit) return { rows: [], problem: `当前会生成 ${hgTotal} 款，最多支持 ${hgCombinationLimit} 款，请精简规格。` };
  return { rows: hgCombinations.map((hgPairs) => ({
    key: hgSkuKey(hgPairs),
    pairs: hgPairs,
    codePairs: hgPairs.map((hgPair) => ({ ...hgPair, valueId: hgMeasurementSkuValue(hgPair.valueId) })),
    label: hgPairs.map(({ attributeId, valueId }) => hgAttributeLabel(hgSale.find((hgItem) => hgItem.attributeId === attributeId), valueId)).join(" / ") || "默认规格",
  })), problem: "" };
}

/** 商家与运营预览共用的买家规格模型；每个候选值必须实际出现在已保留组合内。 */
export function hgPreviewSkuOptions(hgFields, hgRows, hgMakeOffer, hgSpecImage) {
  const hgUsed = new Map(hgFields.filter(({ kind }) => kind === "sale").map(({ attributeId }) => [attributeId, new Set()]));
  const skus = hgRows.map((hgRow) => {
    for (const { attributeId, valueId } of hgRow.pairs) hgUsed.get(attributeId).add(valueId);
    return {
      ...hgMakeOffer(hgRow), skuId: hgRow.key,
      values: Object.fromEntries(hgRow.pairs.map(({ attributeId, valueId }) => [attributeId, valueId])),
    };
  });
  const dimensions = hgFields.filter(({ attributeId }) => hgUsed.get(attributeId)?.size).map((hgField) => {
    const hgChoices = new Map(hgPublishValueChoices(hgField).map((hgValue) => [hgValue.id, hgValue])); // 同一 ID 优先使用商品展示名。
    return {
      attributeId: hgField.attributeId, name: hgField.name, skuDisplayStyle: hgField.skuDisplayStyle,
      values: [...hgUsed.get(hgField.attributeId)].map((id) => {
        const hgValue = hgChoices.get(id);
        return {
          id, label: hgValue?.label ?? hgAttributeLabel(hgField, id),
          hex: hgValue?.hex,
          standardLabel: hgField.options?.find((hgStandard) => hgStandard.id === hgValue?.canonicalOptionId)?.label,
          imageURL: hgSpecImage?.({ attributeId: hgField.attributeId, valueId: id }),
        };
      }),
    };
  });
  return { dimensions, skus };
}

/** 仅从指定模板提取可编辑默认值，不伪造商品内容。 */
export function hgTemplateDefaults(hgTemplate) {
  return Object.fromEntries((hgTemplate?.attributes || []).map((hgItem) => [hgItem.attributeId, [...(hgItem.defaultValues || [])]]));
}

/** 由已保存版本恢复规格和手工配置，保留曾删除的组合；库存已创建时不经草稿覆盖。 */
export function hgRestoreDraftMatrix(hgProduct, hgTemplate) {
  const hgPrivateSpecs = hgProduct.customSpecs ? { ...hgEmptyPrivateSpecs(), ...hgProduct.customSpecs } : hgEmptyPrivateSpecs(); // 允许历史商品缺私有配置。
  const hgDefinitions = hgPublishingDefinitions(hgTemplate, hgPrivateSpecs); // 编辑使用历史字段与商品自有 ID。
  const hgSelected = Object.fromEntries(hgDefinitions.map((hgAttr) => [hgAttr.attributeId, []])); // 编辑时使用真实已保存值，而不是新的默认值。
  for (const hgItem of hgProduct.attributes || []) hgSelected[hgItem.attributeId] = [...hgItem.values];
  const hgEdits = {}; // 按规范化组合键记录历次手工设置。
  for (const hgSKU of hgProduct.skus || []) {
    const hgPairs = hgSKU.specPairs || []; // 无规格时为默认 SKU。
    for (const { attributeId, valueId } of hgPairs) {
      const hgValues = hgSelected[attributeId]; // 同一维度的已选择值跨 SKU 去重。
      if (hgValues && !hgValues.includes(valueId)) hgValues.push(valueId);
    }
    hgEdits[hgSkuKey(hgPairs)] = {
      id: hgSKU.skuId, code: hgSKU.skuCode, price: (hgSKU.priceCent / 100).toFixed(2),
      groupPrice: hgSKU.groupPriceCent == null ? "" : (hgSKU.groupPriceCent / 100).toFixed(2),
      stock: String(hgSKU.initialStock), stockInitialized: !!hgSKU.stockInitialized,
      imageKey: hgSKU.imageURL || "", plan: hgSKU.membershipPlanId ? `${hgSKU.membershipPlanId}:${hgSKU.membershipPlanVersion}` : "",
    };
  }
  for (const hgRow of hgBuildSkuMatrix(hgActivePublishAttributes(hgDefinitions, hgSelected), hgSelected, hgTemplate).rows) {
    if (!hgEdits[hgRow.key]) hgEdits[hgRow.key] = { excluded: true };
  }
  return { selections: hgSelected, edits: hgEdits, customSpecs: hgPrivateSpecs };
}

/** 将价格、库存文本转为受限整数，未知或无效值在上传前阻止提交。 */
export function hgSkuFormAmounts(hgFields) {
  const hgPrice = hgYuanToCent(hgFields.price.trim()); // 人民币分。
  const hgGroup = hgFields.groupPrice.trim() ? hgYuanToCent(hgFields.groupPrice.trim()) : null; // 无拼单价时不发送。
  if (hgGroup != null && hgGroup > hgPrice) throw new Error("拼单价不能高于单买价");
  const hgStockText = hgFields.stock.trim(); // 整数件；不接受指数记法。
  if (!hgFields.stockInitialized && (!/^(?:0|[1-9]\d{0,5})$/.test(hgStockText) || Number(hgStockText) > 100000)) throw new Error("初始库存须为 0–100000 件整数");
  return { priceCent: hgPrice, ...(hgGroup != null ? { groupPriceCent: hgGroup } : {}), initialStock: hgFields.stockInitialized ? 0 : Number(hgStockText) };
}

/** 线上使用实例组合键匹配价格；旧商品与还没有实例 ID 的预览按原始值逐维比较。 */
export function hgMatchedSKU(hgOptions, hgSelection) {
  if (!hgOptions || Object.keys(hgSelection).length !== hgOptions.dimensions.length) return null;
  const hgKey = HGCreateSkuSpecKey(Object.entries(hgSelection).map(([attributeId, specValueId]) => ({ attributeId, specValueId })));
  return hgOptions.skus.find((hgSKU) => hgSKU.specKey
    ? hgSKU.specKey === hgKey
    : hgOptions.dimensions.every(({ attributeId }) => hgSelection[attributeId] === hgSKU.values[attributeId])) ?? null;
}

/** 已落库规格实例优先；兼容旧响应及尚未保存的工作台预览。 */
export function hgSKUOptionID(hgOption) {
  return hgOption.specValueId || hgOption.id;
}

/** 同一候选需与一个 SKU 同时匹配；库存不足、停用与不存在不能混为一类。 */
export function hgSKUValueState(hgOptions, hgSelection, hgAttributeID, hgValueID) {
  if (hgSelection[hgAttributeID] === hgValueID) return "selected";
  const hgNext = Object.entries({ ...hgSelection, [hgAttributeID]: hgValueID }); // 将新选项替换到同一维度。
  const hgMatches = hgOptions.skus.filter((hgSKU) => {
    const hgValues = hgSKU.specValueIds || hgSKU.values; // 至多扫描本商品 500 款。
    return hgNext.every(([hgID, hgValue]) => hgValues[hgID] === hgValue);
  });
  if (hgMatches.some((hgSKU) => hgSKU.available && !hgSKU.disabled)) return "available";
  if (hgMatches.some((hgSKU) => !hgSKU.disabled)) return "sold_out";
  return hgMatches.length ? "disabled" : "nonexistent";
}

/** 列表的显式 SKU ID 无效时不静默切换到其他规格。 */
export function hgRestoreSKUSelection(hgOptions, hgPreferredSKU = "") {
  const hgID = hgPreferredSKU || hgOptions?.defaultSkuId; // 未指定时才使用服务端默认款。
  const hgSKU = hgOptions?.skus?.find((hgItem) => hgItem.skuId === hgID);
  const hgValues = hgSKU?.specValueIds || hgSKU?.values || {}; // 旧商品没有实例 ID，默认款没有可选维度。
  if (hgPreferredSKU && (!hgSKU || !hgSKU.available || hgSKU.disabled)) {
    return { values: hgValues, notice: "刚才选中的规格已售罄或停售，请重新选择。" };
  }
  return { values: hgValues, notice: "" };
}

/** 用户选中的规格按模板顺序显示。 */
export function hgSelectedSKULabel(hgOptions, hgSelection) {
  return hgOptions?.dimensions.map((hgDimension) => hgDimension.values.find((hgItem) => hgSKUOptionID(hgItem) === hgSelection[hgDimension.attributeId])?.label).filter(Boolean).join(" / ") || "";
}

/** 只把业务 SKU ID 放到 URL，刷新、分享及后退均可恢复选择。 */
export function hgWithSkuId(hgPath, hgSKU) {
  return hgSKU?.skuId ? `${hgPath}${hgPath.includes("?") ? "&" : "?"}skuId=${encodeURIComponent(hgSKU.skuId)}` : hgPath;
}

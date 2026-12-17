/** 历史自定义值按小写识别；标准值和私有值 ID 保留原大小写。 */
export function hgSpecValueKey(hgValue) {
  return hgValue.startsWith("custom:") ? hgValue.toLowerCase() : hgValue;
}

/** 稳定组合键沿用已保存工作稿格式，维度和显示名称变更不影响逐款配置。 */
export function hgSkuKey(hgPairs) {
  return JSON.stringify(hgPairs.map(({ attributeId, valueId }) => [
    attributeId, hgSpecValueKey(valueId),
  ]).sort(([hgA], [hgB]) => hgA < hgB ? -1 : hgA > hgB ? 1 : 0));
}

/** 已落库的买家规格键，与 Go 一样按属性 ID 字典序排列，空规格使用 default。 */
export function HGCreateSkuSpecKey(hgSpecs) {
  if (!hgSpecs.length) return "default";
  return [...hgSpecs]
    .sort((hgLeft, hgRight) => hgLeft.attributeId < hgRight.attributeId ? -1 : hgLeft.attributeId > hgRight.attributeId ? 1 : 0)
    .map(({ attributeId, specValueId }) => `${attributeId}:${specValueId}`)
    .join("|");
}

/** 先确认组合上限，再按维度显示顺序展开；无维度仍有一个默认款。 */
export function hgGenerateSkuCombinations(hgDimensions, hgLimit) {
  const hgTotal = hgDimensions.reduce((hgCount, { values }) => hgCount * values.length, 1);
  const hgCombinations = hgTotal > hgLimit ? [] : hgDimensions.reduce(
    (hgRows, { attributeId, values }) => hgRows.flatMap((hgRow) =>
      values.map((valueId) => [...hgRow, { attributeId, valueId }])),
    [[]]
  );
  return { hgTotal, hgCombinations };
}

/** 对齐 Go 的规范化规格 JSON 和 SKU- 前缀。已有组合由服务端保留原编码。 */
export async function hgDefaultSkuCode(hgPairs, hgHash) {
  const hgNormalized = [...hgPairs]
    .sort((hgA, hgB) => hgA.attributeId < hgB.attributeId ? -1 : hgA.attributeId > hgB.attributeId ? 1 : 0)
    .map(({ attributeId, valueId }) => ({
      attributeId,
      // Go strings.ToLower 逐码点映射，例如 İ → i，词尾 Σ → σ。
      valueId: valueId.startsWith("custom:") ? Array.from(valueId, (hgCharacter) =>
        hgCharacter === "İ" ? "i" : hgCharacter.toLowerCase()).join("") : valueId,
    }));
  // Go json.Marshal 特殊转义这些字符。
  const hgJSON = JSON.stringify(hgNormalized).replace(/[<>&\u2028\u2029]/g, (hgCharacter) =>
    `\\u${hgCharacter.charCodeAt(0).toString(16).padStart(4, "0")}`);
  return `SKU-${(await hgHash(hgJSON)).slice(0, 24)}`;
}

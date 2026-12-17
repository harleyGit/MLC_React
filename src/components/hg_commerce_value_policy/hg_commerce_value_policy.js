/** 字典与类目共用的取值模式标签，编码与 Go 协议一致。 */
export const hgValueModeLabels = Object.freeze({
  standard_only: "仅平台标准值",
  standard_alias: "标准值自定义命名",
  custom_mapped: "自定义值与标准值映射",
  custom_open: "开放自定义值",
  typed_value: "类型化输入",
});

/** 只有这三种策略创建商品级实例；旧模板另走 allowCustom。 */
export function hgIsCustomValueMode(hgMode) {
  return ["standard_alias", "custom_mapped", "custom_open"].includes(hgMode);
}

/** 返回字典可配置的模式，标准引用始终仅用平台值。 */
export function hgLibraryValueModes(hgType) {
  if (hgType === "enum") return Object.keys(hgValueModeLabels).filter((hgMode) => hgMode !== "typed_value");
  return [hgType === "reference" ? "standard_only" : "typed_value"];
}

/** 类目可更严格；未读取到字典时以服务端预检为准，不新增未经字典声明的模式。 */
export function hgCategoryValueModes(hgType, hgRole, hgLibraryMode) {
  const hgModes = hgLibraryValueModes(hgType);
  if (hgType !== "enum") return hgModes;
  if (!["sale", "basic", "detail", "customization"].includes(hgRole)) return ["standard_only"];
  switch (hgLibraryMode) {
    case "custom_open": return hgModes;
    case "custom_mapped": return ["standard_only", "standard_alias", "custom_mapped"];
    case "standard_alias": return ["standard_only", "standard_alias"];
    default: return ["standard_only"];
  }
}

/** 表单空数字沿用服务端默认；提交只保留当前模式有效的字段。 */
export function hgValuePolicyPayload(hgPolicy) {
  if (!hgPolicy?.mode) return undefined;
  const { mode } = hgPolicy;
  if (mode === "typed_value") {
    return { mode, ...(hgPolicy.allowedUnits?.length ? { allowedUnits: hgPolicy.allowedUnits } : {}) };
  }
  if (!hgIsCustomValueMode(mode)) return { mode };
  return {
    mode,
    ...(mode === "custom_mapped" && hgPolicy.mappingRequired ? { mappingRequired: true } : {}),
    ...(hgPolicy.allowOther ? { allowOther: true } : {}),
    ...(mode !== "standard_alias" && hgPolicy.allowMultiplePerStandard ? { allowMultiplePerStandard: true } : {}),
    ...(hgPolicy.customLabelMaxLength ? { customLabelMaxLength: Number(hgPolicy.customLabelMaxLength) } : {}),
    ...(hgPolicy.maxPublishValues ? { maxPublishValues: Number(hgPolicy.maxPublishValues) } : {}),
    reviewPolicy: "product_review",
  };
}

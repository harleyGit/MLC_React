import { hgValuePolicyPayload } from "../../../../components/hg_commerce_value_policy/hg_commerce_value_policy.js";

/** 属性数据库语义类型，不等同于类目表单控件或属性角色。 */
export const hgAttributeTypeLabels = Object.freeze({
  string: "文本", integer: "整数", decimal: "小数", boolean: "布尔值", enum: "枚举",
  date: "日期", measurement: "计量", reference: "标准引用", media: "商品图片", object: "JSON 对象",
});

/** 与 Go 的计量字典一致；GB 和 GiB 分别采用十进制和二进制单位。 */
export const hgUnitDimensions = Object.freeze({
  length: { label: "长度", units: ["mm", "cm", "m", "inch"] },
  mass: { label: "质量", units: ["g", "kg"] },
  volume: { label: "体积", units: ["mL", "L"] },
  duration: { label: "时长", units: ["hour", "day"] },
  power: { label: "功率", units: ["W", "kW"] },
  electric_charge: { label: "电荷量", units: ["mAh", "Ah"] },
  storage: { label: "存储容量", units: ["B", "MB", "GB", "TB", "MiB", "GiB", "TiB"] },
});

/** 新建时预填通用分组、文本类型和启用状态；从不替管理员假定业务名称或商品值。 */
export function hgNewAttribute() {
  return {
    code: "", name: "", groupCode: "general", dataType: "string", unitDimension: "", defaultUnit: "",
    description: "", enabled: true, skuCapable: false, filterCapable: true, defaultValues: [], options: [],
  };
}

export function hgIsAttributeEnum(hgType) { return hgType === "enum" || hgType === "reference"; }

/** 字典允许枚举、标准引用及显式启用类型化输入的计量属性成为销售规格。 */
export function hgAttributeSKUType(hgType, hgPolicy) {
  return hgIsAttributeEnum(hgType) || (hgType === "measurement" && hgPolicy?.mode === "typed_value");
}

/** 明确挑选写入字段，不将表格摘要、权限或本地行身份回传。 */
export function hgAttributePayload(hgDraft) {
  const hgEnum = hgIsAttributeEnum(hgDraft.dataType); // 只有可枚举类型可维护标准值。
  const hgMeasurement = hgDraft.dataType === "measurement"; // 仅计量提交量纲字段。
  const hgValuePolicy = hgValuePolicyPayload(hgDraft.valuePolicy); // 省略则保留字典的历史取值行为。
  return {
    ...(hgDraft.attributeId ? { attributeId: hgDraft.attributeId, version: hgDraft.version } : {}),
    code: hgDraft.code.trim(), name: hgDraft.name.trim(), groupCode: hgDraft.groupCode, dataType: hgDraft.dataType,
    unitDimension: hgMeasurement ? hgDraft.unitDimension : "", defaultUnit: hgMeasurement ? hgDraft.defaultUnit : "",
    description: hgDraft.description.trim(), enabled: hgDraft.enabled,
    skuCapable: hgAttributeSKUType(hgDraft.dataType, hgValuePolicy) && hgDraft.skuCapable === true,
    filterCapable: hgDraft.dataType !== "media" && hgDraft.filterCapable !== false,
    ...(hgValuePolicy ? { valuePolicy: hgValuePolicy } : {}),
    defaultValues: hgDraft.defaultValues.map((hgValue) => hgValue.trim()).filter(Boolean),
    options: hgEnum ? hgDraft.options.map(({ id, label, hex, enabled }) => ({ id: id.trim(), label: label.trim(), hex: hex.trim(), enabled })) : [],
  };
}

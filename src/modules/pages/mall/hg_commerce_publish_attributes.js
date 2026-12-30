import { hgIsCustomValueMode } from "../../../components/hg_commerce_value_policy/hg_commerce_value_policy.js";
import { hgUnitDimensions } from "./hg_commerce_attribute_editor/hg_commerce_attribute_form.js";

/** 转换到服务端基础单位的倍率×10，精确区分英寸、GB/GiB，不用浮点比较条件。 */
const hgScales = {
  mm: 10n, cm: 100n, m: 10000n, inch: 254n, g: 10n, kg: 10000n, mL: 10n, L: 10000n,
  hour: 10n, day: 240n, W: 10n, kW: 10000n, mAh: 10n, Ah: 10000n,
  B: 10n, MB: 10000000n, GB: 10000000000n, TB: 10000000000000n, MiB: 10485760n, GiB: 10737418240n, TiB: 10995116277760n,
};
const hgMeasureDimensions = new Map(Object.entries(hgUnitDimensions)
  .flatMap(([hgDimension, { units }]) => units.map((hgUnit) => [hgUnit, hgDimension]))); // 单位不能跨量纲比较。

export const hgPublishAttributeKinds = Object.freeze([
  ["basic", "基础属性"], ["detail", "详情参数"], ["fulfillment", "履约属性"], ["compliance", "合规属性"],
  ["entitlement", "权益属性"], ["customization", "定制属性"],
]);

/** 所有历史与新增可渲染控件；未知必填字段不允许静默进入提交。 */
export const hgPublishAttributeControls = new Set(["text", "textarea", "number", "boolean", "select", "multi_select", "color_select", "measurement", "date", "media", "object"]);

export function hgEmptyPrivateSpecs() { return { dimensions: [], values: [] }; }

/** 历史字段仍由 allowCustom 开放，新策略由已编译的模式决定。 */
export function hgAllowsCustomValue(hgDefinition) {
  return hgDefinition.valuePolicy ? hgIsCustomValueMode(hgDefinition.valuePolicy.mode) : Boolean(hgDefinition.allowCustom);
}

/** 模板通用上限与取值策略同时生效。 */
export function hgPublishValueLimit(hgDefinition) {
  return Math.min(hgDefinition.maxValues || 1, hgDefinition.valuePolicy?.maxPublishValues || 20);
}

/** 客户端编辑长度与 Go 共用字符口径；保存校验使用 Unicode 字符数。 */
export function hgCustomLabelLimit(hgDefinition) {
  const hgPolicy = hgDefinition.valuePolicy; // 未迁移的字段沿用 64 字默认上限。
  return Math.min(hgDefinition.maxLength || 64, hgPolicy ? hgPolicy.customLabelMaxLength || 32 : 64);
}

/** 自定义只可归入有效标准值；平台选项 other 受策略独立控制。 */
export function hgMappingChoices(hgDefinition) {
  return (hgDefinition.options || [])
    .filter(({ id }) => id !== "other" || !hgDefinition.valuePolicy || hgDefinition.valuePolicy.allowOther)
    .map(({ id, label }) => ({ value: id, label }));
}

export function hgNeedsStandardValue(hgDefinition) {
  const hgPolicy = hgDefinition.valuePolicy; // 别名由选中的标准 ID 定义，独立值按映射要求处理。
  return hgPolicy?.mode === "standard_alias" || Boolean(hgPolicy?.mappingRequired);
}

/** 商品显示值优先覆盖其标准别名；同标准分类的独立值仍有各自的 ID。 */
export function hgPublishValueChoices(hgDefinition) {
  const hgChoices = new Map((hgDefinition.options || []).map((hgOption) => [hgOption.id, hgOption]));
  for (const hgValue of hgDefinition.hgPrivateValues || []) {
    const hgStandard = hgChoices.get(hgValue.canonicalOptionId);
    hgChoices.set(hgValue.id, { ...hgValue, hex: hgStandard?.hex });
  }
  return [...hgChoices.values()];
}

/** 多选候选值的增删共用上限；达到上限仍可取消已选值。 */
export function hgTogglePublishValue(hgDefinition, hgValues, hgValue) {
  if (hgValues.includes(hgValue)) return hgValues.filter((hgItem) => hgItem !== hgValue);
  const hgLimit = hgPublishValueLimit(hgDefinition);
  if (hgValues.length >= hgLimit) throw new Error(`${hgDefinition.name}最多选 ${hgLimit} 项，先取消一个即可添加。`);
  return [...hgValues, hgValue];
}

/** 保存前检查改名、映射、重复及编译后的限制；不根据文案变更规格身份。 */
export function hgSpecValueProblem(hgDefinition, hgSpec) {
  const { id, label, canonicalOptionId } = hgSpec;
  const hgPolicy = hgDefinition.valuePolicy;
  const hgAlias = hgPolicy?.mode === "standard_alias";
  const hgName = label.trim(); // 空白整理与提交时相同。
  const hgLimit = hgCustomLabelLimit(hgDefinition);
  if (!hgName || [...hgName].length > hgLimit || /[<>\r\n\0]/u.test(hgName))
    return `请输入 1–${hgLimit} 字的纯文本名称。`;
  const hgOthers = (hgDefinition.hgPrivateValues || []).filter((hgItem) => hgItem.id !== id);
  if (hgOthers.some((hgItem) => hgItem.label.trim().toLowerCase() === hgName.toLowerCase()) ||
    (hgDefinition.options || []).some((hgItem) => (!hgAlias || hgItem.id !== id) && hgItem.label.toLowerCase() === hgName.toLowerCase()))
    return `「${hgName}」已存在，请使用不同的名称。`;
  if ((hgNeedsStandardValue(hgDefinition) && !canonicalOptionId) ||
    (canonicalOptionId && !hgMappingChoices(hgDefinition).some(({ value }) => value === canonicalOptionId)))
    return "请选择本类目允许使用的标准值。";
  if (hgPolicy && canonicalOptionId && !hgPolicy.allowMultiplePerStandard &&
      hgOthers.some((hgItem) => hgItem.canonicalOptionId === canonicalOptionId))
    return "本类目不允许多个自定义值归入同一标准值。";
  return "";
}

/** 创建稳定的规格实例；旧的非销售属性仍沿用 custom: 文本协议。 */
export function hgAddPublishValue(hgDefinition, hgCurrent, hgRaw, hgCanonical = "") {
  if (!hgAllowsCustomValue(hgDefinition)) return null;
  const hgLabel = hgRaw.trim(); // 始终保存文案而非带前后空白的输入。
  const hgAlias = hgDefinition.valuePolicy?.mode === "standard_alias";
  const hgInstance = hgDefinition.kind === "sale" || !!hgDefinition.valuePolicy;
  const hgSpec = {
    attributeId: hgDefinition.attributeId,
    id: hgAlias ? hgCanonical : hgInstance ? hgPrivateSpecID("cv_") : `custom:${hgLabel}`,
    label: hgLabel,
    ...(hgCanonical ? { canonicalOptionId: hgCanonical } : {}),
  };
  const hgExisting = hgDefinition.hgPrivateValues || []; // 现有标识及改名状态，别名已存在时由下方列表修改。
  if (hgExisting.some(({ id }) => id === hgSpec.id) ||
      hgCurrent.some((hgItem) => hgItem.toLowerCase() === `custom:${hgLabel.toLowerCase()}`))
    throw new Error("此值已存在，请直接选择或编辑已有值。");
  if (hgInstance && hgExisting.length >= (hgDefinition.valuePolicy?.maxPublishValues || 20))
    throw new Error("已达到单商品可维护的自定义值上限。");
  const hgProblem = hgSpecValueProblem(hgDefinition, hgSpec);
  if (hgProblem) throw new Error(hgProblem);
  let hgValues = hgCurrent; // 标准别名仅替换显示文字，不额外增加一个已选值。
  if (hgDefinition.inputType === "select") hgValues = [hgSpec.id];
  else if (!hgCurrent.includes(hgSpec.id)) hgValues = hgTogglePublishValue(hgDefinition, hgCurrent, hgSpec.id);
  return { hgValues, hgSpec: hgInstance ? hgSpec : null };
}

/** 升级只移除不再允许的值；映射失效时保留独立实例 ID，请商家重新确认归类。 */
export function hgMigratePrivateSpecs(hgTemplate, hgPrivate) {
  const dimensions = hgTemplate.allowCustomDimension && !hgTemplate.disableSaleDimensions ? hgPrivate.dimensions : [];
  const hgDefinitions = new Map(hgTemplate.attributes.map((hgField) => [hgField.attributeId, hgField]));
  const hgPrivateIDs = new Set(dimensions.map(({ attributeId }) => attributeId));
  const values = [];
  for (const hgValue of hgPrivate.values) {
    if (hgPrivateIDs.has(hgValue.attributeId)) {
      values.push(hgValue);
      continue;
    }
    const hgField = hgDefinitions.get(hgValue.attributeId);
    if (!hgField || !hgAllowsCustomValue(hgField) || (!hgField.valuePolicy && hgField.kind !== "sale")) continue;
    const hgAlias = hgField.valuePolicy?.mode === "standard_alias";
    const hgValidMapping = hgMappingChoices(hgField).some(({ value }) => value === hgValue.canonicalOptionId);
    if (hgAlias ? (hgValue.id !== hgValue.canonicalOptionId || !hgValidMapping) : !hgValue.id.startsWith("cv_")) continue;
    values.push(hgValidMapping ? hgValue : { ...hgValue, canonicalOptionId: "" });
  }
  return { dimensions, values };
}

/** 私有 ID 只在本 SPU 版本保存；同一编辑会话与重新载入使用同一个值，不从显示文案派生。 */
export function hgPrivateSpecID(hgPrefix) {
  const hgBytes = globalThis.crypto.getRandomValues(new Uint8Array(12)); // 浏览器安全随机数生成 96 位局部身份。
  return `${hgPrefix}${Array.from(hgBytes, (hgByte) => hgByte.toString(16).padStart(2, "0")).join("")}`;
}

/** 新维度只在本商品生效；额度计算包含尚未启用的模板销售规格。 */
export function hgMakePrivateDimension(hgTemplate, hgDefinitions, hgRaw) {
  const name = hgRaw.trim();
  if (!hgTemplate?.allowCustomDimension || hgTemplate.disableSaleDimensions || !name || /[<>\r\n\0]/.test(name)) return null;
  if (hgDefinitions.some((hgField) => hgField.name.toLowerCase() === name.toLowerCase())) throw new Error("不能使用已有属性名称。");
  const hgLimit = hgTemplate.maxSaleDimensions || 5;
  if (hgDefinitions.filter(({ kind }) => kind === "sale").length >= hgLimit) throw new Error(`销售规格合计最多 ${hgLimit} 维。`);
  return { attributeId: hgPrivateSpecID("dim_"), name };
}

export function hgPublishingDefinitions(hgTemplate, hgPrivate = hgEmptyPrivateSpecs()) {
  const hgDefinitions = [...(hgTemplate?.attributes || []), ...hgPrivate.dimensions.map((hgDimension) => ({
    ...hgDimension, kind: "sale", inputType: "multi_select", required: true, allowCustom: true, maxValues: 20, hgPrivate: true,
  }))]; // 返回新数组，不污染服务端模板状态。
  return hgDefinitions.map((hgAttr) => ({
    ...hgAttr, hgPrivateValues: hgPrivate.values.filter((hgValue) => hgValue.attributeId === hgAttr.attributeId),
  }));
}

function hgNumeric(hgAttr, hgRaw) {
  const hgMeasure = hgAttr?.dataType === "measurement"; // 计量请求用「十进制数 单位」。
  if (!hgMeasure && hgAttr?.inputType !== "number") return null;
  const [hgAmount, hgUnit, hgExtra] = hgRaw.split(" "); // 严格拒绝多余空白与未知单位。
  const hgMatch = /^(-?)(0|[1-9]\d{0,14})(?:\.(\d{1,8}))?$/.exec(hgAmount);
  if (!hgMatch || hgExtra !== undefined || (hgMeasure ? (!Object.hasOwn(hgScales, hgUnit) || hgMatch[1]) : hgUnit !== undefined) ||
    (hgAttr.dataType === "integer" && hgMatch[3])) return null;
  const hgFixed = BigInt(hgMatch[2] + (hgMatch[3] || "").padEnd(8, "0")) * (hgMatch[1] ? -1n : 1n); // 固定的小数尺度，两端以同精度比较。
  return hgFixed * (hgMeasure ? hgScales[hgUnit] : 10n);
}

/** 数值加单位的销售值使用与 Go 相同的精确基础单位分数；其他 ID 保持旧工作稿格式。 */
export function hgMeasurementSkuValue(hgRaw) {
  if (!hgRaw.includes(" ")) return hgRaw;
  let hgNumerator = hgNumeric({ dataType: "measurement" }, hgRaw); // 基础单位放大 10^9，始终为整数。
  if (hgNumerator === null) return hgRaw;
  let hgDenominator = 1000000000n; // 分母只含质因数 2、5，约分后与 Go RatString 一致。
  for (const hgFactor of [2n, 5n]) {
    while (hgDenominator % hgFactor === 0n && hgNumerator % hgFactor === 0n) {
      hgDenominator /= hgFactor;
      hgNumerator /= hgFactor;
    }
  }
  const hgDimension = hgMeasureDimensions.get(hgRaw.split(" ")[1]); // 与服务端计量字典相同。
  const hgBase = hgDenominator === 1n ? String(hgNumerator) : `${hgNumerator}/${hgDenominator}`;
  return `measurement:${hgDimension}:${hgBase}`;
}

/** 添加销售计量值时按白名单与基础单位检查，不用显示字符串比较范围或重复值。 */
export function hgMeasurementSkuProblem(hgField, hgDraftValue, hgCurrent) {
  const hgUnit = hgDraftValue.split(" ")[1]; // 选中的输入单位，范围使用模板默认单位。
  const hgValue = hgNumeric(hgField, hgDraftValue);
  const hgAllowed = hgField.valuePolicy?.allowedUnits;
  if (hgValue === null || hgMeasureDimensions.get(hgUnit) !== hgField.unitDimension || (hgAllowed?.length && !hgAllowed.includes(hgUnit)))
    return "请输入有效的非负数值并选择允许的单位。";
  const hgBound = (hgLimit) => hgLimit == null ? null : hgNumeric(hgField, `${hgLimit.toFixed(8)} ${hgField.unit}`);
  const hgMin = hgBound(hgField.min), hgMax = hgBound(hgField.max); // 两端按相同基础单位判断。
  if ((hgMin !== null && hgValue < hgMin) || (hgMax !== null && hgValue > hgMax))
    return "数值超出类目允许的范围。";
  if (hgCurrent.some((hgExisting) => hgNumeric(hgField, hgExisting) === hgValue))
    return "已存在等量规格，无需重复添加。";
  return "";
}

/** 只计算服务端已经检查的依赖图；缺少或隐藏的源值不激活任何条件。 */
export function hgActivePublishAttributes(hgDefinitions, hgSelections) {
  const hgByID = new Map(hgDefinitions.map((hgAttr) => [hgAttr.attributeId, hgAttr])); // 当前商品可配置字段。
  const hgStates = new Map(); // 字段显隐与条件必填结果。
  const hgVisiting = new Set(); // 防御异常响应中的循环引用。
  function hgEvaluate(hgRule) {
    if (hgRule.operator === "and") return hgRule.children.every(hgEvaluate);
    if (hgRule.operator === "or") return hgRule.children.some(hgEvaluate);
    const hgAttr = hgByID.get(hgRule.attributeId); // 条件比较绑定的字段类型。
    const hgValues = (hgSelections[hgRule.attributeId] || []).filter((hgValue) => hgValue.trim())
      .map((hgValue) => (hgAttr?.valuePolicy && hgAttr.hgPrivateValues?.find(({ id }) => id === hgValue)?.canonicalOptionId) || hgValue);
    if (!hgAttr || !hgValues.length || !hgResolve(hgAttr).visible) return false;
    const hgEqual = (hgLeft, hgRight) => {
      const hgA = hgNumeric(hgAttr, hgLeft);
      const hgB = hgNumeric(hgAttr, hgRight);
      return hgA !== null && hgB !== null ? hgA === hgB : hgLeft === hgRight;
    };
    switch (hgRule.operator) {
      case "eq": case "contains": case "neq":
        return hgValues.some((hgValue) => hgEqual(hgValue, hgRule.value)) !== (hgRule.operator === "neq");
      case "in": case "not_in":
        return hgValues.some((hgValue) => hgRule.values.some((hgTarget) => hgEqual(hgValue, hgTarget))) !== (hgRule.operator === "not_in");
      default: {
        const hgRight = hgNumeric(hgAttr, hgRule.value); // 数值谓词只比较规范化后值。
        return hgRight !== null && hgValues.some((hgValue) => {
          const hgLeft = hgNumeric(hgAttr, hgValue);
          return hgLeft !== null && (
            (hgRule.operator === "gt" && hgLeft > hgRight) || (hgRule.operator === "gte" && hgLeft >= hgRight) ||
            (hgRule.operator === "lt" && hgLeft < hgRight) || (hgRule.operator === "lte" && hgLeft <= hgRight)
          );
        });
      }
    }
  }
  function hgResolve(hgAttr) {
    const hgID = hgAttr.attributeId; // 字段的稳定 ID。
    if (hgStates.has(hgID)) return hgStates.get(hgID);
    if (hgVisiting.has(hgID)) return { visible: false, required: false };
    hgVisiting.add(hgID);
    const hgVisible = !hgAttr.conditions?.visibleWhen || hgEvaluate(hgAttr.conditions.visibleWhen);
    const hgRequired = hgVisible && Boolean(hgAttr.required || (hgAttr.conditions?.requiredWhen && hgEvaluate(hgAttr.conditions.requiredWhen)));
    const hgState = { visible: hgVisible, required: hgRequired };
    hgStates.set(hgID, hgState);
    hgVisiting.delete(hgID);
    return hgState;
  }
  return hgDefinitions.map((hgAttr) => ({ ...hgAttr, ...hgResolve(hgAttr) })).filter((hgAttr) => hgAttr.visible);
}

/** 升级只迁移同 ID 且仍可选的值；不默认替换被停用的旧规格或引入新的默认 SKU。 */
export function hgUpgradePublishSelections(hgCurrent, hgDefinitions) {
  const hgPairs = hgDefinitions.map((hgAttr) => {
    const hgValues = hgCurrent[hgAttr.attributeId] || []; // 新增必填会明确提示商家填写。
    const hgEnumerated = ["select", "multi_select", "color_select"].includes(hgAttr.inputType); // 其它类型后端重新校验。
    return [hgAttr.attributeId, hgValues.filter((hgValue) => !hgEnumerated ||
      hgAttr.options?.some((hgItem) => hgItem.id === hgValue) ||
      (!hgAttr.valuePolicy && hgAttr.allowCustom && hgValue.startsWith("custom:")) ||
      (hgAllowsCustomValue(hgAttr) && hgAttr.hgPrivateValues?.some((hgItem) => hgItem.id === hgValue)))];
  });
  return Object.fromEntries(hgPairs);
}

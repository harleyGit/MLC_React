/** 转换到服务端基础单位的倍率×10，精确区分英寸、GB/GiB，不用浮点比较条件。 */
const hgScales = {
  mm: 10n, cm: 100n, m: 10000n, inch: 254n, g: 10n, kg: 10000n, mL: 10n, L: 10000n,
  hour: 10n, day: 240n, W: 10n, kW: 10000n, mAh: 10n, Ah: 10000n,
  B: 10n, MB: 10000000n, GB: 10000000000n, TB: 10000000000000n, MiB: 10485760n, GiB: 10737418240n, TiB: 10995116277760n,
};

export const hgPublishAttributeKinds = Object.freeze([
  ["basic", "基础属性"], ["detail", "详情参数"], ["fulfillment", "履约属性"], ["compliance", "合规属性"],
  ["entitlement", "权益属性"], ["customization", "定制属性"],
]);

/** 所有历史与新增可渲染控件；未知必填字段不允许静默进入提交。 */
export const hgPublishAttributeControls = new Set(["text", "textarea", "number", "boolean", "select", "multi_select", "color_select", "measurement", "date", "media", "object"]);

export function hgEmptyPrivateSpecs() { return { dimensions: [], values: [] }; }

/** 私有 ID 只在本 SPU 版本保存；同一编辑会话与重新载入使用同一个值，不从显示文案派生。 */
export function hgPrivateSpecID(hgPrefix) {
  const hgBytes = globalThis.crypto.getRandomValues(new Uint8Array(12)); // 浏览器安全随机数生成 96 位局部身份。
  return `${hgPrefix}${Array.from(hgBytes, (hgByte) => hgByte.toString(16).padStart(2, "0")).join("")}`;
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

/** 只计算服务端已经检查的依赖图；缺少或隐藏的源值不激活任何条件。 */
export function hgActivePublishAttributes(hgDefinitions, hgSelections) {
  const hgByID = new Map(hgDefinitions.map((hgAttr) => [hgAttr.attributeId, hgAttr])); // 当前商品可配置字段。
  const hgStates = new Map(); // 字段显隐与条件必填结果。
  const hgVisiting = new Set(); // 防御异常响应中的循环引用。
  function hgEvaluate(hgRule) {
    if (hgRule.operator === "and") return hgRule.children.every(hgEvaluate);
    if (hgRule.operator === "or") return hgRule.children.some(hgEvaluate);
    const hgAttr = hgByID.get(hgRule.attributeId); // 条件比较绑定的字段类型。
    const hgValues = (hgSelections[hgRule.attributeId] || []).filter((hgValue) => hgValue.trim()); // 空输入不参加谓词。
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
      (hgAttr.allowCustom && (hgValue.startsWith("custom:") || hgAttr.hgPrivateValues?.some((hgItem) => hgItem.id === hgValue))))];
  });
  return Object.fromEntries(hgPairs);
}

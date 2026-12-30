import { hgIsCustomValueMode, hgValuePolicyPayload } from "../../../../components/hg_commerce_value_policy/hg_commerce_value_policy.js";
import { hgIsAttributeEnum } from "../hg_commerce_attribute_editor/hg_commerce_attribute_form.js";

// 每一类的首项是服务端编译的默认控件；销售规格另外使用多选作为默认。
const hgControlsByType = Object.freeze({
  string: ["text", "textarea"],
  integer: ["number"],
  decimal: ["number"],
  enum: ["select", "multi_select", "color_select"],
  reference: ["select", "multi_select", "color_select"],
  boolean: ["boolean"],
  measurement: ["measurement"],
  date: ["date"],
  media: ["media"],
  object: ["object"],
});
const hgMultiInputs = ["multi_select", "color_select"]; // 枚举多选控件；计量仅在销售角色允许录入多个值。

/** null 表示旧草稿尚不知道字典类型；空数组表示当前角色和已知类型不兼容。 */
export function hgTemplateControls(hgDataType, hgKind) {
  const hgControls = Object.hasOwn(hgControlsByType, hgDataType)
    ? hgControlsByType[hgDataType]
    : null;
  if (hgKind !== "sale") return hgControls;
  if (hgDataType === "measurement") return hgControls;
  return hgControls
    ? hgControls.filter((hgInput) => hgMultiInputs.includes(hgInput))
    : hgMultiInputs;
}

/** 控件禁用与请求字段取舍共用规则；历史内联转换后尚无字典资料时由服务端最终判定。 */
export function hgTemplateFieldUse(hgRow, hgDataType = hgRow.hgDataType) {
  const hgControls = hgTemplateControls(hgDataType, hgRow.kind); // 字典及角色允许的显式覆盖控件。
  const hgInput = hgRow.inputType || hgControls?.[0] || ""; // 未覆盖时推导实际控件；空表示暂时未知或不兼容。
  const hgMulti = hgMultiInputs.includes(hgInput) || (hgRow.kind === "sale" && hgInput === "measurement");
  const hgEnum = hgDataType
    ? hgIsAttributeEnum(hgDataType)
    : hgInput
    ? hgMultiInputs.includes(hgInput) || hgInput === "select"
    : undefined;
  const hgNumeric = hgInput === "measurement" || hgInput === "number"; // 范围按当前显示单位解释。
  const hgTextLimit =
    ["text", "textarea", "object"].includes(hgInput) ||
    (hgEnum && hgRow.allowCustom); // 可输入的文本才展示字符约束。
  return { hgControls, hgInput, hgMulti, hgEnum, hgNumeric, hgTextLimit };
}

/** 控件未知时先保留历史规则；已知时不发送该控件不使用的数量、长度或范围。 */
export function hgTemplateUsesNumberRule(hgKey, hgUse) {
  if (!hgUse.hgInput) return true;
  if (hgKey === "minValues" || hgKey === "maxValues") return hgUse.hgMulti;
  if (hgKey === "min" || hgKey === "max") return hgUse.hgNumeric;
  if (hgKey === "maxLength") return hgUse.hgTextLimit;
  return true; // 排序始终适用。
}

export const hgTemplateNumberFields = [
  ["minValues", 0, 20],
  ["maxValues", 0, 20],
  ["maxLength", 0, 512],
  ["min"],
  ["max"],
  ["sortOrder", -10000, 10000],
]; // 字段及可用的整数上下界；计量和数值边界由服务端按字典量纲继续校验。

/** 将类目规则映射为受控状态；编译结果只补充字典类型，不把有效默认值当作显式覆盖。 */
export function hgReadTemplateRules(hgRules, hgCompiled = []) {
  const hgTypes = new Map(
    hgCompiled.map(({ attributeId, dataType }) => [attributeId, dataType])
  ); // 已编译定义中的稳定字典类型。
  return {
    hgExcludeText: (hgRules?.excludeIds || []).join("\n"),
    hgAllowCustomDimension: Boolean(hgRules?.allowCustomDimension),
    hgMaxSaleDimensions: hgRules?.maxSaleDimensions || "",
    hgMaxSkuCount: hgRules?.maxSkuCount || "",
    hgMinSaleDimensions: hgRules?.minSaleDimensions || "",
    hgDisableSaleDimensions: Boolean(hgRules?.disableSaleDimensions),
    hgRequireCompleteMatrix: Boolean(hgRules?.requireCompleteMatrix),
    hgBindings: (hgRules?.bindings || []).map(
      ({ rule, optionPolicy, optionIds, defaults }) => ({
        ...rule,
        hgDataType: hgTypes.get(rule.attributeId),
        optionPolicy: optionPolicy || "all",
        hgOptionsText: (optionIds || []).join("\n"),
        hgDefaultsText: (defaults || []).join("\n"),
        hgOverrideDefaults: Array.isArray(defaults),
        hgConditionsText: rule.conditions
          ? JSON.stringify(rule.conditions, null, 2)
          : "",
      })
    ),
  };
}

/** 提交显式覆盖；同时供保存和只读预览使用，本地显示的字典数据不进入请求。 */
export function hgTemplateBindingPayload(hgModel) {
  const hgLimit = (hgValue, hgMax, hgLabel, hgField) => {
    if (hgValue == null || hgValue === "") return 0;
    const hgNumber = Number(hgValue);
    if (!Number.isInteger(hgNumber) || hgNumber < 1 || hgNumber > hgMax) {
      throw hgTemplateFormIssue("", hgField, `${hgLabel}须为 1–${hgMax} 的整数，或留空使用默认值。`);
    }
    return hgNumber;
  };
  const hgMaxDimensions = hgLimit(hgModel.hgMaxSaleDimensions, 5, "销售维度上限", "hgMaxSaleDimensions");
  const hgMinDimensions = hgLimit(hgModel.hgMinSaleDimensions, 5, "最少销售维度", "hgMinSaleDimensions");
  if (hgMinDimensions > (hgMaxDimensions || 5) || (hgModel.hgDisableSaleDimensions && (hgMinDimensions || hgModel.hgAllowCustomDimension))) {
    throw hgTemplateFormIssue("", "skuPolicy", "请核对启用规格、最少及最多销售维度。");
  }
  return {
    excludeIds: hgTemplateLines(hgModel.hgExcludeText),
    allowCustomDimension: hgModel.hgAllowCustomDimension,
    maxSaleDimensions: hgMaxDimensions,
    maxSkuCount: hgLimit(hgModel.hgMaxSkuCount, 500, "SKU 组合上限", "hgMaxSkuCount"),
    minSaleDimensions: hgMinDimensions,
    disableSaleDimensions: hgModel.hgDisableSaleDimensions,
    requireCompleteMatrix: hgModel.hgRequireCompleteMatrix,
    bindings: hgModel.hgBindings.map((hgRow) => {
      const hgName = hgRow.name || hgRow.attributeId; // 本地错误中的属性定位，名称缺失时显示稳定 ID。
      const hgIssue = (hgField, hgMessage) => hgTemplateFormIssue(hgRow.attributeId, hgField, hgMessage);
      const hgUse = hgTemplateFieldUse(hgRow); // 只提交当前控件可用的约束；计量保留数值上下限。
      if (
        hgUse.hgControls &&
        (!hgUse.hgControls.length ||
          (hgRow.inputType && !hgUse.hgControls.includes(hgRow.inputType)))
      ) {
        throw hgIssue("inputType",
          `「${hgName}」的属性角色或输入控件不兼容。销售规格仅支持枚举或标准引用的多选类控件；其它类型请核对字典后选用兼容的控件。`
        );
      }
      const hgNumbers = {}; // 空值省略，显式 0 保留，避免非法数字被 JSON 转为 null。
      for (const [hgKey, hgMin, hgMax] of hgTemplateNumberFields) {
        if (
          !hgTemplateUsesNumberRule(hgKey, hgUse) ||
          hgRow[hgKey] == null ||
          hgRow[hgKey] === ""
        )
          continue;
        const hgValue = Number(hgRow[hgKey]); // 按控件约束区分十进制范围与整数配置。
        if (
          !Number.isFinite(hgValue) ||
          (hgMin != null &&
            (!Number.isInteger(hgValue) || hgValue < hgMin || hgValue > hgMax))
        ) {
          throw hgIssue(hgKey, `「${hgName}」存在无效数值约束，请核对填写内容。`);
        }
        hgNumbers[hgKey] = hgValue;
      }
      if (
        hgNumbers.min != null &&
        hgNumbers.max != null &&
        hgNumbers.min > hgNumbers.max
      ) {
        throw hgIssue("min", `「${hgName}」的数值下限不能大于上限。`);
      }
      const hgPolicy = hgUse.hgEnum === false ? "all" : hgRow.optionPolicy; // 非枚举不发送标准值白名单。
      const hgOptionIDs =
        hgPolicy === "whitelist" ? hgTemplateLines(hgRow.hgOptionsText) : null; // 未采用白名单不发送选项 ID。
      if (hgOptionIDs && (!hgOptionIDs.length || hgOptionIDs.length !== new Set(hgOptionIDs).size))
        throw hgIssue("hgOptionsText", `「${hgName}」的白名单至少需要一个有效选项，且不能重复。`);
      const hgCustom =
        hgUse.hgEnum !== false &&
        hgRow.hgDataType !== "reference" &&
        !hgRow.valuePolicy &&
        Boolean(hgRow.allowCustom); // 标准引用不允许自定义。
      const hgValues = hgValuePolicyPayload(hgRow.valuePolicy); // 不发送控件中的临时数字文本。
      const hgAllowsCustom = hgIsCustomValueMode(hgValues?.mode);
      if (hgAllowsCustom && (
        !Number.isInteger(hgValues.customLabelMaxLength ?? 32) ||
        (hgValues.customLabelMaxLength ?? 32) < 1 || hgValues.customLabelMaxLength > 64 ||
        !Number.isInteger(hgValues.maxPublishValues ?? 20) ||
        (hgValues.maxPublishValues ?? 20) < 1 || hgValues.maxPublishValues > 20
      )) throw hgIssue("valuePolicy", `「${hgName}」的名称长度和可选值上限必须是有效整数。`);
      const hgConfiguredLimit = hgAllowsCustom && hgUse.hgMulti ? hgValues.maxPublishValues || 20 : 1;
      if (hgNumbers.minValues > Math.min(hgNumbers.maxValues || hgConfiguredLimit, hgAllowsCustom ? hgValues.maxPublishValues || 20 : 20)) {
        throw hgIssue("minValues", `「${hgName}」的最少选项不能超过该属性的取值上限。`);
      }
      if (hgUse.hgEnum && hgPolicy === "none" &&
          (!hgCustom && (!hgAllowsCustom || hgValues.mode === "standard_alias" || hgValues.mappingRequired || hgValues.allowOther))) {
        throw hgIssue("optionPolicy",
          `「${hgName}」需要至少一种可用选项：请启用标准值，或在允许的枚举类型上开启自定义。`
        );
      }
      if (
        hgRow.hiddenInDetail &&
        (hgRow.kind === "sale" || hgRow.filterable || hgRow.searchable)
      ) {
        throw hgIssue("hiddenInDetail",
          `「${hgName}」不公开实际值时，不能设为销售规格、可筛选或参与搜索投影。`
        );
      }
      if (hgRow.imageEnabled && hgRow.kind !== "sale")
        throw hgIssue("imageEnabled",
          `只有销售规格支持规格图片，请取消「${hgName}」的此选项。`
        );
      const hgConditionText = hgRow.hgConditionsText?.trim(); // 留空时不配置任何联动规则。
      if (
        hgRow.forced &&
        (hgRow.kind !== "compliance" || !hgRow.required || hgConditionText)
      ) {
        throw hgIssue("forced",
          `「${hgName}」的强制合规仅用于必填的合规属性，且不能附加条件规则。`
        );
      }
      let hgConditions; // 非空时必须为 JSON 对象，深层类型与引用由 Go 校验。
      if (hgConditionText) {
        try {
          hgConditions = JSON.parse(hgConditionText);
          if (
            !hgConditions ||
            typeof hgConditions !== "object" ||
            Array.isArray(hgConditions)
          )
            throw new Error();
        } catch {
          throw hgIssue("hgConditionsText",
            `「${hgName}」的条件规则需要填写 JSON 对象，请点击字段右侧的 ? 查看示例。`
          );
        }
      }
      return {
        rule: {
          attributeId: hgRow.attributeId,
          ...(hgRow.name?.trim() ? { name: hgRow.name.trim() } : {}),
          kind: hgRow.kind,
          inputType: hgRow.inputType || "",
          required: Boolean(hgRow.required),
          allowCustom: hgCustom,
          ...(hgValues ? { valuePolicy: hgValues } : {}),
          filterable: Boolean(hgRow.filterable),
          searchable: Boolean(hgRow.searchable),
          hiddenInDetail: Boolean(hgRow.hiddenInDetail),
          forced: Boolean(hgRow.forced),
          imageEnabled: Boolean(hgRow.imageEnabled),
          ...(hgRow.displayGroup?.trim() ? { displayGroup: hgRow.displayGroup.trim() } : {}),
          ...(hgRow.kind === "sale" && hgRow.skuDisplayStyle ? { skuDisplayStyle: hgRow.skuDisplayStyle } : {}),
          unit: hgUse.hgEnum ? "" : (hgRow.unit || "").trim(),
          ...hgNumbers,
          ...(hgConditions ? { conditions: hgConditions } : {}),
        },
        optionPolicy: hgPolicy,
        ...(hgOptionIDs ? { optionIds: hgOptionIDs } : {}),
        ...(hgRow.hgOverrideDefaults
          ? { defaults: hgTemplateLines(hgRow.hgDefaultsText) }
          : {}),
      };
    }),
  };
}

/** 输入框逐行保存草稿，序列化时忽略空行。 */
export function hgTemplateLines(hgText) {
  return (hgText || "").split("\n").map((hgValue) => hgValue.trim()).filter(Boolean);
}

/** 同 Go 预检返回的字段结构，供工作台定位并保留当前输入。 */
export function hgTemplateFormIssue(hgAttributeID, hgField, hgMessage) {
  return Object.assign(new Error(hgMessage), {
    hgIssue: { attributeId: hgAttributeID, field: hgField, message: hgMessage },
  });
}

/** 只用稳定业务码分支；旧后端的 100001 按 HTTP 状态兜底。 */
export function hgTemplateErrorMessage(hgError, hgFallback) {
  // 对齐 MLC_GO/internal/response/hgerrors 中的商城和通用定义，不从服务端文案推测业务原因。
  switch (hgError?.code) {
    case 1000002:
      return "请求参数不符合模板定义，请核对填写格式和条件规则的 JSON 字段名。";
    case 1401004:
      return "模板版本已变化，当前编辑内容仍保留。请先记录改动，再重新读取最新版本并核对。";
    case 1401005:
      return "模板规则未通过校验：请核对属性是否启用、字典类型与控件、取值/条件规则，以及继承或排除配置。销售规格只支持枚举或标准引用的多选类控件。";
    case 1401008:
      return "该类目当前不可用于模板配置，请返回类目列表重新进入。";
  }
  switch (hgError?.status) {
    case 400:
      return hgError.code === 100001
        ? `${
            hgError.message || "模板参数不符合要求"
          }。请核对属性角色、字典控件、取值和条件规则。`
        : hgError.message || "模板参数不符合要求，请核对各字段。";
    case 422:
      return hgError.message || "模板参数不符合要求，请核对各字段。";
    case 401:
      return "登录已失效，请重新登录后操作。";
    case 403:
      return "没有此模板操作权限，请核对已生效的角色授权。";
    case 404:
      return "类目或模板版本不存在，或类目已停用，请重新读取。";
    case 409:
      return "模板状态或版本有变化。请先记录当前改动，再重新读取。";
    case 429:
      return "操作过于频繁，请稍后重试。";
  }
  if (hgError?.status >= 500) return "模板服务暂不可用，请稍后手动重试。";
  return hgError?.message || hgFallback;
}

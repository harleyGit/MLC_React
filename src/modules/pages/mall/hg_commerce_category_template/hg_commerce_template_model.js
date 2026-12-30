import { hgAttributeSKUType } from "../hg_commerce_attribute_editor/hg_commerce_attribute_form.js";
import { hgPublishAttributeKinds } from "../hg_commerce_publish_attributes.js";
import {
  hgReadTemplateRules,
  hgTemplateBindingPayload,
  hgTemplateControls,
  hgTemplateFormIssue,
  hgTemplateLines,
  hgTemplateNumberFields,
} from "./hg_commerce_template_form.js";

export const hgTemplateAttributeLimit = 40; // Go 对本层绑定及最终属性数组使用相同上限。
export const hgTemplateRoles = [
  ...hgPublishAttributeKinds,
  ["sale", "销售规格"],
];
export const hgTemplateSections = [
  ["base", "基础属性"],
  ["detail", "详情与其它参数"],
  ["sale", "SKU 销售规格"],
  ["filter", "搜索筛选"],
  ["policy", "SKU 规则与继承"],
  ["preview", "商家发布预览"],
  ["history", "版本历史"],
];
const hgPolicyFields = [
  ["maxSaleDimensions", "最多销售维度", 5],
  ["minSaleDimensions", "最少销售维度", 0],
  ["maxSkuCount", "最多 SKU 数", 500],
  ["allowCustomDimension", "商品专属规格", false],
  ["disableSaleDimensions", "仅默认 SKU", false],
  ["requireCompleteMatrix", "要求完整组合", false],
]; // 缺省模板按现行平台规则解释，不把显式填写同一上限误报成政策变化。

export const hgTemplateSection = (hgRole) =>
  hgRole === "basic" ? "base" : hgRole === "sale" ? "sale" : "detail";

/** 保存使用服务端的升序排序值；显示的优先级直接取当前列表名次。 */
const hgTemplateSortOrder = (hgRow) => Number(hgRow.sortOrder) || 0;

/** 当前分区内将一项插入目标位置；继承项只参与比较，不改写其优先级。无法表达目标顺序时返回 null。 */
export function hgTemplateOrderDraft(hgDraft, hgRows, hgFrom, hgTo) {
  const hgMoving = hgRows[hgFrom]; // 分区内的本层源行，和目标都来自当前展示顺序。
  if (!hgMoving || hgMoving.hgInherited || !hgRows[hgTo] || hgFrom === hgTo) return hgDraft;

  const [, hgMin, hgMax] = hgTemplateNumberFields.find(([hgField]) => hgField === "sortOrder");
  const hgOrdered = [...hgRows]; // 插入移动，原位置与新位置之间的行依次顺延。
  hgOrdered.splice(hgFrom, 1);
  hgOrdered.splice(hgTo, 0, hgMoving);
  // 对齐 Go 编译器的同值排序；相邻 ID 逆序时，服务端数值至少相差 1。
  const hgGap = (hgLeft, hgRight) => Number(hgLeft.attributeId > hgRight.attributeId);
  const hgBefore = hgOrdered[hgTo - 1];
  const hgAfter = hgOrdered[hgTo + 1];
  const hgLower = hgBefore ? hgTemplateSortOrder(hgBefore) + hgGap(hgBefore, hgMoving) : hgMin;
  const hgUpper = hgAfter ? hgTemplateSortOrder(hgAfter) - hgGap(hgMoving, hgAfter) : hgMax;
  let hgOrders;
  if (hgLower <= hgUpper) {
    // 有空位时只改移动的一项，尽量保留其它属性现有数值。
    hgOrders = new Map([[hgMoving.attributeId, Math.max(hgLower, Math.min(hgUpper, hgTemplateSortOrder(hgMoving)))]]);
  } else {
    const hgMinimums = []; // 按目标顺序推导每项最小可用服务端数值；继承项是固定锚点。
    for (const [hgIndex, hgRow] of hgOrdered.entries()) {
      const hgRequired = hgIndex ? hgMinimums[hgIndex - 1] + hgGap(hgOrdered[hgIndex - 1], hgRow) : hgMin;
      const hgValue = hgRow.hgInherited ? hgTemplateSortOrder(hgRow) : hgRequired;
      if (hgValue < hgRequired || hgValue > hgMax) return null;
      hgMinimums.push(hgValue);
    }
    hgOrders = new Map(); // 从后往前收紧上限；有间隔时保留本层属性原数值。
    let hgCeiling = hgMax;
    for (let hgIndex = hgOrdered.length - 1; hgIndex >= 0; hgIndex--) {
      const hgRow = hgOrdered[hgIndex];
      const hgValue = Math.max(hgMinimums[hgIndex], Math.min(hgCeiling, hgTemplateSortOrder(hgRow)));
      if (!hgRow.hgInherited) hgOrders.set(hgRow.attributeId, hgValue);
      if (hgIndex) hgCeiling = hgValue - hgGap(hgOrdered[hgIndex - 1], hgRow);
    }
  }
  return {
    ...hgDraft,
    hgBindings: hgDraft.hgBindings.map((hgRow) => {
      const hgValue = hgOrders.get(hgRow.attributeId);
      return hgValue !== undefined && hgValue !== hgTemplateSortOrder(hgRow)
        ? { ...hgRow, sortOrder: hgValue || 0 }
        : hgRow;
    }),
  };
}

/** 区分旧内联模板和公共绑定，历史 ID 保留；编辑状态只存一份本层属性。 */
export function hgTemplateDraft(hgTemplate) {
  const hgModel = hgReadTemplateRules(hgTemplate.rules, hgTemplate.attributes);
  if (hgTemplate.rules || !hgTemplate.attributes.length)
    return { ...hgModel, hgInline: false };
  return {
    ...hgModel,
    hgInline: true,
    hgBindings: hgTemplate.attributes.map((hgAttribute) => ({
      ...hgAttribute,
      hgDefaultsText: (hgAttribute.defaultValues || []).join("\n"),
      hgOverrideDefaults: true,
      hgInlineOptionsText: (hgAttribute.options || [])
        .map(({ id, label }) => `${id}=${label}`)
        .join("\n"),
      hgConditionsText: hgAttribute.conditions
        ? JSON.stringify(hgAttribute.conditions, null, 2)
        : "",
    })),
  };
}

/** 旧内联转字典时保留已有 ID 和选项范围；展示单位等不猜测，由编译器提示核对。 */
export function hgConvertTemplate(hgDraft) {
  const hgRules = hgDraft.hgBindings.map((hgRow) => {
    const hgOptions = hgTemplateInlineOptions(hgRow); // 包含尚未保存的历史选项编辑。
    return {
      ...hgRow,
      inputType: hgRow.inputType === "number" ? "" : hgRow.inputType,
      optionPolicy: hgOptions.length
        ? "whitelist"
        : hgRow.allowCustom
        ? "none"
        : "all",
      hgOptionsText: hgOptions.map(({ id }) => id).join("\n"),
    };
  });
  return { ...hgDraft, hgInline: false, hgBindings: hgRules };
}

/** 编辑器同一个请求正文供预检和保存共享，模板版本与草稿修订各自显式传递。 */
export function hgTemplateWriteBody(hgLatest, hgDraft, hgRestoreVersion = 0) {
  const { categoryId, productType, templateVersion, draftRevision } = hgLatest;
  const hgIDs = hgDraft.hgBindings.map(({ attributeId }) => attributeId);
  if (
    hgIDs.length > hgTemplateAttributeLimit ||
    hgIDs.length !== new Set(hgIDs).size
  ) {
    throw hgTemplateFormIssue(
      "",
      "attributeId",
      "每个类目最多配置 40 个不同属性。"
    );
  }
  const hgPayload = hgDraft.hgInline
    ? {
        attributes: hgDraft.hgBindings.map((hgRow) => {
          const hgSingle = {
            ...hgDraft,
            hgBindings: [{ ...hgRow, optionPolicy: "all" }],
          };
          const [{ rule, defaults }] =
            hgTemplateBindingPayload(hgSingle).bindings;
          if (!rule.name)
            throw hgTemplateFormIssue(
              rule.attributeId,
              "name",
              "旧内联属性须填写显示名称。"
            );
          const hgEnum = ["select", "multi_select", "color_select"].includes(
            rule.inputType
          );
          return {
            ...rule,
            options: hgEnum ? hgTemplateInlineOptions(hgRow) : [],
            defaultValues: defaults || [],
          };
        }),
      }
    : { rules: hgTemplateBindingPayload(hgDraft) };
  return {
    categoryId,
    productType,
    expectedVersion: templateVersion,
    expectedRevision: draftRevision || 0,
    ...(hgRestoreVersion ? { restoreFromVersion: hgRestoreVersion } : {}),
    ...hgPayload,
  };
}

function hgTemplateInlineOptions(hgRow) {
  return hgTemplateLines(hgRow.hgInlineOptionsText).map((hgLine) => {
    const hgSeparator = hgLine.indexOf("=");
    const id = hgLine.slice(0, hgSeparator).trim();
    const label = hgLine.slice(hgSeparator + 1).trim();
    if (hgSeparator < 1 || !id || !label)
      throw hgTemplateFormIssue(
        hgRow.attributeId,
        "hgInlineOptionsText",
        "历史标准值每行填写 ID=名称。"
      );
    const hgHex = hgRow.options?.find((hgItem) => hgItem.id === id)?.hex;
    return { id, label, ...(hgHex ? { hex: hgHex } : {}) };
  });
}

/** 从一次保存的身份和本地编辑序列判断响应是否能更新草稿；保存回执不能覆盖更新过的表单。 */
export function hgTemplateEditorReducer(hgState, hgAction) {
  switch (hgAction.type) {
    case "load":
      return {
        latest: hgAction.latest,
        draft: hgTemplateDraft(hgAction.latest),
        edit: 0,
        saved: 0,
        restoreVersion: 0,
      };
    case "change":
      return {
        ...hgState,
        draft: hgAction.draft,
        edit: hgState.edit + 1,
        restoreVersion: hgAction.restoreVersion || hgState.restoreVersion,
      };
    case "rebase":
      return { ...hgState, latest: hgAction.latest, edit: hgState.edit + 1 };
    case "saved":
      return {
        ...hgState,
        latest: hgAction.latest,
        saved: hgAction.edit,
        restoreVersion: 0,
      };
    default:
      return hgState;
  }
}

export const hgTemplateDirty = (hgEditor) =>
  Boolean(hgEditor && hgEditor.edit !== hgEditor.saved);

/** 公开字典资料只决定允许绑定的角色，不创建或改写公共 ID。 */
export function hgTemplateCanUseSKU(hgSource) {
  return (
    hgSource &&
    hgAttributeSKUType(hgSource.dataType, hgSource.valuePolicy) &&
    hgSource.skuCapable !== false
  );
}

/** 角色变明显式初始化 SKU 候选限制；单个 SKU 对此维度仍只有一个值。 */
export function hgTemplateChangeRole(
  hgRow,
  hgKind,
  hgDataType,
  hgInline = false
) {
  const hgAllowed = hgTemplateControls(hgDataType, hgKind);
  const hgSale = hgKind === "sale";
  return {
    kind: hgKind,
    inputType:
      hgInline &&
      (!hgSale || ["multi_select", "color_select"].includes(hgRow.inputType))
        ? hgRow.inputType
        : hgRow.inputType && hgAllowed?.includes(hgRow.inputType)
        ? hgRow.inputType
        : hgInline && hgSale
        ? "multi_select"
        : "",
    ...(hgSale
      ? {
          hiddenInDetail: false,
          maxValues: Math.max(2, Number(hgRow.maxValues) || 0),
        }
      : { imageEnabled: false, skuDisplayStyle: "" }),
    ...(hgKind === "compliance" ? {} : { forced: false }),
  };
}

/** 展示从祖先继承、本层覆盖及明确排除；写入始终使用草稿中的单份本层绑定。 */
export function hgTemplateRows(hgDraft, hgInherited, hgCompiled) {
  const hgLocal = new Map(
    hgDraft.hgBindings.map((hgRow) => [hgRow.attributeId, hgRow])
  );
  const hgExcluded = new Set(hgTemplateLines(hgDraft.hgExcludeText));
  const hgDefinitions = new Map(
    hgCompiled.map((hgRow) => [hgRow.attributeId, hgRow])
  );
  const hgRows = [
    ...hgDraft.hgBindings.map((hgRow) => ({ ...hgRow, hgInherited: false })),
    ...hgInherited
      .filter(
        (hgRow) =>
          !hgLocal.has(hgRow.attributeId) && !hgExcluded.has(hgRow.attributeId)
      )
      .map((hgRow) => ({ ...hgRow, hgInherited: true })),
  ];
  return hgRows
    .map((hgRow) => {
      const hgField = hgDefinitions.get(hgRow.attributeId);
      return {
        ...hgRow,
        hgLabel:
          hgRow.name ||
          hgRow.hgLibraryName ||
          hgField?.name ||
          hgRow.attributeId,
        hgDataType: hgRow.hgDataType || hgField?.dataType,
      };
    })
    .sort(
      (hgA, hgB) =>
        hgTemplateSortOrder(hgA) - hgTemplateSortOrder(hgB) ||
        (hgA.attributeId === hgB.attributeId
          ? 0
          : hgA.attributeId < hgB.attributeId
          ? -1
          : 1)
    );
}

/** 规模估算只乘候选数量，绝不生成矩阵；真实组合继续由发布页共用逻辑验证。 */
export function hgTemplateSKUScale(hgAttributes) {
  const hgDimensions = hgAttributes
    .filter(({ kind }) => kind === "sale")
    .map(({ name, options, optionCount, maxValues }) => ({
      name,
      count: optionCount ?? options?.length ?? 0,
      limit: maxValues || 1,
    }));
  return {
    dimensions: hgDimensions,
    total: hgDimensions.reduce(
      (hgCount, hgDimension) => hgCount * hgDimension.count,
      1
    ),
  };
}

/** 对象键顺序不构成业务差异；数组顺序影响表单及 SKU 值显示。 */
export function hgTemplateCompareKey(hgValue) {
  return JSON.stringify(hgValue, (_key, hgItem) =>
    !hgItem || typeof hgItem !== "object" || Array.isArray(hgItem)
      ? hgItem
      : Object.fromEntries(
          Object.keys(hgItem)
            .sort()
            .map((hgKey) => [hgKey, hgItem[hgKey]])
        )
  );
}

/** 发布对比编译后的商家表单，用稳定属性/选项 ID 识别角色和范围变化。 */
export function hgTemplateDiff(hgPublished, hgCandidate) {
  const hgOldRows = hgPublished?.attributes || [];
  const hgNewRows = hgCandidate.attributes;
  const hgOld = new Map(
    hgOldRows.map((hgItem, hgIndex) => [
      hgItem.attributeId,
      { hgItem, hgIndex },
    ])
  );
  const hgResult = {
    added: [],
    changed: [],
    removed: [],
    skuChanged: false,
    policyChanges: [],
    requiredAdded: false,
  };
  for (const [hgIndex, hgAttr] of hgNewRows.entries()) {
    const hgPrevious = hgOld.get(hgAttr.attributeId);
    if (!hgPrevious) {
      hgResult.added.push(hgAttr);
      if (hgAttr.kind === "sale") hgResult.skuChanged = true;
      if (hgAttr.required || hgAttr.conditions?.requiredWhen)
        hgResult.requiredAdded = true;
      continue;
    }
    hgOld.delete(hgAttr.attributeId);
    const hgBefore = hgPrevious.hgItem;
    if (
      hgTemplateCompareKey(hgBefore) !== hgTemplateCompareKey(hgAttr) ||
      hgPrevious.hgIndex !== hgIndex
    ) {
      hgResult.changed.push({
        before: hgBefore,
        after: hgAttr,
        orderChanged: hgPrevious.hgIndex !== hgIndex,
      });
      if (
        (hgBefore.kind === "sale" || hgAttr.kind === "sale") &&
        hgTemplateCompareKey(hgSkuTemplateShape(hgBefore)) !==
          hgTemplateCompareKey(hgSkuTemplateShape(hgAttr))
      ) {
        hgResult.skuChanged = true;
      }
      if (
        (!hgBefore.required && hgAttr.required) ||
        (hgAttr.conditions?.requiredWhen &&
          hgTemplateCompareKey(hgAttr.conditions.requiredWhen) !==
            hgTemplateCompareKey(hgBefore.conditions?.requiredWhen))
      )
        hgResult.requiredAdded = true;
    }
  }
  hgResult.removed = [...hgOld.values()].map(({ hgItem }) => hgItem);
  hgResult.skuChanged ||= hgResult.removed.some(({ kind }) => kind === "sale");
  for (const [hgKey, label, hgDefault] of hgPolicyFields) {
    const before = hgPublished?.[hgKey] || hgDefault;
    const after = hgCandidate[hgKey] || hgDefault;
    if (before !== after) hgResult.policyChanges.push({ label, before, after });
  }
  return hgResult;
}

function hgSkuTemplateShape(hgAttribute) {
  const {
    kind,
    required,
    options,
    maxValues,
    minValues,
    conditions,
    allowCustom,
    valuePolicy,
  } = hgAttribute;
  return {
    kind,
    required,
    options: (options || []).map(({ id }) => id).sort(),
    maxValues,
    minValues,
    conditions,
    allowCustom,
    valuePolicy,
  };
}

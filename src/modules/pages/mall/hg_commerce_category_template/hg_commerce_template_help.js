/**
 * @typedef {Object} HGTemplateFieldHelp
 * @property {string} label 字段与帮助按钮共用的名称。
 * @property {string} description 字段的生效范围、默认值或限制。
 * @property {string} example 界面中的可理解用例，不回填表单。
 * @property {string} [code] 可复制的协议示例；缺省不展示代码块。
 */

/** 字段提示与服务端模板规则一致，未接入的搜索能力不描述成已生效。 @type {Record<string, HGTemplateFieldHelp>} */
export const hgTemplateHelp = Object.freeze({
  kind: {
    label: "属性角色",
    description: "决定该属性在此类目的用途。开启 SKU 能力的枚举或标准引用才能设为销售规格并参与组合。",
    example: "颜色可作为销售规格区分黑色和蓝色 SKU；电池容量作为基础属性展示 5000 mAh。",
  },
  inputType: {
    label: "输入控件",
    description: "决定商家的填写方式，只能选择和字典类型、角色兼容的控件。选择「按字典类型」时由服务端确定。",
    example: "电池容量用「计量」录入数值和 mAh；整数用「数字」；颜色作为销售规格时用多选或颜色控件。",
  },
  optionPolicy: {
    label: "允许值",
    description: "控制可选的字典标准值。可使用全部启用标准值、仅允许白名单，或不提供标准值。计量等非枚举属性不适用。",
    example: "颜色使用白名单时，可仅允许 black（黑色）和 blue（蓝色）。不提供标准值时，枚举需允许自定义才有可填的值。",
  },
  unit: {
    label: "显示单位",
    description: "留空沿用字典单位。计量只能在同一量纲内选单位，上下限也按这个单位解释；枚举不填写单位。",
    example: "电池容量用 mAh 时，下限 4000 指 4000 mAh；切到 Ah 后，要将等价下限改为 4，不自动换算已填边界。",
  },
  minValues: {
    label: "最少选项",
    description: "多选属性填写时至少要选多少个值；销售规格按一个商品实际使用的不同选项数汇总。留空或 0 无额外限制，是否必填单独设置。",
    example: "颜色最少选 2 时，一个商品一旦使用该规格，就至少需要两种颜色。",
  },
  maxValues: {
    label: "商家最多选择候选值",
    description: "多选属性或一个商品的销售维度最多可选多少个值，最大 20。留空或 0 按 1 项处理。",
    example: "设为 3 时，一个商品最多使用 3 种颜色；不能在电池容量等单值计量属性上选择多个值。",
  },
  maxLength: {
    label: "最多字符",
    description: "限制文本、JSON 文本或可自定义的选项名称。留空或 0 使用服务端默认限制；自定义选项最多 64 字符。",
    example: "给「保修说明」设置 70，商家填写的说明最多 70 个字符。",
  },
  min: {
    label: "数值下限",
    description: "数字或计量字段的最小允许值（含该值），留空表示没有额外下限。",
    example: "单位为 mAh 时，下限 4000 允许 4000 mAh，但不允许 3999 mAh。",
  },
  max: {
    label: "数值上限",
    description: "数字或计量字段的最大允许值（含该值），留空表示没有额外上限。",
    example: "单位为 mAh 时，上限 50000 允许 50000 mAh，但不允许 50001 mAh。",
  },
  sortOrder: {
    label: "显示位置",
    description: "选择要移到的位置，或拖动属性列表末列的把手。优先级与当前列表的位置一致：第 1 位为 1，数字越小越靠前。",
    example: "把第 3 位的「品牌」移到第 1 位，原第 1、2 位依次后移。",
  },
  displayGroup: {
    label: "买家详情分组",
    description: "同名参数放入同一组，组顺序由最靠前的属性决定。",
    example: "屏幕尺寸和刷新率都填写「屏幕」，买家将看到一组屏幕参数。",
  },
  required: {
    label: "必填",
    description: "发布商品时，仅当该字段可见时才要求填写；条件规则也可以在特定场景追加必填。",
    example: "电池容量标为必填后，未填容量的商品不能提交发布。",
  },
  allowCustom: {
    label: "允许自定义值",
    description: "枚举除了启用的标准值，还可以允许商家输入自定义文字。标准引用只允许库内选项。",
    example: "颜色已有黑、蓝，启用后商家还可以填「墨绿色」，但不能用自定义值重复标准名称。",
  },
  filterable: {
    label: "可筛选",
    description: "允许用于商城目录的规格筛选；当前筛选只收录有标准选项的公开属性，不会生成数值区间筛选。",
    example: "给颜色启用后，买家可以在对应类目筛选标准值「黑色」。",
  },
  searchable: {
    label: "可参与搜索投影",
    description: "标记允许将实际值放进公开搜索索引；这是模板配置，与目录筛选不同，不代表当前搜索索引已接入或立即可搜。",
    example: "可以允许「品牌」进入搜索索引，但不开放品牌筛选。",
  },
  imageEnabled: {
    label: "支持规格图片",
    description: "只在销售规格上标记可用于展示规格图片；不会上传图片，也不改变 SKU 原有图片授权。",
    example: "给颜色标记规格图片，用于区分黑色款和蓝色款的展示图。",
  },
  hiddenInDetail: {
    label: "不公开实际值",
    description: "买家详情不展示该值，商家编辑和平台审核仍可见。与销售规格、可筛选或搜索投影互斥。",
    example: "平台可以审核备案编号，但不把实际编号展示给买家。",
  },
  forced: {
    label: "强制合规（必须同时必填）",
    description: "仅用于已勾选必填的合规属性。下级类目不能排除或覆盖，也不能附加条件隐藏它。",
    example: "上级要求提交安全备案编号，子类目不能取消这一要求。",
  },
  hgOverrideDefaults: {
    label: "覆盖字典默认",
    description: "不勾选时沿用符合本模板规则的字典建议值；勾选后使用本类目填写的默认值，留空明确取消预填。默认值不是必填或锁定值。",
    example: "字典颜色默认 black，此类目可改为 blue，也可以勾选后留空让商家自行填写。",
  },
  hgOptionsText: {
    label: "标准值白名单（每行一个 ID）",
    description: "只在「仅白名单」时提交；必须是该属性已启用的标准值 ID，不填显示名称。",
    example: "要允许黑色和蓝色，在两行分别写 black 和 blue。",
  },
  hgDefaultsText: {
    label: "覆盖默认值（每行一个，留空不预填）",
    description: "覆盖时每行填一个值；枚举用标准 ID，计量用「数值 空格 单位」，都必须满足本模板的约束。",
    example: "例如颜色填写 black，电池容量填写 5000 mAh。",
  },
  hgConditionsText: {
    label: "条件规则（JSON，可空）",
    description: "根据同一商品的其他已绑定属性联动。visibleWhen 控制何时显示，不满足时不能提交该字段；requiredWhen 在可见时追加必填。可做相等、集合、数值比较及 AND/OR 组合。引用稳定属性 ID，不能引用自身或形成循环；留空表示没有联动。",
    example: "给「5G 频段」配置以下规则：只有「网络制式」包含 5g 才显示，并且此时必须填写。contains 比较的是选项 ID，不是显示名称。",
    code: JSON.stringify({
      visibleWhen: { attributeId: "network", operator: "contains", value: "5g" },
      requiredWhen: { attributeId: "network", operator: "contains", value: "5g" },
    }, null, 2),
  },
});

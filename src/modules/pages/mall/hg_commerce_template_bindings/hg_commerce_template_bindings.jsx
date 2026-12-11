import React from "react";
import HGHelpPopover from "../../../../components/hg_help_popover/hg_help_popover.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgAttributeTypeLabels, hgUnitDimensions } from "../hg_commerce_attribute_form.js";
import { hgTemplateControls, hgTemplateFieldUse, hgTemplateNumberFields, hgTemplateUsesNumberRule } from "../hg_commerce_template_form.js";
import { hgTemplateHelp } from "../hg_commerce_template_help.js";
import HGCommerceVM from "../hg_commerce_vm.js";

export { hgReadTemplateRules, hgTemplateBindingPayload } from "../hg_commerce_template_form.js";

/**
 * @typedef {Object} HGTemplateKind
 * @property {string} code 提交给服务端的稳定角色编码。
 * @property {string} label 下拉框中的角色名称。
 * @property {string} examples 该角色的典型用途，仅用于界面说明。
 * @property {boolean} generatesSku 该角色是否参与 SKU 组合。
 */

/** 角色由类目配置，不由属性库类型决定；示例和 SKU 标记不写入模板。 @type {ReadonlyArray<HGTemplateKind>} */
export const hgTemplateKinds = Object.freeze([
  { code: "basic", label: "基础属性", examples: "品牌、型号、出版社", generatesSku: false },
  { code: "sale", label: "销售规格", examples: "颜色、尺码、内存", generatesSku: true },
  { code: "detail", label: "详情参数", examples: "屏幕尺寸、处理器", generatesSku: false },
  { code: "fulfillment", label: "履约属性", examples: "重量、安装方式", generatesSku: false },
  { code: "compliance", label: "合规属性", examples: "备案编号、安全标准", generatesSku: false },
  { code: "entitlement", label: "权益属性", examples: "折扣比例、权益范围", generatesSku: false },
  { code: "customization", label: "定制属性", examples: "刻字内容、上传照片", generatesSku: false },
]);

export const hgTemplateInputs = Object.freeze([
  ["", "按字典类型"],
  ["text", "单行文本"],
  ["textarea", "多行文本"],
  ["number", "数字"],
  ["boolean", "是否"],
  ["select", "单选"],
  ["multi_select", "多选"],
  ["color_select", "颜色"],
  ["measurement", "计量"],
  ["date", "日期"],
  ["media", "商品图片"],
  ["object", "JSON 对象"],
]); // 自选控件还需 Go 核对类型匹配。

/** 字典接口使用独立读权限；列表和详情失败不覆盖已编辑的类目规则。 */
function hgDictionaryError(hgError, hgFallback) {
  return hgError?.status === 403
    ? "读取公共属性字典需要 mall:attribute:read 权限。"
    : hgError?.message || hgFallback;
}

/** 公共属性绑定编辑器；只从真实库选择，服务端会编译与校验最终继承结果。 */
export default class HGCommerceTemplateBindings extends React.Component {
  static defaultProps = {
    /** 父级持有的编辑配置；默认 null 表示无需渲染。 @type {ReturnType<typeof import("../hg_commerce_template_form.js").hgReadTemplateRules>|null} */
    hgModel: null,
    hgCompiled: [], // 最近一次编译预览或持久化字段；空表示尚未编译，不能当成字典原始建议。
    hgOnChange: undefined, // 把更新后的绑定配置交给父级；未提供时不提交更改。
    hgProductType: "PHYSICAL", // 用于控制商家自定义规格开关，默认实物。
  };

  state = {
    hgResults: [], // 当前属性检索页，空表示无候选。
    hgSearch: "", // 属性名称或编码前缀。
    hgCursor: "", // 下一页起点，空为无后续。
    hgQuery: "", // 续页绑定的搜索词，独立于正在编辑的输入。
    hgLoading: false, // 检索或选项明细请求处理中。
    hgError: "", // 字典加载失败提示。
    hgDictionary: new Map(), // 按属性 ID 缓存本页已绑定的字典摘要或主动读取的详情；空表示尚未加载。
    hgDetailError: null, // 最近一次读取字典详情失败的属性 ID 和提示；null 表示无详情错误。
  };
  hgSeq = 0; // 组件卸载和新请求使旧响应过期。

  componentDidMount() {
    void this.hgFind();
  }

  componentWillUnmount() {
    this.hgSeq += 1;
  }

  hgFind = async (hgCursor = "") => {
    const hgID = ++this.hgSeq; // 只取最近一次搜索结果。
    const hgQuery = hgCursor ? this.state.hgQuery : this.state.hgSearch.trim();
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgPage = await HGCommerceVM.attributePage(
        hgCursor,
        hgQuery,
        true
      );
      if (hgID === this.hgSeq)
        this.setState({ hgResults: hgPage.list, hgCursor: hgPage.nextCursor, hgQuery });
    } catch (hgError) {
      if (hgID === this.hgSeq)
        this.setState({ hgError: hgDictionaryError(hgError, "不能读取公共属性库") });
    } finally {
      if (hgID === this.hgSeq) this.setState({ hgLoading: false });
    }
  };

  /** 列表已经返回类型、单位和建议默认值，新绑定无需逐项再请求详情。 */
  hgBind = (hgItem, hgKind) => {
    const { hgModel, hgOnChange } = this.props; // 父级仍是草稿的唯一状态所有者。
    if (
      hgModel.hgBindings.length >= 40 ||
      hgModel.hgBindings.some(
        (hgRow) => hgRow.attributeId === hgItem.attributeId
      )
    )
      return;
    this.setState((hgState) => ({
      hgDictionary: new Map(hgState.hgDictionary).set(hgItem.attributeId, hgItem),
    }));
    hgOnChange?.({
      ...hgModel,
      hgBindings: [
        ...hgModel.hgBindings,
        {
          attributeId: hgItem.attributeId,
          hgDataType: hgItem.dataType,
          kind: hgKind,
          inputType: "",
          optionPolicy: "all",
          hgOptionsText: "",
          hgDefaultsText: "",
          hgConditionsText: "",
        },
      ],
    });
  };

  hgUpdate = (hgID, hgDelta) => {
    const { hgModel, hgOnChange } = this.props; // 只修改当前类目的显式绑定。
    hgOnChange?.({
      ...hgModel,
      hgBindings: hgModel.hgBindings.map((hgRow) =>
        hgRow.attributeId === hgID ? { ...hgRow, ...hgDelta } : hgRow
      ),
    });
  };

  /** 仅在管理员主动查看时加载字典详情，避免打开现有模板时对每行发请求。 */
  hgShowDictionary = async (hgID) => {
    const hgSeq = ++this.hgSeq; // 请求与当前组件身份绑定。
    this.setState({ hgLoading: true, hgDetailError: null });
    try {
      const hgItem = await HGCommerceVM.attributeDetail(hgID); // 包括类型、建议默认值和全部标准值。
      if (hgSeq === this.hgSeq)
        this.setState((s) => ({
          hgDictionary: new Map(s.hgDictionary).set(hgID, { ...hgItem, options: hgItem.options || [] }),
        }));
    } catch (hgError) {
      if (hgSeq === this.hgSeq)
        this.setState({ hgDetailError: { hgID, hgMessage: hgDictionaryError(hgError, "不能读取属性字典详情") } });
    } finally {
      if (hgSeq === this.hgSeq) this.setState({ hgLoading: false });
    }
  };

  renderPicker() {
    const { hgSearch, hgLoading, hgCursor, hgResults, hgError } = this.state; // 有界字典候选。
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <h3>从公共属性库绑定</h3>
        <div className={styles.row}>
          <label className={styles.field}>
            搜索属性
            <input
              type="search"
              value={hgSearch}
              maxLength={32}
              onChange={(e) => this.setState({ hgSearch: e.target.value })}
            />
          </label>
          <button
            type="button"
            className={styles.secondary}
            disabled={hgLoading}
            onClick={() => this.hgFind()}
          >
            查询字典
          </button>
          {hgCursor && (
            <button
              type="button"
              className={styles.secondary}
              disabled={hgLoading}
              onClick={() => this.hgFind(hgCursor)}
            >
              更多属性
            </button>
          )}
        </div>
        {hgError && (
          <p role="alert" className={styles.error}>
            {hgError}
          </p>
        )}
        <ul className={styles.stack}>
          {hgResults.map((hgItem) => {
            const hgBound = this.props.hgModel.hgBindings.some((hgRow) => hgRow.attributeId === hgItem.attributeId);
            return <li className={styles.row} key={hgItem.attributeId}>
              <strong>{hgItem.name} · <code>{hgItem.code}</code></strong>
              {hgBound ? <small>已绑定到本层</small> : <>
                <button type="button" className={styles.chip} onClick={() => this.hgBind(hgItem, "basic")} aria-label={`添加${hgItem.name}为基础属性`}>基础</button>
                <button type="button" className={styles.chip} onClick={() => this.hgBind(hgItem, "sale")}
                  disabled={hgItem.skuCapable === false || !hgTemplateControls(hgItem.dataType, "sale").length}
                  aria-label={`添加${hgItem.name}为销售规格`}>销售规格</button>
                <button type="button" className={styles.chip} onClick={() => this.hgBind(hgItem, "detail")} aria-label={`添加${hgItem.name}为详情参数`}>详情</button>
              </>}
            </li>;
          })}
        </ul>
        {!hgLoading && !hgError && !hgResults.length && <p className={styles.muted}>没有符合条件的启用属性。</p>}
      </section>
    );
  }

  /** 业务层只传字段说明和静态示例；气泡交互由通用问号组件处理。 */
  renderField(hgAttributeID, hgKey, hgControl, { hgCheckbox = false, hgNote = null } = {}) {
    const hgGuide = hgTemplateHelp[hgKey]; // 标题、解释和示例使用同一份文案。
    const hgSuffix = `${hgKey}-${encodeURIComponent(hgAttributeID)}`; // 同一字段以稳定属性 ID 区分绑定行。
    const hgFieldID = `hg-template-field-${hgSuffix}`; // 关联表单控件和标签。
    const hgNoteID = `hg-template-note-${hgSuffix}`; // 当前选项或字典解释的补充说明。
    const hgInput = React.cloneElement(hgControl, { id: hgFieldID, "aria-describedby": hgNote ? hgNoteID : undefined });
    return (
      <div key={hgKey} className={styles.field}>
        <div className={styles.fieldHeading}>
          {hgCheckbox && hgInput}
          <HGHelpPopover
            title={hgGuide.label}
            description={hgGuide.description}
            example={hgGuide.example}
            copyText={hgGuide.code}
            copyLabel="复制 JSON"
          >
            <label htmlFor={hgFieldID}>{hgGuide.label}</label>
          </HGHelpPopover>
        </div>
        {!hgCheckbox && hgInput}
        {hgNote && <small id={hgNoteID} aria-live="polite">{hgNote}</small>}
      </div>
    );
  }

  /** 类目决定角色；非枚举仍可看到销售规格为何不可选。 */
  renderKindField(hgAttributeID, hgKindCode, hgDataType, hgDictionary, hgOnChange) {
    const hgKind = hgTemplateKinds.find(({ code }) => code === hgKindCode); // 未识别的历史编码不展示角色说明。
    const hgSaleAllowed = hgTemplateControls(hgDataType, "sale").length > 0 && hgDictionary?.skuCapable !== false;
    return this.renderField(hgAttributeID, "kind", (
      <select value={hgKindCode} onChange={hgOnChange}>
        {hgTemplateKinds.map(({ code, label }) => (
          <option key={code} value={code} disabled={code === "sale" && !hgSaleAllowed}>{label}</option>
        ))}
      </select>
    ), {
      hgNote: hgKind && <>
        编码：<code>{hgKind.code}</code> · 示例：{hgKind.examples} · 生成 SKU：{hgKind.generatesSku ? "是" : "否"}
        {!hgSaleAllowed && "。当前字典类型或能力不允许用作销售规格。"}
      </>,
    });
  }

  /** 计量仅提供同量纲单位，空值仍由 Go 按字典默认编译。 */
  renderUnitField(hgRow, hgUse, hgDictionary, hgCompiled, hgOnChange) {
    const hgUnits = hgUnitDimensions[hgDictionary?.unitDimension || hgCompiled?.unitDimension]?.units; // 无量纲时不假定单位集合。
    const hgDefault = hgDictionary?.defaultUnit; // 字典未提供单位时不从当前覆盖值推断。
    const hgCurrent = hgRow.unit || ""; // 空表示不提交单位覆盖，不等于数值单位为空。
    const hgField = hgUse.hgInput === "measurement" && hgUnits ? (
      <select value={hgCurrent} onChange={hgOnChange}>
        <option value="">沿用字典{hgDefault ? `（${hgDefault}）` : ""}</option>
        {hgCurrent && !hgUnits.includes(hgCurrent) && <option value={hgCurrent} disabled>不兼容的原单位（{hgCurrent}）</option>}
        {hgUnits.map((hgUnit) => <option key={hgUnit} value={hgUnit}>{hgUnit}</option>)}
      </select>
    ) : (
      <input maxLength={16} value={hgUse.hgEnum ? "" : hgCurrent} disabled={hgUse.hgEnum === true}
        onChange={hgOnChange} placeholder={hgUse.hgEnum ? "不适用" : hgDefault || "留空沿用字典"} />
    );
    return this.renderField(hgRow.attributeId, "unit", hgField, {
      hgNote: hgDefault ? `字典默认单位：${hgDefault}` : hgCompiled?.unit && `最近编译单位：${hgCompiled.unit}`,
    });
  }

  /** 限制可选控件，禁用无效的取值约束，但保留问号说明供查看原因。 */
  renderBindingInputs(hgRow, hgDataType, hgUse, hgDictionary, hgCompiled, hgChange) {
    const hgID = hgRow.attributeId; // 表单控件的稳定标识。
    const hgInput = hgRow.inputType || ""; // 空表示「按字典类型」，不是实际控件名。
    const hgChoices = hgUse.hgControls; // null 为旧草稿尚未解析字典类型，[] 表示当前角色不兼容。
    const hgDefaultLabel = hgTemplateInputs.find(([hgValue]) => hgValue === hgChoices?.[0])?.[1]; // 提示服务端将采用的默认控件。
    const hgInvalidInput = hgInput && hgChoices && !hgChoices.includes(hgInput); // 保留并标记历史不兼容值，便于管理员修正。
    return (
      <div className={styles.grid}>
        {this.renderKindField(hgID, hgRow.kind, hgDataType, hgDictionary, hgChange("kind"))}
        <label className={styles.field}>类目显示名称（可空）
          <input maxLength={32} value={hgRow.name || ""} placeholder={hgDictionary?.name || "留空沿用字典"} onChange={hgChange("name")} />
        </label>
        {this.renderField(hgID, "inputType", (
          <select value={hgInput} onChange={hgChange("inputType")} disabled={hgChoices?.length === 0}>
            <option value="">按字典类型{hgDefaultLabel ? `（${hgDefaultLabel}）` : ""}</option>
            {hgInvalidInput && <option value={hgInput} disabled>不兼容的原控件（{hgInput}）</option>}
            {hgTemplateInputs.filter(([hgValue]) => hgValue && (!hgChoices || hgChoices.includes(hgValue)))
              .map(([hgValue, hgText]) => <option key={hgValue} value={hgValue}>{hgText}</option>)}
          </select>
        ), { hgNote: hgInvalidInput || hgChoices?.length === 0 ? "请改用兼容的角色和控件。" : null })}
        {this.renderField(hgID, "optionPolicy", (
          <select value={hgUse.hgEnum === false ? "none" : hgRow.optionPolicy} disabled={hgUse.hgEnum === false}
            onChange={hgChange("optionPolicy")}>
            <option value="all">全部启用标准值</option>
            <option value="whitelist">仅白名单</option>
            <option value="none">{hgUse.hgEnum === false ? "不适用（非枚举属性）" : "无标准值"}</option>
          </select>
        ))}
        {this.renderUnitField(hgRow, hgUse, hgDictionary, hgCompiled, hgChange("unit"))}
        {hgTemplateNumberFields.map(([hgKey, hgMin, hgMax]) => {
          const hgEnabled = hgTemplateUsesNumberRule(hgKey, hgUse); // 未知或适用时保留用户输入；不适用不提交。
          return this.renderField(hgID, hgKey, <input type="number" min={hgMin} max={hgMax}
            step={hgKey === "min" || hgKey === "max" ? "any" : "1"} disabled={!hgEnabled}
            value={hgEnabled ? hgRow[hgKey] ?? "" : ""} placeholder={hgEnabled ? undefined : "不适用"}
            onChange={hgChange(hgKey)} />);
        })}
      </div>
    );
  }

  /** 禁用不能开启的选项；若历史值已开启，仍允许手动取消，不自动公开隐藏值。 */
  renderBindingFlags(hgRow, hgDataType, hgUse, hgChange) {
    const hgSale = hgRow.kind === "sale"; // 仅销售规格能标记规格图片。
    const hgMedia = hgDataType === "media" || hgUse.hgInput === "media"; // 商品图片本身不允许预填、筛选和索引。
    const hgFlags = [
      ["required", true], ["allowCustom", hgUse.hgEnum !== false && hgDataType !== "reference"],
      ["imageEnabled", hgSale], ["hiddenInDetail", !hgSale && !hgRow.filterable && !hgRow.searchable],
      ["forced", hgRow.kind === "compliance" && hgRow.required], ["hgOverrideDefaults", !hgMedia],
    ]; // 与编译约束一致，已勾选但不再适用时可取消。
    return <div className={styles.grid}>{hgFlags.map(([hgKey, hgCanEnable]) =>
      this.renderField(hgRow.attributeId, hgKey, <input type="checkbox"
        checked={Boolean(hgRow[hgKey])} disabled={!hgCanEnable && !hgRow[hgKey]}
        onChange={hgChange(hgKey)} />, { hgCheckbox: true })
    )}</div>;
  }

  /** 白名单与默认值覆盖独立；条件示例由问号展开，不插入实际配置。 */
  renderBindingRules(hgRow, hgUse, hgDictionary, hgChange) {
    const hgID = hgRow.attributeId; // 三个文本框各自关联本行字段说明。
    return (
      <div className={styles.grid}>
        {hgUse.hgEnum !== false && hgRow.optionPolicy === "whitelist" && this.renderField(hgID, "hgOptionsText", (
          hgDictionary?.options ? this.renderWhitelist(hgRow, hgDictionary.options)
            : <textarea value={hgRow.hgOptionsText} onChange={hgChange("hgOptionsText")} placeholder="每行一个稳定选项 ID" />
        ))}
        {hgRow.hgOverrideDefaults && this.renderField(hgID, "hgDefaultsText", (
          <textarea value={hgRow.hgDefaultsText} onChange={hgChange("hgDefaultsText")} />
        ))}
        {this.renderField(hgID, "hgConditionsText", (
          <textarea rows={4} value={hgRow.hgConditionsText} onChange={hgChange("hgConditionsText")} placeholder="留空表示不配置联动" />
        ))}
      </div>
    );
  }

  /** 选项白名单编辑稳定 ID；已停用或缺失的旧值可取消，不能重新选入。 */
  renderWhitelist(hgRow, hgOptions) {
    const hgSelected = hgRow.hgOptionsText.split("\n").map((hgID) => hgID.trim()).filter(Boolean);
    const hgMissing = hgSelected.filter((hgID) => !hgOptions.some(({ id }) => id === hgID));
    const hgChoices = [
      ...hgOptions.filter(({ id, enabled }) => enabled || hgSelected.includes(id)),
      ...hgMissing.map((id) => ({ id, label: id, enabled: false })),
    ];
    return <fieldset className={`${styles.fieldset} ${styles.stack}`}>
      <legend>允许使用的标准选项</legend>
      {!hgChoices.length && <small>字典没有启用的标准选项。</small>}
      {hgChoices.map(({ id, label, enabled }) => (
        <label className={styles.checkbox} key={id}>
          <input type="checkbox" checked={hgSelected.includes(id)} onChange={(e) => this.hgUpdate(hgRow.attributeId, {
            hgOptionsText: (e.target.checked ? [...hgSelected, id] : hgSelected.filter((hgValue) => hgValue !== id)).join("\n"),
          })} /> {label} · {id}{!enabled && "（不可用，请移除）"}
        </label>
      ))}
    </fieldset>;
  }

  /** 字典建议与模板编译快照分开呈现，查看详情不写入覆盖默认值。 */
  renderDictionary(hgID, hgDictionary, hgCompiled) {
    const hgOptions = hgDictionary?.options?.filter(({ enabled }) => enabled); // 未读详情时缺省，读过但无可用选项时为空数组。
    const hgDefaults = hgDictionary ? hgDictionary.defaultValues : hgCompiled?.defaultValues; // 字典未读时只展示最近有效快照。
    const hgType = hgDictionary?.dataType || hgCompiled?.dataType; // 空表示尚不知道字典类型。
    const hgDetailError = this.state.hgDetailError; // 错误仅显示在发起详情请求的属性旁。
    return (
      <div className={styles.stack}>
        <div className={styles.row}>
          <button type="button" className={styles.secondary} disabled={this.state.hgLoading}
            onClick={() => this.hgShowDictionary(hgID)}>查看字典详情</button>
          {hgType && <span className={styles.muted}>字典类型：{hgAttributeTypeLabels[hgType] || hgType}</span>}
          {hgDictionary ? (
            <span className={styles.muted}>字典建议默认值：{hgDefaults?.join("、") || "未配置"}</span>
          ) : (
            hgCompiled && <span className={styles.muted}>最近编译的默认值：{hgDefaults?.join("、") || "无"}</span>
          )}
        </div>
        {hgDetailError?.hgID === hgID && <p role="alert" className={styles.error}>{hgDetailError.hgMessage}</p>}
        {hgOptions && <p className={styles.muted}>启用标准值：{hgOptions.map(({ id, label }) => `${id}（${label}）`).join("、") || "无"}</p>}
      </div>
    );
  }

  /** 新绑定优先显示字典摘要，已有绑定可先按当前版本的编译类型编辑。 */
  renderBinding(hgRow) {
    const { hgModel, hgCompiled, hgOnChange } = this.props; // 父级拥有规则与已编译模板。
    const hgID = hgRow.attributeId; // 字典稳定主键，不由名称推断。
    const hgDefinition = hgCompiled.find((hgItem) => hgItem.attributeId === hgID); // 当前版本或预览中该属性的有效配置。
    const hgDictionary = this.state.hgDictionary.get(hgID) || this.state.hgResults.find((hgItem) => hgItem.attributeId === hgID); // 字典资料不会覆盖本层编辑值。
    const hgDataType = hgDictionary?.dataType || hgRow.hgDataType || hgDefinition?.dataType; // 公共属性类型不可更改；未解析的旧行由服务端最终校验。
    const hgLabel = hgDictionary?.name || hgRow.name || hgDefinition?.name || hgID; // 缺名称时显示稳定 ID。
    const hgUse = hgTemplateFieldUse(hgRow, hgDataType); // 供当前控件和可配置项共用。
    const hgChange = (hgKey) => (hgEvent) => {
      const hgValue = hgEvent.target.type === "checkbox" ? hgEvent.target.checked : hgEvent.target.value; // 用布尔值或原始输入更新受控状态。
      const hgPatch = { [hgKey]: hgValue, hgDataType }; // 类型仅用于前端约束，不回传。
      if (hgKey === "kind" && hgRow.inputType && hgTemplateControls(hgDataType, hgValue)?.includes(hgRow.inputType) === false) {
        hgPatch.inputType = ""; // 改角色时原控件已不兼容，回退到新角色的字典默认。
      }
      this.hgUpdate(hgID, hgPatch);
    };
    return (
      <section key={hgID} className={`${styles.box} ${styles.stack}`}>
        <div className={`${styles.row} ${styles.split}`}>
          <h3>{hgLabel} <small>{hgID}</small></h3>
          <button type="button" className={styles.danger} onClick={() => hgOnChange?.({
            ...hgModel,
            hgBindings: hgModel.hgBindings.filter((hgItem) => hgItem.attributeId !== hgID),
          })}>移除本层绑定</button>
        </div>
        {this.renderDictionary(hgID, hgDictionary, hgDefinition)}
        {this.renderBindingInputs(hgRow, hgDataType, hgUse, hgDictionary, hgDefinition, hgChange)}
        {this.renderBindingFlags(hgRow, hgDataType, hgUse, hgChange)}
        {this.renderBindingRules(hgRow, hgUse, hgDictionary, hgChange)}
      </section>
    );
  }

  renderRoleSection(hgHeading, hgRows) {
    return <section className={styles.stack} aria-label={hgHeading}>
      <h3>{hgHeading} · {hgRows.length}</h3>
      {hgRows.length ? hgRows.map((hgRow) => this.renderBinding(hgRow)) : <p className={styles.muted}>本层暂未配置。</p>}
    </section>;
  }

  /** 筛选和搜索是独立标记，不能为隐藏值或禁止索引的字典项开启。 */
  renderSearch(hgRows) {
    return <section className={`${styles.box} ${styles.stack}`} aria-label="搜索筛选配置">
      <h3>搜索筛选配置</h3>
      {hgRows.length ? hgRows.map((hgRow) => {
        const hgID = hgRow.attributeId;
        const hgDictionary = this.state.hgDictionary.get(hgID);
        const hgCompiled = this.props.hgCompiled.find((hgField) => hgField.attributeId === hgID);
        const hgCanEnable = !hgRow.hiddenInDetail && hgDictionary?.filterCapable !== false
          && (hgDictionary?.dataType || hgRow.hgDataType || hgCompiled?.dataType) !== "media" && hgRow.inputType !== "media";
        return <div key={hgID} className={styles.row}>
          <strong>{hgRow.name || hgDictionary?.name || hgCompiled?.name || hgID}</strong>
          {["filterable", "searchable"].map((hgKey) => this.renderField(hgID, hgKey, <input type="checkbox"
            checked={Boolean(hgRow[hgKey])} disabled={!hgCanEnable && !hgRow[hgKey]}
            onChange={(e) => this.hgUpdate(hgID, { [hgKey]: e.target.checked })} />, { hgCheckbox: true }))}
        </div>;
      }) : <p className={styles.muted}>绑定属性后可单独配置筛选及搜索。</p>}
    </section>;
  }

  render() {
    const { hgModel, hgOnChange, hgProductType } = this.props; // 本层策略与父级写回。
    if (!hgModel) return null;
    return (
      <div className={styles.stack}>
        {this.renderPicker()}
        <div className={styles.grid}>
          <label className={styles.field}>最大销售维度
            <input type="number" min="1" max="5" placeholder="平台默认 5" value={hgModel.hgMaxSaleDimensions}
              onChange={(e) => hgOnChange?.({ ...hgModel, hgMaxSaleDimensions: e.target.value })} />
          </label>
          <label className={styles.field}>最大 SKU 组合
            <input type="number" min="1" max="500" placeholder="平台默认 500" value={hgModel.hgMaxSkuCount}
              onChange={(e) => hgOnChange?.({ ...hgModel, hgMaxSkuCount: e.target.value })} />
          </label>
          <label className={styles.field}>
            排除继承属性（每行一个 ID）
            <textarea
              value={hgModel.hgExcludeText}
              onChange={(e) =>
                hgOnChange?.({ ...hgModel, hgExcludeText: e.target.value })
              }
            />
          </label>
          {hgProductType === "PHYSICAL" && (
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={hgModel.hgAllowCustomDimension}
                onChange={(e) =>
                  hgOnChange?.({
                    ...hgModel,
                    hgAllowCustomDimension: e.target.checked,
                  })
                }
              />{" "}
              允许商家添加商品专属规格名称
            </label>
          )}
        </div>
        {this.renderRoleSection("基础属性", hgModel.hgBindings.filter(({ kind }) => kind === "basic"))}
        {this.renderRoleSection("销售规格（SKU）", hgModel.hgBindings.filter(({ kind }) => kind === "sale"))}
        {this.renderRoleSection("详情参数、履约及其它属性", hgModel.hgBindings.filter(({ kind }) => !["basic", "sale"].includes(kind)))}
        {this.renderSearch(hgModel.hgBindings)}
      </div>
    );
  }
}

import React from "react";
import HGHelpPopover from "../../../../components/hg_help_popover/hg_help_popover.jsx";
import HGCommerceValuePolicy from "../../../../components/hg_commerce_value_policy/hg_commerce_value_policy.jsx";
import { hgCategoryValueModes } from "../../../../components/hg_commerce_value_policy/hg_commerce_value_policy.js";
import { hgAttributeTypeLabels, hgUnitDimensions } from "../hg_commerce_attribute_editor/hg_commerce_attribute_form.js";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceCategoryTemplateVM from "./hg_commerce_category_template_vm.js";
import { hgTemplateControls, hgTemplateFieldUse, hgTemplateNumberFields, hgTemplateLines, hgTemplateUsesNumberRule } from "./hg_commerce_template_form.js";
import { hgTemplateHelp } from "./hg_commerce_template_help.js";
import { hgTemplateCanUseSKU, hgTemplateChangeRole, hgTemplateRoles } from "./hg_commerce_template_model.js";
import editor from "./hg_commerce_category_template.module.css";

const hgInputLabels = {
  text: "单行文本", textarea: "多行文本", number: "数值", boolean: "是否", select: "单选",
  multi_select: "多选", color_select: "颜色多选", measurement: "计量", date: "日期", media: "商品图片", object: "JSON 对象",
}; // 原生输入方式与 Go 编译器的控件注册一致。

/** 只配置当前选中属性。字典详情在需要时读取，最多持有一个属性的选项。 */
export default class HGCommerceTemplateConfig extends React.PureComponent {
  state = {
    hgSource: null, // 当前字典项，只读且带版本；内联历史不查字典。
    hgError: "", // 字典或界面规则错误。
    hgLoading: false, // 核对字典选项期间保留规则输入。
    hgOptionPage: 0, // Go 每属性至多 50 个值，界面一次展示 12 个。
  };
  hgRequest = null;

  componentDidMount() {
    if (this.props.hgCanReadDictionary && !this.props.hgInline && !this.props.hgRow.hgInherited) void this.hgLoadSource();
  }

  componentDidUpdate(hgPrevious) {
    if (hgPrevious.hgCanReadDictionary && !this.props.hgCanReadDictionary) {
      this.hgRequest?.abort();
      this.setState({ hgSource: null, hgLoading: false });
    } else if (this.props.hgCanReadDictionary && !hgPrevious.hgCanReadDictionary && !this.props.hgInline && !this.props.hgRow.hgInherited) {
      void this.hgLoadSource();
    }
  }

  componentWillUnmount() { this.hgRequest?.abort(); }

  hgLoadSource = async () => {
    this.hgRequest?.abort();
    const hgRequest = new AbortController();
    this.hgRequest = hgRequest;
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgSource = await HGCommerceCategoryTemplateVM.hgAttribute(this.props.hgRow.attributeId, hgRequest.signal);
      if (!hgRequest.signal.aborted) this.setState({ hgSource, hgOptionPage: 0 });
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgError: hgError.message || "无法核对该属性的当前字典定义。" });
    } finally {
      if (!hgRequest.signal.aborted) this.setState({ hgLoading: false });
    }
  };

  hgChange = (hgKey) => (e) => this.props.hgOnPatch({
    [hgKey]: e.target.type === "checkbox" ? e.target.checked : e.target.value,
  });

  hgSetRole = (e) => {
    const { hgRow, hgInline, hgOnPatch, hgSaleCapacity } = this.props;
    const hgNewRole = e.target.value;
    if (hgNewRole === hgRow.kind) return;
    if (hgNewRole === "sale" && !hgSaleCapacity) {
      this.setState({ hgError: "销售规格已达到模板维度上限，请在 SKU 规则区核对。" });
      return;
    }
    if ((hgRow.kind === "sale" || hgNewRole === "sale") &&
      !window.confirm(`调整「${hgRow.hgLabel}」的销售规格角色会改变以后使用本模板的 SKU 结构。确认继续？`)) return;
    const hgDataType = this.state.hgSource?.dataType || hgRow.hgDataType;
    hgOnPatch(hgTemplateChangeRole(hgRow, hgNewRole, hgDataType, hgInline));
  };

  renderField(hgKey, hgControl, hgCheckbox = false, hgLabel) {
    const hgHelp = hgTemplateHelp[hgKey];
    const hgID = `hg-template-${this.props.hgRow.attributeId}-${hgKey}`; // 同屏仅一个配置面板。
    const hgItem = React.cloneElement(hgControl, { id: hgID, "data-hg-template-field": hgKey });
    const hgTitle = <label htmlFor={hgID}>{hgLabel || hgHelp?.label}</label>;
    return <div className={styles.field} key={hgKey}>
      <div className={styles.fieldHeading}>
        {hgCheckbox && hgItem}
        {hgHelp ? <HGHelpPopover title={hgHelp.label} description={hgHelp.description} example={hgHelp.example}
          copyText={hgHelp.code} copyLabel="复制 JSON">{hgTitle}</HGHelpPopover> : hgTitle}
      </div>
      {!hgCheckbox && hgItem}
    </div>;
  }

  renderIdentity(hgUse, hgDataType) {
    const { hgRow, hgInline, hgCanReadDictionary } = this.props;
    const { hgSource, hgLoading, hgError } = this.state;
    const hgKnownOptions = hgRow.options || []; // 旧内联选项保持稳定 ID。
    const hgSaleAllowed = hgInline ? (hgKnownOptions.length || hgRow.allowCustom) && ["select", "multi_select", "color_select"].includes(hgRow.inputType)
      : hgSource ? hgTemplateCanUseSKU(hgSource) : hgTemplateControls(hgDataType, "sale")?.length > 0;
    const hgInputs = (hgUse.hgControls || Object.keys(hgInputLabels)).filter((hgInput) => !hgInline ||
      ["text", "textarea", "number", "boolean", "select", "multi_select", "color_select"].includes(hgInput));
    return <>
      <p className={styles.muted}><code>{hgRow.attributeId}</code>
        {hgDataType ? ` · ${hgAttributeTypeLabels[hgDataType] || hgDataType}` : ""}
        {hgSource ? ` · 字典 V${hgSource.version}${hgSource.enabled ? "" : "（已停用）"}` : ""}</p>
      {hgLoading && <small role="status">正在核对字典定义…</small>}
      {hgError && <p className={styles.error} role="alert">{hgError}</p>}
      {!hgInline && hgCanReadDictionary && <button type="button" className={styles.secondary} disabled={hgLoading} onClick={this.hgLoadSource}>刷新字典选项</button>}
      {this.renderField("kind", <select value={hgRow.kind} onChange={this.hgSetRole}>
        {hgTemplateRoles.map(([hgCode, hgLabel]) => <option key={hgCode} value={hgCode}
          disabled={hgCode === "sale" && hgRow.kind !== "sale" && !hgSaleAllowed}>{hgLabel}</option>)}
      </select>)}
      {this.renderField("name", <input maxLength={32} value={hgRow.name || ""} placeholder={hgSource?.name || "留空沿用字典"}
        onChange={this.hgChange("name")} />, false, "商家表单显示名称")}
      {this.renderField("inputType", <select value={hgRow.inputType || ""} onChange={this.hgChange("inputType")}>
        {!hgInline && <option value="">按字典类型{hgInputs[0] ? `（${hgInputLabels[hgInputs[0]]}）` : ""}</option>}
        {hgRow.inputType && !hgInputs.includes(hgRow.inputType) && <option value={hgRow.inputType} disabled>{hgRow.inputType}（请核对）</option>}
        {hgInputs.map((hgInput) => <option key={hgInput} value={hgInput}>{hgInputLabels[hgInput]}</option>)}
      </select>)}
    </>;
  }

  renderOptionRange() {
    const { hgRow, hgOnPatch, hgInline } = this.props;
    const { hgSource, hgOptionPage } = this.state;
    if (hgInline) return this.renderField("hgInlineOptionsText",
      <textarea rows={4} value={hgRow.hgInlineOptionsText} onChange={this.hgChange("hgInlineOptionsText")} />, false, "历史标准选项（每行 ID=名称）");
    const hgSelected = hgTemplateLines(hgRow.hgOptionsText);
    const hgOptions = hgSource && (hgSource.options || []).filter(({ enabled }) => enabled);
    const hgPage = hgOptions?.slice(12 * hgOptionPage, 12 * (hgOptionPage + 1)); // 选项总量由服务端限制。
    return <>
      {this.renderField("optionPolicy", <select value={hgRow.optionPolicy} onChange={this.hgChange("optionPolicy")}>
        <option value="all">全部启用标准值</option><option value="whitelist">仅白名单</option><option value="none">无标准值</option>
      </select>)}
      {hgRow.optionPolicy === "whitelist" && (hgOptions ? <>
        <fieldset className={`${styles.fieldset} ${styles.stack}`} data-hg-template-field="hgOptionsText" tabIndex={-1}>
          <legend>允许使用的标准值 · 已选 {hgSelected.length}</legend>
          {hgPage.map(({ id, label, hex }) => <label className={styles.checkbox} key={id}>
            <input type="checkbox" checked={hgSelected.includes(id)} onChange={(e) => hgOnPatch({
              hgOptionsText: (e.target.checked ? [...hgSelected, id] : hgSelected.filter((hgValue) => hgValue !== id)).join("\n"),
            })} />
            {/^#[0-9a-f]{6}$/i.test(hex) && <span className={styles.skuSwatch} style={{ backgroundColor: hex }} aria-hidden="true" />}{label}
          </label>)}
          {hgSelected.filter((id) => !hgOptions.some((hgOption) => hgOption.id === id)).map((id) =>
            <button type="button" className={styles.danger} key={id} onClick={() => hgOnPatch({ hgOptionsText: hgSelected.filter((hgValue) => hgValue !== id).join("\n") })}>
              移除不可用选项 {id}
            </button>)}
          {!hgPage.length && <small>没有启用的字典值。</small>}
        </fieldset>
        {hgOptions.length > 12 && <div className={styles.row}>
          <button type="button" className={styles.secondary} disabled={!hgOptionPage} onClick={() => this.setState({ hgOptionPage: hgOptionPage - 1 })}>前一组选项</button>
          <button type="button" className={styles.secondary} disabled={(hgOptionPage + 1) * 12 >= hgOptions.length}
            onClick={() => this.setState({ hgOptionPage: hgOptionPage + 1 })}>后一组选项</button>
        </div>}
      </> : this.renderField("hgOptionsText", <textarea rows={3} value={hgRow.hgOptionsText || ""} onChange={this.hgChange("hgOptionsText")} />))}
    </>;
  }

  /** 排序选择器按当前分区展示名次和占位属性；名次即优先级。 */
  renderPosition() {
    const {
      hgOrderRows, // 本分区按实际上屏顺序排列的所有属性，包含继承属性。
      hgPosition, // 当前属性从 0 开始的展示索引。
      hgOnPosition, // 收到新的 0 基索引，复用表格排序逻辑。
    } = this.props;
    return this.renderField("sortOrder", (
      <select value={hgPosition} onChange={(hgEvent) => hgOnPosition(Number(hgEvent.target.value))}>
        {hgOrderRows.map((hgRow, hgIndex) => (
          <option key={hgRow.attributeId} value={hgIndex}>
            第 {hgIndex + 1} 位 · {hgRow.hgLabel}
          </option>
        ))}
      </select>
    ));
  }

  renderRules(hgUse) {
    const { hgRow, hgInline, hgCompiled, hgOnPatch } = this.props;
    const { hgSource } = this.state;
    const hgSale = hgRow.kind === "sale";
    const hgUnits = hgUnitDimensions[hgSource?.unitDimension || hgCompiled?.unitDimension]?.units;
    const hgUnit = hgRow.unit || "";
    const hgFlags = [
      ["required", true], ["hiddenInDetail", !hgSale && !hgRow.searchable && !hgRow.filterable],
      ["imageEnabled", hgSale], ["allowCustom", !hgRow.valuePolicy && !hgSource?.valuePolicy &&
        hgUse.hgEnum && hgSource?.dataType !== "reference" && hgRow.hgDataType !== "reference"],
      ["forced", !hgInline && hgRow.kind === "compliance" && hgRow.required],
      ["hgOverrideDefaults", !hgInline && hgUse.hgInput !== "media"],
    ];
    return <>
      {!hgSale && this.renderField("displayGroup", <input maxLength={32} value={hgRow.displayGroup || ""} onChange={this.hgChange("displayGroup")} />)}
      {hgSale && this.renderField("skuDisplayStyle", <select value={hgRow.skuDisplayStyle || ""} onChange={(e) => {
        const hgStyle = e.target.value; // 图片样式同时开启商家的规格值图片控件。
        hgOnPatch({ skuDisplayStyle: hgStyle, ...(hgStyle === "image" ? { imageEnabled: true } : {}) });
      }}>
        <option value="">文字规格按钮</option><option value="color_swatch">颜色色块</option><option value="image">规格图片</option>
      </select>, false, "消费者端展示样式")}
      {!hgUse.hgEnum && this.renderField("unit", hgUnits ?
        <select value={hgUnit} onChange={this.hgChange("unit")}>
          <option value="">沿用字典单位</option>
          {hgUnit && !hgUnits.includes(hgUnit) && <option value={hgUnit}>原值：{hgUnit}（请核对）</option>}
          {hgUnits.map((hgItem) => <option key={hgItem}>{hgItem}</option>)}
        </select> : <input maxLength={16} value={hgUnit} onChange={this.hgChange("unit")} />)}
      <div className={editor.fieldPair}>
        {hgTemplateNumberFields.filter(([hgKey]) => hgKey !== "sortOrder" && hgTemplateUsesNumberRule(hgKey, hgUse)).map(([hgKey, hgMin, hgMax]) =>
          this.renderField(hgKey, <input type="number" min={hgMin} max={hgMax} step={hgMin == null ? "any" : "1"}
            value={hgRow[hgKey] ?? ""} onChange={this.hgChange(hgKey)} />))}
      </div>
      {hgFlags.filter(([hgKey, hgCanEnable]) => hgCanEnable || hgRow[hgKey]).map(([hgKey, hgCanEnable]) =>
        this.renderField(hgKey, <input type="checkbox" checked={Boolean(hgRow[hgKey])} disabled={!hgCanEnable && !hgRow[hgKey]}
          onChange={hgKey === "imageEnabled" ? (e) => hgOnPatch({ imageEnabled: e.target.checked,
            ...(!e.target.checked && hgRow.skuDisplayStyle === "image" ? { skuDisplayStyle: "" } : {}) }) : this.hgChange(hgKey)} />, true))}
      {hgRow.hgOverrideDefaults && this.renderField("hgDefaultsText", <textarea rows={2} value={hgRow.hgDefaultsText} onChange={this.hgChange("hgDefaultsText")} />)}
      {this.renderField("hgConditionsText", <textarea rows={3} maxLength={12000}
        value={hgRow.hgConditionsText} onChange={this.hgChange("hgConditionsText")} />)}
    </>;
  }

  /** 类目的模式由字典授权，白名单和映射约束由服务端预检。 */
  renderValuePolicy(hgDataType) {
    const { hgRow, hgInline, hgCompiled, hgDisabled, hgOnPatch } = this.props;
    const { hgSource } = this.state; // 当前可见字典能力，不使用其他属性的加载结果。
    if (hgInline || !hgDataType) return null;
    const hgLimits = hgSource?.valuePolicy;
    return (
      <HGCommerceValuePolicy
        hgId={`hg-template-${hgRow.attributeId}-value-policy`}
        hgPolicy={hgRow.valuePolicy}
        hgLimits={hgLimits}
        hgModes={hgCategoryValueModes(hgDataType, hgRow.kind, hgLimits?.mode)}
        hgUnits={hgUnitDimensions[hgSource?.unitDimension || hgCompiled?.unitDimension]?.units}
        hgStyles={styles}
        hgDisabled={hgDisabled}
        hgOnChange={(valuePolicy) => hgOnPatch({ valuePolicy, allowCustom: false })}
      />
    );
  }

  render() {
    const { hgRow, hgDisabled, hgInline, hgOnRemove } = this.props;
    if (hgRow.hgInherited) return <>
      <h3>{hgRow.hgLabel}</h3>
      <p>{hgRow.forced ? "上级强制合规字段，不能覆盖或排除。" : "来自已发布的上级模板。可引用相同字典属性覆盖，或从本类目排除。"}</p>
      {!hgRow.forced && !hgInline && <button type="button" className={styles.danger} disabled={hgDisabled}
        onClick={hgOnRemove}>排除继承属性</button>}
    </>;
    const hgDataType = this.state.hgSource?.dataType || hgRow.hgDataType;
    const hgUse = hgTemplateFieldUse(hgRow, hgDataType);
    return <fieldset className={`${styles.fieldset} ${styles.stack}`} disabled={hgDisabled}>
      <legend className={editor.configTitle} data-hg-template-field="attributeId" tabIndex={-1}>{hgRow.hgLabel}</legend>
      {this.renderIdentity(hgUse, hgDataType)}
      {this.renderPosition()}
      {hgUse.hgEnum !== false && this.renderOptionRange()}
      {this.renderValuePolicy(hgDataType)}
      {this.renderRules(hgUse)}
      <button type="button" className={styles.danger} onClick={hgOnRemove}>移除本层绑定</button>
    </fieldset>;
  }
}

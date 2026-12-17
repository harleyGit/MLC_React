import React from "react";
import HGDropdownSelector from "../hg_dropdown_selector/hg_dropdown_selector";
import { hgIsCustomValueMode, hgValueModeLabels } from "./hg_commerce_value_policy.js";

/** 属性字典与类目共用值策略控件；字典模式限制类目候选和可输入上限。 */
export default class HGCommerceValuePolicy extends React.PureComponent {
  static defaultProps = {
    hgPolicy: undefined, // 当前表单的显式策略；空表示沿用原有规则。
    hgLimits: undefined, // 类目收到的全局能力；字典编辑时省略。
    hgModes: [], // 调用方按类型、类目角色和全局能力提供的模式。
    hgUnits: [], // 当前量纲的有效单位列表，非计量为空。
    hgId: "hg-value-policy", // 同页唯一，关联表单标签。
    hgDefaultLabel: "沿用现有规则", // 空值选项文案，为空时不允许回退。
    hgStyles: {}, // 调用页面的字段、表单组和说明样式。
    hgDisabled: false, // 保存期间折叠已打开的菜单。
    hgOnChange: undefined, // 受控变更通知，空值选项返回 undefined。
  };

  /** 可选模式变化时只初始化该模式使用的字段，避免保留互斥配置。 */
  hgChangeMode = (hgMode) => {
    const { hgOnChange, hgLimits } = this.props; // 类目需遵循已读取的字典上限。
    if (hgMode === this.props.hgPolicy?.mode) return;
    if (!hgMode) {
      hgOnChange(undefined);
    } else if (hgIsCustomValueMode(hgMode)) {
      hgOnChange({
        mode: hgMode,
        mappingRequired: hgMode === "custom_mapped",
        allowOther: false,
        allowMultiplePerStandard: false,
        customLabelMaxLength: hgLimits?.customLabelMaxLength || 32,
        maxPublishValues: hgLimits?.maxPublishValues || 20,
      });
    } else {
      hgOnChange({ mode: hgMode });
    }
  };

  renderCustom() {
    const { hgPolicy, hgLimits, hgStyles, hgDisabled, hgOnChange } = this.props;
    const hgPatch = (hgFields) => hgOnChange({ ...hgPolicy, ...hgFields }); // 保留该模式下其它字段。
    const hgAlias = hgPolicy.mode === "standard_alias"; // 每个标准值最多一个别名。
    return <>
      {hgPolicy.mode === "custom_mapped" && <label className={hgStyles.checkbox}>
        <input type="checkbox" checked={Boolean(hgPolicy.mappingRequired)}
          disabled={hgDisabled || !!hgLimits?.mappingRequired}
          onChange={(hgEvent) => hgPatch({ mappingRequired: hgEvent.target.checked })} /> 必须映射标准值
      </label>}
      <label className={hgStyles.checkbox}>
        <input type="checkbox" checked={Boolean(hgPolicy.allowOther)}
          disabled={hgDisabled || (!!hgLimits && !hgLimits.allowOther)}
          onChange={(hgEvent) => hgPatch({ allowOther: hgEvent.target.checked })} /> 允许归类为其他（标准选项 ID 为 other）
      </label>
      {!hgAlias && <label className={hgStyles.checkbox}>
        <input type="checkbox" checked={Boolean(hgPolicy.allowMultiplePerStandard)}
          disabled={hgDisabled || (!!hgLimits && !hgLimits.allowMultiplePerStandard)}
          onChange={(hgEvent) => hgPatch({ allowMultiplePerStandard: hgEvent.target.checked })} /> 同一标准值可对应多个自定义值
      </label>}
      <div className={hgStyles.grid}>
        <label className={hgStyles.field}>自定义名称字数
          <input type="number" min={1} max={hgLimits ? hgLimits.customLabelMaxLength || 32 : 64}
            value={hgPolicy.customLabelMaxLength ?? ""} onChange={(hgEvent) => hgPatch({ customLabelMaxLength: hgEvent.target.value })} />
        </label>
        <label className={hgStyles.field}>单商品最多可选值
          <input type="number" min={1} max={hgLimits?.maxPublishValues || 20}
            value={hgPolicy.maxPublishValues ?? ""} onChange={(hgEvent) => hgPatch({ maxPublishValues: hgEvent.target.value })} />
        </label>
      </div>
      <small className={hgStyles.muted}>自定义值随商品统一审核。</small>
    </>;
  }

  render() {
    const { hgPolicy, hgModes, hgUnits, hgLimits, hgId, hgDefaultLabel, hgStyles, hgDisabled, hgOnChange } = this.props;
    const hgMode = hgPolicy?.mode || ""; // 未显式配置时保留类目及属性的旧行为。
    const hgChoices = hgModes.map((value) => ({ value, label: hgValueModeLabels[value] }));
    if (hgDefaultLabel) hgChoices.unshift({ value: "", label: hgDefaultLabel });
    if (hgMode && !hgModes.includes(hgMode))
      hgChoices.push({ value: hgMode, label: `${hgValueModeLabels[hgMode] || hgMode}（请复核字典）` });
    const hgAllowedUnits = hgLimits?.allowedUnits?.length ? hgLimits.allowedUnits : hgUnits; // 类目不得超出字典白名单。
    return (
      <div className={hgStyles.stack} data-hg-template-field="valuePolicy" tabIndex={-1}>
        <div className={hgStyles.field}>
          <label htmlFor={hgId}>属性值管理模式</label>
          <HGDropdownSelector id={hgId} value={hgMode} options={hgChoices}
            placeholder={hgDefaultLabel || "请选择取值模式"} disabled={hgDisabled}
            onChange={this.hgChangeMode} />
        </div>
        {hgIsCustomValueMode(hgMode) && this.renderCustom()}
        {hgMode === "typed_value" && hgAllowedUnits.length > 0 && (
          <div className={hgStyles.field}>
            <label htmlFor={`${hgId}-units`}>允许输入的计量单位</label>
            <HGDropdownSelector id={`${hgId}-units`} multiple value={hgPolicy.allowedUnits || []}
              options={hgAllowedUnits.map((value) => ({ value, label: value }))}
              placeholder="沿用允许的单位" disabled={hgDisabled}
              onChange={(allowedUnits) => hgOnChange({ ...hgPolicy, allowedUnits })} />
          </div>
        )}
      </div>
    );
  }
}

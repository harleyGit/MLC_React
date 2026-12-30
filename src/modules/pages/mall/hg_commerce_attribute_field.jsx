import React from "react";
import HGDropdownSelector from "../../../components/hg_dropdown_selector/hg_dropdown_selector";
import { hgUnitDimensions } from "./hg_commerce_attribute_editor/hg_commerce_attribute_form.js";
import {
  hgAllowsCustomValue, hgCustomLabelLimit, hgMappingChoices, hgNeedsStandardValue,
  hgMeasurementSkuProblem, hgPublishAttributeControls, hgPublishValueChoices, hgPublishValueLimit,
} from "./hg_commerce_publish_attributes.js";
import styles from "./hg_commerce_studio.module.css";

/** 同一套已编译字段控件供商家发布与运维试填。表单值始终由调用方按属性 ID 持有。 */
export default class HGCommerceAttributeField extends React.PureComponent {
  static defaultProps = {
    hgValues: [], // 有序选项 ID 或协议原始值；空数组未填。
    hgMedia: [], // 已选择的商品图片，key 为当前商品表单引用。
    hgCustom: "", // 尚未添加的自定义文本。
    hgCustomMapping: "", // 尚未添加的自定义值所选标准项，空表示不归类。
    hgOnCustomMapping: undefined, // 由商家或模板试填保存归类值。
    hgDisabled: false, // 提交期间关闭下拉并阻止继续编辑。
    hgPreferredUnit: "", // 数值为空时暂存的计量单位。
  };

  state = { hgMeasurementInput: "" }; // 当前尚未添加的销售计量值；不进入商品草稿或 SKU 矩阵。

  hgChangeSingle = (hgEvent) => {
    const hgValue = hgEvent.target.value; // 枚举使用 ID，数值保留十进制文本。
    this.props.hgOnChange(hgValue ? [hgValue] : []);
  };

  renderCustom(hgMulti) {
    const { hgDefinition, hgCustom, hgOnCustomInput, hgOnAddCustom, hgCustomMapping, hgOnCustomMapping, hgDisabled } =
      this.props;
    if (!hgAllowsCustomValue(hgDefinition) || !hgOnAddCustom) return null;
    const hgPolicy = hgDefinition.valuePolicy; // 历史纯文本字段不在新增区域要求归类。
    const hgAlias = hgPolicy?.mode === "standard_alias";
    const hgMapping = hgPolicy ? hgMappingChoices(hgDefinition) : [];
    const hgRequired = hgNeedsStandardValue(hgDefinition);
    const hgId = `hg-spec-mapping-${hgDefinition.attributeId}`; // 本表单同属性只渲染一个新增入口。
    const hgEmptyLabel = hgRequired ? "请选择标准值" : "不映射标准值";
    return (
      <div className={styles.row}>
        <label className={styles.field}>
          {hgAlias ? `${hgDefinition.name}展示别名` : `自定义${hgDefinition.name}`}
          <input
            value={hgCustom}
            onChange={(hgEvent) => hgOnCustomInput(hgEvent.target.value)}
            maxLength={hgCustomLabelLimit(hgDefinition) * 2}
          />
        </label>
        {!!hgMapping.length && (
          <div className={styles.field}>
            <label htmlFor={hgId}>归入标准值{hgRequired ? " *" : ""}</label>
            <HGDropdownSelector id={hgId} value={hgCustomMapping} placeholder={hgEmptyLabel}
              options={hgRequired ? hgMapping : [{ value: "", label: hgEmptyLabel }, ...hgMapping]}
              disabled={hgDisabled} onChange={hgOnCustomMapping} />
          </div>
        )}
        <button
          type="button"
          className={styles.secondary}
          disabled={hgDisabled || !hgCustom.trim() || (hgRequired && !hgCustomMapping)}
          onClick={hgOnAddCustom}
        >
          {hgAlias ? "保存别名" : hgMulti ? "添加自定义值" : "使用自定义值"}
        </button>
      </div>
    );
  }

  renderMulti(hgTitle) {
    const { hgDefinition, hgValues, hgOnToggle, hgPrivateControls } =
      this.props;
    const hgOptions = [
      ...hgPublishValueChoices(hgDefinition),
      ...hgValues
        .filter((hgValue) => hgValue.startsWith("custom:"))
        .map((id) => ({ id, label: id.slice(7) })),
    ];
    return (
      <fieldset
        className={`${styles.fieldset} ${styles.box} ${styles.stack}`}
        data-hg-publish-field={`attributes.${hgDefinition.attributeId}`}
      >
        <legend>{hgTitle}</legend>
        <div className={styles.row}>
          {hgOptions.map(({ id, label, hex }) => (
            <button
              key={id}
              type="button"
              className={styles.chip}
              aria-pressed={hgValues.includes(id)}
              onClick={() => hgOnToggle(id)}
            >
              {hgDefinition.inputType === "color_select" &&
                /^#[0-9a-f]{6}$/i.test(hex) && (
                  <span
                    aria-hidden="true"
                    className={styles.skuSwatch}
                    style={{ backgroundColor: hex }}
                  />
                )}
              {label}
            </button>
          ))}
        </div>
        {this.renderCustom(true)}
        {hgPrivateControls}
        <small className={styles.muted}>
          已选 {hgValues.length}/{hgPublishValueLimit(hgDefinition)}
        </small>
      </fieldset>
    );
  }

  renderMeasurement(hgValue, hgOnChange = this.props.hgOnChange) {
    const { hgDefinition, hgPreferredUnit, hgOnPreferredUnit, hgDisabled } =
      this.props;
    const [hgNumber, hgSavedUnit] = hgValue.split(" "); // 服务端使用「数值 单位」协议。
    const hgAllowedUnits = hgDefinition.valuePolicy?.allowedUnits; // 没有白名单则沿用量纲字典。
    const hgUnits = hgAllowedUnits?.length ? hgAllowedUnits : hgUnitDimensions[hgDefinition.unitDimension]?.units || [hgDefinition.unit];
    const hgUnit = hgSavedUnit || (hgUnits.includes(hgPreferredUnit) ? hgPreferredUnit : hgDefinition.unit);
    const hgChoices = hgUnits.includes(hgUnit) ? hgUnits : [hgUnit, ...hgUnits]; // 旧已填值保留，供升级后主动更正。
    return (
      <div className={styles.row}>
        <input
          aria-label={`${hgDefinition.name}数值`}
          type="text"
          inputMode="decimal"
          maxLength={25}
          disabled={hgDisabled}
          value={hgNumber}
          onChange={(hgEvent) =>
            hgOnChange(
              hgEvent.target.value ? [`${hgEvent.target.value} ${hgUnit}`] : []
            )
          }
        />
        <div className={styles.field}>
          <label htmlFor={`hg-attribute-unit-${hgDefinition.attributeId}`}>{hgDefinition.name}单位</label>
          <HGDropdownSelector id={`hg-attribute-unit-${hgDefinition.attributeId}`}
            value={hgUnit} options={hgChoices.map((value) => ({ value, label: hgUnits.includes(value) ? value : `${value}（请重新选择）` }))}
            disabled={hgDisabled}
            onChange={(hgNext) => {
              if (!hgUnits.includes(hgNext)) return;
              hgOnPreferredUnit(hgNext);
              if (hgNumber) hgOnChange([`${hgNumber} ${hgNext}`]);
            }} />
        </div>
      </div>
    );
  }

  /** 销售计量允许添加多个值；普通计量属性继续使用单值控件。 */
  renderMeasurementSpec(hgTitle) {
    const { hgDefinition, hgValues, hgOnChange, hgDisabled } = this.props;
    const hgInput = this.state.hgMeasurementInput; // 未添加前不触发价格矩阵重算。
    const hgProblem = hgInput && hgMeasurementSkuProblem(hgDefinition, hgInput, hgValues);
    const hgLimit = hgPublishValueLimit(hgDefinition); // 类目限制的可售候选数。
    return (
      <fieldset className={`${styles.fieldset} ${styles.box} ${styles.stack}`} data-hg-publish-field={`attributes.${hgDefinition.attributeId}`}>
        <legend>{hgTitle}</legend>
        <div className={styles.row}>
          {hgValues.map((hgValue) => (
            <button key={hgValue} type="button" className={styles.chip} disabled={hgDisabled}
              aria-label={`移除${hgDefinition.name} ${hgValue}`} onClick={() => hgOnChange(hgValues.filter((hgItem) => hgItem !== hgValue))}>
              {hgValue} ×
            </button>
          ))}
        </div>
        {this.renderMeasurement(hgInput, ([hgValue]) => this.setState({ hgMeasurementInput: hgValue || "" }))}
        <button type="button" className={styles.secondary} disabled={hgDisabled || !hgInput || !!hgProblem || hgValues.length >= hgLimit}
          onClick={() => {
            hgOnChange([...hgValues, hgInput]);
            this.setState({ hgMeasurementInput: "" });
          }}>添加{hgDefinition.name}规格</button>
        <small className={styles.muted} role="status">{hgProblem || `已选 ${hgValues.length}/${hgLimit}`}</small>
      </fieldset>
    );
  }

  renderSingle(hgValue) {
    const { hgDefinition, hgMedia } = this.props;
    const {
      inputType,
      maxLength,
      min,
      max,
      dataType,
    } = hgDefinition;
    if (["select", "boolean", "media"].includes(inputType)) {
      const hgChoices =
        inputType === "boolean"
          ? [
              { id: "true", label: "是" },
              { id: "false", label: "否" },
            ]
          : inputType === "media"
          ? hgMedia.map(({ key }, hgIndex) => ({
              id: key,
              label: `商品图 ${hgIndex + 1}`,
            }))
          : [
              ...hgPublishValueChoices(hgDefinition),
              ...(hgValue.startsWith("custom:")
                ? [{ id: hgValue, label: hgValue.slice(7) }]
                : []),
            ];
      return (
        <select value={hgValue} onChange={this.hgChangeSingle}>
          <option value="">
            {inputType === "media" ? "请选择本商品展示图片" : "请选择"}
          </option>
          {hgChoices.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      );
    }
    if (inputType === "textarea" || inputType === "object") {
      return (
        <textarea
          rows={3}
          maxLength={maxLength || 64}
          placeholder={inputType === "object" ? '{"width": 10}' : undefined}
          value={hgValue}
          onChange={this.hgChangeSingle}
        />
      );
    }
    return (
      <input
        type={["number", "date"].includes(inputType) ? inputType : "text"}
        min={min}
        max={max}
        step={dataType === "integer" ? "1" : "any"}
        maxLength={maxLength || 64}
        value={hgValue}
        onChange={this.hgChangeSingle}
      />
    );
  }

  render() {
    const { hgDefinition, hgValues, hgRenderMedia, hgOnChange, hgPrivateControls, hgDisabled } = this.props;
    const { name, required, inputType, unit, attributeId } = hgDefinition;
    const hgTitle = `${name}${required ? " *" : ""}${
      unit ? `（${unit}）` : ""
    }`;
    if (!hgPublishAttributeControls.has(inputType))
      return (
        <p role="alert" className={styles.error}>
          不支持的控件：{hgTitle}
        </p>
      );
    if (["multi_select", "color_select"].includes(inputType))
      return this.renderMulti(hgTitle);
    if (inputType === "measurement" && hgDefinition.kind === "sale")
      return this.renderMeasurementSpec(hgTitle);
    const hgValue = hgValues[0] || ""; // 单值控件由相同协议读取首项。
    return (
      <div
        className={styles.stack}
        data-hg-publish-field={`attributes.${attributeId}`}
      >
        {inputType === "measurement" ? (
          <div className={styles.field}>
            {hgTitle}
            {this.renderMeasurement(hgValue)}
          </div>
        ) : inputType === "media" && hgRenderMedia ? (
          <div className={styles.field}>
            {hgTitle}
            {hgRenderMedia(hgValue)}
          </div>
        ) : inputType === "select" && hgDefinition.valuePolicy ? (
          <div className={styles.field}>
            <label htmlFor={`hg-attribute-option-${attributeId}`}>{hgTitle}</label>
            <HGDropdownSelector id={`hg-attribute-option-${attributeId}`} value={hgValue}
              options={[{ value: "", label: "请选择" }, ...hgPublishValueChoices(hgDefinition).map(({ id, label }) => ({ value: id, label }))]}
              disabled={hgDisabled} onChange={(hgNext) => hgOnChange(hgNext ? [hgNext] : [])} />
          </div>
        ) : (
          <label className={styles.field}>
            {hgTitle}
            {this.renderSingle(hgValue)}
            {inputType === "media" && (
              <small>从当前预览可用的图片中选择。</small>
            )}
          </label>
        )}
        {inputType === "select" && this.renderCustom(false)}
        {inputType === "select" && hgPrivateControls}
      </div>
    );
  }
}

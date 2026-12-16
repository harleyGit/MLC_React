import React from "react";
import { hgUnitDimensions } from "./hg_commerce_attribute_form.js";
import { hgPublishAttributeControls } from "./hg_commerce_publish_attributes.js";
import styles from "./hg_commerce_studio.module.css";

/** 同一套已编译字段控件供商家发布与运维试填。表单值始终由调用方按属性 ID 持有。 */
export default class HGCommerceAttributeField extends React.PureComponent {
  static defaultProps = {
    hgValues: [], // 有序选项 ID 或协议原始值；空数组未填。
    hgMedia: [], // 已选择的商品图片，key 为当前商品表单引用。
    hgCustom: "", // 尚未添加的自定义文本。
    hgPreferredUnit: "", // 数值为空时暂存的计量单位。
  };

  hgChangeSingle = (hgEvent) => {
    const hgValue = hgEvent.target.value; // 枚举使用 ID，数值保留十进制文本。
    this.props.hgOnChange(hgValue ? [hgValue] : []);
  };

  renderCustom(hgMulti) {
    const { hgDefinition, hgCustom, hgOnCustomInput, hgOnAddCustom } =
      this.props;
    if (!hgDefinition.allowCustom || !hgOnAddCustom) return null;
    return (
      <div className={styles.row}>
        <label className={styles.field}>
          自定义{hgDefinition.name}
          <input
            maxLength={Math.min(hgDefinition.maxLength || 64, 64)}
            value={hgCustom}
            onChange={(hgEvent) => hgOnCustomInput(hgEvent.target.value)}
          />
        </label>
        <button
          type="button"
          className={styles.secondary}
          onClick={hgOnAddCustom}
        >
          {hgMulti ? "添加" : "使用自定义值"}
        </button>
      </div>
    );
  }

  renderMulti(hgTitle) {
    const { hgDefinition, hgValues, hgOnToggle, hgPrivateControls } =
      this.props;
    const hgOptions = [
      ...(hgDefinition.options || []),
      ...(hgDefinition.hgPrivateValues || []),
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
          已选 {hgValues.length}/{hgDefinition.maxValues || 1}
        </small>
      </fieldset>
    );
  }

  renderMeasurement(hgValue) {
    const { hgDefinition, hgPreferredUnit, hgOnPreferredUnit, hgOnChange } =
      this.props;
    const [hgNumber, hgSavedUnit] = hgValue.split(" "); // 服务端使用「数值 单位」协议。
    const hgUnit = hgSavedUnit || hgPreferredUnit || hgDefinition.unit;
    const hgUnits = hgUnitDimensions[hgDefinition.unitDimension]?.units || [
      hgUnit,
    ];
    return (
      <div className={styles.row}>
        <input
          aria-label={`${hgDefinition.name}数值`}
          type="text"
          inputMode="decimal"
          maxLength={25}
          value={hgNumber}
          onChange={(hgEvent) =>
            hgOnChange(
              hgEvent.target.value ? [`${hgEvent.target.value} ${hgUnit}`] : []
            )
          }
        />
        <select
          aria-label={`${hgDefinition.name}单位`}
          value={hgUnit}
          onChange={(hgEvent) => {
            const hgNext = hgEvent.target.value;
            hgOnPreferredUnit(hgNext);
            if (hgNumber) hgOnChange([`${hgNumber} ${hgNext}`]);
          }}
        >
          {hgUnits.map((hgItem) => (
            <option key={hgItem}>{hgItem}</option>
          ))}
        </select>
      </div>
    );
  }

  renderSingle(hgValue) {
    const { hgDefinition, hgMedia } = this.props;
    const {
      inputType,
      options = [],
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
              ...options,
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
    const { hgDefinition, hgValues, hgRenderMedia } = this.props;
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
      </div>
    );
  }
}

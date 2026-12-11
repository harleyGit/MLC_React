import React from "react";
import { hgPublishAttributeKinds } from "../hg_commerce_publish_attributes.js";
import styles from "../hg_commerce_studio.module.css";

const hgGroupLabels = new Map([...hgPublishAttributeKinds, ["sale", "销售规格"]]); // 按商家表单分组。
const hgMultiControls = new Set(["multi_select", "color_select"]); // 多选及颜色规格使用候选按钮。

/** 用 Go 实际编译出的继承结果预览商家字段，不回填或提交样例数据。 */
export default class HGCommerceTemplatePreview extends React.Component {
  renderControl(hgField) {
    const { inputType, options = [], defaultValues = [], unit } = hgField; // 只读取有效配置，历史默认值缺省时为空。
    const hgValue = defaultValues[0] ?? "";
    if (hgMultiControls.has(inputType)) {
      return <div className={styles.row}>{options.map((hgOption) => <label className={styles.checkbox} key={hgOption.id}>
        <input type="checkbox" defaultChecked={defaultValues.includes(hgOption.id)} /> {hgOption.label}
      </label>)}</div>;
    }
    if (inputType === "select" || inputType === "boolean" || inputType === "media") {
      const hgOptions = inputType === "boolean" ? [{ id: "true", label: "是" }, { id: "false", label: "否" }] : options;
      return <select defaultValue={hgValue}>
        <option value="">{inputType === "media" ? "从商品图片选择" : "请选择"}</option>
        {hgOptions.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>;
    }
    if (inputType === "textarea" || inputType === "object") return <textarea rows={2} defaultValue={hgValue} />;
    return <input type={inputType === "date" ? "date" : "text"} defaultValue={hgValue} placeholder={unit ? `单位：${unit}` : undefined} />;
  }

  render() {
    const { attributes, maxSaleDimensions, maxSkuCount } = this.props.hgPreview; // 当前草稿编译快照。
    return <div className={`${styles.box} ${styles.stack}`} aria-label="商家表单只读预览">
      <p>商家表单预览 · 最多 {maxSaleDimensions || 5} 个销售维度 / {maxSkuCount || 500} 个 SKU</p>
      {!attributes.length && <p className={styles.muted}>无额外属性。</p>}
      {[...hgGroupLabels].map(([hgKind, hgLabel]) => {
        const hgFields = attributes.filter(({ kind }) => kind === hgKind);
        if (!hgFields.length) return null;
        return <fieldset className={`${styles.fieldset} ${styles.stack}`} key={hgKind} disabled>
          <legend>{hgLabel}</legend>
          {hgFields.map((hgField) => <fieldset key={hgField.attributeId} className={`${styles.fieldset} ${styles.field}`}>
            <legend>{hgField.name}{hgField.required ? "（必填）" : ""}{hgField.hiddenInDetail ? " · 对买家隐藏" : ""}</legend>
            {this.renderControl(hgField)}
            {hgField.conditions && <small>随商家填写内容动态显示或必填</small>}
          </fieldset>)}
        </fieldset>;
      })}
    </div>;
  }
}

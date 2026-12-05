import React from "react";
import { hgSKUValueState } from "./hg_commerce_sku.js";
import styles from "./hg_commerce_studio.module.css";

const hgStateLabels = { sold_out: "售罄", disabled: "已停售", nonexistent: "无此组合" }; // 灰色项同时显示文本原因，不能只靠颜色区分。

/** 共享的受控消费者规格选择器；父页面负责请求、价格和图片。 */
export default class HGCommerceSKUSelector extends React.Component {
  static defaultProps = {
    hgOptions: null, // SKU 公开矩阵；null 表示未加载或不可用。
    hgSelection: {}, // 稳定属性 ID 到值 ID；空对象为未选择。
    hgOnChange: undefined, // 传出新选择对象；未注入时不可修改。
  };
  render() {
    const { hgOptions, hgSelection, hgOnChange } = this.props;
    if (!hgOptions?.dimensions.length) return null;
    return <div className={styles.skuChoices} aria-label="选择商品规格">
      {hgOptions.dimensions.map((hgDimension) => <fieldset className={styles.fieldset} key={hgDimension.attributeId}>
        <legend>{hgDimension.name}</legend>
        <div className={styles.row}>{hgDimension.values.map((hgOption) => {
          const hgStatus = hgSKUValueState(hgOptions, hgSelection, hgDimension.attributeId, hgOption.id); // 根据当前选择验证该候选的可购买组合。
          const hgSelected = hgStatus === "selected";
          return <button type="button" className={styles.chip} key={hgOption.id} aria-pressed={hgSelected} disabled={!hgOnChange || !!hgStateLabels[hgStatus]} onClick={() => {
            const hgNext = { ...hgSelection }; // 点选已选项取消单维度，便于切换稀疏组合。
            if (hgSelected) delete hgNext[hgDimension.attributeId];
            hgOnChange?.(hgSelected ? hgNext : { ...hgNext, [hgDimension.attributeId]: hgOption.id });
          }}>{hgOption.label}{hgStateLabels[hgStatus] ? ` · ${hgStateLabels[hgStatus]}` : ""}</button>;
        })}</div>
      </fieldset>)}
      {Object.keys(hgSelection).length > 0 && <button type="button" className={styles.secondary} disabled={!hgOnChange} onClick={() => hgOnChange?.({})}>清除选择</button>}
    </div>;
  }
}

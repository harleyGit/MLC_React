import React from "react";
import HGAdaptiveImage from "../../../components/hg_image/hg_adaptive_image.jsx";
import { hgCommerceImageSource } from "./hg_commerce_product_content/hg_product_image_source.js";
import { hgSKUOptionID, hgSKUValueState } from "./hg_commerce_sku.js";
import styles from "./hg_commerce_studio.module.css";

const hgStateLabels = { sold_out: "售罄", disabled: "已停售", nonexistent: "无此组合" }; // 灰色项同时显示文本原因，不能只靠颜色区分。

/** 只有已发布模板标明样式时展示色块或小图；文案始终可读。 */
function hgOptionDecoration(hgDimension, hgOption, hgMedia, hgResolveSource) {
  if (hgDimension.skuDisplayStyle === "color_swatch" && /^#[0-9a-f]{6}$/i.test(hgOption.hex)) {
    return <span aria-hidden="true" className={styles.skuSwatch} style={{ backgroundColor: hgOption.hex }} />;
  }
  if (hgDimension.skuDisplayStyle === "image" && hgOption.imageURL) {
    const hgSource = hgResolveSource ? hgResolveSource(hgOption.imageURL) : hgCommerceImageSource(hgOption.imageURL, hgMedia);
    if (hgSource?.url) return <span className={styles.skuChoiceImage} aria-hidden="true">
      <HGAdaptiveImage image={hgSource} alt="" sizes="20px" mode="management" allowLocalPreview={Boolean(hgResolveSource)} />
    </span>;
  }
  return null;
}

/** 共享的受控消费者规格选择器；父页面负责请求、价格和图片。 */
export default class HGCommerceSKUSelector extends React.Component {
  static defaultProps = {
    hgOptions: null, // SKU 公开矩阵；null 表示未加载或不可用。
    hgSelection: {}, // 稳定属性 ID 到值 ID；空对象为未选择。
    hgOnChange: undefined, // 传出新选择对象；未注入时不可修改。
    hgResolveSource: undefined, // 预览可解析本地图片；线上使用已授权的版本图片。
  };
  render() {
    const { hgOptions, hgSelection, hgOnChange, hgResolveSource } = this.props;
    if (!hgOptions?.dimensions.length) return null;
    return <div className={styles.skuChoices} aria-label="选择商品规格">
      {hgOptions.dimensions.map((hgDimension) => <fieldset className={styles.fieldset} key={hgDimension.attributeId}>
        <legend>{hgDimension.name}</legend>
        <div className={styles.row}>{hgDimension.values.map((hgOption) => {
          const hgValueID = hgSKUOptionID(hgOption); // 优先用商品规格实例匹配，不用标准色系。
          const hgStatus = hgSKUValueState(hgOptions, hgSelection, hgDimension.attributeId, hgValueID);
          const hgSelected = hgStatus === "selected";
          return <button type="button" className={styles.chip} key={hgValueID} aria-pressed={hgSelected} disabled={!hgOnChange || !!hgStateLabels[hgStatus]}
            title={hgOption.standardLabel ? `标准归类：${hgOption.standardLabel}` : undefined} onClick={() => {
            const hgNext = { ...hgSelection }; // 点选已选项取消单维度，便于切换稀疏组合。
            if (hgSelected) delete hgNext[hgDimension.attributeId];
            hgOnChange?.(hgSelected ? hgNext : { ...hgNext, [hgDimension.attributeId]: hgValueID });
          }}>{hgOptionDecoration(hgDimension, hgOption, hgOptions.imageMedia, hgResolveSource)}{hgOption.label}
            {hgStateLabels[hgStatus] ? ` · ${hgStateLabels[hgStatus]}` : ""}</button>;
        })}</div>
      </fieldset>)}
      {Object.keys(hgSelection).length > 0 && <button type="button" className={styles.secondary} disabled={!hgOnChange} onClick={() => hgOnChange?.({})}>清除选择</button>}
    </div>;
  }
}

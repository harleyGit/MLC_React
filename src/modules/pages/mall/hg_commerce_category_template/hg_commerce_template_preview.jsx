import React from "react";
import { hgCentToYuan } from "../hg_commerce_amount.js";
import HGCommerceAttributeField from "../hg_commerce_attribute_field.jsx";
import { HGProductSpecifications } from "../hg_commerce_product_content/hg_product_detail_content.jsx";
import {
  hgActivePublishAttributes,
  hgAddPublishValue,
  hgEmptyPrivateSpecs,
  hgMakePrivateDimension,
  hgMigratePrivateSpecs,
  hgPublishAttributeKinds,
  hgPublishingDefinitions,
  hgTogglePublishValue,
  hgUpgradePublishSelections,
} from "../hg_commerce_publish_attributes.js";
import {
  hgBuildSkuMatrix,
  hgMatchedSKU,
  hgPreviewSkuOptions,
  hgSelectedSKULabel,
  hgSkuFormAmounts,
  hgTemplateDefaults,
} from "../hg_commerce_sku.js";
import HGCommerceSKUSelector from "../hg_commerce_sku_selector.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgPreviewAttributeDisplay } from "../hg_merchant_publish/hg_publish_contract.js";

const hgPreviewPageSize = 20; // 大矩阵只挂载有限个输入单元。
const hgPriceFields = {
  price: "",
  groupPrice: "",
  stock: "0",
  excluded: false,
  disabled: false,
}; //  SKU 起始为空价、0 库存。

/** 用商家表单、SKU 生成与买家选择组件验证实际编译结果；试填数据完全在组件内。 */
export default class HGCommerceTemplatePreview extends React.PureComponent {
  state = {
    hgSelections: hgTemplateDefaults(this.props.hgTemplate), // 属性 ID 到可编辑试填值。
    hgPrivate: hgEmptyPrivateSpecs(), // 预览中产生的私有值，不提交或共享。
    hgDimensionName: "", // 临时输入的商品专属规格名称。
    hgCustom: {}, // 尚未添加的自定义文本。
    hgMappings: {}, // 尚未添加值的标准归类，按属性 ID 保存。
    hgUnits: {}, // 未输入计量数值时的单位选择。
    hgEdits: {}, // SKU 组合键到价格、库存及排除状态。
    hgBuyer: {}, // 买家独立选择，不反向改变商家试填。
    hgError: "", // 选项上限或自定义值问题。
    hgPage: 0, // 试填矩阵的页号。
  };

  componentDidUpdate(hgPrevious) {
    if (hgPrevious.hgTemplate === this.props.hgTemplate) return;
    const hgNext = this.props.hgTemplate;
    this.setState(({ hgSelections, hgPrivate }) => {
      const hgNextPrivate = hgMigratePrivateSpecs(hgNext, hgPrivate);
      const hgMigrated = hgUpgradePublishSelections(
        hgSelections,
        hgPublishingDefinitions(hgNext, hgNextPrivate)
      );
      const hgDefaults = hgTemplateDefaults(hgNext);
      for (const hgID of Object.keys(hgDefaults))
        if (!Object.hasOwn(hgSelections, hgID))
          hgMigrated[hgID] = hgDefaults[hgID];
      return {
        hgPrivate: hgNextPrivate,
        hgSelections: hgMigrated,
        hgMappings: {},
        hgPage: 0,
        hgBuyer: {},
      };
    });
  }

  hgSelect = (hgID, hgValues) =>
    this.setState(({ hgSelections }) => ({
      hgSelections: { ...hgSelections, [hgID]: hgValues },
      hgPage: 0,
      hgBuyer: {},
      hgError: "",
    }));

  hgToggle = (hgField, hgValue) => {
    try {
      this.hgSelect(
        hgField.attributeId,
        hgTogglePublishValue(
          hgField,
          this.state.hgSelections[hgField.attributeId] || [],
          hgValue
        )
      );
    } catch (hgError) {
      this.setState({ hgError: hgError.message });
    }
  };

  /** 与真实商家使用同一组实例和归类校验；结果仅进入试填面板。 */
  hgAddCustom = (hgField) => {
    const hgID = hgField.attributeId,
      hgCurrent = this.state.hgSelections[hgID] || [];
    try {
      const hgNew = hgAddPublishValue(
        hgField,
        hgCurrent,
        this.state.hgCustom[hgID] || "",
        this.state.hgMappings[hgID]
      );
      if (!hgNew) return;
      this.setState(({ hgPrivate, hgSelections, hgCustom, hgMappings }) => ({
        hgPrivate: hgNew.hgSpec
          ? { ...hgPrivate, values: [...hgPrivate.values, hgNew.hgSpec] }
          : hgPrivate,
        hgSelections: { ...hgSelections, [hgID]: hgNew.hgValues },
        hgCustom: { ...hgCustom, [hgID]: "" },
        hgMappings: { ...hgMappings, [hgID]: "" },
        hgPage: 0,
        hgBuyer: {},
        hgError: "",
      }));
    } catch (hgError) {
      this.setState({ hgError: hgError.message });
    }
  };

  renderField(hgField) {
    const hgID = hgField.attributeId;
    const { hgSelections, hgCustom, hgUnits, hgMappings } = this.state;
    return (
      <HGCommerceAttributeField
        key={hgID}
        hgDefinition={hgField}
        hgValues={hgSelections[hgID]}
        hgCustom={hgCustom[hgID]}
        hgPreferredUnit={hgUnits[hgID]}
        hgOnChange={(hgValues) => this.hgSelect(hgID, hgValues)}
        hgOnToggle={(hgValue) => this.hgToggle(hgField, hgValue)}
        hgOnCustomInput={(hgValue) =>
          this.setState(({ hgCustom }) => ({
            hgCustom: { ...hgCustom, [hgID]: hgValue },
          }))
        }
        hgCustomMapping={hgMappings[hgID]}
        hgOnCustomMapping={(hgValue) =>
          this.setState(({ hgMappings }) => ({
            hgMappings: { ...hgMappings, [hgID]: hgValue },
          }))
        }
        hgOnAddCustom={() => this.hgAddCustom(hgField)}
        hgOnPreferredUnit={(hgUnit) =>
          this.setState(({ hgUnits }) => ({
            hgUnits: { ...hgUnits, [hgID]: hgUnit },
          }))
        }
      />
    );
  }

  hgPatchSKU = (hgKey, hgPatch) =>
    this.setState(({ hgEdits }) => ({
      hgEdits: { ...hgEdits, [hgKey]: { ...hgEdits[hgKey], ...hgPatch } }, // 新增规格不替换既有组合的试填。
    }));

  renderPrivateDimensions(hgDefinitions) {
    const { hgTemplate } = this.props;
    if (!hgTemplate.allowCustomDimension || hgTemplate.disableSaleDimensions)
      return null;
    const { hgDimensionName, hgPrivate } = this.state;
    const hgDimensionLimit = hgTemplate.maxSaleDimensions || 5;
    const hgAdd = () => {
      try {
        const hgDimension = hgMakePrivateDimension(
          hgTemplate,
          hgDefinitions,
          hgDimensionName
        );
        if (hgDimension)
          this.setState({
            hgPrivate: {
              ...hgPrivate,
              dimensions: [...hgPrivate.dimensions, hgDimension],
            },
            hgDimensionName: "",
            hgError: "",
            hgPage: 0,
            hgBuyer: {},
          });
      } catch (hgError) {
        this.setState({ hgError: hgError.message });
      }
    };
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <h3>商品专属规格</h3>
        <div className={styles.row}>
          <label className={styles.field}>
            新增规格名称
            <input
              maxLength={32}
              value={hgDimensionName}
              onChange={(hgEvent) =>
                this.setState({ hgDimensionName: hgEvent.target.value })
              }
            />
          </label>
          <button
            type="button"
            className={styles.secondary}
            disabled={
              !hgDimensionName.trim() ||
              hgDefinitions.filter(({ kind }) => kind === "sale").length >=
                hgDimensionLimit
            }
            onClick={hgAdd}
          >
            添加规格名称
          </button>
        </div>
        {hgPrivate.dimensions.map(({ attributeId, name }) => (
          <button
            key={attributeId}
            type="button"
            className={styles.danger}
            onClick={() =>
              this.setState({
                hgPrivate: {
                  dimensions: hgPrivate.dimensions.filter(
                    (hgItem) => hgItem.attributeId !== attributeId
                  ),
                  values: hgPrivate.values.filter(
                    (hgItem) => hgItem.attributeId !== attributeId
                  ),
                },
                hgPage: 0,
                hgBuyer: {},
                hgError: "",
              })
            }
          >
            移除规格 {name}
          </button>
        ))}
      </section>
    );
  }

  renderMatrix(hgRows) {
    const { hgEdits, hgPage } = this.state;
    const hgComplete = this.props.hgTemplate.requireCompleteMatrix;
    const hgPages = Math.ceil(hgRows.length / hgPreviewPageSize);
    return (
      <div className={styles.stack}>
        <h3>{hgRows.length} 个候选 SKU · 价格和库存</h3>
        <div
          className={styles.matrix}
          tabIndex={0}
          aria-label="可横向滚动的 SKU 表格"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">规格组合</th>
                <th scope="col">单买价（元）</th>
                <th scope="col">库存（件）</th>
                <th scope="col">保留组合</th>
                <th scope="col">停售</th>
              </tr>
            </thead>
            <tbody>
              {hgRows
                .slice(
                  hgPage * hgPreviewPageSize,
                  (hgPage + 1) * hgPreviewPageSize
                )
                .map(({ key, label }) => {
                  const hgData = { ...hgPriceFields, ...hgEdits[key] };
                  return (
                    <tr key={key}>
                      <th scope="row">{label}</th>
                      <td>
                        <input
                          aria-label={`${label}单买价`}
                          inputMode="decimal"
                          maxLength={12}
                          value={hgData.price}
                          onChange={(e) =>
                            this.hgPatchSKU(key, { price: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${label}库存`}
                          inputMode="numeric"
                          maxLength={6}
                          value={hgData.stock}
                          onChange={(e) =>
                            this.hgPatchSKU(key, { stock: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`保留 ${label}`}
                          checked={!hgData.excluded || !!hgComplete}
                          disabled={!!hgComplete}
                          onChange={(e) =>
                            this.hgPatchSKU(key, {
                              excluded: !e.target.checked,
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`停售 ${label}`}
                          checked={hgData.disabled}
                          disabled={!hgComplete && hgData.excluded}
                          onChange={(e) =>
                            this.hgPatchSKU(key, { disabled: e.target.checked })
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        {hgPages > 1 && (
          <div className={styles.row}>
            <button
              type="button"
              className={styles.secondary}
              disabled={!hgPage}
              onClick={() => this.setState({ hgPage: hgPage - 1 })}
            >
              上一页 SKU
            </button>
            <span>
              {hgPage + 1} / {hgPages}
            </span>
            <button
              type="button"
              className={styles.secondary}
              disabled={hgPage + 1 >= hgPages}
              onClick={() => this.setState({ hgPage: hgPage + 1 })}
            >
              下一页 SKU
            </button>
          </div>
        )}
      </div>
    );
  }

  renderBuyer(hgFields, hgRows) {
    const { hgEdits, hgBuyer, hgSelections } = this.state;
    const hgComplete = this.props.hgTemplate.requireCompleteMatrix;
    const hgIncluded = hgComplete
      ? hgRows
      : hgRows.filter(({ key }) => !hgEdits[key]?.excluded);
    const hgOptions = hgPreviewSkuOptions(hgFields, hgIncluded, (hgRow) => {
      let hgAmounts;
      try {
        hgAmounts = hgSkuFormAmounts({
          ...hgPriceFields,
          ...hgEdits[hgRow.key],
        });
      } catch {
        // 空价或非法金额保留为未配置状态。
      }
      const hgDisabled = Boolean(hgEdits[hgRow.key]?.disabled);
      return {
        ...hgAmounts,
        available: !hgDisabled && (hgAmounts?.initialStock || 0) > 0,
        disabled: hgDisabled,
      };
    });
    const hgSKU = hgMatchedSKU(hgOptions, hgBuyer);
    const hgLabel = hgSelectedSKULabel(hgOptions, hgBuyer);
    return (
      <section
        className={`${styles.box} ${styles.stack}`}
        aria-label="消费者选择"
      >
        <h3>消费者详情</h3>
        <HGCommerceSKUSelector
          hgOptions={hgOptions}
          hgSelection={hgBuyer}
          hgOnChange={(hgBuyer) => this.setState({ hgBuyer })}
        />
        <p role="status">
          {hgLabel || "当前规格"} ·{" "}
          <strong className={styles.price}>
            {hgSKU?.priceCent ? hgCentToYuan(hgSKU.priceCent) : "无有效价格"}
          </strong>
          {hgSKU?.priceCent
            ? ` · ${
                hgSKU.disabled
                  ? "已停售"
                  : hgSKU.available
                  ? `库存 ${hgSKU.initialStock} 件`
                  : "售罄"
              }`
            : ""}
        </p>
        <button
          type="button"
          className={styles.secondary}
          disabled={!hgSKU?.available}
          onClick={() =>
            this.setState({ hgError: "已匹配可购买规格，试填不会创建订单。" })
          }
        >
          购买
        </button>
        <HGProductSpecifications
          hgProduct={{
            attributeDisplay: hgPreviewAttributeDisplay(hgFields, hgSelections),
          }}
        />
      </section>
    );
  }

  render() {
    const { hgTemplate } = this.props;
    const { hgSelections, hgPrivate, hgError } = this.state;
    const hgDefinitions = hgPublishingDefinitions(hgTemplate, hgPrivate);
    const hgFields = hgActivePublishAttributes(hgDefinitions, hgSelections);
    const hgMatrix = hgBuildSkuMatrix(hgFields, hgSelections, hgTemplate);
    return (
      <div className={styles.stack} aria-label="商家表单交互预览">
        <p className={styles.muted}>
          使用服务端编译规则，可试填属性并比较不同规格。价格和库存随预览关闭而丢弃。
        </p>
        {hgError && (
          <p role="status" className={styles.notice}>
            {hgError}
          </p>
        )}
        {[...hgPublishAttributeKinds, ["sale", "销售规格"]].map(
          ([hgKind, hgLabel]) => {
            const hgGroup = hgFields.filter(({ kind }) => kind === hgKind);
            return (
              hgGroup.length > 0 && (
                <section
                  className={`${styles.box} ${styles.stack}`}
                  key={hgKind}
                >
                  <h3>{hgLabel}</h3>
                  <div className={styles.grid}>
                    {hgGroup.map((hgField) => this.renderField(hgField))}
                  </div>
                </section>
              )
            );
          }
        )}
        {this.renderPrivateDimensions(hgDefinitions)}
        {hgMatrix.problem ? (
          <p role="status">{hgMatrix.problem}</p>
        ) : (
          this.renderMatrix(hgMatrix.rows)
        )}
        {!hgMatrix.problem && this.renderBuyer(hgFields, hgMatrix.rows)}
      </div>
    );
  }
}

import React from "react";
import styles from "./hg_commerce_studio.module.css";
import HGCommerceVM from "./hg_commerce_vm.js";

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

/** 将公共绑定转换为受控输入模型；默认值明确区分未覆盖与空默认。 */
export function hgReadTemplateRules(hgRules) {
  return {
    hgExcludeText: (hgRules?.excludeIds || []).join("\n"),
    hgAllowCustomDimension: Boolean(hgRules?.allowCustomDimension),
    hgBindings: (hgRules?.bindings || []).map(
      ({ rule, optionPolicy, optionIds, defaults }) => ({
        ...rule,
        optionPolicy: optionPolicy || "all",
        hgOptionsText: (optionIds || []).join("\n"),
        hgDefaultsText: (defaults || []).join("\n"),
        hgOverrideDefaults: Array.isArray(defaults),
        hgConditionsText: rule.conditions
          ? JSON.stringify(rule.conditions, null, 2)
          : "",
      })
    ),
  };
}

export function hgTemplateBindingPayload(hgModel) {
  const hgLines = (hgText) =>
    (hgText || "")
      .split("\n")
      .map((hgValue) => hgValue.trim())
      .filter(Boolean); // 每行是一个稳定 ID 或纯文本默认值。
  return {
    excludeIds: hgLines(hgModel.hgExcludeText),
    allowCustomDimension: hgModel.hgAllowCustomDimension,
    bindings: hgModel.hgBindings.map((hgRow) => ({
      rule: {
        attributeId: hgRow.attributeId,
        kind: hgRow.kind,
        inputType: hgRow.inputType || "",
        required: Boolean(hgRow.required),
        allowCustom: Boolean(hgRow.allowCustom),
        filterable: Boolean(hgRow.filterable),
        searchable: Boolean(hgRow.searchable),
        hiddenInDetail: Boolean(hgRow.hiddenInDetail),
        forced: Boolean(hgRow.forced),
        imageEnabled: Boolean(hgRow.imageEnabled),
        unit: hgRow.unit || "",
        ...Object.fromEntries(
          ["minValues", "maxValues", "maxLength", "min", "max", "sortOrder"]
            .filter((hgKey) => hgRow[hgKey] != null && hgRow[hgKey] !== "")
            .map((hgKey) => [hgKey, Number(hgRow[hgKey])])
        ),
        ...(hgRow.hgConditionsText?.trim()
          ? { conditions: JSON.parse(hgRow.hgConditionsText) }
          : {}),
      },
      optionPolicy: hgRow.optionPolicy,
      ...(hgRow.optionPolicy === "whitelist"
        ? { optionIds: hgLines(hgRow.hgOptionsText) }
        : {}),
      ...(hgRow.hgOverrideDefaults
        ? { defaults: hgLines(hgRow.hgDefaultsText) }
        : {}),
    })),
  };
}

/** 公共属性绑定编辑器；只从真实库选择，服务端会编译与校验最终继承结果。 */
export default class HGCommerceTemplateBindings extends React.Component {
  static defaultProps = {
    hgModel: null, // 父级持有的编辑配置；null 表示无需渲染。
    hgCompiled: [], // 最近一次编译预览或持久化字段；空表示尚未编译。
    hgOnChange: undefined, // 把更新后的绑定配置交给父级；未提供时不提交更改。
    hgProductType: "PHYSICAL", // 用于控制商家自定义规格开关，默认实物。
  };

  state = {
    hgResults: [], // 当前属性检索页，空表示无候选。
    hgSearch: "", // 属性名称或编码前缀。
    hgCursor: "", // 下一页起点，空为无后续。
    hgLoading: false, // 检索或选项明细请求处理中。
    hgError: "", // 字典加载失败提示。
    hgOptions: {}, // 按稳定属性 ID 保存主动查询的可用选项提示。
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
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgPage = await HGCommerceVM.attributePage(
        hgCursor,
        this.state.hgSearch.trim(),
        true
      );
      if (hgID === this.hgSeq)
        this.setState({ hgResults: hgPage.list, hgCursor: hgPage.nextCursor });
    } catch (hgError) {
      if (hgID === this.hgSeq)
        this.setState({ hgError: hgError.message || "不能读取公共属性库" });
    } finally {
      if (hgID === this.hgSeq) this.setState({ hgLoading: false });
    }
  };

  hgBind = (hgItem) => {
    const { hgModel, hgOnChange } = this.props; // 父级仍是草稿的唯一状态所有者。
    if (
      hgModel.hgBindings.length >= 40 ||
      hgModel.hgBindings.some(
        (hgRow) => hgRow.attributeId === hgItem.attributeId
      )
    )
      return;
    hgOnChange?.({
      ...hgModel,
      hgBindings: [
        ...hgModel.hgBindings,
        {
          attributeId: hgItem.attributeId,
          name: hgItem.name,
          kind: "basic",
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

  hgShowOptions = async (hgID) => {
    const hgSeq = ++this.hgSeq; // 请求与当前组件身份绑定。
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgItem = await HGCommerceVM.attributeDetail(hgID);
      if (hgSeq === this.hgSeq)
        this.setState((s) => ({
          hgOptions: {
            ...s.hgOptions,
            [hgID]: (hgItem.options || []).filter(
              (hgOption) => hgOption.enabled
            ),
          },
        }));
    } catch (hgError) {
      if (hgSeq === this.hgSeq)
        this.setState({ hgError: hgError.message || "不能读取标准属性值" });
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
        <div className={styles.row}>
          {hgResults.map((hgItem) => (
            <button
              type="button"
              className={styles.chip}
              key={hgItem.attributeId}
              disabled={this.props.hgModel.hgBindings.some(
                (hgRow) => hgRow.attributeId === hgItem.attributeId
              )}
              onClick={() => this.hgBind(hgItem)}
            >
              {hgItem.name} · {hgItem.code}
            </button>
          ))}
        </div>
      </section>
    );
  }

  /** 显示当前角色的编码、用例与 SKU 影响，不改变已绑定的业务角色。 */
  renderKindField(hgAttributeID, hgKindCode, hgOnChange) {
    const hgKind = hgTemplateKinds.find(({ code }) => code === hgKindCode); // 未识别的历史编码不显示错误的角色说明。
    const hgIDSuffix = encodeURIComponent(hgAttributeID); // 同一模板内属性 ID 唯一，作为当前行控件的稳定后缀。
    const hgFieldID = `hg-template-kind-field-${hgIDSuffix}`; // 角色选择器 ID。
    const hgHintID = `hg-template-kind-hint-${hgIDSuffix}`; // 对应选择器的可访问说明 ID。
    return (
      <div className={styles.field}>
        <label htmlFor={hgFieldID}>属性角色</label>
        <select
          id={hgFieldID}
          value={hgKindCode}
          onChange={hgOnChange}
          aria-describedby={hgKind ? hgHintID : undefined}
        >
          {hgTemplateKinds.map(({ code, label }) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
        {hgKind && (
          <small id={hgHintID} aria-live="polite">
            编码：<code>{hgKind.code}</code> · 示例：{hgKind.examples} · 生成
            SKU：{hgKind.generatesSku ? "是" : "否"}
          </small>
        )}
      </div>
    );
  }

  renderBinding(hgRow) {
    const { hgModel, hgCompiled, hgOnChange } = this.props; // 当前输入与编译名称提示。
    const hgID = hgRow.attributeId; // 字典稳定主键，不从展示名称推断。
    const hgLabel =
      hgRow.name ||
      hgCompiled.find((hgItem) => hgItem.attributeId === hgID)?.name ||
      hgID; // 字典或编译结果未提供名称时，以稳定 ID 标识此绑定。
    const hgChange = (hgKey) => (e) =>
      this.hgUpdate(hgID, {
        [hgKey]:
          e.target.type === "checkbox" ? e.target.checked : e.target.value,
      }); // 文本/角色字段传入原始值；复选框使用布尔值。
    const hgOptions = this.state.hgOptions[hgID]; // 缺省未在字典展开。
    return (
      <section key={hgID} className={`${styles.box} ${styles.stack}`}>
        <div className={`${styles.row} ${styles.split}`}>
          <h3>
            {hgLabel} <small>{hgID}</small>
          </h3>
          <button
            type="button"
            className={styles.danger}
            onClick={() =>
              hgOnChange?.({
                ...hgModel,
                hgBindings: hgModel.hgBindings.filter(
                  (hgItem) => hgItem.attributeId !== hgID
                ),
              })
            }
          >
            移除本层绑定
          </button>
        </div>
        <div className={styles.grid}>
          {this.renderKindField(hgID, hgRow.kind, hgChange("kind"))}
          <label className={styles.field}>
            输入控件
            <select
              value={hgRow.inputType || ""}
              onChange={hgChange("inputType")}
            >
              {hgTemplateInputs.map(([hgValue, hgText]) => (
                <option key={hgValue} value={hgValue}>
                  {hgText}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            允许值
            <select
              value={hgRow.optionPolicy}
              onChange={hgChange("optionPolicy")}
            >
              <option value="all">全部启用标准值</option>
              <option value="whitelist">仅白名单</option>
              <option value="none">无标准值</option>
            </select>
          </label>
          <label className={styles.field}>
            显示单位
            <input
              maxLength={16}
              value={hgRow.unit ?? ""}
              onChange={hgChange("unit")}
              placeholder="留空沿用字典"
            />
          </label>
          {[
            ["minValues", "最少选项"],
            ["maxValues", "最多选项"],
            ["maxLength", "最多字符"],
            ["min", "数值下限"],
            ["max", "数值上限"],
            ["sortOrder", "排序"],
          ].map(([hgKey, hgText]) => (
            <label key={hgKey} className={styles.field}>
              {hgText}
              <input
                type="number"
                step={hgKey === "min" || hgKey === "max" ? "any" : "1"}
                value={hgRow[hgKey] ?? ""}
                onChange={hgChange(hgKey)}
              />
            </label>
          ))}
        </div>
        <div className={styles.row}>
          {[
            ["required", "必填"],
            ["allowCustom", "允许自定义值"],
            ["filterable", "可筛选"],
            ["searchable", "可参与搜索投影"],
            ["imageEnabled", "支持规格图片"],
            ["hiddenInDetail", "不公开实际值"],
            ["forced", "强制合规（必须同时必填）"],
            ["hgOverrideDefaults", "覆盖字典默认"],
          ].map(([hgKey, hgText]) => (
            <label key={hgKey} className={styles.checkbox}>
              <input
                type="checkbox"
                checked={Boolean(hgRow[hgKey])}
                onChange={hgChange(hgKey)}
              />{" "}
              {hgText}
            </label>
          ))}
        </div>
        <div className={styles.grid}>
          {hgRow.optionPolicy === "whitelist" && (
            <label className={styles.field}>
              标准值白名单（每行一个 ID）
              <textarea
                value={hgRow.hgOptionsText}
                onChange={hgChange("hgOptionsText")}
              />
            </label>
          )}
          {hgRow.hgOverrideDefaults && (
            <label className={styles.field}>
              覆盖默认值（每行一个，留空不预填）
              <textarea
                value={hgRow.hgDefaultsText}
                onChange={hgChange("hgDefaultsText")}
              />
            </label>
          )}
          <label className={styles.field}>
            条件规则（JSON，可空）
            <textarea
              rows={4}
              value={hgRow.hgConditionsText}
              onChange={hgChange("hgConditionsText")}
              placeholder={
                '{"visibleWhen":{"attributeId":"network","operator":"contains","value":"5g"}}'
              }
            />
            <small>
              支持等于、集合、数值比较和 AND/OR；用稳定属性 ID 引用已绑定字段。
            </small>
          </label>
        </div>
        <div className={styles.row}>
          <button
            type="button"
            className={styles.secondary}
            disabled={this.state.hgLoading}
            onClick={() => this.hgShowOptions(hgID)}
          >
            查看启用标准值
          </button>
          {hgOptions && (
            <span className={styles.muted}>
              {hgOptions
                .map(({ id, label }) => `${id}（${label}）`)
                .join("、") || "无标准值"}
            </span>
          )}
        </div>
      </section>
    );
  }

  render() {
    const { hgModel, hgOnChange, hgProductType } = this.props; // 本层策略与父级写回。
    if (!hgModel) return null;
    return (
      <div className={styles.stack}>
        {this.renderPicker()}
        <div className={styles.grid}>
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
        {hgModel.hgBindings.map((hgRow) => this.renderBinding(hgRow))}
      </div>
    );
  }
}

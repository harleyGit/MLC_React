import React from "react";
import HGCommerceVM from "./hg_commerce_vm.js";
import HGCommerceTemplateBindings, { hgReadTemplateRules, hgTemplateBindingPayload } from "./hg_commerce_template_bindings.jsx";
import styles from "./hg_commerce_studio.module.css";

const hgKinds = [["basic", "基础属性"], ["sale", "销售规格"], ["fulfillment", "履约参数"]]; // 服务端支持的属性用途。
const hgInputs = [
  ["text", "单行文本"], ["textarea", "多行文本"], ["number", "数字"],
  ["boolean", "是否"], ["select", "单选"], ["multi_select", "多选"], ["color_select", "颜色"],
]; // 模板字段按定义渲染，销售规格只使用多选类输入。
const hgEmptyRow = { attributeId: "", name: "", kind: "basic", inputType: "text", optionsText: "", defaultText: "" }; // 尚未填写的属性不自动命名。

/** 平台修改模板时生成新版本，已发布的草稿与历史订单都不被覆盖。 */
export default class HGCommerceTemplateEditor extends React.Component {
  static defaultProps = {
    hgCategory: null, // 当前操作的类目 {categoryId, name}；null 不渲染编辑器。
    hgOnClose: undefined, // 关闭编辑器的父级回调；未传时不提供关闭按钮。
  };

  state = {
    hgType: "PHYSICAL", // 默认为实物商品，可切换到会员卡模板。
    hgTemplate: null, // 最近一次读取或写入的权威模板；null 表示不可保存。
    hgRows: [], // 属性表单行，保留局部行身份便于修改属性 ID。
    hgBusy: false, // 读取或写入时禁止切换并发编辑。
    hgDirty: false, // 尚有未保存的属性修改时禁止发布旧版本。
    hgError: "", // 读写失败文案；空表示无错误。
    hgNotice: "", // 操作成功反馈；空表示没有提示。
    hgRules: null, // 非空时编辑公共绑定；null 继续兼容原内联模板。
    hgPreview: null, // 最近一次只读编译结果，规则修改时失效。
    hgHistory: null, // 运维历史游标页；未查看时为空。
    hgRevision: null, // 单个历史版本预览，不覆盖编辑草稿。
  };

  hgSequence = 0; // 类目/类型变化和卸载时使旧响应失效。
  hgRowSequence = 0; // 每次新增行使用独立的本地 React key。

  componentDidMount() { this.hgLoad(this.state.hgType); }
  componentDidUpdate(hgPrevious) {
    if (hgPrevious.hgCategory?.categoryId !== this.props.hgCategory?.categoryId) this.hgLoad(this.state.hgType);
  }
  componentWillUnmount() { this.hgSequence += 1; }

  /** API 选项数组与编辑区中的 ID=名称文本互转，运行时仍以结构化模板为准。 */
  hgSetTemplate = (hgTemplate, hgNotice = "") => this.setState({
    hgTemplate,
    hgNotice,
    hgDirty: false,
    hgRules: hgTemplate.rules || !hgTemplate.attributes.length ? hgReadTemplateRules(hgTemplate.rules) : null,
    hgPreview: null,
    hgRows: hgTemplate.attributes.map((hgAttribute) => ({
      ...hgAttribute,
      hgKey: ++this.hgRowSequence,
      optionsText: (hgAttribute.options || []).map(({ id, label }) => `${id}=${label}`).join("\n"),
      defaultText: (hgAttribute.defaultValues || []).join("\n"),
    })),
  });

  hgLoad = async (hgType) => {
    const hgCategoryID = this.props.hgCategory?.categoryId; // 仅从当前所选运营类目获取。
    if (!hgCategoryID) return;
    const hgSequence = ++this.hgSequence; // 防止不同类目模板互相覆盖。
    this.setState({ hgType, hgTemplate: null, hgRows: [], hgRules: null, hgHistory: null, hgRevision: null, hgPreview: null, hgBusy: true, hgDirty: false, hgError: "", hgNotice: "" });
    try {
      const hgTemplate = await HGCommerceVM.adminTemplate(hgCategoryID, hgType);
      if (hgSequence === this.hgSequence) this.hgSetTemplate(hgTemplate);
    } catch (hgException) {
      if (hgSequence === this.hgSequence) this.setState({ hgError: hgException.message });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgBusy: false });
    }
  };

  hgUpdate = (hgKey, hgField, hgValue) => this.setState((hgState) => ({
    hgDirty: true,
    hgRows: hgState.hgRows.map((hgRow) => hgRow.hgKey === hgKey
      ? { ...hgRow, [hgField]: hgValue, ...(hgField === "kind" && hgValue === "sale" ? { inputType: "multi_select" } : {}) }
      : hgRow),
  }));

  /** 编辑器从文本解析标准值，服务端仍负责去重、限制和版本锁。 */
  hgPayload = () => this.state.hgRows.map((hgRow) => {
    const hgMulti = ["multi_select", "color_select"].includes(hgRow.inputType); // 只在多选时启用自定义候选与数量上限。
    const hgEnum = hgMulti || hgRow.inputType === "select"; // 单选或多选才提交标准选项。
    const hgNumber = hgRow.inputType === "number"; // 最小值及最大值只用于数值属性。
    const hgLines = (hgText) => hgText.split("\n").map((hgLine) => hgLine.trim()).filter(Boolean);
    return {
      attributeId: hgRow.attributeId.trim(), name: hgRow.name.trim(), kind: hgRow.kind, inputType: hgRow.inputType,
      required: Boolean(hgRow.required), filterable: Boolean(hgRow.filterable),
      ...(hgRow.unit?.trim() ? { unit: hgRow.unit.trim() } : {}),
      ...(hgMulti ? { maxValues: Number(hgRow.maxValues || 1), allowCustom: Boolean(hgRow.allowCustom) } : {}),
      ...(!hgNumber && hgRow.maxLength ? { maxLength: Number(hgRow.maxLength) } : {}),
      ...(hgNumber && hgRow.min !== "" && hgRow.min != null ? { min: Number(hgRow.min) } : {}),
      ...(hgNumber && hgRow.max !== "" && hgRow.max != null ? { max: Number(hgRow.max) } : {}),
      ...(hgEnum ? { options: hgLines(hgRow.optionsText).map((hgLine) => {
        const hgSeparator = hgLine.indexOf("="); // 仅首个等号拆分，名称可包含等号。
        if (hgSeparator < 1) throw new Error(`「${hgRow.name}」的选项每行需要填写 ID=名称`);
        return { id: hgLine.slice(0, hgSeparator).trim(), label: hgLine.slice(hgSeparator + 1).trim() };
      }) } : {}),
      defaultValues: hgLines(hgRow.defaultText),
    };
  });

  hgWrite = async (hgPublish) => {
    if (this.state.hgBusy || !this.state.hgTemplate || (hgPublish && this.state.hgDirty)) return;
    const hgSequence = ++this.hgSequence; // 同一次请求才可更新当前组件。
    const { categoryId, productType, templateVersion } = this.state.hgTemplate; // 来自平台最新读模型，不使用未确认版本。
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const hgTemplate = hgPublish
        ? await HGCommerceVM.publishTemplate(categoryId, productType, templateVersion)
        : await HGCommerceVM.saveTemplate(this.hgWriteBody());
      if (hgSequence === this.hgSequence) this.hgSetTemplate(hgTemplate, hgPublish ? "模板已发布，新商品使用此版本。" : "模板草稿已保存，可核对后发布。");
    } catch (hgException) {
      if (hgSequence === this.hgSequence) this.setState({ hgError: hgException.message });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgBusy: false });
    }
  };

  /** 旧版本仍可读写原内联字段；采用公共绑定后请求只提交管理规则。 */
  hgWriteBody = () => {
    const { hgTemplate, hgRules } = this.state; // 当前管理版本及编译来源。
    return {
      categoryId: hgTemplate.categoryId, productType: hgTemplate.productType, expectedVersion: hgTemplate.templateVersion,
      ...(hgRules ? { rules: hgTemplateBindingPayload(hgRules) } : { attributes: this.hgPayload() }),
    };
  };

  hgConvert = () => {
    const hgBindings = this.hgPayload().map(({ options, defaultValues, ...rule }) => ({
      rule, optionPolicy: options?.length ? "whitelist" : "all", optionIds: options?.map(({ id }) => id),
      defaults: defaultValues,
    })); // 历史属性 ID 若未入公共库，校验明确拒绝，可改为选择已登记属性。
    this.setState({ hgRules: hgReadTemplateRules({ bindings: hgBindings }), hgDirty: true, hgError: "", hgPreview: null });
  };

  hgReadExtra = async (hgAction) => {
    if (this.state.hgBusy || !this.state.hgTemplate) return;
    const hgSeq = ++this.hgSequence; // 权威结果只应用到当前类型和类目。
    this.setState({ hgBusy: true, hgError: "" });
    try {
      const { categoryId, productType } = this.state.hgTemplate; // 当前运维复合主键。
      const hgPatch = await hgAction(categoryId, productType);
      if (hgSeq === this.hgSequence) this.setState(hgPatch);
    } catch (hgError) {
      if (hgSeq === this.hgSequence) this.setState({ hgError: hgError.message });
    } finally {
      if (hgSeq === this.hgSequence) this.setState({ hgBusy: false });
    }
  };

  renderHistory() {
    const { hgHistory, hgRevision, hgBusy } = this.state; // 版本预览不改当前编辑内容。
    return <section className={`${styles.box} ${styles.stack}`}>
      <div className={styles.row}><strong>版本历史</strong><button type="button" className={styles.secondary} disabled={hgBusy}
        onClick={() => this.hgReadExtra(async (hgID, hgType) => ({ hgHistory: await HGCommerceVM.templateHistory(hgID, hgType), hgRevision: null }))}>读取历史</button></div>
      {hgHistory && <div className={styles.row}>{hgHistory.list.map((hgItem) => <button type="button" className={styles.chip} key={hgItem.templateVersion}
        disabled={hgBusy} onClick={() => this.hgReadExtra(async (hgID, hgType) => ({ hgRevision: await HGCommerceVM.adminTemplate(hgID, hgType, hgItem.templateVersion) }))}>
        V{hgItem.templateVersion} · {hgItem.published ? "已发布" : "草稿"}</button>)}
        {hgHistory.nextBefore > 0 && <button className={styles.secondary} type="button" disabled={hgBusy}
          onClick={() => this.hgReadExtra(async (hgID, hgType) => ({ hgHistory: await HGCommerceVM.templateHistory(hgID, hgType, hgHistory.nextBefore), hgRevision: null }))}>更早版本</button>}</div>}
      {hgRevision && <p role="status" className={styles.muted}>V{hgRevision.templateVersion}：{hgRevision.attributes.map((hgAttr) => hgAttr.name).join("、") || "无额外属性"}</p>}
    </section>;
  }

  renderFields() {
    const { hgRules, hgTemplate, hgRows, hgType, hgPreview } = this.state; // 当前编辑来源与预览字段。
    if (!hgRules) return <>
      {hgRows.map((hgRow, hgIndex) => this.renderAttribute(hgRow, hgIndex))}
      <div className={styles.row}>
        <button type="button" className={styles.secondary} disabled={hgRows.length >= 40} onClick={() => this.setState((hgState) => ({ hgDirty: true, hgRows: [...hgState.hgRows, { ...hgEmptyRow, hgKey: ++this.hgRowSequence }] }))}>添加旧版内联属性</button>
        <button type="button" className={styles.secondary} onClick={() => {
          try { this.hgConvert(); } catch (hgError) { this.setState({ hgError: hgError.message }); }
        }}>改用公共属性库</button>
      </div>
    </>;
    return <>
      <HGCommerceTemplateBindings hgModel={hgRules} hgCompiled={hgPreview || hgTemplate.attributes} hgProductType={hgType}
        hgOnChange={(hgRules) => this.setState({ hgRules, hgDirty: true, hgPreview: null })} />
      <button type="button" className={styles.secondary}
        onClick={() => this.hgReadExtra(async () => ({ hgPreview: (await HGCommerceVM.validateTemplate(this.hgWriteBody())).attributes }))}>校验并预览继承结果</button>
      {hgPreview && <p className={styles.muted} role="status">编译结果：{hgPreview.map((hgAttr) => `${hgAttr.name}（${hgAttr.attributeId}）`).join("、") || "无额外属性"}</p>}
    </>;
  }

  renderAttribute(hgRow, hgIndex) {
    const hgChange = (hgField) => (hgEvent) => this.hgUpdate(hgRow.hgKey, hgField, hgEvent.target.type === "checkbox" ? hgEvent.target.checked : hgEvent.target.value);
    const hgMulti = ["multi_select", "color_select"].includes(hgRow.inputType); // 多选专用规则。
    const hgEnum = hgMulti || hgRow.inputType === "select"; // 枚举专用选项。
    return (
      <section className={`${styles.box} ${styles.stack}`} key={hgRow.hgKey} aria-label={`属性 ${hgIndex + 1}`}>
        <div className={`${styles.row} ${styles.split}`}>
          <strong>属性 {hgIndex + 1}</strong>
          <button type="button" className={styles.danger} onClick={() => this.setState((hgState) => ({ hgDirty: true, hgRows: hgState.hgRows.filter((hgItem) => hgItem.hgKey !== hgRow.hgKey) }))}>移除</button>
        </div>
        <div className={styles.grid}>
          <label className={styles.field}>稳定属性 ID<input required maxLength={32} pattern="[A-Za-z0-9_-]+" value={hgRow.attributeId} onChange={hgChange("attributeId")} /></label>
          <label className={styles.field}>显示名称<input required maxLength={32} value={hgRow.name} onChange={hgChange("name")} /></label>
          <label className={styles.field}>属性用途<select value={hgRow.kind} onChange={hgChange("kind")}>{hgKinds.map(([hgValue, hgText]) => <option key={hgValue} value={hgValue}>{hgText}</option>)}</select></label>
          <label className={styles.field}>控件类型<select value={hgRow.inputType} onChange={hgChange("inputType")}>{hgInputs.filter(([hgValue]) => hgRow.kind !== "sale" || ["multi_select", "color_select"].includes(hgValue)).map(([hgValue, hgText]) => <option key={hgValue} value={hgValue}>{hgText}</option>)}</select></label>
          <label className={styles.field}>显示单位<input maxLength={16} value={hgRow.unit ?? ""} onChange={hgChange("unit")} /></label>
          {hgMulti && <label className={styles.field}>最多可选<input type="number" min="1" max="20" value={hgRow.maxValues ?? 1} onChange={hgChange("maxValues")} /></label>}
          {hgRow.inputType === "number" ? <>
            <label className={styles.field}>最小值<input type="number" step="any" value={hgRow.min ?? ""} onChange={hgChange("min")} /></label>
            <label className={styles.field}>最大值<input type="number" step="any" value={hgRow.max ?? ""} onChange={hgChange("max")} /></label>
          </> : !hgEnum && hgRow.inputType !== "boolean" && <label className={styles.field}>最多字符<input type="number" min="1" max="512" value={hgRow.maxLength ?? 64} onChange={hgChange("maxLength")} /></label>}
        </div>
        <div className={styles.row}>
          <label className={styles.checkbox}><input type="checkbox" checked={Boolean(hgRow.required)} onChange={hgChange("required")} /> 必填</label>
          <label className={styles.checkbox}><input type="checkbox" checked={Boolean(hgRow.filterable)} onChange={hgChange("filterable")} /> 搜索属性</label>
          {hgMulti && <label className={styles.checkbox}><input type="checkbox" checked={Boolean(hgRow.allowCustom)} onChange={hgChange("allowCustom")} /> 允许商家自定义</label>}
        </div>
        <div className={styles.grid}>
          {hgEnum && <label className={styles.field}>标准选项（每行 ID=名称）<textarea rows={3} placeholder={"black=黑色\nwhite=白色"} value={hgRow.optionsText} onChange={hgChange("optionsText")} /></label>}
          <label className={styles.field}>默认值<textarea rows={3} value={hgRow.defaultText} onChange={hgChange("defaultText")} /><small>{hgEnum ? "每行一个选项 ID，例如 black" : hgRow.inputType === "boolean" ? "true 表示是，false 表示否" : "空白表示商家自行填写"}</small></label>
        </div>
      </section>
    );
  }

  render() {
    const { hgCategory, hgOnClose } = this.props; // 所选平台类目与关闭动作；缺失类目时无编辑区。
    const { hgType, hgTemplate, hgBusy, hgDirty, hgError, hgNotice } = this.state; // 草稿及加载状态由本编辑器管理。
    if (!hgCategory) return null;
    return (
      <section className={`${styles.studio} ${styles.surface}`} aria-label="类目属性模板">
        <div className={`${styles.row} ${styles.split}`}>
          <div><span className={styles.eyebrow}>发布字段配置</span><h2>{hgCategory.name} · 属性模板</h2></div>
          {hgOnClose && <button type="button" className={styles.secondary} disabled={hgBusy} onClick={hgOnClose}>关闭</button>}
        </div>
        <label className={styles.field}>商品类型<select value={hgType} disabled={hgBusy} onChange={(hgEvent) => this.hgLoad(hgEvent.target.value)}>
          <option value="PHYSICAL">实物商品</option><option value="MEMBERSHIP_CARD">会员卡</option>
        </select></label>
        {hgBusy && <p role="status" className={styles.muted}>正在处理模板…</p>}
        {hgError && <p role="alert" className={styles.error}>{hgError}</p>}
        {hgNotice && <p role="status" className={styles.notice}>{hgNotice}</p>}
        {hgTemplate && (
          <form className={styles.stack} onSubmit={(hgEvent) => { hgEvent.preventDefault(); void this.hgWrite(false); }}>
            <p className={styles.muted}>{hgTemplate.templateVersion ? `V${hgTemplate.templateVersion} · ${hgTemplate.published ? "已发布" : "未发布"}` : "尚未创建"}。修改属性保存为新版本，历史版本不会改变。</p>
            <fieldset className={`${styles.fieldset} ${styles.stack}`} disabled={hgBusy}>
              {this.renderFields()}
              <div className={styles.row}>
                <button type="submit" className={styles.primary}>保存新版本</button>
                <button type="button" className={styles.secondary} disabled={hgDirty || hgTemplate.published || !hgTemplate.templateVersion} onClick={() => this.hgWrite(true)}>发布此版本</button>
                <button type="button" className={styles.secondary} onClick={() => this.hgLoad(hgType)}>重新读取</button>
              </div>
            </fieldset>
          </form>
        )}
        {hgTemplate && this.renderHistory()}
        {!hgTemplate && hgError && <button type="button" className={styles.secondary} onClick={() => this.hgLoad(hgType)}>重试读取</button>}
      </section>
    );
  }
}

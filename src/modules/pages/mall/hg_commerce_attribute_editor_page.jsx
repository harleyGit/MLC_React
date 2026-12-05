import React from "react";
import HGCommerceVM from "./hg_commerce_vm.js";
import { hgAttributePayload, hgAttributeTypeLabels, hgIsAttributeEnum, hgNewAttribute, hgUnitDimensions } from "./hg_commerce_attribute_form.js";
import styles from "./hg_commerce_studio.module.css";

/** 运维新建与编辑共用表单；编辑按 URL 中的稳定属性 ID 重新读取权威数据。 */
export default class HGCommerceAttributeEditorPage extends React.Component {
  static defaultProps = {
    selectedKey: "mall_commerce_attribute_create", // 运维壳提供当前子页，默认新建。
    location: undefined, // 路由位置；编辑必须从 search 获取 attributeId。
    onBack: undefined, // 返回父列表，缺省不渲染导航按钮。
  };

  state = {
    hgDraft: null, // 服务端回填或新建默认值，null 表示尚不可提交。
    hgGroups: [], // 公共属性分组，未读到时不可选择。
    hgLoading: true, // 首次拉取详情和分组。
    hgSaving: false, // 防止重复提交或同时编辑。
    hgMessage: "", // 保存成功提示，可继续编辑。
    hgError: "", // 失败文案，保留已填写的内容。
  };
  hgSequence = 0; // 切换路由或卸载使在途结果过期。
  hgOptionKey = 0; // 本次挂载的选项行 key，不发送到服务端。
  hgFlight = false; // 同步防重，不能假设 setState 立即生效。

  componentDidMount() { void this.hgLoad(); }
  componentDidUpdate(hgPrevious) {
    if (hgPrevious.location?.search !== this.props.location?.search) void this.hgLoad();
  }
  componentWillUnmount() { this.hgSequence += 1; }

  hgEditing = () => this.props.selectedKey === "mall_commerce_attribute_edit";
  hgRestore = (hgItem) => ({
    ...hgNewAttribute(), ...hgItem,
    options: (hgItem.options || []).map((hgOption) => ({ ...hgOption, hgKey: ++this.hgOptionKey, hgPersisted: true })),
  });

  hgLoad = async () => {
    const hgSeq = ++this.hgSequence; // 只回填当前路由的字段。
    this.setState({ hgDraft: null, hgLoading: true, hgSaving: false, hgError: "", hgMessage: "" });
    try {
      const hgID = new URLSearchParams(this.props.location?.search).get("attributeId"); // 编辑目标来自 URL，不靠列表缓存。
      if (this.hgEditing() && !hgID) throw new Error("缺少要编辑的属性 ID");
      const [hgGroups, hgItem] = await Promise.all([
        HGCommerceVM.attributeGroups(), this.hgEditing() ? HGCommerceVM.attributeDetail(hgID) : null,
      ]);
      if (hgSeq === this.hgSequence) this.setState({ hgGroups, hgDraft: hgItem ? this.hgRestore(hgItem) : hgNewAttribute() });
    } catch (hgError) {
      if (hgSeq === this.hgSequence) this.setState({ hgError: hgError.message || "加载属性表单失败" });
    } finally {
      if (hgSeq === this.hgSequence) this.setState({ hgLoading: false });
    }
  };

  hgPatch = (hgPatch) => this.setState(({ hgDraft }) => ({ hgDraft: { ...hgDraft, ...hgPatch }, hgMessage: "" }));

  hgSetOption = (hgKey, hgPatch) => this.setState(({ hgDraft }) => {
    const hgOptions = hgDraft.options.map((hgRow) => hgRow.hgKey === hgKey ? { ...hgRow, ...hgPatch } : hgRow); // 仅更新当前行。
    return { hgDraft: { ...hgDraft, options: hgOptions, defaultValues: hgDraft.defaultValues.filter((hgID) => hgOptions.some((hgRow) => hgRow.id === hgID && hgRow.enabled)) } };
  });

  hgAddOption = () => {
    const hgKey = ++this.hgOptionKey; // 允许同时编辑多条尚无 ID 的选项。
    this.setState(({ hgDraft }) => ({ hgDraft: { ...hgDraft, options: [...hgDraft.options, { id: "", label: "", hex: "", enabled: true, hgKey }] } }));
  };

  hgSetDefaults = (hgID, hgChecked) => this.setState(({ hgDraft }) => ({
    hgDraft: { ...hgDraft, defaultValues: hgChecked ? [...hgDraft.defaultValues, hgID] : hgDraft.defaultValues.filter((hgValue) => hgValue !== hgID) },
  }));

  /** 物理创建只发生一次；没有响应时再次提交相同编码，由服务端核对正文。 */
  hgSubmit = async (hgEvent) => {
    hgEvent.preventDefault();
    if (this.hgFlight || !this.state.hgDraft) return;
    this.hgFlight = true;
    const hgSeq = this.hgSequence; // 保存只回填当前编辑页。
    this.setState({ hgSaving: true, hgError: "", hgMessage: "" });
    try {
      const hgDraft = this.state.hgDraft; // 有 ID 即进入版本化编辑，即使仍留在新建路由。
      const hgResult = await HGCommerceVM.saveAttribute(hgAttributePayload(hgDraft), Boolean(hgDraft.attributeId));
      if (hgSeq === this.hgSequence) {
        if (!hgDraft.attributeId && this.props.onBack) this.props.onBack();
        else this.setState({ hgDraft: this.hgRestore(hgResult), hgMessage: "商品属性已保存。" });
      }
    } catch (hgError) {
      if (hgSeq === this.hgSequence) this.setState({ hgError: hgError.message || "保存商品属性失败" });
    } finally {
      this.hgFlight = false;
      if (hgSeq === this.hgSequence) this.setState({ hgSaving: false });
    }
  };

  renderDefinition(hgDraft) {
    const hgFixed = Boolean(hgDraft.attributeId); // ID、编码、类型和量纲创建后不可改作其它语义。
    const hgDimensions = hgUnitDimensions[hgDraft.unitDimension]; // 缺省非计量，无单位选项。
    return <section className={`${styles.box} ${styles.stack}`}>
      <h2>属性定义</h2>
      <div className={styles.grid}>
        <label className={styles.field}>名称<input required maxLength={32} value={hgDraft.name} onChange={(e) => this.hgPatch({ name: e.target.value })} /></label>
        <label className={styles.field}>编码<input required pattern="[a-z][a-z0-9_]{0,31}" maxLength={32} readOnly={hgFixed} value={hgDraft.code}
          onChange={(e) => this.hgPatch({ code: e.target.value })} /><small>小写字母开头，可含数字和下划线。</small></label>
        <label className={styles.field}>分组<select required value={hgDraft.groupCode} onChange={(e) => this.hgPatch({ groupCode: e.target.value })}>
          {this.state.hgGroups.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}</select></label>
        <label className={styles.field}>类型<select value={hgDraft.dataType} disabled={hgFixed} onChange={(e) => this.hgPatch({
          dataType: e.target.value, unitDimension: e.target.value === "measurement" ? "length" : "",
          defaultUnit: e.target.value === "measurement" ? "mm" : "", options: [], defaultValues: [],
        })}>{Object.entries(hgAttributeTypeLabels).map(([hgID, hgLabel]) => <option key={hgID} value={hgID}>{hgLabel}</option>)}</select></label>
        {hgDimensions && <>
          <label className={styles.field}>量纲<select disabled={hgFixed} value={hgDraft.unitDimension} onChange={(e) => this.hgPatch({
            unitDimension: e.target.value, defaultUnit: hgUnitDimensions[e.target.value].units[0], defaultValues: [],
          })}>{Object.entries(hgUnitDimensions).map(([hgID, hgInfo]) => <option key={hgID} value={hgID}>{hgInfo.label}</option>)}</select></label>
          <label className={styles.field}>默认单位<select value={hgDraft.defaultUnit} onChange={(e) => this.hgPatch({ defaultUnit: e.target.value })}>
            {hgDimensions.units.map((hgUnit) => <option key={hgUnit}>{hgUnit}</option>)}</select></label>
        </>}
        <label className={styles.checkbox}><input type="checkbox" checked={hgDraft.enabled} onChange={(e) => this.hgPatch({ enabled: e.target.checked })} /> 启用</label>
      </div>
      <label className={styles.field}>说明<textarea rows={2} maxLength={512} value={hgDraft.description} onChange={(e) => this.hgPatch({ description: e.target.value })} /></label>
    </section>;
  }

  renderOptions(hgDraft) {
    const hgOptions = hgDraft.options; // 只枚举/标准引用显示标准选项维护。
    return <section className={`${styles.box} ${styles.stack}`}>
      <div className={`${styles.row} ${styles.split}`}><h2>标准属性值</h2>
        <button type="button" className={styles.secondary} disabled={hgOptions.length >= 50} onClick={this.hgAddOption}>添加标准值</button></div>
      <p className={styles.muted}>选中「默认」可预填新模板。停用会保留选项 ID，不修改已经发布的模板。</p>
      {hgOptions.map((hgRow, hgIndex) => <div className={styles.grid} key={hgRow.hgKey} aria-label={`标准值 ${hgIndex + 1}`}>
        <label className={styles.field}>选项 ID<input required maxLength={32} pattern={"[A-Za-z0-9_\\-]+"} readOnly={hgRow.hgPersisted} value={hgRow.id}
          onChange={(e) => this.hgSetOption(hgRow.hgKey, { id: e.target.value })} /></label>
        <label className={styles.field}>文案<input required maxLength={64} value={hgRow.label} onChange={(e) => this.hgSetOption(hgRow.hgKey, { label: e.target.value })} /></label>
        <label className={styles.field}>色号（可空）<input maxLength={7} pattern="#[0-9A-Fa-f]{6}" value={hgRow.hex}
          placeholder="#438BFA" onChange={(e) => this.hgSetOption(hgRow.hgKey, { hex: e.target.value })} /></label>
        <div className={styles.row}>
          <label className={styles.checkbox}><input type="checkbox" checked={hgRow.enabled} onChange={(e) => this.hgSetOption(hgRow.hgKey, { enabled: e.target.checked })} /> 启用</label>
          <label className={styles.checkbox}><input type="checkbox" disabled={!hgRow.enabled || !hgRow.id || (!hgDraft.defaultValues.includes(hgRow.id) && hgDraft.defaultValues.length >= 20)}
            checked={hgDraft.defaultValues.includes(hgRow.id)} onChange={(e) => this.hgSetDefaults(hgRow.id, e.target.checked)} /> 默认</label>
          {!hgRow.hgPersisted && <button type="button" className={styles.danger} onClick={() => this.hgPatch({
            options: hgOptions.filter((hgItem) => hgItem.hgKey !== hgRow.hgKey), defaultValues: hgDraft.defaultValues.filter((hgID) => hgID !== hgRow.id),
          })}>移除</button>}
        </div>
      </div>)}
    </section>;
  }

  renderDefaults(hgDraft) {
    if (hgIsAttributeEnum(hgDraft.dataType)) return this.renderOptions(hgDraft);
    if (hgDraft.dataType === "media") return <p className={styles.muted}>图片由商家选择本人本商品图片，不允许平台预设跨商品媒体。</p>;
    const hgValue = hgDraft.defaultValues[0] || ""; // 空表示没有默认值，不会替商家锁定字段。
    const hgChange = (e) => this.hgPatch({ defaultValues: e.target.value ? [e.target.value] : [] });
    return <label className={styles.field}>默认值（可修改）
      {hgDraft.dataType === "boolean" ? <select value={hgValue} onChange={hgChange}><option value="">不预填</option><option value="true">是</option><option value="false">否</option></select>
        : <input type={hgDraft.dataType === "date" ? "date" : "text"} maxLength={512} value={hgValue}
          placeholder={hgDraft.dataType === "measurement" ? `例如 2 ${hgDraft.defaultUnit}` : undefined} onChange={hgChange} />}
      <small>设置后用于新模板预填；管理员可改模板默认，商家可改实际填写内容。</small>
    </label>;
  }

  renderForm() {
    const { hgDraft, hgSaving } = this.state; // 最新输入与服务端写入状态。
    if (!hgDraft) return null;
    return <form className={`${styles.surface} ${styles.stack}`} onSubmit={this.hgSubmit}>
      <fieldset className={`${styles.fieldset} ${styles.stack}`} disabled={hgSaving}>
        {this.renderDefinition(hgDraft)}
        {this.renderDefaults(hgDraft)}
        <button type="submit" className={styles.primary}>{hgSaving ? "保存中…" : "保存属性"}</button>
      </fieldset>
    </form>;
  }

  render() {
    const { hgLoading, hgMessage, hgError, hgSaving } = this.state; // 页面级反馈。
    return <main className={styles.studio} aria-label="商品属性表单">
      <header className={styles.hero}>
        <div><span className={styles.eyebrow}>商品属性库</span><h1>{this.hgEditing() ? "编辑属性" : "新建属性"}</h1></div>
        {this.props.onBack && <button type="button" className={styles.secondary} onClick={this.props.onBack} disabled={hgSaving}>返回列表</button>}
      </header>
      {hgLoading && <p role="status" className={styles.muted}>正在读取属性资料…</p>}
      {hgError && <p role="alert" className={styles.error}>{hgError}</p>}
      {hgMessage && <p role="status" className={styles.notice}>{hgMessage}</p>}
      {this.renderForm()}
    </main>;
  }
}

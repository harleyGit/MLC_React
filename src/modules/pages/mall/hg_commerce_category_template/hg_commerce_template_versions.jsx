import React from "react";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceCategoryTemplateVM from "./hg_commerce_category_template_vm.js";
import { hgTemplateDiff, hgTemplateRoles } from "./hg_commerce_template_model.js";
import { hgTemplateErrorMessage } from "./hg_commerce_template_form.js";
import editor from "./hg_commerce_category_template.module.css";

const hgRoleNames = new Map(hgTemplateRoles); // 不用商品类目名称推断角色。
const hgDateFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
const hgDiffValue = (hgValue) => typeof hgValue === "boolean" ? (hgValue ? "是" : "否") : hgValue;

/** 只展示字段及选项差异。试填价格和库存不进入任何版本记录。 */
export function HGCommerceTemplateDiff({ hgBefore, hgAfter }) {
  const { added, changed, removed, skuChanged, policyChanges, requiredAdded } = hgTemplateDiff(hgBefore, hgAfter);
  const hgPolicyChanged = policyChanges.length > 0;
  return <div className={styles.stack}>
    <p>新增 {added.length} · 修改 {changed.length} · 移除 {removed.length}{hgPolicyChanged && " · SKU 规则变更"}</p>
    {(skuChanged || hgPolicyChanged || requiredAdded || !!removed.length) && <p className={editor.warning} role="note">
      {skuChanged || hgPolicyChanged ? "本次涉及 SKU 配置变更。" : ""}
      {requiredAdded ? "新增或收紧了必填要求。" : ""}{removed.length ? "部分属性将从新模板移除。" : ""}
      历史商品仍使用已固定的模板。切换到新版时需重新检查字段、规格和价格。
    </p>}
    {hgPolicyChanged && <ul className={editor.diffList} aria-label="SKU 规则变化">
      {policyChanges.map(({ label, before, after }) => <li key={label}>{label}：{hgDiffValue(before)} → {hgDiffValue(after)}</li>)}
    </ul>}
    {(added.length > 0 || changed.length > 0 || removed.length > 0) && <ul className={editor.diffList}>
      {added.map(({ attributeId, name, kind }) => <li key={attributeId}>新增 · {name}（{hgRoleNames.get(kind)}）</li>)}
      {changed.map(({ before, after, orderChanged }) => {
        const hgOldOptions = new Map((before.options || []).map(({ id, label }) => [id, label]));
        const hgNewOptions = new Map((after.options || []).map(({ id, label }) => [id, label]));
        const hgAdded = [...hgNewOptions].filter(([id]) => !hgOldOptions.has(id)).map(([, label]) => label);
        const hgRemoved = [...hgOldOptions].filter(([id]) => !hgNewOptions.has(id)).map(([, label]) => label);
        const hgDetails = [
          before.kind !== after.kind && `${hgRoleNames.get(before.kind)} → ${hgRoleNames.get(after.kind)}`,
          before.name !== after.name && `原名「${before.name}」`,
          hgAdded.length && `新增值 ${hgAdded.join("、")}`,
          hgRemoved.length && `移除值 ${hgRemoved.join("、")}`,
          before.required !== after.required && (after.required ? "设为必填" : "改为选填"),
          (before.minValues || 0) !== (after.minValues || 0) && `最少选值：${before.minValues || 0} → ${after.minValues || 0}`,
          (before.maxValues || 1) !== (after.maxValues || 1) && `最多选值：${before.maxValues || 1} → ${after.maxValues || 1}`,
          Boolean(before.filterable) !== Boolean(after.filterable) && (after.filterable ? "开启目录筛选" : "关闭目录筛选"),
          before.displayGroup !== after.displayGroup && `展示分组：${after.displayGroup || "无分组"}`,
          (orderChanged || before.sortOrder !== after.sortOrder) && "展示顺序变化",
        ].filter(Boolean);
        return <li key={after.attributeId}>修改 · {after.name}（{hgDetails.join("；") || "字段或约束变化"}）</li>;
      })}
      {removed.map(({ attributeId, name }) => <li key={attributeId}>移除 · {name}</li>)}
    </ul>}
  </div>;
}

/** 分页查看精确版本。复制历史只改变编辑稿，不向发布接口发送历史版本号。 */
export class HGCommerceTemplateVersions extends React.Component {
  state = {
    hgPage: null, // 最后一次成功取得的历史版本摘要。
    hgSelected: null, // 单个历史快照，查看时不替换编辑中的草稿。
    hgBefore: [0], // 限定同类目和类型的游标栈。
    hgLoading: true, // 历史页或精确快照读取中。
    hgError: "",
  };
  hgRequest = null; // 页码和版本切换取消先前读取。

  componentDidMount() { void this.hgGetPage([0]); }
  componentWillUnmount() { this.hgRequest?.abort(); }

  hgRead = async (hgAction) => {
    this.hgRequest?.abort();
    const hgRequest = new AbortController();
    this.hgRequest = hgRequest;
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const { hgCategoryID, hgType } = this.props;
      const hgPatch = await hgAction(hgCategoryID, hgType, hgRequest.signal);
      if (!hgRequest.signal.aborted) this.setState(hgPatch);
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgError: hgTemplateErrorMessage(hgError, "模板历史读取失败。") });
    } finally {
      if (!hgRequest.signal.aborted) this.setState({ hgLoading: false });
    }
  };

  hgGetPage = (hgBefore) => this.hgRead(async (hgID, hgType, hgSignal) => ({
    hgBefore, hgPage: await HGCommerceCategoryTemplateVM.hgHistory(hgID, hgType, hgBefore.at(-1), hgSignal), hgSelected: null,
  }));

  hgInspect = (hgVersion) => this.hgRead(async (hgID, hgType, hgSignal) => ({
    hgSelected: await HGCommerceCategoryTemplateVM.hgVersion(hgID, hgType, hgVersion, hgSignal),
  }));

  render() {
    const { hgPage, hgSelected, hgBefore, hgLoading, hgError } = this.state;
    const { hgPublished, hgCanRestore, hgOnRestore } = this.props;
    return <div className={styles.stack}>
      {hgLoading && <p role="status">正在读取版本记录…</p>}
      {hgError && <p className={styles.error} role="alert">{hgError} <button type="button" className={styles.chip} onClick={() => this.hgGetPage(hgBefore)}>重试</button></p>}
      <ul className={editor.versionList}>
        {hgPage?.list?.map(({ templateVersion, published, createdAt, publishedAt }) => <li key={templateVersion} className={`${styles.row} ${styles.split}`}>
          <span>V{templateVersion} · {published ? "已发布" : "草稿"} · {hgDateFormat.format(new Date(publishedAt || createdAt))}</span>
          <button type="button" className={styles.secondary} disabled={hgLoading} aria-pressed={hgSelected?.templateVersion === templateVersion}
            onClick={() => this.hgInspect(templateVersion)}>查看 V{templateVersion}</button>
        </li>)}
      </ul>
      {hgPage && !hgPage.list.length && <p className={styles.muted}>还没有保存的历史模板。</p>}
      {hgPage && <div className={styles.row}>
        <button type="button" className={styles.secondary} disabled={hgLoading || hgBefore.length < 2}
          onClick={() => this.hgGetPage(hgBefore.slice(0, -1))}>较新版本</button>
        <button type="button" className={styles.secondary} disabled={hgLoading || !hgPage.nextBefore}
          onClick={() => this.hgGetPage([...hgBefore, hgPage.nextBefore])}>更早版本</button>
      </div>}
      {hgSelected && <div className={`${styles.box} ${styles.stack}`}>
        <h3>版本 V{hgSelected.templateVersion} 对比当前线上</h3>
        <HGCommerceTemplateDiff hgBefore={hgPublished} hgAfter={hgSelected} />
        <button type="button" className={styles.secondary} disabled={!hgCanRestore || hgLoading} onClick={() => hgOnRestore(hgSelected)}>复制为新草稿</button>
      </div>}
    </div>;
  }
}

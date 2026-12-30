import React from "react";
import { hgAttributeTypeLabels } from "../hg_commerce_attribute_editor/hg_commerce_attribute_form.js";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceCategoryTemplateVM from "./hg_commerce_category_template_vm.js";
import { hgTemplateCanUseSKU } from "./hg_commerce_template_model.js";
import editor from "./hg_commerce_category_template.module.css";

/** 从权威字典分页选取属性；多选只在确认时提交到草稿。 */
export default class HGCommerceTemplatePicker extends React.Component {
  state = {
    hgSearch: "", // 搜索名称或编码前缀。
    hgPage: null, // 最后一次成功读取的有界页。
    hgCursors: [""], // 当前查询的页起点；空串为首页。
    hgPicked: new Map(), // 当前待确认属性，跨查询和分页，最多为模板剩余名额。
    hgLoading: true, // 读取字典期间保持当前勾选。
    hgError: "", // 请求失败时留在当前页。
  };
  hgDialog = React.createRef(); // 原生模态处理焦点、键盘和 Escape。
  hgController = null; // 搜索或关窗时取消上一页请求。
  hgTimer = null; // 防抖只用于输入前缀。

  componentDidMount() {
    this.hgDialog.current.showModal();
    void this.hgFind([""]);
  }

  componentWillUnmount() {
    this.hgController?.abort();
    clearTimeout(this.hgTimer);
  }

  hgFind = async (hgCursors) => {
    clearTimeout(this.hgTimer);
    this.hgController?.abort();
    const hgRequest = new AbortController();
    this.hgController = hgRequest;
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgPage = await HGCommerceCategoryTemplateVM.hgAttributes(hgCursors.at(-1), this.state.hgSearch.trim(), hgRequest.signal);
      if (!hgRequest.signal.aborted) this.setState({ hgPage, hgCursors });
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgError: hgError.message || "无法读取公共属性库。" });
    } finally {
      if (!hgRequest.signal.aborted) this.setState({ hgLoading: false });
    }
  };

  hgSearch = (hgSearch) => {
    this.hgController?.abort();
    clearTimeout(this.hgTimer);
    this.setState({ hgSearch, hgLoading: true, hgError: "", hgPage: null, hgCursors: [""] });
    this.hgTimer = setTimeout(() => { void this.hgFind([""]); }, 250);
  };

  hgToggle = (hgItem, hgChecked) => this.setState(({ hgPicked }) => {
    const hgNext = new Map(hgPicked); // 不修改 React 当前勾选快照。
    if (hgChecked && hgNext.size < this.props.hgRemaining) hgNext.set(hgItem.attributeId, hgItem);
    else if (!hgChecked) hgNext.delete(hgItem.attributeId);
    return { hgPicked: hgNext };
  });

  render() {
    const { hgRemaining, hgBound, hgForced, hgRole, hgOnAdd, hgOnClose } = this.props;
    const { hgSearch, hgPicked, hgPage, hgCursors, hgLoading, hgError } = this.state;
    return <dialog ref={this.hgDialog} className={`${editor.dialog} ${editor.drawer}`} aria-labelledby="hg-template-picker-title"
      onCancel={(hgEvent) => { hgEvent.preventDefault(); hgOnClose(); }}>
      <header className={`${styles.row} ${styles.split}`}>
        <h2 id="hg-template-picker-title">引用公共属性</h2>
        <button type="button" className={styles.secondary} onClick={hgOnClose}>关闭</button>
      </header>
      <label className={styles.field}>搜索属性名称或编码
        <input type="search" autoFocus maxLength={32} value={hgSearch} onChange={(e) => this.hgSearch(e.target.value)} />
      </label>
      {hgLoading && <p role="status">正在读取属性库…</p>}
      {hgError && <p role="alert" className={styles.error}>{hgError} <button type="button" className={styles.chip} onClick={() => this.hgFind(hgCursors)}>重试</button></p>}
      {hgPage?.list?.length ? <ul className={editor.pickList}>
        {hgPage.list.map((hgItem) => {
          const hgID = hgItem.attributeId;
          const hgReason = hgBound.has(hgID) ? "已引用" : hgForced.has(hgID) ? "上级强制合规，不可覆盖"
            : hgRole === "sale" && !hgTemplateCanUseSKU(hgItem) ? "不支持销售规格" : "";
          const hgChecked = hgPicked.has(hgID);
          return <li key={hgID}>
            <label className={styles.checkbox}>
              <input type="checkbox" checked={hgChecked} disabled={hgLoading || !!hgReason || (!hgChecked && hgPicked.size >= hgRemaining)}
                onChange={(e) => this.hgToggle(hgItem, e.target.checked)} />
              <span><strong>{hgItem.name}</strong> · <code>{hgItem.code}</code>
                <small>{hgAttributeTypeLabels[hgItem.dataType] || hgItem.dataType}{hgReason ? ` · ${hgReason}` : ""}</small>
              </span>
            </label>
          </li>;
        })}
      </ul> : !hgLoading && !hgError && <p>没有匹配的启用属性。</p>}
      <div className={`${styles.row} ${styles.split}`}>
        <button type="button" className={styles.secondary} disabled={hgLoading || hgCursors.length < 2}
          onClick={() => this.hgFind(hgCursors.slice(0, -1))}>上一页</button>
        <span>第 {hgCursors.length} 页</span>
        <button type="button" className={styles.secondary} disabled={hgLoading || !hgPage?.nextCursor}
          onClick={() => this.hgFind([...hgCursors, hgPage.nextCursor])}>下一页</button>
      </div>
      <footer className={editor.dialogFooter}>
        <span>已选 {hgPicked.size} / {hgRemaining}</span>
        <button type="button" className={styles.primary} disabled={!hgPicked.size} onClick={() => hgOnAdd([...hgPicked.values()])}>添加选中属性</button>
      </footer>
    </dialog>;
  }
}

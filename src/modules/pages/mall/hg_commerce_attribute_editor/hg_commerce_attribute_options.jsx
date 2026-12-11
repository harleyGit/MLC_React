import React from "react";
import styles from "../hg_commerce_studio.module.css";

/** 枚举项编辑仅操作父页的字典草稿，已持久化选项只允许改名、排序或停用。 */
export default class HGCommerceAttributeOptions extends React.Component {
  renderOption(hgRow, hgIndex) {
    const { hgOptions, hgDefaults, hgOnEdit, hgOnDefault, hgOnMove, hgOnRemove } = this.props;
    const hgSelected = hgDefaults.includes(hgRow.id); // 默认只引用当前仍启用的稳定值。
    return (
      <fieldset className={`${styles.box} ${styles.stack}`} key={hgRow.hgKey}>
        <legend>选项 {hgIndex + 1}</legend>
        <div className={styles.grid}>
          <label className={styles.field}>稳定选项 ID
            <input required maxLength={32} pattern={"[A-Za-z0-9_\\-]+"} readOnly={hgRow.hgPersisted} value={hgRow.id}
              onChange={(e) => hgOnEdit(hgRow.hgKey, { id: e.target.value })} />
          </label>
          <label className={styles.field}>显示文案
            <input required maxLength={64} value={hgRow.label} onChange={(e) => hgOnEdit(hgRow.hgKey, { label: e.target.value })} />
          </label>
          <label className={styles.field}>色号（可空）
            <input maxLength={7} pattern="#[0-9A-Fa-f]{6}" value={hgRow.hex} placeholder="#438BFA"
              onChange={(e) => hgOnEdit(hgRow.hgKey, { hex: e.target.value })} />
          </label>
        </div>
        <div className={styles.row}>
          <label className={styles.checkbox}><input type="checkbox" checked={hgRow.enabled}
            onChange={(e) => hgOnEdit(hgRow.hgKey, { enabled: e.target.checked })} /> 启用</label>
          <label className={styles.checkbox}><input type="checkbox" disabled={!hgRow.enabled || !hgRow.id || (!hgSelected && hgDefaults.length >= 20)}
            checked={hgSelected} onChange={(e) => hgOnDefault(hgRow.id, e.target.checked)} /> 默认</label>
          <button type="button" className={styles.secondary} disabled={hgIndex === 0}
            aria-label={`上移选项 ${hgIndex + 1}`} onClick={() => hgOnMove(hgIndex, -1)}>上移</button>
          <button type="button" className={styles.secondary} disabled={hgIndex === hgOptions.length - 1}
            aria-label={`下移选项 ${hgIndex + 1}`} onClick={() => hgOnMove(hgIndex, 1)}>下移</button>
          {!hgRow.hgPersisted && <button type="button" className={styles.danger} onClick={() => hgOnRemove(hgRow)}>移除</button>}
        </div>
      </fieldset>
    );
  }

  render() {
    const { hgOptions, hgOnAdd } = this.props; // 选项顺序与 Go 保存的排序一致。
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <div className={`${styles.row} ${styles.split}`}>
          <h2>预设选项</h2>
          <button type="button" className={styles.secondary} disabled={hgOptions.length >= 50} onClick={hgOnAdd}>添加选项</button>
        </div>
        <p className={styles.muted}>停用后保留选项标识。改名和排序均在新模板生效，已发布快照保留原样。</p>
        {hgOptions.map((hgRow, hgIndex) => this.renderOption(hgRow, hgIndex))}
      </section>
    );
  }
}

import React from "react";
import styles from "./hg_scan.module.css";

/**
 * 扫描页条：页面拥有页序与本地缩略图；序号反映实际导出顺序。
 * @param {object} props pages 为当前页序；active 为选中页 ID；onMove 接受相对步数。
 */
export default function HGScanPages({ pages, active, thumbnails, onSelect, onMove, onDelete, onSort, onCopy, disabled }) {
  const index = pages.findIndex((page) => page.pageId === active); // 页码以 0 为起点；-1 为无选中页。
  return (
    <fieldset className={`${styles.panel} ${styles.pages}`} aria-label="页面顺序" disabled={disabled}>
      <h2>页面 <small>{pages.length}/30</small></h2>
      <div className={styles.strip}>
        {pages.map((page, position) => (
          <button type="button" key={page.pageId} aria-pressed={page.pageId === active} onClick={() => onSelect(page.pageId)}
            aria-label={`第 ${position + 1} 页：${page.name}`}>
            <span className={styles.thumb}>
              {thumbnails.get(page.pageId) ? <img src={thumbnails.get(page.pageId)} alt="" /> : <span>PDF</span>}
            </span>
            <span>{String(position + 1).padStart(2, "0")}</span>
            <span className={styles.pageName} title={page.name}>{page.name}</span>
          </button>
        ))}
      </div>
      <div className={styles.actions}>
        <button type="button" disabled={index <= 0} onClick={() => onMove(-1)}>前移</button>
        <button type="button" disabled={index < 0 || index === pages.length - 1} onClick={() => onMove(1)}>后移</button>
        <button type="button" disabled={index < 0} onClick={onDelete}>删除本页</button>
        <button type="button" disabled={pages.length < 2} onClick={onSort}>按文件名排序</button>
        <button type="button" disabled={pages.length < 2 || pages[index]?.mime === "application/pdf"} onClick={onCopy}>滤镜应用到其他页</button>
      </div>
    </fieldset>
  );
}

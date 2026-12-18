import React from "react";
import styles from "./hg_scan.module.css";

/**
 * 扫描页条：页面拥有页序与本地缩略图；序号反映实际导出顺序。
 * @param {object} props pages 为当前页序；active 为选中页 ID；onMove 接受相对步数。
 */
export default function HGScanPages({
  pages, active, thumbnails, preview, previewIssue, selected, copyPaper, onSelect, onSelectBatch, onCopyPaper,
  onMove, onReorder, onDelete, onSort, onCopy, disabled,
}) {
  const index = pages.findIndex((page) => page.pageId === active); // 页码以 0 为起点；-1 为无选中页。
  const canCopy = index >= 0 && pages[index].mime !== "application/pdf";
  const selectedCount = selected.filter((id) => id !== active).length;
  const dragType = "application/x-mlc-scan-page"; // 仅当前页条的内部排序，不接收整页文件拖入。
  return (
    <fieldset className={`${styles.panel} ${styles.pages}`} aria-label="页面顺序" disabled={disabled}>
      <h2>页面 <small>{pages.length}/30</small></h2>
      <div className={styles.strip}>
        {pages.map((page, position) => {
          const pdf = page.mime === "application/pdf";
          const open = page.pageId === active;
          const failed = previewIssue?.pageId === page.pageId && previewIssue.revision === page.revision;
          const status = pdf ? "PDF 原件" : failed ? "预览待重试" : open && preview?.revision !== page.revision ? "等待预览"
            : page.manualCrop ? "四角已确认" : page.candidate ? "边框待确认" : "全图 · 待检查";
          return (
            <div className={styles.pageTile} key={page.pageId}
              onDragOver={(event) => {
                if (!disabled && event.dataTransfer.types.includes(dragType)) event.preventDefault();
              }}
              onDrop={(event) => {
                if (disabled || !event.dataTransfer.types.includes(dragType)) return;
                event.preventDefault();
                onReorder(event.dataTransfer.getData(dragType), page.pageId);
              }}>
              <button type="button" aria-pressed={open} onClick={() => onSelect(page.pageId)}
                draggable={!disabled} onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData(dragType, page.pageId);
                }} aria-label={`第 ${position + 1} 页：${page.name}`}>
                <span className={styles.thumb}>
                  {thumbnails.get(page.pageId) ? <img src={thumbnails.get(page.pageId)} alt="" loading="lazy" /> : <span>PDF</span>}
                </span>
                <span>{String(position + 1).padStart(2, "0")} <small>{status}</small></span>
                <span className={styles.pageName} title={page.name}>{page.name}</span>
              </button>
              <label><input type="checkbox" aria-label={`选择第 ${position + 1} 页用于批量增强`} disabled={pdf}
                checked={selected.includes(page.pageId)} onChange={(event) => onSelectBatch(page.pageId,
                  event.target.checked, event.nativeEvent.shiftKey)} /></label>
            </div>
          );
        })}
      </div>
      <div className={styles.actions}>
        <button type="button" disabled={index <= 0} onClick={() => onMove(-1)}>前移</button>
        <button type="button" disabled={index < 0 || index === pages.length - 1} onClick={() => onMove(1)}>后移</button>
        <button type="button" disabled={index < 0} onClick={onDelete}>删除本页</button>
        <button type="button" disabled={pages.length < 2} onClick={onSort}>按文件名排序</button>
        <button type="button" disabled={!selectedCount || !canCopy} onClick={() => onCopy(false)}>应用到所选页</button>
        <button type="button" disabled={!canCopy || pages.filter((page) => page.mime !== "application/pdf").length < 2}
          onClick={() => onCopy(true)}>滤镜应用到其他页</button>
      </div>
      <label><input type="checkbox" checked={copyPaper} disabled={!canCopy} onChange={(event) => onCopyPaper(event.target.checked)} /> 同时应用纸型</label>
      <p className={styles.muted}>Shift 可连续选页；批量应用保留每一页的四角与方向。</p>
    </fieldset>
  );
}

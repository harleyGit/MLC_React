/**
 * @typedef {Object} HGReorderOptions
 * @property {(from: number, to: number, sectionIndex?: number) => void} onMove 受控移动回调；索引从 0 开始，to 是插入后的最终位置，仅分组表格提供组号。
 * @property {(item: any, index: number) => boolean} [canMove] 是否允许移动该条目；缺省允许所有条目。
 * @property {(item: any, index: number) => boolean} [canDrop] 是否允许插入该条目所在的位置；缺省沿用 canMove。
 */

/** 每个表格或集合独立跟踪一次原生拖放；只有有效落点或方向键才通知调用方。 */
export class HGReorder {
  hgSource = null; // 拖动开始时的数组、组号、索引及源行 DOM；数据替换后旧手势失效。
  hgTarget = null; // 当前高亮的 DOM；离开、取消或提交后清理。

  hgClearTarget = () => {
    this.hgTarget?.removeAttribute("data-hg-reorder-target");
    this.hgTarget = null;
  };

  hgCancel = () => {
    this.hgClearTarget();
    this.hgSource?.hgNode?.removeAttribute("data-hg-reorder-source");
    this.hgSource = null;
  };

  /** 复用池回收 DOM 后，清掉原行的浮起或落点标记，避免高亮被下一条记录继承。 */
  hgSyncVisuals = () => {
    const hgSourceNode = this.hgSource?.hgNode;
    const hgTargetNode = this.hgTarget;
    if (hgSourceNode && (!hgSourceNode.isConnected ||
        hgSourceNode.dataset.hgReorderSource !== hgSourceNode.dataset.hgReorderItem)) {
      hgSourceNode.removeAttribute("data-hg-reorder-source");
      this.hgSource.hgNode = null;
    }
    if (hgTargetNode && (!hgTargetNode.isConnected ||
        hgTargetNode.dataset.hgReorderTarget !== hgTargetNode.dataset.hgReorderItem)) {
      this.hgClearTarget();
    }
  };

  /**
   * 返回可移动条目的把手和落点事件；未开启排序时不改变行的 DOM 或行为。
   * @param {HGReorderOptions|undefined} hgOptions 受控排序设置，省略时关闭。
   * @param {Array<any>} hgItems 当前页或组的完整数组，包括未挂载的条目。
   * @param {number} hgIndex 当前条目索引。
   * @param {number} [hgSection] 表格分组索引，缺省为普通表格或集合。
   */
  hgBind(hgOptions, hgItems, hgIndex, hgSection) {
    if (!hgOptions?.onMove || hgItems.length < 2) return undefined;

    const hgRowMarker = `${hgSection ?? ""}:${hgIndex}`; // 本组行在复用容器内的身份；只用于对齐视觉状态。
    const hgCanDrop = hgOptions.canDrop ?? hgOptions.canMove; // 不允许改写的条目仍可由调用方设为落点。
    const hgMatches = () => this.hgSource?.hgItems === hgItems &&
      this.hgSource.hgSection === hgSection && this.hgSource.hgIndex !== hgIndex;
    const hgMove = (hgFrom, hgTo) => {
      if (hgSection === undefined) hgOptions.onMove(hgFrom, hgTo);
      else hgOptions.onMove(hgFrom, hgTo, hgSection);
    };
    const hgLabel = `拖动排序：第 ${hgIndex + 1} 项（也可按方向键移动）`;
    return {
      hgHandleProps: hgOptions.canMove?.(hgItems[hgIndex], hgIndex) !== false ? {
        draggable: true,
        "aria-label": hgLabel,
        title: hgLabel,
        onDragStart: (hgEvent) => {
          hgEvent.stopPropagation();
          this.hgCancel();
          const hgNode = hgEvent.currentTarget.closest("[data-hg-reorder-item]");
          this.hgSource = { hgItems, hgSection, hgIndex, hgNode };
          hgEvent.dataTransfer.effectAllowed = "move";
          hgEvent.dataTransfer.setData("text/plain", "");
          if (hgNode) {
            // 使用整行作为原生拖影，指针保持在把手原位置，避免只看到拖动按钮。
            hgNode.dataset.hgReorderSource = hgRowMarker;
            const hgBounds = hgNode.getBoundingClientRect();
            hgEvent.dataTransfer.setDragImage?.(
              hgNode,
              Math.max(0, Math.min(hgBounds.width, hgEvent.clientX - hgBounds.left)),
              Math.max(0, Math.min(hgBounds.height, hgEvent.clientY - hgBounds.top))
            );
          }
        },
        onDragEnd: this.hgCancel,
        onKeyDown: (hgEvent) => {
          const hgPrevious = ["ArrowUp", "ArrowLeft"].includes(hgEvent.key);
          if (!hgPrevious && !["ArrowDown", "ArrowRight"].includes(hgEvent.key)) return;
          hgEvent.preventDefault();
          hgEvent.stopPropagation();
          const hgStep = hgPrevious ? -1 : 1;
          for (let hgTo = hgIndex + hgStep; hgTo >= 0 && hgTo < hgItems.length; hgTo += hgStep) {
            if (hgCanDrop?.(hgItems[hgTo], hgTo) === false) continue;
            hgMove(hgIndex, hgTo);
            break;
          }
        },
      } : undefined,
      hgRowProps: {
        "data-hg-reorder-item": hgRowMarker,
        ...(hgCanDrop?.(hgItems[hgIndex], hgIndex) !== false && {
          onDragOver: (hgEvent) => {
            if (!hgMatches()) return;
            hgEvent.preventDefault();
            hgEvent.stopPropagation();
            hgEvent.dataTransfer.dropEffect = "move";
            if (this.hgTarget !== hgEvent.currentTarget) {
              this.hgClearTarget();
              this.hgTarget = hgEvent.currentTarget;
              this.hgTarget.dataset.hgReorderTarget = hgRowMarker;
            }
          },
          onDragLeave: (hgEvent) => {
            if (this.hgTarget === hgEvent.currentTarget && !hgEvent.currentTarget.contains(hgEvent.relatedTarget)) {
              this.hgClearTarget();
            }
          },
          onDrop: (hgEvent) => {
            if (!hgMatches()) return;
            hgEvent.preventDefault();
            hgEvent.stopPropagation();
            const hgFrom = this.hgSource.hgIndex;
            this.hgCancel();
            if (hgOptions.canMove?.(hgItems[hgFrom], hgFrom) !== false) hgMove(hgFrom, hgIndex);
          },
        }),
      },
    };
  }
}

let hgLocks = 0; // 共享锁引用数；嵌套弹层和视频全屏各自取得并释放。
let hgRestore = null; // 只保存第一层打开前的滚动样式。

/** 锁定文档滚动，保留原滚动槽宽；返回可重复调用的释放函数。 */
export function hgLockPageScroll() {
  if (!hgLocks) {
    const root = document.documentElement;
    const body = document.body;
    const hgGap = Math.max(0, window.innerWidth - root.clientWidth); // 桌面经典滚动条的宽度（px）。
    const hgPadding = body.style.paddingInlineEnd;
    const hgOverflow = root.style.overflow;
    if (hgGap) {
      body.style.paddingInlineEnd = `calc(${window.getComputedStyle(body).paddingInlineEnd} + ${hgGap}px)`;
    }
    root.style.overflow = "hidden";
    hgRestore = () => {
      root.style.overflow = hgOverflow;
      body.style.paddingInlineEnd = hgPadding;
    };
  }
  hgLocks += 1;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    hgLocks -= 1;
    if (!hgLocks) {
      hgRestore?.();
      hgRestore = null;
    }
  };
}

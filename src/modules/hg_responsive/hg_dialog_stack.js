import { hgLockPageScroll } from "./hg_scroll_lock.js";

const hgDialogs = []; // 最后打开的弹窗获得 Escape 和 Tab 导航。
const hgFocusable = "a[href], button, input:not([type=hidden]), select, textarea, [tabindex], [contenteditable=true]";

/** 仅顶层弹窗管理键盘；嵌套控件已处理的按键继续由控件负责。 */
function hgOnKeyDown(event) {
  if (event.defaultPrevented) return;
  const dialog = hgDialogs.at(-1); // 首层关闭后移除监听，因此事件期间必有一个弹窗。
  if (!dialog) return;
  const nativeDialog = event.target?.closest?.("dialog[open]"); // 原生模态由浏览器管理；不关闭下面一层。
  if (nativeDialog && !nativeDialog.contains(dialog.panel)) return;
  if (event.key === "Escape") {
    if (dialog.close()) event.preventDefault();
    return;
  }
  if (event.key !== "Tab") return;
  const elements = [...dialog.panel.querySelectorAll(hgFocusable)].filter((element) =>
    element.tabIndex >= 0 && !element.matches(":disabled") && element.getClientRects().length > 0);
  const focused = document.activeElement;
  const edge = event.shiftKey ? elements[0] : elements.at(-1);
  if (!elements.includes(focused) || focused === edge) {
    event.preventDefault();
    (elements.at(event.shiftKey ? -1 : 0) || dialog.panel).focus({ preventScroll: true });
  }
}

/** 启用键盘和滚动管理；关闭时仅顶层弹窗归还此前焦点。 */
export function hgActivateDialog(panel, close, returnFocus = document.activeElement) {
  const entry = { panel, close }; // 当前弹窗与受控关闭回调。
  const previous = hgDialogs.at(-1); // 新层只使上一层不可交互，不卸载其表单与状态。
  if (previous && !previous.panel.contains(panel)) previous.panel.inert = true;
  const unlock = hgLockPageScroll();
  hgDialogs.push(entry);
  // 同一层级可能由多个业务分支打开，以实际打开顺序安排叠放。
  panel.parentElement.style.setProperty("--hg-overlay-level", String(1000 + hgDialogs.length));
  if (hgDialogs.length === 1) document.addEventListener("keydown", hgOnKeyDown);
  if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  return () => {
    const index = hgDialogs.indexOf(entry);
    if (index < 0) return;
    const wasTop = index === hgDialogs.length - 1;
    hgDialogs.splice(index, 1);
    hgDialogs.forEach(({ panel: layer }, i) =>
      layer.parentElement?.style.setProperty("--hg-overlay-level", String(1001 + i)));
    panel.inert = false;
    unlock();
    const top = hgDialogs.at(-1);
    if (!top) document.removeEventListener("keydown", hgOnKeyDown);
    if (!wasTop) return;
    if (top) top.panel.inert = false;
    const target = returnFocus?.isConnected && (!top || top.panel.contains(returnFocus)) ? returnFocus : top?.panel;
    target?.focus({ preventScroll: true });
  };
}

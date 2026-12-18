import { HG_BREAKPOINTS, HG_MEDIA_QUERIES, hgLayoutForBreakpoint } from "./hg_breakpoints.js";

/** 由可见区域、缩放和焦点推断键盘占用；偏移和高度均为 CSS 像素。 */
export function hgKeyboardGeometry({ layoutHeight, height, offsetTop = 0, scale = 1, editable = false }) {
  const keyboardOpen = editable && Math.abs(scale - 1) < 0.02 && layoutHeight - height > 120;
  return {
    keyboardOpen,
    keyboardInset: keyboardOpen ? Math.max(0, layoutHeight - height - offsetTop) : 0,
  };
}

const hgBreakpoints = Object.entries(HG_BREAKPOINTS).reverse(); // 从最大宽度起匹配媒体条件。
const hgLayoutFallback = Object.freeze({
  breakpoint: "XL", layoutMode: "desktop",
  isMobile: false, isTablet: false, isDesktop: true,
  isTouchDevice: false, canHover: true, orientation: "landscape", prefersReducedMotion: false,
});
const hgSizeFallback = Object.freeze({ viewportWidth: 1280, viewportHeight: 800 });
const hgVisualFallback = Object.freeze({ height: 800, width: 1280, offsetTop: 0, offsetLeft: 0, scale: 1, keyboardOpen: false, keyboardInset: 0 });

const hgLayoutListeners = new Set(); // 仅断点、方向或输入能力变化时通知。
const hgSizeListeners = new Set(); // 精确布局尺寸订阅，与布局档位隔离。
const hgVisualListeners = new Set(); // 键盘、缩放及可视区位置订阅。
let hgLayout = hgLayoutFallback;
let hgSize = hgSizeFallback;
let hgVisual = hgVisualFallback;
let hgMedia = new Map(); // 每个媒体条件只有一个原生 MediaQueryList。
let hgStop = null; // 最后一位消费者卸载时清理原生监听。

/** 记录鼠标、触屏和键盘可编辑焦点，文件选择、按钮等不会触发键盘补偿。 */
function hgHasEditableFocus() {
  const field = document.activeElement; // 页面当前有焦点的控件。
  if (field instanceof HTMLElement && field.isContentEditable) return true;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return false;
  return field.matches("textarea, input:not([type]), input:is([type=text],[type=search],[type=tel],[type=email],[type=url],[type=password],[type=number])") &&
    !field.readOnly && !field.disabled;
}

/** 未变化时复用旧快照引用，符合 useSyncExternalStore 的比较约定。 */
function hgStable(previous, next) {
  return Object.keys(next).every((key) => Object.is(previous[key], next[key])) ? previous : next;
}

/** 统一采样，同一个动画帧内的地址栏、resize 和焦点事件合并。 */
function hgMeasure() {
  const hgPreviousLayout = hgLayout;
  const hgPreviousSize = hgSize;
  const hgPreviousVisual = hgVisual;
  const width = window.innerWidth; // 包含滚动条的 CSS 布局视口，与媒体查询一致。
  const height = window.innerHeight;
  const matches = (query, fallback) => hgMedia.get(query)?.matches ?? fallback;
  const breakpoint = hgBreakpoints.find(([, minimum]) => matches(`(min-width: ${minimum}px)`, width >= minimum))?.[0] ?? "XS";
  const layoutMode = hgLayoutForBreakpoint(breakpoint);
  hgLayout = hgStable(hgLayout, {
    breakpoint, layoutMode,
    isMobile: layoutMode === "mobile", isTablet: layoutMode === "tablet", isDesktop: layoutMode === "desktop",
    isTouchDevice: matches(HG_MEDIA_QUERIES.touch, navigator.maxTouchPoints > 0),
    canHover: matches(HG_MEDIA_QUERIES.hover, true),
    orientation: matches(HG_MEDIA_QUERIES.landscape, width > height) ? "landscape" : "portrait",
    prefersReducedMotion: matches(HG_MEDIA_QUERIES.reducedMotion, false),
  });
  hgSize = hgStable(hgSize, { viewportWidth: width, viewportHeight: height });

  const viewport = window.visualViewport; // WebKit 缩放或键盘时，值可能小于布局视口。
  const visual = {
    width: viewport?.width ?? width, height: viewport?.height ?? height,
    offsetTop: viewport?.offsetTop ?? 0, offsetLeft: viewport?.offsetLeft ?? 0, scale: viewport?.scale ?? 1,
  };
  hgVisual = hgStable(hgVisual, {
    ...visual,
    ...hgKeyboardGeometry({ ...visual, layoutHeight: height, editable: hgHasEditableFocus() }),
  });
  if (hgLayout !== hgPreviousLayout) hgLayoutListeners.forEach((callback) => callback());
  if (hgSize !== hgPreviousSize) hgSizeListeners.forEach((callback) => callback());
  if (hgVisual !== hgPreviousVisual) hgVisualListeners.forEach((callback) => callback());
}

/** 共享媒体查询；仅未使用过的条件需要注册 change 监听。 */
function hgStart() {
  const queries = new Set([
    ...hgBreakpoints.map(([, minimum]) => `(min-width: ${minimum}px)`),
    HG_MEDIA_QUERIES.touch, HG_MEDIA_QUERIES.hover, HG_MEDIA_QUERIES.landscape, HG_MEDIA_QUERIES.reducedMotion,
  ]);
  let frame = 0; // 待运行帧；停止后取消，避免残留回调写入新会话。
  const schedule = () => {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      hgMeasure();
    });
  };
  for (const query of queries) {
    const media = window.matchMedia?.(query);
    if (!media) continue;
    hgMedia.set(query, media);
    if (media.addEventListener) media.addEventListener("change", schedule);
    else media.addListener(schedule);
  }
  const viewport = window.visualViewport;
  window.addEventListener("resize", schedule);
  window.addEventListener("pageshow", schedule);
  viewport?.addEventListener("resize", schedule);
  viewport?.addEventListener("scroll", schedule);
  document.addEventListener("focusin", schedule);
  document.addEventListener("focusout", schedule);

  hgStop = () => {
    window.cancelAnimationFrame(frame);
    for (const media of hgMedia.values()) {
      if (media.removeEventListener) media.removeEventListener("change", schedule);
      else media.removeListener(schedule);
    }
    hgMedia = new Map();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("pageshow", schedule);
    viewport?.removeEventListener("resize", schedule);
    viewport?.removeEventListener("scroll", schedule);
    document.removeEventListener("focusin", schedule);
    document.removeEventListener("focusout", schedule);
    hgStop = null;
  };
  hgMeasure();
}

/** 三类快照按首次订阅和最后退订共享原生监听，支持 StrictMode 重挂载。 */
function hgSubscribe(listeners, callback) {
  listeners.add(callback);
  if (!hgStop && typeof window !== "undefined") hgStart();
  return () => {
    listeners.delete(callback);
    if (!hgLayoutListeners.size && !hgSizeListeners.size && !hgVisualListeners.size) hgStop?.();
  };
}

export const hgLayoutStore = {
  subscribe: (callback) => hgSubscribe(hgLayoutListeners, callback),
  getSnapshot: () => hgLayout,
  getServerSnapshot: () => hgLayoutFallback,
};
export const hgSizeStore = {
  subscribe: (callback) => hgSubscribe(hgSizeListeners, callback),
  getSnapshot: () => hgSize,
  getServerSnapshot: () => hgSizeFallback,
};
export const hgVisualStore = {
  subscribe: (callback) => hgSubscribe(hgVisualListeners, callback),
  getSnapshot: () => hgVisual,
  getServerSnapshot: () => hgVisualFallback,
};

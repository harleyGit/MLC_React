import { createElement, useSyncExternalStore } from "react";
import { hgLayoutStore, hgSizeStore, hgVisualStore } from "./hg_viewport_store.js";

/** 订阅布局档位或设备能力，可通过选择器只比较所用的字段。 */
export function useResponsive(select = (snapshot) => snapshot) {
  return useSyncExternalStore(hgLayoutStore.subscribe,
    () => select(hgLayoutStore.getSnapshot()), () => select(hgLayoutStore.getServerSnapshot()));
}

/** 仅需要实际像素尺寸的组件订阅；地址栏及缩放应使用 useVisualViewport。 */
export function useViewportSize() {
  return useSyncExternalStore(hgSizeStore.subscribe, hgSizeStore.getSnapshot, hgSizeStore.getServerSnapshot);
}

const hgMediaMatches = {
  mobile: (snapshot) => snapshot.isMobile,
  tablet: (snapshot) => snapshot.isTablet,
  desktop: (snapshot) => snapshot.isDesktop,
  touch: (snapshot) => snapshot.isTouchDevice,
  hover: (snapshot) => snapshot.canHover,
  landscape: (snapshot) => snapshot.orientation === "landscape",
  reducedMotion: (snapshot) => snapshot.prefersReducedMotion,
};

/** 订阅 HG_MEDIA_QUERIES 中的命名条件；未知键为 false，不额外注册监听。 */
export function useMediaQuery(query) {
  return useResponsive(hgMediaMatches[query] || (() => false));
}

/** 仅需要处理软键盘或放大的组件订阅可视区域。 */
export function useVisualViewport() {
  return useSyncExternalStore(hgVisualStore.subscribe, hgVisualStore.getSnapshot, hgVisualStore.getServerSnapshot);
}

/** 为既有类组件注入布局字段；尺寸变化不改变业务状态。 */
export function withResponsive(HGComponent, select) {
  return function HGWithResponsive(props) {
    const responsive = useResponsive(select); // 按消费需求订阅布局或单个字段。
    return createElement(HGComponent, { ...props, responsive });
  };
}

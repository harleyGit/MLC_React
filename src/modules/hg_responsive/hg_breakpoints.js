/** 断点以 CSS 像素计；小于 320px 时仍回落到 XS。 */
export const HG_BREAKPOINTS = Object.freeze({
  XS: 320, SM: 480, MD: 768, LG: 1024, XL: 1280, XXL: 1536,
});

/** 使用兼容旧版 WebKit 的媒体条件；输入设备能力与布局宽度独立。 */
export const HG_MEDIA_QUERIES = Object.freeze({
  mobile: `not all and (min-width: ${HG_BREAKPOINTS.MD}px)`,
  tablet: `(min-width: ${HG_BREAKPOINTS.MD}px) and (max-width: 1023.98px)`,
  desktop: `(min-width: ${HG_BREAKPOINTS.LG}px)`,
  touch: "(any-pointer: coarse)",
  hover: "(any-hover: hover)",
  landscape: "(orientation: landscape)",
  reducedMotion: "(prefers-reduced-motion: reduce)",
});

/** 布局模式只由屏幕可用宽度决定；键盘、缩放和触控能力不改变模式。 */
export function hgLayoutForBreakpoint(breakpoint) {
  if (breakpoint === "XS" || breakpoint === "SM") return "mobile";
  if (breakpoint === "MD") return "tablet";
  return "desktop";
}

import { useLayoutEffect } from "react";
import { hgVisualStore } from "./hg_viewport_store.js";

/** 每个 HTML 入口安装一次；只更新 CSS 键盘变量，避免重渲染路由和权限树。 */
export function HGResponsiveProvider({ children }) {
  useLayoutEffect(() => {
    const root = document.documentElement; // Portal 与路由内容使用同一套可视区参数。
    const update = () => {
      const { keyboardOpen, keyboardInset, height, offsetTop } = hgVisualStore.getSnapshot();
      if (keyboardOpen) {
        root.dataset.hgKeyboard = "open";
        root.style.setProperty("--hg-visual-height", `${height}px`);
        root.style.setProperty("--hg-visual-top", `${offsetTop}px`);
        root.style.setProperty("--hg-keyboard-inset", `${keyboardInset}px`);
      } else {
        delete root.dataset.hgKeyboard;
        root.style.removeProperty("--hg-visual-height");
        root.style.removeProperty("--hg-visual-top");
        root.style.removeProperty("--hg-keyboard-inset");
      }
    };
    const stop = hgVisualStore.subscribe(update); // 订阅期覆盖页面及所有 Portal。
    update();
    return () => {
      stop();
      delete root.dataset.hgKeyboard;
      root.style.removeProperty("--hg-visual-height");
      root.style.removeProperty("--hg-visual-top");
      root.style.removeProperty("--hg-keyboard-inset");
    };
  }, []);
  return children;
}

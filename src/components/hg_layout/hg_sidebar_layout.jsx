import styles from "./hg_sidebar_layout.module.css";

/**
 * @typedef {object} HGSidebarLayoutProps
 * @property {import("react").ReactNode} sidebar 侧栏内容，窄屏时显示在内容区上方。
 * @property {import("react").ReactNode} children 主内容区节点。
 * @property {string} [panelClassName] 面板附加类，用于背景、边框等页面样式。
 * @property {string} [sidebarClassName] 侧栏附加类，用于侧栏内部排版。
 * @property {string} [contentClassName] 内容区附加类，用于内容区内部排版。
 */

/**
 * 组合侧栏与主内容，由样式统一设置面板外间距并切换单双栏。
 * @param {HGSidebarLayoutProps} props 页面提供的两个区域及附加样式。
 * @returns {import("react").ReactNode} 响应式侧栏布局。
 */
export default function HGSidebarLayout({
  sidebar,
  children,
  panelClassName = "",
  sidebarClassName = "",
  contentClassName = "",
}) {
  return (
    <div className={styles.layout}>
      <div className={`${styles.panel} ${panelClassName}`}>
        <aside className={`${styles.sidebar} ${sidebarClassName}`}>
          {sidebar}
        </aside>
        <div className={`${styles.content} ${contentClassName}`}>
          {children}
        </div>
      </div>
    </div>
  );
}

/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-05-25
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-05-25
 * @FilePath: /MLC_React/src/components/hg_modal/hg_modal_page.jsx
 * @Description: 通用弹窗组件，支持自定义内容、尺寸、按钮
 */

import React from "react";
import { hgActivateDialog } from "../../modules/hg_responsive/hg_dialog_stack.js";
import styles from "./hg_modal.module.css";

/**
 * SVG 关闭图标。
 */
const CloseIcon = () => (
  <svg viewBox="0 0 24 24" fill="none">
    <line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    <line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
  </svg>
);

/**
 * 通用弹窗组件。
 * 职责：展示弹窗，支持自定义标题、内容、底部按钮。
 * 输入：visible, title, size, onClose, children, footer, className。
 * 约束：visible 控制显示隐藏，onClose 关闭回调。
 */
/** @extends {React.Component<Partial<typeof HGModalPage.defaultProps>>} */
class HGModalPage extends React.Component {
  static defaultProps = {
    /** 受控显示开关，默认 false 隐藏弹窗。 */
    visible: false,
    /** 标题节点，默认 undefined 不提供标题内容。 @type {React.ReactNode} */
    title: undefined,
    /** 弹窗正文，默认 undefined 无内容。 @type {React.ReactNode} */
    children: undefined,
    /** 默认允许关闭；控制关闭图标、遮罩点击及 Escape。 */
    closable: true,
    /** 默认允许遮罩关闭；明确为 false 时仅保留显式关闭及 Escape。 */
    maskClosable: true,
    /** 关闭请求回调，默认 undefined；父级需将 visible 改为 false。 @type {Function|undefined} */
    onClose: undefined,
    /** 确认回调，默认 undefined 不执行提交。 @type {Function|undefined} */
    onOk: undefined,
    /** 取消按钮回调，默认 undefined 不执行取消操作。 @type {Function|undefined} */
    onCancel: undefined,
    /** 底栏节点，默认 undefined 使用内置确认/取消按钮；null 隐藏底栏。 @type {React.ReactNode} */
    footer: undefined,
    /** 确认按钮文字，默认 undefined 使用内置“确定”。 @type {React.ReactNode} */
    okText: undefined,
    /** 取消按钮文字，默认 undefined 使用内置“取消”。 @type {React.ReactNode} */
    cancelText: undefined,
    /** 确认按钮视觉类型，默认 primary。 */
    okType: "primary",
    /** 弹窗尺寸档位，默认 default。 */
    size: "default",
    /** 弹窗附加样式类，默认空字符串。 */
    className: "",
    /** 桌面显示为居中 dialog 或右侧 drawer。 @type {"dialog"|"drawer"} */
    desktopMode: "dialog",
    /** 手机显示为 bottom-sheet、fullscreen 或居中 dialog。 @type {"bottom-sheet"|"fullscreen"|"dialog"} */
    mobileMode: "bottom-sheet",
    /** 无标题时供辅助技术使用的名称；有标题时优先使用字符串标题。 */
    ariaLabel: "弹窗",
    /** 指定关闭后归还焦点的元素；缺省使用打开前的焦点。 @type {HTMLElement|null|undefined} */
    returnFocus: undefined,
  };

  hgPanelRef = React.createRef(); // 当前弹窗焦点边界；隐藏时为 null。
  hgReleaseDialog = null; // 按实际打开/关闭状态成对释放滚动与焦点。
  hgAccessObserver = null; // 编辑页暂时失去可见权限时解除后台滚动锁。
  hgReturnFocus = null; // 本次打开时的原触发控件，权限复核结束仍沿用。

  /**
   * 处理遮罩层点击。
   * @param {React.MouseEvent} e 鼠标事件。
   */
  handleOverlayClick = (e) => {
    const { closable = true, maskClosable = true, onClose } = this.props;
    if (closable && maskClosable && e.target === e.currentTarget && onClose) {
      onClose();
    }
  };

  /** 仅栈顶可关闭弹窗响应 Escape。 */
  hgClose = () => {
    const { closable = true, onClose } = this.props;
    if (!closable || !onClose) return false;
    onClose();
    return true;
  };

  componentDidMount() {
    this.hgSyncDialog();
  }

  componentDidUpdate(prevProps) {
    if (prevProps.visible !== this.props.visible) this.hgSyncDialog();
  }

  componentWillUnmount() {
    this.hgStopDialog();
  }

  /** 隐藏的实例不注册 Escape，也不持有页面滚动锁。 */
  hgSyncDialog = () => {
    this.hgStopDialog();
    const panel = this.hgPanelRef.current;
    if (!this.props.visible || !panel) return;
    this.hgReturnFocus = this.props.returnFocus || document.activeElement;
    const boundary = panel.closest("[data-hg-preserved-access]"); // 仅保留草稿的 IAM 包装层需要观察。
    const update = () => {
      if (!boundary?.hasAttribute("inert")) {
        this.hgReleaseDialog ??= hgActivateDialog(panel, this.hgClose, this.hgReturnFocus);
        return;
      }
      this.hgReleaseDialog?.();
      this.hgReleaseDialog = null;
    };
    if (boundary && typeof MutationObserver !== "undefined") {
      this.hgAccessObserver = new MutationObserver(update);
      this.hgAccessObserver.observe(boundary, { attributes: true, attributeFilter: ["inert"] });
    }
    update();
  };

  /** 路由销毁和显隐变化共用清理，避免过期观察器重新锁住文档。 */
  hgStopDialog = () => {
    this.hgAccessObserver?.disconnect();
    this.hgAccessObserver = null;
    this.hgReleaseDialog?.();
    this.hgReleaseDialog = null;
  };

  /**
   * 渲染头部。
   * @returns {React.ReactNode} 头部节点。
   */
  renderHeader = () => {
    const { title, closable = true, onClose } = this.props;
    if (!title && !closable) return null;

    return (
      <div className={styles.header}>
        {title && <h3 className={styles.title}>{title}</h3>}
        {closable && (
          <button type="button" className={styles.closeBtn} aria-label="关闭弹窗" onClick={onClose}>
            <CloseIcon />
          </button>
        )}
      </div>
    );
  };

  /**
   * 渲染底部。
   * @returns {React.ReactNode} 底部节点。
   */
  renderFooter = () => {
    const { footer, onOk, onCancel, okText, cancelText, okType = "primary" } = this.props;

    // 自定义 footer
    if (footer !== undefined) {
      if (footer === null) return null;
      return <div className={styles.footer}>{footer}</div>;
    }

    // 默认 footer（确认/取消按钮）
    if (onOk || onCancel) {
      const btnClass = okType === "danger" ? styles.btnDanger : styles.btnPrimary;
      return (
        <div className={styles.footer}>
          {onCancel && (
            <button type="button" className={`${styles.btn} ${styles.btnDefault}`} onClick={onCancel}>
              {cancelText || "取消"}
            </button>
          )}
          {onOk && (
            <button type="button" className={`${styles.btn} ${btnClass}`} onClick={onOk}>
              {okText || "确认"}
            </button>
          )}
        </div>
      );
    }

    return null;
  };

  render() {
    // 显示档位只影响样式，窗口变化时保留已经挂载的表单控件。
    const { visible, size = "default", className = "", children, desktopMode, mobileMode, title, ariaLabel } = this.props;

    if (!visible) return null;

    const sizeClass = styles[`size${size.charAt(0).toUpperCase() + size.slice(1)}`] || styles.sizeDefault;
    const contentClass = [styles.content, sizeClass, className].filter(Boolean).join(" ");

    // 保留在调用者 DOM 下；鉴权复核、原生 dialog 和表单事件仍覆盖整棵子树。
    return (
      <div className={styles.overlay} data-desktop-mode={desktopMode} data-mobile-mode={mobileMode}
        onClick={this.handleOverlayClick}>
        <div className={contentClass} role="dialog" aria-modal="true"
          aria-label={typeof title === "string" && title ? title : ariaLabel} tabIndex={-1} ref={this.hgPanelRef}>
          {this.renderHeader()}
          <div className={styles.body}>
            {children}
          </div>
          {this.renderFooter()}
        </div>
      </div>
    );
  }
}

export default HGModalPage;

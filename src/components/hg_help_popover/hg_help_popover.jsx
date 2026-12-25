import React from "react";
import { createPortal } from "react-dom";
import { hgVisualStore } from "../../modules/hg_responsive/hg_viewport_store.js";
import styles from "./hg_help_popover.module.css";

const hgViewportInset = 12; // 气泡到视口边缘的安全距离（px），与样式最大宽度一致。
const hgAnchorGap = 8; // 锚点到气泡边框的间距（px）。
const hgHoverGraceMs = 180; // 允许鼠标从问号跨过间距移入气泡的时间（ms）。
let hgHelpSequence = 0; // 当前客户端已构造的实例序号，用于避免 ARIA ID 冲突。
let hgActiveHelp = null; // 同时只打开一个说明，关闭或卸载时清除实例引用。

/**
 * 将问号紧贴在按钮或字段标签右侧。悬浮只预览；点击可固定并让键盘进入气泡。
 * @example
 * <HGHelpPopover title="查询" description="按名称筛选。" gap={8}>
 *   <button type="button" onClick={hgSearch}>查询</button>
 * </HGHelpPopover>
 * @extends {React.Component<Partial<typeof HGHelpPopover.defaultProps>>}
 */
export default class HGHelpPopover extends React.Component {
  static defaultProps = {
    /** 气泡标题，也是问号可访问名称的一部分；缺省使用“帮助”，应传非空字符串。 */
    title: "帮助",
    /** 说明正文，支持 React 节点；缺省 null 或空字符串不渲染正文。 @type {React.ReactNode} */
    description: null,
    /** 独立用例，支持 React 节点；缺省 null 或空字符串不渲染用例。 @type {React.ReactNode} */
    example: null,
    /** 可选的原样文本示例；缺省空字符串不显示代码块或复制按钮。 */
    copyText: "",
    /** 复制按钮文案；仅在 copyText 非空时使用，缺省为“复制示例”。 */
    copyLabel: "复制示例",
    /** 原按钮或字段标签，不改写其事件；缺省 null 时只渲染问号。 @type {React.ReactElement|null} */
    children: null,
    /** 原控件右边到问号左边的距离，使用非负 px 数值；缺省 0，单独使用问号时不生效。 */
    gap: 0,
    /** 问号附加样式类；缺省空字符串，使用组件样式。 */
    className: "",
  };

  state = {
    hgMode: "closed", // closed 隐藏，hover 为鼠标预览，pinned 为点击固定。
    hgCopyNotice: "", // 本次展开的剪贴板反馈；空表示尚未尝试。
  };
  hgPanelID = `hg-help-popover-${++hgHelpSequence}`; // 当前气泡及其可访问说明的标识。
  hgTriggerRef = React.createRef(); // 问号锚点；未挂载时为空。
  hgPanelRef = React.createRef(); // 实际浮层；关闭时为空。
  hgHoverTimer = null; // 正在等待的悬浮关闭计时器；无等待时为空。
  hgStopViewport = null; // 只给当前打开的说明监听可视区。

  componentDidUpdate(hgPreviousProps, hgPreviousState) {
    const { hgMode } = this.state; // 监听只在可见期间存在；由预览切换为固定不重复注册。
    const hgOpen = hgMode !== "closed";
    if (hgOpen !== (hgPreviousState.hgMode !== "closed")) this.hgListen(hgOpen);
    if (!hgOpen) return;
    this.hgPosition();
    if (
      hgMode === "pinned" &&
      hgPreviousState.hgMode !== "pinned" &&
      hgActiveHelp === this
    ) {
      this.hgPanelRef.current?.focus({ preventScroll: true });
    }
  }

  componentWillUnmount() {
    this.hgClearHoverTimer();
    if (this.state.hgMode !== "closed") this.hgListen(false);
    if (hgActiveHelp === this) hgActiveHelp = null;
  }

  /** 同一个监听器用于注册和移除；捕获滚动可跟随嵌套滚动容器。 */
  hgListen = (hgOpen) => {
    const hgMethod = hgOpen ? "addEventListener" : "removeEventListener";
    document[hgMethod]("pointerdown", this.hgHandleOutside, true);
    document[hgMethod]("focusin", this.hgHandleOutside);
    document[hgMethod]("keydown", this.hgHandleKeyDown);
    window[hgMethod]("scroll", this.hgPosition, true);
    if (hgOpen) this.hgStopViewport = hgVisualStore.subscribe(this.hgPosition);
    else {
      this.hgStopViewport?.();
      this.hgStopViewport = null;
    }
  };

  hgHandleOutside = (hgEvent) => {
    const hgTarget = hgEvent.target; // 问号和气泡里的交互不作为点击外部处理。
    if (
      hgActiveHelp === this &&
      !this.hgTriggerRef.current?.contains(hgTarget) &&
      !this.hgPanelRef.current?.contains(hgTarget)
    ) {
      this.hgClose();
    }
  };

  hgHandleKeyDown = (hgEvent) => {
    if (
      hgActiveHelp === this &&
      hgEvent.key === "Escape" &&
      !hgEvent.defaultPrevented
    ) {
      hgEvent.preventDefault();
      this.hgClose(
        this.state.hgMode === "pinned" ||
          this.hgPanelRef.current?.contains(document.activeElement)
      );
    }
  };

  hgClearHoverTimer = () => {
    if (this.hgHoverTimer !== null) window.clearTimeout(this.hgHoverTimer);
    this.hgHoverTimer = null;
  };

  /** 只响应真正的鼠标进入；触屏由 click 激活，不因 hover 闪烁。 */
  hgHandleEnter = (hgEvent) => {
    if (hgEvent.pointerType !== "mouse") return;
    this.hgClearHoverTimer();
    if (hgActiveHelp !== this && hgActiveHelp?.state.hgMode !== "pinned")
      this.hgOpen("hover");
  };

  /** 问号和气泡都支持悬浮停留，跨越二者之间的空隙时不立即关闭。 */
  hgHandleLeave = (hgEvent) => {
    if (
      hgEvent.pointerType !== "mouse" ||
      hgActiveHelp !== this ||
      this.state.hgMode === "pinned"
    )
      return;
    this.hgClearHoverTimer();
    this.hgHoverTimer = window.setTimeout(() => {
      this.hgHoverTimer = null;
      if (
        this.state.hgMode === "hover" &&
        !this.hgPanelRef.current?.contains(document.activeElement)
      )
        this.hgClose();
    }, hgHoverGraceMs);
  };

  /** 首次点击固定悬浮预览；再次点击才收起，不触发调用方容器的点击操作。 */
  hgHandleClick = (hgEvent) => {
    hgEvent.stopPropagation();
    if (this.state.hgMode === "pinned") this.hgClose(true);
    else this.hgOpen("pinned");
  };

  hgOpen = (hgMode) => {
    if (
      !this.hgTriggerRef.current ||
      this.hgTriggerRef.current.matches(":disabled")
    )
      return;
    this.hgClearHoverTimer();
    if (hgActiveHelp && hgActiveHelp !== this) hgActiveHelp.hgClose();
    hgActiveHelp = this;
    this.setState({ hgMode, hgCopyNotice: "" });
  };

  /** 外部关闭不抢别的控件的焦点；显式关闭可返回问号。 */
  hgClose = (hgRestoreFocus = false) => {
    this.hgClearHoverTimer();
    if (hgActiveHelp === this) hgActiveHelp = null;
    this.setState({ hgMode: "closed", hgCopyNotice: "" }, () => {
      if (
        hgRestoreFocus &&
        !hgActiveHelp &&
        this.hgTriggerRef.current?.isConnected
      ) {
        this.hgTriggerRef.current.focus({ preventScroll: true });
      }
    });
  };

  /** 优先在问号下方展开；空间不足时向上避让并限制气泡正文高度。 */
  hgPosition = () => {
    if (hgActiveHelp !== this) return;
    const hgPanel = this.hgPanelRef.current; // 已挂载的浮层；关闭时为空。
    const hgTrigger = this.hgTriggerRef.current; // 页面可能已经移除或禁用锚点。
    if (!hgPanel || !hgTrigger?.isConnected || hgTrigger.matches(":disabled")) {
      this.hgClose();
      return;
    }

    const { clientWidth: hgWidth, clientHeight: hgHeight } =
      document.documentElement; // 布局视口尺寸（px）。
    const visual = hgVisualStore.getSnapshot(); // 键盘或页面放大时限制在实际可见的一侧。
    const hgTop = visual.offsetTop;
    const hgBottom = Math.min(hgHeight, hgTop + visual.height);
    const hgVisibleRight = Math.min(hgWidth, visual.offsetLeft + visual.width);
    const hgRect = hgTrigger.getBoundingClientRect(); // 问号相对视口的位置。
    if (
      hgRect.bottom <= hgTop ||
      hgRect.top >= hgBottom ||
      hgRect.right <= visual.offsetLeft ||
      hgRect.left >= hgVisibleRight
    ) {
      this.hgClose();
      return;
    }

    const hgBelow = hgBottom - hgRect.bottom - hgAnchorGap - hgViewportInset; // 下方可用空间（px）。
    const hgAbove = hgRect.top - hgTop - hgAnchorGap - hgViewportInset; // 上方可用空间（px）。
    const hgPanelWidth = hgPanel.offsetWidth; // CSS 已根据视口限制气泡宽度。
    const hgOpenBelow =
      hgPanel.firstElementChild.scrollHeight + 2 <= hgBelow ||
      hgBelow >= hgAbove; // 先判断下方能否容纳正文和双侧边框。
    const hgLeft = Math.max(
      visual.offsetLeft + hgViewportInset,
      Math.min(
        hgRect.right - hgPanelWidth,
        hgVisibleRight - hgViewportInset - hgPanelWidth
      )
    );
    const hgArrow = Math.max(
      10,
      Math.min(hgRect.left + hgRect.width / 2 - hgLeft, hgPanelWidth - 10)
    ); // 箭头指向问号并避开圆角。
    hgPanel.style.left = `${hgLeft}px`;
    hgPanel.style.top = hgOpenBelow ? `${hgRect.bottom + hgAnchorGap}px` : "";
    hgPanel.style.bottom = hgOpenBelow
      ? ""
      : `${hgHeight - hgRect.top + hgAnchorGap}px`;
    hgPanel.style.setProperty(
      "--hg-help-popover-height",
      `${Math.max(0, (hgOpenBelow ? hgBelow : hgAbove) - 2)}px`
    );
    hgPanel.style.setProperty("--hg-help-popover-arrow", `${hgArrow}px`);
    hgPanel.dataset.placement = hgOpenBelow ? "below" : "above";
  };

  /** 仅复制调用方提供的示例；写入失败时保留可手动选中的文本。 */
  hgCopy = async () => {
    const { copyText } = this.props; // 本次明确点击时的示例，不读取其它页面数据。
    const hgPanel = this.hgPanelRef.current; // 用节点身份识别已关闭或改开的气泡。
    let hgNotice = "已复制示例。"; // 只有剪贴板写入成功才保留这条反馈。
    try {
      await navigator.clipboard.writeText(copyText);
    } catch {
      hgNotice = "无法自动复制，请选中示例后手动复制。";
    }
    if (
      hgPanel &&
      this.hgPanelRef.current === hgPanel &&
      this.props.copyText === copyText
    ) {
      this.setState({ hgCopyNotice: hgNotice });
    }
  };

  /** 挂到所在模态层或 body；原生 dialog 外的节点在模态期间不可交互。 */
  renderPopover() {
    const { title, description, example, copyText, copyLabel } = this.props;
    const { hgCopyNotice } = this.state;
    const hgHasDescription = description != null && description !== ""; // 没有正文时不生成无效 ARIA 引用。
    const hgPortalRoot =
      this.hgTriggerRef.current?.closest("dialog[open], [aria-modal=true]") ||
      document.body;
    return createPortal(
      <div
        id={this.hgPanelID}
        ref={this.hgPanelRef}
        className={styles.popover}
        role="dialog"
        tabIndex={-1}
        aria-labelledby={`${this.hgPanelID}-title`}
        aria-describedby={
          hgHasDescription ? `${this.hgPanelID}-description` : undefined
        }
        onClick={(hgEvent) => hgEvent.stopPropagation()}
        onPointerEnter={this.hgClearHoverTimer}
        onPointerLeave={this.hgHandleLeave}
      >
        <div className={styles.content}>
          <div className={styles.heading}>
            <strong id={`${this.hgPanelID}-title`}>{title}</strong>
            <button
              type="button"
              className={styles.trigger}
              aria-label="关闭说明"
              onClick={() => this.hgClose(true)}
            >
              ×
            </button>
          </div>
          {hgHasDescription && (
            <div id={`${this.hgPanelID}-description`}>{description}</div>
          )}
          {example != null && example !== "" && (
            <div className={styles.example}>示例：{example}</div>
          )}
          {copyText && (
            <div className={styles.example}>
              <pre>
                <code>{copyText}</code>
              </pre>
              <button
                type="button"
                className={styles.copyButton}
                onClick={this.hgCopy}
              >
                {copyLabel}
              </button>
              <p className={styles.copyNotice} role="status">
                {hgCopyNotice}
              </p>
            </div>
          )}
        </div>
      </div>,
      hgPortalRoot
    );
  }

  render() {
    const { title, children, gap, className } = this.props; // 原控件和问号各自可操作，不把按钮嵌在另一按钮内。
    const hgOpen = this.state.hgMode !== "closed"; // 关闭时不挂载浮层和复制控件。
    const hgTrigger = // 单独或成组使用时，都以同一个问号节点定位气泡。
      (
        <button
          ref={this.hgTriggerRef}
          type="button"
          className={`${styles.trigger} ${className}`}
          aria-label={`${title}说明`}
          aria-haspopup="dialog"
          aria-expanded={hgOpen}
          aria-controls={hgOpen ? this.hgPanelID : undefined}
          onPointerEnter={this.hgHandleEnter}
          onPointerLeave={this.hgHandleLeave}
          onClick={this.hgHandleClick}
        >
          ?
        </button>
      );
    return (
      <>
        {children == null ? (
          hgTrigger
        ) : (
          <span className={styles.group} style={{ columnGap: gap }}>
            {children}
            {hgTrigger}
          </span>
        )}
        {hgOpen && this.renderPopover()}
      </>
    );
  }
}

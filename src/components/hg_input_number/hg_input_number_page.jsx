/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-05-24
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-12-31
 * @FilePath: /MLC_React/src/components/hg_input_number/hg_input_number_page.jsx
 * @Description: 数字输入组件，兼容 antd InputNumber 主要 props；提供步进箭头与加减按钮两种样式
 */

import React from "react";
import styles from "./hg_input_number.module.css";

const HG_VARIANT_CLASS = {
  step: styles.step,
  buttons: styles.buttons,
};

/**
 * 数字输入组件，兼容 antd InputNumber 主要 props。
 * 支持 min、max、step、disabled、placeholder 等属性。
 * variant 决定外观：step 为「数字 + 可选单位 + 右侧上下箭头」，buttons 为「减号 + 数字 + 加号」且无外框。
 */
/** @extends {React.PureComponent<Partial<typeof HGInputNumberPage.defaultProps>>} */
class HGInputNumberPage extends React.PureComponent {
  static defaultProps = {
    /** 受控数值，默认 undefined 使用内部状态；清空可传 null。 @type {number|null|undefined} */
    value: undefined,
    /** 非受控初始数值，默认 undefined 由既有初始化逻辑留空。 @type {number|undefined} */
    defaultValue: undefined,
    /** 下限，默认 undefined 不限制。 @type {number|undefined} */
    min: undefined,
    /** 上限，默认 undefined 不限制。 @type {number|undefined} */
    max: undefined,
    /** 加减按钮步长，默认 1；单位与输入数值一致。 */
    step: 1,
    /** 变化返回数值或清空值，默认 undefined 不通知。 @type {Function|undefined} */
    onChange: undefined,
    /** 默认可编辑；true 禁用输入和加减按钮。 */
    disabled: false,
    /** 空值占位文案，默认 undefined。 @type {string|undefined} */
    placeholder: undefined,
    /** 外观样式，默认 step（右侧上下箭头）；buttons 为「减号 数字 加号」且无外框。 @type {'step'|'buttons'} */
    variant: "step",
    /** 数值后的单位文字，默认 undefined 不显示；仅 step 样式展示。 @type {React.ReactNode|undefined} */
    addonAfter: undefined,
    /** 输入框 DOM ID，可关联外部 label。 @type {string|undefined} */
    id: undefined,
    /** 输入框无障碍名称，默认 undefined 时读取 addonAfter 文字。 @type {string|undefined} */
    "aria-label": undefined,
    /** 根节点附加样式类，默认空字符串。 */
    className: "",
    /** 根节点行内样式，默认 undefined。 @type {React.CSSProperties|undefined} */
    style: undefined,
  };

  constructor(props) {
    super(props);
    this.inputRef = React.createRef();
    const hasValue = props.value !== undefined;
    this.state = {
      focused: false,
      innerValue: hasValue ? undefined : (props.defaultValue ?? ""),
    };
  }

  static getDerivedStateFromProps(nextProps) {
    if (nextProps.value !== undefined) {
      return { innerValue: nextProps.value };
    }
    return null;
  }

  /**
   * 获取当前值。
   * @returns {number|string} 当前数值。
   */
  getValue = () => {
    const { value } = this.props;
    if (value !== undefined) return value;
    return this.state.innerValue;
  };

  /**
   * 将值限制在 min/max 范围内。
   * @param {number} num - 原始数值。
   * @returns {number} 限制后的数值。
   */
  clampValue = (num) => {
    const { min, max } = this.props;
    if (min !== undefined && num < min) return min;
    if (max !== undefined && num > max) return max;
    return num;
  };

  /**
   * 触发 onChange 回调，同步内部状态。
   * @param {number|string} newVal - 新值。
   */
  triggerChange = (newVal) => {
    const { onChange, value } = this.props;
    if (value === undefined) {
      this.setState({ innerValue: newVal });
    }
    if (onChange) {
      onChange(newVal);
    }
  };

  /**
   * 处理输入变化，解析为数值。
   * @param {React.ChangeEvent} e - 输入事件。
   */
  handleChange = (e) => {
    const raw = e.target.value;
    if (raw === "" || raw === "-" || raw === ".") {
      this.triggerChange(raw);
      return;
    }
    const num = parseFloat(raw);
    if (!isNaN(num)) {
      this.triggerChange(num);
    }
  };

  /**
   * 失焦时将值 clamp 到合法范围。
   */
  handleBlur = () => {
    this.setState({ focused: false });
    const val = this.getValue();
    if (val !== "" && val !== undefined) {
      const num = parseFloat(val);
      if (!isNaN(num)) {
        const clamped = this.clampValue(num);
        if (clamped !== val) {
          this.triggerChange(clamped);
        }
      }
    }
  };

  /**
   * 读取用于步进的数值；空值按 0 参与计算，再由 clamp 收敛到下限。
   * @returns {number} 当前数值。
   */
  getStepBase = () => {
    return parseFloat(this.getValue()) || 0;
  };

  /**
   * 步进增加。
   */
  handleStepUp = () => {
    const { step = 1 } = this.props;
    this.triggerChange(this.clampValue(this.getStepBase() + step));
  };

  /**
   * 步进减少。
   */
  handleStepDown = () => {
    const { step = 1 } = this.props;
    this.triggerChange(this.clampValue(this.getStepBase() - step));
  };

  /**
   * 判断增加或减少按钮是否已到边界；到达后禁用，避免无意义的重复点击。
   * @param {1|-1} direction 步进方向，1 为增加，-1 为减少。
   * @returns {boolean} 已到边界时返回 true。
   */
  isAtLimit = (direction) => {
    const { min, max } = this.props;
    const raw = this.getValue();
    const current = this.getStepBase();
    // 空值时增加应落到下限而不是被禁用；减少在有下限时禁用，避免绕到 0 以下。
    if (raw === "" || raw === undefined || raw === null) {
      return direction < 0 && min !== undefined;
    }
    if (direction > 0) return max !== undefined && current >= max;
    return min !== undefined && current <= min;
  };

  /**
   * 渲染右侧上下箭头（step 样式）。
   * @returns {React.ReactNode} 步进按钮组。
   */
  renderControls = () => {
    const { disabled } = this.props;
    return (
      <div className={styles.controls}>
        <button
          className={styles.stepBtn}
          type="button"
          disabled={disabled || this.isAtLimit(1)}
          onClick={this.handleStepUp}
          aria-label="增加"
        >
          ▲
        </button>
        <button
          className={styles.stepBtn}
          type="button"
          disabled={disabled || this.isAtLimit(-1)}
          onClick={this.handleStepDown}
          aria-label="减少"
        >
          ▼
        </button>
      </div>
    );
  };

  /**
   * 渲染左右加减按钮（buttons 样式，无外框）。
   * @returns {{decrease: React.ReactNode, increase: React.ReactNode}} 两侧按钮。
   */
  renderSideButtons = () => {
    const { disabled } = this.props;
    const decrease = (
      <button
        key="decrease"
        className={styles.sideBtn}
        type="button"
        disabled={disabled || this.isAtLimit(-1)}
        onClick={this.handleStepDown}
        aria-label="减少"
      >
        −
      </button>
    );
    const increase = (
      <button
        key="increase"
        className={styles.sideBtn}
        type="button"
        disabled={disabled || this.isAtLimit(1)}
        onClick={this.handleStepUp}
        aria-label="增加"
      >
        ＋
      </button>
    );
    return { decrease, increase };
  };

  /**
   * 渲染数字输入框 DOM 结构。
   * 职责：按 variant 组装输入框、单位与步进控件。
   * 输入：placeholder、disabled、style、className、variant、addonAfter 等 props。
   * 输出：React 节点。
   * 约束：失焦时自动 clamp 到 min/max 范围；步进值由 step prop 控制。
   */
  render() {
    const {
      placeholder,
      disabled,
      style,
      className = "",
      variant = "step",
      addonAfter,
      id,
    } = this.props;
    const { focused } = this.state;
    const val = this.getValue();
    const ariaLabel = this.props["aria-label"];

    const wrapperClass = [
      styles.wrapper,
      HG_VARIANT_CLASS[variant] || HG_VARIANT_CLASS.step,
      focused ? styles.focused : "",
      disabled ? styles.disabled : "",
      className,
    ]
      .filter(Boolean)
      .join(" ");

    const hgInput = (
      <input
        ref={this.inputRef}
        id={id}
        className={styles.input}
        type="text"
        inputMode="decimal"
        value={val ?? ""}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel ?? (typeof addonAfter === "string" ? addonAfter : undefined)}
        onChange={this.handleChange}
        onFocus={() => this.setState({ focused: true })}
        onBlur={this.handleBlur}
      />
    );

    if (variant === "buttons") {
      const { decrease, increase } = this.renderSideButtons();
      return (
        <div className={wrapperClass} style={style} role="group">
          {decrease}
          {hgInput}
          {increase}
        </div>
      );
    }

    return (
      <div className={wrapperClass} style={style}>
        {hgInput}
        {addonAfter !== undefined && addonAfter !== null && addonAfter !== "" && (
          <span className={styles.unit}>{addonAfter}</span>
        )}
        {this.renderControls()}
      </div>
    );
  }
}

export default HGInputNumberPage;

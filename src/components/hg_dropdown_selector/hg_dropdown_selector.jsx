import React from "react";
import HGModalPage from "../hg_modal/hg_modal_page";
import { withResponsive } from "../../modules/hg_responsive/hg_responsive_hooks";
import styles from "./hg_dropdown_selector.module.css";

/**
 * 下拉选择框组件：支持单选/多选，点击展开列表，选中项显示在顶部。
 * @param {Object} props
 * @param {string} [props.id] 触发按钮 ID，供外部 label 关联。
 * @param {Array<{value: string|number, label: string, disabled?: boolean}>} props.options 可选项列表。
 * @param {string|number|Array<string|number>} props.value 当前选中值；保留选项原有类型。
 * @param {boolean} props.multiple 是否多选，默认 false。
 * @param {string} props.placeholder 未选中时的占位文案。
 * @param {boolean} props.disabled 是否禁用。
 * @param {Function} props.onChange 选中变化回调。
 */
/** @extends {React.Component<Partial<typeof HGDropdownSelector.defaultProps>>} */
class HGDropdownSelector extends React.Component {
  static defaultProps = {
    /** 触发按钮 ID；未传时不与外部标签建立关联。 @type {string|undefined} */
    id: undefined,
    /** 候选项，默认 []；disabled 为 true 的选项不可选。 @type {Array<{value: string|number, label: string, disabled?: boolean}>} */
    options: [],
    /** 受控选中值；undefined 未选择，若存在值为 "" 的选项则允许显式选中。 @type {string|number|Array<string|number>|undefined} */
    value: undefined,
    /** 默认单选；true 允许选择多个值。 */
    multiple: false,
    /** 未选择时的文案，默认“请选择”。 */
    placeholder: "请选择",
    /** 默认可展开；true 禁止展开选择框。 */
    disabled: false,
    /** 默认无清除入口；true 为单选提供独立清除按钮。 */
    allowClear: false,
    /** 根节点附加样式类；默认空字符串。 */
    className: "",
    /** 返回新选中值（多选为数组，清除为 undefined）；缺省不通知。 @type {((value: string|number|Array<string|number>|undefined) => void)|undefined} */
    onChange: undefined,
  };

  /**
   * 构造函数：初始化下拉展开状态。
   * @param {Object} props 组件属性。
   */
  constructor(props) {
    super(props);
    this.state = {
      open: false, // 初始收起；选项只在展开后进入键盘焦点顺序。
    };
    this.containerRef = React.createRef(); // 用于判断点击和焦点是否离开下拉。
    this.triggerRef = React.createRef(); // 键盘取消或完成单选后归还焦点。
    this.optionsRef = React.createRef(); // 选项可能 Portal 到手机弹窗，仍可用箭头键访问。
  }

  /**
   * 生命周期挂载：监听外部点击以关闭下拉。
   */
  componentDidMount() {
    document.addEventListener("pointerdown", this.handleOutsideClick);
  }

  /** 进入禁用状态时关闭列表，解禁后需要重新打开。 */
  componentDidUpdate() {
    if (this.props.disabled && this.state.open) {
      this.setState({ open: false });
    }
  }

  /**
   * 生命周期卸载：移除外部点击监听。
   */
  componentWillUnmount() {
    document.removeEventListener("pointerdown", this.handleOutsideClick);
  }

  /**
   * 处理外部点击：点击组件外部时关闭下拉。
   * @param {PointerEvent} event 鼠标或触控事件。
   */
  handleOutsideClick = (event) => {
    if (
      this.state.open &&
      !this.props.responsive &&
      this.containerRef.current &&
      !this.containerRef.current.contains(event.target)
    ) {
      this.setState({ open: false });
    }
  };

  /** Tab 移出组件后收起列表，组件内的焦点切换保持展开。 */
  handleBlur = (event) => {
    if (this.state.open && !this.props.responsive && !event.currentTarget.contains(event.relatedTarget)) {
      this.setState({ open: false });
    }
  };

  /** Escape 收起，方向键打开列表或在可选项之间移动焦点。 */
  handleKeyDown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (this.triggerRef.current?.matches(":disabled")) return;
      event.preventDefault();
      const offset = event.key === "ArrowDown" ? 1 : -1; // 用方向决定初始和相邻焦点。
      if (!this.state.open) {
        this.setState({ open: true }, () => this.focusOption(offset));
      } else {
        this.focusOption(offset);
      }
      return;
    }
    if (event.key !== "Escape" || !this.state.open) return;
    event.stopPropagation();
    this.triggerRef.current?.focus();
    this.setState({ open: false });
  };

  /** 忽略禁用选项；未进入列表时优先定位已选项。 */
  focusOption(offset) {
    const options = [...(this.optionsRef.current?.querySelectorAll(`.${styles.dropdownItem}:enabled`) || [])];
    const index = options.indexOf(document.activeElement);
    const target = index < 0
      ? options.find((option) => option.getAttribute("aria-pressed") === "true") ?? options.at(offset > 0 ? 0 : -1)
      : options[index + offset];
    target?.focus();
  }

  /**
   * 切换下拉展开/收起。
   * 约束：禁用状态下不响应。
   */
  toggleDropdown = () => {
    if (this.props.disabled || this.triggerRef.current?.matches(":disabled")) return;
    this.setState((prev) => ({ open: !prev.open }));
  };

  /**
   * 处理选项点击。
   * @param {string|number} optionValue 被点击的选项值。
   * 约束：多选模式切换选中状态，单选模式直接选中并关闭。
   */
  handleOptionClick = (optionValue) => {
    const {
      value, // 当前受控选择。
      multiple, // 决定返回单个值还是按选择顺序排列的数组。
      onChange, // 由父组件保存新的选择。
      disabled, // 提交等禁用期间忽略选择。
    } = this.props;
    if (disabled || !onChange) return;

    if (multiple) {
      const currentValues = Array.isArray(value) ? value : []; // 保留其他角色或选项的选择顺序。
      if (currentValues.includes(optionValue)) {
        onChange(currentValues.filter((v) => v !== optionValue));
      } else {
        onChange([...currentValues, optionValue]);
      }
    } else {
      this.triggerRef.current?.focus();
      this.setState({ open: false });
      onChange(optionValue);
    }
  };

  /** 清除单选并把焦点交还给触发按钮，调用方保存清空后的值。 */
  handleClear = () => {
    this.triggerRef.current?.focus();
    this.setState({ open: false });
    this.props.onChange?.(undefined);
  };

  /**
   * 判断某个选项是否被选中。
   * @param {string|number} optionValue 选项值。
   * @returns {boolean} 是否选中。
   */
  isSelected = (optionValue) => {
    const { value, multiple } = this.props;
    if (multiple) {
      return Array.isArray(value) && value.includes(optionValue);
    }
    return value === optionValue;
  };

  /**
   * 获取顶部显示文案。
   * @returns {string} 已选内容文案或占位符。
   */
  getDisplayText = () => {
    const { value, multiple, options, placeholder } = this.props;
    if (multiple) {
      const currentValues = Array.isArray(value) ? value : [];
      if (currentValues.length === 0) return placeholder || "请选择";
      return currentValues
        .map((v) => {
          const opt = options.find((o) => o.value === v);
          return opt ? opt.label : v;
        })
        .join("、");
    }
    const opt = options.find((o) => o.value === value);
    return opt?.label ?? (value === "" || value == null ? placeholder || "请选择" : value);
  };

  /**
   * 渲染下拉选项列表。
   * @returns {React.ReactNode} 选项列表 JSX。
   */
  renderOptions = (hgMobile) => {
    const { options } = this.props;

    return (
      <div ref={this.optionsRef} className={hgMobile ? styles.sheetOptions : styles.dropdownList}>
        {options.map((option) => {
          const selected = this.isSelected(option.value); // 同时驱动选中样式与读屏状态。
          return (
            <button
              type="button"
              key={option.value}
              disabled={option.disabled}
              className={`${styles.dropdownItem} ${selected ? styles.dropdownItemActive : ""}`}
              aria-pressed={selected}
              // 点击时保留已有焦点，避免部分浏览器在选项点击前因失焦收起。
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => this.handleOptionClick(option.value)}
            >
              <span>{option.label}</span>
              {selected && (
                <span className={styles.checkIcon} aria-hidden="true">
                  ✓
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  };

  /** 手机选项移入可滚动底栏，多选保留显式完成入口。 */
  renderSheet = () => (
    <HGModalPage visible title={this.props.placeholder} returnFocus={this.triggerRef.current}
      onClose={() => this.setState({ open: false })}
      onOk={this.props.multiple ? () => this.setState({ open: false }) : undefined} okText="完成">
      {this.renderOptions(true)}
    </HGModalPage>
  );

  /**
   * 组件主渲染：顶部选择框 + 下拉列表。
   * @returns {React.ReactNode} 下拉选择器 JSX。
   */
  render() {
    const {
      disabled, // 禁用由原生按钮执行，也避免展示选项。
      id, // 与外部字段标签关联；缺省时按钮使用自己的文字作为名称。
      className, // 调用方的宽度及布局。
      allowClear, multiple, value, onChange, // 仅可编辑的单选显示清除。
    } = this.props;
    const open = this.state.open && !disabled; // 禁用当次渲染即收起列表。
    const valueId = id ? `${id}-value` : undefined; // 将当前值作为带标签按钮的读屏描述。
    const showClear = allowClear && !multiple && value != null && !disabled && Boolean(onChange);
    const hgMobile = this.props.responsive; // 窄屏切换展示容器；选择值仍由调用方持有。

    return (
      <div
        className={`${styles.container} ${className || ""}`}
        ref={this.containerRef}
        onBlur={this.handleBlur}
        onKeyDown={this.handleKeyDown}
      >
        <button
          type="button"
          id={id}
          ref={this.triggerRef}
          className={`${styles.selector} ${open ? styles.selectorOpen : ""} ${showClear ? styles.selectorClearable : ""}`}
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup={hgMobile ? "dialog" : undefined}
          aria-describedby={valueId}
          onClick={this.toggleDropdown}
        >
          <span id={valueId} className={styles.displayText}>
            {this.getDisplayText()}
          </span>
          <span
            className={`${styles.arrow} ${open ? styles.arrowUp : ""}`}
            aria-hidden="true"
          >
            ▾
          </span>
        </button>
        {showClear && (
          <button type="button" className={styles.clearButton} aria-label="清除选择" onClick={this.handleClear}>
            ×
          </button>
        )}
        {open && (hgMobile ? this.renderSheet() : this.renderOptions(false))}
      </div>
    );
  }
}

const HGResponsiveDropdownSelector = withResponsive(HGDropdownSelector, (snapshot) => snapshot.isMobile);
export default HGResponsiveDropdownSelector;

import React from "react";
import styles from "./hg_empty_state.module.css";

/**
 * 通用空态占位图。
 * 职责：在列表、表格等无数据时展示统一的插图与提示文案，替代裸文本占位。
 * 输入：text（提示文案）、description（可选副文案）、className（附加样式类）。
 */
/** @extends {React.PureComponent<Partial<typeof HGEmptyState.defaultProps>>} */
class HGEmptyState extends React.PureComponent {
  static defaultProps = {
    /** 主提示文案，默认“暂无数据”。 */
    text: "暂无数据",
    /** 可选副文案，默认空字符串不显示；用于补充说明或引导操作。 */
    description: "",
    /** 附加样式类，默认空字符串。 */
    className: "",
  };

  render() {
    const { text, description = "", className = "" } = this.props;
    const wrapperClass = [styles.empty, className].filter(Boolean).join(" ");
    return (
      <div className={wrapperClass}>
        <svg
          className={styles.illustration}
          viewBox="0 0 120 120"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* 底板托盘：柔和的圆角容器，暗示空箱体 */}
          <rect x="24" y="42" width="72" height="52" rx="8" fill="#eef2f8" />
          <rect x="24" y="42" width="72" height="14" rx="8" fill="#dfe6f0" />
          {/* 箱内两条占位横线，表达“没有内容” */}
          <rect x="34" y="66" width="34" height="6" rx="3" fill="#cfd8e6" />
          <rect x="34" y="78" width="22" height="6" rx="3" fill="#dfe6f0" />
          {/* 顶部放大镜与圆点，暗示“暂无记录” */}
          <circle cx="78" cy="70" r="13" fill="#c8d4e6" />
          <circle cx="78" cy="70" r="6" fill="#eef2f8" />
          <circle cx="70" cy="30" r="4" fill="#dfe6f0" />
          <circle cx="84" cy="24" r="3" fill="#cfd8e6" />
        </svg>
        <p className={styles.text}>{text}</p>
        {description && <p className={styles.description}>{description}</p>}
      </div>
    );
  }
}

export default HGEmptyState;

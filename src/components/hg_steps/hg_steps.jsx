import React from "react";
import styles from "./hg_steps.module.css";

/**
 * @typedef {Object} HGStepItem
 * @property {React.Key} [key] 步骤标识；缺省使用固定流程中的下标。
 * @property {React.ReactNode} title 步骤标题。
 * @property {React.ReactNode} [content] 标题下方的补充信息，例如未通过的校验状态。
 * @property {"wait"|"process"|"finish"|"error"} [status] 覆盖由 current 推导的显示状态。
 * @property {boolean} [disabled=false] 禁用本步骤点击。
 * @property {string} [tooltip] 控件提示，例如切回此步骤的影响。
 */

/**
 * @typedef {Object} HGStepsProps
 * @property {HGStepItem[]} [items=[]] 按流程顺序提供的步骤。
 * @property {number} [current=0] 当前步骤的从 0 开始的下标，由调用方控制。
 * @property {(index: number) => void} [onChange] 传入后可点击其它步骤；收到的是目标步骤下标。
 * @property {"horizontal"|"vertical"} [orientation="horizontal"] 步骤和连接线的默认方向。
 * @property {boolean} [disabled=false] 禁用全部步骤点击，保留进度显示。
 * @property {string} [ariaLabel="步骤"] 导航对辅助技术显示的名称。
 * @property {string} [className] 附加到导航容器的样式类。
 */

/**
 * 用数字节点、连接线及完成/进行中/待办/错误状态展示流程；点击只通知调用方。
 * @param {HGStepsProps} props 步骤列表、受控位置及可选点击回调。
 */
export default function HGSteps({
  items = [],
  current = 0,
  onChange,
  orientation = "horizontal",
  disabled = false,
  ariaLabel = "步骤",
  className,
}) {
  const hgClickable = typeof onChange === "function"; // 展示模式没有按钮或多余焦点。
  const HGControl = hgClickable ? "button" : "span";
  return (
    <nav className={[styles.root, className].filter(Boolean).join(" ")} aria-label={ariaLabel}>
      <ol className={styles.items} data-orientation={orientation}>
        {items.map((hgItem, hgIndex) => {
          const hgCurrent = hgIndex === current; // 当前步骤独立于状态覆盖，校验失败时仍能标识当前位置。
          const hgStatus = hgItem.status ?? (hgCurrent ? "process" : hgIndex < current ? "finish" : "wait");
          const hgAction = hgClickable ? {
            type: "button",
            disabled: disabled || hgItem.disabled,
            onClick: () => {
              if (!hgCurrent) onChange(hgIndex);
            },
          } : {};
          return (
            <li key={hgItem.key ?? hgIndex} className={styles.item} data-status={hgStatus}>
              <HGControl
                {...hgAction}
                className={styles.control}
                aria-current={hgCurrent ? "step" : undefined}
                title={hgItem.tooltip}
              >
                <span className={styles.marker} aria-hidden="true">
                  {hgStatus === "finish" ? "✓" : hgStatus === "error" ? "!" : hgIndex + 1}
                </span>
                <span className={styles.label}>
                  <span className={styles.title}>{hgItem.title}</span>
                  {hgItem.content != null && <span className={styles.detail}>{hgItem.content}</span>}
                </span>
              </HGControl>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}


/*
 * @Description: 标题在左、筛选/输入/搜索控件在右的一行工具条；整行按文案总宽收缩，不铺满父级。
 */

import React from "react";
import styles from "./hg_filter_bar.module.css";

/**
 * @typedef {object} HGFilterBarProps
 * @property {string} [title=""] 左侧标题文案；空字符串时不渲染标题节点。
 * @property {string} [htmlFor] 标题关联的控件 id；传入时标题渲染为 label，点击标题聚焦对应控件。
 * @property {(event: React.FormEvent<HTMLFormElement>) => void} [onSubmit] 传入时整行渲染为 form，回车可提交；缺省渲染为 div。
 * @property {string} [className=""] 根节点附加样式类，用于调用方补充间距等布局。
 * @property {React.ReactNode} [children] 右侧筛选、输入与搜索控件。
 */

/**
 * 标题在左、控件在右的单行工具条。
 * 职责：统一「标题 + 控件」的行内排布与控件外观，不持有任何业务状态，也不触发查询。
 * 约束：整行宽度取标题与控件的文案总宽（fit-content），不随父级宽度拉伸；空间不足时控件换行。
 * 数据、筛选值与提交动作全部由调用方持有，组件只负责展示与转发原生事件。
 *
 * @example
 * <HGFilterBar title="订单状态" htmlFor="hg-order-status">
 *   <HGDropdownSelector id="hg-order-status" value={status} options={options} onChange={onStatus} />
 * </HGFilterBar>
 * @extends {React.Component<HGFilterBarProps>}
 */
export default class HGFilterBar extends React.Component {
  /** 可选属性默认值；仅省略或传 undefined 时采用。 */
  static defaultProps = {
    /** 左侧标题文案，默认空字符串不渲染标题。 @type {string} */
    title: "",
    /** 标题关联的控件 id，默认 undefined 渲染为纯文本标题。 @type {string|undefined} */
    htmlFor: undefined,
    /** 表单提交回调，默认 undefined 渲染为 div；传入后整行为 form。 @type {((event: React.FormEvent<HTMLFormElement>) => void)|undefined} */
    onSubmit: undefined,
    /** 根节点附加样式类，默认空字符串。 */
    className: "",
    /** 右侧控件节点，默认 undefined 不渲染内容。 @type {React.ReactNode} */
    children: undefined,
  };

  /**
   * 渲染左侧标题；关联控件 id 时使用 label，便于点击标题聚焦控件。
   * @returns {React.ReactNode} 标题节点或 null。
   */
  renderTitle() {
    const { title, htmlFor } = this.props;
    if (!title) return null;
    return htmlFor ? (
      <label className={styles.title} htmlFor={htmlFor}>
        {title}
      </label>
    ) : (
      <span className={styles.title}>{title}</span>
    );
  }

  /**
   * 渲染工具条：标题在左，控件容器在右。
   * @returns {React.ReactNode} 工具条 JSX。
   */
  render() {
    const { onSubmit, className, children } = this.props;
    const Tag = onSubmit ? "form" : "div"; // 需要回车提交时由调用方传入 onSubmit。
    return (
      <Tag
        className={[styles.bar, className].filter(Boolean).join(" ")}
        onSubmit={onSubmit}
      >
        {this.renderTitle()}
        <div className={styles.controls}>{children}</div>
      </Tag>
    );
  }
}

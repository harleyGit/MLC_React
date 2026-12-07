import React from "react";
import { Link } from "react-router-dom";
import HGProductInformation from "./hg_product_information.jsx";
import HGProductMedia from "./hg_product_media.jsx";
import styles from "./hg_product_cell.module.css";

const hgManagementCardSizes = "auto, (max-width: 560px) 100vw, (max-width: 840px) 50vw, 320px"; // 管理卡片使用大图；不支持 auto 的浏览器按常用卡宽估算。

/**
 * 统一商品卡片；所有状态、操作资格、确认及网络请求由业务页面持有。
 * @extends {React.PureComponent<Partial<typeof HGProductCell.defaultProps>>}
 */
export default class HGProductCell extends React.PureComponent {
  static defaultProps = {
    /** 展示模型；缺省 null 不渲染。 @type {import("./hg_product_cell_contract.js").HGProductPresentation|null} */
    product: null,
    /** 默认 grid；management 展示管理信息及授权操作，图片保持完整；masonry 展示策略与 grid 相同。 @type {import("./hg_product_cell_contract.js").HGProductMode} */
    mode: "grid",
    /** 仅控制 Cell 内部图文布局，row 为条状、card 为上图下文。缺省 management 使用 row，其它场景使用 card。 @type {import("./hg_product_cell_contract.js").HGProductCellLayout|undefined} */
    layout: undefined,
    /** 默认原生懒加载；true 用于少量关键主图。 */
    priority: false,
    /** 默认 null，不允许编辑、待审查询或归档；只接受各字段明确为 true。 @type {import("./hg_product_cell_contract.js").HGProductPermissions|null} */
    permissions: null,
    /** 写操作期间统一锁住内置管理操作；默认 false。不更改按钮的可见权限。 */
    busy: false,
    /** 默认无详情链接；传入内部路由后，图片/标题使用链接（优先于 onOpen）。 @type {import("react-router-dom").To|undefined} */
    to: undefined,
    /** 无 to 时触发，参数仅为商品 ID；缺省主图及标题为非交互展示。 @type {import("./hg_product_cell_contract.js").HGProductAction|undefined} */
    onOpen: undefined,
    /** 管理编辑内部路由；默认 undefined，优先级高于 onEdit，仍须 permissions.edit。 @type {import("react-router-dom").To|undefined} */
    editTo: undefined,
    /** 无 editTo 时触发；缺省无编辑回调。 @type {import("./hg_product_cell_contract.js").HGProductAction|undefined} */
    onEdit: undefined,
    /** 管理端查看待审图片的回调；缺省无该按钮。 @type {import("./hg_product_cell_contract.js").HGProductAction|undefined} */
    onReview: undefined,
    /** 管理端归档回调，页面负责二次确认和同步防重；缺省无归档按钮。 @type {import("./hg_product_cell_contract.js").HGProductAction|undefined} */
    onArchive: undefined,
    /** 编辑操作文案，默认“编辑资料”；平台草稿可覆盖。 */
    editLabel: "编辑资料",
    /** 归档操作文案，默认“归档商品”。 */
    archiveLabel: "归档商品",
    /** 编辑有额外业务约束时置灰，例如尚有待提交的补图；默认 false。 */
    editDisabled: false,
    /** 归档有额外业务约束时置灰，例如待确认的创建请求；默认 false。 */
    archiveDisabled: false,
    /** 额外管理操作节点，位于编辑和待审操作之间；缺省不渲染，由页面负责授权和防重。 @type {React.ReactNode} */
    actions: null,
    /** 消费侧规格等扩展内容；缺省不渲染，仅 grid/masonry 使用。 @type {React.ReactNode} */
    children: null,
  };

  /** 详情区域保留链接原生语义；使用回调的页面可用 Enter/Space 打开。 */
  renderOpen(hgContent, hgClassName, hgLabel) {
    const { product, to, onOpen } = this.props;
    if (to) return <Link to={to} className={hgClassName} aria-label={hgLabel}>{hgContent}</Link>;
    if (onOpen && product.productId) {
      return <button type="button" className={hgClassName} aria-label={hgLabel} onClick={() => onOpen(product.productId)}>{hgContent}</button>;
    }
    return hgContent;
  }

  /** 管理操作默认拒绝；只有页面批准且提供行为时才创建可交互元素。 */
  renderActions() {
    const { product, permissions, editTo, onEdit, onReview, onArchive, editLabel, archiveLabel, editDisabled, archiveDisabled, busy, actions } = this.props;
    const hgId = product.productId; // 空 ID 不能调用管理操作；页面以业务主键定位当前记录。
    const hgEdit = hgId && permissions?.edit === true && (editTo || onEdit); // 支持原生路由与页内编辑。
    const hgReview = hgId && permissions?.review === true && onReview; // 待审入口不意味着可审批。
    const hgArchive = hgId && permissions?.archive === true && onArchive; // 权限允许仍要求页面确认。
    if (!hgEdit && !hgReview && !hgArchive && !actions) return null;
    return (
      <div className={styles.actions}>
        {hgEdit && (editTo && !busy && !editDisabled
          ? <Link className={styles.action} to={editTo}>{editLabel}</Link>
          : <button type="button" className={styles.action} disabled={busy || editDisabled}
              onClick={busy || editDisabled ? undefined : () => onEdit?.(hgId)}>{editLabel}</button>)}
        {actions}
        {hgReview && <button type="button" className={styles.action} disabled={busy}
          onClick={busy ? undefined : () => onReview(hgId)}>查看待审图片</button>}
        {hgArchive && <button type="button" className={`${styles.action} ${styles.danger}`} disabled={busy || archiveDisabled}
          onClick={busy || archiveDisabled ? undefined : () => onArchive(hgId)}>{archiveLabel}</button>}
      </div>
    );
  }

  render() {
    const { product, mode, layout, priority, to, onOpen, children } = this.props;
    if (!product) return null;
    const hgManagement = mode === "management"; // 业务模式单独决定管理信息、操作与图片适配。
    const hgRow = layout === "row" || (layout !== "card" && hgManagement); // 管理条目保留默认横排，并允许显式改成卡片。
    const hgCanOpen = Boolean(to || (onOpen && product.productId)); // 不为无操作元素创建多余的焦点。
    const hgMedia = <HGProductMedia image={product.image} alt={`${product.title} 主图`} mode={mode}
      priority={priority} sizes={hgManagement && !hgRow ? hgManagementCardSizes : undefined} />;
    return (
      <article className={`${styles.cell} ${hgRow ? styles.rowCell : styles.gridCell} ${hgManagement ? styles.management : ""}`}>
        <div className={styles.main}>
          {this.renderOpen(hgMedia, styles.mediaLink, `查看 ${product.title} 的详情`)}
          <HGProductInformation product={product} management={hgManagement}
            titleContent={hgCanOpen ? this.renderOpen(product.title, styles.titleLink) : null} />
        </div>
        {hgManagement ? this.renderActions() : children && <div className={styles.extra}>{children}</div>}
      </article>
    );
  }
}

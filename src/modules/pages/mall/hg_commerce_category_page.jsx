import React from "react";
import { Link } from "react-router-dom";
import HGIconPage from "../../../components/hg_icon/hg_icon_page";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import HGTablePage from "../../../components/hg_table/hg_table_page";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import { HGIAMContext } from "../../iam/hg_iam_provider.jsx";
import { hgEvaluateAccess } from "../../iam/hg_access_evaluator.js";
import { HG_PERMISSIONS } from "../../iam/hg_permission_codes.js";
import HGCommerceShopCategories from "./hg_commerce_shop_categories.jsx";
import HGCommerceVM from "./hg_commerce_vm.js";
import HGMallVM from "./hg_mall_vm.js";
import styles from "./hg_merchant_center.module.css";

// 类目层级编码对应展示文案；服务端约束 1-5。
const HG_CATEGORY_DEPTH_LABELS = {
  1: "一级",
  2: "二级",
  3: "三级",
  4: "四级",
  5: "五级",
};

/** 类目原图不存在或失效时，使用原来的 72×72 缺图占位；换地址时由 key 重置。 */
class HGCategoryImage extends React.PureComponent {
  state = { hgFailed: false }; // 只记录当前 URL 是否失败，不写回类目资料。

  render() {
    const { hgURL } = this.props; // 已正规化的类目图 URL；空字符串没有图片源。
    if (hgURL && !this.state.hgFailed) {
      return <img className={styles.editThumb} src={hgURL} alt="类目图片" loading="lazy"
        onError={() => this.setState({ hgFailed: true })} />;
    }
    return (
      <span className={styles.categoryImagePlaceholder} role="img" aria-label="类目图片不可用">
        <HGIconPage type="image-broken" className={styles.categoryImagePlaceholderIcon} />
      </span>
    );
  }
}

/**
 * 平台普通类目管理列表页（运维管理「商城 → 商品类目」子菜单内容）。
 * 职责：按父子关系展示平台普通类目；审核员可进入新建、编辑、删除和属性模板的独立页面。
 * 约束：数据来自管理员类目接口，受监管或已禁用类目不在本页；读写权限由服务端最终校验。
 */
export default class HGCommerceCategoryPage extends React.Component {
  static contextType = HGIAMContext;

  state = {
    hgCategories: [], // 服务端返回的启用普通类目平铺列表；空表示尚无类目或当前无权限。
    hgCanReview: false, // 现有商城审核权限接口结果；无权限不展示管理入口。
    hgLoading: true, // 首次加载状态，避免误显示空表。
    hgError: "", // 最近一次失败提示；空表示无错误。
    hgPageCurrent: 1, // 按根节点前端分页；完整树从服务端有界分页读取。
    hgPageSize: 10, // 每页条数；随分页器 showSizeChanger 变化。
    hgExpandedIds: [], // 已展开的父类目 ID；默认空数组表示全部收起（含二级及更深层级），重新加载后复位。
    hgShopPolicyOpen: false, // 店铺经营名单不默认读取或写入。
  };

  hgMounted = false; // 卸载后丢弃过期请求结果。

  componentDidMount() {
    this.hgMounted = true;
    this.hgLoad();
  }

  componentWillUnmount() {
    this.hgMounted = false;
  }

  hgCanReadTemplate = () => hgEvaluateAccess(this.context?.snapshot, { permission: HG_PERMISSIONS.MALL_TEMPLATE_READ }).allowed;

  /** 类目运营与模板运营共用树；服务端分别核验读、类目维护和模板操作权限。 */
  hgLoad = async () => {
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgAccess = await HGMallVM.reviewAccess(); // 平台管理入口的服务端权限结果。
      if (!hgAccess?.canReview && !this.hgCanReadTemplate()) {
        if (this.hgMounted)
          this.setState({
            hgCategories: [],
            hgCanReview: false,
            hgError: "需要 mall:merchant:review 或 mall:template:read 权限才能查看平台类目",
          });
        return;
      }
      const hgCategories = await HGCommerceVM.adminCategoryTree(); // 平台目录包含导航及受监管类目。
      if (!this.hgMounted) return;
      this.setState({
        hgCategories: hgCategories || [],
        hgCanReview: Boolean(hgAccess?.canReview),
        hgPageCurrent: 1, // 重新加载后回到第一页，避免旧页码超出新数据范围导致空页。
        hgExpandedIds: [], // 重新加载后全部收起，只展示一级类目。
      });
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({ hgError: hgError?.message || "类目列表加载失败" });
    } finally {
      if (this.hgMounted) this.setState({ hgLoading: false });
    }
  };

  /**
   * 分页变更回调：HGTablePage 的分页器只负责 UI 与回调，数据切片由本页完成。
   * 约束：切换每页条数时 HGTablePage 会回传 current=1，无需本页额外归位。
   * @param {{current: number, pageSize: number}} hgPagination 最新分页状态
   */
  hgHandleTableChange = ({ current, pageSize }) => {
    this.setState({ hgPageCurrent: current, hgPageSize: pageSize });
  };

  /** 构造独立树节点，不改动管理接口的平铺契约；缺失父节点时保留孤儿为根节点。 */
  hgCategoryRoots = () => {
    const hgNodes = new Map(); // 业务 ID 到展示节点；节点只在本次计算中使用。
    const hgRoots = []; // 一级类目及父节点缺失的类目；分页只针对这些根节点。
    this.state.hgCategories.forEach((hgItem) => {
      hgNodes.set(hgItem.categoryId, { hgItem, hgChildren: [] });
    });
    hgNodes.forEach((hgNode) => {
      const hgParent = hgNodes.get(hgNode.hgItem.parentId); // 上级缺失时不丢弃该类目。
      if (hgParent && hgParent !== hgNode) hgParent.hgChildren.push(hgNode);
      else hgRoots.push(hgNode);
    });
    return hgRoots;
  };

  /** 以根节点为分页单位生成可见行；子类目仅在父类目被展开后追加，父子行共享根节点的斑马纹组序号。 */
  hgCurrentPageCategories = (hgRoots = this.hgCategoryRoots()) => {
    const { hgPageCurrent, hgPageSize, hgExpandedIds } = this.state;
    const hgMaxPage = Math.max(1, Math.ceil(hgRoots.length / hgPageSize)); // 空列表仍保留第一页。
    const hgSafeCurrent = Math.min(hgPageCurrent, hgMaxPage); // 数据刷新时避免空页。
    const hgStart = (hgSafeCurrent - 1) * hgPageSize; // 当前页根节点起始偏移。
    const hgRows = []; // 展平后供 HGTablePage 渲染的当前页可见行。
    const hgAppend = (hgNode, hgLevel, hgGroupIndex) => {
      hgRows.push({
        ...hgNode.hgItem,
        hgTreeLevel: hgLevel,
        hgHasChildren: hgNode.hgChildren.length > 0,
        hgStripeGroupIndex: hgGroupIndex,
      });
      if (hgExpandedIds.includes(hgNode.hgItem.categoryId)) {
        hgNode.hgChildren.forEach((hgChild) =>
          hgAppend(hgChild, hgLevel + 1, hgGroupIndex)
        );
      }
    };
    hgRoots
      .slice(hgStart, hgStart + hgPageSize)
      .forEach((hgRoot, hgIndex) => hgAppend(hgRoot, 0, hgStart + hgIndex));
    return hgRows;
  };

  /** 表格行按根类目序号交替着色，所有层级的子类目沿用父级底色。 */
  hgStripeIndex = (hgCategory) => hgCategory.hgStripeGroupIndex;

  /** 只切换当前父类目的可见子行，保持其他父类目及分页状态不变。 */
  hgToggleCategory = (hgID) => {
    this.setState((hgState) => ({
      hgExpandedIds: hgState.hgExpandedIds.includes(hgID)
        ? hgState.hgExpandedIds.filter((hgItem) => hgItem !== hgID)
        : [...hgState.hgExpandedIds, hgID],
    }));
  };

  /** 首列展示带层级缩进的 ID；长 ID 按列宽换行。 */
  renderCategoryId(hgID, hgCategory) {
    return (
      <span
        className={styles.categoryTreeCell}
        style={{ paddingLeft: hgCategory.hgTreeLevel * 20 }}
      >
        {hgID}
      </span>
    );
  }

  /** 只为有子类目的行提供行尾按钮；收起与展开保持同一行尾位置。 */
  renderCategoryToggle = (hgCategory) => {
    if (!hgCategory.hgHasChildren) return null;
    const hgExpanded = this.state.hgExpandedIds.includes(
      hgCategory.categoryId
    ); // 当前父类目是否已展开；未展开时子行不渲染。
    return (
      <button
        type="button"
        className={styles.categoryTreeToggle}
        aria-label={`${hgExpanded ? "收起" : "展开"}类目 ${hgCategory.name}`}
        aria-expanded={hgExpanded}
        onClick={() => this.hgToggleCategory(hgCategory.categoryId)}
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d={hgExpanded ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} />
        </svg>
      </button>
    );
  };

  /** 行内操作独立判断类目维护和模板读取权限。 */
  renderActions(hgCategory) {
    const hgCanReadTemplate = this.hgCanReadTemplate();
    if (!this.state.hgCanReview && !hgCanReadTemplate)
      return <span className={styles.fieldHint}>—</span>;
    const hgCategoryID = encodeURIComponent(hgCategory.categoryId); // 路由段仅包含编码后的业务 ID。
    return (
      <div className={`${styles.actions} ${styles.categoryActions}`}>
        {this.state.hgCanReview && <><Link
          className={styles.btnGhost}
          to={ROUTE_PATH.COMMERCE_CATEGORY_EDIT.replace(
            ":categoryId",
            hgCategoryID
          )}
        >
          编辑
        </Link>
        <Link
          className={styles.btnDanger}
          to={ROUTE_PATH.COMMERCE_CATEGORY_DELETE.replace(
            ":categoryId",
            hgCategoryID
          )}
        >
          删除
        </Link></>}
        {hgCanReadTemplate && <Link
          className={styles.btnGhost}
          to={ROUTE_PATH.COMMERCE_CATEGORY_TEMPLATE.replace(
            ":categoryId",
            hgCategoryID
          )}
        >
          属性模板
        </Link>}
      </div>
    );
  }

  /**
   * 类目列由内容撑宽；操作列保持单行，容器不足时由表格横向滚动。
   * @returns {import("../../../components/hg_table/hg_table_contract.js").HGTableColumn[]}
   */
  hgColumns = () => [
    {
      title: "类目 ID",
      dataIndex: "categoryId",
      render: (hgID, hgCategory) => this.renderCategoryId(hgID, hgCategory),
    },
    {
      title: "类目名称",
      dataIndex: "name",
      render: (hgName, hgItem) => (
        <>
          {hgName}
          {hgItem.regulated
            ? " · 需资质"
            : hgItem.navigationOnly
            ? " · 仅导航"
            : ""}
        </>
      ),
    },
    {
      title: "类目图片",
      dataIndex: "imageURL",
      render: (hgURL) => <HGCategoryImage key={hgURL || ""} hgURL={hgURL ? normalizeVideoCoverUrl(hgURL) : ""} />,
    },
    {
      title: "层级",
      dataIndex: "depth",
      render: (hgDepth) =>
        HG_CATEGORY_DEPTH_LABELS[hgDepth] || `未知(${String(hgDepth)})`,
    },
    {
      title: "操作",
      dataIndex: "hgActions",
      align: "center",
      render: (_, hgCategory) => this.renderActions(hgCategory),
    },
  ];

  /** 面板右上角的管理入口；仅审核员可见，避免无权限用户进入必然失败的表单页。 */
  renderToolbar() {
    if (!this.state.hgCanReview) return null;
    return (
      <div className={`${styles.actions} ${styles.categoryToolbar}`}>
        <button
          type="button"
          className={styles.btnGhost}
          onClick={() => this.setState({ hgShopPolicyOpen: true })}
        >
          店铺经营类目
        </button>
        <Link className={styles.btn} to={ROUTE_PATH.COMMERCE_CATEGORY_CREATE}>
          新建普通类目
        </Link>
      </div>
    );
  }

  /** 列宽交给表格计算，分页仅统计根类目。 */
  renderCategoryList() {
    const { hgLoading, hgPageCurrent, hgPageSize } = this.state; // 当前列表的加载状态及根节点分页参数。
    const hgRoots = this.hgCategoryRoots(); // 根节点总数用于分页；展开的子行不额外占分页名额。
    return (
      <section className={`${styles.panel} ${styles.categoryPanel}`}>
        <div className={`${styles.head} ${styles.categoryHead}`}>
          <h2>普通类目管理</h2>
          {this.renderToolbar()}
        </div>
        <p className={styles.desc}>
          点击箭头展开或收起子类目。需资质、仅导航的类目不开放人民币发布；已停用类目的
          ID 保留。
        </p>
        <HGTablePage
          columns={this.hgColumns()}
          dataSource={this.hgCurrentPageCategories(hgRoots)}
          getRowStripeIndex={this.hgStripeIndex}
          renderRowAction={this.renderCategoryToggle}
          rowHover={false}
          rowKey="categoryId"
          loading={hgLoading}
          pagination={{
            current: hgPageCurrent,
            pageSize: hgPageSize,
            total: hgRoots.length,
            showSizeChanger: true,
          }}
          onChange={this.hgHandleTableChange}
        />
      </section>
    );
  }

  render() {
    const { hgError, hgShopPolicyOpen } = this.state; // 列表错误及店铺经营类目面板的可见状态。
    return (
      <main className={styles.page} aria-label="平台普通类目管理">
        {hgError && (
          <p role="alert" className={styles.errorBar}>
            {hgError}
          </p>
        )}
        {hgShopPolicyOpen && (
          <HGCommerceShopCategories
            hgOnClose={() => this.setState({ hgShopPolicyOpen: false })}
          />
        )}
        {this.renderCategoryList()}
      </main>
    );
  }
}

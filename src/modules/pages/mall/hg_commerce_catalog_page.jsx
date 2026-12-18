import React from "react";
import { Link } from "react-router-dom";
import HGCollectionView from "../../../components/hg_collection_view/hg_collection_view.jsx";
import { HG_COLLECTION_LAYOUT } from "../../../components/hg_collection_view/hg_collection_view_contract.js";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import { hgProductPresentation } from "../../../components/hg_product/hg_product_cell_contract.js";
import HGProductInformation from "../../../components/hg_product/hg_product_information.jsx";
import HGProductMedia from "../../../components/hg_product/hg_product_media.jsx";
import hgProducts from "../../../components/hg_product/hg_product_cell.module.css";
import HGTabPlacement from "../../../components/hg_tab_placement/hg_tab_placement.jsx";
import HGAdaptiveFilter from "../../../components/hg_layout/hg_adaptive_filter.jsx";
import hgFilters from "./hg_commerce_catalog_filters.module.css";
import HGCommerceProductCard from "./hg_commerce_product_card.jsx";
import hgStudio from "./hg_commerce_studio.module.css";
import HGCommerceVM from "./hg_commerce_vm.js";
import { HGFormatCoin } from "./hg_mall_amount.js";
import { HGMaxMallBackPages } from "./hg_mall_cursor.js";
import HGMallVM from "./hg_mall_vm.js";
import { hgProductImage } from "./hg_product_cell_data.js";

const hgMallCoinCatalogType = "MLC_COIN"; // 虚拟类目接口的只读导航标记；不作为商品筛选 ID 发送给 CNY 服务。
const hgCatalogPageSize = 20; // CNY/M币现有接口每页上限；不发送未知的 pageSize 或总数参数。
const hgProductKey = (hgItem) => hgItem.productId; // 分页、重排与币种切换均使用稳定业务 ID。

/** 商品目录按类目来源切换 CNY/M币独立接口；商品 ID、游标和价格单位不跨币种复用。 */
export default class HGCommerceCatalogPage extends React.Component {
  state = {
    hgItems: [], // 当前单一币种的有界商品页；切换类目时清空，不混合不同接口响应。
    hgNext: "", // 有界游标；空表示无后续页。
    hgCursor: "", // 当前页的查询游标；空字符串表示首页。
    hgHistory: [], // 当前条件下最近的前页查询游标，最多 64 个，不保存商品记录。
    hgCurrent: 1, // 显示页码，从 1 开始；不是发给服务端的 offset 或游标。
    hgLoading: true, // 首次请求状态，避免误显示空态。
    hgError: "", // 最近失败提示；空表示无错误。
    hgRoots: [], // 已启用普通一级类目；空表示接口无数据或不可用，仍可浏览全部商品。
    hgChildren: [], // 当前一级类目的二级节点；空表示无二级或下钻失败。
    hgLeaves: [], // 当前二级类目的三级节点；空表示无三级或下钻失败。
    hgTopId: "", // 一级业务 ID；空表示浏览全部商品。
    hgSubId: "", // 二级业务 ID；空表示选中一级及其全部后代。
    hgLeafId: "", // 三级业务 ID；空表示选中二级及其全部后代。
    hgExtraLevels: [], // 三级以下的四、五级选项；每级保留父节点、候选及选中 ID。
    hgCategoryError: "", // 类目读取失败的提示；空表示正常，失败不影响商品目录。
    hgCatalogSource: "CNY", // 当前目录来源：CNY 普通类目或 MLC_COIN 虚拟入口；默认只展示 CNY。
    hgSpecSets: [], // 当前人民币叶子类目的公开筛选项；父类目或无模板时为空。
    hgSpecType: "", // 筛选使用的商品类型；无筛选模板时为空。
    hgSpecDraft: {}, // 尚未应用的候选值数组，按公开属性 ID 存储。
    hgAppliedSpecs: null, // 绑定到当前游标的规格条件；null 表示普通类目浏览。
    hgSpecError: "", // 买家筛选项读取失败时不阻断目录浏览。
  };
  hgMounted = false; // 卸载后丢弃旧网络响应。
  hgSeq = 0; // 路由变化及翻页时的请求代数。
  hgCategorySeq = 0; // 类目下钻请求代数，切换上级时丢弃旧子节点。
  hgSpecSeq = 0; // 筛选选项单独计代，不让旧类目覆盖新条件。
  hgListFlight = false; // 同步拦截重复翻页/重试；新类目和筛选仍可发起优先请求。
  hgFailedPage = null; // 最近失败的请求形参快照；正常时为 null，重试不误回到首屏。
  hgResults = React.createRef(); // 商品结果区域；成功翻页后向键盘和读屏用户定位新页。

  componentDidMount() {
    this.hgMounted = true;
    this.hgLoad();
    this.hgLoadRoots();
  }
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgSeq += 1;
    this.hgCategorySeq += 1;
    this.hgSpecSeq += 1;
  }

  /** 根目录请求失败保留「全部商品」筛选，不用 M币编码替代人民币类目。 */
  hgLoadRoots = async () => {
    const hgSeq = ++this.hgCategorySeq; // 只接受最新类目请求。
    try {
      const hgRoots = await HGCommerceVM.publicCategories();
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({
          hgRoots: Array.isArray(hgRoots)
            ? hgRoots.filter((hgItem) => hgItem.depth === 1)
            : [],
        });
    } catch {
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgCategoryError: "类目暂不可用，仍可浏览全部商品" });
    }
  };

  /** 切换一级类目：商品立即按该节点及其后代筛选，二级请求失败时保留一级。 */
  hgSelectTop = async (hgId) => {
    if (hgId === this.state.hgTopId) return;
    const hgSeq = ++this.hgCategorySeq;
    this.setState({
      hgTopId: hgId,
      hgSubId: "",
      hgLeafId: "",
      hgChildren: [],
      hgLeaves: [],
      hgExtraLevels: [],
      hgCategoryError: "",
      hgCatalogSource: "CNY",
    });
    this.hgBrowseCategory(hgId, "CNY");
    if (!hgId) return;
    try {
      const hgChildren = await HGCommerceVM.publicCategories(hgId);
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({
          hgChildren: Array.isArray(hgChildren)
            ? hgChildren.filter(
                (hgItem) => hgItem.parentId === hgId && hgItem.depth === 2
              )
            : [],
        });
    } catch {
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgCategoryError: "细分类目暂不可用，仍显示当前层级" });
    }
  };

  /** 二级标签「全部」回到一级范围；选中节点后仅请求三级直属子类目。 */
  hgSelectSub = async (hgId) => {
    if (hgId === this.state.hgSubId) return;
    const hgSeq = ++this.hgCategorySeq;
    // 虚拟子类目只作为 M币专区导航，不对其发起 commerce 类目或商品查询。
    const hgSelected = this.state.hgChildren.find(
      (hgItem) => hgItem.categoryId === hgId
    );
    const hgSource =
      hgSelected?.catalogType === hgMallCoinCatalogType
        ? hgMallCoinCatalogType
        : "CNY";
    this.setState({
      hgSubId: hgId,
      hgLeafId: "",
      hgLeaves: [],
      hgExtraLevels: [],
      hgCategoryError: "",
      hgCatalogSource: hgSource,
    });
    this.hgBrowseCategory(hgId || this.state.hgTopId, hgSource);
    if (hgSource !== "CNY") return;
    if (!hgId) return;
    try {
      const hgLeaves = await HGCommerceVM.publicCategories(hgId);
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({
          hgLeaves: Array.isArray(hgLeaves)
            ? hgLeaves.filter(
                (hgItem) => hgItem.parentId === hgId && hgItem.depth === 3
              )
            : [],
        });
    } catch {
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgCategoryError: "细分类目暂不可用，仍显示当前层级" });
    }
  };

  /** 三级筛选沿用当前币种：虚拟 M币节点不把其 ID 传给 CNY 商品接口。 */
  hgSelectLeaf = (hgId) => {
    if (hgId === this.state.hgLeafId) return;
    const hgSelected = this.state.hgLeaves.find(
      (hgItem) => hgItem.categoryId === hgId
    );
    const hgSource =
      hgSelected?.catalogType === hgMallCoinCatalogType
        ? hgMallCoinCatalogType
        : "CNY";
    const hgSeq = ++this.hgCategorySeq; // 更换三级节点立即丢弃旧的四、五级请求。
    this.setState({
      hgLeafId: hgId,
      hgExtraLevels: [],
      hgCategoryError: "",
      hgCatalogSource: hgSource,
    });
    this.hgBrowseCategory(
      hgId || this.state.hgSubId || this.state.hgTopId,
      hgSource
    );
    if (hgId && hgSource === "CNY") void this.hgLoadExtra(hgId, 4, hgSeq);
  };

  /** 只加载当前选中节点的直属后代，且响应须仍属于同一导航代。 */
  hgLoadExtra = async (hgParent, hgDepth, hgSeq) => {
    try {
      const hgResult = await HGCommerceVM.publicCategories(hgParent); // 复用普通类目 API，不拉取整树。
      const hgItems = (Array.isArray(hgResult) ? hgResult : []).filter(
        (hgItem) => hgItem.parentId === hgParent && hgItem.depth === hgDepth
      );
      if (this.hgMounted && hgSeq === this.hgCategorySeq && hgItems.length)
        this.setState((hgState) => ({
          hgExtraLevels: [
            ...hgState.hgExtraLevels,
            { hgParent, hgDepth, hgItems, hgID: "" },
          ],
        }));
    } catch {
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgCategoryError: "细分类目暂不可用，仍显示当前层级" });
    }
  };

  hgSelectExtra = (hgLevel, hgID) => {
    if (hgID === hgLevel.hgID) return;
    const hgSeq = ++this.hgCategorySeq; // 取消下级旧响应。
    this.setState((hgState) => ({
      hgCategoryError: "",
      hgExtraLevels: hgState.hgExtraLevels
        .filter((hgItem) => hgItem.hgDepth <= hgLevel.hgDepth)
        .map((hgItem) =>
          hgItem.hgDepth === hgLevel.hgDepth ? { ...hgItem, hgID } : hgItem
        ),
    }));
    this.hgBrowseCategory(hgID || hgLevel.hgParent, "CNY");
    if (hgID && hgLevel.hgDepth < 5)
      void this.hgLoadExtra(hgID, hgLevel.hgDepth + 1, hgSeq);
  };

  /** 获取选中的最深类目；不用 Safari 16.0 缺少的 Array.findLast。 */
  hgActiveCategory = () => {
    const deepest = this.state.hgExtraLevels.filter((level) => level.hgID).at(-1);
    return deepest?.hgID || this.state.hgLeafId || this.state.hgSubId || this.state.hgTopId;
  };

  /** 切换类目重置游标和组合条件。M 币导航不请求人民币筛选模板。 */
  hgBrowseCategory = (hgCategoryId, hgSource) => {
    void this.hgLoad("", hgCategoryId, hgSource, null);
    void this.hgLoadSpecFilters(hgSource === "CNY" ? hgCategoryId : "");
  };

  hgLoadSpecFilters = async (hgCategoryId) => {
    const hgSeq = ++this.hgSpecSeq; // 只保留最后一次类目切换对应的模板。
    this.setState({
      hgSpecSets: [],
      hgSpecType: "",
      hgSpecDraft: {},
      hgAppliedSpecs: null,
      hgSpecError: "",
    });
    if (!hgCategoryId) return;
    try {
      const hgResult = await HGCommerceVM.specFilters(hgCategoryId); // 普通父类目返回空列表。
      if (!this.hgMounted || hgSeq !== this.hgSpecSeq) return;
      const hgSets = Array.isArray(hgResult) ? hgResult : [];
      this.setState({
        hgSpecSets: hgSets,
        hgSpecType: hgSets[0]?.productType || "",
      });
    } catch {
      if (this.hgMounted && hgSeq === this.hgSpecSeq)
        this.setState({
          hgSpecError: "规格筛选项暂不可用，可继续按类目浏览。",
        });
    }
  };

  hgSubmitSpecs = (hgEvent) => {
    hgEvent.preventDefault();
    const { hgSpecDraft, hgSpecType } = this.state;
    const hgSpecs = Object.entries(hgSpecDraft)
      .filter(([, hgValues]) => hgValues.length)
      .map(([hgID, hgValues]) => `${hgID}=${[...hgValues].sort().join("|")}`)
      .sort()
      .join(","); // 属性内 OR，属性组按稳定 ID 排序并取 AND。
    if (hgSpecs.length > 1536) {
      this.setState({ hgSpecError: "筛选条件过长，请减少选项。" });
      return;
    }
    const hgQuery = hgSpecs ? { hgSpecs, hgType: hgSpecType } : null; // 空条件退回普通列表。
    this.setState({ hgAppliedSpecs: hgQuery, hgSpecError: "" });
    void this.hgLoad("", this.hgActiveCategory(), "CNY", hgQuery);
  };

  hgToggleFilter = (hgID, hgValue) =>
    this.setState(({ hgSpecDraft }) => {
      const hgValues = hgSpecDraft[hgID] || []; // 同一属性最多选择八个可替代值。
      const hgSelected = hgValues.includes(hgValue); // 重复点击只取消，不生成重复筛选值。
      if (
        !hgSelected &&
        (hgValues.length >= 8 ||
          (!hgValues.length &&
            Object.values(hgSpecDraft).filter((hgItems) => hgItems.length)
              .length >= 8))
      )
        return { hgSpecError: "最多筛选 8 个属性，每个属性最多选择 8 个值。" };
      return {
        hgSpecError: "",
        hgSpecDraft: {
          ...hgSpecDraft,
          [hgID]: hgSelected
            ? hgValues.filter((hgItem) => hgItem !== hgValue)
            : [...hgValues, hgValue],
        },
      };
    });

  hgClearSpecs = () => {
    this.setState({ hgSpecDraft: {}, hgAppliedSpecs: null, hgSpecError: "" });
    void this.hgLoad("", this.hgActiveCategory(), "CNY", null);
  };

  hgLoad = async (
    hgCursor = "",
    hgCategoryId = this.hgActiveCategory(),
    hgSource = this.state.hgCatalogSource,
    hgFilter = this.state.hgAppliedSpecs,
    hgNavigation = null // 翻页意图含历史游标和展示页码；null 表示开始新的筛选结果。
  ) => {
    const hgSeq = ++this.hgSeq; // 只接受最后一次请求结果。
    this.hgListFlight = true;
    this.hgFailedPage = null;
    this.setState(hgNavigation
      ? { hgLoading: true, hgError: "" }
      : { hgLoading: true, hgError: "", hgItems: [], hgNext: "", hgCursor: "", hgHistory: [], hgCurrent: 1 });
    try {
      const hgPage =
        hgSource === hgMallCoinCatalogType
          ? await HGMallVM.products("", hgCursor)
          : hgFilter
          ? await HGCommerceVM.products(
              hgCursor,
              hgCategoryId,
              hgFilter.hgSpecs,
              hgFilter.hgType
            )
          : await HGCommerceVM.products(hgCursor, hgCategoryId);
      if (this.hgMounted && hgSeq === this.hgSeq) {
        const hgList = Array.isArray(hgPage.list) ? hgPage.list : []; // 稀疏规格查询允许当前页为空但仍有后续游标。
        this.setState({
          hgItems: hgList,
          hgNext: hgPage.hasMore && hgPage.nextCursor !== hgCursor ? hgPage.nextCursor || "" : "",
          hgCursor,
          hgHistory: hgNavigation?.hgHistory ?? [],
          hgCurrent: hgNavigation?.hgCurrent ?? 1,
        }, () => {
          if (!hgNavigation || hgSeq !== this.hgSeq) return;
          this.hgResults.current?.focus({ preventScroll: true });
          this.hgResults.current?.scrollIntoView({ block: "start" });
        });
      }
    } catch (hgError) {
      if (this.hgMounted && hgSeq === this.hgSeq) {
        this.hgFailedPage = [hgCursor, hgCategoryId, hgSource, hgFilter, hgNavigation];
        this.setState({ hgError: hgError?.message || "商品目录暂不可用" });
      }
    } finally {
      if (this.hgMounted && hgSeq === this.hgSeq) {
        this.hgListFlight = false;
        this.setState({ hgLoading: false });
      }
    }
  };

  /** 只允许前后相邻页；翻页失败不清除当前可浏览结果或破坏游标历史。 */
  hgChangePage = ({ current }) => {
    if (this.hgListFlight) return;
    const { hgCursor, hgNext, hgCurrent, hgHistory } = this.state;
    const hgForward = current === hgCurrent + 1 && hgNext; // nextCursor 是有效非空字符串时才允许向后翻。
    const hgBackward = current === hgCurrent - 1 && hgHistory.length > 0; // 历史首页游标可能为空，不能当成无上一页。
    if (!hgForward && !hgBackward) return;
    const hgNavigation = {
      hgCurrent: current,
      hgHistory: hgForward ? [...hgHistory, hgCursor].slice(-HGMaxMallBackPages) : hgHistory.slice(0, -1),
    }; // 成功才进入 state；失败时当前历史完整保留。
    return this.hgLoad(hgForward ? hgNext : hgHistory.at(-1), undefined, undefined, undefined, hgNavigation);
  };

  /** 重试最近失败的同一页和筛选条件，而不是回到第一页。 */
  hgRetryPage = () => {
    if (!this.hgListFlight && this.hgFailedPage) return this.hgLoad(...this.hgFailedPage);
  };

  /** M币无 SKU 控件，保留整卡链接；图片与信息区使用 HGProductCell 的公共子组件。 */
  renderCoinCard(hgItem, hgPriority = false) {
    const hgImage = hgProductImage(hgItem); // 仅公开目录返回的主图，不读待审资产。
    const hgDisplay = hgProductPresentation({
      productId: hgItem.productId,
      title: hgItem.title,
      description: hgItem.summary,
      eyebrow: hgItem.shopName || "M币商品",
      price: HGFormatCoin(hgItem.amount),
      priceUnit: "M币",
      image: hgImage,
    }); // 整数 M 币不按人民币分格式化。
    return (
      <Link
        className={`${hgProducts.cell} ${hgProducts.wholeLink}`}
        to={ROUTE_PATH.PRODUCT_DETAIL.replace(
          ":productId",
          encodeURIComponent(hgItem.productId)
        )}
      >
        <HGProductMedia image={hgImage} alt={`${hgItem.title} 主图`} priority={hgPriority} aria-label="暂无商品图片" />
        <HGProductInformation product={hgDisplay} />
      </Link>
    );
  }

  /** 各级的「全部」表示当前父节点及所有后代。 */
  renderFilters() {
    const {
      hgRoots,
      hgChildren,
      hgLeaves,
      hgTopId,
      hgSubId,
      hgLeafId,
      hgCategoryError,
    } = this.state;
    return (
      <div className={hgFilters.filters}>
        <nav className={hgFilters.top} aria-label="商品类目">
          {[{ categoryId: "", name: "全部商品" }, ...hgRoots].map((hgItem) => (
            <button
              key={hgItem.categoryId || "all"}
              type="button"
              aria-pressed={hgItem.categoryId === hgTopId}
              onClick={() => this.hgSelectTop(hgItem.categoryId)}
            >
              {hgItem.name}
            </button>
          ))}
        </nav>
        {hgChildren.length > 0 && (
          <HGTabPlacement
            ariaLabel="二级类目"
            hgVariant="pill"
            activeKey={hgSubId}
            onChange={this.hgSelectSub}
            tabs={[
              { key: "", label: "全部" },
              ...hgChildren.map((hgItem) => ({
                key: hgItem.categoryId,
                label: hgItem.name,
              })),
            ]}
          />
        )}
        {hgSubId && hgLeaves.length > 0 && (
          <HGTabPlacement
            ariaLabel="三级类目"
            hgVariant="pill"
            activeKey={hgLeafId}
            onChange={this.hgSelectLeaf}
            tabs={[
              { key: "", label: "全部" },
              ...hgLeaves.map((hgItem) => ({
                key: hgItem.categoryId,
                label: hgItem.name,
              })),
            ]}
          />
        )}
        {this.state.hgExtraLevels.map((hgLevel) => (
          <HGTabPlacement
            key={hgLevel.hgParent}
            ariaLabel={`${hgLevel.hgDepth}级类目`}
            hgVariant="pill"
            activeKey={hgLevel.hgID}
            onChange={(hgID) => this.hgSelectExtra(hgLevel, hgID)}
            tabs={[
              { key: "", label: "全部" },
              ...hgLevel.hgItems.map((hgItem) => ({
                key: hgItem.categoryId,
                label: hgItem.name,
              })),
            ]}
          />
        ))}
        {hgCategoryError && (
          <p role="status" className={hgStudio.error}>
            {hgCategoryError}
          </p>
        )}
      </div>
    );
  }

  renderSpecFilters() {
    const { hgSpecSets, hgSpecType, hgSpecDraft, hgSpecError, hgAppliedSpecs } =
      this.state;
    const hgSet = hgSpecSets.find(
      (hgOption) => hgOption.productType === hgSpecType
    ); // 当前商品类型的筛选项，缺省不渲染。
    if (!hgSet)
      return hgSpecError ? (
        <p className={hgStudio.muted} role="status">
          {hgSpecError}
        </p>
      ) : null;
    return (
      <form
        className={`${hgStudio.box} ${hgStudio.stack}`}
        aria-label="精确规格筛选"
        onSubmit={this.hgSubmitSpecs}
      >
        <div>
          <strong>商品属性与规格筛选</strong>
          <p className={hgStudio.muted}>
            同一属性可多选，任一值匹配即可；不同销售规格必须同时命中同一个 SKU。
          </p>
        </div>
        <div className={hgStudio.grid}>
          {hgSpecSets.length > 1 && (
            <label className={hgStudio.field}>
              商品类型
              <select
                value={hgSpecType}
                onChange={(hgEvent) =>
                  this.setState({
                    hgSpecType: hgEvent.target.value,
                    hgSpecDraft: {},
                  })
                }
              >
                {hgSpecSets.map(({ productType }) => (
                  <option key={productType} value={productType}>
                    {productType === "MEMBERSHIP_CARD" ? "会员卡" : "实物商品"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {hgSet.fields.map(({ attributeId, name, options, kind, style }) => (
            <fieldset
              className={`${hgStudio.fieldset} ${hgStudio.box}`}
              key={attributeId}
            >
              <legend>
                {name}{" "}
                <small className={hgStudio.muted}>
                  {kind && kind !== "sale" ? "商品属性" : "销售规格"}
                </small>
              </legend>
              <div className={hgStudio.row}>
                {options.map(({ id, label, hex }) => (
                  <button
                    className={hgStudio.chip}
                    type="button"
                    key={id}
                    aria-pressed={
                      hgSpecDraft[attributeId]?.includes(id) || false
                    }
                    onClick={() => this.hgToggleFilter(attributeId, id)}
                  >
                    {style === "color_swatch" && /^#[0-9a-f]{6}$/i.test(hex) &&
                      <span aria-hidden="true" className={hgStudio.skuSwatch} style={{ backgroundColor: hex }} />}
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <div className={hgStudio.row}>
          <button type="submit" className={hgStudio.primary}>
            应用规格筛选
          </button>
          {hgAppliedSpecs && (
            <button
              type="button"
              className={hgStudio.secondary}
              onClick={this.hgClearSpecs}
            >
              清除规格筛选
            </button>
          )}
        </div>
        {hgSpecError && (
          <p className={hgStudio.error} role="status">
            {hgSpecError}
          </p>
        )}
      </form>
    );
  }

  /** 选择网格排列，币种对应的 Cell 由页面定义；只挂载当前服务端游标页。 */
  renderProducts(hgCoinSelected) {
    const {
      hgItems, hgNext, hgLoading, hgError, hgAppliedSpecs, hgHistory, hgCurrent,
    } = this.state;
    const hgEmpty = hgError && !hgNext && !hgHistory.length ? null : (
      <div className={`${hgStudio.surface} ${hgStudio.stack} ${hgStudio.stateCard}`}>
        <strong>{hgAppliedSpecs ? "本页没有匹配规格" : "暂无已上架商品"}</strong>
        <span className={hgStudio.muted}>
          {hgAppliedSpecs
            ? hgNext ? "可继续查找后面的商品。" : "可以减少筛选条件后重新查询。"
            : "商家完成审核并确认上架后会在此展示。"}
        </span>
      </div>
    ); // 空结果不阻断服务端的下一页游标；初次请求失败则只展示重试反馈。
    return (
      <>
        {hgError && (
          <div className={`${hgStudio.surface} ${hgStudio.stack} ${hgStudio.stateCard}`}>
            <p role="alert" className={hgStudio.error}>{hgError}</p>
            <button type="button" className={hgStudio.secondary} onClick={this.hgRetryPage}>重试读取商品</button>
          </div>
        )}
        <section ref={this.hgResults} tabIndex={-1} className={hgStudio.resultsRegion} aria-label="商品结果">
          <HGCollectionView
            items={hgItems}
            getKey={hgProductKey}
            renderCell={hgCoinSelected ? this.hgRenderCoinCell : this.hgRenderCNYCell}
            fillHeight={false}
            align="left"
            ariaLabel={hgCoinSelected ? "M币商品列表" : "人民币商品列表"}
            layout={HG_COLLECTION_LAYOUT.GRID}
            loading={hgLoading}
            empty={hgEmpty}
            emptyText={null}
            pagination={HGCollectionView.configurePagination({
              mode: "cursor",
              current: hgCurrent,
              pageSize: hgCatalogPageSize,
              hasPreviousPage: hgHistory.length > 0,
              hasNextPage: Boolean(hgNext),
              nextLabel: hgAppliedSpecs ? "继续查找" : undefined,
            })}
            onChange={this.hgChangePage}
          />
        </section>
      </>
    );
  }

  /** 仅首次目录的前两张图使用优先加载；后续图片由浏览器在接近视口时请求。 */
  hgRenderCoinCell = (hgItem, hgIndex) => this.renderCoinCard(hgItem, this.state.hgCurrent === 1 && hgIndex < 2);
  hgRenderCNYCell = (hgItem, hgIndex) =>
    <HGCommerceProductCard hgProduct={hgItem} hgPriority={this.state.hgCurrent === 1 && hgIndex < 2} />;

  /** 目录主体组合现有类目/规格筛选与独立商品列表。 */
  render() {
    const { hgCatalogSource } = this.state;
    const hgCoinSelected = hgCatalogSource === hgMallCoinCatalogType; // 仅切换目录视图，不改变人民币商品详情协议。
    return (
      <main
        className={hgStudio.studio}
        aria-label={hgCoinSelected ? "M币商品目录" : "人民币商品目录"}
      >
        <section className={`${hgStudio.surface} ${hgStudio.stack}`}>
          <div className={`${hgStudio.row} ${hgStudio.split}`}>
            <div>
              <span className={hgStudio.eyebrow}>MLC 商品目录</span>
              <h2>{hgCoinSelected ? "M币商品" : "人民币商品"}</h2>
              <p className={hgStudio.muted}>
                {hgCoinSelected
                  ? "此分类商品的价格和购买均使用 M 币。"
                  : "可按类目和规格组合浏览，也可直接在商品卡片上切换规格。"}
              </p>
            </div>
            {!hgCoinSelected && (
              <Link
                className={hgStudio.secondary}
                to={ROUTE_PATH.COMMERCE_CART}
              >
                我的购物车
              </Link>
            )}
          </div>
          <HGAdaptiveFilter title="类目与筛选">
            {this.renderFilters()}
            {!hgCoinSelected && this.renderSpecFilters()}
          </HGAdaptiveFilter>
        </section>
        {this.renderProducts(hgCoinSelected)}
      </main>
    );
  }
}

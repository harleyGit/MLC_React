import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import HGCommerceVM from "./hg_commerce_vm.js";
import HGMallVM from "./hg_mall_vm.js";
import HGTabPlacement from "../../../components/hg_tab_placement/hg_tab_placement.jsx";
import { HGFormatCoin } from "./hg_mall_amount.js";
import HGCommerceProductCard from "./hg_commerce_product_card.jsx";
import styles from "./hg_merchant_center.module.css";
import hgStudio from "./hg_commerce_studio.module.css";
import hgFilters from "./hg_commerce_catalog_filters.module.css";

const hgMallCoinCatalogType = "MLC_COIN"; // 虚拟类目接口的只读导航标记；不作为商品筛选 ID 发送给 CNY 服务。

/** 商品目录按类目来源切换 CNY/M币独立接口；商品 ID、游标和价格单位不跨币种复用。 */
export default class HGCommerceCatalogPage extends React.Component {
  state = {
    hgItems: [], // 当前单一币种的有界商品页；切换类目时清空，不混合不同接口响应。
    hgNext: "", // 有界游标；空表示无后续页。
    hgLoading: true, // 首次请求状态，避免误显示空态。
    hgError: "", // 最近失败提示；空表示无错误。
    hgRoots: [], // 已启用普通一级类目；空表示接口无数据或不可用，仍可浏览全部商品。
    hgChildren: [], // 当前一级类目的二级节点；空表示无二级或下钻失败。
    hgLeaves: [], // 当前二级类目的三级节点；空表示无三级或下钻失败。
    hgTopId: "", // 一级业务 ID；空表示浏览全部商品。
    hgSubId: "", // 二级业务 ID；空表示选中一级及其全部后代。
    hgLeafId: "", // 三级业务 ID；空表示选中二级及其全部后代。
    hgCategoryError: "", // 类目读取失败的提示；空表示正常，失败不影响商品目录。
    hgCatalogSource: "CNY", // 当前目录来源：CNY 普通类目或 MLC_COIN 虚拟入口；默认只展示 CNY。
    hgSpecSets: [], // 当前人民币叶子类目的公开筛选项；父类目或无模板时为空。
    hgSpecType: "", // 筛选使用的商品类型；无筛选模板时为空。
    hgSpecDraft: {}, // 尚未应用的规格值，按公开属性 ID 存储。
    hgAppliedSpecs: null, // 绑定到当前游标的规格条件；null 表示普通类目浏览。
    hgSpecError: "", // 买家筛选项读取失败时不阻断目录浏览。
  };
  hgMounted = false; // 卸载后丢弃旧网络响应。
  hgSeq = 0; // 路由变化及翻页时的请求代数。
  hgCategorySeq = 0; // 类目下钻请求代数，切换上级时丢弃旧子节点。
  hgSpecSeq = 0; // 筛选选项单独计代，不让旧类目覆盖新条件。

  componentDidMount() { this.hgMounted = true; this.hgLoad(); this.hgLoadRoots(); }
  componentWillUnmount() { this.hgMounted = false; this.hgSeq += 1; this.hgCategorySeq += 1; this.hgSpecSeq += 1; }

  /** 根目录请求失败保留「全部商品」筛选，不用 M币编码替代人民币类目。 */
  hgLoadRoots = async () => {
    const hgSeq = ++this.hgCategorySeq; // 只接受最新类目请求。
    try {
      const hgRoots = await HGCommerceVM.publicCategories();
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgRoots: Array.isArray(hgRoots) ? hgRoots.filter((hgItem) => hgItem.depth === 1) : [] });
    } catch {
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgCategoryError: "类目暂不可用，仍可浏览全部商品" });
    }
  };

  /** 切换一级类目：商品立即按该节点及其后代筛选，二级请求失败时保留一级。 */
  hgSelectTop = async (hgId) => {
    if (hgId === this.state.hgTopId) return;
    const hgSeq = ++this.hgCategorySeq;
    this.setState({ hgTopId: hgId, hgSubId: "", hgLeafId: "", hgChildren: [], hgLeaves: [], hgCategoryError: "", hgCatalogSource: "CNY" });
    this.hgBrowseCategory(hgId, "CNY");
    if (!hgId) return;
    try {
      const hgChildren = await HGCommerceVM.publicCategories(hgId);
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgChildren: Array.isArray(hgChildren) ? hgChildren.filter((hgItem) => hgItem.parentId === hgId && hgItem.depth === 2) : [] });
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
    const hgSelected = this.state.hgChildren.find((hgItem) => hgItem.categoryId === hgId);
    const hgSource = hgSelected?.catalogType === hgMallCoinCatalogType ? hgMallCoinCatalogType : "CNY";
    this.setState({ hgSubId: hgId, hgLeafId: "", hgLeaves: [], hgCategoryError: "", hgCatalogSource: hgSource });
    this.hgBrowseCategory(hgId || this.state.hgTopId, hgSource);
    if (hgSource !== "CNY") return;
    if (!hgId) return;
    try {
      const hgLeaves = await HGCommerceVM.publicCategories(hgId);
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgLeaves: Array.isArray(hgLeaves) ? hgLeaves.filter((hgItem) => hgItem.parentId === hgId && hgItem.depth === 3) : [] });
    } catch {
      if (this.hgMounted && hgSeq === this.hgCategorySeq)
        this.setState({ hgCategoryError: "细分类目暂不可用，仍显示当前层级" });
    }
  };

  /** 三级筛选沿用当前币种：虚拟 M币节点不把其 ID 传给 CNY 商品接口。 */
  hgSelectLeaf = (hgId) => {
    if (hgId === this.state.hgLeafId) return;
    const hgSelected = this.state.hgLeaves.find((hgItem) => hgItem.categoryId === hgId);
    const hgSource = hgSelected?.catalogType === hgMallCoinCatalogType ? hgMallCoinCatalogType : "CNY";
    this.setState({ hgLeafId: hgId, hgCatalogSource: hgSource });
    this.hgBrowseCategory(hgId || this.state.hgSubId || this.state.hgTopId, hgSource);
  };

  hgActiveCategory = () => this.state.hgLeafId || this.state.hgSubId || this.state.hgTopId;

  /** 切换类目重置游标和组合条件。M 币导航不请求人民币筛选模板。 */
  hgBrowseCategory = (hgCategoryId, hgSource) => {
    void this.hgLoad("", hgCategoryId, hgSource, null);
    void this.hgLoadSpecFilters(hgSource === "CNY" ? hgCategoryId : "");
  };

  hgLoadSpecFilters = async (hgCategoryId) => {
    const hgSeq = ++this.hgSpecSeq; // 只保留最后一次类目切换对应的模板。
    this.setState({ hgSpecSets: [], hgSpecType: "", hgSpecDraft: {}, hgAppliedSpecs: null, hgSpecError: "" });
    if (!hgCategoryId) return;
    try {
      const hgResult = await HGCommerceVM.specFilters(hgCategoryId); // 普通父类目返回空列表。
      if (!this.hgMounted || hgSeq !== this.hgSpecSeq) return;
      const hgSets = Array.isArray(hgResult) ? hgResult : [];
      this.setState({ hgSpecSets: hgSets, hgSpecType: hgSets[0]?.productType || "" });
    } catch {
      if (this.hgMounted && hgSeq === this.hgSpecSeq) this.setState({ hgSpecError: "规格筛选项暂不可用，可继续按类目浏览。" });
    }
  };

  hgSubmitSpecs = (hgEvent) => {
    hgEvent.preventDefault();
    const { hgSpecDraft, hgSpecType } = this.state;
    const hgSpecs = Object.entries(hgSpecDraft).filter(([, hgValue]) => hgValue)
      .map(([hgID, hgValue]) => `${hgID}=${hgValue}`).sort().join(","); // 只组合服务端提供的稳定 ID。
    const hgQuery = hgSpecs ? { hgSpecs, hgType: hgSpecType } : null; // 空条件退回普通列表。
    this.setState({ hgAppliedSpecs: hgQuery });
    void this.hgLoad("", this.hgActiveCategory(), "CNY", hgQuery);
  };

  hgClearSpecs = () => {
    this.setState({ hgSpecDraft: {}, hgAppliedSpecs: null });
    void this.hgLoad("", this.hgActiveCategory(), "CNY", null);
  };

  hgLoad = async (hgCursor = "", hgCategoryId = this.hgActiveCategory(), hgSource = this.state.hgCatalogSource, hgFilter = this.state.hgAppliedSpecs) => {
    const hgSeq = ++this.hgSeq; // 只接受最后一次请求结果。
    this.setState({ hgLoading: true, hgError: "", hgItems: [], hgNext: "" });
    try {
      const hgPage = hgSource === hgMallCoinCatalogType
        ? await HGMallVM.products("", hgCursor)
        : hgFilter
          ? await HGCommerceVM.products(hgCursor, hgCategoryId, hgFilter.hgSpecs, hgFilter.hgType)
          : await HGCommerceVM.products(hgCursor, hgCategoryId);
      if (this.hgMounted && hgSeq === this.hgSeq) this.setState({ hgItems: hgPage.list || [], hgNext: hgPage.hasMore ? hgPage.nextCursor : "" });
    } catch (hgError) { if (this.hgMounted && hgSeq === this.hgSeq) this.setState({ hgError: hgError?.message || "商品目录暂不可用" }); }
    finally { if (this.hgMounted && hgSeq === this.hgSeq) this.setState({ hgLoading: false }); }
  };

  /** M币卡片只链接现有 M币详情和购买链路，整数币价不按人民币分格式化。 */
  renderCoinCard(hgItem) {
    return <Link key={hgItem.productId} className={styles.card} to={ROUTE_PATH.PRODUCT_DETAIL.replace(":productId", encodeURIComponent(hgItem.productId))}>
      {hgItem.imageURLs?.length ? <img className={styles.cover} src={normalizeVideoCoverUrl(hgItem.imageURLs[0])} loading="lazy" alt={`${hgItem.title} 主图`} /> : <div className={styles.coverEmpty}>暂无图片</div>}
      <div className={styles.body}><h3>{hgItem.title}</h3><span className={styles.productNo}>{hgItem.productId}</span><div className={styles.metaRow}><span className={`${styles.badge} ${styles.badgeOn}`}>M币商品</span><span className={styles.price}>{HGFormatCoin(hgItem.amount)} M币</span></div></div>
    </Link>;
  }

  /** 三级类目最多展示到 depth=3；各级的「全部」表示当前父节点及所有后代。 */
  renderFilters() {
    const { hgRoots, hgChildren, hgLeaves, hgTopId, hgSubId, hgLeafId, hgCategoryError } = this.state;
    return <div className={hgFilters.filters}>
      <nav className={hgFilters.top} aria-label="商品类目">
        {[{ categoryId: "", name: "全部商品" }, ...hgRoots].map((hgItem) =>
          <button key={hgItem.categoryId || "all"} type="button" aria-pressed={hgItem.categoryId === hgTopId} onClick={() => this.hgSelectTop(hgItem.categoryId)}>{hgItem.name}</button>
        )}
      </nav>
      {hgChildren.length > 0 && <HGTabPlacement ariaLabel="二级类目" hgVariant="pill" activeKey={hgSubId} onChange={this.hgSelectSub} tabs={[{ key: "", label: "全部" }, ...hgChildren.map((hgItem) => ({ key: hgItem.categoryId, label: hgItem.name }))]} />}
      {hgSubId && hgLeaves.length > 0 && <HGTabPlacement ariaLabel="三级类目" hgVariant="pill" activeKey={hgLeafId} onChange={this.hgSelectLeaf} tabs={[{ key: "", label: "全部" }, ...hgLeaves.map((hgItem) => ({ key: hgItem.categoryId, label: hgItem.name }))]} />}
      {hgCategoryError && <p role="status" className={styles.desc}>{hgCategoryError}</p>}
    </div>;
  }

  renderSpecFilters() {
    const { hgSpecSets, hgSpecType, hgSpecDraft, hgSpecError, hgAppliedSpecs } = this.state;
    const hgSet = hgSpecSets.find((hgOption) => hgOption.productType === hgSpecType); // 当前商品类型的筛选项，缺省不渲染。
    if (!hgSet) return hgSpecError ? <p className={hgStudio.muted} role="status">{hgSpecError}</p> : null;
    return <form className={`${hgStudio.box} ${hgStudio.stack}`} aria-label="精确规格筛选" onSubmit={this.hgSubmitSpecs}>
      <div><strong>精确规格筛选</strong><p className={hgStudio.muted}>所有条件必须同时匹配同一个 SKU。</p></div>
      <div className={hgStudio.grid}>
        {hgSpecSets.length > 1 && <label className={hgStudio.field}>商品类型<select value={hgSpecType} onChange={(hgEvent) => this.setState({ hgSpecType: hgEvent.target.value, hgSpecDraft: {} })}>
          {hgSpecSets.map(({ productType }) => <option key={productType} value={productType}>{productType === "MEMBERSHIP_CARD" ? "会员卡" : "实物商品"}</option>)}
        </select></label>}
        {hgSet.fields.map(({ attributeId, name, options }) => <label className={hgStudio.field} key={attributeId}>{name}
          <select value={hgSpecDraft[attributeId] || ""} onChange={(hgEvent) => {
            const hgValue = hgEvent.target.value; // 空值表示该维度不限。
            this.setState((hgState) => ({ hgSpecDraft: { ...hgState.hgSpecDraft, [attributeId]: hgValue } }));
          }}>
            <option value="">不限</option>
            {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>)}
      </div>
      <div className={hgStudio.row}>
        <button type="submit" className={hgStudio.primary}>应用规格筛选</button>
        {hgAppliedSpecs && <button type="button" className={hgStudio.secondary} onClick={this.hgClearSpecs}>清除规格筛选</button>}
      </div>
    </form>;
  }

  render() {
    const { hgItems, hgNext, hgLoading, hgError, hgCatalogSource, hgAppliedSpecs } = this.state;
    const hgCoinSelected = hgCatalogSource === hgMallCoinCatalogType; // 仅切换目录视图，不改变人民币商品详情协议。
    return <main className={hgStudio.studio} aria-label={hgCoinSelected ? "M币商品目录" : "人民币商品目录"}>
      <section className={`${hgStudio.surface} ${hgStudio.stack}`}>
        <div className={`${hgStudio.row} ${hgStudio.split}`}>
          <div><span className={hgStudio.eyebrow}>MLC 商品目录</span><h2>{hgCoinSelected ? "M币商品" : "人民币商品"}</h2>
             <p className={hgStudio.muted}>{hgCoinSelected ? "此分类商品的价格和购买均使用 M 币。" : "可按类目和规格组合浏览，也可直接在商品卡片上切换规格。"}</p></div>
          {!hgCoinSelected && <Link className={hgStudio.secondary} to={ROUTE_PATH.COMMERCE_CART}>我的购物车</Link>}
        </div>
        {this.renderFilters()}
        {!hgCoinSelected && this.renderSpecFilters()}
      </section>
      {hgError && <div className={hgStudio.stack}><p role="alert" className={hgStudio.error}>{hgError}</p><button type="button" className={hgStudio.secondary} onClick={() => this.hgLoad()}>重试读取商品</button></div>}
      {hgLoading ? <p role="status" className={hgStudio.surface}>正在读取线上商品…</p> : !hgError && <>
        <div className={hgCoinSelected ? styles.grid : hgStudio.catalogGrid}>{hgItems.map((hgItem) => hgCoinSelected ? this.renderCoinCard(hgItem) : <HGCommerceProductCard key={hgItem.productId} hgProduct={hgItem} />)}</div>
        {!hgItems.length && <div className={`${hgStudio.surface} ${hgStudio.stack}`}><strong>{hgAppliedSpecs ? "本页没有匹配规格" : "暂无已上架商品"}</strong>
          <span className={hgStudio.muted}>{hgAppliedSpecs ? (hgNext ? "可继续查找后面的商品。" : "可以减少筛选条件后重新查询。") : "商家完成审核并确认上架后会在此展示。"}</span>
        </div>}
        {hgNext && <button type="button" className={hgStudio.secondary} onClick={() => this.hgLoad(hgNext)}>{hgAppliedSpecs ? "继续查找" : "下一页"}</button>}
      </>}
    </main>;
  }
}

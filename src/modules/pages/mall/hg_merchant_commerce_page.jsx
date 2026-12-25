import React from "react";
import { Link } from "react-router-dom";
import HGCollectionView from "../../../components/hg_collection_view/hg_collection_view.jsx";
import { HG_COLLECTION_LAYOUT } from "../../../components/hg_collection_view/hg_collection_view_contract.js";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import HGProductCell from "../../../components/hg_product/hg_product_cell.jsx";
import { hgProductPresentation } from "../../../components/hg_product/hg_product_cell_contract.js";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import { hgCentToYuan, hgYuanToCent } from "./hg_commerce_amount.js";
import HGCommerceOfferEditor from "./hg_commerce_offer_editor.jsx";
import HGProductDetailContent from "./hg_commerce_product_content/hg_product_detail_content.jsx";
import {
  HGProductDetailFrame,
  HGProductOverview,
} from "./hg_commerce_product_content/hg_product_detail_layout.jsx";
import HGCommerceVM from "./hg_commerce_vm.js";
import { HGMaxMallBackPages } from "./hg_mall_cursor.js";
import { hgSecureRequestId } from "./hg_mall_security.js";
import HGMallVM from "./hg_mall_vm.js";
import styles from "./hg_merchant_center.module.css";
import { hgProductImage } from "./hg_product_cell_data.js";

// 空白表单；所属类目必须由服务端返回，不能本地预置可销售白名单。
const hgEmptyDraft = () => ({
  categoryId: "",
  title: "",
  subtitle: "",
  description: "",
  imageURLs: [],
  skus: [{ skuCode: "", specs: "", price: "", stock: "" }],
});
const hgCommercePublishURL = (hgProductId = "") =>
  `/account/center?menu=merchant_publish${
    hgProductId ? `&productId=${encodeURIComponent(hgProductId)}` : ""
  }`; // 工作台统一跳转指定发布页；空 ID 表示新建。
const hgProductKey = (hgItem) => hgItem.productId; // 本人列表、精确查询共用的商品业务标识。
const hgMinePageSize = 20; // 已有服务端单页上限，不向接口传页号或可变页大小。
const hgMineCardWidth = 256; // 管理卡片目标最小宽度（px）；容器更窄时单列并允许操作按钮换行。
/**
 * @typedef {Object} HGMerchantMinePosition
 * @property {string} cursor 当前页请求游标；首页为空字符串。
 * @property {number} current 当前展示页号，从 1 开始；不传给后端。
 * @property {string[]} history 最多保留 64 个前页请求游标；空数组表示无可返回页。
 */
/** @type {HGMerchantMinePosition} */
const hgFirstMinePage = { cursor: "", current: 1, history: [] }; // 只读首页位置；翻页时创建新的对象。

/** 商家生产 CNY 商品工作台；审核前草稿与旧 M币商品互不复用。 */
export default class HGMerchantCommercePage extends React.Component {
  static defaultProps = {
    hgMembershipPlansURL: undefined, // 个人中心注入本店权益子页地址；未提供时不展示跳转入口。
  };

  state = {
    hgMerchant: null, // 已批准商家快照；null 表示无商家资格或尚未读取。
    hgCategories: [], // 服务端启用且无需经营资质的叶子类目，默认空。
    hgProducts: [], // 本人当前最多20件商品的游标页，不做深分页。
    hgMinePage: hgFirstMinePage, // 最后成功读取的游标位置；失败时不推进页码。
    hgNext: "", // 本人商品下一页游标；空表示结束。
    hgMineLoading: false, // 本人商品列表读取期间禁用重复翻页，旧页仍可见。
    hgMineError: "", // 仅本人列表的最近读取错误；空表示无需显示翻页重试。
    hgQuery: "", // 精确商品编号查询输入；空表示浏览列表。
    hgFound: null, // 唯一编号命中商品；null 表示使用游标列表。
    hgDraft: hgEmptyDraft(), // 当前可续编草稿字段，金额文本以人民币元输入。
    hgEditing: "", // 当前编辑的商品业务 ID；空表示创建新草稿。
    hgVersion: 0, // 服务端乐观锁版本；0表示尚未创建商品。
    hgOfferProduct: null, // 价格库存弹窗对应的已审核商品；null 表示关闭。
    hgFiles: [], // 本次选中的本地图片，不保存到存储或页面 URL 中。
    hgPreviews: [], // 与文件同序的 blob 预览地址，完成或卸载时释放。
    hgUploaded: [], // 本次已上传成功的 URL，失败重试跳过同一批次的已上传项。
    hgUnused: [], // 本人未绑定商品的图片，最多20张。
    hgPendingCreate: null, // 网络结果未知时冻结首次创建正文和幂等键，只允许原样重试。
    hgCanReview: false, // 现有商城审核权限接口结果；无权限不请求审核数据。
    hgPending: [], // 管理员当前待审页，非审核员始终为空。
    hgPendingNext: "", // 管理员审核队列下一页游标。
    hgReviewDetail: null, // 当前选中的待审版本全量资料；null 表示尚未打开详情。
    hgReason: "", // 拒绝商品时的必要纯文本原因；空字符串不可用于驳回。
    hgBanProduct: "", // 平台封禁时精确填写商品编号；无默认目标。
    hgBanReason: "", // 平台封禁原因，仅用于审计。
    hgLoading: true, // 首次加载请求期间展示等待反馈。
    hgBusy: false, // 写操作同步门闩对应的视图禁用状态。
    hgError: "", // 最近一次失败提示，空表示没有错误。
    hgNotice: "", // 最近一次成功提示，空表示没有提示。
  };

  hgMounted = false; // 页面卸载后拒绝过期请求更新状态。
  hgFlight = false; // 写操作同步门闩，避免 React 异步 setState 导致重复提交。
  hgFindSeq = 0; // 编号查询代数；输入、清除或卸载后丢弃旧查找结果。
  hgMineSeq = 0; // 列表请求代数；写后刷新可覆盖旧读，不能由编号查询取消。
  hgMineFlight = false; // 翻页/重试的同步门闩，不等待 React 提交 loading。
  hgMineRetry = null; // 最近读取失败的位置；没有失败时为 null。
  hgMineRegion = React.createRef(); // 商品列表区域；用户翻页成功后将焦点定位到新页。

  componentDidMount() {
    this.hgMounted = true;
    this.hgLoad();
  }
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgFindSeq += 1;
    this.hgMineSeq += 1;
    this.hgRelease();
  }

  hgRelease = () =>
    this.state.hgPreviews.forEach((hgURL) => URL.revokeObjectURL(hgURL));

  /** 本店可经营类目与审核权分别来自服务端；审核员不必同时是商家。 */
  hgLoad = async () => {
    try {
      const [hgMerchant, hgAccess] = await Promise.all([
        HGMallVM.merchant(),
        HGMallVM.reviewAccess(),
      ]);
      if (!this.hgMounted) return;
      const hgCanReview = Boolean(hgAccess?.canReview); // 仅控制界面展示，所有请求仍由服务端授权。
      this.setState({ hgMerchant, hgCanReview });
      const hgTasks = [];
      if (hgMerchant?.status === 1) hgTasks.push(this.hgReloadMerchant());
      if (hgCanReview) hgTasks.push(this.hgLoadPending());
      await Promise.all(hgTasks);
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({ hgError: hgError?.message || "人民币商品加载失败" });
    } finally {
      if (this.hgMounted) this.setState({ hgLoading: false });
    }
  };

  hgReloadMerchant = async () => {
    // 初次进入和保存草稿后读取首页；类目、未使用图片与本人游标页分别更新。
    const [hgCategoryList, hgUnused] = await Promise.all([
      HGCommerceVM.categories(),
      HGCommerceVM.unusedImages(),
      this.hgLoadMine(hgFirstMinePage),
    ]);
    if (this.hgMounted)
      this.setState({
        hgCategories: hgCategoryList || [],
        hgUnused: hgUnused?.imageURLs || [],
      });
  };

  /**
   * 读取单个有界游标页。刷新默认留在当前页；页码、历史和卡片只在读取成功后替换。
   * @param {HGMerchantMinePosition} [hgTarget] 本次页位置，缺省刷新当前页。
   * @param {boolean} [hgFocus=false] 仅用户主动翻页或重试时，成功后定位列表开头。
   */
  hgLoadMine = async (hgTarget = this.state.hgMinePage, hgFocus = false) => {
    const hgSeq = ++this.hgMineSeq; // 本次读取身份，防止并行刷新或卸载后的旧响应覆盖列表。
    const hgFindSeq = this.hgFindSeq; // 用户开始或清除编号查询后，后台翻页不能抢焦点。
    this.hgMineFlight = true;
    this.hgMineRetry = null;
    this.setState({ hgMineLoading: true, hgMineError: "" });
    try {
      const hgPage = await HGCommerceVM.mine(hgTarget.cursor);
      if (!this.hgMounted || hgSeq !== this.hgMineSeq) return;
      const hgNext = hgPage?.nextCursor; // 仅使用服务端发回的非重复游标；空页也可能仍有后续。
      this.setState(
        {
          hgProducts: Array.isArray(hgPage?.list) ? hgPage.list : [],
          hgMinePage: hgTarget,
          hgNext:
            hgPage?.hasMore &&
            typeof hgNext === "string" &&
            hgNext !== hgTarget.cursor
              ? hgNext
              : "",
        },
        () => {
          if (
            !hgFocus ||
            hgSeq !== this.hgMineSeq ||
            hgFindSeq !== this.hgFindSeq ||
            this.state.hgFound
          )
            return;
          const hgRegion = this.hgMineRegion.current; // 结果更新完成后才移动焦点和外层滚动位置。
          hgRegion?.focus({ preventScroll: true });
          hgRegion?.scrollIntoView({ block: "start" });
        }
      );
    } catch (hgError) {
      if (this.hgMounted && hgSeq === this.hgMineSeq) {
        this.hgMineRetry = hgTarget;
        this.setState({
          hgMineError: hgError?.message || "读取人民币商品失败，请重试。",
        });
      }
    } finally {
      if (this.hgMounted && hgSeq === this.hgMineSeq) {
        this.hgMineFlight = false;
        this.setState({ hgMineLoading: false });
      }
    }
  };

  /** 编号命中和写入期间不切换列表；同步拦截尚未渲染禁用状态的重复点击。 */
  hgCanTurnMinePage = () =>
    this.state.hgMerchant?.status === 1 &&
    !this.state.hgFound &&
    !this.hgMineFlight &&
    !this.hgFlight;

  /** CollectionView 只发出相邻页意图，页面维护服务端游标与有界返回历史。 */
  hgChangeMinePage = ({ current }) => {
    if (!this.hgCanTurnMinePage()) return;
    const { hgMinePage, hgNext } = this.state;
    if (current === hgMinePage.current + 1 && hgNext) {
      return this.hgLoadMine(
        {
          cursor: hgNext,
          current,
          history: [...hgMinePage.history, hgMinePage.cursor].slice(
            -HGMaxMallBackPages
          ),
        },
        true
      );
    }
    if (current === hgMinePage.current - 1 && hgMinePage.history.length) {
      return this.hgLoadMine(
        {
          cursor: hgMinePage.history.at(-1), // 允许空字符串，代表返回第一页。
          current,
          history: hgMinePage.history.slice(0, -1),
        },
        true
      );
    }
  };

  /** 重试失败的目标页，而不是重新读取上一次成功页。 */
  hgRetryMinePage = () => {
    if (this.hgCanTurnMinePage() && this.hgMineRetry)
      return this.hgLoadMine(this.hgMineRetry, true);
  };

  hgLoadPending = async (hgCursor = "") => {
    try {
      const hgPage = await HGCommerceVM.pending(hgCursor);
      if (this.hgMounted)
        this.setState({
          hgPending: hgPage?.list || [],
          hgPendingNext: hgPage?.hasMore ? hgPage.nextCursor : "",
          hgReviewDetail: null,
        });
    } catch (hgError) {
      if (this.hgMounted) this.setState({ hgError: hgError.message });
    }
  };

  /** 写操作失败仍保留本地草稿和已上传媒体供安全重试。 */
  hgWrite = async (hgAction, hgSuccess) => {
    if (this.hgFlight) return;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      await hgAction();
      if (this.hgMounted) this.setState({ hgNotice: hgSuccess });
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({ hgError: hgError?.message || "操作失败，请重试" });
    } finally {
      this.hgFlight = false;
      if (this.hgMounted) this.setState({ hgBusy: false });
    }
  };

  hgUpdateDraft = (hgKey, hgValue) =>
    this.setState((hgState) => ({
      hgDraft: { ...hgState.hgDraft, [hgKey]: hgValue },
    }));

  /** 每行规格按「维度:值,维度:值」输入，最多三维；服务端再验唯一性和笛卡尔积。 */
  hgParseSpecs = (hgText) => {
    if (!hgText.trim()) return {};
    const hgSpecs = {}; // 一行 SKU 的规范化键值；重复维度由此处拒绝。
    for (const hgPart of hgText.split(",")) {
      const hgPair = hgPart.split(":").map((hgValue) => hgValue.trim()); // 每个维度仅允许一个分隔冒号。
      if (hgPair.length !== 2 || !hgPair[0] || !hgPair[1] || hgSpecs[hgPair[0]])
        throw new Error("规格填写格式为 颜色:黑色,容量:256GB，维度不能重复");
      hgSpecs[hgPair[0]] = hgPair[1];
    }
    if (Object.keys(hgSpecs).length > 3)
      throw new Error("最多设置三个规格维度");
    return hgSpecs;
  };

  /** 金额和库存只接受明确有界的文本；后端依旧以分和库存范围做最终校验。 */
  hgPayload = (hgImageURLs) => {
    const hgDraft = this.state.hgDraft; // 当前商家表单，不是后端权威商品快照。
    if (!hgDraft.categoryId || !hgDraft.title.trim() || !hgImageURLs.length)
      throw new Error("请选择类目、填写标题并上传至少一张图片");
    return {
      categoryId: hgDraft.categoryId,
      productType: "PHYSICAL",
      title: hgDraft.title.trim(),
      subtitle: hgDraft.subtitle.trim(),
      description: hgDraft.description.trim(),
      imageURLs: hgImageURLs,
      skus: hgDraft.skus.map((hgSKU) => {
        if (!/^(?:0|[1-9]\d{0,5})$/.test(hgSKU.stock))
          throw new Error("库存须为0-100000件整数");
        return {
          skuCode: hgSKU.skuCode.trim(),
          specs: this.hgParseSpecs(hgSKU.specs),
          priceCent: hgYuanToCent(hgSKU.price),
          initialStock: Number(hgSKU.stock),
        };
      }),
      ...(this.state.hgEditing
        ? { expectedVersion: this.state.hgVersion }
        : {}),
    };
  };

  /** 本地校验文件数量、类型与大小；上传成功后不允许变更当前批次次序。 */
  hgChooseImages = (hgEvent) => {
    const hgFiles = Array.from(hgEvent.target.files || []); // 当前选择的文件，可能来自多选。
    hgEvent.target.value = "";
    if (this.state.hgUploaded.length || this.state.hgPendingCreate) {
      this.setState({
        hgError: "当前草稿已部分上传或等待创建结果，请先完成重试",
      });
      return;
    }
    if (
      this.state.hgDraft.imageURLs.length +
        this.state.hgFiles.length +
        hgFiles.length >
        20 ||
      hgFiles.some(
        (hgFile) =>
          !["image/jpeg", "image/png", "image/webp", "image/avif"].includes(
            hgFile.type
          ) ||
          hgFile.size < 1 ||
          hgFile.size > 5 << 20
      )
    ) {
      this.setState({
        hgError: "最多20张 JPG/PNG/WebP/AVIF 图片，每张不超过5 MiB",
      });
      return;
    }
    const hgPreviews = hgFiles.map((hgFile) => URL.createObjectURL(hgFile)); // blob URL 仅本机预览。
    this.setState((hgState) => ({
      hgFiles: [...hgState.hgFiles, ...hgFiles],
      hgPreviews: [...hgState.hgPreviews, ...hgPreviews],
      hgError: "",
    }));
  };

  /** 未上传本地图片可移除并释放预览地址；上传中的批次禁止重排以保持续传对应关系。 */
  hgRemoveLocalImage = (hgIndex) => {
    if (
      this.state.hgBusy ||
      this.state.hgUploaded.length ||
      this.state.hgPendingCreate
    )
      return;
    URL.revokeObjectURL(this.state.hgPreviews[hgIndex]);
    this.setState((hgState) => ({
      hgFiles: hgState.hgFiles.filter((_, hgOffset) => hgOffset !== hgIndex),
      hgPreviews: hgState.hgPreviews.filter(
        (_, hgOffset) => hgOffset !== hgIndex
      ),
    }));
  };

  /** 提交之前依次上传；创建失败冻结原请求正文/幂等键，防止修改后重试创建第二件商品。 */
  hgSave = async (hgEvent) => {
    hgEvent.preventDefault();
    await this.hgWrite(async () => {
      let hgPending = this.state.hgPendingCreate; // 尚未确认是否成功创建的原始请求。
      if (!hgPending) {
        // 先验证金额、规格和必填项，避免无效表单也占用对象存储及媒体额度。
        this.hgPayload([
          ...this.state.hgDraft.imageURLs,
          ...this.state.hgFiles.map((_, hgIndex) => `local-image-${hgIndex}`),
        ]);
        const hgURLs = [...this.state.hgUploaded]; // 已上传图片按文件顺序续传。
        for (
          let hgIndex = hgURLs.length;
          hgIndex < this.state.hgFiles.length;
          hgIndex += 1
        ) {
          const hgResult = await HGCommerceVM.uploadImage(
            this.state.hgFiles[hgIndex]
          );
          if (!hgResult?.imageURL) throw new Error("图片上传响应异常");
          hgURLs.push(hgResult.imageURL);
          if (this.hgMounted) this.setState({ hgUploaded: [...hgURLs] });
        }
        const hgPayload = this.hgPayload([
          ...this.state.hgDraft.imageURLs,
          ...hgURLs,
        ]); // 已绑定旧图与新图，同款最多20张。
        hgPending = {
          body: hgPayload,
          requestId: this.state.hgEditing ? "" : hgSecureRequestId(),
        }; // 编辑使用版本锁，创建使用稳定幂等键。
        if (!this.state.hgEditing && this.hgMounted)
          this.setState({ hgPendingCreate: hgPending });
      }
      const hgProduct = this.state.hgEditing
        ? await HGCommerceVM.edit(this.state.hgEditing, hgPending.body)
        : await HGCommerceVM.create(hgPending.body, hgPending.requestId);
      if (!hgProduct?.productId)
        throw new Error(
          "草稿响应缺少商品编号，请按同一请求重试或先查询本人商品"
        );
      if (this.hgMounted) {
        this.hgRelease();
        this.setState({
          hgDraft: hgEmptyDraft(),
          hgEditing: "",
          hgVersion: 0,
          hgFiles: [],
          hgPreviews: [],
          hgUploaded: [],
          hgPendingCreate: null,
        });
        await this.hgReloadMerchant();
      }
    }, "草稿已保存；请在商品卡片中提交审核");
  };

  /** 本人已有草稿从授权详情恢复；切换前不能遗失结果未知的创建请求。 */
  hgEdit = async (hgProductId) => {
    if (this.state.hgPendingCreate || this.state.hgBusy) return;
    await this.hgWrite(async () => {
      const hgItem = await HGCommerceVM.mineDetail(hgProductId);
      if (this.hgMounted) {
        this.hgRelease();
        this.setState({
          hgEditing: hgProductId,
          hgVersion: hgItem.version,
          hgFiles: [],
          hgPreviews: [],
          hgUploaded: [],
          hgDraft: {
            categoryId: hgItem.categoryId,
            title: hgItem.title,
            subtitle: hgItem.subtitle,
            description: hgItem.description,
            imageURLs: hgItem.imageURLs || [],
            // 详情缺省 SKU 时以单行空规格兜底，避免空数据渲染崩溃。
            skus: (hgItem.skus || []).map((hgSKU) => ({
              skuCode: hgSKU.skuCode,
              specs: Object.entries(hgSKU.specs || {})
                .map(([hgKey, hgValue]) => `${hgKey}:${hgValue}`)
                .join(","),
              price: (hgSKU.priceCent / 100).toFixed(2),
              stock: String(hgSKU.initialStock),
            })),
          },
        });
      }
    }, "已读取草稿，请编辑后保存");
  };

  hgFind = async (hgEvent) => {
    hgEvent.preventDefault();
    const hgID = this.state.hgQuery.trim();
    const hgSeq = ++this.hgFindSeq; // 清空输入时丢弃已发起的旧查询。
    if (!hgID) {
      this.setState({ hgFound: null });
      return;
    }
    try {
      const hgFound = await HGCommerceVM.mineDetail(hgID);
      if (this.hgMounted && hgSeq === this.hgFindSeq)
        this.setState({ hgFound, hgError: "" });
    } catch (hgError) {
      if (this.hgMounted && hgSeq === this.hgFindSeq)
        this.setState({ hgFound: null, hgError: hgError.message });
    }
  };

  /** 写操作都携带当前版本；成功后刷新，重复提交由后端状态机拒绝。 */
  hgTransition = (hgItem, hgAction) =>
    this.hgWrite(async () => {
      await HGCommerceVM[hgAction](hgItem.productId, hgItem.version);
      if (!this.hgMounted) return;
      await this.hgLoadMine();
      if (!this.hgMounted || this.state.hgFound?.productId !== hgItem.productId)
        return;
      const hgSeq = this.hgFindSeq; // 刷新精确命中项时也不能覆盖后来清除或更换的查询。
      const hgFound = await HGCommerceVM.mineDetail(hgItem.productId);
      if (this.hgMounted && hgSeq === this.hgFindSeq)
        this.setState({ hgFound });
    }, "状态已更新，请查看最新审核与销售状态");

  /** 归档不可恢复，明确二次确认；历史审核版本和已绑定图片由服务端保留。 */
  hgArchive = (hgItem) => {
    if (
      this.hgFlight ||
      this.state.hgMerchant?.status !== 1 ||
      this.state.hgPendingCreate ||
      hgItem.auditStatus === "PENDING" ||
      ["DELETED", "BANNED"].includes(hgItem.saleStatus)
    )
      return;
    if (
      !window.confirm(
        `确定永久归档 ${hgItem.title}？归档后不可恢复，历史审核资料仍保留。`
      )
    )
      return;
    this.hgTransition(hgItem, "archive");
  };

  hgReview = (hgItem, hgApprove) =>
    this.hgWrite(async () => {
      if (
        this.state.hgReviewDetail?.productId !== hgItem.productId ||
        this.state.hgReviewDetail.version !== hgItem.version
      )
        throw new Error("请先打开当前版本的完整审核资料");
      await HGCommerceVM.review(
        hgItem.productId,
        hgApprove,
        hgApprove ? "" : this.state.hgReason.trim(),
        hgItem.version
      );
      await this.hgLoadPending();
      if (this.hgMounted) this.setState({ hgReason: "" });
    }, "审核结果已保存");

  hgDeleteImage = (hgURL) =>
    this.hgWrite(async () => {
      await HGCommerceVM.deleteImage(hgURL);
      if (this.hgMounted)
        this.setState((hgState) => ({
          hgUnused: hgState.hgUnused.filter((hgItem) => hgItem !== hgURL),
        }));
    }, "未绑定图片已清理");

  /** 平台永久封禁要求明确核对编号与理由；不破坏现有订单。 */
  hgBan = (hgEvent) => {
    hgEvent.preventDefault();
    const hgProductId = this.state.hgBanProduct.trim();
    const hgReason = this.state.hgBanReason.trim();
    if (
      !hgProductId ||
      !hgReason ||
      !window.confirm(`确认封禁 ${hgProductId}？封禁后不能产生新订单。`)
    )
      return;
    return this.hgWrite(async () => {
      await HGCommerceVM.ban(hgProductId, hgReason);
      if (this.hgMounted) {
        this.setState({ hgBanProduct: "", hgBanReason: "" });
        await this.hgLoadPending();
      }
    }, "商品已封禁，历史订单仍保留");
  };

  /** 审核员先读取待审版本完整资料，审批期间不展示过期详情。 */
  hgOpenReview = (hgItem) =>
    this.hgWrite(async () => {
      const hgDetail = await HGCommerceVM.pendingDetail(hgItem.productId); // 待审版本，非公开版本。
      if (hgDetail.version !== hgItem.version)
        throw new Error("待审版本已更新，请刷新列表后再审核");
      if (this.hgMounted)
        this.setState({ hgReviewDetail: hgDetail, hgReason: "" });
    }, "请核对完整资料后作出审核决定");

  /** 审核员核对同一待审快照的实际名称和标准归类。 */
  renderReviewSpecValues(hgValues) {
    if (!hgValues?.length) return null;
    return (
      <section aria-label="待审自定义属性值">
        <h4>待审自定义属性值</h4>
        <ul>
          {hgValues.map(
            ({ attributeId, attributeName, valueId, label, standardLabel }) => (
              <li key={`${attributeId}:${valueId}`}>
                {attributeName}：{label} · 标准归类：{standardLabel || "未映射"}
              </li>
            )
          )}
        </ul>
      </section>
    );
  }

  /** 版本、状态机及价格库存弹窗保留在人民币商家页；通用 Cell 只提供操作区。 */
  renderCardActions(hgItem, hgFrozen, hgBusy) {
    if (hgFrozen && hgItem.auditStatus !== "REJECTED") return null;
    return (
      <>
        {!hgFrozen && hgItem.auditStatus === "DRAFT" && (
          <button
            type="button"
            className={styles.btn}
            disabled={hgBusy}
            onClick={() => this.hgTransition(hgItem, "submit")}
          >
            提交审核
          </button>
        )}
        {!!hgItem.publishedVersion && !hgFrozen && (
          <button
            type="button"
            className={styles.btnGhost}
            disabled={hgBusy}
            onClick={() =>
              this.setState({ hgOfferProduct: hgItem, hgEditing: "" })
            }
          >
            价格库存
          </button>
        )}
        {hgItem.auditStatus === "REJECTED" && (
          <span className={styles.fieldHint}>请编辑草稿生成新版本后再提交</span>
        )}
        {hgItem.auditStatus === "APPROVED" &&
          hgItem.saleStatus === "OFF_SHELF" && (
            <button
              type="button"
              className={styles.btn}
              disabled={hgBusy}
              onClick={() => this.hgTransition(hgItem, "publish")}
            >
              确认上架
            </button>
          )}
        {hgItem.saleStatus === "ON_SHELF" && (
          <button
            type="button"
            className={styles.btnGhost}
            disabled={hgBusy}
            onClick={() => this.hgTransition(hgItem, "unpublish")}
          >
            下架
          </button>
        )}
      </>
    );
  }

  /** 本人列表允许展示该版本的授权主图，图片适配不改变审核/销售状态定义。 */
  renderCard = (hgItem) => {
    const { hgBusy, hgPendingCreate, hgMerchant, hgMineLoading, hgFound } =
      this.state;
    const hgCardBusy = hgBusy || (hgMineLoading && !hgFound); // 切页期间旧卡片只读，不同时对旧页写入。
    const hgFrozen = ["DELETED", "BANNED"].includes(hgItem.saleStatus); // 归档或封禁不可再编辑、归档。
    const hgStatus = hgFrozen
      ? {
          label: hgItem.saleStatus === "BANNED" ? "已封禁" : "已归档",
          tone: "neutral",
        }
      : hgItem.saleStatus === "ON_SHELF"
      ? { label: "已上架", tone: "positive" }
      : {
          DRAFT: { label: "草稿", tone: "neutral" },
          PENDING: { label: "待审", tone: "pending" },
          APPROVED: { label: "已通过", tone: "positive" },
          REJECTED: { label: "已驳回", tone: "negative" },
        }[hgItem.auditStatus] ?? { label: "已下架", tone: "neutral" }; // 徽标只呈现状态，不授予任何权限。
    const hgCanManage = hgMerchant?.status === 1; // 本人店铺准入；服务端仍验证归属、版本与状态。
    const hgCanEdit =
      hgCanManage && !hgFrozen && hgItem.auditStatus !== "PENDING";
    const hgProduct = hgProductPresentation({
      productId: hgItem.productId,
      title: hgItem.title,
      description: hgItem.subtitle || hgItem.description,
      price: hgCentToYuan(hgItem.minPriceCent),
      imageCount: `${hgItem.imageURLs?.length || 0} 张图片`,
      image: hgProductImage(hgItem),
      status: hgStatus,
    });
    return (
      <HGProductCell
        product={hgProduct}
        mode="management"
        layout="card"
        permissions={{ edit: hgCanEdit, archive: hgCanEdit }}
        busy={hgCardBusy}
        editTo={
          hgItem.templateVersion
            ? hgCommercePublishURL(hgItem.productId)
            : undefined
        }
        editLabel="编辑草稿"
        editDisabled={Boolean(hgPendingCreate)}
        archiveLabel="永久归档"
        archiveDisabled={Boolean(hgPendingCreate)}
        onEdit={this.hgEdit}
        onArchive={(hgProductId) => {
          if (hgProductId === hgItem.productId) this.hgArchive(hgItem);
        }}
        actions={
          hgCanManage
            ? this.renderCardActions(hgItem, hgFrozen, hgCardBusy)
            : null
        }
      />
    );
  };

  /** 本页以响应式网格承载最多 20 张卡片；查询命中时暂停分页，清除查询恢复原页。 */
  renderProductCollection() {
    const {
      hgProducts,
      hgFound,
      hgMinePage,
      hgNext,
      hgMineLoading,
      hgMineError,
      hgBusy,
    } = this.state;
    const hgItems = hgFound ? [hgFound] : hgProducts; // 精确查询不覆盖保存的服务端游标页。
    const hgError = hgFound ? "" : hgMineError; // 本人列表的错误不覆盖精确命中。
    const hgHasPreviousPage = hgMinePage.history.length > 0; // 首页的空游标也保存在历史中。
    const hgEmpty = !hgError ? (
      <div className={styles.empty}>
        <strong>
          {hgMinePage.current > 1 || hgNext
            ? "本页暂无人民币商品"
            : "暂时没有人民币商品"}
        </strong>
        <span>
          {hgHasPreviousPage || hgNext
            ? "可翻至相邻页继续查看。"
            : "点击「新增商品」保存第一份草稿并提交审核。"}
        </span>
      </div>
    ) : null; // 网络错误不展示为无商品。
    if (
      !hgItems.length &&
      !hgError &&
      !hgMineLoading &&
      !hgNext &&
      hgMinePage.current === 1
    )
      return hgEmpty;

    /** @type {import("../../../components/hg_collection_view/hg_collection_view_contract.js").HGCollectionCursorPagination|false} */
    const hgPagination = hgFound
      ? false
      : {
          mode: "cursor",
          current: hgMinePage.current,
          pageSize: hgMinePageSize,
          hasPreviousPage: hgHasPreviousPage,
          hasNextPage: Boolean(hgNext),
          hideOnSinglePage: false,
        };
    return (
      <section
        ref={this.hgMineRegion}
        tabIndex={-1}
        className={styles.commerceCollection}
        aria-label="人民币商品结果"
      >
        {hgError && (
          <div className={styles.errorBar}>
            <span role="alert">{hgError}</span>{" "}
            <button
              type="button"
              className={styles.btnGhost}
              disabled={hgBusy}
              onClick={this.hgRetryMinePage}
            >
              重试读取商品
            </button>
          </div>
        )}
        <HGCollectionView
          items={hgItems}
          getKey={hgProductKey}
          renderCell={this.renderCard}
          fillHeight={false}
          layout={HG_COLLECTION_LAYOUT.GRID}
          columnMinWidth={hgMineCardWidth}
          pageKey={hgFound ? hgFound.productId : hgMinePage.cursor}
          align="left"
          ariaLabel="人民币商品列表"
          loading={!hgFound && (hgMineLoading || hgBusy)}
          empty={hgEmpty}
          emptyText={null}
          loadedText={null}
          pagination={hgPagination}
          onChange={this.hgChangeMinePage}
        />
      </section>
    );
  }

  /** 草稿基本信息；类目仅展示服务端返回的可经营叶子类目。 */
  renderDraftDetails() {
    const { hgDraft, hgCategories } = this.state; // 当前输入与服务端允许选择的类目，空列表表示暂无可选类目。
    return (
      <>
        <div className={styles.field}>
          <label htmlFor="commerce-category">经营类目</label>
          <select
            id="commerce-category"
            required
            value={hgDraft.categoryId}
            onChange={(hgEvent) =>
              this.hgUpdateDraft("categoryId", hgEvent.target.value)
            }
          >
            <option value="">请选择已启用叶子类目</option>
            {hgCategories.map((hgCategory) => (
              <option key={hgCategory.categoryId} value={hgCategory.categoryId}>
                {hgCategory.name}
              </option>
            ))}
          </select>
        </div>
        {!hgCategories.length && !hgDraft.categoryId && (
          <p className={styles.fieldHint}>
            暂无可经营的普通叶子类目，请联系管理员创建或启用类目后再保存草稿。
          </p>
        )}
        <div className={styles.field}>
          <label htmlFor="commerce-title">商品名称</label>
          <input
            id="commerce-title"
            required
            maxLength={120}
            value={hgDraft.title}
            onChange={(hgEvent) =>
              this.hgUpdateDraft("title", hgEvent.target.value)
            }
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="commerce-subtitle">副标题</label>
          <input
            id="commerce-subtitle"
            maxLength={200}
            value={hgDraft.subtitle}
            onChange={(hgEvent) =>
              this.hgUpdateDraft("subtitle", hgEvent.target.value)
            }
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="commerce-description">纯文本介绍</label>
          <textarea
            id="commerce-description"
            maxLength={4096}
            value={hgDraft.description}
            onChange={(hgEvent) =>
              this.hgUpdateDraft("description", hgEvent.target.value)
            }
          />
        </div>
      </>
    );
  }

  /** 已绑定图片与本地预览分开展示；未上传前可移除本地图片。 */
  renderDraftImages() {
    const { hgDraft, hgPreviews, hgUploaded } = this.state; // 图片 URL、预览及已上传项均属于当前草稿批次。
    return (
      <>
        <div className={styles.field}>
          <label htmlFor="commerce-images">
            展示图片（1-20张，首图为主图）
          </label>
          <input
            id="commerce-images"
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/avif"
            onChange={this.hgChooseImages}
          />
        </div>
        <div className={styles.imgGrid}>
          {hgDraft.imageURLs.map((hgURL) => (
            <div key={hgURL} className={styles.imgItem}>
              <img src={normalizeVideoCoverUrl(hgURL)} alt="已绑定商品图片" />
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() =>
                  this.hgUpdateDraft(
                    "imageURLs",
                    hgDraft.imageURLs.filter((hgImage) => hgImage !== hgURL)
                  )
                }
              >
                不用于新版
              </button>
            </div>
          ))}
          {hgPreviews.map((hgURL, hgIndex) => (
            <div key={hgURL} className={styles.imgItem}>
              <img src={hgURL} alt="本地图片预览" />
              <button
                type="button"
                className={styles.btnGhost}
                disabled={!!hgUploaded.length}
                onClick={() => this.hgRemoveLocalImage(hgIndex)}
              >
                移除此图
              </button>
            </div>
          ))}
        </div>
      </>
    );
  }

  /** 单行 SKU 保留原有输入顺序和最多 200 款的限制。 */
  renderDraftSkus() {
    const { hgDraft, hgEditing } = this.state; // SKU 输入来自当前草稿；编辑 ID 用于区分创建与编辑的列表键。
    return (
      <>
        <h3 className={styles.subTitle}>销售规格（最多200款）</h3>
        {hgDraft.skus.map((hgSKU, hgIndex) => (
          <div
            className={styles.commerceSku}
            key={`${hgEditing || "new"}-${hgIndex}`}
          >
            <label>
              编码
              <input
                required
                maxLength={64}
                value={hgSKU.skuCode}
                onChange={(hgEvent) =>
                  this.hgSku(hgIndex, "skuCode", hgEvent.target.value)
                }
              />
            </label>
            <label>
              规格（例：颜色:黑色,容量:256GB）
              <input
                value={hgSKU.specs}
                onChange={(hgEvent) =>
                  this.hgSku(hgIndex, "specs", hgEvent.target.value)
                }
              />
            </label>
            <label>
              单买价（元）
              <input
                required
                inputMode="decimal"
                value={hgSKU.price}
                onChange={(hgEvent) =>
                  this.hgSku(hgIndex, "price", hgEvent.target.value)
                }
              />
            </label>
            <label>
              初始库存（件）
              <input
                required
                inputMode="numeric"
                value={hgSKU.stock}
                onChange={(hgEvent) =>
                  this.hgSku(hgIndex, "stock", hgEvent.target.value)
                }
              />
            </label>
            {hgDraft.skus.length > 1 && (
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() =>
                  this.hgUpdateDraft(
                    "skus",
                    hgDraft.skus.filter((_, hgOffset) => hgOffset !== hgIndex)
                  )
                }
              >
                移除规格
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className={styles.btnGhost}
          disabled={hgDraft.skus.length >= 200}
          onClick={() =>
            this.hgUpdateDraft("skus", [
              ...hgDraft.skus,
              { skuCode: "", specs: "", price: "", stock: "" },
            ])
          }
        >
          添加规格
        </button>
      </>
    );
  }

  /** 保存与重置保持在 fieldset 外，结果未知时允许重试原创建请求。 */
  renderDraftActions() {
    const { hgBusy, hgPendingCreate, hgUploaded } = this.state; // 写入中禁用操作；待确认请求只允许原样重试。
    return (
      <>
        <div className={styles.actions}>
          <button type="submit" className={styles.btn} disabled={hgBusy}>
            {hgPendingCreate ? "重试同一次创建" : "保存草稿"}
          </button>
          <button
            type="button"
            className={styles.btnGhost}
            disabled={hgBusy || !!hgPendingCreate || !!hgUploaded.length}
            onClick={() => {
              this.hgRelease();
              this.setState({
                hgEditing: "",
                hgVersion: 0,
                hgDraft: hgEmptyDraft(),
                hgFiles: [],
                hgPreviews: [],
                hgUploaded: [],
              });
            }}
          >
            重置表单
          </button>
        </div>
        {hgPendingCreate && (
          <p className={styles.formHint}>
            创建结果未知，表单已冻结；请用同一请求重试，不要重复创建。
          </p>
        )}
      </>
    );
  }

  /** 草稿表单组装；冻结待确认的创建正文，但不阻断同一请求的重试。 */
  renderDraft() {
    const { hgBusy, hgPendingCreate } = this.state; // fieldset 禁用期间不允许修改请求正文。
    return (
      <form className={styles.publishForm} onSubmit={this.hgSave}>
        <fieldset
          className={styles.commerceFieldset}
          disabled={hgBusy || !!hgPendingCreate}
        >
          <legend>
            {this.state.hgEditing ? "编辑待审版本" : "创建人民币商品草稿"}
          </legend>
          <p className={styles.fieldHint}>
            普通实物商品的正式支付宝/微信支付尚未开放；debug 隔离交易不影响
            M币商品。
          </p>
          {this.renderDraftDetails()}
          {this.renderDraftImages()}
          {this.renderDraftSkus()}
        </fieldset>
        {this.renderDraftActions()}
      </form>
    );
  }

  hgSku = (hgIndex, hgKey, hgValue) =>
    this.setState((hgState) => ({
      hgDraft: {
        ...hgState.hgDraft,
        skus: hgState.hgDraft.skus.map((hgItem, hgOffset) =>
          hgOffset === hgIndex ? { ...hgItem, [hgKey]: hgValue } : hgItem
        ),
      },
    }));

  /** 平台审核区只保留待审队列；普通类目维护已独立为「普通类目管理」子菜单页面。 */
  renderAdmin() {
    if (!this.state.hgCanReview) return null;
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <h3>平台审核 · 人民币商品</h3>
        </div>
        <div className={styles.sectionBody}>
          <details className={styles.pendingPanel}>
            <summary>封禁商品（保留历史订单）</summary>
            <form className={styles.commerceFieldset} onSubmit={this.hgBan}>
              <label>
                商品编号
                <input
                  required
                  maxLength={64}
                  value={this.state.hgBanProduct}
                  onChange={(hgEvent) =>
                    this.setState({ hgBanProduct: hgEvent.target.value })
                  }
                />
              </label>
              <label>
                封禁原因
                <input
                  required
                  maxLength={256}
                  value={this.state.hgBanReason}
                  onChange={(hgEvent) =>
                    this.setState({ hgBanReason: hgEvent.target.value })
                  }
                />
              </label>
              <button
                type="submit"
                className={styles.btnDanger}
                disabled={this.state.hgBusy}
              >
                封禁商品
              </button>
            </form>
          </details>
          {this.state.hgPending.length ? (
            this.state.hgPending.map((hgItem) => (
              <div key={hgItem.productId} className={styles.pendingPanel}>
                <strong>
                  {hgItem.title} · {hgItem.productId} ·{" "}
                  {hgCentToYuan(hgItem.minPriceCent)}
                </strong>
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={this.state.hgBusy}
                  onClick={() => this.hgOpenReview(hgItem)}
                >
                  查看完整待审资料
                </button>
                {this.state.hgReviewDetail?.productId === hgItem.productId &&
                  this.state.hgReviewDetail.version === hgItem.version && (
                    <div className={styles.commerceReviewDetail}>
                      <p>
                        商家：{hgItem.merchantId} · 类目：
                        {this.state.hgReviewDetail.categoryId}
                      </p>
                      <HGProductDetailFrame>
                        <HGProductOverview
                          hgProduct={this.state.hgReviewDetail}
                        >
                          <h4>{this.state.hgReviewDetail.title}</h4>
                          <p>{this.state.hgReviewDetail.subtitle}</p>
                          {!!this.state.hgReviewDetail.presentation
                            ?.videoSubmissionId && (
                            <Link
                              to={ROUTE_PATH.BILI_VIDEO_CONTENT.replace(
                                ":contentKey",
                                encodeURIComponent(
                                  this.state.hgReviewDetail.presentation
                                    .videoSubmissionId
                                )
                              )}
                            >
                              查看待审商品关联视频
                            </Link>
                          )}
                        </HGProductOverview>
                        <HGProductDetailContent
                          hgProduct={this.state.hgReviewDetail}
                        />
                      </HGProductDetailFrame>
                      {this.state.hgReviewDetail.attributeDisplay?.map(
                        (hgAttr) => (
                          <p key={hgAttr.name}>
                            {hgAttr.name}：{hgAttr.values.join("、")}
                            {hgAttr.unit ? ` ${hgAttr.unit}` : ""}
                          </p>
                        )
                      )}
                      {this.renderReviewSpecValues(
                        this.state.hgReviewDetail.reviewSpecValues
                      )}
                      <ul>
                        {(this.state.hgReviewDetail.skus || []).map((hgSKU) => (
                          <li key={hgSKU.skuId}>
                            {hgSKU.skuCode} ·{" "}
                            {Object.entries(hgSKU.specs || {})
                              .map(([hgKey, hgValue]) => `${hgKey}：${hgValue}`)
                              .join("、") || "默认规格"}{" "}
                            · {hgCentToYuan(hgSKU.priceCent)} · 库存建议{" "}
                            {hgSKU.initialStock} 件
                          </li>
                        ))}
                      </ul>
                      <label>
                        驳回原因
                        <input
                          maxLength={256}
                          value={this.state.hgReason}
                          onChange={(hgEvent) =>
                            this.setState({ hgReason: hgEvent.target.value })
                          }
                        />
                      </label>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={styles.btn}
                          disabled={this.state.hgBusy}
                          onClick={() => this.hgReview(hgItem, true)}
                        >
                          审核通过
                        </button>
                        <button
                          type="button"
                          className={styles.btnDanger}
                          disabled={
                            this.state.hgBusy || !this.state.hgReason.trim()
                          }
                          onClick={() => this.hgReview(hgItem, false)}
                        >
                          驳回
                        </button>
                      </div>
                    </div>
                  )}
              </div>
            ))
          ) : (
            <p className={styles.empty}>当前暂无待审商品</p>
          )}
          {this.state.hgPendingNext && (
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => this.hgLoadPending(this.state.hgPendingNext)}
            >
              下一页待审商品
            </button>
          )}
        </div>
      </section>
    );
  }

  render() {
    const {
      hgMerchant,
      hgLoading,
      hgError,
      hgNotice,
      hgUnused,
      hgOfferProduct,
    } = this.state;
    return (
      <main className={styles.page} aria-label="生产人民币商品工作台">
        {hgError && (
          <p role="alert" className={styles.errorBar}>
            {hgError}
          </p>
        )}
        {hgNotice && (
          <p role="status" className={styles.noticeBar}>
            {hgNotice}
          </p>
        )}
        <section className={styles.panel}>
          <div className={styles.head}>
            <h2>人民币商品 · 发布与管理</h2>
            {hgMerchant?.shopName && (
              <span className={styles.headSmall}>{hgMerchant.shopName}</span>
            )}
            {hgMerchant?.status === 1 && (
              <Link className={styles.btnGhost} to={hgCommercePublishURL()}>
                新增商品
              </Link>
            )}
            {hgMerchant?.status === 1 && this.props.hgMembershipPlansURL && (
              <Link
                className={styles.btnGhost}
                to={this.props.hgMembershipPlansURL}
              >
                会员权益方案
              </Link>
            )}
          </div>
          <p className={styles.desc}>
            与 M币商品及旧 debug 商城独立；正式人民币付款仍未开放，debug
            可在独立测试工作台验证交易。
          </p>
          {import.meta.env.MODE === "debug" && (
            <p>
              <Link to={ROUTE_PATH.COMMERCE_DEBUG_TRADE}>
                打开隔离交易工作台（库存盘点 / 本店发货）
              </Link>
            </p>
          )}
          {["pre", "release"].includes(import.meta.env.MODE) && (
            <p>
              <Link to={`${ROUTE_PATH.COMMERCE_CHECKOUT}?view=seller`}>
                本店正式订单与发货
              </Link>
            </p>
          )}
          {hgLoading ? (
            <p role="status" className={styles.loading}>
              正在加载商家商品...
            </p>
          ) : hgMerchant?.status === 1 ? (
            <>
              <form className={styles.toolbar} onSubmit={this.hgFind}>
                <input
                  aria-label="按商品编号精确查询"
                  placeholder="按商品编号精确查询"
                  value={this.state.hgQuery}
                  onChange={(hgEvent) => {
                    this.hgFindSeq += 1;
                    this.setState({
                      hgQuery: hgEvent.target.value,
                      hgFound: null,
                    });
                  }}
                />
                <button type="submit" className={styles.btnGhost}>
                  查询
                </button>
                <button
                  type="button"
                  className={styles.btnGhost}
                  onClick={() => {
                    this.hgFindSeq += 1;
                    this.setState({ hgQuery: "", hgFound: null });
                  }}
                >
                  清除
                </button>
              </form>
              {this.renderProductCollection()}
              {this.state.hgEditing && this.renderDraft()}
              {hgOfferProduct && (
                <HGCommerceOfferEditor
                  key={hgOfferProduct.productId}
                  hgProductId={hgOfferProduct.productId}
                  hgMembership={
                    hgOfferProduct.productType === "MEMBERSHIP_CARD"
                  }
                  hgOnClose={() => this.setState({ hgOfferProduct: null })}
                  hgOnUpdate={() => {
                    this.setState({ hgFound: null });
                    void this.hgLoadMine();
                  }}
                />
              )}
              {!!hgUnused.length && (
                <section className={styles.sectionCard}>
                  <div className={styles.sectionHead}>
                    <h3>未使用图片 · {hgUnused.length}/20</h3>
                  </div>
                  <div className={styles.sectionBody}>
                    <div className={styles.imgGrid}>
                      {hgUnused.map((hgURL) => (
                        <div key={hgURL} className={styles.imgItem}>
                          <img
                            src={normalizeVideoCoverUrl(hgURL)}
                            alt="未绑定商品图片"
                            loading="lazy"
                          />
                          <button
                            type="button"
                            className={styles.btnGhost}
                            disabled={
                              this.state.hgBusy ||
                              this.state.hgUploaded.includes(hgURL)
                            }
                            onClick={() => this.hgDeleteImage(hgURL)}
                          >
                            清理
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              )}
            </>
          ) : (
            <div className={styles.empty}>
              完成商家入驻审批后可发布人民币商品；管理员可在下方审核。
            </div>
          )}
        </section>
        {this.renderAdmin()}
      </main>
    );
  }
}

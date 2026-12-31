import React from "react";
import { Link } from "react-router-dom";
import { hgImageUrl } from "../../../../components/hg_image/hg_image_policy.js";
import HGIconPage from "../../../../components/hg_icon/hg_icon_page.jsx";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import { normalizeVideoCoverUrl } from "../../bilibili/hg_bili_media_url.js";
import {
  HGProductDetailFrame,
  HGProductLowerLayout,
  HGProductOverview,
} from "../hg_commerce_product_content/hg_product_detail_layout.jsx";
import HGProductImageViewer from "../hg_commerce_product_content/hg_product_image_viewer.jsx";
import { hgMatchedSKU, hgRestoreSKUSelection } from "../hg_commerce_sku.js";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceVM from "../hg_commerce_vm.js";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";
import detail from "./hg_commerce_buyer_detail.module.css";
import HGCommerceDetailTabs from "./hg_commerce_detail_tabs.jsx";
import HGCommercePurchasePanel from "./hg_commerce_purchase_panel.jsx";
import HGCommerceShopSidebar from "./hg_commerce_shop_sidebar.jsx";

/** 人民币商品只展示同一已审核版本；服务器仍重新判断购买资格、库存与实际成交金额。 */
export default class HGCommerceBuyerDetail extends React.Component {
  static defaultProps = {
    hgProductId: "", // 路由中的商品业务 ID；缺省不请求。
    hgPreferredSKU: "", // 列表或分享传入的 SKU；空时采用服务端默认款。
    hgPageNavigator: undefined, // 注入现有返回导航，缺省由 Link 返回商品目录。
    hgOnSKUChange: undefined, // 路由壳可同步 URL，只携带匹配后的稳定 SKU ID。
  };

  state = {
    hgProduct: null, // 已审核首次摘要；SKU 查询失败时仍允许浏览。
    hgOptions: null, // 公开规格矩阵；null 代表未取得。
    hgSelection: {}, // 当前属性 ID 到值 ID。
    hgLoading: true, // 首屏商品摘要是否正在读取。
    hgOptionsLoading: true, // SKU 优先级与商品摘要分开，失败不阻止看图。
    hgOptionsError: "", // 规格读取错误。
    hgError: "", // 详情摘要错误。
    hgNotice: "", // 旧链接不能恢复原 SKU 时的说明。
    hgQuantity: "1", // 买家填写的件数，提交时校验 1–10；会员仅 1。
    hgCartBusy: false, // 正在完成购物车写入。
    hgCartMessage: "", // 加购结果或库存提示。
    hgCartError: "", // 加购失败仍可重试。
    hgFormalEnabled: false, // 只有对应环境和服务端渠道能力都满足才开放真实结算。
    hgSimEnabled: false, // 由当前站点的隔离能力决定，所有 Vite 环境均可探测。
    hgContent: null, // 懒读的结构化正文和附件；旧产品不需要单独查询。
    hgContentLoading: false, // 懒读取只允许一个在途请求。
    hgContentError: "", // 长图文档不可用时保留基础介绍。
    hgImagePreview: null, // 来自长图或参数区的独立预览媒体。
    hgVideoURL: "", // 用户点击后才解析可播放的视频地址。
    hgVideoLoading: false, // 对话框内保持反馈，避免连续读取同一资源。
    hgVideoError: "", // 视频撤销公开或加载失败后的反馈。
  };

  hgSequence = 0; // 切换商品或卸载后废弃上一批请求。
  hgMounted = false; // 站点结算能力与具体商品独立。
  hgCartFlight = null; // 同步加购门闩，避免两次点击落入同一拍。
  hgContentFlight = null; // 内容只在同一发布版本请求一次。
  hgVideoSequence = 0; // 关闭视频或换商品使迟到媒体结果过期。
  hgVideoDialog = React.createRef(); // 原生对话框管理焦点和 Escape。
  hgSimCapability = null; // 当前商品详情的能力探测生命周期。

  componentDidMount() {
    this.hgMounted = true;
    void this.hgLoad();
    void this.hgLoadFormalCapability();
    this.hgSimCapability = new AbortController();
    void HGSimTradeVM.capabilities({ signal: this.hgSimCapability.signal })
      .then((capability) => {
        if (this.hgMounted)
          this.setState({
            hgSimEnabled:
              capability?.simulation === true && capability.acceptNew === true,
          });
      })
      .catch(() => {}); // 普通资金实例没有路由，入口保持隐藏。
  }

  componentDidUpdate(hgPrevious) {
    if (hgPrevious.hgProductId !== this.props.hgProductId) {
      void this.hgLoad();
    } else if (
      hgPrevious.hgPreferredSKU !== this.props.hgPreferredSKU &&
      this.state.hgOptions
    ) {
      const hgCurrent = hgMatchedSKU(
        this.state.hgOptions,
        this.state.hgSelection
      );
      if ((hgCurrent?.skuId || "") !== this.props.hgPreferredSKU)
        this.hgRestoreSelection(this.state.hgOptions);
    }
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgSimCapability?.abort();
    this.hgSequence += 1;
    this.hgVideoSequence += 1;
  }

  hgLoadFormalCapability = async () => {
    if (!["pre", "release"].includes(import.meta.env.MODE)) return;
    try {
      const hgCapability = await HGCommerceVM.checkoutCapabilities();
      if (this.hgMounted)
        this.setState({ hgFormalEnabled: hgCapability?.enabled === true });
    } catch {
      // 渠道不可用仍允许浏览和加购。
    }
  };

  hgRestoreSelection(hgOptions) {
    const hgSelection = hgRestoreSKUSelection(
      hgOptions,
      this.props.hgPreferredSKU
    );
    this.setState({
      hgOptions,
      hgSelection: hgSelection.values,
      hgNotice: hgSelection.notice,
    });
  }

  /** 摘要先到先显示主图；不同版本的 SKU 不进入已显示的价格区。 */
  hgLoad = async () => {
    const hgSequence = ++this.hgSequence;
    const hgProductId = this.props.hgProductId;
    if (!hgProductId) return;
    this.hgCartFlight = null;
    this.hgContentFlight = null;
    this.hgVideoSequence += 1;
    this.hgVideoDialog.current?.close();
    this.setState({
      hgLoading: true,
      hgOptionsLoading: true,
      hgError: "",
      hgOptionsError: "",
      hgProduct: null,
      hgOptions: null,
      hgSelection: {},
      hgNotice: "",
      hgQuantity: "1",
      hgCartBusy: false,
      hgCartMessage: "",
      hgCartError: "",
      hgContent: null,
      hgContentLoading: false,
      hgContentError: "",
      hgImagePreview: null,
      hgVideoURL: "",
      hgVideoLoading: false,
      hgVideoError: "",
    });
    const hgOptionsPromise = HGCommerceVM.skuOptions(hgProductId).then(
      (hgOptions) => ({ hgOptions }),
      (hgError) => ({ hgError })
    );
    try {
      let hgProduct = await HGCommerceVM.summary(hgProductId);
      if (hgSequence !== this.hgSequence) return;
      this.setState({ hgProduct, hgLoading: false });
      const { hgOptions, hgError } = await hgOptionsPromise;
      if (hgSequence !== this.hgSequence) return;
      if (
        hgOptions &&
        hgOptions.publishedVersion !== hgProduct.publishedVersion
      ) {
        hgProduct = await HGCommerceVM.summary(hgProductId);
        if (hgSequence !== this.hgSequence) return;
        this.hgContentFlight = null;
        this.setState({
          hgProduct,
          hgContent: null,
          hgContentLoading: false,
          hgContentError: "",
        });
      }
      if (hgOptions?.publishedVersion === hgProduct.publishedVersion)
        this.hgRestoreSelection(hgOptions);
      else
        this.setState({
          hgOptionsError: hgError?.message || "商品版本已变化，请刷新规格。",
        });
    } catch (hgError) {
      if (hgSequence === this.hgSequence)
        this.setState({ hgError: hgError?.message || "商品已下架或暂不可用" });
    } finally {
      if (hgSequence === this.hgSequence)
        this.setState({ hgLoading: false, hgOptionsLoading: false });
    }
  };

  hgLoadContent = async () => {
    const hgProduct = this.state.hgProduct;
    if (
      !hgProduct?.presentation ||
      this.state.hgContent ||
      this.hgContentFlight
    )
      return;
    const hgSequence = this.hgSequence;
    const hgRequest = HGCommerceVM.presentation(
      hgProduct.productId,
      hgProduct.publishedVersion
    );
    this.hgContentFlight = hgRequest;
    this.setState({ hgContentLoading: true, hgContentError: "" });
    try {
      const hgContent = await hgRequest;
      if (hgSequence === this.hgSequence && this.hgContentFlight === hgRequest)
        this.setState({ hgContent });
    } catch (hgError) {
      if (
        hgSequence === this.hgSequence &&
        this.hgContentFlight === hgRequest
      ) {
        this.setState({
          hgContentError: hgError?.message || "暂时无法读取商品图文。",
        });
      }
    } finally {
      if (this.hgContentFlight === hgRequest) {
        this.hgContentFlight = null;
        if (hgSequence === this.hgSequence)
          this.setState({ hgContentLoading: false });
      }
    }
  };

  hgSelect = (hgSelection) => {
    const hgSKU = hgMatchedSKU(this.state.hgOptions, hgSelection);
    this.setState({
      hgSelection,
      hgNotice: "",
      hgCartMessage: "",
      hgCartError: "",
    });
    this.props.hgOnSKUChange?.(hgSKU?.skuId || "");
  };

  hgQuantity = () =>
    /^(?:[1-9]|10)$/.test(this.state.hgQuantity)
      ? Number(this.state.hgQuantity)
      : 0;

  hgAddToCart = async () => {
    const hgSKU = hgMatchedSKU(this.state.hgOptions, this.state.hgSelection);
    const hgQuantity = this.hgQuantity();
    if (
      this.hgCartFlight ||
      !hgSKU?.available ||
      hgSKU.disabled ||
      hgQuantity === 0
    )
      return;
    const hgSequence = this.hgSequence;
    const hgRequest = HGCommerceVM.setCart(
      this.props.hgProductId,
      hgSKU.skuId,
      hgQuantity,
      true
    );
    this.hgCartFlight = hgRequest;
    this.setState({ hgCartBusy: true, hgCartMessage: "", hgCartError: "" });
    try {
      await hgRequest;
      if (hgSequence === this.hgSequence)
        this.setState({
          hgCartMessage: "已加入购物车。如原来已有该规格，保留原数量。",
        });
    } catch (hgError) {
      if (hgSequence === this.hgSequence)
        this.setState({ hgCartError: hgError.message });
    } finally {
      if (this.hgCartFlight === hgRequest) this.hgCartFlight = null;
      if (hgSequence === this.hgSequence) this.setState({ hgCartBusy: false });
    }
  };

  hgPlayVideo = async () => {
    const hgProduct = this.state.hgProduct;
    if (
      !hgProduct?.presentation?.videoSubmissionId ||
      this.state.hgVideoLoading
    )
      return;
    if (!this.hgVideoDialog.current?.open)
      this.hgVideoDialog.current?.showModal();
    const hgRequest = ++this.hgVideoSequence;
    this.setState({ hgVideoLoading: true, hgVideoError: "", hgVideoURL: "" });
    try {
      const hgVideo = await HGCommerceVM.productVideo(
        hgProduct.productId,
        hgProduct.publishedVersion
      );
      const hgVideoURL = hgImageUrl(normalizeVideoCoverUrl(hgVideo?.videoURL));
      if (hgRequest === this.hgVideoSequence) {
        this.setState({
          hgVideoURL,
          hgVideoError: hgVideoURL ? "" : "商品视频不可播放。",
        });
      }
    } catch {
      if (hgRequest === this.hgVideoSequence)
        this.setState({ hgVideoError: "商品视频已下架或暂不可用。" });
    } finally {
      if (hgRequest === this.hgVideoSequence)
        this.setState({ hgVideoLoading: false });
    }
  };

  /** 购物车及结算 URL 只传 SKU 和数量，实际金额由 Go 算。 */
  renderActions(hgProduct, hgSKU, hgCompact = false) {
    const hgQuantity = this.hgQuantity();
    const hgCanBuy = hgQuantity > 0 && hgSKU?.available && !hgSKU.disabled;
    const hgFormal =
      this.state.hgFormalEnabled && hgProduct.productType === "PHYSICAL";
    const hgParams = new URLSearchParams({
      productId: hgProduct.productId,
      skuId: hgSKU?.skuId || "",
      quantity: String(hgQuantity),
    });
    const hgCheckout = `${ROUTE_PATH.COMMERCE_CHECKOUT}?${hgParams}`;
    return (
      <>
        <div
          className={`${styles.row} ${detail.actions} ${
            hgCompact ? detail.quickActions : ""
          }`}
        >
          <button
            type="button"
            className={styles.primary}
            disabled={!hgCanBuy || this.state.hgCartBusy}
            onClick={this.hgAddToCart}
          >
            <HGIconPage type="cart" fill="#FFFFFF" className={detail.actionIcon} />
            {this.state.hgCartBusy ? "加入中…" : "加入购物车"}
          </button>
          {hgCanBuy && hgFormal && !this.state.hgSimEnabled && (
            <Link className={styles.secondary} to={hgCheckout}>
              <HGIconPage type="shopping-bag" fill="#3478F6" className={detail.actionIcon} />
              立即购买
            </Link>
          )}
          {hgCanBuy &&
            this.state.hgSimEnabled &&
            hgProduct.productType === "PHYSICAL" && (
              <Link
                className={styles.secondary}
                to={`${ROUTE_PATH.COMMERCE_SIM_CHECKOUT}?${hgParams}`}
              >
                <HGIconPage type="shopping-bag" fill="#3478F6" className={detail.actionIcon} />
                立即购买
              </Link>
            )}
          {hgCanBuy && hgFormal && hgSKU.groupPriceCent > 0 && !hgCompact && (
            <Link
              className={styles.secondary}
              to={`${hgCheckout}&purchaseType=group_create`}
            >
              发起拼单
            </Link>
          )}
          <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_CART}>
            <HGIconPage type="cart" fill="#3478F6" className={detail.actionIcon} />
            我的购物车
          </Link>
        </div>
        {!hgCompact && (
          <>
            {this.state.hgQuantity !== "" && hgQuantity === 0 && (
              <small className={styles.error}>购买数量为 1–10 件。</small>
            )}
            {this.state.hgCartMessage && (
              <p role="status" className={styles.notice}>
                {this.state.hgCartMessage}
              </p>
            )}
            {this.state.hgCartError && (
              <p role="alert" className={styles.error}>
                {this.state.hgCartError}
              </p>
            )}
            {!hgFormal && !this.state.hgSimEnabled && (
              <small className={styles.muted}>当前商品暂不可购买。</small>
            )}
          </>
        )}
        {hgCompact && (this.state.hgCartError || this.state.hgCartMessage) && (
          <p role="status" className={detail.quickFeedback}>
            {this.state.hgCartError || this.state.hgCartMessage}
          </p>
        )}
      </>
    );
  }

  renderBreadcrumb() {
    return (
      <nav className={detail.breadcrumb} aria-label="面包屑">
        <Link
          to={ROUTE_PATH.PRODUCTS}
          onClick={(e) =>
            this.props.hgPageNavigator?.backFromLink?.(e, ROUTE_PATH.PRODUCTS)
          }
        >
          商品目录
        </Link>
        {this.state.hgProduct?.categoryName && (
          <span>{this.state.hgProduct.categoryName}</span>
        )}
        <span aria-current="page">商品详情</span>
      </nav>
    );
  }

  renderVideo(hgProduct) {
    const { hgVideoURL, hgVideoLoading, hgVideoError } = this.state;
    const hgPoster = hgImageUrl(
      normalizeVideoCoverUrl(hgProduct.imageURLs?.[0])
    );
    return (
      <dialog
        className={detail.videoDialog}
        ref={this.hgVideoDialog}
        aria-label="商品视频"
        onClose={() => {
          this.hgVideoSequence += 1;
          this.setState({
            hgVideoURL: "",
            hgVideoLoading: false,
            hgVideoError: "",
          });
        }}
      >
        <form method="dialog">
          <button className={styles.secondary} type="submit" autoFocus>
            关闭视频
          </button>
        </form>
        {hgVideoLoading && <p role="status">正在读取已公开视频…</p>}
        {hgVideoError && (
          <div className={styles.stack}>
            <p className={styles.error} role="alert">
              {hgVideoError}
            </p>
            <button
              type="button"
              className={styles.secondary}
              onClick={this.hgPlayVideo}
            >
              重新读取
            </button>
          </div>
        )}
        {hgVideoURL && (
          <video
            src={hgVideoURL}
            poster={hgPoster || undefined}
            controls
            playsInline
            preload="metadata"
            aria-label={`${hgProduct.title} 商品视频`}
            onError={() =>
              this.setState({ hgVideoURL: "", hgVideoError: "视频无法加载。" })
            }
          />
        )}
      </dialog>
    );
  }

  renderProduct() {
    const {
      hgProduct,
      hgOptions,
      hgSelection,
      hgContent,
      hgImagePreview,
      hgQuantity,
      hgOptionsLoading,
      hgOptionsError,
      hgNotice,
    } = this.state;
    if (!hgProduct) return null;
    const hgPresentation = hgContent || hgProduct.presentation;
    const hgDetailProduct = hgOptions?.imageMedia
      ? {
          ...hgProduct,
          presentation: {
            ...hgPresentation,
            media: { ...hgPresentation?.media, ...hgOptions.imageMedia },
          },
        }
      : hgContent
      ? { ...hgProduct, presentation: hgContent }
      : hgProduct;
    const hgSKU = hgMatchedSKU(hgOptions, hgSelection);
    const hgViewKey = `${hgProduct.productId}-${hgProduct.publishedVersion}`;
    return (
      <>
        <HGProductOverview
          key={hgViewKey}
          hgProduct={hgDetailProduct}
          hgSKU={hgSKU}
          hgOnPlay={this.hgPlayVideo}
        >
          <HGCommercePurchasePanel
            hgProduct={hgDetailProduct}
            hgSKU={hgSKU}
            hgOptions={hgOptions}
            hgSelection={hgSelection}
            hgOnSelection={this.hgSelect}
            hgOnRetry={this.hgLoad}
            hgOptionsLoading={hgOptionsLoading}
            hgOptionsError={hgOptionsError}
            hgNotice={hgNotice}
            hgQuantity={hgQuantity}
            hgMaxQuantity={hgProduct.productType === "MEMBERSHIP_CARD" ? 1 : 10}
            hgOnQuantity={(hgValue) =>
              this.setState({
                hgQuantity: hgValue,
                hgCartMessage: "",
                hgCartError: "",
              })
            }
            hgActions={this.renderActions(hgProduct, hgSKU)}
          />
        </HGProductOverview>
        <HGProductLowerLayout
          hgSidebar={
            <HGCommerceShopSidebar key={hgViewKey} hgProduct={hgProduct} />
          }
        >
          <HGCommerceDetailTabs
            key={hgViewKey}
            hgProduct={hgDetailProduct}
            hgOnLoad={this.hgLoadContent}
            hgContentLoading={this.state.hgContentLoading}
            hgContentError={this.state.hgContentError}
            hgOnVideo={this.hgPlayVideo}
            hgOnOpenImage={(hgSource, hgAlt, hgTrigger) =>
              this.setState({ hgImagePreview: { hgSource, hgAlt, hgTrigger } })
            }
          />
        </HGProductLowerLayout>
        <div className={detail.mobileActions} aria-label="快捷购买">
          {this.renderActions(hgProduct, hgSKU, true)}
        </div>
        {hgImagePreview && (
          <HGProductImageViewer
            hgSource={hgImagePreview.hgSource}
            hgAlt={hgImagePreview.hgAlt}
            hgOnClose={() =>
              this.setState({ hgImagePreview: null }, () =>
                hgImagePreview.hgTrigger?.focus()
              )
            }
          />
        )}
        {this.renderVideo(hgProduct)}
      </>
    );
  }

  render() {
    const { hgLoading, hgError } = this.state;
    return (
      <main
        className={`${styles.studio} ${detail.page}`}
        aria-label="人民币商品详情"
      >
        <HGProductDetailFrame>
          {this.renderBreadcrumb()}
          {hgLoading ? (
            <p role="status" className={styles.surface}>
              正在加载商品详情…
            </p>
          ) : hgError ? (
            <div className={`${styles.surface} ${styles.stack}`}>
              <p role="alert" className={styles.error}>
                {hgError}
              </p>
              <button
                type="button"
                className={styles.secondary}
                onClick={this.hgLoad}
              >
                重新读取商品
              </button>
            </div>
          ) : (
            this.renderProduct()
          )}
        </HGProductDetailFrame>
      </main>
    );
  }
}

import React from "react";
import { Link } from "react-router-dom";
import HGAdaptiveImage from "../../../components/hg_image/hg_adaptive_image.jsx";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import { hgCentToYuan } from "./hg_commerce_amount.js";
import {
  hgMatchedSKU,
  hgRestoreSKUSelection,
  hgSelectedSKULabel,
  hgWithSkuId,
} from "./hg_commerce_sku.js";
import HGCommerceSKUSelector from "./hg_commerce_sku_selector.jsx";
import styles from "./hg_commerce_studio.module.css";
import HGCommerceVM from "./hg_commerce_vm.js";

/** 人民币商品详情复用公开规格选择器；服务端重新读取购买资格和成交金额。 */
export default class HGCommerceBuyerDetail extends React.Component {
  static defaultProps = {
    hgProductId: "", // 路由中的商品业务 ID；缺省不请求。
    hgPreferredSKU: "", // 列表或分享传入的 SKU，空时采用服务端默认款。
    hgPageNavigator: undefined, // 注入现有返回导航，缺省由 Link 返回商品目录。
  };
  state = {
    hgProduct: null, // 已审核详情摘要，SKU 失败时仍可展示。
    hgOptions: null, // SKU 选择矩阵；null 表示暂不可用。
    hgSelection: {}, // 当前属性 ID 到值 ID 的状态。
    hgCover: "", // 用户点击的图；空为 SKU 专图或商品主图。
    hgLoading: true, // 首屏请求尚未完成。
    hgOptionsError: "", // 规格查询独立错误；仍显示已获取的商品详情。
    hgError: "", // 商品摘要错误；无错误为空。
    hgNotice: "", // 从旧链接恢复时的停售或售罄提示。
    hgCartMessage: "", // 加入购物车成功反馈。
    hgCartError: "", // 加入购物车失败原因，不影响浏览详情。
    hgCartBusy: false, // 正在持久化购物车时禁用按钮。
    hgFormalEnabled: false, // 当前环境已装配正式渠道时才显示结算入口。
  };
  hgSequence = 0; // 路由切换或卸载后丢弃过期结果。
  hgMounted = false; // 正式能力请求可能晚于商品详情响应。
  componentDidMount() {
    this.hgMounted = true;
    this.hgLoad();
    void this.hgLoadFormalCapability();
  }
  componentDidUpdate(hgPrevious) {
    if (
      hgPrevious.hgProductId !== this.props.hgProductId ||
      hgPrevious.hgPreferredSKU !== this.props.hgPreferredSKU
    )
      this.hgLoad();
  }
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgSequence += 1;
  }

  hgLoadFormalCapability = async () => {
    if (!["pre", "release"].includes(import.meta.env.MODE)) return;
    try {
      const hgCapability = await HGCommerceVM.checkoutCapabilities(); // 仅服务端能够授权开启。
      if (this.hgMounted)
        this.setState({ hgFormalEnabled: hgCapability?.enabled === true });
    } catch {
      /* 渠道不可用仍允许浏览和加购。 */
    }
  };

  hgAddToCart = async (hgSKU) => {
    if (this.state.hgCartBusy || !hgSKU?.available || hgSKU.disabled) return;
    const hgSequence = this.hgSequence;
    this.setState({ hgCartBusy: true, hgCartMessage: "", hgCartError: "" });
    try {
      await HGCommerceVM.setCart(this.props.hgProductId, hgSKU.skuId, 1, true);
      if (hgSequence === this.hgSequence)
        this.setState({ hgCartMessage: "已加入购物车，可在购物车修改数量。" });
    } catch (hgException) {
      if (hgSequence === this.hgSequence)
        this.setState({ hgCartError: hgException.message });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgCartBusy: false });
    }
  };

  /** 摘要与 SKU 并行获取；发布切换时只重读一次，不混用两个审核版本。 */
  hgLoad = async () => {
    const hgSequence = ++this.hgSequence;
    const { hgProductId, hgPreferredSKU } = this.props;
    if (!hgProductId) return;
    this.setState({
      hgLoading: true,
      hgError: "",
      hgOptionsError: "",
      hgProduct: null,
      hgOptions: null,
      hgSelection: {},
      hgCover: "",
      hgNotice: "",
      hgCartBusy: false,
      hgCartMessage: "",
      hgCartError: "",
    });
    try {
      let [hgProduct, hgOptionsResult] = await Promise.all([
        HGCommerceVM.summary(hgProductId),
        HGCommerceVM.skuOptions(hgProductId).then(
          (hgValue) => ({ hgValue }),
          (hgError) => ({ hgError })
        ),
      ]);
      if (hgSequence !== this.hgSequence) return;
      if (
        hgOptionsResult.hgValue &&
        hgOptionsResult.hgValue.publishedVersion !== hgProduct.publishedVersion
      )
        hgProduct = await HGCommerceVM.summary(hgProductId);
      if (hgSequence !== this.hgSequence) return;
      if (
        hgOptionsResult.hgValue?.publishedVersion === hgProduct.publishedVersion
      ) {
        const hgRestored = hgRestoreSKUSelection(
          hgOptionsResult.hgValue,
          hgPreferredSKU
        );
        this.setState({
          hgProduct,
          hgOptions: hgOptionsResult.hgValue,
          hgSelection: hgRestored.values,
          hgNotice: hgRestored.notice,
        });
      } else
        this.setState({
          hgProduct,
          hgOptionsError:
            hgOptionsResult.hgError?.message || "商品版本已变化，请刷新规格。",
        });
    } catch (hgException) {
      if (hgSequence === this.hgSequence)
        this.setState({
          hgError: hgException?.message || "商品已下架或暂不可用",
        });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgLoading: false });
    }
  };

  renderGallery(hgProduct, hgSKU) {
    const hgImages = hgProduct.imageURLs || []; // 已审核的商品图片，首图默认。
    const hgCover = this.state.hgCover || hgSKU?.imageURL || hgImages[0]; // 选图仅影响查看，切换规格时优先新 SKU 专图。
    return (
      <section
        className={`${styles.surface} ${styles.stack}`}
        aria-label="商品相册"
      >
        <HGAdaptiveImage
          image={
            hgCover
              ? { url: normalizeVideoCoverUrl(hgCover), fit: "contain" }
              : null
          }
          alt={`${hgProduct.title} 展示图`}
          placeholderLabel="商品图片不可用"
          priority
        />
        {!!hgImages.length && (
          <div className={styles.thumbnailBar}>
            {hgImages.map((hgImage, hgIndex) => (
              <button
                className={styles.chip}
                type="button"
                key={hgImage}
                aria-label={`查看图片 ${hgIndex + 1}`}
                aria-pressed={hgCover === hgImage}
                onClick={() => this.setState({ hgCover: hgImage })}
              >
                <div className={styles.galleryThumbnail}>
                  <HGAdaptiveImage
                    image={{
                      url: normalizeVideoCoverUrl(hgImage),
                      fit: "contain",
                    }}
                    alt=""
                    placeholderLabel="缩略图不可用"
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    );
  }

  renderPurchase(hgProduct, hgSKU) {
    const {
      hgOptions,
      hgSelection,
      hgNotice,
      hgOptionsError,
      hgCartBusy,
      hgCartError,
      hgCartMessage,
      hgFormalEnabled,
    } = this.state;
    const hgPrice = hgSKU?.priceCent ?? hgProduct.minPriceCent; // 未选完整时仅展示商品参考价。
    const hgLabel = hgSelectedSKULabel(hgOptions, hgSelection);
    const hgStatus = hgSKU
      ? hgSKU.disabled
        ? "此规格已停售"
        : hgSKU.available
        ? "有货"
        : "此规格已售罄"
      : "请选择完整规格";
    const hgDebugPath = hgWithSkuId(
      `${ROUTE_PATH.COMMERCE_DEBUG_TRADE}?productId=${encodeURIComponent(
        hgProduct.productId
      )}&productType=${encodeURIComponent(hgProduct.productType)}`,
      hgSKU
    );
    const hgCheckoutPath = hgWithSkuId(
      `${ROUTE_PATH.COMMERCE_CHECKOUT}?productId=${encodeURIComponent(
        hgProduct.productId
      )}`,
      hgSKU
    ); // 正式结算只携带 SKU，不携带价格。
    const hgCanCheckout =
      hgFormalEnabled &&
      hgProduct.productType === "PHYSICAL" &&
      hgSKU?.available &&
      !hgSKU.disabled;
    return (
      <section
        className={`${styles.surface} ${styles.stack}`}
        aria-label="商品规格与价格"
      >
        <span className={styles.eyebrow}>
          {hgProduct.shopName || "MLC 商城"}
        </span>
        <h1>{hgProduct.title}</h1>
        {hgProduct.subtitle && (
          <p className={styles.muted}>{hgProduct.subtitle}</p>
        )}
        <div className={`${styles.box} ${styles.row}`}>
          <strong className={`${styles.price} ${styles.detailPrice}`}>
            {hgPrice > 0 ? hgCentToYuan(hgPrice) : "暂无可售价格"}
          </strong>
          {!hgSKU && hgProduct.maxPriceCent > hgPrice && <span>起</span>}
          {hgSKU?.groupPriceCent && (
            <span className={styles.muted}>
              拼单展示价 {hgCentToYuan(hgSKU.groupPriceCent)}
            </span>
          )}
        </div>
        {hgNotice && (
          <p role="status" className={styles.muted}>
            {hgNotice}
          </p>
        )}
        {hgOptionsError ? (
          <div className={styles.stack}>
            <p role="alert" className={styles.error}>
              {hgOptionsError}
            </p>
            <button
              type="button"
              className={styles.secondary}
              onClick={this.hgLoad}
            >
              重新读取
            </button>
          </div>
        ) : (
          <>
            <HGCommerceSKUSelector
              hgOptions={hgOptions}
              hgSelection={hgSelection}
              hgOnChange={(hgValues) =>
                this.setState({
                  hgSelection: hgValues,
                  hgCover: "",
                  hgNotice: "",
                })
              }
            />
            <p role="status" className={styles.muted}>
              {hgLabel ? `已选：${hgLabel} · ` : ""}
              {hgStatus}
            </p>
          </>
        )}
        <p className={styles.muted}>
          {hgProduct.productType === "MEMBERSHIP_CARD"
            ? "数字权益，不需要物流配送。"
            : "实物配送；可售状态与实际金额以服务端结算为准。"}
        </p>
        <div className={styles.row}>
          <button
            type="button"
            className={styles.primary}
            onClick={() => this.hgAddToCart(hgSKU)}
            disabled={hgCartBusy || !hgSKU?.available || hgSKU.disabled}
          >
            加入购物车
          </button>
          {import.meta.env.MODE === "debug" &&
            hgSKU?.available &&
            !hgSKU.disabled && (
              <Link to={hgDebugPath} className={styles.secondary}>
                debug API 测试
              </Link>
            )}
          {hgCanCheckout && (
            <Link className={styles.secondary} to={hgCheckoutPath}>
              正式结算
            </Link>
          )}
          {hgCanCheckout && hgSKU.groupPriceCent > 0 && (
            <Link
              className={styles.secondary}
              to={`${hgCheckoutPath}&purchaseType=group_create`}
            >
              发起拼单
            </Link>
          )}
          <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_CART}>
            我的购物车
          </Link>
        </div>
        {hgCartMessage && (
          <p role="status" className={styles.notice}>
            {hgCartMessage}
          </p>
        )}
        {hgCartError && (
          <p role="alert" className={styles.error}>
            {hgCartError}
          </p>
        )}
        {(!hgFormalEnabled || hgProduct.productType !== "PHYSICAL") && (
          <small className={styles.muted}>当前商品暂无正式支付入口。</small>
        )}
      </section>
    );
  }

  renderDescription(hgProduct) {
    return (
      <section
        className={`${styles.surface} ${styles.stack}`}
        aria-label="商品详情参数"
      >
        <h2>商品详情</h2>
        <p className={styles.description}>
          {hgProduct.description || "商家暂未填写商品详情。"}
        </p>
        {!!hgProduct.attributeDisplay?.length && (
          <dl className={styles.parameters}>
            {hgProduct.attributeDisplay.map((hgAttr) => (
              <div key={hgAttr.name}>
                <dt>{hgAttr.name}</dt>
                <dd>
                  {hgAttr.media ? (
                    hgAttr.values.map((hgURL) => (
                      <div key={hgURL} className={styles.attributeImage}>
                        <HGAdaptiveImage
                          image={{
                            url: normalizeVideoCoverUrl(hgURL),
                            fit: "contain",
                          }}
                          alt={hgAttr.name}
                          placeholderLabel="属性图片不可用"
                        />
                      </div>
                    ))
                  ) : (
                    <>
                      {hgAttr.values.join("、")}
                      {hgAttr.unit ? ` ${hgAttr.unit}` : ""}
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    );
  }

  render() {
    const { hgProduct, hgOptions, hgSelection, hgLoading, hgError } =
      this.state;
    const hgSKU = hgMatchedSKU(hgOptions, hgSelection);
    return (
      <main
        className={`${styles.studio} ${styles.detailPage}`}
        aria-label="人民币商品详情"
      >
        <nav aria-label="面包屑">
          <Link
            to={ROUTE_PATH.PRODUCTS}
            className={styles.secondary}
            onClick={(hgEvent) =>
              this.props.hgPageNavigator?.backFromLink?.(
                hgEvent,
                ROUTE_PATH.PRODUCTS
              )
            }
          >
            ← 返回商品目录
          </Link>
        </nav>
        {hgLoading ? (
          <p role="status" className={styles.surface}>
            正在加载商品详情…
          </p>
        ) : hgError ? (
          <p role="alert" className={styles.error}>
            {hgError}
          </p>
        ) : (
          hgProduct && (
            <>
              <div className={styles.detailLayout}>
                {this.renderGallery(hgProduct, hgSKU)}
                {this.renderPurchase(hgProduct, hgSKU)}
              </div>
              {this.renderDescription(hgProduct)}
            </>
          )
        )}
      </main>
    );
  }
}

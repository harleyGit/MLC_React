/*
 * @Description: 旧 M 币商品专用发布入口；不接受人民币类目或 SKU 协议。
 *               对标拼多多/京东的商品发布体验：分步式表单 + 实时发布预览 + 营销权益示意。
 */
import React from "react";
import HGImagePicker from "../../../utils/hg_image_picker/hg_image_picker.jsx";
import { HG_PRODUCT_IMAGE_LIMIT } from "../../../utils/hg_image_picker/hg_image_picker_policy.js";
import {
  hgApplyImagePreviews,
  hgUploadSelectedImages,
} from "../../../utils/hg_image_picker/hg_image_selection.js";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import { HG_MALL_CATEGORIES } from "./hg_mall_categories.js";
import HGMallVM from "./hg_mall_vm.js";
import styles from "./hg_merchant_center.module.css";

const hgDraftCategories = HG_MALL_CATEGORIES.filter(([hgCode]) => hgCode); // 发布表单不含「全部商品」占位类目。

/** 当前后端开放能力的营销权益示意；未开放的权益仅展示，不伪造提交字段。 */
const hgPerks = [
  {
    key: "groupBuy",
    icon: "拼",
    name: "拼单",
    desc: "多人成团价，参考拼多多玩法",
    available: false,
  },
  {
    key: "member",
    icon: "惠",
    name: "会员折扣",
    desc: "会员享专属折扣价",
    available: false,
  },
  {
    key: "mcoin",
    icon: "M",
    name: "M币抵扣",
    desc: "结算时可用 M币抵扣",
    available: true,
  },
];

/**
 * 新增商品页。
 * 职责：维护商品草稿与展示图片，提交发布审核，并清理未绑定商品的图片额度。
 * 约束：组合模式（商家工作台）注入 hgMerchant 快照；独立挂载时自行读取商家状态，
 *       未获批商家只展示入驻引导，不加载未使用图片。
 */
export default class HGMerchantCoinPublishPage extends React.Component {
  static defaultProps = {
    hgMerchant: null, // 组合模式可传商家快照；null 时读取当前登录用户的资格。
  };

  state = {
    hgMerchant: this.props.hgMerchant || null, // 组合模式复用父级商家快照；独立模式自行加载。
    hgStatusLoading: !this.props.hgMerchant, // 独立模式读取商家状态期间展示占位。
    hgDraft: {
      type: "PHYSICAL_PRODUCT",
      category: "digital",
      title: "",
      summary: "",
      description: "",
      skuTitle: "",
      amount: "",
    }, // 商品草稿；介绍为纯文本，金额为整币文本。
    hgStock: "", // 新发布实物商品初始库存文本；会员不填，服务端校验 1-100000。
    hgMedia: [], // 有序草稿图片集合；每张同时记录本地文件、预览和已确认的上传地址。
    hgImageProcessing: false, // 选择器处理图片时不允许发布。
    hgImageProgress: null, // 上传时的已完成和总张数；null 表示没有正在传的图片。
    hgUnusedImages: [], // 本人历史上传但未发布的有界图片列表，可手动清除释放限额。
    hgBusy: false, // 写操作门闩状态，防止快速重复提交。
    hgError: "", // 当前请求错误文案；空字符串表示无错误。
    hgNotice: "", // 成功反馈；空字符串表示无需展示。
  };

  hgMounted = false; // 卸载后丢弃异步响应。
  hgWriteFlight = false; // 同步写入门闩，不依赖异步 setState 生效。
  hgImageRequest = null; // 取消当前图片队列；不会撤销服务端已确认的文件。

  componentDidMount() {
    this.hgMounted = true;
    if (this.props.hgMerchant) {
      this.hgLoadUnusedImages();
      return;
    }
    this.hgLoadMerchantStatus();
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgImageRequest?.abort();
    hgApplyImagePreviews(this.state.hgMedia, []);
  }

  hgMessage = (hgError) => hgError?.message || "请求失败，请重试";

  /** 独立挂载时自读商家状态；获批后才读取未使用图片额度。 */
  hgLoadMerchantStatus = async () => {
    try {
      const hgMerchant = await HGMallVM.merchant();
      if (!this.hgMounted) return;
      this.setState({ hgMerchant });
      if (hgMerchant?.status === 1) this.hgLoadUnusedImages();
    } catch (hgError) {
      if (this.hgMounted) this.setState({ hgError: this.hgMessage(hgError) });
    } finally {
      if (this.hgMounted) this.setState({ hgStatusLoading: false });
    }
  };

  /** 未使用图片来自授权读接口；quiet 为真时静默失败，避免发布成功后误报错误。 */
  hgLoadUnusedImages = async (hgQuiet = false) => {
    try {
      const hgUnused = await HGMallVM.unusedImages();
      if (this.hgMounted)
        this.setState({ hgUnusedImages: hgUnused?.imageURLs || [] });
    } catch (hgError) {
      if (this.hgMounted && !hgQuiet)
        this.setState({ hgError: this.hgMessage(hgError) });
    }
  };

  hgUpdateDraft = (hgKey, hgValue) =>
    this.setState((hgState) => ({
      hgDraft: { ...hgState.hgDraft, [hgKey]: hgValue },
    }));

  /** 切换商品类型时重置类目；会员只允许 membership，实物不允许。 */
  hgChangeType = (hgType) =>
    this.setState((hgState) => ({
      hgDraft: {
        ...hgState.hgDraft,
        type: hgType,
        category: hgType === "MEMBERSHIP" ? "membership" : "digital",
      },
    }));

  /** 发布前校验金额与库存；图片按选择顺序上传，失败可从断点继续重试。 */
  hgPublish = (hgEvent) => {
    hgEvent.preventDefault();
    if (this.state.hgImageProcessing || this.hgWriteFlight) return;
    const hgDraft = this.state.hgDraft;
    const hgAmount = Number(hgDraft.amount);
    if (!Number.isSafeInteger(hgAmount) || hgAmount <= 0) {
      this.setState({ hgError: "请输入有效的正整数 M币价格" });
      return;
    }
    if (!this.state.hgMedia.length) {
      this.setState({ hgError: "请至少选择一张商品图片。" });
      return;
    }
    const hgStock =
      hgDraft.type === "MEMBERSHIP" ? 0 : Number(this.state.hgStock);
    if (
      hgDraft.type === "PHYSICAL_PRODUCT" &&
      (!Number.isSafeInteger(hgStock) || hgStock < 1 || hgStock > 100000)
    ) {
      this.setState({ hgError: "实物商品初始库存须为 1-100000 件" });
      return;
    }
    this.hgWrite(async () => {
      const hgImages = await this.hgUploadDraftImages();
      if (!this.hgMounted) return;
      await HGMallVM.publish({
        ...hgDraft,
        amount: hgAmount,
        stock: hgStock,
        imageURLs: hgImages.map((hgImage) => hgImage.url),
      });
      if (this.hgMounted) {
        hgApplyImagePreviews(this.state.hgMedia, []);
        this.setState({
          hgMedia: [],
          hgDraft: {
            type: "PHYSICAL_PRODUCT",
            category: "digital",
            title: "",
            summary: "",
            description: "",
            skuTitle: "",
            amount: "",
          },
          hgStock: "",
        });
      }
    }, "商品草稿已提交审核，通过后进入目录");
  };

  /** 只将已处理的本地 File 交给原业务上传；成功项按稳定顺序留在草稿里。 */
  hgUploadDraftImages = async () => {
    const hgMedia = this.state.hgMedia;
    const hgDone = hgMedia.filter((hgImage) => hgImage.url).length;
    if (hgDone === hgMedia.length) return hgMedia;
    const hgRequest = new AbortController();
    this.hgImageRequest = hgRequest;
    this.setState({ hgImageProgress: { done: hgDone, total: hgMedia.length } });
    try {
      return await hgUploadSelectedImages(
        hgMedia,
        HGMallVM.uploadImage,
        hgRequest.signal,
        (hgItems, hgCompleted, hgURL) => {
          if (!this.hgMounted) return;
          this.setState((hgState) => ({
            hgMedia: hgItems,
            hgImageProgress: { done: hgCompleted, total: hgMedia.length },
            hgUnusedImages: [...hgState.hgUnusedImages, hgURL],
          }));
        }
      );
    } catch (hgError) {
      if (hgRequest.signal.aborted) {
        if (this.hgMounted) void this.hgLoadUnusedImages(true);
        throw new Error(
          "已取消上传；已确认的图片会保留，可检查未绑定图片后重试。"
        );
      }
      throw hgError;
    } finally {
      this.hgImageRequest = null;
      if (this.hgMounted) this.setState({ hgImageProgress: null });
    }
  };

  /** 未上传前允许重排、编辑及移除；已上传的图片沿用显式清理入口。 */
  hgChooseImages = (hgImages) => {
    const hgCurrent = this.state.hgMedia;
    if (this.hgWriteFlight || hgCurrent.some((hgItem) => hgItem.url)) return;
    this.setState({
      hgMedia: hgApplyImagePreviews(hgCurrent, hgImages),
      hgError: "",
    });
  };

  /** 仅清理本次草稿已上传且尚未发布的图片；每张由服务端按本人和未绑定状态再次核验。 */
  hgDiscardImages = async () => {
    if (this.hgWriteFlight) return;
    this.hgWriteFlight = true;
    this.setState({ hgBusy: true, hgError: "" });
    const hgMedia = this.state.hgMedia;
    const hgUploaded = hgMedia.filter((hgImage) => hgImage.url);
    const hgDeleted = new Set(); // 只清理已得到确认的地址；失败时保留其余图片顺序。
    try {
      for (const { url } of hgUploaded) {
        await HGMallVM.deleteImage(url);
        hgDeleted.add(url);
      }
    } catch (hgError) {
      if (this.hgMounted) this.setState({ hgError: this.hgMessage(hgError) });
    } finally {
      this.hgWriteFlight = false;
      if (this.hgMounted) {
        const hgRemaining =
          hgDeleted.size === hgUploaded.length
            ? []
            : hgMedia.filter((hgImage) => !hgDeleted.has(hgImage.url));
        this.setState({
          hgBusy: false,
          hgMedia: hgApplyImagePreviews(hgMedia, hgRemaining),
          hgUnusedImages: this.state.hgUnusedImages.filter(
            (hgURL) => !hgDeleted.has(hgURL)
          ),
        });
      }
    }
  };

  /** 清理历史未绑定图片释放服务端额度；每张由服务端按本人和未绑定状态再次核验。 */
  hgRemoveUnusedImage = (hgURL) =>
    this.hgWrite(async () => {
      await HGMallVM.deleteImage(hgURL);
      if (this.hgMounted)
        this.setState((hgState) => ({
          hgUnusedImages: hgState.hgUnusedImages.filter(
            (hgItem) => hgItem !== hgURL
          ),
        }));
    }, "未发布图片已清除");

  /** 写操作门闩：发布与未使用图片清理共用；成功后静默刷新未使用图片额度。 */
  hgWrite = async (hgAction, hgSuccess) => {
    if (this.hgWriteFlight) return;
    this.hgWriteFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      await hgAction();
      if (this.hgMounted) this.setState({ hgNotice: hgSuccess });
      if (this.hgMounted) await this.hgLoadUnusedImages(true);
    } catch (hgError) {
      if (this.hgMounted) this.setState({ hgError: this.hgMessage(hgError) });
    } finally {
      this.hgWriteFlight = false;
      if (this.hgMounted) this.setState({ hgBusy: false });
    }
  };

  /** 字段字数统计：标题/简介/介绍/规格的剩余额度提示。 */
  renderCount(hgValue, hgMax) {
    const hgLen = (hgValue || "").length;
    const hgNear = hgLen >= hgMax - 10;
    return (
      <span
        className={`${styles.fieldCount} ${
          hgNear ? styles.fieldCountWarn : ""
        }`}
      >
        {hgLen}/{hgMax}
      </span>
    );
  }

  /** 类型 + 类目选择区。 */
  renderTypeSection() {
    const { hgDraft } = this.state;
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionIndex}>1</span>
          <h3>商品分类</h3>
        </div>
        <div className={styles.sectionBody}>
          <div className={styles.twoCol}>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>
                <span>
                  商品类型<span className={styles.req}>*</span>
                </span>
              </span>
              <select
                value={hgDraft.type}
                onChange={(hgEvent) => this.hgChangeType(hgEvent.target.value)}
              >
                <option value="PHYSICAL_PRODUCT">实物商品</option>
                <option value="MEMBERSHIP">会员卡</option>
              </select>
            </div>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>
                <span>
                  商品类目<span className={styles.req}>*</span>
                </span>
              </span>
              <select
                value={hgDraft.category}
                onChange={(hgEvent) =>
                  this.hgUpdateDraft("category", hgEvent.target.value)
                }
              >
                {hgDraftCategories
                  .filter(([hgCode]) =>
                    hgDraft.type === "MEMBERSHIP"
                      ? hgCode === "membership"
                      : hgCode !== "membership"
                  )
                  .map(([hgCode, hgLabel]) => (
                    <option key={hgCode} value={hgCode}>
                      {hgLabel}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        </div>
      </section>
    );
  }

  /** 基础信息区：名称、简介、介绍。 */
  renderBasicSection() {
    const { hgDraft } = this.state;
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionIndex}>2</span>
          <h3>基础信息</h3>
        </div>
        <div className={styles.sectionBody}>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>
              <span>
                商品名称<span className={styles.req}>*</span>
              </span>
              {this.renderCount(hgDraft.title, 128)}
            </span>
            <input
              required
              maxLength={128}
              placeholder="请输入商品名称，例如 X Pro 智能手机"
              value={hgDraft.title}
              onChange={(hgEvent) =>
                this.hgUpdateDraft("title", hgEvent.target.value)
              }
            />
          </div>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>
              <span>
                简介<span className={styles.req}>*</span>
              </span>
              {this.renderCount(hgDraft.summary, 512)}
            </span>
            <textarea
              required
              maxLength={512}
              placeholder="一句话卖点，展示在商品卡片上"
              value={hgDraft.summary}
              onChange={(hgEvent) =>
                this.hgUpdateDraft("summary", hgEvent.target.value)
              }
            />
          </div>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>
              <span>商品介绍</span>
              {this.renderCount(hgDraft.description, 4096)}
            </span>
            <textarea
              maxLength={4096}
              placeholder="详细介绍商品规格、材质、使用说明等（纯文本）"
              value={hgDraft.description}
              onChange={(hgEvent) =>
                this.hgUpdateDraft("description", hgEvent.target.value)
              }
            />
          </div>
        </div>
      </section>
    );
  }

  /** 商品展示图：首张作为主图；本地转码不改变上传协议。 */
  renderImageSection() {
    const { hgBusy, hgMedia, hgImageProgress } = this.state; // 提交状态、按展示顺序排列的草稿图片、上传进度。
    const hgHasUploads = hgMedia.some((hgImage) => hgImage.url); // 断点重试前锁定顺序及关联。
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionIndex}>3</span>
          <h3>展示图片</h3>
        </div>
        <div className={styles.sectionBody}>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>
              <span>
                商品图片
                <span className={styles.req}>*</span>
              </span>
            </span>
            <HGImagePicker
              purpose="product_main"
              title="编辑 M 币商品图片"
              maxCount={HG_PRODUCT_IMAGE_LIMIT}
              localSourceConversion
              value={hgMedia}
              getPreviewURL={normalizeVideoCoverUrl}
              disabled={hgBusy || hgHasUploads}
              onBusyChange={(hgImageProcessing) =>
                this.setState({ hgImageProcessing })
              }
              onChange={this.hgChooseImages}
            />
            <p className={styles.fieldHint}>
              可添加 1–{HG_PRODUCT_IMAGE_LIMIT} 张图。第一张是商城列表的封面；可拖动排序或点「设为主图」更换。
            </p>
            <p className={styles.fieldHint}>
              支持静态 AVIF、SVG（不超过 1 MiB）作为原图，编辑后转成位图上传。上传失败可保留已完成的图片继续重试。
            </p>
          </div>
          {hgImageProgress && (
            <div className={styles.actions} role="status">
              图片上传 {hgImageProgress.done}/{hgImageProgress.total}
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() => this.hgImageRequest?.abort()}
              >
                取消上传
              </button>
            </div>
          )}
          {hgHasUploads && (
            <div>
              <button
                type="button"
                className={styles.btnGhost}
                disabled={hgBusy}
                onClick={this.hgDiscardImages}
              >
                清除已上传的图片
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  /** 规格价格库存区。 */
  renderSkuSection() {
    const { hgDraft, hgStock } = this.state;
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionIndex}>4</span>
          <h3>规格与价格</h3>
        </div>
        <div className={styles.sectionBody}>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>
              <span>
                规格<span className={styles.req}>*</span>
              </span>
              {this.renderCount(hgDraft.skuTitle, 128)}
            </span>
            <input
              required
              maxLength={128}
              placeholder="例如：标准版 / 黑色 256GB"
              value={hgDraft.skuTitle}
              onChange={(hgEvent) =>
                this.hgUpdateDraft("skuTitle", hgEvent.target.value)
              }
            />
          </div>
          <div className={styles.twoCol}>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>
                <span>
                  价格（M币）<span className={styles.req}>*</span>
                </span>
              </span>
              <input
                required
                type="number"
                min="1"
                max={
                  hgDraft.type === "PHYSICAL_PRODUCT"
                    ? "100000"
                    : "9007199254740991"
                }
                step="1"
                placeholder="整数 M币"
                value={hgDraft.amount}
                onChange={(hgEvent) =>
                  this.hgUpdateDraft("amount", hgEvent.target.value)
                }
              />
            </div>
            {hgDraft.type === "PHYSICAL_PRODUCT" && (
              <div className={styles.field}>
                <span className={styles.fieldLabel}>
                  <span>
                    初始库存（件）<span className={styles.req}>*</span>
                  </span>
                </span>
                <input
                  required
                  type="number"
                  min="1"
                  max="100000"
                  step="1"
                  placeholder="1-100000"
                  value={hgStock}
                  onChange={(hgEvent) =>
                    this.setState({ hgStock: hgEvent.target.value })
                  }
                />
              </div>
            )}
          </div>
          {hgDraft.type === "PHYSICAL_PRODUCT" && (
            <p className={styles.fieldHint}>
              实物商品以 M币计价并占用库存，由商家手工发货。
            </p>
          )}
          {hgDraft.type === "MEMBERSHIP" && (
            <p className={styles.fieldHint}>会员卡仅作展示，暂不发放权益。</p>
          )}
        </div>
      </section>
    );
  }

  /** 营销与权益示意区：当前后端开放 M币，其余作为后续能力说明。 */
  renderPerksSection() {
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionIndex}>5</span>
          <h3>营销与权益</h3>
        </div>
        <div className={styles.sectionBody}>
          <div className={styles.perks}>
            {hgPerks.map((hgPerk) => (
              <div className={styles.perkRow} key={hgPerk.key}>
                <span className={styles.perkIcon}>{hgPerk.icon}</span>
                <div className={styles.perkBody}>
                  <div className={styles.perkName}>{hgPerk.name}</div>
                  <div className={styles.perkDesc}>{hgPerk.desc}</div>
                </div>
                {hgPerk.available ? (
                  <span className={styles.previewTag}>已支持</span>
                ) : (
                  <span className={styles.perkTag}>即将开放</span>
                )}
              </div>
            ))}
          </div>
          <p className={styles.fieldHint}>
            当前版本仅开放 M币抵扣；拼单与会员折扣等能力将在后续版本接入。
          </p>
        </div>
      </section>
    );
  }

  /** 实时发布预览：仿商品详情卡，随表单即时更新。 */
  renderPreview() {
    const { hgDraft, hgStock, hgMedia } = this.state;
    const hgCover = hgMedia[0]; // 列表首位是实际发布顺序和右侧预览封面。
    const hgAmount = Number(hgDraft.amount);
    const hgPriceValid = Number.isSafeInteger(hgAmount) && hgAmount > 0;
    return (
      <aside className={styles.preview} aria-label="发布预览">
        <div className={styles.previewHead}>发布预览</div>
        {hgCover ? (
          <img
            className={styles.previewCover}
            src={hgCover.preview || normalizeVideoCoverUrl(hgCover.url)}
            alt="商品主图预览"
          />
        ) : (
          <div className={styles.previewCoverEmpty}>暂无商品图片</div>
        )}
        <div className={styles.previewBody}>
          {hgDraft.title ? (
            <h3 className={styles.previewTitle}>{hgDraft.title}</h3>
          ) : (
            <p className={styles.previewEmpty}>填写名称后在此预览</p>
          )}
          {hgPriceValid && (
            <div className={styles.previewPrice}>
              <b>{hgAmount.toLocaleString("zh-CN")}</b>
              <small>M币</small>
            </div>
          )}
          <div className={styles.previewMeta}>
            {hgDraft.skuTitle && (
              <span className={styles.previewTag}>{hgDraft.skuTitle}</span>
            )}
            {hgDraft.type === "PHYSICAL_PRODUCT" && hgStock && (
              <span className={styles.previewTag}>库存 {hgStock} 件</span>
            )}
            {hgDraft.type === "MEMBERSHIP" && (
              <span className={styles.previewTag}>会员卡</span>
            )}
          </div>
          {hgDraft.summary && (
            <p className={styles.previewSummary}>{hgDraft.summary}</p>
          )}
        </div>
      </aside>
    );
  }

  /** 分步进度条：基础信息 → 图片 → 规格价格 → 提交。 */
  renderStepper() {
    const hgSteps = [
      "商品分类",
      "基础信息",
      "展示图片",
      "规格价格",
      "营销权益",
    ];
    return (
      <div className={styles.stepper}>
        {hgSteps.map((hgStep, hgIndex) => (
          <div className={styles.stepperStep} key={hgStep}>
            <span className={styles.stepperNum}>{hgIndex + 1}</span>
            <span>{hgStep}</span>
          </div>
        ))}
      </div>
    );
  }

  /** 发布表单：分步式卡片布局，右侧实时预览。 */
  renderDraftForm() {
    const { hgBusy, hgImageProcessing } = this.state; // 图片尚未就绪时禁止提交。
    return (
      <div className={styles.publishLayout}>
        <form className={styles.publishForm} onSubmit={this.hgPublish}>
          {this.renderStepper()}
          {this.renderTypeSection()}
          {this.renderBasicSection()}
          {this.renderImageSection()}
          {this.renderSkuSection()}
          {this.renderPerksSection()}
          <div className={styles.submitBar}>
            <p className={styles.submitHint}>
              提交后进入审核，审核通过自动进入公开目录。
            </p>
            <button
              type="submit"
              className={styles.btn}
              disabled={hgBusy || hgImageProcessing}
            >
              提交商品审核
            </button>
          </div>
        </form>
        {this.renderPreview()}
      </div>
    );
  }

  /** 未使用图片：最多保留20张；离开页面后可在此清理未绑定商品的图片。 */
  renderUnusedImages() {
    if (!this.state.hgUnusedImages.length) return null;
    const { hgBusy, hgImageProcessing, hgMedia } = this.state; // 本地选图期间也不启动未绑定资源写操作。
    return (
      <section className={styles.sectionCard}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionIndex}>余</span>
          <h3>未使用图片</h3>
        </div>
        <div className={styles.sectionBody}>
          <p className={styles.fieldHint}>
            最多保留20张；可在此删除未绑定商品的图片，释放上传额度。
          </p>
          <div>
            {this.state.hgUnusedImages.map((hgURL) => (
              <span key={hgURL} className={styles.unusedItem}>
                <img
                  src={normalizeVideoCoverUrl(hgURL)}
                  alt="未使用的商品图片"
                  loading="lazy"
                />
                <button
                  type="button"
                  className={`${styles.btnGhost} ${styles.btnSmall}`}
                  disabled={
                    hgBusy ||
                    hgImageProcessing ||
                    hgMedia.some((hgImage) => hgImage.url === hgURL)
                  }
                  onClick={() => this.hgRemoveUnusedImage(hgURL)}
                >
                  删除
                </button>
              </span>
            ))}
          </div>
        </div>
      </section>
    );
  }

  render() {
    const { hgMerchant, hgStatusLoading, hgError, hgNotice } = this.state;
    return (
      <div className={styles.page}>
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
        <section className={styles.panel} aria-label="新增商品">
          <div className={styles.head}>
            <h2>新增商品</h2>
            {hgMerchant?.shopName && (
              <span className={styles.headSmall}>
                店铺：{hgMerchant.shopName}
              </span>
            )}
          </div>
          <p className={styles.desc}>
            发布后等待审核；实物商品使用 M
            币购买并占用库存，由商家手工发货；会员仅展示，不发放权益。
          </p>
          {hgStatusLoading ? (
            <p role="status" className={styles.loading}>
              正在读取商家状态...
            </p>
          ) : hgMerchant?.status === 1 ? (
            <>
              {this.renderDraftForm()}
              {this.renderUnusedImages()}
            </>
          ) : (
            <div className={styles.empty}>
              <strong>尚未开通商家权限</strong>
              <span>
                完成「商家入驻申请」并通过审核后，即可在这里发布商品。
              </span>
            </div>
          )}
        </section>
      </div>
    );
  }
}

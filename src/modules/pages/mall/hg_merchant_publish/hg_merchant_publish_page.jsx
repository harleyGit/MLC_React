import React from "react";
import { Link } from "react-router-dom";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector";
import HGIconPage from "../../../../components/hg_icon/hg_icon_page";
import HGImageChoiceTile from "../../../../components/hg_image_choice_tile/hg_image_choice_tile.jsx";
import HGSKUCodeInput from "../../../../components/hg_sku_generator/hg_sku_code_input.jsx";
import HGSteps from "../../../../components/hg_steps/hg_steps.jsx";
import HGImagePicker from "../../../../utils/hg_image_picker/hg_image_picker.jsx";
import {
  hgApplyImagePreviews,
  hgUploadSelectedImages,
} from "../../../../utils/hg_image_picker/hg_image_selection.js";
import { normalizeVideoCoverUrl } from "../../bilibili/hg_bili_media_url.js";
import { hgCentToYuan } from "../hg_commerce_amount.js";
import HGCommerceAttributeField from "../hg_commerce_attribute_field.jsx";
import HGCommerceOfferEditor from "../hg_merchant_commerce/hg_commerce_offer_editor.jsx";
import { hgCommerceImageSource } from "../hg_commerce_product_content/hg_product_image_source.js";
import {
  hgActivePublishAttributes,
  hgAddPublishValue,
  hgCustomLabelLimit,
  hgEmptyPrivateSpecs,
  hgMakePrivateDimension,
  hgMappingChoices,
  hgMigratePrivateSpecs,
  hgNeedsStandardValue,
  hgPublishAttributeControls,
  hgPublishAttributeKinds,
  hgPublishingDefinitions,
  hgSpecValueProblem,
  hgTogglePublishValue,
  hgUpgradePublishSelections,
} from "../hg_commerce_publish_attributes.js";
import {
  hgAttributeLabel,
  hgBuildSkuMatrix,
  hgDefaultSkuFields,
  hgMembershipType,
  hgPhysicalType,
  hgPreviewSkuOptions,
  hgRestoreDraftMatrix,
  hgSkuFormAmounts,
  hgSkuKey,
  hgTemplateDefaults,
} from "../hg_commerce_sku.js";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceUnsavedGuard from "../hg_commerce_unsaved_guard.jsx";
import HGCommerceVM from "../hg_commerce_vm.js";
import { hgSecureRequestId } from "../hg_mall_security.js";
import HGMallVM from "../hg_mall_vm.js";
import workbench from "./hg_merchant_publish.module.css";
import HGPublishBlockEditor from "./hg_publish_block_editor.jsx";
import {
  hgDetailImageAltLimit,
  hgMediaSections,
  hgNewPublishDraft,
  hgPreviewAttributeDisplay,
  hgPublishImageReferences,
  hgPublishLines,
  hgPublishMedia,
  hgPublishPresentation,
  hgPublishSections,
  hgPublishWorkspaceSnapshot,
  hgReadWorkspaceForm,
  hgRestorePublishPresentation,
  hgWorkspaceSectionDigest,
  hgWorkspaceSections,
} from "./hg_publish_contract.js";
import HGPublishImageChoice, {
  HGPublishImageThumbnail,
} from "./hg_publish_image_choice.jsx";
import HGPublishProductPreview from "./hg_publish_product_preview.jsx";
import HGPublishVideoChoice from "./hg_publish_video_choice.jsx";

const hgNewBatch = { ...hgDefaultSkuFields, price: "", stock: "0" }; // 新款由商家输入正价；默认库存不承诺可售。
const [hgMainImages, hgSkuImages, hgDetailImages] = hgMediaSections; // 当前用途的落盘字段、图片场景和数量上限。
const hgVideoField = "presentation.videoSubmissionId"; // 保持服务端错误路径，控件放在详情装修。
const hgHashSkuCode = async (hgJSON) => {
  const { default: hgNet } = await import("../../../../api/HttpManagerV1.js");
  return hgNet.sha256Hex(hgJSON);
};
const hgIssueSteps = {
  category: 0,
  basic: 1,
  media: 2,
  attributes: 3,
  skus: 4,
  description: 5,
  delivery: 6,
}; // 服务端校验分区对应当前导航位置。

/** 本地校验与服务端使用相同的字段路径，表单可按路径定位。 */
function hgFieldIssue(hgPath, hgMessage) {
  const hgError = new Error(hgMessage);
  hgError.hgPath = hgPath;
  return hgError;
}

/** 新建、续编已持久化商品草稿。使用 commerce 权威模板、媒体、审核接口，不借用 M 币发布。 */
export default class HGMerchantPublishPage extends React.Component {
  static defaultProps = {
    hgMerchant: null, // 可选已批准店铺快照；null 则请求当前登录用户的商家状态。
    hgProductId: "", // 编辑目标业务 ID；空为新建。
    hgManageURL: "/account/center?menu=merchant_commerce", // 商家管理页站内地址；省略返回人民币商品工作台。
  };

  state = {
    hgMerchant: this.props.hgMerchant ?? null, // 进行发布的商家；未取得资格时保持 null 或未批准状态。
    hgLoading: true, // 初次加载商家与编辑目标时显示骨架反馈。
    hgCategories: [], // API 返回的可经营有界叶子类目；空表示尚未取得或无类目。
    hgCategoryNext: "", // 服务端类目游标；空表示已到最后一页。
    hgCategoryLoading: false, // 加载更多类目时防止重复请求。
    hgTemplate: null, // 当前已发布属性定义；null 禁止提交。
    hgTemplateLoading: false, // 切换类目期间暂不展示旧属性。
    hgLatestTemplate: null, // 当前显示的规则已过期时，保留可由商家主动应用的新模板。
    hgDraft: hgNewPublishDraft(), // 单个商品编辑快照。
    hgBatch: { ...hgNewBatch }, // 未手调的新 SKU 默认价格、拼单价和库存。
    hgCustom: {}, // 每个允许自定义的属性尚未添加的文本，键为属性 ID。
    hgCustomMapping: {}, // 每个尚未添加的值显式选中的标准 ID；空表示未选。
    hgDimensionName: "", // 尚未新建的商品专属规格名称。
    hgMeasureUnits: {}, // 未输入数值时用户选择的单位；已有实际值直接从快照恢复。
    hgPlans: [], // 已启用的本店会员权益方案列表；实物不使用。
    hgPlanError: "", // 权益读取失败提示；空表示未失败。
    hgVersion: 0, // 现有草稿的写入乐观锁；0 新建。
    hgStep: 0, // 当前工作台分区索引。
    hgMatrixPage: 0, // 每 25 组规格一页，避免一次挂载数千输入框。
    hgPending: null, // 创建响应未知时冻结同一正文与幂等键；null 表示可编辑。
    hgSaved: null, // 成功落库的草稿、待审或重放结果；null 表示继续编辑。
    hgBusy: false, // 保存/提交/图清理期间禁用操作。
    hgImageProcessing: false, // 选择器处理文件时不切换步骤或提交半成品。
    hgImageProgress: null, // 有在途上传时记录已完成和总张数；null 表示无上传。
    hgUnused: [], // 本人上传但未绑定的素材，有界工作台视图。
    hgUnusedStatus: "", // 可复用素材查询状态；不影响本地选图及商品保存。
    hgImageChoice: null, // 当前使用点的选图配置和确认回调；关闭后弃置。
    hgOfferSkuId: "", // 当前单款实时改价弹窗的 SKU ID；空表示未打开。
    hgVersionMedia: {}, // 编辑商品时随原版本返回的像素和衍生图，按原图 URL 查；工作稿不持久化此信息。
    hgError: "", // 操作失败时保留用户填写内容。
    hgMessage: "", // 非阻塞进度或成功反馈。
    hgWorkspaceState: "", // 自动保存、等待重试或显式冲突提示。
    hgWorkspaceBlocked: false, // 发现另一个编辑会话后暂停自动写入。
    hgWorkspaceTemplate: null, // 恢复的旧模板标识；必须显式接受新规则后才允许提交当前草稿。
    hgIssues: [], // 当前送审校验失败的区块和字段，用于跳转。
    hgChecked: null, // 完成度对应最近一次检查的草稿、批量输入及模板快照。
    hgPreviewOpen: false, // 完整预览只在打开时挂载长图和结构化内容。
  };

  hgMounted = false; // 卸载后不更新状态，也不继续后续上传。
  hgReadID = 0; // 全量重新加载使先前的草稿读取失效。
  hgTemplateID = 0; // 最新模板请求的身份标记。
  hgImageRequest = null; // 当前图片上传的取消令牌；不用于取消已开始的商品保存。
  hgFlight = false; // 同步写门闩，防止连续点击重复写入。
  hgStageTitle = React.createRef(); // 切换步骤时将键盘焦点移动到当前标题。
  hgPreviewDialog = React.createRef(); // 窄屏与完整预览使用同一个可关闭的查看层。
  hgWorkspaceRevision = null; // null 表示尚未读取权威编辑工作稿；0 表示可首次保存。
  hgWorkspaceSaved = {}; // 已保存分段的规范化 JSON，比较时忽略对象键顺序。
  hgWorkspaceTimer = null; // 1500ms 防抖；离开页面必须释放。
  hgWorkspacePromise = null; // 已发送的保存请求，送审前先等待结束。
  hgWorkspaceDirtySince = 0; // 本轮首次修改时间，持续编辑最长 10 秒保存。
  hgWorkspaceRetries = 0; // 失败自动退避至多三次，409 不盲目重试。
  hgMatrixCache = null; // 按模板、规格选择及私有规则缓存组合；录入价格不重建。
  hgImageTrigger = null; // 选图结束后恢复到打开该弹窗的按钮。
  hgUnusedRequest = 0; // 只接收最新一次刷新结果。
  hgOfferTrigger = null; // 实时改价结束后恢复到对应 SKU 行。

  componentDidMount() {
    this.hgMounted = true;
    window.addEventListener("beforeunload", this.hgBeforeLeave);
    this.hgLoad();
  }
  componentDidUpdate(hgPreviousProps, hgPreviousState) {
    if (this.props.hgProductId !== hgPreviousProps.hgProductId) {
      this.hgImageRequest?.abort();
      this.hgReleaseMedia();
      clearTimeout(this.hgWorkspaceTimer);
      this.hgWorkspaceTimer = null;
      this.hgWorkspaceRevision = null;
      this.hgWorkspaceSaved = {};
      this.hgWorkspaceDirtySince = 0;
      this.hgTemplateID += 1;
      this.setState({
        hgSaved: null,
        hgPending: null,
        hgDraft: hgNewPublishDraft(),
        hgCustom: {},
        hgCustomMapping: {},
        hgBatch: { ...hgNewBatch },
        hgVersion: 0,
        hgStep: 0,
        hgTemplate: null,
        hgVersionMedia: {},
        hgBusy: false,
        hgImageProcessing: false,
        hgImageProgress: null,
        hgImageChoice: null,
        hgOfferSkuId: "",
        hgUnused: [],
      });
      void this.hgLoad();
      return;
    }
    if (
      !this.state.hgLoading &&
      !hgPreviousState.hgLoading &&
      !this.state.hgSaved &&
      !this.state.hgPending
    ) {
      if (
        this.state.hgDraft !== hgPreviousState.hgDraft ||
        this.state.hgBatch !== hgPreviousState.hgBatch ||
        (hgPreviousState.hgTemplateLoading && this.hgWorkspaceDirtySince)
      )
        this.hgQueueWorkspace();
    }
  }
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgReadID += 1;
    this.hgTemplateID += 1;
    this.hgImageRequest?.abort();
    clearTimeout(this.hgWorkspaceTimer);
    window.removeEventListener("beforeunload", this.hgBeforeLeave);
    this.hgReleaseMedia();
  }

  /** 只释放本次 UI 创建的 blob 地址，不删除任何远端资源。 */
  hgReleaseMedia = () =>
    hgPublishMedia(this.state.hgDraft).forEach((hgItem) => {
      if (hgItem.preview) URL.revokeObjectURL(hgItem.preview);
    });

  /** 只在确有尚未同步的工作稿内容、未知写入结果或本地图片时提示。 */
  hgHasUnsaved = () =>
    !this.state.hgSaved &&
    Boolean(
      this.hgWorkspaceDirtySince ||
        this.hgWorkspacePromise ||
        this.state.hgPending ||
        hgPublishMedia(this.state.hgDraft).some(({ file, url }) => file && !url)
    );

  hgBeforeLeave = (hgEvent) => {
    if (this.hgHasUnsaved()) {
      hgEvent.preventDefault();
      hgEvent.returnValue = "";
    }
  };

  /** 用同版工作稿恢复输入，模板始终重新向服务端读取且没有就地迁移。 */
  hgRestoreWorkspace = async (hgWorkspace, hgProduct, hgReadID) => {
    const hgSections = hgWorkspace.sections;
    const hgForm = hgReadWorkspaceForm(hgSections);
    if (!hgForm) return;
    const hgDraft = hgForm.draft;
    if (hgWorkspace.baseVersion !== (hgProduct?.version || 0)) {
      this.setState({
        hgWorkspaceState:
          "发现基于旧商品版本的工作稿。当前展示最新商品，可确认后重新保存本次编辑。",
        hgWorkspaceBlocked: true,
      });
      return;
    }
    if (
      !hgMediaSections.every(({ field }) => Array.isArray(hgDraft[field])) ||
      !Array.isArray(hgDraft.document?.blocks) ||
      !Array.isArray(hgDraft.specImages) ||
      ![hgPhysicalType, hgMembershipType].includes(hgDraft.type) ||
      typeof hgDraft.title !== "string" ||
      !hgDraft.selections ||
      !hgDraft.edits ||
      !hgDraft.customSpecs
    ) {
      this.setState({
        hgWorkspaceState: "编辑工作稿格式不受支持，请确认后重新开始。",
      });
      return;
    }
    const hgTemplateID = ++this.hgTemplateID; // 商品基础资料的模板提示不能覆盖工作稿当前使用的类目。
    try {
      const hgPinnedVersion =
        hgProduct &&
        hgProduct.categoryId === hgDraft.category &&
        hgProduct.productType === hgDraft.type &&
        hgProduct.templateVersion === hgForm.templateVersion
          ? hgForm.templateVersion
          : undefined;
      const hgTemplate = hgDraft.category
        ? await HGCommerceVM.categoryTemplate(
            hgDraft.category,
            hgDraft.type,
            hgPinnedVersion
          )
        : null;
      if (
        !this.hgMounted ||
        hgReadID !== this.hgReadID ||
        hgTemplateID !== this.hgTemplateID
      )
        return;
      const hgChanged =
        hgTemplate &&
        (hgTemplate.templateVersion !== hgForm.templateVersion ||
          (hgTemplate.templateFingerprint || "") !==
            hgForm.templateFingerprint);
      if (!hgSections.form) {
        // 从同一份工作稿恢复分段基线，旧模板标识在商家确认前仍视为已保存。
        this.hgWorkspaceSaved = Object.fromEntries(
          Object.entries(hgWorkspaceSections(hgForm)).map(
            ([hgSection, hgData]) => [
              hgSection,
              hgWorkspaceSectionDigest(hgData),
            ]
          )
        );
      }
      const hgSavedSKUs = new Map(
        (hgProduct?.skus || []).map((hgSKU) => [
          hgSkuKey(hgSKU.specPairs || []),
          hgSKU,
        ])
      );
      const hgEdits = Object.fromEntries(
        Object.entries(hgDraft.edits).map(([hgKey, hgEdit]) => {
          const hgSKU = hgSavedSKUs.get(hgKey); // 已持久化编码和实时售价优先于旧工作稿。
          return [
            hgKey,
            !hgSKU
              ? hgEdit
              : {
                  ...hgEdit,
                  id: hgSKU.skuId,
                  code: hgSKU.skuCode,
                  stockInitialized: Boolean(hgSKU.stockInitialized),
                  ...(hgSKU.stockInitialized
                    ? {
                        price: (hgSKU.priceCent / 100).toFixed(2),
                        groupPrice:
                          hgSKU.groupPriceCent == null
                            ? ""
                            : (hgSKU.groupPriceCent / 100).toFixed(2),
                      }
                    : {}),
                },
          ];
        })
      );
      this.hgReleaseMedia();
      this.setState({
        hgDraft: { ...hgNewPublishDraft(), ...hgDraft, edits: hgEdits },
        hgBatch: { ...hgNewBatch, ...hgForm.batch },
        hgTemplate,
        hgLatestTemplate: hgChanged ? hgTemplate : null,
        hgMatrixPage: 0,
        hgWorkspaceTemplate: hgChanged
          ? {
              templateVersion: hgForm.templateVersion,
              templateFingerprint: hgForm.templateFingerprint,
            }
          : null,
        hgWorkspaceState: hgChanged
          ? "已恢复工作稿。类目规则已变化，请先核对并应用最新模板。"
          : "已恢复上次自动保存的工作稿。",
      });
      if (hgPinnedVersion && !hgChanged)
        void this.hgCheckTemplateUpgrade(
          hgDraft.category,
          hgDraft.type,
          hgTemplate,
          hgReadID
        );
      if (hgDraft.type === hgMembershipType) void this.hgLoadPlans();
    } catch {
      if (this.hgMounted && hgReadID === this.hgReadID) {
        this.setState({
          hgWorkspaceState: "恢复工作稿时无法读取模板。服务端输入已保留。",
          hgWorkspaceBlocked: true,
        });
      }
    }
  };

  hgQueueWorkspace = (hgRetryDelay) => {
    if (!this.hgWorkspaceDirtySince) this.hgWorkspaceDirtySince = Date.now();
    clearTimeout(this.hgWorkspaceTimer);
    this.hgWorkspaceTimer = null;
    if (
      this.hgWorkspaceRevision == null ||
      this.state.hgWorkspaceBlocked ||
      this.state.hgTemplateLoading
    )
      return;
    const hgWait =
      hgRetryDelay ??
      Math.max(
        0,
        Math.min(1500, 10000 - (Date.now() - this.hgWorkspaceDirtySince))
      );
    this.hgWorkspaceTimer = setTimeout(() => {
      this.hgWorkspaceTimer = null;
      if (
        this.hgMounted &&
        !this.hgFlight &&
        !this.state.hgSaved &&
        !this.state.hgPending
      )
        void this.hgPersistWorkspace().catch(() => {});
    }, hgWait);
  };

  /** 同一工作稿只发一个在途 PUT；旧响应不能覆盖当前 URL 或用户之后的输入。 */
  hgPersistWorkspace = async (hgExplicit = false, hgUploaded = []) => {
    clearTimeout(this.hgWorkspaceTimer);
    this.hgWorkspaceTimer = null;
    const hgReadID = this.hgReadID;
    if (this.hgWorkspacePromise) {
      await this.hgWorkspacePromise;
      if (!hgExplicit) return;
    }
    if (!this.hgMounted || hgReadID !== this.hgReadID) return;
    if (this.hgWorkspaceRevision == null || this.state.hgWorkspaceBlocked) {
      throw new Error("编辑工作稿暂不可保存，请先解决读取或版本冲突。");
    }
    const hgDraft = this.state.hgDraft;
    const hgBatch = this.state.hgBatch;
    const hgSections = hgWorkspaceSections(
      hgPublishWorkspaceSnapshot(this.state, hgUploaded)
    );
    const hgEncoded = Object.fromEntries(
      Object.entries(hgSections).map(([hgSection, hgData]) => [
        hgSection,
        hgWorkspaceSectionDigest(hgData),
      ])
    );
    const hgChanges = Object.fromEntries(
      Object.entries(hgSections).filter(
        ([hgSection]) =>
          this.hgWorkspaceSaved[hgSection] !== hgEncoded[hgSection]
      )
    );
    if (!Object.keys(hgChanges).length) {
      this.hgWorkspaceDirtySince = 0;
      if (hgExplicit) this.setState({ hgWorkspaceState: "编辑工作稿已保存。" });
      return;
    }
    const hgRequest = HGCommerceVM.savePublishWorkspace(
      this.props.hgProductId,
      {
        expectedRevision: this.hgWorkspaceRevision,
        baseVersion: this.state.hgVersion,
        sections: hgChanges,
      }
    );
    this.hgWorkspacePromise = hgRequest;
    this.setState({ hgWorkspaceState: "正在保存编辑工作稿…" });
    try {
      const hgResult = await hgRequest;
      if (!this.hgMounted || hgReadID !== this.hgReadID) return;
      this.hgWorkspaceRevision = hgResult.revision;
      this.hgWorkspaceSaved = hgEncoded;
      this.hgWorkspaceRetries = 0;
      if (hgDraft === this.state.hgDraft && hgBatch === this.state.hgBatch)
        this.hgWorkspaceDirtySince = 0;
      else this.hgQueueWorkspace();
      this.setState({
        hgWorkspaceState:
          !hgUploaded.length &&
          hgPublishMedia(hgDraft).some(({ file, url }) => file && !url)
            ? "文字和已上传素材已保存；本地图片可用「保存工作稿」上传。"
            : "编辑工作稿已保存。",
      });
    } catch (hgError) {
      if (this.hgMounted && hgReadID === this.hgReadID) {
        const hgConflict = hgError.status === 409;
        this.setState({
          hgWorkspaceBlocked: hgConflict,
          hgWorkspaceState: hgConflict
            ? "另一页面已修改工作稿或商品版本。当前输入仍保留。"
            : "工作稿保存失败，当前输入仍保留。",
        });
        if (
          !hgExplicit &&
          !hgConflict &&
          (!hgError.status ||
            hgError.status >= 500 ||
            hgError.status === 429) &&
          this.hgWorkspaceRetries < 3
        ) {
          this.hgWorkspaceRetries += 1;
          this.hgQueueWorkspace(1500 * 2 ** this.hgWorkspaceRetries);
        }
      }
      throw hgError;
    } finally {
      if (this.hgWorkspacePromise === hgRequest) this.hgWorkspacePromise = null;
    }
  };

  hgReloadWorkspace = () => {
    if (!window.confirm("重新读取将替换当前页面尚未保存的输入。是否继续？"))
      return;
    clearTimeout(this.hgWorkspaceTimer);
    this.hgWorkspaceTimer = null;
    this.hgReleaseMedia();
    this.setState({
      hgDraft: hgNewPublishDraft(),
      hgBatch: { ...hgNewBatch },
      hgStep: 0,
    });
    void this.hgLoad();
  };

  hgContinueWorkspace = () =>
    this.hgWrite(async () => {
      const hgReadID = this.hgReadID; // 冲突确认只对点击时的草稿生效。
      const { hgProductId } = this.props;
      const hgVersion = this.state.hgVersion;
      const hgLatest = await HGCommerceVM.publishWorkspace(hgProductId);
      if (hgProductId) {
        const hgProduct = await HGCommerceVM.mineDetail(hgProductId);
        if (hgProduct.version !== hgVersion) {
          throw new Error(
            "商品版本已有更新。请核对现有输入后重新读取，不能覆盖新的商品版本。"
          );
        }
      }
      if (!this.hgMounted || hgReadID !== this.hgReadID) return;
      if (!window.confirm("确认以本页输入替换服务器工作稿？")) return;
      this.hgWorkspaceRevision = hgLatest.revision;
      this.hgWorkspaceSaved = {};
      this.setState(
        { hgWorkspaceBlocked: false, hgWorkspaceState: "已确认使用本页输入。" },
        () => {
          if (this.hgMounted && hgReadID === this.hgReadID)
            void this.hgPersistWorkspace(true).catch((hgError) => {
              if (this.hgMounted && hgReadID === this.hgReadID)
                this.setState({ hgError: hgError.message });
            });
        }
      );
    });

  /** 分类、模板与历史草稿均来自服务端；没有审批资格时不发起其他请求。 */
  hgLoad = async () => {
    const hgReadID = ++this.hgReadID; // 重试只接受最新一批读取结果。
    this.setState({
      hgLoading: true,
      hgError: "",
      hgCategoryLoading: false,
      hgWorkspaceBlocked: false,
      hgWorkspaceState: "",
      hgWorkspaceTemplate: null,
      hgIssues: [],
      hgChecked: null,
    });
    try {
      const hgMerchant = this.props.hgMerchant ?? (await HGMallVM.merchant());
      if (!this.hgMounted || hgReadID !== this.hgReadID) return;
      this.setState({ hgMerchant });
      if (hgMerchant?.status !== 1) return;
      const [hgPage, hgProduct, hgWorkspace] = await Promise.all([
        HGCommerceVM.publishCategories(),
        this.props.hgProductId
          ? HGCommerceVM.mineDetail(this.props.hgProductId)
          : null,
        HGCommerceVM.publishWorkspace(this.props.hgProductId).catch(
          (hgError) => ({ hgError })
        ),
      ]);
      if (!this.hgMounted || hgReadID !== this.hgReadID) return;
      const hgCategories = hgPage.list || []; // 只选用类目 HTTP API 的数据。
      this.hgWorkspaceRevision = hgWorkspace.hgError
        ? null
        : hgWorkspace.revision ?? 0;
      this.hgWorkspaceSaved = {};
      this.hgWorkspaceDirtySince = 0;
      this.hgWorkspaceRetries = 0;
      if (hgWorkspace.hgError)
        this.setState({
          hgWorkspaceState: "编辑工作稿暂不可读取；仍可手动保存完整草稿。",
        });
      this.setState({ hgCategories, hgCategoryNext: hgPage.nextCursor || "" });
      if (hgProduct) {
        if (
          !hgProduct.templateVersion ||
          hgProduct.auditStatus === "PENDING" ||
          ["DELETED", "BANNED"].includes(hgProduct.saleStatus)
        ) {
          throw new Error(
            "该商品的当前状态不能在新版发布页编辑，请返回商品管理。"
          );
        }
        const hgTemplate = await HGCommerceVM.categoryTemplate(
          hgProduct.categoryId,
          hgProduct.productType,
          hgProduct.templateVersion
        );
        if (!this.hgMounted || hgReadID !== this.hgReadID) return;
        this.setState({
          hgVersion: hgProduct.version,
          hgVersionMedia: hgProduct.presentation?.media || {},
          hgTemplate,
          hgDraft: {
            ...hgNewPublishDraft(),
            type: hgProduct.productType,
            category: hgProduct.categoryId,
            title: hgProduct.title,
            subtitle: hgProduct.subtitle || "",
            description: hgProduct.description || "",
            ...hgRestorePublishPresentation(hgProduct),
            ...hgRestoreDraftMatrix(hgProduct, hgTemplate),
          },
        });
        void this.hgCheckTemplateUpgrade(
          hgProduct.categoryId,
          hgProduct.productType,
          hgTemplate,
          hgReadID
        );
        if (hgProduct.productType === hgMembershipType) this.hgLoadPlans();
      } else {
        const hgCategory = this.hgPreferredCategory(
          hgCategories,
          hgPhysicalType
        ); // 优先使用平台已配置可编辑默认属性的实物类目。
        await this.hgPickCategory(hgPhysicalType, hgCategory);
      }
      await this.hgRestoreWorkspace(hgWorkspace, hgProduct, hgReadID);
    } catch (hgException) {
      if (this.hgMounted && hgReadID === this.hgReadID)
        this.setState({
          hgError: hgException?.message || "商品发布信息加载失败",
        });
    } finally {
      if (this.hgMounted && hgReadID === this.hgReadID)
        this.setState({ hgLoading: false });
    }
  };

  /** 历史模板/未保存表单继续显示原输入；当前规则仅作为显式升级选项。 */
  hgCheckTemplateUpgrade = async (
    hgCategory,
    hgType,
    hgShownTemplate,
    hgReadID,
    hgAfterConflict = false
  ) => {
    const hgCompareID = this.hgTemplateID; // 快速切换类目不能展示旧候选的升级提示。
    try {
      const hgLatestTemplate = await HGCommerceVM.categoryTemplate(
        hgCategory,
        hgType
      );
      const hgLatestFingerprint = hgLatestTemplate.templateFingerprint; // 合成规则可能变化而叶子基准版本不变。
      const hgShownFingerprint = hgShownTemplate.templateFingerprint; // 原页面规则，编辑时可能是已固定的合成快照。
      const hgChanged =
        hgLatestFingerprint || hgShownFingerprint
          ? hgLatestFingerprint !== hgShownFingerprint
          : hgLatestTemplate.templateVersion !==
            hgShownTemplate.templateVersion;
      if (
        this.hgMounted &&
        hgReadID === this.hgReadID &&
        hgCompareID === this.hgTemplateID
      ) {
        this.setState({
          hgLatestTemplate:
            hgChanged || hgAfterConflict ? hgLatestTemplate : null,
        });
      }
    } catch {
      // 读取历史表单不依赖升级提示；发生写冲突仍由服务端拒绝。
    }
  };

  hgApplyTemplateUpgrade = () => {
    const { hgLatestTemplate, hgDraft } = this.state; // 由用户点击明确选择升级。
    if (!hgLatestTemplate) return;
    const hgPrivate = hgMigratePrivateSpecs(hgLatestTemplate, hgDraft.customSpecs); // 保留可沿用的实例 ID 及其 SKU 配置。
    const hgSelections = hgUpgradePublishSelections(
      hgDraft.selections,
      hgPublishingDefinitions(hgLatestTemplate, hgPrivate)
    );
    this.setState({
      hgLatestTemplate: null,
      hgTemplate: hgLatestTemplate,
      hgWorkspaceTemplate: null,
      hgCustomMapping: {},
      hgDraft: { ...hgDraft, selections: hgSelections, customSpecs: hgPrivate },
      hgStep: 0,
      hgMatrixPage: 0,
      hgError: "",
      hgMessage: "已切换到最新模板，请核对属性、标准归类和规格组合。",
    });
  };

  hgPreferredCategory = (hgList, hgType) => {
    const hgAvailable = hgList.filter((hgItem) =>
      hgItem.productTypes?.includes(hgType)
    ); // 不让会员卡选到仅实物类目。
    return (
      hgAvailable.find((hgItem) => hgItem.hasTemplate)?.categoryId ??
      hgAvailable[0]?.categoryId ??
      ""
    );
  };

  hgMoreCategories = async () => {
    const { hgCategoryNext, hgCategoryLoading } = this.state; // 只读取下一组有界类目。
    if (!hgCategoryNext || hgCategoryLoading) return;
    const hgReadID = this.hgReadID; // 页面重载时丢弃旧分页结果。
    this.setState({ hgCategoryLoading: true });
    try {
      const hgPage = await HGCommerceVM.publishCategories(hgCategoryNext);
      if (this.hgMounted && hgReadID === this.hgReadID)
        this.setState((hgState) => ({
          hgCategories: [
            ...hgState.hgCategories,
            ...(hgPage.list || []).filter(
              (hgItem) =>
                !hgState.hgCategories.some(
                  (hgExisting) => hgExisting.categoryId === hgItem.categoryId
                )
            ),
          ],
          hgCategoryNext: hgPage.nextCursor || "",
        }));
    } catch (hgException) {
      if (this.hgMounted && hgReadID === this.hgReadID)
        this.setState({ hgError: hgException.message });
    } finally {
      if (this.hgMounted && hgReadID === this.hgReadID)
        this.setState({ hgCategoryLoading: false });
    }
  };

  /** 取选中分类的模板。业务字段和已选图片保留，选择及规格随类目重新计算。 */
  hgPickCategory = async (hgType, hgCategory) => {
    const hgTemplateID = ++this.hgTemplateID; // 快速切换时旧模板不得写进新类别。
    this.setState((hgState) => ({
      hgTemplate: null,
      hgLatestTemplate: null,
      hgWorkspaceTemplate: null,
      hgTemplateLoading: Boolean(hgCategory),
      hgError: "",
      hgCustom: {},
      hgCustomMapping: {},
      hgDimensionName: "",
      hgMeasureUnits: {},
      hgMatrixPage: 0,
      hgDraft: {
        ...hgState.hgDraft,
        type: hgType,
        category: hgCategory,
        selections: {},
        edits: {},
        specImages: [],
        defaultSkuKey: "",
        customSpecs: hgEmptyPrivateSpecs(),
      },
    }));
    if (hgType === hgMembershipType) this.hgLoadPlans();
    if (!hgCategory) return;
    try {
      const hgTemplate = await HGCommerceVM.categoryTemplate(
        hgCategory,
        hgType
      );
      if (this.hgMounted && hgTemplateID === this.hgTemplateID)
        this.setState((hgState) => ({
          hgTemplate,
          hgDraft: {
            ...hgState.hgDraft,
            selections: hgTemplateDefaults(hgTemplate),
          },
        }));
    } catch (hgException) {
      if (this.hgMounted && hgTemplateID === this.hgTemplateID)
        this.setState({ hgError: hgException.message });
    } finally {
      if (this.hgMounted && hgTemplateID === this.hgTemplateID)
        this.setState({ hgTemplateLoading: false });
    }
  };

  hgLoadPlans = async () => {
    try {
      const hgPlans = await HGCommerceVM.membershipPlans();
      if (this.hgMounted)
        this.setState({ hgPlans: hgPlans || [], hgPlanError: "" });
    } catch (hgException) {
      if (this.hgMounted) this.setState({ hgPlanError: hgException.message });
    }
  };

  hgLoadUnused = async () => {
    const hgReadID = this.hgReadID; // 用户切换商品后不接收旧弹窗的素材列表。
    const hgRequest = ++this.hgUnusedRequest;
    this.setState({ hgUnusedStatus: "正在读取已上传图片…" });
    try {
      const hgResult = await HGCommerceVM.unusedImages(true);
      if (
        this.hgMounted &&
        hgReadID === this.hgReadID &&
        hgRequest === this.hgUnusedRequest
      )
        this.setState({
          hgUnused: hgResult.imageURLs || [],
          hgUnusedStatus: "",
        });
    } catch {
      if (
        this.hgMounted &&
        hgReadID === this.hgReadID &&
        hgRequest === this.hgUnusedRequest
      )
        this.setState({
          hgUnusedStatus: "已上传图片读取失败，可点击刷新重试。",
        });
    }
  };

  hgDraftField = (hgField, hgValue) =>
    this.setState((hgState) => ({
      hgDraft: { ...hgState.hgDraft, [hgField]: hgValue },
    }));
  hgSelectAttribute = (hgID, hgValues) =>
    this.setState((hgState) => ({
      hgMatrixPage: 0,
      hgDraft: {
        ...hgState.hgDraft,
        selections: { ...hgState.hgDraft.selections, [hgID]: hgValues },
      },
    }));
  hgToggleValue = (hgDefinition, hgValue) => {
    const hgValues =
      this.state.hgDraft.selections[hgDefinition.attributeId] || []; // 此字段已选择的 ID 或自定义值。
    try {
      this.hgSelectAttribute(
        hgDefinition.attributeId,
        hgTogglePublishValue(hgDefinition, hgValues, hgValue)
      );
    } catch (hgError) {
      this.setState({ hgError: hgError.message });
    }
  };
  /** 新值与选择同批进入工作稿；同标准归类不会合并各自的价格和库存。 */
  hgAddCustom = (hgDefinition) => {
    const hgID = hgDefinition.attributeId; // 私有值仍归属当前激活的稳定属性。
    const { hgDraft, hgCustom, hgCustomMapping } = this.state;
    try {
      const hgNew = hgAddPublishValue(hgDefinition, hgDraft.selections[hgID] || [], hgCustom[hgID] || "", hgCustomMapping[hgID]);
      if (!hgNew) return;
      if (hgNew.hgSpec && hgDraft.customSpecs.values.length >= 100)
        throw new Error("单商品最多维护 100 个自定义值。");
      this.setState((hgState) => ({
        hgMatrixPage: 0,
        hgCustom: { ...hgState.hgCustom, [hgID]: "" },
        hgCustomMapping: { ...hgState.hgCustomMapping, [hgID]: "" },
        hgError: "",
        hgDraft: {
          ...hgState.hgDraft,
          customSpecs: hgNew.hgSpec ? {
            ...hgState.hgDraft.customSpecs,
            values: [...hgState.hgDraft.customSpecs.values, hgNew.hgSpec],
          } : hgState.hgDraft.customSpecs,
          selections: { ...hgState.hgDraft.selections, [hgID]: hgNew.hgValues },
        },
      }));
    } catch (hgError) {
      this.setState({ hgError: hgError.message });
    }
  };

  hgAddDimension = () => {
    const { hgDimensionName, hgTemplate } = this.state; // 模板是唯一开启私有销售维度的来源。
    let hgDimension;
    try {
      hgDimension = hgMakePrivateDimension(
        hgTemplate,
        this.hgDefinitions(),
        hgDimensionName
      );
    } catch (hgError) {
      this.setState({ hgError: hgError.message });
      return;
    }
    if (!hgDimension) return;
    this.setState(({ hgDraft }) => ({
      hgDimensionName: "",
      hgMatrixPage: 0,
      hgError: "",
      hgDraft: {
        ...hgDraft,
        customSpecs: {
          ...hgDraft.customSpecs,
          dimensions: [...hgDraft.customSpecs.dimensions, hgDimension],
        },
      },
    }));
  };

  /** 使用属性和值的组合身份；不同属性的标准别名可能有相同的值 ID。 */
  hgEditPrivate = (hgID, hgPatch, hgValueID) =>
    this.setState(({ hgDraft }) => {
      const hgKey = hgValueID === undefined ? "dimensions" : "values";
      return {
        hgDraft: {
          ...hgDraft,
          customSpecs: {
            ...hgDraft.customSpecs,
            [hgKey]: hgDraft.customSpecs[hgKey].map((hgItem) =>
              hgItem.attributeId === hgID && (hgValueID === undefined || hgItem.id === hgValueID)
                ? { ...hgItem, ...hgPatch }
                : hgItem
            ),
          },
        },
      };
    });

  /** 删除别名恢复标准文案；移除独立实例同时取消选择，历史 SKU 由版本库保留。 */
  hgRemovePrivate = (hgID, hgValue, hgAlias = false) =>
    this.setState(({ hgDraft }) => ({
      hgMatrixPage: 0,
      hgDraft: {
        ...hgDraft,
        selections: {
          ...hgDraft.selections,
          [hgID]: hgAlias ? hgDraft.selections[hgID] || [] : hgValue
            ? (hgDraft.selections[hgID] || []).filter(
                (hgItem) => hgItem !== hgValue
              )
            : [],
        },
        customSpecs: {
          dimensions: hgValue
            ? hgDraft.customSpecs.dimensions
            : hgDraft.customSpecs.dimensions.filter(
                (hgItem) => hgItem.attributeId !== hgID
              ),
          values: hgDraft.customSpecs.values.filter((hgItem) =>
            hgItem.attributeId !== hgID || (hgValue && hgItem.id !== hgValue)
          ),
        },
      },
    }));

  /** 局部改价不重建规格，取消再选择同一值时仍能恢复之前的输入。 */
  hgUpdateSKU = (hgKey, hgField, hgValue) =>
    this.setState((hgState) => ({
      hgDraft: {
        ...hgState.hgDraft,
        edits: {
          ...hgState.hgDraft.edits,
          [hgKey]: { ...hgState.hgDraft.edits[hgKey], [hgField]: hgValue },
        },
      },
    }));
  hgDefinitions = () =>
    hgPublishingDefinitions(
      this.state.hgTemplate,
      this.state.hgDraft.customSpecs
    );
  hgActiveFields = () =>
    hgActivePublishAttributes(
      this.hgDefinitions(),
      this.state.hgDraft.selections
    );
  hgMatrix = () => {
    const { hgDraft, hgTemplate } = this.state;
    const hgKeys = [hgDraft.selections, hgDraft.customSpecs, hgTemplate];
    if (
      this.hgMatrixCache &&
      hgKeys.every(
        (hgKey, hgIndex) => hgKey === this.hgMatrixCache.keys[hgIndex]
      )
    ) {
      return this.hgMatrixCache.matrix;
    }
    const hgMatrix = hgBuildSkuMatrix(
      this.hgActiveFields(),
      hgDraft.selections,
      hgTemplate || {}
    );
    this.hgMatrixCache = { keys: hgKeys, matrix: hgMatrix };
    return hgMatrix;
  };
  hgSkuFields = (hgRow) => ({
    ...this.state.hgBatch,
    imageKey: "",
    plan: "",
    ...this.state.hgDraft.edits[hgRow.key],
    ...(this.state.hgDraft.type === hgMembershipType ? { groupPrice: "" } : {}),
  });

  hgApplyBatch = () => {
    const hgRows = this.hgMatrix().rows; // 只应用到当前组合，不改变之前已移除组合的编辑记录。
    try {
      hgSkuFormAmounts({
        ...this.state.hgBatch,
        ...(this.state.hgDraft.type === hgMembershipType
          ? { groupPrice: "" }
          : {}),
      });
      this.setState((hgState) => {
        const hgEdits = { ...hgState.hgDraft.edits }; // 复制原编辑表，保留 SKU ID、专属图片和权益绑定。
        hgRows.forEach(({ key }) => {
          const hgItem = hgEdits[key] || {};
          if (hgItem.excluded) return;
          if (!hgItem.stockInitialized)
            hgEdits[key] = { ...hgItem, ...hgState.hgBatch };
        });
        return {
          hgDraft: { ...hgState.hgDraft, edits: hgEdits },
          hgMessage: "已应用批量价格与新规格初始库存。",
        };
      });
    } catch (hgException) {
      this.setState({ hgError: hgException.message });
    }
  };

  /** 已被其他区块复用的主图，移出轮播时只解除轮播引用。 */
  hgChooseMainImages = (hgImages) => {
    if (this.hgFlight || this.state.hgPending) return;
    const { hgDraft } = this.state;
    const { sku, detail } = hgPublishImageReferences(hgDraft);
    const hgKeys = new Set(hgImages.map(({ key }) => key));
    const hgRemoved = hgDraft.media.filter(({ key }) => !hgKeys.has(key));
    const hgRetained = hgRemoved.filter(
      ({ key }) => sku.has(key) || detail.has(key)
    );
    const hgRetainedKeys = new Set(hgRetained.map(({ key }) => key));
    this.setState({
      hgDraft: {
        ...hgDraft,
        media: hgApplyImagePreviews(
          hgDraft.media.filter(({ key }) => !hgRetainedKeys.has(key)),
          hgImages
        ),
        skuMedia: [
          ...hgDraft.skuMedia,
          ...hgRetained.filter(({ key }) => sku.has(key) && !detail.has(key)),
        ],
        detailMedia: [
          ...hgDraft.detailMedia,
          ...hgRetained.filter(({ key }) => detail.has(key)),
        ],
      },
    });
  };
  /** 打开当前 SKU、参数或装修区块的选图；请求只在使用时读取。 */
  hgOpenImageChoice = (hgEvent, hgChoice) => {
    if (this.hgFlight || this.state.hgPending || this.state.hgImageProcessing)
      return;
    this.hgImageTrigger = hgEvent.currentTarget;
    this.setState({ hgImageChoice: hgChoice });
    void this.hgLoadUnused();
  };

  hgCloseImageChoice = () => {
    const hgTrigger = this.hgImageTrigger;
    this.hgImageTrigger = null;
    this.setState({ hgImageChoice: null }, () => hgTrigger?.focus());
  };

  /** 新图和它的业务引用一起加入工作稿；同一资源在各处只上传一次。 */
  hgConfirmImageChoice = (hgImages) => {
    const { hgDraft, hgImageChoice } = this.state;
    if (!hgImageChoice || this.hgFlight || this.state.hgPending)
      return "当前无法修改图片。";
    const {
      hgMediaSection: { field, limit },
      hgApply,
    } = hgImageChoice;
    const hgAssets = hgPublishMedia(hgDraft);
    const hgKeys = new Set(hgAssets.map(({ key }) => key));
    const hgAdded = hgImages.filter(({ key }) => !hgKeys.has(key));
    if (hgDraft[field].length + hgAdded.length > limit)
      return `此用途最多保留 ${limit} 张素材，请改用已有图片。`;
    if (hgAssets.length + hgAdded.length > 100)
      return "同一个商品最多保留 100 张素材，请改用已有图片。";
    let hgNext;
    try {
      hgNext = hgApply
        ? hgApply(
            hgDraft,
            hgImages.map(({ key }) => key)
          )
        : hgDraft;
    } catch (hgError) {
      return hgError.message || "无法保存本次选图。";
    }
    this.setState(
      {
        hgDraft: {
          ...hgNext,
          [field]: [...hgDraft[field], ...hgApplyImagePreviews([], hgAdded)],
        },
      },
      this.hgCloseImageChoice
    );
    return "";
  };

  /** 已发布款使用既有实时改价接口，工作稿中其他 SKU 和库存保持原值。 */
  hgOpenOffer = (hgEvent, hgSkuId) => {
    if (this.hgFlight || this.state.hgPending || !hgSkuId) return;
    this.hgOfferTrigger = hgEvent.currentTarget;
    this.setState({ hgOfferSkuId: hgSkuId });
  };

  hgCloseOffer = () => {
    const hgTrigger = this.hgOfferTrigger;
    this.hgOfferTrigger = null;
    this.setState({ hgOfferSkuId: "" }, () => hgTrigger?.focus());
  };

  hgOfferSaved = (hgItems, hgPreviousVersion) =>
    this.setState(({ hgDraft, hgVersion }) => {
      const [hgPatch] = hgItems; // 单款弹窗只写目标行的单买价和拼单价。
      const hgEntry = Object.entries(hgDraft.edits).find(
        ([, { id }]) => id === hgPatch.skuId
      );
      if (!hgEntry) return null;
      const [hgKey, hgEdit] = hgEntry;
      return {
        hgDraft: {
          ...hgDraft,
          edits: {
            ...hgDraft.edits,
            [hgKey]: {
              ...hgEdit,
              price: (hgPatch.priceCent / 100).toFixed(2),
              groupPrice:
                hgPatch.groupPriceCent == null
                  ? ""
                  : (hgPatch.groupPriceCent / 100).toFixed(2),
            },
          },
        },
        // 只推进本页明确知道的一次版本变化；并发修改继续由原乐观锁检测。
        hgVersion:
          hgVersion === hgPreviousVersion ? hgPreviousVersion + 1 : hgVersion,
      };
    });

  hgValidateStep = (hgStep) => {
    const { hgTemplate, hgDraft, hgWorkspaceTemplate } = this.state; // 当前步骤的受控表单和待确认模板。
    if (hgStep === 0) {
      if (!hgTemplate || !hgDraft.category)
        throw hgFieldIssue("categoryId", "请先选择可经营类目并载入模板");
      if (hgWorkspaceTemplate)
        throw hgFieldIssue(
          "templateVersion",
          "类目规则已变化，请先核对并应用最新模板。"
        );
    } else if (hgStep === 1) {
      const hgTitleLength = [...hgDraft.title.trim()].length;
      if (hgTitleLength < 2 || hgTitleLength > 60)
        throw hgFieldIssue("title", "商品名称需为 2–60 字符");
      const hgSellingPoints = hgPublishLines(hgDraft.sellingPointsText);
      const hgKeywords = hgPublishLines(hgDraft.keywordsText);
      if (
        hgSellingPoints.length > 5 ||
        hgSellingPoints.some((hgLine) => [...hgLine].length > 40)
      )
        throw hgFieldIssue(
          "presentation.sellingPoints",
          "卖点最多 5 条，每条不超过 40 字符"
        );
      if (
        hgKeywords.length > 10 ||
        hgKeywords.some((hgLine) => [...hgLine].length > 32)
      )
        throw hgFieldIssue(
          "presentation.keywords",
          "搜索关键词最多 10 条，每条不超过 32 字符"
        );
    } else if (hgStep === 2) {
      if (!hgDraft.media.length)
        throw hgFieldIssue("imageURLs", "请至少添加一张轮播主图");
      if (hgPublishMedia(hgDraft).length > 100)
        throw new Error("同一个商品最多准备 100 张素材");
    } else if (hgStep === 3) {
      this.hgCheckCustomValues(false);
      const hgMissing = this.hgActiveFields().find(
        (hgAttr) =>
          hgAttr.kind !== "sale" &&
          hgAttr.required &&
          (hgAttr.inputType === "media"
            ? !hgDraft.media.some(
                ({ key }) => key === hgDraft.selections[hgAttr.attributeId]?.[0]
              )
            : !hgDraft.selections[hgAttr.attributeId]?.some((hgValue) =>
                hgValue.trim()
              ))
      );
      if (hgMissing)
        throw hgFieldIssue(
          `attributes.${hgMissing.attributeId}`,
          `请填写${hgMissing.name}`
        );
      const hgUnsupported = this.hgActiveFields().find(
        (hgAttr) =>
          hgAttr.required && !hgPublishAttributeControls.has(hgAttr.inputType)
      );
      if (hgUnsupported)
        throw new Error(
          `暂不支持必填控件「${hgUnsupported.name}」，请联系平台管理员`
        );
    } else if (hgStep === 4) {
      if (hgDraft.customSpecs.dimensions.some((hgItem) => !hgItem.name.trim()))
        throw new Error("商品专属规格名称不能为空");
      this.hgCheckCustomValues(true);
      const hgMatrix = this.hgMatrix(); // 数量超限或未选择必填规格时不能保存。
      if (hgMatrix.problem) throw new Error(hgMatrix.problem);
      if (!hgMatrix.rows.some((hgRow) => !this.hgSkuFields(hgRow).excluded))
        throw new Error("至少保留一款销售规格");
      if (
        hgTemplate.requireCompleteMatrix &&
        hgMatrix.rows.some((hgRow) => this.hgSkuFields(hgRow).excluded)
      ) {
        throw new Error(
          "本类目要求保留所选规格值的全部组合，请恢复已排除的组合。"
        );
      }
      const hgCodes = new Set(); // 自定义编码不能在多个组合间复用。
      for (const [hgIndex, hgRow] of hgMatrix.rows.entries()) {
        const hgData = this.hgSkuFields(hgRow);
        if (hgData.excluded) continue;
        try {
          const hgCode = hgData.code?.trim();
          hgSkuFormAmounts(hgData);
          if (hgCode && !/^[A-Za-z0-9_-]{1,64}$/.test(hgCode))
            throw new Error(
              "商家编码最多 64 位，只允许字母、数字、短横线和下划线"
            );
          if (hgDraft.type === hgMembershipType && !hgData.plan)
            throw new Error("请选择已启用的会员权益方案");
          if (hgCode && hgCodes.has(hgCode))
            throw new Error("商家规格编码重复");
          if (hgCode) hgCodes.add(hgCode);
        } catch (hgException) {
          const hgError = hgFieldIssue(
            `skus[${hgIndex}]`,
            `${hgRow.label}：${hgException.message}`
          );
          hgError.hgMatrixPage = Math.floor(hgIndex / 25);
          throw hgError;
        }
      }
    } else if (hgStep === 5) {
      const hgBlocks = hgDraft.document.blocks;
      const hgVideo = hgDraft.videoSubmissionId.trim();
      if (
        (hgVideo && !/^[A-Za-z0-9_-]{1,64}$/.test(hgVideo)) ||
        (!hgVideo && hgBlocks.some(({ type }) => type === "video"))
      ) {
        throw hgFieldIssue(
          hgVideoField,
          "商品视频请填本站公开稿件编号，不使用外部视频地址"
        );
      }
      if (!hgBlocks.length && !hgDraft.description.trim())
        throw hgFieldIssue("description", "请添加装修区块或填写纯文本商品介绍");
      const hgImageKeys = new Set(
        hgPublishMedia(hgDraft).map(({ key }) => key)
      );
      let hgImageCount = 0;
      for (const [hgIndex, { type, props }] of hgBlocks.entries()) {
        const hgImages =
          type === "image_grid"
            ? props.imageURLs || []
            : ["image", "image_text"].includes(type)
            ? [props.imageURL]
            : [];
        hgImageCount += hgImages.length;
        if (typeof props.alt === "string" &&
            ([...props.alt.trim()].length > hgDetailImageAltLimit || /[<>]/u.test(props.alt) || props.alt.includes("\0"))) {
          throw new Error(`第 ${hgIndex + 1} 个装修区块的图片说明须为 ${hgDetailImageAltLimit} 字以内的纯文本`);
        }
        if (
          (type === "image_grid" && hgImages.length < 2) ||
          hgImages.some((hgKey) => !hgImageKeys.has(hgKey))
        ) {
          throw new Error(`第 ${hgIndex + 1} 个装修区块需要选择有效的商品素材`);
        }
        if (
          ["heading", "paragraph", "image_text"].includes(type) &&
          !props.text?.trim()
        ) {
          throw new Error(`第 ${hgIndex + 1} 个装修区块的文字不能为空`);
        }
        if (
          type === "feature_list" &&
          (!props.items?.length ||
            props.items.some((hgItem) => [...hgItem].length > 80))
        ) {
          throw new Error(
            `第 ${hgIndex + 1} 个卖点列表需填写 1–10 项，每项最多 80 字符`
          );
        }
      }
      if (hgImageCount > 50) throw new Error("详情装修最多展示 50 张图片");
    } else if (hgStep === 6 && hgDraft.type === hgPhysicalType) {
      if (!hgDraft.dispatchRegion.trim())
        throw hgFieldIssue(
          "presentation.delivery.dispatchRegion",
          "请填写实物商品发货地区"
        );
      if (!/^(?:[1-9]|[12]\d|30)$/.test(hgDraft.dispatchDays))
        throw hgFieldIssue(
          "presentation.delivery.dispatchDays",
          "发货时效须为 1–30 天"
        );
      if (
        hgDraft.weightGram &&
        (!/^\d+$/.test(hgDraft.weightGram) ||
          Number(hgDraft.weightGram) > 1000000)
      ) {
        throw hgFieldIssue(
          "presentation.delivery.weightGram",
          "商品重量请填写 0–1000000 克的整数"
        );
      }
    }
  };

  hgGoTo = (hgStep) => {
    if (
      this.state.hgImageProcessing ||
      this.state.hgPending ||
      this.state.hgOfferSkuId
    )
      return;
    if (hgStep > 0 && !this.state.hgTemplate) {
      this.setState({ hgError: "请先选择经营类目并载入模板。" });
      return;
    }
    this.setState({ hgStep, hgError: "", hgMessage: "" }, () =>
      this.hgStageTitle.current?.focus()
    );
  };

  /** 跳转分区后优先定位输入框；SKU 没有独立控件时定位对应表格行。 */
  hgOpenIssue = ({ step, path, matrixPage }) => {
    this.setState(
      { hgStep: step, hgMatrixPage: matrixPage ?? this.state.hgMatrixPage },
      () => {
        const hgTitle = this.hgStageTitle.current;
        const hgFields = [
          ...(hgTitle?.parentElement?.querySelectorAll(
            "[data-hg-publish-field]"
          ) || []),
        ];
        const hgRowPath = path?.match(/^skus\[\d+]/)?.[0];
        const hgField =
          hgFields.find(
            (hgElement) => hgElement.dataset.hgPublishField === path
          ) ||
          hgFields.find(
            (hgElement) => hgElement.dataset.hgPublishField === hgRowPath
          );
        const hgTarget = hgField?.matches(
          "input, textarea, select, button, summary, [tabindex]"
        )
          ? hgField
          : hgField?.querySelector(
              "input:enabled, textarea:enabled, select:enabled, button:enabled"
            );
        hgTarget?.focus();
        if (!hgTarget || document.activeElement !== hgTarget) hgTitle?.focus();
      }
    );
  };

  hgCurrentCheck = () => {
    const { hgChecked, hgDraft, hgBatch, hgTemplate, hgIssues } = this.state; // 只有对应本轮受控输入才显示完成度和定位链接。
    return hgChecked?.draft === hgDraft &&
      hgChecked.batch === hgBatch &&
      hgChecked.template === hgTemplate
      ? hgIssues
      : null;
  };

  /** 收集全部区块错误；SKU 逐行定位到分页，不在每次输入时进行整页校验。 */
  hgCheckPublication = (hgOpenFirst = true) => {
    const hgIssues = [];
    for (let hgStep = 0; hgStep < hgPublishSections.length - 1; hgStep += 1) {
      try {
        this.hgValidateStep(hgStep);
      } catch (hgError) {
        hgIssues.push({
          step: hgStep,
          path: hgError.hgPath,
          message: hgError.message,
          matrixPage: hgError.hgMatrixPage,
        });
      }
    }
    const { hgDraft, hgBatch, hgTemplate } = this.state;
    this.setState({
      hgIssues,
      hgChecked: { draft: hgDraft, batch: hgBatch, template: hgTemplate },
    });
    if (hgIssues.length && hgOpenFirst) this.hgOpenIssue(hgIssues[0]);
    return !hgIssues.length;
  };

  /** 预检采用与提交相同的稳定字段路径，未上传图片保持本地且不会通过检查按钮写入。 */
  hgCheckServer = () =>
    this.hgWrite(async () => {
      if (!this.hgCheckPublication(false)) return;
      const { hgDraft, hgBatch, hgTemplate } = this.state; // 预检回执只对应送检的快照。
      const hgMedia = hgPublishMedia(hgDraft);
      if (hgMedia.some(({ url }) => !url)) {
        this.setState({
          hgMessage:
            "本地填写已通过。要核对资源归属，请先保存工作稿上传所选图片。",
        });
        return;
      }
      const hgReadID = this.hgReadID;
      const hgResult = await HGCommerceVM.validatePublish(
        this.props.hgProductId,
        this.hgPayload(hgMedia)
      );
      if (
        !this.hgMounted ||
        hgReadID !== this.hgReadID ||
        hgDraft !== this.state.hgDraft ||
        hgBatch !== this.state.hgBatch ||
        hgTemplate !== this.state.hgTemplate
      )
        return;
      if (hgResult.valid) {
        this.setState({
          hgMessage: "服务端已核对模板、店铺、SKU 及素材，提交时仍会重新验证。",
        });
        return;
      }
      const hgMatrices = this.hgMatrix().rows;
      const hgSubmittedIndices = hgMatrices.flatMap((hgRow, hgIndex) =>
        this.hgSkuFields(hgRow).excluded ? [] : [hgIndex]
      );
      const hgIssues = hgResult.issues.map(({ section, path, message }) => {
        const hgPosition = /^skus\[(\d+)](.*)$/.exec(path); // 后端下标排除了未送审行，须还原到表格下标及分页。
        const hgSkuIndex = hgPosition
          ? hgSubmittedIndices[Number(hgPosition[1])]
          : null;
        return {
          step: path === hgVideoField ? 5 : hgIssueSteps[section] ?? 7,
          path:
            hgSkuIndex == null ? path : `skus[${hgSkuIndex}]${hgPosition[2]}`,
          message,
          matrixPage:
            hgSkuIndex != null ? Math.floor(hgSkuIndex / 25) : undefined,
        };
      });
      this.setState({ hgIssues, hgMessage: "" });
    });

  /** 既有实例可编辑，送审前定位当前步骤中缺失或重复的名称及映射。 */
  hgCheckCustomValues(hgSale) {
    for (const hgField of this.hgActiveFields()) {
      if ((hgField.kind === "sale") !== hgSale) continue;
      const hgValues = hgField.hgPrivateValues || []; // 已添加的实例，包括尚未选入 SKU 的候选项。
      const hgLimit = hgField.valuePolicy?.maxPublishValues || 20;
      if (hgValues.length > hgLimit)
        throw hgFieldIssue(`attributes.${hgField.attributeId}`, `「${hgField.name}」最多保留 ${hgLimit} 个自定义值`);
      for (const hgValue of hgValues) {
        const hgProblem = hgSpecValueProblem(hgField, hgValue);
        if (hgProblem) throw hgFieldIssue(`attributes.${hgField.attributeId}`, `「${hgField.name}」：${hgProblem}`);
      }
    }
  }

  /** 只使用后端持久化后的媒体 URL，绝不把 blob 地址当成资产。 */
  hgPayload = (hgMedia) => {
    const { hgDraft, hgTemplate, hgVersion } = this.state; // 版本固定，不从浏览器路由读取商品归属。
    const hgURLs = new Map(hgMedia.map((hgItem) => [hgItem.key, hgItem.url]));
    const hgVisible = this.hgActiveFields(); // 不提交被条件隐藏的值；重新显示时仍能恢复输入。
    const hgRows = this.hgMatrix().rows.filter(
      (hgRow) => !this.hgSkuFields(hgRow).excluded
    );
    const hgImageEnabled = new Set(
      hgVisible
        .filter(({ imageEnabled }) => imageEnabled)
        .map(({ attributeId }) => attributeId)
    );
    const hgSalePairs = new Set(
      hgRows.flatMap(({ pairs }) =>
        pairs
          .filter(({ attributeId }) => hgImageEnabled.has(attributeId))
          .map((hgPair) => hgSkuKey([hgPair]))
      )
    );
    const hgDimensions = hgDraft.customSpecs.dimensions.map((hgItem) => ({
      ...hgItem,
      name: hgItem.name.trim(),
    }));
    const hgVisibleIDs = new Set(hgVisible.map(({ attributeId }) => attributeId));
    const hgPolicyIDs = new Set(this.hgDefinitions().filter(({ valuePolicy }) => valuePolicy).map(({ attributeId }) => attributeId));
    const hgValues = hgDraft.customSpecs.values.filter(({ attributeId }) =>
      hgVisibleIDs.has(attributeId) || !hgPolicyIDs.has(attributeId)).map((hgItem) => ({
      ...hgItem,
      label: hgItem.label.trim(),
    }));
    return {
      categoryId: hgDraft.category,
      productType: hgDraft.type,
      templateVersion: hgTemplate.templateVersion,
      ...(hgTemplate.templateFingerprint
        ? { templateFingerprint: hgTemplate.templateFingerprint }
        : {}),
      title: hgDraft.title.trim(),
      subtitle: hgDraft.subtitle.trim(),
      description: hgDraft.description.trim(),
      imageURLs: hgDraft.media.map(({ key }) => hgURLs.get(key)),
      presentation: hgPublishPresentation(
        hgDraft,
        hgURLs,
        hgRows.find(({ key }) => key === hgDraft.defaultSkuKey)?.pairs,
        hgSalePairs
      ),
      attributes: hgVisible
        .filter((hgItem) => hgItem.kind !== "sale")
        .map((hgItem) => ({
          attributeId: hgItem.attributeId,
          values: (hgDraft.selections[hgItem.attributeId] || [])
            .map((hgValue) =>
              hgItem.inputType === "media"
                ? hgURLs.get(hgValue)
                : hgValue.trim()
            )
            .filter(Boolean),
        }))
        .filter((hgItem) => hgItem.values.length),
      ...(hgDimensions.length || hgValues.length
        ? { customSpecs: { dimensions: hgDimensions, values: hgValues } }
        : {}),
      skus: hgRows.map((hgRow) => {
        const hgData = this.hgSkuFields(hgRow); // 该组合的有界价格、库存和可选图片。
        const [hgPlan, hgPlanVersion] = hgData.plan.split(":"); // SKU 固定方案版本，实物商品不发送权益字段。
        return {
          skuCode: hgData.code?.trim() || "", // 自动值提交留空，由 Go 复用历史编码或分配同一默认值。
          specPairs: hgRow.pairs,
          ...hgSkuFormAmounts(hgData),
          ...(hgURLs.get(hgData.imageKey)
            ? { imageURL: hgURLs.get(hgData.imageKey) }
            : {}),
          ...(hgPlan
            ? {
                membershipPlanId: hgPlan,
                membershipPlanVersion: Number(hgPlanVersion),
              }
            : {}),
        };
      }),
      ...(hgVersion ? { expectedVersion: hgVersion } : {}),
    };
  };

  hgWrite = async (hgAction) => {
    if (this.hgFlight || this.state.hgOfferSkuId) return;
    const hgReadID = this.hgReadID;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgMessage: "" });
    try {
      await hgAction();
    } catch (hgException) {
      if (this.hgMounted && hgReadID === this.hgReadID)
        this.setState({ hgError: hgException?.message || "操作失败，请重试" });
    } finally {
      this.hgFlight = false;
      if (this.hgMounted) {
        if (hgReadID === this.hgReadID) this.setState({ hgBusy: false });
        // 预检或上传期间被延后的编辑仍应在写操作结束后保存。
        if (
          this.hgWorkspaceDirtySince &&
          !this.hgWorkspaceTimer &&
          !this.hgWorkspacePromise &&
          !this.state.hgPending &&
          !this.state.hgSaved
        )
          this.hgQueueWorkspace();
      }
    }
  };

  /** 保序上传未完成项；保留成功 URL，取消不声称撤销已发到服务端的文件。 */
  hgUploadDraftImages = async () => {
    const hgDraft = this.state.hgDraft;
    const hgReadID = this.hgReadID;
    const hgMedia = hgPublishMedia(hgDraft);
    const hgDone = hgMedia.filter((hgImage) => hgImage.url).length;
    if (hgDone === hgMedia.length) return hgMedia;
    const hgRequest = new AbortController();
    this.hgImageRequest = hgRequest;
    this.setState({ hgImageProgress: { done: hgDone, total: hgMedia.length } });
    try {
      const hgUploaded = [];
      let hgCompleted = hgDone;
      for (const { field, purpose } of hgMediaSections) {
        const hgItems = await hgUploadSelectedImages(
          hgDraft[field],
          (hgFile, hgSignal) =>
            HGCommerceVM.uploadImage(hgFile, hgSignal, purpose),
          hgRequest.signal,
          (hgPartial) => {
            if (!this.hgMounted || hgReadID !== this.hgReadID) return;
            this.hgDraftField(field, hgPartial);
            this.setState({
              hgImageProgress: { done: ++hgCompleted, total: hgMedia.length },
            });
          }
        );
        hgUploaded.push(...hgItems);
      }
      return hgUploaded;
    } catch (hgError) {
      if (hgRequest.signal.aborted) {
        if (this.hgMounted && hgReadID === this.hgReadID)
          void this.hgLoadUnused();
        throw new Error(
          "已取消上传；已确认的图片会保留，可检查未绑定图片后重试。"
        );
      }
      throw hgError;
    } finally {
      if (this.hgImageRequest === hgRequest) this.hgImageRequest = null;
      if (this.hgMounted && hgReadID === this.hgReadID)
        this.setState({ hgImageProgress: null });
    }
  };

  hgSaveWorkspace = () =>
    this.hgWrite(async () => {
      if (this.state.hgImageProcessing || this.state.hgWorkspaceBlocked) return;
      const hgReadID = this.hgReadID;
      const hgUploaded = await this.hgUploadDraftImages();
      if (this.hgMounted && hgReadID === this.hgReadID)
        await this.hgPersistWorkspace(true, hgUploaded);
    });

  /** 上传可续传、创建使用同一幂等键；已落库但提审失败时只重试提审。 */
  hgSave = (hgSubmit) =>
    this.hgWrite(async () => {
      if (this.state.hgImageProcessing || this.state.hgWorkspaceBlocked) return;
      const hgReadID = this.hgReadID;
      clearTimeout(this.hgWorkspaceTimer);
      this.hgWorkspaceTimer = null;
      if (this.hgWorkspacePromise) {
        try {
          await this.hgWorkspacePromise;
        } catch (hgError) {
          if (hgError.status === 409) throw hgError;
        }
      }
      if (!this.hgMounted || hgReadID !== this.hgReadID) return;
      let hgSaved = this.state.hgSaved; // 已落库的当前商品，写入响应丢失时仍可安全恢复。
      if (!hgSaved) {
        let hgPending = this.state.hgPending; // 结果未知的创建须逐字重放。
        if (!hgPending) {
          if (!this.hgCheckPublication()) return;
          const hgMedia = await this.hgUploadDraftImages();
          if (!this.hgMounted || hgReadID !== this.hgReadID) return;
          hgPending = {
            body: this.hgPayload(hgMedia),
            key: this.state.hgVersion ? "" : hgSecureRequestId(),
            submit: hgSubmit,
          };
          if (hgPending.key) this.setState({ hgPending });
        }
        try {
          hgSaved = this.state.hgVersion
            ? await HGCommerceVM.edit(this.props.hgProductId, hgPending.body)
            : await HGCommerceVM.create(hgPending.body, hgPending.key);
          if (!hgSaved?.productId)
            throw new Error("创建结果未知，请按同一请求重试");
        } catch (hgException) {
          if (
            this.hgMounted &&
            hgReadID === this.hgReadID &&
            [400, 403, 409, 413, 422].includes(hgException.status)
          )
            this.setState({ hgPending: null });
          if (
            this.hgMounted &&
            hgReadID === this.hgReadID &&
            hgException.errorKey === "MALL_CATEGORY_TEMPLATE_CHANGED"
          ) {
            // 服务端明确拒绝了旧规则；回到属性步骤，不重置标题、图片和仍兼容的值，也不自动再保存。
            this.setState({ hgStep: 0 }, () =>
              this.hgStageTitle.current?.focus()
            );
            await this.hgCheckTemplateUpgrade(
              hgPending.body.categoryId,
              hgPending.body.productType,
              this.state.hgTemplate,
              this.hgReadID,
              true
            );
          }
          throw hgException;
        }
        if (!this.hgMounted || hgReadID !== this.hgReadID) return;
        this.hgWorkspaceDirtySince = 0;
        this.setState({ hgSaved, hgPending: null, hgMessage: "草稿已保存。" });
        if (this.hgWorkspaceRevision) {
          try {
            await HGCommerceVM.savePublishWorkspace(this.props.hgProductId, {
              expectedRevision: this.hgWorkspaceRevision,
              baseVersion: this.state.hgVersion,
              clear: true,
            });
          } catch {
            /* 不删另一页面的工作稿；商品快照已经独立保存。 */
          }
        }
        hgSubmit ||= hgPending.submit;
      }
      if (
        this.hgMounted &&
        hgReadID === this.hgReadID &&
        hgSubmit &&
        hgSaved.auditStatus === "DRAFT"
      ) {
        await HGCommerceVM.submit(hgSaved.productId, hgSaved.version);
        if (this.hgMounted && hgReadID === this.hgReadID)
          this.setState({
            hgSaved: { ...hgSaved, auditStatus: "PENDING" },
            hgMessage: "已提交审核。审核通过后，可在商品管理中上架。",
          });
      }
    });

  /** 商家独有的私有维度维护通过插槽提供；普通字段与模板试填共用渲染。 */
  renderPrivateSpecControls(hgDefinition) {
    const hgID = hgDefinition.attributeId; // 别名值 ID 只在其属性内唯一。
    const hgAlias = hgDefinition.valuePolicy?.mode === "standard_alias";
    const hgMapping = hgMappingChoices(hgDefinition);
    const hgRequired = hgNeedsStandardValue(hgDefinition);
    const hgDisabled = this.state.hgBusy || !!this.state.hgPending; // 提交期间关闭归类列表。
    return (
      <>
        {hgDefinition.hgPrivate && (
          <div className={styles.row}>
            <label className={styles.field}>
              专属规格名称
              <input
                maxLength={32}
                value={hgDefinition.name}
                onChange={(e) =>
                  this.hgEditPrivate(hgID, { name: e.target.value })
                }
              />
            </label>
            <button
              type="button"
              className={styles.danger}
              onClick={() => this.hgRemovePrivate(hgID)}
            >
              移除此规格
            </button>
          </div>
        )}
        {!!hgDefinition.hgPrivateValues?.length && hgDefinition.kind === "sale" && (
          <small className={styles.muted}>改名、改归类会保留原 SKU。实际更换商品变体时，请移除旧值后添加新值。</small>
        )}
        {hgDefinition.hgPrivateValues?.map((hgOption) => (
          <div className={styles.row} key={hgOption.id}>
            <label className={styles.field}>
              {hgAlias ? "标准值展示别名" : "自定义值名称"}
              <input
                maxLength={hgCustomLabelLimit(hgDefinition) * 2}
                value={hgOption.label}
                onChange={(e) =>
                  this.hgEditPrivate(hgID, { label: e.target.value }, hgOption.id)
                }
              />
            </label>
            {hgAlias ? <small className={styles.muted}>
              标准值：{hgMapping.find(({ value }) => value === hgOption.id)?.label || hgOption.id}
            </small> : !!hgMapping.length && (
              <div className={styles.field}>
                <label htmlFor={`hg-spec-existing-${hgID}-${hgOption.id}`}>归入标准值{hgRequired ? " *" : ""}</label>
                <HGDropdownSelector
                  id={`hg-spec-existing-${hgID}-${hgOption.id}`}
                  value={hgOption.canonicalOptionId || ""}
                  placeholder={hgRequired ? "请选择标准值" : "不映射标准值"}
                  options={hgRequired ? hgMapping : [{ value: "", label: "不映射标准值" }, ...hgMapping]}
                  disabled={hgDisabled}
                  onChange={(canonicalOptionId) => this.hgEditPrivate(hgID, { canonicalOptionId }, hgOption.id)}
                />
              </div>
            )}
            <button
              type="button"
              className={styles.danger}
              onClick={() => this.hgRemovePrivate(hgID, hgOption.id, hgAlias)}
            >
              {hgAlias ? "恢复标准名称" : "移除此值"}
            </button>
          </div>
        ))}
      </>
    );
  }

  renderAttribute(hgDefinition) {
    const { hgDraft, hgCustom, hgCustomMapping, hgMeasureUnits, hgBusy, hgPending } = this.state;
    const hgID = hgDefinition.attributeId;
    return (
      <HGCommerceAttributeField
        key={hgID}
        hgDefinition={hgDefinition}
        hgValues={hgDraft.selections[hgID]}
        hgRenderMedia={(hgValue) =>
          this.renderImageChoiceButton({
            hgLabel: `选择${hgDefinition.name}图片`,
            hgMediaSection: hgDetailImages,
            hgImageKeys: hgValue ? [hgValue] : [],
            hgApply: (hgCurrent, hgKeys) => ({
              ...hgCurrent,
              selections: { ...hgCurrent.selections, [hgID]: hgKeys },
            }),
          })
        }
        hgCustom={hgCustom[hgID]}
        hgCustomMapping={hgCustomMapping[hgID]}
        hgOnCustomMapping={(hgValue) => this.setState((hgState) => ({
          hgCustomMapping: { ...hgState.hgCustomMapping, [hgID]: hgValue },
        }))}
        hgDisabled={hgBusy || !!hgPending}
        hgPreferredUnit={hgMeasureUnits[hgID]}
        hgOnChange={(hgValues) => this.hgSelectAttribute(hgID, hgValues)}
        hgOnToggle={(hgValue) => this.hgToggleValue(hgDefinition, hgValue)}
        hgOnCustomInput={(hgValue) =>
          this.setState(({ hgCustom }) => ({
            hgCustom: { ...hgCustom, [hgID]: hgValue },
          }))
        }
        hgOnAddCustom={() => this.hgAddCustom(hgDefinition)}
        hgOnPreferredUnit={(hgUnit) =>
          this.setState(({ hgMeasureUnits }) => ({
            hgMeasureUnits: { ...hgMeasureUnits, [hgID]: hgUnit },
          }))
        }
        hgPrivateControls={this.renderPrivateSpecControls(hgDefinition)}
      />
    );
  }

  renderCategory() {
    const {
      hgCategories,
      hgCategoryNext,
      hgCategoryLoading,
      hgDraft,
      hgTemplate,
      hgTemplateLoading,
      hgLatestTemplate,
      hgVersion,
    } = this.state;
    const hgAvailable = hgCategories.filter((hgItem) =>
      hgItem.productTypes?.includes(hgDraft.type)
    ); // 每个选项均来自发布类目 API。
    const hgUnknown =
      hgDraft.category &&
      !hgAvailable.some((hgItem) => hgItem.categoryId === hgDraft.category); // 编辑原类目不在当前有界页时仍保留其真实 ID。
    return (
      <>
        <div className={styles.grid}>
          <label className={styles.field}>
            商品类型
            <select
              value={hgDraft.type}
              disabled={!!hgVersion}
              onChange={(hgEvent) => {
                const hgType = hgEvent.target.value;
                this.hgPickCategory(
                  hgType,
                  this.hgPreferredCategory(hgCategories, hgType)
                );
              }}
            >
              <option value={hgPhysicalType}>实物商品</option>
              <option value={hgMembershipType}>会员卡</option>
            </select>
          </label>
          <label className={styles.field}>
            经营类目
            <select
              data-hg-publish-field="categoryId"
              value={hgDraft.category}
              onChange={(hgEvent) =>
                this.hgPickCategory(hgDraft.type, hgEvent.target.value)
              }
            >
              <option value="">请选择末级类目</option>
              {hgUnknown && (
                <option value={hgDraft.category}>
                  {hgDraft.category}（当前类目）
                </option>
              )}
              {hgAvailable.map((hgItem) => (
                <option key={hgItem.categoryId} value={hgItem.categoryId}>
                  {hgItem.path || hgItem.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {hgCategoryNext && (
          <button
            type="button"
            className={styles.secondary}
            disabled={hgCategoryLoading}
            onClick={this.hgMoreCategories}
          >
            加载更多类目
          </button>
        )}
        {!hgAvailable.length && !hgDraft.category && (
          <p className={styles.muted}>
            当前无可发布的末级类目，请换商品类型或联系运营配置。
          </p>
        )}
        {hgTemplateLoading && (
          <p role="status" className={styles.muted}>
            正在读取平台类目模板…
          </p>
        )}
        {hgTemplate && (
          <>
            <p className={styles.muted}>
              {hgTemplate.templateFingerprint
                ? "类目模板（含上级已发布规则）"
                : `类目模板 V${hgTemplate.templateVersion}`}{" "}
              · 默认属性可按实际商品改选，不会覆盖历史商品。
            </p>
            {hgLatestTemplate && (
              <div className={styles.row}>
                <p className={styles.muted}>
                  类目或上级的规则已更新，请核对并升级模板。
                </p>
                <button
                  type="button"
                  className={styles.secondary}
                  data-hg-publish-field="templateVersion"
                  onClick={this.hgApplyTemplateUpgrade}
                >
                  升级至最新模板
                </button>
              </div>
            )}
            <p className={styles.muted}>
              {hgTemplate.attributes.length} 项模板属性 · 最多{" "}
              {hgTemplate.maxSaleDimensions || 5} 个销售维度、
              {hgTemplate.maxSkuCount || 500} 个组合
            </p>
          </>
        )}
        {!hgTemplateLoading && !hgTemplate && hgDraft.category && (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => this.hgPickCategory(hgDraft.type, hgDraft.category)}
          >
            重试读取模板
          </button>
        )}
      </>
    );
  }

  renderAttributeGroups() {
    const hgVisible = this.hgActiveFields(); // 按模板角色分组，不按类目名称分支。
    return hgPublishAttributeKinds.map(([hgKind, hgName]) => {
      const hgFields = hgVisible.filter((hgItem) => hgItem.kind === hgKind);
      return (
        hgFields.length > 0 && (
          <section key={hgKind} className={`${styles.box} ${styles.stack}`}>
            <h3>{hgName}</h3>
            <div className={styles.grid}>
              {hgFields.map((hgItem) => this.renderAttribute(hgItem))}
            </div>
          </section>
        )
      );
    });
  }

  renderBasic() {
    const { hgDraft } = this.state; // 基础资料与媒体资源分别编辑。
    return (
      <>
        <label className={styles.field}>
          商品名称 *
          <input
            data-hg-publish-field="title"
            maxLength={60}
            placeholder="例如：轻薄纯棉圆领 T 恤"
            value={hgDraft.title}
            onChange={(hgEvent) =>
              this.hgDraftField("title", hgEvent.target.value)
            }
          />
        </label>
        <label className={styles.field}>
          副标题
          <input
            data-hg-publish-field="subtitle"
            maxLength={120}
            placeholder="用一句话说明核心卖点"
            value={hgDraft.subtitle}
            onChange={(hgEvent) =>
              this.hgDraftField("subtitle", hgEvent.target.value)
            }
          />
        </label>
        <label className={styles.field}>
          商品商家编码（可选）
          <input
            data-hg-publish-field="presentation.merchantCode"
            maxLength={64}
            value={hgDraft.merchantCode}
            onChange={(e) => this.hgDraftField("merchantCode", e.target.value)}
          />
          <small>
            用于标记整个商品；每款规格的 SKU 编码在「SKU、价格和库存」设置。
          </small>
        </label>
        <label className={styles.field}>
          商品卖点（每行一条）
          <textarea
            data-hg-publish-field="presentation.sellingPoints"
            rows={4}
            maxLength={205}
            value={hgDraft.sellingPointsText}
            onChange={(e) =>
              this.hgDraftField("sellingPointsText", e.target.value)
            }
          />
          <small>最多 5 条，每条 40 字符。</small>
        </label>
        <label className={styles.field}>
          搜索关键词（每行一个）
          <textarea
            data-hg-publish-field="presentation.keywords"
            rows={3}
            maxLength={330}
            value={hgDraft.keywordsText}
            onChange={(e) => this.hgDraftField("keywordsText", e.target.value)}
          />
          <small>最多 10 条，每条 32 字符；不会显示在商品详情。</small>
        </label>
      </>
    );
  }

  renderMedia() {
    const { hgDraft, hgImageProcessing } = this.state;
    return (
      <>
        <section
          className={`${styles.box} ${styles.stack}`}
          data-hg-publish-field="imageURLs"
        >
          <p className={styles.muted}>{hgMainImages.note}</p>
          <HGImagePicker
            purpose={hgMainImages.editor}
            title="编辑轮播主图"
            maxCount={hgMainImages.limit}
            localSourceConversion
            value={hgDraft.media}
            getPreviewURL={normalizeVideoCoverUrl}
            disabled={this.state.hgBusy || hgImageProcessing}
            onBusyChange={(hgBusy) =>
              this.setState({ hgImageProcessing: hgBusy })
            }
            onChange={this.hgChooseMainImages}
          />
          <div className={styles.row}>
            <button
              type="button"
              className={styles.secondary}
              disabled={
                hgImageProcessing || hgDraft.media.length >= hgMainImages.limit
              }
              onClick={(hgEvent) =>
                this.hgOpenImageChoice(hgEvent, {
                  hgLabel: "为轮播主图选用已上传图片",
                  hgMediaSection: hgMainImages,
                  hgImageKeys: [],
                  hgMax: hgMainImages.limit - hgDraft.media.length,
                })
              }
            >
              选用已上传图片
            </button>
          </div>
          {hgDraft.media.map(({ key, name }, hgIndex) => (
            <label key={key} className={styles.field}>
              {name || `主图 ${hgIndex + 1}`} · 图片说明
              <input
                maxLength={120}
                value={hgDraft.galleryAlt[key] || ""}
                placeholder="留空时使用商品名称"
                onChange={(e) =>
                  this.hgDraftField("galleryAlt", {
                    ...hgDraft.galleryAlt,
                    [key]: e.target.value,
                  })
                }
              />
            </label>
          ))}
        </section>
      </>
    );
  }

  /** 同一个使用点显示实际缩略图，并在点选时打开本地和复用入口。 */
  renderImageChoiceButton(hgChoice) {
    const {
      hgLabel,
      hgPath,
      hgImageKeys,
      hgEmptyLabel = "选择图片",
      hgShowTile = false,
    } = hgChoice;
    const hgAssets = hgPublishMedia(this.state.hgDraft); // 没有可预览的旧引用按未选处理。
    const hgSelected = hgImageKeys
      .map((hgKey) => hgAssets.find(({ key }) => key === hgKey))
      .filter(Boolean);
    if (hgShowTile) {
      return (
        <div className={styles.row}>
          {(hgSelected.length ? hgSelected : [null]).map((hgImage, hgIndex) => (
            <HGImageChoiceTile
              key={hgIndex === 0 ? "first" : hgImage.key}
              label={hgSelected.length > 1 ? `${hgLabel}（第 ${hgIndex + 1} 张）` : hgLabel}
              onClick={(hgEvent) => this.hgOpenImageChoice(hgEvent, hgChoice)}
            >
              {hgImage && <HGPublishImageThumbnail hgImage={hgImage} />}
            </HGImageChoiceTile>
          ))}
        </div>
      );
    }
    return (
      <div className={styles.stack}>
        {hgSelected.length > 0 && (
          <div className={styles.row}>
            {hgSelected.map((hgImage) => (
              <HGPublishImageThumbnail key={hgImage.key} hgImage={hgImage} />
            ))}
          </div>
        )}
        <button
          type="button"
          className={styles.secondary}
          aria-label={hgLabel}
          data-hg-publish-field={hgPath}
          onClick={(hgEvent) => this.hgOpenImageChoice(hgEvent, hgChoice)}
        >
          {hgSelected.length ? "更换图片" : hgEmptyLabel}
        </button>
      </div>
    );
  }

  renderImageChoice() {
    const { hgImageChoice, hgDraft, hgUnused, hgUnusedStatus } = this.state;
    if (!hgImageChoice) return null;
    const hgAssets = hgPublishMedia(hgDraft);
    const hgUsedURLs = new Set(hgAssets.map(({ url }) => url));
    const hgRemote = [...new Set(hgUnused)]
      .filter((hgURL) => !hgUsedURLs.has(hgURL))
      .map((url) => ({ key: url, url }));
    return (
      <HGPublishImageChoice
        hgLabel={hgImageChoice.hgLabel}
        hgEditor={
          hgImageChoice.hgApply
            ? hgImageChoice.hgMediaSection.editor
            : undefined
        }
        hgMax={hgImageChoice.hgMax || 1}
        hgMin={hgImageChoice.hgMin}
        hgItems={hgImageChoice.hgApply ? [...hgAssets, ...hgRemote] : hgRemote}
        hgSelected={hgImageChoice.hgImageKeys
          .map((hgKey) => hgAssets.find(({ key }) => key === hgKey))
          .filter(Boolean)}
        hgLibraryStatus={hgUnusedStatus}
        hgOnClose={this.hgCloseImageChoice}
        hgOnConfirm={this.hgConfirmImageChoice}
        hgOnRefresh={this.hgLoadUnused}
      />
    );
  }

  renderVideoBinding() {
    const { hgDraft } = this.state; // 装修区块和相册共用同一公开稿件。
    return (
      <details
        className={`${styles.box} ${styles.stack}`}
        open={
          hgDraft.videoSubmissionId ||
          hgDraft.document.blocks.some(({ type }) => type === "video")
            ? true
            : undefined
        }
      >
        <summary>关联商品视频（可选）</summary>
        <label className={styles.field}>
          本人已发布的短视频稿件编号
          <input
            data-hg-publish-field={hgVideoField}
            maxLength={64}
            value={hgDraft.videoSubmissionId}
            onChange={(e) =>
              this.hgDraftField("videoSubmissionId", e.target.value)
            }
          />
        </label>
        <HGPublishVideoChoice
          hgValue={hgDraft.videoSubmissionId}
          hgOnSelect={(hgSubmissionId) =>
            this.hgDraftField("videoSubmissionId", hgSubmissionId)
          }
        />
        <p className={styles.muted}>
          关联已审核公开的 MP4（5–60 秒，最多 100 MiB），买家点击后播放。
        </p>
        <Link className={styles.secondary} to="/personal/center">
          前往内容中心上传或查阅稿件
        </Link>
      </details>
    );
  }

  renderDescription() {
    const hgDraft = this.state.hgDraft; // 兼容已有纯文本商品，并允许切换到结构化装修。
    return (
      <>
        <HGPublishBlockEditor
          hgDocument={hgDraft.document}
          hgRenderImageChoice={(hgChoice) =>
            this.renderImageChoiceButton({
              ...hgChoice,
              hgMediaSection: hgDetailImages,
            })
          }
          hgOnChange={(hgDocument) => this.hgDraftField("document", hgDocument)}
        />
        {this.renderVideoBinding()}
        <label className={styles.field}>
          纯文本商品介绍
          <textarea
            data-hg-publish-field="description"
            rows={5}
            maxLength={4096}
            value={hgDraft.description}
            onChange={(e) => this.hgDraftField("description", e.target.value)}
          />
          <small>未添加装修区块时会展示这段介绍。</small>
        </label>
      </>
    );
  }

  renderDelivery() {
    const hgDraft = this.state.hgDraft; // 仅实物显示发货配置；会员卡从固定方案中读取权益。
    return (
      <>
        {hgDraft.type === hgPhysicalType ? (
          <div className={styles.grid}>
            {[
              ["dispatchRegion", "发货地区 *", 64],
              ["dispatchDays", "发货时效（天） *", 2],
              ["weightGram", "商品重量（克）", 7],
            ].map(([hgKey, hgLabel, hgLimit]) => (
              <label key={hgKey} className={styles.field}>
                {hgLabel}
                <input
                  data-hg-publish-field={`presentation.delivery.${hgKey}`}
                  value={hgDraft[hgKey]}
                  inputMode={hgKey === "dispatchRegion" ? "text" : "numeric"}
                  maxLength={hgLimit}
                  onChange={(e) => this.hgDraftField(hgKey, e.target.value)}
                />
              </label>
            ))}
          </div>
        ) : (
          <p>会员卡无需物流配送，开通方式和有效期取决于所选会员权益方案。</p>
        )}
        <label className={styles.field}>
          售后保障说明
          <textarea
            data-hg-publish-field="presentation.afterSales"
            rows={4}
            maxLength={512}
            value={hgDraft.afterSales}
            onChange={(e) => this.hgDraftField("afterSales", e.target.value)}
          />
          <small>
            填写服务范围、维修及退换货指引。平台保障与实际结算规则仍以订单为准。
          </small>
        </label>
      </>
    );
  }

  renderSkuRow(hgRow, hgMember, hgIndex) {
    const hgData = this.hgSkuFields(hgRow); // 合并批量默认值和逐款设置。
    const hgPath = `skus[${hgIndex}]`; // 使用矩阵全局下标，分页或排除其它 SKU 后仍可定位。
    const hgChange = (hgField) => (hgEvent) =>
      this.hgUpdateSKU(hgRow.key, hgField, hgEvent.target.value);
    return (
      <tr key={hgRow.key} tabIndex={-1} data-hg-publish-field={hgPath}>
        <th scope="row">
          {hgRow.label}
          {hgData.excluded && <small className={styles.muted}> · 已排除</small>}
          {!hgData.excluded && (
            <label className={styles.checkbox}>
              <input
                type="radio"
                name="hg-default-sku"
                checked={this.state.hgDraft.defaultSkuKey === hgRow.key}
                onChange={() => this.hgDraftField("defaultSkuKey", hgRow.key)}
              />{" "}
              默认款
            </label>
          )}
        </th>
        {!hgData.excluded ? (
          <>
            <td>
              <HGSKUCodeInput
                hgPairs={hgRow.codePairs}
                hgHash={hgHashSkuCode}
                hgCode={hgData.code}
                hgLocked={Boolean(hgData.id)}
                hgLabel={`${hgRow.label} SKU 商家编码`}
                hgPath={`${hgPath}.skuCode`}
                hgOnChange={(hgCode) =>
                  this.hgUpdateSKU(hgRow.key, "code", hgCode)
                }
              />
            </td>
            <td>
              {hgData.stockInitialized ? (
                <button
                  type="button"
                  className={styles.secondary}
                  aria-label={`修改 ${hgRow.label} 单买价`}
                  data-hg-publish-field={`${hgPath}.priceCent`}
                  onClick={(hgEvent) => this.hgOpenOffer(hgEvent, hgData.id)}
                >
                  ¥{hgData.price} · 修改
                </button>
              ) : (
                <input
                  data-hg-publish-field={`${hgPath}.priceCent`}
                  aria-label={`${hgRow.label} 单买价（元）`}
                  inputMode="decimal"
                  value={hgData.price}
                  onChange={hgChange("price")}
                />
              )}
            </td>
            {!hgMember && (
              <td>
                {hgData.stockInitialized ? (
                  <button
                    type="button"
                    className={styles.secondary}
                    aria-label={`修改 ${hgRow.label} 拼单价`}
                    data-hg-publish-field={`${hgPath}.groupPriceCent`}
                    onClick={(hgEvent) => this.hgOpenOffer(hgEvent, hgData.id)}
                  >
                    {hgData.groupPrice ? `¥${hgData.groupPrice}` : "未设置"} ·
                    修改
                  </button>
                ) : (
                  <input
                    data-hg-publish-field={`${hgPath}.groupPriceCent`}
                    aria-label={`${hgRow.label} 拼单价（元）`}
                    inputMode="decimal"
                    value={hgData.groupPrice}
                    onChange={hgChange("groupPrice")}
                  />
                )}
              </td>
            )}
            <td>
              {hgData.stockInitialized ? (
                <span className={styles.muted}>独立管理</span>
              ) : (
                <input
                  data-hg-publish-field={`${hgPath}.initialStock`}
                  aria-label={`${hgRow.label} 库存（件）`}
                  inputMode="numeric"
                  value={hgData.stock}
                  onChange={hgChange("stock")}
                />
              )}
            </td>
            <td>
              {this.renderImageChoiceButton({
                hgLabel: `选择 ${hgRow.label} 的 SKU 专图`,
                hgPath: `${hgPath}.imageURL`,
                hgMediaSection: hgSkuImages,
                hgImageKeys: hgData.imageKey ? [hgData.imageKey] : [],
                hgEmptyLabel: "选择专图",
                hgApply: (hgDraft, hgKeys) => ({
                  ...hgDraft,
                  edits: {
                    ...hgDraft.edits,
                    [hgRow.key]: {
                      ...hgDraft.edits[hgRow.key],
                      imageKey: hgKeys[0] || "",
                    },
                  },
                }),
              })}
            </td>
            {hgMember && (
              <td>
                <select
                  data-hg-publish-field={`${hgPath}.membershipPlanId`}
                  aria-label={`${hgRow.label} 权益方案`}
                  value={hgData.plan}
                  onChange={hgChange("plan")}
                >
                  <option value="">请选择方案</option>
                  {this.state.hgPlans.map((hgPlan) => (
                    <option
                      key={`${hgPlan.planId}:${hgPlan.version}`}
                      value={`${hgPlan.planId}:${hgPlan.version}`}
                    >
                      {hgPlan.name} · {hgPlan.durationDays} 天（V
                      {hgPlan.version}）
                    </option>
                  ))}
                </select>
              </td>
            )}
          </>
        ) : (
          <td colSpan={5} className={styles.muted}>
            此规格不随本版本发布，历史订单仍保留。
          </td>
        )}
        <td>
          <button
            type="button"
            className={hgData.excluded ? styles.secondary : styles.danger}
            disabled={
              !hgData.excluded && this.state.hgTemplate?.requireCompleteMatrix
            }
            onClick={() =>
              this.hgUpdateSKU(hgRow.key, "excluded", !hgData.excluded)
            }
          >
            {hgData.excluded ? "恢复" : "排除"}
          </button>
        </td>
      </tr>
    );
  }

  /** 每个开放规格值选择一张图；移除或覆盖不会改变 SKU 身份。 */
  renderSpecImages(hgDefinitions) {
    const { hgDraft } = this.state;
    const hgImageFields = hgDefinitions.filter(
      ({ imageEnabled }) => imageEnabled
    );
    if (!hgImageFields.length) return null;
    return (
      <details className={`${styles.box} ${styles.stack}`}>
        <summary data-hg-publish-field="presentation.specImages">
          规格值图片
        </summary>
        <p className={styles.muted}>
          展示顺序：SKU 专图 → 模板顺序第一张规格值图 → 商品主图。
        </p>
        {hgImageFields.flatMap(
          ({ attributeId, name, options, hgPrivateValues }) =>
            (hgDraft.selections[attributeId] || []).map((valueId) => {
              const hgLabel = hgAttributeLabel(
                { options, hgPrivateValues },
                valueId
              );
              const hgSame = (hgEntry) =>
                hgEntry.attributeId === attributeId &&
                hgEntry.valueId === valueId;
              return (
                <div
                  key={hgSkuKey([{ attributeId, valueId }])}
                  className={styles.field}
                >
                  {name}：{hgLabel}
                  {this.renderImageChoiceButton({
                    hgLabel: `选择 ${name}：${hgLabel} 的规格值图`,
                    hgMediaSection: hgSkuImages,
                    hgImageKeys: hgDraft.specImages
                      .filter(hgSame)
                      .map(({ imageURL }) => imageURL),
                    hgApply: (hgCurrent, hgKeys) => ({
                      ...hgCurrent,
                      specImages: [
                        ...hgCurrent.specImages.filter(
                          (hgEntry) => !hgSame(hgEntry)
                        ),
                        ...hgKeys.map((imageURL) => ({
                          attributeId,
                          valueId,
                          imageURL,
                        })),
                      ],
                    }),
                  })}
                </div>
              );
            })
        )}
      </details>
    );
  }

  renderSKU() {
    const { hgTemplate, hgMatrixPage, hgDraft, hgBatch, hgPlans, hgPlanError } =
      this.state;
    const hgMember = hgDraft.type === hgMembershipType; // 会员启用权益方案，禁用拼单价。
    const hgMatrix = this.hgMatrix(); // 只在模板或规格选择变化时生成组合。
    const hgSaleFields = this.hgActiveFields().filter(
      (hgItem) => hgItem.kind === "sale"
    );
    const hgDimensionLimit = hgTemplate?.maxSaleDimensions || 5;
    const hgPages = Math.ceil(hgMatrix.rows.length / 25); // 矩阵有界客户端分页。
    const hgPage = Math.min(hgMatrixPage, Math.max(0, hgPages - 1));
    return (
      <>
        <div className={styles.grid}>
          {hgSaleFields.map((hgItem) => this.renderAttribute(hgItem))}
        </div>
        {this.renderSpecImages(hgSaleFields)}
        {hgTemplate?.allowCustomDimension &&
          !hgTemplate.disableSaleDimensions && (
            <section className={`${styles.box} ${styles.stack}`}>
              <h3>商品专属规格</h3>
              <p className={styles.muted}>
                只在本商品使用，与平台销售规格合计最多 {hgDimensionLimit} 维。
              </p>
              <div className={styles.row}>
                <label className={styles.field}>
                  新增规格名称
                  <input
                    maxLength={32}
                    value={this.state.hgDimensionName}
                    onChange={(hgEvent) =>
                      this.setState({ hgDimensionName: hgEvent.target.value })
                    }
                  />
                </label>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={
                    !this.state.hgDimensionName.trim() ||
                    this.hgDefinitions().filter(({ kind }) => kind === "sale")
                      .length >= hgDimensionLimit
                  }
                  onClick={this.hgAddDimension}
                >
                  添加规格名称
                </button>
              </div>
            </section>
          )}
        {hgMember && (
          <p className={styles.muted}>
            {hgPlanError ||
              (hgPlans.length
                ? "每款会员 SKU 必须选择一个明确的权益版本。"
                : "请先在「会员权益方案」中创建方案，再刷新本页。")}
          </p>
        )}
        {hgMember && (
          <div className={styles.row}>
            <Link className={styles.secondary} to={this.props.hgManageURL}>
              管理权益方案
            </Link>
            <button
              type="button"
              className={styles.secondary}
              onClick={this.hgLoadPlans}
            >
              刷新方案
            </button>
          </div>
        )}
        {hgMatrix.problem ? (
          <p role="status" className={styles.muted}>
            {hgMatrix.problem}
          </p>
        ) : (
          <>
            <div className={`${styles.box} ${styles.stack}`}>
              <h3>
                批量编辑 ·{" "}
                {
                  hgMatrix.rows.filter(
                    (hgRow) => !this.hgSkuFields(hgRow).excluded
                  ).length
                }{" "}
                款
              </h3>
              <div className={styles.grid}>
                {[
                  ["price", "单买价（元）"],
                  ...(!hgMember ? [["groupPrice", "拼单价（元，可选）"]] : []),
                  ["stock", "初始库存（件）"],
                ].map(([hgName, hgLabel]) => (
                  <label className={styles.field} key={hgName}>
                    {hgLabel}
                    <input
                      inputMode={hgName === "stock" ? "numeric" : "decimal"}
                      value={hgBatch[hgName]}
                      onChange={(hgEvent) =>
                        this.setState({
                          hgBatch: {
                            ...hgBatch,
                            [hgName]: hgEvent.target.value,
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={this.hgApplyBatch}
                >
                  应用到当前 SKU
                </button>
                <span className={styles.muted}>
                  批量值用于新款；可逐款覆盖。已发布款点价格旁的「修改」单独调价。
                </span>
              </div>
            </div>
            <div
              className={styles.matrix}
              tabIndex={0}
              aria-label="可横向滚动的 SKU 编辑表"
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">规格组合</th>
                    <th scope="col">SKU 商家编码</th>
                    <th scope="col">单买价 ¥</th>
                    {!hgMember && <th scope="col">拼单价 ¥</th>}
                    <th scope="col">库存</th>
                    <th scope="col">图片</th>
                    {hgMember && <th scope="col">权益</th>}
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {hgMatrix.rows
                    .slice(hgPage * 25, (hgPage + 1) * 25)
                    .map((hgRow, hgIndex) =>
                      this.renderSkuRow(hgRow, hgMember, hgPage * 25 + hgIndex)
                    )}
                </tbody>
              </table>
            </div>
            {hgPages > 1 && (
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={!hgPage}
                  onClick={() => this.setState({ hgMatrixPage: hgPage - 1 })}
                >
                  上一页规格
                </button>
                <span>
                  {hgPage + 1} / {hgPages}
                </span>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={hgPage + 1 >= hgPages}
                  onClick={() => this.setState({ hgMatrixPage: hgPage + 1 })}
                >
                  下一页规格
                </button>
              </div>
            )}
          </>
        )}
      </>
    );
  }

  renderPreview(hgComplete = false) {
    if (hgComplete) return this.renderFullContent();
    const { hgDraft, hgCategories } = this.state; // 实时展开消费侧摘要。
    const hgCover = hgDraft.media[0]; // 空为尚未添加展示图。
    const hgCategory = hgCategories.find(
      (hgItem) => hgItem.categoryId === hgDraft.category
    );
    const hgRows = this.hgMatrix().rows.filter(
      (hgRow) => !this.hgSkuFields(hgRow).excluded
    );
    const hgAmounts = hgRows.flatMap((hgRow) => {
      try {
        return [hgSkuFormAmounts(this.hgSkuFields(hgRow))];
      } catch {
        return [];
      } // 未填写完整时预览可用输入，不把无效金额发布。
    });
    const hgLow = hgAmounts.length
      ? hgCentToYuan(Math.min(...hgAmounts.map((hgItem) => hgItem.priceCent)))
      : "待填写";
    const hgTotalStock = hgAmounts.reduce(
      (hgTotal, hgItem) => hgTotal + hgItem.initialStock,
      0
    );
    return (
      <aside
        className={`${styles.surface} ${styles.stack}`}
        aria-label="买家视角预览"
      >
        <span className={styles.eyebrow}>买家视角 · 实时预览</span>
        {hgCover ? (
          <img
            className={styles.previewCover}
            src={hgCover.preview || normalizeVideoCoverUrl(hgCover.url)}
            alt="商品主图预览"
          />
        ) : (
          <div
            className={`${styles.previewCover} ${styles.placeholder}`}
            role="img"
            aria-label="尚未添加主图"
          >
            <HGIconPage type="image-broken" />
          </div>
        )}
        <h2>{hgDraft.title.trim() || "你的商品名称"}</h2>
        <p className={styles.muted}>
          {hgCategory?.path || hgDraft.category || "尚未选择类目"}
        </p>
        <strong className={styles.price}>
          {hgLow}
          {hgAmounts.length > 1 ? " 起" : ""}
        </strong>
        <p className={styles.muted}>
          {hgRows.length} 款规格 · 初始库存合计 {hgTotalStock}{" "}
          件（不含现有库存）
        </p>
        {hgDraft.subtitle && <p>{hgDraft.subtitle}</p>}
        <button
          type="button"
          className={styles.secondary}
          onClick={this.hgOpenPreview}
        >
          查看完整详情预览
        </button>
      </aside>
    );
  }

  hgOpenPreview = () =>
    this.setState({ hgPreviewOpen: true }, () =>
      this.hgPreviewDialog.current?.showModal()
    );

  renderFullContent() {
    const { hgDraft, hgVersionMedia } = this.state; // 已发布素材优先用衍生图，本地编辑图仍使用 blob。
    const hgAssets = new Map(
      hgPublishMedia(hgDraft).map((hgImage) => [hgImage.key, hgImage])
    );
    const hgKeys = new Map([...hgAssets.keys()].map((hgKey) => [hgKey, hgKey]));
    const hgFields = this.hgActiveFields();
    const hgRows = this.hgMatrix().rows.filter(
      (hgRow) => !this.hgSkuFields(hgRow).excluded
    );
    const hgImageEnabled = new Set(
      hgFields
        .filter(({ imageEnabled }) => imageEnabled)
        .map(({ attributeId }) => attributeId)
    );
    const hgImages = new Map(
      hgDraft.specImages
        .filter(
          ({ attributeId, imageURL }) =>
            hgImageEnabled.has(attributeId) && hgAssets.has(imageURL)
        )
        .map((hgEntry) => [hgSkuKey([hgEntry]), hgEntry.imageURL])
    );
    const { dimensions, skus: hgSKUs } = hgPreviewSkuOptions(
      hgFields,
      hgRows,
      (hgRow) => {
        const hgData = this.hgSkuFields(hgRow);
        let hgPrice = {};
        try {
          hgPrice = hgSkuFormAmounts(hgData);
        } catch {
          /* 未完成的价格在预览期间留空。 */
        }
        return {
          available: true,
          disabled: false,
          ...hgPrice, // 所有已保留规格都可切换查看；预览不查询或承诺可售库存。
          imageURL: hgAssets.has(hgData.imageKey)
            ? hgData.imageKey
            : hgRow.pairs
                .map((hgPair) => hgImages.get(hgSkuKey([hgPair])))
                .find(Boolean),
        };
      },
      (hgPair) => hgImages.get(hgSkuKey([hgPair]))
    );
    const hgDefault =
      hgSKUs.find(({ skuId }) => skuId === hgDraft.defaultSkuKey) ||
      hgSKUs.reduce(
        (hgBest, hgSKU) =>
          (hgSKU.priceCent ?? Infinity) < (hgBest.priceCent ?? Infinity)
            ? hgSKU
            : hgBest,
        hgSKUs[0]
      );
    const hgOptions = {
      dimensions,
      skus: hgSKUs,
      defaultSkuId: hgDefault?.skuId,
    };
    const hgPrices = hgSKUs.map(({ priceCent }) => priceCent).filter(Boolean);
    const hgProduct = {
      title: hgDraft.title || "未命名商品",
      subtitle: hgDraft.subtitle,
      description: hgDraft.description,
      productType: hgDraft.type,
      shopName: this.state.hgMerchant?.shopName,
      imageURLs: hgDraft.media.map(({ key }) => key),
      minPriceCent: hgPrices.length ? Math.min(...hgPrices) : 0,
      maxPriceCent: hgPrices.length ? Math.max(...hgPrices) : 0,
      attributeDisplay: hgPreviewAttributeDisplay(hgFields, hgDraft.selections),
      presentation: hgPublishPresentation(hgDraft, hgKeys, null, new Set()),
    };
    const hgResolveSource = (hgKey) => {
      const hgImage = hgAssets.get(hgKey);
      if (!hgImage) return null;
      return hgImage.preview
        ? { url: hgImage.preview, width: hgImage.width, height: hgImage.height }
        : hgCommerceImageSource(hgImage.url, hgVersionMedia);
    };
    return (
      <HGPublishProductPreview
        hgProduct={hgProduct}
        hgOptions={hgOptions}
        hgResolveSource={hgResolveSource}
        hgOnPlay={
          hgDraft.videoSubmissionId.trim()
            ? () =>
                window.open(
                  `/bilibili/content/video/${encodeURIComponent(
                    hgDraft.videoSubmissionId.trim()
                  )}`,
                  "_blank",
                  "noopener,noreferrer"
                )
            : undefined
        }
      />
    );
  }

  renderReview() {
    const hgIssues = this.hgCurrentCheck() || [];
    return (
      <section className={styles.stack}>
        <p>
          提交审核将固定当前模板、商品资料、素材和
          SKU。已在线内容在新版本获批前继续展示。
        </p>
        <p>
          审核通过后，在商品管理中上架；既有实时库存和已售订单不会从草稿回写。
        </p>
        <div className={styles.row}>
          <button
            type="button"
            className={styles.secondary}
            onClick={this.hgCheckServer}
          >
            检查商品配置
          </button>
          <button
            type="button"
            className={styles.secondary}
            onClick={this.hgOpenPreview}
          >
            完整预览
          </button>
        </div>
        {hgIssues.length > 0 && (
          <ul>
            {hgIssues.map((hgIssue) => (
              <li key={`${hgIssue.step}-${hgIssue.path || ""}`}>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => this.hgOpenIssue(hgIssue)}
                >
                  {hgPublishSections[hgIssue.step]}：{hgIssue.message}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  /** 用同一条步骤导航展示当前区块及本轮校验状态，实际跳转仍由 hgGoTo 控制。 */
  renderProgress() {
    const { hgStep, hgBusy, hgPending, hgImageProcessing } = this.state;
    const hgIssues = this.hgCurrentCheck();
    const hgIncomplete = new Set(hgIssues?.map(({ step }) => step)); // 同一区块的多条校验错误只记一次。
    const hgTotal = hgPublishSections.length - 1; // 最后一步为预览，不计入配置完成度。
    return (
      <div className={workbench.navigation}>
        <p className={styles.muted}>
          {hgIssues
            ? `已通过 ${hgTotal - hgIncomplete.size} / ${hgTotal} 个配置区块`
            : "可在预览与审核中检查完成度"}
        </p>
        <HGSteps
          ariaLabel="商品配置分区"
          orientation="vertical"
          current={hgStep}
          disabled={hgBusy || hgImageProcessing || !!hgPending}
          items={hgPublishSections.map((hgTitle, hgIndex) => {
            const hgHasIssue = hgIncomplete.has(hgIndex);
            // 可以直接跳步；只有本轮实际通过校验的配置区才显示为完成。
            const hgStatus = hgHasIssue
              ? "error"
              : hgIndex === hgStep
              ? "process"
              : hgIssues && hgIndex < hgTotal
              ? "finish"
              : "wait";
            return {
              key: hgTitle,
              title: hgTitle,
              status: hgStatus,
              content: hgHasIssue ? "待完善" : undefined,
            };
          })}
          onChange={this.hgGoTo}
        />
      </div>
    );
  }

  renderFooter() {
    const {
      hgBusy,
      hgImageProcessing,
      hgPending,
      hgTemplateLoading,
      hgWorkspaceBlocked,
      hgWorkspaceState,
      hgOfferSkuId,
    } = this.state;
    const hgDisabled =
      hgBusy ||
      hgImageProcessing ||
      hgTemplateLoading ||
      hgWorkspaceBlocked ||
      !!hgOfferSkuId;
    return (
      <footer className={workbench.footer} aria-label="保存与审核操作">
        <p className={styles.muted} role="status">
          {hgWorkspaceState || "工作稿会自动保存。完成全部配置后可以送审。"}
        </p>
        <div className={styles.row}>
          {hgWorkspaceBlocked && (
            <>
              <button
                type="button"
                className={styles.secondary}
                disabled={hgBusy}
                onClick={this.hgReloadWorkspace}
              >
                重新读取
              </button>
              <button
                type="button"
                className={styles.secondary}
                disabled={hgBusy}
                onClick={this.hgContinueWorkspace}
              >
                保留本页输入
              </button>
            </>
          )}
          {!hgPending && (
            <button
              type="button"
              className={styles.secondary}
              disabled={hgDisabled || this.hgWorkspaceRevision == null}
              onClick={this.hgSaveWorkspace}
            >
              保存工作稿
            </button>
          )}
          {!hgPending && (
            <button
              type="button"
              className={styles.secondary}
              disabled={hgDisabled}
              onClick={() => this.hgSave(false)}
            >
              保存可送审草稿
            </button>
          )}
          <button
            type="button"
            className={styles.primary}
            disabled={hgDisabled}
            onClick={() => this.hgSave(hgPending?.submit ?? true)}
          >
            {hgPending
              ? "重试同一次创建"
              : hgBusy
              ? "处理中…"
              : "保存并提交审核"}
          </button>
        </div>
      </footer>
    );
  }

  renderWorkspace() {
    const {
      hgStep,
      hgBusy,
      hgPending,
      hgImageProgress,
      hgPreviewOpen,
      hgOfferSkuId,
      hgDraft,
    } = this.state;
    const hgIssue = this.hgCurrentCheck()?.find(({ step }) => step === hgStep); // 已修订输入时移除旧错误提示。
    const hgRender = [
      () => this.renderCategory(),
      () => this.renderBasic(),
      () => this.renderMedia(),
      () => this.renderAttributeGroups(),
      () => this.renderSKU(),
      () => this.renderDescription(),
      () => this.renderDelivery(),
      () => this.renderReview(),
    ];
    return (
      <>
        <HGCommerceUnsavedGuard
          hgHasUnsaved={this.hgHasUnsaved}
          hgMessage="尚有未保存的工作稿输入或本地素材。是否离开？"
        />
        <div className={workbench.workspace}>
          {this.renderProgress()}
          <section
            className={`${styles.surface} ${styles.stack} ${workbench.form}`}
          >
            <h2 ref={this.hgStageTitle} tabIndex={-1}>
              {hgPublishSections[hgStep]}
            </h2>
            <button
              type="button"
              className={`${styles.secondary} ${workbench.previewToggle}`}
              onClick={this.hgOpenPreview}
            >
              查看买家预览
            </button>
            {hgIssue && (
              <p role="alert" className={styles.error}>
                {hgIssue.message}
              </p>
            )}
            <fieldset
              className={`${styles.fieldset} ${styles.stack}`}
              disabled={hgBusy || !!hgPending || !!hgOfferSkuId}
            >
              {hgRender[hgStep]()}
            </fieldset>
            {hgImageProgress && (
              <div className={styles.row} role="status">
                图片上传 {hgImageProgress.done}/{hgImageProgress.total}
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => this.hgImageRequest?.abort()}
                >
                  取消上传
                </button>
              </div>
            )}
          </section>
          <div className={workbench.desktopPreview}>{this.renderPreview()}</div>
        </div>
        {this.renderFooter()}
        {this.renderImageChoice()}
        {hgOfferSkuId && (
          <HGCommerceOfferEditor
            hgProductId={this.props.hgProductId}
            hgSkuId={hgOfferSkuId}
            hgMembership={hgDraft.type === hgMembershipType}
            hgOnClose={this.hgCloseOffer}
            hgOnUpdate={this.hgOfferSaved}
          />
        )}
        <dialog
          ref={this.hgPreviewDialog}
          className={workbench.dialog}
          aria-label="商品完整预览"
          onClose={() => this.setState({ hgPreviewOpen: false })}
        >
          <form method="dialog" className={workbench.dialogBar}>
            <button type="submit" className={styles.secondary} autoFocus>
              关闭预览
            </button>
          </form>
          {hgPreviewOpen && this.renderPreview(true)}
        </dialog>
      </>
    );
  }

  renderSaved() {
    const { hgSaved, hgBusy } = this.state; // 服务端返回的持久化商品编号与提交状态。
    return (
      <section className={`${styles.surface} ${styles.stack}`}>
        <h2>
          {hgSaved.auditStatus === "DRAFT" ? "草稿已保存" : "商品已提交审核"}
        </h2>
        <p className={styles.muted}>
          商品编号：{hgSaved.productId}
          。审核通过并确认上架后，买家可在商品目录查看。
        </p>
        <div className={styles.row}>
          {hgSaved.auditStatus === "DRAFT" && (
            <button
              type="button"
              className={styles.primary}
              disabled={hgBusy}
              onClick={() => this.hgSave(true)}
            >
              提交审核
            </button>
          )}
          <Link className={styles.secondary} to={this.props.hgManageURL}>
            前往商品管理
          </Link>
        </div>
      </section>
    );
  }

  render() {
    const { hgMerchant, hgLoading, hgError, hgMessage, hgSaved, hgVersion } =
      this.state;
    return (
      <main
        className={`${styles.studio} ${workbench.page}`}
        aria-label="商品发布工作台"
      >
        <header className={styles.hero}>
          <div>
            <span className={styles.eyebrow}>MLC 商家中心</span>
            <h1>{this.props.hgProductId ? "编辑商品版本" : "发布商品"}</h1>
            <p className={styles.muted}>
              选择平台类目，批量配置规格，再预览并提交审核。
            </p>
          </div>
          {hgMerchant?.shopName && (
            <span className={styles.chip}>店铺：{hgMerchant.shopName}</span>
          )}
        </header>
        {hgError && (
          <p role="alert" className={styles.error}>
            {hgError}
          </p>
        )}
        {hgMessage && (
          <p role="status" className={styles.notice}>
            {hgMessage}
          </p>
        )}
        {hgLoading ? (
          <p role="status" className={styles.surface}>
            正在读取发布信息…
          </p>
        ) : hgSaved ? (
          this.renderSaved()
        ) : hgMerchant?.status === 1 &&
          (!this.props.hgProductId || hgVersion) ? (
          this.renderWorkspace()
        ) : (
          <section className={`${styles.surface} ${styles.stack}`}>
            {!this.props.hgProductId && (
              <p>先完成商家入驻申请并通过审核，即可发布商品。</p>
            )}
            <div className={styles.row}>
              {hgError && (
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={this.hgLoad}
                >
                  重试加载
                </button>
              )}
              <Link className={styles.secondary} to={this.props.hgManageURL}>
                商品管理
              </Link>
            </div>
          </section>
        )}
      </main>
    );
  }
}

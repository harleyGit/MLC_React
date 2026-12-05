import React from "react";
import { Link } from "react-router-dom";
import HGIconPage from "../../../components/hg_icon/hg_icon_page";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import { hgCentToYuan } from "./hg_commerce_amount.js";
import {
  hgBuildSkuMatrix,
  hgDefaultSkuFields,
  hgMembershipType,
  hgPhysicalType,
  hgRestoreDraftMatrix,
  hgSkuFormAmounts,
  hgTemplateDefaults,
} from "./hg_commerce_sku.js";
import styles from "./hg_commerce_studio.module.css";
import HGCommerceVM from "./hg_commerce_vm.js";
import { hgSecureRequestId } from "./hg_mall_security.js";
import HGMallVM from "./hg_mall_vm.js";

const hgSteps = ["分类与属性", "商品资料", "规格与库存", "预览与提交"]; // 发布工作流的四个可来回编辑的区块。
const hgImageTypes = ["image/jpeg", "image/png", "image/webp"]; // 发布服务端已开放的三种格式。
const hgNewDraft = () => ({
  type: hgPhysicalType, // 默认实物；只能切换到类目 API 允许的类型。
  category: "", // 分类的唯一来源是 /api/v1/commerce/categories?view=publish。
  title: "", // 默认不伪造商品名称。
  subtitle: "", // 无可选副标题时保持空字符串。
  description: "", // 纯文本图文说明，允许多行。
  selections: {}, // 类目模板的基础值和销售维度，键为稳定属性 ID。
  edits: {}, // SKU 局部编辑与排除状态，键为稳定规格组合。
  media: [], // 每项保留本地文件或已授权 URL，首图为主图。
});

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
    hgDraft: hgNewDraft(), // 单个商品编辑快照。
    hgBatch: { ...hgDefaultSkuFields }, // 未手调的新 SKU 默认价格、拼单价和库存。
    hgCustom: {}, // 每个允许自定义的属性尚未添加的文本，键为属性 ID。
    hgPlans: [], // 已启用的本店会员权益方案列表；实物不使用。
    hgPlanError: "", // 权益读取失败提示；空表示未失败。
    hgVersion: 0, // 现有草稿的写入乐观锁；0 新建。
    hgStep: 0, // 当前步骤索引，0–3。
    hgMatrixPage: 0, // 每 25 组规格一页，避免一次挂载数千输入框。
    hgPending: null, // 创建响应未知时冻结同一正文与幂等键；null 表示可编辑。
    hgSaved: null, // 成功落库的草稿、待审或重放结果；null 表示继续编辑。
    hgBusy: false, // 保存/提交/图清理期间禁用操作。
    hgUnused: [], // 本人上传但未绑定的图片；刷新可重新读取，最多 20 项。
    hgError: "", // 操作失败时保留用户填写内容。
    hgMessage: "", // 非阻塞进度或成功反馈。
  };

  hgMounted = false; // 卸载后不更新状态，也不继续后续上传。
  hgReadID = 0; // 全量重新加载使先前的草稿读取失效。
  hgTemplateID = 0; // 最新模板请求的身份标记。
  hgMediaID = 0; // 仅在本页用于识别待上传文件。
  hgFlight = false; // 同步写门闩，防止连续点击重复写入。
  hgStageTitle = React.createRef(); // 切换步骤时将键盘焦点移动到当前标题。

  componentDidMount() {
    this.hgMounted = true;
    this.hgLoad();
  }
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgReadID += 1;
    this.hgTemplateID += 1;
    this.hgReleaseMedia();
  }

  /** 只释放本次 UI 创建的 blob 地址，不删除任何远端资源。 */
  hgReleaseMedia = () =>
    this.state.hgDraft.media.forEach((hgItem) => {
      if (hgItem.preview) URL.revokeObjectURL(hgItem.preview);
    });

  /** 分类、模板与历史草稿均来自服务端；没有审批资格时不发起其他请求。 */
  hgLoad = async () => {
    const hgReadID = ++this.hgReadID; // 重试只接受最新一批读取结果。
    this.setState({ hgLoading: true, hgError: "", hgCategoryLoading: false });
    try {
      const hgMerchant = this.props.hgMerchant ?? (await HGMallVM.merchant());
      if (!this.hgMounted || hgReadID !== this.hgReadID) return;
      this.setState({ hgMerchant });
      if (hgMerchant?.status !== 1) return;
      const [hgPage, hgProduct] = await Promise.all([
        HGCommerceVM.publishCategories(),
        this.props.hgProductId
          ? HGCommerceVM.mineDetail(this.props.hgProductId)
          : null,
      ]);
      if (!this.hgMounted || hgReadID !== this.hgReadID) return;
      const hgCategories = hgPage.list || []; // 只选用类目 HTTP API 的数据。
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
          hgTemplate,
          hgDraft: {
            type: hgProduct.productType,
            category: hgProduct.categoryId,
            title: hgProduct.title,
            subtitle: hgProduct.subtitle || "",
            description: hgProduct.description || "",
            media: (hgProduct.imageURLs || []).map((hgURL) => ({
              key: hgURL,
              url: hgURL,
            })),
            ...hgRestoreDraftMatrix(hgProduct, hgTemplate),
          },
        });
        if (hgProduct.productType === hgMembershipType) this.hgLoadPlans();
      } else {
        const hgCategory = this.hgPreferredCategory(
          hgCategories,
          hgPhysicalType
        ); // 优先使用平台已配置可编辑默认属性的实物类目。
        await this.hgPickCategory(hgPhysicalType, hgCategory);
      }
      if (this.hgMounted) void this.hgLoadUnused();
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
      hgTemplateLoading: Boolean(hgCategory),
      hgError: "",
      hgCustom: {},
      hgMatrixPage: 0,
      hgDraft: {
        ...hgState.hgDraft,
        type: hgType,
        category: hgCategory,
        selections: {},
        edits: {},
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
    try {
      const hgResult = await HGCommerceVM.unusedImages();
      if (this.hgMounted) this.setState({ hgUnused: hgResult.imageURLs || [] });
    } catch {
      // 此处为可选图片管理入口，不能把草稿保存成功误报为失败。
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
    if (hgValues.includes(hgValue))
      this.hgSelectAttribute(
        hgDefinition.attributeId,
        hgValues.filter((hgItem) => hgItem !== hgValue)
      );
    else if (hgValues.length < (hgDefinition.maxValues || 1))
      this.hgSelectAttribute(hgDefinition.attributeId, [...hgValues, hgValue]);
    else
      this.setState({
        hgError: `${hgDefinition.name}最多选 ${
          hgDefinition.maxValues || 1
        } 项，先取消一个即可添加。`,
      });
  };
  hgAddCustom = (hgDefinition) => {
    const hgID = hgDefinition.attributeId;
    const hgValue = (this.state.hgCustom[hgID] || "").trim(); // 商家自定义标签只接受有界纯文本。
    if (!hgValue || /[<>\r\n\0]/.test(hgValue)) return;
    const hgCurrent = this.state.hgDraft.selections[hgID] || []; // 检查同属性下的自定义重复及标准名称重复。
    const hgNormalized = hgValue.toLowerCase();
    if (
      hgCurrent.some(
        (hgItem) => hgItem.toLowerCase() === `custom:${hgNormalized}`
      ) ||
      hgDefinition.options?.some(
        (hgItem) => hgItem.label.toLowerCase() === hgNormalized
      )
    ) {
      this.setState({ hgError: `「${hgValue}」已存在，请直接选择该选项。` });
      return;
    }
    this.hgToggleValue(hgDefinition, `custom:${hgValue}`);
    this.setState((hgState) => ({
      hgCustom: { ...hgState.hgCustom, [hgID]: "" },
    }));
  };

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
  hgMatrix = () =>
    hgBuildSkuMatrix(
      this.state.hgTemplate?.attributes || [],
      this.state.hgDraft.selections
    );
  hgSkuFields = (hgRow) => ({
    ...this.state.hgBatch,
    code: "",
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

  /** 图片先本地预览，提交前按顺序上传；资源仍由服务端校验归属。 */
  hgChooseImages = (hgEvent) => {
    const hgFiles = Array.from(hgEvent.target.files || []); // 可重复选择补充图片。
    hgEvent.target.value = "";
    const hgSlots = 5 - this.state.hgDraft.media.length; // 已绑定或本地图片共同计入最多五张。
    if (!hgFiles.length) return;
    if (
      hgFiles.length > hgSlots ||
      hgFiles.some(
        (hgFile) =>
          !hgImageTypes.includes(hgFile.type) ||
          hgFile.size < 1 ||
          hgFile.size > 5 * 1024 * 1024
      )
    ) {
      this.setState({
        hgError: "最多 5 张 JPG、PNG 或 WebP 图片，每张不超过 5 MiB。",
      });
      return;
    }
    const hgMedia = hgFiles.map((hgFile) => ({
      key: `local-${++this.hgMediaID}`,
      file: hgFile,
      preview: URL.createObjectURL(hgFile),
    }));
    this.setState((hgState) => ({
      hgError: "",
      hgDraft: {
        ...hgState.hgDraft,
        media: [...hgState.hgDraft.media, ...hgMedia],
      },
    }));
  };
  hgRemoveImage = (hgItem) => {
    if (hgItem.preview) URL.revokeObjectURL(hgItem.preview);
    this.hgDraftField(
      "media",
      this.state.hgDraft.media.filter((hgImage) => hgImage.key !== hgItem.key)
    );
  };
  hgPickExistingImage = (hgURL) => {
    const hgMedia = this.state.hgDraft.media; // 不能重复添加、不能超过已有服务端限制。
    if (hgMedia.length < 5 && !hgMedia.some((hgItem) => hgItem.url === hgURL))
      this.hgDraftField("media", [...hgMedia, { key: hgURL, url: hgURL }]);
  };

  hgValidateStep = (hgStep) => {
    const { hgTemplate, hgDraft } = this.state; // 当前步骤的受控表单。
    if (hgStep === 0) {
      if (!hgTemplate || !hgDraft.category)
        throw new Error("请先选择可经营类目并载入模板");
      const hgMissing = hgTemplate.attributes.find(
        (hgAttr) =>
          hgAttr.kind !== "sale" &&
          hgAttr.required &&
          !hgDraft.selections[hgAttr.attributeId]?.some((hgValue) =>
            hgValue.trim()
          )
      );
      if (hgMissing) throw new Error(`请填写${hgMissing.name}`);
    } else if (hgStep === 1) {
      if (!hgDraft.title.trim()) throw new Error("请填写商品名称");
      if (!hgDraft.media.length) throw new Error("请至少添加一张商品图片");
    } else if (hgStep === 2) {
      const hgMatrix = this.hgMatrix(); // 数量超限或未选择必填规格时不能保存。
      if (hgMatrix.problem) throw new Error(hgMatrix.problem);
      if (!hgMatrix.rows.some((hgRow) => !this.hgSkuFields(hgRow).excluded))
        throw new Error("至少保留一款销售规格");
      for (const hgRow of hgMatrix.rows) {
        const hgData = this.hgSkuFields(hgRow);
        if (hgData.excluded) continue;
        try {
          hgSkuFormAmounts(hgData);
          if (
            hgData.code.trim() &&
            !/^[A-Za-z0-9_-]{1,64}$/.test(hgData.code.trim())
          )
            throw new Error(
              "商家编码最多 64 位，只允许字母、数字、短横线和下划线"
            );
          if (hgDraft.type === hgMembershipType && !hgData.plan)
            throw new Error("请选择已启用的会员权益方案");
        } catch (hgException) {
          throw new Error(`${hgRow.label}：${hgException.message}`);
        }
      }
    }
  };

  hgGoTo = (hgStep) => {
    try {
      for (let hgIndex = this.state.hgStep; hgIndex < hgStep; hgIndex += 1)
        this.hgValidateStep(hgIndex);
      this.setState({ hgStep, hgError: "", hgMessage: "" }, () =>
        this.hgStageTitle.current?.focus()
      );
    } catch (hgException) {
      this.setState({ hgError: hgException.message });
    }
  };

  /** 只使用后端持久化后的媒体 URL，绝不把 blob 地址当成资产。 */
  hgPayload = (hgMedia) => {
    const { hgDraft, hgTemplate, hgVersion } = this.state; // 版本固定，不从浏览器路由读取商品归属。
    const hgURLs = new Map(hgMedia.map((hgItem) => [hgItem.key, hgItem.url]));
    return {
      categoryId: hgDraft.category,
      productType: hgDraft.type,
      templateVersion: hgTemplate.templateVersion,
      title: hgDraft.title.trim(),
      subtitle: hgDraft.subtitle.trim(),
      description: hgDraft.description.trim(),
      imageURLs: hgMedia.map((hgItem) => hgItem.url),
      attributes: hgTemplate.attributes
        .filter((hgItem) => hgItem.kind !== "sale")
        .map((hgItem) => ({
          attributeId: hgItem.attributeId,
          values: (hgDraft.selections[hgItem.attributeId] || [])
            .map((hgValue) => hgValue.trim())
            .filter(Boolean),
        }))
        .filter((hgItem) => hgItem.values.length),
      skus: this.hgMatrix()
        .rows.filter((hgRow) => !this.hgSkuFields(hgRow).excluded)
        .map((hgRow) => {
          const hgData = this.hgSkuFields(hgRow); // 该组合的有界价格、库存和可选图片。
          const [hgPlan, hgPlanVersion] = hgData.plan.split(":"); // SKU 固定方案版本，实物商品不发送权益字段。
          return {
            skuCode: hgData.code.trim(),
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
    if (this.hgFlight) return;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgMessage: "" });
    try {
      await hgAction();
    } catch (hgException) {
      if (this.hgMounted)
        this.setState({ hgError: hgException?.message || "操作失败，请重试" });
    } finally {
      this.hgFlight = false;
      if (this.hgMounted) this.setState({ hgBusy: false });
    }
  };

  /** 上传可续传、创建使用同一幂等键；已落库但提审失败时只重试提审。 */
  hgSave = (hgSubmit) =>
    this.hgWrite(async () => {
      let hgSaved = this.state.hgSaved; // 已落库的当前商品，写入响应丢失时仍可安全恢复。
      if (!hgSaved) {
        let hgPending = this.state.hgPending; // 结果未知的创建须逐字重放。
        if (!hgPending) {
          for (let hgStep = 0; hgStep < 3; hgStep += 1)
            this.hgValidateStep(hgStep);
          const hgMedia = [...this.state.hgDraft.media]; // 固定本批文件顺序，避免错误重试时错绑 SKU 图。
          for (let hgIndex = 0; hgIndex < hgMedia.length; hgIndex += 1) {
            const hgItem = hgMedia[hgIndex];
            if (hgItem.url) continue;
            const hgResult = await HGCommerceVM.uploadImage(hgItem.file);
            if (!this.hgMounted) return;
            if (!hgResult?.imageURL)
              throw new Error("图片未返回有效地址，请重试");
            hgMedia[hgIndex] = { ...hgItem, url: hgResult.imageURL };
            this.hgDraftField("media", [...hgMedia]);
          }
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
            [400, 403, 409, 413, 422].includes(hgException.status)
          )
            this.setState({ hgPending: null });
          throw hgException;
        }
        if (!this.hgMounted) return;
        this.setState({ hgSaved, hgPending: null, hgMessage: "草稿已保存。" });
        hgSubmit ||= hgPending.submit;
      }
      if (this.hgMounted && hgSubmit && hgSaved.auditStatus === "DRAFT") {
        await HGCommerceVM.submit(hgSaved.productId, hgSaved.version);
        if (this.hgMounted)
          this.setState({
            hgSaved: { ...hgSaved, auditStatus: "PENDING" },
            hgMessage: "已提交审核。审核通过后，可在商品管理中上架。",
          });
      }
    });

  renderAttribute(hgDefinition) {
    const { hgDraft, hgCustom } = this.state; // 当前字段的服务端默认值和用户修改。
    const hgID = hgDefinition.attributeId;
    const hgValues = hgDraft.selections[hgID] || []; // 空数组表示未选或未填写。
    const hgTitle = `${hgDefinition.name}${hgDefinition.required ? " *" : ""}${
      hgDefinition.unit ? `（${hgDefinition.unit}）` : ""
    }`;
    const hgMulti = ["multi_select", "color_select"].includes(
      hgDefinition.inputType
    ); // 菜单与标签两种枚举渲染方式。
    const hgOnChange = (hgEvent) =>
      this.hgSelectAttribute(
        hgID,
        hgEvent.target.value ? [hgEvent.target.value] : []
      );
    if (hgMulti) {
      const hgOptions = [
        ...(hgDefinition.options || []),
        ...hgValues
          .filter((hgValue) => hgValue.startsWith("custom:"))
          .map((hgValue) => ({ id: hgValue, label: hgValue.slice(7) })),
      ]; // 同行包含标准选项和已选自定义值。
      return (
        <fieldset
          className={`${styles.fieldset} ${styles.box} ${styles.stack}`}
          key={hgID}
        >
          <legend>{hgTitle}</legend>
          <div className={styles.row}>
            {hgOptions.map((hgOption) => (
              <button
                key={hgOption.id}
                type="button"
                className={styles.chip}
                aria-pressed={hgValues.includes(hgOption.id)}
                onClick={() => this.hgToggleValue(hgDefinition, hgOption.id)}
              >
                {hgOption.label}
              </button>
            ))}
          </div>
          {hgDefinition.allowCustom && (
            <div className={styles.row}>
              <label className={styles.field}>
                自定义{hgDefinition.name}
                <input
                  maxLength={Math.min(hgDefinition.maxLength || 64, 64)}
                  value={hgCustom[hgID] || ""}
                  onChange={(hgEvent) =>
                    this.setState({
                      hgCustom: { ...hgCustom, [hgID]: hgEvent.target.value },
                    })
                  }
                />
              </label>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => this.hgAddCustom(hgDefinition)}
              >
                添加
              </button>
            </div>
          )}
          <small className={styles.muted}>
            已选 {hgValues.length}/{hgDefinition.maxValues || 1}
          </small>
        </fieldset>
      );
    }
    const hgValue = hgValues[0] || ""; // 单值控件空字符串表示未填。
    let hgControl;
    if (
      hgDefinition.inputType === "select" ||
      hgDefinition.inputType === "boolean"
    ) {
      const hgOptions = hgDefinition.options || [
        { id: "true", label: "是" },
        { id: "false", label: "否" },
      ];
      hgControl = (
        <select value={hgValue} onChange={hgOnChange}>
          <option value="">请选择</option>
          {hgOptions.map((hgItem) => (
            <option key={hgItem.id} value={hgItem.id}>
              {hgItem.label}
            </option>
          ))}
        </select>
      );
    } else if (hgDefinition.inputType === "textarea") {
      hgControl = (
        <textarea
          rows={3}
          maxLength={hgDefinition.maxLength || 64}
          value={hgValue}
          onChange={hgOnChange}
        />
      );
    } else {
      hgControl = (
        <input
          type={hgDefinition.inputType === "number" ? "number" : "text"}
          min={hgDefinition.min}
          max={hgDefinition.max}
          step="any"
          maxLength={hgDefinition.maxLength || 64}
          value={hgValue}
          onChange={hgOnChange}
        />
      );
    }
    return (
      <label className={styles.field} key={hgID}>
        {hgTitle}
        {hgControl}
      </label>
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
              类目模板 V{hgTemplate.templateVersion} ·
              默认属性可按实际商品改选，不会覆盖历史商品。
            </p>
            <div className={styles.grid}>
              {hgTemplate.attributes
                .filter((hgItem) => hgItem.kind !== "sale")
                .map((hgItem) => this.renderAttribute(hgItem))}
            </div>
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

  renderBasic() {
    const { hgDraft, hgUnused } = this.state; // 现有远端资源及本次本地预览均按首选主图排列。
    return (
      <>
        <label className={styles.field}>
          商品名称 *
          <input
            maxLength={120}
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
            maxLength={200}
            placeholder="用一句话说明核心卖点"
            value={hgDraft.subtitle}
            onChange={(hgEvent) =>
              this.hgDraftField("subtitle", hgEvent.target.value)
            }
          />
        </label>
        <label className={styles.field}>
          商品介绍
          <textarea
            rows={5}
            maxLength={4096}
            placeholder="填写使用说明与商品亮点，支持多行纯文本"
            value={hgDraft.description}
            onChange={(hgEvent) =>
              this.hgDraftField("description", hgEvent.target.value)
            }
          />
        </label>
        <label className={styles.field}>
          展示图片 * · {hgDraft.media.length}/5
          <input
            type="file"
            accept={hgImageTypes.join(",")}
            multiple
            disabled={hgDraft.media.length >= 5}
            onChange={this.hgChooseImages}
          />
          <small>首张是主图；每张最多 5 MiB。</small>
        </label>
        <div className={styles.imageGrid}>
          {hgDraft.media.map((hgItem, hgIndex) => (
            <div className={`${styles.box} ${styles.stack}`} key={hgItem.key}>
              <img
                className={styles.thumb}
                src={hgItem.preview || normalizeVideoCoverUrl(hgItem.url)}
                alt={`商品图 ${hgIndex + 1}`}
              />
              {hgIndex === 0 ? (
                <small>主图</small>
              ) : (
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() =>
                    this.hgDraftField("media", [
                      hgItem,
                      ...hgDraft.media.filter(
                        (hgImage) => hgImage.key !== hgItem.key
                      ),
                    ])
                  }
                >
                  设为主图
                </button>
              )}
              <button
                type="button"
                className={styles.danger}
                onClick={() => this.hgRemoveImage(hgItem)}
              >
                移除
              </button>
            </div>
          ))}
        </div>
        {hgUnused.length > 0 && (
          <details>
            <summary>复用未绑定图片（{hgUnused.length}）</summary>
            <div className={styles.imageGrid}>
              {hgUnused
                .filter(
                  (hgURL) =>
                    !hgDraft.media.some((hgItem) => hgItem.url === hgURL)
                )
                .map((hgURL) => (
                  <div className={`${styles.box} ${styles.stack}`} key={hgURL}>
                    <img
                      className={styles.thumb}
                      src={normalizeVideoCoverUrl(hgURL)}
                      alt="本店未绑定图片"
                      loading="lazy"
                    />
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={hgDraft.media.length >= 5}
                      onClick={() => this.hgPickExistingImage(hgURL)}
                    >
                      使用此图
                    </button>
                    <button
                      type="button"
                      className={styles.danger}
                      onClick={() =>
                        this.hgWrite(async () => {
                          await HGCommerceVM.deleteImage(hgURL);
                          if (this.hgMounted)
                            this.setState((hgState) => ({
                              hgUnused: hgState.hgUnused.filter(
                                (hgItem) => hgItem !== hgURL
                              ),
                            }));
                        })
                      }
                    >
                      删除未用图
                    </button>
                  </div>
                ))}
            </div>
          </details>
        )}
      </>
    );
  }

  renderSkuRow(hgRow, hgMember) {
    const hgData = this.hgSkuFields(hgRow); // 合并批量默认值和逐款设置。
    const hgChange = (hgField) => (hgEvent) =>
      this.hgUpdateSKU(hgRow.key, hgField, hgEvent.target.value);
    return (
      <tr key={hgRow.key}>
        <th scope="row">
          {hgRow.label}
          {hgData.excluded && <small className={styles.muted}> · 已排除</small>}
        </th>
        {!hgData.excluded ? (
          <>
            <td>
              <input
                aria-label={`${hgRow.label} 商家编码`}
                placeholder="自动生成"
                disabled={!!hgData.id}
                maxLength={64}
                value={hgData.code}
                onChange={hgChange("code")}
              />
            </td>
            <td>
              <input
                aria-label={`${hgRow.label} 单买价（元）`}
                inputMode="decimal"
                value={hgData.price}
                disabled={hgData.stockInitialized}
                onChange={hgChange("price")}
              />
            </td>
            {!hgMember && (
              <td>
                <input
                  aria-label={`${hgRow.label} 拼单价（元）`}
                  inputMode="decimal"
                  value={hgData.groupPrice}
                  disabled={hgData.stockInitialized}
                  onChange={hgChange("groupPrice")}
                />
              </td>
            )}
            <td>
              {hgData.stockInitialized ? (
                <span className={styles.muted}>独立管理</span>
              ) : (
                <input
                  aria-label={`${hgRow.label} 库存（件）`}
                  inputMode="numeric"
                  value={hgData.stock}
                  onChange={hgChange("stock")}
                />
              )}
            </td>
            <td>
              <select
                aria-label={`${hgRow.label} 规格图片`}
                value={
                  this.state.hgDraft.media.some(
                    (hgItem) => hgItem.key === hgData.imageKey
                  )
                    ? hgData.imageKey
                    : ""
                }
                onChange={hgChange("imageKey")}
              >
                <option value="">使用主图</option>
                {this.state.hgDraft.media.map((hgItem, hgIndex) => (
                  <option key={hgItem.key} value={hgItem.key}>
                    商品图 {hgIndex + 1}
                  </option>
                ))}
              </select>
            </td>
            {hgMember && (
              <td>
                <select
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

  renderSKU() {
    const { hgTemplate, hgMatrixPage, hgDraft, hgBatch, hgPlans, hgPlanError } =
      this.state;
    const hgMember = hgDraft.type === hgMembershipType; // 会员启用权益方案，禁用拼单价。
    const hgMatrix = this.hgMatrix(); // 即时计算组合和超限提示。
    const hgPages = Math.ceil(hgMatrix.rows.length / 25); // 矩阵有界客户端分页。
    const hgPage = Math.min(hgMatrixPage, Math.max(0, hgPages - 1));
    return (
      <>
        <div className={styles.grid}>
          {(hgTemplate?.attributes || [])
            .filter((hgItem) => hgItem.kind === "sale")
            .map((hgItem) => this.renderAttribute(hgItem))}
        </div>
        {hgMember && (
          <p className={styles.muted}>
            {hgPlanError ||
              (hgPlans.length
                ? "每款会员 SKU 必须选择一个明确的权益版本。"
                : "请先在「人民币商品与审核」创建会员权益方案，再刷新本页。")}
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
                  已初始化的库存不会被草稿覆盖。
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
                    <th scope="col">商家编码</th>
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
                    .map((hgRow) => this.renderSkuRow(hgRow, hgMember))}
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
        className={`${styles.surface} ${styles.stack} ${
          hgComplete ? "" : styles.preview
        }`}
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
        {hgComplete && hgDraft.description && (
          <p className={styles.description}>{hgDraft.description}</p>
        )}
      </aside>
    );
  }

  renderWorkspace() {
    const { hgStep, hgBusy, hgPending } = this.state; // 待确认创建时只允许原请求重试。
    const hgRender = [
      () => this.renderCategory(),
      () => this.renderBasic(),
      () => this.renderSKU(),
      () => this.renderPreview(true),
    ];
    return (
      <div className={styles.workbench}>
        <section className={`${styles.surface} ${styles.stack}`}>
          <nav className={styles.steps} aria-label="发布步骤">
            {hgSteps.map((hgLabel, hgIndex) => (
              <button
                key={hgLabel}
                type="button"
                className={styles.chip}
                aria-current={hgIndex === hgStep ? "step" : undefined}
                aria-pressed={hgIndex === hgStep}
                disabled={hgBusy || !!hgPending}
                onClick={() => this.hgGoTo(hgIndex)}
              >
                <span>{hgIndex + 1}</span>
                {hgLabel}
              </button>
            ))}
          </nav>
          <h2 ref={this.hgStageTitle} tabIndex={-1}>
            {hgSteps[hgStep]}
          </h2>
          <fieldset
            className={`${styles.fieldset} ${styles.stack}`}
            disabled={hgBusy || !!hgPending}
          >
            {hgRender[hgStep]()}
          </fieldset>
          <div className={`${styles.row} ${styles.split} ${styles.footer}`}>
            <button
              type="button"
              className={styles.secondary}
              disabled={!hgStep || hgBusy || !!hgPending}
              onClick={() => this.hgGoTo(hgStep - 1)}
            >
              上一步
            </button>
            {hgStep < 3 ? (
              <button
                type="button"
                className={styles.primary}
                disabled={hgBusy}
                onClick={() => this.hgGoTo(hgStep + 1)}
              >
                下一步
              </button>
            ) : (
              <div className={styles.row}>
                {!hgPending && (
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={hgBusy}
                    onClick={() => this.hgSave(false)}
                  >
                    仅保存草稿
                  </button>
                )}
                <button
                  type="button"
                  className={styles.primary}
                  disabled={hgBusy}
                  onClick={() => this.hgSave(hgPending?.submit ?? true)}
                >
                  {hgPending
                    ? "重试同一次创建"
                    : hgBusy
                    ? "正在保存…"
                    : "保存并提交审核"}
                </button>
              </div>
            )}
          </div>
        </section>
        {hgStep < 3 && this.renderPreview()}
      </div>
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
      <main className={styles.studio} aria-label="商品发布工作台">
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

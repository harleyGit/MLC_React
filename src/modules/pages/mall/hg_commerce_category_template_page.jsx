import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path.jsx";
import { hgBuildSubMenuUrl } from "../../../components/hg_navigation/hg_sub_nav.js";
import { HG_PERMISSIONS } from "../../iam/hg_permission_codes.js";
import styles from "./hg_commerce_studio.module.css";
import HGCommerceTemplateBindings from "./hg_commerce_template_bindings.jsx";
import {
  hgReadTemplateRules,
  hgTemplateBindingPayload,
  hgTemplateErrorMessage,
} from "./hg_commerce_template_form.js";
import HGCommerceVM from "./hg_commerce_vm.js";
import HGMallVM from "./hg_mall_vm.js";

const hgKinds = [
  ["basic", "基础属性"],
  ["sale", "销售规格"],
  ["fulfillment", "履约参数"],
]; // 服务端支持的属性用途。
const hgInputs = [
  ["text", "单行文本"],
  ["textarea", "多行文本"],
  ["number", "数字"],
  ["boolean", "是否"],
  ["select", "单选"],
  ["multi_select", "多选"],
  ["color_select", "颜色"],
]; // 模板字段按定义渲染，销售规格只使用多选类输入。
const hgEmptyRow = {
  attributeId: "",
  name: "",
  kind: "basic",
  inputType: "text",
  optionsText: "",
  defaultText: "",
}; // 尚未填写的属性不自动命名。

// 直达或刷新后找不到历史来源时，返回运维的类目列表。
const hgCategoryListUrl = hgBuildSubMenuUrl(
  ROUTE_PATH.OPERATION_MANAGEMENT,
  "mall_commerce_categories"
);

/**
 * @typedef {Object} HGCategoryTemplateParams
 * @property {string} categoryId URL 中的类目业务 ID，无默认值；缺失时不请求管理数据。
 */

/**
 * 类目属性模板独立页；直达时按 URL 定位类目，写入继续使用版本锁。
 * 已发布草稿与历史订单不因保存新版本被覆盖。
 */
export default class HGCommerceCategoryTemplatePage extends React.Component {
  static defaultProps = {
    /** WithNavigation 注入的路由参数，无业务默认值；undefined 表示没有路由上下文。 @type {HGCategoryTemplateParams|undefined} */
    params: undefined,
    /** WithNavigation 注入的导航器，无默认值；缺省时返回链接直接进入运维的类目列表。 @type {import("../../../components/hg_navigation/hg_page_navigator.jsx").HGPageNavigator|undefined} */
    pageNavigator: undefined,
  };

  state = {
    hgCategory: null, // 审核权限下重新读取的目标类目；null 表示尚未定位或不可操作。
    hgType: "PHYSICAL", // 默认为实物商品，可切换到会员卡模板。
    hgTemplate: null, // 最近一次读取或写入的权威模板；null 表示不可保存。
    hgRows: [], // 属性表单行，保留局部行身份便于修改属性 ID。
    hgBusy: true, // 初次读取或写入时为 true，禁止切换和并发编辑。
    hgDirty: false, // 尚有未保存的属性修改时禁止发布旧版本。
    hgError: "", // 读写失败文案；空表示无错误。
    hgNotice: "", // 操作成功反馈；空表示没有提示。
    hgRules: null, // 非空时编辑公共绑定；null 继续兼容原内联模板。
    hgValidating: false, // 正在校验公共绑定草稿；期间仍可编辑，但不并行读写模板。
    hgPreview: null, // 当前草稿的只读编译摘要；null 表示未得到有效预览。
    hgPreviewError: "", // 当前草稿的校验错误，与保存、读取错误分开；空表示无错误。
    hgHistory: null, // 运维历史游标页；未查看时为空。
    hgRevision: null, // 单个历史版本预览，不覆盖编辑草稿。
  };

  hgSequence = 0; // 类目/类型变化和卸载时使旧响应失效。
  hgRowSequence = 0; // 每次新增行使用独立的本地 React key。

  componentDidMount() {
    void this.hgLoad(this.state.hgType);
  }
  componentDidUpdate(hgPrevious) {
    if (hgPrevious.params?.categoryId !== this.props.params?.categoryId)
      void this.hgLoad(this.state.hgType);
  }
  componentWillUnmount() {
    this.hgSequence += 1;
  }

  /** API 选项数组与编辑区中的 ID=名称文本互转，运行时仍以结构化模板为准。 */
  hgSetTemplate = (hgTemplate, hgNotice = "") =>
    this.setState({
      hgTemplate,
      hgNotice,
      hgDirty: false,
      hgRules:
        hgTemplate.rules || !hgTemplate.attributes.length
          ? hgReadTemplateRules(hgTemplate.rules, hgTemplate.attributes)
          : null,
      hgPreview: null,
      hgPreviewError: "",
      hgRows: hgTemplate.attributes.map((hgAttribute) => ({
        ...hgAttribute,
        hgKey: ++this.hgRowSequence,
        optionsText: (hgAttribute.options || [])
          .map(({ id, label }) => `${id}=${label}`)
          .join("\n"),
        defaultText: (hgAttribute.defaultValues || []).join("\n"),
      })),
    });

  /** 首次进入先检查审核权限、解析类目；同一类目切换商品类型时只读取该类型模板。 */
  hgLoad = async (hgType) => {
    const hgCategoryID = this.props.params?.categoryId; // 只使用当前 URL 中的 ID，不读取来源列表的状态。
    const hgKnownCategory =
      this.state.hgCategory?.categoryId === hgCategoryID
        ? this.state.hgCategory
        : null; // 路由变化后不能复用上一个类目的元数据或草稿。
    const hgSequence = ++this.hgSequence; // 防止不同类目模板互相覆盖。
    this.setState({
      hgCategory: hgKnownCategory,
      hgType,
      hgTemplate: null,
      hgRows: [],
      hgRules: null,
      hgHistory: null,
      hgRevision: null,
      hgValidating: false,
      hgPreview: null,
      hgPreviewError: "",
      hgBusy: true,
      hgDirty: false,
      hgError: "",
      hgNotice: "",
    });
    try {
      if (!hgCategoryID) throw new Error("缺少类目 ID，请从类目管理列表进入");
      if (!hgKnownCategory) {
        const hgAccess = await HGMallVM.reviewAccess(); // 使用类目列表同一权限口径；管理员接口仍由服务端鉴权。
        if (hgSequence !== this.hgSequence) return;
        if (!hgAccess?.canReview)
          throw new Error(
            `需要商城审核权限 ${HG_PERMISSIONS.MALL_REVIEW} 才能管理类目属性模板`
          );
        const hgCategories = await HGCommerceVM.adminCategoryTree(); // 现有管理树有界加载，无需依赖列表页面。
        if (hgSequence !== this.hgSequence) return;
        const hgCategory = hgCategories.find(
          (hgItem) => hgItem.categoryId === hgCategoryID
        ); // 不允许为不存在或不再启用的类目编辑模板。
        if (!hgCategory)
          throw new Error("未找到启用的类目，请返回类目列表刷新后重试");
        this.setState({ hgCategory });
      }
      const hgTemplate = await HGCommerceVM.adminTemplate(hgCategoryID, hgType); // 按类目和商品类型读取最新管理版本。
      if (hgSequence === this.hgSequence) this.hgSetTemplate(hgTemplate);
    } catch (hgException) {
      if (hgSequence === this.hgSequence)
        this.setState({
          hgError: hgTemplateErrorMessage(hgException, "类目属性模板加载失败"),
        });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgBusy: false });
    }
  };

  hgUpdate = (hgKey, hgField, hgValue) =>
    this.setState((hgState) => ({
      hgDirty: true,
      hgRows: hgState.hgRows.map((hgRow) =>
        hgRow.hgKey === hgKey
          ? {
              ...hgRow,
              [hgField]: hgValue,
              ...(hgField === "kind" && hgValue === "sale"
                ? { inputType: "multi_select" }
                : {}),
            }
          : hgRow
      ),
    }));

  /** 编辑器从文本解析标准值，服务端仍负责去重、限制和版本锁。 */
  hgPayload = () =>
    this.state.hgRows.map((hgRow) => {
      const hgMulti = ["multi_select", "color_select"].includes(
        hgRow.inputType
      ); // 只在多选时启用自定义候选与数量上限。
      const hgEnum = hgMulti || hgRow.inputType === "select"; // 单选或多选才提交标准选项。
      const hgNumber = hgRow.inputType === "number"; // 最小值及最大值只用于数值属性。
      const hgLines = (hgText) =>
        hgText
          .split("\n")
          .map((hgLine) => hgLine.trim())
          .filter(Boolean);
      return {
        attributeId: hgRow.attributeId.trim(),
        name: hgRow.name.trim(),
        kind: hgRow.kind,
        inputType: hgRow.inputType,
        required: Boolean(hgRow.required),
        filterable: Boolean(hgRow.filterable),
        ...(hgRow.unit?.trim() ? { unit: hgRow.unit.trim() } : {}),
        ...(hgMulti
          ? {
              maxValues: Number(hgRow.maxValues || 1),
              allowCustom: Boolean(hgRow.allowCustom),
            }
          : {}),
        ...(!hgNumber && hgRow.maxLength
          ? { maxLength: Number(hgRow.maxLength) }
          : {}),
        ...(hgNumber && hgRow.min !== "" && hgRow.min != null
          ? { min: Number(hgRow.min) }
          : {}),
        ...(hgNumber && hgRow.max !== "" && hgRow.max != null
          ? { max: Number(hgRow.max) }
          : {}),
        ...(hgEnum
          ? {
              options: hgLines(hgRow.optionsText).map((hgLine) => {
                const hgSeparator = hgLine.indexOf("="); // 仅首个等号拆分，名称可包含等号。
                if (hgSeparator < 1)
                  throw new Error(
                    `「${hgRow.name}」的选项每行需要填写 ID=名称`
                  );
                return {
                  id: hgLine.slice(0, hgSeparator).trim(),
                  label: hgLine.slice(hgSeparator + 1).trim(),
                };
              }),
            }
          : {}),
        defaultValues: hgLines(hgRow.defaultText),
      };
    });

  hgWrite = async (hgPublish) => {
    if (
      this.state.hgBusy ||
      this.state.hgValidating ||
      !this.state.hgTemplate ||
      (hgPublish && this.state.hgDirty)
    )
      return;
    const hgSequence = ++this.hgSequence; // 同一次请求才可更新当前组件。
    const { categoryId, productType, templateVersion } = this.state.hgTemplate; // 来自平台最新读模型，不使用未确认版本。
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const hgTemplate = hgPublish
        ? await HGCommerceVM.publishTemplate(
            categoryId,
            productType,
            templateVersion
          )
        : await HGCommerceVM.saveTemplate(this.hgWriteBody());
      if (hgSequence === this.hgSequence)
        this.hgSetTemplate(
          hgTemplate,
          hgPublish
            ? "模板已发布，新商品使用此版本。"
            : "模板草稿已保存，可核对后发布。"
        );
    } catch (hgException) {
      if (hgSequence === this.hgSequence)
        this.setState({
          hgError: hgTemplateErrorMessage(
            hgException,
            hgPublish ? "模板发布失败" : "模板保存失败"
          ),
        });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgBusy: false });
    }
  };

  /** 旧版本仍可读写原内联字段；采用公共绑定后请求只提交管理规则。 */
  hgWriteBody = () => {
    const { hgTemplate, hgRules } = this.state; // 当前管理版本及编译来源。
    return {
      categoryId: hgTemplate.categoryId,
      productType: hgTemplate.productType,
      expectedVersion: hgTemplate.templateVersion,
      ...(hgRules
        ? { rules: hgTemplateBindingPayload(hgRules) }
        : { attributes: this.hgPayload() }),
    };
  };

  hgConvert = () => {
    const hgBindings = this.hgPayload().map(
      ({ options, defaultValues, ...rule }) => ({
        rule,
        optionPolicy: options?.length ? "whitelist" : "all",
        optionIds: options?.map(({ id }) => id),
        defaults: defaultValues,
      })
    ); // 历史属性 ID 若未入公共库，校验明确拒绝，可改为选择已登记属性。
    this.setState({
      hgRules: hgReadTemplateRules({ bindings: hgBindings }),
      hgDirty: true,
      hgError: "",
      hgPreview: null,
    });
  };

  /** 只校验请求时的草稿。把响应整理成展示文本，不用编译结果回填或驱动编辑器。 */
  hgValidatePreview = async () => {
    const { hgBusy, hgValidating, hgTemplate, hgRules } = this.state; // 规则对象身份随编辑更换，可判定响应是否仍对应当前草稿。
    if (hgBusy || hgValidating || !hgTemplate || !hgRules) return;
    const hgSeq = ++this.hgSequence; // 切换类目、类型或卸载后不应用本次校验结果。
    this.setState({ hgValidating: true, hgPreview: null, hgPreviewError: "" });
    let hgPreview = null; // 未收到有效属性列表时不展示编译摘要。
    let hgPreviewError = ""; // 请求或结果格式失败时只更新预览区的提示。
    try {
      const hgResult = await HGCommerceVM.validateTemplate(this.hgWriteBody()); // 保持预览 POST 的请求体、版本号和鉴权不变。
      const hgAttributes = hgResult?.attributes; // 空数组是无额外属性，缺少列表则是异常响应。
      if (!Array.isArray(hgAttributes)) {
        throw new Error("校验结果的属性列表格式异常，当前填写内容已保留。");
      }
      hgPreview = hgAttributes
        .map((hgAttribute) => {
          if (
            typeof hgAttribute?.attributeId !== "string" ||
            typeof hgAttribute.name !== "string" ||
            (hgAttribute.unit != null && typeof hgAttribute.unit !== "string") ||
            (hgAttribute.defaultValues != null && !Array.isArray(hgAttribute.defaultValues))
          ) {
            throw new Error("校验结果中的属性格式异常，当前填写内容已保留。");
          }
          const { name, attributeId, unit, defaultValues } = hgAttribute; // 只取预览摘要需要的字段，不改变输入。
          return `${name}（${attributeId}${unit ? `，单位 ${unit}` : ""}，有效默认值：${defaultValues?.join("、") || "无"}）`;
        })
        .join("；") || "无额外属性";
    } catch (hgError) {
      hgPreviewError = hgTemplateErrorMessage(hgError, "模板校验失败");
    }
    if (hgSeq !== this.hgSequence) return;
    this.setState((hgState) => ({
      hgValidating: false,
      hgPreview: hgState.hgRules === hgRules ? hgPreview : null,
      hgPreviewError: hgState.hgRules === hgRules ? hgPreviewError : "",
    }));
  };

  hgReadExtra = async (hgAction) => {
    if (this.state.hgBusy || this.state.hgValidating || !this.state.hgTemplate) return;
    const hgSeq = ++this.hgSequence; // 权威结果只应用到当前类型和类目。
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const { categoryId, productType } = this.state.hgTemplate; // 当前运维复合主键。
      const hgPatch = await hgAction(categoryId, productType);
      if (hgSeq === this.hgSequence) this.setState(hgPatch);
    } catch (hgError) {
      if (hgSeq === this.hgSequence)
        this.setState({
          hgError: hgTemplateErrorMessage(hgError, "模板读取或校验失败"),
        });
    } finally {
      if (hgSeq === this.hgSequence) this.setState({ hgBusy: false });
    }
  };

  renderHistory() {
    const { hgHistory, hgRevision, hgBusy, hgValidating } = this.state; // 版本预览不改当前编辑内容。
    const hgDisabled = hgBusy || hgValidating; // 串行请求，避免历史读取与当前草稿校验互相淘汰。
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <div className={styles.row}>
          <strong>版本历史</strong>
          <button
            type="button"
            className={styles.secondary}
            disabled={hgDisabled}
            onClick={() =>
              this.hgReadExtra(async (hgID, hgType) => ({
                hgHistory: await HGCommerceVM.templateHistory(hgID, hgType),
                hgRevision: null,
              }))
            }
          >
            读取历史
          </button>
        </div>
        {hgHistory && (
          <div className={styles.row}>
            {hgHistory.list.map((hgItem) => (
              <button
                type="button"
                className={styles.chip}
                key={hgItem.templateVersion}
                disabled={hgDisabled}
                onClick={() =>
                  this.hgReadExtra(async (hgID, hgType) => ({
                    hgRevision: await HGCommerceVM.adminTemplate(
                      hgID,
                      hgType,
                      hgItem.templateVersion
                    ),
                  }))
                }
              >
                V{hgItem.templateVersion} ·{" "}
                {hgItem.published ? "已发布" : "草稿"}
              </button>
            ))}
            {hgHistory.nextBefore > 0 && (
              <button
                className={styles.secondary}
                type="button"
                disabled={hgDisabled}
                onClick={() =>
                  this.hgReadExtra(async (hgID, hgType) => ({
                    hgHistory: await HGCommerceVM.templateHistory(
                      hgID,
                      hgType,
                      hgHistory.nextBefore
                    ),
                    hgRevision: null,
                  }))
                }
              >
                更早版本
              </button>
            )}
          </div>
        )}
        {hgRevision && (
          <p role="status" className={styles.muted}>
            V{hgRevision.templateVersion}：
            {hgRevision.attributes.map((hgAttr) => hgAttr.name).join("、") ||
              "无额外属性"}
          </p>
        )}
      </section>
    );
  }

  renderFields() {
    const { hgRules, hgTemplate, hgRows, hgType } = this.state; // 表单只依赖草稿及当前权威模板。
    if (!hgRules)
      return (
        <>
          {hgRows.map((hgRow, hgIndex) => this.renderAttribute(hgRow, hgIndex))}
          <div className={styles.row}>
            <button
              type="button"
              className={styles.secondary}
              disabled={hgRows.length >= 40}
              onClick={() =>
                this.setState((hgState) => ({
                  hgDirty: true,
                  hgRows: [
                    ...hgState.hgRows,
                    { ...hgEmptyRow, hgKey: ++this.hgRowSequence },
                  ],
                }))
              }
            >
              添加旧版内联属性
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                try {
                  this.hgConvert();
                } catch (hgError) {
                  this.setState({ hgError: hgError.message });
                }
              }}
            >
              改用公共属性库
            </button>
          </div>
        </>
      );
    return (
      <HGCommerceTemplateBindings
        hgModel={hgRules}
        hgCompiled={hgTemplate.attributes}
        hgProductType={hgType}
        hgOnChange={(hgRules) =>
          this.setState({
            hgRules,
            hgDirty: true,
            hgPreview: null,
            hgPreviewError: "",
          })
        }
      />
    );
  }

  /** 校验入口与结果位于保存表单之外，失败也不会卸载或重置公共绑定。 */
  renderPreview() {
    const { hgBusy, hgValidating, hgPreview, hgPreviewError } = this.state; // 预览状态不控制编辑字段。
    return (
      <section className={styles.stack} aria-label="继承结果预览">
        <button
          type="button"
          className={styles.secondary}
          disabled={hgBusy || hgValidating}
          onClick={this.hgValidatePreview}
        >
          校验并预览继承结果
        </button>
        {hgValidating && (
          <p className={styles.muted} role="status">
            正在校验草稿…
          </p>
        )}
        {hgPreviewError && (
          <p className={styles.error} role="alert">
            {hgPreviewError}
          </p>
        )}
        {hgPreview && (
          <p className={styles.muted} role="status">
            编译结果：{hgPreview}
          </p>
        )}
      </section>
    );
  }

  renderAttribute(hgRow, hgIndex) {
    const hgChange = (hgField) => (hgEvent) =>
      this.hgUpdate(
        hgRow.hgKey,
        hgField,
        hgEvent.target.type === "checkbox"
          ? hgEvent.target.checked
          : hgEvent.target.value
      );
    const hgMulti = ["multi_select", "color_select"].includes(hgRow.inputType); // 多选专用规则。
    const hgEnum = hgMulti || hgRow.inputType === "select"; // 枚举专用选项。
    return (
      <section
        className={`${styles.box} ${styles.stack}`}
        key={hgRow.hgKey}
        aria-label={`属性 ${hgIndex + 1}`}
      >
        <div className={`${styles.row} ${styles.split}`}>
          <strong>属性 {hgIndex + 1}</strong>
          <button
            type="button"
            className={styles.danger}
            onClick={() =>
              this.setState((hgState) => ({
                hgDirty: true,
                hgRows: hgState.hgRows.filter(
                  (hgItem) => hgItem.hgKey !== hgRow.hgKey
                ),
              }))
            }
          >
            移除
          </button>
        </div>
        <div className={styles.grid}>
          <label className={styles.field}>
            稳定属性 ID
            <input
              required
              maxLength={32}
              pattern="[A-Za-z0-9_-]+"
              value={hgRow.attributeId}
              onChange={hgChange("attributeId")}
            />
          </label>
          <label className={styles.field}>
            显示名称
            <input
              required
              maxLength={32}
              value={hgRow.name}
              onChange={hgChange("name")}
            />
          </label>
          <label className={styles.field}>
            属性用途
            <select value={hgRow.kind} onChange={hgChange("kind")}>
              {hgKinds.map(([hgValue, hgText]) => (
                <option key={hgValue} value={hgValue}>
                  {hgText}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            控件类型
            <select value={hgRow.inputType} onChange={hgChange("inputType")}>
              {hgInputs
                .filter(
                  ([hgValue]) =>
                    hgRow.kind !== "sale" ||
                    ["multi_select", "color_select"].includes(hgValue)
                )
                .map(([hgValue, hgText]) => (
                  <option key={hgValue} value={hgValue}>
                    {hgText}
                  </option>
                ))}
            </select>
          </label>
          <label className={styles.field}>
            显示单位
            <input
              maxLength={16}
              value={hgRow.unit ?? ""}
              onChange={hgChange("unit")}
            />
          </label>
          {hgMulti && (
            <label className={styles.field}>
              最多可选
              <input
                type="number"
                min="1"
                max="20"
                value={hgRow.maxValues ?? 1}
                onChange={hgChange("maxValues")}
              />
            </label>
          )}
          {hgRow.inputType === "number" ? (
            <>
              <label className={styles.field}>
                最小值
                <input
                  type="number"
                  step="any"
                  value={hgRow.min ?? ""}
                  onChange={hgChange("min")}
                />
              </label>
              <label className={styles.field}>
                最大值
                <input
                  type="number"
                  step="any"
                  value={hgRow.max ?? ""}
                  onChange={hgChange("max")}
                />
              </label>
            </>
          ) : (
            !hgEnum &&
            hgRow.inputType !== "boolean" && (
              <label className={styles.field}>
                最多字符
                <input
                  type="number"
                  min="1"
                  max="512"
                  value={hgRow.maxLength ?? 64}
                  onChange={hgChange("maxLength")}
                />
              </label>
            )
          )}
        </div>
        <div className={styles.row}>
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={Boolean(hgRow.required)}
              onChange={hgChange("required")}
            />{" "}
            必填
          </label>
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={Boolean(hgRow.filterable)}
              onChange={hgChange("filterable")}
            />{" "}
            搜索属性
          </label>
          {hgMulti && (
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={Boolean(hgRow.allowCustom)}
                onChange={hgChange("allowCustom")}
              />{" "}
              允许商家自定义
            </label>
          )}
        </div>
        <div className={styles.grid}>
          {hgEnum && (
            <label className={styles.field}>
              标准选项（每行 ID=名称）
              <textarea
                rows={3}
                placeholder={"black=黑色\nwhite=白色"}
                value={hgRow.optionsText}
                onChange={hgChange("optionsText")}
              />
            </label>
          )}
          <label className={styles.field}>
            默认值
            <textarea
              rows={3}
              value={hgRow.defaultText}
              onChange={hgChange("defaultText")}
            />
            <small>
              {hgEnum
                ? "每行一个选项 ID，例如 black"
                : hgRow.inputType === "boolean"
                ? "true 表示是，false 表示否"
                : "空白表示商家自行填写"}
            </small>
          </label>
        </div>
      </section>
    );
  }

  /** 渲染独立页标题；从列表到达时返回实际来源，直达时保留可用的站内链接。 */
  renderHeader(hgCategory) {
    return (
      <header className={styles.hero}>
        <div>
          <span className={styles.eyebrow}>发布字段配置</span>
          <h1>
            {hgCategory ? `${hgCategory.name} · 属性模板` : "类目属性模板"}
          </h1>
        </div>
        <Link
          className={styles.secondary}
          to={hgCategoryListUrl}
          onClick={(hgEvent) =>
            this.props.pageNavigator?.backFromLink(hgEvent, hgCategoryListUrl)
          }
        >
          返回
        </Link>
      </header>
    );
  }

  /** 保存和发布沿用同一编辑草稿；未保存的修改不能发布。 */
  renderForm(hgTemplate) {
    const { hgType, hgBusy, hgValidating, hgDirty, hgError } = this.state; // 校验只锁定保存、发布和重新读取，表单仍可编辑。
    return (
      <form
        className={styles.stack}
        onSubmit={(hgEvent) => {
          hgEvent.preventDefault();
          void this.hgWrite(false);
        }}
      >
        <p className={styles.muted}>
          {hgTemplate.templateVersion
            ? `V${hgTemplate.templateVersion} · ${
                hgTemplate.published ? "已发布" : "未发布"
              }`
            : "尚未创建"}
          。修改属性保存为新版本，历史版本不会改变。
        </p>
        <fieldset
          className={`${styles.fieldset} ${styles.stack}`}
          disabled={hgBusy}
        >
          {this.renderFields()}
          {hgError && (
            <p role="alert" className={styles.error}>
              {hgError}
            </p>
          )}
          <div className={styles.row}>
            <button
              type="submit"
              className={styles.primary}
              disabled={hgValidating}
            >
              保存新版本
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={
                hgValidating ||
                hgDirty ||
                hgTemplate.published ||
                !hgTemplate.templateVersion
              }
              onClick={() => this.hgWrite(true)}
            >
              发布此版本
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={hgValidating}
              onClick={() => this.hgLoad(hgType)}
            >
              重新读取
            </button>
          </div>
        </fieldset>
      </form>
    );
  }

  /** 只有当前 URL 对应的类目已解析时才显示编辑区，换路由不能短暂使用旧草稿。 */
  renderTemplate(hgCategory) {
    const { hgType, hgTemplate, hgRules, hgBusy, hgValidating, hgError, hgNotice } = this.state; // 当前商品类型、权威模板及该页异步反馈。
    return (
      <section
        className={`${styles.surface} ${styles.stack}`}
        aria-label="模板配置"
        aria-busy={hgBusy}
      >
        {hgCategory && (
          <label className={styles.field}>
            商品类型
            <select
              value={hgType}
              disabled={hgBusy || hgValidating}
              onChange={(hgEvent) => this.hgLoad(hgEvent.target.value)}
            >
              <option value="PHYSICAL">实物商品</option>
              <option value="MEMBERSHIP_CARD">会员卡</option>
            </select>
          </label>
        )}
        {hgBusy && (
          <p role="status" className={styles.muted}>
            正在处理模板…
          </p>
        )}
        {!hgTemplate && hgError && (
          <p role="alert" className={styles.error}>
            {hgError}
          </p>
        )}
        {hgNotice && (
          <p role="status" className={styles.notice}>
            {hgNotice}
          </p>
        )}
        {hgCategory && hgTemplate && this.renderForm(hgTemplate)}
        {hgCategory && hgTemplate && hgRules && this.renderPreview()}
        {hgCategory && hgTemplate && this.renderHistory()}
        {!hgTemplate && hgError && (
          <button
            type="button"
            className={styles.secondary}
            disabled={hgBusy}
            onClick={() => this.hgLoad(hgType)}
          >
            重试读取
          </button>
        )}
      </section>
    );
  }

  render() {
    const hgCategory = this.state.hgCategory; // 解析出的类目可能在路由参数更新后短暂属于上一个页面。
    const hgCurrentCategory =
      hgCategory?.categoryId === this.props.params?.categoryId
        ? hgCategory
        : null; // 只渲染与当前路由匹配的草稿。
    return (
      <main
        className={`${styles.studio} ${styles.fitContent}`}
        aria-label="类目属性模板"
      >
        {this.renderHeader(hgCurrentCategory)}
        {this.renderTemplate(hgCurrentCategory)}
      </main>
    );
  }
}

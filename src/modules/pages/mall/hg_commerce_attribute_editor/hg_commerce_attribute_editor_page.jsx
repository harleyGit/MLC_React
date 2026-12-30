import React from "react";
import HGCommerceValuePolicy from "../../../../components/hg_commerce_value_policy/hg_commerce_value_policy.jsx";
import { hgLibraryValueModes } from "../../../../components/hg_commerce_value_policy/hg_commerce_value_policy.js";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector";
import {
  hgAttributePayload,
  hgAttributeSKUType,
  hgAttributeTypeLabels,
  hgIsAttributeEnum,
  hgNewAttribute,
  hgUnitDimensions,
} from "./hg_commerce_attribute_form.js";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceVM from "../hg_commerce_vm.js";
import editor from "./hg_commerce_attribute_editor.module.css";
import HGCommerceAttributeOptions from "./hg_commerce_attribute_options.jsx";

/** 类型下拉显示中文名称，选中值仍为属性类型编码。 */
const hgAttributeTypeOptions = Object.entries(hgAttributeTypeLabels).map(
  ([value, label]) => ({ value, label })
);

/** 运维新建与编辑共用表单；编辑按 URL 中的稳定属性 ID 重新读取权威数据。 */
export default class HGCommerceAttributeEditorPage extends React.Component {
  static defaultProps = {
    selectedKey: "mall_commerce_attribute_create", // 运维壳提供当前子页，默认新建。
    location: undefined, // 路由位置；编辑必须从 search 获取 attributeId。
    onBack: undefined, // 运维壳的返回列表入口；新建成功时自动返回，缺省则留在表单。
  };

  state = {
    hgDraft: null, // 服务端回填或新建默认值，null 表示尚不可提交。
    hgGroups: [], // 公共属性分组，未读到时不可选择。
    hgLoading: true, // 首次拉取详情和分组。
    hgSaving: false, // 防止重复提交或同时编辑。
    hgMessage: "", // 保存成功提示，可继续编辑。
    hgError: "", // 失败文案，保留已填写的内容。
  };
  hgSequence = 0; // 切换路由或卸载使在途结果过期。
  hgOptionKey = 0; // 本次挂载的选项行 key，不发送到服务端。
  hgFlight = false; // 同步防重，不能假设 setState 立即生效。

  componentDidMount() {
    void this.hgLoad();
  }
  componentDidUpdate(hgPrevious) {
    if (
      hgPrevious.location?.search !== this.props.location?.search ||
      hgPrevious.selectedKey !== this.props.selectedKey
    )
      void this.hgLoad();
  }
  componentWillUnmount() {
    this.hgSequence += 1;
  }

  hgEditing = () => this.props.selectedKey === "mall_commerce_attribute_edit";
  /** 既有选项不能删除或改标识；复制生成新属性，选项 ID 只在相应属性内有意义。 */
  hgRestore = (hgItem, hgCopy = false) => ({
    ...hgNewAttribute(),
    ...hgItem,
    ...(hgCopy
      ? {
          attributeId: undefined,
          version: 0,
          name: "",
          code: "",
          enabled: true,
        }
      : {}),
    skuCapable: hgItem.skuCapable ?? hgIsAttributeEnum(hgItem.dataType),
    filterCapable: hgItem.filterCapable ?? hgItem.dataType !== "media",
    defaultValues: hgItem.defaultValues || [],
    options: (hgItem.options || []).map((hgOption) => ({
      ...hgOption,
      hgKey: ++this.hgOptionKey,
      hgPersisted: !hgCopy,
    })),
  });

  hgLoad = async () => {
    const hgSeq = ++this.hgSequence; // 只回填当前路由的字段。
    this.setState({
      hgDraft: null,
      hgLoading: true,
      hgSaving: false,
      hgError: "",
      hgMessage: "",
    });
    try {
      const hgQuery = new URLSearchParams(this.props.location?.search); // 编辑与复制都从权威详情回填。
      const hgEditing = this.hgEditing();
      const hgID = hgQuery.get(hgEditing ? "attributeId" : "copyFrom");
      if (hgEditing && !hgID) throw new Error("缺少要编辑的属性 ID");
      const [hgGroups, hgItem] = await Promise.all([
        HGCommerceVM.attributeGroups(),
        hgID ? HGCommerceVM.attributeDetail(hgID) : null,
      ]);
      if (hgSeq === this.hgSequence)
        this.setState({
          hgGroups,
          hgDraft: hgItem
            ? this.hgRestore(hgItem, !hgEditing)
            : hgNewAttribute(),
        });
    } catch (hgError) {
      if (hgSeq === this.hgSequence)
        this.setState({ hgError: hgError.message || "加载属性表单失败" });
    } finally {
      if (hgSeq === this.hgSequence) this.setState({ hgLoading: false });
    }
  };

  hgPatch = (hgPatch) =>
    this.setState(({ hgDraft }) => ({
      hgDraft: { ...hgDraft, ...hgPatch },
      hgMessage: "",
    }));

  /** 新建或复制时切换类型，只有实际改变才清理旧类型的默认值与选项。 */
  hgChangeDataType = (hgDataType) => {
    const { hgDraft } = this.state; // 下拉只在草稿加载后可操作。
    if (hgDataType === hgDraft.dataType) return;
    const hgMeasurement = hgDataType === "measurement"; // 计量类型从长度与毫米开始。
    this.hgPatch({
      dataType: hgDataType,
      unitDimension: hgMeasurement ? "length" : "",
      defaultUnit: hgMeasurement ? "mm" : "",
      options: [],
      defaultValues: [],
      valuePolicy: undefined,
      skuCapable: hgIsAttributeEnum(hgDataType) && hgDraft.skuCapable,
      filterCapable: hgDataType !== "media",
    });
  };

  hgSetOption = (hgKey, hgPatch) =>
    this.setState(({ hgDraft }) => {
      const hgOptions = hgDraft.options.map((hgRow) =>
        hgRow.hgKey === hgKey ? { ...hgRow, ...hgPatch } : hgRow
      ); // 仅更新当前行。
      return {
        hgDraft: {
          ...hgDraft,
          options: hgOptions,
          defaultValues: hgDraft.defaultValues.filter((hgID) =>
            hgOptions.some((hgRow) => hgRow.id === hgID && hgRow.enabled)
          ),
        },
      };
    });

  hgAddOption = () => {
    const hgKey = ++this.hgOptionKey; // 允许同时编辑多条尚无 ID 的选项。
    this.setState(({ hgDraft }) => ({
      hgDraft: {
        ...hgDraft,
        options: [
          ...hgDraft.options,
          { id: "", label: "", hex: "", enabled: true, hgKey },
        ],
      },
    }));
  };

  hgSetDefaults = (hgID, hgChecked) =>
    this.setState(({ hgDraft }) => ({
      hgDraft: {
        ...hgDraft,
        defaultValues: hgChecked
          ? [...hgDraft.defaultValues, hgID]
          : hgDraft.defaultValues.filter((hgValue) => hgValue !== hgID),
      },
    }));

  /** 数组顺序就是字典排序；上下移动不改变稳定选项 ID。 */
  hgMoveOption = (hgIndex, hgOffset) =>
    this.setState(({ hgDraft }) => {
      const hgNext = hgIndex + hgOffset;
      if (hgNext < 0 || hgNext >= hgDraft.options.length) return null;
      const hgOptions = [...hgDraft.options];
      [hgOptions[hgIndex], hgOptions[hgNext]] = [
        hgOptions[hgNext],
        hgOptions[hgIndex],
      ];
      return { hgDraft: { ...hgDraft, options: hgOptions } };
    });

  /** 操作员可核对并复用实际请求结构；不包含本地行 key 或选项引用统计。 */
  hgCopyPreview = async () => {
    const hgSeq = this.hgSequence;
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(hgAttributePayload(this.state.hgDraft), null, 2)
      );
      if (hgSeq === this.hgSequence)
        this.setState({ hgMessage: "已复制属性配置 JSON。", hgError: "" });
    } catch {
      if (hgSeq === this.hgSequence)
        this.setState({
          hgError: "无法访问剪贴板，可直接选择并复制预览区内容。",
        });
    }
  };

  /** 物理创建只发生一次；没有响应时再次提交相同编码，由服务端核对正文。 */
  hgSubmit = async (hgEvent) => {
    hgEvent.preventDefault();
    const { hgDraft, hgGroups } = this.state; // 提交快照及分组字典；草稿为空时不提交。
    if (this.hgFlight || !hgDraft) return;
    // 下拉按钮没有原生 required 约束，在提交时保留分组必填校验。
    if (!hgGroups.length || !hgDraft.groupCode) {
      this.setState({
        hgMessage: "",
        hgError: hgGroups.length ? "请选择属性分组。" : "暂无可用属性分组。",
      });
      return;
    }
    this.hgFlight = true;
    const hgSeq = this.hgSequence; // 保存只回填当前编辑页。
    this.setState({ hgSaving: true, hgError: "", hgMessage: "" });
    try {
      // 有 ID 即进入版本化编辑，即使仍留在新建路由。
      const hgResult = await HGCommerceVM.saveAttribute(
        hgAttributePayload(hgDraft),
        Boolean(hgDraft.attributeId)
      );
      if (hgSeq === this.hgSequence) {
        if (!hgDraft.attributeId && this.props.onBack) this.props.onBack();
        else
          this.setState({
            hgDraft: this.hgRestore(hgResult),
            hgMessage: "商品属性已保存。",
          });
      }
    } catch (hgError) {
      if (hgSeq === this.hgSequence)
        this.setState({
          hgError:
            hgError.code === 1401012
              ? "当前模板仍使用此销售规格。请先调整草稿和已发布模板，再关闭 SKU 能力。"
              : hgError.message || "保存商品属性失败",
        });
    } finally {
      this.hgFlight = false;
      if (hgSeq === this.hgSequence) this.setState({ hgSaving: false });
    }
  };

  /** 渲染属性定义，分组与类型使用字典编码作为受控值。 */
  renderDefinition(hgDraft) {
    const { hgGroups, hgSaving } = this.state; // 服务端分组字典及保存期间的禁用状态。
    const hgFixed = Boolean(hgDraft.attributeId); // ID、编码、类型和量纲创建后不可改作其它语义。
    const hgDimensions = hgUnitDimensions[hgDraft.unitDimension]; // 缺省非计量，无单位选项。
    const hgGroupOptions = hgGroups.map(({ code, name }) => ({
      value: code, // 保存请求使用的分组编码。
      label: name, // 服务端配置的展示名称。
    }));
    const hgHasGroups = hgGroupOptions.length > 0; // 字典为空时显示原因并禁用分组下拉。
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <h2>属性定义</h2>
        <div className={styles.grid}>
          <label className={styles.field}>
            名称
            <input
              required
              maxLength={32}
              value={hgDraft.name}
              onChange={(e) => this.hgPatch({ name: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            编码
            <input
              required
              pattern="[a-z][a-z0-9_]{0,31}"
              maxLength={32}
              readOnly={hgFixed}
              value={hgDraft.code}
              onChange={(e) => this.hgPatch({ code: e.target.value })}
            />
            <small>小写字母开头，可含数字和下划线。</small>
          </label>
          <div className={styles.field}>
            <label htmlFor="hg-attribute-editor-group">分组</label>
            <HGDropdownSelector
              id="hg-attribute-editor-group"
              options={hgGroupOptions}
              value={hgHasGroups ? hgDraft.groupCode : ""}
              placeholder={hgHasGroups ? "请选择分组" : "暂无可用分组"}
              disabled={!hgHasGroups || hgSaving}
              onChange={(hgGroupCode) => {
                if (hgGroupCode !== hgDraft.groupCode)
                  this.hgPatch({ groupCode: hgGroupCode });
              }}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="hg-attribute-editor-type">类型</label>
            <HGDropdownSelector
              id="hg-attribute-editor-type"
              options={hgAttributeTypeOptions}
              value={hgDraft.dataType}
              disabled={hgFixed || hgSaving}
              onChange={this.hgChangeDataType}
            />
          </div>
          {hgDimensions && (
            <>
              <label className={styles.field}>
                量纲
                <select
                  disabled={hgFixed}
                  value={hgDraft.unitDimension}
                  onChange={(e) =>
                    this.hgPatch({
                      unitDimension: e.target.value,
                      defaultUnit: hgUnitDimensions[e.target.value].units[0],
                      defaultValues: [],
                      valuePolicy: hgDraft.valuePolicy ? { mode: hgDraft.valuePolicy.mode } : undefined,
                    })
                  }
                >
                  {Object.entries(hgUnitDimensions).map(([hgID, hgInfo]) => (
                    <option key={hgID} value={hgID}>
                      {hgInfo.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                默认单位
                <select
                  value={hgDraft.defaultUnit}
                  onChange={(e) =>
                    this.hgPatch({ defaultUnit: e.target.value })
                  }
                >
                  {hgDimensions.units.map((hgUnit) => (
                    <option key={hgUnit}>{hgUnit}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={hgDraft.enabled}
              onChange={(e) => this.hgPatch({ enabled: e.target.checked })}
            />{" "}
            启用
          </label>
        </div>
        <label className={styles.field}>
          说明
          <textarea
            rows={2}
            maxLength={512}
            value={hgDraft.description}
            onChange={(e) => this.hgPatch({ description: e.target.value })}
          />
        </label>
      </section>
    );
  }

  /** 这里只维护可用能力；具体角色、公开性和必填规则由类目决定。 */
  renderCapabilities(hgDraft) {
    const hgSKUType = hgAttributeSKUType(hgDraft.dataType, hgDraft.valuePolicy); // 计量须先启用类型化输入。
    const hgMedia = hgDraft.dataType === "media";
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <h2>属性能力</h2>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            disabled={!hgSKUType}
            checked={hgSKUType && hgDraft.skuCapable}
            onChange={(e) => this.hgPatch({ skuCapable: e.target.checked })}
          />{" "}
          允许作为 SKU 销售规格
        </label>
        {!hgSKUType && <small>枚举、标准引用和启用类型化输入的计量属性可以成为 SKU 维度。</small>}
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            disabled={hgMedia}
            checked={!hgMedia && hgDraft.filterCapable}
            onChange={(e) => this.hgPatch({ filterCapable: e.target.checked })}
          />{" "}
          允许用于商城搜索筛选
        </label>
        <small>
          启用能力后，可在各类目模板分别配置实际用途。停售或停用不会改写已发布商品。
        </small>
      </section>
    );
  }

  renderDefaults(hgDraft) {
    if (hgIsAttributeEnum(hgDraft.dataType))
      return (
        <HGCommerceAttributeOptions
          hgOptions={hgDraft.options}
          hgDefaults={hgDraft.defaultValues}
          hgOnAdd={this.hgAddOption}
          hgOnEdit={this.hgSetOption}
          hgOnDefault={this.hgSetDefaults}
          hgOnMove={this.hgMoveOption}
          hgOnRemove={(hgRow) =>
            this.hgPatch({
              options: hgDraft.options.filter(
                (hgItem) => hgItem.hgKey !== hgRow.hgKey
              ),
              defaultValues: hgDraft.defaultValues.filter(
                (hgID) => hgID !== hgRow.id
              ),
            })
          }
        />
      );
    if (hgDraft.dataType === "media")
      return (
        <p className={styles.muted}>
          图片由商家选择本人本商品图片，不允许平台预设跨商品媒体。
        </p>
      );
    const hgValue = hgDraft.defaultValues[0] || ""; // 空表示没有默认值，不会替商家锁定字段。
    const hgChange = (e) =>
      this.hgPatch({ defaultValues: e.target.value ? [e.target.value] : [] });
    return (
      <label className={styles.field}>
        默认值（可修改）
        {hgDraft.dataType === "boolean" ? (
          <select value={hgValue} onChange={hgChange}>
            <option value="">不预填</option>
            <option value="true">是</option>
            <option value="false">否</option>
          </select>
        ) : (
          <input
            type={hgDraft.dataType === "date" ? "date" : "text"}
            maxLength={512}
            value={hgValue}
            placeholder={
              hgDraft.dataType === "measurement"
                ? `例如 2 ${hgDraft.defaultUnit}`
                : undefined
            }
            onChange={hgChange}
          />
        )}
        <small>
          设置后用于新模板预填；管理员可改模板默认，商家可改实际填写内容。
        </small>
      </label>
    );
  }

  /** 公共属性定义模式和能力，类目再决定是否及如何开放给商家。 */
  renderValuePolicy(hgDraft, hgSaving) {
    return (
      <section className={`${styles.box} ${styles.stack}`}>
        <h2>属性取值</h2>
        <HGCommerceValuePolicy
          hgId="hg-library-value-policy"
          hgPolicy={hgDraft.valuePolicy}
          hgModes={hgLibraryValueModes(hgDraft.dataType)}
          hgUnits={hgUnitDimensions[hgDraft.unitDimension]?.units}
          hgDefaultLabel={hgDraft.valuePolicy ? "" : "沿用字典原有规则"}
          hgStyles={styles}
          hgDisabled={hgSaving}
          hgOnChange={(valuePolicy) => this.hgPatch({ valuePolicy })}
        />
      </section>
    );
  }

  renderForm() {
    const { hgDraft, hgSaving } = this.state; // 最新输入与服务端写入状态。
    if (!hgDraft) return null;
    return (
      <form
        className={`${styles.surface} ${styles.stack}`}
        onSubmit={this.hgSubmit}
      >
        <fieldset
          className={`${styles.fieldset} ${styles.stack}`}
          disabled={hgSaving}
        >
          <div className={editor.workspace}>
            <div className={styles.stack}>
              {this.renderDefinition(hgDraft)}
              {this.renderCapabilities(hgDraft)}
              {this.renderValuePolicy(hgDraft, hgSaving)}
              {this.renderDefaults(hgDraft)}
            </div>
            {this.renderPreview(hgDraft)}
          </div>
          <div className={styles.row}>
            <button type="submit" className={styles.primary}>
              {hgSaving ? "保存中…" : "保存属性"}
            </button>
            {this.props.onBack && (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => this.props.onBack()}
              >
                返回属性库
              </button>
            )}
          </div>
        </fieldset>
      </form>
    );
  }

  renderPreview(hgDraft) {
    const hgPayload = hgAttributePayload(hgDraft); // 与保存的字段取舍一致，预览不会发请求。
    return (
      <aside
        className={`${styles.box} ${styles.stack} ${editor.preview}`}
        aria-label="属性配置预览"
      >
        <h2>配置预览</h2>
        <strong>
          {hgDraft.name || "未命名属性"} · {hgDraft.code || "未设置编码"}
        </strong>
        <p className={styles.muted}>
          {hgAttributeTypeLabels[hgDraft.dataType]} · SKU{" "}
          {hgPayload.skuCapable ? "允许" : "不允许"} · 筛选{" "}
          {hgPayload.filterCapable ? "允许" : "不允许"}
        </p>
        <details>
          <summary>查看请求 JSON</summary>
          <pre>{JSON.stringify(hgPayload, null, 2)}</pre>
        </details>
        <button
          type="button"
          className={styles.secondary}
          onClick={this.hgCopyPreview}
        >
          复制配置 JSON
        </button>
      </aside>
    );
  }

  render() {
    const { hgLoading, hgMessage, hgError } = this.state; // 页面级反馈；保存期间由表单 fieldset 禁用，不再单独禁用导航。
    return (
      <main className={`${styles.studio} ${styles.fitContent}`} aria-label="商品属性表单">
        <header className={`${styles.hero} ${editor.editorHeader}`}>
          <div>
            <span className={styles.eyebrow}>商品属性库</span>
            <h1>{this.hgEditing() ? "编辑属性" : "新建属性"}</h1>
          </div>
        </header>
        {hgLoading && (
          <p role="status" className={styles.muted}>
            正在读取属性资料…
          </p>
        )}
        {hgError && (
          <p role="alert" className={styles.error}>
            {hgError}
          </p>
        )}
        {!hgLoading && !this.state.hgDraft && hgError && (
          <button
            type="button"
            className={styles.secondary}
            onClick={this.hgLoad}
          >
            重新读取
          </button>
        )}
        {hgMessage && (
          <p role="status" className={styles.notice}>
            {hgMessage}
          </p>
        )}
        {this.renderForm()}
      </main>
    );
  }
}

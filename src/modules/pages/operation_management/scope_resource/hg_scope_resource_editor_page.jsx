import React, { Component } from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import HGLoading from "../../../../components/hg_loading/hg_loading";
import HGPageHeaderPage from "../../../../components/hg_page_header/hg_page_header_page";
import { hgMessage } from "../../../../components/hg_message/hg_message_page";
import HGScopeResourceVM, { HG_SCOPE_RESOURCE_KINDS } from "./hg_scope_resource_vm";
import styles from "./hg_scope_resource.module.css";

/**
 * @typedef {Object} HGScopeResourceDraft
 * @property {string} scopeType 已启用的业务编码；空表示尚未选择。
 * @property {string} name 资源显示名称；去首尾空格后最多 128 个字符。
 * @property {string} ownerUserId 创作者本人的业务 ID，其它类型为空。
 * @property {string} code 环境/区域的稳定编码，其它类型为空。
 * @property {string} organizationId 项目/频道的可选组织 ID，空表示无关联。
 */

/** @returns {HGScopeResourceDraft} 干净草稿，切换类型后不保留已不适用的元数据。 */
const hgNewDraft = (hgType = "", hgName = "") => ({
  scopeType: hgType, name: hgName, ownerUserId: "", code: "", organizationId: "",
});

const hgCodePattern = /^[a-z][a-z0-9_-]{0,31}$/; // 与 Go 创建规则一致，唯一性由服务端判定。
const hgMetadataFields = Object.freeze({
  ownerUserId: { label: "本人用户 ID", hint: "只能为本人创建创作者空间。", max: 64, required: true },
  code: { label: "稳定编码", hint: "小写字母开头，可用数字、下划线和连字符，最多 32 字符。", max: 32, required: true },
  organizationId: { label: "所属组织 ID（选填）", hint: "填写已启用的业务组织 ID；留空表示不关联组织。", max: 64, required: false },
}); // 类型对应的扩展输入；编辑时只回填，不允许转移归属或改变物理编码。

/** 添加和编辑共用表单；编辑对象以 URL 和服务端详情为准。 */
export default class HGScopeResourceEditorPage extends Component {
  static defaultProps = {
    selectedKey: "role_scope_resource_create", // 运维导航传入页面模式，直接挂载时默认为新建。
    location: undefined, // 编辑时必须用 search 中的类型和 ID 定位。
    onBack: undefined, // 由运维壳回到上一级资源目录。
  };
  state = {
    hgDraft: null, // 加载成功后为独立的表单草稿；加载失败时不可提交。
    hgDetail: null, // 编辑时的服务端详情，保留原名用于并发保护；新建时为空。
    hgTypes: [], // 新建可选的已启用类型；编辑不读取字典。
    hgLoading: true, // 正在读取类型或编辑详情。
    hgLoadError: "", // 读取错误，非空时只提供重试和返回。
    hgSaving: false, // 提交请求在途，禁止重复保存。
    hgSaveError: "", // 校验或提交错误；保留草稿。
  };
  hgReadRequest = null; // 路由变化或卸载时取消，不回填旧对象。
  hgWriteRequest = null; // 同一表单的保存锁和取消信号。

  componentDidMount() { void this.hgLoad(); }

  componentDidUpdate(hgPrevious) {
    if (hgPrevious.selectedKey !== this.props.selectedKey || hgPrevious.location?.search !== this.props.location?.search) {
      void this.hgLoad();
    }
  }

  componentWillUnmount() {
    this.hgReadRequest?.abort();
    this.hgWriteRequest?.abort();
  }

  hgIsEditing = () => this.props.selectedKey === "role_scope_resource_edit";

  /** 编辑读取资源详情，新建只读取可创建的类型。 */
  hgLoad = async () => {
    this.hgReadRequest?.abort();
    this.hgWriteRequest?.abort();
    this.hgWriteRequest = null;
    const hgRequest = new AbortController(); // 仅本次读取可以设置表单。
    this.hgReadRequest = hgRequest;
    this.setState({ hgDraft: null, hgDetail: null, hgTypes: [], hgLoading: true, hgLoadError: "", hgSaving: false, hgSaveError: "" });
    const hgParams = new URLSearchParams(this.props.location?.search); // 只携带业务对象标识，不从历史状态接受详情。
    const hgType = hgParams.get("scopeType") || ""; // 新建时是可选预选项，编辑时是主键的一部分。
    try {
      if (this.hgIsEditing()) {
        const hgItem = await HGScopeResourceVM.detail(hgType, hgParams.get("scopeId") || "", hgRequest.signal); // 权威回填数据与原名。
        if (!hgRequest.signal.aborted) this.setState({
          hgDetail: hgItem, hgDraft: {
            ...hgNewDraft(hgItem.scopeType, hgItem.name),
            ownerUserId: hgItem.ownerUserId || "",
            code: hgItem.code || "",
            organizationId: hgItem.organizationId || "",
          },
        });
      } else {
        const hgTypes = await HGScopeResourceVM.createTypes(hgRequest.signal); // 只返回已启用的业务类型。
        const hgInitialType = hgTypes.some((hgItem) => hgItem.code === hgType) ? hgType : ""; // 不预填停用或只读类型。
        if (!hgRequest.signal.aborted) this.setState({ hgTypes, hgDraft: hgNewDraft(hgInitialType) });
      }
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgLoadError: hgError?.message || "作用域资源表单加载失败" });
    } finally {
      if (!hgRequest.signal.aborted) this.setState({ hgLoading: false });
    }
  };

  hgChange = (hgField, hgValue) => this.setState(({ hgDraft }) => ({
    hgDraft: hgDraft && (hgField === "scopeType" ? hgNewDraft(hgValue, hgDraft.name) : { ...hgDraft, [hgField]: hgValue }),
    hgSaveError: "",
  }));

  /** 校验并构建创建协议：不携带 ID、状态或其它类型的元数据。 */
  hgCreatePayload(hgDraft, hgName) {
    const hgKind = HG_SCOPE_RESOURCE_KINDS[hgDraft.scopeType]; // 类型只接受服务端已启用的白名单编码。
    if (!hgKind || !this.state.hgTypes.some((hgItem) => hgItem.code === hgDraft.scopeType)) {
      throw new Error("请选择已启用的作用域类型");
    }
    const hgField = hgKind.field; // 有些类型只需要名称。
    const hgValue = hgField ? hgDraft[hgField].trim() : ""; // 只读取当前类型的元数据。
    if (hgField === "ownerUserId" && (!hgValue || [...hgValue].length > 64)) throw new Error("请填写有效的本人用户 ID");
    if (hgField === "code" && !hgCodePattern.test(hgValue)) throw new Error("请填写有效的稳定编码");
    if (hgField === "organizationId" && [...hgValue].length > 64) throw new Error("所属组织 ID 最多 64 个字符");
    return { scopeType: hgDraft.scopeType, name: hgName, ...(hgField && hgValue ? { [hgField]: hgValue } : {}) };
  }

  /** 保存期间不可重复提交；编辑发送原名，不能用旧详情覆盖他人修改。 */
  hgSubmit = async (hgEvent) => {
    hgEvent.preventDefault();
    const { hgDraft, hgDetail, hgLoading } = this.state; // 当前草稿与编辑时加载的权威详情。
    if (!hgDraft || hgLoading || this.hgWriteRequest || (this.hgIsEditing() && hgDetail?.status !== 1)) return;
    const hgName = hgDraft.name.trim(); // 名称长度按 Unicode 字符校验，与后端一致。
    if (!hgName || [...hgName].length > 128) {
      this.setState({ hgSaveError: "请填写 1–128 个字符的资源名称" });
      return;
    }
    let hgPayload; // 只有新建会构造完整创建请求。
    if (!hgDetail) {
      try {
        hgPayload = this.hgCreatePayload(hgDraft, hgName);
      } catch (hgError) {
        this.setState({ hgSaveError: hgError.message });
        return;
      }
    }
    const hgRequest = new AbortController(); // 查询和写入独立取消，不自动重试写操作。
    this.hgWriteRequest = hgRequest;
    this.setState({ hgSaving: true, hgSaveError: "" });
    try {
      if (hgDetail) await HGScopeResourceVM.update(hgDetail, hgName, hgRequest.signal);
      else await HGScopeResourceVM.create(hgPayload, hgRequest.signal);
      if (!hgRequest.signal.aborted) {
        hgMessage.success(hgDetail ? "资源名称已更新" : "业务资源已创建");
        if (this.props.onBack) this.props.onBack();
        else void this.hgLoad();
      }
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgSaveError: hgError?.message || "未确认保存结果，请刷新后核对" });
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgWriteRequest = null;
        this.setState({ hgSaving: false });
      }
    }
  };

  renderTypeField(hgDraft) {
    if (this.hgIsEditing()) return (
      <label className={styles.field}>作用域类型
        <input className={styles.control} value={HG_SCOPE_RESOURCE_KINDS[hgDraft.scopeType]?.label || hgDraft.scopeType} readOnly />
      </label>
    );
    return (
      <label className={styles.field}>作用域类型
        <select className={styles.control} required value={hgDraft.scopeType}
          onChange={(hgEvent) => this.hgChange("scopeType", hgEvent.target.value)}>
          <option value="">请选择类型</option>
          {this.state.hgTypes.map((hgType) => <option key={hgType.code} value={hgType.code}>{hgType.name}</option>)}
        </select>
      </label>
    );
  }

  renderMetadata(hgDraft) {
    const hgField = HG_SCOPE_RESOURCE_KINDS[hgDraft.scopeType]?.field; // 业务类型决定是否展示补充字段。
    const hgConfig = hgMetadataFields[hgField]; // 字段标题、校验提示与必填规则。
    if (!hgConfig) return null;
    const hgEditing = this.hgIsEditing(); // 编辑时回填的业务索引只读。
    const hgValue = hgDraft[hgField] || (hgEditing ? (hgField === "ownerUserId" ? "仅本人可见" : "未关联") : "");
    return (
      <label className={styles.field}>{hgConfig.label}
        <input className={styles.control} value={hgValue} autoComplete="off"
          maxLength={hgConfig.max} required={!hgEditing && hgConfig.required} readOnly={hgEditing}
          onChange={(hgEvent) => this.hgChange(hgField, hgEvent.target.value)} />
        <small className={styles.muted}>{hgEditing ? "创建时确定，当前不可更改。" : hgConfig.hint}</small>
      </label>
    );
  }

  renderForm() {
    const { hgDraft, hgDetail, hgTypes, hgSaving, hgSaveError } = this.state; // 完整回填后才出现表单。
    if (!hgDraft) return null;
    const hgEditing = Boolean(hgDetail); // 新建没有业务 ID，编辑时不允许替换。
    const hgReadOnly = hgDetail?.status === 0; // 停用详情可读，但不可通过修改恢复状态。
    return (
      <HGCardPage title="资源信息" className={styles.formCard}>
        <form onSubmit={this.hgSubmit}>
          <fieldset className={styles.fields} disabled={hgSaving || hgReadOnly}>
            {this.renderTypeField(hgDraft)}
            <label className={styles.field}>资源名称
              <input className={styles.control} required maxLength={256} placeholder="例如：运营数据频道"
                value={hgDraft.name} onChange={(hgEvent) => this.hgChange("name", hgEvent.target.value)} />
              <small className={styles.muted}>用于列表和分配角色时展示，最多 128 个字符。</small>
            </label>
            {this.renderMetadata(hgDraft)}
            {hgDetail && <label className={styles.field}>资源 ID
              <input className={`${styles.control} ${styles.resourceID}`} value={hgDetail.id} readOnly />
            </label>}
          </fieldset>
          {!hgEditing && hgTypes.length === 0 && <p className={styles.inlineNotice} role="status">暂无已启用的业务类型，请先在「作用域类型」中启用对应类型。</p>}
          {hgReadOnly && <p className={styles.inlineNotice} role="status">此资源已停用，仅供查看。</p>}
          {hgSaveError && (
            <div className={styles.actions}>
              <p className={styles.error} role="alert">{hgSaveError}</p>
              {hgEditing && <HGButtonPage appearance="link" disabled={hgSaving} onClick={this.hgLoad}>重新加载详情</HGButtonPage>}
            </div>
          )}
          <div className={styles.formActions}>
            {this.props.onBack && <HGButtonPage disabled={hgSaving} onClick={this.props.onBack}>{hgReadOnly ? "返回" : "取消"}</HGButtonPage>}
            {!hgReadOnly && <HGButtonPage type="primary" htmlType="submit" loading={hgSaving} disabled={!hgEditing && hgTypes.length === 0}>
              {hgEditing ? "保存修改" : "创建资源"}
            </HGButtonPage>}
          </div>
        </form>
      </HGCardPage>
    );
  }

  renderGuide() {
    const hgEditing = this.hgIsEditing(); // 指引只说明当前操作会改变什么。
    return (
      <aside className={styles.guide} aria-labelledby="hg-scope-resource-guide">
        <span className={styles.eyebrow}>作用域资源 · IAM</span>
        <h2 id="hg-scope-resource-guide">{hgEditing ? "编辑范围" : "创建后如何使用"}</h2>
        <p>{hgEditing
          ? "此处仅修改显示名称。资源 ID、作用域类型和归属不会改变，已有授权继续指向同一对象。"
          : "保存时同步创建业务实体和 IAM 授权资源。之后可在分配角色时选择该资源，不会自动授予任何人权限。"}</p>
        <p>{hgEditing ? "要让该资源退出授权候选，请从列表删除（停用）。" : "店铺须走商城入驻流程，不能在此创建。"}</p>
      </aside>
    );
  }

  render() {
    const { hgLoading, hgLoadError, hgSaving } = this.state; // 加载和保存状态决定返回及重试控件。
    return (
      <section className={styles.page}>
        <HGPageHeaderPage title={this.hgIsEditing() ? "编辑作用域资源" : "添加作用域资源"}
          description={this.hgIsEditing() ? "核对资源详情并更新显示名称。" : "创建业务实体，并将其加入 IAM 授权资源目录。"}
          extra={this.props.onBack && <HGButtonPage disabled={hgSaving} onClick={this.props.onBack}>返回列表</HGButtonPage>} />
        {hgLoading && <HGLoading text="正在读取资源表单…" />}
        {hgLoadError && <div className={styles.inlineNotice} role="alert">
          {hgLoadError} <HGButtonPage appearance="link" onClick={this.hgLoad}>重试</HGButtonPage>
        </div>}
        {!hgLoading && !hgLoadError && <div className={styles.editorGrid}>
          {this.renderForm()}
          {this.renderGuide()}
        </div>}
      </section>
    );
  }
}

import React, { Component } from "react";
import HGButtonPage from "../../../../../components/hg_button/hg_button_page";
import HGDropdownSelector from "../../../../../components/hg_dropdown_selector/hg_dropdown_selector";
import { hgMessage } from "../../../../../components/hg_message/hg_message_page";
import HGSelectPage from "../../../../../components/hg_select/hg_select_page";
import styles from "./hg_media_scenes.module.css";
import HGMediaScenesVM, {
  HG_SCENE_CUSTOM_PREFIX,
  HG_SCENE_MIB,
  HG_SCENE_MODULES,
  hgScenePurposeSuffix,
} from "./hg_media_scenes_vm";

const hgNewForm = Object.freeze({
  purpose: "", // 新建时填写后缀，编辑时展示完整的原始编码。
  label: "", // 场景名称，初始未填写。
  module: "", // 初始未选择模块；编辑时不可改。
  mimes: Object.freeze([]), // 受控多选的 MIME 值，初始未选择。
  maxMiB: "", // 以 MiB 输入；未填写时不允许保存。
  enabled: true, // 新建场景默认启用。
});

/** 新建和编辑共用表单；编辑只从详情接口回填，不依赖过时的列表记录。 */
export default class HGMediaSceneEditorPage extends Component {
  static defaultProps = {
    location: undefined, // 运维路由注入；无 purpose 查询参数时进入新建模式。
    onBack: undefined, // 运维布局注入，保存成功或取消时返回分类列表。
  };

  state = {
    form: hgNewForm, // 受控表单，通过复制更新，不修改默认对象。
    storagePlan: null, // 编辑时展示服务端受控规划；新建时无已保存的规划。
    rules: null, // 从后端读取的 MIME 规则，null 表示表单未就绪。
    usingLegacyRules: false, // 只有旧后端未注册 /rules 时为 true。
    version: 0, // 0 表示未加载版本或新建，编辑只能提交回填版本。
    loadedPurpose: "", // 已回填详情的编码，防止 URL 变化时误用旧记录。
    loading: true, // 正在获取规则或回填详情。
    saving: false, // 正在保存，禁止重复提交。
    error: "", // 查询或保存失败文案。
  };
  hgMounted = false; // 卸载后不回写或跳转。
  hgDetailRequest = null; // 当前详情请求，切换编码或离开时取消。

  getPurpose = (props) =>
    new URLSearchParams(props.location?.search).get("purpose") || "";

  componentDidMount() {
    this.hgMounted = true;
    this.load(this.getPurpose(this.props));
  }

  componentDidUpdate(prevProps) {
    const purpose = this.getPurpose(this.props); // 当前路由唯一的编辑目标。
    if (purpose !== this.getPurpose(prevProps)) this.load(purpose);
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgDetailRequest?.abort();
  }

  load = async (purpose) => {
    this.hgDetailRequest?.abort();
    this.setState({
      form: hgNewForm,
      storagePlan: null,
      rules: null,
      usingLegacyRules: false,
      version: 0,
      loadedPurpose: "",
      loading: true,
      saving: false,
      error: "",
    });
    const request = new AbortController(); // 仅本次规则和详情可填充当前表单。
    this.hgDetailRequest = request;
    try {
      const [response, item] = await Promise.all([
        HGMediaScenesVM.getRules(purpose, request.signal),
        purpose ? HGMediaScenesVM.getDetail(purpose, request.signal) : null,
      ]);
      if (request.signal.aborted) return;
      const usingLegacyRules = response === null; // 保持新后端规则优先。
      const rules = response ?? HGMediaScenesVM.getLegacyRules(item);
      if (rules.length === 0)
        throw new Error("旧后端无可用兼容类型，请重启后重新加载");
      if (!item) this.setState({ rules, usingLegacyRules });
      else
        this.setState({
          rules,
          usingLegacyRules,
          form: {
            purpose: item.value,
            label: item.label,
            module: item.module,
            mimes: [...item.mimes],
            maxMiB: String(item.max / HG_SCENE_MIB),
            enabled: item.enabled,
          },
          storagePlan: { bucket: item.bucket, prefix: item.object_prefix },
          version: item.config_version,
          loadedPurpose: purpose,
        });
    } catch (error) {
      if (!request.signal.aborted)
        this.setState({ error: error.message || "场景表单加载失败" });
    } finally {
      if (!request.signal.aborted) this.setState({ loading: false });
    }
  };

  change = (field, value) =>
    this.setState(({ form }) => ({ form: { ...form, [field]: value } }));

  save = async (event) => {
    event.preventDefault();
    const { form, version, loadedPurpose, saving, loading, rules } = this.state;
    const purpose = this.getPurpose(this.props); // 空值表示新建，非空时必须先完成详情回填。
    if (
      saving ||
      loading ||
      !rules ||
      (purpose && (loadedPurpose !== purpose || version < 1))
    )
      return;
    this.setState({ saving: true, error: "" });
    try {
      await HGMediaScenesVM.save(form, version, rules);
      if (this.hgMounted && purpose === this.getPurpose(this.props)) {
        hgMessage.success("文件场景已保存");
        this.props.onBack?.();
      }
    } catch (error) {
      if (this.hgMounted && purpose === this.getPurpose(this.props))
        this.setState({
          error: error.message || "保存结果未确认，请返回列表查询",
        });
    } finally {
      if (this.hgMounted && purpose === this.getPurpose(this.props))
        this.setState({ saving: false });
    }
  };

  /** 内置编码原样展示；新建时显示固定前缀，支持粘贴完整自定义编码。 */
  renderPurposeField(editing, purpose) {
    if (editing)
      return (
        <label>
          场景编码 <input className={styles.input} value={purpose} readOnly />
        </label>
      );
    return (
      <label>
        场景编码
        <span className={styles.codeField}>
          <span className={styles.codePrefix}>{HG_SCENE_CUSTOM_PREFIX}</span>
          <input
            className={styles.input}
            value={purpose}
            required
            maxLength={32}
            placeholder="例如 campaign_image"
            aria-describedby="hg-scene-code-hint"
            onChange={(event) =>
              this.change("purpose", hgScenePurposeSuffix(event.target.value))
            }
          />
        </span>
        <small id="hg-scene-code-hint">
          系统自动添加前缀，后缀填写 1～25 位小写字母、数字或下划线。
        </small>
      </label>
    );
  }

  /** 服务端规则生成完整选项；仍保留已失效的选中项供用户移除，不允许重新加入。 */
  renderMIMEField(mimes, rules, saving) {
    const allowed = new Set(rules.map((rule) => rule.mime_type)); // 当前可添加的类型。
    // 中文名和大小仅用于展示，选中与提交仍使用 MIME；旧接口无中文名时显示 MIME。
    const options = rules.map(({ mime_type, label, max }) => ({
      value: mime_type,
      label: `${label ?? mime_type}（≤ ${max / HG_SCENE_MIB} MiB）`,
    }));
    for (const mime of mimes) {
      if (!allowed.has(mime))
        options.push({ value: mime, label: `${mime}（已不支持，可取消选中）` });
    }
    return (
      <div
        className={styles.mimeField}
        role="group"
        aria-label="允许的 MIME 类型"
      >
        <span>允许的 MIME 类型</span>
        <HGDropdownSelector
          multiple
          value={mimes}
          options={options}
          disabled={saving}
          placeholder="请选择 MIME 类型（可多选）"
          onChange={(value) => {
            if (!this.state.saving) this.change("mimes", value);
          }}
        />
      </div>
    );
  }

  renderForm(editing) {
    const { form, storagePlan, saving, error, rules, usingLegacyRules } =
      this.state;
    return (
      <form className={styles.editor} onSubmit={this.save} noValidate>
        <fieldset disabled={saving} className={styles.fields}>
          {this.renderPurposeField(editing, form.purpose)}
          <label>
            名称{" "}
            <input
              className={styles.input}
              value={form.label}
              required
              maxLength={128}
              onChange={(event) => this.change("label", event.target.value)}
            />
          </label>
          <label>
            所属模块{" "}
            <HGSelectPage
              options={HG_SCENE_MODULES}
              value={form.module}
              disabled={editing || saving}
              placeholder="请选择模块"
              onChange={(value) => this.change("module", value || "")}
            />
          </label>
          {this.renderMIMEField(form.mimes, rules, saving)}
          <label>
            文件上限（MiB）{" "}
            <input
              className={styles.input}
              type="number"
              step="any"
              max={300}
              value={form.maxMiB}
              required
              onChange={(event) => this.change("maxMiB", event.target.value)}
            />
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(event) => this.change("enabled", event.target.checked)}
            />
            允许新上传
          </label>
        </fieldset>
        {storagePlan && (
          <p className={styles.description}>
            规划目标：{storagePlan.bucket} / {storagePlan.prefix}
            （不影响当前隔离上传）
          </p>
        )}
        <p className={styles.description}>
          类型和大小受审核能力限制。场景不能通过表单关闭审核或修改存储访问权限。
        </p>
        {usingLegacyRules && (
          <p role="status" className={styles.description}>
            当前后端尚未启用场景规则接口，正在使用兼容选项。重启新版后端可读取完整场景规则。
          </p>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <HGButtonPage type="primary" htmlType="submit" loading={saving}>
            {editing ? "保存修改" : "创建场景"}
          </HGButtonPage>
          <HGButtonPage onClick={this.props.onBack} disabled={saving}>
            取消
          </HGButtonPage>
        </div>
      </form>
    );
  }

  render() {
    const purpose = this.getPurpose(this.props); // 是否存在编辑目标，以路由为准。
    const { loading, loadedPurpose, error, rules } = this.state;
    const showForm =
      !loading && rules && (!purpose || loadedPurpose === purpose); // 规则或详情加载失败时仅显示重试。
    return (
      <section className={styles.page}>
        <h2>{purpose ? "编辑文件场景" : "新建文件场景"}</h2>
        {loading && <p role="status">正在加载场景规则…</p>}
        {!showForm && error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {showForm && this.renderForm(Boolean(purpose))}
        {!showForm && !loading && (
          <div className={styles.actions}>
            <HGButtonPage onClick={() => this.load(purpose)}>
              重新加载
            </HGButtonPage>
            <HGButtonPage onClick={this.props.onBack}>返回列表</HGButtonPage>
          </div>
        )}
      </section>
    );
  }
}

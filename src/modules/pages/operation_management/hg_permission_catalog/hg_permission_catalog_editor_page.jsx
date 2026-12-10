import React, { Component } from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import HGCardPage from "../../../../components/hg_card/hg_card_page";
import HGLoading from "../../../../components/hg_loading/hg_loading";
import HGPageHeaderPage from "../../../../components/hg_page_header/hg_page_header_page";
import { hgMessage } from "../../../../components/hg_message/hg_message_page";
import HGPermissionCatalogVM, { HG_PERMISSION_CATALOG_CODE } from "./hg_permission_catalog_vm";
import styles from "./hg_permission_catalog.module.css";

/** 新建与编辑复用同一表单；编辑始终从 URL 主键读取服务端详情。 */
export default class HGPermissionCatalogEditorPage extends Component {
  static defaultProps = {
    selectedKey: "role_permission_catalog_create", // 运维壳注入子页标识；缺省为新建。
    location: undefined, // 编辑模式用 search 定位权限；新建不需要。
    onBack: undefined, // 保存成功或手动返回时回父列表，由运维壳处理历史栈。
  };

  state = {
    hgDraft: null, // 编辑详情或空白新建表单；null 时不允许保存。
    hgLoading: true, // 正在读取详情。
    hgLoadError: "", // 详情加载失败时保留错误与重试入口。
    hgSaving: false, // 写入在途时禁止修改和重复提交。
    hgSaveError: "", // 保存失败时保留输入，包括版本冲突。
  };
  hgReadRequest = null; // 编辑主键变化或卸载后忽略旧结果。
  hgWriteRequest = null; // 仅当前表单的保存请求，同步防重。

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

  hgIsEditing = () => this.props.selectedKey === "role_permission_catalog_edit";

  /** 仅 URL 中的主键决定编辑对象；不能把旧列表行或临时表单当作权威数据。 */
  hgEditID = () => new URLSearchParams(this.props.location?.search).get("id") || "";

  hgLoad = async () => {
    this.hgReadRequest?.abort();
    this.hgWriteRequest?.abort();
    this.hgWriteRequest = null;
    if (!this.hgIsEditing()) {
      this.setState({ hgDraft: { code: "", description: "", example: "" }, hgLoading: false, hgSaving: false, hgLoadError: "", hgSaveError: "" });
      return;
    }
    const hgRequest = new AbortController(); // 仅控制新打开的权限详情。
    this.hgReadRequest = hgRequest;
    this.setState({ hgDraft: null, hgLoading: true, hgSaving: false, hgLoadError: "", hgSaveError: "" });
    try {
      const hgItem = await HGPermissionCatalogVM.detail(this.hgEditID(), hgRequest.signal); // 附带并发保存需要的版本。
      if (!hgRequest.signal.aborted) this.setState({ hgDraft: hgItem });
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgLoadError: hgError.message || "权限详情加载失败，请重试" });
    } finally {
      if (!hgRequest.signal.aborted) this.setState({ hgLoading: false });
    }
  };

  /** 只修改一个可编辑字段，并在下一次操作时清除旧提交提示。 */
  hgChange = (hgField, hgValue) => this.setState(({ hgDraft }) => ({
    hgDraft: hgDraft && { ...hgDraft, [hgField]: hgValue },
    hgSaveError: "",
  }));

  /** 传回服务端版本以防覆盖其他管理员的更改；失败保留表单。 */
  hgSubmit = async (hgEvent) => {
    hgEvent.preventDefault();
    const { hgDraft } = this.state; // 当前表单与读取时的主键和版本。
    if (!hgDraft || this.hgWriteRequest || (this.hgIsEditing() && hgDraft.id !== this.hgEditID())) return;
    const hgDescription = hgDraft.description.trim(); // 空白用途不能提交。
    if (!hgDescription) {
      this.setState({ hgSaveError: "请填写权限用途说明" });
      return;
    }
    const hgRequest = new AbortController(); // 同一表单只允许一个提交。
    this.hgWriteRequest = hgRequest;
    this.setState({ hgSaving: true, hgSaveError: "" });
    try {
      await HGPermissionCatalogVM.save({
        ...hgDraft, code: hgDraft.code.trim(), description: hgDescription, example: hgDraft.example.trim(),
      }, hgRequest.signal);
      if (!hgRequest.signal.aborted) {
        hgMessage.success(hgDraft.id ? "权限说明已更新" : "权限已登记");
        if (this.props.onBack) this.props.onBack();
        else void this.hgLoad();
      }
    } catch (hgError) {
      if (!hgRequest.signal.aborted) this.setState({ hgSaveError: hgError.message || "未确认保存结果，请重新查询" });
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgWriteRequest = null;
        this.setState({ hgSaving: false });
      }
    }
  };

  renderFields(hgDraft, hgEditing) {
    return (
      <>
        <label>权限编码
          <input className={styles.input} value={hgDraft.code} required readOnly={hgEditing} maxLength={128}
            pattern={hgEditing ? undefined : HG_PERMISSION_CATALOG_CODE} autoComplete="off" placeholder="custom:report:read"
            onChange={(hgEvent) => this.hgChange("code", hgEvent.target.value)} />
          <small className={styles.help}>{hgEditing ? "权限编码创建后不可更改。" : "格式为 custom:资源:操作，资源和操作用小写字母开头，可包含数字和下划线。"}</small>
        </label>
        <label>用途说明
          <textarea className={styles.input} rows={3} required maxLength={255} value={hgDraft.description}
            placeholder="例如：查看运营月报" onChange={(hgEvent) => this.hgChange("description", hgEvent.target.value)} />
        </label>
        <label>使用示例（选填）
          <textarea className={styles.input} rows={4} maxLength={512} value={hgDraft.example}
            placeholder="例如：运营人员可以查看月报，但不能修改或导出报表。"
            onChange={(hgEvent) => this.hgChange("example", hgEvent.target.value)} />
          <small className={styles.help}>用一两句话说明谁能做什么、不能做什么。请勿填入真实账号、个人信息或密钥。</small>
        </label>
      </>
    );
  }

  renderForm() {
    const { hgDraft, hgSaving, hgSaveError } = this.state; // 完整回填前不显示可写表单。
    if (!hgDraft) return null;
    const hgEditing = this.hgIsEditing(); // 仅新建模式接受编码字段。
    return (
      <HGCardPage className={styles.editor}>
        <form onSubmit={this.hgSubmit}>
          <fieldset className={styles.fields} disabled={hgSaving}>
            {this.renderFields(hgDraft, hgEditing)}
            {hgSaveError && <p role="alert" className={styles.error}>{hgSaveError}</p>}
            <div className={styles.actions}>
              <HGButtonPage type="primary" htmlType="submit" loading={hgSaving}>{hgEditing ? "保存修改" : "新建权限"}</HGButtonPage>
            </div>
          </fieldset>
        </form>
      </HGCardPage>
    );
  }

  render() {
    const { hgLoading, hgLoadError, hgSaving } = this.state; // 详情反馈与返回操作状态。
    return (
      <section className={styles.page}>
        <HGPageHeaderPage title={this.hgIsEditing() ? "编辑权限" : "新建权限"}
          description="维护管理员可见的用途与使用示例，不改变已有角色和授权。"
          extra={this.props.onBack ? <HGButtonPage disabled={hgSaving} onClick={this.props.onBack}>返回列表</HGButtonPage> : null} />
        {hgLoading && <HGLoading text="正在读取权限详情…" />}
        {hgLoadError && <div className={styles.actions}>
          <p role="alert" className={styles.error}>{hgLoadError}</p>
          <HGButtonPage onClick={this.hgLoad}>重试</HGButtonPage>
        </div>}
        {this.renderForm()}
      </section>
    );
  }
}

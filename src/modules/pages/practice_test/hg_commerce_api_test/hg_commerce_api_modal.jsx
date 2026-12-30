import React from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page.jsx";
import HGInputPage from "../../../../components/hg_input/hg_input_page.jsx";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page.jsx";
import { HG_FIELD_LABELS } from "./hg_commerce_api_test_vm.js";
import styles from "./hg_commerce_api_test.module.css";

/** 通过项目输入框编辑原始参数，确认前不发请求。 */
export default class HGCommerceApiModal extends React.Component {
  renderFields() {
    const { api, draft, busy, retry, result, onChange } = this.props; // 冻结已提交的参数，避免修改重试正文。
    return (
      <div className={styles.fields}>
        {api.fields.map((field) => (
          <label key={field}>
            <span>{HG_FIELD_LABELS[field]} · {field}</span>
            <HGInputPage name={field} value={draft[field]} autoComplete="off"
              disabled={busy || retry || result !== null}
              onChange={(event) => onChange(field, event.target.value)} />
          </label>
        ))}
      </div>
    );
  }

  renderFooter() {
    const { busy, retry, result, onClose, onSubmit } = this.props; // 成功后仅允许关闭，防止重复提交。
    return (
      <>
        <HGButtonPage disabled={busy} onClick={onClose}>{result === null ? "取消" : "关闭"}</HGButtonPage>
        {result === null && (
          <HGButtonPage type="primary" loading={busy} onClick={onSubmit}>
            {retry ? "原样重试" : "确认调用"}
          </HGButtonPage>
        )}
      </>
    );
  }

  render() {
    const { api, busy, error, result, onClose } = this.props; // 请求状态和结果仅在本次弹窗中显示。
    return (
      <HGModalPage visible size="large" title={api.name} closable={!busy} onClose={onClose} footer={this.renderFooter()}>
        <code className={styles.path}>{api.method} {api.path}</code>
        {this.renderFields()}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {result !== null && <pre role="status" className={styles.result}>调用成功{"\n"}{result}</pre>}
      </HGModalPage>
    );
  }
}

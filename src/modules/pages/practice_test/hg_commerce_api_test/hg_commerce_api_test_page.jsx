import React from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page.jsx";
import HGTablePage from "../../../../components/hg_table/hg_table_page.jsx";
import { hgTableColumns } from "../../../../components/hg_table/hg_table_contract.js";
import HGCommerceApiModal from "./hg_commerce_api_modal.jsx";
import { HG_COMMERCE_APIS, hgDefaults, hgNextContext, hgParams } from "./hg_commerce_api_test_vm.js";
import styles from "./hg_commerce_api_test.module.css";

/** 仅在 debug 构建中按行调用交易接口，浏览列表不会发起任何业务请求。 */
export default class HGCommerceApiTestPage extends React.Component {
  state = {
    api: null, // 当前弹窗对应的接口，关闭时为空。
    draft: {}, // 当前参数的输入文本，转换仅在提交时执行。
    busy: false, // 请求期间锁定输入与关闭操作。
    error: "", // 本次校验或服务端错误，编辑时清除。
    result: null, // 成功后的响应文本，空值表示尚未成功。
  };
  hgDefaultsContext = {}; // 当前页面中最近的报价、订单号和库存版本，离开页面后释放。
  pendingCreate = null; // 建单结果未知时保留原请求，关闭弹窗后仍可原样重试。
  inFlight = false; // 同步防重入，避免 React 更新前连击重复发送。
  mounted = false; // 页面卸载后忽略迟到的响应。

  componentDidMount() { this.mounted = true; }
  componentWillUnmount() { this.mounted = false; }

  /** 只在用户打开弹窗时生成参数，失败的建单沿用之前的请求标识。 */
  hgOpen = (api) => {
    const pending = api.key === "COMMERCE_ORDER_CREATE" && this.pendingCreate; // 原样重试时冻结正文。
    const draft = pending || hgDefaults(api, this.props.location?.search, this.hgDefaultsContext);
    this.setState({ api, draft, error: "", result: null });
  };

  /** 修改当前弹窗的单个字段，结果未知的建单只允许原样重试。 */
  hgChange = (field, value) => {
    if (this.inFlight || this.state.result !== null) return;
    if (this.state.api?.key === "COMMERCE_ORDER_CREATE" && this.pendingCreate) return;
    this.setState(({ draft }) => ({ draft: { ...draft, [field]: value }, error: "" }));
  };

  /** 每次确认只调用所选接口，结果留在弹窗中供核对。 */
  hgSubmit = async () => {
    const { api, draft, result } = this.state; // 提交时固定接口和参数，防止响应串行错位。
    if (!api || this.inFlight || result !== null || import.meta.env.MODE !== "debug") return;
    this.inFlight = true;
    this.setState({ busy: true, error: "" });
    try {
      const params = hgParams(api, draft); // 校验通过后才记录可能已提交的建单请求。
      if (api.key === "COMMERCE_ORDER_CREATE") this.pendingCreate = draft;
      const response = await api.call(params); // 已经由商城 VM 解包的业务数据。
      if (!this.mounted) return;
      this.hgDefaultsContext = hgNextContext(this.hgDefaultsContext, api, params, response);
      if (api.key === "COMMERCE_ORDER_CREATE") this.pendingCreate = null;
      this.setState({ result: JSON.stringify(response ?? null, null, 2) });
    } catch (error) {
      // 明确的参数或权限拒绝允许修改，网络中断等未知结果仍需原样重试。
      if (api.key === "COMMERCE_ORDER_CREATE" && [400, 401, 403, 404, 409, 422].includes(error.status)) {
        this.pendingCreate = null;
      }
      if (this.mounted) this.setState({ error: error.message || "接口调用失败，请重试。" });
    } finally {
      this.inFlight = false;
      if (this.mounted) this.setState({ busy: false });
    }
  };

  /** 同一路径的 GET 和 POST 采用不同的接口常量作为行标识。 */
  renderTable() {
    const columns = hgTableColumns([
      { title: "请求方法", dataIndex: "method", width: 100 },
      { title: "接口名称", dataIndex: "name", width: 180, align: "left", responsive: { priority: 1 } },
      { title: "完整路径", dataIndex: "path", width: 320, align: "left", render: (path) => <code className={styles.path}>{path}</code> },
      { title: "详细用途", dataIndex: "purpose", minWidth: 250, align: "left" },
      {
        title: "操作", key: "actions", width: 130,
        render: (_, api) => <HGButtonPage type="primary" onClick={() => this.hgOpen(api)}>调用接口</HGButtonPage>,
      },
    ]); // 移动端卡片和桌面表格共享全部接口信息。
    return <HGTablePage className={styles.table} columns={columns} dataSource={HG_COMMERCE_APIS}
      rowKey="key" fillHeight={false} mobileMode="card" pagination={false} />;
  }

  render() {
    if (import.meta.env.MODE !== "debug") return <p>仅在 debug 构建中可用</p>;
    const { api, draft, busy, error, result } = this.state; // 弹窗只在选中接口后挂载。
    return (
      <>
        {this.renderTable()}
        {api && <HGCommerceApiModal api={api} draft={draft} busy={busy} error={error} result={result}
          retry={api.key === "COMMERCE_ORDER_CREATE" && !!this.pendingCreate}
          onChange={this.hgChange} onSubmit={this.hgSubmit} onClose={() => this.setState({ api: null })} />}
      </>
    );
  }
}

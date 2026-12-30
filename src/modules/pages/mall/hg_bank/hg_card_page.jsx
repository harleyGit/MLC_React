import React from "react";
import HGIconPage from "../../../../components/hg_icon/hg_icon_page.jsx";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import {
  hgTableColumns,
  hgTableProps,
} from "../../../../components/hg_table/hg_table_contract.js";
import HGTablePage from "../../../../components/hg_table/hg_table_page.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgSimSync } from "../hg_trade/hg_sim_sync.js";
import sim from "../hg_trade/hg_sim_trade.module.css";
import { hgSimID, hgSimMoney, hgSimTime } from "../hg_trade/hg_sim_trade_model.js";
import { HGSimAmount } from "../hg_trade/hg_sim_trade_view.jsx";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";

const hgLedgerPageSize = 20; // 服务端每次返回的流水条数上限。
const hgCursorLimit = 100; // 仅保留最近访问页的入口游标，不缓存历史流水。
const hgLedgerKinds = {
  INIT: "首次发放",
  PAYMENT: "订单付款",
  REFUND: "原路退款",
  ADJUST: "审批调账",
}; // 未知类型沿用服务端原值。
const hgLedgerColumns = hgTableColumns([
  {
    title: "类型",
    dataIndex: "kind",
    render: (kind) => hgLedgerKinds[kind] ?? kind,
  },
  {
    title: "变动",
    dataIndex: "deltaMinor",
    align: "right",
    render: hgSimMoney,
  },
  {
    title: "余额",
    dataIndex: "balanceAfterMinor",
    align: "right",
    render: hgSimMoney,
  },
  { title: "入账时间", dataIndex: "createdAt", render: hgSimTime },
]); // 金额按人民币分精确格式化，时间以本地时区展示。

/** 本人卡与支付密码管理。密码和动态码只在提交时从表单读取。 */
export default class HGSimCardPage extends React.Component {
  state = {
    card: null, // 本人已激活的卡；没有时为空。
    pin: null, // 服务端是否已有 PIN 的只读状态。
    page: null, // 当前页的分录和下一页游标，首次读取前为空。
    hgCursors: [""], // 最近访问页的入口游标，空字符串表示首页。
    hgPageNumber: 1, // 当前页码从 1 开始，独立于有界游标历史长度。
    hgShowCardId: false, // 默认掩码显示，切换卡片时重新隐藏。
    hgCopyNotice: "", // 剪贴板反馈，空字符串表示暂未复制。
    loading: true, // 首次读取和主动翻页显示加载状态，后台补读保留当前布局。
    busy: false, // 开卡或保存 PIN 正在进行。
    error: "", // 开卡或密码操作失败，自动刷新后继续显示本次结果。
    hgReadError: "", // 账户或流水读取错误，下一次成功读取后清除。
    notice: "", // 设置成功或刷新后的提示。
  };
  scope = new AbortController(); // 退出页面清理在途 API。
  form = React.createRef(); // 直接清理 DOM 密码字段。
  dialog = React.createRef(); // 复用浏览器的键盘焦点范围。
  sync = null; // 本人钱包通知监听。
  busy = false; // 同帧提交保护。
  read = 0; // 防止翻页时旧流水覆盖新结果。

  componentDidMount() {
    this.scope = new AbortController();
    // 操作完成后统一补读，避免通知先于提交结果刷新旧状态。
    this.sync = hgSimSync(() => (this.busy ? false : this.refresh()), "wallet");
  }
  componentWillUnmount() {
    this.sync?.stop();
    this.scope.abort();
    this.form.current?.reset();
  }

  request(method, path, body) {
    return HGSimTradeVM.request(method, path, body, {
      signal: this.scope.signal,
      owner: this.props.owner,
    });
  }

  /** 激活、设置密码和钱包通知共用同一组权威查询，刷新时保留当前流水页。 */
  refresh = async () => {
    const seq = ++this.read; // 后台补读沿用现有界面，避免焦点恢复时按钮移位。
    try {
      const card = await this.request("get", "/bank/card", {}).catch(
        (error) => {
          if (error.status === 404) return null;
          throw error;
        }
      );
      const hgSameCard = card?.cardId === this.state.card?.cardId; // 换卡后不能沿用旧流水游标。
      const hgCursor = hgSameCard ? this.state.hgCursors.at(-1) : ""; // 当前页起点，首页为空。
      const [pin, page] = card
        ? await Promise.all([
            this.request("get", "/bank/pin", {}),
            this.request("get", "/bank/card/entries", {
              cardId: card.cardId,
              cursor: hgCursor,
            }),
          ])
        : [null, null]; // 未激活时不读取 PIN 和流水。
      if (this.scope.signal.aborted || seq !== this.read) return false;
      this.setState({
        card,
        pin,
        page,
        loading: false,
        hgReadError: "",
        ...(hgSameCard
          ? {}
          : {
              hgCursors: [""],
              hgPageNumber: 1,
              hgShowCardId: false,
              hgCopyNotice: "",
            }),
      });
    } catch (error) {
      if (!this.scope.signal.aborted && seq === this.read) {
        this.setState({
          loading: false,
          hgReadError: error.message || "银行卡信息暂不可读。",
        });
      }
    }
    return false;
  };

  /** HGTable 仅发出相邻页码。翻页成功后再更新页码与游标，失败保留原页。 */
  hgTurnPage = async ({ current }) => {
    const { card, page, hgCursors, hgPageNumber, loading, busy } = this.state; // 当前卡、已确认页和在途状态。
    if (!card || loading || busy) return;
    let hgNextCursors; // 目标页的游标历史，仅保留最近 hgCursorLimit 页。
    if (current === hgPageNumber + 1 && page?.nextCursor) {
      hgNextCursors = [...hgCursors, page.nextCursor].slice(-hgCursorLimit);
    } else if (current === hgPageNumber - 1 && hgCursors.length > 1) {
      hgNextCursors = hgCursors.slice(0, -1);
    } else {
      return;
    }
    const seq = ++this.read; // 账户刷新时作废本次翻页结果。
    this.setState({ loading: true, hgReadError: "" });
    try {
      const hgPage = await this.request("get", "/bank/card/entries", {
        cardId: card.cardId,
        cursor: hgNextCursors.at(-1),
      }); // 只读取目标页，不重新查询余额和 PIN。
      if (!this.scope.signal.aborted && seq === this.read) {
        this.setState({
          page: hgPage,
          hgCursors: hgNextCursors,
          hgPageNumber: current,
          loading: false,
        });
      }
    } catch (error) {
      if (!this.scope.signal.aborted && seq === this.read) {
        this.setState({
          loading: false,
          hgReadError: error.message || "流水读取失败，请重试。",
        });
      }
    }
  };

  activate = () => this.perform("/bank/card/activate", {}, "MLC 银行卡已激活。");

  savePIN = (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget); // 非受控输入不进入组件状态。
    const payload = {
      currentPassword: fields.get("currentPassword"),
      mfaCode: fields.get("mfaCode"),
      newPin: fields.get("newPin"),
    };
    event.currentTarget.reset();
    this.dialog.current.close();
    return this.perform(
      this.state.pin?.enrolled ? "/bank/pin/reset" : "/bank/pin/enroll",
      payload,
      " PIN 已生效，请返回收银台。"
    );
  };

  async perform(path, payload, notice) {
    if (this.busy) return;
    this.busy = true;
    this.setState({ busy: true, error: "", notice: "" });
    try {
      await this.request("post", path, payload);
      if (!this.scope.signal.aborted) this.setState({ notice });
    } catch (error) {
      if (!this.scope.signal.aborted)
        this.setState({
          error: error.message || "操作结果未确认，正在自动核对账户。",
        });
    } finally {
      // 先核对服务端结果，再放开操作按钮，避免在旧的 PIN 状态下重复提交。
      if (!this.scope.signal.aborted) await this.refresh();
      this.busy = false;
      if (!this.scope.signal.aborted) this.setState({ busy: false });
    }
  }

  /** 仅在用户点击时复制完整卡 ID，掩码和收银台尾号均不写入剪贴板。 */
  hgCopyCardId = async () => {
    const hgCardId = this.state.card?.cardId; // 本次操作对应的卡，换卡或离页后忽略提示。
    if (!hgSimID(hgCardId)) return;
    let hgCopyNotice = "卡号已复制。"; // 剪贴板不可用时提示手动复制。
    try {
      await navigator.clipboard.writeText(hgCardId);
    } catch {
      hgCopyNotice = "复制失败，请显示完整卡号后手动复制。";
    }
    if (!this.scope.signal.aborted && this.state.card?.cardId === hgCardId) {
      this.setState({ hgCopyNotice });
    }
  };

  /** 卡号使用接口的 cardId，last4 单独用于核对收银台展示尾号。 */
  renderCardNumber() {
    const { card, hgShowCardId, hgCopyNotice } = this.state; // 卡片信息、显隐状态及复制反馈。
    const hgCardId = card.cardId; // 卡业务标识，展示与复制均使用原始字符串。
    if (!hgSimID(hgCardId)) return <p>卡号暂不可用</p>;
    const hgToggleLabel = hgShowCardId ? "隐藏卡号" : "显示完整卡号"; // 图标按钮的可访问名称。
    return (
      <>
        <div className={sim.cardNumber}>
          <span className={sim.cardNumberValue}>
            卡号{" "}
            {hgShowCardId ? hgCardId : `•••• •••• •••• ${hgCardId.slice(-4)}`}
          </span>
          <div className={sim.cardNumberControls}>
            <button
              type="button"
              className={styles.secondary}
              aria-label={hgToggleLabel}
              title={hgToggleLabel}
              onClick={() =>
                this.setState((previous) => ({
                  hgShowCardId: !previous.hgShowCardId,
                }))
              }
            >
              <HGIconPage type={hgShowCardId ? "eye-invisible" : "eye"} />
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={this.hgCopyCardId}
            >
              复制卡号
            </button>
          </div>
        </div>
        {hgCopyNotice && <p role="status">{hgCopyNotice}</p>}
      </>
    );
  }

  /** 本人流水按账户版本排序，使用服务端游标分页，不推算总条数。 */
  renderLedger() {
    const { page, hgCursors, hgPageNumber, loading, busy } = this.state; // 当前页和可用翻页方向。
    return (
      <section
        className={`${styles.surface} ${styles.stack}`}
        aria-label="本人流水"
      >
        <h2>本人流水</h2>
        <HGTablePage
          {...hgTableProps({
            columns: hgLedgerColumns,
            dataSource: page?.items ?? [],
            rowKey: "version",
            fillHeight: false,
            mobileMode: "card",
            loading: loading || busy,
            empty: <p className={styles.muted}>暂无流水</p>,
            pagination: {
              mode: "cursor",
              current: hgPageNumber,
              pageSize: hgLedgerPageSize,
              hasPreviousPage: hgCursors.length > 1,
              hasNextPage: Boolean(page?.nextCursor),
            },
            onChange: this.hgTurnPage,
          })}
        />
      </section>
    );
  }

  renderPIN() {
    return (
      <dialog
        ref={this.dialog}
        className={`${styles.studio} ${sim.dialog}`}
        aria-labelledby="hg-sim-pin-settings"
        onClose={() => this.form.current?.reset()}
      >
        <form ref={this.form} className={styles.stack} onSubmit={this.savePIN}>
          <h2 id="hg-sim-pin-settings">
            {this.state.pin?.enrolled ? "重置支付密码" : "设置支付密码"}
          </h2>
          <label className={styles.field}>
            当前登录密码
            <input
              type="password"
              name="currentPassword"
              autoComplete="current-password"
              required
              maxLength={256}
            />
          </label>
          <label className={styles.field}>
            身份验证动态码
            <input
              name="mfaCode"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="[0-9]{6}"
              maxLength={6}
            />
          </label>
          <label className={styles.field}>
            新的六位 PIN
            <input
              type="password"
              name="newPin"
              inputMode="numeric"
              autoComplete="off"
              required
              pattern="[0-9]{6}"
              maxLength={6}
            />
          </label>
          <div className={sim.bar}>
            <button
              className={styles.secondary}
              type="button"
              onClick={() => this.dialog.current.close()}
            >
              返回
            </button>
            <button className={styles.primary} type="submit">
              保存 PIN
            </button>
          </div>
        </form>
      </dialog>
    );
  }

  /** 账户概览与操作共用一行，窄屏时操作区换行并保持右对齐。 */
  renderCardSummary() {
    const { card, pin, busy, loading } = this.state; // 账户快照、密码状态及请求门禁。
    return (
      <section className={`${styles.surface} ${sim.cardSummary}`}>
        <div className={`${styles.stack} ${sim.cardInfo}`}>
          <h2>{card ? `MLC 银行卡 · 尾号 ${card.last4}` : "我的 MLC 银行卡"}</h2>
          {card && (
            <>
              {this.renderCardNumber()}
              <p>
                可用余额 <HGSimAmount minor={card.balanceMinor} />
              </p>
              <p>
                {card.frozen ? "已冻结支出" : "可用于独立订单"} · 发放策略{" "}
                {card.policyVersion}
              </p>
            </>
          )}
        </div>
        <div className={`${sim.bar} ${sim.cardActions}`}>
          {card ? (
            <>
              <button
                type="button"
                className={styles.primary}
                disabled={busy || loading || !pin}
                onClick={() => this.dialog.current.showModal()}
              >
                {pin?.enrolled ? "重置支付密码" : "设置支付密码"}
              </button>
              <button
                type="button"
                className={styles.secondary}
                disabled={busy}
                onClick={() =>
                  this.props.navigate(
                    `${ROUTE_PATH.USER_CENTER}?menu=security_mfa`
                  )
                }
              >
                管理安全中心 MFA
              </button>
            </>
          ) : (
            <button
              type="button"
              className={styles.primary}
              disabled={busy || loading || !this.props.acceptNew}
              onClick={this.activate}
            >
              激活本人卡
            </button>
          )}
        </div>
      </section>
    );
  }

  render() {
    const { card, loading, error, hgReadError, notice } = this.state; // 分别展示操作结果和自动读取状态。
    return (
      <>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {hgReadError && (
          <p className={styles.error} role="alert">
            {hgReadError}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {loading && !card && <p role="status">正在读取本人银行卡…</p>}
        {this.renderCardSummary()}
        {card && this.renderLedger()}
        {card && this.renderPIN()}
      </>
    );
  }
}

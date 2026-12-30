import React, { useSyncExternalStore } from "react";
import { hgCurrentIAMUser } from "../../../iam/hg_iam_session.js";
import styles from "../hg_commerce_studio.module.css";
import HGSimCardPage from "../hg_bank/hg_card_page.jsx";
import HGCashierPage from "../hg_payment/hg_cashier_page.jsx";
import HGSimCheckoutPage from "../hg_order/hg_checkout_page.jsx";
import HGSimMerchantPage from "../hg_merchant_trade/hg_merchant_page.jsx";
import HGSimOrderPage from "../hg_order/hg_order_page.jsx";
import { hgSimID } from "./hg_sim_trade_model.js";
import { HGSimFrame } from "./hg_sim_trade_view.jsx";
import HGSimTradeVM from "./hg_sim_trade_vm.jsx";

function hgSubscribeTradeOwner(listener) {
  window.addEventListener("hg:auth-changed", listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener("hg:auth-changed", listener);
    window.removeEventListener("storage", listener);
  };
}

/** 切换账号或业务资源时 remount，旧账号的地址、卡或命令状态不跨主体。 */
export default function HGSimTradePage(props) {
  const owner = useSyncExternalStore(hgSubscribeTradeOwner, hgCurrentIAMUser);
  return (
    <HGSimTradeScope
      {...props}
      owner={owner}
      key={`${owner}:${props.location.pathname}:${props.location.search}`}
    />
  );
}

const hgTitles = {
  checkout: "确认订单",
  cashier: "MLC 收银台",
  result: "支付结果",
  list: "我的订单",
  order: "订单详情",
  logistics: "物流轨迹",
  card: "MLC 银行卡",
  merchant: "本店交易",
};

class HGSimTradeScope extends React.Component {
  state = {
    capability: null, // 首次只读探测；只有服务端确认才创建业务子页。
    loading: true, // 能力查询在途。
    error: "", // 能力读取结果，不透露部署凭证。
  };
  scope = null; // 当前能力请求的取消控制器。

  componentDidMount() {
    void this.check();
  }
  componentWillUnmount() {
    this.scope?.abort();
  }

  check = async () => {
    this.scope?.abort();
    const scope = new AbortController();
    this.scope = scope;
    this.setState({ loading: true, error: "" });
    try {
      const capability = await HGSimTradeVM.capabilities({
        signal: scope.signal,
        owner: this.props.owner,
      });
      if (!scope.signal.aborted) this.setState({ capability, loading: false });
    } catch (error) {
      if (!scope.signal.aborted)
        this.setState({
          loading: false,
          error:
            error.status === 404
              ? "当前站点未启用商城交易。"
              : "暂时无法确认交易服务，请重试。",
        });
    }
  };

  renderContent() {
    const { owner, view, location, params, navigate } = this.props;
    const acceptNew = this.state.capability.acceptNew === true;
    switch (view) {
      case "checkout":
        return (
          <HGSimCheckoutPage
            owner={owner}
            location={location}
            navigate={navigate}
            acceptNew={acceptNew}
          />
        );
      case "cashier":
      case "result":
        return hgSimID(params.paymentId) ? (
          <HGCashierPage
            owner={owner}
            paymentId={params.paymentId}
            navigate={navigate}
            result={view === "result"}
          />
        ) : (
          <p role="alert">支付单编号无效。</p>
        );
      case "card":
        return (
          <HGSimCardPage
            owner={owner}
            acceptNew={acceptNew}
            navigate={navigate}
          />
        );
      case "merchant":
        return <HGSimMerchantPage owner={owner} />;
      default:
        return view === "list" || hgSimID(params.orderId) ? (
          <HGSimOrderPage owner={owner} view={view} orderId={params.orderId} />
        ) : (
          <p role="alert">订单编号无效。</p>
        );
    }
  }

  render() {
    const { loading, capability, error } = this.state;
    return (
      <HGSimFrame title={hgTitles[this.props.view]} embedded={this.props.embedded}>
        {loading ? (
          <p role="status">正在确认交易服务…</p>
        ) : capability?.simulation === true ? (
          this.renderContent()
        ) : (
          <section className={`${styles.surface} ${styles.stack}`}>
            <p role="alert">{error || "当前站点未启用商城交易。"}</p>
            <button
              type="button"
              className={styles.secondary}
              onClick={this.check}
            >
              重新查询服务
            </button>
          </section>
        )}
      </HGSimFrame>
    );
  }
}

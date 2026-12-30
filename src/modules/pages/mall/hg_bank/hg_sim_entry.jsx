import React from "react";
import { Link } from "react-router-dom";
import styles from "../hg_commerce_studio.module.css";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";

/**
 * 仅在服务可用时展示入口，维护模式仍能浏览存量。
 * props.hgDebugOnly 为 true 时仅在 debug 探测，默认按服务端能力决定。
 * props.className 可覆盖入口样式，缺省时使用商城次级按钮样式。
 */
export default class HGSimEntry extends React.Component {
  state = { visible: false }; // 初始隐藏，等待已登录的能力响应。
  scope = new AbortController(); // 入口卸载时取消探测。

  /** 钱包沿用 debug 限制，其他入口按原有服务能力检查显示。 */
  componentDidMount() {
    if (this.props.hgDebugOnly && import.meta.env.MODE !== "debug") return;
    const scope = new AbortController();
    this.scope = scope;
    void HGSimTradeVM.capabilities({ signal: scope.signal })
      .then((capability) => {
        if (!scope.signal.aborted && capability?.simulation === true)
          this.setState({ visible: true });
      })
      .catch(() => {});
  }

  componentWillUnmount() {
    this.scope.abort();
  }

  render() {
    if (!this.state.visible) return null;
    return (
      <Link
        className={this.props.className ?? styles.secondary}
        to={this.props.to}
      >
        {this.props.children}
      </Link>
    );
  }
}

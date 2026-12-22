import React from "react";
import { Link } from "react-router-dom";
import HGSimTradeVM from "./hg_sim_trade_vm.jsx";
import styles from "../hg_commerce_studio.module.css";

/** 个人或商家中心只在真实模拟能力可用时展示入口；维护模式仍能浏览存量。 */
export default class HGSimEntry extends React.Component {
  state = { visible: false }; // 初始隐藏，等待已登录的能力响应。
  scope = new AbortController(); // 入口卸载时取消探测。

  componentDidMount() {
    const scope = new AbortController();
    this.scope = scope;
    void HGSimTradeVM.capabilities({ signal: scope.signal }).then((capability) => {
      if (!scope.signal.aborted && capability?.simulation === true) this.setState({ visible: true });
    }).catch(() => {});
  }

  componentWillUnmount() { this.scope.abort(); }

  render() {
    return this.state.visible ? <Link className={styles.secondary} to={this.props.to}>{this.props.children}</Link> : null;
  }
}

import React from "react";
import { createRoot } from "react-dom/client";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path";
import { hgIMOwner } from "../../../storage/hg_im_session.js";
import HGThemeUtils from "../../../../utils/HGThemeUtils.jsx";
import HGScanPage from "./hg_scan_page.jsx";
import { HG_SCAN_LOCAL } from "./hg_scan_vm.js";
import styles from "../../../../components/hg_scan/hg_scan.module.css";
import { HGResponsiveProvider } from "../../../hg_responsive/hg_responsive.jsx";
import "../../../hg_responsive/hg_responsive.css";

/** 只读取项目已有账号标识作为本机档案命名空间，不进行验权、续签或网络请求。 */
function hgLocalScanScope() {
  const owner = hgIMOwner(); // JWT uid 仅用于划分本机档案，不作权限凭证。
  return owner ? `account:${owner}` : "anonymous";
}

/** 主站独立入口：身份变更时卸载上一档案，销毁相机、Worker 和预览。 */
class HGScanEntry extends React.Component {
  state = { scope: hgLocalScanScope() }; // 本次使用的 IndexedDB 命名空间。

  componentDidMount() {
    window.addEventListener("storage", this.hgCheckScope);
    window.addEventListener("hg:auth-changed", this.hgCheckScope);
    window.addEventListener("pageshow", this.hgCheckScope);
  }

  componentWillUnmount() {
    window.removeEventListener("storage", this.hgCheckScope);
    window.removeEventListener("hg:auth-changed", this.hgCheckScope);
    window.removeEventListener("pageshow", this.hgCheckScope);
  }

  /** 返回前台时再核对本机身份，避免恢复其他账号的页面。 */
  hgCheckScope = () => {
    const scope = hgLocalScanScope();
    if (scope !== this.state.scope) this.setState({ scope });
  };

  render() {
    if (!HG_SCAN_LOCAL) return <main className={styles.shell}><p>本机扫描暂未开放。</p><a href={ROUTE_PATH.USER_CENTER}>返回个人中心</a></main>;
    if (!globalThis.isSecureContext || window.top !== window.self) {
      return <main className={styles.shell}><p>请在 HTTPS 的顶层浏览器页面打开扫描工作台。</p>
        <a href={ROUTE_PATH.SCAN} target="_blank" rel="noopener noreferrer">在新标签页打开扫描</a></main>;
    }
    if (typeof crypto.randomUUID !== "function") {
      return <main className={styles.shell}><p>当前浏览器无法创建本机扫描草稿。请使用较新的 Safari、Chrome 或 Edge。</p></main>;
    }
    return <HGScanPage key={this.state.scope} scope={this.state.scope} />;
  }
}

HGThemeUtils.applyTheme();
createRoot(document.getElementById("root")).render(<HGResponsiveProvider><HGScanEntry /></HGResponsiveProvider>);

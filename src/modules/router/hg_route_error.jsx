import { Link } from "react-router-dom";
import { ROUTE_PATH } from "./hg_router_path";
import styles from "./hg_route_error.module.css";

/** 动态资源、渲染或路由出错时保留可操作入口，不在页面展示内部堆栈。 */
export default function HGRouteError() {
  return (
    <main className={`hg-standalone ${styles.page}`} data-hg-route-failure>
      <h1>页面暂时无法打开</h1>
      <p role="alert">可以重新加载，或返回登录页。</p>
      <div className={styles.actions}>
        <button type="button" onClick={() => window.location.reload()}>重新加载</button>
        <Link to={ROUTE_PATH.LOGIN}>返回登录</Link>
      </div>
    </main>
  );
}

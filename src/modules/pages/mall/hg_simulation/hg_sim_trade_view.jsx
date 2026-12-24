import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import HGIconPage from "../../../../components/hg_icon/hg_icon_page.jsx";
import { hgImageUrl } from "../../../../components/hg_image/hg_image_policy.js";
import styles from "../hg_commerce_studio.module.css";
import sim from "./hg_sim_trade.module.css";
import { hgSimLabels, hgSimMoney } from "./hg_sim_trade_model.js";

/** 模拟交易始终显示资金性质；embedded 为钱包内嵌卡区，省略当前卡页导航并避免重复 main。 */
export function HGSimFrame({ title, children, embedded = false }) {
  const Frame = embedded ? "section" : "main"; // 内嵌于钱包 main 时使用独立区块。
  const Heading = embedded ? "h2" : "h1"; // 钱包已有一级标题，独立模拟页仍使用一级标题。
  return <Frame className={`${styles.studio} ${sim.trade}${embedded ? ` ${sim.embedded}` : ""}`}>
    <header className={styles.hero}>
      <div><span className={styles.eyebrow}>MLC 商城 · 纯模拟</span><Heading>{title}</Heading>
        <p className={styles.muted}>模拟人民币，不可提现或兑换。</p></div>
      <nav className={sim.bar} aria-label="模拟交易导航">
        <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_PRODUCTS}>商品目录</Link>
        <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_SIM_ORDERS}>我的模拟订单</Link>
        {!embedded && <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_SIM_CARD}>我的虚拟卡</Link>}
      </nav>
    </header>
    {children}
  </Frame>;
}

/** 只显示服务端商品快照，图片缺失时复用商城缺图图标。 */
export function HGSimItem({ order, image }) {
  const source = hgImageUrl(image); // 受已有商城图片策略约束。
  const names = Object.entries(order.specs || {}).map(([key, value]) =>
    `${key}：${typeof value === "object" ? value?.label || value?.name || "" : value}`);
  return <div className={sim.item}>
    {source ? <img src={source} alt="" /> : <span className={sim.itemPlaceholder} aria-hidden="true"><HGIconPage type="image-broken" /></span>}
    <div><strong>{order.title}</strong><p className={styles.muted}>{names.join(" / ")}</p>
      <p>数量 × {order.quantity}{order.remainingQuantity < order.quantity ? ` · 剩余 ${order.remainingQuantity} 件` : ""}</p></div>
  </div>;
}

export function HGSimAmount({ minor }) {
  return <strong className={`${styles.price} ${sim.price}`}>{hgSimMoney(minor)}</strong>;
}

export function HGSimState({ value }) {
  return <strong>{hgSimLabels[value] || value || "—"}</strong>;
}

/** 稀疏筛选的空页仍可能有下一游标；禁用在途翻页，避免混入其他筛选。 */
export function HGSimPager({ cursor, next, loading, onPage }) {
  return <div className={sim.bar}>
    {cursor && <button type="button" className={styles.secondary} disabled={loading} onClick={() => onPage("")}>返回首页</button>}
    {next && <button type="button" className={styles.secondary} disabled={loading} onClick={() => onPage(next)}>下一页</button>}
  </div>;
}

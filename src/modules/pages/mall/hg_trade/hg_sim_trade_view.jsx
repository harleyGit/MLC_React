import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import HGIconPage from "../../../../components/hg_icon/hg_icon_page.jsx";
import { hgImageUrl } from "../../../../components/hg_image/hg_image_policy.js";
import styles from "../hg_commerce_studio.module.css";
import sim from "./hg_sim_trade.module.css";
import { hgSimLabels, hgSimMoney } from "./hg_sim_trade_model.js";

/** 交易页共用标题和已有导航。内嵌时由个人中心提供外间距和主内容区。 */
export function HGSimFrame({ title, children, embedded = false }) {
  const HGContainer = embedded ? "section" : "main"; // 个人中心已有主内容区，避免嵌套 main。
  return (
    <HGContainer className={`${styles.studio} ${sim.trade} ${embedded ? sim.embedded : sim.frame}`}>
      <header className={styles.hero}>
        <div>
          <span className={styles.eyebrow}>MLC 商城</span>
          <h1>{title}</h1>
        </div>
        <div className={`${sim.bar} ${styles.muted}`}>
          <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_PRODUCTS}>商品目录</Link>
          <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_SIM_ORDERS}>我的订单</Link>
          <Link className={styles.secondary} to={ROUTE_PATH.COMMERCE_SIM_CARD}>MLC 银行卡</Link>
        </div>
      </header>
      {children}
    </HGContainer>
  );
}

/** 只显示服务端商品快照，图片缺失时复用商城缺图图标。 */
export function HGSimItem({ order, image }) {
  const source = hgImageUrl(image); // 受已有商城图片策略约束。
  const names = Object.entries(order.specs || {}).map(
    ([key, value]) =>
      `${key}：${
        typeof value === "object" ? value?.label || value?.name || "" : value
      }`
  );
  return (
    <div className={sim.item}>
      {source ? (
        <img src={source} alt="" />
      ) : (
        <span className={sim.itemPlaceholder} aria-hidden="true">
          <HGIconPage type="image-broken" />
        </span>
      )}
      <div>
        <strong>{order.title}</strong>
        <p className={styles.muted}>{names.join(" / ")}</p>
        <p>
          数量 × {order.quantity}
          {order.remainingQuantity < order.quantity
            ? ` · 剩余 ${order.remainingQuantity} 件`
            : ""}
        </p>
      </div>
    </div>
  );
}

export function HGSimAmount({ minor }) {
  return (
    <strong className={`${styles.price} ${sim.price}`}>
      {hgSimMoney(minor)}
    </strong>
  );
}

export function HGSimState({ value }) {
  return <strong>{hgSimLabels[value] || value || "—"}</strong>;
}

/** 稀疏筛选的空页仍可能有下一游标；禁用在途翻页，避免混入其他筛选。 */
export function HGSimPager({ cursor, next, loading, onPage }) {
  return (
    <div className={sim.bar}>
      {cursor && (
        <button
          type="button"
          className={styles.secondary}
          disabled={loading}
          onClick={() => onPage("")}
        >
          返回首页
        </button>
      )}
      {next && (
        <button
          type="button"
          className={styles.secondary}
          disabled={loading}
          onClick={() => onPage(next)}
        >
          下一页
        </button>
      )}
    </div>
  );
}

/*
 * @Description: 个人中心「商家中心 → 本店订单与发货」页面：本店已支付订单与人工运单登记。
 */
import React from "react";
import HGCollectionView from "../../../../components/hg_collection_view/hg_collection_view.jsx";
import { HG_COLLECTION_LAYOUT } from "../../../../components/hg_collection_view/hg_collection_view_contract.js";
import { HGPermissionGate } from "../../../iam/hg_permission.jsx";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes.js";
import { ROUTE_PATH } from "../../../router/hg_router_path";
import { HGFormatCoin } from "../hg_mall_amount.js";
import HGMallOrderPage from "../hg_mall_order_page.jsx";
import { HG_MALL_ORDER_PAGE_SIZE } from "../hg_mall_order_pagination.js";
import HGMallVM from "../hg_mall_vm.js";
import styles from "../hg_merchant_center.module.css";
import HGSimEntry from "../hg_simulation/hg_sim_entry.jsx";
import orderStyles from "./hg_merchant_orders.module.css";
import { hgMerchantOrderPageState } from "./hg_merchant_orders_vm.js";

/**
 * 本店实物订单与发货页。
 * 职责：读取本店已支付订单（商家授权接口），为待发货订单登记承运商与运单号。
 * 约束：订单与收件信息只来自服务端商家授权列表；买家本人订单由用户中心的订单面板读取。
 *       组合模式（商家工作台）注入 hgMerchant 快照；独立挂载时自行读取商家状态。
 */
export default class HGMerchantOrdersPage extends React.Component {
  state = {
    hgMerchant: this.props.hgMerchant || null, // 组合模式复用父级商家快照；独立模式自行加载。
    hgStatusLoading: !this.props.hgMerchant, // 独立模式读取商家状态期间展示占位。
    hgOrders: [], // 本店最多 20 笔当前页订单，商家身份由服务端校验。
    hgPage: 1, // 当前已加载页码，从 1 起。
    hgCursors: [""], // 已知页的服务端游标，首项为空；末页没有下一项。
    hgDetailId: "", // 当前展开的订单号，空字符串表示全部收起。
    hgLoading: false, // 订单读取中；尚未获取时不显示空态。
    hgShipping: { orderId: "", carrier: "", trackingNumber: "" }, // 当前填写的待发货运单；未选择订单时 ID 为空。
    hgBusy: false, // 写操作门闩状态，防止快速重复提交。
    hgError: "", // 当前请求错误文案；空字符串表示无错误。
    hgNotice: "", // 成功反馈；空字符串表示无需展示。
  };

  hgMounted = false; // 卸载后丢弃异步响应。
  hgSeq = 0; // 订单请求序号；翻页后旧响应不可覆盖新结果。
  hgWriteFlight = false; // 同步写入门闩，不依赖异步 setState 生效。

  componentDidMount() {
    this.hgMounted = true;
    if (this.props.hgMerchant) {
      if (this.props.hgMerchant.status === 1) this.hgLoadOrders();
      return;
    }
    this.hgLoadMerchantStatus();
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgSeq += 1;
  }

  hgMessage = (hgError) => hgError?.message || "请求失败，请重试";

  /** 独立挂载时自读商家状态；未获批时不请求本店订单，仅展示入驻引导。 */
  hgLoadMerchantStatus = async () => {
    try {
      const hgMerchant = await HGMallVM.merchant();
      if (!this.hgMounted) return;
      this.setState({ hgMerchant });
      if (hgMerchant?.status === 1) this.hgLoadOrders();
    } catch (hgError) {
      if (this.hgMounted) this.setState({ hgError: this.hgMessage(hgError) });
    } finally {
      if (this.hgMounted) this.setState({ hgStatusLoading: false });
    }
  };

  /** 本店订单来自独立的商家授权接口；翻页时旧响应不可覆盖新结果。 */
  hgLoadOrders = async (hgPage = 1) => {
    const hgCursors = this.state.hgCursors; // 本次翻页使用的游标快照。
    const hgCursor = hgCursors[hgPage - 1]; // 未探索页没有可用游标。
    if (hgCursor === undefined) return;
    const hgSeq = ++this.hgSeq; // 只接受最近一次查询的结果。
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgResponse = await HGMallVM.merchantOrders(hgCursor); // 当前页的服务端原始响应。
      if (!this.hgMounted || this.hgSeq !== hgSeq) return;
      this.setState({
        ...hgMerchantOrderPageState(hgResponse, hgCursors, hgPage),
        hgDetailId: "",
      });
    } catch (hgError) {
      if (this.hgMounted && this.hgSeq === hgSeq)
        this.setState({ hgError: this.hgMessage(hgError) });
    } finally {
      if (this.hgMounted && this.hgSeq === hgSeq)
        this.setState({ hgLoading: false });
    }
  };

  /** 更新当前订单的运单输入；切换订单时清空另一单的未提交内容。 */
  hgUpdateShipping = (hgOrderId, hgKey, hgValue) =>
    this.setState((hgState) => ({
      hgShipping: {
        orderId: hgOrderId,
        carrier:
          hgKey === "carrier"
            ? hgValue
            : hgState.hgShipping.orderId === hgOrderId
            ? hgState.hgShipping.carrier
            : "",
        trackingNumber:
          hgKey === "trackingNumber"
            ? hgValue
            : hgState.hgShipping.orderId === hgOrderId
            ? hgState.hgShipping.trackingNumber
            : "",
      },
    }));

  /** 登记运单由服务端校验商家身份与订单状态；成功后仅提示，运输状态以订单详情为准。 */
  hgShip = (hgOrderId) => {
    return this.hgWrite(async () => {
      await HGMallVM.ship(
        hgOrderId,
        this.state.hgShipping.carrier.trim(),
        this.state.hgShipping.trackingNumber.trim()
      );
      if (this.hgMounted) {
        this.setState({
          hgShipping: { orderId: "", carrier: "", trackingNumber: "" },
        });
        await this.hgLoadOrders(this.state.hgPage);
      }
    }, "运单已登记，请等待买家确认收货");
  };

  /** 写操作门闩：运单登记共用；同一次点击不产生并发写请求。 */
  hgWrite = async (hgAction, hgSuccess) => {
    if (this.hgWriteFlight) return;
    this.hgWriteFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      await hgAction();
      if (this.hgMounted) this.setState({ hgNotice: hgSuccess });
    } catch (hgError) {
      if (this.hgMounted) this.setState({ hgError: this.hgMessage(hgError) });
    } finally {
      this.hgWriteFlight = false;
      if (this.hgMounted) this.setState({ hgBusy: false });
    }
  };

  /** 发货状态徽标：未发货已退款灰、已结算绿、已发货蓝、待发货琥珀。 */
  hgShippingBadge(hgOrder) {
    if (hgOrder.shippingStatus === 3)
      return { label: "未发货已退款", className: styles.badgeArchived };
    if (hgOrder.shippingStatus === 2)
      return { label: "已确认收货并结算", className: styles.badgeOn };
    if (hgOrder.shippingStatus === 1)
      return { label: "已发货", className: orderStyles.badgeShipping };
    return { label: "已支付，待发货", className: styles.badgePending };
  }

  /** 单笔订单卡片：交易快照、收件信息与待发货时的运单登记表单。 */
  renderOrderCard = (hgOrder) => {
    const hgBadge = this.hgShippingBadge(hgOrder); // 当前订单的履约状态和徽标配色。
    const hgExpanded = this.state.hgDetailId === hgOrder.orderId; // 同时只展开一笔订单。
    return (
      <article className={orderStyles.orderCard}>
        <div className={orderStyles.orderTop}>
          <h3 className={orderStyles.orderTitle}>
            {hgOrder.title} · {hgOrder.quantity} 件 ·{" "}
            {HGFormatCoin(hgOrder.amount)} M币
          </h3>
          <span className={`${styles.badge} ${hgBadge.className}`}>
            {hgBadge.label}
          </span>
        </div>
        <p className={orderStyles.orderNo}>订单 {hgOrder.orderId}</p>
        <div className={orderStyles.receiver}>
          <span>
            <b>收件人：</b>
            {hgOrder.receiverName} · {hgOrder.receiverPhone}
          </span>
          <span>
            <b>收货地址：</b>
            {hgOrder.receiverAddress}
          </span>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={orderStyles.orderLink}
            aria-expanded={hgExpanded}
            onClick={() =>
              this.setState({ hgDetailId: hgExpanded ? "" : hgOrder.orderId })
            }
          >
            {hgExpanded ? "收起订单详情" : "查看订单详情"}
          </button>
        </div>
        {hgExpanded && (
          <HGMallOrderPage
            key={hgOrder.orderId}
            hgMerchantOrderId={hgOrder.orderId}
            hgDetailClassName={orderStyles.detail}
          />
        )}
        {hgOrder.shippingStatus >= 1 && hgOrder.shippingStatus <= 2 && (
          <p className={orderStyles.tracking}>
            承运商：{hgOrder.carrier} · 运单号：{hgOrder.trackingNumber}
            （商家录入，非快递轨迹）
          </p>
        )}
        {hgOrder.shippingStatus === 0 && this.renderShipForm(hgOrder)}
      </article>
    );
  };

  /** 运单登记表单：录入前请与承运商核对；提交后等待买家确认收货。 */
  renderShipForm(hgOrder) {
    const hgMatch = this.state.hgShipping.orderId === hgOrder.orderId;
    return (
      <form
        className={orderStyles.shipForm}
        onSubmit={(hgEvent) => {
          hgEvent.preventDefault();
          this.hgShip(hgOrder.orderId);
        }}
      >
        <span className={styles.formHint}>
          登记运单后请等待买家确认收货；录入前请与承运商核对运单号。
        </span>
        <div className={orderStyles.shipGrid}>
          <label>
            承运商
            <input
              required
              maxLength={64}
              value={hgMatch ? this.state.hgShipping.carrier : ""}
              onChange={(hgEvent) =>
                this.hgUpdateShipping(
                  hgOrder.orderId,
                  "carrier",
                  hgEvent.target.value
                )
              }
            />
          </label>
          <label>
            运单号
            <input
              required
              maxLength={128}
              value={hgMatch ? this.state.hgShipping.trackingNumber : ""}
              onChange={(hgEvent) =>
                this.hgUpdateShipping(
                  hgOrder.orderId,
                  "trackingNumber",
                  hgEvent.target.value
                )
              }
            />
          </label>
        </div>
        <div>
          <button
            type="submit"
            className={styles.btn}
            disabled={this.state.hgBusy}
          >
            确认发货
          </button>
        </div>
      </form>
    );
  }


  /** 使用相邻游标翻页，加载或发货时锁定分页，避免跳过当前页。 */
  renderOrders() {
    const { hgOrders, hgPage, hgCursors, hgLoading, hgBusy } = this.state; // 当前页数据、页码、游标历史和操作状态。
    if (hgLoading && !hgOrders.length) {
      return <p role="status" className={styles.loading}>正在加载本店订单...</p>;
    }
    if (this.state.hgError && !hgOrders.length) {
      return (
        <button type="button" className={styles.btnGhost} onClick={() => this.hgLoadOrders(hgPage)}>
          重新加载订单
        </button>
      );
    }
    return (
      <HGCollectionView
        items={hgOrders}
        getKey={(hgOrder) => hgOrder.orderId}
        renderCell={this.renderOrderCard}
        layout={HG_COLLECTION_LAYOUT.LIST}
        fillHeight={false}
        align="left"
        loading={hgLoading || hgBusy}
        pageKey={hgPage}
        ariaLabel="本店实物订单列表"
        emptyText="暂无本店订单，买家支付实物商品后，订单会出现在这里等待发货。"
        pagination={{
          mode: "cursor",
          current: hgPage,
          pageSize: HG_MALL_ORDER_PAGE_SIZE,
          hideOnSinglePage: false, // 只有一页时也显示页码和禁用的翻页按钮。
          hasPreviousPage: hgPage > 1,
          hasNextPage: Boolean(hgCursors[hgPage]),
        }}
        onChange={({ current }) => this.hgLoadOrders(current)}
      />
    );
  }

  render() {
    const {
      hgMerchant,
      hgStatusLoading,
      hgError,
      hgNotice,
    } = this.state;
    return (
      <div className={styles.page}>
        {hgError && (
          <p role="alert" className={styles.errorBar}>
            {hgError}
          </p>
        )}
        {hgNotice && (
          <p role="status" className={styles.noticeBar}>
            {hgNotice}
          </p>
        )}
        <section className={styles.panel} aria-label="本店实物订单与发货">
          <div className={styles.head}>
            <h2>本店实物订单与发货</h2>
            {hgMerchant?.shopName && (
              <span className={styles.headSmall}>
                店铺：{hgMerchant.shopName}
              </span>
            )}
            {hgMerchant?.status === 1 && (
              <HGPermissionGate
                permission={HG_PERMISSIONS.MALL_ORDER_READ}
                scopeType="shop"
                scopeId={hgMerchant.merchantId}
              >
                <HGSimEntry to={ROUTE_PATH.COMMERCE_SIM_MERCHANT}>
                  本店交易
                </HGSimEntry>
              </HGPermissionGate>
            )}
          </div>
          <p className={styles.desc}>
            买家支付后在此登记承运商与运单号；买家确认收货后订单结算。运单由商家人工录入，非快递轨迹。
          </p>
          {hgStatusLoading ? (
            <p role="status" className={styles.loading}>
              正在读取商家状态...
            </p>
          ) : hgMerchant?.status === 1 ? (
            this.renderOrders()
          ) : (
            <div className={styles.empty}>
              <strong>尚未开通商家权限</strong>
              <span>
                完成「商家入驻申请」并通过审核后，即可在这里处理本店订单。
              </span>
            </div>
          )}
        </section>
      </div>
    );
  }
}

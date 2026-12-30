/*
 * @Description: 个人中心主页面，左侧菜单 + 右侧内容区，布局与测试模块保持一致。
 */
import React, { Component } from "react";
import HGMenuBreadcrumb from "../../../../components/hg_breadcrumb/hg_menu_breadcrumb";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path";
import {
  hgBuildSubMenuUrl,
  hgReadSubMenuKey,
} from "../../../../components/hg_navigation/hg_sub_nav";
import HGSideMenuPage from "../../../../components/menu_component/hg_side_menu_page";
import HGImContactsPage from "../../im_contacts/hg_im_contacts_page";
import HGMallPaidOrdersPage from "../../mall/hg_mall_paid_orders_page";
import HGMallPendingOrdersPage from "../../mall/hg_mall_pending_orders/hg_mall_pending_orders_page";
import HGMerchantCoinPublishPage from "../../mall/hg_merchant_coin_publish_page";
import HGMerchantCommercePage from "../../mall/hg_merchant_commerce/hg_merchant_commerce_page.jsx";
import HGMerchantUnusedImagesPage from "../../mall/hg_merchant_commerce/hg_merchant_unused_images_page.jsx";
import HGMerchantReviewPage from "../../mall/hg_merchant_review/hg_merchant_review_page.jsx";
import HGMerchantReviewDetailPage from "../../mall/hg_merchant_review/hg_merchant_review_detail_page.jsx";
import HGMerchantMembershipPlansPage from "../../mall/hg_merchant_membership_plans_page";
import HGMerchantOrdersPage from "../../mall/hg_merchant_orders/hg_merchant_orders_page";
import HGMerchantProductEditPage from "../../mall/hg_merchant_product_edit_page";
import HGMerchantProductsPage from "../../mall/hg_merchant_products_page";
import HGMerchantPublishPage from "../../mall/hg_merchant_publish/hg_merchant_publish_page.jsx";
import HGSimOrderPage from "../../mall/hg_simulation/hg_sim_order_page.jsx";
import HGSimTradePage from "../../mall/hg_simulation/hg_sim_trade_page.jsx";
import { hgCurrentIAMUser } from "../../../iam/hg_iam_session.js";
import HGMerchantApplyPage from "./hg_merchant_apply/hg_merchant_apply_page";
import HGMFARecoveryPage from "./hg_security_center/hg_mfa_recovery_page";
import HGSecurityCenterPage from "./hg_security_center/hg_security_center_page";
import styles from "./hg_user_center.module.css";
import HGUserCenterVM, {
  USER_CENTER_MENU_ITEMS,
  USER_CENTER_MENU_KEYS,
} from "./hg_user_center_vm";

// 审核详情的返回入口和提交后的跳转共用同一个队列地址。
const hgReviewListURL = hgBuildSubMenuUrl(
  ROUTE_PATH.USER_CENTER,
  USER_CENTER_MENU_KEYS.MERCHANT_REVIEW
);

// 不显示在侧栏的商家子页沿用对应列表的高亮，并补齐面包屑。
const hgHiddenMerchantPages = new Map([
  [
    USER_CENTER_MENU_KEYS.MERCHANT_PUBLISH,
    {
      parentKey: USER_CENTER_MENU_KEYS.MERCHANT_COMMERCE,
      parentLabel: "发布商品",
      label: "新增或编辑商品",
    },
  ],
  [
    USER_CENTER_MENU_KEYS.MERCHANT_UNUSED_IMAGES,
    {
      parentKey: USER_CENTER_MENU_KEYS.MERCHANT_COMMERCE,
      parentLabel: "发布商品",
      label: "未使用商品图",
    },
  ],
  [
    USER_CENTER_MENU_KEYS.MERCHANT_REVIEW_DETAIL,
    {
      parentKey: USER_CENTER_MENU_KEYS.MERCHANT_REVIEW,
      parentLabel: "审核商品",
      label: "完整待审资料",
    },
  ],
  [
    USER_CENTER_MENU_KEYS.MERCHANT_COIN_EDIT,
    {
      parentKey: USER_CENTER_MENU_KEYS.MERCHANT_PRODUCTS,
      parentLabel: "M 币商品管理",
      label: "编辑商品资料",
    },
  ],
]);

/**
 * 个人中心页面。
 * 职责：管理左侧菜单选中态，并根据菜单 key 渲染右侧内容区。
 * 约束：订单数据由各自订单页面独立请求，页面本身不缓存收件隐私信息。
 */
class HGUserCenterPage extends Component {
  /** 子菜单由 URL 恢复，离开订单列表后返回时不再重置为默认菜单。 */
  getSelectedKey = () =>
    hgReadSubMenuKey(
      this.props.location?.search,
      HGUserCenterVM.getDefaultSelectedKey()
    );

  /**
   * 菜单选中回调：更新右侧内容区页面。
   * @param {string} key 选中的叶子节点菜单 key。
   */
  handleMenuSelect = (key) => {
    if (key === USER_CENTER_MENU_KEYS.SCAN) {
      // 进入独立 HTML 入口，同一地址也用于离线启动。
      window.location.assign(ROUTE_PATH.SCAN);
      return;
    }
    if (key === this.getSelectedKey()) return;
    this.props.navigate(hgBuildSubMenuUrl(ROUTE_PATH.USER_CENTER, key));
  };

  /** 点击祖先节点复用历史中的父页，直达时使用明确的站内目标。 */
  navigateBreadcrumb = (href) => this.props.pageNavigator.returnTo(href);

  /**
   * 渲染面包屑，帮助确认当前菜单路径。
   * @param {string} selectedKey URL 对应的子页键；隐藏页使用列表作为上一级。
   * @returns {React.ReactNode} 面包屑节点。
   */
  renderBreadcrumb = (selectedKey) => {
    const hgHiddenPage = hgHiddenMerchantPages.get(selectedKey); // 可见菜单未配置隐藏路径。
    const hgHiddenPath = hgHiddenPage
      ? [
          { key: "merchant_center", label: "商家中心" },
          { key: hgHiddenPage.parentKey, label: hgHiddenPage.parentLabel },
          { key: selectedKey, label: hgHiddenPage.label },
        ]
      : []; // 空路径时使用真实菜单树。
    return (
      <HGMenuBreadcrumb
        menuItems={USER_CENTER_MENU_ITEMS}
        selectedKey={selectedKey}
        basePath={ROUTE_PATH.USER_CENTER}
        rootLabel="个人中心"
        hiddenPath={hgHiddenPath}
        onNavigate={this.navigateBreadcrumb}
        className={styles.breadcrumb}
      />
    );
  };

  /** 待审列表保留商品编号和版本，详情页重新读取资料并核对版本。 */
  hgReviewDetailURL = ({ productId, version }) =>
    hgBuildSubMenuUrl(
      ROUTE_PATH.USER_CENTER,
      USER_CENTER_MENU_KEYS.MERCHANT_REVIEW_DETAIL,
      { productId, version }
    );

  /** 处理完待审商品后返回队列，替换已失效的详情历史项。 */
  hgReturnToReview = (hgNotice) =>
    this.props.navigate(hgReviewListURL, {
      replace: true,
      state: { hgReviewNotice: hgNotice },
    });

  /**
   * 根据当前菜单 key 渲染右侧内容区。
   * @returns {React.ReactNode} 右侧内容节点。
   */
  renderContent = () => {
    const selectedKey = this.getSelectedKey(); // URL 对应的业务菜单，浏览器前进/后退自动恢复。
    if (selectedKey === USER_CENTER_MENU_KEYS.UNPAID) {
      return (
        <>
          <HGMallPendingOrdersPage />
        </>
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.REVIEW) {
      return (
        <>
          <HGMallPaidOrdersPage />
        </>
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT) {
      // 商家入驻申请只展示申请卡片；商品、发布与订单由下面的子菜单各自渲染。
      return <HGMerchantApplyPage hgApplyOnly />;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_PRODUCTS) {
      return <HGMerchantProductsPage />;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_COIN_EDIT) {
      const hgProductId =
        new URLSearchParams(this.props.location?.search)
          .get("productId")
          ?.trim() || ""; // 缺少编号时由编辑页给出提示。
      return (
        <HGMerchantProductEditPage
          key={hgProductId}
          hgProductId={hgProductId}
        />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_PUBLISH) {
      const hgProductId =
        new URLSearchParams(this.props.location?.search).get("productId") || ""; // 管理列表进入草稿编辑时携带业务编号。
      return (
        <HGMerchantPublishPage
          key={hgProductId || "new"}
          hgProductId={hgProductId}
        />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_COIN_PUBLISH) {
      return <HGMerchantCoinPublishPage />;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_ORDERS) {
      return <HGMerchantOrdersPage />;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_COMMERCE) {
      const hgUnusedImagesURL = hgBuildSubMenuUrl(
        ROUTE_PATH.USER_CENTER,
        USER_CENTER_MENU_KEYS.MERCHANT_UNUSED_IMAGES
      ); // 未使用商品图从发布商品页进入，支持刷新和浏览器返回。
      return <HGMerchantCommercePage hgUnusedImagesURL={hgUnusedImagesURL} />;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_UNUSED_IMAGES) {
      return <HGMerchantUnusedImagesPage />;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_REVIEW) {
      return (
        <HGMerchantReviewPage
          hgDetailURL={this.hgReviewDetailURL}
          hgNotice={this.props.location?.state?.hgReviewNotice}
        />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_REVIEW_DETAIL) {
      const hgParams = new URLSearchParams(this.props.location?.search); // 详情可直接打开或刷新。
      const hgProductId = hgParams.get("productId")?.trim() || ""; // 缺少编号时由详情页提示返回。
      const hgVersion = hgParams.get("version") || ""; // 列表中的乐观锁版本，按原始字符串比对。
      return (
        <HGMerchantReviewDetailPage
          key={`${hgProductId}:${hgVersion}`}
          hgProductId={hgProductId}
          hgVersion={hgVersion}
          hgListURL={hgReviewListURL}
          hgOnReviewed={this.hgReturnToReview}
        />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.MERCHANT_MEMBERSHIP_PLANS) {
      return <HGMerchantMembershipPlansPage />;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.CONTACTS) {
      return (
        <HGImContactsPage
          hgInitialFilter="contacts"
          pageNavigator={this.props.pageNavigator}
        />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.FRIEND_REQUESTS) {
      return (
        <HGImContactsPage
          hgInitialFilter="requests"
          pageNavigator={this.props.pageNavigator}
        />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.IM_GROUPS) {
      return (
        <HGImContactsPage
          hgInitialFilter="groups"
          pageNavigator={this.props.pageNavigator}
        />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.SIM_MERCHANT_ORDERS) {
      // 复用本店交易的服务探测、账号切换和店铺权限校验。
      return <HGSimTradePage view="merchant" location={this.props.location} embedded />;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.SIM_ORDERS) {
      // 与商城「我的订单」列表（/mall/simulation/orders 的 view="list"）同一业务组件，
      // 直接嵌入右侧内容区；owner 变化时重挂载，避免跨账号残留订单数据。
      const hgSimOwner = hgCurrentIAMUser();
      return (
        <HGSimOrderPage key={hgSimOwner} owner={hgSimOwner} view="list" />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.SCAN) {
      return <a href={ROUTE_PATH.SCAN}>打开扫描工作台</a>;
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.SECURITY_MFA) {
      return (
        <HGSecurityCenterPage
          hgRecoveryUrl={hgBuildSubMenuUrl(
            ROUTE_PATH.USER_CENTER,
            USER_CENTER_MENU_KEYS.SECURITY_MFA_RECOVERY
          )}
        />
      );
    }
    if (selectedKey === USER_CENTER_MENU_KEYS.SECURITY_MFA_RECOVERY) {
      return (
        <HGMFARecoveryPage
          hgMfaUrl={hgBuildSubMenuUrl(
            ROUTE_PATH.USER_CENTER,
            USER_CENTER_MENU_KEYS.SECURITY_MFA
          )}
        />
      );
    }
    return <p className={styles.placeholderText}>请选择菜单项</p>;
  };

  render() {
    const selectedKey = this.getSelectedKey(); // 与内容区使用同一导航来源。
    const hgHighlightKey =
      hgHiddenMerchantPages.get(selectedKey)?.parentKey ?? selectedKey; // 隐藏子页高亮来源列表。

    return (
      <div className={styles.userCenterContainer}>
        <HGSideMenuPage
          menuItems={USER_CENTER_MENU_ITEMS}
          selectedKey={hgHighlightKey}
          onSelect={this.handleMenuSelect}
        />
        <div className={styles.userCenterContent}>
          {this.renderBreadcrumb(selectedKey)}
          {this.renderContent()}
        </div>
      </div>
    );
  }
}

export default HGUserCenterPage;

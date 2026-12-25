/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-02-03 10:29:22
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-12-24 21:25:38
 * @FilePath: /MLC_React/src/modules/pages/home_module/hg_top_nav_layout.jsx
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
// src/components/HGTopNavLayout.jsx
import React, { Component } from "react";
import { Link, Outlet } from "react-router-dom";
import HGIconPage from "../../../components/hg_icon/hg_icon_page";
import {
  HGLayoutContent as Content,
  HGLayoutFooter as Footer,
  HGLayoutHeader as Header,
  HGLayoutPage as Layout,
} from "../../../components/hg_layout/hg_layout_page";
import HGMenuPage from "../../../components/hg_menu/hg_menu_page";
import { hgMessage as message } from "../../../components/hg_message/hg_message_page";
import HGModalPage from "../../../components/hg_modal/hg_modal_page";
import { PAGE } from "../../../components/hg_navigation/hg_page_registry";
import { HG_STORES } from "../../../infrastructure/database/HGDatabaseSchema";
import { hgLocalDataService } from "../../../infrastructure/storage/HGLocalDataService";
import { hgEvaluateAccess } from "../../../modules/iam/hg_access_evaluator";
import { hgRevokeIAMLogin } from "../../../modules/iam/hg_iam_api";
import { HGIAMContext } from "../../../modules/iam/hg_iam_provider";
import { hgCurrentIAMUser } from "../../../modules/iam/hg_iam_session";
import { HG_PERMISSIONS } from "../../../modules/iam/hg_permission_codes";
import { hgUserRepository } from "../../../modules/user/HGUserRepository";
import { logout } from "../../auth/hg_auth";
import { hgRevokeIMDevice } from "../../auth/hg_im_device";
import { HG_OPERATION_ROUTE_PERMISSIONS } from "../../router/hg_route_layout";
import { ROUTE_PATH } from "../../router/hg_router_path";
import { hgIMOwner, hgIMSessionID } from "../../storage/hg_im_session";
import HGUserProfileStorage from "../../storage/hg_user_profile_storage";
import {
  HG_IM_CONNECTION_EVENT,
  HG_IM_RECONNECT_EVENT,
} from "./hg_im_connection_events";
import styles from "./hg_top_nav_layout.module.css";
import { hgTopNavKeyForPath } from "./hg_top_nav_selection";

class HGTopNavLayout extends Component {
  static contextType = HGIAMContext;
  hgMounted = false; // 页面挂载标记；卸载后忽略延迟返回的管理员状态。
  hgLoggingOut = false; // 退出请求进行中，防止重复撤销和清空后续账号的登录态。
  hgConnectionOwner = ""; // 上一次连接状态所属账号；切换账号时不沿用旧状态。
  hgTabHistory = new Map(); // 按路由 entry key 保存展示归属；同 URL 从不同栏目进入时不会互相覆盖。
  /**
   * 构造函数：初始化当前导航选中态和头像浮层状态，并创建浮层容器引用。
   */
  constructor(props) {
    super(props);
    this.state = {
      current: this.getCurrentPage(), // 当前高亮 Tab；直达无明确归属的路径时为空，不默认高亮 Chat。
      showUserDropdown: false, // 头像浮层显示状态，不再修改页面的 Tab 归属。
      hgNavigationOpen: false, // 手机菜单或平板抽屉是否打开。
      hgChatFailed: false, // 仅当前账号实时连接最终失败时标红；消息操作在断线时失败关闭。
      hgProfile: HGUserProfileStorage.getUserProfile(), // 当前标签页展示资料；null 时才读取 IndexedDB。
    };
    this.avatarMenuRef = React.createRef(); // 顶栏头像和列表的外部点击范围。
    this.hgNavTrigger = React.createRef(); // Safari 触屏不会自动聚焦按钮，关闭抽屉时显式归还。
  }

  /**
   * 生命周期挂载：同步当前路由对应菜单高亮，并注册全局点击监听用于外部点击关闭浮层。
   */
  componentDidMount() {
    // 监听路由变化（通过 props.location 由 HOC 提供）
    this.updateCurrentPage();
    document.addEventListener("pointerdown", this.handleDocumentClick);
    this.hgMounted = true;
    this.hgUnsubscribeProfile = hgLocalDataService.subscribe(
      HG_STORES.USERS,
      this.hgLoadProfile
    );
    this.hgLoadProfile();
    window.addEventListener(HG_IM_CONNECTION_EVENT, this.hgOnChatConnection);
    window.addEventListener("hg:auth-changed", this.hgResetChatConnection);
  }

  /**
   * 生命周期更新：路由变化时刷新菜单高亮，并自动关闭头像下拉层。
   * @param {object} prevProps 更新前 props。
   */
  componentDidUpdate(prevProps) {
    if (prevProps.location !== this.props.location) {
      this.updateCurrentPage();
      this.setState({ showUserDropdown: false, hgNavigationOpen: false });
    } else if (
      !prevProps.hgDesktop &&
      this.props.hgDesktop &&
      this.state.hgNavigationOpen
    ) {
      this.hgCloseNavigation();
    } else if (
      prevProps.hgDesktop &&
      !this.props.hgDesktop &&
      this.state.showUserDropdown
    ) {
      this.setState({ showUserDropdown: false });
    }
  }

  /**
   * 生命周期卸载：移除全局点击监听，避免事件泄漏。
   */
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgUnsubscribeProfile?.();
    window.removeEventListener(HG_IM_CONNECTION_EVENT, this.hgOnChatConnection);
    window.removeEventListener("hg:auth-changed", this.hgResetChatConnection);
    document.removeEventListener("pointerdown", this.handleDocumentClick);
  }

  /**
   * 根据当前 pathname 计算菜单高亮 key。
   * @returns {string} 对应 Menu key。
   */
  getCurrentPage = () => {
    const location = this.props.location; // Router 注入的当前历史项，包括同路径不同 query 的 entry。
    const path = location?.pathname || "/"; // 未注入路由时仅按首页处理。
    return (
      this.hgTabHistory.get(location?.key) ??
      hgTopNavKeyForPath(path, ROUTE_PATH) ??
      this.state?.current ??
      ""
    );
  };

  /**
   * 将菜单高亮状态同步为当前路由对应 key。
   */
  updateCurrentPage = () => {
    const current = this.getCurrentPage(); // 新历史项继承来源；POP 使用该项原来记录的归属。
    if (this.props.location?.key)
      this.hgTabHistory.set(this.props.location.key, current);
    this.setState({ current });
  };

  /**
   * 处理顶部菜单点击高亮。
   * @param {{key: string}} e antd Menu 点击事件对象。
   */
  handleClick = (e) => {
    // 高亮只在路由真正变化后更新；修饰键打开新标签页不能改变当前页的 Tab。
    // 从其他路由进入时新页面会自动建连；仅同路由点击才通知存活的 VM，避免重复建连。
    if (
      e.key === "home" &&
      this.props.location?.pathname === ROUTE_PATH.HOME &&
      import.meta.env.MODE === "debug"
    ) {
      window.dispatchEvent(new Event(HG_IM_RECONNECT_EVENT));
    }
  };

  /** 只接受当前账号的安全状态文案；一次失败只弹一次 toast，恢复后清除红色。 */
  hgOnChatConnection = (hgEvent) => {
    const { owner, state, reason } = hgEvent.detail || {};
    if (!owner || owner !== hgIMOwner()) return;
    this.hgConnectionOwner = owner;
    const hgFailed = state === "failed";
    if (hgFailed && !this.state.hgChatFailed)
      message.error(reason || "聊天实时连接失败，请等待 WebSocket 恢复", 8000);
    if (hgFailed || state === "connected" || state === "idle")
      this.setState({ hgChatFailed: hgFailed });
  };

  /** 账号或聊天页关闭时清理旧账号的连接提示。 */
  hgResetChatConnection = () => {
    this.hgConnectionOwner = "";
    if (this.hgMounted) this.setState({ hgChatFailed: false });
  };

  /**
   * 点击头像切换浮层显示状态。
   * 约束：进入账号相关页面时只高亮头像，不自动打开浮层；浮层仅由此点击事件触发。
   */
  toggleUserDropdown = () => {
    this.setState((prevState) => {
      const nextShowUserDropdown = !prevState.showUserDropdown;
      return {
        showUserDropdown: nextShowUserDropdown,
      };
    });
  };

  /**
   * 点击页面其他区域时关闭头像下拉浮层。
   * @param {PointerEvent} event 文档级鼠标或触摸事件。
   * 约束：若点击点不在头像浮层容器内则强制关闭。
   */
  handleDocumentClick = (event) => {
    if (
      this.state.showUserDropdown &&
      !this.avatarMenuRef.current?.contains(event.target)
    ) {
      this.setState({
        showUserDropdown: false,
      });
    }
  };

  /**
   * 获取本地缓存用户资料。
   * @returns {Object} 当前可用于页面展示的用户资料；无缓存时返回空对象。
   */
  getUserProfile = () => {
    return this.state.hgProfile || {};
  };

  /** 组件已有资料优先使用；无值时读取与当前账号绑定的本地非敏感字段。 */
  hgLoadProfile = async () => {
    const owner = hgCurrentIAMUser();
    const sessionProfile = HGUserProfileStorage.getUserProfile();
    if (sessionProfile?.user_id === owner) {
      if (this.hgMounted) this.setState({ hgProfile: sessionProfile });
      return;
    }
    if (!owner) {
      if (this.hgMounted) this.setState({ hgProfile: null });
      return;
    }
    const cached = await hgUserRepository.getProfile(owner).catch(() => null);
    if (this.hgMounted && owner === hgCurrentIAMUser())
      this.setState({ hgProfile: cached || null });
  };

  /**
   * 获取用户展示名称。
   * @param {Object} userProfile 本地缓存用户资料。
   * @returns {string} 优先昵称，其次用户名，最后使用默认占位。
   */
  getUserDisplayName = (userProfile) => {
    return (
      userProfile.nickname ||
      userProfile.username ||
      userProfile.userName ||
      "用户"
    );
  };

  /**
   * 获取头像图片地址。
   * @param {Object} userProfile 本地缓存用户资料。
   * @returns {string} 可展示的头像地址；无头像时返回空字符串。
   */
  getUserAvatarUrl = (userProfile) => {
    return userProfile.avatar_url || userProfile.avatarUrl || "";
  };

  /**
   * 获取头像文字占位。
   * @param {string} displayName 用户展示名称。
   * @returns {string} 截取后的头像文字，限制长度避免撑破圆形容器。
   */
  getAvatarText = (displayName) => {
    return displayName.slice(0, 2).toUpperCase();
  };

  /**
   * 获取用户信息副标题。
   * @param {Object} userProfile 本地缓存用户资料。
   * @returns {string} 优先展示签名，其次邮箱、手机号；都不存在则为空。
   */
  getUserSubtitle = (userProfile) => {
    return (
      userProfile.signature || userProfile.email || userProfile.phone || ""
    );
  };

  /**
   * 打开个人中心页面。
   * 约束：先关闭浮层，再执行路由跳转。
   */
  gotoUserProfile = () => {
    this.setState({ showUserDropdown: false });
    this.props.pageNavigator.open({ page: PAGE.EDIT_USER_INFO });
  };

  /**
   * 跳转到内容管理页面（投稿、课程管理）。
   * 约束：先关闭浮层，再执行路由跳转。
   */
  gotoPersonalCenter = () => {
    this.setState({ showUserDropdown: false });
    this.props.pageNavigator.open({ page: PAGE.PERSONAL_CENTER });
  };

  /**
   * 退出登录：先撤销本标签页聊天设备，再撤销登录会话。
   * 旧凭据遭 401 时直接结束本地登录并说明远端未确认；其他失败由用户决定。
   */
  gotoLogoutPage = async () => {
    if (this.hgLoggingOut) return;
    this.hgLoggingOut = true;
    const hgOwner = hgIMOwner(); // 异步撤销期间若账号切换，不清空新账号登录态。
    const hgSessionID = hgIMSessionID(); // 同账号重新登录会更换 sid，不清空新会话。
    const hgSameSession = () =>
      hgIMOwner() === hgOwner && hgIMSessionID() === hgSessionID;
    this.setState({ showUserDropdown: false });
    const hgFinishLocalLogout = () => {
      if (!hgSameSession()) return; // 异步请求返回后仍须检查账号及会话归属。
      logout();
      this.props.pageNavigator.open({ page: PAGE.LOGIN });
    };
    try {
      if (import.meta.env.MODE === "debug") {
        try {
          await hgRevokeIMDevice(false, true);
        } catch (hgError) {
          if (!hgSameSession()) return;
          if (hgError?.type === "AUTH_ERROR" && hgError.status === 401) {
            message.warning(
              "旧登录态已无法鉴权，设备及服务端会话撤销未确认；仅清除本地登录态。",
              8000
            );
            hgFinishLocalLogout();
            return;
          }
          message.warning("设备撤销未确认，仍可能占用聊天设备名额。", 8000);
          if (
            !window.confirm(
              "设备撤销失败。是否仅退出本地登录？该设备可能继续占用名额。"
            )
          )
            return;
        }
      }
      if (!hgSameSession()) return;
      try {
        await hgRevokeIAMLogin();
      } catch (hgError) {
        if (!hgSameSession()) return;
        if (hgError?.type === "AUTH_ERROR" && hgError.status === 401) {
          message.warning(
            "旧登录态已无法鉴权，服务端会话撤销未确认；仅清除本地登录态。",
            8000
          );
          hgFinishLocalLogout();
          return;
        }
        message.warning("服务端会话或实时连接撤销未确认。", 8000);
        if (
          !window.confirm(
            "服务端撤销未确认，是否仅退出本地登录？旧连接可能仍存活。"
          )
        )
          return;
      }
      hgFinishLocalLogout();
    } finally {
      this.hgLoggingOut = false;
    }
  };

  /** 各布局复用同一套一级入口及 IAM 条件，路由守卫仍负责准入。 */
  hgNavItems = () => {
    const hgAllowed = (permission) =>
      this.context?.status === "ready" &&
      hgEvaluateAccess(this.context.snapshot, { permission }).allowed;
    return [
      {
        key: "home",
        path: ROUTE_PATH.HOME,
        title: "Chat",
        mobileTitle: "聊天",
        icon: "home",
      },
      {
        key: "products",
        path: ROUTE_PATH.PRODUCTS,
        title: "商品",
        icon: "dashboard",
      },
      {
        key: "message",
        path: ROUTE_PATH.MESSAGE_CENTER,
        title: "消息中心",
        mobileTitle: "消息",
        icon: "mail",
      },
      ...(HG_OPERATION_ROUTE_PERMISSIONS.some(hgAllowed)
        ? [
            {
              key: "operation",
              path: ROUTE_PATH.OPERATION_MANAGEMENT,
              title: "运维管理",
              icon: "admin",
            },
          ]
        : []),
      ...(hgAllowed(HG_PERMISSIONS.CRAWLER_READ)
        ? [
            {
              key: "crawler",
              path: ROUTE_PATH.CRAWLER_PLATFORM,
              title: "采集平台",
              icon: "tree",
            },
          ]
        : []),
      {
        key: "test_module",
        path: ROUTE_PATH.TEST_MODULE,
        title: "测试模块",
        icon: "table",
      },
      {
        key: "bili_douga",
        path: ROUTE_PATH.BILI_DOUGA,
        title: "B站动画",
        icon: "video",
      },
      {
        key: "profile",
        path: ROUTE_PATH.USER_CENTER,
        title: "个人中心",
        mobileTitle: "我的",
        icon: "user",
      },
    ];
  };

  /** 各入口共享连接故障提示及选中态；桌面仍由 HGMenuPage 处理点击。 */
  renderNavLink = (item, current, variant) => {
    const hgFailed =
      item.key === "home" &&
      this.state.hgChatFailed &&
      this.hgConnectionOwner === hgIMOwner();
    const hgActive =
      current === item.key ||
      (item.key === "profile" &&
        variant === "tab" &&
        ["avatar", "personal_center"].includes(current));
    return (
      <Link
        key={item.key}
        to={item.path}
        className={[styles.menuLink, hgFailed && styles.menuLinkFailed]
          .filter(Boolean)
          .join(" ")}
        aria-current={hgActive ? "page" : undefined}
        onClick={
          variant === "top"
            ? undefined
            : () => {
                this.handleClick(item);
                if (variant === "drawer") this.hgCloseNavigation();
              }
        }
      >
        {variant !== "top" && (
          <HGIconPage className={styles.navIcon} type={item.icon} />
        )}
        {variant === "tab" ? item.mobileTitle || item.title : item.title}
      </Link>
    );
  };

  /** PC 保留横向菜单及选中动画。 */
  renderTopMenu = (current, items = this.hgNavItems()) => {
    return (
      <HGMenuPage
        theme="dark"
        mode="horizontal"
        selectedKeys={[current]}
        onClick={this.handleClick}
        className={styles.topMenu}
        items={items.map((item) => ({
          key: item.key,
          label: this.renderNavLink(item, current, "top"),
        }))}
      />
    );
  };

  /**
   * 渲染头像按钮及用户下拉菜单。
   * @param {string} current 当前选中的菜单 key。
   * @param {boolean} showUserDropdown 是否显示用户下拉菜单。
   * @returns {React.ReactNode} 头像区域节点。
   */
  renderAvatarMenu = (current, showUserDropdown) => {
    const userProfile = this.getUserProfile();
    const userDisplayName = this.getUserDisplayName(userProfile);
    const userAvatarUrl = this.getUserAvatarUrl(userProfile);
    const avatarText = this.getAvatarText(userDisplayName);
    const userSubtitle = this.getUserSubtitle(userProfile);
    const avatarButtonClassName = `${styles.avatarButton} ${
      current === "avatar" || showUserDropdown ? styles.avatarButtonActive : ""
    }`;

    return (
      <div className={styles.avatarWrap} ref={this.avatarMenuRef}>
        <button
          type="button"
          className={avatarButtonClassName}
          aria-label="账号菜单"
          aria-expanded={showUserDropdown}
          onClick={this.toggleUserDropdown}
        >
          {userAvatarUrl ? (
            <img
              className={styles.avatarImage}
              src={userAvatarUrl}
              alt={userDisplayName}
            />
          ) : (
            <span className={styles.avatarText}>{avatarText}</span>
          )}
        </button>
        {showUserDropdown ? (
          <div className={styles.userDropdown}>
            <div className={styles.userInfoCard}>
              <div className={styles.userInfoAvatar}>
                {userAvatarUrl ? (
                  <img
                    className={styles.userInfoAvatarImage}
                    src={userAvatarUrl}
                    alt={userDisplayName}
                  />
                ) : (
                  avatarText
                )}
              </div>
              <div className={styles.userInfoText}>
                <div className={styles.userName}>{userDisplayName}</div>
                {userSubtitle ? (
                  <div className={styles.userSubtitle}>{userSubtitle}</div>
                ) : null}
              </div>
            </div>
            <div className={styles.dropdownDivider} />
            <button
              type="button"
              className={styles.dropdownItem}
              onClick={this.gotoUserProfile}
            >
              个人中心
            </button>
            <button
              type="button"
              className={styles.dropdownItem}
              onClick={this.gotoPersonalCenter}
            >
              内容管理
            </button>
            <button
              type="button"
              className={styles.dropdownItem}
              onClick={this.gotoLogoutPage}
            >
              退出登录
            </button>
          </div>
        ) : null}
      </div>
    );
  };

  /** 关闭导航时归还焦点，页面切换也通过同一开关收起。 */
  hgCloseNavigation = () => this.setState({ hgNavigationOpen: false });

  /** 手机使用页面标题与站内返回，平板复用同一折叠入口。 */
  renderCompactHeader = () => {
    const { title = "MLC", backTo } = this.props.hgLayout ?? {}; // 标题和直达时的返回目标由路由提供。
    return (
      <div className={styles.compactHeader}>
        {backTo && (
          <Link
            className={styles.headerAction}
            to={backTo}
            aria-label="返回"
            onClick={(event) =>
              this.props.pageNavigator.backFromLink(event, backTo)
            }
          >
            <HGIconPage type="arrow-left" />
          </Link>
        )}
        <strong className={styles.mobileTitle}>{title}</strong>
        <button
          ref={this.hgNavTrigger}
          type="button"
          className={styles.headerAction}
          aria-label="打开导航"
          aria-haspopup="dialog"
          aria-expanded={this.state.hgNavigationOpen}
          onClick={() => this.setState({ hgNavigationOpen: true })}
        >
          <HGIconPage type="menu" />
        </button>
      </div>
    );
  };

  /** 手机底栏展示高频入口；其他栏目及账号操作统一在抽屉中。 */
  renderCompactNavigation = (current, items, showTabBar) => (
    <>
      {showTabBar && (
        <nav className={styles.tabBar} aria-label="手机主导航">
          {items
            .filter((item) => item.mobileTitle || item.key === "products")
            .map((item) => this.renderNavLink(item, current, "tab"))}
        </nav>
      )}
      <HGModalPage
        visible={this.state.hgNavigationOpen}
        title="站点导航"
        desktopMode="drawer"
        size="small"
        onClose={this.hgCloseNavigation}
        returnFocus={this.hgNavTrigger.current}
      >
        <nav className={styles.drawerLinks} aria-label="全部栏目">
          {items.map((item) => this.renderNavLink(item, current, "drawer"))}
          <Link className={styles.menuLink} to={ROUTE_PATH.PERSONAL_CENTER}>
            内容管理
          </Link>
          <Link className={styles.menuLink} to={ROUTE_PATH.EDIT_USER_INFO}>
            账号设置
          </Link>
          <button
            type="button"
            className={styles.dropdownItem}
            onClick={() => {
              this.hgCloseNavigation();
              void this.gotoLogoutPage();
            }}
          >
            退出登录
          </button>
        </nav>
      </HGModalPage>
    </>
  );

  /** 两种页头共享同一个 Outlet；CSS 切换不影响业务组件实例。 */
  renderHeader = (current, showUserDropdown, items) => {
    return (
      <Header className={styles.header}>
        <div className={styles.logo} />
        {this.renderTopMenu(current, items)}
        {this.renderAvatarMenu(current, showUserDropdown)}
        {this.renderCompactHeader()}
      </Header>
    );
  };

  /**
   * 渲染子路由内容容器。
   * @returns {React.ReactNode} 页面内容节点。
   */
  renderContent = () => {
    // 路由指定由页面提供外间距时，主内容容器只补横向安全区。
    const contentClass =
      this.props.hgLayout?.contentPadding === "page"
        ? `${styles.content} ${styles.contentWithPagePadding}`
        : styles.content;
    return (
      <Content className={contentClass}>
        <div className={styles.contentWrapper}>
          <Outlet /> {/* 渲染子路由 */}
        </div>
      </Content>
    );
  };

  /**
   * 渲染页面页脚。
   * @returns {React.ReactNode} 页面页脚节点。
   */
  renderFooter = () => {
    return (
      <Footer className={styles.footer}>
        Copyright © 2026 MLC. All Rights Reserved.
      </Footer>
    );
  };

  /**
   * 组件主渲染：顶部导航 + 头像下拉 + 子路由内容容器 + 页脚。
   * @returns {React.ReactNode} 布局根节点。
   */
  render() {
    const { current, showUserDropdown } = this.state;
    const items = this.hgNavItems(); // 单次渲染复用同一授权菜单集。
    const hgLayout = this.props.hgLayout; // 末级路由的展示元数据。
    const showTabBar = hgLayout?.showTabBar !== false;
    const layoutClass = [
      styles.layout,
      showTabBar && styles.layoutWithTab,
      hgLayout?.scrollMode === "viewport" && styles.viewportLayout,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <Layout className={layoutClass}>
        {this.renderHeader(current, showUserDropdown, items)}
        {this.renderContent()}
        {this.renderFooter()}
        {this.renderCompactNavigation(current, items, showTabBar)}
      </Layout>
    );
  }
}

export default HGTopNavLayout;

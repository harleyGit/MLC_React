/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-05-24
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-11-14 22:50:44
 * @FilePath: /MLC_React/src/modules/pages/operation_management/hg_operation_management_page.jsx
 * @Description: 运维管理主页面，左侧多级菜单 + 右侧内容区
 */
import React, { Component, lazy, Suspense } from "react";
import HGMenuBreadcrumb from "../../../components/hg_breadcrumb/hg_menu_breadcrumb";
import HGLoading from "../../../components/hg_loading/hg_loading";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path";
import {
  hgBuildSubMenuUrl,
  hgReadSubMenuKey,
  hgResolveHighlightKey,
} from "../../../components/hg_navigation/hg_sub_nav";
import HGSideMenuPage from "../../../components/menu_component/hg_side_menu_page";
import { HGIAMContext } from "../../../modules/iam/hg_iam_provider";
import {
  hgCanOpenOperation,
  hgFilterOperationMenu,
} from "../../../modules/iam/hg_menu_access";
import HGSimTradeVM from "../mall/hg_trade/hg_sim_trade_vm.jsx";
import styles from "./hg_operation_management.module.css";
import HGOperationManagementVM, {
  OPERATION_MENU_ITEMS,
} from "./hg_operation_management_vm";

const hgSimulationMenus = [
  "mall_sim_bank",
  "mall_sim_logistics",
  "mall_sim_cases",
  "mall_payment_reconcile",
]; // 下列入口必须由隔离服务确认。
// 真实业务页按菜单项独立拆包；占位页保留同步渲染，避免无意义的小 chunk。
const HGAdminAddPage = lazy(() => import("./admin_add/hg_admin_add_page"));
const HGAdminListPage = lazy(() => import("./admin_list/hg_admin_list_page"));
// 只从管理员列表进入时加载授权表单与角色目录。
const HGAdminRoleManagePage = lazy(() =>
  import("./admin_role_manage/hg_admin_role_manage_page")
);
const HGAdminRoleAssignPage = lazy(() =>
  import("./admin_role_assign/hg_admin_role_assign_page")
);
const HGEmployeeRolePage = lazy(() =>
  import("./employee_role/hg_employee_role_page")
);
const HGOwnerAssetLookupPage = lazy(() =>
  import("./file_management/file_list/hg_owner_asset_lookup_page")
);
const HGMediaInventoryPage = lazy(() =>
  import("./file_management/hg_media_inventory/hg_media_inventory_page")
);
const HGFileManagementPage = lazy(() =>
  import("./file_management/hg_file_management_page")
);
const HGMediaScenesPage = lazy(() =>
  import("./file_management/hg_media_scenes/hg_media_scenes_page")
);
const HGMediaSceneEditorPage = lazy(() =>
  import("./file_management/hg_media_scenes/hg_media_scene_editor_page")
);
const HGPermissionMenuPage = lazy(() => import("./hg_permission_menu_page"));
const HGRoleCreatePage = lazy(() =>
  import("./role_create/hg_role_create_page")
);
const HGRoleListPage = lazy(() => import("./role_list/hg_role_list_page"));
// 权限目录的列表与表单按子页懒加载，不增加普通角色页的请求。
const HGPermissionCatalogPage = lazy(() =>
  import("./hg_permission_catalog/hg_permission_catalog_page")
);
const HGPermissionCatalogEditorPage = lazy(() =>
  import("./hg_permission_catalog/hg_permission_catalog_editor_page")
);
const HGScopeTypePage = lazy(() => import("./scope_type/hg_scope_type_page"));
// 资源目录和新建/编辑表单独立加载，不让作用域字典页查询资源。
const HGScopeResourcePage = lazy(() =>
  import("./scope_resource/hg_scope_resource_page")
);
const HGScopeResourceEditorPage = lazy(() =>
  import("./scope_resource/hg_scope_resource_editor_page")
);
const HGSmsTemplatePage = lazy(() =>
  import("./sms_template/hg_sms_template_page")
);
const HGNotifyChannelPage = lazy(() =>
  import("./notify_channel/hg_notify_channel_page")
);
const HGNotifyDeliveryRecordsPage = lazy(() =>
  import("./notify_channel/hg_notify_delivery_records_page")
);
const HGNotifySendPage = lazy(() =>
  import("./notify_channel/hg_notify_send_page")
);
// 列表和创建子页分别挂载，只有进入创建页才加载发送表单。
const HGNotifySendCreatePage = lazy(() =>
  import("./notify_channel/hg_notify_send_create_page")
);
// 待审核页独立读取待审文案并处理审批。
const HGNotifySendReviewPage = lazy(() =>
  import("./notify_channel/hg_notify_send_review_page")
);
const HGSystemNotifyTemplatePage = lazy(() =>
  import("./system_notification/hg_system_notify_template_page")
);
// 复核页独立加载最新模板；发送页只读取发布快照。
const HGNotifyTemplatePublishPage = lazy(() =>
  import("./notify_channel/hg_notify_template_publish_page")
);
const HGBilibiliTagPage = lazy(() =>
  import("./bilibili_tag/hg_bilibili_tag_page")
);
const HGCoinOperationsPage = lazy(() =>
  import("./coin_operations/hg_coin_operations_page")
);
const HGRechargeSkuPage = lazy(() =>
  import("./hg_recharge_sku/hg_recharge_sku_page")
);
// 平台商品类目管理复用商城业务页，运维菜单仅提供独立入口。
const HGCommerceCategoryPage = lazy(() =>
  import("../mall/hg_commerce_category_page.jsx")
);
const HGPendingMerchantReviewPage = lazy(() =>
  import("./mall_review/hg_mall_review_page").then((module) => ({
    default: module.HGPendingMerchantReviewPage,
  }))
);
const HGPendingProductReviewPage = lazy(() =>
  import("./mall_review/hg_mall_review_page").then((module) => ({
    default: module.HGPendingProductReviewPage,
  }))
);
const HGPendingMediaReviewPage = lazy(() =>
  import("./mall_review/hg_mall_review_page").then((module) => ({
    default: module.HGPendingMediaReviewPage,
  }))
);
const HGPendingEditReviewPage = lazy(() =>
  import("./mall_review/hg_mall_review_page").then((module) => ({
    default: module.HGPendingEditReviewPage,
  }))
);
const HGUserProfilePage = lazy(() => import("../user/hg_user_profile_page"));
// 检测工具按需加载，不增加默认运维页面的初始化请求。
const DomainDetectPage = lazy(() =>
  import("../domain_detect/DomainDetectPage.jsx")
);

/**
 * 用户列表占位页面
 * 职责：展示用户列表内容（占位）
 */
class UserListPage extends Component {
  render() {
    return (
      <div>
        <h2>用户列表</h2>
        <p className={styles.placeholderText}>用户列表页面内容</p>
      </div>
    );
  }
}

/**
 * 权限列表占位页面
 * 职责：展示权限列表内容（占位）
 */
class PermissionListPage extends Component {
  render() {
    return (
      <div>
        <h2>权限列表</h2>
        <p className={styles.placeholderText}>权限列表页面内容</p>
      </div>
    );
  }
}

/**
 * 站点信息占位页面
 */
class SystemBasicSitePage extends Component {
  render() {
    return (
      <div>
        <h2>站点信息</h2>
        <p className={styles.placeholderText}>站点信息配置页面内容</p>
      </div>
    );
  }
}

/**
 * 邮件配置占位页面
 */
class SystemBasicEmailPage extends Component {
  render() {
    return (
      <div>
        <h2>邮件配置</h2>
        <p className={styles.placeholderText}>邮件配置页面内容</p>
      </div>
    );
  }
}

/**
 * 存储配置占位页面
 */
class SystemBasicStoragePage extends Component {
  render() {
    return (
      <div>
        <h2>存储配置</h2>
        <p className={styles.placeholderText}>存储配置页面内容</p>
      </div>
    );
  }
}

/**
 * 登录策略占位页面
 */
class SystemSecurityLoginPage extends Component {
  render() {
    return (
      <div>
        <h2>登录策略</h2>
        <p className={styles.placeholderText}>登录策略配置页面内容</p>
      </div>
    );
  }
}

/**
 * 密码策略占位页面
 */
class SystemSecurityPasswordPage extends Component {
  render() {
    return (
      <div>
        <h2>密码策略</h2>
        <p className={styles.placeholderText}>密码策略配置页面内容</p>
      </div>
    );
  }
}

/**
 * 菜单 key 到页面组件的映射表
 * 约束：key 对应 OPERATION_MENU_ITEMS 的叶子节点或已登记的隐藏子页
 *
 * 工作机制：
 * 1. 左侧菜单点击后，HGSideMenuPage 通过 onSelect 回调把菜单 key 传给 handleMenuSelect。
 * 2. handleMenuSelect 将 key 写入 selectedKey。
 * 3. renderContent 读取 PAGE_MAP[selectedKey]，拿到对应页面组件。
 * 4. 如果找到组件，就渲染 <PageComponent />；如果没找到，则显示“请选择菜单项”。
 *
 * 维护注意：
 * - 左侧菜单 key 来自 OPERATION_MENU_ITEMS，隐藏子页通过 HIDDEN_BREADCRUMB_PATHS 标注其父菜单。
 * - 这里保存的是组件类型本身，不是 JSX 实例；因此写 HGUserProfilePage，而不是 <HGUserProfilePage />。
 * - 新增菜单页面时，只需要新增页面组件 import，并在这里增加 key -> Component 的映射。
 * - user_list 当前对应真实的 HGUserProfilePage，用于替代原先的 UserListPage 占位页面。
 */
const PAGE_MAP = {
  domain_detect: DomainDetectPage,
  admin_add: HGAdminAddPage,
  admin_list: HGAdminListPage,
  admin_role_manage: HGAdminRoleManagePage,
  admin_role_assign: HGAdminRoleAssignPage,
  //HGEmployeeRolePage,
  // 用户管理：user_list 菜单必须展示真实用户资料/用户列表页。
  // user_list 对应“用户列表”菜单，需要渲染真实用户资料列表页，而不是上方的占位组件。
  user_list: HGUserProfilePage, //用户列表
  // 用户权限管理Page：已拆分为独立业务页面。
  user_permission: HGEmployeeRolePage,
  // 角色与权限管理：部分页面已经拆分为独立业务页面，部分仍是占位页面。
  role_list: HGRoleListPage, //角色列表
  role_permission_catalog: HGPermissionCatalogPage,
  role_permission_catalog_create: HGPermissionCatalogEditorPage,
  role_permission_catalog_edit: HGPermissionCatalogEditorPage,
  role_scope_type: HGScopeTypePage,
  role_scope_type_create: HGScopeTypePage,
  role_scope_type_edit: HGScopeTypePage,
  role_scope_resource: HGScopeResourcePage,
  role_scope_resource_create: HGScopeResourceEditorPage,
  role_scope_resource_edit: HGScopeResourceEditorPage,
  role_employee: HGEmployeeRolePage,
  // 创建角色页已从左侧菜单收敛为角色列表页头按钮入口；此处保留映射供 onMenuSelect("role_create") 渲染。
  role_create: HGRoleCreatePage,
  role_edit: HGRoleCreatePage,
  permission_list: PermissionListPage,
  permission_menu: HGPermissionMenuPage,
  permission_role: HGRoleListPage,
  // 系统配置：基础配置、安全配置、通知配置对应的占位/业务页面。
  system_basic_site: SystemBasicSitePage,
  system_basic_email: SystemBasicEmailPage,
  system_basic_storage: SystemBasicStoragePage,
  system_security_login: SystemSecurityLoginPage,
  system_security_password: SystemSecurityPasswordPage,
  system_notify_template: HGSystemNotifyTemplatePage,
  system_notify_template_publish: HGNotifyTemplatePublishPage,
  // 本人记录保留原菜单；创建任务从页头进入隐藏子页。
  system_notify_send: HGNotifySendPage,
  system_notify_send_create: HGNotifySendCreatePage,
  system_notify_send_review: HGNotifySendReviewPage,
  system_notify_channel: HGNotifyChannelPage,
  system_notify_delivery_records: HGNotifyDeliveryRecordsPage,
  system_notify_sms: HGSmsTemplatePage,
  // 资源管理：本人上传、本人查询和全平台盘点入口独立。
  resource_file: HGFileManagementPage,
  resource_file_list: HGOwnerAssetLookupPage,
  resource_media_inventory: HGMediaInventoryPage,
  resource_media_scenes: HGMediaScenesPage,
  resource_media_scene_edit: HGMediaSceneEditorPage,
  bilibili_douga_tags: HGBilibiliTagPage,
  coin_operations: HGCoinOperationsPage,
  hg_recharge_sku: HGRechargeSkuPage,
  // 商城管理：商品类目独立维护；四类待审资源分别维护列表状态，避免菜单切换时混用游标。
  mall_commerce_categories: HGCommerceCategoryPage,
  mall_commerce_attributes: lazy(() =>
    import("../mall/hg_commerce_attribute_editor/hg_commerce_attributes_page.jsx")
  ),
  mall_sim_bank: lazy(() =>
    import("../mall/hg_bank/hg_bank_ops.jsx")
  ),
  mall_payment_reconcile: lazy(() =>
    import("../mall/hg_payment/hg_reconcile_page.jsx")
  ),
  mall_sim_logistics: lazy(() =>
    import("../mall/hg_trade/hg_sim_trade_ops.jsx")
  ),
  mall_sim_cases: lazy(() =>
    import("../mall/hg_trade/hg_sim_trade_ops.jsx")
  ),
  mall_commerce_attribute_create: lazy(() =>
    import(
      "../mall/hg_commerce_attribute_editor/hg_commerce_attribute_editor_page.jsx"
    )
  ),
  mall_commerce_attribute_edit: lazy(() =>
    import(
      "../mall/hg_commerce_attribute_editor/hg_commerce_attribute_editor_page.jsx"
    )
  ),
  mall_pending_merchants: HGPendingMerchantReviewPage,
  mall_pending_products: HGPendingProductReviewPage,
  mall_pending_media: HGPendingMediaReviewPage,
  mall_pending_edits: HGPendingEditReviewPage,
};

/**
 * 隐藏子页（不在左侧菜单、由列表页跳入）的映射表。
 * - parentKey：该子页应高亮的父菜单 key，使进入子页时父菜单保持高亮。
 * - breadcrumb：面包屑兜底路径，结构与 HGSideMenuVM.findPathToKey 返回一致。
 */
const HIDDEN_BREADCRUMB_PATHS = {
  admin_role_manage: {
    parentKey: "admin_list",
    breadcrumb: [
      { key: "admin", label: "管理员管理" },
      { key: "admin_list", label: "管理员列表" },
      { key: "admin_role_manage", label: "角色管理" },
    ],
  },
  mall_commerce_attribute_create: {
    parentKey: "mall_commerce_attributes",
    breadcrumb: [
      { key: "mall", label: "商城" },
      { key: "mall_commerce_attributes", label: "商品属性" },
      { key: "mall_commerce_attribute_create", label: "新建属性" },
    ],
  },
  mall_commerce_attribute_edit: {
    parentKey: "mall_commerce_attributes",
    breadcrumb: [
      { key: "mall", label: "商城" },
      { key: "mall_commerce_attributes", label: "商品属性" },
      { key: "mall_commerce_attribute_edit", label: "编辑属性" },
    ],
  },
  system_notify_send_create: {
    parentKey: "system_notify_send",
    breadcrumb: [
      { key: "system", label: "系统设置" },
      { key: "system_notify", label: "通知管理" },
      { key: "system_notify_send", label: "发送通知" },
      { key: "system_notify_send_create", label: "发送通知任务" },
    ],
  },
  resource_media_scene_edit: {
    parentKey: "resource_media_scenes",
    breadcrumb: [
      { key: "resource", label: "资源管理" },
      { key: "resource_media_scenes", label: "文件场景分类" },
      { key: "resource_media_scene_edit", label: "场景表单" },
    ],
  },
  role_scope_type_create: {
    parentKey: "role_scope_type",
    breadcrumb: [
      { key: "role", label: "角色管理" },
      { key: "role_scope_type", label: "作用域类型" },
      { key: "role_scope_type_create", label: "创建作用域类型" },
    ],
  },
  role_scope_type_edit: {
    parentKey: "role_scope_type",
    breadcrumb: [
      { key: "role", label: "角色管理" },
      { key: "role_scope_type", label: "作用域类型" },
      { key: "role_scope_type_edit", label: "编辑作用域类型" },
    ],
  },
  role_scope_resource_create: {
    parentKey: "role_scope_resource",
    breadcrumb: [
      { key: "role", label: "角色管理" },
      { key: "role_scope_resource", label: "作用域资源" },
      { key: "role_scope_resource_create", label: "添加作用域资源" },
    ],
  },
  role_scope_resource_edit: {
    parentKey: "role_scope_resource",
    breadcrumb: [
      { key: "role", label: "角色管理" },
      { key: "role_scope_resource", label: "作用域资源" },
      { key: "role_scope_resource_edit", label: "编辑作用域资源" },
    ],
  },
  role_permission_catalog_create: {
    parentKey: "role_permission_catalog",
    breadcrumb: [
      { key: "role", label: "角色管理" },
      { key: "role_permission_catalog", label: "权限管理" },
      { key: "role_permission_catalog_create", label: "新建权限" },
    ],
  },
  role_permission_catalog_edit: {
    parentKey: "role_permission_catalog",
    breadcrumb: [
      { key: "role", label: "角色管理" },
      { key: "role_permission_catalog", label: "权限管理" },
      { key: "role_permission_catalog_edit", label: "编辑权限" },
    ],
  },
  role_create: {
    parentKey: "role_list",
    breadcrumb: [
      { key: "role", label: "角色管理" },
      { key: "role_list", label: "角色列表" },
      { key: "role_create", label: "创建角色" },
    ],
  },
  role_edit: {
    parentKey: "role_list",
    breadcrumb: [
      { key: "role", label: "角色管理" },
      { key: "role_list", label: "角色列表" },
      { key: "role_edit", label: "编辑角色" },
    ],
  },
};

/**
 * 运维管理主页面组件
 * 职责：左侧多级菜单 + 右侧内容区，根据选中菜单项渲染对应页面
 * 约束：使用 HGSideMenuPage 组件渲染菜单，PAGE_MAP 映射右侧内容
 */
class HGOperationManagementPage extends Component {
  static contextType = HGIAMContext;
  state = { simOwner: "", simAvailable: false, simChecking: false }; // 能力和查询状态均绑定当前运维账号。
  static hgRefreshedPolicy = ""; // 路由守卫复核时会卸载本页，跨挂载仅保存最近核过的账号和策略版本。
  simScope = null; // 当前运维能力探测，退出或换账号时终止。
  simProbed = ""; // 最近探测的账号；空值表示未发起。

  componentDidMount() {
    this.checkSimulation();
  }
  componentDidUpdate() {
    this.checkSimulation();
  }
  componentWillUnmount() {
    this.simScope?.abort();
  }

  checkSimulation = (force = false) => {
    const snapshot = this.context?.snapshot; // 同一真实 IAM 授权快照决定能否查询能力。
    const hgPolicy = `${snapshot?.user_id}:${snapshot?.policy_version}`; // 旧本地快照在策略变更后仍可能未过期。
    if (
      import.meta.env.MODE === "debug" &&
      this.context?.status === "ready" &&
      snapshot?.user_id &&
      snapshot.roles?.includes("super_admin") &&
      HGOperationManagementPage.hgRefreshedPolicy !== hgPolicy &&
      hgSimulationMenus.some((key) => !hgCanOpenOperation(snapshot, key))
    ) {
      HGOperationManagementPage.hgRefreshedPolicy = hgPolicy;
      void this.context.refresh({ sync: false });
      return;
    }
    const owner =
      this.context?.status === "ready" &&
      hgSimulationMenus.some((key) => hgCanOpenOperation(snapshot, key))
        ? snapshot.user_id
        : "";
    if (owner === this.simProbed && !force) return;
    this.simScope?.abort();
    this.simProbed = owner;
    if (!owner) return;
    const scope = new AbortController();
    this.simScope = scope;
    this.setState({ simOwner: owner, simAvailable: false, simChecking: true });
    void HGSimTradeVM.capabilities({ owner, signal: scope.signal })
      .then((capability) => {
        if (!scope.signal.aborted)
          this.setState({
            simOwner: owner,
            simAvailable: capability?.simulation === true,
            simChecking: false,
          });
      })
      .catch(() => {
        if (!scope.signal.aborted)
          this.setState({
            simOwner: owner,
            simAvailable: false,
            simChecking: false,
          });
      });
  };

  hasSimulation() {
    return (
      this.state.simAvailable &&
      this.state.simOwner === this.context?.snapshot?.user_id
    );
  }
  /** 隐藏子页 -> 父菜单 key 的映射，用于菜单高亮。 */
  static HIDDEN_PARENT_KEY = Object.fromEntries(
    Object.entries(HIDDEN_BREADCRUMB_PATHS).map(([key, cfg]) => [
      key,
      cfg.parentKey,
    ])
  );

  /**
   * 当前子页 key：以 URL query 为唯一事实来源，复用 react-router 历史栈实现 push/pop。
   * 无参数时回落到默认菜单项。
   */
  getSelectedKey = () =>
    hgReadSubMenuKey(
      this.props.location?.search,
      HGOperationManagementVM.getDefaultSelectedKey()
    );

  /**
   * 菜单切换写入历史；后退、前进按相同 URL 恢复子页，重复点击不新增历史。
   * @param {string} key 叶子菜单 key
   */
  handleMenuSelect = (key) => {
    if (key === this.getSelectedKey()) return;
    this.props.navigate(
      hgBuildSubMenuUrl(ROUTE_PATH.OPERATION_MANAGEMENT, key)
    );
  };

  /**
   * 子页跳转（push）：进入隐藏子页（如创建角色），压入历史栈。
   * 返回时后退一步即可回到来源列表页。
   * @param {string} key 目标子页 key
   * @param {Object} params 编辑对象标识，默认无额外参数。
   * @param {Object|undefined} state 当前历史项的非敏感页面数据；刷新和前进/后退时由浏览器 history 保留。
   */
  pushPage = (key, params = {}, state = undefined) => {
    const { navigate } = this.props;
    navigate(
      hgBuildSubMenuUrl(ROUTE_PATH.OPERATION_MANAGEMENT, key, params),
      state === undefined ? undefined : { state }
    );
  };

  /** 有来源时与浏览器后退一致；直达编辑网址时回到明确父列表。 */
  back = () => {
    const parent = HIDDEN_BREADCRUMB_PATHS[this.getSelectedKey()]?.parentKey; // 隐藏子页对应的列表。
    if (parent)
      return this.props.pageNavigator.back(
        hgBuildSubMenuUrl(ROUTE_PATH.OPERATION_MANAGEMENT, parent)
      );
    return this.props.navigate(-1);
  };

  /** 面包屑进入祖先页面；复用历史中的父项，使前进仍能恢复编辑页。 */
  navigateBreadcrumb = (href) => this.props.pageNavigator.returnTo(href);

  /**
   * 渲染面包屑导航：根据 selectedKey 显示完整路径（A > B > C）
   * 说明：菜单中不存在的隐藏页面（如创建角色）回落到 HIDDEN_BREADCRUMB_PATHS.breadcrumb。
   * @param {string} selectedKey 当前子页 key。
   * @param {Array} menuItems 当前管理员可见的菜单树，分组链接指向有权访问的叶子。
   * @returns {React.ReactNode} 面包屑节点
   */
  renderBreadcrumb = (selectedKey, menuItems) => {
    return (
      <HGMenuBreadcrumb
        menuItems={menuItems}
        selectedKey={selectedKey}
        basePath={ROUTE_PATH.OPERATION_MANAGEMENT}
        rootLabel="运维管理"
        hiddenPath={HIDDEN_BREADCRUMB_PATHS[selectedKey]?.breadcrumb}
        onNavigate={this.navigateBreadcrumb}
        className={styles.breadcrumb}
      />
    );
  };

  /**
   * 渲染右侧内容区：根据 selectedKey 从 PAGE_MAP 获取对应页面组件
   * 约束：向子页面注入 onMenuSelect（tab 切换）与 pushPage/back（栈式导航），未使用的页面忽略这些 prop。
   * 高度约定：内容包裹在 .contentBody 弹性容器中，列表仍由内容自然撑高。
   * @param {string} selectedKey 当前子页 key。
   * @returns {React.ReactNode} 右侧内容区节点
   */
  renderContent = (selectedKey) => {
    if (
      this.context?.status !== "ready" ||
      !hgCanOpenOperation(this.context.snapshot, selectedKey)
    ) {
      return (
        <div className={styles.contentBody} role="alert">
          没有该模块的访问权限
        </div>
      );
    }
    if (hgSimulationMenus.includes(selectedKey) && !this.hasSimulation()) {
      if (this.state.simChecking) return <HGLoading text="正在确认交易服务…" />;
      return (
        <div className={styles.contentBody} role="status">
          <p>交易服务暂不可用。请确认已启动启用交易的 Go debug 服务。</p>
          <button type="button" onClick={() => this.checkSimulation(true)}>
            重试能力查询
          </button>
        </div>
      );
    }
    const PageComponent = PAGE_MAP[selectedKey];
    if (PageComponent) {
      return (
        <div className={styles.contentBody}>
          <Suspense fallback={<HGLoading text="正在加载页面..." />}>
            <PageComponent
              key={selectedKey}
              selectedKey={selectedKey}
              location={this.props.location}
              onMenuSelect={this.handleMenuSelect}
              pushPage={this.pushPage}
              onBack={this.back}
            />
          </Suspense>
        </div>
      );
    }
    return (
      <div className={styles.contentBody}>
        <p className={styles.placeholderText}>请选择菜单项</p>
      </div>
    );
  };

  render() {
    const selectedKey = this.getSelectedKey();
    // debug 超管可从已授权菜单诊断停服和重试。业务页仍等能力确认，其他账号保持原门禁。
    const hgDebugAdmin =
      import.meta.env.MODE === "debug" &&
      this.context?.snapshot?.roles?.includes("super_admin");
    const menuItems =
      this.context?.status === "ready"
        ? hgFilterOperationMenu(
            OPERATION_MENU_ITEMS,
            this.context.snapshot,
            this.hasSimulation() || hgDebugAdmin
          )
        : [];
    // 隐藏子页（如创建角色）高亮其父菜单，使「角色列表」保持选中态。
    const highlightKey = hgResolveHighlightKey(
      selectedKey,
      HGOperationManagementPage.HIDDEN_PARENT_KEY
    );

    return (
      <div className={styles.operationContainer}>
        <HGSideMenuPage
          menuItems={menuItems}
          selectedKey={highlightKey}
          defaultOpenKeys={[]}
          onSelect={this.handleMenuSelect}
        />
        <div className={styles.operationContent}>
          {this.renderBreadcrumb(selectedKey, menuItems)}
          {this.renderContent(selectedKey)}
        </div>
      </div>
    );
  }
}

export default HGOperationManagementPage;

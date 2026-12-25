/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-01-25 22:58:51
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-08-15 16:09:22
 * @FilePath: /MLC_React/src/modules/router/hg_router.jsx
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import React, { Suspense } from "react";
import { createBrowserRouter, Outlet, useMatches } from "react-router-dom";
import HGLoading from "../../components/hg_loading/hg_loading";
import { hgPageNavigator } from "../../components/hg_navigation/hg_page_navigator";
import {
  getHGPageConfig,
  PAGE,
} from "../../components/hg_navigation/hg_page_registry";
import { HGRouteGuard } from "../../modules/iam/hg_permission";
import { HG_PERMISSIONS } from "../../modules/iam/hg_permission_codes";
import HGAuthGuard from "../auth/hg_auth_guard";
import { useMediaQuery } from "../hg_responsive/hg_responsive_hooks";
import HGTopNavLayout from "../pages/home_module/hg_top_nav_layout";
import { WithNavigation } from "./hg_naviagion_hook";
import HGRouteError from "./hg_route_error";
import {
  HG_OPERATION_ROUTE_PERMISSIONS,
  hgWithRouteLayout,
} from "./hg_route_layout.js";
import { ROUTE_PATH } from "./hg_router_path";

// 布局保持 eager；首页只在进入聊天时加载，不把媒体控件带入登录首屏。
const HGHomePage = getHGPageConfig(PAGE.HOME).component;
const HGAboutPage = getHGPageConfig(PAGE.ABOUT).component;
// 消息中心：站内通知与私信，沿用主布局鉴权。
const HGMessageCenterPage = getHGPageConfig(PAGE.MESSAGE_CENTER).component;
// 添加联系人：仿微信分步向导，由聊天首页侧栏「添加联系人」打开。
const HGAddContactPage = getHGPageConfig(PAGE.ADD_CONTACT).component;
const HGRegisterPage = getHGPageConfig(PAGE.REGISTER).component;
const HGLoginPage = getHGPageConfig(PAGE.LOGIN).component;
const HGForgetPasswordPage = getHGPageConfig(PAGE.FORGET_PASSWORD).component;
const HGProducts = getHGPageConfig(PAGE.PRODUCTS).component;
// 商品详情独立路由页：路由参数注入 productId，复用 HGMallCatalog 的详情与购买链路。
const HGProductDetailPage = getHGPageConfig(PAGE.PRODUCT_DETAIL).component;
const HGMallOrderPage = getHGPageConfig(PAGE.MALL_ORDER_DETAIL).component;
const HGEditUserPage = getHGPageConfig(PAGE.EDIT_USER_INFO).component;
const HGAddressBookPage = getHGPageConfig(PAGE.ADDRESS_BOOK).component;
const HGUserCenterPage = getHGPageConfig(PAGE.USER_CENTER).component;
const HGWalletPage = getHGPageConfig(PAGE.WALLET).component;
const HGWalletRechargePage = getHGPageConfig(PAGE.WALLET_RECHARGE).component;
// 全部充值记录的稳定 lazy 页面，使用独立 URL 并沿用主布局鉴权。
const HGWalletRecordsPage = getHGPageConfig(PAGE.WALLET_RECORDS).component;
const HGWalletSpendingPage = getHGPageConfig(PAGE.WALLET_SPENDING).component;
const HGVideoUploadEditPage = getHGPageConfig(PAGE.VIDEO_UPLOAD_EDIT).component;
const HGUpdateUserProfilePage = getHGPageConfig(
  PAGE.UPDATE_USER_PROIFE
).component;
const HGUserProfilePage = getHGPageConfig(PAGE.USER_PROFILE).component;
// 用户编辑与角色绑定独立页：需要读取路由参数 userId，注入导航能力。
const HGUserEditRolePage = getHGPageConfig(PAGE.USER_EDIT_ROLE).component;
const HGTestModulePage = getHGPageConfig(PAGE.TEST_MODULE).component;
const HGTableDemoPage = getHGPageConfig(PAGE.TABLE_DEMO).component;
const BiliDougaPage = getHGPageConfig(PAGE.BILI_DOUGA).component;
const HGBiliContentPage = getHGPageConfig(PAGE.BILI_CONTENT).component;
const HGBiliAuthorSpacePage = getHGPageConfig(PAGE.BILI_AUTHOR_SPACE).component;
const HGContentCenterPage = getHGPageConfig(PAGE.PERSONAL_CENTER).component;
const HGUserSpacePage = getHGPageConfig(PAGE.USER_SPACE).component;
const HGOperationManagementPage = getHGPageConfig(
  PAGE.OPERATION_MANAGEMENT
).component;
const HGCrawlerPlatformPage = getHGPageConfig(PAGE.CRAWLER_PLATFORM).component;

// 静态路由创建 Suspense 元素时不会加载模块，仅实际渲染对应页面时加载。
const hgLazyElement = (element, text = "正在加载页面...") => (
  <Suspense fallback={<HGLoading text={text} />}>{element}</Suspense>
);

// 包装布局组件以支持类组件访问路由方法
const WrappedHGTopNavLayout = WithNavigation(function HGAdaptiveRouteLayout(
  props
) {
  const hgLayout = useMatches().at(-1)?.handle?.hgLayout; // 只读取末级路由的展示元数据。
  const hgDesktop = useMediaQuery("desktop"); // 桌面边界只关闭导航弹层，Outlet 实例不变。
  return (
    <HGTopNavLayout {...props} hgLayout={hgLayout} hgDesktop={hgDesktop} />
  );
});
const WrappedHGHomePage = WithNavigation(HGHomePage);
const WrappedHGUserCenterPage = WithNavigation(HGUserCenterPage);
const WrappedHGEditUserPage = WithNavigation(HGEditUserPage);
const WrappedHGAddressBookPage = WithNavigation(HGAddressBookPage);
const WrappedHGWalletPage = WithNavigation(HGWalletPage);
const WrappedHGWalletRechargePage = WithNavigation(HGWalletRechargePage);
// 为记录页注入 location，浏览器后退或路由重新进入时刷新记录。
const WrappedHGWalletRecordsPage = WithNavigation(HGWalletRecordsPage);
const WrappedHGMallOrderPage = WithNavigation(HGMallOrderPage);
// 详情页需要读取路由参数 productId，注入导航能力。
const WrappedHGProductDetailPage = WithNavigation(HGProductDetailPage);
const WrappedHGMallCNYPage = WithNavigation(
  React.lazy(() => import("../pages/mall/hg_mall_cny_page.jsx"))
);
const WrappedHGCommerceCatalogPage = WithNavigation(
  React.lazy(() => import("../pages/mall/hg_commerce_catalog_page.jsx"))
);
const HGCommerceCartPage = React.lazy(() =>
  import("../pages/mall/hg_commerce_cart_page.jsx")
);
const WrappedHGCommerceDebugTradePage = WithNavigation(
  React.lazy(() => import("../pages/mall/hg_commerce_debug_trade_page.jsx"))
);
const WrappedHGCommerceCheckoutPage = WithNavigation(
  React.lazy(() => import("../pages/mall/hg_commerce_checkout_page.jsx"))
);
const WrappedHGSimTradePage = WithNavigation(
  React.lazy(() => import("../pages/mall/hg_simulation/hg_sim_trade_page.jsx"))
);
const hgSimTradeElement = (view) =>
  hgLazyElement(<WrappedHGSimTradePage view={view} />, "正在加载交易…");
// 类目新建/编辑/删除为独立路由页；编辑与删除需要路由参数，均注入导航能力。
const WrappedHGCommerceCategoryCreatePage = WithNavigation(
  React.lazy(() => import("../pages/mall/hg_commerce_category_create_page.jsx"))
);
const WrappedHGCommerceCategoryEditPage = WithNavigation(
  React.lazy(() => import("../pages/mall/hg_commerce_category_edit_page.jsx"))
);
const WrappedHGCommerceCategoryDeletePage = WithNavigation(
  React.lazy(() => import("../pages/mall/hg_commerce_category_delete_page.jsx"))
);
// 属性模板只从路由读取类目 ID，可独立加载且不依赖列表页状态。
const WrappedHGCommerceCategoryTemplatePage = WithNavigation(
  getHGPageConfig(PAGE.COMMERCE_CATEGORY_TEMPLATE).component
);
const WrappedHGWalletSpendingPage = WithNavigation(HGWalletSpendingPage);
const WrappedHGVideoUploadEditPage = WithNavigation(HGVideoUploadEditPage);
const WrappedHGUserSpacePage = WithNavigation(HGUserSpacePage);
// 用户编辑与角色绑定页需要路由参数 userId 与 location.state，注入路由能力。
const WrappedHGUserEditRolePage = WithNavigation(HGUserEditRolePage);
const WrappedHGBiliAuthorSpacePage = WithNavigation(HGBiliAuthorSpacePage);
// 添加联系人页需要 pageNavigator.back 返回来源，同样注入路由能力。
const WrappedHGAddContactPage = WithNavigation(HGAddContactPage);
// 运维管理与采集平台使用 URL query 驱动子页栈式导航，需注入 navigate/location。
const WrappedHGOperationManagementPage = WithNavigation(
  HGOperationManagementPage
);
const WrappedHGCrawlerPlatformPage = WithNavigation(HGCrawlerPlatformPage);
// 这些栏目也通过 URL 记录子菜单，统一浏览器前进/后退及面包屑导航。
const WrappedHGTestModulePage = WithNavigation(HGTestModulePage);
const WrappedHGContentCenterPage = WithNavigation(HGContentCenterPage);

const HGRouter = createBrowserRouter([
  //受保护的主布局路由
  {
    errorElement: <HGRouteError />,
    element: (
      <HGAuthGuard>
        <WrappedHGTopNavLayout />
      </HGAuthGuard>
    ),
    children: [
      {
        path: ROUTE_PATH.PRODUCTS,
        element: hgLazyElement(<HGProducts />),
      },
      {
        path: ROUTE_PATH.PRODUCT_DETAIL,
        element: hgLazyElement(
          <WrappedHGProductDetailPage />,
          "正在加载商品详情..."
        ),
      },
      {
        path: ROUTE_PATH.MALL_CNY,
        element: hgLazyElement(
          <WrappedHGMallCNYPage />,
          "正在加载人民币商城..."
        ),
      },
      {
        path: ROUTE_PATH.MALL_CNY_DETAIL,
        element: hgLazyElement(<WrappedHGMallCNYPage />, "正在加载商品报价..."),
      },
      {
        path: ROUTE_PATH.MALL_CNY_ORDER,
        element: hgLazyElement(<WrappedHGMallCNYPage />, "正在加载订单..."),
      },
      {
        path: ROUTE_PATH.COMMERCE_PRODUCTS,
        element: hgLazyElement(
          <WrappedHGCommerceCatalogPage />,
          "正在加载人民币商品..."
        ),
      },
      {
        path: ROUTE_PATH.COMMERCE_DETAIL,
        element: hgLazyElement(
          <WrappedHGProductDetailPage hgCurrency="CNY" />,
          "正在加载人民币商品详情..."
        ),
      },
      {
        path: ROUTE_PATH.COMMERCE_CART,
        element: hgLazyElement(<HGCommerceCartPage />, "正在加载购物车..."),
      },
      {
        path: ROUTE_PATH.COMMERCE_DEBUG_TRADE,
        element: hgLazyElement(
          <WrappedHGCommerceDebugTradePage />,
          "正在加载隔离交易..."
        ),
      },
      {
        path: ROUTE_PATH.COMMERCE_SIM_CHECKOUT,
        element: hgSimTradeElement("checkout"),
      },
      {
        path: ROUTE_PATH.COMMERCE_SIM_CASHIER,
        element: hgSimTradeElement("cashier"),
      },
      {
        path: ROUTE_PATH.COMMERCE_SIM_RESULT,
        element: hgSimTradeElement("result"),
      },
      {
        path: ROUTE_PATH.COMMERCE_SIM_ORDERS,
        element: hgSimTradeElement("list"),
      },
      {
        path: ROUTE_PATH.COMMERCE_SIM_ORDER,
        element: hgSimTradeElement("order"),
      },
      {
        path: ROUTE_PATH.COMMERCE_SIM_LOGISTICS,
        element: hgSimTradeElement("logistics"),
      },
      {
        path: ROUTE_PATH.COMMERCE_SIM_CARD,
        element: hgSimTradeElement("card"),
      },
      {
        path: ROUTE_PATH.COMMERCE_SIM_MERCHANT,
        element: hgSimTradeElement("merchant"),
      },
      ...(["pre", "release"].includes(import.meta.env.MODE)
        ? [
            {
              path: ROUTE_PATH.COMMERCE_CHECKOUT,
              element: hgLazyElement(
                <WrappedHGCommerceCheckoutPage />,
                "正在加载正式结算…"
              ),
            },
          ]
        : []),
      {
        path: ROUTE_PATH.COMMERCE_CATEGORY_CREATE,
        element: hgLazyElement(
          <WrappedHGCommerceCategoryCreatePage />,
          "正在加载新建类目..."
        ),
      },
      {
        path: ROUTE_PATH.COMMERCE_CATEGORY_EDIT,
        element: hgLazyElement(
          <WrappedHGCommerceCategoryEditPage />,
          "正在加载类目编辑..."
        ),
      },
      {
        path: ROUTE_PATH.COMMERCE_CATEGORY_DELETE,
        element: hgLazyElement(
          <WrappedHGCommerceCategoryDeletePage />,
          "正在加载类目删除..."
        ),
      },
      {
        path: ROUTE_PATH.COMMERCE_CATEGORY_TEMPLATE,
        element: hgLazyElement(
          <WrappedHGCommerceCategoryTemplatePage />,
          "正在加载类目属性模板..."
        ),
      },
      {
        path: ROUTE_PATH.MALL_ORDER_DETAIL,
        element: hgLazyElement(<WrappedHGMallOrderPage />),
      },
      {
        path: ROUTE_PATH.ABOUT,
        element: hgLazyElement(<HGAboutPage />),
      },
      {
        path: ROUTE_PATH.MESSAGE_CENTER,
        element: hgLazyElement(<HGMessageCenterPage />, "正在加载消息中心..."),
      },
      {
        path: ROUTE_PATH.ADD_CONTACT,
        element: hgLazyElement(
          <WrappedHGAddContactPage />,
          "正在加载添加联系人..."
        ),
      },
      {
        path: ROUTE_PATH.DEFAULT,
        element: hgLazyElement(<WrappedHGHomePage />),
      },
      {
        path: ROUTE_PATH.HOME,
        element: hgLazyElement(<WrappedHGHomePage />),
      },
      {
        path: ROUTE_PATH.UPDATE_USER_PROIFE,
        element: hgLazyElement(<HGUpdateUserProfilePage />),
      },
      {
        path: ROUTE_PATH.USER_PROFILE,
        element: hgLazyElement(<HGUserProfilePage />),
      },
      {
        path: ROUTE_PATH.USER_EDIT_ROLE,
        element: (
          <HGRouteGuard permission={HG_PERMISSIONS.USER_READ} preserveOnRefresh>
            {hgLazyElement(
              <WrappedHGUserEditRolePage />,
              "正在加载用户编辑..."
            )}
          </HGRouteGuard>
        ),
      },
      {
        path: ROUTE_PATH.EDIT_USER_INFO,
        element: hgLazyElement(<WrappedHGEditUserPage />),
      },
      {
        path: ROUTE_PATH.ADDRESS_BOOK,
        element: hgLazyElement(
          <WrappedHGAddressBookPage />,
          "正在加载收货地址..."
        ),
      },
      {
        path: ROUTE_PATH.USER_CENTER,
        element: hgLazyElement(<WrappedHGUserCenterPage />),
      },
      {
        path: ROUTE_PATH.WALLET,
        element: hgLazyElement(<WrappedHGWalletPage />),
      },
      {
        path: ROUTE_PATH.WALLET_RECHARGE,
        element: hgLazyElement(<WrappedHGWalletRechargePage />),
      },
      {
        path: ROUTE_PATH.WALLET_RECORDS,
        element: hgLazyElement(<WrappedHGWalletRecordsPage />),
      },
      {
        path: ROUTE_PATH.WALLET_SPENDING,
        element: hgLazyElement(<WrappedHGWalletSpendingPage />),
      },
      {
        path: ROUTE_PATH.VIDEO_UPLOAD_EDIT,
        element: hgLazyElement(<WrappedHGVideoUploadEditPage />),
      },
      {
        path: ROUTE_PATH.OPERATION_MANAGEMENT,
        element: hgLazyElement(
          <HGRouteGuard anyOf={HG_OPERATION_ROUTE_PERMISSIONS}>
            <WrappedHGOperationManagementPage />
          </HGRouteGuard>,
          "正在加载运维管理..."
        ),
      },
      {
        path: ROUTE_PATH.CRAWLER_PLATFORM,
        element: hgLazyElement(
          <HGRouteGuard permission={HG_PERMISSIONS.CRAWLER_READ}>
            <WrappedHGCrawlerPlatformPage />
          </HGRouteGuard>,
          "正在加载采集平台..."
        ),
      },
      {
        path: ROUTE_PATH.TEST_MODULE,
        element: hgLazyElement(<WrappedHGTestModulePage />),
      },
      {
        path: ROUTE_PATH.TABLE_DEMO,
        element: hgLazyElement(<HGTableDemoPage />),
      },
      {
        path: ROUTE_PATH.BILI_DOUGA,
        element: hgLazyElement(<BiliDougaPage />),
      },
      {
        path: ROUTE_PATH.BILI_CONTENT,
        element: hgLazyElement(<HGBiliContentPage />),
      },
      {
        path: ROUTE_PATH.BILI_AUTHOR_SPACE,
        element: hgLazyElement(<WrappedHGBiliAuthorSpacePage />),
      },
      {
        path: ROUTE_PATH.PERSONAL_CENTER,
        element: hgLazyElement(<WrappedHGContentCenterPage />),
      },
      {
        path: ROUTE_PATH.USER_SPACE,
        element: hgLazyElement(<WrappedHGUserSpacePage />),
      },
    ].map(hgWithRouteLayout),
  },

  {
    path: ROUTE_PATH.USER_PROFILE,
    element: <HGAuthGuard>{hgLazyElement(<HGUserProfilePage />)}</HGAuthGuard>,
  },
  {
    path: ROUTE_PATH.UPDATE_USER_PROIFE,
    element: (
      <HGAuthGuard>{hgLazyElement(<HGUpdateUserProfilePage />)}</HGAuthGuard>
    ),
  },
  {
    path: ROUTE_PATH.EDIT_USER_INFO,
    element: (
      <HGAuthGuard>{hgLazyElement(<WrappedHGEditUserPage />)}</HGAuthGuard>
    ),
  },
  {
    path: ROUTE_PATH.VIDEO_UPLOAD_EDIT,
    element: (
      <HGAuthGuard>
        {hgLazyElement(<WrappedHGVideoUploadEditPage />)}
      </HGAuthGuard>
    ),
  },
  {
    errorElement: <HGRouteError />,
    element: (
      <div className="hg-standalone">
        <Outlet />
      </div>
    ),
    children: [
      { path: ROUTE_PATH.LOGIN, element: hgLazyElement(<HGLoginPage />) },
      { path: ROUTE_PATH.REGISTER, element: hgLazyElement(<HGRegisterPage />) },
      {
        path: ROUTE_PATH.FORGET_PASSWORD,
        element: hgLazyElement(<HGForgetPasswordPage />),
      },
    ],
  },
]);

// 导航器由调用方实现；路由实例创建完成后再注入，避免反向导入 router。
hgPageNavigator.attach(HGRouter);

export default HGRouter;

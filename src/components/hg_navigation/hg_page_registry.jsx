/* eslint-disable react-refresh/only-export-components -- 注册表导出页面标识和查询函数，不是组件入口。 */
import { lazy } from "react";
import { matchPath } from "react-router-dom";
import { ROUTE_PATH } from "./hg_route_path";

// 页面标识与路径常量保持同键，包括既有 UPDATE_USER_PROIFE 拼写。
export const PAGE = Object.freeze(
  Object.fromEntries(Object.keys(ROUTE_PATH).map((page) => [page, page]))
);

// 注册表不静态导入业务页，避免页面引用 PAGE 时形成 eager 循环。
// router 仍直接 eager 导入首页和布局；这里的首页描述不改变首屏加载方式。
const HGHomePage = lazy(() =>
  import("../../modules/pages/home_module/hg_home_page")
);
const HGBiliContentPage = lazy(() =>
  import("../../modules/pages/bilibili/video_detail/hg_bili_content_page")
);
const components = {
  ABOUT: lazy(() => import("../../modules/pages/about/hg_about_page")),
  MESSAGE_CENTER: lazy(() =>
    import("../../modules/pages/message_center/hg_message_center_page")
  ), // 消息中心：通知分类 + 私信 IM。
  ADD_CONTACT: lazy(() =>
    import("../../modules/pages/im_contacts/hg_add_contact_page")
  ), // 添加联系人：由聊天首页侧栏进入的分步向导页。
  PRODUCTS: lazy(() => import("../../modules/pages/mall/hg_ products_page")),
  PRODUCT_DETAIL: lazy(() =>
    import("../../modules/pages/mall/hg_product_detail_page")
  ), // 商品详情独立路由页。
  MALL_CNY: lazy(() => import("../../modules/pages/mall/hg_mall_cny_page.jsx")), // 人民币沙箱商城（列表/详情/订单共用页面）。
  MALL_CNY_DETAIL: lazy(() =>
    import("../../modules/pages/mall/hg_mall_cny_page.jsx")
  ),
  MALL_CNY_ORDER: lazy(() =>
    import("../../modules/pages/mall/hg_mall_cny_page.jsx")
  ),
  COMMERCE_PRODUCTS: lazy(() =>
    import("../../modules/pages/mall/hg_commerce_catalog_page.jsx")
  ), // 生产人民币商品只读目录。
  COMMERCE_DETAIL: lazy(() =>
    import("../../modules/pages/mall/hg_commerce_catalog_page.jsx")
  ),
  COMMERCE_DEBUG_TRADE: lazy(() =>
    import("../../modules/pages/practice_test/hg_commerce_api_test/hg_commerce_api_redirect.jsx")
  ), // 旧交易入口转至测试模块。
  MALL_ORDER_DETAIL: lazy(() =>
    import("../../modules/pages/mall/hg_mall_order_page.jsx")
  ), // 商品订单详情独立路由。
  COMMERCE_CATEGORY_CREATE: lazy(() =>
    import("../../modules/pages/mall/hg_commerce_category_create_page.jsx")
  ), // 平台普通类目新建页。
  COMMERCE_CATEGORY_EDIT: lazy(() =>
    import("../../modules/pages/mall/hg_commerce_category_edit_page.jsx")
  ), // 平台普通类目编辑页。
  COMMERCE_CATEGORY_DELETE: lazy(() =>
    import("../../modules/pages/mall/hg_commerce_category_delete_page.jsx")
  ), // 平台普通类目删除确认页。
  COMMERCE_CATEGORY_TEMPLATE: lazy(() =>
    import(
      "../../modules/pages/mall/hg_commerce_category_template/hg_commerce_category_template_page.jsx"
    )
  ), // 平台类目属性模板及版本管理页。
  DEFAULT: HGHomePage,
  HOME: HGHomePage,
  USER_PROFILE: lazy(() =>
    import("../../modules/pages/user/hg_user_profile_page")
  ),
  USER_EDIT_ROLE: lazy(() =>
    import("../../modules/pages/user/hg_user_edit_role_page")
  ), // 用户编辑与角色绑定独立页。
  UPDATE_USER_PROIFE: lazy(() =>
    import("../../modules/pages/user/hg_update_user_profile_page")
  ),
  EDIT_USER_INFO: lazy(() =>
    import("../../modules/pages/user/edit_user_info/hg_edit_user_page")
  ),
  ADDRESS_BOOK: lazy(() =>
    import("../../modules/pages/user/address/hg_address_book_page")
  ), // 收货地址管理页。
  USER_CENTER: lazy(() =>
    import("../../modules/pages/user/user_center/hg_user_center_page")
  ), // 个人中心，侧边栏 + 我的订单。
  WALLET: lazy(() => import("../../modules/pages/user/wallet/hg_wallet_page")),
  WALLET_RECHARGE: lazy(() =>
    import("../../modules/pages/user/wallet/hg_wallet_recharge_page")
  ),
  WALLET_RECORDS: lazy(() =>
    import("../../modules/pages/user/wallet/hg_wallet_records_page")
  ), // 全部充值记录的独立页面。
  WALLET_SPENDING: lazy(() =>
    import("../../modules/pages/user/wallet/hg_wallet_spending_page.jsx")
  ), // 本人商品消费记录。
  VIDEO_UPLOAD_EDIT: lazy(() =>
    import("../../modules/pages/hg_video_upload/hg_video_upload_edit_page")
  ),
  OPERATION_MANAGEMENT: lazy(() =>
    import(
      "../../modules/pages/operation_management/hg_operation_management_page"
    )
  ),
  TEST_MODULE: lazy(() =>
    import("../../modules/pages/practice_test/hg_test_module_page")
  ),
  LOGIN: lazy(() => import("../../modules/pages/login_module/hg_login_page")),
  REGISTER: lazy(() =>
    import("../../modules/pages/login_module/hg_ register_page")
  ),
  FORGET_PASSWORD: lazy(() =>
    import("../../modules/pages/login_module/hg_forget_password_page")
  ),
  TABLE_DEMO: lazy(() => import("../hg_table/hg_table_demo_page")),
  BILI_DOUGA: lazy(() =>
    import("../../modules/pages/bilibili/hg_bili_douga_page")
  ),
  BILI_CONTENT: HGBiliContentPage,
  BILI_VIDEO_CONTENT: HGBiliContentPage,
  BILI_CHANNEL_CONTENT: HGBiliContentPage,
  BILI_AUTHOR_SPACE: lazy(() =>
    import("../../modules/pages/bilibili/author_info/hg_bili_author_space_page")
  ),
  PERSONAL_CENTER: lazy(() =>
    import("../../modules/pages/personal_center/hg_content_center_page")
  ),
  USER_SPACE: lazy(() =>
    import("../../modules/pages/user_space/hg_user_space_page")
  ),
  CRAWLER_PLATFORM: lazy(() =>
    import("../../modules/pages/crawler_platform/hg_crawler_platform_page")
  ),
};

const registry = Object.freeze(
  Object.fromEntries(
    Object.entries(ROUTE_PATH).map(([page, route]) => [
      page,
      Object.freeze({ route, component: components[page] }),
    ])
  )
);

/** 返回稳定的页面配置；未知标识返回 null，不接受对象原型上的名称。 */
export function getHGPageConfig(page) {
  return typeof page === "string" && Object.hasOwn(registry, page)
    ? registry[page]
    : null;
}

// 具体内容类型必须先于通用 :contentType 模板匹配。
const targetPages = [
  PAGE.BILI_VIDEO_CONTENT,
  PAGE.BILI_CHANNEL_CONTENT,
  ...Object.keys(PAGE).filter(
    (page) =>
      page !== PAGE.BILI_VIDEO_CONTENT && page !== PAGE.BILI_CHANNEL_CONTENT
  ),
];

/**
 * 解析站内根路径；外部、协议相对、非法编码及未知路由返回 null。
 * pathParams 为解码一次的原始值；params 保留重复查询参数，hash 保留 # 前缀。
 */
export function getHGPageTarget(url) {
  if (
    typeof url !== "string" ||
    !url.startsWith("/") ||
    url.startsWith("//") ||
    url.includes("\\") ||
    Array.from(url).some(
      (char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127
    )
  ) {
    return null;
  }

  try {
    // 固定基准仅用于拆分，不访问网络，也不依赖浏览器当前位置。
    const parsed = new URL(url, "https://hg.invalid");
    if (parsed.origin !== "https://hg.invalid") return null;
    decodeURIComponent(parsed.pathname);
    for (const page of targetPages) {
      const match = matchPath(registry[page].route, parsed.pathname);
      if (!match) continue;
      const pathParams = Object.fromEntries(
        Object.entries(match.params).map(([key, value]) => [
          key,
          decodeURIComponent(value),
        ])
      );
      return {
        page,
        pathParams,
        params: parsed.searchParams,
        hash: parsed.hash,
      };
    }
  } catch {
    return null;
  }
  return null;
}

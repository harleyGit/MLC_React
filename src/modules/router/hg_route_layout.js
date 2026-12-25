import { ROUTE_PATH } from "../../components/hg_navigation/hg_route_path.jsx";
import { HG_PERMISSIONS } from "../iam/hg_permission_codes.js";

/** 运维入口与路由守卫共享的任一许可；导航折叠不改变准入条件。 */
export const HG_OPERATION_ROUTE_PERMISSIONS = [
  HG_PERMISSIONS.IAM_READ,
  HG_PERMISSIONS.USER_READ,
  HG_PERMISSIONS.OPS_METRICS_READ,
  HG_PERMISSIONS.CRAWLER_READ,
  HG_PERMISSIONS.IAM_GRANT,
  HG_PERMISSIONS.OPS_FILE_READ,
  HG_PERMISSIONS.OPS_MENU_READ,
  HG_PERMISSIONS.OPS_TAG_READ,
  HG_PERMISSIONS.ASSET_BALANCE_READ,
  HG_PERMISSIONS.RECHARGE_READ,
  HG_PERMISSIONS.MALL_REVIEW,
  HG_PERMISSIONS.MALL_TEMPLATE_READ,
  HG_PERMISSIONS.NOTIFICATION_CHANNEL_READ,
  HG_PERMISSIONS.NOTIFICATION_DELIVERY_READ,
  HG_PERMISSIONS.MALL_SIM_BANK_READ,
  HG_PERMISSIONS.MALL_SIM_LOGISTICS_WRITE,
  HG_PERMISSIONS.MALL_SIM_TRADE_READ,
];

const R = ROUTE_PATH; // 路径以现有导航注册表为准。

/** 手机详情只显示返回和标题；直达时使用可导航的站内父页。 */
function hgDetail(title, backTo) {
  return { title, backTo, showTabBar: false };
}

// 交易页共用 HGSimFrame 的内容间距，顶栏仅补屏幕安全区。
const hgSimLayout = { contentPadding: "page" };

const hgLayouts = {
  [R.DEFAULT]: { title: "聊天", scrollMode: "viewport" },
  [R.HOME]: { title: "聊天", scrollMode: "viewport" },
  [R.PRODUCTS]: { title: "商品" },
  [R.PRODUCT_DETAIL]: hgDetail("商品详情", R.PRODUCTS),
  [R.MALL_CNY]: { title: "人民币商城" },
  [R.MALL_CNY_DETAIL]: hgDetail("商品报价", R.MALL_CNY),
  [R.MALL_CNY_ORDER]: hgDetail("订单", R.MALL_CNY),
  [R.COMMERCE_PRODUCTS]: { title: "人民币商品" },
  [R.COMMERCE_DETAIL]: hgDetail("商品详情", R.COMMERCE_PRODUCTS),
  [R.COMMERCE_CART]: hgDetail("购物车", R.COMMERCE_PRODUCTS),
  [R.COMMERCE_CHECKOUT]: hgDetail("订单结算", R.COMMERCE_CART),
  [R.COMMERCE_DEBUG_TRADE]: hgDetail("隔离交易", R.COMMERCE_PRODUCTS),
  [R.COMMERCE_SIM_CHECKOUT]: hgSimLayout,
  [R.COMMERCE_SIM_CASHIER]: hgSimLayout,
  [R.COMMERCE_SIM_RESULT]: hgSimLayout,
  [R.COMMERCE_SIM_ORDERS]: hgSimLayout,
  [R.COMMERCE_SIM_ORDER]: hgSimLayout,
  [R.COMMERCE_SIM_LOGISTICS]: hgSimLayout,
  [R.COMMERCE_SIM_CARD]: { ...hgSimLayout, ...hgDetail("银行卡", R.WALLET) },
  [R.COMMERCE_SIM_MERCHANT]: {
    ...hgSimLayout,
    ...hgDetail("本店交易", R.USER_CENTER),
  },
  [R.COMMERCE_CATEGORY_CREATE]: hgDetail("新建类目", R.OPERATION_MANAGEMENT),
  [R.COMMERCE_CATEGORY_EDIT]: hgDetail("编辑类目", R.OPERATION_MANAGEMENT),
  [R.COMMERCE_CATEGORY_DELETE]: hgDetail("停用类目", R.OPERATION_MANAGEMENT),
  [R.COMMERCE_CATEGORY_TEMPLATE]: hgDetail(
    "类目属性模板",
    R.OPERATION_MANAGEMENT
  ),
  [R.MALL_ORDER_DETAIL]: hgDetail("订单详情", R.USER_CENTER),
  [R.ABOUT]: { title: "关于" },
  [R.MESSAGE_CENTER]: { title: "消息中心" },
  [R.ADD_CONTACT]: hgDetail("添加联系人", R.HOME),
  [R.USER_PROFILE]: hgDetail("用户资料", R.USER_CENTER),
  [R.UPDATE_USER_PROIFE]: hgDetail("编辑资料", R.USER_PROFILE),
  [R.USER_EDIT_ROLE]: hgDetail("编辑用户", R.OPERATION_MANAGEMENT),
  [R.EDIT_USER_INFO]: {
    ...hgDetail("账号设置", R.USER_CENTER),
    contentPadding: "page", // 账号设置的双栏组件提供外间距，主布局只处理屏幕安全区。
  },
  [R.ADDRESS_BOOK]: hgDetail("收货地址", R.USER_CENTER),
  [R.USER_CENTER]: { title: "个人中心" },
  [R.WALLET]: hgDetail("我的钱包", R.USER_CENTER),
  [R.WALLET_RECHARGE]: hgDetail("钱包充值", R.WALLET),
  [R.WALLET_RECORDS]: hgDetail("充值记录", R.WALLET),
  [R.WALLET_SPENDING]: hgDetail("消费记录", R.WALLET),
  [R.VIDEO_UPLOAD_EDIT]: hgDetail("编辑投稿", R.PERSONAL_CENTER),
  [R.OPERATION_MANAGEMENT]: { title: "运维管理" },
  [R.CRAWLER_PLATFORM]: { title: "采集平台" },
  [R.TEST_MODULE]: { title: "测试模块" },
  [R.TABLE_DEMO]: hgDetail("表格演示", R.TEST_MODULE),
  [R.BILI_DOUGA]: { title: "B站动画" },
  [R.BILI_CONTENT]: hgDetail("视频与频道", R.BILI_DOUGA),
  [R.BILI_AUTHOR_SPACE]: hgDetail("作者空间", R.BILI_DOUGA),
  [R.PERSONAL_CENTER]: hgDetail("内容管理", R.USER_CENTER),
  [R.USER_SPACE]: hgDetail("用户空间", R.USER_CENTER),
};

/** 加入既有 RouteObject.handle，仅扩展界面配置，不重组鉴权层。 */
export function hgWithRouteLayout(route) {
  return {
    ...route,
    handle: { ...route.handle, hgLayout: hgLayouts[route.path] },
  };
}

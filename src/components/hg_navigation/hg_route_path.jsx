/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-01-31 10:44:55
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-02-07 16:27:46
 * @FilePath: /MLC_React/src/components/hg_navigation/hg_route_path.jsx
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
// JavaScript 没有原生字符串枚举；冻结常量对象以提供不可变的枚举式路由值。
export const ROUTE_PATH = Object.freeze({
  ABOUT: "/about", //关于我们
  MESSAGE_CENTER: "/message", //消息中心（站内通知 + 私信）
  PRODUCTS: "/products", //产品
  PRODUCT_DETAIL: "/products/:productId", //商品详情独立路由；由商品列表卡片导航进入，可直达与分享
  MALL_CNY: "/mall/cny", // 独立人民币沙箱商城，不复用 M币商品 ID
  MALL_CNY_DETAIL: "/mall/cny/products/:productId", // 人民币商品详情及服务端试算
  MALL_CNY_ORDER: "/mall/cny/orders/:orderId", // 本人模拟交易订单
  COMMERCE_PRODUCTS: "/mall/commerce", // 人民币商品目录
  COMMERCE_DETAIL: "/mall/commerce/:productId", // 已审核已上架商品详情
  COMMERCE_CART: "/mall/commerce/cart", // 人民币商城本人购物车
  COMMERCE_CHECKOUT: "/mall/commerce/checkout", // pre/release 正式结算；渠道是否可用由 Go 返回
  COMMERCE_SIM_CHECKOUT: "/mall/simulation/checkout", // 冻结报价和本人地址。
  COMMERCE_SIM_CASHIER: "/mall/simulation/cashier/:paymentId", // 本人虚拟卡收银台。
  COMMERCE_SIM_RESULT: "/mall/simulation/payment/:paymentId", // 从主库核对本人付款事实。
  COMMERCE_SIM_ORDERS: "/mall/simulation/orders", // 本人模拟订单列表。
  COMMERCE_SIM_ORDER: "/mall/simulation/orders/:orderId", // 当前本人订单。
  COMMERCE_SIM_LOGISTICS: "/mall/simulation/orders/:orderId/logistics", // 本人可信运单及轨迹。
  COMMERCE_SIM_CARD: "/mall/simulation/card", // 本人模拟卡、流水及 PIN。
  COMMERCE_SIM_MERCHANT: "/mall/simulation/merchant", // 已审核店主的模拟履约、售后和结算。
  COMMERCE_DEBUG_TRADE: "/mall/commerce-debug", // 仅 Vite debug 可见的隔离模拟交易工作台
  COMMERCE_CATEGORY_CREATE: "/mall/commerce/category/create", // 平台普通类目新建页（类目管理列表右上角进入）
  COMMERCE_CATEGORY_EDIT: "/mall/commerce/category/:categoryId/edit", // 平台普通叶子类目编辑页
  COMMERCE_CATEGORY_DELETE: "/mall/commerce/category/:categoryId/delete", // 平台普通类目停用确认页
  COMMERCE_CATEGORY_TEMPLATE: "/mall/commerce/category/:categoryId/template", // 平台类目属性模板及版本管理页
  MALL_ORDER_DETAIL: "/mall/orders/:orderId", // 本人商品订单详情；商家查询由独立权限接口处理
  DEFAULT: "/", //默认路由
  HOME: "/home", //首页
  USER_PROFILE: "/profile", //用户信息
  UPDATE_USER_PROIFE: "/profile/edit", //更新用户信息
  USER_EDIT_ROLE: "/profile/user/:userId/edit-role", //用户编辑与角色绑定独立页；由用户列表「编辑」携带 user_id 进入
  EDIT_USER_INFO: "/account/setting", //账号设置(编辑用户信息页)
  ADDRESS_BOOK: "/account/address", //收货地址管理（列表 + 新建/编辑弹窗）
  USER_CENTER: "/account/center", //个人中心(侧边栏 + 我的订单)
  SCAN: "/scan/", // 独立的扫描 HTML 入口；尾斜线与离线作用域一致。
  WALLET: "/account/wallet", //我的钱包
  WALLET_RECHARGE: "/account/wallet/recharge", //充值及订单详情
  WALLET_RECORDS: "/account/wallet/records", //独立充值记录页，支持游标分页
  WALLET_SPENDING: "/account/wallet/spending", // 本人已支付商品的有界消费记录
  VIDEO_UPLOAD_EDIT: "/platform/upload/video/frame", //视频投稿上传后编辑页
  OPERATION_MANAGEMENT: "/operation", //运维管理
  TEST_MODULE: "/test", //测试模块
  LOGIN: "/login", //登录
  REGISTER: "/register", //注册
  FORGET_PASSWORD: "/forget-password", //忘记密码
  TABLE_DEMO: "/demo/table", //HGTable 自定义渲染演示
  BILI_DOUGA: "/bilibili/douga", //B站动画区页面
  BILI_CONTENT: "/bilibili/content/:contentType/:contentKey", //B站频道和视频内容页
  BILI_VIDEO_CONTENT: "/bilibili/content/video/:contentKey", //B站视频内容页
  BILI_CHANNEL_CONTENT: "/bilibili/content/channel/:contentKey", //B站频道内容页
  BILI_AUTHOR_SPACE: "/bilibili/space/:userId", //B站作者空间页面
  PERSONAL_CENTER: "/personal/center", //内容中心
  USER_SPACE: "/space/:uid", //用户空间页面（B站风格）
  CRAWLER_PLATFORM: "/crawler", //数据采集平台
  ADD_CONTACT: "/im/contacts/add", //添加联系人（仿微信：搜索→添加申请→申请人资料），沿用主布局鉴权
});

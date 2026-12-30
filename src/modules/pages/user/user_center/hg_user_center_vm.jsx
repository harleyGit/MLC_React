/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-11-01 14:38:51
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-12-30 15:16:36
 * @FilePath: /MLC_React/src/modules/pages/user/user_center/hg_user_center_vm.jsx
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
/*
 * @Description: 个人中心 ViewModel，集中维护左侧菜单配置与默认选中项。
 */
import { HG_SCAN_LOCAL } from "../../personal_center/hg_scan/hg_scan_vm.js";

/** 个人中心菜单 key；内容区按叶子 key 渲染，新增条目需同步补充渲染分支。 */
export const USER_CENTER_MENU_KEYS = {
  UNPAID: "unpaid", // 我的订单 → 待付款（待支付与超时取消）。
  REVIEW: "review", // 我的订单 → 评价（已支付商品）。
  SIM_ORDERS: "sim_orders", // 我的订单 → 买家订单（本人模拟交易订单）。
  SIM_MERCHANT_ORDERS: "sim_merchant_orders", // 我的订单 → 商家订单（本店模拟交易工作台）。
  MERCHANT: "merchant", // 商家中心 → 商家入驻申请。
  MERCHANT_PRODUCTS: "merchant_products", // 商家中心 → M 币商品管理。
  MERCHANT_PUBLISH: "merchant_publish", // 人民币商品工作台打开的发布页，不在侧栏显示。
  MERCHANT_COIN_PUBLISH: "merchant_coin_publish", // 旧 M 币商品保留独立发布协议。
  MERCHANT_COIN_EDIT: "merchant_coin_edit", // 从 M 币商品卡片打开，按商品编号编辑资料。
  MERCHANT_ORDERS: "merchant_orders", // 我的订单 → M 币订单（本店已付实物订单与发货）。
  MERCHANT_COMMERCE: "merchant_commerce", // 商家中心 → 发布商品，管理本店人民币商品。
  MERCHANT_UNUSED_IMAGES: "merchant_unused_images", // 发布商品 → 本人未绑定商品图管理页，侧栏高亮发布商品。
  MERCHANT_REVIEW: "merchant_review", // 商家中心 → 审核商品，平台待审队列。
  MERCHANT_REVIEW_DETAIL: "merchant_review_detail", // 待审列表打开的完整资料页，侧栏高亮审核商品。
  MERCHANT_MEMBERSHIP_PLANS: "merchant_membership_plans", // 商家中心 → 本店会员权益方案与版本。
  CONTACTS: "im_contacts", // 即时通信 → 联系人（通讯录，好友按字母分组）。
  FRIEND_REQUESTS: "im_requests", // 即时通信 → 新的朋友（好友申请接受/拒绝）。
  IM_GROUPS: "im_groups", // 即时通信 → 群组（群聊列表与群资料）。
  SCAN: "scan", // 工具 → 扫描，进入独立本机工作台。
  SECURITY_MFA: "security_mfa", // 安全中心 → MFA 动态口令（TOTP 绑定与激活）。
  SECURITY_MFA_RECOVERY: "security_mfa_recovery", // 安全中心 → 恢复邮箱的绑定、更换及找回。
};

/**
 * 个人中心左侧菜单配置。
 * 约束：分组节点（含 children）只负责展开，只有叶子节点会触发内容区切换；
 *       列表进入的编辑、发布子页不在侧栏显示。
 */
export const USER_CENTER_MENU_ITEMS = [
  {
    key: "orders",
    label: "我的订单",
    children: [
      { key: USER_CENTER_MENU_KEYS.UNPAID, label: "待付款" },
      { key: USER_CENTER_MENU_KEYS.REVIEW, label: "评价" },
      { key: USER_CENTER_MENU_KEYS.SIM_ORDERS, label: "买家订单" },
      { key: USER_CENTER_MENU_KEYS.SIM_MERCHANT_ORDERS, label: "商家订单" },
      { key: USER_CENTER_MENU_KEYS.MERCHANT_ORDERS, label: "M 币订单" },
    ],
  },
  {
    key: "merchant_center",
    label: "商家中心",
    children: [
      { key: USER_CENTER_MENU_KEYS.MERCHANT, label: "商家入驻申请" },
      {
        key: USER_CENTER_MENU_KEYS.MERCHANT_COMMERCE,
        label: "发布商品",
      },
      { key: USER_CENTER_MENU_KEYS.MERCHANT_REVIEW, label: "审核商品" },
      {
        key: USER_CENTER_MENU_KEYS.MERCHANT_MEMBERSHIP_PLANS,
        label: "会员权益方案",
      },
      { key: USER_CENTER_MENU_KEYS.MERCHANT_PRODUCTS, label: "M 币商品管理" },
      {
        key: USER_CENTER_MENU_KEYS.MERCHANT_COIN_PUBLISH,
        label: "新增 M 币商品",
      },
    ],
  },
  {
    key: "im",
    label: "即时通信",
    children: [
      { key: USER_CENTER_MENU_KEYS.CONTACTS, label: "联系人" },
      { key: USER_CENTER_MENU_KEYS.FRIEND_REQUESTS, label: "新的朋友" },
      { key: USER_CENTER_MENU_KEYS.IM_GROUPS, label: "群组" },
    ],
  },
  ...(HG_SCAN_LOCAL
    ? [
        {
          key: "tools",
          label: "工具",
          children: [{ key: USER_CENTER_MENU_KEYS.SCAN, label: "扫描" }],
        },
      ]
    : []),
  {
    key: "security_center",
    label: "安全中心",
    children: [
      { key: USER_CENTER_MENU_KEYS.SECURITY_MFA, label: "绑定 MFA 验证器" },
      {
        key: USER_CENTER_MENU_KEYS.SECURITY_MFA_RECOVERY,
        label: "MFA 绑定恢复邮箱",
      },
    ],
  },
];

/**
 * 个人中心 ViewModel。
 * 职责：提供默认选中菜单项，避免页面组件硬编码初始 key。
 */
export default class HGUserCenterVM {
  /**
   * 获取默认选中的菜单 key。
   * @returns {string} 默认选中「我的订单 → 待付款」。
   */
  static getDefaultSelectedKey = () => {
    return USER_CENTER_MENU_KEYS.UNPAID;
  };
}

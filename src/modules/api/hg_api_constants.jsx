/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-01-31 16:20:25
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-11-20 15:32:21
 * @FilePath: /MLC_React/src/modules/api/hg_api_constants.jsx
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE

 * antd 图标：https://ant.design/components/icon?spm=5176.28103460.0.0.51986308ocBoJk
*/
export const HGMANAGER_API = {
  // 验证码接口：邮箱等非手机号安全项使用当前资料安全接口。
  SECURITY_CODE_API_PATH: "/api/v1/profile/security/send_code",
  // 安全项更新接口：提交 QQ、密码、手机、邮箱、微信号设置。
  SECURITY_UPDATE_API_PATH: "/api/v1/profile/security",
  // 账号安全信息接口：进入账号安全页时读取 user_security 当前字段。
  SECURITY_ACCOUNT_API_PATH: "/api/v1/profile/account",
  LOGIN: "/api/v1/auth/login", // 登录
  REGISTER_NEW_USER: "/api/v1/auth/register", // 注册新用户
  SEND_CODE: "/api/v1/auth/send_code", // 验证码
  SEND_EMAIL_CODE: "/api/v1/auth/send_email_code", // 邮箱验证码
  REGISTER_WITH_EMAIL: "/api/v1/auth/register_with_email", // 邮箱注册
  REFRESH_TOKEN: "/api/v1/auth/refresh", // 刷新 Token
  SEND_RESET_PASSWORD_CODE: "/api/v1/auth/send_reset_code", // 发送忘记密码验证码
  RESET_PASSWORD: "/api/v1/auth/reset_password", // 重置密码
  CLICK_CAPTCHA: "/api/v1/auth/click_captcha", // 获取点选验证码
  VERIFY_CLICK_CAPTCHA: "/api/v1/auth/verify_click_captcha", // 验证点选验证码
  UserList: "/api/v1/profile/list", // 用户列表（对齐 Go UserMiddlewareGroup 的 /list 路由）
  PROFILE: "/api/v1/profile/info", // 获取用户信息
  PROFILE_UPDATE: "/api/v1/profile/update", // 昵称/性别/签名/头像 URL；query user_id 指定他人需 user:directory:write。
  // 手机和邮箱属于账号安全字段，管理他人时仍走 PUT /security?user_id=... 并写审计。
  PROFILE_USER_DELETE: "/api/v1/profile/delete", // 管理员删除无关联用户并撤销会话。
  AVATAR_UPLOAD: "/api/v1/profile/avatar", // 上传头像
  PROFILE_ADDRESSES: "/api/v1/profile/addresses", // 本人收货地址列表与新增
  PROFILE_ADDRESS_DETAIL: "/api/v1/profile/addresses/detail", // 本人收货地址详情、修改与删除（query id）
  PROFILE_ADDRESS_DEFAULT: "/api/v1/profile/addresses/default", // 设置本人默认收货地址（query id）
  WALLET_BALANCE: "/api/v1/wallet/balance", // 当前登录用户的平台币余额
  WALLET_RECHARGE_SKUS: "/api/v1/wallet/recharge/skus", // 有效充值档位
  WALLET_RECHARGE_ORDERS: "/api/v1/wallet/recharge/orders", // 创建充值订单
  WALLET_RECHARGE_ORDER_DETAIL: "/api/v1/wallet/recharge/orders/detail", // 查询本人充值订单
  WALLET_RECHARGE_PAY: "/api/v1/wallet/recharge/orders/pay", // 充值付款入口
  WALLET_RECHARGE_RECORDS: "/api/v1/recharge/records", // 当前用户充值记录
  MALL_PRODUCTS: "/api/v1/mall/products", // 审核通过的商品目录
  MALL_CNY_PRODUCTS: "/api/v1/mall/cny/products", // 独立人民币商品目录
  COMMERCE_CATEGORIES: "/api/v1/commerce/merchant/categories", // 生产 CNY 本店叶子类目
  COMMERCE_PUBLIC_CATEGORIES: "/api/v1/commerce/categories", // 买家只读普通类目；parentId 仅下钻直属子类目
  COMMERCE_CATEGORY_TEMPLATE: "/api/v1/commerce/categories/template", // 商家读取已发布模板版本
  COMMERCE_ADMIN_TEMPLATE: "/api/v1/commerce/admin/categories/template", // 平台读取或保存新的模板草稿
  COMMERCE_ADMIN_TEMPLATE_PUBLISH:
    "/api/v1/commerce/admin/categories/template/publish", // 平台发布模板草稿
  COMMERCE_ADMIN_TEMPLATE_VALIDATE:
    "/api/v1/commerce/admin/categories/template/validate", // 编译预览，不写库
  COMMERCE_ADMIN_TEMPLATE_HISTORY:
    "/api/v1/commerce/admin/categories/template/history", // 平台查看版本时间线
  COMMERCE_ATTRIBUTES: "/api/v1/commerce/admin/attributes", // 公共属性游标查询或创建
  COMMERCE_ATTRIBUTE_DETAIL: "/api/v1/commerce/admin/attributes/detail", // 编辑回填含标准值
  COMMERCE_ATTRIBUTE_GROUPS: "/api/v1/commerce/admin/attributes/groups", // 公共属性分组
  COMMERCE_ATTRIBUTE_EDIT: "/api/v1/commerce/admin/attributes/edit", // 按版本更新公共属性
  COMMERCE_ATTRIBUTE_DELETE: "/api/v1/commerce/admin/attributes/delete", // 按版本软删除公共属性
  COMMERCE_SHOP_CATEGORY_POLICY: "/api/v1/commerce/admin/merchant/categories", // 平台店铺经营类目读写
  COMMERCE_ADMIN_CATEGORIES: "/api/v1/commerce/admin/categories", // 平台审核员独立查询普通叶子类目
  COMMERCE_CATEGORY_IMAGE: "/api/v1/commerce/admin/categories/images", // 审核员上传平台类目图片
  COMMERCE_CATEGORY_IMAGES_UNUSED:
    "/api/v1/commerce/admin/categories/images/unused", // 本人未绑定的类目图片
  COMMERCE_CATEGORY_IMAGE_DELETE:
    "/api/v1/commerce/admin/categories/images/delete", // 删除本人未绑定的类目图片
  COMMERCE_CATEGORY_CREATE: "/api/v1/commerce/admin/categories", // 平台维护类目
  COMMERCE_CATEGORY_EDIT: "/api/v1/commerce/admin/categories/edit", // 平台编辑叶子类目的 ID、名称、上级和图片
  COMMERCE_CATEGORY_DELETE: "/api/v1/commerce/admin/categories/delete", // 平台停用无子类目、无关联商品的类目
  COMMERCE_CREATE: "/api/v1/commerce/merchant/products", // CNY 商品草稿，需幂等请求头
  COMMERCE_EDIT: "/api/v1/commerce/merchant/products/edit", // 本人草稿编辑
  COMMERCE_MINE: "/api/v1/commerce/merchant/products", // 本人 CNY 商品游标页
  COMMERCE_MINE_DETAIL: "/api/v1/commerce/merchant/products/detail", // 本人草稿详情
  COMMERCE_COMPOSE_WORKSPACE: "/api/v1/commerce/merchant/products/compose", // 本店新商品编辑工作稿
  COMMERCE_EDIT_WORKSPACE: "/api/v1/commerce/merchant/products/workspace", // 本店已有商品编辑工作稿
  COMMERCE_VALIDATE_COMPOSE:
    "/api/v1/commerce/merchant/products/compose/validate", // 只读预检新商品
  COMMERCE_VALIDATE_WORKSPACE:
    "/api/v1/commerce/merchant/products/workspace/validate", // 只读预检已有商品
  COMMERCE_OFFERS: "/api/v1/commerce/merchant/products/offers", // 已审核 SKU 的独立价格、库存和停售管理
  COMMERCE_MEMBERSHIP_PLANS: "/api/v1/commerce/merchant/membership-plans", // 本店方案的有界列表及新增版本
  COMMERCE_CART_ITEMS: "/api/v1/commerce/cart/items", // 本人购物车，数量 0 移除
  COMMERCE_MY_MEMBERSHIPS: "/api/v1/commerce/membership/me", // 本人隔离会员权益
  COMMERCE_PRODUCTS: "/api/v1/commerce/products", // 已审核已上架公开目录
  COMMERCE_DETAIL: "/api/v1/commerce/products/detail", // 公开线上版本详情
  COMMERCE_SKU_OPTIONS: "/api/v1/commerce/products/sku-options", // 单商品规格矩阵，目录首次交互时才加载
  COMMERCE_SPEC_FILTERS: "/api/v1/commerce/products/spec-filters", // 普通叶子类目的公开规格筛选条件
  COMMERCE_SUBMIT: "/api/v1/commerce/merchant/products/submit", // 草稿提交审核
  COMMERCE_PUBLISH: "/api/v1/commerce/merchant/products/publish", // 审核后上架
  COMMERCE_UNPUBLISH: "/api/v1/commerce/merchant/products/unpublish", // 本店商品下架
  COMMERCE_ARCHIVE: "/api/v1/commerce/merchant/products/archive", // 本人商品永久归档
  COMMERCE_PENDING: "/api/v1/commerce/admin/products/pending", // 管理员待审游标页
  COMMERCE_PENDING_DETAIL: "/api/v1/commerce/admin/products/detail", // 待审草稿详情
  COMMERCE_REVIEW: "/api/v1/commerce/admin/products/decision", // 管理员审核决定
  COMMERCE_BAN: "/api/v1/commerce/admin/products/ban", // 平台封禁商品并保留历史
  COMMERCE_IMAGE: "/api/v1/commerce/merchant/images", // 本人商品图片上传
  COMMERCE_IMAGES_UNUSED: "/api/v1/commerce/merchant/images/unused", // 未使用资产
  COMMERCE_IMAGE_DELETE: "/api/v1/commerce/merchant/images/delete", // 本人未绑定资产清理
  COMMERCE_STOCK: "/api/v1/commerce/merchant/inventory", // 本店 debug 库存版本与数量
  COMMERCE_STOCK_ADJUST: "/api/v1/commerce/merchant/inventory/adjust", // 本店 debug 有审计的盘点
  COMMERCE_QUOTE: "/api/v1/commerce/orders/preview", // 生产 CNY debug 服务端报价
  COMMERCE_CHECKOUT_CAPABILITIES: "/api/v1/commerce/checkout/capabilities",
  COMMERCE_SIMULATION: "/api/v1/commerce/simulation", // 独立实例；与正式结算和旧沙箱接口分开。
  COMMERCE_CHECKOUT_PREVIEW: "/api/v1/commerce/checkout/preview",
  COMMERCE_CHECKOUT_ORDERS: "/api/v1/commerce/checkout/orders",
  COMMERCE_CHECKOUT_DETAIL: "/api/v1/commerce/checkout/orders/detail",
  COMMERCE_CHECKOUT_GROUPS: "/api/v1/commerce/checkout/groups",
  COMMERCE_CHECKOUT_PAYMENT: "/api/v1/commerce/checkout/orders/payment",
  COMMERCE_CHECKOUT_REFRESH: "/api/v1/commerce/checkout/orders/refresh",
  COMMERCE_CHECKOUT_CANCEL: "/api/v1/commerce/checkout/orders/cancel",
  COMMERCE_CHECKOUT_REFUND: "/api/v1/commerce/checkout/orders/refund",
  COMMERCE_ORDER_CREATE: "/api/v1/commerce/orders", // 生产 CNY debug 库存预占
  COMMERCE_ORDERS: "/api/v1/commerce/orders", // 本人订单游标页
  COMMERCE_ORDER_DETAIL: "/api/v1/commerce/orders/detail", // 本人订单详情
  COMMERCE_ORDER_PAY: "/api/v1/commerce/orders/payment", // 仅创建 debug 待回调尝试
  COMMERCE_ORDER_CANCEL: "/api/v1/commerce/orders/cancel", // 本人未付订单取消
  COMMERCE_ORDER_REFUND: "/api/v1/commerce/orders/refund", // 本人未发货退款
  COMMERCE_SELLER_ORDERS: "/api/v1/commerce/merchant/orders", // 本店已付订单游标页
  COMMERCE_SELLER_DETAIL: "/api/v1/commerce/merchant/orders/detail", // 本店已付订单详情
  COMMERCE_ORDER_SHIP: "/api/v1/commerce/merchant/orders/ship", // 本店已付订单发货
  COMMERCE_SIM_SETTLE: "/api/v1/commerce/admin/simulated-payment/settle", // 审核员触发独立验签事件
  COMMERCE_SIM_RECONCILE: "/api/v1/commerce/admin/simulated-payment/reconcile", // 审核员只读漂移
  MALL_CNY_DETAIL: "/api/v1/mall/cny/products/detail", // 人民币商品详情
  MALL_CNY_PUBLISH: "/api/v1/mall/cny/products/publish", // debug 沙箱商家发布
  MALL_CNY_COUPON_CREATE: "/api/v1/mall/cny/coupons/create", // debug 沙箱创建券
  MALL_CNY_COUPONS: "/api/v1/mall/cny/coupons", // 商品券模板
  MALL_CNY_CLAIM: "/api/v1/mall/cny/coupons/claim", // 领取本人商品券
  MALL_CNY_PREVIEW: "/api/v1/mall/cny/orders/preview", // 服务端人民币报价
  MALL_CNY_BUY: "/api/v1/mall/cny/orders", // 幂等预占库存创建订单
  MALL_CNY_GROUPS: "/api/v1/mall/cny/groups", // 招募中拼团
  MALL_CNY_GROUP: "/api/v1/mall/cny/groups/detail", // 拼团进度
  MALL_CNY_ORDERS: "/api/v1/mall/cny/orders", // 本人订单列表
  MALL_CNY_ORDER: "/api/v1/mall/cny/orders/detail", // 本人订单详情
  MALL_CNY_PAY: "/api/v1/mall/cny/orders/pay", // debug 支付宝付款
  MALL_CNY_CANCEL: "/api/v1/mall/cny/orders/cancel", // 取消待支付订单
  MALL_CNY_REFUND: "/api/v1/mall/cny/orders/refund", // debug 全额退款
  MALL_CNY_CAPABILITIES: "/api/v1/mall/cny/capabilities", // 当前进程沙箱能力
  MALL_ADMIN_STATUS: "/api/v1/mall/admin-status", // 服务端当前有效管理员身份
  MALL_PRODUCT_IMAGE: "/api/v1/mall/products/image", // 本人商家上传展示图片
  MALL_PRODUCT_IMAGE_DELETE: "/api/v1/mall/products/image/delete", // 清理本人未发布图片
  MALL_UNUSED_IMAGES: "/api/v1/mall/products/images/unused", // 本人未绑定商品的图片
  MALL_DETAIL: "/api/v1/mall/products/detail", // 商品详情
  MALL_MINE: "/api/v1/mall/products/mine", // 本店商品草稿及状态
  MALL_MINE_DETAIL: "/api/v1/mall/products/mine/detail", // 精确查询本人商品
  MALL_ARCHIVE: "/api/v1/mall/products/archive", // 本人商品软归档
  MALL_EDIT: "/api/v1/mall/products/edit", // 已上架商品文字编辑审核
  MALL_PUBLISH: "/api/v1/mall/products/publish", // 发布待审核的商品草稿
  MALL_MEDIA_STAGE: "/api/v1/mall/products/images/stage", // 已上架商品补图待审
  MALL_OWN_PENDING_MEDIA: "/api/v1/mall/products/images/pending", // 本人商品补图审核状态
  MALL_MERCHANT: "/api/v1/mall/merchant", // 本人商家申请状态
  MALL_APPLY: "/api/v1/mall/merchant/apply", // 提交商家入驻申请
  MALL_PENDING_MERCHANTS: "/api/v1/mall/review/merchants", // 仅审核员可读取
  MALL_REVIEW_ACCESS: "/api/v1/mall/review/access", // 本人商城审核 RBAC 状态
  MALL_REVIEW_MERCHANT: "/api/v1/mall/review/merchants/decision", // 审核入驻
  MALL_PENDING_PRODUCTS: "/api/v1/mall/review/products", // 待审核商品
  MALL_REVIEW_PRODUCT: "/api/v1/mall/review/products/decision", // 审核商品
  MALL_PENDING_MEDIA: "/api/v1/mall/review/images", // 待审商品补图
  MALL_REVIEW_MEDIA: "/api/v1/mall/review/images/decision", // 补图审核决定
  MALL_PENDING_EDITS: "/api/v1/mall/review/edits", // 待审商品文字编辑
  MALL_REVIEW_EDIT: "/api/v1/mall/review/edits/decision", // 审核商品文字编辑
  MALL_BUY: "/api/v1/mall/orders/buy", // 实物单 SKU 库存预留并创建15分钟待支付订单
  MALL_PAY: "/api/v1/mall/orders/pay", // 本人待支付订单按服务端快照扣 M币
  MALL_PENDING_ORDERS: "/api/v1/mall/orders/pending", // 本人待支付及超时取消订单游标页
  MALL_ORDERS: "/api/v1/mall/orders", // 本人实物订单游标页
  MALL_ORDER_DETAIL: "/api/v1/mall/orders/detail", // 本人订单物流与地址快照
  MALL_RECEIVE: "/api/v1/mall/orders/receive", // 确认收货并结算商家
  MALL_REFUND: "/api/v1/mall/orders/refund", // 未发货全额退币及库存返还
  MALL_MERCHANT_ORDERS: "/api/v1/mall/merchant/orders", // 本店订单游标页
  MALL_MERCHANT_ORDER_DETAIL: "/api/v1/mall/merchant/orders/detail", // 本店订单详情
  MALL_SHIP: "/api/v1/mall/merchant/orders/ship", // 商家人工填报运单
  VIDEO_UPLOAD_FILE: "/api/v1/video_upload/upload", // 上传视频文件
  VIDEO_UPLOAD_DRAFT: "/api/v1/video_upload/draft", // 保存视频稿件草稿
  VIDEO_UPLOAD_SUBMIT: "/api/v1/video_upload/submit", // 提交视频稿件审核
  OPS_ROLE_CREATE: "/api/v1/ops/roles", // 创建运维角色
  OPS_ROLE_UPDATE: "/api/v1/ops/roles/update", // 更新运维角色
  OPS_ROLE_DELETE: "/api/v1/ops/roles/delete", // 删除运维角色
  OPS_ADMIN_CANDIDATES: "/api/v1/ops/admins/candidates", // 搜索可添加管理员候选用户
  OPS_ADMIN_ADD: "/api/v1/ops/admins", // 添加管理员
  OPS_ADMIN_LIST: "/api/v1/ops/admins/list", // 运维管理员列表（cursor 分页）
  OPS_ROLE_LIST: "/api/v1/ops/roles/list", // 已停用：后端返回 410；新页面使用 IAM_ROLE_LIST
  OPS_ADMIN_SEARCH: "/api/v1/ops/users/search", // 运维管理员搜索
  OPS_USER_ROLES: "/api/v1/ops/users/roles", // 已停用：返回 410，禁止以 IAM 角色 ID 调用
  OPS_USER_ROLE_LIST: "/api/v1/ops/users/roles/list", // 已停用：返回 410，改走 IAM_BINDING_LIST
  IAM_ME_ACCESS: "/api/v1/iam/me/access", // 只读查询当前登录账号的有效授权快照。
  IAM_ROLE_CREATE: "/api/v1/iam/roles", // 创建 IAM 角色
  IAM_ROLE_LIST: "/api/v1/iam/roles/list", // IAM 角色游标列表
  IAM_ROLE_UPDATE: "/api/v1/iam/roles/update", // 更新 IAM 角色
  IAM_ROLE_DISABLE: "/api/v1/iam/roles/disable", // 停用 IAM 角色
  IAM_SCOPE_TYPE_LIST: "/api/v1/iam/scope-types/list", // 含未启用项的作用域类型字典
  IAM_SCOPE_RESOURCE_LIST: "/api/v1/iam/scope-resources/list", // 即时授权候选或 view=management 管理目录，游标不可混用
  IAM_SCOPE_RESOURCE_CREATE: "/api/v1/iam/scope-resources", // 新作用域登记（由服务端生成资源 ID）
  IAM_BUSINESS_SCOPE_CREATE: "/api/v1/iam/business-scopes", // 原子创建六类权威业务实体和同 ID 的 IAM 资源
  IAM_BUSINESS_SCOPE_DETAIL: "/api/v1/iam/business-scopes/detail", // 按作用域类型和业务 ID 回填编辑数据
  IAM_BUSINESS_SCOPE_UPDATE: "/api/v1/iam/business-scopes/update", // 原子更新实体与 IAM 显示名称，不改授权
  IAM_BUSINESS_SCOPE_DISABLE: "/api/v1/iam/business-scopes/disable", // 同事务停用实体和授权候选，保留历史绑定审计
  IAM_BUSINESS_SCOPE_DELETE: "/api/v1/iam/business-scopes/delete", // 永久删除未被引用的已停用业务资源
  IAM_SCOPE_TYPE_DETAIL: "/api/v1/iam/scope-types/detail", // 按编码读取编辑回填
  IAM_SCOPE_TYPE_CREATE: "/api/v1/iam/scope-types", // 创建默认停用的类型
  IAM_SCOPE_TYPE_UPDATE: "/api/v1/iam/scope-types/update", // 更新类型显示信息
  IAM_SCOPE_TYPE_DISABLE: "/api/v1/iam/scope-types/disable", // 有引用时拒绝停用
  IAM_PERMISSION_LIST: "/api/v1/iam/permissions/list", // IAM 权限目录
  IAM_PERMISSION_CATALOG_LIST: "/api/v1/iam/permissions/catalog/list", // 目录管理搜索及游标翻页。
  IAM_PERMISSION_CATALOG_DETAIL: "/api/v1/iam/permissions/catalog/detail", // 按主键读取编辑回填及目录版本。
  IAM_PERMISSION_CATALOG_CREATE: "/api/v1/iam/permissions/catalog", // 仅登记自定义编码，不授权。
  IAM_PERMISSION_CATALOG_UPDATE: "/api/v1/iam/permissions/catalog/update", // 仅更新说明与示例。
  IAM_PERMISSION_CATALOG_DELETE: "/api/v1/iam/permissions/catalog/delete", // 仅允许删除未被引用的自定义条目。
  IAM_ROLE_PERMISSIONS: "/api/v1/iam/roles/permissions", // 替换自定义角色权限
  IAM_BINDING_LIST: "/api/v1/iam/bindings/list", // 员工角色绑定
  IAM_BINDING_PENDING: "/api/v1/iam/bindings/pending", // 按目标员工查询待审批授权，非活动绑定
  IAM_BINDING_GRANT: "/api/v1/iam/bindings/grant", // 授予员工角色
  IAM_BINDING_GRANT_DIRECT: "/api/v1/iam/bindings/grant-direct", // 专门权限 + MFA：为其他现存用户即时授予非超管角色
  IAM_BINDING_GRANT_DIRECT_BATCH: "/api/v1/iam/bindings/grant-direct-batch", // 一次 MFA 原子授予最多 12 个绑定
  IAM_BINDING_REVOKE: "/api/v1/iam/bindings/revoke", // 撤销员工角色
  IAM_MFA_ENROLL: "/api/v1/iam/mfa/enroll", // 复核密码后绑定 TOTP
  OWN_MFA_ENROLL: "/api/v1/iam/me/mfa/enroll", // 本人登记 TOTP（无需 IAM 管理权限）
  OWN_MFA_CONFIRM: "/api/v1/iam/me/mfa/confirm", // 本人激活 TOTP
  OWN_MFA_RECOVERY: "/api/v1/iam/me/mfa/recovery", // 读取本人恢复邮箱状态
  OWN_MFA_RECOVERY_SEND_BIND: "/api/v1/iam/me/mfa/recovery/send-bind", // 给新邮箱发送绑定码
  OWN_MFA_RECOVERY_BIND: "/api/v1/iam/me/mfa/recovery/bind", // 用邮件码和当前 TOTP 验证邮箱
  OWN_MFA_RECOVERY_SEND_RESET: "/api/v1/iam/me/mfa/recovery/send-reset", // 给已验证邮箱发送找回码
  OWN_MFA_RECOVERY_RESET: "/api/v1/iam/me/mfa/recovery/reset", // 用密码和邮件码找回 MFA
  IAM_MFA_CONFIRM: "/api/v1/iam/mfa/confirm", // 激活 TOTP
  IAM_APPROVAL_LIST: "/api/v1/iam/approvals/list", // 待审批授权
  IAM_APPROVAL_APPROVE: "/api/v1/iam/approvals/approve", // 批准授权
  IAM_APPROVAL_REJECT: "/api/v1/iam/approvals/reject", // 拒绝授权
  OPS_BILIBILI_TAG_CREATE: "/api/v1/ops/bilibili/tags", // 创建 Bilibili 动画标签
  OPS_BILIBILI_TAG_LIST: "/api/v1/ops/bilibili/tags/list", // 获取 Bilibili 动画标签
  OPS_BILIBILI_TAG_UPDATE: "/api/v1/ops/bilibili/tags/update", // 更新 Bilibili 动画标签
  OPS_BILIBILI_TAG_DELETE: "/api/v1/ops/bilibili/tags/delete", // 删除 Bilibili 动画标签
  OPS_RECHARGE_SKU_CREATE: "/api/v1/ops/payment/recharge/skus", // 创建充值档位，不触发支付
  OPS_RECHARGE_SKU_LIST: "/api/v1/ops/payment/recharge/skus/list", // 游标查询充值档位
  OPS_RECHARGE_SKU_UPDATE: "/api/v1/ops/payment/recharge/skus/update", // 按版本更新充值档位
  OPS_RECHARGE_SKU_DELETE: "/api/v1/ops/payment/recharge/skus/delete", // 按版本软删除充值档位
  OPS_COIN_USER_SEARCH: "/api/v1/ops/coin/users/search", // 按用户 ID、手机号或邮箱精确搜索资产目标
  OPS_COIN_ACCOUNT_DETAIL: "/api/v1/ops/coin/accounts/detail", // 查询 MySQL 权威硬币余额
  OPS_COIN_TRANSACTION_LIST: "/api/v1/ops/coin/transactions/list", // 查询硬币不可变流水
  OPS_COIN_GRANT: "/api/v1/ops/coin/grant", // 人工赠币
  OPS_COIN_REFUND: "/api/v1/ops/coin/refund", // 关联原扣款退款
  OPS_COIN_CORRECT: "/api/v1/ops/coin/correct", // 创建待双人复核的资产修正申请
  OPS_COIN_CORRECTION_LIST: "/api/v1/ops/coin/corrections/list", // 有界查询资产修正申请
  OPS_COIN_CORRECTION_APPROVE: "/api/v1/ops/coin/corrections/approve", // 审批并应用资产修正
  OPS_ASSET_PERMISSIONS_CURRENT: "/api/v1/ops/asset-permissions/current", // 当前操作人资产权限
  OPS_ASSET_PIPELINE_STATUS: "/api/v1/ops/observability/asset-pipeline", // Coin、Interaction 和 Kafka 状态
  OPS_CRAWLER_TASK_DEBUG: "/api/v1/ops/crawler/tasks/debug", // 安全测试采集请求并识别 JSON 字段
  OPS_CRAWLER_TASK_SAVE: "/api/v1/ops/crawler/tasks/save", // 保存持久化采集任务定义
  OPS_CRAWLER_TASK_SAVE_AND_RUN: "/api/v1/ops/crawler/tasks/save-and-run", // 保存任务定义并立即执行
  OPS_CRAWLER_TASK_LIST: "/api/v1/ops/crawler/tasks/list", // 获取持久化采集任务定义
  OPS_CRAWLER_TASK_CONTENTS: "/api/v1/ops/crawler/tasks/contents", // 获取指定任务采集到的外部内容
  CRAWLER_DASHBOARD: "/api/v1/crawler/dashboard", // 采集指标、趋势和最近任务
  CRAWLER_SPIDERS: "/api/v1/crawler/spiders", // Spider 运行状态列表
  CRAWLER_TASKS: "/api/v1/crawler/tasks", // 任务 cursor 列表和手动创建任务
  CRAWLER_RECOMMENDATIONS: "/api/v1/crawler/recommendations", // 最近一次成功推荐快照
  CRAWLER_SPIDER_SWITCH_STATUS: "/api/v1/ops/crawler/spider/status", // 已鉴权的数据库期望状态
  CRAWLER_SPIDER_START: (id) =>
    id === "bilibili" ? "/api/v1/ops/crawler/spider/start" : "", // 已鉴权的 B 站推荐爬虫启动
  CRAWLER_SPIDER_STOP: (id) =>
    id === "bilibili" ? "/api/v1/ops/crawler/spider/stop" : "", // 已鉴权的 B 站推荐爬虫停止
  // 消息中心：站内通知与私信 IM 的读写入口，路径与通知服务 HTTP 契约一致。
  NOTIFICATION_LIST: "/api/v1/notifications", // 站内通知分页列表
  NOTIFICATION_UNREAD: "/api/v1/notifications/unread", // 各分类未读数
  NOTIFICATION_READ: "/api/v1/notifications/read", // 批量标记已读
  NOTIFICATION_DELETE: "/api/v1/notifications/delete", // 用户级删除通知
  NOTIFICATION_PREFERENCES: "/api/v1/notification/preferences", // 通知偏好读写
  NOTIFICATION_TEMPLATES: "/api/v1/admin/notification/templates", // 管理端模板游标列表与创建
  IM_CONVERSATIONS: "/api/v1/im/conversations", // 会话列表
  IM_CONTACT_PROFILE: "/api/v1/im/contacts/profile", // 联系人公开资料（头像）；按 userId 点查。
  IM_CONVERSATION_MUTED: "/api/v1/im/conversations/muted", // 本人会话免打扰
  IM_CONVERSATION_DELETE: "/api/v1/im/conversations/delete", // 有界删除旧历史并隐藏本人会话
  IM_CONVERSATION_READ: "/api/v1/im/read", // 上报已读位置
  IM_DEVICE_REGISTER: "/api/v1/im/device/register", // 服务端签发当前浏览器设备凭据
  IM_DEVICE_REVOKE: "/api/v1/im/device/revoke", // 撤销本人当前 IM 设备
  IM_REALTIME_TOKEN: "/api/v1/im/realtime/token", // Centrifugo 服务端订阅凭据
  IM_MEDIA_INIT: "/api/v1/im/media/upload/init", // 私有隔离区预签名 PUT
  IM_MEDIA_COMPLETE: "/api/v1/im/media/upload/complete", // 上传完成后申请真实审核
  IM_MEDIA_STATUS: "/api/v1/im/media/status", // 上传者查询审核元数据
  IM_MEDIA_DELETE: "/api/v1/im/media/delete", // 上传者撤销附件
  MEDIA_UPLOAD_INIT: "/api/v1/media/uploads/init", // 本人按业务用途申请隔离上传
  MEDIA_SCENES: "/api/v1/media/scenes", // 登录用户分页获取启用的上传场景
  MEDIA_ADMIN_SCENE_LIST: "/api/v1/media/admin/scenes/list",
  MEDIA_ADMIN_SCENE_DETAIL: "/api/v1/media/admin/scenes/detail",
  MEDIA_ADMIN_SCENE_RULES: "/api/v1/media/admin/scenes/rules",
  MEDIA_ADMIN_SCENE_CREATE: "/api/v1/media/admin/scenes/create",
  MEDIA_ADMIN_SCENE_UPDATE: "/api/v1/media/admin/scenes/update",
  MEDIA_ADMIN_SCENE_DELETE: "/api/v1/media/admin/scenes/delete",
  MEDIA_UPLOAD_COMPLETE: "/api/v1/media/uploads/complete", // 本人确认对象大小，仅进入审核
  MEDIA_ASSET_STATUS: "/api/v1/media/assets/status", // 按 UUID 查询本人资源审核状态
  MEDIA_ASSET_DOWNLOAD: "/api/v1/media/assets/download", // 本人已审核低敏图片的短时读取授权
  MEDIA_ADMIN_INVENTORY: "/api/v1/media/admin/assets/list", // 需 media:inventory:read 的新旧媒体元数据游标盘点
  MEDIA_ADMIN_PREVIEW: "/api/v1/media/admin/assets/preview", // 额外需 media:asset:preview，只对合规封存资源签名
  MEDIA_ADMIN_AVATAR_PREVIEW: "/api/v1/media/admin/avatars/preview", // 需盘点和预览权限；站内头像按记录 ID 返回图片字节
  MEDIA_ADMIN_LEGACY_IMAGE_DELETE: "/api/v1/media/admin/legacy-images/delete", // 按来源与 ID 预约删除本人旧商城图。
  MEDIA_ADMIN_LEGACY_IMAGE_UNDO:
    "/api/v1/media/admin/legacy-images/delete/undo", // 原商城权限与归属，按当前截止时间撤销。
  MEDIA_ADMIN_LEGACY_IM_DELETE: "/api/v1/media/admin/legacy-im/delete", // 需专有存储，预约删除本人已封存旧附件。
  MEDIA_ADMIN_LEGACY_IM_UNDO: "/api/v1/media/admin/legacy-im/delete/undo", // 本人附件撤销预约，不另授予预览或下载。
  MEDIA_ADMIN_DOWNLOAD: "/api/v1/media/admin/assets/download", // 额外需 media:asset:preview，只下载本人已审核且未绑定的合规附件
  MEDIA_ADMIN_DELETE: "/api/v1/media/admin/assets/delete", // 额外需 media:asset:delete，仅将单个新资源提交异步清理
  MEDIA_ADMIN_UNDO_DELETE: "/api/v1/media/admin/assets/delete/undo", // 使用相同删除权限，只撤销尚未到期的管理删除申请
  IM_CALLS: "/api/v1/im/calls", // 创建/读取单聊呼叫
  IM_CALL_ACTION: "/api/v1/im/calls/action", // 接听/拒绝/取消/结束
  IM_CALL_TOKEN: "/api/v1/im/calls/token", // 已接听设备的 LiveKit 凭据
  IM_SYNC: "/api/v1/im/sync", // 断线后按游标补拉
  IM_MEDIA_UPLOAD_TOKEN: "/api/v1/im/media/upload-token", // 获取对象存储上传凭证
  // 运维后台：通知渠道中心。
  ADMIN_NOTIFY_CHANNELS: "/admin/v1/notification/channels", // 渠道与 Provider 适配器状态
  ADMIN_NOTIFY_CHANNEL_UPDATE: "/admin/v1/notification/channels/update", // 更新渠道配置
  ADMIN_NOTIFY_DELIVERIES: "/admin/v1/notification/deliveries", // 已入箱的站内通知记录，按主键游标分页
  ADMIN_NOTIFY_TEST_SEND: "/admin/v1/notification/test-send", // 管理员本人站内试通知
  ADMIN_NOTIFY_TEMPLATE_LIST: "/api/v1/admin/notification/templates", // 模板游标列表；发送页仅选择当前已发布版
  ADMIN_NOTIFY_TEMPLATE_PUBLISHED:
    "/api/v1/admin/notification/templates/published", // 当前通用或发送发布版快照；须按 publication_status 区分发送资格
  ADMIN_NOTIFY_TEMPLATE_PUBLISH_SEND:
    "/api/v1/admin/notification/templates/publish-send", // 另一位管理员复核并发布
  ADMIN_NOTIFY_SEND_TASK: "/api/v1/admin/notification/send-tasks", // 最多 100 人的即时站内任务
  ADMIN_NOTIFY_SEND_TASK_DETAIL: "/api/v1/admin/notification/send-tasks/detail", // 仅创建人可读
  ADMIN_NOTIFY_SEND_TASK_CANCEL: "/api/v1/admin/notification/send-tasks/cancel", // 仅创建人可取消
  ADMIN_NOTIFY_SEND_REVIEW: "/api/v1/admin/notification/send-tasks/review", // 他人的待审批任务
  ADMIN_NOTIFY_SEND_REVIEW_DETAIL:
    "/api/v1/admin/notification/send-tasks/review/detail", // 已渲染文案
  ADMIN_NOTIFY_SEND_APPROVE: "/api/v1/admin/notification/send-tasks/approve", // 双人复核并调度
};

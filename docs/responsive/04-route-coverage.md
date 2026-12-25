# 路由适配覆盖

`tests/responsive/hg_route_matrix.mjs` 从实际 `createBrowserRouter` 及路径常量提取顶层路由，并在 `--menus` 模式下加入业务 `PAGE_MAP`、菜单 key、频道分支和 `/scan/`。参数路径使用合成业务 ID；没有使用真实账号或服务端数据。检查布局视口和内容容器横向尺寸、路由渲染失败、403 测试夹具异常和未捕获异常。

| 页面域           | 路由与子页                                                                                                                                                                                                 | 验收重点                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Auth             | `/login`、`/register`、`/forget-password`                                                                                                                                                                  | 独立的安全区外壳、窄屏表单、可视区输入                                     |
| Chat、通知       | `/`、`/home`、`/message`、`/im/contacts/add`                                                                                                                                                               | 会话列表与详情、私信与通知 Tabs、添加联系人；Chat 实时服务按原环境条件启用 |
| 商品目录与订单   | `/products`、`/products/:productId`、`/mall/cny`、`/mall/cny/products/:productId`、`/mall/cny/orders/:orderId`、`/mall/orders/:orderId`                                                                    | 目录和图片、详情及交易信息，区分人民币沙箱和 M 币                          |
| 人民币商城       | `/mall/commerce`、`/mall/commerce/:productId`、`/mall/commerce/cart`、`/mall/commerce/checkout`（含指定 SKU 和商家视图）、`/mall/commerce-debug`                                                           | 筛选、规格、粘底动作和正式/环境条件                                        |
| 类目与模板       | `/mall/commerce/category/create`、`/mall/commerce/category/:categoryId/{edit,delete,template}`                                                                                                             | 独立表单、步骤导航、属性详情                                               |
| 用户与钱包       | `/profile`、`/profile/edit`、`/profile/user/:userId/edit-role`、`/space/:uid`、`/account/setting`、`/account/center`、`/account/address`、`/account/wallet`、`/account/wallet/{recharge,records,spending}` | 资料、账号安全、投稿入口、商家、联系人、订单、充值与记录                   |
| 视频与内容       | `/bilibili/douga`、`/bilibili/content/:contentType/:contentKey`（视频、频道）、`/bilibili/space/:userId`、`/personal/center`、`/platform/upload/video/frame`                                               | 视频双列、播放详情纵向布局、作者、课程、内容管理及投稿                     |
| 运维、采集       | `/operation?menu=…`、`/crawler?menu=…` 及根路由                                                                                                                                                            | 菜单树当前业务分支、IAM、任务卡片、属性和编辑器、通知管理、资源操作        |
| 测试、诊断、扫描 | `/test?menu=…`、`/demo/table`、`/about`、`/scan/`                                                                                                                                                          | 既有测试模块及独立 HTML，不把本机相机与文件权限等同于页面渲染              |

预发布矩阵包含 47 个路由/条件场景（含独立扫描入口、视频频道分支及两种结算查询），以及 93 个 `menu` 业务子页：运维 52、采集 7、测试模块 6、个人中心 15、账号设置 6、内容中心 7。

视口包括 320、375、390、430、480、767、768、820、1024、1280、1440、1920、2560px。附加交互测试覆盖 844×390 横屏、SKU 与聊天草稿的旋转保持，以及未登录/无权限的路线。正式结算只在预发布和发布构建开放；聊天会话走单独的 debug 夹具。运维中的部分子页需要真实对象和操作上下文；合成或缺参状态只证明页面在对应状态下可渲染。

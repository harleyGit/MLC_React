# 全工程响应式审计

依据：[全工程移动端适配 Tech Spec](../1_0手机屏幕适配.md)。扫描范围：`index.html`、`scan/index.html`、`vite.config.js`、`src/` 的路由、页面、组件、请求与样式。递归检查固定宽高、固定位、溢出、媒体/容器查询、鼠标交互、布局订阅、localhost、可取消请求及滚动锁，结合浏览器渲染筛选真实缺陷。

## 复现与根因

- 改造前 Chromium 基线：主站已有 `width=device-width`。320px 下顶栏菜单与两侧固定占位使多条路由约多出 **132 CSS px**；注册页用 `100vw` 加两侧 padding，单页多出 **64 CSS px**。`/profile/edit` 在桌面也出现内容容器内多出 24px 的情况。
- `/account/setting` 的请求失败路径将 `{content,duration}` 直接交给消息组件，基线出现 React #31。已改用该组件的参数协议。
- 构建缺少 API Origin 配置时，旧 `HGNetManager` 回退到访问设备自身的 `localhost:8080`。开发服务器实际端口为 **5174**，Vite 代理的 localhost 位于开发机侧。显式部署 API Origin 仍由对应环境决定。
- 未取得用户故障时的 Safari 控制台、URL 响应或网络记录，无法认定原始实机表现由单一原因造成。浏览器复现与源码确认见下表；实际运行结果见 [测试报告](06-test-report.md)。

| 优先级 | 文件位置 | 问题 | 处理 |
| --- | --- | --- | --- |
| P0 | `index.html` viewport、`src/index.css` 根节点 | 缺少刘海安全区，旧盒模型和高度限制 | `viewport-fit=cover`、安全区令牌、`dvh` 回退、局部收缩 |
| P0 | `src/modules/pages/home_module/hg_top_nav_layout.jsx` `renderHeader` | 桌面菜单宽度与收窄后视口冲突 | 手机底栏、平板抽屉、路由级返回 |
| P0 | `src/modules/pages/login_module/hg_{login,register,forget_password}.module.css` 页面根 | 固定 `100vh/100vw`，验证码宽 340px | 单列可滚动表单、适配底部弹窗和输入字号 |
| P0 | `src/modules/pages/login_module/hg_login_page.jsx` `renderLoginForm`、`src/components/hg_input/hg_input_page.jsx` `renderToggle` | 登录操作色对比不足，注册链接和显示密码缺原生键盘操作 | 沿用主题深蓝，使用原生按钮，增加触屏命中区 |
| P0 | `src/api/hg_net_manager.jsx` `defaultBaseURL`、`src/api/hg_ui_feedback.jsx` | 手机访问本机 API 回退；错误提示引发 React 异常 | 同源回退、保持显式配置，修正提示调用 |
| P0 | `src/modules/pages/home_module/hg_home.module.css` `.container`、`src/components/hg_im_messages/hg_im_message_list.jsx` `hgUpdateViewport`、`src/modules/pages/message_center/` | 狭窄聊天双栏和键盘遮挡，隐藏面板不能用 0 高度更新滚动位置 | 同实例切换列表和详情，保留虚拟列表测量和草稿，键盘视口共享 |
| P0 | `src/modules/pages/mall/hg_commerce_catalog_page.jsx`、`hg_commerce_buyer_detail/`、`hg_commerce_cart_page.jsx` | 手机筛选及 SKU 需要单独展开，结算易离开视野 | 底部筛选与规格面板、快捷购买、按 SKU 结算 |
| P1 | `src/components/hg_modal/`、`hg_dropdown_selector/`、`hg_tree_select/`、`hg_help_popover/` | 固定浮层不跟随可视区，嵌套关闭/焦点冲突 | 共用滚动锁、弹窗堆叠及焦点恢复，选项局部滚动 |
| P1 | `src/components/hg_video_grid/`、`hg_video_player/`、`src/modules/pages/bilibili/` | 行内列数覆盖媒体查询；播放器依赖鼠标、桌面全屏 | 手机双列、受限流式加载、触摸播放、网页全屏回退 |
| P1 | `src/components/hg_image_crop/`、`hg_im_media/`、`src/utils/hg_abort_signals.js` | 双指裁剪和 Safari 16 组合取消缺口 | Pointer Events、独立视口预览、兼容取消能力 |
| P1 | `src/modules/pages/user/`、`personal_center/`、`hg_video_upload/` | `100vw` 设置页、固定菜单、视频文件入口 | 设置与钱包可收缩，个人和内容栏目折叠，复用原生文件选择与上传编辑 |
| P2 | `src/components/hg_table/`、运维及 `crawler_platform/` 页面 | 固定宽度表头、工具栏和翻页在窄屏溢出 | 业务卡片、局部二维滚动、单列编辑与分页换行 |
| P2 | `src/modules/pages/operation_management/notify_channel/`、`practice_test/` | 320px 的通知字段说明、诊断卡片与任务映射挤出布局 | 限制最小内容宽度、可换行和有界 Grid |
| P2 | `scan/index.html`、`src/modules/pages/personal_center/hg_scan/hg_scan_entry.jsx` | 主站之外的入口无法沿用可视区订阅 | 独立入口共用令牌与 Provider，保留原安全区和离线流程 |

二维表格、签名弹层、播放器裁剪和媒体缩略图的局部滚动/裁剪属于内容语义；没有对 `body` 应用横向裁剪来隐藏页面溢出。

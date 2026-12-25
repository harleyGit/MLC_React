# 自动化和浏览器测试报告

验证环境：macOS 14.4.1、Node 24.7.0、Vite 7.1.5、Chrome 159.0.8154.108、Xcode iOS 17.4 器。宿主未安装仓库指定的 Node 20.19.0，本轮使用 Vite 支持的 Node 24。构建输出放在临时目录，测试 HTTP 服务只监听回环地址。

| 检查                                           | 实际结果                                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vite `build:pre`、`build:release` 与隔离 debug | 成功；保留 OpenCV 模块外部化及体积警告                                                                                                                          |
| Chromium 路由矩阵                              | 140 个路由与子页场景 × 13 个宽度，共 1,820 次视口检查；页面级横向溢出 0，未捕获异常 0                                                                           |
| Chromium 关键交互                              | 通过桌面与手机导航、断点和抽屉焦点、嵌套滚动锁、商城筛选、SKU 旋转保留、单次加购与报价、空态和重试、采集卡片、视频滚动续页、双指裁剪及导出、键盘、登录/IAM 负向 |
| Chromium 隔离 debug 聊天                       | 通过触屏列表与详情、会话资料、长按复制、输入框可视区、会话草稿和滚动位置；切换布局没有补拉或重新建立夹具连接                                                    |
| Chromium 隔离 debug 交易                       | 已渲染实际交易页；320、390、767、768、820、1024、1440px 均无页面级横向溢出                                                                                      |
| iOS 17.4 器 Safari                             | iPhone 15 393px 登录、人民币商品详情、视频、扫描；iPad Air 820px 商城。五个场景无溢出和未捕获异常；登录输入 16px，视频两列                                      |
| macOS Safari WebDriver                         | 宿主 Safari 17.4.1 未启用远程自动化，未能建立会话                                                                                                               |
| 桌面视觉对照                                   | 1440×900：商城和采集任务夹具截图与基线相同。登录表单宽度和横向位置一致；按钮和注册链接按对比度要求加深                                                          |
| axe-core 4.10.3                                | 按 WCAG 2.x A/AA 抽查登录、商城、资料编辑、采集任务，共 8 个视口/页面组合；最终无自动检测报告。登录的基线 4 处对比度问题已修复                                  |
| Node `.test.js`                                | 初始 src 基线 554 项（518 通过、36 失败）；含根目录测试及新增响应式用例 561 项（525 通过、36 失败），失败名称与基线一致                                         |
| Node `.test.mjs`                               | 顺序执行 15 项通过；并发执行时既有 Vite 测试争用 HMR 端口，需顺序和 `--test-force-exit` 回收运行器                                                              |
| Jest `.test.jsx`                               | `GuideVideoListView.test.jsx` 缺 `@testing-library/react`；`hg_test_module_vm.test.jsx` 的菜单快照未包含既有 `image_picker`，失败                               |
| ESLint                                         | 全库仍报 191 条；按文件、规则和消息比较，和改造前基线一致                                                                                                       |
| JSDoc 检查                                     | TypeScript 4.9 `--allowJs --checkJs` 核对新增响应式/组合取消纯 JS；应用 JSX 由 Vite 构建验证                                                                    |

## 重跑命令

从 `MLC_React` 根目录执行；将 `<临时构建目录>` 换成项目外的可写目录。业务接口由本机测试夹具处理。

```bash
VITE_API_BASE=/ VITE_API_URL=/ npm run build:pre -- --outDir "<临时构建目录>"
node tests/responsive/hg_route_matrix.mjs "<临时构建目录>" --menus
node tests/responsive/hg_browser_interactions.mjs "<临时构建目录>"
node --test tests/responsive/hg_responsive.test.js
node tests/responsive/hg_ios_simulator.mjs "<临时构建目录>"
VITE_API_BASE=/ VITE_API_URL=/ node_modules/.bin/vite build --mode debug --outDir "<临时 debug 构建目录>"
node tests/responsive/hg_chat_responsive.mjs "<临时 debug 构建目录>"
git diff --check
```

器用例需要已启动一台 iPhone 和一台 iPad；Chrome 用例可通过 `HG_CHROME_BIN` 指定已安装的 Chromium，使用 Node 22+ 默认启用的内置 WebSocket。Playwright、Firefox、真机和生产性能采样见 [验收报告](07-acceptance-report.md)。

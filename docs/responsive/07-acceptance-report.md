# 验收报告与真机清单

**已完成可在当前环境执行的前端验收；上线总验收 `BLOCKED`。** 路由覆盖和执行数据见 [覆盖矩阵](04-route-coverage.md)、[测试报告](06-test-report.md)。本机当前无在线真机，无法访问用于验收的授权业务环境，也没有生产性能样本。

| 检查 | 环境与判定 |
| --- | --- |
| iPhone/iPad Safari 访问 | 模拟器通过首屏检查；真机 `BLOCKED`：核对公开站点 HTTPS、证书链、API 同源转发和 WebSocket |
| 横竖屏、安全区和缩放 | Chromium 已测横竖屏布局；真机 `BLOCKED`：检查刘海、Home Indicator、地址栏伸缩和缩放 |
| 系统键盘与验证码 | Chromium 已测可视区变化和聊天输入，模拟器核对 16px；真机 `BLOCKED`：验证登录、验证码和聊天的系统输入及焦点恢复 |
| 视频、图片及扫描 | Chromium 已验证双指裁剪及导出；真机 `BLOCKED`：验证文件选择、HEIF、播放/全屏、相机与录音 |
| 真实交易、内容和权限 | `BLOCKED`：使用授权隔离环境验证支付、充值、投稿上传、IAM 撤权和实时链路的后台/前台恢复；本地报价通过夹具验证 |
| 浏览器覆盖 | 已验证 Chromium 和 iOS 17.4 Safari 模拟器；`BLOCKED`：macOS Safari 自动化未启用，Playwright、Firefox、Windows Edge、Android 实机、微信内置浏览器及 Safari 16 真机未验 |
| 性能 | `BLOCKED`：采样移动端与桌面 P75，目标 LCP ≤2.5s、INP ≤200ms、CLS ≤0.1；未取得固定环境 Lighthouse 或生产指标 |

如手机仍不能访问，先以实际站点地址核对网络连通、HTTPS、主页面资源、API 和 WebSocket 请求。与桌面使用同版本、同账号、同路由对照；收集脱敏的失败类型和状态字段，不复制登录凭据或聊天内容。

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hgServeBuild } from "./hg_browser_fixture.mjs";

const directory = process.argv[2]; // 使用显式配置同源的预发布构建。
assert.ok(directory, "传入预发布构建目录");
const devices = Object.values(
  JSON.parse(
    execFileSync("xcrun", ["simctl", "list", "devices", "booted", "--json"])
  ).devices
).flat();
const phone = devices.find((device) => device.name.startsWith("iPhone"));
const tablet = devices.find((device) => device.name.startsWith("iPad"));
assert.ok(phone && tablet, "先启动用于验收的 iPhone 和 iPad 器");

const cases = {
  login: {
    device: phone,
    path: "/login?__guest=1",
    selector: "input[type=password]",
  },
  product: {
    device: phone,
    path: "/mall/commerce/123",
    selector: 'main[aria-label="人民币商品详情"] h1',
  },
  catalog: {
    device: tablet,
    path: "/mall/commerce",
    selector: 'main[aria-label="人民币商品目录"] h2',
  },
  video: {
    device: phone,
    path: "/bilibili/douga",
    selector: 'div[class^="_videoGrid_"]',
  },
  scan: { device: phone, path: "/scan/", selector: "#root main" },
};
const selectors = Object.fromEntries(
  Object.entries(cases).map(([name, item]) => [name, item.selector])
);
// 使用器 Safari 真实渲染；只向回环测试服务回传像素及控件是否可见。
const probeScript = `(() => {
  const name = new URLSearchParams(location.search).get("__probe");
  const selector = ${JSON.stringify(selectors)}[name];
  if (!selector) return;
  let errors = 0;
  window.addEventListener("error", (event) => { if (event instanceof ErrorEvent) errors++; });
  window.addEventListener("unhandledrejection", () => errors++);
  const deadline = performance.now() + 10000;
  let tracked = 0;
  const run = () => {
    const target = document.querySelector(selector);
    const visible = Boolean(target?.getClientRects().length);
    tracked = visible ? tracked + 1 : 0;
    if (tracked < 4 && performance.now() < deadline) {
      requestAnimationFrame(run);
      return;
    }
    const root = document.documentElement;
    const report = new URLSearchParams({
      name, visible: String(visible), viewport: root.clientWidth,
      content: root.scrollWidth, errors,
      padding: getComputedStyle(root).getPropertyValue("--hg-page-padding").trim(),
      font: target ? getComputedStyle(target).fontSize : "",
      compactNav: String(Boolean(document.querySelector('[aria-label="打开导航"]')?.getClientRects().length)),
      columns: name === "video" && target ? getComputedStyle(target).gridTemplateColumns.split(" ").length : "",
    });
    void fetch("/__hg_responsive_probe?" + report);
  };
  requestAnimationFrame(run);
})();`;

const pending = new Map();
const { server, origin } = await hgServeBuild(directory, {
  fixtures: true,
  probeScript,
  onProbe(params) {
    pending.get(params.get("name"))?.(Object.fromEntries(params));
  },
});
try {
  const reports = [];
  for (const [name, { device, path }] of Object.entries(cases)) {
    let timer;
    try {
      const measured = new Promise((resolve, reject) => {
        pending.set(name, resolve);
        timer = setTimeout(
          () => reject(new Error(`${device.name} 未回传 ${name} 渲染结果`)),
          20_000
        );
      });
      const url = new URL(path, origin);
      url.searchParams.set("__probe", name);
      execFileSync("xcrun", ["simctl", "openurl", device.udid, url.href]);
      const report = await measured;
      reports.push({ device: device.name, ...report });
      assert.equal(report.visible, "true", name);
      assert.equal(report.errors, "0", name);
      assert.ok(
        Number(report.content) <= Number(report.viewport) + 1,
        JSON.stringify(report)
      );
      if (name === "login")
        assert.ok(
          parseFloat(report.font) >= 16,
          "登录输入框不触发 iOS 自动放大"
        );
      if (name === "product") assert.equal(report.padding, "12px");
      if (name === "video")
        assert.equal(report.columns, "2", "WebKit 视频 Grid 为两列");
      if (name === "catalog") {
        assert.equal(report.padding, "20px");
        assert.equal(report.compactNav, "true");
      }
    } finally {
      clearTimeout(timer);
      pending.delete(name);
    }
  }
  console.log(JSON.stringify(reports, null, 2));
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

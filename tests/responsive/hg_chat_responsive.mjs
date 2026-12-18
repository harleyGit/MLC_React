import assert from "node:assert/strict";
import { hgOpenBrowser } from "./hg_browser_fixture.mjs";

const build = process.argv[2]; // 实时聊天只在 debug 构建中开放。
assert.ok(build, "传入同源 debug 构建目录");
const deviceId = "1".repeat(32); // 合成的设备 ID，仅用于回环夹具。
const peerNames = ["响应式会话甲", "响应式会话乙"];
const peers = peerNames.map((name, index) => ({
  conversationId: String(2 - index), peer: { name, userId: `fixture-peer-${index}` },
  lastSeq: 24, lastReadSeq: 0, updatedAt: "2026-12-18T01:00:00Z",
}));

/** 只替代浏览器传输层：应用仍使用真实 Centrifuge 客户端、VM、消息虚拟列表和输入组件。 */
function hgInstallChatTransport(device) {
  const sid = "2".repeat(32);
  const token = localStorage.getItem("manager_token").split(".");
  const claims = JSON.parse(atob(token[1]));
  token[1] = btoa(JSON.stringify({ ...claims, sid }));
  localStorage.setItem("manager_token", token.join("."));
  sessionStorage.setItem("hg.im.session.v1", JSON.stringify({
    owner: claims.uid, sessionID: sid, credential: { deviceId: device, secret: "0".repeat(64) },
  }));
  const counts = { connects: 0, history: 0, pending: 0 };
  window.hgChatProbe = counts;
  window.WebSocket = class {
    constructor(url) {
      if (new URL(url).pathname !== "/__hg_chat_socket") throw new Error("夹具拒绝未知 Socket 地址");
      counts.connects += 1;
      queueMicrotask(() => this.onopen?.());
    }
    send(data) {
      for (const line of data.trim().split("\n")) {
        const { id, connect, rpc } = JSON.parse(line);
        let reply;
        if (connect) {
          reply = { id, connect: { client: "responsive-fixture", subs: { [`im:${device}`]: {} } } };
        } else if (rpc?.method === "im:history") {
          counts.history += 1;
          const { conversationId, afterSeq } = rpc.data;
          const list = Array.from({ length: 24 - afterSeq }, (_, index) => {
            const seq = afterSeq + index + 1;
            return { seq, messageId: String(Number(conversationId) * 100 + seq), messageType: "text",
              content: { text: `合成会话 ${conversationId} 的第 ${seq} 条消息` }, isSelf: seq % 2 === 0,
              sentAt: "2026-12-18T01:00:00Z" };
          });
          reply = { id, rpc: { data: { list, floorSeq: 1 } } };
        } else if (rpc?.method === "im:pending") {
          counts.pending += 1;
          reply = { id, rpc: { data: { list: [] } } };
        } else {
          reply = { id, error: { code: 400, message: "夹具不支持该操作" } };
        }
        queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(reply) }));
      }
    }
    close() { queueMicrotask(() => this.onclose?.({ code: 1000 })); }
  };
}

const browser = await hgOpenBrowser(build, {
  initScript: `(${hgInstallChatTransport})(${JSON.stringify(deviceId)});`,
  api(url, request, origin) {
    if (url.pathname === "/api/v1/im/conversations" && request.method === "GET") return { result: { list: peers } };
    if (url.pathname === "/api/v1/im/realtime/token") return { result: {
      channel: `im:${deviceId}`, token: "fixture-only", url: `${origin.replace("http:", "ws:")}/__hg_chat_socket`,
    } };
    return undefined;
  },
});
const composer = 'textarea[aria-label="聊天消息"]';
const list = 'ul[aria-label="聊天消息"]';
const conversation = 'button[class*="_conversationItem_"]';
const visible = (selector) => `Boolean(document.querySelector(${JSON.stringify(selector)})?.getClientRects().length)`;
const read = (selector, property) => `document.querySelector(${JSON.stringify(selector)}).${property}`;
const getPeer = async (name) => {
  await browser.evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(conversation)}))
    .find((button) => button.innerText.includes(${JSON.stringify(name)})).setAttribute("data-hg-test-peer", "true")`);
  await browser.tap('[data-hg-test-peer="true"]');
  await browser.evaluate('document.querySelector("[data-hg-test-peer]")?.removeAttribute("data-hg-test-peer")');
};

try {
  await browser.resize(390, 844);
  await browser.navigate("/home", 'window.hgChatProbe.pending === 1 && document.body.innerText.includes("响应式会话甲")');
  assert.equal(await browser.evaluate(visible(composer)), false, "手机初始只显示会话列表");
  await getPeer(peerNames[0]);
  await browser.wait(visible(composer));
  assert.equal(await browser.evaluate(visible('input[aria-label="过滤已加载会话"]')), false);
  const initialView = await browser.evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(list)});
    return { top: node.scrollTop, scroll: node.scrollHeight, height: node.clientHeight, text: node.innerText.slice(0, 180) };
  })()`);
  assert.ok(initialView.scroll > initialView.height, JSON.stringify(initialView));
  await browser.tap(composer);
  await browser.type("手机未发送草稿");

  const keyboard = await browser.evaluate(`new Promise(resolve => {
    const viewport = window.visualViewport;
    Object.defineProperty(viewport, "height", { value: 510, configurable: true });
    viewport.dispatchEvent(new Event("resize"));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bounds = document.activeElement.getBoundingClientRect();
      const result = { open: document.documentElement.dataset.hgKeyboard, bottom: bounds.bottom };
      document.activeElement.blur();
      delete viewport.height;
      viewport.dispatchEvent(new Event("resize"));
      resolve(result);
    }));
  })`);
  assert.equal(keyboard.open, "open");
  assert.ok(keyboard.bottom > 0 && keyboard.bottom <= 511, "键盘打开时输入区在可视范围");

  const before = await browser.evaluate("window.hgChatProbe");
  await browser.resize(1440, 900);
  assert.equal(await browser.evaluate(visible('input[aria-label="过滤已加载会话"]')), true, "桌面显示双栏");
  assert.equal(await browser.evaluate(read(composer, "value")), "手机未发送草稿");
  await browser.resize(844, 390, true);
  await browser.resize(390, 844);
  assert.deepEqual(await browser.evaluate("window.hgChatProbe"), before, "旋转不重连、不补拉");
  assert.equal(await browser.evaluate(read(composer, "value")), "手机未发送草稿");

  await browser.evaluate(`(() => {
    const messages = document.querySelector(${JSON.stringify(list)});
    messages.scrollTop = Math.floor((messages.scrollHeight - messages.clientHeight) / 2);
  })()`);
  const initialScroll = await browser.evaluate(read(list, "scrollTop"));
  assert.ok(initialScroll > 0, "样本消息足以验证内部滚动");
  await browser.tap('button[class*="_chatBack_"]');
  await browser.wait(`!${visible(composer)}`);
  await getPeer(peerNames[0]);
  await browser.wait(visible(composer));
  assert.equal(await browser.evaluate(read(list, "scrollTop")), initialScroll, "返回同一会话保持滚动位置");
  assert.equal(await browser.evaluate(read(composer, "value")), "手机未发送草稿");

  await browser.tap('button[class*="_peerButton_"]');
  await browser.wait(visible('[role=dialog][aria-label="会话资料"]'));
  await browser.tap('[aria-label="关闭弹窗"]');

  // 真正分发双阶段触摸事件，剪贴板只保存在夹具内存供断言。
  await browser.evaluate(`Object.defineProperty(navigator, "clipboard", { value: {
    writeText: async text => { window.hgCopiedMessage = text; }
  }, configurable: true })`);
  const messagePoint = await browser.evaluate(`(() => {
    for (const node of document.querySelectorAll('ul[aria-label="聊天消息"] [class*="_messageText_"]')) {
      const { x, y, width, height } = node.getBoundingClientRect();
      const point = { x: x + width / 2, y: y + height / 2 };
      if (node === document.elementFromPoint(point.x, point.y)) return { ...point, text: node.innerText };
    }
    throw new Error("找不到可触摸的显示中消息");
  })()`);
  await browser.touch("touchStart", [{ x: messagePoint.x, y: messagePoint.y }]);
  await browser.wait(visible('[role="dialog"][aria-label="文本消息操作"]'));
  await browser.touch("touchEnd");
  await browser.tap('[role="dialog"] button[class*="_copyAction_"]');
  await browser.wait(`window.hgCopiedMessage === ${JSON.stringify(messagePoint.text)}`);
  await browser.tap('button[class*="_chatBack_"]');
  await getPeer(peerNames[1]);
  await browser.wait(`${visible(composer)} && ${read(composer, "value")} === ""`);
  await browser.tap('button[class*="_chatBack_"]');
  await getPeer(peerNames[0]);
  await browser.wait(`${visible(composer)} && ${read(composer, "value")} === "手机未发送草稿"`);
  assert.equal(await browser.evaluate("window.hgChatProbe.connects"), 1);
  assert.deepEqual(browser.exceptions, []);
} finally {
  await browser.close();
}
console.log("通过：debug 聊天触摸导航、资料弹窗、长按复制、键盘可见区、滚动与会话草稿，布局切换仅复用同一连接。");

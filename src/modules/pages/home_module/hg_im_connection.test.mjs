import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

/** 用内存账号/事件总线验证页面协作，不请求 Go 或真实网关。 */
test("Chat 重连入口、失败标红和恢复", async (hgTest) => {
  const hgOriginal = {
    window: globalThis.window,
    localStorage: globalThis.localStorage,
    sessionStorage: globalThis.sessionStorage,
  };
  const hgWindow = new EventTarget(); // 当前标签页的自定义事件总线。
  globalThis.window = hgWindow;
  globalThis.localStorage = {
    getItem: () =>
      `h.${Buffer.from(JSON.stringify({ uid: "user-1" })).toString(
        "base64url"
      )}.s`,
  };
  globalThis.sessionStorage = { getItem: () => null, removeItem: () => {} };
  hgWindow.localStorage = { getItem: () => null, removeItem: () => {} };
  const hgVite = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, preTransformRequests: false },
    appType: "custom",
    mode: "debug",
  });
  hgTest.after(async () => {
    await hgVite.close();
    Object.assign(globalThis, hgOriginal);
  });
  const [
    { default: HGTopNavLayout },
    { default: HGHomePage },
    { default: HGHomeVM },
    { HG_IM_CONNECTION_EVENT, HG_IM_RECONNECT_EVENT },
    { hgMessage },
  ] = await Promise.all([
    hgVite.ssrLoadModule(
      "/src/modules/pages/home_module/hg_top_nav_layout.jsx"
    ),
    hgVite.ssrLoadModule("/src/modules/pages/home_module/hg_home_page.jsx"),
    hgVite.ssrLoadModule("/src/modules/pages/home_module/hg_home_vm.jsx"),
    hgVite.ssrLoadModule(
      "/src/modules/pages/home_module/hg_im_connection_events.js"
    ),
    hgVite.ssrLoadModule("/src/components/hg_message/hg_message_page.jsx"),
  ]);
  const hgToasts = []; // 记录失败提示，不挂载真实 toast DOM。
  const hgOriginalError = hgMessage.error;
  hgMessage.error = (hgReason) => hgToasts.push(hgReason);
  hgTest.after(() => {
    hgMessage.error = hgOriginalError;
  });
  const hgLayout = new HGTopNavLayout({ location: { pathname: "/home" } });
  hgLayout.hgMounted = true;
  hgLayout.setState = (hgPatch) => Object.assign(hgLayout.state, hgPatch);
  hgWindow.addEventListener(
    HG_IM_CONNECTION_EVENT,
    hgLayout.hgOnChatConnection
  );
  hgTest.after(() =>
    hgWindow.removeEventListener(
      HG_IM_CONNECTION_EVENT,
      hgLayout.hgOnChatConnection
    )
  );

  await hgTest.test(
    "服务端 IAM 授权即显示运维入口，无授权或未就绪均隐藏",
    () => {
      const hgGrant = {
        permission: "iam:role:read",
        scope_type: "global",
        scope_id: "",
      };
      hgLayout.context = {
        status: "ready",
        snapshot: { expires_at: "2099-01-01T00:00:00Z", grants: [hgGrant] },
      };
      assert.ok(
        hgLayout
          .renderTopMenu("")
          .props.items.some((hgItem) => hgItem.key === "operation")
      );
      hgLayout.context = {
        status: "ready",
        snapshot: { expires_at: "2099-01-01T00:00:00Z", grants: [] },
      };
      assert.ok(
        !hgLayout
          .renderTopMenu("")
          .props.items.some((hgItem) => hgItem.key === "operation")
      );
      hgLayout.context = {
        status: "error",
        snapshot: { expires_at: "2099-01-01T00:00:00Z", grants: [hgGrant] },
      };
      assert.ok(
        !hgLayout
          .renderTopMenu("")
          .props.items.some((hgItem) => hgItem.key === "operation")
      );
    }
  );

  await hgTest.test("同页点击 Chat 发出重连命令，页面无手动按钮", () => {
    const hgPage = new HGHomePage({});
    let hgReconnects = 0;
    hgPage.hgVM = {
      hgAlive: () => true,
      hgReconnect: () => {
        hgReconnects++;
      },
    };
    hgWindow.addEventListener(HG_IM_RECONNECT_EVENT, hgPage.hgReconnect);
    hgLayout.handleClick({ key: "home" });
    assert.equal(hgReconnects, 1);
    hgLayout.props.location.pathname = "/products";
    hgLayout.handleClick({ key: "home" }); // 新页面挂载时自行启动，无需旧 VM 重连。
    assert.equal(hgReconnects, 1);
    assert.doesNotMatch(
      renderToStaticMarkup(hgPage.renderStatus()),
      /重连实时/
    );
    hgWindow.removeEventListener(HG_IM_RECONNECT_EVENT, hgPage.hgReconnect);
  });

  await hgTest.test("缺少设备凭据时标红且只提示一次，恢复后清除", async () => {
    const hgVM = new HGHomeVM(
      async () => {},
      () => {}
    );
    hgVM.hgSync = async () => {}; // 缺设备路径不触发外部同步请求。
    await hgVM.hgStart();
    assert.equal(hgLayout.state.hgChatFailed, true);
    assert.match(hgToasts[0], /无本设备凭据/);
    const hgChatLabel = hgLayout.renderTopMenu("home").props.items[0].label;
    assert.match(hgChatLabel.props.className, /menuLinkFailed/);
    hgVM.hgPublishConnection("failed", "无本设备凭据");
    assert.equal(hgToasts.length, 1);
    hgVM.hgOnRealtimeStatus("实时已连接");
    assert.equal(hgLayout.state.hgChatFailed, false);
    hgVM.hgClose();
  });

  await hgTest.test("短暂断线不提前提示，订阅恢复后清除失败标记", () => {
    const hgVM = new HGHomeVM(
      async () => {},
      () => {}
    );
    try {
      const hgBefore = hgToasts.length;
      hgVM.hgOnRealtimeStatus("实时重连中 · 等待 WebSocket 补拉");
      assert.equal(hgLayout.state.hgChatFailed, false);
      assert.equal(hgToasts.length, hgBefore);
      hgVM.hgOnRealtimeFailed(null, "连续三次失败");
      assert.equal(hgLayout.state.hgChatFailed, false, "旧连接不得影响当前 VM");
      hgVM.hgRealtime = { hgClose: () => {} };
      hgVM.hgOnRealtimeFailed(hgVM.hgRealtime, "连续三次失败");
      assert.equal(hgLayout.state.hgChatFailed, true);
      assert.match(hgToasts.at(-1), /连续三次失败/);
      hgVM.hgOnRealtimeStatus("实时已连接");
      assert.equal(hgLayout.state.hgChatFailed, false);
    } finally {
      hgVM.hgClose();
    }
  });

  await hgTest.test(
    "获取实时 token 瞬态失败最多尝试三次，最终反馈安全原因",
    async () => {
      const hgVM = new HGHomeVM(
        async () => {},
        () => {}
      );
      hgVM.hgCredential = { deviceId: "a".repeat(32), secret: "b".repeat(64) };
      let hgAttempts = 0;
      hgVM.hgAPI.hgRealtimeToken = async () => {
        hgAttempts++;
        throw new Error("不应出现在 UI 的原始响应");
      };
      try {
        await hgVM.hgReconnect();
        assert.equal(hgAttempts, 3);
        assert.equal(hgLayout.state.hgChatFailed, true);
        assert.doesNotMatch(hgToasts.at(-1), /原始响应/);
      } finally {
        hgVM.hgClose();
      }
    }
  );

  await hgTest.test(
    "会话同步不再定时轮询，同步期间的新事件仍会补拉",
    async () => {
      const hgVM = new HGHomeVM(
        async () => {},
        () => {}
      );
      hgVM.hgRealtime = { hgClient: { state: "connected" }, hgClose: () => {} };
      hgVM.hgState.activeId = "1";
      hgVM.hgFollow = false; // 此用例只核对会话同步调度，不触发消息历史请求。
      let hgLoads = 0;
      let hgRelease; // 第二轮同步的完成回调，用于请求期间到达的新事件。
      hgVM.hgLoadConversations = () => {
        hgLoads++;
        return hgLoads === 2
          ? new Promise((hgResolve) => {
              hgRelease = hgResolve;
            })
          : Promise.resolve();
      };
      const hgOriginalTimeout = globalThis.setTimeout;
      const hgTimers = []; // 只记录本用例的调度，不等待真实时钟。
      globalThis.setTimeout = (hgCallback, hgDelay) => {
        hgTimers.push({ hgCallback, hgDelay });
        return 1;
      };
      try {
        await hgVM.hgSync();
        assert.equal(hgLoads, 1);
        assert.equal(hgTimers.length, 0, "没有新事件时不应继续轮询");

        const hgPending = hgVM.hgSync();
        hgVM.hgSchedule(); // 请求进行中，事件必须合并为下一轮补拉。
        hgRelease();
        await hgPending;
        assert.equal(hgTimers.length, 1);
        assert.equal(hgTimers[0].hgDelay, 1000);
        hgTimers[0].hgCallback();
        assert.equal(hgLoads, 3);
      } finally {
        globalThis.setTimeout = hgOriginalTimeout;
        hgVM.hgClose();
      }
    }
  );

  await hgTest.test(
    "发送和当前会话指针只补拉消息，其他会话仍刷新列表",
    async () => {
      const hgVM = new HGHomeVM(
        async () => {},
        () => {}
      );
      hgVM.hgRealtime = { hgClient: { state: "connected" }, hgClose: () => {} };
      hgVM.hgState.activeId = "1";
      hgVM.hgState.conversations = [{ conversationId: "1", lastSeq: 1 }];
      hgVM.hgAPI.hgSend = async () => ({
        message: { messageId: "12", seq: 2 },
      });
      let hgLists = 0;
      let hgHistories = 0;
      let hgLastSync; // 捕获每轮同步完成信号，避免用固定等待猜异步时序。
      const hgSync = hgVM.hgSync.bind(hgVM);
      hgVM.hgSync = (hgList) => {
        hgLastSync = hgSync(hgList);
        return hgLastSync;
      };
      hgVM.hgLoadConversations = async () => {
        hgLists++;
      };
      hgVM.hgLatest = async () => {
        hgHistories++;
      };
      const hgOriginalTimeout = globalThis.setTimeout;
      const hgTimers = []; // 短延迟合并，不访问网络或真实计时器。
      globalThis.setTimeout = (hgCallback, hgDelay) => {
        hgTimers.push({ hgCallback, hgDelay });
        return 1;
      };
      try {
        await hgVM.hgSend({ conversationId: "1" });
        assert.equal(hgVM.hgState.conversations[0].lastSeq, 2);
        hgVM.hgHint({
          eventType: "message.committed",
          conversationId: "1",
          messageId: "12",
        });
        hgTimers.at(-1).hgCallback();
        await hgLastSync;
        assert.equal(hgLists, 0, "发送及自己的实时提示不得 GET 会话列表");
        assert.equal(hgHistories, 1);

        hgVM.hgHint({
          eventType: "message.committed",
          conversationId: "2",
          messageId: "13",
        });
        hgTimers.at(-1).hgCallback();
        await hgLastSync;
        assert.equal(hgLists, 1, "其他会话仍需权威列表以发现新会话");

        hgVM.hgHint({
          eventType: "message.committed",
          conversationId: "2",
          messageId: "14",
        });
        hgVM.hgHint({
          eventType: "message.committed",
          conversationId: "1",
          messageId: "15",
        });
        hgTimers.at(-1).hgCallback();
        await hgLastSync;
        assert.equal(
          hgLists,
          2,
          "合并事件时不能让当前会话的轻量补拉覆盖列表刷新"
        );
      } finally {
        globalThis.setTimeout = hgOriginalTimeout;
        hgVM.hgClose();
      }
    }
  );

  await hgTest.test(
    "历史 RPC 更新当前会话序号，不借网关指针推进水位",
    async () => {
      const hgVM = new HGHomeVM(
        async () => {},
        () => {}
      );
      hgVM.hgState.activeId = "1";
      hgVM.hgState.conversations = [
        { conversationId: "1", lastSeq: 2, updatedAt: "old" },
      ]; // 回执先于历史到达。
      hgVM.hgWindowAfter = 1;
      hgVM.hgAPI.hgMessages = async () => ({
        floorSeq: 1,
        list: [
          {
            messageId: "12",
            seq: 2,
            content: { text: "消息" },
            createdAt: "new",
          },
        ],
      });
      try {
        await hgVM.hgLatest(false);
        assert.equal(hgVM.hgState.conversations[0].lastSeq, 2);
        assert.equal(hgVM.hgState.conversations[0].updatedAt, "new");
        assert.equal(hgVM.hgWindowAfter, 2);
      } finally {
        hgVM.hgClose();
      }
    }
  );
});

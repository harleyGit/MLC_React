import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { transformSync } from "@swc/core";

/** 用替身请求加载真实 VM；不访问用户目录、真实账号或敏感字段。 */
function hgVM(response, calls, file = "./hg_notify_channel_vm.jsx") {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const code = transformSync(source, {
    jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" }, module: { type: "commonjs" },
  }).code;
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports,
    require(path) {
      if (path.endsWith("hg_api_constants")) return { HGMANAGER_API: {
        UserList: "/api/v1/profile/list",
        ADMIN_NOTIFY_SEND_TASK: "/api/v1/admin/notification/send-tasks",
        ADMIN_NOTIFY_SEND_TASK_DETAIL: "/api/v1/admin/notification/send-tasks/detail",
        ADMIN_NOTIFY_DELIVERIES: "/admin/v1/notification/deliveries",
      } };
      if (path.endsWith("hg_net_manager_vm")) return { __esModule: true, default: {
        get: async (url, query, options) => {
          calls.push({ url, query, ...(options && { options }) });
          return response;
        },
      } };
      return { __esModule: true, default: {}, HG_DEMO_CHANNELS: [] };
    },
  });
  return module.exports.default;
}

test("用户目录只保存业务 ID 与展示名，分页保持游标且不保留联系方式", async () => {
  const calls = [];
  const VM = hgVM({ result: [
    { user_id: "U1", user_name: "小明", nickname: "昵称", email: "不应回填", phone: "不应回填" },
    { user_id: "bad id", user_name: "无效用户" },
  ], hasMore: true, nextCursor: 123 }, calls);
  const page = await VM.fetchRecipientUsers("100");
  assert.deepEqual(JSON.parse(JSON.stringify(page)), {
    list: [{ id: "U1", name: "小明" }], nextCursor: "123",
  });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { url: "/api/v1/profile/list", query: { pageSize: 20, cursor: "100" } },
  ]);
});

test("无效游标阻止用户目录重复翻页", async () => {
  const VM = hgVM({ result: [], hasMore: true, nextCursor: 0 }, []);
  await assert.rejects(() => VM.fetchRecipientUsers(), /下一页游标无效/);
});

test("站内通知记录使用现有接口，游标和投递 ID 不转数字且不保存正文", async () => {
  const file = "./hg_notify_delivery_records_vm.jsx";
  const calls = [];
  const { signal } = new AbortController();
  const id = "9007199254740993";
  const list = Array.from({ length: 20 }, (_, index) => ({
    deliveryId: String(BigInt(id) + BigInt(19 - index)),
    eventId: "EVENT", receiverId: "RECIPIENT", channel: "in_app",
    templateCode: "system", status: "sent", createdAt: "2026-01-01T00:00:00Z",
    content: "不应保存",
  }));
  const VM = hgVM({ list, nextCursor: id }, calls, file);
  const page = await VM.fetchPage("", signal);
  assert.equal(page.list.length, 20);
  assert.equal(page.nextCursor, id);
  assert.equal(page.list.at(-1).deliveryId, id);
  assert.equal(page.list.at(-1).content, undefined);
  assert.equal(calls[0].options.signal, signal);

  const tail = hgVM({ list: [], nextCursor: "" }, calls, file);
  const last = await tail.fetchPage(page.nextCursor, signal);
  assert.equal(last.nextCursor, "");
  assert.deepEqual(JSON.parse(JSON.stringify(calls.map(({ url, query }) => ({ url, query })))), [
    { url: "/admin/v1/notification/deliveries", query: { pageSize: 20 } },
    { url: "/admin/v1/notification/deliveries", query: { pageSize: 20, cursor: id } },
  ]);
});

test("站内通知记录拒绝超界请求游标、异常列表和不前进的续页游标", async () => {
  const file = "./hg_notify_delivery_records_vm.jsx";
  const calls = [];
  const vm = hgVM({ list: [{ deliveryId: "50" }], nextCursor: "50" }, calls, file);
  await assert.rejects(() => vm.fetchPage("9223372036854775808"), /游标无效/);
  assert.equal(calls.length, 0);
  await assert.rejects(() => vm.fetchPage("50"), /下一页游标无效/);
  await assert.rejects(() => hgVM({ list: null, nextCursor: "" }, [], file).fetchPage(), /响应格式错误/);
  assert.equal(vm.formatCreatedAt(""), "—");
});

test("本人发送记录及进度通过既有 GET 请求层，续页只传服务端游标", async () => {
  const calls = [];
  const vm = hgVM({ list: [], nextCursor: "" }, calls);
  const id = "9007199254740993";
  await vm.taskPage();
  await vm.taskPage(id);
  await vm.taskDetail(id);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { url: "/api/v1/admin/notification/send-tasks", query: {} },
    { url: "/api/v1/admin/notification/send-tasks", query: { cursor: id } },
    { url: "/api/v1/admin/notification/send-tasks/detail", query: { id } },
  ]);
});

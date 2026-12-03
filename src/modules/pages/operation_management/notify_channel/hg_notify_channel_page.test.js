import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { transformSync } from "@swc/core";
import React from "react";
import { hgTableColumns, hgTableProps } from "../../../../components/hg_table/hg_table_contract.js";
import { hgEvaluateAccess } from "../../../iam/hg_access_evaluator.js";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes.js";
import {
  hgBuildSendCommand, hgDefaultSendVariables, hgIsSendPublishCandidate, hgNormalizeSendTemplate, hgSendableTemplate,
  hgValidateSendInput, hgValidateSendSchedule,
} from "./hg_notify_send_contract.js";

const HGTableStub = () => null; // 只核对真实页面传给 HGTable 的行和列，不渲染浏览器 DOM。
const HGModalStub = () => null; // 检查弹窗显示、标题、内容及关闭回调。

/** 在内存中编译真实页面；网络和 UI 组件均用无副作用替身。 */
function hgLoadPage(file, api, messages = [], { currentUser = () => "ADMIN", confirm = () => true } = {}) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const code = transformSync(source, {
    filename: file, jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
    module: { type: "commonjs" },
  }).code;
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports, React, AbortController,
    crypto: { randomUUID },
    window: { addEventListener() {}, removeEventListener() {}, confirm },
    require(path) {
      if (path === "react") return React;
      if (path === "./hg_notify_channel_vm") return {
        __esModule: true, default: api, CHANNEL_DATA_SOURCE: "remote",
        CHANNEL_PRIORITY_OPTIONS: [], HG_NOTIFY_TASK_PAGE_SIZE: 20, RETRY_LADDER: [], TEMPLATE_CATEGORY_LABELS: {},
      };
      if (path === "./hg_notify_delivery_records_vm") return {
        __esModule: true, default: api, HG_NOTIFY_DELIVERY_PAGE_SIZE: 20,
      };
      if (path.endsWith("hg_iam_provider")) return { HGIAMContext: React.createContext(null) };
      if (path.endsWith("hg_iam_session")) return { hgCurrentIAMUser: currentUser };
      if (path.endsWith("hg_access_evaluator")) return { hgEvaluateAccess };
      if (path.endsWith("hg_permission_codes")) return { HG_PERMISSIONS };
      if (path.endsWith("hg_message_page")) return { hgMessage: {
        error: (text) => messages.push(text), warning: (text) => messages.push(text),
        success: (text) => messages.push(text),
      } };
      if (path.endsWith("hg_table_contract.js")) return { hgTableColumns, hgTableProps };
      if (path.endsWith("hg_table_page")) return { __esModule: true, default: HGTableStub };
      if (path.endsWith("hg_modal_page")) return { __esModule: true, default: HGModalStub };
      if (path === "./hg_notify_send_contract.js") return {
        hgBuildSendCommand, hgDefaultSendVariables, hgIsSendPublishCandidate,
        hgValidateSendInput, hgValidateSendSchedule,
      };
      if (path.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
      return { __esModule: true, default: () => null };
    },
  });
  return module.exports.default;
}

/** 手动提交类组件状态，仅核对业务页面分支与异步加载结果，不执行实际 DOM 操作。 */
function hgInstance(Type, props = {}) {
  const page = new Type(props);
  page.setState = (update, done) => {
    page.state = { ...page.state, ...(typeof update === "function" ? update(page.state) : update) };
    done?.();
  };
  return page;
}

/** 捕获自动触发的真实查询，测试等待请求完成而不是猜测异步调度顺序。 */
function hgCollectRequests(page, method = "hgLoadTemplates") {
  const requests = [];
  const load = page[method];
  page[method] = (...args) => {
    const request = load(...args);
    requests.push(request);
    return request;
  };
  return requests;
}

/** 使用真实的权限求值逻辑；默认只提供测试用的全局授权和账号。 */
function hgReadyIAM(permissions, userId = "ADMIN") {
  return { status: "ready", snapshot: {
    user_id: userId,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    grants: permissions.map((permission) => ({ permission, scope_type: "global", scope_id: "" })),
  } };
}

/** 供复核页使用的通用发布版；其他状态按用例覆盖。 */
const hgGeneralTemplate = hgNormalizeSendTemplate({
  id: "7", template_code: "system.notice", name: "系统通知", category: "system",
  status: "published", version: 2, published_version: 2, publication_status: "published_general",
  title_template: "系统通知", body_template: "正文\n请查收 {{name}}",
  variables_schema: { name: { type: "string" } },
  action_type: "none", action_config: {}, channels: ["in_app"],
});

/** 读取真实复核页的表格及行操作，不依赖卡片中其它内容的顺序。 */
function hgPublishTable(page) {
  const table = React.Children.toArray(page.render().props.children).find((child) => child.type === HGTableStub);
  assert.ok(table, "复核列表应使用 HGTable");
  return table.props;
}

test("发送下拉给出通用发布版不可发送的原因，并提示前往独立复核页面", () => {
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", { isRemote: () => true, isSendable: hgSendableTemplate });
  const page = hgInstance(Type, Type.defaultProps);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_CREATE]);
  page.setState({ templates: [hgGeneralTemplate, { ...hgGeneralTemplate, templateId: "8", templateName: "另一个通用通知" }] });
  assert.equal(hgSendableTemplate(hgGeneralTemplate), false);
  const selector = page.renderSendSection().props.children[1].props.children[0].props.children[1].props.children[0];
  assert.equal(selector.props.options.length, 2);
  assert.ok(selector.props.options.every((item) => item.disabled && /通用发布/.test(item.label)));
  const hint = page.renderSendSection().props.children[1].props.children[0].props.children[2];
  assert.match(hint.props.children, /2 个仅通用发布.*模板复核发布/);
  assert.ok(!page.render().props.children.some((child) => child?.props?.title === "模板复核发布"));
});

test("独立复核页提交所见版本后，重新进入发送页只允许选择获准的站内发送版", async () => {
  let currentTemplate = hgGeneralTemplate;
  const calls = [];
  const templateReads = [];
  const api = {
    isRemote: () => true, isSendable: hgSendableTemplate,
    fetchPublishedTemplates: async () => {
      templateReads.push("published");
      return { list: [currentTemplate, { ...hgGeneralTemplate, templateId: "8" }], nextCursor: "" };
    },
    fetchTemplates: async () => {
      templateReads.push("latest");
      return { list: [currentTemplate], nextCursor: "" };
    },
    publishTemplate: async (id, version) => {
      calls.push({ id, version });
      currentTemplate = { ...currentTemplate, publicationStatus: "published" };
    },
  };
  const sendType = hgLoadPage("./hg_notify_send_create_page.jsx", api);
  const sendContext = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ, HG_PERMISSIONS.NOTIFICATION_SEND_CREATE]);
  const options = (page) => page.renderSendSection().props.children[1].props.children[0].props.children[1].props.children[0].props.options;
  const sendBefore = hgInstance(sendType, sendType.defaultProps);
  sendBefore.context = sendContext;
  const beforeReads = hgCollectRequests(sendBefore, "handleQueryTemplates");
  sendBefore.componentDidMount();
  await beforeReads[0];
  assert.equal(options(sendBefore).length, 2);
  assert.ok(options(sendBefore).every((item) => item.disabled));
  sendBefore.componentWillUnmount();

  const publishType = hgLoadPage("./hg_notify_template_publish_page.jsx", api);
  const publish = hgInstance(publishType, {});
  publish.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ, HG_PERMISSIONS.NOTIFICATION_TEMPLATE_PUBLISH]);
  const reviewReads = hgCollectRequests(publish);
  publish.componentDidMount();
  await reviewReads[0];
  const table = hgPublishTable(publish);
  const action = table.columns.find((column) => column.key === "actions").render(null, table.dataSource[0]);
  assert.equal(action.props.children, "复核发布供站内发送");
  await action.props.onClick();
  assert.deepEqual(calls, [{ id: "7", version: 2 }]);
  assert.equal(hgPublishTable(publish).dataSource.length, 0, "发布成功后自动刷新，已发布版本退出复核列表");
  publish.componentWillUnmount();

  const sendAfter = hgInstance(sendType, sendType.defaultProps);
  sendAfter.context = sendContext;
  const afterReads = hgCollectRequests(sendAfter, "handleQueryTemplates");
  sendAfter.componentDidMount();
  await afterReads[0];
  assert.deepEqual(templateReads, ["published", "latest", "latest", "published"]);
  assert.equal(options(sendAfter)[0].disabled, false);
  assert.equal(options(sendAfter)[1].disabled, true);
  sendAfter.handleSelectTemplate("7");
  assert.equal(sendAfter.getSelectedTemplate().templateId, "7");
  sendAfter.componentWillUnmount();
});

test("复核表保留最新草稿的文案、版本和变量声明，无候选的首屏仍可继续翻页", async () => {
  const cursors = [];
  let fail = false;
  const draft = { ...hgGeneralTemplate, version: 3, publicationStatus: "draft" };
  const api = {
    isRemote: () => true,
    fetchTemplates: async (_, cursor) => {
      cursors.push(cursor);
      if (fail) throw new Error("模板列表暂不可用");
      return cursor ? { list: [draft], nextCursor: "" } : {
        list: [
          { ...hgGeneralTemplate, status: "deleted" },
          { ...hgGeneralTemplate, channels: ["in_app", "email"] },
          { ...hgGeneralTemplate, version: 3 },
          { ...hgGeneralTemplate, publicationStatus: "published" },
          { ...hgGeneralTemplate, publicationStatus: "draft" },
        ],
        nextCursor: "20",
      };
    },
  };
  const Type = hgLoadPage("./hg_notify_template_publish_page.jsx", api);
  const page = hgInstance(Type, {});
  const reads = hgCollectRequests(page);
  page.context = { status: "loading", snapshot: null };
  page.componentDidMount();
  assert.deepEqual(cursors, [], "IAM 就绪前不读取模板");
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ, HG_PERMISSIONS.NOTIFICATION_TEMPLATE_PUBLISH]);
  page.componentDidUpdate();
  await reads[0];
  assert.equal(hgPublishTable(page).dataSource.length, 0);
  const loadMore = page.render().props.children.at(-1).props.children;
  await loadMore.props.onClick();
  assert.deepEqual(cursors, ["", "20"]);
  const table = hgPublishTable(page);
  assert.equal(table.rowKey, "templateId");
  assert.equal(table.pagination, false);
  assert.equal(table.dataSource.length, 1);
  const [row] = table.dataSource;
  assert.equal(row.version, 3);
  const copy = table.columns.find((column) => column.key === "copy").render(null, row);
  assert.equal(copy.props.children[0].props.children, draft.titleTemplate);
  assert.equal(copy.props.children[1].props.children, draft.bodyTemplate);
  assert.equal(copy.props.children[2].props.children.join(""), "变量声明：name");
  assert.equal(table.columns.at(-1).render(null, row).props.children, "复核并发布");
  assert.equal(page.render().props.children.at(-1), null, "游标耗尽后不展示加载更多");

  const refresh = page.render().props.extra.props.onClick;
  fail = true;
  await refresh();
  assert.equal(hgPublishTable(page).dataSource[0], draft, "列表刷新失败时保留原候选");
  const alert = page.render().props.children.find((child) => child?.props?.role === "alert");
  assert.equal(alert.props.children, "模板列表暂不可用");
  fail = false;
  await refresh();
  assert.equal(hgPublishTable(page).dataSource.length, 0);
  assert.deepEqual(cursors, ["", "20", "", ""], "刷新和重试均从首屏重新读取");
  page.componentWillUnmount();
});

test("复核页分别校验读取和发布权限，取消确认或重复点击不会提交", async () => {
  let confirm = false;
  let confirmed = 0;
  let reads = 0;
  let writes = 0;
  let rejectPublish;
  const messages = [];
  const Type = hgLoadPage("./hg_notify_template_publish_page.jsx", {
    isRemote: () => true,
    fetchTemplates: async () => { reads += 1; return { list: [hgGeneralTemplate], nextCursor: "" }; },
    publishTemplate: () => {
      writes += 1;
      return new Promise((_, reject) => { rejectPublish = reject; });
    },
  }, messages, { confirm: () => { confirmed += 1; return confirm; } });
  const page = hgInstance(Type, {});
  const requests = hgCollectRequests(page);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_PUBLISH]);
  page.componentDidMount();
  assert.equal(page.render().props.role, "alert");
  assert.equal(reads, 0);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ]);
  page.componentDidUpdate();
  await requests[0];
  const readOnly = hgPublishTable(page);
  assert.equal(readOnly.columns.at(-1).render(null, hgGeneralTemplate), "—");
  await page.hgPublishTemplate(hgGeneralTemplate);
  assert.equal(confirmed, 0);
  assert.equal(writes, 0);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ, HG_PERMISSIONS.NOTIFICATION_TEMPLATE_PUBLISH]);
  await page.hgPublishTemplate(hgGeneralTemplate);
  assert.equal(confirmed, 1);
  assert.equal(writes, 0);
  confirm = true;
  const pending = page.hgPublishTemplate(hgGeneralTemplate);
  await page.hgPublishTemplate(hgGeneralTemplate);
  assert.equal(confirmed, 2);
  assert.equal(writes, 1);
  const table = hgPublishTable(page);
  assert.equal(table.columns.at(-1).render(null, hgGeneralTemplate).props.loading, true);
  rejectPublish(new Error("请由另一名管理员复核"));
  await pending;
  assert.deepEqual(messages, ["请由另一名管理员复核"]);
  assert.equal(reads, 1, "发布失败不刷新或移除原行");
  assert.equal(hgPublishTable(page).dataSource[0], hgGeneralTemplate);
  page.componentWillUnmount();
});

test("切换到新账号时旧复核响应不会回填，也不会解除新请求的加载状态", async () => {
  let owner = "ADMIN";
  const resolvePages = [];
  const Type = hgLoadPage("./hg_notify_template_publish_page.jsx", {
    isRemote: () => true,
    fetchTemplates: () => new Promise((resolve) => resolvePages.push(resolve)),
  }, [], { currentUser: () => owner });
  const page = hgInstance(Type, {});
  const requests = hgCollectRequests(page);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ]);
  page.componentDidMount();
  owner = "OTHER";
  page.hgOnAuthChanged();
  assert.equal(page.render().props.role, "alert", "另一账号不能沿用旧 IAM 快照");
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ], owner);
  page.componentDidUpdate();
  resolvePages[0]({ list: [hgGeneralTemplate], nextCursor: "旧游标" });
  await requests[0];
  assert.equal(hgPublishTable(page).loading, true);
  assert.equal(hgPublishTable(page).dataSource.length, 0);
  const replacement = { ...hgGeneralTemplate, templateId: "12" };
  resolvePages[1]({ list: [replacement], nextCursor: "" });
  await requests[1];
  assert.equal(hgPublishTable(page).loading, false);
  assert.equal(hgPublishTable(page).dataSource[0], replacement);
  page.componentWillUnmount();
});

test("通知渠道只渲染渠道概览，不读取模板或本人任务", async () => {
  const unrelatedReads = [];
  const api = {
    isRemote: () => true,
    fetchChannels: async () => ({ channels: [{ code: "in_app", name: "站内信", providers: [], enabled: true,
      tone: "blue", successRate: 0, primaryMetricLabel: "投递量", p95: "--", desc: "已接入" }], providers: [] }),
    fetchPublishedTemplates: async () => { unrelatedReads.push("templates"); },
    taskPage: async () => { unrelatedReads.push("list"); },
    getHealthTone: () => "neutral",
  };
  const Type = hgLoadPage("./hg_notify_channel_page.jsx", api);
  const page = hgInstance(Type, Type.defaultProps);
  page.context = hgReadyIAM([
    HG_PERMISSIONS.NOTIFICATION_CHANNEL_READ,
    HG_PERMISSIONS.NOTIFICATION_SEND_READ,
    HG_PERMISSIONS.NOTIFICATION_SEND_CREATE,
    HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ,
  ]);
  const loads = hgCollectRequests(page, "loadRemoteData");
  page.componentDidMount();
  await loads[0];
  page.componentDidUpdate();
  assert.equal(page.state.channels.length, 1);
  assert.equal(page.state.channelError, "");
  assert.equal(page.state.loading, false);
  assert.deepEqual(unrelatedReads, []);
  assert.equal(hgTaskList(page), undefined);
  assert.equal(hgTaskModal(page), undefined);
  const cards = page.renderChannelSection().props.children;
  assert.equal(cards.props.children.length, 1);
  assert.equal(cards.props.children[0].key, "in_app");
  assert.ok(!page.render().props.children.some((child) => child?.props?.title === "发送通知任务"));
  page.componentWillUnmount();
});

test("进入和刷新通知渠道不请求或渲染独立的站内通知记录", async (t) => {
  const calls = [];
  const api = {
    isRemote: () => true,
    fetchChannels: async () => { calls.push("channels"); return { channels: [], providers: [] }; },
    fetchDeliveries: async () => { calls.push("deliveries"); },
    fetchPage: async () => { calls.push("deliveries"); },
  };
  const Type = hgLoadPage("./hg_notify_channel_page.jsx", api);
  const page = hgInstance(Type, Type.defaultProps);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_CHANNEL_READ, HG_PERMISSIONS.NOTIFICATION_DELIVERY_READ]);
  const requests = hgCollectRequests(page, "loadRemoteData");
  page.componentDidMount();
  t.after(() => page.componentWillUnmount());
  await requests[0];
  await page.handleRefresh();
  assert.deepEqual(calls, ["channels", "channels"]);
  assert.equal(page.state.refreshing, false);
  assert.ok(!React.Children.toArray(page.render().props.children).some((child) =>
    ["站内通知记录", "最近站内通知记录"].includes(child.props.title)));
});

/** 取得独立页实际渲染的表格配置；加载或未授权时没有表格。 */
function hgDeliveryTable(page) {
  return React.Children.toArray(page.render()?.props.children)
    .find((child) => child.type === HGTableStub)?.props;
}

test("站内通知记录等权限就绪后首查，每页替换数据，支持前后翻页和刷新首页", async (t) => {
  const calls = [];
  let resolveNext;
  const first = { deliveryId: "90", eventId: "event-A", receiverId: "USER-A", channel: "in_app", status: "sent" };
  const second = { ...first, deliveryId: "70" };
  const api = {
    isRemote: () => true,
    fetchPage: (cursor) => {
      calls.push(cursor);
      if (!cursor) return Promise.resolve({ list: [first], nextCursor: "90" });
      if (!resolveNext) return new Promise((resolve) => { resolveNext = resolve; });
      return Promise.resolve({ list: [second], nextCursor: "" });
    },
  };
  const Type = hgLoadPage("./hg_notify_delivery_records_page.jsx", api);
  const page = hgInstance(Type);
  const reads = hgCollectRequests(page, "hgLoadPage");
  const table = () => hgDeliveryTable(page);
  page.context = { status: "loading" };
  page.componentDidMount();
  t.after(() => page.componentWillUnmount());
  assert.deepEqual(calls, []);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_DELIVERY_READ]);
  page.componentDidUpdate();
  assert.equal(page.renderDeliveryTable().props.role, "status");
  await reads[0];
  assert.equal(page.render().props.title, "站内通知记录");
  assert.equal(table().rowKey, "deliveryId");
  assert.equal(table().pagination.mode, "cursor");
  assert.equal(table().pagination.pageSize, 20);
  assert.equal(table().pagination.current, 1);
  assert.equal(table().pagination.hasPreviousPage, false);
  assert.equal(table().columns.find((col) => col.dataIndex === "status").render("sent").props.children, "已入箱");

  const next = table().onChange({ current: 2 });
  assert.equal(table().loading, true);
  await table().onChange({ current: 2 });
  assert.deepEqual(calls, ["", "90"]);
  resolveNext({ list: [second], nextCursor: "" });
  await next;
  assert.deepEqual(table().dataSource, [second]);
  assert.equal(table().pagination.current, 2);
  assert.equal(table().pagination.hasPreviousPage, true);
  assert.equal(table().pagination.hasNextPage, false);
  assert.equal(table().onChange({ current: 3 }), undefined);
  await table().onChange({ current: 1 });
  assert.deepEqual(table().dataSource, [first]);
  await table().onChange({ current: 2 });
  await page.render().props.extra.props.onClick();
  assert.equal(table().pagination.current, 1);
  assert.equal(table().pagination.hasPreviousPage, false);
  assert.deepEqual(calls, ["", "90", "", "90", ""]);
});

test("站内通知记录翻页失败保留当前页，重试使用原游标，空末页仍可以回退", async (t) => {
  const calls = [];
  const api = {
    isRemote: () => true,
    fetchPage: async (cursor) => {
      calls.push(cursor);
      if (calls.length === 2) throw new Error("查询超时");
      return cursor ? { list: [], nextCursor: "" } : { list: [{ deliveryId: "90" }], nextCursor: "90" };
    },
  };
  const page = hgInstance(hgLoadPage("./hg_notify_delivery_records_page.jsx", api));
  const reads = hgCollectRequests(page, "hgLoadPage");
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_DELIVERY_READ]);
  page.componentDidMount();
  t.after(() => page.componentWillUnmount());
  await reads[0];

  await hgDeliveryTable(page).onChange({ current: 2 });
  assert.equal(hgDeliveryTable(page).pagination.current, 1);
  assert.equal(hgDeliveryTable(page).dataSource[0].deliveryId, "90");
  const [error, retry] = page.renderFailure().props.children;
  assert.equal(error.props.role, "alert");
  assert.equal(error.props.children, "查询超时");
  await retry.props.onClick();
  assert.deepEqual(calls, ["", "90", "90"]);
  const table = hgDeliveryTable(page);
  assert.equal(table.pagination.current, 2);
  assert.equal(table.pagination.hasPreviousPage, true);
  assert.equal(table.pagination.hasNextPage, false);
  assert.equal(table.dataSource.length, 0);
  assert.equal(table.empty.props.children, "暂无站内通知记录");
});

test("站内通知记录收到服务端 403 时清除已展示数据", async (t) => {
  let denied = false;
  const api = {
    isRemote: () => true,
    fetchPage: async () => {
      if (denied) throw { status: 403, message: "无权限" };
      return { list: [{ deliveryId: "90" }], nextCursor: "" };
    },
  };
  const page = hgInstance(hgLoadPage("./hg_notify_delivery_records_page.jsx", api));
  const reads = hgCollectRequests(page, "hgLoadPage");
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_DELIVERY_READ]);
  page.componentDidMount();
  t.after(() => page.componentWillUnmount());
  await reads[0];
  assert.equal(hgDeliveryTable(page).dataSource.length, 1);
  denied = true;
  await page.render().props.extra.props.onClick();
  assert.equal(hgDeliveryTable(page), undefined);
  assert.match(page.renderFailure().props.children[0].props.children, /读取权限已失效/);
});

test("站内通知记录拒绝仅渠道权限和错账号快照，切换账号或离开时作废在途读取", async () => {
  let owner = "ADMIN";
  const pending = [];
  const api = {
    isRemote: () => true,
    fetchPage: (cursor, signal) => new Promise((resolve) => { pending.push({ cursor, signal, resolve }); }),
  };
  const page = hgInstance(hgLoadPage("./hg_notify_delivery_records_page.jsx", api, [], { currentUser: () => owner }));
  const reads = hgCollectRequests(page, "hgLoadPage");
  const delivery = HG_PERMISSIONS.NOTIFICATION_DELIVERY_READ;
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_CHANNEL_READ]);
  page.componentDidMount();
  assert.equal(page.render().props.role, "alert");
  page.context = hgReadyIAM([delivery], "OTHER");
  page.componentDidUpdate();
  assert.equal(pending.length, 0);

  page.context = hgReadyIAM([delivery]);
  page.componentDidUpdate();
  owner = "OTHER";
  page.hgSyncAccess();
  assert.equal(pending[0].signal.aborted, true);
  page.context = hgReadyIAM([delivery], owner);
  page.componentDidUpdate();
  pending[0].resolve({ list: [{ deliveryId: "90" }], nextCursor: "90" });
  await reads[0];
  assert.equal(page.renderDeliveryTable().props.role, "status");
  assert.equal(pending[1].cursor, "");

  pending[1].resolve({ list: [{ deliveryId: "88" }], nextCursor: "" });
  await reads[1];
  assert.equal(hgDeliveryTable(page).dataSource[0].deliveryId, "88");
  const refresh = page.render().props.extra.props.onClick();
  page.componentWillUnmount();
  assert.equal(pending[2].signal.aborted, true);
  pending[2].resolve({ list: [{ deliveryId: "89" }], nextCursor: "" });
  await refresh;
  assert.equal(hgDeliveryTable(page).dataSource[0].deliveryId, "88");
});

test("模板下拉按 title_template 展示，选择后回填默认变量并显示标题正文", () => {
  const template = {
    templateId: "9007199254740993", templateCode: "system.notice", templateName: "站内通知",
    version: 2, status: "published", publishedVersion: 2, publicationStatus: "published", category: "system",
    actionType: "none", actionConfig: {}, channels: ["in_app"],
    titleTemplate: "通知 {{name}}", bodyTemplate: "您好 {{name}}",
    variablesSchema: { name: { type: "string", required: true, default: "小明" } },
  };
  const api = { isRemote: () => true, isSendable: hgSendableTemplate,
    renderTemplate: (item, variables) => ({
      title: item.titleTemplate.replace("{{name}}", variables.name || "{{name}}"),
      content: item.bodyTemplate.replace("{{name}}", variables.name || "{{name}}"),
    }) };
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", api);
  const page = hgInstance(Type, Type.defaultProps);
  page.setState({ templates: [template] });
  page.handleSelectTemplate(template.templateId);
  assert.equal(page.state.sendForm.templateId, template.templateId);
  assert.equal(page.state.sendForm.variables.name, "小明");
  const section = page.renderSendSection();
  const toolbar = section.props.children[1].props.children[0].props.children[1];
  const selector = toolbar.props.children[0];
  assert.match(selector.props.options[0].label, /^通知 \{\{name\}\}/);
  const summary = page.renderSelectedTemplate(template);
  assert.match(JSON.stringify(summary), /您好 \{\{name\}\}/);
  assert.match(JSON.stringify(summary), /您好 小明/);
});

test("已发布模板刷新失败保留原来的发送选项和选中版本", async () => {
  const errors = [];
  let fail = false;
  const template = {
    templateId: "9007199254740993", templateCode: "system.notice", templateName: "站内通知",
    version: 2, status: "published", publishedVersion: 2, publicationStatus: "published", category: "system",
    actionType: "none", actionConfig: {}, channels: ["in_app"],
    titleTemplate: "服务通知", bodyTemplate: "请查收通知", variablesSchema: {},
  };
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", {
    isRemote: () => true, isSendable: hgSendableTemplate,
    fetchPublishedTemplates: async () => {
      if (fail) throw new Error("已发布模板接口不可用");
      return { list: [template], nextCursor: "" };
    },
  }, errors);
  const page = hgInstance(Type, Type.defaultProps);
  page.hgMounted = true;
  page.hgOwner = "ADMIN";
  page.hgCan = () => true;
  await page.handleQueryTemplates({ silent: true });
  assert.equal(page.state.templatesLoading, false);
  assert.equal(page.state.templates.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(page.renderSendSection().props.children[1].props.children[0].props.children[1].props.children[0].props.options)),
    [{ value: template.templateId, label: "服务通知（system.notice · v2）", disabled: false }]);
  page.handleSelectTemplate(template.templateId);
  fail = true;
  await page.handleQueryTemplates({ silent: true });
  assert.equal(page.getSelectedTemplate().templateId, template.templateId);
  assert.equal(page.state.templatesLoading, false);
  assert.deepEqual(errors, ["已发布模板接口不可用"]);
});

test("缺少模板读取权限时，发送页提示授权而非误报无已发布模板", () => {
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", { isRemote: () => true, isSendable: hgSendableTemplate });
  const page = hgInstance(Type, Type.defaultProps);
  page.hgCan = () => false;
  const hint = page.renderSendSection().props.children[1].props.children[0].props.children[2];
  assert.match(hint.props.children, /缺少 notification:template:read 权限/);
});

test("创建页只在当前账号具备创建权限后读取模板，续页保留所选发布版", async () => {
  const cursors = [];
  const published = { ...hgGeneralTemplate, publicationStatus: "published" };
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", {
    isRemote: () => true,
    isSendable: hgSendableTemplate,
    renderTemplate: () => ({ title: "系统通知", content: "示例正文" }),
    fetchPublishedTemplates: async (cursor) => {
      cursors.push(cursor);
      return cursor
        ? { list: [{ ...hgGeneralTemplate, templateId: "8" }], nextCursor: "" }
        : { list: [published], nextCursor: "20" };
    },
  });
  const page = hgInstance(Type);
  const reads = hgCollectRequests(page, "handleQueryTemplates");
  const templateRead = HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ;
  const create = HG_PERMISSIONS.NOTIFICATION_SEND_CREATE;
  page.context = hgReadyIAM([templateRead, HG_PERMISSIONS.NOTIFICATION_SEND_READ]);
  page.componentDidMount();
  assert.equal(page.render(), null);
  page.context = hgReadyIAM([templateRead, create], "OTHER");
  page.componentDidUpdate();
  assert.equal(page.render(), null);
  assert.deepEqual(cursors, []);

  page.context = hgReadyIAM([templateRead, create]);
  page.componentDidUpdate();
  await reads[0];
  page.handleSelectTemplate(published.templateId);
  // 续页不重置当前选择或已填变量。
  page.changeVariable("name", "示例变量");
  await page.hgLoadMoreTemplates();
  page.componentDidUpdate();
  assert.deepEqual(cursors, ["", "20"]);
  assert.equal(page.getSelectedTemplate(), published);
  assert.equal(page.state.sendForm.variables.name, "示例变量");
  assert.equal(page.state.templateCursor, "");
  page.componentWillUnmount();
});

test("用户目录弹窗跨页多选并确认后才提交 ID，取消不改变已选用户", async () => {
  const cursors = [];
  const api = {
    isRemote: () => true,
    isSendable: () => true,
    fetchRecipientUsers: async (cursor) => {
      cursors.push(cursor);
      return cursor
        ? { list: [{ id: "U2", name: "小李" }], nextCursor: "" }
        : { list: [{ id: "U1", name: "小明" }], nextCursor: "2" };
    },
  };
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", api);
  const page = hgInstance(Type, Type.defaultProps);
  page.hgMounted = true;
  page.hgOwner = "ADMIN";
  page.hgRequire = () => true;
  page.hgOpenRecipientPicker();
  await Promise.resolve();
  assert.equal(page.state.recipientRows.length, 1);
  page.hgChangeRecipientDraft(["U1"], [{ id: "U1", name: "小明" }]);
  await page.hgLoadRecipients();
  page.hgChangeRecipientDraft(["U1", "U2"], [{ id: "U2", name: "小李" }]);
  assert.deepEqual(cursors, ["", "2"]);
  assert.equal(page.state.sendForm.recipients.length, 0, "确认前不得改变发送表单");
  page.hgConfirmRecipients();
  assert.deepEqual(JSON.parse(JSON.stringify(page.state.sendForm.recipients)), [
    { id: "U1", name: "小明" }, { id: "U2", name: "小李" },
  ]);
  const table = page.renderAudienceFields().props.children[1].props.children[0];
  assert.equal(table.props.columns[0].render("小明", table.props.dataSource[0]), "小明（U1）");
  page.setState({ templates: [{ templateId: "1", version: 2, variablesSchema: {} }],
    sendForm: { ...page.state.sendForm, templateId: "1" } });
  assert.deepEqual(JSON.parse(JSON.stringify(page.buildSendPayload().userIds)), ["U1", "U2"]);
  assert.equal(page.state.recipientPickerOpen, false);
  page.hgOpenRecipientPicker();
  page.hgChangeRecipientDraft(["U1"], []);
  page.hgCloseRecipientPicker();
  assert.equal(page.state.sendForm.recipients.length, 2, "取消不得丢失已确认用户");
});

test("无用户目录读取权限时不打开收件人弹窗，也不发起请求", () => {
  const calls = [];
  const warnings = [];
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", {
    isRemote: () => true, fetchRecipientUsers: () => { calls.push("directory"); },
  }, warnings);
  const page = hgInstance(Type, Type.defaultProps);
  page.hgOpenRecipientPicker();
  assert.equal(page.state.recipientPickerOpen, false);
  assert.deepEqual(calls, []);
  assert.ok(warnings.some((text) => text.includes("user:directory:read")));
});

test("关窗后过期用户请求不能回填，超出 100 人不更改草稿", async () => {
  let resolvePage;
  const warnings = [];
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", {
    isRemote: () => true, fetchRecipientUsers: () => new Promise((resolve) => { resolvePage = resolve; }),
  }, warnings);
  const page = hgInstance(Type, Type.defaultProps);
  page.hgMounted = true;
  page.hgOwner = "ADMIN";
  page.hgRequire = () => true;
  page.hgOpenRecipientPicker();
  page.hgCloseRecipientPicker();
  resolvePage({ list: [{ id: "U1", name: "小明" }], nextCursor: "" });
  await Promise.resolve();
  assert.equal(page.state.recipientRows.length, 0);
  assert.equal(page.state.recipientPickerOpen, false);
  page.hgChangeRecipientDraft(Array.from({ length: 101 }, (_, i) => `U${i}`), []);
  assert.equal(page.state.recipientDraft.length, 0);
  assert.ok(warnings.some((text) => text.includes("100")));
});

/** 样例任务使用超过 JS 安全整数的字符串 ID，避免翻页或查看详情时丢失精度。 */
const hgTask = {
  taskId: "9007199254740993", templateId: "1", templateVersion: 2,
  status: "pending", processed: 0, total: 2, attempts: 1,
  createdAt: "2026-11-01T10:00:00Z",
};

/** 查找本人记录卡片，不与渠道概览或站内投递记录混淆。 */
function hgTaskList(page) {
  return React.Children.toArray(page.render().props.children)
    .find((child) => child.props.title === "本人发送记录");
}

/** 获取页面中的真实行操作配置，不依赖卡片里的提示文案顺序。 */
function hgTaskTable(page) {
  const list = hgTaskList(page);
  assert.ok(list, "页面应展示本人发送记录");
  return React.Children.toArray(list.props.children).find((item) => item.type === HGTableStub).props;
}

/** 若打开了详情，弹窗在列表卡片之外，不替换列表或改变分页。 */
function hgTaskModal(page) {
  return React.Children.toArray(page.render().props.children).find((child) => child.type === HGModalStub);
}

test("发送通知的本人记录使用 HGTable 相邻游标分页，翻页失败保留原列表", async () => {
  const cursors = [];
  const older = { ...hgTask, taskId: "10" };
  let failNext = true;
  const Type = hgLoadPage("./hg_notify_send_page.jsx", {
    isRemote: () => true,
    isSendable: hgSendableTemplate,
    taskPage: async (cursor) => {
      cursors.push(cursor);
      if (cursor && failNext) throw new Error("发送记录暂不可用");
      return cursor ? { list: [older], nextCursor: "" } : { list: [hgTask], nextCursor: hgTask.taskId };
    },
  });
  const page = hgInstance(Type, Type.defaultProps);
  const pending = hgCollectRequests(page, "hgLoadTasks");
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_CREATE]);
  page.componentDidMount();
  assert.equal(hgTaskList(page).props.extra, null);
  const restricted = hgTaskTable(page);
  assert.equal(restricted.dataSource.length, 0);
  assert.equal(restricted.pagination, false);
  assert.match(restricted.empty.props.children.join(""), /notification:send:read/);
  assert.deepEqual(cursors, []);

  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_CREATE, HG_PERMISSIONS.NOTIFICATION_SEND_READ]);
  page.componentDidUpdate();
  await pending[0];
  assert.equal(hgTaskTable(page).rowKey, "taskId");
  assert.deepEqual({ ...hgTaskTable(page).pagination }, {
    mode: "cursor", current: 1, pageSize: 20, hasPreviousPage: false, hasNextPage: true,
  });
  assert.equal(hgTaskTable(page).dataSource[0], hgTask);
  assert.equal(hgTaskModal(page), undefined);

  await hgTaskTable(page).onChange({ current: 2 });
  assert.equal(hgTaskTable(page).pagination.current, 1, "失败后保持当前页");
  assert.equal(hgTaskTable(page).dataSource[0], hgTask);
  assert.match(hgTaskList(page).props.children[0].props.children, /发送记录暂不可用/);
  failNext = false;
  await hgTaskTable(page).onChange({ current: 2 });
  assert.deepEqual({ ...hgTaskTable(page).pagination }, {
    mode: "cursor", current: 2, pageSize: 20, hasPreviousPage: true, hasNextPage: false,
  });
  assert.deepEqual(hgTaskTable(page).dataSource, [older], "翻页替换而不是追加历史行");
  await hgTaskTable(page).onChange({ current: 3 });
  await hgTaskTable(page).onChange({ current: 1 });
  assert.equal(hgTaskTable(page).dataSource[0], hgTask);
  assert.deepEqual(cursors, ["", hgTask.taskId, hgTask.taskId, ""]);
  page.componentWillUnmount();
});

test("发送通知页权限核验后查询本人记录，成功空页才展示暂无记录", async () => {
  const resolvePages = [];
  const Type = hgLoadPage("./hg_notify_send_page.jsx", {
    isRemote: () => true,
    taskPage: () => new Promise((resolve) => resolvePages.push(resolve)),
  });
  const page = hgInstance(Type, Type.defaultProps);
  const pending = hgCollectRequests(page, "hgLoadTasks");
  const ready = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_READ]);
  const loading = { status: "loading", snapshot: null };
  page.context = loading;
  page.componentDidMount();
  assert.match(hgTaskTable(page).empty.props.children, /正在核验读取权限/);
  assert.equal(resolvePages.length, 0);

  page.context = ready;
  page.componentDidUpdate();
  assert.equal(hgTaskTable(page).loading, true);
  assert.match(hgTaskTable(page).empty.props.children, /正在查询本人发送记录/);

  page.context = loading;
  resolvePages[0]({ list: [hgTask], nextCursor: "" });
  await pending[0];
  assert.equal(hgTaskTable(page).dataSource.length, 0);
  assert.match(hgTaskTable(page).empty.props.children, /正在核验读取权限/);

  page.context = ready;
  page.componentDidUpdate();
  assert.equal(resolvePages.length, 2, "首查因权限复核作废后要重新读取");
  resolvePages[1]({ list: [], nextCursor: "" });
  await pending[1];
  assert.equal(hgTaskTable(page).loading, false);
  assert.equal(hgTaskTable(page).empty.props.text, "暂无本人发送记录");
  page.componentDidUpdate();
  assert.equal(resolvePages.length, 2, "成功空页不会反复查询");
  page.componentWillUnmount();
});

test("只有记录权限也能在发送通知页翻页、查看进度并按权限取消", async () => {
  const cursors = [];
  const details = [];
  const cancelled = [];
  const unrelatedReads = [];
  let status = "pending";
  let resolveCancel;
  const Type = hgLoadPage("./hg_notify_send_page.jsx", {
    isRemote: () => true,
    fetchChannels: async () => { unrelatedReads.push("channels"); },
    fetchPublishedTemplates: async () => { unrelatedReads.push("templates"); },
    taskPage: async (cursor) => {
      cursors.push(cursor);
      return cursor
        ? { list: [{ ...hgTask, status }], nextCursor: "" }
        : { list: [{ ...hgTask, taskId: "9007199254740994" }], nextCursor: "9007199254740994" };
    },
    taskDetail: async (id) => {
      details.push(id);
      return { ...hgTask, status, taskId: id };
    },
    cancelTask: (id) => {
      cancelled.push(id);
      return new Promise((resolve) => { resolveCancel = resolve; });
    },
  });
  const page = hgInstance(Type, { pushPage: () => assert.fail("只读用户不能跳转到任务页") });
  const pending = hgCollectRequests(page, "hgLoadTasks");
  page.context = hgReadyIAM([
    HG_PERMISSIONS.NOTIFICATION_SEND_READ,
    HG_PERMISSIONS.NOTIFICATION_SEND_CANCEL,
    HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ,
  ]);
  page.componentDidMount();
  await pending[0];
  assert.equal(page.render().props.children[0], null, "只读用户不显示创建入口");
  page.hgOpenSendCreate();
  assert.deepEqual(unrelatedReads, [], "仅记录权限不读取渠道或发送模板");
  assert.ok(!page.render().props.children.some((child) => child?.props?.title === "发送通知任务"));
  await hgTaskTable(page).onChange({ current: 2 });

  const table = hgTaskTable(page);
  const action = table.columns.at(-1).render(null, table.dataSource[0]);
  assert.equal(action.props.children, "查看进度");
  await action.props.onClick();
  const modal = hgTaskModal(page);
  assert.equal(modal.props.title, "发送任务进度");
  assert.equal(modal.props.children[1].props.children[0].props.value, hgTask.taskId);
  assert.match(JSON.stringify(modal.props.children), /当前连续失败/);
  const cancel = modal.props.children.at(-1).props.children.at(-1);
  assert.equal(cancel.props.children, "取消剩余投递");
  const cancelling = cancel.props.onClick();
  modal.props.onClose();
  await cancel.props.onClick();
  assert.ok(hgTaskModal(page), "取消请求中不可关闭");
  assert.deepEqual(cancelled, [hgTask.taskId]);
  status = "cancelled";
  resolveCancel();
  await cancelling;
  assert.equal(hgTaskTable(page).pagination.current, 2);
  assert.equal(hgTaskTable(page).dataSource[0].status, "cancelled");
  assert.deepEqual(cursors, ["", "9007199254740994", "9007199254740994"]);
  assert.deepEqual(details, [hgTask.taskId, hgTask.taskId]);
  hgTaskModal(page).props.onClose();
  assert.equal(hgTaskModal(page), undefined);
  page.componentWillUnmount();
});

test("发送通知页关闭进度弹窗或切换账号后，迟到详情不会回填", async () => {
  let owner = "ADMIN";
  const resolveDetails = [];
  const Type = hgLoadPage("./hg_notify_send_page.jsx", {
    isRemote: () => true,
    taskPage: async () => ({ list: [hgTask], nextCursor: "" }),
    taskDetail: () => new Promise((resolve) => resolveDetails.push(resolve)),
  }, [], { currentUser: () => owner });
  const page = hgInstance(Type, Type.defaultProps);
  const pending = hgCollectRequests(page, "hgLoadTasks");
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_READ]);
  page.componentDidMount();
  await pending[0];

  const table = hgTaskTable(page);
  const action = table.columns.at(-1).render(null, table.dataSource[0]);
  const first = action.props.onClick();
  hgTaskModal(page).props.onClose();
  resolveDetails[0](hgTask);
  await first;
  assert.equal(hgTaskModal(page), undefined);
  assert.equal(page.state.task, null);

  const second = action.props.onClick();
  owner = "OTHER";
  page.hgOnAuthChanged();
  resolveDetails[1](hgTask);
  await second;
  assert.equal(hgTaskTable(page).dataSource.length, 0, "新账号不能使用旧 IAM 快照");
  assert.equal(hgTaskTable(page).pagination, false);
  assert.match(hgTaskTable(page).empty.props.children, /权限信息不可用/);
  assert.equal(hgTaskModal(page), undefined);
  assert.equal(page.state.tasks.length, 0);
  assert.equal(page.state.task, null);
  page.componentWillUnmount();
});

test("待审核页独立校验审批权限，读取服务端文案并经确认审批", async () => {
  const calls = [];
  let allowConfirm = false;
  let approved = false;
  let resolveApproval;
  const row = { ...hgTask, status: "pending_approval" };
  const older = { ...row, taskId: "10" };
  const Type = hgLoadPage("./hg_notify_send_review_page.jsx", {
    isRemote: () => true,
    reviewPage: async (cursor) => {
      calls.push(["list", cursor]);
      if (approved) return { list: [older], nextCursor: "" };
      return cursor ? { list: [older], nextCursor: "" } : { list: [row], nextCursor: row.taskId };
    },
    reviewDetail: async (id) => {
      calls.push(["detail", id]);
      return { ...row, title: "维护通知", body: "服务端渲染正文", category: "system" };
    },
    approveTask: (id) => {
      calls.push(["approve", id]);
      return new Promise((resolve) => { resolveApproval = resolve; });
    },
  }, [], { confirm: () => allowConfirm });
  const page = hgInstance(Type, {});
  const pendingReads = hgCollectRequests(page, "hgLoadReviews");
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_READ]);
  page.componentDidMount();
  assert.equal(page.render().props.role, "alert");
  assert.deepEqual(calls, []);

  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_APPROVE]);
  page.componentDidUpdate();
  await pendingReads[0];
  const tableCard = page.render();
  const loadMore = tableCard.props.children[3].props.children;
  assert.equal(loadMore.props.children, "加载更多待审");
  await loadMore.props.onClick();
  const table = React.Children.toArray(page.render().props.children).find((child) => child.type === HGTableStub).props;
  assert.deepEqual(Array.from(table.dataSource, ({ taskId }) => taskId), [row.taskId, older.taskId]);
  await table.columns.at(-1).render(null, table.dataSource[0]).props.onClick();
  const detail = page.render().props.children.at(-1);
  assert.match(JSON.stringify(detail.props.children), /服务端渲染正文/);
  const approve = detail.props.children.at(-1);
  await approve.props.onClick();
  assert.equal(calls.length, 3, "取消确认不发起修改");
  allowConfirm = true;
  const submitting = approve.props.onClick();
  await approve.props.onClick();
  approved = true;
  resolveApproval();
  await submitting;
  assert.deepEqual(calls, [["list", ""], ["list", row.taskId], ["detail", row.taskId], ["approve", row.taskId], ["list", ""]]);
  assert.deepEqual(page.state.reviews, [older], "已审批的任务退出待审列表");
  assert.equal(page.state.reviewDetail, null);
  page.componentWillUnmount();
});

test("发送通知页用左上角按钮进入创建页，本身只读取本人记录和进度", async () => {
  const calls = [];
  const navigation = [];
  const api = {
    isRemote: () => true,
    isSendable: () => false,
    fetchChannels: () => { calls.push("channels"); },
    fetchDeliveries: () => { calls.push("deliveries"); },
    fetchPublishedTemplates: () => { calls.push("templates"); },
    reviewPage: () => { calls.push("review"); },
    taskPage: async () => {
      calls.push("records");
      return { list: [hgTask], nextCursor: "" };
    },
    taskDetail: async (id) => {
      calls.push(["detail", id]);
      return hgTask;
    },
  };
  const Type = hgLoadPage("./hg_notify_send_page.jsx", api);
  const page = hgInstance(Type, { pushPage: (key) => navigation.push(key) });
  page.context = hgReadyIAM([
    HG_PERMISSIONS.NOTIFICATION_SEND_CREATE,
    HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ,
    HG_PERMISSIONS.NOTIFICATION_CHANNEL_READ,
    HG_PERMISSIONS.NOTIFICATION_SEND_APPROVE,
  ]);
  const requests = hgCollectRequests(page, "hgLoadTasks");
  assert.match(hgTaskTable(page).empty.props.children.join(""), /notification:send:read/);
  page.componentDidMount();
  assert.deepEqual(calls, []);
  assert.equal(hgTaskTable(page).dataSource.length, 0);
  assert.equal(hgTaskTable(page).pagination, false);
  assert.match(hgTaskTable(page).empty.props.children.join(""), /notification:send:read/);

  page.context = hgReadyIAM([
    HG_PERMISSIONS.NOTIFICATION_SEND_CREATE,
    HG_PERMISSIONS.NOTIFICATION_SEND_READ,
    HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ,
    HG_PERMISSIONS.NOTIFICATION_CHANNEL_READ,
    HG_PERMISSIONS.NOTIFICATION_SEND_APPROVE,
  ]);
  page.componentDidUpdate();
  await requests[0];
  const children = page.render().props.children;
  assert.equal(children[0].props.children, "发送通知任务");
  assert.equal(children[0].props.type, "primary");
  assert.ok(!children.some((child) => child?.props?.title === "发送通知任务"), "列表不嵌入创建表单");
  assert.ok(!children.some((child) => child?.props?.title === "待审核通知"));
  assert.ok(!children.some((child) => child?.props?.title === "双人审批"));
  assert.ok(!children.some((child) => child?.props?.title === "渠道总览"));
  const table = hgTaskTable(page);
  assert.equal(table.dataSource[0], hgTask);
  assert.equal(hgTaskModal(page), undefined);
  const view = table.columns.at(-1).render(null, hgTask);
  await view.props.onClick();
  assert.equal(hgTaskModal(page).props.title, "发送任务进度");
  hgTaskModal(page).props.onClose();
  children[0].props.onClick();
  assert.deepEqual(navigation, ["system_notify_send_create"]);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_READ]);
  children[0].props.onClick();
  assert.equal(navigation.length, 1, "旧按钮回调也不能在权限撤销后进入创建页");
  assert.deepEqual(calls, ["records", ["detail", hgTask.taskId]]);
  page.componentWillUnmount();
});

test("独立页预览不发送，确认成功后返回列表才重新查询本人记录", async () => {
  const reads = [];
  const writes = [];
  let resolveOldPage;
  let accepted = false;
  const published = { ...hgGeneralTemplate, publicationStatus: "published" };
  const api = {
    isRemote: () => true,
    isSendable: hgSendableTemplate,
    renderTemplate: () => ({ title: "系统通知", content: "示例正文" }),
    fetchPublishedTemplates: async () => ({ list: [published], nextCursor: "" }),
    taskPage: (cursor) => {
      reads.push(cursor);
      return accepted
        ? Promise.resolve({ list: [hgTask], nextCursor: "" })
        : new Promise((resolve) => { resolveOldPage = resolve; });
    },
    createSendTask: async (payload) => {
      writes.push(payload);
      accepted = true;
      return { taskId: hgTask.taskId, status: hgTask.status };
    },
  };
  const context = hgReadyIAM([
    HG_PERMISSIONS.NOTIFICATION_SEND_CREATE,
    HG_PERMISSIONS.NOTIFICATION_SEND_READ,
    HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ,
  ]);
  const List = hgLoadPage("./hg_notify_send_page.jsx", api);
  const Create = hgLoadPage("./hg_notify_send_create_page.jsx", api);
  const original = hgInstance(List);
  original.context = context;
  const oldReads = hgCollectRequests(original, "hgLoadTasks");
  original.componentDidMount();
  original.componentWillUnmount();

  let returned;
  const creation = hgInstance(Create, {
    onBack: async () => {
      creation.componentWillUnmount();
      returned = hgInstance(List);
      returned.context = context;
      const newReads = hgCollectRequests(returned, "hgLoadTasks");
      returned.componentDidMount();
      await newReads[0];
    },
  });
  creation.context = context;
  const templateReads = hgCollectRequests(creation, "handleQueryTemplates");
  creation.componentDidMount();
  await templateReads[0];
  assert.equal(creation.render().props.children[1].props.title, "发送通知任务");
  assert.equal(hgTaskList(creation), undefined);
  creation.handleSelectTemplate(published.templateId);
  creation.changeSendForm("recipients", [{ id: "USER1", name: "示例收件人" }]);
  creation.changeVariable("name", "示例文案");
  creation.handlePreviewSend();
  const preview = hgTaskModal(creation);
  assert.equal(preview.props.title, "发送预览与确认");
  assert.equal(writes.length, 0);
  await preview.props.footer.props.children[1].props.onClick();
  assert.deepEqual(Array.from(writes[0].userIds), ["USER1"]);
  assert.match(creation.state.lastTaskResult, /已受理/);
  assert.equal(hgTaskModal(creation), undefined);
  assert.deepEqual(reads, [""], "创建页不查询本人发送记录");

  const back = creation.render().props.children[0];
  assert.equal(back.props.children, "返回发送通知");
  await back.props.onClick();
  assert.deepEqual(reads, ["", ""]);
  assert.equal(hgTaskTable(returned).dataSource[0], hgTask);
  resolveOldPage({ list: [], nextCursor: "" });
  await oldReads[0];
  assert.equal(original.state.tasksLoaded, false);
  assert.equal(hgTaskTable(returned).dataSource[0], hgTask);
  returned.componentWillUnmount();
});

test("创建页提交失败保留预览与重试键，重复确认只发一次请求", async () => {
  const writes = [];
  const messages = [];
  let rejectFirst;
  const published = { ...hgGeneralTemplate, publicationStatus: "published", category: "marketing" };
  const Type = hgLoadPage("./hg_notify_send_create_page.jsx", {
    isRemote: () => true,
    isSendable: hgSendableTemplate,
    renderTemplate: () => ({ title: "活动通知", content: "示例正文" }),
    createSendTask: (request) => {
      writes.push(request);
      return writes.length === 1
        ? new Promise((_, reject) => { rejectFirst = reject; })
        : Promise.resolve({ taskId: hgTask.taskId, status: "pending_approval" });
    },
  }, messages);
  const page = hgInstance(Type, { onBack: () => {} });
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_CREATE]);
  page.componentDidMount();
  page.setState({ templates: [published] });
  page.handleSelectTemplate(published.templateId);
  page.changeSendForm("recipients", [{ id: "USER1", name: "示例收件人" }]);
  page.changeVariable("name", "示例正文");
  page.handlePreviewSend();
  assert.match(JSON.stringify(hgTaskModal(page).props.children), /需另一名管理员批准后才会调度/);

  const confirm = hgTaskModal(page).props.footer.props.children[1].props.onClick;
  const first = confirm();
  await confirm();
  assert.equal(writes.length, 1);
  assert.equal(page.render().props.children[0].props.disabled, true);
  assert.equal(hgTaskModal(page).props.closable, false);
  rejectFirst(new Error("请求结果未知"));
  await first;
  assert.ok(hgTaskModal(page), "失败后保持预览用于安全重试");
  assert.equal(page.state.sending, false);
  assert.deepEqual(messages, ["请求结果未知"]);

  await confirm();
  assert.equal(writes.length, 2);
  assert.match(writes[0].requestId, /^send-/);
  assert.equal(writes[1].requestId, writes[0].requestId);
  assert.equal(hgTaskModal(page), undefined);
  assert.match(page.state.lastTaskResult, /pending_approval/);
  assert.match(messages[1], /另一名授权管理员审批/);
  page.componentWillUnmount();
});

test("连续刷新时旧渠道响应不能覆盖新渠道列表", async () => {
  const resolveChannels = [];
  const api = {
    isRemote: () => true,
    fetchChannels: () => new Promise((resolve) => resolveChannels.push(resolve)),
  };
  const Type = hgLoadPage("./hg_notify_channel_page.jsx", api);
  const page = hgInstance(Type);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_CHANNEL_READ]);
  page.hgMounted = true;
  page.hgOwner = "ADMIN";
  const oldRequest = page.loadRemoteData();
  const newRequest = page.loadRemoteData();
  resolveChannels[1]({ channels: [{ code: "in_app", providers: [] }] });
  await newRequest;
  resolveChannels[0]({ channels: [{ code: "sms", providers: [] }] });
  await oldRequest;
  assert.equal(page.state.channels[0].code, "in_app");
});

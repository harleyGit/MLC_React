import assert from "node:assert/strict";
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

/** 在内存中编译真实页面；网络和 UI 组件均用无副作用替身。 */
function hgLoadPage(file, api, messages = [], { currentUser = () => "ADMIN", confirm = () => true } = {}) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const code = transformSync(source, {
    filename: file, jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
    module: { type: "commonjs" },
  }).code;
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports, React,
    window: { addEventListener() {}, removeEventListener() {}, confirm },
    require(path) {
      if (path === "react") return React;
      if (path === "./hg_notify_channel_page") return {
        __esModule: true, default: hgLoadPage("./hg_notify_channel_page.jsx", api, messages, { currentUser, confirm }),
      };
      if (path === "./hg_notify_channel_vm") return {
        __esModule: true, default: api, CHANNEL_DATA_SOURCE: "remote",
        CHANNEL_PRIORITY_OPTIONS: [], RETRY_LADDER: [], TEMPLATE_CATEGORY_LABELS: {},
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
function hgInstance(Type, props) {
  const page = new Type(props);
  page.setState = (update, done) => {
    page.state = { ...page.state, ...(typeof update === "function" ? update(page.state) : update) };
    done?.();
  };
  return page;
}

/** 捕获自动触发的真实查询，测试等待请求完成而不是猜测异步调度顺序。 */
function hgCollectTemplateReads(page, method = "hgLoadTemplates") {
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
  const Type = hgLoadPage("./hg_notify_send_page.jsx", { isRemote: () => true, isSendable: hgSendableTemplate });
  const page = hgInstance(Type, Type.defaultProps);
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
  const sendType = hgLoadPage("./hg_notify_send_page.jsx", api);
  const sendContext = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ, HG_PERMISSIONS.NOTIFICATION_SEND_CREATE]);
  const options = (page) => page.renderSendSection().props.children[1].props.children[0].props.children[1].props.children[0].props.options;
  const sendBefore = hgInstance(sendType, sendType.defaultProps);
  sendBefore.context = sendContext;
  const beforeReads = hgCollectTemplateReads(sendBefore, "handleQueryTemplates");
  sendBefore.componentDidMount();
  await beforeReads[0];
  assert.equal(options(sendBefore).length, 2);
  assert.ok(options(sendBefore).every((item) => item.disabled));
  sendBefore.componentWillUnmount();

  const publishType = hgLoadPage("./hg_notify_template_publish_page.jsx", api);
  const publish = hgInstance(publishType, {});
  publish.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ, HG_PERMISSIONS.NOTIFICATION_TEMPLATE_PUBLISH]);
  const reviewReads = hgCollectTemplateReads(publish);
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
  const afterReads = hgCollectTemplateReads(sendAfter, "handleQueryTemplates");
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
  const reads = hgCollectTemplateReads(page);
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
  const requests = hgCollectTemplateReads(page);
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
  const requests = hgCollectTemplateReads(page);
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

test("投递列表请求失败时渠道仍展示服务端渠道卡片，发送表单不再出现在渠道页", async () => {
  const errors = [];
  const api = {
    isRemote: () => true,
    fetchChannels: async () => ({ channels: [{ code: "in_app", name: "站内信", providers: [], enabled: true,
      tone: "blue", successRate: 0, primaryMetricLabel: "投递量", p95: "--", desc: "已接入" }], providers: [] }),
    fetchDeliveries: async () => { throw new Error("投递记录不可用"); },
    getHealthTone: () => "neutral",
  };
  const Type = hgLoadPage("./hg_notify_channel_page.jsx", api, errors);
  const page = hgInstance(Type, { hgView: "channel" });
  page.hgMounted = true;
  page.hgOwner = "ADMIN";
  await page.loadRemoteData();
  assert.equal(page.state.channels.length, 1);
  assert.equal(page.state.channelError, "");
  assert.equal(page.state.loading, false);
  assert.deepEqual(errors, ["投递记录不可用"]);
  const cards = page.renderChannelSection().props.children;
  assert.equal(cards.props.children.length, 1);
  assert.equal(cards.props.children[0].key, "in_app");
  assert.ok(!page.render().props.children.some((child) => child?.props?.title === "发送通知任务"));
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
  const Type = hgLoadPage("./hg_notify_send_page.jsx", api);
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
  const Type = hgLoadPage("./hg_notify_send_page.jsx", {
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
  const Type = hgLoadPage("./hg_notify_send_page.jsx", { isRemote: () => true, isSendable: hgSendableTemplate });
  const page = hgInstance(Type, Type.defaultProps);
  page.hgCan = () => false;
  const hint = page.renderSendSection().props.children[1].props.children[0].props.children[2];
  assert.match(hint.props.children, /缺少 notification:template:read 权限/);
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
  const Type = hgLoadPage("./hg_notify_send_page.jsx", api);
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
  const Type = hgLoadPage("./hg_notify_send_page.jsx", {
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
  const Type = hgLoadPage("./hg_notify_send_page.jsx", {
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

test("记录独立页使用 HGCollectionView，任务列表按本人游标读取", async () => {
  const api = { isRemote: () => true, taskPage: async () => ({
    list: [{ taskId: "10", templateId: "1", templateVersion: 2,
      status: "pending", processed: 0, total: 2 }], nextCursor: "",
  }) };
  const Type = hgLoadPage("./hg_notify_send_records_page.jsx", api);
  const page = hgInstance(Type, Type.defaultProps);
  page.hgRequire = () => true;
  page.componentDidMount();
  await Promise.resolve();
  assert.equal(page.state.tasks[0].taskId, "10");
  assert.equal(page.state.tasksLoaded, true);
  const list = page.renderTaskList();
  const collection = list.props.children[0];
  assert.equal(collection.props.ariaLabel, "本人发送记录");
  assert.equal(collection.props.items.length, 1);
  assert.ok(!page.render().props.children.some((child) => child?.props?.title === "发送通知任务"));
  page.componentWillUnmount();
});

test("发送页只显示任务和审批区域，挂载时不请求渠道与投递列表", () => {
  const calls = [];
  const api = {
    isRemote: () => true,
    isSendable: () => false,
    fetchChannels: () => { calls.push("channels"); },
    fetchDeliveries: () => { calls.push("deliveries"); },
  };
  const Type = hgLoadPage("./hg_notify_send_page.jsx", api);
  const page = hgInstance(Type, Type.defaultProps);
  page.context = hgReadyIAM([HG_PERMISSIONS.NOTIFICATION_SEND_APPROVE]);
  page.componentDidMount();
  assert.deepEqual(calls, []);
  const children = page.render().props.children;
  assert.ok(children.some((child) => child?.props?.title === "发送通知任务"));
  assert.ok(children.some((child) => child?.props?.title === "双人审批"));
  assert.ok(!children.some((child) => child?.props?.title === "渠道总览"));
  page.componentWillUnmount();
});

test("连续刷新时旧渠道响应不能覆盖新渠道列表", async () => {
  const resolveChannels = [];
  const api = {
    isRemote: () => true,
    fetchChannels: () => new Promise((resolve) => resolveChannels.push(resolve)),
    fetchDeliveries: async () => ({ list: [] }),
  };
  const Type = hgLoadPage("./hg_notify_channel_page.jsx", api);
  const page = hgInstance(Type, { hgView: "channel" });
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

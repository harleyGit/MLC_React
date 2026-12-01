import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { transformSync } from "@swc/core";
import test from "node:test";
import { hgTableColumns, hgTableProps } from "../../../../../components/hg_table/hg_table_contract.js";

const hgRequire = createRequire(import.meta.url);
const hgAPI = {
  MEDIA_SCENES: "/scenes", MEDIA_ADMIN_SCENE_LIST: "/list", MEDIA_ADMIN_SCENE_DETAIL: "/detail",
  MEDIA_ADMIN_SCENE_CREATE: "/create", MEDIA_ADMIN_SCENE_UPDATE: "/update", MEDIA_ADMIN_SCENE_DELETE: "/delete",
};

/** 加载实际 JSX 模块，只替换 UI 叶子组件与请求传输；不访问真实后端。 */
function hgLoad(file, dependencies) {
  const { code } = transformSync(readFileSync(new URL(file, import.meta.url), "utf8"), {
    jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
    module: { type: "commonjs" },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", code)((name) => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (name === "react") return hgRequire("react");
    if (name.endsWith(".css")) return {};
    if (name.startsWith("../../../../../components/")) return () => null;
    throw new Error(`未知依赖：${name}`);
  }, module, module.exports);
  return module.exports;
}

function hgVM(net) {
  return hgLoad("./hg_media_scenes_vm.jsx", {
    "../../../../net_handle/hg_net_manager_vm": net,
    "../../../../api/hg_api_constants": { HGMANAGER_API: hgAPI },
  });
}

const hgItem = {
  value: "custom_demo", module: "marketing", label: "测试场景", mimes: ["image/png"], max: 2097152,
  enabled: true, config_version: 3, bucket: "mlc-temp", object_prefix: "upload/custom_demo",
};

test("23 个场景按服务端游标分为 20 条和 3 条，返回和筛选不会错用游标", async () => {
  const items = Array.from({ length: 23 }, (_, index) => ({
    ...hgItem, value: `custom_${String(index + 1).padStart(2, "0")}`,
  }));
  const calls = [];
  const vm = hgVM({ get: async (path, params) => {
    assert.equal(path, "/list");
    calls.push(params);
    const matching = items.filter((item) => item.value > params.cursor &&
      item.value.startsWith(params.prefix) && (!params.module || item.module === params.module));
    const rows = matching.slice(0, params.limit);
    return { items: rows, next_cursor: matching.length > params.limit ? rows.at(-1).value : "" };
  } });
  const { default: List } = hgLoad("./hg_media_scenes_page.jsx", {
    "./hg_media_scenes_vm": vm,
    "../../../../../components/hg_table/hg_table_contract": { hgTableColumns, hgTableProps },
    "../../../../../modules/iam/hg_iam_provider": { HGIAMContext: hgRequire("react").createContext(null) },
    "../../../../../modules/iam/hg_menu_access": { hgCanOpenOperation: () => true },
  });
  const page = new List({});
  page.setState = (next) => { page.state = { ...page.state, ...(typeof next === "function" ? next(page.state) : next) }; };
  const table = () => page.renderTable().props;
  await page.load(page.state.filters, "", 0);
  assert.equal(table().dataSource.length, 20);
  assert.deepEqual(table().pagination, { mode: "cursor", current: 1, pageSize: 20, hasPreviousPage: false, hasNextPage: true });
  await table().onChange({ current: 2 });
  assert.deepEqual(table().dataSource, items.slice(20));
  assert.deepEqual(table().pagination, { mode: "cursor", current: 2, pageSize: 20, hasPreviousPage: true, hasNextPage: false });
  await table().onChange({ current: 3 });
  assert.equal(calls.length, 2);
  await table().onChange({ current: 1 });
  assert.deepEqual(table().dataSource, items.slice(0, 20));
  await table().onChange({ current: 2 });
  page.setState({ module: "marketing", prefix: " CUSTOM_2 " });
  await page.search({ preventDefault() {} });
  assert.deepEqual(table().dataSource, items.slice(19));
  assert.equal(table().pagination.current, 1);
  assert.deepEqual(calls.map(({ cursor }) => cursor), ["", "custom_20", "", "custom_20", ""]);
  assert.deepEqual(calls.at(-1), { module: "marketing", prefix: "custom_2", cursor: "", limit: 20 });
});

test("启用选项使用有界查询，禁用项不能进入上传下拉", async () => {
  const { default: VM } = hgVM({ get: async (path, params) => {
    assert.equal(path, "/scenes");
    assert.deepEqual(params, { cursor: "", limit: 50 });
    return { items: [{ ...hgItem, enabled: false }], next_cursor: "" };
  } });
  await assert.rejects(VM.getOptions(""), /不符合协议/);
});

test("编辑页请求详情回填，保存只提交变更字段和版本；新建复用同一页", async () => {
  const submitted = [];
  const vm = hgVM({
    get: async (path, params) => {
      assert.equal(path, "/detail");
      assert.deepEqual(params, { purpose: hgItem.value });
      return hgItem;
    },
    post: async (path, body) => { submitted.push({ path, body }); return true; },
  });
  const { default: Editor } = hgLoad("./hg_media_scene_editor_page.jsx", {
    "./hg_media_scenes_vm": vm,
    "../../../../../components/hg_message/hg_message_page": { hgMessage: { success() {} } },
  });
  const edit = new Editor({ location: { search: "?purpose=custom_demo" } });
  edit.hgMounted = true;
  edit.setState = (next) => { edit.state = { ...edit.state, ...(typeof next === "function" ? next(edit.state) : next) }; };
  await edit.load("custom_demo");
  assert.equal(edit.state.form.label, hgItem.label);
  assert.equal(edit.state.form.mimeText, "image/png");
  assert.equal(edit.state.form.maxMiB, "2");
  assert.equal(edit.state.version, 3);
  assert.deepEqual(edit.state.storagePlan, { bucket: hgItem.bucket, prefix: hgItem.object_prefix });
  edit.change("label", "更新后");
  await edit.save({ preventDefault() {} });
  edit.props = { location: { search: "" } };
  await edit.load("");
  assert.equal(edit.state.form.label, "");
  edit.setState({ form: { purpose: "custom_new", label: "新分类", module: "video", mimeText: "video/mp4", maxMiB: "20", enabled: false } });
  await edit.save({ preventDefault() {} });
  assert.deepEqual(submitted, [
    { path: "/update", body: { purpose: hgItem.value, label: "更新后", mimes: ["image/png"], max: hgItem.max, enabled: true, config_version: 3 } },
    { path: "/create", body: { purpose: "custom_new", module: "video", label: "新分类", mimes: ["video/mp4"], max: 20971520, enabled: false } },
  ]);
});

test("新建页只填场景编码后缀，提交时仍会请求创建接口", async () => {
  const submitted = [];
  const vm = hgVM({ post: async (path, body) => { submitted.push({ path, body }); return true; } });
  const { default: Editor } = hgLoad("./hg_media_scene_editor_page.jsx", {
    "./hg_media_scenes_vm": vm,
    "../../../../../components/hg_message/hg_message_page": { hgMessage: { success() {} } },
  });
  let returned = false;
  const page = new Editor({ location: { search: "" }, onBack: () => { returned = true; } });
  page.hgMounted = true;
  page.setState = (next) => { page.state = { ...page.state, ...(typeof next === "function" ? next(page.state) : next) }; };
  await page.load("");
  assert.equal(submitted.length, 0);
  page.setState({ form: { purpose: "campaign_image", label: "活动图", module: "marketing", mimeText: "image/png", maxMiB: "2", enabled: true } });
  await page.renderForm(false).props.onSubmit({ preventDefault() {} });
  assert.deepEqual(submitted, [
    { path: "/create", body: { purpose: "custom_campaign_image", label: "活动图", module: "marketing", mimes: ["image/png"], max: 2097152, enabled: true } },
  ]);
  assert.equal(returned, true);
});

test("新建表单不合规时就地提示且不发请求，粘贴完整编码不会重复追加前缀", async () => {
  const submitted = [];
  const vm = hgVM({ post: async (path, body) => { submitted.push({ path, body }); return true; } });
  const { default: Editor } = hgLoad("./hg_media_scene_editor_page.jsx", {
    "./hg_media_scenes_vm": vm,
    "../../../../../components/hg_message/hg_message_page": { hgMessage: { success() {} } },
  });
  const page = new Editor({});
  page.hgMounted = true;
  page.setState = (next) => { page.state = { ...page.state, ...(typeof next === "function" ? next(page.state) : next) }; };
  const submit = () => page.renderForm(false).props.onSubmit({ preventDefault() {} });
  page.setState({ form: { purpose: "campaign_image", label: "活动图", module: "", mimeText: "image/png", maxMiB: "2", enabled: true } });
  await submit();
  assert.equal(submitted.length, 0);
  const form = page.renderForm(false);
  assert.equal(form.props.noValidate, true);
  assert.equal(form.props.children.find((child) => child?.props?.role === "alert").props.children, "请选择所属模块");

  const codeInput = page.renderPurposeField(false, page.state.form.purpose).props.children[1].props.children[1];
  codeInput.props.onChange({ target: { value: "custom_campaign_image" } });
  assert.equal(page.state.form.purpose, "campaign_image");
  page.change("module", "marketing");
  await submit();
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].body.purpose, "custom_campaign_image");
});

test("删除只提交场景编码与版本，不传对象路径", async () => {
  const { default: VM } = hgVM({ post: async (path, body) => {
    assert.equal(path, "/delete");
    assert.deepEqual(body, { purpose: "custom_demo", config_version: 3 });
    return true;
  } });
  await VM.remove(hgItem);
});

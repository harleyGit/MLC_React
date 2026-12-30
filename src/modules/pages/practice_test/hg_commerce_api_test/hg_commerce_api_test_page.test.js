import { transformSync } from "@swc/core";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import React from "react";
import { hgTableColumns } from "../../../../components/hg_table/hg_table_contract.js";

/** 迁移后的页面与参数 VM 共用隔离环境，商城请求只使用测试替身。 */
function hgPage(hgVM, hgMode = "debug") {
  let hgNextID = 0; // 报价和建单分别使用独立请求标识。
  const hgDependencies = {
    react: React,
    "../../../../components/hg_table/hg_table_contract.js": { hgTableColumns },
    "../../mall/hg_commerce_vm.js": { default: hgVM, __esModule: true },
    "../../mall/hg_mall_security.js": { hgSecureRequestId: () => `req-${++hgNextID}` },
    "../../../api/hg_api_constants.jsx": { HGMANAGER_API: {} },
  };
  for (const hgFile of ["hg_commerce_api_test_vm.js", "hg_commerce_api_test_page.jsx"]) {
    const hgModule = { exports: {} }; // 每个模块的独立导出。
    const hgSource = readFileSync(new URL(`./${hgFile}`, import.meta.url), "utf8");
    const hgCode = transformSync(hgSource.replaceAll("import.meta.env.MODE", JSON.stringify(hgMode)), {
      filename: hgFile,
      jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
      module: { type: "commonjs" },
    }).code;
    runInNewContext(hgCode, {
      module: hgModule, exports: hgModule.exports, URLSearchParams,
      require: (name) => hgDependencies[name] || { default: {}, __esModule: true },
    });
    hgDependencies[`./${hgFile}`] = hgModule.exports;
  }
  const hgPageClass = hgDependencies["./hg_commerce_api_test_page.jsx"].default;
  const hgInstance = new hgPageClass({ location: { search: "?productId=CPRD_1&skuId=CSKU_1&quantity=2" } });
  hgInstance.setState = (update) => {
    const hgPatch = typeof update === "function" ? update(hgInstance.state) : update;
    hgInstance.state = { ...hgInstance.state, ...hgPatch };
  };
  hgInstance.componentDidMount();
  const hgApis = hgDependencies["./hg_commerce_api_test_vm.js"].HG_COMMERCE_APIS;
  const hgOpen = (key) => hgInstance.hgOpen(hgApis.find((api) => api.key === key));
  return { hgInstance, hgOpen };
}

test("服务端报价与库存预占使用不同幂等键；结果未知时冻结输入并原样重试", async () => {
  const hgCalls = []; // 记录报价及两次建单请求。
  const { hgInstance, hgOpen } = hgPage({
    quote: async (body) => {
      hgCalls.push(body);
      return { productId: "CPRD_1", skuId: "CSKU_1", quantity: 2, totalCent: 499 };
    },
    order: async (body) => {
      hgCalls.push(body);
      if (hgCalls.length === 2) throw new Error("结果未知");
      return { orderId: "CORD_1" };
    },
  });
  hgOpen("COMMERCE_QUOTE");
  hgInstance.hgChange("addressId", "ADDR_1");
  assert.equal(hgCalls.length, 0);
  await hgInstance.hgSubmit();
  assert.equal(hgCalls[0].expectedCent, 1);
  assert.equal(JSON.parse(hgInstance.state.result).totalCent, 499);
  hgOpen("COMMERCE_ORDER_CREATE");
  await hgInstance.hgSubmit();
  assert.match(hgInstance.state.error, /结果未知/);
  assert.equal(hgInstance.render().props.children[1].props.retry, true);
  hgInstance.hgChange("quantity", "3");
  assert.equal(hgInstance.state.draft.quantity, "2", "结果未知时必须冻结原请求正文");
  hgOpen("COMMERCE_ORDER_CREATE");
  assert.equal(hgInstance.state.draft.quantity, "2");
  await hgInstance.hgSubmit();
  assert.deepEqual(hgCalls[1], hgCalls[2]);
  assert.notEqual(hgCalls[0].requestId, hgCalls[1].requestId);
  assert.equal(hgCalls[1].expectedCent, 499);
  assert.equal(hgInstance.pendingCreate, null);
  hgOpen("COMMERCE_ORDER_PAY");
  assert.equal(hgInstance.state.draft.orderId, "CORD_1");
});

test("收款仅提交订单号，显示服务端事件结果；非 debug 模式不展示交易", async () => {
  const hgCalls = []; // 审核员请求仅保留订单号。
  const { hgInstance, hgOpen } = hgPage({
    settle: async (id) => {
      hgCalls.push(id);
      return { result: "REFUNDED_LATE" };
    },
  });
  hgOpen("COMMERCE_SIM_SETTLE");
  hgInstance.hgChange("orderId", "CORD_2");
  await hgInstance.hgSubmit();
  assert.deepEqual(hgCalls, ["CORD_2"]);
  assert.match(hgInstance.state.result, /REFUNDED_LATE/);
  assert.doesNotMatch(hgInstance.state.result, /密钥/);
  const hgProdPage = hgPage({}, "release").hgInstance;
  assert.match(hgProdPage.render().props.children, /仅在 debug 构建中可用/);
});

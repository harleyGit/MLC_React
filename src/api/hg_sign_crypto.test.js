import assert from "node:assert/strict";
import { createHash, createHmac, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { normalizeSignPath } from "./hg_sign_path.js";

// 执行原文件中的类，不复制算法、不加载浏览器依赖或真实环境配置。
const hgSource = readFileSync(
  new URL("./HttpManagerV1.js", import.meta.url),
  "utf8"
);
const hgClass = hgSource.slice(
  hgSource.indexOf("class NetAPI {"),
  hgSource.indexOf("const NetManager = new NetAPI();")
);

/** 每条用例独立 Web Crypto 有/无；意外访问存储或网络必须失败。 */
function hgCreateSigner(hgSubtle) {
  const hgForbidden = () => {
    throw new Error("测试禁止访问凭据或网络");
  };
  const hgSigner = runInNewContext(`${hgClass}\nnew NetAPI()`, {
    window: {
      crypto: hgSubtle ? { subtle: hgSubtle } : {},
      location: { origin: "http://192.168.1.8:5174" },
    },
    TextEncoder,
    Uint8Array,
    Uint32Array,
    ArrayBuffer,
    DataView,
    Blob,
    FormData,
    URL,
    normalizeHGSignPath: normalizeSignPath,
    localStorage: { getItem: hgForbidden, setItem: hgForbidden },
    fetch: hgForbidden,
  });
  hgSigner.getSignSecret = () => "fixture-only-not-a-real-secret";
  return hgSigner;
}

test("existing SHA-256 fallback and Web Crypto match Node at padding boundaries and UTF-8", async () => {
  for (const hgSigner of [
    hgCreateSigner(null),
    hgCreateSigner(webcrypto.subtle),
  ]) {
    for (const hgMessage of [
      "",
      "abc",
      "中文M币😀",
      ...[55, 56, 63, 64, 65, 119, 120, 128, 1024].map((hgLength) =>
        "a".repeat(hgLength)
      ),
    ]) {
      assert.equal(
        await hgSigner.sha256Hex(hgMessage),
        createHash("sha256").update(hgMessage).digest("hex")
      );
    }
  }
});

test("existing HMAC fallback and Web Crypto match Node for short, block and long keys", async () => {
  for (const hgSigner of [
    hgCreateSigner(null),
    hgCreateSigner(webcrypto.subtle),
  ]) {
    for (const hgKey of [
      "fixture",
      "中文密钥",
      "k".repeat(63),
      "k".repeat(64),
      "k".repeat(65),
      "k".repeat(131),
    ]) {
      for (const hgMessage of ["", "中文请求", "a".repeat(120)]) {
        assert.equal(
          await hgSigner.hmacSHA256Hex(hgKey, hgMessage),
          createHmac("sha256", hgKey).update(hgMessage).digest("hex")
        );
      }
    }
  }
});

test("existing byte HMAC fallback matches RFC 4231 cases 1 and 6", () => {
  const hgSigner = hgCreateSigner(null);
  assert.equal(
    hgSigner.hmacSHA256HexFallback(
      new Uint8Array(20).fill(0x0b),
      new TextEncoder().encode("Hi There")
    ),
    "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
  );
  assert.equal(
    hgSigner.hmacSHA256HexFallback(
      new Uint8Array(131).fill(0xaa),
      new TextEncoder().encode(
        "Test Using Larger Than Block-Size Key - Hash Key First"
      )
    ),
    "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
  );
});

test("wallet GET and POST build identical valid signatures with and without subtle", async () => {
  for (const [hgMethod, hgPath, hgBody] of [
    ["GET", "/recharge/orders/detail", undefined],
    [
      "POST",
      "/recharge/orders",
      { skuId: "fixture-sku", requestId: "fixture-request" },
    ],
  ]) {
    const hgHeaders = {
      "X-Timestamp": "1700000000",
      "X-Request-ID": "fixture-id",
    };
    const hgHash = createHash("sha256")
      .update(hgBody ? JSON.stringify(hgBody) : "")
      .digest("hex");
    const hgPayload = [
      hgMethod,
      hgPath,
      "1700000000",
      "fixture-id",
      "",
      "",
      "",
      "",
      "",
      hgHash,
      "",
    ].join("\n");
    const hgExpected = `sha256=${createHmac(
      "sha256",
      "fixture-only-not-a-real-secret"
    )
      .update(hgPayload)
      .digest("hex")}`;
    for (const hgSigner of [
      hgCreateSigner(null),
      hgCreateSigner(webcrypto.subtle),
    ]) {
      assert.equal(
        await hgSigner.buildSignature({
          url: `/api/v1/wallet${hgPath}?orderId=fixture`,
          method: hgMethod,
          headers: hgHeaders,
          body: hgBody,
        }),
        hgExpected
      );
    }
  }
});

// 使用真实请求层校验充值记录签名，同时覆盖 Web Crypto 与降级算法。
test("充值记录签名对齐 Go 模块路径、空 GET body 和 Authorization", async () => {
  const hgHeaders = {
    "X-Timestamp": "1700000000",
    "X-Request-ID": "fixture-request",
    "X-Device-ID": "fixture-device",
    "X-Client-Type": "web",
    "X-Client-Version": "1",
    "X-API-Version": "v1",
    "X-Language": "zh-CN",
    Authorization: "Bearer fixture-invalid-jwt",
  };
  const hgPayload = [
    "GET",
    "/records",
    "1700000000",
    "fixture-request",
    "fixture-device",
    "web",
    "1",
    "v1",
    "zh-CN",
    createHash("sha256").update("").digest("hex"),
    hgHeaders.Authorization,
  ].join("\n");
  const hgExpected = `sha256=${createHmac(
    "sha256",
    "fixture-only-not-a-real-secret"
  )
    .update(hgPayload)
    .digest("hex")}`;
  for (const hgSigner of [
    hgCreateSigner(null),
    hgCreateSigner(webcrypto.subtle),
  ]) {
    for (const hgURL of [
      "/api/v1/recharge/records?pageSize=50",
      "http://localhost:5174/api/v1/recharge/records?cursor=fixture&pageSize=50",
    ]) {
      assert.equal(
        await hgSigner.buildSignature({
          url: hgURL,
          method: "GET",
          headers: hgHeaders,
        }),
        hgExpected
      );
    }
  }
});

// 页面读取角色和权限均经 IAM 路由组；签名必须使用 Go StripPrefix 后的路径。
test("IAM 角色列表和权限目录签名对齐后端路径", async () => {
  const hgHeaders = {
    "X-Timestamp": "1700000000",
    "X-Request-ID": "fixture-request",
    "X-Device-ID": "fixture-device",
    "X-Client-Type": "web",
    "X-Client-Version": "1",
    "X-API-Version": "v1",
    "X-Language": "zh-CN",
    Authorization: "Bearer fixture-invalid-jwt",
  };
  for (const [hgURL, hgPath] of [
    [
      "http://localhost:5174/api/v1/iam/roles/list?cursor=0&pageSize=100",
      "/roles/list",
    ],
    ["/api/v1/iam/permissions/list?roleId=1", "/permissions/list"],
  ]) {
    const hgPayload = [
      "GET",
      hgPath,
      "1700000000",
      "fixture-request",
      "fixture-device",
      "web",
      "1",
      "v1",
      "zh-CN",
      createHash("sha256").update("").digest("hex"),
      hgHeaders.Authorization,
    ].join("\n");
    const hgExpected = `sha256=${createHmac(
      "sha256",
      "fixture-only-not-a-real-secret"
    )
      .update(hgPayload)
      .digest("hex")}`;
    for (const hgSigner of [
      hgCreateSigner(null),
      hgCreateSigner(webcrypto.subtle),
    ]) {
      assert.equal(
        await hgSigner.buildSignature({
          url: hgURL,
          method: "GET",
          headers: hgHeaders,
        }),
        hgExpected
      );
    }
  }
});

// 媒体模块验证 StripPrefix 后的路径；只使用虚构 JWT/签名密钥，不访问浏览器存储或真实网络。
test("媒体管理列表签名与 Go 模块内路径一致，类别查询参数不改变签名", async () => {
  const hgHeaders = {
    "X-Timestamp": "1700000000",
    "X-Request-ID": "fixture-request",
    "X-Device-ID": "fixture-device",
    "X-Client-Type": "web",
    "X-Client-Version": "1",
    "X-API-Version": "v1",
    "X-Language": "zh-CN",
    Authorization: "Bearer fixture-invalid-jwt",
  };
  const hgPayload = [
    "GET",
    "/admin/assets/list",
    "1700000000",
    "fixture-request",
    "fixture-device",
    "web",
    "1",
    "v1",
    "zh-CN",
    createHash("sha256").update("").digest("hex"),
    hgHeaders.Authorization,
  ].join("\n");
  const hgExpected = `sha256=${createHmac(
    "sha256",
    "fixture-only-not-a-real-secret"
  )
    .update(hgPayload)
    .digest("hex")}`;
  for (const hgSigner of [
    hgCreateSigner(null),
    hgCreateSigner(webcrypto.subtle),
  ]) {
    for (const hgKind of ["", "image", "video"]) {
      const hgURL = `http://localhost:5174/api/v1/media/admin/assets/list?kind=${hgKind}&cursor=&limit=20`;
      assert.equal(
        await hgSigner.buildSignature({
          url: hgURL,
          method: "GET",
          headers: hgHeaders,
        }),
        hgExpected
      );
    }
  }
});

// 商城真实请求层须与 Go StripPrefix 后的路径一致；校验 GET、POST body、登录态和两种加密实现。
test("商城 GET/POST 签名对齐模块内路径和请求体", async () => {
  const hgHeaders = {
    "X-Timestamp": "1700000000",
    "X-Request-ID": "fixture-request",
    "X-Device-ID": "fixture-device",
    "X-Client-Type": "web",
    "X-Client-Version": "1",
    "X-API-Version": "v1",
    "X-Language": "zh-CN",
    Authorization: "Bearer fixture-invalid-jwt",
  };
  for (const [hgMethod, hgURL, hgPath, hgBody] of [
    [
      "GET",
      "http://localhost:5174/api/v1/mall/products?category=&cursor=",
      "/products",
      undefined,
    ],
    [
      "GET",
      "/api/v1/mall/merchant/orders?cursor=",
      "/merchant/orders",
      undefined,
    ],
    [
      "POST",
      "/api/v1/mall/merchant/apply",
      "/merchant/apply",
      { shopName: "示例店铺" },
    ],
  ]) {
    const hgPayload = [
      hgMethod,
      hgPath,
      "1700000000",
      "fixture-request",
      "fixture-device",
      "web",
      "1",
      "v1",
      "zh-CN",
      createHash("sha256")
        .update(hgBody ? JSON.stringify(hgBody) : "")
        .digest("hex"),
      hgHeaders.Authorization,
    ].join("\n");
    const hgExpected = `sha256=${createHmac(
      "sha256",
      "fixture-only-not-a-real-secret"
    )
      .update(hgPayload)
      .digest("hex")}`;
    for (const hgSigner of [
      hgCreateSigner(null),
      hgCreateSigner(webcrypto.subtle),
    ]) {
      assert.equal(
        await hgSigner.buildSignature({
          url: hgURL,
          method: hgMethod,
          headers: hgHeaders,
          body: hgBody,
        }),
        hgExpected
      );
    }
  }
});

// 新模板路由在根入口剥离 /api/v1/admin/notification，签名必须匹配 Go 收到的模块内路径。
test("系统通知模板列表、详情及写入按模块内路径验签", async () => {
  const hgHeaders = {
    "X-Timestamp": "1700000000",
    "X-Request-ID": "fixture-request",
    "X-Device-ID": "fixture-device",
    "X-Client-Type": "web",
    "X-Client-Version": "1",
    "X-API-Version": "v1",
    "X-Language": "zh-CN",
    Authorization: "Bearer fixture-invalid-jwt",
  };
  for (const [hgMethod, hgURL, hgPath, hgBody] of [
    [
      "GET",
      "http://localhost:5174/api/v1/admin/notification/templates",
      "/templates",
      undefined,
    ],
    [
      "GET",
      "/api/v1/admin/notification/templates/detail?id=10",
      "/templates/detail",
      undefined,
    ],
    [
      "POST",
      "/api/v1/admin/notification/templates",
      "/templates",
      { template_code: "fixture-only" },
    ],
    [
      "PUT",
      "/api/v1/admin/notification/templates/update?id=10",
      "/templates/update",
      { version: 1 },
    ],
    [
      "POST",
      "/api/v1/admin/notification/templates/delete?id=10",
      "/templates/delete",
      { version: 1 },
    ],
    [
      "POST",
      "/api/v1/admin/notification/templates/publish-send?id=10",
      "/templates/publish-send",
      { version: 1 },
    ],
    [
      "POST",
      "/api/v1/admin/notification/templates/publish-general?id=10",
      "/templates/publish-general",
      { version: 1 },
    ],
  ]) {
    const hgPayload = [
      hgMethod,
      hgPath,
      "1700000000",
      "fixture-request",
      "fixture-device",
      "web",
      "1",
      "v1",
      "zh-CN",
      createHash("sha256")
        .update(hgBody ? JSON.stringify(hgBody) : "")
        .digest("hex"),
      hgHeaders.Authorization,
    ].join("\n");
    const hgExpected = `sha256=${createHmac(
      "sha256",
      "fixture-only-not-a-real-secret"
    )
      .update(hgPayload)
      .digest("hex")}`;
    for (const hgSigner of [
      hgCreateSigner(null),
      hgCreateSigner(webcrypto.subtle),
    ]) {
      assert.equal(
        await hgSigner.buildSignature({
          url: hgURL,
          method: hgMethod,
          headers: hgHeaders,
          body: hgBody,
        }),
        hgExpected
      );
    }
  }
});

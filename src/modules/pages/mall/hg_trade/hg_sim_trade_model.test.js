import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hgSimLatest,
  hgSimMoney,
  hgSimReadPending,
  hgSimSavePending,
  hgSimSeconds,
  hgSimSufficient,
} from "./hg_sim_trade_model.js";

test("分显示和余额比较保留整分精度", () => {
  assert.equal(hgSimMoney("599900"), "¥5,999.00");
  assert.equal(hgSimMoney("-150"), "−¥1.50");
  assert.equal(hgSimMoney("9223372036854775807"), "¥92,233,720,368,547,758.07");
  assert.equal(hgSimMoney(599900), "—");
  assert.equal(
    hgSimSufficient({ balanceMinor: "9007199254740992" }, "9007199254740993"),
    false
  );
  assert.equal(hgSimSufficient({ balanceMinor: "599900" }, "599900"), true);
});

test("旧权威版本及过期倒计时不产生业务状态", () => {
  const paid = { status: "PAID", version: "9007199254740993" };
  assert.equal(
    hgSimLatest(paid, { status: "READY", version: "9007199254740992" }),
    paid
  );
  assert.equal(
    hgSimSeconds("2026-12-22T04:00:05Z", "2026-12-22T04:00:00Z", 3600),
    2
  );
  assert.equal(
    hgSimSeconds("2026-12-22T04:00:05Z", "2026-12-22T04:00:00Z", 6000),
    0
  );
});

test("会话储存只保留非秘密恢复标识并按账号隔离", (context) => {
  const data = new Map();
  const before = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key) => data.get(key) || null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    },
  });
  context.after(() => {
    if (before) Object.defineProperty(globalThis, "sessionStorage", before);
    else delete globalThis.sessionStorage;
  });
  hgSimSavePending("payment.a.PAY", "ATTEMPT", 15000);
  assert.deepEqual(hgSimReadPending("payment.a.PAY"), {
    id: "ATTEMPT",
    until: 15000,
  });
  assert.equal(hgSimReadPending("payment.b.PAY"), null);
  hgSimSavePending("payment.a.PAY", "");
  assert.equal(hgSimReadPending("payment.a.PAY"), null);
});

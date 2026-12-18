import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HG_BREAKPOINTS, hgLayoutForBreakpoint } from "../../src/modules/hg_responsive/hg_breakpoints.js";
import { hgKeyboardGeometry } from "../../src/modules/hg_responsive/hg_viewport_store.js";
import { hgWithAbortSignals } from "../../src/utils/hg_abort_signals.js";

test("窄屏、平板与桌面断点和 CSS 布局令牌一致", () => {
  const css = readFileSync(new URL("../../src/modules/hg_responsive/hg_responsive.css", import.meta.url), "utf8");
  assert.deepEqual(Object.values(HG_BREAKPOINTS), [320, 480, 768, 1024, 1280, 1536]);
  for (const [key, mode] of [["MD", "tablet"], ["LG", "desktop"]]) {
    assert.match(css, new RegExp(`@media \\(min-width: ${HG_BREAKPOINTS[key]}px\\)`));
    assert.equal(hgLayoutForBreakpoint(key), mode);
  }
  assert.equal(hgLayoutForBreakpoint("SM"), "mobile");
});

test("聚焦编辑区后按可视高度、偏移和缩放判断键盘，保留用户缩放", () => {
  const focused = { layoutHeight: 844, height: 514, offsetTop: 20, scale: 1, editable: true };
  assert.deepEqual(hgKeyboardGeometry(focused), { keyboardOpen: true, keyboardInset: 310 });
  assert.deepEqual(hgKeyboardGeometry({ ...focused, scale: 2 }), { keyboardOpen: false, keyboardInset: 0 });
  assert.deepEqual(hgKeyboardGeometry({ ...focused, height: 770 }), { keyboardOpen: false, keyboardInset: 0 });
  assert.deepEqual(hgKeyboardGeometry({ ...focused, editable: false }), { keyboardOpen: false, keyboardInset: 0 });
});

test("Safari 16 兼容路径传递取消原因，任务结束后解除绑定", async (context) => {
  const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, "any");
  Object.defineProperty(AbortSignal, "any", { configurable: true, value: undefined });
  context.after(() => {
    if (descriptor) Object.defineProperty(AbortSignal, "any", descriptor);
    else delete AbortSignal.any;
  });
  const first = new AbortController();
  const second = new AbortController();
  await hgWithAbortSignals([first.signal, second.signal], (signal) => {
    assert.equal(signal.aborted, false);
    second.abort("操作已取消");
    assert.equal(signal.reason, "操作已取消");
  });
  const later = new AbortController();
  const saved = await hgWithAbortSignals([first.signal, later.signal], (signal) => signal);
  later.abort();
  assert.equal(saved.aborted, false);
  await hgWithAbortSignals([second.signal], (signal) => assert.equal(signal.aborted, true));
});

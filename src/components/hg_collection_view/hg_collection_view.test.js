import { transformSync } from "@swc/core";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import React from "react";
import { hgMoveDrag, hgStartDrag } from "../hg_drag_scroll/hg_drag_scroll.js";
import {
  hgCollectionOffsets,
  hgCollectionStart,
} from "./hg_collection_layout.js";
import {
  HG_COLLECTION_PAGINATION_DEFAULTS,
  hgCollectionPagination,
  hgNormalizeCollectionAlign,
} from "./hg_collection_view_contract.js";

/** 运行真实 JSX 组件；DOM 和样式只使用本地替身，不启动网络服务。 */
function hgCollection(props) {
  const file = new URL("./hg_collection_view.jsx", import.meta.url);
  const code = transformSync(readFileSync(file, "utf8"), {
    filename: file.pathname,
    jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" },
    module: { type: "commonjs" },
  }).code;
  const module = { exports: {} }; // 当前编译产物仅存在于测试 VM 中。
  runInNewContext(code, {
    module,
    exports: module.exports,
    IntersectionObserver: globalThis.IntersectionObserver,
    window: globalThis.window,
    require: (name) => {
      if (name === "react") return React;
      if (name.endsWith("hg_collection_layout.js"))
        return { hgCollectionOffsets, hgCollectionStart };
      if (name.endsWith("hg_drag_scroll.js"))
        return { hgStartDrag, hgMoveDrag };
      if (name.endsWith("hg_collection_view_contract.js"))
        return {
          HG_COLLECTION_PAGINATION_DEFAULTS,
          hgCollectionPagination,
          hgNormalizeCollectionAlign,
        };
      return { default: {}, __esModule: true };
    },
  });
  const Component = module.exports.default;
  // React 渲染类组件时会合并 defaultProps；直接实例化的测试需显式同一契约。
  const instance = new Component({ ...Component.defaultProps, ...props });
  instance.setState = (update) => {
    instance.state = {
      ...instance.state,
      ...(typeof update === "function" ? update(instance.state) : update),
    };
  };
  return instance;
}

test("固定 slot 池复用，子节点使用业务 key；长内容高度改变后定位仍正确", () => {
  const items = Array.from({ length: 12 }, (_, index) => ({
    id: `order-${index}`,
  }));
  const collection = hgCollection({
    items,
    getKey: (item) => item.id,
    renderCell: (item) => item.id,
    height: 520,
  });
  collection.state.hgViewportHeight = 110;
  const offsets = hgCollectionOffsets(
    items,
    collection.props.getKey,
    collection.hgHeights
  );
  const first = collection.renderSlots(offsets);
  const poolSize = first.length;
  assert.ok(poolSize < items.length);
  assert.equal(first[0].key, "0");
  assert.equal(first[0].props.children.key, "order-0");

  collection.hgHeights.set("order-0", 410); // 子组件撑开的高度大于初始估算值。
  collection.state.hgScrollTop = 1000;
  const moved = collection.renderSlots(
    hgCollectionOffsets(items, collection.props.getKey, collection.hgHeights)
  );
  assert.equal(moved[0].key, "0");
  assert.notEqual(moved[0].props.children.key, first[0].props.children.key);
  assert.ok(moved.length <= items.length);
});

test("触底只发起一次追加；顶部下拉阈值和加载中门闩避免重复刷新", () => {
  let loads = 0; // 本地请求计数，初始尚未加载更多。
  let refreshes = 0; // 本地刷新计数，初始尚未刷新。
  const collection = hgCollection({
    items: [{ id: "order-1" }],
    getKey: (item) => item.id,
    renderCell: () => null,
    hasMore: true,
    loading: false,
    height: 520,
    onLoadMore: () => {
      loads += 1;
    },
    onRefresh: () => {
      refreshes += 1;
    },
  });
  collection.hgViewport.current = {
    scrollTop: 0,
    scrollHeight: 100,
    clientHeight: 520,
  };
  collection.hgCheckLoadMore();
  collection.hgCheckLoadMore();
  assert.equal(loads, 1);
  collection.hgOnTouchStart({ touches: [{ clientY: 100 }] });
  collection.hgOnTouchMove({ touches: [{ clientY: 180 }] });
  collection.hgOnTouchEnd();
  assert.equal(refreshes, 1);
  collection.props = { ...collection.props, loading: true };
  collection.hgOnTouchStart({ touches: [{ clientY: 100 }] });
  collection.hgOnTouchMove({ touches: [{ clientY: 200 }] });
  collection.hgOnTouchEnd();
  assert.equal(refreshes, 1);
  collection.props = { ...collection.props, loading: false };
  collection.hgOnTouchStart({ touches: [{ clientY: 100 }] });
  collection.hgOnTouchMove({ touches: [{ clientY: 200 }] });
  collection.hgOnTouchCancel();
  collection.hgOnTouchEnd();
  assert.equal(refreshes, 1);
});

test("上方 cell 内容增高时保持当前滚动锚点，重置时清除高度缓存", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const collection = hgCollection({
    items,
    getKey: (item) => item.id,
    renderCell: () => null,
    resetKey: 1,
    height: 520,
  });
  collection.hgViewport.current = {
    scrollTop: 320,
    clientWidth: 400,
    clientHeight: 520,
  };
  const slot = {
    dataset: { index: "0", key: "a" },
    getBoundingClientRect: () => ({ height: 200 }),
  };
  collection.hgMeasureSlot(slot);
  assert.equal(collection.hgViewport.current.scrollTop, 364);
  assert.equal(collection.hgHeights.get("a"), 200);
  collection.props = { ...collection.props, resetKey: 2 };
  collection.componentDidUpdate({ ...collection.props, resetKey: 1 });
  assert.equal(collection.hgViewport.current.scrollTop, 0);
  assert.equal(collection.hgHeights.size, 0);
});

test("受控分页展示页码、每页条数及前后页；分页模式不触发原有触底加载", () => {
  const changes = []; // 调用方接收分页事件，初始为空。
  let loads = 0; // 分页模式不应向旧的触底回调发起请求。
  const collection = hgCollection({
    items: [{ id: "a" }],
    getKey: (item) => item.id,
    renderCell: () => null,
    hasMore: true,
    loading: false,
    onLoadMore: () => {
      loads += 1;
    },
    pagination: { current: 1, pageSize: 20, loadedCount: 20, hasMore: true },
    onChange: (page) => changes.push(page),
  });
  collection.hgViewport.current = {
    scrollTop: 0,
    scrollHeight: 100,
    clientHeight: 520,
  };
  collection.hgCheckLoadMore();
  assert.equal(loads, 0);
  const pager = collection.renderPagination();
  const children = pager.props.children;
  const sizeSelect = children[1].props.children[1];
  sizeSelect.props.onChange({ target: { value: "50" } });
  children[3].at(-1).props.onClick(); // 点击服务端尚有更多数据对应的下一页页码。
  children[4].props.onClick();
  assert.deepEqual(
    changes.map((page) => ({ ...page })),
    [
      { current: 1, pageSize: 50 },
      { current: 2, pageSize: 20 },
      { current: 2, pageSize: 20 },
    ]
  );
  assert.equal(children[2].props.disabled, true); // 第一页无上一页。
});

test("默认列表使用填充虚拟视口；显式关闭填充时才由全部卡片自然撑高", () => {
  const items = Array.from({ length: 30 }, (_, index) => ({
    id: String(index),
  }));
  const collection = hgCollection({
    items,
    getKey: (item) => item.id,
    renderCell: (item) => item.id,
  });
  const filled = collection.render();
  const viewport = filled.props.children[0];
  assert.equal(filled.props.style, undefined);
  assert.equal(viewport.props.style, undefined);
  assert.ok(viewport.props.children[0].props.children.length < items.length);
  collection.props = { ...collection.props, fillHeight: false };
  const natural = collection.render().props.children[0];
  assert.equal(natural.props.children[0].length, items.length);
  assert.equal(natural.props.children[0][29].props.children, "29");
  collection.props = { ...collection.props, width: 640, height: 320 };
  const fixed = collection.render();
  assert.deepEqual({ ...fixed.props.style }, { width: 640, height: 320 });
  assert.equal(fixed.props.children[0].props.style, undefined);
  assert.ok(
    fixed.props.children[0].props.children[0].props.children.length <
      items.length
  );
});

test("宽高约束列表整体尺寸，横纵内容仅在溢出时由内部视口滚动", () => {
  const collection = hgCollection({
    items: [{ id: "a" }],
    getKey: (item) => item.id,
    renderCell: (item) => item.id,
    width: "75%",
    height: "20rem",
  });
  const rendered = collection.render();
  assert.deepEqual(
    { ...rendered.props.style },
    { width: "75%", height: "20rem" }
  );
  assert.equal(collection.hgUsesViewport(), true);
  const css = readFileSync(
    new URL("./hg_collection_view.module.css", import.meta.url),
    "utf8"
  );
  assert.match(css, /\.explicitHeightContainer\s*\{[^}]*overflow:\s*hidden;/s);
  assert.match(css, /\.explicitHeightViewport\s*\{[^}]*flex:\s*1 1 auto;/s);
  assert.match(css, /\.viewport\s*\{[^}]*overflow:\s*auto;/s);
});

test("自然高度列表只在页面底部标记进入可视区后请求下一页", () => {
  const previousObserver = globalThis.IntersectionObserver;
  const previousWindow = globalThis.window;
  let callback;
  let disconnects = 0;
  globalThis.IntersectionObserver = class {
    constructor(onChange) {
      callback = onChange;
    }
    observe() {}
    disconnect() {
      disconnects += 1;
    }
  };
  globalThis.window = { innerHeight: 600 };
  try {
    let loads = 0;
    const collection = hgCollection({
      items: [{ id: "a" }],
      getKey: (item) => item.id,
      renderCell: () => null,
      hasMore: true,
      loading: false,
      fillHeight: false,
      onLoadMore: () => {
        loads += 1;
      },
    });
    collection.hgViewport.current = {
      scrollHeight: 156,
      clientHeight: 156,
      scrollTop: 0,
    };
    let sentinelTop = 500; // 追加新记录后标记会移出页面视口。
    collection.hgLoadSentinel = {
      getBoundingClientRect: () => ({ top: sentinelTop }),
    };
    collection.componentDidMount();
    assert.equal(loads, 0);
    callback([{ isIntersecting: true }]);
    collection.hgCheckLoadMore();
    assert.equal(loads, 1);
    collection.props = {
      ...collection.props,
      items: [{ id: "a" }, { id: "b" }],
    };
    collection.componentDidUpdate({
      ...collection.props,
      items: [{ id: "a" }],
    });
    assert.equal(loads, 2);
    sentinelTop = 900;
    collection.props = {
      ...collection.props,
      items: [{ id: "a" }, { id: "b" }, { id: "c" }],
    };
    collection.componentDidUpdate({
      ...collection.props,
      items: [{ id: "a" }, { id: "b" }],
    });
    assert.equal(loads, 2);
    collection.componentWillUnmount();
    assert.equal(disconnects, 1);
  } finally {
    globalThis.IntersectionObserver = previousObserver;
    globalThis.window = previousWindow;
  }
});

test("切换展示页只回到滚动顶部，保留业务 key 对应的高度缓存", () => {
  const collection = hgCollection({
    items: [{ id: "a" }],
    getKey: (item) => item.id,
    renderCell: () => null,
    pageKey: 2,
    pagination: { current: 2, pageSize: 10, loadedCount: 20, hasMore: false },
  });
  collection.hgViewport.current = {
    scrollTop: 300,
    clientWidth: 400,
    clientHeight: 520,
  };
  collection.hgHeights.set("a", 260);
  collection.componentDidUpdate({ ...collection.props, pageKey: 1 });
  assert.equal(collection.hgViewport.current.scrollTop, 0);
  assert.equal(collection.hgHeights.get("a"), 260);
});

test("分页列表不显示刷新按钮，仍可在顶部下拉触发刷新", () => {
  let refreshes = 0; // 下拉回调次数，初始尚未刷新。
  const collection = hgCollection({
    items: [{ id: "a" }],
    getKey: (item) => item.id,
    renderCell: () => null,
    loading: false,
    pagination: { current: 1, pageSize: 20, loadedCount: 1, hasMore: false },
    onRefresh: () => {
      refreshes += 1;
    },
  });
  collection.hgViewport.current = { scrollTop: 0 };
  const children = collection.render().props.children;
  assert.equal(children[0].props.role, "list"); // 第一个节点直接是滚动区，不再有顶部按钮栏。
  assert.equal(children.at(-1).type, "nav"); // 分页栏仍保留。
  collection.hgOnTouchStart({ touches: [{ clientY: 100 }] });
  collection.hgOnTouchMove({ touches: [{ clientY: 175 }] });
  collection.hgOnTouchEnd();
  assert.equal(refreshes, 1);
});

test("鼠标拖动列表后不会误点卡片，页面未回顶时下拉不误刷新", () => {
  let refreshes = 0; // 只统计明确在页面顶部触发的刷新。
  const collection = hgCollection({
    items: [{ id: "a" }],
    getKey: (item) => item.id,
    renderCell: () => null,
    onRefresh: () => {
      refreshes += 1;
    },
  });
  const page = {
    scrollTop: 90,
    scrollHeight: 1000,
    clientHeight: 500,
    parentElement: null,
  };
  const body = {
    scrollTop: 0,
    scrollHeight: 200,
    clientHeight: 100,
    parentElement: page,
    ownerDocument: { scrollingElement: page },
    setPointerCapture: () => {},
  };
  page.ownerDocument = body.ownerDocument;
  collection.hgViewport.current = body;
  const viewport = collection.render().props.children[0];
  collection.hgOnTouchStart({ touches: [{ clientY: 100 }] });
  collection.hgOnTouchMove({ touches: [{ clientY: 180 }] });
  collection.hgOnTouchEnd();
  assert.equal(refreshes, 0);
  assert.equal(typeof viewport.props.onPointerDown, "function");
  const event = {
    pointerType: "mouse",
    button: 0,
    pointerId: 1,
    clientX: 20,
    clientY: 100,
    target: { closest: () => null },
    currentTarget: body,
    preventDefault: () => {},
  };
  viewport.props.onPointerDown(event);
  let nativeDragPrevented = 0;
  viewport.props.onDragStart({
    preventDefault: () => {
      nativeDragPrevented += 1;
    },
  });
  viewport.props.onPointerMove({ ...event, clientY: 80 });
  viewport.props.onPointerUp(event);
  let prevented = 0;
  viewport.props.onClickCapture({
    preventDefault: () => {
      prevented += 1;
    },
    stopPropagation: () => {},
  });
  assert.equal(prevented, 1);
  assert.equal(nativeDragPrevented, 1);
});

test("自然高度模式兼容单列与多列网格：columnMinWidth 启用网格容器，缺省仍为单列数组", () => {
  const items = Array.from({ length: 5 }, (_, index) => ({
    id: `item-${index}`,
  }));
  const common = {
    items,
    getKey: (item) => item.id,
    renderCell: (item) => item.id,
    fillHeight: false,
  };
  // 缺省行为：槽位保持单列数组，订单页等既有调用方不受影响。
  const slots = hgCollection({ ...common }).renderNaturalSlots();
  assert.ok(Array.isArray(slots));
  assert.equal(slots.length, items.length);
  assert.equal(slots[0].props.children, "item-0");

  // 传入 columnMinWidth：槽位包进 auto-fill 网格容器，列宽跟随调用方数值。
  const wrapped = hgCollection({
    ...common,
    columnMinWidth: 216,
  }).renderNaturalSlots();
  assert.equal(wrapped.type, "div");
  assert.equal(
    wrapped.props.style.gridTemplateColumns,
    "repeat(auto-fill, minmax(216px, 1fr))"
  );
  assert.equal(wrapped.props.children.length, items.length);
  assert.equal(wrapped.props.children[0].props.children, "item-0");
});

test("cell 默认居中，align 可将虚拟和自然高度模式统一设为左对齐", () => {
  const items = [{ id: "item-1" }];
  const common = {
    items,
    getKey: (item) => item.id,
    renderCell: (item) => item.id,
  };
  const centered = hgCollection(common);
  const centeredOffsets = hgCollectionOffsets(
    items,
    centered.props.getKey,
    centered.hgHeights
  );
  assert.equal(
    centered.renderSlots(centeredOffsets)[0].props.style.textAlign,
    "center"
  );

  const left = hgCollection({ ...common, align: "left", fillHeight: false });
  assert.equal(left.renderNaturalSlots()[0].props.style.textAlign, "left");
  left.props = { ...left.props, align: "invalid" };
  assert.equal(left.renderNaturalSlots()[0].props.style.textAlign, "center");
});

test("CollectionView JavaScript 契约公开分页及 cell 配置的默认值与作用", () => {
  const contract = readFileSync(
    new URL("./hg_collection_view_contract.js", import.meta.url),
    "utf8"
  );
  assert.match(contract, /@typedef \{Object\} HGCollectionPagination/);
  assert.match(contract, /HG_COLLECTION_PAGINATION_DEFAULTS/);
  assert.match(
    contract,
    /export function hgCollectionPagination\(pagination\)/
  );
});

test("游标分页在空结果仍有游标时继续可用，但不能跳页或改页大小", () => {
  const hgChanges = []; // 捕获相邻翻页意图；列表不持有真实游标。
  const hgCollectionView = hgCollection({
    pagination: {
      mode: "cursor",
      current: 3,
      pageSize: 20,
      hasPreviousPage: true,
      hasNextPage: true,
      nextLabel: "继续查找",
    },
    onChange: (hgPage) => hgChanges.push({ ...hgPage }),
  });
  const [hgPrevious, hgCurrent, hgNext] =
    hgCollectionView.renderPagination().props.children;
  assert.equal(hgCurrent.props["aria-current"], "page");
  assert.equal(hgNext.props.children, "继续查找");
  hgPrevious.props.onClick();
  hgNext.props.onClick();
  assert.deepEqual(hgChanges, [
    { current: 2, pageSize: 20 },
    { current: 4, pageSize: 20 },
  ]);
  hgCollectionView.props = { ...hgCollectionView.props, loading: true };
  assert.equal(
    hgCollectionView.renderPagination().props.children[2].props.disabled,
    true
  );
});

test("千条变高列表滚动复用重叠槽，稳定数据不重算累计高度", () => {
  const hgItems = Array.from({ length: 1000 }, (_, hgIndex) => ({
    id: `product-${hgIndex}`,
  }));
  const hgCollectionView = hgCollection({
    items: hgItems,
    getKey: (hgItem) => hgItem.id,
    renderCell: (hgItem) => hgItem.id,
    height: 520,
  });
  const hgOffsets = hgCollectionView.hgOffsets();
  const hgBefore = hgCollectionView.renderSlots(hgOffsets);
  for (const hgSlot of hgBefore) {
    hgCollectionView.hgSlots.set(Number(hgSlot.key), {
      dataset: { key: hgSlot.props["data-key"] },
    });
  }
  hgCollectionView.state.hgScrollTop = 580;
  const hgAfter = hgCollectionView.renderSlots(hgCollectionView.hgOffsets());
  const hgPrevious = new Map(
    hgBefore.map((hgSlot) => [hgSlot.props["data-key"], hgSlot.key])
  );
  assert.equal(hgCollectionView.hgOffsets(), hgOffsets);
  assert.ok(hgAfter.length < 15);
  assert.ok(hgAfter.some((hgSlot) => hgPrevious.has(hgSlot.props["data-key"])));
  for (const hgSlot of hgAfter) {
    const hgKey = hgSlot.props["data-key"];
    if (hgPrevious.has(hgKey)) assert.equal(hgPrevious.get(hgKey), hgSlot.key);
  }
});

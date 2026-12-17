import test from "node:test";
import assert from "node:assert/strict";
import { hgCheckQuad, hgFullQuad, hgPaperPoints, hgPointerToUV, hgProjectQuad } from "./hg_scan_geometry.js";
import { hgAssemblePDF, hgPrepareScanFile, hgShareScanFiles } from "./hg_scan_output.js";
import { hgProbeScanInput } from "./hg_scan_image.js";
import { hgDetectScanEdges } from "./hg_scan_edges.js";

test("裁切拒绝自相交、反向及非有限角点", () => {
  assert.equal(hgCheckQuad(hgFullQuad()), true);
  assert.equal(hgCheckQuad([[0, 0], [1, 1], [1, 0], [0, 1]]), false);
  assert.equal(hgCheckQuad(hgFullQuad().reverse()), false);
  assert.equal(hgCheckQuad([[NaN, 0], [1, 0], [1, 1], [0, 1]]), false);
});

test("坐标使用像素中心，消除 contain 留白、缩放、镜像与旋转", () => {
  const source = { width: 400, height: 200, boxWidth: 200, boxHeight: 200 };
  assert.deepEqual(hgPointerToUV({ ...source, x: 100, y: 100 }), [0.5, 0.5]);
  assert.equal(hgPointerToUV({ ...source, x: 100, y: 10 }), null);
  assert.deepEqual(hgPointerToUV({ ...source, fit: "cover", x: 0, y: 100 }), [99.5 / 399, 0.5]);
  assert.deepEqual(hgPointerToUV({ ...source, x: 0.25, y: 100, mirror: true }), [1, 0.5]);
  assert.deepEqual(hgPointerToUV({
    ...source, x: 310, y: 125.5, transform: [0, 2, -2, 0, 510, 25],
  }), [100 / 399, 0.5]);
  assert.equal(hgPointerToUV({ ...source, x: 100, y: 100, transform: [1, 2, 2, 4, 0, 0] }), null);
});

test("透视从输出四角准确回映原图，支持梯形", () => {
  const corners = [[0.1, 0.05], [0.92, 0.1], [0.8, 0.95], [0.2, 0.9]];
  const [a, b, c, d, e, f, g, h] = hgProjectQuad(corners);
  for (const [[u, v], [x, y]] of hgFullQuad().map((point, index) => [point, corners[index]])) {
    const weight = g * u + h * v + 1;
    assert.ok(Math.abs((a * u + b * v + c) / weight - x) < 1e-10);
    assert.ok(Math.abs((d * u + e * v + f) / weight - y) < 1e-10);
  }
});

test("输出 A4 物理尺寸准确，PDF 页数与 xref 字节位置一致", async () => {
  const points = hgPaperPoints("A4", 400, 600);
  assert.ok(Math.abs(points[0] - 595.28) < 0.01);
  assert.ok(Math.abs(points[1] - 841.89) < 0.01);
  const jpeg = new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" });
  const page = { blob: jpeg, width: 400, height: 600, points };
  const pdf = hgAssemblePDF([page, { ...page, points: hgPaperPoints("source", 400, 600) }]);
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const text = new TextDecoder("latin1").decode(bytes);
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /\/Count 2/);
  assert.match(text, /\/MediaBox \[0 0 595\.28 841\.89\]/);
  const offset = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(offset, offset + 4), "xref");
  const records = text.slice(offset).split("\n").slice(3, 11);
  records.forEach((entry, index) => {
    const objectOffset = Number(entry.slice(0, 10));
    assert.ok(text.slice(objectOffset).startsWith(`${index + 1} 0 obj\n`));
  });
});

test("导入探测使用实际字节，拒绝伪造尺寸和动图", async () => {
  const chunk = (name, data) => new Blob([
    Uint8Array.of(0, 0, 0, data.length), name, data, new Uint8Array(4),
  ]);
  const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const header = (width, height) => {
    const bytes = new Uint8Array(13);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    bytes.set([8, 6], 8);
    return chunk("IHDR", bytes);
  };
  const data = chunk("IDAT", Uint8Array.of(0));
  const end = chunk("IEND", new Uint8Array());
  const still = await hgProbeScanInput(new Blob([signature, header(12, 9), data, end], { type: "application/pdf" }));
  assert.equal(still.mime, "image/png");
  assert.equal(still.supportedLocal, true);
  await assert.rejects(hgProbeScanInput(new Blob([signature, header(20000, 12000), data, end])), /像素/);
  const animated = await hgProbeScanInput(new Blob([signature, header(12, 9), chunk("acTL", new Uint8Array(8)), data, end]));
  assert.equal(animated.supportedLocal, false);
  assert.match(animated.reason, /动图/);
  const renamed = await hgProbeScanInput(new Blob(["<svg>"], { type: "image/png" }));
  assert.equal(renamed.supportedLocal, false);
});

test("HEIF 探测允许 64 位媒体数据盒，但拒绝截断或错误的盒长", async () => {
  const box = (name, ...parts) => {
    const body = new Blob(parts);
    const size = new DataView(new ArrayBuffer(4));
    size.setUint32(0, body.size + 8);
    return new Blob([size.buffer, name, body]);
  };
  const flags = new Uint8Array(4);
  const size = new Uint8Array([0, 0, 0, 32, 0, 0, 0, 48]);
  const ftyp = box("ftyp", "heic", flags, "mif1");
  const meta = box("meta", flags, box("iprp", box("ipco", box("ispe", flags, size))));
  const extended = (bytes) => new Blob([Uint8Array.of(0, 0, 0, 1), "mdat", new Uint8Array(4), Uint8Array.of(0, 0, 0, bytes)]);
  const actual = await hgProbeScanInput(new Blob([ftyp, meta, extended(16)]));
  assert.deepEqual([actual.mime, actual.width, actual.height], ["image/heic", 32, 48]);
  assert.equal((await hgProbeScanInput(new Blob([ftyp, meta, extended(24)]))).supportedLocal, false);
});

test("系统分享在当前点击栈提交已准备的真实 File；取消不会变成保存成功", async () => {
  const blob = new Blob(["%PDF-1.4\n%%EOF\n"], { type: "application/pdf" });
  await assert.rejects(hgPrepareScanFile(blob, "scan.png"));
  const file = await hgPrepareScanFile(blob, "scan.pdf");
  let payload;
  const ready = hgShareScanFiles([file], {
    canShare: () => true,
    share(files) { payload = files; },
  });
  assert.deepEqual(payload, { files: [file] });
  assert.equal(await ready, "handed");
  assert.equal(await hgShareScanFiles([file], {
    canShare: () => true,
    share() { throw new DOMException("取消", "AbortError"); },
  }), "cancel");
  assert.equal(await hgShareScanFiles([file], { canShare: () => false }), "preview");
});

test("区分合成的亮纸候选与整幅平亮背景", () => {
  const width = 96;
  const height = 120;
  const data = new Uint8ClampedArray(width * height * 4);
  data.fill(255);
  assert.equal(hgDetectScanEdges({ width, height, data }).corners, null);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (width * y + x) * 4;
      const interior = x >= 15 && x <= 80 && y >= 10 && y <= 108;
      data.fill(interior ? 232 : 48, index, index + 3);
    }
  }
  const result = hgDetectScanEdges({ width, height, data });
  assert.ok(hgCheckQuad(result.corners));
  assert.deepEqual(result.corners[0], [15 / (width - 1), 10 / (height - 1)]);
  assert.equal(result.stable, false, "无正文纹理不能自动拍摄");
});

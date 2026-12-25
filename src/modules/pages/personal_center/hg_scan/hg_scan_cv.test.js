import assert from "node:assert/strict";
import test from "node:test";
import { hgEnhanceScanCV } from "./hg_scan_enhance.js";
import { hgDetectScanCV, hgOpenScanCV } from "./hg_scan_opencv.js";
import { hgAssembleScanZIP, hgPrepareScanFile } from "./hg_scan_output.js";
import { hgScanRecipe } from "./hg_scan_recipes.js";

// Node 只提供 ImageData 形状；算法仍调用锁定版 WASM，与 Worker 是同一入口。
globalThis.ImageData ??= class HGScanTestImage {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
};

/** 共用可重复的灰阶合成视野，边缘、正文或会误导检测的闭合表格。 */
function hgDetectionSample(board, paper, pattern) {
  const image = new ImageData(800, 600);
  for (let y = 0, i = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++, i += 4) {
      const inside = x >= 150 && x < 650 && y >= 55 && y < 545;
      let value = inside ? paper : board;
      if (
        inside &&
        pattern === "table" &&
        (x < 154 || x > 645 || y < 59 || y > 540 || y % 55 < 4)
      )
        value = 35;
      if (
        inside &&
        pattern === "text" &&
        x > 220 &&
        x < 600 &&
        y > 125 &&
        y < 480 &&
        y % 31 < 4 &&
        x % 47 < 29
      )
        value = 65;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }
  return image;
}

test("真实 WASM 区分浅底纸、暗底纸、页内表格和无纸画面", async () => {
  const { cv } = await hgOpenScanCV();
  for (const sample of [
    hgDetectionSample(48, 232, "text"),
    hgDetectionSample(242, 228, "text"),
  ]) {
    const result = hgDetectScanCV(cv, sample);
    assert.ok(result.corners, "应找到整张纸的四角");
    assert.ok(Math.abs(result.corners[0][0] * 799 - 150) <= 1);
    assert.ok(Math.abs(result.corners[0][1] * 599 - 55) <= 1);
    assert.ok(result.stable);
  }
  for (const sample of [
    hgDetectionSample(232, 232),
    hgDetectionSample(240, 240, "table"),
  ]) {
    assert.equal(hgDetectScanCV(cv, sample).corners, null);
  }
});

test("新版试卷在校正背景时保留合成单像素铅笔线与红笔小点", async () => {
  const { cv } = await hgOpenScanCV();
  const image = new ImageData(320, 400);
  const offset = (x, y) => (y * image.width + x) * 4;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const background = x < 145 ? 150 : 225;
      image.data.fill(
        y === 120 && x >= 45 && x <= 60 ? 112 : background,
        offset(x, y),
        offset(x, y) + 3
      );
      image.data[offset(x, y) + 3] = 255;
    }
  }
  image.data.set([198, 45, 38, 255], offset(81, 122));
  const { colorMarks } = hgEnhanceScanCV(
    cv,
    image,
    hgScanRecipe({ mode: "exam", strength: 0.45 }),
    false
  );
  const shadow = image.data[offset(50, 110)];
  assert.ok(shadow > 163);
  assert.ok(shadow - image.data[offset(50, 120)] >= 38);
  assert.deepEqual(
    Array.from(image.data.slice(offset(81, 122), offset(81, 122) + 4)),
    [198, 45, 38, 255]
  );
  assert.equal(colorMarks, true);
});

test("批量 ZIP 保留 JPEG 字节，并写出正确的本地及中央目录偏移", async () => {
  const jpeg = Uint8Array.of(255, 216, 255, 217);
  const source = new Blob([jpeg], { type: "image/jpeg" });
  const files = await Promise.all(
    [1, 2].map((n) => hgPrepareScanFile(source, `scan-0${n}.jpg`))
  );
  const zip = await hgPrepareScanFile(
    await hgAssembleScanZIP(files),
    "scan-1-2.zip"
  );
  const data = new DataView(await zip.arrayBuffer());
  const end = data.byteLength - 22;
  const central = data.getUint32(end + 16, true);
  assert.equal(data.getUint32(end, true), 0x06054b50);
  assert.equal(data.getUint16(end + 10, true), files.length);
  assert.equal(data.getUint32(central, true), 0x02014b50);
  assert.equal(data.getUint32(central + 42, true), 0);
  assert.deepEqual(
    new Uint8Array(data.buffer, 30 + files[0].name.length, jpeg.length),
    jpeg
  );
});

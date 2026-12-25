import assert from "node:assert/strict";
import test from "node:test";
import {
  hgDefaultImageTransform,
  hgExportImages,
  hgImageLayout,
  hgReadImageSize,
} from "../../components/hg_image_crop/hg_image_processing.js";
import {
  HG_IMAGE_MIB,
  hgFindImageScene,
  hgImagePickerPolicy,
  hgValidateImageFile,
} from "./hg_image_picker_policy.js";
import { hgUploadSelectedImages } from "./hg_image_selection.js";

const hgScene = (
  value,
  mimes = ["image/jpeg", "image/png", "image/webp"],
  max = 10 * HG_IMAGE_MIB
) => ({
  value,
  mimes,
  max,
  enabled: true,
  label: value,
  module: "shop",
}); // 已登录场景响应，不访问运维或文件服务。

test("选择器跟随启用场景和游标，不以静态规则放行缺失、过期或非图片场景", async () => {
  const hgCursors = [];
  const hgMain = hgScene("product_main", ["image/png"], 2 * HG_IMAGE_MIB);
  const hgResult = await hgFindImageScene("product_main", async (hgCursor) => {
    hgCursors.push(hgCursor);
    return hgCursor
      ? { items: [hgMain], next_cursor: "" }
      : {
          items: [hgScene("chat_audio", ["audio/mpeg"])],
          next_cursor: "chat_audio",
        };
  });
  assert.deepEqual(hgCursors, ["", "chat_audio"]);
  const hgPolicy = hgImagePickerPolicy("product_main", hgResult, 5);
  assert.equal(hgPolicy.count, 5);
  assert.equal(hgPolicy.sourceMax, 2 * HG_IMAGE_MIB);
  assert.equal(hgPolicy.outputMax, 2 * HG_IMAGE_MIB);
  assert.deepEqual(hgPolicy.mimes, ["image/png"]);
  assert.throws(
    () => hgValidateImageFile({ type: "image/webp", size: 42 }, hgPolicy),
    /文件格式/
  );
  assert.throws(
    () =>
      hgValidateImageFile(
        { type: "image/png", size: hgPolicy.sourceMax + 1 },
        hgPolicy
      ),
    /上限/
  );
  assert.throws(() => hgImagePickerPolicy("user_avatar", hgMain), /场景不可用/);
  assert.throws(
    () =>
      hgImagePickerPolicy(
        "product_main",
        hgScene("product_main", ["application/pdf"])
      ),
    /未开放/
  );
  await assert.rejects(
    hgFindImageScene("user_avatar", async () => ({
      items: [{ ...hgScene("user_avatar"), enabled: false }],
      next_cursor: "",
    })),
    /未启用/
  );
  await assert.rejects(
    hgFindImageScene("product_main", async () => ({
      items: [],
      next_cursor: "chat_audio",
    })),
    /游标无效/
  );
});

test("主图、竖图、头像使用各自的比例；Cover/Contain 按旋转后的实际像素计算", () => {
  const hgMain = hgImagePickerPolicy("product_main", hgScene("product_main"));
  const hgPortrait = hgImagePickerPolicy(
    "product_portrait",
    hgScene("product_main")
  );
  const hgWhite = hgImagePickerPolicy("product_white", hgScene("product_main"));
  const hgSku = hgImagePickerPolicy("product_sku", hgScene("product_sku"));
  const hgAvatar = hgImagePickerPolicy("user_avatar", hgScene("user_avatar"));
  const hgSource = { width: 1600, height: 900 };
  const hgDefault = hgDefaultImageTransform(hgMain);
  const hgLayout = hgImageLayout(hgSource, hgMain, hgDefault);
  assert.deepEqual(
    [hgLayout.width, hgLayout.height, hgLayout.scale],
    [800, 800, 0.5]
  );
  assert.equal(
    hgImageLayout(hgSource, hgMain, { ...hgDefault, fitMode: "cover" }).scale,
    800 / 900
  );
  assert.equal(
    hgImageLayout(hgSource, hgMain, { ...hgDefault, rotation: 90 }).scale,
    0.5
  );
  assert.deepEqual(
    [
      hgPortrait.width,
      hgPortrait.height,
      hgWhite.width,
      hgWhite.height,
      hgSku.width,
      hgSku.height,
    ],
    [600, 800, 800, 800, 800, 800]
  );
  assert.deepEqual(
    [hgAvatar.width, hgAvatar.height, hgAvatar.fitModes[0], hgAvatar.shape],
    [512, 512, "cover", "round"]
  );
  const hgBounded = hgImageLayout(
    hgSource,
    { ...hgMain, width: 1200, height: 1200 },
    hgDefault
  );
  assert.deepEqual([hgBounded.width, hgBounded.height], [800, 800]);
});

test("PNG 图像头与实际尺寸校验先于解码，不信任扩展名和 MIME 文本", async () => {
  const hgFile = (hgWidth, hgHeight, hgMIME = "image/png") => {
    const hgHeader = new Uint8Array(24); // 有界合成 PNG 头，仅覆盖探测逻辑，不完整像素。
    hgHeader.set([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
    ]);
    const hgView = new DataView(hgHeader.buffer);
    hgView.setUint32(16, hgWidth);
    hgView.setUint32(20, hgHeight);
    return new File([hgHeader], "fixture.png", { type: hgMIME });
  };
  assert.deepEqual(await hgReadImageSize(hgFile(1600, 900)), [1600, 900]);
  await assert.rejects(hgReadImageSize(hgFile(7000, 7000)), /分辨率过高/);
  await assert.rejects(
    hgReadImageSize(hgFile(800, 800, "image/jpeg")),
    /无法读取图片尺寸/
  );
  await assert.rejects(
    hgReadImageSize(new File([""], "broken.png", { type: "image/png" })),
    /无法读取图片尺寸/
  );
});

test("详情图按可调整片高顺序导出，每片不超 800，按实际编码限字节", async (hgTest) => {
  const hgPolicy = hgImagePickerPolicy(
    "product_detail",
    hgScene("product_detail", ["image/webp", "image/png"], 4)
  );
  const hgInput = new File(["fixture"], "detail.png", { type: "image/png" });
  const hgSource = { width: 400, height: 1700, image: {} }; // Canvas 绘图方法由本用例替换，交互验证使用实际浏览器。
  const hgTransform = {
    ...hgDefaultImageTransform(hgPolicy),
    sliceHeight: 600,
  };
  const hgEncodes = [];
  globalThis.document = {
    createElement: () => ({
      getContext: () => new Proxy({}, { get: () => () => {} }),
      toBlob(hgCallback, hgMIME, hgQuality) {
        hgEncodes.push([this.width, this.height, hgMIME, hgQuality]);
        hgCallback(
          new Blob([hgQuality > 0.85 ? "oversize" : "tiny"], { type: hgMIME })
        );
      },
    }),
  };
  hgTest.after(() => {
    delete globalThis.document;
  });
  await assert.rejects(
    hgExportImages(hgInput, hgSource, hgPolicy, hgTransform, 2),
    /只剩 2 个名额/
  );
  assert.equal(hgEncodes.length, 0);
  const { outputs } = await hgExportImages(
    hgInput,
    hgSource,
    hgPolicy,
    hgTransform,
    3
  );
  assert.deepEqual(
    outputs.map(({ file, width, height }) => [
      file.name,
      file.type,
      file.size,
      width,
      height,
    ]),
    [
      ["detail-1.webp", "image/webp", 4, 400, 600],
      ["detail-2.webp", "image/webp", 4, 400, 600],
      ["detail-3.webp", "image/webp", 4, 400, 500],
    ]
  );
  assert.deepEqual(
    hgEncodes.map((hgEntry) => hgEntry[3]),
    [0.9, 0.85, 0.9, 0.85, 0.9, 0.85]
  );
  const hgWhole = hgImageLayout(hgSource, hgPolicy, {
    ...hgTransform,
    split: false,
  });
  assert.deepEqual(
    [hgWhole.width, hgWhole.height, hgWhole.count],
    [188, 800, 1]
  );
});

test("上传队列按选择顺序，取消及失败后不重发已经确认的文件", async () => {
  const hgAbort = new AbortController();
  const hgCalls = [];
  const hgName = (name) => new File(["fixture"], name);
  let hgDraft = [
    { key: "one", file: hgName("one.png") },
    { key: "existing", url: "/existing.webp" },
    { key: "three", file: hgName("three.png") },
  ];
  const hgUpload = async (hgFile, hgSignal) => {
    hgCalls.push(hgFile.name);
    assert.equal(hgSignal, hgAbort.signal);
    return { imageURL: `/uploaded-${hgFile.name}` };
  };
  await assert.rejects(
    hgUploadSelectedImages(
      hgDraft,
      hgUpload,
      hgAbort.signal,
      (hgItems, hgDone) => {
        hgDraft = hgItems;
        assert.equal(hgDone, 2); // 首图已确认且第二张本来就有服务端地址。
        hgAbort.abort();
      }
    ),
    { name: "AbortError" }
  );
  assert.deepEqual(hgCalls, ["one.png"]);
  await assert.rejects(
    hgUploadSelectedImages(hgDraft, async () => {
      throw new Error("断网");
    }),
    /断网/
  );
  const hgResult = await hgUploadSelectedImages(hgDraft, async (hgFile) => {
    hgCalls.push(hgFile.name);
    return { imageURL: `/uploaded-${hgFile.name}` };
  });
  assert.deepEqual(hgCalls, ["one.png", "three.png"]);
  assert.deepEqual(
    hgResult.map(({ url }) => url),
    ["/uploaded-one.png", "/existing.webp", "/uploaded-three.png"]
  );
});

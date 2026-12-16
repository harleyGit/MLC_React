import { HG_LOCAL_IMAGE_TYPES, hgCheckDecodeSize, hgPrepareSVGImage, hgReadAVIFSize } from "./hg_image_source_formats.js";

export const HG_IMAGE_MAX_EDGE = 800; // 所有实际导出画布的单边上限，单位 px。
export const HG_IMAGE_CANVAS_ASPECTS = Object.freeze({ "1:1": 1, "3:4": 3 / 4, "16:9": 16 / 9 }); // 固定画布预设，值为宽除以高；原始比例由原图计算。
const hgHeaderBytes = 512 * 1024; // 只读有界位图头；元数据超限的源图要求先另存。
const hgExtensions = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" }; // 只导出浏览器可验证的静态图片格式。
const hgJpegFrames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]); // 含像素宽高的 SOF 标记。

/** 位图解码前读取真实图像头和原始宽高，避免仅用扩展名或声明 MIME。 */
export async function hgReadImageSize(hgFile) {
  const hgView = new DataView(await hgFile.slice(0, hgHeaderBytes).arrayBuffer()); // 只保留当前文件的头部数据。
  const hgLength = hgView.byteLength; // 防止截断的图片头越界。
  const hgTag = (hgOffset, hgTagText) => [...hgTagText].every((hgChar, hgIndex) => hgView.getUint8(hgOffset + hgIndex) === hgChar.charCodeAt(0));
  let hgSize; // 无法按声明类型取得宽高时视为无效图片。
  if (hgFile.type === "image/png" && hgLength >= 24 && hgView.getUint32(0) === 0x89504e47 &&
      hgView.getUint32(4) === 0x0d0a1a0a && hgTag(12, "IHDR")) {
    hgSize = [hgView.getUint32(16), hgView.getUint32(20)];
  } else if (hgFile.type === "image/webp" && hgLength >= 30 && hgTag(0, "RIFF") && hgTag(8, "WEBP")) {
    if (hgTag(12, "VP8X")) {
      const hg24 = (hgOffset) => hgView.getUint16(hgOffset, true) + hgView.getUint8(hgOffset + 2) * 65536; // WebP 扩展头的 24 位小端宽高减一。
      hgSize = [hg24(24) + 1, hg24(27) + 1];
    } else if (hgTag(12, "VP8L") && hgView.getUint8(20) === 0x2f) {
      const hgBits = hgView.getUint32(21, true); // WebP 无损帧宽高各 14 位。
      hgSize = [(hgBits & 0x3fff) + 1, ((hgBits >>> 14) & 0x3fff) + 1];
    } else if (hgTag(12, "VP8 ") && hgView.getUint8(23) === 0x9d &&
        hgView.getUint8(24) === 1 && hgView.getUint8(25) === 0x2a) {
      hgSize = [hgView.getUint16(26, true) & 0x3fff, hgView.getUint16(28, true) & 0x3fff];
    }
  } else if (hgFile.type === "image/jpeg" && hgLength >= 4 && hgView.getUint16(0) === 0xffd8) {
    let hgOffset = 2; // SOI 之后逐段跳过元数据，不搜索压缩像素正文。
    while (hgOffset + 3 < hgLength && hgView.getUint8(hgOffset++) === 0xff) {
      while (hgOffset < hgLength && hgView.getUint8(hgOffset) === 0xff) hgOffset += 1;
      if (hgOffset + 2 >= hgLength) break;
      const hgMarker = hgView.getUint8(hgOffset++); // JPEG 段标记，SOS/EOI 后不再有尺寸信息。
      const hgSegmentLength = hgView.getUint16(hgOffset); // 含自身长度字段的段大小。
      if (hgMarker === 0xda || hgMarker === 0xd9 || hgSegmentLength < 2 || hgOffset + hgSegmentLength > hgLength) break;
      if (hgJpegFrames.has(hgMarker) && hgSegmentLength >= 8) {
        hgSize = [hgView.getUint16(hgOffset + 5), hgView.getUint16(hgOffset + 3)];
        break;
      }
      hgOffset += hgSegmentLength;
    }
  } else if (hgFile.type === "image/avif") {
    hgSize = hgReadAVIFSize(hgView, hgFile.size);
  }
  return hgCheckDecodeSize(hgSize);
}

/** 只解码本地文件；优先使用自动应用 EXIF 的 ImageBitmap，释放资源由调用方负责。 */
export async function hgDecodeImage(hgFile, hgSignal, hgLocalSourceConversion = false) {
  if (!hgLocalSourceConversion && HG_LOCAL_IMAGE_TYPES.includes(hgFile.type)) {
    throw new Error("当前场景不支持此原图格式，请另存为 JPEG、PNG 或 WebP 后重试。");
  }
  const hgSVG = hgFile.type === "image/svg+xml"; // SVG 经图片上下文解码，不渲染成页面内容。
  const hgInput = hgSVG ? await hgPrepareSVGImage(hgFile, HG_IMAGE_MAX_EDGE, hgSignal) : hgFile;
  if (!hgSVG) await hgReadImageSize(hgFile);
  hgSignal?.throwIfAborted();
  if (!hgSVG && typeof createImageBitmap === "function") {
    let hgBitmap; // 部分浏览器支持 DOM 解码但不支持 ImageBitmap 的某种图片格式。
    try {
      hgBitmap = await createImageBitmap(hgFile, { imageOrientation: "from-image" });
    } catch {
      hgSignal?.throwIfAborted();
    }
    if (hgBitmap) {
      try {
        hgSignal?.throwIfAborted();
        hgCheckDecodeSize([hgBitmap.width, hgBitmap.height]);
      } catch (hgError) {
        hgBitmap.close();
        throw hgError;
      }
      return { image: hgBitmap, width: hgBitmap.width, height: hgBitmap.height, close: () => hgBitmap.close() };
    }
  }
  if (typeof Image === "undefined") throw new Error("图片损坏或浏览器不支持解码。");
  const hgURL = URL.createObjectURL(hgInput); // 仅给 Image 使用的临时解码地址，不作预览持久保存。
  const hgImage = new Image(); // 浏览器图片解码同样应用源图 EXIF 方向。
  const hgClose = () => {
    hgImage.removeAttribute("src");
    URL.revokeObjectURL(hgURL);
  };
  try {
    await new Promise((hgResolve, hgReject) => {
      const hgAbort = () => hgFinish(hgSignal.reason); // 取消时尽早解除图片回调和临时地址。
      const hgFinish = (hgError) => {
        hgSignal?.removeEventListener("abort", hgAbort);
        hgImage.onload = hgImage.onerror = null;
        if (hgError) hgReject(hgError);
        else hgResolve();
      };
      hgImage.onload = () => hgFinish();
      hgImage.onerror = () => hgFinish(new Error("图片损坏或浏览器不支持解码。"));
      hgSignal?.addEventListener("abort", hgAbort, { once: true });
      hgImage.src = hgURL;
    });
    hgCheckDecodeSize([hgImage.naturalWidth, hgImage.naturalHeight]);
    return { image: hgImage, width: hgImage.naturalWidth, height: hgImage.naturalHeight, close: hgClose };
  } catch (hgError) {
    hgClose();
    throw hgError;
  }
}

/**
 * @typedef {object} HGImageTransform
 * @property {"contain"|"cover"|"original"} fitMode 图片适配策略；历史草稿的 original 也用于识别原比例画布。
 * @property {"1:1"|"3:4"|"16:9"|"original"} [canvasRatio] 手动选定的画布比例；缺省沿用场景或历史草稿的比例。
 * @property {number} zoom 默认 1 倍；编辑器使用 0.5～2。
 * @property {number} rotation 默认 0，顺时针角度。
 * @property {number} offsetX 默认 0，相对画布宽度的水平偏移，-1～1。
 * @property {number} offsetY 默认 0，相对画布高度的垂直偏移，-1～1。
 * @property {boolean} flipX 默认 false；不会自动镜像商品文字。
 * @property {boolean} [flipY=false] 垂直翻转；旧草稿缺省时保持原方向。
 * @property {"rect"|"round"|"ellipse"} shape 裁切形状，默认矩形。
 * @property {string|null} background 默认由场景决定；null 保留透明像素。
 * @property {boolean} split 默认按场景；true 允许原比例长图切片。
 * @property {number} sliceHeight 仅在切片模式生效，默认 800px，可调小以避开内容断点。
 */

/** 批量标准化、编辑器重置和首次打开共用场景初始变换。 */
export function hgDefaultImageTransform(hgPolicy) {
  return {
    fitMode: hgPolicy.fitModes[0], canvasRatio: undefined, zoom: 1, rotation: 0, offsetX: 0, offsetY: 0, flipX: false, flipY: false,
    shape: hgPolicy.shape, background: hgPolicy.background, split: hgPolicy.split, sliceHeight: HG_IMAGE_MAX_EDGE,
  };
}

/** 返回编辑器选中的预设；自定义宽高且未手动选择的旧调用方不高亮固定比例。 */
export function hgSelectedCanvasRatio(hgPolicy, hgTransform) {
  if (hgTransform.canvasRatio) return hgTransform.canvasRatio;
  if (hgTransform.fitMode === "original") return "original";
  return Object.keys(HG_IMAGE_CANVAS_ASPECTS).find(
    (hgRatio) => Math.round(hgPolicy.height * HG_IMAGE_CANVAS_ASPECTS[hgRatio]) === hgPolicy.width
  );
}

/** 固定画布、原比例单图和切片统一使用相同变换坐标，预览与导出不各自算比例。 */
export function hgImageLayout(hgSource, hgPolicy, hgTransform) {
  const hgAngle = hgTransform.rotation * Math.PI / 180; // Canvas 旋转用弧度。
  const hgCos = Math.abs(Math.cos(hgAngle));
  const hgSin = Math.abs(Math.sin(hgAngle));
  const hgRotatedWidth = hgSource.width * hgCos + hgSource.height * hgSin; // 旋转后的外接矩形宽、高。
  const hgRotatedHeight = hgSource.width * hgSin + hgSource.height * hgCos;
  const { canvasRatio, fitMode } = hgTransform; // 手动画布优先；未选比例的草稿仍用原适配策略。
  const hgAspect = Object.hasOwn(HG_IMAGE_CANVAS_ASPECTS, canvasRatio) ? HG_IMAGE_CANVAS_ASPECTS[canvasRatio] : null;
  const hgOriginal = canvasRatio === "original" || (!hgAspect && fitMode === "original");
  const hgMaxWidth = Math.min(HG_IMAGE_MAX_EDGE, hgPolicy.width);
  const hgMaxHeight = Math.min(HG_IMAGE_MAX_EDGE, hgPolicy.height);
  const hgSceneEdge = Math.max(hgMaxWidth, hgMaxHeight); // 切换比例后仍保留场景的最长边上限。
  let hgWidth = hgMaxWidth; // 未手动设置比例的场景沿用原始目标尺寸。
  let hgHeight = hgMaxHeight;
  let hgTileHeight; // 只在原比例长图切片模式下单独限制片高。
  let hgBaseScale; // 叠加用户缩放前的等比例适配倍率。
  if (hgOriginal) {
    const hgLimitWidth = canvasRatio === "original" ? hgSceneEdge : hgMaxWidth;
    const hgLimitHeight = canvasRatio === "original" ? hgSceneEdge : hgMaxHeight;
    const hgSplit = hgPolicy.split && hgTransform.split; // 固定画布始终输出一张。
    hgBaseScale = Math.min(1, hgLimitWidth / hgRotatedWidth, hgSplit ? Infinity : hgLimitHeight / hgRotatedHeight);
    hgWidth = Math.max(1, Math.round(hgRotatedWidth * hgBaseScale));
    hgHeight = Math.max(1, Math.round(hgRotatedHeight * hgBaseScale));
    if (hgSplit) hgTileHeight = Math.max(1, Math.min(hgLimitHeight, hgTransform.sliceHeight ?? hgLimitHeight));
  } else {
    if (hgAspect) {
      hgWidth = Math.max(1, Math.round(hgSceneEdge * Math.min(1, hgAspect)));
      hgHeight = Math.max(1, Math.round(hgSceneEdge * Math.min(1, 1 / hgAspect)));
    }
    // Cover 将目标四角逆旋转后再求填充倍率；Contain 使用图片的旋转外接矩形。
    hgBaseScale = fitMode === "cover"
      ? Math.max((hgWidth * hgCos + hgHeight * hgSin) / hgSource.width,
          (hgWidth * hgSin + hgHeight * hgCos) / hgSource.height)
      : Math.min(hgWidth / hgRotatedWidth, hgHeight / hgRotatedHeight);
  }
  hgTileHeight ??= hgHeight; // 单张成品的实际高度就是该张画布的高度。
  return {
    width: hgWidth,
    height: hgHeight,
    tileHeight: hgTileHeight,
    count: Math.ceil(hgHeight / hgTileHeight),
    angle: hgAngle,
    scale: hgBaseScale * hgTransform.zoom,
  };
}

/** 绘制完整编辑预览或单个导出切片；切片按全图坐标偏移，而不是先创建整张长画布。 */
export function hgDrawImage(hgCanvas, hgSource, hgLayout, hgTransform, hgTop = 0, hgPreview = false, hgOpaque = false) {
  const hgContext = hgCanvas.getContext("2d");
  if (!hgContext) throw new Error("当前浏览器不支持 Canvas 图片处理。");
  hgContext.clearRect(0, 0, hgCanvas.width, hgCanvas.height);
  hgContext.save();
  try {
    if (hgPreview) hgContext.scale(hgCanvas.width / hgLayout.width, hgCanvas.height / hgLayout.height);
    hgContext.translate(0, -hgTop);
    if (hgOpaque) {
      hgContext.fillStyle = hgTransform.background || "#ffffff";
      hgContext.fillRect(0, hgTop, hgLayout.width, hgPreview ? hgLayout.height : hgCanvas.height);
    }
    if (hgTransform.shape !== "rect") {
      const hgRound = hgTransform.shape === "round";
      const hgRadius = Math.min(hgLayout.width, hgLayout.height) / 2;
      hgContext.beginPath();
      hgContext.ellipse(hgLayout.width / 2, hgLayout.height / 2, hgRound ? hgRadius : hgLayout.width / 2,
        hgRound ? hgRadius : hgLayout.height / 2, 0, 0, Math.PI * 2);
      hgContext.clip();
    }
    if (hgTransform.background && !hgOpaque) {
      hgContext.fillStyle = hgTransform.background;
      hgContext.fillRect(0, 0, hgLayout.width, hgLayout.height);
    }
    hgContext.imageSmoothingQuality = "high";
    hgContext.translate(hgLayout.width * (0.5 + hgTransform.offsetX), hgLayout.height * (0.5 + hgTransform.offsetY));
    hgContext.rotate(hgLayout.angle);
    hgContext.scale(hgTransform.flipX ? -hgLayout.scale : hgLayout.scale, hgTransform.flipY ? -hgLayout.scale : hgLayout.scale);
    hgContext.drawImage(hgSource.image, -hgSource.width / 2, -hgSource.height / 2);
  } finally {
    hgContext.restore();
  }
}

/** 避免编码器静默回退 PNG，也不把 PNG 字节声明为 WebP 或 JPEG。 */
function hgEncodeCanvas(hgCanvas, hgType, hgQuality) {
  const hgValidBlob = (hgBlob) => hgBlob?.type === hgType && hgBlob.size > 0 ? hgBlob : null; // 不信任编码器声称支持的格式。
  if (typeof hgCanvas.convertToBlob === "function") {
    return hgCanvas.convertToBlob({ type: hgType, quality: hgQuality }).then(hgValidBlob, () => null);
  }
  return new Promise((hgResolve) => hgCanvas.toBlob(
    (hgBlob) => hgResolve(hgValidBlob(hgBlob)),
    hgType,
    hgQuality
  ));
}

/** 选择允许的编码，按实际字节检查压缩结果；每次仅持有一个 ≤800×800 的输出画布。 */
export async function hgExportImages(hgFile, hgSource, hgPolicy, hgTransform, hgSlots, hgSignal) {
  const hgLayout = hgImageLayout(hgSource, hgPolicy, hgTransform); // 画布大小及切片数量在分配之前确定。
  if (hgLayout.count > hgSlots) {
    throw new Error(`这张长图需要 ${hgLayout.count} 片，只剩 ${hgSlots} 个名额；可关闭切片后重试。`);
  }
  const hgTransparent = hgTransform.shape !== "rect" || (!hgTransform.background && hgFile.type !== "image/jpeg");
  const hgFormats = (hgTransparent ? ["image/webp", "image/png", "image/jpeg"] : ["image/webp", "image/jpeg", "image/png"])
    .filter((hgType) => hgPolicy.mimes.includes(hgType)); // 编码只选服务端当前允许的 MIME；透明场景优先保留透明度。
  const hgResults = []; // 按从上到下的顺序保存实际 File 及像素尺寸。
  const hgCanvas = typeof document === "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas"); // 单片画布，不挂载到 DOM。
  try {
    hgCanvas.width = hgLayout.width;
    for (let hgIndex = 0; hgIndex < hgLayout.count; hgIndex += 1) {
      const hgTop = hgIndex * hgLayout.tileHeight; // 当前切片在等比例结果中的顶部像素。
      hgCanvas.height = Math.min(hgLayout.tileHeight, hgLayout.height - hgTop);
      let hgBlob = null; // null 表示所有支持的格式或质量均未满足字节上限。
      for (const hgType of hgFormats) {
        hgSignal?.throwIfAborted();
        hgDrawImage(hgCanvas, hgSource, hgLayout, hgTransform, hgTop, false, hgType === "image/jpeg");
        for (const hgQuality of hgType === "image/png" ? [1] : [0.9, 0.85, 0.8, 0.75]) {
          hgSignal?.throwIfAborted();
          const hgEncoded = await hgEncodeCanvas(hgCanvas, hgType, hgQuality);
          if (!hgEncoded) break;
          if (hgEncoded.size <= hgPolicy.outputMax) {
            hgBlob = hgEncoded;
            break;
          }
        }
        if (hgBlob) break;
      }
      hgSignal?.throwIfAborted();
      if (!hgBlob) throw new Error("无法将图片压缩到此场景的大小限制，请更换图片。");
      const hgBaseName = hgFile.name.replace(/\.[^./\\]+$/, "") || "image"; // 扩展名与实际编码保持一致。
      const hgSuffix = hgLayout.count > 1 ? `-${hgIndex + 1}` : "";
      const hgOutput = new File([hgBlob], `${hgBaseName}${hgSuffix}.${hgExtensions[hgBlob.type]}`, { type: hgBlob.type });
      hgResults.push({ file: hgOutput, width: hgCanvas.width, height: hgCanvas.height });
    }
    return { outputs: hgResults, transform: hgTransform, lowResolution: hgLayout.scale > 1.001 };
  } finally {
    hgCanvas.width = hgCanvas.height = 0;
  }
}

/** 批量标准化一张源图；释放解码内存后才开始下一张。 */
export async function hgProcessImage(hgFile, hgPolicy, hgSlots, hgSignal) {
  const hgSource = await hgDecodeImage(hgFile, hgSignal, hgPolicy.localSourceConversion);
  try {
    return await hgExportImages(hgFile, hgSource, hgPolicy, hgDefaultImageTransform(hgPolicy), hgSlots, hgSignal);
  } finally {
    hgSource.close();
  }
}

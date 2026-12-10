/** 只用作浏览器本地输入，不属于场景上传的 MIME 白名单。 */
export const HG_LOCAL_IMAGE_TYPES = Object.freeze(["image/avif", "image/svg+xml"]);
const hgSVGMaxBytes = 1024 * 1024; // SVG 在主线程解析，单个 XML 文件至多 1 MiB。
const hgSVGNSText = "http://www.w3.org/2000/svg"; // 只接受 SVG 文档根节点。
const hgDecodePixelLimit = 40_000_000; // 解码预算约 153 MiB RGBA，单位像素。
const hgSVGNumber = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?"; // SVG 十进制数，包含科学计数法。
const hgSVGLength = new RegExp(`^(${hgSVGNumber})(px|in|cm|mm|q|pt|pc)?$`, "i"); // 绝对长度；无单位按 px。
const hgSVGUnit = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16 }; // CSS 绝对单位到 px。
const hgSVGViewBoxNumber = new RegExp(`^${hgSVGNumber}$`); // viewBox 坐标和边长不接受单位。

/** 同时检查原头声明和解码器实际返回的宽高；不接受空画布。 */
export function hgCheckDecodeSize(hgSize) {
  if (!hgSize?.every((hgEdge) => Number.isFinite(hgEdge) && hgEdge > 0)) {
    throw new Error("无法读取图片尺寸，请检查原图或另存为 JPEG、PNG、WebP 后重试。");
  }
  if (hgSize[0] * hgSize[1] > hgDecodePixelLimit || Math.max(...hgSize) > 65535) {
    throw new Error("原图分辨率过高（最多 4000 万像素），请先缩小原图。");
  }
  return hgSize;
}

/** 读取单层 ISO BMFF box，只在边界以内前进，不在编码像素中搜索尺寸标记。 */
function* hgReadAVIFBoxes(hgView, hgStart, hgEnd) {
  for (let hgOffset = hgStart; hgOffset + 8 <= hgEnd && hgOffset + 8 <= hgView.byteLength;) {
    const hgSize32 = hgView.getUint32(hgOffset); // 普通 32 位 box 长度，1 表示扩展长度，0 表示到容器尾。
    const hgHeader = hgSize32 === 1 ? 16 : 8; // 单 box 的固定头部字节数。
    if (hgOffset + hgHeader > hgEnd || hgOffset + hgHeader > hgView.byteLength) return;
    const hgSize = hgSize32 === 0 ? hgEnd - hgOffset
      : hgSize32 === 1 ? Number(hgView.getBigUint64(hgOffset + 8)) : hgSize32;
    if (hgSize < hgHeader || hgSize > hgEnd - hgOffset || hgOffset + hgSize > hgView.byteLength) return;
    yield { type: hgView.getUint32(hgOffset + 4), payload: hgOffset + hgHeader, end: hgOffset + hgSize };
    hgOffset += hgSize;
  }
}

/** 静态 AVIF：先验文件品牌，再按 meta/iprp/ipco 检查各 ispe 图像/分片尺寸。 */
export function hgReadAVIFSize(hgView, hgFileSize) {
  const hgTop = hgReadAVIFBoxes(hgView, 0, hgFileSize); // 只遍历已经读入的有界文件头。
  const hgFtyp = hgTop.next().value; // 文件类型必须位于首个 box。
  if (hgFtyp?.type !== 0x66747970 || hgFtyp.end - hgFtyp.payload < 8) return undefined; // ftyp
  const hgBrands = new Set([hgView.getUint32(hgFtyp.payload)]); // 主品牌及兼容品牌，不读取 minor version。
  for (let hgOffset = hgFtyp.payload + 8; hgOffset + 4 <= hgFtyp.end; hgOffset += 4) {
    hgBrands.add(hgView.getUint32(hgOffset));
  }
  if (!hgBrands.has(0x61766966) || hgBrands.has(0x61766973)) {
    throw new Error("请选择有效的静态 AVIF 图片，暂不支持 AVIF 动图。");
  }
  for (const hgMeta of hgTop) {
    if (hgMeta.type !== 0x6d657461) continue; // meta，跳过 FullBox 的版本和标志。
    let hgSize; // 首个属性尺寸作为成功标记；每个尺寸都必须通过预算校验。
    for (const hgProps of hgReadAVIFBoxes(hgView, hgMeta.payload + 4, hgMeta.end)) {
      if (hgProps.type !== 0x69707270) continue; // iprp
      for (const hgContainer of hgReadAVIFBoxes(hgView, hgProps.payload, hgProps.end)) {
        if (hgContainer.type !== 0x6970636f) continue; // ipco
        for (const hgItem of hgReadAVIFBoxes(hgView, hgContainer.payload, hgContainer.end)) {
          if (hgItem.type !== 0x69737065) continue; // ispe
          if (hgItem.end - hgItem.payload !== 12 || hgView.getUint32(hgItem.payload) !== 0) return undefined;
          const hgExtent = hgCheckDecodeSize([hgView.getUint32(hgItem.payload + 4), hgView.getUint32(hgItem.payload + 8)]);
          hgSize ??= hgExtent;
        }
      }
    }
    return hgSize;
  }
  return undefined;
}

/** 绝对长度换成像素；百分比或省略尺寸交给 viewBox 决定比例。 */
function hgSVGLengthPx(hgValue) {
  const hgMatch = hgSVGLength.exec(hgValue?.trim() ?? ""); // 不把未知单位当作像素。
  return hgMatch ? Number(hgMatch[1]) * hgSVGUnit[hgMatch[2]?.toLowerCase() ?? "px"] : undefined;
}

/** SVG 仅解析为离线 XML 并交给浏览器图片解码；不插入页面 DOM，也不上传此 SVG。 */
export async function hgPrepareSVGImage(hgFile, hgMaxEdge, hgSignal) {
  if (typeof DOMParser !== "function" || typeof Image !== "function") {
    throw new Error("当前浏览器不支持 SVG 图片编辑。");
  }
  if (hgFile.size > hgSVGMaxBytes) throw new Error("SVG 原图不能超过 1 MiB。");
  const hgText = await hgFile.text(); // Blob 文本为 UTF-8，不读取任何本地或远程引用。
  hgSignal?.throwIfAborted();
  if (/<!DOCTYPE/i.test(hgText)) throw new Error("SVG 不支持文档类型声明。");
  const hgDocument = new DOMParser().parseFromString(hgText, "image/svg+xml"); // 独立解析文档，不允许挂载节点。
  const hgRoot = hgDocument.documentElement; // 解析错误、伪造 MIME 或非 SVG 根节点均拒绝。
  if (hgRoot?.localName !== "svg" || hgRoot.namespaceURI !== hgSVGNSText ||
      hgDocument.getElementsByTagNameNS("http://www.mozilla.org/newlayout/xml/parsererror.xml", "parsererror").length) {
    throw new Error("请选择有效的 SVG 图片。");
  }
  const hgViewBox = hgRoot.getAttribute("viewBox")?.trim().split(/[\s,]+/); // 四个坐标/尺寸分量，可省略。
  const hgViewWidth = Number(hgViewBox?.[2]); // 用户坐标系宽度，不是位图像素数。
  const hgViewHeight = Number(hgViewBox?.[3]); // 用户坐标系高度，不是位图像素数。
  const hgRatio = hgViewBox?.length === 4 && hgViewBox.every((hgPart) => hgSVGViewBoxNumber.test(hgPart) && Number.isFinite(Number(hgPart))) &&
    hgViewWidth > 0 && hgViewHeight > 0 ? hgViewWidth / hgViewHeight : 0;
  let hgWidth = hgSVGLengthPx(hgRoot.getAttribute("width")); // SVG 声明的固有宽度，缺省用视口比例推导。
  let hgHeight = hgSVGLengthPx(hgRoot.getAttribute("height")); // SVG 声明的固有高度，缺省用视口比例推导。
  if (hgRatio > 0) {
    hgWidth ??= hgHeight === undefined ? Math.min(hgMaxEdge, hgMaxEdge * hgRatio) : hgHeight * hgRatio;
    hgHeight ??= hgWidth / hgRatio;
  }
  hgCheckDecodeSize([hgWidth, hgHeight]);
  // 保留已有 viewBox 或绝对尺寸；只固化缺省视口，避免仅有 viewBox 的 SVG 无法绘制。
  for (const [hgAxis, hgPixels] of [["width", hgWidth], ["height", hgHeight]]) {
    hgRoot.setAttribute(hgAxis, String(hgPixels));
    hgRoot.style.setProperty(hgAxis, `${hgPixels}px`, "important");
  }
  return new Blob([new XMLSerializer().serializeToString(hgRoot)], { type: "image/svg+xml" });
}

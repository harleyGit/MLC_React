import UTIF from "utif";
import { hgCheckScanImageSize } from "./hg_scan_image.js";
import { hgCodecPNG, hgServeScanCodec } from "./hg_scan_codec_worker.js";

// 只将主 IFD 中确实使用的整数交给 UTIF；EXIF、SubIFD、ICC 和其他递归结构不进入库。
const hgTIFFFields = new Set([256, 257, 258, 259, 262, 266, 273, 274, 277, 278, 279, 284, 292, 293, 317, 338, 339]);

/** 经典 TIFF 主链有界枚举；只接受已覆盖的条带组织，拒绝把缩略图误认作完整文件。 */
function hgReadTIFF(bytes) {
  const view = new DataView(bytes);
  const order = view.getUint16(0);
  const little = order === 0x4949;
  const word = (at) => view.getUint16(at, little);
  const long = (at) => view.getUint32(at, little);
  if ((!little && order !== 0x4d4d) || word(2) !== 42) throw new Error("只支持经典 TIFF；请先转换 BigTIFF 或其他容器。");
  const seen = new Set();
  const pages = [];
  let entries = 0;
  for (let offset = long(4); offset;) {
    if (pages.length >= 1000 || seen.has(offset) || offset < 8 || offset + 2 > view.byteLength) {
      throw new Error("TIFF 页链损坏或超过 1000 页。");
    }
    seen.add(offset);
    const count = word(offset);
    const end = offset + 2 + count * 12;
    if (!count || count > 1024 || end + 4 > view.byteLength) throw new Error("TIFF 页目录不完整。");
    const tags = {};
    let unsupported = false;
    for (let at = offset + 2; at < end; at += 12) {
      const tag = word(at);
      // NewSubfileType 的多页位可用；缩略图、蒙版、拼块和色彩配置需独立适配。
      if ((tag === 254 && ![0, 2].includes(long(at + 8))) || [322, 330, 34675].includes(tag)) unsupported = true;
      if (!hgTIFFFields.has(tag)) continue;
      const type = word(at + 2);
      const length = long(at + 4);
      const stride = type === 3 ? 2 : 4;
      const fieldBytes = length * stride;
      const first = fieldBytes <= 4 ? at + 8 : long(at + 8);
      entries += length;
      if (![3, 4].includes(type) || !length || length > 8192 || entries > 65_536 ||
          first + fieldBytes > view.byteLength || tags[`t${tag}`]) {
        throw new Error("TIFF 标记损坏或超过读取预算。");
      }
      tags[`t${tag}`] = Array.from({ length }, (_, index) => (type === 3 ? word : long)(first + index * stride));
    }
    const width = tags.t256?.[0];
    const height = tags.t257?.[0];
    const orientation = tags.t274?.[0] ?? 1;
    let decodable = !unsupported && hgTIFFLayout(tags, width, height, view.byteLength) && orientation >= 1 && orientation <= 8;
    try {
      hgCheckScanImageSize(width, height);
    } catch {
      decodable = false;
    }
    pages.push({ tags, width: orientation >= 5 ? height : width, height: orientation >= 5 ? width : height, decodable });
    offset = long(end);
  }
  if (!pages.length) throw new Error("TIFF 没有可枚举的页面。");
  return pages;
}

/** 限制像素、通道和条带组合；不向 UTIF 交付无界 inflate 或设备专用 RAW 数据。 */
function hgTIFFLayout(tags, width, height, size) {
  const channels = tags.t277?.[0] ?? 1;
  const bits = tags.t258 ?? [1];
  const compression = tags.t259?.[0] ?? 1;
  const photo = tags.t262?.[0];
  const strips = tags.t273;
  const lengths = tags.t279;
  const rows = Math.min(tags.t278?.[0] ?? height, height);
  const rowBytes = Math.ceil(width * channels * bits[0] / 8);
  const grayscale = channels === 1 && [0, 1].includes(photo) && [1, 8].includes(bits[0]);
  const rgb = [3, 4].includes(channels) && photo === 2 && bits[0] === 8;
  return (grayscale || rgb) && bits.length === channels && bits.every((bit) => bit === bits[0]) &&
    (tags.t284?.[0] ?? 1) === 1 && (tags.t339 ?? [1]).every((format) => format === 1) &&
    [1, 3, 4, 5, 32773].includes(compression) && (![3, 4].includes(compression) || bits[0] === 1) &&
    (compression !== 3 || !tags.t292?.[0]) && (compression !== 4 || !tags.t293?.[0]) &&
    (tags.t317?.[0] ?? 1) === 1 && rows > 0 && strips?.length === Math.ceil(height / rows) &&
    lengths?.length === strips.length && strips.every((offset, index) => {
      const length = lengths[index];
      const expected = Math.min(rows, height - index * rows) * rowBytes;
      return offset >= 8 && length > 0 && offset + length <= size && (compression !== 1 || length === expected);
    });
}

async function hgDecodeTIFF(file, number) {
  const bytes = await file.arrayBuffer();
  const page = hgReadTIFF(bytes)[number - 1];
  if (!page?.decodable) throw new Error("所选 TIFF 页超限，或条带/压缩/色彩配置不受支持。");
  const { tags } = page;
  UTIF.decodeImage(bytes, tags);
  if (!tags.data?.length) throw new Error("TIFF 页未生成像素。");
  return hgCodecPNG(UTIF.toRGBA8(tags), tags.width, tags.height, tags.t274?.[0] ?? 1);
}

hgServeScanCodec({
  inspect: async (file) => hgReadTIFF(await file.arrayBuffer()).map(({ width, height, decodable }) => ({ width, height, decodable })),
  decode: hgDecodeTIFF,
  selfCheck: async () => {
    const bytes = new Uint8Array(16 * 16 * 4);
    bytes.fill(255);
    const png = await hgDecodeTIFF(new Blob([UTIF.encodeImage(bytes.buffer, 16, 16)]), 1);
    const bitmap = await createImageBitmap(png);
    const valid = bitmap.width === 16 && bitmap.height === 16;
    bitmap.close();
    if (!valid) throw new Error("TIFF 扩展自检尺寸不一致。");
  },
});

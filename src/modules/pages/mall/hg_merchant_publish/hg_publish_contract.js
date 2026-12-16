import { hgEmptyPrivateSpecs } from "../hg_commerce_publish_attributes.js";
import {
  hgAttributeLabel,
  hgPhysicalType,
  hgSkuKey,
} from "../hg_commerce_sku.js";

export const hgDetailImageAltLimit = 500; // 详情区块图片说明的字符上限，与 Go 校验一致。

export const hgPublishSections = [
  "经营类目",
  "基础资料",
  "轮播主图",
  "类目属性",
  "SKU、价格和库存",
  "详情装修",
  "配送与售后",
  "预览与审核",
];
export const hgMediaSections = [
  {
    field: "media",
    purpose: "product_main",
    editor: "commerce_gallery",
    limit: 10,
    label: "轮播主图",
    note: "首图作为封面。推荐 1600px，保留原图比例，也可裁剪、补白、旋转和排序。",
  },
  {
    field: "skuMedia",
    purpose: "product_sku",
    editor: "commerce_specs",
    limit: 40,
    label: "规格图片",
    note: "在 SKU 区选择对应的独立图片或规格值图。",
  },
  {
    field: "detailMedia",
    purpose: "product_detail",
    editor: "commerce_detail",
    limit: 50,
    label: "详情长图",
    note: "详情长图保持原比例，可在装修块里引用。超长图片可分段。",
  },
];

const hgDraftSections = Object.freeze({
  category: ["type", "category"],
  basic: [
    "title",
    "subtitle",
    "merchantCode",
    "sellingPointsText",
    "keywordsText",
  ],
  media: [
    "media",
    "skuMedia",
    "detailMedia",
    "galleryAlt",
    "videoSubmissionId",
  ],
  attributes: ["selections"],
  skus: ["edits", "customSpecs", "defaultSkuKey", "specImages"],
  description: ["description", "document"],
  delivery: ["dispatchRegion", "dispatchDays", "weightGram", "afterSales"],
});

/** 新工作稿只在一个地方初始化；保留商家对已填不完整内容的控制。 */
export function hgNewPublishDraft() {
  return {
    type: hgPhysicalType,
    category: "",
    title: "",
    subtitle: "",
    description: "",
    media: [],
    skuMedia: [],
    detailMedia: [],
    selections: {},
    edits: {},
    customSpecs: hgEmptyPrivateSpecs(),
    merchantCode: "",
    sellingPointsText: "",
    keywordsText: "",
    galleryAlt: {},
    specImages: [],
    defaultSkuKey: "",
    document: { schemaVersion: 1, gap: 0, blocks: [] },
    dispatchRegion: "",
    dispatchDays: "",
    weightGram: "",
    afterSales: "",
    videoSubmissionId: "",
  };
}

export function hgPublishMedia(hgDraft) {
  return hgMediaSections.flatMap(({ field }) => hgDraft[field]); // 统一查找素材，不用数组索引作为引用。
}

/** 主图从相册移除时，仍在使用的素材继续支撑原来的业务引用。 */
export function hgPublishImageReferences(hgDraft) {
  return {
    sku: new Set([
      ...Object.values(hgDraft.edits).map(({ imageKey }) => imageKey).filter(Boolean),
      ...hgDraft.specImages.map(({ imageURL }) => imageURL),
    ]),
    detail: new Set([
      ...Object.values(hgDraft.selections).flat(),
      ...hgDraft.document.blocks.flatMap(({ props = {} }) =>
        props.imageURLs || (props.imageURL ? [props.imageURL] : [])),
    ]),
  };
}

export function hgPublishLines(hgValue) {
  return hgValue
    .split("\n")
    .map((hgLine) => hgLine.trim())
    .filter(Boolean);
}

/** 将暂存、商品草稿和本地预览隔离，服务端工作稿只保留已上传资产。 */
export function hgPublishWorkspaceSnapshot(hgState, hgUploaded = []) {
  const { hgDraft, hgTemplate, hgBatch, hgWorkspaceTemplate } = hgState; // 恢复旧规则时，显式接受新规则前继续保存原版本标识。
  const hgReady = new Map(hgUploaded.map(({ key, url }) => [key, url]));
  const hgAssets = Object.fromEntries(
    hgMediaSections.map(({ field }) => [
      field,
      hgDraft[field]
        .map(({ key, url, name }) => ({
          key,
          url: hgReady.get(key) || url,
          name,
        }))
        .filter(({ url }) => url),
    ])
  );
  return {
    schemaVersion: 1,
    draft: { ...hgDraft, ...hgAssets },
    batch: hgBatch,
    templateVersion:
      hgWorkspaceTemplate?.templateVersion ?? hgTemplate?.templateVersion ?? 0,
    templateFingerprint:
      hgWorkspaceTemplate?.templateFingerprint ??
      hgTemplate?.templateFingerprint ??
      "",
  };
}

/** 将快照拆为有界业务段；Go 分段保存时整体覆盖同名的段。 */
export function hgWorkspaceSections(hgSnapshot) {
  const { draft, batch, schemaVersion, templateVersion, templateFingerprint } =
    hgSnapshot;
  return Object.fromEntries(
    Object.entries(hgDraftSections).map(([hgSection, hgFields]) => [
      hgSection,
      {
        ...Object.fromEntries(hgFields.map((hgKey) => [hgKey, draft[hgKey]])),
        ...(hgSection === "category"
          ? { schemaVersion, templateVersion, templateFingerprint }
          : {}),
        ...(hgSection === "skus" ? { batch } : {}),
      },
    ])
  );
}

/** MySQL JSON 可能重排对象键；仅属性值和数组顺序变化才算编辑。 */
export function hgWorkspaceSectionDigest(hgSection) {
  return JSON.stringify(hgSection, (_hgKey, hgValue) => {
    if (!hgValue || typeof hgValue !== "object" || Array.isArray(hgValue))
      return hgValue;
    return Object.fromEntries(
      Object.keys(hgValue)
        .sort()
        .map((hgField) => [hgField, hgValue[hgField]])
    );
  });
}

/** 兼容已保存的一整份旧表单，增量段只覆盖自己负责的白名单字段。 */
export function hgReadWorkspaceForm(hgSections) {
  const hgCategory = hgSections?.category; // 新格式用类目段标识工作稿协议；旧格式用整个表单。
  const hgLegacy = hgSections?.form;
  if (hgCategory?.schemaVersion !== 1 && hgLegacy?.schemaVersion !== 1)
    return null;
  const hgDraft = { ...hgNewPublishDraft(), ...hgLegacy?.draft };
  for (const [hgSection, hgFields] of Object.entries(hgDraftSections)) {
    for (const hgKey of hgFields) {
      if (Object.hasOwn(hgSections[hgSection] || {}, hgKey))
        hgDraft[hgKey] = hgSections[hgSection][hgKey];
    }
  }
  return {
    draft: hgDraft,
    schemaVersion: 1,
    batch: hgSections.skus?.batch || hgLegacy?.batch,
    templateVersion: hgCategory?.templateVersion ?? hgLegacy?.templateVersion,
    templateFingerprint:
      hgCategory?.templateFingerprint ?? hgLegacy?.templateFingerprint ?? "",
  };
}

/** 回填已保存内容与旧纯文本版本；图片 URL 在服务端写前始终重新校验归属。 */
export function hgRestorePublishPresentation(hgProduct) {
  const hgP = hgProduct.presentation ?? {};
  const hgGallery = hgProduct.imageURLs || [];
  const hgBlocks = hgP.document?.blocks || [];
  const hgDetail = new Set(
    [
      ...(hgProduct.attributeDisplay || []).filter(({ media }) => media).flatMap(({ values }) => values),
      ...hgBlocks.flatMap(({ props = {} }) => [
        ...(props.imageURLs || []),
        ...(props.imageURL ? [props.imageURL] : []),
      ]),
    ]
  );
  const hgSku = new Set(
    [
      ...(hgP.specImages || []).map(({ imageURL }) => imageURL),
      ...(hgProduct.skus || []).map(({ imageURL }) => imageURL),
    ].filter(Boolean)
  );
  const hgAsAssets = (hgURLs) => [...hgURLs].map((url) => ({ key: url, url }));
  const hgDelivery = hgP.delivery || {};
  return {
    media: hgAsAssets(hgGallery),
    detailMedia: hgAsAssets(
      [...hgDetail].filter((hgURL) => !hgGallery.includes(hgURL))
    ),
    skuMedia: hgAsAssets(
      [...hgSku].filter(
        (hgURL) => !hgGallery.includes(hgURL) && !hgDetail.has(hgURL)
      )
    ),
    merchantCode: hgP.merchantCode || "",
    sellingPointsText: (hgP.sellingPoints || []).join("\n"),
    keywordsText: (hgP.keywords || []).join("\n"),
    galleryAlt: hgP.galleryAlt || {},
    specImages: hgP.specImages || [],
    defaultSkuKey: hgP.defaultSpec?.length ? hgSkuKey(hgP.defaultSpec) : "",
    document: hgP.document || { schemaVersion: 1, gap: 0, blocks: [] },
    dispatchRegion: hgDelivery.dispatchRegion || "",
    dispatchDays: hgDelivery.dispatchDays
      ? String(hgDelivery.dispatchDays)
      : "",
    weightGram: hgDelivery.weightGram ? String(hgDelivery.weightGram) : "",
    afterSales: hgP.afterSales || "",
    videoSubmissionId: hgP.videoSubmissionId || "",
  };
}

/** 发布数据把本地稳定素材键转换成已上传 URL；预览复用同一结构，以素材键为准。 */
export function hgPublishPresentation(
  hgDraft,
  hgURLs,
  hgDefaultSpec,
  hgSalePairs
) {
  const hgDocument = hgDraft.document;
  const hgGalleryAlt = Object.fromEntries(
    hgDraft.media.flatMap(({ key }) => {
      const hgAlt = hgDraft.galleryAlt[key]?.trim();
      return hgAlt && hgURLs.has(key) ? [[hgURLs.get(key), hgAlt]] : [];
    })
  );
  const hgSpecImages = hgDraft.specImages.flatMap(
    ({ attributeId, valueId, imageURL }) =>
      hgSalePairs.has(hgSkuKey([{ attributeId, valueId }])) &&
      hgURLs.has(imageURL)
        ? [{ attributeId, valueId, imageURL: hgURLs.get(imageURL) }]
        : []
  );
  return {
    schemaVersion: 1,
    merchantCode: hgDraft.merchantCode.trim(),
    sellingPoints: hgPublishLines(hgDraft.sellingPointsText),
    keywords: hgPublishLines(hgDraft.keywordsText),
    galleryAlt: hgGalleryAlt,
    specImages: hgSpecImages,
    ...(hgDefaultSpec?.length ? { defaultSpec: hgDefaultSpec } : {}),
    ...(hgDraft.type === hgPhysicalType
      ? {
          delivery: {
            dispatchRegion: hgDraft.dispatchRegion.trim(),
            dispatchDays: Number(hgDraft.dispatchDays),
            weightGram: Number(hgDraft.weightGram || 0),
          },
        }
      : {}),
    afterSales: hgDraft.afterSales.trim(),
    ...(hgDraft.videoSubmissionId.trim()
      ? { videoSubmissionId: hgDraft.videoSubmissionId.trim() }
      : {}),
    ...(hgDocument.blocks.length
      ? {
          document: {
            ...hgDocument,
            blocks: hgDocument.blocks.map(({ blockId, type, props }) => ({
              blockId,
              type,
              props: {
                ...props,
                ...(typeof props.alt === "string" ? { alt: props.alt.trim() } : {}),
                ...(props.imageURL !== undefined
                  ? { imageURL: hgURLs.get(props.imageURL) || "" }
                  : {}),
                ...(props.imageURLs !== undefined
                  ? {
                      imageURLs: props.imageURLs
                        .map((hgKey) => hgURLs.get(hgKey))
                        .filter(Boolean),
                    }
                  : {}),
              },
            })),
          },
        }
      : {}),
  };
}

/** 展示参数由当前动态属性推导；声明隐藏的值不进入买家预览。 */
export function hgPreviewAttributeDisplay(hgFields, hgSelections) {
  return hgFields
    .filter((hgField) => hgField.kind !== "sale" && !hgField.hiddenInDetail)
    .flatMap((hgField) => {
      const hgValues = (hgSelections[hgField.attributeId] || []).filter(
        (hgValue) => hgValue.trim()
      );
      if (!hgValues.length) return [];
      const hgMedia = hgField.inputType === "media";
      return [
        {
          name: hgField.name,
          group: hgField.displayGroup,
          media: hgMedia,
          values: hgMedia
            ? hgValues
            : hgValues.map((hgValue) => hgAttributeLabel(hgField, hgValue)),
          unit: hgField.inputType !== "measurement" ? hgField.unit : "",
        },
      ];
    });
}

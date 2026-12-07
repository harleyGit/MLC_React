/**
 * @typedef {object} HGSelectedImage
 * @property {string} key 必填，稳定的选择键；重排时不变。
 * @property {File} [file] 已按场景导出的文件，服务端历史图片无此字段。
 * @property {File} [originalFile] 本地重新编辑使用的原始图；从不上传给旧业务接口。
 * @property {string} [preview] 本地页面拥有的 blob URL，缺省由选择器预览。
 * @property {string} [url] 已授权可绑定的服务端地址；未上传时为空，不可填写 blob。
 * @property {string} [name] 图片的可读名称；缺省使用 File.name 或位置。
 * @property {import("../../components/hg_image_crop/hg_image_processing.js").HGImageTransform} [transform] 原图变换，历史图片无此字段。
 * @property {number} [width] 实际输出宽度，单位 px；历史图片未知时省略。
 * @property {number} [height] 实际输出高度，单位 px；历史图片未知时省略。
 * @property {number} [part] 长图切片序号（从 1 开始）；普通图省略。
 */

/** 按稳定键管理跨子页/发布步骤使用的预览；只回收当前页面创建的 blob URL。 */
export function hgApplyImagePreviews(hgPrevious, hgNext) {
  const hgByKey = new Map(hgPrevious.map((hgItem) => [hgItem.key, hgItem])); // 只在同一张图未改文件时复用 URL。
  const hgKept = new Set();
  const hgImages = hgNext.map((hgItem) => {
    const hgOld = hgByKey.get(hgItem.key);
    if (hgItem.file === hgOld?.file && hgOld?.preview) {
      hgKept.add(hgOld.preview);
      return { ...hgItem, preview: hgOld.preview };
    }
    return hgItem.file ? { ...hgItem, preview: URL.createObjectURL(hgItem.file) } : hgItem;
  });
  for (const hgItem of hgPrevious) {
    if (hgItem.preview && !hgKept.has(hgItem.preview)) URL.revokeObjectURL(hgItem.preview);
  }
  return hgImages;
}

/** 调度已有业务上传：有界串行、保序、不重传已成功项，没有幂等保证时不盲目自动重试。 */
export async function hgUploadSelectedImages(hgImages, hgUpload, hgSignal, hgOnUploaded) {
  const hgResult = [...hgImages];
  let hgDone = hgResult.filter((hgItem) => hgItem.url).length;
  for (let hgIndex = 0; hgIndex < hgResult.length; hgIndex += 1) {
    hgSignal?.throwIfAborted();
    const hgItem = hgResult[hgIndex];
    if (hgItem.url) continue;
    if (!hgItem.file) throw new Error("选中的图片没有可上传的文件，请重新选择。");
    const hgResponse = await hgUpload(hgItem.file, hgSignal);
    if (typeof hgResponse?.imageURL !== "string" || !hgResponse.imageURL) {
      throw new Error("图片上传未返回有效地址，请核对未绑定图片后重试。");
    }
    hgResult[hgIndex] = { ...hgItem, url: hgResponse.imageURL };
    // 已返回 URL 先归入草稿，即使此刻取消也不能丢弃已成功一张的结果。
    hgOnUploaded?.([...hgResult], ++hgDone, hgResponse.imageURL);
  }
  hgSignal?.throwIfAborted();
  return hgResult;
}

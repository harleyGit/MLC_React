import HGMallVM from "../hg_mall_vm.js";

/** 类目模板工作台使用现有商城签名客户端；取消信号跟随当前路由、搜索或预览。 */
export default class HGCommerceCategoryTemplateVM {
  static hgRequest(hgMethod, hgKey, hgParams, signal) {
    return HGMallVM.request(hgMethod, hgKey, hgParams, { businessEnvelope: true, signal });
  }

  static async hgLoad(categoryId, productType, hgSignal) {
    const hgEditor = await this.hgRequest("get", "COMMERCE_ADMIN_TEMPLATE", { categoryId, productType, view: "editor" }, hgSignal);
    if (hgEditor?.path?.at(-1)?.categoryId !== categoryId || !Array.isArray(hgEditor.inherited) ||
      !/^[0-9a-f]{64}$/.test(hgEditor.publishedFingerprint) ||
      !this.hgMatches(hgEditor.latest, categoryId, productType) ||
      (hgEditor.published && !this.hgMatches(hgEditor.published, categoryId, productType))) {
      throw new Error("模板工作台响应不完整，请检查服务版本后重试。");
    }
    return hgEditor;
  }

  static hgMatches(hgTemplate, hgCategory, hgType) {
    return hgTemplate?.categoryId === hgCategory && hgTemplate.productType === hgType &&
      Number.isInteger(hgTemplate.templateVersion) && Array.isArray(hgTemplate.attributes);
  }

  static hgSave(hgBody, hgSignal) {
    return this.hgRequest("post", "COMMERCE_ADMIN_TEMPLATE", hgBody, hgSignal);
  }

  static hgValidate(hgBody, hgSignal) {
    return this.hgRequest("post", "COMMERCE_ADMIN_TEMPLATE_VALIDATE", hgBody, hgSignal);
  }

  static hgPublish({ categoryId, productType, templateVersion, draftRevision }, expectedPublishedFingerprint, hgSignal) {
    return this.hgRequest("post", "COMMERCE_ADMIN_TEMPLATE_PUBLISH",
      { categoryId, productType, expectedVersion: templateVersion, expectedRevision: draftRevision || 0, expectedPublishedFingerprint }, hgSignal);
  }

  static hgHistory(categoryId, productType, hgBefore, hgSignal) {
    return this.hgRequest("get", "COMMERCE_ADMIN_TEMPLATE_HISTORY",
      { categoryId, productType, ...(hgBefore ? { before: hgBefore } : {}) }, hgSignal);
  }

  static hgVersion(categoryId, productType, version, hgSignal) {
    return this.hgRequest("get", "COMMERCE_ADMIN_TEMPLATE", { categoryId, productType, version }, hgSignal);
  }

  static hgAttributes(hgCursor, hgSearch, hgSignal) {
    return this.hgRequest("get", "COMMERCE_ATTRIBUTES", { cursor: hgCursor, keyword: hgSearch, enabled: "true" }, hgSignal);
  }

  static hgAttribute(attributeId, hgSignal) {
    return this.hgRequest("get", "COMMERCE_ATTRIBUTE_DETAIL", { attributeId }, hgSignal);
  }
}

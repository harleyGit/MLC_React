import HGMallVM from "./hg_mall_vm.js";

export const HG_UNUSED_IMAGE_PAGE_SIZE = 20; // 服务端未使用商品图管理视图的单页上限，也用于旧版列表分页。
const hgLegacyUnusedImageCursor = "legacy:"; // 前端为旧版 URL 列表生成的分页位置，不能传给服务端。

/** 生产 CNY 商品独立协议；不复用 M币价格或 debug 沙箱请求。 */
export default class HGCommerceVM {
  static hgRequest(method, key, params) {
    return HGMallVM.request(method, key, params);
  }
  /** 模板管理协商稳定业务码，不改变其它商城读接口的默认协议。 */
  static hgTemplateRequest(method, key, params) {
    return HGMallVM.request(method, key, params, { businessEnvelope: true });
  }
  static categories() {
    return this.hgRequest("get", "COMMERCE_CATEGORIES");
  }
  static adminCategories(parentId = "") {
    return this.hgRequest(
      "get",
      "COMMERCE_ADMIN_CATEGORIES",
      parentId ? { parentId } : undefined
    );
  }
  /** 管理树通过有界页读取全部启用类目；最多 2,000 个节点，超出时提示而不是静默截断。 */
  static async adminCategoryTree() {
    const hgNodes = []; // 本次管理视图的平铺树节点，最大 2,000。
    let hgCursor = ""; // 首次无游标，后续使用服务端末行 ID。
    for (let hgPage = 0; hgPage < 10; hgPage += 1) {
      const hgResult = await this.hgRequest(
        "get",
        "COMMERCE_ADMIN_CATEGORIES",
        { view: "page", cursor: hgCursor }
      );
      hgNodes.push(...hgResult.list);
      if (!hgResult.nextCursor) return hgNodes;
      hgCursor = hgResult.nextCursor;
    }
    throw new Error("当前类目超过管理树加载上限，请联系平台维护人员");
  }
  /** 已登录买家读取根类目或指定父类目下的直属子类目，不依赖审核员权限。 */
  static publicCategories(parentId = "") {
    return this.hgRequest(
      "get",
      "COMMERCE_PUBLIC_CATEGORIES",
      parentId ? { parentId } : undefined
    );
  }
  /** 发布页复用公开类目 URL 的叶子视图；空 cursor 为首屏。 */
  static publishCategories(cursor = "") {
    return this.hgRequest("get", "COMMERCE_PUBLIC_CATEGORIES", {
      view: "publish",
      ...(cursor ? { cursor } : {}),
    });
  }
  /** version 缺省读取当前继承结果；编辑旧稿时指定原始快照版本。 */
  static categoryTemplate(categoryId, productType, version) {
    return this.hgRequest("get", "COMMERCE_CATEGORY_TEMPLATE", {
      categoryId,
      productType,
      ...(version ? { version } : {}),
    });
  }
  static adminTemplate(categoryId, productType, version = 0) {
    return this.hgTemplateRequest("get", "COMMERCE_ADMIN_TEMPLATE", {
      categoryId,
      productType,
      ...(version ? { version } : {}),
    });
  }
  static templateHistory(categoryId, productType, before = 0) {
    return this.hgTemplateRequest("get", "COMMERCE_ADMIN_TEMPLATE_HISTORY", {
      categoryId,
      productType,
      ...(before ? { before } : {}),
    });
  }
  static validateTemplate(body) {
    return this.hgTemplateRequest(
      "post",
      "COMMERCE_ADMIN_TEMPLATE_VALIDATE",
      body
    );
  }
  /** 公共属性管理只调用已签名、需 IAM 的实际接口。 */
  static attributePage(
    cursor = "",
    keyword = "",
    enabled = false,
    hgFilters = {}
  ) {
    return this.hgRequest("get", "COMMERCE_ATTRIBUTES", {
      cursor,
      keyword,
      ...hgFilters,
      ...(enabled ? { enabled: "true" } : {}),
    });
  }
  static attributeDetail(attributeId) {
    return this.hgRequest("get", "COMMERCE_ATTRIBUTE_DETAIL", { attributeId });
  }
  /** 用现有字典读权限按游标查看当前直接引用。 */
  static attributeReferences(attributeId, cursor = "") {
    return this.hgRequest("get", "COMMERCE_ATTRIBUTE_DETAIL", {
      attributeId,
      view: "references",
      cursor,
    });
  }
  static attributeGroups() {
    return this.hgRequest("get", "COMMERCE_ATTRIBUTE_GROUPS");
  }
  static saveAttribute(body, editing) {
    return this.hgTemplateRequest(
      "post",
      editing ? "COMMERCE_ATTRIBUTE_EDIT" : "COMMERCE_ATTRIBUTES",
      body
    );
  }
  static deleteAttribute(attributeId, version) {
    return this.hgRequest("post", "COMMERCE_ATTRIBUTE_DELETE", {
      attributeId,
      version,
    });
  }
  /** 输入店铺业务 ID，不使用登录账号 ID 代替店铺；空名单和开放普通类目有不同协议。 */
  static shopCategoryPolicy(merchantId) {
    return this.hgRequest("get", "COMMERCE_SHOP_CATEGORY_POLICY", {
      merchantId,
    });
  }
  static saveShopCategoryPolicy(body) {
    return this.hgRequest("post", "COMMERCE_SHOP_CATEGORY_POLICY", body);
  }
  static saveTemplate(body) {
    return this.hgTemplateRequest("post", "COMMERCE_ADMIN_TEMPLATE", body);
  }
  static publishTemplate(categoryId, productType, expectedVersion) {
    return this.hgTemplateRequest("post", "COMMERCE_ADMIN_TEMPLATE_PUBLISH", {
      categoryId,
      productType,
      expectedVersion,
    });
  }
  static createCategory(body) {
    return this.hgRequest("post", "COMMERCE_CATEGORY_CREATE", body);
  }
  static unusedCategoryImages() {
    return this.hgRequest("get", "COMMERCE_CATEGORY_IMAGES_UNUSED");
  }
  static deleteCategoryImage(imageURL) {
    return this.hgRequest("post", "COMMERCE_CATEGORY_IMAGE_DELETE", {
      imageURL,
    });
  }
  /** 管理员类目图片直接传二进制；仍由现有请求层处理 JWT、签名和响应。 */
  static async uploadCategoryImage(file, signal) {
    const [{ default: hgNet }, { HGMANAGER_API }] = await Promise.all([
      import("../../net_handle/hg_net_manager_vm.jsx"),
      import("../../api/hg_api_constants.jsx"),
    ]);
    const hgExt = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    }[file.type]; // 仅允许后端支持的图片类型。
    if (!hgExt) throw new Error("类目图片只支持 JPG、PNG、WebP");
    return hgNet.post(
      `${HGMANAGER_API.COMMERCE_CATEGORY_IMAGE}?ext=${hgExt}`,
      file,
      {
        // API Guard 对原始二进制统一按空正文摘要验签；真实格式由 ext 与服务端图片魔数校验。
        headers: { "Content-Type": "application/octet-stream" },
        timeout: 60000,
        signal,
      }
    );
  }
  // 类目编辑以查询参数传原 ID，请求体 categoryId 为修改后的 ID。
  static editCategory(categoryId, body) {
    return this.hgPostWithQuery(
      "COMMERCE_CATEGORY_EDIT",
      categoryId,
      body,
      "categoryId"
    );
  }
  static deleteCategory(categoryId) {
    return this.hgRequest("post", "COMMERCE_CATEGORY_DELETE", { categoryId });
  }
  static mine(cursor = "") {
    return this.hgRequest("get", "COMMERCE_MINE", { cursor });
  }
  static mineDetail(productId) {
    return this.hgRequest("get", "COMMERCE_MINE_DETAIL", { productId });
  }
  static offers(productId) {
    return this.hgRequest("get", "COMMERCE_OFFERS", { productId });
  }
  static updateOffers(body) {
    return this.hgRequest("post", "COMMERCE_OFFERS", body);
  }
  static membershipPlans() {
    return this.hgRequest("get", "COMMERCE_MEMBERSHIP_PLANS");
  }
  static saveMembershipPlan(body) {
    return this.hgRequest("post", "COMMERCE_MEMBERSHIP_PLANS", body);
  }
  static cart() {
    return this.hgRequest("get", "COMMERCE_CART_ITEMS");
  }
  static setCart(productId, skuId, quantity, keepExisting = false) {
    return this.hgRequest("post", "COMMERCE_CART_ITEMS", {
      productId,
      skuId,
      quantity,
      ...(keepExisting ? { keepExisting } : {}),
    });
  }
  static myMemberships() {
    return this.hgRequest("get", "COMMERCE_MY_MEMBERSHIPS");
  }
  /** 正式结算完全独立于 debug 路径；客户端只能提交结算意图或订单号。 */
  static checkoutCapabilities() {
    return this.hgRequest("get", "COMMERCE_CHECKOUT_CAPABILITIES");
  }
  static checkoutPreview(body) {
    return this.hgRequest("post", "COMMERCE_CHECKOUT_PREVIEW", body);
  }
  static checkoutCreate(body) {
    return this.hgRequest("post", "COMMERCE_CHECKOUT_ORDERS", body);
  }
  static checkoutOrders(cursor = "") {
    return this.hgRequest("get", "COMMERCE_CHECKOUT_ORDERS", { cursor });
  }
  static checkoutDetail(orderId) {
    return this.hgRequest("get", "COMMERCE_CHECKOUT_DETAIL", { orderId });
  }
  static checkoutGroups(productId, skuId) {
    return this.hgRequest("get", "COMMERCE_CHECKOUT_GROUPS", {
      productId,
      skuId,
    });
  }
  static checkoutPayment(orderId) {
    return this.hgRequest("post", "COMMERCE_CHECKOUT_PAYMENT", { orderId });
  }
  static checkoutRefresh(orderId) {
    return this.hgRequest("post", "COMMERCE_CHECKOUT_REFRESH", { orderId });
  }
  static checkoutCancel(orderId) {
    return this.hgRequest("post", "COMMERCE_CHECKOUT_CANCEL", { orderId });
  }
  static checkoutRefund(orderId) {
    return this.hgRequest("post", "COMMERCE_CHECKOUT_REFUND", { orderId });
  }
  /** specs 缺省走普通列表；组合查询限定叶子类目和商品类型，并绑定到同一 SKU。 */
  static products(cursor = "", categoryId = "", specs = "", filterType = "") {
    return this.hgRequest("get", "COMMERCE_PRODUCTS", {
      cursor,
      ...(categoryId ? { categoryId } : {}),
      ...(specs ? { specs, filterType } : {}),
    });
  }
  static specFilters(categoryId) {
    return this.hgRequest("get", "COMMERCE_SPEC_FILTERS", { categoryId });
  }
  static detail(productId) {
    return this.hgRequest("get", "COMMERCE_DETAIL", { productId });
  }
  static summary(productId) {
    return this.hgRequest("get", "COMMERCE_DETAIL", {
      productId,
      view: "summary",
    });
  }
  /** 只读取版本仍公开时的详情装修，不误取路由切换期间的新版本。 */
  static presentation(productId, publishedVersion) {
    return this.hgRequest("get", "COMMERCE_DETAIL", {
      productId,
      publishedVersion,
      view: "content",
    });
  }
  static productVideo(productId, publishedVersion) {
    return this.hgRequest("get", "COMMERCE_DETAIL", {
      productId,
      publishedVersion,
      view: "video",
    });
  }
  static shopRecommendations(productId) {
    return this.hgRequest("get", "COMMERCE_PRODUCTS", {
      productId,
      view: "shop",
    });
  }
  static skuOptions(productId) {
    return this.hgRequest("get", "COMMERCE_SKU_OPTIONS", { productId });
  }
  static pending(cursor = "") {
    return this.hgRequest("get", "COMMERCE_PENDING", { cursor });
  }
  static pendingDetail(productId) {
    return this.hgRequest("get", "COMMERCE_PENDING_DETAIL", { productId });
  }
  static edit(productId, body) {
    return this.hgPostWithQuery("COMMERCE_EDIT", productId, body, "productId", {
      businessEnvelope: Boolean(body.templateVersion), // 结构化表单按业务码恢复过期模板；旧商品编辑协议不变。
    });
  }
  static submit(productId, expectedVersion) {
    return this.hgPublicationCommand("COMMERCE_SUBMIT", {
      productId,
      expectedVersion,
    });
  }
  static publish(productId, expectedVersion) {
    return this.hgPublicationCommand("COMMERCE_PUBLISH", {
      productId,
      expectedVersion,
    });
  }
  static hgPublicationCommand(hgKey, hgBody) {
    return HGMallVM.request("post", hgKey, hgBody, {
      businessEnvelope: true,
      headers: { "Idempotency-Key": `v-${hgBody.expectedVersion}` },
    });
  }
  static unpublish(productId, expectedVersion) {
    return this.hgRequest("post", "COMMERCE_UNPUBLISH", {
      productId,
      expectedVersion,
    });
  }
  static archive(productId, expectedVersion) {
    return this.hgRequest("post", "COMMERCE_ARCHIVE", {
      productId,
      expectedVersion,
    });
  }
  static review(productId, approve, reason = "", expectedVersion) {
    return this.hgRequest("post", "COMMERCE_REVIEW", {
      productId,
      approve,
      reason,
      ...(expectedVersion ? { expectedVersion } : {}),
    });
  }
  static ban(productId, reason) {
    return this.hgRequest("post", "COMMERCE_BAN", { productId, reason });
  }
  static unusedImages(hgWorkspace = false) {
    return this.hgRequest(
      "get",
      "COMMERCE_IMAGES_UNUSED",
      hgWorkspace ? { view: "workspace" } : undefined
    );
  }
  /** 优先读取服务端游标页；旧版只返回地址时，对工作台的有界列表在本地分页。 */
  static async unusedImagePage(cursor = "") {
    const hgIsLegacyPage = cursor.startsWith(hgLegacyUnusedImageCursor); // 本地分页位置仅用于切分旧版列表。
    if (!hgIsLegacyPage) {
      const hgPage = await this.hgRequest("get", "COMMERCE_IMAGES_UNUSED", { view: "page", cursor });
      if (Array.isArray(hgPage?.list) || !Array.isArray(hgPage?.imageURLs)) return hgPage;
      // 切换到旧版接口时，已有的服务端游标无法定位旧列表中的页。
      if (cursor) throw new Error("图片列表分页方式已变化，请刷新页面后重试。");
    }

    const hgLegacy = await this.unusedImages(true); // 旧版工作台最多返回 100 张，默认接口最多返回 20 张。
    if (!Array.isArray(hgLegacy?.imageURLs)) throw new Error("未使用商品图列表格式异常，请重试。");
    const hgStart = hgIsLegacyPage ? Number(cursor.slice(hgLegacyUnusedImageCursor.length)) : 0; // 首页从第一张开始。
    const hgEnd = hgStart + HG_UNUSED_IMAGE_PAGE_SIZE; // 切片末端不包含，用于判断是否还有下一页。
    const hgHasMore = hgEnd < hgLegacy.imageURLs.length; // 已有列表超出本页时才显示下一页。
    return {
      list: hgLegacy.imageURLs.slice(hgStart, hgEnd).map((imageURL) => ({ imageURL })), // 旧版没有图片编号和时间。
      hasMore: hgHasMore,
      nextCursor: hgHasMore ? `${hgLegacyUnusedImageCursor}${hgEnd}` : "",
    };
  }
  /** 原图 URL 只用于定位，由服务端核验归属并清理衍生图、原图和数据库记录。 */
  static deleteImage(imageURL) {
    return this.hgRequest("post", "COMMERCE_IMAGE_DELETE", { imageURL });
  }
  /** debug 交易使用同一 JWT/签名网络层；pre/prod 的真实支付不复用这些接口。 */
  static addresses() {
    return this.hgRequest("get", "PROFILE_ADDRESSES");
  }
  static stock(productId, skuCode) {
    return this.hgRequest("get", "COMMERCE_STOCK", { productId, skuCode });
  }
  static adjustStock(body) {
    return this.hgRequest("post", "COMMERCE_STOCK_ADJUST", body);
  }
  static quote(body) {
    return this.hgRequest("post", "COMMERCE_QUOTE", body);
  }
  static order(body) {
    return this.hgRequest("post", "COMMERCE_ORDER_CREATE", body);
  }
  static orders(cursor = "") {
    return this.hgRequest("get", "COMMERCE_ORDERS", { cursor });
  }
  static orderDetail(orderId) {
    return this.hgRequest("get", "COMMERCE_ORDER_DETAIL", { orderId });
  }
  static pay(orderId) {
    return this.hgRequest("post", "COMMERCE_ORDER_PAY", { orderId });
  }
  static cancel(orderId) {
    return this.hgRequest("post", "COMMERCE_ORDER_CANCEL", { orderId });
  }
  static refund(orderId) {
    return this.hgRequest("post", "COMMERCE_ORDER_REFUND", { orderId });
  }
  static sellerOrders(cursor = "") {
    return this.hgRequest("get", "COMMERCE_SELLER_ORDERS", { cursor });
  }
  static sellerDetail(orderId) {
    return this.hgRequest("get", "COMMERCE_SELLER_DETAIL", { orderId });
  }
  static ship(body) {
    return this.hgRequest("post", "COMMERCE_ORDER_SHIP", body);
  }
  static settle(orderId) {
    return this.hgRequest("post", "COMMERCE_SIM_SETTLE", { orderId });
  }
  static reconcile(orderId) {
    return this.hgRequest("get", "COMMERCE_SIM_RECONCILE", { orderId });
  }

  /** 创建草稿以独立请求头承载幂等键，失败后调用方必须重放同一正文和 key。 */
  static async create(body, requestId) {
    const [{ default: hgNet }, { HGMANAGER_API }] = await Promise.all([
      import("../../net_handle/hg_net_manager_vm.jsx"),
      import("../../api/hg_api_constants.jsx"),
    ]);
    return hgNet.post(HGMANAGER_API.COMMERCE_CREATE, body, {
      headers: { "Idempotency-Key": requestId },
      businessEnvelope: Boolean(body.templateVersion), // 仅结构化表单区分模板变更与其它 409。
    });
  }

  /** 原始 ID 放入服务端要求的查询参数；商品默认 productId，类目编辑显式使用 categoryId。 */
  static async hgPostWithQuery(
    key,
    id,
    body,
    queryKey = "productId",
    hgOptions
  ) {
    const [{ default: hgNet }, { HGMANAGER_API }] = await Promise.all([
      import("../../net_handle/hg_net_manager_vm.jsx"),
      import("../../api/hg_api_constants.jsx"),
    ]);
    return hgNet.post(
      `${HGMANAGER_API[key]}?${queryKey}=${encodeURIComponent(id)}`,
      body,
      hgOptions
    );
  }

  /** 不完整数据与已保存待审快照分离；编辑入口始终签名商品 ID。 */
  static publishWorkspace(hgProductID = "") {
    return this.hgTemplateRequest(
      "get",
      hgProductID ? "COMMERCE_EDIT_WORKSPACE" : "COMMERCE_COMPOSE_WORKSPACE",
      hgProductID ? { productId: hgProductID } : undefined
    );
  }

  static async savePublishWorkspace(hgProductID, hgBody) {
    const [{ default: hgNet }, { HGMANAGER_API }] = await Promise.all([
      import("../../net_handle/hg_net_manager_vm.jsx"),
      import("../../api/hg_api_constants.jsx"),
    ]);
    const hgPath = hgProductID
      ? `${
          HGMANAGER_API.COMMERCE_EDIT_WORKSPACE
        }?productId=${encodeURIComponent(hgProductID)}`
      : HGMANAGER_API.COMMERCE_COMPOSE_WORKSPACE;
    return hgNet.put(hgPath, hgBody, { businessEnvelope: true });
  }

  /** 预检使用独立的只读入口；旧服务返回未注册，不会把预检误作保存。 */
  static validatePublish(hgProductID, hgBody) {
    const hgOptions = { businessEnvelope: true }; // 字段问题在成功 Envelope 的 data 中，权限和依赖错误仍走业务码。
    return hgProductID
      ? this.hgPostWithQuery(
          "COMMERCE_VALIDATE_WORKSPACE",
          hgProductID,
          hgBody,
          "productId",
          hgOptions
        )
      : HGMallVM.request(
          "post",
          "COMMERCE_VALIDATE_COMPOSE",
          hgBody,
          hgOptions
        );
  }

  /** 原始二进制复用 JWT 与签名上传链；后端验证扩展名和图片内容。 */
  static async uploadImage(file, signal, purpose = "") {
    const [{ default: hgNet }, { HGMANAGER_API }] = await Promise.all([
      import("../../net_handle/hg_net_manager_vm.jsx"),
      import("../../api/hg_api_constants.jsx"),
    ]);
    // 仅限表单验证通过后的扩展名；AVIF 与 JPG/PNG/WebP 同链上传与展示。
    const hgExt = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/avif": "avif",
    }[file.type];
    if (!hgExt) throw new Error("只支持 JPG、PNG、WebP 和 AVIF 图片");
    const hgQuery = new URLSearchParams({
      ext: hgExt,
      ...(purpose ? { purpose } : {}),
    });
    return hgNet.post(`${HGMANAGER_API.COMMERCE_IMAGE}?${hgQuery}`, file, {
      headers: { "Content-Type": "application/octet-stream" },
      timeout: 60000,
      signal,
    });
  }
}

import HGCommerceVM from "../hg_commerce_vm.js";
import HGMallVM from "../hg_mall_vm.js";

/** 进入队列或直达详情时先核实审核资格，具体商品权限由服务端逐次校验。 */
export default class HGMerchantReviewVM {
  static async hgCheckAccess() {
    const hgAccess = await HGMallVM.reviewAccess(); // 以商城审核权限为准，审核员无需入驻。
    if (!hgAccess?.canReview) throw new Error("当前账号没有商城商品审核权限。");
  }

  /** 首页读取先检查权限；翻页只发送服务端返回的游标。 */
  static async hgPending(hgCursor = "") {
    if (!hgCursor) await this.hgCheckAccess();
    return HGCommerceVM.pending(hgCursor);
  }

  /** 详情只接受从队列选中的待审版本，避免对更新后的资料作出决定。 */
  static async hgDetail(hgProductId, hgVersion) {
    if (!hgProductId || !hgVersion) throw new Error("请从审核商品列表选择待审商品。");
    await this.hgCheckAccess();
    const hgDetail = await HGCommerceVM.pendingDetail(hgProductId); // 当前待审快照，含审核所需的规格和展示内容。
    if (
      hgDetail?.productId !== hgProductId ||
      String(hgDetail.version) !== hgVersion ||
      hgDetail.auditStatus !== "PENDING" ||
      hgDetail.saleStatus === "BANNED"
    ) {
      throw new Error("待审商品或版本已更新，请返回列表重新查看。");
    }
    return hgDetail;
  }
}

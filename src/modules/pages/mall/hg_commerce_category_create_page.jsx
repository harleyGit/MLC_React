import React from "react";
import HGImagePicker from "../../../utils/hg_image_picker/hg_image_picker.jsx";
import { hgApplyImagePreviews } from "../../../utils/hg_image_picker/hg_image_selection.js";
import { normalizeVideoCoverUrl } from "../bilibili/hg_bili_media_url.js";
import HGCommerceVM from "./hg_commerce_vm.js";
import styles from "./hg_merchant_center.module.css";

/**
 * 新建平台普通类目页（独立路由，由类目管理列表右上角进入）。
 * 职责：提交类目业务 ID、名称、可选上级 ID 和本人上传的可选图片；成功后提示并支持返回列表。
 * 约束：本期仅创建 regulated=false 的普通类目；图片只允许管理员本人未绑定的资产。
 */
export default class HGCommerceCategoryCreatePage extends React.Component {
  state = {
    hgCategoryId: "", // 新类目业务 ID；1-64 位 ASCII 字母、数字、连字符或下划线。
    hgName: "", // 新类目名称；1-64 字符，服务端最终校验。
    hgParentId: "", // 上级类目业务 ID（来自管理端列表）；空表示一级类目。
    hgAdminCategories: [], // 管理端类目列表；用于上级下拉选择，避免手输非法 ID。
    hgImage: null, // 可选的单张类目图；已确认的 url 供创建失败后重试，不重复传图。
    hgImageProcessing: false, // 本地处理期间不提交类目。
    hgUploading: false, // 上传阶段提供取消；已开始创建类目时不再提供取消。
    hgUnused: [], // 本人尚未绑定的类目图片 URL；空表示没有可续用的图片。
    hgBusy: false, // 提交中禁用表单与返回。
    hgError: "", // 最近一次失败提示；空表示无错误。
    hgNotice: "", // 最近一次成功提示；空表示无提示。
  };

  hgFlight = false; // 写操作同步门闩，避免异步 setState 期间重复提交。
  hgMounted = false; // 卸载后丢弃过期请求结果。
  hgImageRequest = null; // 当前管理员图片上传的取消令牌。

  componentDidMount() {
    this.hgMounted = true;
    this.hgLoadUnused();
    this.hgLoadCategories();
  }

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgImageRequest?.abort();
    if (this.state.hgImage?.preview) URL.revokeObjectURL(this.state.hgImage.preview);
  }

  /** 失败后允许复用已上传图片，并可主动清理遗留资产释放配额。 */
  hgLoadUnused = async () => {
    try {
      const hgResult = await HGCommerceVM.unusedCategoryImages(); // 服务端有界返回的本人未绑定图片。
      if (this.hgMounted)
        this.setState({ hgUnused: hgResult?.imageURLs || [] });
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({
          hgError: hgError?.message || "未使用类目图片加载失败",
        });
    }
  };

  /** 加载管理端类目列表供上级下拉选择；失败不阻塞表单，仅可创建一级类目。 */
  hgLoadCategories = async () => {
    try {
      const hgList = await HGCommerceVM.adminCategoryTree(); // GET /admin/categories 分页；上级只选普通未达五级节点。
      if (this.hgMounted) this.setState({ hgAdminCategories: hgList || [] });
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({
          hgError: hgError?.message || "类目列表加载失败，暂只能创建一级类目",
        });
    }
  };

  /** 只接收共享选择器回填的单张成品；空集合表示移除本地候选。 */
  hgChooseImage = (hgImages) => {
    if (this.hgFlight) return;
    const hgPrevious = this.state.hgImage;
    const [hgImage] = hgApplyImagePreviews(hgPrevious ? [hgPrevious] : [], hgImages);
    this.setState({ hgImage: hgImage ?? null, hgError: "" });
  };

  /** 改用本人已有图片时释放旧预览地址，不自动清理其他待绑定对象。 */
  hgUseImage = (hgURL) => {
    if (this.state.hgImageProcessing) return;
    this.hgChooseImage([{ key: hgURL, url: hgURL, name: "已上传类目图片" }]);
  };

  /** 未绑定的服务端图片可删除；失败保留当前选择，避免静默丢失可恢复资产。 */
  hgDeleteImage = async (hgURL) => {
    if (this.hgFlight) return false;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "" });
    try {
      await HGCommerceVM.deleteCategoryImage(hgURL);
      if (this.hgMounted) {
        const hgImage = this.state.hgImage; // 删除的是已确认地址相同的候选，而不是其他本地内容。
        if (hgImage?.url === hgURL && hgImage.preview) URL.revokeObjectURL(hgImage.preview);
        this.setState((hgState) => ({
          hgUnused: hgState.hgUnused.filter((hgItem) => hgItem !== hgURL),
          ...(hgState.hgImage?.url === hgURL
            ? { hgImage: null }
            : {}),
        }));
      }
      return true;
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({ hgError: hgError?.message || "图片清理失败" });
      return false;
    } finally {
      this.hgFlight = false;
      if (this.hgMounted) this.setState({ hgBusy: false });
    }
  };

  /** 返回来源页；导航能力由路由包装注入，测试环境允许缺失。 */
  hgBack = () => {
    if (this.state.hgBusy || this.state.hgImageProcessing) return;
    this.props.navigate?.(-1);
  };

  hgSubmit = async (hgEvent) => {
    hgEvent.preventDefault();
    if (this.hgFlight || this.state.hgImageProcessing) return;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const hgName = this.state.hgName.trim(); // 创建请求名称，空或非法文本应先于上传拒绝。
      const hgCategoryId = this.state.hgCategoryId.trim(); // 新类目业务 ID，由管理员明确填写。
      const hgParentId = this.state.hgParentId.trim(); // 上级 ID；空表示一级类目。
      if (!hgName || /[<>\r\n\0]/.test(hgName))
        throw new Error("请填写 1-64 字的类目名称，且不能包含 < > 或换行符");
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(hgCategoryId))
        throw new Error(
          "类目 ID 须为 1-64 位字母、数字、连字符或下划线，例如 DIG-0001"
        );
      if (hgParentId && !/^[A-Za-z0-9_-]{1,64}$/.test(hgParentId))
        throw new Error("上级类目 ID 须从下拉列表选择；留空表示创建一级类目");
      const hgImageURL = await this.hgUploadImage();
      if (!this.hgMounted) return;
      await HGCommerceVM.createCategory({
        categoryId: hgCategoryId,
        name: hgName,
        parentId: hgParentId,
        regulated: false, // 本期仅开放普通类目，受监管类目由后端单独维护。
        imageURL: hgImageURL,
      });
      if (this.hgMounted) {
        if (this.state.hgImage?.preview) URL.revokeObjectURL(this.state.hgImage.preview);
        this.setState({
          hgNotice: "类目已创建",
          hgCategoryId: "",
          hgName: "",
          hgParentId: "",
          hgImage: null,
          hgUnused: this.state.hgUnused.filter((hgURL) => hgURL !== hgImageURL),
        });
      }
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({ hgError: hgError?.message || "创建失败，请重试" });
    } finally {
      this.hgFlight = false;
      if (this.hgMounted) this.setState({ hgBusy: false });
    }
  };

  /** 使用管理员专用上传，保留创建失败或取消后已确认的图片地址。 */
  hgUploadImage = async () => {
    const hgImage = this.state.hgImage;
    if (!hgImage?.file || hgImage.url) return hgImage?.url ?? "";
    const hgRequest = new AbortController();
    this.hgImageRequest = hgRequest;
    this.setState({ hgUploading: true });
    try {
      const hgResult = await HGCommerceVM.uploadCategoryImage(hgImage.file, hgRequest.signal);
      if (!hgResult?.imageURL) throw new Error("类目图片上传响应异常");
      if (this.hgMounted) this.setState({ hgImage: { ...hgImage, url: hgResult.imageURL } });
      hgRequest.signal.throwIfAborted();
      return hgResult.imageURL;
    } catch (hgError) {
      if (hgRequest.signal.aborted) {
        if (this.hgMounted) void this.hgLoadUnused();
        throw new Error("已取消图片上传，请检查未绑定图片后重试。");
      }
      throw hgError;
    } finally {
      this.hgImageRequest = null;
      if (this.hgMounted) this.setState({ hgUploading: false });
    }
  };

  /** 图片选择与预览不参与普通类目名称的受控输入。 */
  renderImageField() {
    const { hgImage, hgBusy } = this.state; // 单一受控候选；已有服务端图必须显式清理后才能替换。
    return (
      <div className={styles.field}>
        <label htmlFor="category-image">
          类目图片（可选）
        </label>
        <HGImagePicker
          id="category-image" purpose="category_image" title="裁切类目图片" uploadText="选择并裁切图片"
          value={hgImage ? [hgImage] : []} getPreviewURL={normalizeVideoCoverUrl}
          disabled={hgBusy} allowReplace={!hgImage?.url}
          onChange={this.hgChooseImage}
          onBusyChange={(hgImageProcessing) => this.setState({ hgImageProcessing })}
          onRemove={async (hgItem) => {
            if (!hgItem.url) return true;
            await this.hgDeleteImage(hgItem.url);
            return false; // 远端清理由本页在确认成功后解除选择。
          }}
        />
        {hgImage?.url && (
          <p className={styles.fieldHint}>
            图片已上传；创建失败时可直接重试，不会重复上传。
          </p>
        )}
      </div>
    );
  }

  /** 已上传但未绑定的图片可续用或手动清理，配额按本人最多 20 张计算。 */
  renderUnusedImages() {
    const { hgUnused, hgBusy, hgImageProcessing } = this.state;
    if (!hgUnused.length) return null;
    return (
      <section className={styles.sectionBody} aria-label="未绑定的类目图片">
        <h3>未绑定类目图片（{hgUnused.length}/20）</h3>
        <div className={styles.imgGrid}>
          {hgUnused.map((hgURL) => (
            <div key={hgURL} className={styles.imgItem}>
              <img src={normalizeVideoCoverUrl(hgURL)} alt="未绑定类目图片" />
              <button
                type="button"
                className={styles.btnGhost}
                disabled={hgBusy || hgImageProcessing}
                onClick={() => this.hgUseImage(hgURL)}
              >
                使用此图
              </button>
              <button
                type="button"
                className={styles.btnGhost}
                disabled={hgBusy || hgImageProcessing}
                onClick={() => this.hgDeleteImage(hgURL)}
              >
                清理
              </button>
            </div>
          ))}
        </div>
      </section>
    );
  }

  render() {
    const { hgCategoryId, hgName, hgParentId, hgBusy, hgImageProcessing, hgUploading, hgError, hgNotice } =
      this.state; // 类目基本字段及写入反馈。
    return (
      <main className={styles.page} aria-label="新建普通类目">
        {hgError && (
          <p role="alert" className={styles.errorBar}>
            {hgError}
          </p>
        )}
        {hgNotice && (
          <p role="status" className={styles.noticeBar}>
            {hgNotice}
          </p>
        )}
        <section className={styles.panel}>
          <div className={styles.head}>
            <h2>新建普通类目</h2>
          </div>
          <p className={styles.desc}>
            仅创建普通类目；上级留空表示一级，上限五级。选中仅导航的上级会沿用其发布限制。
          </p>
          <form className={styles.publishForm} onSubmit={this.hgSubmit}>
            <fieldset className={styles.commerceFieldset} disabled={hgBusy}>
              <legend>类目信息</legend>
              <div className={styles.field}>
                <label htmlFor="category-id">类目 ID</label>
                <input
                  id="category-id"
                  required
                  maxLength={64}
                  placeholder="例如 DIG-0001"
                  value={hgCategoryId}
                  onChange={(hgEvent) =>
                    this.setState({ hgCategoryId: hgEvent.target.value })
                  }
                />
                <p className={styles.fieldHint}>
                  仅支持字母、数字、连字符和下划线；创建后作为稳定业务标识。
                </p>
              </div>
              <div className={styles.field}>
                <label htmlFor="category-name">类目名称</label>
                <input
                  id="category-name"
                  required
                  maxLength={64}
                  value={hgName}
                  onChange={(hgEvent) =>
                    this.setState({ hgName: hgEvent.target.value })
                  }
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="category-parent">上级类目（可选）</label>
                {/* 上级 ID 来自已存在类目，下拉选择避免手输不存在的业务标识。 */}
                <select
                  id="category-parent"
                  value={hgParentId}
                  onChange={(hgEvent) =>
                    this.setState({ hgParentId: hgEvent.target.value })
                  }
                >
                  <option value="">一级类目（无上级）</option>
                  {this.state.hgAdminCategories
                    .filter((hgItem) => hgItem.depth < 5 && !hgItem.regulated)
                    .map((hgItem) => (
                      <option key={hgItem.categoryId} value={hgItem.categoryId}>
                        {hgItem.name}（ID: {hgItem.categoryId}）
                      </option>
                    ))}
                </select>
                <p className={styles.fieldHint}>
                  选择已有类目则创建其子类目；选「一级类目」则不设上级。
                </p>
              </div>
              {this.renderImageField()}
            </fieldset>
            <div className={styles.actions}>
              <button type="submit" className={styles.btn} disabled={hgBusy || hgImageProcessing}>
                {hgBusy ? "提交中…" : "创建类目"}
              </button>
              <button
                type="button"
                className={styles.btnGhost}
                disabled={hgBusy || hgImageProcessing}
                onClick={this.hgBack}
              >
                返回
              </button>
              {hgUploading && <button type="button" className={styles.btnGhost} onClick={() => this.hgImageRequest?.abort()}>取消上传</button>}
            </div>
          </form>
          {this.renderUnusedImages()}
        </section>
      </main>
    );
  }
}

import React from "react";
import HGAdaptiveImage from "../../../../components/hg_image/hg_adaptive_image.jsx";
import { hgCommerceImageSource } from "./hg_product_image_source.js";
import HGProductImageViewer from "./hg_product_image_viewer.jsx";
import styles from "./hg_product_gallery.module.css";

const hgMainSizes = "(max-width: 607px) calc(100vw - 48px), (max-width: 930px) 560px, (max-width: 1120px) 400px, (max-width: 1448px) calc(40vw - 20px), 560px";

/** 同一套方形相册用于买家详情、商家实时预览和待审商品。 */
export default class HGProductGallery extends React.PureComponent {
  state = {
    hgSelected: "", // 手动选择的资源键；留空优先取当前 SKU 图片和商品首图。
    hgPreview: false, // 打开后才加载用于缩放的原图。
  };
  hgPreviewButton = React.createRef(); // 预览关闭后恢复键盘焦点。
  hgSwipeStart = null; // 单指触摸开始坐标；页面纵向手势交给浏览器。
  hgSkipClick = false; // 消费滑动后浏览器合成的原图点击。

  componentDidUpdate(hgPrevious) {
    if (hgPrevious.hgPreferredImage !== this.props.hgPreferredImage || hgPrevious.hgProduct.productId !== this.props.hgProduct.productId) {
      this.setState({ hgSelected: "" });
    }
  }

  hgPhotos = () => {
    const { hgProduct, hgPreferredImage } = this.props;
    const hgPhotos = [...new Set((hgProduct.imageURLs || []).filter(Boolean))];
    return hgPreferredImage && !hgPhotos.includes(hgPreferredImage) ? [hgPreferredImage, ...hgPhotos] : hgPhotos;
  };

  hgActive = (hgPhotos) => {
    const hgSelected = this.state.hgSelected;
    return hgSelected && hgPhotos.includes(hgSelected) ? hgSelected : this.props.hgPreferredImage || hgPhotos[0] || "";
  };

  hgMove = (hgOffset) => {
    const hgPhotos = this.hgPhotos();
    if (hgPhotos.length < 2) return;
    const hgIndex = hgPhotos.indexOf(this.hgActive(hgPhotos));
    this.setState({ hgSelected: hgPhotos[(hgIndex + hgOffset + hgPhotos.length) % hgPhotos.length] });
  };

  hgKeys = (hgEvent) => {
    if (hgEvent.defaultPrevented || (hgEvent.key !== "ArrowLeft" && hgEvent.key !== "ArrowRight")) return;
    hgEvent.preventDefault();
    this.hgMove(hgEvent.key === "ArrowLeft" ? -1 : 1);
  };

  hgMagnify = (hgEvent) => {
    if (hgEvent.pointerType !== "mouse") return;
    const hgRect = hgEvent.currentTarget.getBoundingClientRect();
    hgEvent.currentTarget.style.setProperty("--hg-zoom-at",
      `${100 * (hgEvent.clientX - hgRect.left) / hgRect.width}% ${100 * (hgEvent.clientY - hgRect.top) / hgRect.height}%`);
  };

  /** 水平滑动切图；纵向滚动、手势取消及鼠标放大照常处理。 */
  hgStartSwipe = (event) => {
    this.hgSkipClick = false;
    if (event.pointerType === "touch" && event.isPrimary) {
      this.hgSwipeStart = { x: event.clientX, y: event.clientY };
    }
  };

  hgEndSwipe = (event) => {
    const start = this.hgSwipeStart;
    this.hgSwipeStart = null;
    if (!start || !event.isPrimary) return;
    const delta = event.clientX - start.x;
    if (Math.abs(delta) > 40 && Math.abs(delta) > Math.abs(event.clientY - start.y)) {
      this.hgSkipClick = true;
      this.hgMove(delta > 0 ? -1 : 1);
    }
  };

  hgDescribe = (hgURL, hgIndex) => {
    const { hgProduct } = this.props;
    return hgProduct.presentation?.galleryAlt?.[hgURL] || `${hgProduct.title || "商品"} · 展示图 ${hgIndex + 1}`;
  };

  hgSource = (hgURL) => {
    const { hgProduct, hgResolveSource } = this.props;
    return hgResolveSource ? hgResolveSource(hgURL) : hgCommerceImageSource(hgURL, hgProduct.presentation?.media);
  };

  renderThumbnails(hgPhotos, hgActive) {
    return <div className={styles.thumbnails} aria-label="商品缩略图">
      {hgPhotos.map((hgURL, hgIndex) => (
        <button key={hgURL} className={styles.thumbnail} type="button" aria-label={`查看${this.hgDescribe(hgURL, hgIndex)}`}
          aria-pressed={hgURL === hgActive} onClick={() => this.setState({ hgSelected: hgURL })}
           onPointerEnter={(event) => { if (event.pointerType === "mouse" && !this.state.hgPreview) this.setState({ hgSelected: hgURL }); }}>
          <HGAdaptiveImage image={this.hgSource(hgURL)} sizes="72px" alt="" allowLocalPreview={Boolean(this.props.hgResolveSource)} />
        </button>
      ))}
    </div>;
  }

  render() {
    const { hgProduct, hgOnPlay, hgResolveSource } = this.props;
    const hgPhotos = this.hgPhotos();
    const hgActive = this.hgActive(hgPhotos);
    const hgSource = this.hgSource(hgActive);
    const hgIndex = Math.max(0, hgPhotos.indexOf(hgActive));
    const hgAlt = this.hgDescribe(hgActive, hgIndex);
    const hgMultiple = hgPhotos.length > 1;
    const hgAllowLocal = Boolean(hgResolveSource);
    return <section className={styles.gallery} aria-label="商品相册" onKeyDown={this.hgKeys}>
      <div className={styles.main} onPointerMove={this.hgMagnify} onPointerDown={this.hgStartSwipe}
        onPointerUp={this.hgEndSwipe} onPointerCancel={() => { this.hgSwipeStart = null; }}
        onClick={(hgEvent) => {
          if (!this.hgSkipClick && hgEvent.target instanceof HTMLImageElement && hgSource?.url) this.setState({ hgPreview: true });
          this.hgSkipClick = false;
        }}>
        <HGAdaptiveImage image={hgSource} alt={hgAlt} mode="review" placeholderLabel="商品图片不可用"
          priority retry sizes={hgMainSizes} allowLocalPreview={hgAllowLocal} />
        {hgSource?.url && <button ref={this.hgPreviewButton} type="button" className={styles.openPreview} onClick={() => this.setState({ hgPreview: true })}>高清预览</button>}
      </div>
      {hgPhotos.length > 0 && <div className={styles.controls}>
        {hgMultiple && <button type="button" aria-label="上一张商品图片" onClick={() => this.hgMove(-1)}>‹</button>}
        <span role="status" aria-live="polite">{hgIndex + 1} / {hgPhotos.length}</span>
        {hgMultiple && <button type="button" aria-label="下一张商品图片" onClick={() => this.hgMove(1)}>›</button>}
        {hgOnPlay && hgProduct.presentation?.videoSubmissionId && <button type="button" onClick={hgOnPlay}>播放商品视频</button>}
      </div>}
      {hgPhotos.length > 0 && this.renderThumbnails(hgPhotos, hgActive)}
      {this.state.hgPreview && <HGProductImageViewer hgSource={hgSource} hgAlt={hgAlt} hgAllowLocal={hgAllowLocal}
        hgOnPrevious={hgMultiple ? () => this.hgMove(-1) : undefined} hgOnNext={hgMultiple ? () => this.hgMove(1) : undefined}
        hgOnClose={() => this.setState({ hgPreview: false }, () => this.hgPreviewButton.current?.focus())} />}
    </section>;
  }
}

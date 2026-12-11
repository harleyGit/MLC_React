import React from "react";
import HGAdaptiveImage from "../../../../components/hg_image/hg_adaptive_image.jsx";
import styles from "./hg_product_gallery.module.css";

/** 高清查看器只在用户打开时挂载原图，使用原生模态对话框处理焦点与 Escape。 */
export default class HGProductImageViewer extends React.Component {
  state = {
    hgZoom: 1, // 固定在 1–4 倍。
    hgX: 0, // 放大后的水平位移，单位 CSS px。
    hgY: 0, // 放大后的垂直位移，单位 CSS px。
  };
  hgDialog = React.createRef(); // 业务数据变化或卸载时由浏览器释放模态焦点。
  hgViewport = React.createRef(); // 拖动边界按当前视口尺寸计算。
  hgDrag = null; // 当前指针的起点和位移；null 不拖动。

  componentDidMount() { this.hgDialog.current?.showModal(); }
  componentDidUpdate(hgPrevious) {
    if (hgPrevious.hgSource?.url !== this.props.hgSource?.url) {
      this.hgDrag = null;
      this.setState({ hgZoom: 1, hgX: 0, hgY: 0 });
    }
  }

  hgChangeZoom = (hgOffset) => this.setState(({ hgZoom }) => ({
    hgZoom: Math.min(4, Math.max(1, hgZoom + hgOffset)), hgX: 0, hgY: 0,
  }));

  hgKeys = (hgEvent) => {
    if (hgEvent.key === "ArrowLeft" && this.props.hgOnPrevious) {
      hgEvent.preventDefault();
      this.props.hgOnPrevious();
    } else if (hgEvent.key === "ArrowRight" && this.props.hgOnNext) {
      hgEvent.preventDefault();
      this.props.hgOnNext();
    } else if (hgEvent.key === "+" || hgEvent.key === "-") {
      hgEvent.preventDefault();
      this.hgChangeZoom(hgEvent.key === "+" ? 1 : -1);
    }
  };

  hgPointerDown = (hgEvent) => {
    if (this.state.hgZoom === 1 || hgEvent.button !== 0 || hgEvent.target.closest("button")) return;
    this.hgDrag = {
      id: hgEvent.pointerId, x: hgEvent.clientX, y: hgEvent.clientY, offsetX: this.state.hgX, offsetY: this.state.hgY,
    };
    hgEvent.currentTarget.setPointerCapture(hgEvent.pointerId);
  };

  hgPointerMove = (hgEvent) => {
    const hgDrag = this.hgDrag;
    const hgViewport = this.hgViewport.current;
    if (!hgDrag || hgDrag.id !== hgEvent.pointerId || !hgViewport) return;
    const hgEdgeX = hgViewport.clientWidth * (this.state.hgZoom - 1) / 2;
    const hgEdgeY = hgViewport.clientHeight * (this.state.hgZoom - 1) / 2;
    this.setState({
      hgX: Math.max(-hgEdgeX, Math.min(hgEdgeX, hgDrag.offsetX + hgEvent.clientX - hgDrag.x)),
      hgY: Math.max(-hgEdgeY, Math.min(hgEdgeY, hgDrag.offsetY + hgEvent.clientY - hgDrag.y)),
    });
  };

  hgEndDrag = () => { this.hgDrag = null; };

  render() {
    const { hgSource, hgAlt, hgOnClose, hgOnPrevious, hgOnNext, hgAllowLocal } = this.props;
    const { hgZoom, hgX, hgY } = this.state;
    return <dialog ref={this.hgDialog} className={styles.viewer} aria-label="商品高清图片预览"
      onClose={hgOnClose} onKeyDown={this.hgKeys}>
      <header className={styles.viewerBar}>
        <span role="status">{hgAlt} · {hgZoom} 倍</span>
        <div className={styles.controls}>
          {hgOnPrevious && <button type="button" onClick={hgOnPrevious}>上一张</button>}
          {hgOnNext && <button type="button" onClick={hgOnNext}>下一张</button>}
          <button type="button" disabled={hgZoom <= 1} onClick={() => this.hgChangeZoom(-1)}>缩小</button>
          <button type="button" disabled={hgZoom >= 4} onClick={() => this.hgChangeZoom(1)}>放大</button>
          <button type="button" autoFocus onClick={() => this.hgDialog.current?.close()}>关闭预览</button>
        </div>
      </header>
      <div ref={this.hgViewport} className={styles.viewerViewport} data-zoomed={hgZoom > 1}
        onPointerDown={this.hgPointerDown} onPointerMove={this.hgPointerMove} onPointerUp={this.hgEndDrag}
        onPointerCancel={this.hgEndDrag} onLostPointerCapture={this.hgEndDrag}>
        <div className={styles.viewerImage} style={{ transform: `translate(${hgX}px, ${hgY}px) scale(${hgZoom})` }}>
          <HGAdaptiveImage image={hgSource ? { url: hgSource.url, fit: "contain" } : null} alt={hgAlt}
            aspectRatio="auto" mode="review" priority retry allowLocalPreview={hgAllowLocal} />
        </div>
      </div>
    </dialog>;
  }
}

import React from "react";
import styles from "./hg_scan.module.css";

/** 裁切和对比共用的图像视口。单指沿用原生滚动；双指只缩放图像，不放大整个工作台。 */
export class HGScanViewport extends React.Component {
  state = { zoom: 1 }; // 相对适合窗口的倍率。
  hgView = React.createRef(); // 滚动容器；图像位置从实际 DOM 盒计算。
  hgGesture = null; // 两指最初距离、倍率及视口内锚点。

  componentDidMount() {
    const node = this.hgView.current;
    node.addEventListener("touchstart", this.hgPinch, { passive: false });
    node.addEventListener("touchmove", this.hgPinch, { passive: false });
    node.addEventListener("touchend", this.hgEndPinch);
    node.addEventListener("touchcancel", this.hgEndPinch);
  }

  componentWillUnmount() {
    const node = this.hgView.current;
    node.removeEventListener("touchstart", this.hgPinch);
    node.removeEventListener("touchmove", this.hgPinch);
    node.removeEventListener("touchend", this.hgEndPinch);
    node.removeEventListener("touchcancel", this.hgEndPinch);
  }

  /** 缩放时尽量保持两指中心的像素位置；双指开始即中止未提交的四角拖动。 */
  hgPinch = (event) => {
    if (event.touches.length !== 2) return;
    if (event.cancelable) event.preventDefault();
    const [a, b] = Array.from(event.touches);
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const node = this.hgView.current;
    const box = node.getBoundingClientRect();
    if (!this.hgGesture) {
      this.props.onPinch?.();
      this.hgGesture = {
        distance: Math.max(1, distance), zoom: this.state.zoom, left: node.scrollLeft, top: node.scrollTop,
        x: (a.clientX + b.clientX) / 2 - box.left, y: (a.clientY + b.clientY) / 2 - box.top,
      };
      return;
    }
    const start = this.hgGesture;
    const zoom = Math.max(1, Math.min(8, start.zoom * distance / start.distance));
    this.setState({ zoom }, () => {
      if (this.hgGesture !== start) return;
      node.scrollLeft = (start.left + start.x) * zoom / start.zoom - start.x;
      node.scrollTop = (start.top + start.y) * zoom / start.zoom - start.y;
    });
  };

  hgEndPinch = () => { this.hgGesture = null; };

  /** 100% 对应当前预览的像素；完整源分辨率由单独的高清局部核对读取。 */
  hgActualSize = () => {
    const node = this.hgView.current;
    const image = node.querySelector("img");
    if (!image?.naturalWidth || !image.clientWidth) return;
    const zoom = Math.min(8, this.state.zoom * image.naturalWidth / image.clientWidth);
    this.setState({ zoom });
  };

  render() {
    const { children, label } = this.props;
    const { zoom } = this.state;
    return (
      <>
        <div className={styles.actions}>
          <button type="button" onClick={() => this.setState({ zoom: 1 })}>适合窗口</button>
          <button type="button" onClick={this.hgActualSize}>100% 预览像素</button>
          <label>{label} <input type="range" aria-label={label} min="1" max="5" step="0.25" value={Math.min(5, Math.max(1, zoom))}
            onChange={(event) => this.setState({ zoom: +event.target.value })} /></label>
        </div>
        <div className={styles.cropViewport} ref={this.hgView} onDoubleClick={this.hgActualSize}>
          <div className={styles.cropBox} style={{ width: `${zoom * 100}%` }}>{children}</div>
        </div>
      </>
    );
  }
}

/** 两张图使用同一个像素盒、分割线及滚动位置；没有同几何对照时只显示候选。 */
export default class HGScanCompare extends React.Component {
  state = { split: 50 }; // 左侧对照的覆盖百分比。

  render() {
    const { before, after, beforeLabel = "矫正原貌", afterLabel = "OpenCV 增强" } = this.props;
    const { split } = this.state;
    return (
      <>
        <HGScanViewport label="预览缩放">
          <img src={after} alt={afterLabel} draggable="false" />
          {before && <div className={styles.compareLayer} style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
            <img src={before} alt={beforeLabel} draggable="false" />
          </div>}
          {before && <span className={styles.compareMarker} style={{ left: `${split}%` }} aria-hidden="true" />}
        </HGScanViewport>
        {before && <label className={styles.split}>{beforeLabel} <input type="range" aria-label="原貌与增强分割位置"
          min="0" max="100" value={split} onChange={(event) => this.setState({ split: +event.target.value })} /> {afterLabel}</label>}
      </>
    );
  }
}

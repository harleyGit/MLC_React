import React from "react";
import { hgCheckQuad, hgFullQuad, hgPointerToUV, hgUnit } from "../../modules/pages/personal_center/hg_scan/hg_scan_geometry.js";
import { HGScanViewport } from "./hg_scan_compare.jsx";
import styles from "./hg_scan.module.css";

const hgCorners = ["左上", "右上", "右下", "左下"];
const hgArrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/**
 * 在方向已归一的源图上调整四角；裁切后的旋转不影响标注。预览 URL 由页面管理。
 * onCommit 接受一组合法四角；移动只更新组件内部，松开时才提交一个修订。
 */
export default class HGScanCrop extends React.Component {
  state = {
    draft: null, // 拖动中的四角，松开或取消后恢复为页面提供的配方。
    loupe: null, // 拖动时当前角点的归一坐标。
  };
  hgImage = React.createRef(); // 读取原图 DOM 的实际盒，不能用画布设备像素当 CSS 像素。
  hgDrag = null; // 单指活动拖动：起点、原四角及本次有效候选。

  /** 视口坐标映回实际渲染的 img；盒尺寸由浏览器在滚动、缩放及横竖屏改变时更新。 */
  hgPoint(event) {
    const { width, height } = this.props.page;
    const box = this.hgImage.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return null;
    return hgPointerToUV({
      x: event.clientX - box.left, y: event.clientY - box.top,
      width, height, boxWidth: box.width, boxHeight: box.height, clamp: true,
    });
  }

  /** 仅启动主指针拖动。边拖动同时移动相邻两角。 */
  hgStart = (event, index, edge) => {
    if (!event.isPrimary || event.button !== 0 || this.hgDrag) return;
    const start = this.hgPoint(event);
    if (!start) return;
    const corners = this.props.page.corners;
    event.currentTarget.setPointerCapture(event.pointerId);
    this.hgDrag = { pointerId: event.pointerId, start, corners, index, edge, next: corners };
    this.setState({ draft: corners, loupe: corners[index] });
  };

  /** 越界时限制角点；自相交和过小四边形保留上一个有效位置。 */
  hgMove = (event) => {
    const drag = this.hgDrag;
    if (drag?.pointerId !== event.pointerId) return;
    const point = this.hgPoint(event);
    if (!point) return;
    const dx = point[0] - drag.start[0];
    const dy = point[1] - drag.start[1];
    const next = drag.corners.map(([x, y], index) => index === drag.index || (drag.edge && index === (drag.index + 1) % 4)
      ? [hgUnit(x + dx), hgUnit(y + dy)] : [x, y]);
    if (!hgCheckQuad(next)) return;
    drag.next = next;
    this.setState({ draft: next, loupe: next[drag.index] });
  };

  /** 提交整个有效区域；pointercancel（含转屏打断）直接回到上一个已确认修订。 */
  hgFinish = (event) => {
    const drag = this.hgDrag;
    if (drag?.pointerId !== event.pointerId) return;
    this.hgDrag = null;
    this.setState({ draft: null, loupe: null });
    if (event.type === "pointerup" && drag.next !== drag.corners) this.props.onCommit(drag.next);
  };

  /** 双指或转屏中断未确认的拖动，防止缩放造成源坐标跳变。 */
  hgCancelDrag = () => {
    if (!this.hgDrag) return;
    this.hgDrag = null;
    this.setState({ draft: null, loupe: null });
  };

  componentDidMount() {
    window.addEventListener("resize", this.hgCancelDrag);
  }

  componentWillUnmount() {
    window.removeEventListener("resize", this.hgCancelDrag);
  }

  /** 方向键按源像素微调，Shift 移动 10 像素；不影响页面滚动快捷键。 */
  hgNudge = (event, index) => {
    const direction = hgArrows[event.key];
    if (!direction) return;
    event.preventDefault();
    const { page, onCommit } = this.props;
    const step = event.shiftKey ? 10 : 1;
    const corners = page.corners.map(([x, y], corner) => corner === index
      ? [hgUnit(x + direction[0] * step / (page.width - 1)), hgUnit(y + direction[1] * step / (page.height - 1))] : [x, y]);
    if (hgCheckQuad(corners)) onCommit(corners);
  };

  /** 标注随源图缩放，焦点控件保持足够大的 CSS 点击区域。 */
  renderHandles(corners) {
    const { width, height } = this.props.page;
    const positions = corners.map(([x, y]) => [(0.5 + x * (width - 1)) / width, (0.5 + y * (height - 1)) / height]);
    return (
      <>
        <svg className={styles.cropEdges} viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={positions.map((point) => point.join(",")).join(" ")} vectorEffect="non-scaling-stroke" />
          {positions.map(([x, y], index) => {
            const [nextX, nextY] = positions[(index + 1) % 4];
            return <line key={hgCorners[index]} x1={x} y1={y} x2={nextX} y2={nextY} vectorEffect="non-scaling-stroke"
              onPointerDown={(event) => this.hgStart(event, index, true)} onPointerMove={this.hgMove}
              onPointerUp={this.hgFinish} onPointerCancel={this.hgFinish} onLostPointerCapture={this.hgFinish} />;
          })}
        </svg>
        {positions.map(([x, y], index) => (
          <button key={hgCorners[index]} type="button" className={styles.corner} aria-label={`${hgCorners[index]}角`}
            style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            onPointerDown={(event) => this.hgStart(event, index, false)} onPointerMove={this.hgMove}
            onPointerUp={this.hgFinish} onPointerCancel={this.hgFinish} onLostPointerCapture={this.hgFinish}
            onKeyDown={(event) => this.hgNudge(event, index)}>
            <span>{index + 1}</span>
          </button>
        ))}
      </>
    );
  }

  /** 拖动时显示同坐标放大镜；高清采样另由工作台从原图生成。 */
  renderLoupe() {
    const { imageUrl, page } = this.props;
    const { loupe } = this.state;
    if (!loupe) return null;
    const size = 124; // 放大镜内容盒宽高，单位 CSS px。
    const scale = 4 * size / Math.min(page.width, page.height);
    const width = page.width * scale;
    const height = page.height * scale;
    return (
      <div className={styles.loupe} aria-hidden="true" style={{
        ...(loupe[0] > 0.5 ? { left: "0.4rem" } : { right: "0.4rem" }),
        backgroundImage: `url("${imageUrl}")`, backgroundSize: `${width}px ${height}px`,
        backgroundPosition: `${size / 2 - loupe[0] * width}px ${size / 2 - loupe[1] * height}px`,
      }}><span>＋</span></div>
    );
  }

  render() {
    const { page, imageUrl, onCommit, onConfirm, onDetect, onRotate, onRetake, busy } = this.props;
    const { draft } = this.state;
    return (
      <>
        <div className={styles.actions}>
          <button type="button" disabled={busy} onClick={onDetect}>重新识别</button>
          <button type="button" disabled={!page.candidate || busy} onClick={() => onCommit(page.candidate)}>应用检测边框</button>
          <button type="button" onClick={() => onCommit(hgFullQuad())}>使用全图</button>
          <button type="button" onClick={onRotate}>旋转 90°</button>
          <button type="button" disabled={busy} onClick={onRetake}>重拍</button>
          <button type="button" data-primary onClick={onConfirm}>确认并生成扫描件</button>
        </div>
        <p className={styles.muted}>从左上顺时针检查四角。可拖角点或整条边，方向键可微调。</p>
        <HGScanViewport label="裁切视图倍率" onPinch={this.hgCancelDrag}>
          <img ref={this.hgImage} src={imageUrl} alt="未裁切的源图预览" draggable="false"
            style={{ aspectRatio: `${page.width} / ${page.height}` }} />
          {this.renderHandles(draft || page.corners)}
          {this.renderLoupe()}
        </HGScanViewport>
      </>
    );
  }
}

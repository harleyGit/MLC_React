import React from "react";
import { hgLockPageScroll } from "../../modules/hg_responsive/hg_scroll_lock.js";
import {
  HG_IMAGE_CANVAS_ASPECTS,
  HG_IMAGE_MAX_EDGE,
  hgDecodeImage,
  hgDefaultImageTransform,
  hgDrawImage,
  hgExportImages,
  hgImageLayout,
  hgSelectedCanvasRatio,
} from "./hg_image_processing.js";
import styles from "./hg_image_crop.module.css";

const hgShapes = { rect: "矩形", round: "圆形", ellipse: "椭圆" }; // 预览和 Canvas 共同支持的形状。
const hgFitModes = { contain: "完整展示", cover: "裁剪填充" }; // 固定画布内的图片适配；原始比例在画布组中设置。
const hgRatioOptions = [...Object.keys(HG_IMAGE_CANVAS_ASPECTS), "original"]; // 按编辑工具的展示顺序排列。
const hgLegacyMaxBytes = 10 * 1024 * 1024; // 旧包装没有场景接口，仍限制单张原图读取的内存开销。

/**
 * @typedef {object} HGImageEditPolicy
 * @property {number} width 输出宽度/上限（px），≤800。
 * @property {number} height 输出高度/切片上限（px），≤800。
 * @property {string[]} fitModes 可切换的适配模式，首项为默认，不允许为空。
 * @property {string} shape 初始裁切形状。
 * @property {string[]} shapes 允许的形状，不允许为空。
 * @property {string|null} background 默认背景；null 保留透明像素。
 * @property {boolean} allowBackground 默认 false；允许选择画布底色时为 true。
 * @property {boolean} split 默认 false；详情图允许按高度自动切片时为 true。
 * @property {boolean} flip 默认 false；为 true 时提供水平和垂直翻转。
 * @property {boolean} rotation 默认 false；为 true 时提供旋转控件。
 * @property {boolean} safeArea 默认 false；为 true 时展示不入图的构图参考线。
 * @property {string[]} mimes 允许的输出 MIME 列表，不允许为空。
 * @property {boolean} [localSourceConversion=false] 允许将 AVIF、SVG 源图解码为既有位图成品。
 * @property {number} outputMax 允许的最大输出字节。
 */

/** 通用裁切编辑器。兼容通过唯一子上传组件的 beforeUpload 调用，也可由选择器打开独立编辑会话。 */
/** @extends {React.Component<Partial<typeof HGImageCrop.defaultProps>>} */
export default class HGImageCrop extends React.Component {
  static defaultProps = {
    children: undefined, // 缺省只作为编辑器；传入时是唯一支持 beforeUpload 的上传组件。
    aspect: 1, // 旧包装调用的输出宽高比，默认方图。
    cropShape: "rect", // 旧包装调用的初始形状，不在允许项时取首项。
    cropShapes: ["rect", "round", "ellipse"], // 旧包装的形状列表，默认三种；空值回退矩形。
    outputWidth: 800, // 旧包装的目标宽度（px），输出双边仍受 800px 总上限约束。
    rotationSlider: false, // 旧包装默认不显示旋钮，true 允许调整 -180° 至 180°。
    title: "裁切图片", // 原生对话框标题；场景可传不同标题。
  };

  state = {
    hgOpen: false, // 原生对话框挂载标志，默认关闭。
    hgReady: false, // 通过图片头校验并成功解码后才启用编辑。
    hgSaving: false, // 编码期间冻结编辑参数，仍允许取消当前任务。
    hgTransform: null, // 无编辑会话时为空；坐标为画布比例，不保存 DOM 位置。
    hgError: "", // 导出失败时保留变换参数供重试。
  };
  hgSession = null; // 当前原始文件、解码结果和取消令牌；关闭后立即释放。
  hgDrag = null; // 当前指针起点及偏移快照，空表示未拖动。
  hgTouches = new Map(); // 预览区最多记录两根手指坐标，单位 CSS px。
  hgPinch = null; // 双指开始时的距离和倍率，用于与缩放滑条保持同一取值范围。
  hgUnlockScroll = null; // 原生裁剪弹窗仅持有自己的滚动锁。
  hgFrame = 0; // 等待下一帧的预览绘制任务，0 表示无。
  hgDialog = React.createRef(); // 原生 modal 提供焦点隔离和 Escape 语义。
  hgCanvas = React.createRef(); // 预览画布最长边 420px，不是输出画布。

  componentDidUpdate(hgPrevProps, hgPrevState) {
    if (!this.state.hgOpen) return;
    const hgDialog = this.hgDialog.current; // 本次编辑会话唯一的对话框节点。
    if (hgDialog && !hgDialog.open) {
      hgDialog.showModal();
      this.hgUnlockScroll = hgLockPageScroll();
    }
    if (this.state.hgReady && (!hgPrevState.hgReady || hgPrevState.hgTransform !== this.state.hgTransform)) {
      cancelAnimationFrame(this.hgFrame);
      this.hgFrame = requestAnimationFrame(this.hgPaint);
    }
  }

  componentWillUnmount() {
    this.hgFinish(false, false);
  }

  /** 继续兼容旧 beforeUpload 包装；非图片仍交给调用方判断。 */
  hgBeforeUpload = async (hgFile, hgFileList) => {
    const hgChild = React.Children.only(this.props.children);
    if (!hgFile.type.startsWith("image/")) return hgChild.props.beforeUpload?.(hgFile, hgFileList) ?? hgFile;
    const hgResult = await this.hgEdit(hgFile);
    if (!hgResult) return false;
    const hgOutput = hgResult.outputs[0].file; // 旧上传包装仅支持一张输出文件。
    return hgChild.props.beforeUpload ? hgChild.props.beforeUpload(hgOutput, [hgOutput]) : hgOutput;
  };

  hgLegacyPolicy() {
    const { aspect, outputWidth, rotationSlider, cropShape, cropShapes } = this.props;
    const hgAspect = Math.max(0.01, Number(aspect) || 1);
    const hgWidth = Math.max(1, Math.min(HG_IMAGE_MAX_EDGE, Math.round(Number(outputWidth) || 800), Math.round(HG_IMAGE_MAX_EDGE * hgAspect)));
    const hgShapesAllowed = Array.isArray(cropShapes) ? [...new Set(cropShapes.filter((hgShape) => Object.hasOwn(hgShapes, hgShape)))] : [];
    if (!hgShapesAllowed.length) hgShapesAllowed.push("rect");
    return {
      width: hgWidth, height: Math.max(1, Math.round(hgWidth / hgAspect)), fitModes: ["contain"],
      shapes: hgShapesAllowed, shape: hgShapesAllowed.includes(cropShape) ? cropShape : hgShapesAllowed[0],
      rotation: rotationSlider, background: null, split: false, flip: true, outputMax: Infinity,
    };
  }

  /**
   * 打开单张源图的编辑会话；取消返回 false，读图失败拒绝，确认返回编码文件及变换。
   * @param {File} hgFile 本地源图，无默认值。
   * @param {HGImageEditPolicy} [hgPolicy] 缺省使用旧包装策略。
   * @param {import("./hg_image_processing.js").HGImageTransform} [hgInitial] 缺省从场景初始参数开始。
   * @param {number} [hgSlots=1] 最多允许返回的切片数量。
   */
  hgEdit = (hgFile, hgPolicy, hgInitial, hgSlots = 1) => {
    if (this.hgSession) return Promise.resolve(false);
    const hgEffectivePolicy = hgPolicy ?? this.hgLegacyPolicy();
    return new Promise((hgResolve, hgReject) => {
      const hgSession = {
        file: hgFile, policy: hgEffectivePolicy, legacy: !hgPolicy, slots: hgSlots,
        abort: new AbortController(), source: null, resolve: hgResolve,
      };
      this.hgSession = hgSession;
      this.setState({ hgOpen: true, hgReady: false, hgSaving: false, hgTransform: hgInitial ?? hgDefaultImageTransform(hgEffectivePolicy), hgError: "" });
      const hgRead = hgFile.size > hgLegacyMaxBytes
        ? Promise.reject(new Error("原图不能超过 10 MiB。"))
        : hgDecodeImage(hgFile, hgSession.abort.signal, hgEffectivePolicy.localSourceConversion); // 解码失败在当前编辑器就地反馈。
      hgSession.pending = hgRead.then((hgSource) => {
        if (this.hgSession !== hgSession) return hgSource.close();
        hgSession.source = hgSource;
        this.setState({ hgReady: true });
      }, (hgError) => {
        if (this.hgSession !== hgSession) return;
        if (hgSession.legacy) {
          this.setState({ hgError: hgError?.message || "无法读取原图，请重新选择。" });
          return;
        }
        hgReject(hgError);
        this.hgFinish(false);
      });
    });
  };

  /** 关闭会话后丢弃迟到解码/导出，并在 DOM 尚存在时让浏览器恢复触发控件焦点。 */
  hgFinish = (hgResult, hgUpdate = true) => {
    const hgSession = this.hgSession;
    if (!hgSession) return;
    this.hgSession = null;
    this.hgDrag = null;
    this.hgTouches.clear();
    this.hgPinch = null;
    this.hgUnlockScroll?.();
    this.hgUnlockScroll = null;
    cancelAnimationFrame(this.hgFrame);
    hgSession.abort.abort();
    hgSession.source?.close();
    if (this.hgDialog.current?.open) this.hgDialog.current.close();
    if (hgUpdate) this.setState({ hgOpen: false, hgReady: false, hgSaving: false, hgTransform: null });
    // Safari/Chrome 的解码及编码不总能立即打断；关闭后在浏览器任务收尾才释放该批的门闩。
    Promise.resolve(hgSession.pending).then(() => hgSession.resolve(hgResult), () => hgSession.resolve(hgResult));
  };

  hgCancel = (hgEvent) => {
    hgEvent?.preventDefault();
    this.hgFinish(false);
  };

  hgPaint = () => {
    this.hgFrame = 0;
    if (!this.hgSession?.source || !this.hgCanvas.current) return;
    const { source, policy } = this.hgSession;
    const hgTransform = this.state.hgTransform;
    const hgLayout = hgImageLayout(source, policy, hgTransform);
    try {
      hgDrawImage(this.hgCanvas.current, source, hgLayout, hgTransform, 0, true,
        hgTransform.shape === "rect" && (policy.mimes?.every((hgType) => hgType === "image/jpeg") ?? false));
    } catch (hgError) {
      this.setState({ hgError: hgError.message });
    }
  };

  /** 所有输入共用一套变换；更新 Canvas 不读取或保存旧 DOM 尺寸。 */
  hgChange = (hgPatch) => {
    if (!this.hgSession?.source || this.hgSession.saving) return;
    this.setState((hgState) => ({ hgTransform: { ...hgState.hgTransform, ...hgPatch }, hgError: "" }));
  };

  /** 切换输出比例，保留构图和翻转；旧原比例草稿转为固定画布时优先完整展示。 */
  hgChangeCanvasRatio = (hgRatio) => {
    const { policy } = this.hgSession; // 当前场景仍决定初始比例及支持的适配方式。
    const { hgTransform } = this.state; // 当前变换也可能是尚未保存画布比例的旧草稿。
    if (hgRatio === hgSelectedCanvasRatio(policy, hgTransform)) return;
    if (hgRatio !== "original" && hgTransform.fitMode === "original") {
      const hgFitMode = policy.fitModes.includes("contain")
        ? "contain"
        : policy.fitModes.find((hgMode) => hgMode !== "original") ?? "contain";
      this.hgChange({ canvasRatio: hgRatio, fitMode: hgFitMode });
      return;
    }
    this.hgChange({ canvasRatio: hgRatio });
  };

  hgSetOffset = (hgX, hgY) => this.hgChange({
    offsetX: Math.max(-1, Math.min(1, hgX)),
    offsetY: Math.max(-1, Math.min(1, hgY)),
  });

  /** 单指按原坐标平移；第二根手指接管为等比例缩放。 */
  hgStartMove = (hgEvent) => {
    if (this.state.hgSaving || hgEvent.button !== 0) return;
    const point = { x: hgEvent.clientX, y: hgEvent.clientY };
    if (hgEvent.pointerType === "touch") {
      if (this.hgTouches.size >= 2) return;
      this.hgTouches.set(hgEvent.pointerId, point);
    } else if (this.hgDrag || this.hgTouches.size) return;
    hgEvent.currentTarget.focus({ preventScroll: true });
    hgEvent.currentTarget.setPointerCapture?.(hgEvent.pointerId);
    const { offsetX, offsetY, zoom } = this.state.hgTransform;
    if (this.hgTouches.size === 2) {
      const [first, second] = this.hgTouches.values();
      this.hgPinch = { distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)), zoom };
      this.hgDrag = null;
      return;
    }
    this.hgDrag = { id: hgEvent.pointerId, ...point, offsetX, offsetY };
  };

  hgMove = (hgEvent) => {
    if (this.hgTouches.has(hgEvent.pointerId)) {
      this.hgTouches.set(hgEvent.pointerId, { x: hgEvent.clientX, y: hgEvent.clientY });
      if (this.hgPinch) {
        const [first, second] = this.hgTouches.values();
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        this.hgChange({ zoom: Math.max(0.5, Math.min(2, this.hgPinch.zoom * distance / this.hgPinch.distance)) });
        return;
      }
    }
    const hgDrag = this.hgDrag;
    if (!hgDrag || hgDrag.id !== hgEvent.pointerId) return;
    const hgBounds = hgEvent.currentTarget.getBoundingClientRect(); // 实时屏幕尺寸仅用于换算本次移动量。
    this.hgSetOffset(hgDrag.offsetX + (hgEvent.clientX - hgDrag.x) / hgBounds.width,
      hgDrag.offsetY + (hgEvent.clientY - hgDrag.y) / hgBounds.height);
  };

  hgEndMove = (hgEvent) => {
    if (this.hgDrag?.id === hgEvent.pointerId) this.hgDrag = null; // 浏览器在 pointerup/cancel 自动释放捕获。
    if (this.hgTouches.delete(hgEvent.pointerId) && this.hgPinch) {
      this.hgPinch = null;
      const [remaining] = this.hgTouches.entries();
      if (remaining) {
        const [id, point] = remaining;
        const { offsetX, offsetY } = this.state.hgTransform;
        this.hgDrag = { id, ...point, offsetX, offsetY };
      }
    }
  };

  hgMoveByKeyboard = (hgEvent) => {
    const hgStep = hgEvent.shiftKey ? 0.1 : 0.02; // Shift 一次移动 10%，普通方向键 2%。
    const hgDelta = { ArrowLeft: [-hgStep, 0], ArrowRight: [hgStep, 0], ArrowUp: [0, -hgStep], ArrowDown: [0, hgStep] }[hgEvent.key];
    if (!hgDelta) return;
    hgEvent.preventDefault();
    const { offsetX, offsetY } = this.state.hgTransform;
    this.hgSetOffset(offsetX + hgDelta[0], offsetY + hgDelta[1]);
  };

  hgConfirm = async () => {
    const hgSession = this.hgSession;
    if (!hgSession?.source || hgSession.saving) return;
    hgSession.saving = true; // 同步防止连续点击创建多个编码任务。
    const hgTransform = this.state.hgTransform;
    const { file, source, policy, legacy, slots, abort } = hgSession;
    const hgEncoding = legacy ? {
      ...policy,
      mimes: [hgTransform.shape === "rect" && ["image/jpeg", "image/webp"].includes(file.type) ? file.type : "image/png"],
    } : policy; // 老调用方继续用原 JPEG/WebP，非矩形仍强制透明 PNG。
    this.setState({ hgSaving: true, hgError: "" });
    try {
      hgSession.pending = hgExportImages(file, source, hgEncoding, hgTransform, slots, abort.signal);
      const hgResult = await hgSession.pending;
      if (this.hgSession === hgSession) this.hgFinish(hgResult);
    } catch (hgError) {
      if (this.hgSession === hgSession) {
        hgSession.saving = false;
        this.setState({ hgSaving: false, hgError: hgError?.message || "图片导出失败。" });
      }
    }
  };

  renderViewport(hgLayout) {
    const { hgTransform } = this.state;
    const { policy } = this.hgSession;
    const hgScale = 420 / Math.max(hgLayout.width, hgLayout.height); // 仅预览尺寸，和输出像素规则独立。
    return (
      <div
        className={styles.cropViewport}
        style={{ aspectRatio: hgLayout.width / hgLayout.height,
          width: `min(100%, 420px, calc(var(--hg-viewport-height, 100vh) * ${0.48 * hgLayout.width / hgLayout.height}))` }}
        tabIndex={0}
        aria-label="图片编辑区域，可拖动图片或使用方向键移动"
        onPointerDown={this.hgStartMove} onPointerMove={this.hgMove}
        onPointerUp={this.hgEndMove} onPointerCancel={this.hgEndMove}
        onLostPointerCapture={this.hgEndMove} onKeyDown={this.hgMoveByKeyboard}
      >
        <canvas ref={this.hgCanvas} width={Math.max(1, Math.round(hgLayout.width * hgScale))}
          height={Math.max(1, Math.round(hgLayout.height * hgScale))} aria-hidden="true" />
        {policy.safeArea && hgTransform.shape === "rect" && <span className={styles.safeArea} aria-hidden="true" />}
        {Array.from({ length: Math.min(30, hgLayout.count - 1) }, (_, hgIndex) => (
          <span key={hgIndex} className={styles.cutLine} aria-hidden="true"
            style={{ top: `${100 * (hgIndex + 1) * hgLayout.tileHeight / hgLayout.height}%` }} />
        ))}
      </div>
    );
  }

  /** 比例、翻转和实际输出尺寸放在预览上方，长图也不必滚到底部才可调整。 */
  renderCanvasTools(hgPolicy, hgLayout) {
    const { hgTransform, hgSaving } = this.state;
    const hgRatio = hgSelectedCanvasRatio(hgPolicy, hgTransform);
    const hgLastHeight = hgLayout.height - (hgLayout.count - 1) * hgLayout.tileHeight;
    return (
      <fieldset className={styles.tools} disabled={hgSaving}>
        <div className={styles.toolActions} role="group" aria-label="画布比例">
          <span className={styles.toolLabel}>画布比例</span>
          {hgRatioOptions.map((hgOption) => (
            <button key={hgOption} type="button" aria-pressed={hgRatio === hgOption}
              onClick={() => this.hgChangeCanvasRatio(hgOption)}>
              {hgOption === "original" ? "原始" : hgOption}
            </button>
          ))}
        </div>
        {hgPolicy.flip && (
          <div className={styles.toolActions} role="group" aria-label="翻转">
            <button type="button" aria-pressed={Boolean(hgTransform.flipX)}
              onClick={() => this.hgChange({ flipX: !hgTransform.flipX })}>水平翻转</button>
            <button type="button" aria-pressed={Boolean(hgTransform.flipY)}
              onClick={() => this.hgChange({ flipY: !hgTransform.flipY })}>垂直翻转</button>
          </div>
        )}
        <p className={styles.hint} role="status">
          <strong>输出尺寸：</strong>
          {hgLayout.count > 1
            ? `${hgLayout.width} × ${hgLayout.tileHeight} px / 片，共 ${hgLayout.count} 片`
            : `${hgLayout.width} × ${hgLayout.height} px`}
          {hgLayout.count > 1 && hgLastHeight !== hgLayout.tileHeight && `（末片 ${hgLayout.width} × ${hgLastHeight} px）`}
        </p>
      </fieldset>
    );
  }

  renderTools(hgPolicy) {
    const { hgTransform, hgSaving } = this.state; // 当前变换及编码期间的锁定状态。
    const hgRatio = hgSelectedCanvasRatio(hgPolicy, hgTransform); // 缺省从场景或旧草稿推导选中项。
    const hgFixedFitModes = hgPolicy.fitModes.filter((hgMode) => hgMode !== "original"); // 只用于固定比例画布。
    return (
      <fieldset className={styles.tools} disabled={hgSaving}>
        {hgRatio !== "original" && hgFixedFitModes.length > 1 && (
          <label>适配方式
            <select value={hgTransform.fitMode} onChange={(hgEvent) => this.hgChange({ fitMode: hgEvent.target.value, zoom: 1, offsetX: 0, offsetY: 0 })}>
              {hgFixedFitModes.map((hgMode) => <option key={hgMode} value={hgMode}>{hgFitModes[hgMode]}</option>)}
            </select>
          </label>
        )}
        {hgPolicy.shapes.length > 1 && (
          <label>裁切形状
            <select value={hgTransform.shape} onChange={(hgEvent) => this.hgChange({ shape: hgEvent.target.value })}>
              {hgPolicy.shapes.map((hgShape) => <option key={hgShape} value={hgShape}>{hgShapes[hgShape]}</option>)}
            </select>
          </label>
        )}
        <label className={styles.sliderRow}>
          缩放
          <input type="range" min="-1" max="1" step="0.01" value={Math.log2(hgTransform.zoom)}
            onChange={(hgEvent) => this.hgChange({ zoom: 2 ** Number(hgEvent.target.value) })} />
          <output>{Math.round(hgTransform.zoom * 100)}%</output>
        </label>
        {hgPolicy.rotation && (
          <label className={styles.sliderRow}>
            旋转
            <input type="range" min="-180" max="180" value={hgTransform.rotation}
              onChange={(hgEvent) => this.hgChange({ rotation: Number(hgEvent.target.value) })} />
            <output>{hgTransform.rotation}°</output>
          </label>
        )}
        {hgPolicy.allowBackground && (
          <label>留白背景 <input type="color" value={hgTransform.background || "#ffffff"}
            onChange={(hgEvent) => this.hgChange({ background: hgEvent.target.value })} /></label>
        )}
        {hgPolicy.split && hgRatio === "original" && (
          <>
            <label><input type="checkbox" checked={hgTransform.split} onChange={(hgEvent) => this.hgChange({ split: hgEvent.target.checked })} /> 详情长图按高度切片</label>
            {hgTransform.split && <label className={styles.sliderRow}>
              片高
              <input aria-label="切片高度" type="range" min="200" max="800" value={hgTransform.sliceHeight}
                onChange={(hgEvent) => this.hgChange({ sliceHeight: Number(hgEvent.target.value) })} />
              <output>{hgTransform.sliceHeight}px</output>
            </label>}
          </>
        )}
        <div className={styles.toolActions}>
          {hgPolicy.rotation && <>
            <button type="button" onClick={() => this.hgChange({ rotation: ((hgTransform.rotation + 450) % 360) - 180 })}>左转 90°</button>
            <button type="button" onClick={() => this.hgChange({ rotation: ((hgTransform.rotation + 630) % 360) - 180 })}>右转 90°</button>
          </>}
          <button type="button" onClick={() => this.hgChange(hgDefaultImageTransform(hgPolicy))}>重置</button>
        </div>
      </fieldset>
    );
  }

  renderEditor() {
    if (!this.state.hgReady) return this.state.hgError ? null : <p role="status">正在读取原图…</p>;
    const { source, policy, slots } = this.hgSession;
    const hgLayout = hgImageLayout(source, policy, this.state.hgTransform); // 从预览、导出共用的布局读取像素尺寸。
    return (
      <>
        {this.renderCanvasTools(policy, hgLayout)}
        {this.renderViewport(hgLayout)}
        <p className={styles.hint}>拖动或用方向键调整构图。</p>
        {hgLayout.scale > 1.001 && <p className={styles.hint}>当前设置放大了原图，成品清晰度可能不足。</p>}
        {hgLayout.count > slots && <p className={styles.error} role="status">切片超过剩余名额，请关闭切片或重新选择。</p>}
        {this.renderTools(policy)}
      </>
    );
  }

  renderCropDialog() {
    if (!this.state.hgOpen) return null;
    const { hgReady, hgSaving, hgError } = this.state;
    return (
      <dialog ref={this.hgDialog} className={styles.dialog} aria-label={this.props.title} onCancel={this.hgCancel}>
        <header className={styles.header}><h3>{this.props.title}</h3></header>
        <div className={styles.body}>
          {this.renderEditor()}
          {hgError && <p className={styles.error} role="alert">{hgError}</p>}
        </div>
        <footer className={styles.footer}>
          <button type="button" onClick={this.hgCancel}>取消</button>
          <button type="button" className={styles.primaryButton} disabled={!hgReady || hgSaving} onClick={this.hgConfirm}>
            {hgSaving ? "处理中…" : "确认图片"}
          </button>
        </footer>
      </dialog>
    );
  }

  render() {
    const { children } = this.props;
    return (
      <>
        {children && React.cloneElement(React.Children.only(children), { beforeUpload: this.hgBeforeUpload })}
        {this.renderCropDialog()}
      </>
    );
  }
}

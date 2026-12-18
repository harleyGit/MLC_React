import React from "react";
import HGDropdownSelector from "../hg_dropdown_selector/hg_dropdown_selector";
import { HGScanEngine } from "../../modules/pages/personal_center/hg_scan/hg_scan_engine.js";
import { HG_SCAN_AUTO_CAPTURE } from "../../modules/pages/personal_center/hg_scan/hg_scan_vm.js";
import styles from "./hg_scan.module.css";

const hgHints = {
  corners: "将纸张的四角放入取景框，或手动拍摄后调整。",
  far: "请靠近纸张，并保留完整的四角。",
  glare: "可能有反光，试着移动光源或调整角度。",
  blur: "保持稳定，让相机对焦。",
  engine: "自动找边不可用，仍可手动拍摄并调整四角。",
  ready: "已找到边框。拍照后会在原图重新检测。",
};
const hgCaptureModes = [["document", "文档"], ["exam", "试卷"], ["photo", "照片"], ["id", "证件"]];

/**
 * 只在用户发起操作后打开相机。onCapture 收到静态 File，onClose 返回导入页；
 * 流、取景帧与设备设置的生命周期仅限此组件。
 */
export default class HGScanCapture extends React.Component {
  state = {
    stage: "idle", // idle/requesting/live/shooting。
    devices: [], // 成功授权后才读取浏览器返回的视频输入。
    device: "", // 当前 track 的实际 deviceId，否则使用后置优先。
    detection: null, // 长边不超过 800 px 的取景建议框。
    engine: "idle", // 取景 Worker 的加载/自检状态。
    mode: "document", // 拍摄后建议的滤镜；拍照仍保存未处理原件。
    message: "", // 相机拒绝、视频降级或其他公开说明。
    torch: false, // 只有能力存在时才允许切换。
    canTorch: false,
    auto: false, // 默认关闭；一张完成、转屏和切换镜头后归零。
  };
  hgVideo = React.createRef(); // 摄像头 DOM，仅在挂载期间存在。
  hgGuide = new HGScanEngine((engine) => {
    if (this.hgMounted) this.setState({ engine });
  }); // 小尺寸、最多一帧在途的取景引擎。
  hgStream = null; // 已被当前组件接受的媒体流。
  hgGeneration = 0; // 每次切换或卸载递增，废弃迟到的媒体流与帧结果。
  hgTimer = null; // 两次取景检测间的定时器。
  hgFrameCallback = null; // 等候的新视频帧；退出或切镜头时取消。
  hgGuideCanvas = null; // 取景用可复用小画布，快门仍取静态照片。
  hgStable = null; // 自动快门比较的起始帧及单调时间戳。
  hgTaking = false; // 同步锁定快门，避免双击和自动快门重入。
  hgMounted = false;

  componentDidMount() {
    this.hgMounted = true;
    document.addEventListener("visibilitychange", this.hgOnVisibility);
    window.addEventListener("pagehide", this.hgPause);
    window.addEventListener("resize", this.hgResetGuide);
  }

  componentWillUnmount() {
    this.hgMounted = false;
    document.removeEventListener("visibilitychange", this.hgOnVisibility);
    window.removeEventListener("pagehide", this.hgPause);
    window.removeEventListener("resize", this.hgResetGuide);
    this.hgStop();
  }

  /** 后台及离开时关闭所有轨道；返回时须本人重新打开镜头。 */
  hgOnVisibility = () => { if (document.hidden) this.hgPause(); };
  hgPause = () => {
    this.hgStop();
    if (this.hgMounted) this.setState({ stage: "idle", auto: false, detection: null, torch: false, canTorch: false });
  };

  /** 转屏后丢掉稳定帧，禁止恢复后直接自动拍摄。 */
  hgResetGuide = () => {
    this.hgStable = null;
    this.setState({ auto: false, detection: null });
  };

  /** 终止检测与相机；getUserMedia 未结束时由 generation 检查接管清理。 */
  hgStop() {
    this.hgGeneration++;
    clearTimeout(this.hgTimer);
    if (this.hgFrameCallback !== null) this.hgVideo.current?.cancelVideoFrameCallback?.(this.hgFrameCallback);
    this.hgFrameCallback = null;
    this.hgGuide.close();
    if (this.hgGuideCanvas) this.hgGuideCanvas.width = this.hgGuideCanvas.height = 0;
    this.hgGuideCanvas = null;
    this.hgStable = null;
    this.hgTaking = false;
    this.hgStream?.getTracks().forEach((track) => {
      track.removeEventListener("ended", this.hgPause);
      track.stop();
    });
    this.hgStream = null;
    if (this.hgVideo.current) this.hgVideo.current.srcObject = null;
  }

  /** deviceId 来自已授权的视频输入选择，未选则倾向后置。 */
  hgStart = async (deviceId = "") => {
    this.hgStop();
    const generation = this.hgGeneration;
    this.setState({ stage: "requesting", auto: false, torch: false, canTorch: false, message: "", detection: null });
    try {
      if (!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error("摄像头仅在安全页面中可用，请改用文件导入。");
      const video = {
        width: { ideal: 1920 }, height: { ideal: 1440 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }),
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
      if (generation !== this.hgGeneration || !this.hgVideo.current || document.hidden) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.hgStream = stream;
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error("相机没有提供可用的视频轨道。");
      track.addEventListener("ended", this.hgPause);
      this.hgVideo.current.srcObject = stream;
      await this.hgVideo.current.play();
      const inputs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (generation !== this.hgGeneration) return;
      this.setState({
        stage: "live",
        device: track.getSettings().deviceId || "",
        devices: inputs.filter((input) => input.kind === "videoinput" && input.deviceId)
          .map((input, index) => ({ value: input.deviceId, label: input.label || `摄像头 ${index + 1}` })),
        canTorch: track.getCapabilities?.().torch === true,
        message: typeof globalThis.ImageCapture === "function" ? "" : "此浏览器从当前视频帧取图；也可用系统相机拍摄后导入。",
      }, () => void this.hgGuideFrame(generation));
    } catch (error) {
      if (generation !== this.hgGeneration) return;
      this.hgStop();
      const message = error instanceof DOMException
        ? "摄像头权限被拒绝、设备忙或不可用。可重新尝试，或从相册和文件导入。"
        : error.message;
      this.setState({ stage: "idle", message });
    }
  };

  /** 仅当视频已提供实际帧时编码；取景与手动视频快门使用不同的长边。 */
  async hgVideoFrame(maxEdge, quality) {
    const video = this.hgVideo.current;
    if (!video || video.readyState < 2 || video.videoWidth < 2 || video.videoHeight < 2) throw new Error("相机画面尚未就绪。");
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
    try {
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("无法取得相机画面。");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob?.size) throw new Error("相机没有产生有效照片。");
      return blob;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  /** 实时找边传递独占 RGBA 缓冲，不在两线程间重复编解码 JPEG。 */
  hgReadGuideFrame(video) {
    const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(2, Math.round(video.videoWidth * scale));
    const height = Math.max(2, Math.round(video.videoHeight * scale));
    const canvas = this.hgGuideCanvas ??= document.createElement("canvas");
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    if (!ctx) throw new Error("无法分析视频画面。");
    ctx.drawImage(video, 0, 0, width, height);
    return { width, height, pixels: ctx.getImageData(0, 0, width, height).data.buffer };
  }

  /** 至多 8 Hz 且仅一帧在途；支持时等候新视频帧，切镜/退出时取消。 */
  async hgGuideFrame(generation) {
    if (!this.hgStream || generation !== this.hgGeneration) return;
    const started = performance.now();
    try {
      const video = this.hgVideo.current;
      if (!this.hgTaking && this.state.mode !== "photo" && video?.readyState >= 2) {
        const frame = this.hgReadGuideFrame(video);
        const detection = await this.hgGuide.run("guide", frame, { transfer: [frame.pixels] });
        if (generation !== this.hgGeneration || this.hgTaking) return;
        this.setState({ detection });
        this.hgTryAuto(detection);
      }
    } catch {
      if (generation === this.hgGeneration && !this.hgTaking) {
        this.hgStable = null;
        this.setState({ detection: null });
      }
    } finally {
      if (generation === this.hgGeneration && this.hgGuide.hgStatus !== "unavailable") {
        this.hgTimer = setTimeout(() => {
          const video = this.hgVideo.current;
          if (generation !== this.hgGeneration || !video) return;
          if (video.requestVideoFrameCallback) {
            this.hgFrameCallback = video.requestVideoFrameCallback(() => {
              this.hgFrameCallback = null;
              void this.hgGuideFrame(generation);
            });
          } else void this.hgGuideFrame(generation);
        }, Math.max(0, 125 - (performance.now() - started)));
      }
    }
  }

  /** 可选自动快门由连续低漂移帧触发，任何失败都须重新计时。 */
  hgTryAuto(detection) {
    if (!this.state.auto || this.state.mode === "photo" || !detection.stable || document.hidden) {
      this.hgStable = null;
      return;
    }
    const stable = this.hgStable;
    const now = performance.now();
    if (!stable || now - stable.last > 450 || detection.corners.some(([x, y], index) =>
      Math.hypot(x - stable.corners[index][0], y - stable.corners[index][1]) > 0.01)) {
      this.hgStable = { corners: detection.corners, since: now, last: now };
      return;
    }
    stable.last = now;
    if (now - stable.since >= 650) void this.hgTakePhoto();
  }

  /** 首选静态照片，接口不可用时以当前视频帧取图；导入层始终重新检测边框。 */
  hgTakePhoto = async () => {
    if (this.hgTaking || this.state.stage !== "live" || !this.hgStream || this.hgVideo.current?.readyState < 2) return;
    this.hgTaking = true;
    const generation = this.hgGeneration;
    this.hgStable = null;
    this.setState({ stage: "shooting", auto: false });
    try {
      let blob = null;
      if (typeof globalThis.ImageCapture === "function") {
        try {
          blob = await new globalThis.ImageCapture(this.hgStream.getVideoTracks()[0]).takePhoto();
        } catch { /* 仅在静态摄像头接口不可用时以视频帧降级。 */ }
      }
      if (generation !== this.hgGeneration) return;
      const usedFrame = !blob?.size;
      if (usedFrame) {
        const video = this.hgVideo.current;
        if (Math.min(video.videoWidth, video.videoHeight) < 360) {
          throw new Error("当前视频分辨率太低，请使用系统相机或从相册导入。");
        }
        blob = await this.hgVideoFrame(3508, 0.95);
      }
      if (generation !== this.hgGeneration) return;
      const file = new File([blob], "相机照片", { type: blob.type });
      this.hgStop();
      this.props.onCapture(file, usedFrame ? "已按当前视频帧分辨率取图。" : "", this.state.mode);
    } catch (error) {
      if (generation === this.hgGeneration) {
        this.hgTaking = false;
        this.setState({ stage: "live", message: error.message });
      }
    }
  };

  /** 补光只有在设备声明相应能力时才显示。 */
  hgToggleTorch = async () => {
    const generation = this.hgGeneration;
    try {
      const enabled = !this.state.torch;
      await this.hgStream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: enabled }] });
      if (generation === this.hgGeneration) this.setState({ torch: enabled });
    } catch {
      if (generation === this.hgGeneration) this.setState({ message: "当前相机无法切换补光。" });
    }
  };

  /** SVG 和视频共享边界，以同一像素坐标显示检测框，不推断静态原图比例。 */
  renderViewfinder() {
    const { detection } = this.state;
    return (
      <div className={styles.viewfinder}>
        <video ref={this.hgVideo} muted playsInline aria-label="取景画面" />
        {this.state.mode !== "photo" && detection?.corners && (
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            <polygon points={detection.corners.map((p) => p.join(",")).join(" ")} vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>
    );
  }

  /** 相机的控件在视频像素之外，持续保留手动快门和退出。 */
  renderControls() {
    const { stage, devices, device, canTorch, torch, auto, detection, message, mode, engine } = this.state;
    return (
      <>
        {message && <p>{message}</p>}
        {stage === "live" && <p role="status">{mode === "photo" ? "照片保留全图。" : engine === "loading" || engine === "idle"
          ? "正在准备取景引擎…" : hgHints[engine === "unavailable" ? "engine" : detection?.issue || (detection ? "ready" : "corners")]}</p>}
        <div className={styles.filters} aria-label="拍摄模式">
          {hgCaptureModes.map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value}
            disabled={stage === "shooting"} onClick={() => {
              this.hgStable = null;
              this.setState({ mode: value, auto: false, detection: null });
            }}>{label}</button>)}
        </div>
        <div className={styles.actions}>
          {stage === "idle" && <button type="button" onClick={() => void this.hgStart()}>打开摄像头</button>}
          {stage === "requesting" && <span>正在等待摄像头授权…</span>}
          {devices.length > 1 && (
            <HGDropdownSelector id="hg-scan-camera" disabled={stage !== "live"} options={devices} value={device}
              placeholder="切换摄像头" onChange={this.hgStart} />
          )}
          {stage === "live" && canTorch && <button type="button" aria-pressed={torch} onClick={this.hgToggleTorch}>补光</button>}
          {stage === "live" && engine === "unavailable" && mode !== "photo" && <button type="button" onClick={() => {
            this.hgGuide.close();
            void this.hgGuideFrame(this.hgGeneration);
          }}>重试自动找边</button>}
          {stage === "live" && HG_SCAN_AUTO_CAPTURE && mode !== "photo" && engine === "ready" && (
            <label><input type="checkbox" checked={auto} onChange={(event) => this.setState({ auto: event.target.checked })} /> 自动快门</label>
          )}
          {(stage === "live" || stage === "shooting") && (
            <button type="button" data-primary disabled={stage === "shooting"} onClick={this.hgTakePhoto}>
              {stage === "shooting" ? "正在拍摄…" : "拍一页"}
            </button>
          )}
          <button type="button" onClick={this.props.onClose}>关闭取景</button>
          <span className={styles.muted}>已扫描 {this.props.pageCount} 页</span>
        </div>
      </>
    );
  }

  render() {
    return (
      <section className={styles.panel} aria-label="摄像头扫描">
        {this.renderViewfinder()}
        {this.renderControls()}
      </section>
    );
  }
}

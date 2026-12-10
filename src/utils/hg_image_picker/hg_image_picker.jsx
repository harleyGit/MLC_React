import React from "react";
import HGImageCrop from "../../components/hg_image_crop/hg_image_crop.jsx";
import HGUpload from "../../components/hg_upload/hg_upload.jsx";
import { hgGetMediaSceneOptions } from "../../modules/net_handle/hg_media_scene_options.jsx";
import { hgCreateImageBatch } from "./hg_image_batch.js";
import { HG_IMAGE_MIB, hgFindImageScene, hgImagePickerPolicy, hgValidateImageFile } from "./hg_image_picker_policy.js";
import styles from "./hg_image_picker.module.css";

/** @typedef {import("./hg_image_selection.js").HGSelectedImage} HGSelectedImage */
const hgEmptyImages = []; // 缺省空选择，组件不会修改调用方的值。
const hgMIMENames = { "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP", "image/avif": "AVIF", "image/svg+xml": "SVG" }; // 本地输入类型名，不作为请求参数。
let hgImagePickerKey = 0; // 本地选择稳定键；不参与服务端身份或授权。
const hgSizeLabel = (hgBytes) => hgBytes < 10240 ? `${hgBytes} B` : `${Number((hgBytes / HG_IMAGE_MIB).toFixed(2))} MiB`;

/** 以已启用的文件场景限制选择和输出，用通用照片墙与裁切器处理本地图片。上传及业务绑定由调用方负责。 */
/** @extends {React.Component<Partial<typeof HGImagePicker.defaultProps>>} */
export default class HGImagePicker extends React.Component {
  static defaultProps = {
    purpose: "", // 场景策略标识；空或未知时禁止本地选择。
    /** 受控图片集合；缺省空数组。首项为商品主图；不会在此修改原数组。 @type {HGSelectedImage[]} */
    value: hgEmptyImages,
    /** 业务数量上限；缺省使用场景上限，正整数只能收紧。 @type {number|undefined} */
    maxCount: undefined,
    localSourceConversion: false, // 默认只接受场景已有的源图类型；开启后 AVIF、SVG 先转位图再上传。
    /** 原生文件控件 ID；缺省不生成 id。 @type {string|undefined} */
    id: undefined,
    uploadText: "选择图片", // 默认照片墙按钮文案。
    title: "编辑图片", // 默认编辑器标题。
    disabled: false, // 业务占用时禁用变更，保留已有图片预览。
    readOnly: false, // 只预览时不加载场景，不创建选择或写入入口。
    allowReplace: true, // 默认允许替换单张；复用历史图的业务可禁用替换。
    /** 服务端地址的展示映射；缺省直接展示 url，不修改业务持久化地址。 @type {((url: string) => string)|undefined} */
    getPreviewURL: undefined,
    /** 受控集合变化回调；缺省禁用修改。 @type {((images: HGSelectedImage[]) => void)|undefined} */
    onChange: undefined,
    /** 本地读图、编辑或移除期间的状态；缺省不通知。 @type {((busy: boolean) => void)|undefined} */
    onBusyChange: undefined,
    /** 移除受控项前可返回 false 保留；缺省只解除本地选择，不删远端对象。 @type {((image: HGSelectedImage) => boolean|void|Promise<boolean|void>)|undefined} */
    onRemove: undefined,
  };

  state = {
    hgScene: null, // 后端返回的场景记录；尚未取得时不能选择。
    hgScenePurpose: "", // 场景读取时的编辑用途；空表示没有可用规则。
    hgSceneLoading: false, // 首次或重试读取中的状态。
    hgSceneError: "", // 不提供静态规则降级，失败后显示重试。
    hgBusy: false, // 处理当前批次、编辑一张或等待删除确认。
    hgError: "", // 本地处理失败反馈；部分成功时不回滚其余项。
    hgNotice: "", // 低清、超出名额等非阻塞结果。
    hgPreviewURLs: new Map(), // 调用方未提供预览时，由此实例管理本地文件的临时地址。
  };
  hgRequest = null; // 可取消场景读取；用途变化时旧响应不再生效。
  hgWork = null; // 本地处理同步门闩；空表示未运行。
  hgEditor = React.createRef(); // 复用 HGImageCrop 单图编辑会话。
  hgFallbackURLs = new Map(); // 快照键到 {file, url}；不回收调用方传入的地址。

  componentDidMount() {
    this.hgSyncPreviews();
    if (!this.props.readOnly) this.hgLoadScene();
  }

  componentDidUpdate(hgPreviousProps) {
    if (hgPreviousProps.value !== this.props.value) this.hgSyncPreviews();
    if (hgPreviousProps.purpose !== this.props.purpose || hgPreviousProps.readOnly !== this.props.readOnly) {
      this.hgCancelWork();
      this.hgRequest?.abort();
      if (!this.props.readOnly) this.hgLoadScene();
      else this.setState({ hgScene: null, hgScenePurpose: "", hgSceneLoading: false, hgSceneError: "" });
    }
  }

  componentWillUnmount() {
    this.hgRequest?.abort();
    this.hgWork?.abort();
    this.hgWork = null;
    for (const hgEntry of this.hgFallbackURLs.values()) URL.revokeObjectURL(hgEntry.url);
    this.hgFallbackURLs.clear();
  }

  hgSyncPreviews() {
    const hgNeeded = new Map(this.props.value
      .filter((hgItem) => hgItem.file && !hgItem.preview && !hgItem.url).map((hgItem) => [hgItem.key, hgItem.file]));
    let hgChanged = false;
    for (const [hgKey, hgEntry] of this.hgFallbackURLs) {
      if (hgNeeded.get(hgKey) === hgEntry.file) continue;
      URL.revokeObjectURL(hgEntry.url);
      this.hgFallbackURLs.delete(hgKey);
      hgChanged = true;
    }
    for (const [hgKey, hgFile] of hgNeeded) {
      if (this.hgFallbackURLs.has(hgKey)) continue;
      this.hgFallbackURLs.set(hgKey, { file: hgFile, url: URL.createObjectURL(hgFile) });
      hgChanged = true;
    }
    if (hgChanged) this.setState({ hgPreviewURLs: new Map(this.hgFallbackURLs) });
  }

  hgLoadScene = async () => {
    this.hgRequest?.abort();
    const hgRequest = new AbortController();
    const { purpose, maxCount, localSourceConversion } = this.props; // 场景、业务张数上限及本地源图转码开关。
    this.hgRequest = hgRequest;
    this.setState({ hgScene: null, hgScenePurpose: "", hgSceneLoading: true, hgSceneError: "" });
    try {
      const hgScene = await hgFindImageScene(purpose, hgGetMediaSceneOptions, hgRequest.signal);
      hgImagePickerPolicy(purpose, hgScene, maxCount, localSourceConversion); // 未找到可上传的成品格式时不启用选择。
      if (!hgRequest.signal.aborted) this.setState({ hgScene, hgScenePurpose: purpose, hgSceneLoading: false });
    } catch (hgError) {
      if (!hgRequest.signal.aborted) {
        this.setState({ hgSceneLoading: false, hgSceneError: hgError?.message || "图片场景加载失败，请重试。" });
      }
    }
  };

  hgGetPolicy() {
    const { purpose, maxCount, readOnly, localSourceConversion } = this.props; // 业务用途、张数上限、只读状态及本地源图转码开关。
    const { hgScene, hgScenePurpose } = this.state;
    // 用途切换的 render 可能先于 componentDidUpdate；旧配置不能用于新的业务用途。
    if (readOnly || !hgScene || purpose !== hgScenePurpose) return null;
    try {
      return hgImagePickerPolicy(purpose, hgScene, maxCount, localSourceConversion);
    } catch {
      return null;
    }
  }

  hgCanChange = () => !this.hgWork && !this.props.disabled && !this.props.readOnly && Boolean(this.props.onChange);

  /** 保证不同时解码多张；切换用途或离页会中断，并禁止迟到结果回写草稿。 */
  hgRun = async (hgAction) => {
    if (!this.hgCanChange()) return;
    const hgWork = new AbortController();
    this.hgWork = hgWork;
    this.props.onBusyChange?.(true);
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      await hgAction(hgWork.signal);
    } catch (hgError) {
      if (!hgWork.signal.aborted) this.setState({ hgError: hgError?.message || "图片处理失败，请重试。" });
    } finally {
      if (this.hgWork === hgWork) {
        this.hgWork = null;
        this.setState({ hgBusy: false });
        this.props.onBusyChange?.(false);
      }
    }
  };

  hgCancelWork = () => {
    this.hgWork?.abort();
    this.hgEditor.current?.hgCancel();
  };

  hgMakeItems(hgFile, hgResult, hgReplaceKey) {
    return hgResult.outputs.map((hgOutput, hgIndex) => ({
      ...hgOutput,
      key: hgIndex === 0 && hgReplaceKey ? hgReplaceKey : `hg-local-image-${++hgImagePickerKey}`,
      originalFile: hgFile,
      transform: hgResult.transform,
      ...(hgResult.outputs.length > 1 ? { part: hgIndex + 1 } : {}),
    }));
  }

  /** 单项用途立即打开裁切；商品选择默认批量标准化，之后仍可从原图重新编辑。 */
  hgSelect = (hgFiles, hgReplaceKey) => this.hgRun(async (hgSignal) => {
    const hgPolicy = this.hgGetPolicy();
    if (!hgPolicy || !hgFiles.length) return;
    const hgCurrent = this.props.value;
    const hgReplace = hgReplaceKey ? hgCurrent.findIndex((hgItem) => hgItem.key === hgReplaceKey) : -1;
    if (hgReplaceKey && hgReplace < 0) return;
    const hgSlots = hgPolicy.count - hgCurrent.length + (hgReplace >= 0 ? 1 : 0); // 旧图和本地稿占同一业务名额。
    if (hgSlots <= 0) throw new Error(`最多选择 ${hgPolicy.count} 张图片。`);
    const hgSingle = hgPolicy.count === 1 || hgReplace >= 0;
    const hgCandidates = hgFiles.slice(0, hgSingle ? 1 : hgSlots);
    const hgAdded = [];
    const hgErrors = []; // 每批最多与名额同数的文件；UI 仅显示首个失败和总数。
    let hgLow = 0;
    let hgSkipped = hgFiles.length - hgCandidates.length; // 初始超出名额；切片也可能占用后续名额。
    const hgInteractive = hgSingle || (hgPolicy.split && hgCandidates.length === 1);
    const hgBatch = hgInteractive ? null : hgCreateImageBatch(hgSignal);
    try {
      for (const [hgIndex, hgCandidate] of hgCandidates.entries()) { // 位置用于剩余名额统计，候选可能缺少浏览器 MIME。
        const hgRemaining = hgSlots - hgAdded.length;
        if (hgRemaining <= 0) {
          hgSkipped += hgCandidates.length - hgIndex;
          break;
        }
        try {
          const hgFile = hgValidateImageFile(hgCandidate, hgPolicy); // 使用兼容 MIME 缺失后的原图继续去重、解码和编辑。
          // 用文件元数据识别常见重复选择，不把它当成内容哈希或服务端去重凭证。
          const hgDuplicate = [...hgCurrent.filter((_, hgIndex) => hgIndex !== hgReplace), ...hgAdded].some(({ originalFile }) =>
            originalFile && originalFile.name === hgFile.name && originalFile.size === hgFile.size &&
            originalFile.type === hgFile.type && originalFile.lastModified === hgFile.lastModified);
          if (hgDuplicate) throw new Error("这张图片已选过。");
          const hgResult = hgInteractive
            ? await this.hgEditor.current.hgEdit(hgFile, hgPolicy, undefined, hgSingle ? 1 : hgRemaining)
            : await hgBatch.process(hgFile, hgPolicy, hgRemaining);
          if (!hgResult) return; // 用户取消保留原选择，不生成空图片项。
          hgSignal.throwIfAborted();
          hgAdded.push(...this.hgMakeItems(hgFile, hgResult, hgReplaceKey));
          if (hgResult.lowResolution) hgLow += 1;
        } catch (hgError) {
          hgSignal.throwIfAborted();
          hgErrors.push(hgError?.message || "该图片处理失败。");
        }
      }
    } finally {
      hgBatch?.close();
    }
    hgSignal.throwIfAborted();
    if (this.props.value !== hgCurrent && (this.props.value.length !== hgCurrent.length ||
        hgCurrent.some((hgItem, hgIndex) => this.props.value[hgIndex] !== hgItem))) {
      throw new Error("图片集合已变化，请重新选择。"); // 不以批处理前的快照覆盖业务方更新。
    }
    if (hgAdded.length) {
      const hgNext = [...hgCurrent]; // 替换不改变对应 SKU 或首图顺序。
      if (hgReplace >= 0) hgNext.splice(hgReplace, 1, ...hgAdded);
      else hgNext.push(...hgAdded);
      this.props.onChange(hgNext);
    }
    this.setState({
      hgError: hgErrors.length ? `${hgErrors.length} 张未加入：${hgErrors[0]}` : "",
      hgNotice: [
        hgSkipped ? `本次选择超出名额，${hgSkipped} 张未加入。` : "",
        hgLow ? `${hgLow} 张图片放大了原图，建议核对清晰度。` : "",
      ].filter(Boolean).join(" "),
    });
  });

  hgEditItem = (hgItem) => this.hgRun(async (hgSignal) => {
    const hgPolicy = this.hgGetPolicy();
    if (!hgPolicy || !hgItem.originalFile || hgItem.url || hgItem.part) return;
    const hgOutput = await this.hgEditor.current.hgEdit(hgItem.originalFile, hgPolicy, hgItem.transform);
    if (!hgOutput || hgSignal.aborted) return;
    const [hgEdited] = this.hgMakeItems(hgItem.originalFile, hgOutput, hgItem.key);
    this.props.onChange(this.props.value.map((hgEntry) => hgEntry.key === hgItem.key ? hgEdited : hgEntry));
  });

  hgRemove = async (hgItem) => {
    await this.hgRun(async (hgSignal) => {
      const hgImage = this.props.value.find(({ key }) => hgItem.uid === key);
      if (!hgImage || await this.props.onRemove?.(hgImage) === false || hgSignal.aborted) return;
      this.props.onChange(this.props.value.filter(({ key }) => key !== hgImage.key));
    });
    return false; // value 由业务回填；不允许 HGUpload 再移除一次。
  };

  hgMove = (hgSource, hgTarget) => {
    if (!this.hgCanChange() || !this.hgGetPolicy()?.sortable || hgSource === hgTarget) return;
    const hgNext = [...this.props.value];
    const hgFrom = hgNext.findIndex(({ key }) => key === hgSource);
    const hgTo = hgNext.findIndex(({ key }) => key === hgTarget);
    if (hgFrom < 0 || hgTo < 0) return;
    const [hgImage] = hgNext.splice(hgFrom, 1);
    hgNext.splice(hgTo, 0, hgImage);
    this.props.onChange(hgNext);
  };

  renderItemFooter(hgIndex, hgPolicy, hgDisabled) {
    const hgImages = this.props.value;
    const hgItem = hgImages[hgIndex];
    return (
      <div className={styles.itemFooter}>
        {hgPolicy?.cover && hgIndex === 0 && <span className={styles.badge}>商品主图</span>}
        {!hgDisabled && hgPolicy && (
          <div className={styles.actions}>
            {hgItem.originalFile && !hgItem.url && !hgItem.part && <button type="button" onClick={() => this.hgEditItem(hgItem)}>编辑</button>}
            {hgPolicy.sortable && hgIndex > 0 && <button type="button" onClick={() => this.hgMove(hgItem.key, hgImages[hgIndex - 1].key)}>前移</button>}
            {hgPolicy.sortable && hgIndex + 1 < hgImages.length && <button type="button" onClick={() => this.hgMove(hgItem.key, hgImages[hgIndex + 1].key)}>后移</button>}
            {hgPolicy.cover && hgIndex > 0 && <button type="button" onClick={() => this.hgMove(hgItem.key, hgImages[0].key)}>设为主图</button>}
          </div>
        )}
      </div>
    );
  }

  renderScene(hgPolicy) {
    const { hgSceneLoading, hgSceneError } = this.state;
    if (this.props.readOnly) return null;
    if (hgSceneLoading) return <p role="status">正在读取图片上传场景…</p>;
    if (hgSceneError) return <p role="alert" className={styles.error}>{hgSceneError} <button type="button" onClick={this.hgLoadScene}>重试读取</button></p>;
    if (!hgPolicy) return null;
    const hgSize = hgPolicy.split ? "每张或每片不超过 800×800 px" : `输出 ${hgPolicy.width}×${hgPolicy.height} px`;
    return (
      <p className={styles.hint}>文件场景：{hgPolicy.label} · {hgPolicy.sourceMimes.map((hgMime) => hgMIMENames[hgMime]).join(" / ")}
        {" · "}原图 ≤ {hgSizeLabel(hgPolicy.sourceMax)} · {hgSize} · {this.props.value.length}/{hgPolicy.count} 张
        {hgPolicy.sortable && " · 支持拖入文件与拖拽排序"}
      </p>
    );
  }

  render() {
    const hgPolicy = this.hgGetPolicy();
    const { id, value, disabled, readOnly, allowReplace, getPreviewURL, uploadText, title, onChange } = this.props;
    const { hgBusy, hgError, hgNotice, hgPreviewURLs } = this.state;
    const hgDisabled = disabled || readOnly || hgBusy || !onChange || !hgPolicy; // 未取得启用场景的规则时只保留现有预览。
    const hgFiles = value.map((hgItem, hgIndex) => ({
      uid: hgItem.key, type: hgItem.file?.type, name: hgItem.name || hgItem.file?.name || `图片 ${hgIndex + 1}`,
      url: hgItem.preview || (hgItem.url && (getPreviewURL?.(hgItem.url) ?? hgItem.url)) || hgPreviewURLs.get(hgItem.key)?.url,
    }));
    return (
      <div className={styles.picker} aria-busy={this.state.hgSceneLoading || hgBusy}>
        {this.renderScene(hgPolicy)}
        <HGUpload
          id={id} fileList={hgFiles} imageFit="contain" uploadText={uploadText}
          maxCount={hgPolicy?.count ?? 0} multiple={hgPolicy?.count > 1}
          accept={hgPolicy?.accept ?? ""} disabled={hgDisabled}
          allowDrop={Boolean(hgPolicy) && !readOnly} allowReplace={Boolean(hgPolicy) && allowReplace}
          onFilesSelected={this.hgSelect} onRemove={this.hgRemove} onSort={hgPolicy?.sortable ? this.hgMove : undefined}
          renderItemFooter={(_, hgIndex) => this.renderItemFooter(hgIndex, hgPolicy, hgDisabled)}
        />
        {hgBusy && <p role="status">正在处理图片… <button type="button" onClick={this.hgCancelWork}>取消处理</button></p>}
        {hgError && <p role="alert" className={styles.error}>{hgError}</p>}
        {hgNotice && <p role="status" className={styles.hint}>{hgNotice}</p>}
        <HGImageCrop ref={this.hgEditor} title={title} />
      </div>
    );
  }
}

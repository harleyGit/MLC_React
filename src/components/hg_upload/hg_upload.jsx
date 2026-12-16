import React from "react";
import HGIconPage from "../hg_icon/hg_icon_page.jsx";
import styles from "./hg_upload.module.css";

let hgUploadUid = 0;

/**
 * @typedef {object} HGUploadItem
 * @property {string} uid 必填；稳定的本地或业务键。
 * @property {string} [name] 文件显示名；缺省显示“图片”或“文件”。
 * @property {string} [type] 文件 MIME；缺省可用预览地址判断是否为图片。
 * @property {string} [url] 优先展示的地址；空值时使用 thumbUrl。
 * @property {string} [thumbUrl] 回退缩略图地址；默认无。
 * @property {number} [size] 文件字节数；远程项可省略。
 * @property {File} [originFileObj] 仅本地项拥有的原始或已处理文件。
 * @property {"ready"|"done"|"uploading"|"error"|"removed"} [status] 默认无状态提示。
 */

/**
 * 照片墙式上传组件。
 * 支持图片与普通文件、受控文件列表、上传前转换、自定义上传、图片预览和删除。
 */
/** @extends {React.Component<Partial<typeof HGUpload.defaultProps>>} */
export default class HGUpload extends React.Component {
  static defaultProps = {
    /** 文件类型筛选，默认空字符串允许任意文件；语法同 input accept。 */
    accept: "",
    /** 默认允许选择和操作文件；true 禁用上传入口。 */
    disabled: false,
    /** 受控文件列表，默认 undefined 使用内部列表；不能默认 [] 以免改变受控模式。 @type {HGUploadItem[]|undefined} */
    fileList: undefined,
    /** 非受控初始文件列表，默认 []；每项应有稳定 uid。 @type {HGUploadItem[]} */
    defaultFileList: [],
    /** 列表展示样式，默认 picture-card 照片墙。 */
    listType: "picture-card",
    /** 文件数量上限，默认 8，达到后隐藏入口。 */
    maxCount: 8,
    /** 默认允许一次选择多个文件，false 限制单次选择。 */
    multiple: true,
    /** 上传卡片文字，默认“上传”。 @type {React.ReactNode} */
    uploadText: "上传",
    /** 自定义上传入口，默认 undefined 使用内置图标和文字。 @type {React.ReactNode} */
    children: undefined,
    /** 原生文件输入 id，默认 undefined。 @type {string|undefined} */
    id: undefined,
    /** 上传地址，默认 undefined；没有 action/customRequest 时只维护文件列表。 @type {string|undefined} */
    action: undefined,
    /** 上传字段名，默认 file，供 FormData 或 customRequest 使用。 */
    name: "file",
    /** 原生上传请求方法，默认 POST。 */
    method: "POST",
    /** 附加请求头，默认 undefined 不添加；凭据由调用方现有请求契约管理。 @type {HeadersInit|undefined} */
    headers: undefined,
    /** 默认仅同源携带凭据；true 使用 fetch credentials=include。 */
    withCredentials: false,
    /** 上传前转换/校验，返回 false 跳过、File/Blob 替换文件，支持 Promise；默认 undefined。 @type {Function|undefined} */
    beforeUpload: undefined,
    /** 自定义上传函数，接收 {file, filename} 并返回响应；默认 undefined 使用 action。 @type {Function|undefined} */
    customRequest: undefined,
    /** 列表变化通知 {file, fileList}，默认 undefined；受控模式由父级回填。 @type {Function|undefined} */
    onChange: undefined,
    /** 上传成功通知 (response, file)，默认 undefined。 @type {Function|undefined} */
    onSuccess: undefined,
    /** 上传前或上传失败通知 (error, file)，默认 undefined。 @type {Function|undefined} */
    onError: undefined,
    /** 移除前通知，返回 false 可阻止移除；默认 undefined 允许移除。 @type {Function|undefined} */
    onRemove: undefined,
    /** 图片预览回调，默认 undefined 使用内置预览。 @type {Function|undefined} */
    onPreview: undefined,
    /** 受控选择模式：(files, replaceUid)；缺省沿用 beforeUpload/上传流程，空 replaceUid 表示追加。 @type {((files: File[], replaceUid: string) => void)|undefined} */
    onFilesSelected: undefined,
    /** 默认不接收拖入的本地文件；配置 onFilesSelected 后才可启用。 */
    allowDrop: false,
    /** 受控选择模式下是否提供替换卡片；缺省不显示。 */
    allowReplace: false,
    /** 缩略适配默认 cover；商品图片使用 contain 不裁边。 */
    imageFit: "cover",
    /** 卡片下方附加内容 (item, index)；默认不渲染。 @type {((item: HGUploadItem, index: number) => React.ReactNode)|undefined} */
    renderItemFooter: undefined,
    /** 卡片拖动排序 (sourceUid, targetUid)；缺省不拖动。 @type {((sourceUid: string, targetUid: string) => void)|undefined} */
    onSort: undefined,
  };

  state = {
    hgInnerFileList: this.props.defaultFileList || [], // 非受控文件列表；空数组表示尚未选择文件。
    hgPreviewItem: null, // 正在预览的图片项；null 表示预览弹窗关闭。
  };

  hgObjectURLs = new Map(); // 组件为本地文件创建的临时地址，键为文件 uid，卸载或删除时释放。
  hgInputRef = React.createRef(); // 隐藏文件输入，用于上传卡片触发系统选择器。
  hgReplaceUid = ""; // 本次文件对话框替换的键；空值表示追加选择。
  hgDraggedUid = ""; // 仅本照片墙的拖动起点；外部数据不会决定移动的文件。

  componentWillUnmount() {
    this.hgObjectURLs.forEach((hgURL) => URL.revokeObjectURL(hgURL));
    this.hgObjectURLs.clear();
  }

  /** 返回当前受控或非受控文件列表。 */
  hgGetFileList = () => this.props.fileList ?? this.state.hgInnerFileList;

  /** 同步列表并向调用方报告 Ant Upload 风格的变更信息。 */
  hgChangeFileList = (hgFile, hgFileList) => {
    if (this.props.fileList === undefined) {
      this.setState({ hgInnerFileList: hgFileList });
    }
    this.props.onChange?.({ file: hgFile, fileList: hgFileList });
  };

  /** 为选择文件生成稳定展示项，图片临时地址只由本组件负责回收。 */
  hgCreateItem = (hgFile) => {
    const hgUid = `hg-upload-${Date.now()}-${hgUploadUid++}`; // 单页生命周期内稳定且唯一的列表键。
    const hgIsImage = hgFile.type.startsWith("image/"); // MIME 以 image/ 开头时提供缩略图和预览。
    const hgURL =
      hgIsImage && this.props.fileList === undefined
        ? URL.createObjectURL(hgFile)
        : ""; // 受控模式由调用方提供 URL，避免组件失去 uid 后无法及时回收地址。
    if (hgURL) this.hgObjectURLs.set(hgUid, hgURL);
    return {
      uid: hgUid,
      name: hgFile.name,
      status: "ready",
      type: hgFile.type,
      size: hgFile.size,
      originFileObj: hgFile,
      thumbUrl: hgURL,
      url: hgURL,
    };
  };

  /** 选择后依次执行 beforeUpload，允许裁切组件异步替换原始 File。 */
  hgHandleSelect = async (hgEvent) => {
    const hgSelected = Array.from(hgEvent.target.files || []); // 本次系统选择结果；取消时为空数组。
    hgEvent.target.value = "";
    if (!hgSelected.length || this.props.disabled) return;
    if (this.props.onFilesSelected) {
      const hgReplaceUid = this.hgReplaceUid;
      this.hgReplaceUid = "";
      this.props.onFilesSelected(hgSelected, hgReplaceUid);
      return;
    }

    let hgFileList = [...this.hgGetFileList()]; // 逐个追加，确保 maxCount 在多选时同样生效。
    const hgSlots = Math.max(0, this.props.maxCount - hgFileList.length); // 本次最多可接收的剩余数量。
    for (const hgOriginalFile of hgSelected.slice(0, hgSlots)) {
      let hgFile = hgOriginalFile; // beforeUpload 可返回裁切或压缩后的 File/Blob。
      try {
        const hgBeforeResult = await this.props.beforeUpload?.(
          hgOriginalFile,
          hgSelected
        );
        if (hgBeforeResult === false) continue;
        if (hgBeforeResult instanceof Blob) {
          hgFile =
            hgBeforeResult instanceof File
              ? hgBeforeResult
              : new File([hgBeforeResult], hgOriginalFile.name, {
                  type: hgBeforeResult.type || hgOriginalFile.type,
                });
        }
      } catch (hgError) {
        this.props.onError?.(hgError, hgOriginalFile);
        continue;
      }

      const hgItem = this.hgCreateItem(hgFile); // 当前文件的展示和上传状态载体。
      hgItem.status =
        this.props.action || this.props.customRequest ? "uploading" : "done";
      hgFileList = [...hgFileList, hgItem];
      this.hgChangeFileList(hgItem, hgFileList);
      if (this.props.action || this.props.customRequest) {
        this.hgUploadFile(hgItem, hgFileList);
      }
    }
  };

  /** 执行 customRequest 或原生 fetch 上传，并更新对应卡片状态。 */
  hgUploadFile = async (hgItem, hgInitialFileList) => {
    try {
      let hgResponse; // 上传服务响应；无 action 时不会进入此方法。
      if (this.props.customRequest) {
        hgResponse = await this.props.customRequest({
          file: hgItem.originFileObj,
          filename: this.props.name || "file",
        });
      } else {
        const hgFormData = new FormData(); // 默认 multipart 字段名为 file，可由 name 覆盖。
        hgFormData.append(this.props.name || "file", hgItem.originFileObj);
        const hgResult = await fetch(this.props.action, {
          method: this.props.method || "POST",
          headers: this.props.headers,
          body: hgFormData,
          credentials: this.props.withCredentials ? "include" : "same-origin",
        });
        if (!hgResult.ok) throw new Error(`上传失败（${hgResult.status}）`);
        const hgContentType = hgResult.headers.get("content-type") || "";
        hgResponse = hgContentType.includes("application/json")
          ? await hgResult.json()
          : await hgResult.text();
      }
      this.hgUpdateItem(
        hgItem.uid,
        { status: "done", response: hgResponse },
        hgInitialFileList
      );
      this.props.onSuccess?.(hgResponse, hgItem.originFileObj);
    } catch (hgError) {
      this.hgUpdateItem(
        hgItem.uid,
        { status: "error", error: hgError },
        hgInitialFileList
      );
      this.props.onError?.(hgError, hgItem.originFileObj);
    }
  };

  /** 不可变更新单个文件，避免异步上传覆盖其他文件的列表变化。 */
  hgUpdateItem = (hgUid, hgPatch, hgFallbackFileList = []) => {
    const hgCurrentFileList = this.hgGetFileList(); // setState 尚未提交时使用刚追加的回退列表。
    const hgSourceFileList = hgCurrentFileList.some(
      (hgItem) => hgItem.uid === hgUid
    )
      ? hgCurrentFileList
      : hgFallbackFileList;
    const hgFileList = hgSourceFileList.map((hgItem) =>
      hgItem.uid === hgUid ? { ...hgItem, ...hgPatch } : hgItem
    );
    const hgFile = hgFileList.find((hgItem) => hgItem.uid === hgUid);
    if (hgFile) this.hgChangeFileList(hgFile, hgFileList);
  };

  /** 删除前允许调用方异步阻止操作，返回 false 时保留文件。 */
  hgRemove = async (hgItem) => {
    if (this.props.disabled) return;
    const hgAllowed = await this.props.onRemove?.(hgItem);
    if (hgAllowed === false) return;
    const hgFileList = this.hgGetFileList().filter(
      (hgFile) => hgFile.uid !== hgItem.uid
    );
    const hgObjectURL = this.hgObjectURLs.get(hgItem.uid); // 仅释放组件自己创建的地址。
    if (hgObjectURL) URL.revokeObjectURL(hgObjectURL);
    this.hgObjectURLs.delete(hgItem.uid);
    this.setState((hgState) => ({
      hgPreviewItem:
        hgState.hgPreviewItem?.uid === hgItem.uid
          ? null
          : hgState.hgPreviewItem,
    }));
    this.hgChangeFileList({ ...hgItem, status: "removed" }, hgFileList);
  };

  /** 图片卡片可打开原图预览；普通文件不展示预览入口。 */
  hgPreview = (hgItem) => {
    this.props.onPreview?.(hgItem);
    this.setState({ hgPreviewItem: hgItem });
  };

  /** 复用唯一系统选择器；替换时明确只挑一张。 */
  hgOpenInput = (hgReplaceUid = "") => {
    const hgInput = this.hgInputRef.current;
    if (!hgInput || this.props.disabled) return;
    this.hgReplaceUid = hgReplaceUid;
    hgInput.multiple = !hgReplaceUid && this.props.multiple && this.props.maxCount > 1;
    hgInput.click();
  };

  hgDragFilesOver = (hgEvent) => {
    if (!this.props.allowDrop || !hgEvent.dataTransfer.types.includes("Files")) return;
    hgEvent.preventDefault(); // 即使暂时禁用也阻止浏览器导航到本地文件。
    hgEvent.dataTransfer.dropEffect = this.props.disabled ? "none" : "copy";
  };

  hgDropFiles = (hgEvent) => {
    if (!this.props.allowDrop || !hgEvent.dataTransfer.types.includes("Files")) return;
    hgEvent.preventDefault();
    if (!this.props.disabled) this.props.onFilesSelected?.(Array.from(hgEvent.dataTransfer.files), "");
  };

  /** 排序仅接受本实例拖动；系统拖来的文件仍由父级文件输入入口处理。 */
  hgDragItem = (hgEvent, hgUid) => {
    this.hgDraggedUid = hgUid;
    hgEvent.dataTransfer.setData("text/plain", hgUid); // Firefox 要求写入拖动数据才开始原生拖动。
    hgEvent.dataTransfer.effectAllowed = "move";
  };

  hgDragItemOver = (hgEvent) => {
    if (!this.hgDraggedUid || this.props.disabled || hgEvent.dataTransfer.types.includes("Files")) return;
    hgEvent.preventDefault();
    hgEvent.dataTransfer.dropEffect = "move";
  };

  hgDropItem = (hgEvent, hgUid) => {
    if (!this.hgDraggedUid || this.props.disabled || hgEvent.dataTransfer.types.includes("Files")) return;
    hgEvent.preventDefault();
    this.props.onSort?.(this.hgDraggedUid, hgUid);
    this.hgDraggedUid = "";
  };

  renderFileActions(hgItem, hgIsImage) {
    const { allowReplace, onFilesSelected, disabled } = this.props; // 只预览时仍允许打开大图，不能替换或移除。
    return (
      <div className={styles.fileMask}>
        {hgIsImage && (
          <button type="button" aria-label={`预览 ${hgItem.name || "图片"}`} onClick={() => this.hgPreview(hgItem)}>
            <HGIconPage type="eye" className={styles.actionIcon} />
          </button>
        )}
        {onFilesSelected && allowReplace && (
          <button type="button" aria-label={`替换 ${hgItem.name || "图片"}`} disabled={disabled} onClick={() => this.hgOpenInput(hgItem.uid)}>
            <HGIconPage type="upload" className={styles.actionIcon} />
          </button>
        )}
        <button type="button" aria-label={`删除 ${hgItem.name || "文件"}`} disabled={disabled} onClick={() => this.hgRemove(hgItem)}>
          <HGIconPage type="delete" className={styles.actionIcon} />
        </button>
      </div>
    );
  }

  renderFileItem(hgItem, hgIndex) {
    const hgImageURL = hgItem.url || hgItem.thumbUrl; // 远程 URL 优先，否则使用本地缩略图。
    const hgIsImage =
      hgItem.type?.startsWith("image/") || Boolean(hgImageURL); // 服务端图片可仅提供 URL。
    const hgSortable = !this.props.disabled && Boolean(this.props.onSort); // 受控调用方决定是否接收重排。
    return (
      <div
        key={hgItem.uid || hgItem.url}
        className={styles.fileEntry}
        draggable={hgSortable}
        onDragStart={hgSortable ? (hgEvent) => this.hgDragItem(hgEvent, hgItem.uid) : undefined}
        onDragEnd={() => { this.hgDraggedUid = ""; }}
        onDragOver={this.hgDragItemOver}
        onDrop={(hgEvent) => this.hgDropItem(hgEvent, hgItem.uid)}
      >
        <div className={`${styles.fileItem} ${this.props.imageFit === "contain" ? styles.contain : ""}`}>
          {hgIsImage ? (
            <img src={hgImageURL} alt={hgItem.name || "上传图片"} draggable={false} />
          ) : (
            <div className={styles.filePlaceholder}>
              <HGIconPage type="file" />
              <span>{hgItem.name || "文件"}</span>
            </div>
          )}
          {this.renderFileActions(hgItem, hgIsImage)}
          {hgItem.status === "uploading" && <span className={styles.status}>上传中…</span>}
          {hgItem.status === "error" && (
            <span className={`${styles.status} ${styles.statusError}`}>上传失败</span>
          )}
        </div>
        {this.props.renderItemFooter?.(hgItem, hgIndex)}
      </div>
    );
  }

  renderPreview() {
    const { hgPreviewItem } = this.state; // null 表示不渲染预览遮罩。
    if (!hgPreviewItem) return null;
    return (
      <div
        className={styles.previewOverlay}
        role="dialog"
        aria-modal="true"
        aria-label="图片预览"
        onClick={() => this.setState({ hgPreviewItem: null })}
      >
        <button
          type="button"
          className={styles.previewClose}
          aria-label="关闭预览"
          onClick={() => this.setState({ hgPreviewItem: null })}
        >
          <HGIconPage type="close" className={styles.actionIcon} />
        </button>
        <img
          src={hgPreviewItem.url || hgPreviewItem.thumbUrl}
          alt={hgPreviewItem.name || "图片预览"}
          onClick={(hgEvent) => hgEvent.stopPropagation()}
        />
      </div>
    );
  }

  render() {
    const hgFileList = this.hgGetFileList(); // 当前展示列表，达到上限后隐藏上传卡片。
    const hgShowUpload = hgFileList.length < this.props.maxCount &&
      (!this.props.disabled || Boolean(this.props.onFilesSelected)); // 受控入口处理期间保持占位，避免照片墙跳动。
    return (
      <div className={styles.upload} data-list-type={this.props.listType}
        onDragOver={this.hgDragFilesOver} onDrop={this.hgDropFiles}>
        <div className={styles.list}>
          {hgFileList.map((hgItem, hgIndex) => this.renderFileItem(hgItem, hgIndex))}
          {hgShowUpload && (
            <button
              type="button"
              className={styles.uploadButton}
              disabled={this.props.disabled}
              onClick={() => this.hgOpenInput()}
            >
              <HGIconPage type="plus" />
              <span>{this.props.children || this.props.uploadText}</span>
            </button>
          )}
        </div>
        <input
          ref={this.hgInputRef}
          id={this.props.id}
          className={styles.hiddenInput}
          type="file"
          accept={this.props.accept}
          multiple={this.props.multiple && this.props.maxCount > 1}
          disabled={this.props.disabled}
          onChange={this.hgHandleSelect}
        />
        {this.renderPreview()}
      </div>
    );
  }
}

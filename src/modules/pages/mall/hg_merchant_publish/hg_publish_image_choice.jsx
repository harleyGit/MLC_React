import React from "react";
import HGImagePicker from "../../../../utils/hg_image_picker/hg_image_picker.jsx";
import { normalizeVideoCoverUrl } from "../../bilibili/hg_bili_media_url.js";
import { hgSecureRequestId } from "../hg_mall_security.js";
import styles from "../hg_commerce_studio.module.css";
import workbench from "./hg_merchant_publish.module.css";

/** 由图像本身识别候选：本地使用对象 URL，已上传使用真实资源地址。 */
export function HGPublishImageThumbnail({ hgImage }) {
  const hgSource = hgImage?.preview || (hgImage?.url && normalizeVideoCoverUrl(hgImage.url));
  return hgSource ? <img className={workbench.imageChoiceThumb} src={hgSource} alt="" loading="lazy" /> : null;
}

/** 暂存当前使用点的一次选图，不在用户取消时改动草稿或上传文件。 */
export default class HGPublishImageChoice extends React.Component {
  state = {
    // 已在工作稿复用的原图不能在这里重新裁切，否则会意外修改其他引用。
    hgSelected: this.props.hgSelected.map((hgImage) => ({ ...hgImage, originalFile: undefined })),
    hgProcessing: false, // 原生对话框在本地文件处理完成前不关闭。
    hgError: "", // 超限时保留选图以供调整。
  };
  hgDialog = React.createRef(); // 原生模态层管理键盘焦点及嵌套裁切。

  componentDidMount() { this.hgDialog.current?.showModal(); }

  hgCancel = (hgEvent) => {
    hgEvent?.preventDefault();
    if (!this.state.hgProcessing) this.props.hgOnClose();
  };

  hgToggle = (hgImage) => {
    const { hgMax } = this.props; // 单图点另一张直接替换，多图按点击顺序累加。
    this.setState(({ hgSelected }) => {
      const hgAlreadySelected = hgSelected.some(({ key }) => key === hgImage.key);
      if (hgAlreadySelected) return { hgSelected: hgSelected.filter(({ key }) => key !== hgImage.key), hgError: "" };
      const hgChoice = { ...hgImage, originalFile: undefined };
      if (hgMax === 1) return { hgSelected: [hgChoice], hgError: "" };
      if (hgSelected.length >= hgMax) return null;
      return { hgSelected: [...hgSelected, hgChoice], hgError: "" };
    });
  };

  hgConfirm = () => {
    const hgError = this.props.hgOnConfirm(this.state.hgSelected); // 由草稿所有者校验共享素材容量。
    if (hgError) this.setState({ hgError });
  };

  /** 本地替换引用时分配新键，其他 SKU 或装修区块继续指向原图。 */
  hgUseLocalFiles = (hgNext) => {
    const hgReusable = new Map(this.props.hgItems.map((hgImage) => [hgImage.key, hgImage]));
    const hgSelected = hgNext.map((hgImage) => {
      const hgPrevious = hgReusable.get(hgImage.key);
      return hgPrevious && hgImage.file && hgImage.file !== hgPrevious.file
        ? { ...hgImage, key: hgSecureRequestId() }
        : hgImage;
    });
    this.setState({ hgSelected, hgError: "" });
  };

  renderLibrary() {
    const { hgItems, hgMax, hgOnRefresh, hgLibraryStatus } = this.props; // 工作稿与可复用服务器图片按缩略图展示。
    const { hgSelected, hgProcessing } = this.state;
    return <section className={styles.stack} aria-label="可复用图片">
      <div className={styles.row}>
        <strong>选用已有图片</strong>
        <button type="button" className={styles.secondary} onClick={hgOnRefresh} disabled={hgProcessing}>
          刷新已上传图片
        </button>
      </div>
      {hgLibraryStatus && <small role="status" className={styles.muted}>{hgLibraryStatus}</small>}
      {!hgLibraryStatus && hgItems.length === 0 && <small className={styles.muted}>暂无可复用图片。</small>}
      <div className={workbench.imageChoiceGrid}>
        {hgItems.map((hgImage, hgIndex) => {
          const hgOrder = hgSelected.findIndex(({ key }) => key === hgImage.key);
          const hgCaption = hgImage.name || `图片 ${hgIndex + 1}`;
          return <button type="button" key={hgImage.key} className={workbench.imageChoiceTile}
            title={hgCaption} aria-label={hgCaption} aria-pressed={hgOrder >= 0}
            disabled={hgProcessing || (hgMax > 1 && hgOrder < 0 && hgSelected.length >= hgMax)}
            onClick={() => this.hgToggle(hgImage)}>
            <HGPublishImageThumbnail hgImage={hgImage} />
            <span>{hgOrder >= 0 ? `已选 ${hgOrder + 1}` : hgCaption}</span>
          </button>;
        })}
      </div>
    </section>;
  }

  render() {
    const { hgLabel, hgEditor, hgMax, hgMin = 0 } = this.props;
    const { hgSelected, hgProcessing, hgError } = this.state;
    return <dialog ref={this.hgDialog} className={`${workbench.dialog} ${workbench.imageChoiceDialog}`}
      aria-label={hgLabel} onCancel={this.hgCancel}>
      <section className={styles.stack}>
        <h3>{hgLabel}</h3>
        {hgEditor && <HGImagePicker value={hgSelected} purpose={hgEditor} maxCount={hgMax}
          getPreviewURL={normalizeVideoCoverUrl} localSourceConversion
          title={hgLabel} uploadText="从本地添加"
          onChange={this.hgUseLocalFiles}
          onBusyChange={(hgBusy) => this.setState({ hgProcessing: hgBusy })} />}
        {this.renderLibrary()}
        {hgError && <p className={styles.error} role="alert">{hgError}</p>}
        <div className={styles.row}>
          <button type="button" className={styles.secondary} onClick={this.hgCancel} disabled={hgProcessing}>取消</button>
          <button type="button" className={styles.primary} onClick={this.hgConfirm}
            disabled={hgProcessing || (hgSelected.length > 0 && hgSelected.length < hgMin)}>
            {hgSelected.length ? `使用所选 ${hgSelected.length} 张` : "确认不使用图片"}
          </button>
        </div>
      </section>
    </dialog>;
  }
}

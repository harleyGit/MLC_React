import React, { Component } from "react";
import HGButtonPage from "../../../../components/hg_button/hg_button_page";
import { hgMessage as message } from "../../../../components/hg_message/hg_message_page";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector";
import styles from "./hg_file_management.module.css";
import HGFileManagementVM from "./hg_file_management_vm";
import HGMediaScenesVM from "./hg_media_scenes/hg_media_scenes_vm";

/** 仅以当前登录人身份创建隔离上传；业务引用需由各业务服务单独授权。 */
class HGFileManagementPage extends Component {
  state = {
    purpose: "", // 必选的后端业务用途；空字符串禁止提交。
    selectedFiles: [], // 当前待传文件，最多 20 个；清空或上传后不保留对象字节。
    uploading: false, // 顺序上传期间为 true，防止重复提交。
    assetIDs: [], // 本次页面会话已创建的资源 ID，可能仍处于 pending；不是持久列表。
    scenes: [], // 从后端读取的一批启用场景，空数组不允许上传。
    sceneCursor: "", // 当前批游标，空为首批。
    sceneNext: "", // 下一批准入游标，空为最后一批。
    scenesLoading: true, // 初始化或切换场景批次期间禁用文件选择。
    scenesError: "", // 加载配置失败文案，不回退静态白名单。
  };
  fileInputRef = React.createRef(); // 原生文件选择器；不在表单中保存 File 内容。
  hgMounted = false; // 卸载后禁止更新页面，不能把未完成上传宣称成功。
  hgAbort = null; // 当前顺序上传的取消信号；卸载时中断未完成的网络请求。
  hgSceneRequest = null; // 当前场景选项请求，切换或卸载时取消。

  componentDidMount() {
    this.hgMounted = true;
    this.loadScenes("");
  }
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgAbort?.abort();
    this.hgSceneRequest?.abort();
  }

  /** 选项由数据库驱动，一次最多 50 条；切批时清空已选择文件。 */
  loadScenes = async (cursor) => {
    if (this.state.uploading) return;
    this.hgSceneRequest?.abort();
    const request = new AbortController(); // 仅当前响应可以覆盖选项。
    this.hgSceneRequest = request;
    this.setState({
      scenesLoading: true,
      scenesError: "",
      scenes: [],
      sceneCursor: cursor,
      sceneNext: "",
      purpose: "",
      selectedFiles: [],
    });
    try {
      const page = await HGMediaScenesVM.getOptions(cursor, request.signal);
      if (!request.signal.aborted)
        this.setState({ scenes: page.items, sceneNext: page.next_cursor });
    } catch (error) {
      if (!request.signal.aborted)
        this.setState({ scenesError: error.message || "上传场景暂不可用" });
    } finally {
      if (!request.signal.aborted) this.setState({ scenesLoading: false });
    }
  };

  getSelectedScene = () =>
    this.state.scenes.find((scene) => scene.value === this.state.purpose);

  /** 切换用途后丢弃不符合新用途的候选文件。 */
  handlePurpose = (purpose) => {
    this.setState({ purpose: purpose || "", selectedFiles: [] });
  };

  handleFiles = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length > 20) {
      message.error("每次最多选择 20 个文件");
      return;
    }
    try {
      const scene = this.getSelectedScene(); // 服务端配置的 MIME 与大小限制。
      files.forEach((file) => HGFileManagementVM.validateFile(file, scene));
      this.setState({ selectedFiles: files });
    } catch (error) {
      message.error(error.message);
    }
  };

  /** 逐个上传；失败或卸载后停止，保留已创建的资源 ID 供手动查询。 */
  handleUpload = async () => {
    const { selectedFiles, uploading, scenesLoading } = this.state;
    const scene = this.getSelectedScene(); // 本次顺序队列使用同一选定场景。
    if (uploading || scenesLoading || !scene || !selectedFiles.length) return;
    this.hgAbort = new AbortController();
    this.setState({ uploading: true });
    try {
      for (const file of selectedFiles) {
        await HGFileManagementVM.uploadFile(
          file,
          scene,
          (createdID) => {
            if (this.hgMounted)
              this.setState((state) => ({
                assetIDs: [...state.assetIDs, createdID].slice(-20),
              }));
          },
          this.hgAbort.signal
        );
        if (!this.hgMounted) return;
      }
      if (this.hgMounted) {
        message.success("已提交审核；审核通过前不可预览或引用");
        this.setState({ selectedFiles: [] });
      }
    } catch (error) {
      if (this.hgMounted && error.name !== "AbortError")
        message.error(error.message || "上传未完成，请按资源 ID 核对状态");
    } finally {
      if (this.hgMounted) this.setState({ uploading: false });
      this.hgAbort = null;
    }
  };

  renderScenePicker() {
    const {
      purpose,
      scenes,
      sceneCursor,
      sceneNext,
      scenesLoading,
      scenesError,
      uploading,
    } = this.state;
    return (
      <div className={styles.submitRow}>
        <HGDropdownSelector
          placeholder="请选择业务用途"
          value={purpose || undefined}
          onChange={this.handlePurpose}
          disabled={uploading || scenesLoading || !scenes.length}
          options={scenes.map(({ value, label }) => ({ value, label }))}
        />
        {sceneCursor && (
          <HGButtonPage
            disabled={uploading || scenesLoading}
            onClick={() => this.loadScenes("")}
          >
            返回首批
          </HGButtonPage>
        )}
        {sceneNext && (
          <HGButtonPage
            disabled={uploading || scenesLoading}
            onClick={() => this.loadScenes(sceneNext)}
          >
            下一批场景
          </HGButtonPage>
        )}
        {scenesLoading && <span role="status">正在加载场景…</span>}
        {!scenesLoading && !scenesError && !scenes.length && (
          <span>没有可用的上传场景</span>
        )}
        {scenesError && (
          <span role="alert">
            {scenesError}{" "}
            <HGButtonPage onClick={() => this.loadScenes(sceneCursor)}>
              重试
            </HGButtonPage>
          </span>
        )}
      </div>
    );
  }

  renderUploadForm() {
    const { selectedFiles, uploading, assetIDs } = this.state;
    const scene = this.getSelectedScene(); // 未选择或配置未加载时为 undefined。
    return (
      <div className={styles.uploadSection}>
        <h3 className={styles.uploadSectionTitle}>本人隔离上传</h3>
        <p>
          指定真实业务用途；上传完成仅进入审核，不会替任何用户修改头像、商品或视频。
        </p>
        {this.renderScenePicker()}
        <input
          ref={this.fileInputRef}
          type="file"
          multiple
          accept={scene?.mimes.join(",")}
          onChange={this.handleFiles}
          disabled={!scene || uploading}
          style={{ display: "none" }}
        />
        <div className={styles.uploadArea}>
          <HGButtonPage
            onClick={() => this.fileInputRef.current?.click()}
            disabled={!scene || uploading}
          >
            选择文件
          </HGButtonPage>
          {selectedFiles.map((file, index) => (
            <div key={`${file.name}-${index}`}>
              {file.name}（{HGFileManagementVM.formatFileSize(file.size)}）
            </div>
          ))}
        </div>
        <div className={styles.submitRow}>
          <HGButtonPage
            type="primary"
            onClick={this.handleUpload}
            disabled={!scene || !selectedFiles.length || uploading}
            loading={uploading}
          >
            提交审核
          </HGButtonPage>
          <HGButtonPage
            onClick={() => this.setState({ selectedFiles: [] })}
            disabled={uploading}
          >
            清空选择
          </HGButtonPage>
        </div>
        {assetIDs.length > 0 && (
          <div className={styles.fileInfo}>
            <p>
              本次页面会话已创建的资源
              ID（请自行记录；失败时也可能仍是待上传状态）：
            </p>
            {assetIDs.map((id) => (
              <div key={id}>{id}</div>
            ))}
          </div>
        )}
      </div>
    );
  }

  render() {
    return (
      <div className={styles.fileManagementContainer}>
        <h2 className={styles.formTitle}>文件管理</h2>
        {this.renderUploadForm()}
      </div>
    );
  }
}

export default HGFileManagementPage;

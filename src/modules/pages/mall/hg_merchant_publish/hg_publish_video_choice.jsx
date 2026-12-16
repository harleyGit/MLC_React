import React from "react";
import HGNet from "../../../net_handle/hg_net_manager_vm.jsx";
import HGBiliAuthorSpacePageVM from "../../bilibili/author_info/hg_bili_author_space_page_vm.jsx";
import { normalizeVideoCoverUrl } from "../../bilibili/hg_bili_media_url.js";
import styles from "../hg_commerce_studio.module.css";
import workbench from "./hg_merchant_publish.module.css";

/** 按需读取本账号已有的公开视频，商品审核资格仍由发布接口判断。 */
export default class HGPublishVideoChoice extends React.Component {
  state = {
    hgPage: null, // 最近一页投稿；只保留一页以控制加载规模。
    hgLoading: false, // 正在读取本人信息或公开视频。
    hgError: "", // 保留重试和手填稿件编号入口。
  };
  hgRequest = 0; // 卸载后忽略在途响应。
  hgUserId = ""; // 仅供本次使用，翻页不重复读取个人资料。

  componentWillUnmount() { this.hgRequest += 1; }

  hgLoadPage = async (hgCursor = "") => {
    const hgRequest = ++this.hgRequest;
    this.setState({ hgLoading: true, hgError: "" });
    try {
      const hgUserId = this.hgUserId || (await HGNet.getUserProfile())?.user_id;
      if (hgRequest !== this.hgRequest) return;
      if (!hgUserId) throw new Error("无法读取当前账号，请重新登录后重试。");
      this.hgUserId = hgUserId;
      const hgPage = await HGBiliAuthorSpacePageVM.getVideos(hgUserId, hgCursor);
      if (hgRequest === this.hgRequest) this.setState({ hgPage });
    } catch (hgError) {
      if (hgRequest === this.hgRequest) this.setState({ hgError: hgError.message || "读取公开视频失败。" });
    } finally {
      if (hgRequest === this.hgRequest) this.setState({ hgLoading: false });
    }
  };

  render() {
    const { hgValue, hgOnSelect } = this.props; // 与手填入口共用同一稿件编号。
    const { hgPage, hgLoading, hgError } = this.state;
    const hgVideos = (hgPage?.videos || []).filter(({ submissionId, duration }) =>
      submissionId && duration >= 5 && duration <= 60);
    return <div className={styles.stack}>
      <div className={styles.row}>
        <button type="button" className={styles.secondary} disabled={hgLoading}
          onClick={() => this.hgLoadPage()}>{hgPage ? "返回最新投稿" : "从我的公开视频选择"}</button>
        {hgPage?.hasMore && hgPage.nextCursor && <button type="button" className={styles.secondary}
          disabled={hgLoading} onClick={() => this.hgLoadPage(hgPage.nextCursor)}>下一页投稿</button>}
      </div>
      {hgLoading && <small role="status">正在读取公开视频…</small>}
      {hgError && <p role="alert" className={styles.error}>{hgError}</p>}
      {hgPage && !hgLoading && !hgVideos.length && <small className={styles.muted}>本页没有 5–60 秒的公开视频。</small>}
      {!!hgVideos.length && <div className={workbench.imageChoiceGrid}>
        {hgVideos.map(({ submissionId, cover, title, duration }) =>
          <button type="button" key={submissionId} className={workbench.imageChoiceTile}
            title={title} aria-pressed={hgValue.trim() === submissionId} disabled={hgLoading}
            onClick={() => hgOnSelect(submissionId)}>
            {cover && <img className={workbench.imageChoiceThumb} src={normalizeVideoCoverUrl(cover)} alt="" loading="lazy" />}
            <span>{title}</span><small>{duration} 秒</small>
          </button>)}
      </div>}
    </div>;
  }
}

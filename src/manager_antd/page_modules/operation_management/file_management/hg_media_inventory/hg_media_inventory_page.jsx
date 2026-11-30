import React, { Component } from "react";
import HGFileListPage from "../file_list/hg_file_list_page";
import styles from "../file_list/hg_file_list.module.css";

/** 独立入口只展示已登记资源；不在上传或本人点查时请求全站盘点接口。 */
class HGMediaInventoryPage extends Component {
  render() {
    return (
      <section className={styles.fileListContainer}>
        <h2 className={styles.pageTitle}>全部媒体资源</h2>
        <p className={styles.pageDesc}>
          图片、视频和音频可预览，普通文件提供下载。预览、下载及删除仅适用于有权限的合规新媒体；
          无法操作时可在详情中查看原因。
        </p>
        <HGFileListPage />
      </section>
    );
  }
}

export default HGMediaInventoryPage;

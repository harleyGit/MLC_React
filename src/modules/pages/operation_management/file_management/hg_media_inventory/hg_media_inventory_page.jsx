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
          可按文件场景和媒体种类组合筛选。选择「用户头像」可查看当前头像记录，本人上传的头像会显示文件名。
          有预览权限的管理员可以查看站内头像。其他旧链路资源仅查看元数据，旧资源不支持管理端下载或删除。
        </p>
        <HGFileListPage />
      </section>
    );
  }
}

export default HGMediaInventoryPage;

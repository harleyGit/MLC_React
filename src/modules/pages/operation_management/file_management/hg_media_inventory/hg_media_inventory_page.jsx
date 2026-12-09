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
          「引用状态」仅说明资源是否正被业务使用。符合权限、归属、状态和存储要求的记录可预约删除，即使已有引用。
          预约后 15 分钟内可以撤销；到期先删除资产登记，再清理原文件。引用它的业务记录保留，媒体可能不可用。
        </p>
        <HGFileListPage />
      </section>
    );
  }
}

export default HGMediaInventoryPage;

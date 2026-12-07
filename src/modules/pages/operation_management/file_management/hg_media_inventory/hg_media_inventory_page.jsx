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
          可按文件场景和媒体种类组合筛选。用户头像、商品图片及类目图片的旧链路记录仅提供详情；
          预览、下载及删除仍限符合权限和状态要求的新媒体。
        </p>
        <HGFileListPage />
      </section>
    );
  }
}

export default HGMediaInventoryPage;

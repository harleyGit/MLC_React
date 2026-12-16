import React from "react";
import HGImagePicker from "../../../utils/hg_image_picker/hg_image_picker.jsx";

/** @typedef {import("../../../utils/hg_image_picker/hg_image_selection.js").HGSelectedImage} HGSelectedImage */

const hgTestPurposes = {
  product_main: "商品主图（1:1）",
  product_portrait: "商品竖版图（3:4）",
  product_white: "商品白底图（1:1）",
  product_sku: "商品 SKU 图（1:1）",
  product_detail: "商品详情图（原始比例 / 长图切片）",
  user_avatar: "用户头像（圆形裁切）",
  user_cover: "用户封面（16:9）",
  shop_logo: "店铺头像（1:1）",
  category_image: "类目图片（1:1）",
}; // 仅提供测试场景菜单，格式、尺寸和容量仍由选择器解析。

/** 走业务使用的选图与裁切流程；裁切成品只用于当前页面预览和本地下载。 */
export default class HGImagePickerTestPage extends React.Component {
  state = {
    hgPurpose: "product_main", // 初次打开先测试默认完整展示的商品主图。
    /** 当前场景的成品列表；切换场景时释放旧选图，避免混用输出规格。 @type {HGSelectedImage[]} */
    hgImages: [],
  };

  /** 让选择器结束旧场景的编辑会话，再以空集合加载新场景。 */
  hgChangePurpose = (hgEvent) => {
    this.setState({ hgPurpose: hgEvent.target.value, hgImages: [] });
  };

  /** 接收选择器的受控结果；列表顺序也用于下面的下载区。 */
  hgChangeImages = (hgImages) => {
    this.setState({ hgImages });
  };

  /** 下载裁切后的 File；实际落盘目录由浏览器的下载设置决定。 */
  hgDownload = (hgFile) => {
    const hgURL = URL.createObjectURL(hgFile); // 下载独立使用 URL，切换场景时不会中断已触发的下载。
    const hgLink = document.createElement("a"); // 保留 File 的编码扩展名，并添加测试前缀。
    hgLink.href = hgURL;
    hgLink.download = `hg-image-picker-${this.state.hgPurpose}-${hgFile.name}`;
    document.body.append(hgLink);
    hgLink.click();
    hgLink.remove();
    // 给浏览器留出读取 Blob 的时间，离开页面后也会定时回收该地址。
    window.setTimeout(() => URL.revokeObjectURL(hgURL), 30_000);
  };

  renderDownloads() {
    const { hgImages } = this.state; // 使用最新结果，编辑、替换和排序后同步更新。
    return (
      <section aria-label="导出结果">
        <h3>导出结果（{hgImages.length} 张）</h3>
        {hgImages.length === 0 ? (
          <p>处理完成的图片会在这里显示。</p>
        ) : (
          <ol>
            {hgImages.map(({ key, file, width, height }) => (
              <li key={key}>
                <button type="button" onClick={() => this.hgDownload(file)}>
                  下载 {file.name}
                </button>
                {" · "}{width}×{height} px · {file.type} · {file.size} B
              </li>
            ))}
          </ol>
        )}
      </section>
    );
  }

  render() {
    const { hgPurpose, hgImages } = this.state; // 当前测试场景和该场景下的有序本地成品。
    return (
      <section aria-labelledby="hg-image-picker-test-title">
        <h2 id="hg-image-picker-test-title">图片选择器</h2>
        <p>支持点击选择或拖入图片。商品主图导入后可点击缩略图下方的「编辑」打开裁切器。</p>
        <p>图片仅在本地处理。切换场景会清空待下载图片；已下载文件保存在浏览器设置的目录中。</p>
        <label>
          图片场景{" "}
          <select value={hgPurpose} onChange={this.hgChangePurpose}>
            {Object.entries(hgTestPurposes).map(([hgCode, hgLabel]) => (
              <option key={hgCode} value={hgCode}>{hgLabel}</option>
            ))}
          </select>
        </label>
        <HGImagePicker
          key={hgPurpose}
          purpose={hgPurpose}
          value={hgImages}
          onChange={this.hgChangeImages}
          localSourceConversion
          title={`编辑${hgTestPurposes[hgPurpose]}`}
        />
        {this.renderDownloads()}
      </section>
    );
  }
}

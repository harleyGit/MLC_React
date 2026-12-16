import React from "react";
import { hgSecureRequestId } from "../hg_mall_security.js";
import { hgPublishLines } from "./hg_publish_contract.js";
import styles from "../hg_commerce_studio.module.css";

const hgBlockTypes = Object.freeze({
  heading: ["标题", { text: "", level: 2 }],
  paragraph: ["正文", { text: "", align: "left" }],
  image: ["图片", { imageURL: "", alt: "" }],
  image_grid: ["图片组合", { imageURLs: [], alt: "" }],
  image_text: ["图文混排", { imageURL: "", alt: "", text: "" }],
  video: ["商品视频", {}],
  feature_list: ["卖点列表", { items: [] }],
  specifications: ["商品参数", {}],
  service_guarantee: ["服务保障", {}],
  divider: ["分隔线", {}],
  spacer: ["留白", { height: 16 }],
}); // 初始属性与 Go 白名单一致，各块仅写自己可配置的字段。

/** 文档组件只编辑表单白名单属性，父页是文档和素材列表的唯一持有者。 */
export default class HGPublishBlockEditor extends React.Component {
  state = { hgType: "image" }; // 添加按钮当前选中的块类型，切换并不改已有内容。

  hgSet = (hgIndex, hgProps) => {
    const { hgDocument, hgOnChange } = this.props;
    hgOnChange({ ...hgDocument, blocks: hgDocument.blocks.map((hgBlock, hgRow) => hgIndex === hgRow
      ? { ...hgBlock, props: { ...hgBlock.props, ...hgProps } } : hgBlock) });
  };

  hgMove = (hgIndex, hgOffset) => {
    const { hgDocument, hgOnChange } = this.props;
    const hgBlocks = [...hgDocument.blocks];
    const hgOther = hgIndex + hgOffset;
    if (hgOther < 0 || hgOther >= hgBlocks.length) return;
    [hgBlocks[hgIndex], hgBlocks[hgOther]] = [hgBlocks[hgOther], hgBlocks[hgIndex]];
    hgOnChange({ ...hgDocument, blocks: hgBlocks });
  };

  renderImages(hgBlock, hgIndex) {
    const { hgRenderImageChoice, hgDocument } = this.props; // 发布页管理本地素材与跨区块复用。
    const hgMulti = hgBlock.type === "image_grid"; // 图片组合要求 2–6 张，图文混排只允许一张。
    const hgCanSplit = hgBlock.type === "image"; // 逐段长图写入相邻图片区块，保留原区块身份。
    const hgImageKeys = hgMulti ? hgBlock.props.imageURLs || [] : [hgBlock.props.imageURL].filter(Boolean);
    return <div className={styles.grid}>
      {hgRenderImageChoice({
        hgLabel: `为第 ${hgIndex + 1} 个${hgBlockTypes[hgBlock.type][0]}区块选择图片`,
        hgImageKeys,
        hgMin: hgMulti ? 2 : 0,
        hgMax: hgMulti ? 6 : hgCanSplit ? Math.min(50, 101 - hgDocument.blocks.length) : 1,
        hgEmptyLabel: hgMulti ? "选择 2–6 张图片" : "选择图片",
        hgApply: (hgDraft, hgKeys) => {
          const hgProps = hgMulti ? { imageURLs: hgKeys } : { imageURL: hgKeys[0] || "" };
          const hgBlocks = [...hgDraft.document.blocks];
          hgBlocks.splice(hgIndex, 1, { ...hgBlock, props: { ...hgBlock.props, ...hgProps } },
            ...(!hgCanSplit ? [] : hgKeys.slice(1).map((imageURL) => ({
              blockId: hgSecureRequestId(), type: "image", props: { ...hgBlock.props, imageURL },
            }))));
          return { ...hgDraft, document: { ...hgDraft.document, blocks: hgBlocks } };
        },
      })}
      <label className={styles.field}>图片说明（无障碍）
        <input maxLength={120} value={hgBlock.props.alt} onChange={(e) => this.hgSet(hgIndex, { alt: e.target.value })} />
      </label>
    </div>;
  }

  renderControls(hgBlock, hgIndex) {
    const { props: hgProps, type: hgType } = hgBlock;
    return <>
      {["image", "image_grid", "image_text"].includes(hgType) && this.renderImages(hgBlock, hgIndex)}
      {["heading", "paragraph", "image_text"].includes(hgType) && <label className={styles.field}>内容
        {hgType === "heading"
          ? <input maxLength={120} value={hgProps.text} onChange={(e) => this.hgSet(hgIndex, { text: e.target.value })} />
          : <textarea rows={4} maxLength={2000} value={hgProps.text} onChange={(e) => this.hgSet(hgIndex, { text: e.target.value })} />}
      </label>}
      {hgType === "heading" && <label className={styles.field}>标题层级
        <select value={hgProps.level} onChange={(e) => this.hgSet(hgIndex, { level: Number(e.target.value) })}>
          <option value={2}>二级标题</option><option value={3}>三级标题</option>
        </select>
      </label>}
      {hgType === "paragraph" && <label className={styles.field}>文字对齐
        <select value={hgProps.align} onChange={(e) => this.hgSet(hgIndex, { align: e.target.value })}>
          <option value="left">左</option><option value="center">居中</option><option value="right">右</option>
        </select>
      </label>}
      {hgType === "feature_list" && <label className={styles.field}>卖点（每行一条）
        <textarea rows={3} maxLength={810} defaultValue={(hgProps.items || []).join("\n")}
          onChange={(e) => this.hgSet(hgIndex, { items: hgPublishLines(e.target.value).slice(0, 10) })} />
      </label>}
      {hgType === "spacer" && <label className={styles.field}>留白高度
        <select value={hgProps.height} onChange={(e) => this.hgSet(hgIndex, { height: Number(e.target.value) })}>
          {[8, 16, 24, 32].map((hgHeight) => <option key={hgHeight} value={hgHeight}>{hgHeight} px</option>)}
        </select>
      </label>}
    </>;
  }

  render() {
    const { hgDocument, hgOnChange } = this.props; // 各块的主键不随重排变化。
    const { hgType } = this.state;
    return <section className={styles.stack} aria-label="商品详情装修编辑器">
      <div className={styles.row}>
        <label className={styles.field}>区块类型<select value={hgType} onChange={(e) => this.setState({ hgType: e.target.value })}>
          {Object.entries(hgBlockTypes).map(([hgCode, [hgName]]) => <option key={hgCode} value={hgCode}>{hgName}</option>)}
        </select></label>
        <button type="button" className={styles.secondary} disabled={hgDocument.blocks.length >= 100} onClick={() => hgOnChange({
          ...hgDocument, blocks: [...hgDocument.blocks, { type: hgType, props: { ...hgBlockTypes[hgType][1] }, blockId: hgSecureRequestId() }],
        })}>添加区块</button>
        <label className={styles.field}>区块间距<select value={hgDocument.gap} onChange={(e) => hgOnChange({ ...hgDocument, gap: Number(e.target.value) })}>
          {[0, 8, 16, 24, 32].map((hgGap) => <option key={hgGap} value={hgGap}>{hgGap} px</option>)}
        </select></label>
      </div>
      <p className={styles.muted}>最多 100 个区块、50 张详情图。商品参数和售后块自动读取当前配置。</p>
      {hgDocument.blocks.map((hgBlock, hgIndex) => <div key={hgBlock.blockId} className={`${styles.box} ${styles.stack}`}>
        <div className={`${styles.row} ${styles.split}`}><strong>{hgIndex + 1}. {hgBlockTypes[hgBlock.type]?.[0] || "不支持的区块"}</strong>
          <div className={styles.row}>
            <button type="button" className={styles.secondary} disabled={hgIndex === 0} onClick={() => this.hgMove(hgIndex, -1)}>上移</button>
            <button type="button" className={styles.secondary} disabled={hgIndex === hgDocument.blocks.length - 1} onClick={() => this.hgMove(hgIndex, 1)}>下移</button>
            <button type="button" className={styles.danger} onClick={() => hgOnChange({
              ...hgDocument, blocks: hgDocument.blocks.filter(({ blockId }) => blockId !== hgBlock.blockId),
            })}>移除</button>
          </div>
        </div>
        {this.renderControls(hgBlock, hgIndex)}
      </div>)}
    </section>;
  }
}

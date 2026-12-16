import React from "react";
import HGCardPage from "../../../../components/hg_card/hg_card_page.jsx";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector.jsx";
import HGIconPage from "../../../../components/hg_icon/hg_icon_page.jsx";
import { HGInputTextArea } from "../../../../components/hg_input/hg_input_page.jsx";
import { hgTableColumns } from "../../../../components/hg_table/hg_table_contract.js";
import HGTablePage from "../../../../components/hg_table/hg_table_page.jsx";
import styles from "../hg_commerce_studio.module.css";
import { hgSecureRequestId } from "../hg_mall_security.js";
import editor from "./hg_publish_block_editor.module.css";
import { hgDetailImageAltLimit, hgPublishLines } from "./hg_publish_contract.js";

const hgBlockLimit = 100; // 文档的区块总数上限，新增与长图分段共用。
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
const hgBlockTypeOptions = Object.entries(hgBlockTypes).map(([value, [label]]) => ({ value, label }));
const hgBlockGapOptions = [0, 8, 16, 24, 32].map((value) => ({ value, label: `${value} px` })); // 受控值仍为数字像素。

/** 文档组件只编辑表单白名单属性，父页是文档和素材列表的唯一持有者。 */
export default class HGPublishBlockEditor extends React.Component {
  state = { hgType: "image" }; // 添加按钮当前选中的块类型，切换并不改已有内容。

  hgSet = (hgIndex, hgProps) => {
    const { hgDocument, hgOnChange } = this.props;
    hgOnChange({
      ...hgDocument,
      blocks: hgDocument.blocks.map((hgBlock, hgRow) =>
        hgIndex === hgRow
          ? { ...hgBlock, props: { ...hgBlock.props, ...hgProps } }
          : hgBlock
      ),
    });
  };

  hgMove = (hgIndex, hgOffset) => {
    const { hgDocument, hgOnChange } = this.props;
    const hgBlocks = [...hgDocument.blocks];
    const hgOther = hgIndex + hgOffset;
    if (hgOther < 0 || hgOther >= hgBlocks.length) return;
    [hgBlocks[hgIndex], hgBlocks[hgOther]] = [
      hgBlocks[hgOther],
      hgBlocks[hgIndex],
    ];
    hgOnChange({ ...hgDocument, blocks: hgBlocks });
  };

  renderImages(hgBlock, hgIndex) {
    const { hgRenderImageChoice, hgDocument } = this.props; // 发布页管理本地素材与跨区块复用。
    const hgMulti = hgBlock.type === "image_grid"; // 图片组合要求 2–6 张，图文混排只允许一张。
    const hgCanSplit = hgBlock.type === "image"; // 逐段长图写入相邻图片区块，保留原区块身份。
    const hgImageKeys = hgMulti
      ? hgBlock.props.imageURLs || []
      : [hgBlock.props.imageURL].filter(Boolean);
    const hgAltId = `hg-detail-alt-${hgBlock.blockId}`; // 重排后描述标签仍关联同一区块。
    return (
      <div className={styles.stack}>
        {hgRenderImageChoice({
          hgLabel: `为第 ${hgIndex + 1} 个${
            hgBlockTypes[hgBlock.type][0]
          }区块选择图片`,
          hgImageKeys,
          hgShowTile: true,
          hgMin: hgMulti ? 2 : 0,
          hgMax: hgMulti
            ? 6
            : hgCanSplit
            ? Math.min(50, hgBlockLimit - hgDocument.blocks.length + 1)
            : 1,
          hgEmptyLabel: hgMulti ? "选择 2–6 张图片" : "选择图片",
          hgApply: (hgDraft, hgKeys) => {
            const hgProps = hgMulti
              ? { imageURLs: hgKeys }
              : { imageURL: hgKeys[0] || "" };
            const hgBlocks = [...hgDraft.document.blocks];
            hgBlocks.splice(
              hgIndex,
              1,
              { ...hgBlock, props: { ...hgBlock.props, ...hgProps } },
              ...(!hgCanSplit
                ? []
                : hgKeys.slice(1).map((imageURL) => ({
                    blockId: hgSecureRequestId(),
                    type: "image",
                    props: { ...hgBlock.props, imageURL },
                  })))
            );
            return {
              ...hgDraft,
              document: { ...hgDraft.document, blocks: hgBlocks },
            };
          },
        })}
        <div className={editor.imageDescription}>
          <label htmlFor={hgAltId}>图片说明（无障碍）</label>
          <HGInputTextArea id={hgAltId} maxLength={hgDetailImageAltLimit}
            value={hgBlock.props.alt ?? ""} rows={1} autoSize countCodePoints
            onChange={(e) => this.hgSet(hgIndex, { alt: e.target.value })} />
        </div>
      </div>
    );
  }

  renderControls(hgBlock, hgIndex) {
    const { props: hgProps, type: hgType } = hgBlock;
    return (
      <>
        {["image", "image_grid", "image_text"].includes(hgType) &&
          this.renderImages(hgBlock, hgIndex)}
        {["heading", "paragraph", "image_text"].includes(hgType) && (
          <label className={styles.field}>
            内容
            {hgType === "heading" ? (
              <input
                maxLength={120}
                value={hgProps.text}
                onChange={(e) => this.hgSet(hgIndex, { text: e.target.value })}
              />
            ) : (
              <textarea
                rows={4}
                maxLength={2000}
                value={hgProps.text}
                onChange={(e) => this.hgSet(hgIndex, { text: e.target.value })}
              />
            )}
          </label>
        )}
        {hgType === "heading" && (
          <label className={styles.field}>
            标题层级
            <select
              value={hgProps.level}
              onChange={(e) =>
                this.hgSet(hgIndex, { level: Number(e.target.value) })
              }
            >
              <option value={2}>二级标题</option>
              <option value={3}>三级标题</option>
            </select>
          </label>
        )}
        {hgType === "paragraph" && (
          <label className={styles.field}>
            文字对齐
            <select
              value={hgProps.align}
              onChange={(e) => this.hgSet(hgIndex, { align: e.target.value })}
            >
              <option value="left">左</option>
              <option value="center">居中</option>
              <option value="right">右</option>
            </select>
          </label>
        )}
        {hgType === "feature_list" && (
          <label className={styles.field}>
            卖点（每行一条）
            <textarea
              rows={3}
              maxLength={810}
              defaultValue={(hgProps.items || []).join("\n")}
              onChange={(e) =>
                this.hgSet(hgIndex, {
                  items: hgPublishLines(e.target.value).slice(0, 10),
                })
              }
            />
          </label>
        )}
        {hgType === "spacer" && (
          <label className={styles.field}>
            留白高度
            <select
              value={hgProps.height}
              onChange={(e) =>
                this.hgSet(hgIndex, { height: Number(e.target.value) })
              }
            >
              {[8, 16, 24, 32].map((hgHeight) => (
                <option key={hgHeight} value={hgHeight}>
                  {hgHeight} px
                </option>
              ))}
            </select>
          </label>
        )}
      </>
    );
  }

  /** 新区块排入列表末尾，保持和买家详情相同的文档顺序。 */
  hgAddBlock = () => {
    const { hgDocument, hgOnChange } = this.props;
    const { hgType } = this.state;
    if (hgDocument.blocks.length >= hgBlockLimit) return;
    hgOnChange({
      ...hgDocument,
      blocks: [
        ...hgDocument.blocks,
        {
          type: hgType,
          props: { ...hgBlockTypes[hgType][1] },
          blockId: hgSecureRequestId(),
        },
      ],
    });
  };

  /** 区块的编辑控件使用整行空间，窄屏也可在原行输入和选图。 */
  renderBlockRow(hgBlock, hgIndex) {
    const { hgDocument, hgOnChange } = this.props;
    return (
      <div className={`${editor.blockRow} ${styles.stack}`}>
        <div className={`${styles.row} ${styles.split}`}>
          <strong>
            {hgIndex + 1}. {hgBlockTypes[hgBlock.type]?.[0] || "不支持的区块"}
          </strong>
          <div className={styles.row}>
            <button type="button" className={styles.secondary}
              disabled={hgIndex === 0} onClick={() => this.hgMove(hgIndex, -1)}>
              上移
            </button>
            <button type="button" className={styles.secondary}
              disabled={hgIndex === hgDocument.blocks.length - 1}
              onClick={() => this.hgMove(hgIndex, 1)}>
              下移
            </button>
            <button type="button" className={styles.danger}
              onClick={() => hgOnChange({
                ...hgDocument,
                blocks: hgDocument.blocks.filter(({ blockId }) => blockId !== hgBlock.blockId),
              })}>
              移除
            </button>
          </div>
        </div>
        {this.renderControls(hgBlock, hgIndex)}
      </div>
    );
  }

  /** 区块总数或素材变化时刷新表格行；行键继续保留输入与焦点。 */
  renderBlockList(hgBlocks) {
    if (!hgBlocks.length) return null;
    const hgColumns = hgTableColumns([{
      key: "detailBlock",
      title: "详情区块",
      render: (_, hgBlock, hgIndex) => this.renderBlockRow(hgBlock, hgIndex),
    }]);
    return <HGTablePage columns={hgColumns} dataSource={hgBlocks}
      rowKey="blockId" fillHeight={false} align="left" rowHover={false}
      className={editor.blockTable} />;
  }

  /** 文案与新增控件在同一卡片，控件不足一行时允许自然换行。 */
  renderAddCard() {
    const { hgDocument, hgOnChange } = this.props;
    const { hgType } = this.state;
    return (
      <HGCardPage className={editor.addCard}>
        <p className={editor.addHint}>
          最多 {hgBlockLimit} 个区块、50 张详情图。商品参数和售后块自动读取当前配置。
        </p>
        <div className={editor.addToolbar}>
          <div className={editor.addFields}>
            <div className={`${styles.field} ${editor.inlineField}`}>
              <label htmlFor="hg-detail-block-type">区块类型</label>
              <HGDropdownSelector id="hg-detail-block-type" className={editor.toolbarSelect} options={hgBlockTypeOptions}
                value={hgType} onChange={(hgValue) => this.setState({ hgType: hgValue })} />
            </div>
            <div className={`${styles.field} ${editor.inlineField}`}>
              <label htmlFor="hg-detail-block-gap">区块间距</label>
              <HGDropdownSelector id="hg-detail-block-gap" className={editor.toolbarSelect} options={hgBlockGapOptions}
                value={hgDocument.gap}
                onChange={(hgGap) => hgOnChange({ ...hgDocument, gap: hgGap })} />
            </div>
          </div>
          <button type="button" className={`${styles.primary} ${editor.addButton}`}
            disabled={hgDocument.blocks.length >= hgBlockLimit} onClick={this.hgAddBlock}>
            <HGIconPage type="plus" className={editor.addIcon} />
            添加详情
          </button>
        </div>
      </HGCardPage>
    );
  }

  render() {
    const { hgDocument } = this.props; // 列表始终跟随已保存或正在编辑的文档。
    return (
      <section className={`${styles.stack} ${editor.editor}`} aria-label="商品详情装修编辑器">
        {this.renderBlockList(hgDocument.blocks)}
        {this.renderAddCard()}
      </section>
    );
  }
}

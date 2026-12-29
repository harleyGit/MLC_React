import React from "react";
import HGModalPage from "../../../../components/hg_modal/hg_modal_page.jsx";
import HGCommerceVM from "../hg_commerce_vm.js";
import { hgYuanToCent } from "../hg_commerce_amount.js";
import styles from "../hg_commerce_studio.module.css";

const hgOfferFields = [["price", "单买价（元）"], ["group", "拼单价（元）"], ["stock", "可售库存（件）"]]; // 单行和批量编辑共用的有界输入。
const hgEmptyBatch = { price: "", group: "", stock: "" }; // 空的批量值不覆盖行输入。
const hgMoneyText = (hgCent) => hgCent == null ? "" : (hgCent / 100).toFixed(2); // 整数分显示为元，不参与结算。

/** 已审核 SKU 的即时价格库存弹窗，与待审版本编辑相互独立。 */
export default class HGCommerceOfferEditor extends React.Component {
  static defaultProps = {
    hgProductId: "", // 已审核的本人商品；空时不请求 SKU。
    hgSkuId: "", // 非空时仅编辑指定款的实时售价。
    hgMembership: false, // 会员卡 SKU 不提供拼单价。
    hgOnClose: undefined, // 父级关闭并卸载当前商品弹窗；未提供时不显示关闭动作。
    hgOnUpdate: undefined, // 保存后的外部列表刷新动作；不负责写库。
  };
  state = {
    hgResult: null, // 服务端价格、库存及版本；null 为尚未加载。
    hgEdits: {}, // 仅记录本次已修改的字段，键为稳定 SKU ID。
    hgSelected: [], // 批量应用选择范围；默认不改任何行。
    hgBatch: hgEmptyBatch, // 批量输入的非空文本才应用。
    hgReason: "", // 库存修改的审计原因；纯改价时可空。
    hgOffset: 0, // 显示页起始下标；每页 20 款。
    hgBusy: false, // 写或读请求进行中时禁用编辑。
    hgError: "", // 失败展示保留原编辑值。
    hgNotice: "", // 最近成功反馈。
  };
  hgSequence = 0; // 卸载时使在途网络响应失效。
  hgFlight = false; // 防止重复写请求。

  componentDidMount() { this.hgLoad(); }
  componentWillUnmount() { this.hgSequence += 1; }

  hgLoad = async (hgNotice = "") => {
    if (!this.props.hgProductId) return;
    const hgSequence = ++this.hgSequence; // 只有最新重读结果可覆盖版本。
    this.setState({ hgBusy: true, hgError: "" });
    try {
      const hgResult = await HGCommerceVM.offers(this.props.hgProductId);
      if (hgSequence === this.hgSequence) this.setState({ hgResult, hgEdits: {}, hgSelected: [], hgOffset: 0, hgNotice });
    } catch (hgException) {
      if (hgSequence === this.hgSequence) this.setState({ hgError: hgException.message });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgBusy: false });
    }
  };

  hgUpdateRow = (hgId, hgField, hgValue) => this.setState((hgState) => ({ hgEdits: { ...hgState.hgEdits, [hgId]: { ...hgState.hgEdits[hgId], [hgField]: hgValue } } }));
  hgToggle = (hgId, hgChecked) => this.setState((hgState) => ({
    hgSelected: hgChecked ? [...hgState.hgSelected, hgId] : hgState.hgSelected.filter((hgItem) => hgItem !== hgId),
  }));
  hgApply = () => this.setState((hgState) => {
    const hgBatch = Object.fromEntries(Object.entries(hgState.hgBatch).filter(([, hgValue]) => hgValue.trim())); // 留空的字段不覆盖选择行。
    const hgEdits = { ...hgState.hgEdits }; // 本次局部编辑表。
    for (const hgId of hgState.hgSelected) hgEdits[hgId] = { ...hgEdits[hgId], ...hgBatch };
    return { hgEdits };
  });

  hgChanges = () => {
    const { hgResult, hgEdits, hgReason } = this.state; // 基线与修改按 SKU ID 对齐。
    return hgResult.items.flatMap((hgItem) => {
      const hgEdit = hgEdits[hgItem.skuId];
      if (!hgEdit) return [];
      const hgPatch = { skuId: hgItem.skuId, offerVersion: hgItem.offerVersion };
      const hgPrice = hgEdit.price === undefined ? hgItem.priceCent : hgYuanToCent(hgEdit.price.trim());
      const hgGroup = hgEdit.group === undefined ? hgItem.groupPriceCent ?? null : hgEdit.group.trim() ? hgYuanToCent(hgEdit.group.trim()) : null;
      if (hgGroup != null && hgGroup > hgPrice) throw new Error("拼单价不能高于单买价");
      if (hgPrice !== hgItem.priceCent || hgGroup !== (hgItem.groupPriceCent ?? null)) {
        hgPatch.priceCent = hgPrice;
        if (hgGroup !== null) hgPatch.groupPriceCent = hgGroup;
      }
      if (hgEdit.disabled !== undefined && hgEdit.disabled !== hgItem.disabled) hgPatch.disabled = hgEdit.disabled;
      if (hgEdit.stock !== undefined) {
        if (!/^(?:0|[1-9]\d{0,5})$/.test(hgEdit.stock.trim()) || Number(hgEdit.stock) > 100000) throw new Error("库存须为 0–100000 件整数");
        if (Number(hgEdit.stock) !== hgItem.available) {
          if (!hgReason.trim()) throw new Error("调整库存需要填写盘点原因");
          hgPatch.available = Number(hgEdit.stock);
          hgPatch.stockVersion = hgItem.stockVersion;
        }
      }
      return Object.keys(hgPatch).length > 2 ? [hgPatch] : [];
    });
  };

  hgSave = async (hgEvent) => {
    hgEvent.preventDefault();
    if (this.hgFlight || this.state.hgBusy) return;
    this.hgFlight = true;
    const hgSequence = this.hgSequence; // 正在保存的编辑器身份。
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const hgItems = this.hgChanges(); // 保存前统一校验批次和金额。
      if (!hgItems.length) throw new Error("没有需要保存的修改");
      if (hgItems.length > 50) throw new Error("一次最多更新 50 款，请分批处理");
      await HGCommerceVM.updateOffers({ productId: this.props.hgProductId, expectedVersion: this.state.hgResult.productVersion, items: hgItems, reason: this.state.hgReason.trim() });
      if (hgSequence === this.hgSequence) {
        this.props.hgOnUpdate?.(hgItems, this.state.hgResult.productVersion);
        await this.hgLoad("价格和库存已保存。");
      }
    } catch (hgException) {
      if (hgSequence === this.hgSequence) this.setState({ hgError: hgException.message, hgBusy: false });
    } finally {
      this.hgFlight = false;
    }
  };

  renderRow(hgItem) {
    const hgEdit = this.state.hgEdits[hgItem.skuId] || {}; // 本地修改覆盖刚读取的已发布设置。
    const hgValues = { price: hgMoneyText(hgItem.priceCent), group: hgMoneyText(hgItem.groupPriceCent), stock: String(hgItem.available), ...hgEdit };
    const hgLabel = Object.values(hgItem.specs || {}).join(" / ") || "默认规格";
    const hgFields = this.props.hgMembership ? hgOfferFields.filter(([hgField]) => hgField !== "group") : hgOfferFields;
    return <tr key={hgItem.skuId}>
      <td><input type="checkbox" aria-label={`选择 ${hgLabel} 批量编辑`} checked={this.state.hgSelected.includes(hgItem.skuId)} onChange={(hgEvent) => this.hgToggle(hgItem.skuId, hgEvent.target.checked)} /></td>
      <th scope="row">{hgLabel}<br /><small className={styles.muted}>{hgItem.skuCode}</small></th>
      {hgFields.map(([hgField, hgTitle]) => <td key={hgField}><input aria-label={`${hgLabel} ${hgTitle}`} inputMode={hgField === "stock" ? "numeric" : "decimal"} disabled={hgField === "stock" && !hgItem.stockVersion} value={hgValues[hgField]} onChange={(hgEvent) => this.hgUpdateRow(hgItem.skuId, hgField, hgEvent.target.value)} /></td>)}
      <td>{hgItem.reserved} / {hgItem.sold}</td>
      <td><label className={styles.checkbox}><input type="checkbox" checked={hgEdit.disabled ?? hgItem.disabled} onChange={(hgEvent) => this.hgUpdateRow(hgItem.skuId, "disabled", hgEvent.target.checked)} />停用</label></td>
    </tr>;
  }

  /** 版本工作台中的入口只编辑指明 SKU 的价格，库存继续由独立工作流管理。 */
  renderSkuPrice(hgItem) {
    if (!hgItem) return <p role="alert" className={styles.error}>当前发布版本中找不到此规格。</p>;
    const { hgEdits, hgBusy } = this.state;
    const hgEdit = hgEdits[hgItem.skuId] || {}; // 当前行输入覆盖服务端售价。
    const hgLabel = Object.values(hgItem.specs || {}).join(" / ") || "默认规格";
    const hgFields = this.props.hgMembership ? hgOfferFields.slice(0, 1) : hgOfferFields.slice(0, 2);
    const hgValues = { price: hgMoneyText(hgItem.priceCent), group: hgMoneyText(hgItem.groupPriceCent), ...hgEdit };
    return <form onSubmit={this.hgSave}>
      <fieldset className={`${styles.fieldset} ${styles.stack}`} disabled={hgBusy}>
        <strong>{hgLabel}</strong>
        {hgFields.map(([hgField, hgTitle]) => <label className={styles.field} key={hgField}>
          {hgTitle}<input inputMode="decimal" value={hgValues[hgField]}
            onChange={(hgEvent) => this.hgUpdateRow(hgItem.skuId, hgField, hgEvent.target.value)} />
        </label>)}
        <div className={styles.row}>
          <button type="submit" className={styles.primary}>保存售价</button>
          <button type="button" className={styles.secondary} onClick={() => this.hgLoad()}>重新读取</button>
        </div>
      </fieldset>
    </form>;
  }

  /** 弹窗内继续使用原有的单款与批量编辑、盘点、分页及重读逻辑。 */
  renderContent() {
    const { hgResult, hgBatch, hgSelected, hgReason, hgOffset, hgBusy, hgError, hgNotice } = this.state; // SKU 基线、批量草稿及本次读写反馈均由编辑器维护。
    const hgItems = hgResult?.items || []; // 只渲染当前商品的有界 SKU。
    const { hgSkuId } = this.props; // 工作台传入稳定 SKU ID，不使用当前页下标。
    const hgFields = this.props.hgMembership ? hgOfferFields.filter(([hgField]) => hgField !== "group") : hgOfferFields; // 会员卡不配置拼单价。
    return <section className={styles.studio} aria-label="商品即时价格和库存">
      <span className={styles.eyebrow}>已审核 SKU · 独立管理</span>
      <p className={styles.muted}>{hgSkuId ? "保存后立即更新该 SKU 的在售价。" :
        "修改在保存后立即生效；盘点不覆盖已预占库存。已停用 SKU 的历史订单仍保留。"}</p>
      {hgError && <p role="alert" className={styles.error}>{hgError}</p>}
      {hgNotice && <p role="status" className={styles.notice}>{hgNotice}</p>}
      {hgBusy && !hgResult && <p role="status">正在读取 SKU…</p>}
      {hgResult && (hgSkuId ? this.renderSkuPrice(hgItems.find(({ skuId }) => skuId === hgSkuId)) : <form onSubmit={this.hgSave}>
        <fieldset className={`${styles.fieldset} ${styles.stack}`} disabled={hgBusy}>
          <div className={styles.grid}>{hgFields.map(([hgField, hgLabel]) => <label className={styles.field} key={hgField}>批量{hgLabel}<input value={hgBatch[hgField]} placeholder="留空不改" onChange={(hgEvent) => this.setState({ hgBatch: { ...hgBatch, [hgField]: hgEvent.target.value } })} /></label>)}</div>
          <div className={styles.row}><button type="button" className={styles.secondary} disabled={!hgSelected.length || hgSelected.length > 50} onClick={this.hgApply}>应用到选中 {hgSelected.length} 款</button></div>
          <div className={styles.matrix} tabIndex={0} aria-label="可滚动的即时价格和库存表">
            <table><thead><tr><th scope="col">选择</th><th scope="col">规格</th>{hgFields.map(([hgField, hgLabel]) => <th scope="col" key={hgField}>{hgLabel}</th>)}<th scope="col">预占 / 已售</th><th scope="col">状态</th></tr></thead>
              <tbody>{hgItems.slice(hgOffset, hgOffset + 20).map((hgItem) => this.renderRow(hgItem))}</tbody>
            </table>
          </div>
          {hgItems.length > 20 && <div className={styles.row}><button type="button" disabled={!hgOffset} className={styles.secondary} onClick={() => this.setState({ hgOffset: hgOffset - 20 })}>上一页</button><button type="button" disabled={hgOffset + 20 >= hgItems.length} className={styles.secondary} onClick={() => this.setState({ hgOffset: hgOffset + 20 })}>下一页</button></div>}
          <label className={styles.field}>库存盘点原因（改库存时必填）<input maxLength={128} value={hgReason} onChange={(hgEvent) => this.setState({ hgReason: hgEvent.target.value })} /></label>
          <div className={styles.row}><button type="submit" className={styles.primary}>保存修改</button><button type="button" className={styles.secondary} onClick={() => this.hgLoad()}>重新读取</button></div>
        </fieldset>
      </form>)}
      {!hgResult && hgError && <button type="button" className={styles.secondary} onClick={() => this.hgLoad()}>重试读取</button>}
    </section>;
  }

  render() {
    const { hgBusy } = this.state; // 读取或保存期间禁止关闭，避免写入结果不明确。
    const { hgOnClose } = this.props; // 关闭时由父级清除当前商品。
    return (
      <HGModalPage
        visible
        title={this.props.hgSkuId ? "修改单款售价" : "价格和库存"}
        size={this.props.hgSkuId ? "default" : "xlarge"}
        closable={!hgBusy && Boolean(hgOnClose)}
        onClose={hgOnClose}
        footer={hgOnClose ? (
          <button type="button" className={styles.secondary} disabled={hgBusy} onClick={hgOnClose}>
            关闭
          </button>
        ) : null}
      >
        {this.renderContent()}
      </HGModalPage>
    );
  }
}

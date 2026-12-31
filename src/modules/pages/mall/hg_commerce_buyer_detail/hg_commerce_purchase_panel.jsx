/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-12-11 17:21:34
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-12-31 17:15:09
 * @FilePath: /MLC_React/src/modules/pages/mall/hg_commerce_buyer_detail/hg_commerce_purchase_panel.jsx
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import React from "react";
import HGAdaptiveFilter from "../../../../components/hg_layout/hg_adaptive_filter.jsx";
import HGInputNumberPage from "../../../../components/hg_input_number/hg_input_number_page";
import { hgCentToYuan } from "../hg_commerce_amount.js";
import { hgSelectedSKULabel } from "../hg_commerce_sku.js";
import HGCommerceSKUSelector from "../hg_commerce_sku_selector.jsx";
import styles from "../hg_commerce_studio.module.css";
import detail from "./hg_commerce_buyer_detail.module.css";

/** 统一展示已审商品信息和已匹配 SKU；未匹配时仅标注商品参考价格。 */
export default class HGCommercePurchasePanel extends React.PureComponent {
  renderPrice() {
    const { hgProduct, hgSKU } = this.props;
    const hgMin = hgSKU?.priceCent ?? hgProduct.minPriceCent;
    const hgGroup = hgSKU ? hgSKU.groupPriceCent : hgProduct.minGroupPriceCent;
    return (
      <div
        className={`${detail.priceBox} ${styles.stack}`}
        aria-label="商品价格"
      >
        <div className={styles.row}>
          <span>{hgSKU ? "单买价" : "商品参考价"}</span>
          <strong className={detail.price}>
            {hgMin > 0 ? hgCentToYuan(hgMin) : "暂无可售价格"}
          </strong>
          {!hgSKU && hgProduct.maxPriceCent > hgMin && <span>起</span>}
        </div>
        {hgGroup > 0 && (
          <p>
            拼单参考价{" "}
            <strong className={styles.price}>{hgCentToYuan(hgGroup)}</strong> ·
            以服务端结算资格为准
          </p>
        )}
      </div>
    );
  }

  renderSKU() {
    const {
      hgSKU,
      hgOptions,
      hgSelection,
      hgOnSelection,
      hgOptionsError,
      hgOptionsLoading,
      hgNotice,
      hgOnRetry,
      hgPreview,
      hgResolveSource,
    } = this.props;
    if (hgOptionsLoading)
      return (
        <p role="status" className={styles.muted}>
          正在读取规格与库存…
        </p>
      );
    if (hgOptionsError)
      return (
        <div className={styles.stack}>
          <p className={styles.error} role="alert">
            {hgOptionsError}
          </p>
          <button
            type="button"
            className={styles.secondary}
            onClick={hgOnRetry}
          >
            重新读取规格
          </button>
        </div>
      );
    const hgLabel = hgSelectedSKULabel(hgOptions, hgSelection);
    let hgStatus = "请选择完整规格";
    if (hgSKU && hgPreview) hgStatus = "预览规格，实时库存以正式详情为准";
    else if (hgSKU?.disabled) hgStatus = "此规格已停售";
    else if (hgSKU) hgStatus = hgSKU.available ? "有货" : "此规格已售罄";
    return (
      <>
        {hgNotice && (
          <p role="status" className={styles.muted}>
            {hgNotice}
          </p>
        )}
        <HGCommerceSKUSelector
          hgOptions={hgOptions}
          hgSelection={hgSelection}
          hgOnChange={hgOnSelection}
          hgResolveSource={hgResolveSource}
        />
        <p role="status" className={styles.muted}>
          {hgLabel ? `已选：${hgLabel} · ` : ""}
          {hgStatus}
        </p>
      </>
    );
  }

  render() {
    const {
      hgProduct,
      hgQuantity,
      hgOnQuantity,
      hgActions,
      hgMaxQuantity = 10,
      hgPreview,
      hgOptions,
      hgSelection,
    } = this.props;
    const hgDelivery = hgProduct.presentation?.delivery; // 旧实物版本缺少时展示交易端默认提示。
    const hgLabel = hgSelectedSKULabel(hgOptions, hgSelection); // 手机规格入口显示当前选择，规格仍由详情页保存。
    return (
      <section
        className={`${styles.stack} ${detail.purchase}`}
        aria-label="商品规格与价格"
      >
        <span className={styles.eyebrow}>
          {hgProduct.shopName || "MLC 商城"}
        </span>
        <h1>{hgProduct.title}</h1>
        {hgProduct.subtitle && (
          <p className={styles.muted}>{hgProduct.subtitle}</p>
        )}
        {!!hgProduct.presentation?.sellingPoints?.length && (
          <ul className={detail.sellingPoints}>
            {hgProduct.presentation.sellingPoints.map((hgText, hgIndex) => (
              <li key={`${hgIndex}-${hgText}`}>{hgText}</li>
            ))}
          </ul>
        )}
        {this.renderPrice()}
        {hgPreview ? (
          this.renderSKU()
        ) : (
          <HGAdaptiveFilter
            title="选择商品规格"
            buttonLabel={hgLabel ? `已选：${hgLabel}` : "选择商品规格"}
          >
            <div className={styles.stack}>{this.renderSKU()}</div>
          </HGAdaptiveFilter>
        )}
        <div className={styles.stack} aria-label="履约方式">
          {hgProduct.productType === "MEMBERSHIP_CARD" ? (
            <p>数字权益，无需物流配送。</p>
          ) : (
            <p>
              {hgDelivery
                ? `${hgDelivery.dispatchRegion}发货 · 预计 ${hgDelivery.dispatchDays} 天内发货`
                : "实物配送，以订单确认页为准。"}
            </p>
          )}
        </div>
        {hgOnQuantity && (
          <div className={detail.quantity} role="group" aria-label="购买数量">
            <span>购买数量</span>
            <HGInputNumberPage
              variant="buttons"
              min={1}
              max={hgMaxQuantity}
              step={1}
              value={hgQuantity === "" ? "" : Number(hgQuantity)}
              disabled={hgMaxQuantity === 1}
              onChange={(hgNext) =>
                hgOnQuantity(hgNext === "" || hgNext == null ? "" : String(hgNext))
              }
            />
          </div>
        )}
        {hgActions}
      </section>
    );
  }
}

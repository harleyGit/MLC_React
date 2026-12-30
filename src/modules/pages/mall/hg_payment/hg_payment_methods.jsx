import React from "react";
import ui from "./hg_cashier.module.css";

/**
 * @typedef {Object} HGPaymentMethod
 * @property {string} code 服务端稳定渠道码。
 * @property {string} name 收银台名称。
 * @property {boolean} enabled 当前支付单能否发起该方式。
 * @property {string} action 可执行动作，当前仅接收 PIN_REQUIRED。
 * @property {string} [disabledReason] 尚未开通或暂停服务时的说明。
 */

/**
 * 切换单选项只更新本页预览；未开通的渠道可查看说明，不能提交或收集密码。
 * @param {{methods: HGPaymentMethod[], selected: string, locked: boolean, onChange: (code: string) => void}} props 服务端选项、选中码、在途锁及选择回调。
 */
export default function HGPaymentMethods({ methods, selected, locked, onChange }) {
  return (
    <fieldset className={ui.methods} disabled={locked}>
      <legend>选择支付方式</legend>
      {methods.map((method) => (
        <label
          key={method.code}
          className={ui.method}
          data-selected={method.code === selected}
        >
          <input
            type="radio"
            name="paymentChannel"
            value={method.code}
            checked={method.code === selected}
            onChange={() => onChange(method.code)}
          />
          <strong>{method.name}</strong>
          {method.enabled !== true && (
            <span>{method.disabledReason || "暂不可用"}</span>
          )}
        </label>
      ))}
      {!methods.length && <p role="status">暂无支付方式，请刷新收银台。</p>}
    </fieldset>
  );
}

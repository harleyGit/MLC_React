import React from "react";
import { hgDefaultSkuCode } from "./hg_sku_generator.js";

/** 显示自动填充的 SKU 编码；受控值为空时可先清空再输入，离焦恢复自动值。 */
export default class HGSKUCodeInput extends React.PureComponent {
  state = { hgAutoCode: "" }; // 尚未完成摘要时保留手输入口。
  hgRequest = 0; // 规格变化或离页后禁止旧摘要回填。

  componentDidMount() { void this.hgLoadCode(); }

  componentDidUpdate(hgPrevious) {
    if (hgPrevious.hgPairs !== this.props.hgPairs ||
        (hgPrevious.hgCode !== this.props.hgCode && this.props.hgCode == null)) {
      void this.hgLoadCode();
    }
  }

  componentWillUnmount() { this.hgRequest += 1; }

  async hgLoadCode() {
    const { hgPairs, hgHash, hgCode } = this.props; // 只为没有现存编码的组合计算。
    const hgRequest = ++this.hgRequest;
    if (hgCode != null) return;
    try {
      const hgAutoCode = await hgDefaultSkuCode(hgPairs, hgHash);
      if (hgRequest === this.hgRequest) this.setState({ hgAutoCode });
    } catch {
      if (hgRequest === this.hgRequest) this.setState({ hgAutoCode: "" });
    }
  }

  render() {
    const { hgCode, hgOnChange, hgLabel, hgPath, hgLocked } = this.props; // 现存 SKU 的编码只读。
    return <input aria-label={hgLabel} data-hg-publish-field={hgPath} readOnly={hgLocked}
      value={hgCode ?? this.state.hgAutoCode}
      maxLength={64} placeholder="保存时自动生成" autoComplete="off"
      onChange={(hgEvent) => hgOnChange(hgEvent.target.value)}
      onBlur={() => { if (hgCode === "") hgOnChange(undefined); }} />;
  }
}

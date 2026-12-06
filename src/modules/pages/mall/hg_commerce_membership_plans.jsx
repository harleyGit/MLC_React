import React from "react";
import { hgCentToYuan } from "./hg_commerce_amount.js";
import styles from "./hg_commerce_studio.module.css";
import HGCommerceVM from "./hg_commerce_vm.js";

const hgNewPlan = {
  planId: "",
  version: 0,
  name: "店铺普通会员",
  level: "standard",
  durationDays: 30,
  discountBps: 9500,
  discountCapCent: 0,
}; // 普通会员 30 天、95 折，不设置单笔优惠上限；保存前均可修改。

/** 本店方案新建与版本管理，已绑定商品和历史订单不自动升级权益。 */
export default class HGCommerceMembershipPlans extends React.Component {
  static defaultProps = {
    hgOnClose: undefined, // 管理页可注入关闭；缺省直接展示配置。
  };
  state = {
    hgPlans: [], // 最新方案列表；空表示尚未创建或首次请求尚未成功。
    hgInput: { ...hgNewPlan }, // 权益输入副本；未保存时不会被买家使用。
    hgBusy: false, // 读取和保存期间避免并发覆盖。
    hgError: "", // 读写失败反馈，空表示无。
    hgNotice: "", // 保存成功提示，空不展示。
  };
  hgSequence = 0; // 卸载后拒绝旧响应。
  hgWriting = false; // 同步防止连续点击导致重复创建。

  componentDidMount() {
    this.hgLoad();
  }
  componentWillUnmount() {
    this.hgSequence += 1;
  }
  hgLoad = async () => {
    const hgSequence = ++this.hgSequence;
    this.setState({ hgBusy: true, hgError: "" });
    try {
      const hgPlans = await HGCommerceVM.membershipPlans();
      if (hgSequence === this.hgSequence)
        this.setState({ hgPlans: hgPlans || [] });
    } catch (hgException) {
      if (hgSequence === this.hgSequence)
        this.setState({ hgError: hgException.message });
    } finally {
      if (hgSequence === this.hgSequence) this.setState({ hgBusy: false });
    }
  };
  hgSave = async (hgEvent) => {
    hgEvent.preventDefault();
    if (this.hgWriting) return;
    this.hgWriting = true;
    const hgSequence = ++this.hgSequence;
    const hgInput = this.state.hgInput; // 当前保存的输入与上一权益版本。
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const hgItem = await HGCommerceVM.saveMembershipPlan({
        ...hgInput,
        name: hgInput.name.trim(),
        level: hgInput.level.trim(),
        durationDays: Number(hgInput.durationDays),
        discountBps: Number(hgInput.discountBps),
        discountCapCent: Number(hgInput.discountCapCent),
      });
      if (hgSequence === this.hgSequence)
        this.setState((hgState) => ({
          hgInput: hgItem,
          hgPlans: [
            ...hgState.hgPlans.filter(
              (hgOld) => hgOld.planId !== hgItem.planId
            ),
            hgItem,
          ],
          hgNotice: `已保存「${hgItem.name}」V${hgItem.version}。绑定新 SKU 时可选用此版本。`,
        }));
    } catch (hgException) {
      if (hgSequence === this.hgSequence)
        this.setState({ hgError: hgException.message });
    } finally {
      this.hgWriting = false;
      if (hgSequence === this.hgSequence) this.setState({ hgBusy: false });
    }
  };

  render() {
    const { hgPlans, hgInput, hgBusy, hgError, hgNotice } = this.state;
    const hgChange = (hgField) => (hgEvent) =>
      this.setState({
        hgInput: { ...hgInput, [hgField]: hgEvent.target.value },
      });
    return (
      <section
        className={`${styles.studio} ${styles.surface}`}
        aria-label="店铺会员方案"
      >
        <div className={`${styles.row} ${styles.split}`}>
          <div>
            <span className={styles.eyebrow}>会员卡 · 权益管理</span>
            <h2>店铺会员权益方案</h2>
          </div>
          {this.props.hgOnClose && (
            <button
              type="button"
              className={styles.secondary}
              onClick={this.props.hgOnClose}
              disabled={hgBusy}
            >
              关闭
            </button>
          )}
        </div>
        {hgError && (
          <p role="alert" className={styles.error}>
            {hgError}
          </p>
        )}
        {hgNotice && (
          <p role="status" className={styles.notice}>
            {hgNotice}
          </p>
        )}
        <p className={styles.muted}>
          修改只会保存为新版本，已经绑定的 SKU
          和订单继续使用固定版本。仅隔离模拟渠道可下单开通。
        </p>
        <form onSubmit={this.hgSave}>
          <fieldset
            className={`${styles.fieldset} ${styles.stack}`}
            disabled={hgBusy}
          >
            <label className={styles.field}>
              方案
              <select
                value={hgInput.planId}
                onChange={(hgEvent) =>
                  this.setState({
                    hgInput: {
                      ...(hgPlans.find(
                        (hgItem) => hgItem.planId === hgEvent.target.value
                      ) || hgNewPlan),
                    },
                    hgNotice: "",
                  })
                }
              >
                <option value="">新建方案</option>
                {hgPlans.map((hgItem) => (
                  <option key={hgItem.planId} value={hgItem.planId}>
                    {hgItem.name} · V{hgItem.version}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.grid}>
              <label className={styles.field}>
                方案名称
                <input
                  required
                  maxLength={96}
                  value={hgInput.name}
                  onChange={hgChange("name")}
                />
              </label>
              <label className={styles.field}>
                会员等级
                <select value={hgInput.level} onChange={hgChange("level")}>
                  <option value="standard">普通会员</option>
                  <option value="premium">高级会员</option>
                </select>
              </label>
              <label className={styles.field}>
                有效期（天）
                <input
                  type="number"
                  min="1"
                  max="3660"
                  required
                  value={hgInput.durationDays}
                  onChange={hgChange("durationDays")}
                />
              </label>
              <label className={styles.field}>
                实付比例（基点）
                <input
                  type="number"
                  min="5000"
                  max="10000"
                  required
                  value={hgInput.discountBps}
                  onChange={hgChange("discountBps")}
                />
                <small>9500 表示 95 折</small>
              </label>
              <label className={styles.field}>
                每单最高优惠（分）
                <input
                  type="number"
                  min="0"
                  max="1000000000"
                  required
                  value={hgInput.discountCapCent}
                  onChange={hgChange("discountCapCent")}
                />
                <small>
                  {Number(hgInput.discountCapCent)
                    ? hgCentToYuan(hgInput.discountCapCent)
                    : "0 表示不单独限额"}
                </small>
              </label>
            </div>
            <div className={styles.row}>
              <button type="submit" className={styles.primary}>
                {hgInput.planId ? "保存新版本" : "创建方案"}
              </button>
              <button
                type="button"
                className={styles.secondary}
                onClick={this.hgLoad}
              >
                重新读取
              </button>
            </div>
          </fieldset>
        </form>
      </section>
    );
  }
}

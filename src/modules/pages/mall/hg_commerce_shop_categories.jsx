import React from "react";
import styles from "./hg_commerce_studio.module.css";
import HGCommerceVM from "./hg_commerce_vm.js";

/** 平台经营类目配置与用户本人发布权限分离；调整只影响后续发布，不修改旧订单。 */
export default class HGCommerceShopCategories extends React.Component {
  static defaultProps = {
    hgOnClose: undefined, // 类目工作台关闭当前区域；缺省不显示关闭。
  };

  state = {
    hgShop: "", // 运维输入的已审核店铺 ID；空时不可查询。
    hgPolicy: null, // 已读回版本；输入另一个 ID 时丢弃。
    hgMode: "default", // default/null 为兼容准入；listed 为显式白名单，可为空。
    hgText: "", // 白名单类目 ID，每行一条，最多 200。
    hgBusy: false, // 有在途读取或写入时不允许切换目标。
    hgError: "", // 当前失败提示。
    hgNotice: "", // 成功反馈。
  };
  hgMounted = false; // 关闭组件后忽略旧响应。
  hgFlight = false; // 同步防止重复提交。
  componentDidMount() {
    this.hgMounted = true;
  }
  componentWillUnmount() {
    this.hgMounted = false;
  }

  hgUpdate = async (hgWrite) => {
    const { hgShop, hgPolicy, hgMode, hgText } = this.state; // 写入只能使用刚查到的稳定店铺和版本。
    if (this.hgFlight || !hgShop.trim() || (hgWrite && !hgPolicy)) return;
    const hgIDs =
      hgMode === "default"
        ? null
        : hgText
            .split("\n")
            .map((hgID) => hgID.trim())
            .filter(Boolean); // [] 明确禁止发布。
    if (
      hgWrite &&
      hgIDs &&
      (hgIDs.length > 200 ||
        new Set(hgIDs).size !== hgIDs.length ||
        hgIDs.some((hgID) => !/^[A-Za-z0-9_-]{1,64}$/.test(hgID)))
    ) {
      this.setState({ hgError: "请填写不重复的末级类目 ID，最多 200 条。" });
      return;
    }
    if (
      hgWrite &&
      (hgIDs == null || !hgIDs.length) &&
      !window.confirm(
        hgIDs == null
          ? "确认此店铺可按平台默认准入发布普通商品？"
          : "确认禁止此店铺后续发布商品？现有在售商品不下架。"
      )
    )
      return;
    this.hgFlight = true;
    this.setState({ hgBusy: true, hgError: "", hgNotice: "" });
    try {
      const hgResult = hgWrite
        ? await HGCommerceVM.saveShopCategoryPolicy({
            merchantId: hgPolicy.merchantId,
            version: hgPolicy.version,
            categoryIds: hgIDs,
          })
        : await HGCommerceVM.shopCategoryPolicy(hgShop.trim());
      if (this.hgMounted)
        this.setState({
          hgPolicy: hgResult,
          hgMode: hgResult.categoryIds == null ? "default" : "listed",
          hgText: (hgResult.categoryIds || []).join("\n"),
          hgNotice: hgWrite ? "店铺经营名单已保存。" : "",
        });
    } catch (hgError) {
      if (this.hgMounted)
        this.setState({ hgError: hgError.message || "无法读取或保存店铺类目" });
    } finally {
      this.hgFlight = false;
      if (this.hgMounted) this.setState({ hgBusy: false });
    }
  };

  renderPolicy() {
    const { hgPolicy, hgMode, hgText, hgBusy } = this.state; // 查询成功前不允许提交。
    if (!hgPolicy) return null;
    return (
      <div className={styles.stack}>
        <label className={styles.field}>
          准入方式
          <select
            value={hgMode}
            disabled={hgBusy}
            onChange={(e) => this.setState({ hgMode: e.target.value })}
          >
            <option value="default">沿用平台普通类目准入</option>
            <option value="listed">仅允许名单内的末级类目</option>
          </select>
        </label>
        {hgMode === "listed" && (
          <label className={styles.field}>
            允许类目 ID（每行一个）
            <textarea
              rows={5}
              maxLength={13000}
              value={hgText}
              disabled={hgBusy}
              onChange={(e) => this.setState({ hgText: e.target.value })}
            />
            <small>留空表示不允许继续发布，并非恢复默认。</small>
          </label>
        )}
        <button
          className={styles.primary}
          type="button"
          disabled={hgBusy}
          onClick={() => this.hgUpdate(true)}
        >
          保存经营范围
        </button>
      </div>
    );
  }

  render() {
    const { hgShop, hgBusy, hgError, hgNotice } = this.state; // 当前查找及反馈。
    return (
      <section
        className={`${styles.studio} ${styles.surface}`}
        aria-label="店铺经营类目"
      >
        <header className={`${styles.row} ${styles.split}`}>
          <h2>店铺经营类目</h2>
          {this.props.hgOnClose && (
            <button
              type="button"
              className={styles.secondary}
              disabled={hgBusy}
              onClick={this.props.hgOnClose}
            >
              关闭
            </button>
          )}
        </header>
        <p className={styles.muted}>
          选择允许的普通末级类目；修改不会撤下已发布商品。
        </p>
        {hgError && (
          <p className={styles.error} role="alert">
            {hgError}
          </p>
        )}
        {hgNotice && (
          <p className={styles.notice} role="status">
            {hgNotice}
          </p>
        )}
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            void this.hgUpdate(false);
          }}
        >
          <label className={styles.field}>
            店铺 ID
            <input
              required
              maxLength={64}
              value={hgShop}
              disabled={hgBusy}
              onChange={(e) =>
                this.setState({
                  hgShop: e.target.value,
                  hgPolicy: null,
                  hgError: "",
                  hgNotice: "",
                })
              }
            />
          </label>
          <button type="submit" className={styles.secondary} disabled={hgBusy}>
            查询店铺
          </button>
        </form>
        {this.renderPolicy()}
      </section>
    );
  }
}

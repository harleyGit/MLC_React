import React from "react";
import { Link } from "react-router-dom";
import HGDropdownSelector from "../../../../components/hg_dropdown_selector/hg_dropdown_selector.jsx";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import HGAddressBookVM from "../../user/address/hg_address_book_vm.jsx";
import HGAddressFormModal from "../../user/address/hg_address_form_modal.jsx";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceVM from "../hg_commerce_vm.js";
import { hgSecureRequestId } from "../hg_mall_security.js";
import sim from "../hg_trade/hg_sim_trade.module.css";
import {
  hgSimID,
  hgSimMoney,
  hgSimReadPending,
  hgSimRoute,
  hgSimSavePending,
} from "../hg_trade/hg_sim_trade_model.js";
import { HGSimAmount, HGSimItem } from "../hg_trade/hg_sim_trade_view.jsx";
import HGSimTradeVM from "../hg_trade/hg_sim_trade_vm.jsx";

/** 确认页冻结一次报价；未知提交只查或重放原请求，成功后用支付单进入收银台。 */
export default class HGSimCheckoutPage extends React.Component {
  state = {
    addresses: [], // 仅本页内存中的本人地址记录。
    address: "", // 本次配送的地址业务 ID。
    product: null, // 当前公开商品摘要，可用于展示图片。
    sku: null, // 已验证相同发布版本的选中规格。
    quantity: "", // 购买件数文本，必须为 1–10。
    remark: "", // 可选配送说明，只保留在当前页或请求正文。
    quote: null, // 当前可下单的权威报价。
    oldAmount: "", // 重新报价时供买家对比的原分值。
    pending: null, // 本账号当前商品的未知订单提交标识。
    loading: true, // 首屏加载状态。
    working: false, // 有副作用的请求正在执行。
    editingAddress: false, // 显示既有地址表单。
    error: "", // 首屏或操作失败提示。
    notice: "", // 价格变更或结果查证提示。
  };

  scope = new AbortController(); // 离开路由后不接收异步数据。
  quoteRequest = null; // 更换输入时取消过时的报价。
  pendingBody = null; // 精确重放用正文，配送备注不持久化。
  working = false; // 同一帧避免重复下单。

  componentDidMount() {
    this.scope = new AbortController();
    void this.load();
  }
  componentWillUnmount() {
    this.scope.abort();
    this.quoteRequest?.abort();
  }

  request(method, path, body, signal = this.scope.signal) {
    return HGSimTradeVM.request(method, path, body, {
      signal,
      owner: this.props.owner,
    });
  }

  draft() {
    const params = new URLSearchParams(this.props.location.search);
    return {
      productId: params.get("productId"),
      skuId: params.get("skuId"),
      quantity: params.get("quantity") || "1",
    };
  }

  pendingScope() {
    const { productId, skuId } = this.draft();
    return `order.${this.props.owner}.${productId}.${skuId}`;
  }

  load = async () => {
    const scope = this.scope; // StrictMode 重挂载时也不能接收前一批结果。
    const { productId, skuId, quantity } = this.draft();
    if (
      !hgSimID(productId) ||
      !hgSimID(skuId) ||
      !/^(?:[1-9]|10)$/.test(quantity)
    ) {
      this.setState({
        loading: false,
        error: "请从商品详情选择有效规格和数量。",
      });
      return;
    }
    const pending = hgSimReadPending(this.pendingScope());
    this.setState({ loading: true, error: "", pending });
    try {
      if (pending && (await this.lookup(pending))) return;
      const [product, options, addresses] = await Promise.all([
        HGCommerceVM.summary(productId),
        HGCommerceVM.skuOptions(productId),
        HGAddressBookVM.listAddresses(
          HGSimTradeVM.options("get", {
            signal: scope.signal,
            owner: this.props.owner,
          })
        ),
      ]);
      if (scope.signal.aborted) return;
      const sku =
        product?.productType === "PHYSICAL" &&
        product.publishedVersion === options?.publishedVersion
          ? options.skus.find(
              (item) => item.skuId === skuId && item.available && !item.disabled
            )
          : null;
      this.setState(
        {
          product,
          sku,
          addresses,
          address: addresses[0]?.addressId || "",
          quantity,
          loading: false,
        },
        () => {
          if (!pending && sku && this.state.address) void this.refreshQuote();
        }
      );
    } catch (error) {
      if (!scope.signal.aborted)
        this.setState({
          loading: false,
          error: error.message || "读取商品或本人地址失败。",
        });
    }
  };

  change = (patch) => {
    this.quoteRequest?.abort();
    this.setState({ ...patch, quote: null, error: "" }, () => {
      void this.refreshQuote();
    });
  };

  refreshQuote = async () => {
    const { sku, address, quantity, pending } = this.state;
    if (
      pending ||
      !this.props.acceptNew ||
      !sku ||
      !address ||
      !/^(?:[1-9]|10)$/.test(quantity)
    )
      return;
    this.quoteRequest?.abort();
    const request = new AbortController();
    this.quoteRequest = request;
    this.setState({ quote: null, error: "" });
    const { productId, skuId } = this.draft();
    try {
      const quote = await this.request(
        "post",
        "/quotes",
        { productId, skuId, addressId: address, quantity: Number(quantity) },
        request.signal
      );
      if (!request.signal.aborted && !this.scope.signal.aborted)
        this.setState({ quote, error: "" });
    } catch (error) {
      if (!request.signal.aborted && !this.scope.signal.aborted)
        this.setState({ error: error.message || "报价失败，请重试。" });
    }
  };

  lookup = async (pending) => {
    try {
      const order = await this.request("get", "/order-requests", {
        requestId: pending.id,
      });
      if (!this.scope.signal.aborted) this.finish(order);
      return true;
    } catch (error) {
      if (error.status !== 404) throw error;
      return false;
    }
  };

  finish(order) {
    hgSimSavePending(this.pendingScope(), "");
    this.props.navigate(
      hgSimRoute(ROUTE_PATH.COMMERCE_SIM_CASHIER, order.paymentId),
      { replace: true }
    );
  }

  create = async () => {
    if (this.working) return;
    const { quote, remark } = this.state;
    if (!this.pendingBody && (!quote || !this.props.acceptNew)) return;
    let pending = this.state.pending; // 一次交易意图绑定同一个请求键。
    this.working = true;
    this.setState({ working: true, error: "", notice: "" });
    try {
      if (pending && (await this.lookup(pending))) return;
      if (!pending) {
        pending = {
          id: hgSecureRequestId(),
          until:
            performance.timeOrigin +
            performance.now() +
            Math.max(
              0,
              Date.parse(quote.expiresAt) - Date.parse(quote.serverNow)
            ) +
            15_000,
        };
        this.pendingBody = {
          quoteId: quote.quoteId,
          requestId: pending.id,
          remark: remark.trim(),
        };
        hgSimSavePending(this.pendingScope(), pending.id, pending.until);
        this.setState({ pending });
      }
      const order = await this.request("post", "/orders", this.pendingBody);
      if (!this.scope.signal.aborted) this.finish(order);
    } catch (error) {
      if (this.scope.signal.aborted) return;
      const reprice = [
        "MALL_QUOTE_CHANGED",
        "MALL_QUOTE_EXPIRED",
        "MALL_STOCK_INSUFFICIENT",
      ].includes(error.errorKey);
      if (reprice) {
        this.clearPending();
        this.setState(
          {
            quote: null,
            oldAmount: quote?.breakdown?.amountMinor || "",
            notice: "价格、库存或地址已变化，请核对新报价后重新确认。",
          },
          () => {
            void this.refreshQuote();
          }
        );
      } else {
        this.setState({
          error: pending
            ? "暂未确认建单结果，请查询原请求；可用时也可按原请求重试。"
            : error.message || "暂时无法提交订单。",
        });
      }
    } finally {
      this.working = false;
      if (!this.scope.signal.aborted) this.setState({ working: false });
    }
  };

  clearPending() {
    this.pendingBody = null;
    hgSimSavePending(this.pendingScope(), "");
    this.setState({ pending: null });
  }

  recover = async () => {
    if (this.working || !this.state.pending) return;
    this.working = true;
    this.setState({ working: true, error: "" });
    try {
      if (await this.lookup(this.state.pending)) return;
      if (Date.now() >= this.state.pending.until) {
        this.clearPending();
        this.setState(
          { notice: "原报价已到期且未查询到订单，请重新核对报价。" },
          () => {
            void this.refreshQuote();
          }
        );
      } else {
        this.setState({
          notice: "暂未读到原订单。可以继续查询，或在原报价过期后重新报价。",
        });
      }
    } catch (error) {
      if (!this.scope.signal.aborted)
        this.setState({ error: error.message || "原请求查询失败。" });
    } finally {
      this.working = false;
      if (!this.scope.signal.aborted) this.setState({ working: false });
    }
  };

  createAddress = async (value) => {
    if (this.working) return;
    const scope = { signal: this.scope.signal, owner: this.props.owner }; // 写入与刷新同属进入结算时的账号。
    this.working = true;
    this.setState({ working: true, error: "" });
    try {
      const address = await HGAddressBookVM.createAddress(
        value,
        HGSimTradeVM.options("post", scope)
      );
      if (scope.signal.aborted) return;
      const addresses = await HGAddressBookVM.listAddresses(
        HGSimTradeVM.options("get", scope)
      );
      if (!scope.signal.aborted)
        this.change({
          addresses,
          address: address?.addressId || addresses[0]?.addressId || "",
          editingAddress: false,
        });
    } catch (error) {
      if (!this.scope.signal.aborted)
        this.setState({ error: error.message || "保存地址失败。" });
    } finally {
      this.working = false;
      if (!this.scope.signal.aborted) this.setState({ working: false });
    }
  };

  renderInput() {
    const {
      addresses,
      address,
      sku,
      product,
      quote,
      quantity,
      remark,
      pending,
      working,
    } = this.state;
    const disabled = working || Boolean(pending) || !this.props.acceptNew;
    return (
      <div className={styles.stack}>
        <section className={`${styles.surface} ${styles.stack}`}>
          <h2>收货地址</h2>
          <label htmlFor="hg-sim-address">选择本人地址</label>
          <HGDropdownSelector
            id="hg-sim-address"
            value={address}
            disabled={disabled}
            options={addresses.map((item) => ({
              value: item.addressId,
              label: `${item.receiverName || ""} · ${item.region} ${
                item.detailAddress
              }`,
            }))}
            onChange={(next) => this.change({ address: next || "" })}
          />
          <div className={sim.bar}>
            <button
              className={styles.secondary}
              disabled={disabled}
              type="button"
              onClick={() => this.setState({ editingAddress: true })}
            >
              新建收货地址
            </button>
            <Link className={styles.secondary} to={ROUTE_PATH.ADDRESS_BOOK}>
              管理地址簿
            </Link>
          </div>
        </section>
        <section className={`${styles.surface} ${styles.stack}`}>
          <h2>商品与配送</h2>
          <HGSimItem
            order={
              quote || {
                title: product?.title,
                specs: sku.specs || sku.values,
                quantity,
              }
            }
            image={product?.imageURLs?.[0]}
          />
          <label className={styles.field}>
            购买件数
            <input
              type="number"
              min="1"
              max="10"
              step="1"
              value={quantity}
              disabled={disabled}
              onChange={(event) =>
                this.change({ quantity: event.target.value })
              }
            />
          </label>
          <label className={styles.field}>
            配送备注
            <textarea
              rows={2}
              maxLength={200}
              value={remark}
              disabled={disabled}
              onChange={(event) =>
                this.setState({ remark: event.target.value })
              }
            />
          </label>
          <p className={styles.muted}>
            普通快递 · 地址与商品规格在订单创建后冻结。
          </p>
        </section>
      </div>
    );
  }

  renderQuote() {
    const { quote, oldAmount, pending, sku, address, working } = this.state;
    const fees = quote?.breakdown; // 每项均使用后端的整分字符串。
    return (
      <section className={`${styles.surface} ${styles.stack}`}>
        <h2>订单金额</h2>
        {fees && (
          <dl className={sim.facts}>
            <dt>商品金额</dt>
            <dd>{hgSimMoney(fees.subtotalMinor)}</dd>
            <dt>运费</dt>
            <dd>{hgSimMoney(fees.shippingMinor)}</dd>
            <dt>优惠</dt>
            <dd>{hgSimMoney(fees.discountMinor)}</dd>
            <dt>应付</dt>
            <dd>
              <HGSimAmount minor={fees.amountMinor} />
            </dd>
            {oldAmount && (
              <>
                <dt>原报价</dt>
                <dd>{hgSimMoney(oldAmount)}</dd>
              </>
            )}
          </dl>
        )}
        {!fees && (
          <p className={styles.muted}>
            {pending ? "正在核对原请求。" : "取得报价后方可提交。"}
          </p>
        )}
        {pending ? (
          <div className={sim.bar}>
            <button
              className={styles.secondary}
              disabled={working}
              onClick={this.recover}
            >
              查询原请求
            </button>
            {this.pendingBody && (
              <button
                className={styles.secondary}
                disabled={working}
                onClick={this.create}
              >
                重试原请求
              </button>
            )}
          </div>
        ) : (
          <div className={sim.bar}>
            <button
              className={styles.secondary}
              disabled={working || !sku || !address || !this.props.acceptNew}
              onClick={this.refreshQuote}
            >
              刷新报价
            </button>
            <button
              className={styles.primary}
              disabled={working || !fees || !this.props.acceptNew}
              onClick={this.create}
            >
              {working ? "提交中…" : "确认金额并提交订单"}
            </button>
          </div>
        )}
      </section>
    );
  }

  render() {
    const { loading, error, notice, sku, editingAddress, working, pending } =
      this.state;
    return (
      <>
        <ol className={sim.steps}>
          <li aria-current="step">确认订单</li>
          <li>支付</li>
          <li>等待发货</li>
        </ol>
        {!this.props.acceptNew && (
          <p role="status" className={styles.muted}>
            当前暂停接受新交易，仍可查询原订单。
          </p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {loading ? (
          <p role="status">正在加载本人地址与商品…</p>
        ) : (
          <div className={sim.cols}>
            {sku ? (
              this.renderInput()
            ) : (
              <section className={styles.surface}>
                <p>
                  {error
                    ? "资料未加载，请重试。"
                    : "规格不可购买，请返回商品详情。"}
                </p>
                <button
                  className={styles.secondary}
                  type="button"
                  onClick={this.load}
                >
                  重新读取
                </button>
              </section>
            )}
            {(sku || pending) && this.renderQuote()}
          </div>
        )}
        {editingAddress && (
          <HGAddressFormModal
            submitting={working}
            onSubmit={this.createAddress}
            onCancel={() => this.setState({ editingAddress: false })}
          />
        )}
      </>
    );
  }
}

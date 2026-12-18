import React from "react";
import HGIMFileCard from "../hg_im_media/hg_im_file_card.jsx";
import { HGIMMediaCache } from "../hg_im_media/hg_im_media_cache.js";
import HGIMMediaPreview from "../hg_im_media/hg_im_media_preview.jsx";
import { HGRingSpinner } from "../hg_loading_animations/hg_loading_animations.jsx";
import HGModalPage from "../hg_modal/hg_modal_page";
import HGUserProfileStorage from "../../modules/storage/hg_user_profile_storage";
import { hgIMOwner } from "../../modules/storage/hg_im_session";
import { hgFormatMessageTime, hgMessageDividerAt } from "./hg_im_message_time.js";
import styles from "./hg_im_messages.module.css";

/** 头像缺失或加载失败时按名称哈希取色，保留可识别的文字占位。 */
const HG_AVATAR_COLORS = [
  "#5b8def",
  "#f4a13a",
  "#e2654f",
  "#8464d6",
  "#3cb371",
  "#4fb0c6",
  "#d67fb0",
  "#7f9d4f",
];

/** 名称哈希映射到固定底色，同一联系人每次渲染颜色一致。 */
function hgAvatarColor(hgName) {
  let hgHash = 0;
  for (const hgChar of String(hgName))
    hgHash = (hgHash * 31 + hgChar.codePointAt(0)) >>> 0;
  return HG_AVATAR_COLORS[hgHash % HG_AVATAR_COLORS.length];
}

/** 统一渲染真实头像和文字兜底；URL 变化时重建图片以清除旧的加载失败状态。 */
/** @extends {React.Component<Partial<typeof HGIMAvatar.defaultProps>>} */
class HGIMAvatar extends React.Component {
  static defaultProps = {
    /** 昵称与无图占位字来源，默认空字符串使用“用”。 */
    name: "",
    /** 公开头像地址，默认 undefined 显示文字占位。 @type {string|undefined} */
    url: undefined,
  };

  render() {
    const hgName = this.props.name; // 占位字与无障碍名称，资料为空时仍显示默认字。
    const hgURL = this.props.url; // 仅使用当前账号/会话对应的公开头像 URL；空值展示首字。
    return (
      <span className={styles.avatar} style={{ background: hgAvatarColor(hgName) }} aria-label={`${hgName}的头像`}>
        {[...String(hgName)][0] || "用"}
        {hgURL && <img key={hgURL} className={styles.avatarImage} src={hgURL} alt=""
          onError={(hgEvent) => { hgEvent.currentTarget.style.display = "none"; }} />}
      </span>
    );
  }
}

/** 媒体只在进入列表可视区时自动读取；短暂离屏仍保持组件直到虚拟槽被复用。 */
/**
 * @typedef {object} HGIMVisibleMediaProps
 * @property {React.RefObject<HTMLElement|null>} scrollRef 必传，无默认值；用于判定附件可见性的消息滚动容器。
 * @property {Object} api 必传，无默认值；当前会话的媒体 API，由父列表传入。
 * @property {Object} message 必传，无默认值；需要按可见性读取的附件消息。
 * @property {Object} [cache] 默认 undefined；可选会话媒体缓存，透传给预览组件。
 * @property {Function} onDelete 必传，无默认值；媒体撤销通知，透传给预览组件。
 */
/** @extends {React.Component<HGIMVisibleMediaProps>} */
class HGIMVisibleMedia extends React.Component {
  hgNode = React.createRef(); // 单条附件可见性观察目标。
  hgObserver = null; // IntersectionObserver；卸载后取消回调。
  state = { hgSeen: !globalThis.IntersectionObserver }; // 不支持观察器时仍允许点击，默认不自动读取。

  componentDidMount() {
    if (!globalThis.IntersectionObserver) return;
    this.hgObserver = new IntersectionObserver(
      ([hgEntry]) => {
        if (hgEntry.isIntersecting) {
          this.setState({ hgSeen: true });
          this.hgObserver?.disconnect();
        }
      },
      { root: this.props.scrollRef.current }
    );
    this.hgObserver.observe(this.hgNode.current);
  }

  componentWillUnmount() {
    this.hgObserver?.disconnect();
  }

  render() {
    return (
      <div ref={this.hgNode}>
        <HGIMMediaPreview
          api={this.props.api}
          message={this.props.message}
          cache={this.props.cache}
          autoLoad={!!globalThis.IntersectionObserver && this.state.hgSeen}
          onDelete={this.props.onDelete}
        />
      </div>
    );
  }
}

/** 只挂载可见行；业务 ID 保证滚动窗口移动时仍可见的媒体不会被替换或重新解码。 */
/**
 * @typedef {object} HGIMMessageCellProps
 * @property {Object} message 必传，无默认值；当前消息记录，seq 用于高度测量身份。
 * @property {(seq: number, height: number) => void} onHeight 必传，无默认值；报告实测行高（px），用于保持滚动锚点。
 * @property {string} [peerName] 默认 undefined；对方昵称缺失时使用发送者 ID 或“用户”。
 * @property {boolean} [showTime=false] 是否展示本行时间分隔，默认不展示。
 * @property {string} sentAt 必传，无默认值；当前消息的发送时间，由列表兼容协议后传入。
 * @property {number} now 必传，无默认值；列表维护的当前时间（毫秒），统一格式化时间标签。
 * @property {string} [selfAvatarUrl] 默认 undefined；自己的头像地址，缺失时显示文字头像。
 * @property {string} [peerAvatarUrl] 默认 undefined；对方头像地址，缺失时显示文字头像。
 * @property {Object} api 必传，无默认值；当前会话的媒体 API。
 * @property {Object} [cache] 默认 undefined；会话媒体缓存。
 * @property {React.RefObject<HTMLElement|null>} scrollRef 必传，无默认值；附件可见性观察根容器。
 * @property {Function} onDelete 必传，无默认值；撤销附件后的列表同步回调。
 */
/** @extends {React.Component<HGIMMessageCellProps>} */
class HGIMMessageCell extends React.Component {
  hgNode = React.createRef(); // 当前消息的 DOM 节点，退出虚拟窗口后释放。
  hgObserver = null; // 行高度测量器，消息退出虚拟窗口时断开。
  hgTextAction = React.createRef(); // 键盘和长按打开操作后使用同一焦点返回位置。
  hgPress = null; // 触屏长按计时及起点；发生滚动就取消。
  state = { hgTextOpen: false, hgCopyError: false }; // 仅在当前消息可见时展示，不持久化正文。

  componentDidMount() {
    if (!globalThis.ResizeObserver) return;
    this.hgObserver = new ResizeObserver(() =>
      this.props.onHeight(
        this.props.message.seq,
        this.hgNode.current?.offsetHeight
      )
    );
    this.hgObserver.observe(this.hgNode.current);
  }

  componentDidUpdate(hgPrevious) {
    if (hgPrevious.message.seq !== this.props.message.seq)
      this.props.onHeight(
        this.props.message.seq,
        this.hgNode.current?.offsetHeight
      );
  }

  componentWillUnmount() {
    this.hgObserver?.disconnect();
    this.hgCancelPress();
  }

  /** 文本没有单条撤回接口；仅展示复制，附件撤销仍由服务端授权。 */
  hgOpenText = (event) => {
    event?.preventDefault();
    this.hgCancelPress();
    this.setState({ hgTextOpen: true, hgCopyError: false });
  };

  hgStartPress = (event) => {
    if (event.pointerType !== "touch" || event.button !== 0) return;
    this.hgCancelPress();
    this.hgPress = { x: event.clientX, y: event.clientY, timer: setTimeout(this.hgOpenText, 550) };
  };

  hgMovePress = (event) => {
    const press = this.hgPress;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) this.hgCancelPress();
  };

  hgCancelPress = () => {
    if (this.hgPress) clearTimeout(this.hgPress.timer);
    this.hgPress = null;
  };

  /** 系统剪贴板被拒绝时保留可手动选择的文字。 */
  hgCopyText = async () => {
    try {
      await navigator.clipboard.writeText(this.props.message.content.text);
      if (this.hgNode.current) this.setState({ hgTextOpen: false });
    } catch {
      if (this.hgNode.current) this.setState({ hgCopyError: true });
    }
  };

  renderText(text) {
    const { hgTextOpen, hgCopyError } = this.state;
    return <>
      <span className={styles.messageText} onContextMenu={this.hgOpenText}
        onPointerDown={this.hgStartPress} onPointerMove={this.hgMovePress}
        onPointerUp={this.hgCancelPress} onPointerCancel={this.hgCancelPress} onPointerLeave={this.hgCancelPress}>{text}</span>
      <button type="button" className={styles.textActions} ref={this.hgTextAction}
        aria-label="文本消息操作" aria-haspopup="dialog" onClick={this.hgOpenText}>⋯</button>
      <HGModalPage visible={hgTextOpen} title="文本消息操作" maskClosable={false}
        onClose={() => this.setState({ hgTextOpen: false })}
        returnFocus={this.hgTextAction.current}>
        {hgCopyError && <p role="status">无法使用剪贴板，可选择下方文字手动复制。</p>}
        <p className={styles.copyPreview}>{text}</p>
        <button type="button" className={styles.copyAction} onClick={this.hgCopyText}>复制消息</button>
      </HGModalPage>
    </>;
  }

  /** 气泡形态跟随消息类型：文本常规，媒体无内边距，文件为白底卡片。 */
  hgBubbleClass(hgKind) {
    if (hgKind === "text" || !hgKind) return "";
    return hgKind === "file" ? styles.bubbleFile : styles.bubbleMedia;
  }

  render() {
    const hgMessage = this.props.message; // 相同 messageId 的气泡在滚动中维持媒体节点身份。
    const hgName = hgMessage.isSelf
      ? "我"
      : this.props.peerName || hgMessage.senderId || "用户"; // 缺少资料时仍保留首字符占位。
    const hgKind = hgMessage.messageType;
    return (
      <li ref={this.hgNode} className={styles.message}>
        {this.props.showTime ? (
          <time className={styles.timeChip} dateTime={this.props.sentAt}>
            {hgFormatMessageTime(this.props.sentAt, this.props.now)}
          </time>
        ) : null}
        <div
          className={`${styles.messageRow} ${
            hgMessage.isSelf ? styles.mine : ""
          }`}
        >
          <HGIMAvatar name={hgName} url={hgMessage.isSelf ? this.props.selfAvatarUrl : this.props.peerAvatarUrl} />
          <div className={styles.messageBody}>
            <div className={`${styles.bubble} ${this.hgBubbleClass(hgKind)}`}>
            {hgKind === "text" ? (
              this.renderText(hgMessage.content.text)
            ) : (
              <div>
                {["image", "video"].includes(hgKind) ? (
                  <HGIMVisibleMedia
                    key={hgMessage.messageId}
                    api={this.props.api}
                    message={hgMessage}
                    cache={this.props.cache}
                    scrollRef={this.props.scrollRef}
                    onDelete={this.props.onDelete}
                  />
                ) : (
                  <HGIMMediaPreview
                    key={hgMessage.messageId}
                    api={this.props.api}
                    message={hgMessage}
                    cache={this.props.cache}
                    onDelete={this.props.onDelete}
                  />
                )}
                {hgMessage.content.durationMs > 0 && (
                  <span className={styles.duration}>
                    {" "}
                    {Math.ceil(hgMessage.content.durationMs / 1000)}&quot;
                  </span>
                )}
              </div>
            )}
            </div>
          </div>
        </div>
      </li>
    );
  }
}

/** 有界消息窗口：下拉到顶取旧页，上拉到底取新页；只挂载可见行而不一次挂载 200 个媒体节点。 */
/**
 * @typedef {object} HGIMMessageListServiceProps
 * @property {Object} api 必传，无默认值；当前账号 IM API，用于资料与媒体读取。
 * @property {number} latestSeq 必传，无默认值；服务端最新序号，用于判断是否需要加载后续消息。
 * @property {(direction: string) => Promise<number>} onHistory 必传，无默认值；按 older/newer 拉取历史并返回记录数。
 * @property {(error: Error) => void} onHistoryError 必传，无默认值；历史读取失败交给页面展示。
 * @property {Function} onDelete 必传，无默认值；附件撤销成功后的消息同步入口。
 */
/** @extends {React.Component<Partial<typeof HGIMMessageList.defaultProps> & HGIMMessageListServiceProps>} */
export default class HGIMMessageList extends React.Component {
  static defaultProps = {
    /** 当前会话消息，默认 [] 展示空列表；VM 管理顺序及至多 200 条的内存裁剪。 @type {Array<any>} */
    messages: [],
    /** 默认未加载历史；true 阻止重复分页读取。 */
    loading: false,
    /** 对方用户标识，默认 undefined 不请求对方公开资料。 @type {string|undefined} */
    peerId: undefined,
    /** 对方昵称，默认 undefined 由气泡回退到发送者 ID。 @type {string|undefined} */
    peerName: undefined,
    /** 当前会话的单条上传任务，默认 undefined 不显示上传气泡。 @type {Object|undefined} */
    upload: undefined,
  };

  hgList = React.createRef(); // 原生滚动容器，窗口变化时按序号锚定原视野。
  hgResize = null; // 容器尺寸观察器，挂载时创建、卸载时断开。
  hgCache = new HGIMMediaCache(); // 仅此会话持有，组件销毁即清理。
  hgHeights = new Map(); // seq -> 行高像素，最多当前 200 条窗口，未知使用估计高度。
  hgRequest = ""; // 当前翻页方向，空字符串表示空闲。
  hgExhausted = { older: false, newer: false }; // 服务端返回空页时停止边缘重复请求，窗口变化时重置。
  hgAnchor = null; // 翻页前首个可见消息的 seq 和距容器顶部的像素位置。
  hgFrame = 0; // 滚动合并至下一帧，卸载时取消。
  hgMounted = false; // 卸载后不处理请求完成。
  hgTouchStart = null; // 手指起点纵坐标；null 表示没有顶端下拉手势。
  hgTouchEndStart = null; // 底端上拉手势起点；null 表示未在底端触摸。
  hgPinToBottom = true; // 首次测量前保持最新消息在底部；用户上滑后关闭。
  hgHidden = true; // 手机列表页可能在首次读取历史时隐藏消息面板。
  hgVisibleScrollTop = 0; // 仅保留有布局时的滚动位置，隐藏面板读到的 0 不覆盖它。
  hgClock = null; // 每分钟刷新本地日期/时区；卸载后清理。
  hgTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone; // 设备时区变更时清空旧行高。
  state = {
    hgTop: 0, // 当前滚动位置（px）；初始在列表顶部。
    hgViewport: 500, // 可视高度估计值（px），挂载后由实际容器更新。
    hgNow: new Date(), // 本机展示时钟，每分钟刷新一次。
    hgSelfAvatarUrl: "", // 本人头像 URL；空字符串表示未设置、未读取或读取失败。
    hgPeerAvatarUrl: "", // 当前会话对方头像 URL；空字符串时展示首字。
  };

  componentDidMount() {
    this.hgMounted = true;
    const hgNode = this.hgList.current; // 初始只定位到最新窗口底部，不自动翻页。
    this.hgResize = globalThis.ResizeObserver
      ? new ResizeObserver(() => this.hgUpdateViewport())
      : null;
    this.hgResize?.observe(hgNode);
    if (!this.hgResize) window.addEventListener("resize", this.hgUpdateViewport);
    document.addEventListener("visibilitychange", this.hgRefreshTime);
    window.addEventListener("focus", this.hgRefreshTime);
    this.hgClock = window.setInterval(this.hgRefreshTime, 60 * 1000);
    this.hgUpdateViewport();
    this.hgScrollToBottom();
    this.hgLoadAvatars();
  }

  /** 只读取当前会话双方资料，避免按消息数发起 N+1 请求；异步结果按账号和组件生命周期丢弃。 */
  hgLoadAvatars = () => {
    const hgOwner = hgIMOwner(); // 挂载时的登录账号；账号切换后不显示旧响应。
    const hgPeerId = this.props.peerId; // 当前会话对方 ID，缺失时不请求公开资料。
    const hgCached = HGUserProfileStorage.getUserProfile(); // 同账号短期缓存；失效时再请求本人资料。
    if (hgCached?.user_id === hgOwner && typeof (hgCached.avatar_url || hgCached.avatarUrl) === "string")
      this.setState({ hgSelfAvatarUrl: hgCached.avatar_url || hgCached.avatarUrl });
    else void this.props.api.hgSelfProfile().then((hgSelf) => {
      if (this.hgMounted && hgIMOwner() === hgOwner && hgSelf?.user_id === hgOwner)
        this.setState({ hgSelfAvatarUrl: hgSelf.avatar_url || hgSelf.avatarUrl || "" });
    }).catch(() => { /* 本人资料暂不可用时继续显示首字，不影响聊天。 */ });
    if (hgPeerId) void this.props.api.hgPeerProfile(hgPeerId).then((hgPeer) => {
      if (this.hgMounted && hgIMOwner() === hgOwner && hgPeer?.userId === hgPeerId)
        this.setState({ hgPeerAvatarUrl: hgPeer.avatarUrl || "" });
    }).catch(() => { /* 好友资料不可用时继续显示首字。 */ });
  };

  componentWillUnmount() {
    this.hgMounted = false;
    this.hgResize?.disconnect();
    if (!this.hgResize) window.removeEventListener("resize", this.hgUpdateViewport);
    document.removeEventListener("visibilitychange", this.hgRefreshTime);
    window.removeEventListener("focus", this.hgRefreshTime);
    window.clearInterval(this.hgClock);
    cancelAnimationFrame(this.hgFrame);
    this.hgCache.hgClear();
  }

  /** 高度来自真实 DOM；消息变化或宽度重排后重新定位，但保留有限测量表。 */
  hgMeasure = (hgSeq, hgHeight) => {
    if (
      !this.hgMounted ||
      !Number.isFinite(hgHeight) ||
      hgHeight <= 0 ||
      this.hgHeights.get(hgSeq) === hgHeight
    )
      return;
    const hgIndex = this.props.messages.findIndex(
      (hgMessage) => hgMessage.seq === hgSeq
    ); // 已被窗口裁剪的旧行不测量。
    if (hgIndex < 0) return;
    const hgBefore = this.hgOffset(hgIndex); // 在视野上方的高度变化需补偿同等 scrollTop。
    const hgOldHeight = this.hgEstimate(this.props.messages[hgIndex]); // 首次使用估计高度，后续为 DOM 实测。
    this.hgHeights.set(hgSeq, hgHeight);
    const hgNode = this.hgList.current; // 用户仍看着同一条消息，测量不会突然推走阅读位置。
    if (this.hgPinToBottom) this.hgScrollToBottom();
    else if (hgNode && hgBefore + hgOldHeight <= hgNode.scrollTop)
      hgNode.scrollTop += hgHeight - hgOldHeight;
    this.hgScheduleScroll();
  };

  hgEstimate = (hgMessage) =>
    this.hgHeights.get(hgMessage.seq) ||
    (["image", "video"].includes(hgMessage.messageType)
      ? 285
      : hgMessage.messageType === "file"
      ? 130
      : 96); // 未测量行的保守占位高度。

  hgOffset(hgIndex) {
    let hgPixels = 0; // 当前至多 200 条；求和无需无界索引或第三方依赖。
    for (let hgAt = 0; hgAt < hgIndex; hgAt++)
      hgPixels += this.hgEstimate(this.props.messages[hgAt]);
    return hgPixels;
  }

  hgUpdateViewport = () => {
    const node = this.hgList.current;
    if (!this.hgMounted || !node) return;
    const height = node.clientHeight;
    if (!height) {
      this.hgHidden = true;
      return;
    }
    if (height !== this.state.hgViewport) this.setState({ hgViewport: height });
    if (this.hgHidden) {
      this.hgHidden = false;
      if (this.hgPinToBottom) this.hgScrollToBottom();
      else {
        node.scrollTop = this.hgVisibleScrollTop;
        this.hgScheduleScroll();
      }
    }
  };

  /** 午夜、设备时钟或时区变化只重算展示；时区变更会使分隔线行高失效。 */
  hgRefreshTime = () => {
    if (!this.hgMounted || document.visibilityState === "hidden") return;
    const hgTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (hgTimezone !== this.hgTimezone) {
      this.hgTimezone = hgTimezone;
      this.hgHeights.clear();
    }
    this.setState({ hgNow: new Date() });
  };

  hgScheduleScroll = () => {
    if (this.hgFrame) return;
    this.hgFrame = requestAnimationFrame(() => {
      this.hgFrame = 0;
      const node = this.hgList.current;
      if (this.hgMounted && node?.clientHeight) this.setState({ hgTop: node.scrollTop });
    });
  };

  hgScrollToBottom() {
    const hgNode = this.hgList.current; // DOM 更新后再跟随新消息，不打断用户的历史阅读。
    if (hgNode) {
      hgNode.scrollTop = hgNode.scrollHeight;
      this.hgScheduleScroll();
    }
  }

  hgOnScroll = () => {
    const hgNode = this.hgList.current; // 边界判定使用真实滚动位置，不依赖尚未提交的 state。
    if (!hgNode?.clientHeight) return;
    this.hgScheduleScroll();
    this.hgVisibleScrollTop = hgNode.scrollTop;
    this.hgPinToBottom = hgNode.scrollHeight - hgNode.scrollTop - hgNode.clientHeight < 80;
    if (
      this.hgRequest ||
      this.props.loading ||
      !this.props.messages.length
    )
      return;
    if (hgNode.scrollTop < 80 && this.props.messages[0].seq > 1)
      void this.hgLoad("older");
    else if (
      hgNode.scrollTop + hgNode.clientHeight >= hgNode.scrollHeight - 80 &&
      this.props.messages.at(-1).seq < this.props.latestSeq
    )
      void this.hgLoad("newer");
  };

  /** 移动端顶端下拉触发旧页；普通滚动到顶/底也可触发，服务端单飞。 */
  hgTouchDown = (hgEvent) => {
    const hgNode = this.hgList.current; // 手势起点必须处于顶端或底端，防止正常阅读误翻页。
    this.hgTouchStart =
      hgNode.scrollTop <= 0 ? hgEvent.touches[0]?.clientY : null;
    this.hgTouchEndStart =
      hgNode.scrollTop + hgNode.clientHeight >= hgNode.scrollHeight - 2
        ? hgEvent.touches[0]?.clientY
        : null;
  };
  hgTouchUp = (hgEvent) => {
    if (
      this.hgTouchStart !== null &&
      hgEvent.changedTouches[0]?.clientY - this.hgTouchStart > 60
    )
      void this.hgLoad("older");
    else if (
      this.hgTouchEndStart !== null &&
      hgEvent.changedTouches[0]?.clientY - this.hgTouchEndStart < -60 &&
      this.hgList.current.scrollTop + this.hgList.current.clientHeight >=
        this.hgList.current.scrollHeight - 80
    )
      void this.hgLoad("newer");
    this.hgTouchStart = null;
    this.hgTouchEndStart = null;
  };

  hgLoad = async (hgDirection) => {
    if (
      this.hgRequest ||
      this.props.loading ||
      this.hgExhausted[hgDirection] ||
      !this.props.messages.length
    )
      return;
    if (hgDirection === "older" && this.props.messages[0].seq <= 1) return;
    if (
      hgDirection === "newer" &&
      this.props.messages.at(-1).seq >= this.props.latestSeq
    )
      return;
    const hgNode = this.hgList.current; // 记录首个可见行的绝对序号，增删另一端仍定位原消息。
    let hgIndex = 0;
    while (
      hgIndex < this.props.messages.length - 1 &&
      this.hgOffset(hgIndex + 1) <= hgNode.scrollTop
    )
      hgIndex++;
    this.hgAnchor = {
      seq: this.props.messages[hgIndex].seq,
      offset: this.hgOffset(hgIndex) - hgNode.scrollTop,
      direction: hgDirection,
    };
    this.hgRequest = hgDirection;
    this.forceUpdate();
    try {
      const hgCount = await this.props.onHistory(hgDirection); // Go VM 负责 seq 连续性及最多 200 条内存裁剪。
      if (this.hgMounted && !hgCount) this.hgExhausted[hgDirection] = true;
    } catch (hgError) {
      if (this.hgMounted) this.props.onHistoryError(hgError);
    } finally {
      this.hgRequest = "";
      this.hgAnchor = null;
      if (this.hgMounted) this.forceUpdate();
    }
  };

  getSnapshotBeforeUpdate(hgPrevious) {
    const hgNode = this.hgList.current; // React 提交前保存实际像素快照，避免测量与异步翻页使视野跳动。
    if (!hgNode || hgPrevious.messages === this.props.messages) return null;
    return {
      follow: hgNode.scrollHeight - hgNode.scrollTop - hgNode.clientHeight < 80,
      previousLast: hgPrevious.messages.at(-1)?.seq,
      previousFirst: hgPrevious.messages[0]?.seq,
    };
  }

  componentDidUpdate(hgPrevious, hgState, hgSnapshot) {
    if (hgPrevious.messages !== this.props.messages) {
      const hgPreviousNeighbors = new Map(hgPrevious.messages.map((hgMessage, hgIndex) =>
        [hgMessage.seq, hgPrevious.messages[hgIndex - 1]?.seq])); // 分页/删除改变前驱时重新测量分隔线。
      this.props.messages.forEach((hgMessage, hgIndex) => {
        if (hgPreviousNeighbors.has(hgMessage.seq) &&
          hgPreviousNeighbors.get(hgMessage.seq) !== this.props.messages[hgIndex - 1]?.seq)
          this.hgHeights.delete(hgMessage.seq);
      });
      const hgValid = new Set(
        this.props.messages.map((hgMessage) => hgMessage.seq)
      ); // 限制测量表随历史窗口移动增长。
      for (const hgSeq of this.hgHeights.keys())
        if (!hgValid.has(hgSeq)) this.hgHeights.delete(hgSeq);
      const hgAnchor = this.hgAnchor; // 翻页时保留用户看到的第一条及其像素偏移。
      const hgIndex =
        hgAnchor &&
        this.props.messages.findIndex(
          (hgMessage) => hgMessage.seq === hgAnchor.seq
        );
      if (hgAnchor && hgIndex >= 0)
        this.hgList.current.scrollTop = Math.max(
          0,
          this.hgOffset(hgIndex) - hgAnchor.offset
        );
      else if (
        hgSnapshot?.follow &&
        this.props.messages.at(-1)?.seq >= hgSnapshot.previousLast
      )
        this.hgScrollToBottom();
      this.hgScheduleScroll();
    }
    if (hgPrevious.latestSeq !== this.props.latestSeq)
      this.hgExhausted.newer = false;
  }

  /** 本机审核进度不作为已送达消息；微信式待发送气泡，展示真实发送百分比或阶段。 */
  renderUpload() {
    const hgUpload = this.props.upload; // 当前会话最多一条，切换会话时父组件过滤。
    if (!hgUpload) return null;
    const hgStages = {
      hashing: "校验文件中",
      uploading: "上传中",
      verifying: "审核中",
      sending: "发送中",
      sent: "已提交，等待同步",
      uncertain: "发送结果未确认，请用原命令重试",
      failed: "附件处理失败，请检查输入区",
      rejected: "审核未通过",
      deleted: "附件已撤销",
    }; // 不将阶段冒充字节进度。
    const hgSettled = ["failed", "uncertain", "rejected", "deleted"].includes(
      hgUpload.state
    );
    const hgPending = !hgSettled && hgUpload.state !== "sent";
    const hgPercent =
      hgUpload.state === "uploading" && Number.isFinite(hgUpload.progress)
        ? hgUpload.progress
        : null; // 只在 uploading 阶段展示 XHR 字节进度。
    const hgIsCard = ["file", "audio"].includes(hgUpload.messageType);
    return (
      <li key={hgUpload.clientMsgId} className={styles.message}>
        <div className={`${styles.messageRow} ${styles.mine}`}>
          <HGIMAvatar name="我" url={this.state.hgSelfAvatarUrl} />
          <div className={styles.messageBody}>
            <div
              className={`${styles.bubble} ${
                hgIsCard ? styles.bubbleFile : styles.bubbleMedia
              }`}
            >
            <div className={styles.mediaWrap}>
              {hgUpload.url && hgUpload.messageType === "image" && (
                <img
                  className={styles.localMedia}
                  src={hgUpload.url}
                  alt="本机待发送图片"
                />
              )}
              {hgUpload.url && hgUpload.messageType === "video" && (
                <video
                  className={styles.localMedia}
                  src={hgUpload.url}
                  preload="metadata"
                  muted
                  playsInline
                />
              )}
              {hgIsCard && (
                <HGIMFileCard
                  name={hgUpload.fileName}
                  size={hgUpload.fileSize}
                  mime={hgUpload.messageType === "audio" ? "audio/mpeg" : ""}
                />
              )}
              {hgPending && (
                <div className={styles.mediaMask} role="status">
                  <HGRingSpinner
                    style={{ width: 20, height: 20, borderWidth: 2 }}
                  />
                  <span>
                    {hgStages[hgUpload.state] || "准备中"}
                    {hgPercent !== null ? ` ${hgPercent}%` : ""}
                  </span>
                </div>
              )}
            </div>
            {(hgSettled || hgUpload.state === "sent") && (
              <div className={styles.progressRow} role="status">
                <span className={hgSettled ? styles.statusFail : undefined}>
                  {hgStages[hgUpload.state] || "准备中"}
                </span>
              </div>
            )}
            </div>
          </div>
        </div>
      </li>
    );
  }

  /** 翻页提示：环形加载动画替代纯文本。 */
  renderHint(hgText) {
    return (
      <li className={styles.hint} role="status">
        <HGRingSpinner style={{ width: 14, height: 14, borderWidth: 2 }} />
        {hgText}
      </li>
    );
  }

  render() {
    const hgMessages = this.props.messages; // VM 至多 200 条；这里只挂载视口与前后 400px 缓冲区。
    const hgMinimum = Math.max(0, this.state.hgTop - 400); // 滚动时提前创建相邻行，降低闪烁。
    const hgMaximum = this.state.hgTop + this.state.hgViewport + 400; // 视口之后的末端。
    let hgStart = 0;
    while (
      hgStart < hgMessages.length &&
      this.hgOffset(hgStart + 1) < hgMinimum
    )
      hgStart++;
    let hgEnd = hgStart;
    while (hgEnd < hgMessages.length && this.hgOffset(hgEnd) <= hgMaximum)
      hgEnd++;
    const hgTopHeight = this.hgOffset(hgStart); // 上方虚拟空白高度。
    const hgBottomHeight =
      this.hgOffset(hgMessages.length) - this.hgOffset(hgEnd); // 下方虚拟空白高度。
    return (
      <ul
        className={styles.list}
        ref={this.hgList}
        aria-label="聊天消息"
        onScroll={this.hgOnScroll}
        onTouchStart={this.hgTouchDown}
        onTouchEnd={this.hgTouchUp}
      >
        {(this.hgRequest === "older" || this.props.loading) &&
          this.renderHint("正在加载消息…")}
        {hgMessages.length > 0 && (
          <li
            className={styles.spacer}
            style={{ height: hgTopHeight }}
            aria-hidden="true"
          />
        )}
        {hgMessages.slice(hgStart, hgEnd).map((hgMessage, hgOffset) => {
          const hgSentAt = hgMessage.sentAt || hgMessage.createdAt; // 兼容旧版 Go 协议。
          return <HGIMMessageCell
            key={hgMessage.messageId}
            message={hgMessage}
            sentAt={hgSentAt}
            now={this.state.hgNow}
            showTime={hgMessageDividerAt(hgMessages, hgStart + hgOffset)}
            peerName={this.props.peerName}
            selfAvatarUrl={this.state.hgSelfAvatarUrl}
            peerAvatarUrl={this.state.hgPeerAvatarUrl}
            api={this.props.api}
            cache={this.hgCache}
            scrollRef={this.hgList}
            onDelete={this.props.onDelete}
            onHeight={this.hgMeasure}
          />;
        })}
        {hgMessages.length > 0 && (
          <li
            className={styles.spacer}
            style={{ height: hgBottomHeight }}
            aria-hidden="true"
          />
        )}
        {!hgMessages.length && !this.props.upload && (
          <li className={styles.empty}>当前窗口暂无消息</li>
        )}
        {this.renderUpload()}
        {this.hgRequest === "newer" && this.renderHint("正在加载更新消息…")}
      </ul>
    );
  }
}

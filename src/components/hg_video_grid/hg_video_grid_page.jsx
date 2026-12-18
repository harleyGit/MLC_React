import React from "react";
import styles from "./hg_video_grid.module.css";

/**
 * 格式化播放量数字。
 * @param {number} num - 播放量数字。
 * @returns {string} 格式化后的字符串。
 */
function formatPlayCount(num) {
  if (num >= 10000) {
    return (num / 10000).toFixed(1) + "万";
  }
  return String(num);
}

/**
 * 格式化时长（秒 -> mm:ss）。
 * @param {number} seconds - 秒数。
 * @returns {string} 格式化后的时长字符串。
 */
function formatDuration(seconds) {
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return `${min.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
}

/**
 * 格式化发布时间。
 * @param {string} dateStr - 日期字符串。
 * @returns {string} 格式化后的发布时间。
 */
function formatPubDate(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const diff = now - date;
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));

  if (days === 0) {
    const hours = Math.floor(diff / (1000 * 60 * 60));
    if (hours === 0) {
      const minutes = Math.floor(diff / (1000 * 60));
      return minutes <= 0 ? "刚刚" : `${minutes}分钟前`;
    }
    return `${hours}小时前`;
  }
  if (days === 1) return "昨天";
  if (days < 30) return `${days}天前`;
  if (days < 365) return `${Math.floor(days / 30)}个月前`;
  return `${Math.floor(days / 365)}年前`;
}

/**
 * 视频卡片组件（PureComponent）。
 * 职责：渲染单个视频卡片，包含封面、标题、播放量、作者等信息。
 */
/** @extends {React.PureComponent<Partial<typeof VideoCard.defaultProps>>} */
class VideoCard extends React.PureComponent {
  static defaultProps = {
    /** 视频记录，默认 undefined 不渲染卡片；字段含 cover/title/duration/play/author/pubDate。 @type {Object|undefined} */
    video: undefined,
    /** 布局模式，默认 grid；horizontal 横向展示封面与简介。 */
    layout: "grid",
    /** 点击卡片返回视频记录，默认 undefined 不通知。 @type {Function|undefined} */
    onClick: undefined,
    /** 点击作者返回视频记录，默认 undefined 不通知，并阻止卡片点击冒泡。 @type {Function|undefined} */
    onAuthorClick: undefined,
  };

  state = { coverFailed: false };

  /** 卡片复用到新封面时清理上一张图片的失败状态。 */
  componentDidUpdate(prevProps) {
    if (prevProps.video?.cover !== this.props.video?.cover && this.state.coverFailed) {
      this.setState({ coverFailed: false });
    }
  }

  /**
   * 处理整个卡片点击。
   */
  handleClick = () => {
    const { video, onClick } = this.props;
    if (onClick) onClick(video);
  };

  /**
   * 处理作者名称点击，跳转到用户空间页面。
   * @param {Event} e - 点击事件对象
   */
  handleAuthorClick = (e) => {
    e.stopPropagation(); // 阻止事件冒泡，避免触发卡片点击
    const { video, onAuthorClick } = this.props;
    if (onAuthorClick && video) {
      onAuthorClick(video);
    }
  };

  /** 图片请求失败后展示本地占位，避免浏览器破图图标长期显示。 */
  handleCoverError = () => this.setState({ coverFailed: true });

  render() {
    const { video, layout } = this.props;
    if (!video) return null;

    const isHorizontal = layout === "horizontal";

    return (
      <div
        className={`${styles.videoCard} ${isHorizontal ? styles.videoCardHorizontal : ""}`}
        onClick={this.handleClick}
      >
        {/* 封面区域 */}
        <div className={styles.coverWrapper}>
          {video.cover && !this.state.coverFailed ? (
            <img
              className={styles.coverImage}
              src={video.cover}
              alt={video.title}
              loading={this.props.hgPriority ? "eager" : "lazy"}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={this.handleCoverError}
            />
          ) : (
            <span className={styles.coverFallback}>NO COVER</span>
          )}
          {/* 时长标签 */}
          <span className={styles.durationTag}>{formatDuration(video.duration)}</span>
          {/* 播放量覆盖层 */}
          <div className={styles.coverOverlay}>
            <span className={styles.playIcon}>▶</span>
            <span className={styles.playCount}>{formatPlayCount(video.play)}</span>
            <span className={styles.danmakuIcon}>💬</span>
            <span className={styles.danmakuCount}>{video.danmaku}</span>
          </div>
        </div>

        {/* 信息区域 */}
        <div className={styles.infoWrapper}>
          {/* 标题 */}
          <h3 className={styles.videoTitle} title={video.title}>
            {video.title}
          </h3>
          {/* 底部信息 */}
          <div className={styles.metaInfo}>
            {/* 作者名称，点击可进入用户空间 */}
            <span
              className={styles.author}
              onClick={this.handleAuthorClick}
              style={{ cursor: "pointer" }}
              title={`查看 ${video.author} 的空间`}
            >
              {video.author}
            </span>
            <span className={styles.pubDate}>{formatPubDate(video.pubDate)}</span>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * 视频网格组件，模仿 B 站视频列表布局。
 *
 * 功能：
 *   - 支持网格布局（默认）和水平布局
 *   - 支持分区标签切换
 *   - 支持加载更多
 *   - 支持虚拟滚动（可选）
 *
 * 输入：videos, layout, tags, activeTag, onTagChange, onVideoClick, onLoadMore, loading。
 */
/** @extends {React.Component<Partial<typeof HGVideoGridPage.defaultProps>>} */
class HGVideoGridPage extends React.Component {
  static defaultProps = {
    /** 视频记录，默认 [] 显示暂无视频；每项需有稳定 id。 @type {Array<any>} */
    videos: [],
    /** 默认 grid 网格布局；horizontal 使用横向卡片。 */
    layout: "grid",
    /** 网格列数，默认 4，仅 grid 模式生效。 */
    columns: 4,
    /** 顶部分区标签，默认 [] 隐藏标签栏。 @type {Array<string>} */
    tags: [],
    /** 激活标签，默认 undefined 初始化为首个标签或“推荐”。 @type {string|undefined} */
    activeTag: undefined,
    /** 标签变化返回标签文字，默认 undefined 不通知。 @type {((tag: string) => void)|undefined} */
    onTagChange: undefined,
    /** 点击视频返回记录，默认 undefined 不跳转。 @type {Function|undefined} */
    onVideoClick: undefined,
    /** 点击加载更多通知，默认 undefined 不发起请求。 @type {Function|undefined} */
    onLoadMore: undefined,
    /** 默认未加载；true 显示遮罩并禁用加载更多。 */
    loading: false,
    /** 默认没有后续数据；true 显示加载更多按钮。 */
    hasMore: false,
    /** 根节点附加样式类，默认空字符串。 */
    className: "",
  };

  constructor(props) {
    super(props);
    this.state = {
      activeTag: props.activeTag || (props.tags && props.tags[0]) || "推荐",
    };
  }

  /** 同步父组件异步加载后的受控 activeTag，避免标签高亮与标题不一致。 */
  componentDidUpdate(prevProps) {
    if (this.props.activeTag !== prevProps.activeTag && this.props.activeTag !== this.state.activeTag) {
      this.setState({ activeTag: this.props.activeTag });
    }
  }

  /**
   * 处理标签切换。
   */
  handleTagChange = (tag) => {
    this.setState({ activeTag: tag });
    const { onTagChange } = this.props;
    if (onTagChange) onTagChange(tag);
  };

  /**
   * 处理视频点击。
   */
  handleVideoClick = (video) => {
    const { onVideoClick } = this.props;
    if (onVideoClick) onVideoClick(video);
  };

  /**
   * 处理作者点击，跳转到用户空间页面。
   * @param {Object} video - 视频对象，包含作者信息
   */
  handleAuthorClick = (video) => {
    // 如果视频有 uid，使用 uid 跳转；否则使用作者名称作为标识
    const uid = video.uid || video.authorId || video.author;
    // 使用 window.location.href 进行页面跳转
    // 这种方式适用于类组件，避免使用 hooks
    window.location.href = `/space/${encodeURIComponent(uid)}`;
  };

  /**
   * 渲染标签栏。
   */
  renderTags = () => {
    const { tags } = this.props;
    const { activeTag } = this.state;
    if (!tags || tags.length === 0) return null;

    return (
      <div className={styles.tagBar}>
        {tags.map((tag) => (
          <button
            key={tag}
            className={`${styles.tagBtn} ${activeTag === tag ? styles.tagBtnActive : ""}`}
            onClick={() => this.handleTagChange(tag)}
          >
            {tag}
          </button>
        ))}
      </div>
    );
  };

  /**
   * 渲染视频网格。
   */
  renderGrid = () => {
    const { videos = [], layout = "grid", columns = 4 } = this.props;
    if (videos.length === 0) {
      return <div className={styles.emptyText}>暂无视频</div>;
    }

    const gridStyle = layout === "grid" ? { "--hg-video-columns": columns } : {};

    return (
      <div className={`${styles.videoGrid} ${layout === "horizontal" ? styles.videoGridHorizontal : ""}`} style={gridStyle}>
        {videos.map((video, index) => (
          <VideoCard
            key={video.id}
            video={video}
            hgPriority={index < 2}
            layout={layout}
            onClick={this.handleVideoClick}
            onAuthorClick={this.handleAuthorClick}
          />
        ))}
      </div>
    );
  };

  /**
   * 渲染加载更多按钮。
   */
  renderLoadMore = () => {
    const { loading, hasMore } = this.props;
    if (!hasMore) return null;

    return (
      <div className={styles.loadMoreWrapper}>
        <button
          className={styles.loadMoreBtn}
          onClick={this.props.onLoadMore}
          disabled={loading}
        >
          {loading ? "加载中..." : "加载更多"}
        </button>
      </div>
    );
  };

  /**
   * 渲染 loading 遮罩。
   */
  renderLoading = () => {
    const { loading } = this.props;
    if (!loading) return null;

    return (
      <div className={styles.loadingOverlay}>
        <div className={styles.spinner} />
      </div>
    );
  };

  render() {
    const { className = "" } = this.props;

    return (
      <div className={`${styles.gridContainer} ${className}`}>
        {this.renderLoading()}
        {this.renderTags()}
        {this.renderGrid()}
        {this.renderLoadMore()}
      </div>
    );
  }
}

export default HGVideoGridPage;

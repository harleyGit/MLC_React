/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-05-25 10:00:00
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-05-25 10:00:00
 * @FilePath: /MLC_React/src/modules/pages/personal_center/hg_content_center_page.jsx
 * @Description: 内容中心页面，左侧菜单 + 右侧内容区布局
 */
import React from "react";
import HGMenuPage from "../../../components/hg_menu/hg_menu_page";
import HGModalPage from "../../../components/hg_modal/hg_modal_page";
import HGMenuBreadcrumb from "../../../components/hg_breadcrumb/hg_menu_breadcrumb";
import { hgBuildSubMenuUrl, hgReadSubMenuKey } from "../../../components/hg_navigation/hg_sub_nav";
import { ROUTE_PATH } from "../../../components/hg_navigation/hg_route_path";
import { PAGE } from "../../../components/hg_navigation/hg_page_registry";
import { useMediaQuery } from "../../hg_responsive/hg_responsive_hooks";
import HGVideoUploadPage from "../hg_video_upload/hg_video_upload_page";
import HGCourseManagementPage from "./course_management/hg_course_management_page";
import HGCourseDirectoryPage from "./course_directory/hg_course_directory_page";
import HGCourseLessonPage from "./course_lesson/hg_course_lesson_page";
import HGOrderManagementPage from "./order_management/hg_order_management_page";
import HGContentCenterVM, { MENU_KEY } from "./hg_content_center_vm";
import styles from "./hg_content_center.module.css";
import iconUpload from "../../../assets/icons/icon_upload.svg";
import iconCourse from "../../../assets/icons/icon_course.svg";
import iconDirectory from "../../../assets/icons/icon_directory.svg";
import iconLesson from "../../../assets/icons/icon_lesson.svg";
import iconOrder from "../../../assets/icons/icon_order.svg";

/**
 * 菜单项配置（支持子菜单）。
 */
const MENU_ITEMS = [
  { key: MENU_KEY.UPLOAD, label: "投稿功能", icon: <img src={iconUpload} alt="投稿" width="18" height="18" /> },
  {
    key: MENU_KEY.COURSE,
    label: "课程管理",
    icon: <img src={iconCourse} alt="课程" width="18" height="18" />,
    children: [
      { key: MENU_KEY.COURSE_LIST, label: "课程列表", icon: <img src={iconCourse} alt="列表" width="18" height="18" /> },
      { key: MENU_KEY.COURSE_SUBMIT, label: "课程提交", icon: <img src={iconCourse} alt="提交" width="18" height="18" /> },
      { key: MENU_KEY.COURSE_DIRECTORY, label: "课程目录", icon: <img src={iconDirectory} alt="目录" width="18" height="18" /> },
      { key: MENU_KEY.COURSE_LESSON, label: "课时管理", icon: <img src={iconLesson} alt="课时" width="18" height="18" /> },
    ],
  },
  {
    key: MENU_KEY.ORDER,
    label: "订单管理",
    icon: <img src={iconOrder} alt="订单" width="18" height="18" />,
    children: [
      { key: MENU_KEY.ORDER_LIST, label: "订单列表", icon: <img src={iconOrder} alt="列表" width="18" height="18" /> },
    ],
  },
];

/** 内容中心的菜单状态由页面保留；这里只选择侧栏或抽屉。 */
function HGContentNavigation({ menu, open, onOpen, onClose }) {
  const isDesktop = useMediaQuery("desktop"); // 只监听侧栏切换边界。
  if (isDesktop) return <nav className={styles.sider} aria-label="内容中心栏目">
    <div className={styles.siderTitle}>内容中心</div>
    {menu}
  </nav>;
  return (
    <div>
      <button type="button" className={styles.mobileMenuButton} aria-haspopup="dialog"
        aria-expanded={open} onClick={onOpen}>内容中心栏目</button>
      <HGModalPage visible={open} title="内容中心" desktopMode="drawer" onClose={onClose}>{menu}</HGModalPage>
    </div>
  );
}

/**
 * 内容中心页面组件。
 * 职责：展示左侧菜单（投稿功能、课程管理）和右侧内容区。
 * 约束：使用类组件实现，子菜单以 URL query 记录，浏览器前进/后退可恢复。
 */
class HGContentCenterPage extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      openKeys: [MENU_KEY.COURSE],
      uploads: [],
      courses: [],
      loading: false,
      hgNavigationOpen: false, // 手机和平板默认收起内容中心菜单。
    };
  }

  /**
   * 生命周期挂载：加载初始数据。
   */
  componentDidMount() {
    this.loadData();
  }

  /**
   * 加载页面数据。
   */
  loadData = async () => {
    this.setState({ loading: true });
    try {
      const [uploadRes, courseRes] = await Promise.all([
        HGContentCenterVM.fetchUploadList(),
        HGContentCenterVM.fetchCourseList(),
      ]);
      this.setState({
        uploads: uploadRes.data || [],
        courses: courseRes.data || [],
      });
    } catch {
      // 错误处理
    } finally {
      this.setState({ loading: false });
    }
  };

  /**
   * 处理菜单点击切换。
   * @param {{key: string}} e 菜单点击事件对象。
   */
  handleMenuClick = (e) => {
    this.hgCloseNavigation();
    if (e.key === this.getActiveMenu()) return;
    this.props.navigate(hgBuildSubMenuUrl(ROUTE_PATH.PERSONAL_CENTER, e.key));
  };

  /** URL 是内容菜单的唯一来源，默认进入投稿页。 */
  getActiveMenu = () => hgReadSubMenuKey(this.props.location?.search, MENU_KEY.UPLOAD);

  /** 面包屑进入祖先列表时复用已知历史。 */
  navigateBreadcrumb = (href) => this.props.pageNavigator.returnTo(href);

  /**
   * 处理子菜单展开/折叠。
   * @param {Array} keys 当前展开的菜单 key 数组。
   */
  handleOpenChange = (keys) => {
    this.setState({ openKeys: keys });
  };

  hgCloseNavigation = () => {
    if (this.state.hgNavigationOpen) this.setState({ hgNavigationOpen: false });
  };

  /** 保留同一组选中和展开状态，根据可用宽度改变容器。 */
  renderSider = () => {
    const activeMenu = this.getActiveMenu(); // 当前历史项中的菜单。
    const { openKeys } = this.state; // 用户展开的分组，与导航选中态分开管理。
    const menu = <HGMenuPage mode="inline" theme="light" selectedKeys={[activeMenu]} openKeys={openKeys}
      onClick={this.handleMenuClick} onOpenChange={this.handleOpenChange} items={MENU_ITEMS} />;
    return <HGContentNavigation menu={menu} open={this.state.hgNavigationOpen}
      onOpen={() => this.setState({ hgNavigationOpen: true })} onClose={this.hgCloseNavigation} />;
  };

  /**
   * 渲染面包屑导航。
   * @returns {React.ReactNode} 面包屑节点。
   */
  renderBreadcrumb = () => {
    return (
      <div className={styles.breadcrumbWrap}>
        <HGMenuBreadcrumb menuItems={MENU_ITEMS} selectedKey={this.getActiveMenu()}
          basePath={ROUTE_PATH.PERSONAL_CENTER} rootLabel="内容中心" onNavigate={this.navigateBreadcrumb} />
      </div>
    );
  };

  /**
   * 渲染投稿功能内容区。
   * @returns {React.ReactNode} 投稿内容节点。
   */
  renderUploadContent = () => {
    const { uploads } = this.state;
    return (
      <div className={styles.uploadSection}>
        <HGVideoUploadPage onVideoSelected={this.hgOpenVideoEditor} />
        <div className={styles.uploadList}>
          {uploads.map((item) => (
            <div key={item.id} className={styles.uploadItem}>
              <div className={styles.uploadItemIcon}>
                <img src={iconUpload} alt="文件" width="18" height="18" />
              </div>
              <div className={styles.uploadItemInfo}>
                <div className={styles.uploadItemName}>{item.name}</div>
                <div className={styles.uploadItemMeta}>{item.size} · {item.date}</div>
              </div>
              <span className={`${styles.uploadItemStatus} ${item.status === "success" ? styles.uploadItemStatusSuccess : styles.uploadItemStatusPending}`}>
                {item.status === "success" ? "已通过" : "审核中"}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  /** 文件仍经原生选择器与校验后交给现有投稿编辑路由，不在菜单视图内发起上传。 */
  hgOpenVideoEditor = (files) => this.props.pageNavigator.open({
    page: PAGE.VIDEO_UPLOAD_EDIT,
    state: { uploadVideos: files },
  });

  /**
   * 渲染课程管理内容区。
   * @returns {React.ReactNode} 课程内容节点。
   */
  renderCourseContent = () => {
    const { courses } = this.state;
    return (
      <div className={styles.courseSection}>
        <div className={styles.courseHeader}>
          <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>我的课程</h3>
        </div>
        <div className={styles.courseGrid}>
          {courses.map((course) => (
            <div key={course.id} className={styles.courseCard}>
              <div className={styles.courseCover}>
                {course.cover ? (
                  <img src={course.cover} alt={course.title} />
                ) : (
                  <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#f0f0f0", color: "#999" }}>
                    暂无封面
                  </div>
                )}
              </div>
              <div className={styles.courseTitle}>{course.title}</div>
              <div className={styles.courseMeta}>
                <span>{course.lessons} 课时</span>
                <span>{course.students} 学员</span>
                <span className={`${styles.courseStatus} ${course.status === "published" ? styles.courseStatusPublished : styles.courseStatusDraft}`}>
                  {course.status === "published" ? "已发布" : "草稿"}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  /**
   * 渲染右侧内容区。
   * @returns {React.ReactNode} 内容节点。
   */
  renderContent = () => {
    const activeMenu = this.getActiveMenu(); // 渲染与面包屑读取相同 URL。
    return (
      <div className={styles.content}>
        {this.renderBreadcrumb()}
        <div className={styles.contentCard}>
          {activeMenu === MENU_KEY.UPLOAD && this.renderUploadContent()}
          {(activeMenu === MENU_KEY.COURSE || activeMenu === MENU_KEY.COURSE_LIST) && this.renderCourseContent()}
          {activeMenu === MENU_KEY.COURSE_SUBMIT && <HGCourseManagementPage />}
          {activeMenu === MENU_KEY.COURSE_DIRECTORY && <HGCourseDirectoryPage />}
          {activeMenu === MENU_KEY.COURSE_LESSON && <HGCourseLessonPage />}
          {activeMenu === MENU_KEY.ORDER_LIST && <HGOrderManagementPage />}
        </div>
      </div>
    );
  };

  render() {
    return (
      <div className={styles.container}>
        {this.renderSider()}
        {this.renderContent()}
      </div>
    );
  }
}

export default HGContentCenterPage;

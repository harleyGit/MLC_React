import React from "react";
import { handleError } from "../../../../api/HttpManagerV1";
import HGSidebarLayout from "../../../../components/hg_layout/hg_sidebar_layout";
import HGLoading from "../../../../components/hg_loading/hg_loading";
import { getHGPageConfig, PAGE } from "../../../../components/hg_navigation/hg_page_registry";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path";
import {
  hgBuildSubMenuUrl,
  hgReadSubMenuKey,
} from "../../../../components/hg_navigation/hg_sub_nav";
import HGImagePicker from "../../../../utils/hg_image_picker/hg_image_picker.jsx";
import { hgApplyImagePreviews } from "../../../../utils/hg_image_picker/hg_image_selection.js";
import HGUserProfileStorage from "../../../storage/hg_user_profile_storage";
import HGVideoUploadPage from "../../hg_video_upload/hg_video_upload_page";
import HGAccountSecurityPage from "./hg_account_security_page";
import styles from "./hg_edit_user_page.module.css";
import HGEditUserPageVM, { MENU_KEYS, MENU_LIST } from "./hg_edit_user_page_vm";

// 账号设置按菜单挂载独立业务模块，首次打开会员权益时才加载页面并查询。
const hgEmbeddedPages = new Map([
  [MENU_KEYS.MEMBERSHIPS, React.lazy(() => import("./hg_memberships/hg_memberships_page.jsx"))],
  [MENU_KEYS.ADDRESS, getHGPageConfig(PAGE.ADDRESS_BOOK).component],
  [MENU_KEYS.WALLET, getHGPageConfig(PAGE.WALLET).component],
]);

class HGEditUserPage extends React.Component {
  hgMounted = false; // 头像请求完成时只更新仍挂载的页面。
  hgAvatarUpload = null; // 当前头像保存的取消控制器；null 表示没有在途上传。

  /**
   * 构造函数：初始化页面本地状态与头像 Object URL 缓存引用。
   * 约束：仅维护页面壳、资料表单和头像预览，账号安全由子模块维护。
   */
  constructor(props) {
    super(props);
    this.state = {
      ...HGEditUserPageVM.createInitialState(),
      hgAvatarImages: [], // 最多一张经编辑的本地头像，尚未保存时保留 File 与预览。
      hgAvatarEditing: false, // 选择器处理本地文件期间禁止保存。
      hgAvatarSaving: false, // 头像上传独立于全屏资料加载状态，允许取消。
    };
  }

  /**
   * 生命周期挂载：进入页面时获取当前用户资料和头像。
   */
  async componentDidMount() {
    this.hgMounted = true;
    this.setState({ loading: true });
    try {
      const userInfo = await HGEditUserPageVM.getUserProfile();
      this.setState({
        userProfile: userInfo,
        profileForm: {
          nickName: userInfo.nickname ?? "",
          signature: userInfo.signature ?? "",
          gender: HGEditUserPageVM.genderValueToText(userInfo.gender),
          birthMonth: userInfo.birth_month ?? "",
        },
      });

      const avatarResult = await HGEditUserPageVM.getAvatar();
      if (avatarResult?.avatarUrl) {
        this.setState({
          avatarPreviewUrl: avatarResult.avatarUrl,
        });
      }
    } catch (error) {
      handleError(error);
      this.setState({
        operationTips: "获取用户信息失败，请刷新重试。",
      });
    } finally {
      this.setState({ loading: false });
    }
  }

  componentDidUpdate(hgPreviousProps) {
    if (
      hgReadSubMenuKey(hgPreviousProps.location?.search, MENU_KEYS.INFO) ===
        MENU_KEYS.AVATAR &&
      this.getActiveMenuKey() !== MENU_KEYS.AVATAR
    ) {
      this.hgAvatarUpload?.abort();
      if (this.state.hgAvatarEditing) this.setState({ hgAvatarEditing: false });
    }
  }

  /**
   * 生命周期卸载：释放头像预览 Object URL，避免浏览器内存泄漏。
   */
  componentWillUnmount() {
    this.hgMounted = false;
    this.hgAvatarUpload?.abort();
    hgApplyImagePreviews(this.state.hgAvatarImages, []);
  }

  /**
   * 切换左侧菜单。
   * @param {string} menuKey MENU_KEYS 中的目标菜单标识。
   * 只更新账号设置的子菜单参数，保留侧栏和资料草稿，并支持浏览器前进、后退。
   */
  handleMenuClick = (menuKey) => {
    if (menuKey === this.getActiveMenuKey()) return;
    this.setState({ operationTips: "" });
    this.props.navigate(hgBuildSubMenuUrl(ROUTE_PATH.EDIT_USER_INFO, menuKey));
  };

  /** 账号设置子菜单从当前历史项恢复，不依赖离页前的组件内存。 */
  getActiveMenuKey = () =>
    hgReadSubMenuKey(this.props.location?.search, MENU_KEYS.INFO);

  /** URL 仅记录安全项名称，不包含密码、手机号、验证码或表单草稿。 */
  navigateSecurity = (security) =>
    this.props.navigate(
      hgBuildSubMenuUrl(ROUTE_PATH.EDIT_USER_INFO, MENU_KEYS.SECURITY, {
        security,
      })
    );

  /** 返回与浏览器后退一致；直达安全详情时以明确的安全列表替换。 */
  backSecurity = () =>
    this.props.pageNavigator.back(
      hgBuildSubMenuUrl(ROUTE_PATH.EDIT_USER_INFO, MENU_KEYS.SECURITY)
    );

  /**
   * 同步账号安全子模块更新后的用户资料快照。
   * @param {Object} nextUserProfile 更新后的用户资料对象。
   * 约束：只更新父页面资料快照，避免重置当前菜单和头像状态。
   */
  handleUserProfileChange = (nextUserProfile) => {
    HGUserProfileStorage.saveUserProfile(nextUserProfile);
    this.setState({
      userProfile: nextUserProfile,
    });
  };

  /**
   * 更新个人资料表单字段。
   * @param {string} fieldName 需要更新的字段名。
   * @param {string} fieldValue 对应字段值。
   * 约束：只更新目标字段，必须保留其余字段现值。
   */
  handleProfileFieldChange = (fieldName, fieldValue) => {
    this.setState((prevState) => {
      return {
        profileForm: {
          ...prevState.profileForm,
          [fieldName]: fieldValue,
        },
      };
    });
  };

  /**
   * 保存个人资料。
   * 约束：调用后端 UpdateProfile 接口，成功后同步最新表单和用户资料快照。
   */
  handleSaveProfile = async () => {
    const { profileForm, userProfile } = this.state;
    const profileData = {
      nickname: profileForm.nickName,
      signature: profileForm.signature,
      gender: HGEditUserPageVM.genderTextToValue(profileForm.gender),
      birth_month: profileForm.birthMonth || undefined,
    };

    try {
      this.setState({ loading: true });
      const response = await HGEditUserPageVM.updateUserProfile(profileData);
      const newProfileForm = {
        nickName: response.nickname ?? profileForm.nickName,
        signature: response.signature ?? profileForm.signature,
        gender:
          HGEditUserPageVM.genderValueToText(response.gender) ??
          profileForm.gender,
        birthMonth: response.birth_month ?? profileForm.birthMonth,
      };
      this.setState({
        userProfile: {
          ...userProfile,
          ...response,
        },
        profileForm: newProfileForm,
        operationTips: "个人资料已保存成功。",
      });
    } catch (error) {
      handleError(error);
      this.setState({
        operationTips: "个人资料保存失败，请稍后重试。",
      });
    } finally {
      this.setState({ loading: false });
    }
  };

  /** 仅接受选择器确认的场景化成品；删除本地候选不会删除当前已保存头像。 */
  handleAvatarChange = (hgImages) => {
    if (this.hgAvatarUpload) return;
    const hgAvatarImages = hgApplyImagePreviews(
      this.state.hgAvatarImages,
      hgImages
    );
    this.setState({
      hgAvatarImages,
      operationTips: hgAvatarImages.length
        ? "头像已编辑，点击保存后生效。"
        : "",
    });
  };

  /**
   * 保存头像。
   * 约束：未选择头像时给出阻断提示；调用后端上传接口并同步预览 URL。
   */
  handleSaveAvatar = async () => {
    const hgFile = this.state.hgAvatarImages[0]?.file; // 上传成品，不发送源图或本地预览地址。
    if (this.hgAvatarUpload || this.state.hgAvatarEditing || this.state.loading)
      return;
    if (!hgFile) {
      this.setState({
        operationTips: "请先选择头像图片。",
      });
      return;
    }
    const hgUpload = new AbortController(); // 取消当前网络请求，不能撤销服务端可能已完成的头像替换。
    this.hgAvatarUpload = hgUpload;
    this.setState({ hgAvatarSaving: true, operationTips: "" });
    try {
      const result = await HGEditUserPageVM.uploadAvatar(
        hgFile,
        hgUpload.signal
      );
      if (!this.hgMounted) return;
      if (!result?.avatarUrl) throw new Error("未能确认头像保存结果");
      hgApplyImagePreviews(this.state.hgAvatarImages, []);
      this.setState({
        avatarPreviewUrl: result.avatarUrl,
        hgAvatarImages: [],
        operationTips: result.isNew
          ? "头像已上传成功。"
          : "头像已存在，直接使用。",
      });
    } catch (error) {
      if (!this.hgMounted) return;
      if (!hgUpload.signal.aborted) handleError(error);
      this.setState({
        operationTips: hgUpload.signal.aborted
          ? "已取消等待头像上传；如需确认结果，请刷新头像。"
          : "头像保存失败，请稍后重试。",
      });
    } finally {
      this.hgAvatarUpload = null;
      if (this.hgMounted) this.setState({ hgAvatarSaving: false });
    }
  };

  /**
   * 处理投稿视频选择后的页面跳转。
   * @param {Array<File>} videoFiles 用户选择的本地视频文件列表。
   * 约束：文件对象只通过路由 state 传给下一页展示元信息，不在此处上传后端。
   */
  handleUploadVideoSelected = (videoFiles) => {
    this.props.pageNavigator?.open({
      page: PAGE.VIDEO_UPLOAD_EDIT,
      params: {
        spm_id_from: "333.788.top_bar.upload",
      },
      state: {
        uploadVideos: videoFiles,
      },
    });
  };

  /**
   * 渲染侧栏中的账号设置菜单。
   * @returns {React.ReactNode} 侧栏插槽使用的菜单 JSX。
   */
  renderLeftMenu = () => {
    const activeMenuKey = this.getActiveMenuKey(); // 当前 URL 中的设置菜单。
    return (
      <>
        <h2 className={styles.menuTitle}>用户中心</h2>
        {MENU_LIST.map((menuItem) => {
          const isActive = activeMenuKey === menuItem.key;
          return (
            <button
              key={menuItem.key}
              type="button"
              className={`${styles.menuItem} ${
                isActive ? styles.menuItemActive : ""
              }`}
              onClick={() => this.handleMenuClick(menuItem.key)}
            >
              {menuItem.label}
            </button>
          );
        })}
      </>
    );
  };

  /**
   * 渲染“我的信息”内容区。
   * @returns {React.ReactNode} 信息编辑表单 JSX。
   */
  renderInfoContent = () => {
    const { profileForm, userProfile } = this.state;
    return (
      <section className={styles.contentBlock}>
        <h3 className={styles.contentTitle}>我的信息</h3>
        {/* 用户 ID 由服务端生成（如 hgid_XXXX），仅展示不可改；无值时不渲染。 */}
        {userProfile.user_id ? (
          <p className={styles.userIdRow}>用户 ID：{userProfile.user_id}</p>
        ) : null}
        <label className={styles.formItem}>
          <span className={styles.formLabel}>修改昵称</span>
          <input
            className={styles.inputControl}
            value={profileForm.nickName}
            maxLength={24}
            onChange={(event) =>
              this.handleProfileFieldChange("nickName", event.target.value)
            }
          />
        </label>
        <label className={styles.formItem}>
          <span className={styles.formLabel}>我的签名</span>
          <textarea
            className={`${styles.inputControl} ${styles.textareaControl}`}
            value={profileForm.signature}
            maxLength={120}
            onChange={(event) =>
              this.handleProfileFieldChange("signature", event.target.value)
            }
          />
        </label>
        <div className={styles.formItem}>
          <span className={styles.formLabel}>性别</span>
          <div className={styles.genderGroup}>
            {["保密", "男", "女"].map((genderValue) => {
              return (
                <label key={genderValue} className={styles.genderOption}>
                  <input
                    type="radio"
                    name="gender"
                    checked={profileForm.gender === genderValue}
                    onChange={() =>
                      this.handleProfileFieldChange("gender", genderValue)
                    }
                  />
                  <span>{genderValue}</span>
                </label>
              );
            })}
          </div>
        </div>
        <label className={styles.formItem}>
          <span className={styles.formLabel}>出生日期</span>
          <input
            type="date"
            className={styles.inputControl}
            value={profileForm.birthMonth}
            onChange={(event) =>
              this.handleProfileFieldChange("birthMonth", event.target.value)
            }
          />
        </label>
        <button
          type="button"
          className={styles.primaryButton}
          onClick={this.handleSaveProfile}
        >
          保存资料
        </button>
      </section>
    );
  };

  /**
   * 渲染“我的头像”内容区。
   * @returns {React.ReactNode} 头像上传与预览 JSX。
   */
  renderAvatarContent = () => {
    const {
      avatarPreviewUrl,
      hgAvatarImages,
      hgAvatarEditing,
      hgAvatarSaving,
      loading,
    } = this.state; // 当前头像与待保存候选独立显示。
    return (
      <section className={styles.contentBlock}>
        <h3 className={styles.contentTitle}>我的头像</h3>
        <div className={styles.avatarEditor}>
          <div className={styles.avatarPreviewBox}>
            {avatarPreviewUrl ? (
              <img
                src={avatarPreviewUrl}
                alt="当前头像"
                className={styles.avatarPreviewImg}
                onError={() => {
                  // 只取消失效的本地预览，不更新资料，也不覆盖更新后的头像。
                  this.setState((hgState) =>
                    hgState.avatarPreviewUrl === avatarPreviewUrl
                      ? { avatarPreviewUrl: "" }
                      : null
                  );
                }}
              />
            ) : (
              <span className={styles.avatarPlaceholder}>暂无可显示头像</span>
            )}
          </div>
          <div className={styles.avatarAction}>
            <HGImagePicker
              purpose="user_avatar"
              value={hgAvatarImages}
              disabled={loading || hgAvatarSaving}
              title="裁切头像"
              uploadText="选择头像"
              onBusyChange={(hgAvatarEditing) =>
                this.setState({ hgAvatarEditing })
              }
              onChange={this.handleAvatarChange}
            />
            <button
              type="button"
              className={styles.primaryButton}
              onClick={this.handleSaveAvatar}
              disabled={
                !hgAvatarImages.length ||
                loading ||
                hgAvatarEditing ||
                hgAvatarSaving
              }
            >
              {hgAvatarSaving ? "正在保存头像…" : "保存头像"}
            </button>
            {hgAvatarSaving && (
              <button
                type="button"
                onClick={() => this.hgAvatarUpload?.abort()}
              >
                取消上传
              </button>
            )}
          </div>
        </div>
      </section>
    );
  };

  /**
   * 渲染“账号安全”内容区入口。
   * @returns {React.ReactNode} 独立账号安全子模块。
   */
  renderSecurityContent = () => {
    const security =
      new URLSearchParams(this.props.location?.search).get("security") || ""; // 仅作为安全项标识，子页校验允许值。
    return (
      <HGAccountSecurityPage
        key={security}
        securityKey={security}
        onNavigate={this.navigateSecurity}
        onBack={this.backSecurity}
        userProfile={this.state.userProfile}
        onUserProfileChange={this.handleUserProfileChange}
      />
    );
  };

  /**
   * 渲染“投稿”内容区入口。
   * @returns {React.ReactNode} 视频投稿上传入口 JSX。
   */
  renderUploadContent = () => {
    return (
      <HGVideoUploadPage onVideoSelected={this.handleUploadVideoSelected} />
    );
  };

  /**
   * 根据当前菜单渲染右侧主内容。
   * @returns {React.ReactNode} 当前激活模块对应的 JSX。
   */
  renderRightContent = () => {
    const activeMenuKey = this.getActiveMenuKey(); // 与侧边菜单使用同一历史项。
    if (activeMenuKey === MENU_KEYS.AVATAR) {
      return this.renderAvatarContent();
    }
    if (activeMenuKey === MENU_KEYS.SECURITY) {
      return this.renderSecurityContent();
    }
    if (activeMenuKey === MENU_KEYS.UPLOAD) {
      return this.renderUploadContent();
    }
    const HGMenuPage = hgEmbeddedPages.get(activeMenuKey); // 未注册的菜单回退到我的信息。
    if (HGMenuPage) {
      return (
        <React.Suspense fallback={<HGLoading />}>
          <HGMenuPage
            hgEmbedded
            location={this.props.location}
            pageNavigator={this.props.pageNavigator}
          />
        </React.Suspense>
      );
    }
    return this.renderInfoContent();
  };

  /**
   * 组装全屏加载提示与共享侧栏布局。
   * @returns {React.ReactNode} 页面根节点 JSX。
   */
  render() {
    const activeMenuKey = this.getActiveMenuKey(); // URL 控制内容，组件状态只保存表单和加载情况。
    const { loading, operationTips } = this.state; // loading 控制全屏提示，operationTips 为空时隐藏结果提示。
    const hgEmbedded = hgEmbeddedPages.has(activeMenuKey); // 内嵌页面各自提供内容区间距。
    const shouldShowTips =
      operationTips && activeMenuKey !== MENU_KEYS.SECURITY && !hgEmbedded; // 独立业务模块显示自己的操作结果。
    return (
      <div className={styles.page}>
        <HGLoading fullscreen text="正在处理用户资料..." visible={loading} />
        <HGSidebarLayout
          sidebar={this.renderLeftMenu()}
          panelClassName={styles.panel}
          sidebarClassName={styles.menuWrap}
          contentClassName={hgEmbedded ? "" : styles.contentWrap}
        >
          {shouldShowTips ? (
            <div className={styles.operationTips}>{operationTips}</div>
          ) : null}
          {this.renderRightContent()}
        </HGSidebarLayout>
      </div>
    );
  }
}

export default HGEditUserPage;

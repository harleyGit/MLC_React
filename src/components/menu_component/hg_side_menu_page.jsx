/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-05-24
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-05-24
 * @FilePath: /MLC_React/src/components/menu_component/hg_side_menu_page.jsx
 * @Description: 侧边栏多级菜单组件，支持无限层级展开/折叠（antd v6 items 模式）
 */
import HGMenuPage from "../hg_menu/hg_menu_page";
import HGIconPage from "../hg_icon/hg_icon_page";
import HGModalPage from "../hg_modal/hg_modal_page";
import { withResponsive } from "../../modules/hg_responsive/hg_responsive_hooks";
import React, { Component } from "react";
import HGSideMenuVM from "./hg_side_menu_vm";
import styles from "./hg_side_menu.module.css";

/**
 * 侧边栏多级菜单组件
 * 职责：渲染可展开/折叠的多级菜单，点击叶子节点触发 onSelect 回调
 * 输入：menuItems（菜单数据）、selectedKey（当前选中叶子节点 key）、defaultOpenKeys（初始展开分组）、onSelect（选中回调）
 * 约束：菜单数据格式为 [{key, label, children?}]，支持无限层级嵌套
 * 实现：使用 antd v6 items 属性传递菜单数据，无需手动递归渲染
 */
/** @extends {Component<Partial<typeof HGSideMenuPage.defaultProps>>} */
class HGSideMenuPage extends Component {
  static defaultProps = {
    /** 侧栏菜单树，默认 [] 无菜单；节点包含 key、label、children 等既有配置。 @type {Array<any>} */
    menuItems: [],
    /** 受控当前菜单 key，默认 undefined 不高亮叶子项。 @type {string|undefined} */
    selectedKey: undefined,
    /** 初始展开的分组 key；省略时全部展开，空数组表示全部收起。 @type {string[]|undefined} */
    defaultOpenKeys: undefined,
    /** 选中菜单通知，默认 undefined 不执行页面切换。 @type {Function|undefined} */
    onSelect: undefined,
    /** 折叠时的菜单标题；缺省为“栏目导航”。 */
    title: "栏目导航",
  };

  constructor(props) {
    super(props);
    const { menuItems = [], defaultOpenKeys } = props;
    this.state = {
      openKeys: defaultOpenKeys ?? HGSideMenuVM.collectParentKeys(menuItems), // 初始值只在挂载时读取，之后由点击事件维护。
      hgExpanded: false, // 窄屏幕时栏目抽屉的显隐。
    };
    this.hgTrigger = React.createRef(); // 触屏关闭栏目弹层后返回同一个按钮。
  }

  /**
   * 菜单项点击处理：仅叶子节点触发 onSelect 回调
   * @param {{key: string}} info antd Menu 点击事件信息
   */
  handleMenuClick = (info) => {
    const { menuItems = [], onSelect } = this.props;
    if (HGSideMenuVM.isLeafNode(menuItems, info.key) && onSelect) {
      this.hgClose();
      onSelect(info.key);
    }
  };

  /**
   * 子菜单展开/关闭处理：更新 openKeys 状态
   * @param {Array} openKeys 当前展开的子菜单 key 列表
   */
  handleOpenChange = (openKeys) => {
    this.setState({ openKeys });
  };

  /**
   * 将菜单数据转换为 antd Menu items 格式
   * 职责：递归转换 [{key, label, children}] 为 antd items 结构
   * @param {Array} menuItems 菜单数据数组
   * @returns {Array} antd Menu items 数组
   */
  convertToAntdItems = (menuItems) => {
    return menuItems.map((item) => {
      if (item.children && item.children.length > 0) {
        return {
          key: item.key,
          label: item.label,
          children: this.convertToAntdItems(item.children),
        };
      }
      return {
        key: item.key,
        label: item.label,
      };
    });
  };

  /** 收起抽屉但保留菜单分组展开状态。 */
  hgClose = () => {
    if (this.state.hgExpanded) this.setState({ hgExpanded: false });
  };

  componentDidUpdate(prevProps) {
    if (!prevProps.responsive && this.props.responsive) this.hgClose();
  }

  renderMenu = () => {
    const { menuItems = [], selectedKey } = this.props;
    const { openKeys } = this.state;
    const antdItems = this.convertToAntdItems(menuItems);

    return (
      <HGMenuPage
        mode="inline"
        selectedKeys={selectedKey ? [selectedKey] : []}
        openKeys={openKeys}
        onClick={this.handleMenuClick}
        onOpenChange={this.handleOpenChange}
        className={styles.sideMenu}
        items={antdItems}
      />
    );
  };

  render() {
    const { title, responsive: hgDesktop } = this.props; // 仅订阅桌面边界的布尔值。
    if (hgDesktop) return <nav className={styles.sideMenuWrap} aria-label={title}>{this.renderMenu()}</nav>;
    const { hgExpanded } = this.state;
    return (
      <div className={styles.compact}>
        <button ref={this.hgTrigger} type="button" className={styles.openButton} aria-haspopup="dialog" aria-expanded={hgExpanded}
          onClick={() => this.setState({ hgExpanded: true })}>
          <HGIconPage type="list" /> {title}
        </button>
        <HGModalPage title={title} visible={hgExpanded} onClose={this.hgClose}
          desktopMode="drawer" size="small" returnFocus={this.hgTrigger.current}>
          {this.renderMenu()}
        </HGModalPage>
      </div>
    );
  }
}

const HGResponsiveSideMenu = withResponsive(HGSideMenuPage, (snapshot) => snapshot.isDesktop);
export default HGResponsiveSideMenu;

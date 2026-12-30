/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-11-01 14:38:51
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-12-29 21:18:48
 * @FilePath: /MLC_React/src/modules/pages/practice_test/hg_test_module_vm.jsx
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
/*
 * @Description: 测试模块 ViewModel，集中维护左侧菜单配置与默认选中项。
 */

/**
 * 测试模块左侧菜单配置。
 * 约束：叶子节点 key 必须与页面 PAGE_MAP 中的 key 保持一致。
 */
export const TEST_MODULE_MENU_ITEMS = [
  {
    key: "api_test",
    label: "API 测试",
    children: [
      { key: "commerce_api_test", label: "人民币商品 · debug 交易" },
    ],
  },
  {
    key: "video",
    label: "视频",
    children: [
      { key: "guide_video_list", label: "视频列表" },
      { key: "guide_video_player", label: "视频播放" },
    ],
  },
  {
    key: "ui_components",
    label: "UI组件",
    children: [
      { key: "css_loading", label: "CSS 加载动画" },
      { key: "theme_palette", label: "主题色彩预览" },
      { key: "image_picker", label: "图片选择器" },
    ],
  },
  {
    key: "data",
    label: "数据",
    children: [{ key: "local_database_test", label: "本地数据库测试" }],
  },
];

/**
 * 测试模块 ViewModel。
 * 职责：提供测试模块默认菜单项，避免页面组件硬编码初始 key。
 */
export default class HGTestModuleVM {
  /**
   * 获取默认选中的菜单 key。
   * @returns {string} 默认选中第一个视频页面。
   */
  static getDefaultSelectedKey = () => {
    const firstGroup = TEST_MODULE_MENU_ITEMS.find((group) => group.key === "video"); // 菜单顺序调整时仍默认进入视频列表。
    if (firstGroup?.children?.length > 0) {
      return firstGroup.children[0].key;
    }
    return firstGroup ? firstGroup.key : "";
  };
}

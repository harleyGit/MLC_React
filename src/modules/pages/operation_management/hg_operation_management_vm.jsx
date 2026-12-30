/*
 * @Author: GangHuang harleysor@qq.com
 * @Date: 2026-05-24
 * @LastEditors: GangHuang harleysor@qq.com
 * @LastEditTime: 2026-12-11 14:17:54
 * @FilePath: /MLC_React/src/modules/pages/operation_management/hg_operation_management_vm.jsx
 * @Description: 运维管理页面 ViewModel，管理菜单配置与页面切换逻辑
 */
import React from "react";
import HGIconPage from "../../../components/hg_icon/hg_icon_page";

/**
 * 运维管理菜单数据配置
 * 格式：[{key, label, icon?, children?}]
 * 约束：key 需全局唯一，叶子节点 key 用于路由映射
 * icon：传入 HGIconPage 组件作为菜单项左侧图标
 */
export const OPERATION_MENU_ITEMS = [
  {
    key: "admin",
    label: "管理员管理",
    icon: <HGIconPage type="admin" />,
    children: [
      {
        key: "user_list",
        label: "用户列表",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "admin_add",
        label: "添加管理员",
        icon: <HGIconPage type="add-user" />,
      },
      {
        key: "admin_list",
        label: "管理员列表",
        icon: <HGIconPage type="table" />,
      },
    ],
  },
  {
    key: "role",
    label: "角色管理",
    icon: <HGIconPage type="role" />,
    children: [
      {
        key: "role_list",
        label: "角色列表",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "role_permission_catalog",
        label: "权限管理",
        icon: <HGIconPage type="permission" />,
      },
      {
        key: "role_employee",
        label: "角色权限审批",
        icon: <HGIconPage type="user" />,
      },
      {
        key: "role_scope_type",
        label: "作用域类型",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "role_scope_resource",
        label: "作用域资源",
        icon: <HGIconPage type="table" />,
      },
      // 创建角色页不再单独占菜单，入口收敛到角色列表页头的「创建角色」按钮。
    ],
  },
  {
    key: "permission",
    label: "权限管理",
    icon: <HGIconPage type="permission" />,
    children: [
      {
        key: "permission_list",
        label: "权限列表",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "permission_menu",
        label: "菜单权限",
        icon: <HGIconPage type="menu" />,
      },
    ],
  },
  {
    key: "resource",
    label: "资源管理",
    icon: <HGIconPage type="file" />,
    children: [
      {
        key: "resource_file",
        label: "文件上传",
        icon: <HGIconPage type="file" />,
      },
      {
        key: "resource_media_scenes",
        label: "文件场景分类",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "resource_file_list",
        label: "本人资源查询",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "resource_media_inventory",
        label: "全部媒体资源",
        icon: <HGIconPage type="table" />,
      },
    ],
  },
  {
    key: "bilibili",
    label: "BiliBili",
    icon: <HGIconPage type="config" />,
    children: [
      {
        key: "bilibili_douga_tags",
        label: "动画标签",
        icon: <HGIconPage type="table" />,
      },
    ],
  },
  {
    key: "asset_pipeline",
    label: "资产与链路",
    icon: <HGIconPage type="config" />,
    children: [
      {
        key: "coin_operations",
        label: "硬币资产运维",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "hg_recharge_sku",
        label: "M币充值档位",
        icon: <HGIconPage type="table" />,
      },
    ],
  },
  {
    key: "mall",
    label: "商城",
    icon: <HGIconPage type="config" />,
    children: [
      {
        key: "mall_commerce_categories",
        label: "商品类目",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "mall_commerce_attributes",
        label: "商品属性",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "mall_sim_bank",
        label: "MLC 银行卡管理",
        icon: <HGIconPage type="table" />,
        simulationOnly: true,
      },
      {
        key: "mall_payment_reconcile",
        label: "支付对账",
        icon: <HGIconPage type="table" />,
        simulationOnly: true,
      },
      {
        key: "mall_sim_logistics",
        label: "承运商",
        icon: <HGIconPage type="table" />,
        simulationOnly: true,
      },
      {
        key: "mall_sim_cases",
        label: "售后核对",
        icon: <HGIconPage type="table" />,
        simulationOnly: true,
      },
      {
        key: "mall_pending_merchants",
        label: "待审核商家",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "mall_pending_products",
        label: "待审核商品",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "mall_pending_media",
        label: "已上架商品补图审核",
        icon: <HGIconPage type="table" />,
      },
      {
        key: "mall_pending_edits",
        label: "已上架商品资料修改审核",
        icon: <HGIconPage type="table" />,
      },
    ],
  },
  {
    key: "system",
    label: "系统设置",
    icon: <HGIconPage type="config" />,
    children: [
      // 叶子 key 与 PAGE_MAP 对齐，在当前运维布局内打开诊断页面。
      {
        key: "domain_detect",
        label: "域名检测",
        icon: <HGIconPage type="config" />,
      },
      {
        key: "system_basic",
        label: "基础配置",
        icon: <HGIconPage type="config" />,
        children: [
          {
            key: "system_basic_site",
            label: "站点信息",
            icon: <HGIconPage type="config" />,
          },
          {
            key: "system_basic_email",
            label: "邮件配置",
            icon: <HGIconPage type="config" />,
          },
          {
            key: "system_basic_storage",
            label: "存储配置",
            icon: <HGIconPage type="config" />,
          },
        ],
      },
      {
        key: "system_security",
        label: "安全设置",
        icon: <HGIconPage type="shield" />,
        children: [
          {
            key: "system_security_login",
            label: "登录策略",
            icon: <HGIconPage type="shield" />,
          },
          {
            key: "system_security_password",
            label: "密码策略",
            icon: <HGIconPage type="shield" />,
          },
        ],
      },
      {
        key: "system_notify",
        label: "通知管理",
        icon: <HGIconPage type="config" />,
        children: [
          {
            key: "system_notify_template",
            label: "通知模板",
            icon: <HGIconPage type="config" />,
          },
          {
            key: "system_notify_template_publish",
            label: "查询通知模板",
            icon: <HGIconPage type="table" />,
          },
          {
            key: "system_notify_send",
            label: "发送通知",
            icon: <HGIconPage type="file" />,
          },
          {
            key: "system_notify_send_review",
            label: "待审核通知",
            icon: <HGIconPage type="table" />,
          },
          {
            key: "system_notify_channel",
            label: "通知渠道",
            icon: <HGIconPage type="config" />,
          },
          {
            key: "system_notify_delivery_records",
            label: "站内通知记录",
            icon: <HGIconPage type="table" />,
          },
          {
            key: "system_notify_sms",
            label: "短信模板",
            icon: <HGIconPage type="config" />,
          },
        ],
      },
    ],
  },
];

/**
 * 运维管理 ViewModel 类
 * 职责：管理菜单选中状态与右侧内容区映射
 * 约束：默认选中第一个叶子节点
 */
export default class HGOperationManagementVM {
  /**
   * 获取默认选中的菜单 key（第一个叶子节点）
   * @returns {string} 默认选中 key
   */
  static getDefaultSelectedKey = () => {
    const firstGroup = OPERATION_MENU_ITEMS[0];
    if (firstGroup && firstGroup.children && firstGroup.children.length > 0) {
      return firstGroup.children[0].key;
    }
    return firstGroup ? firstGroup.key : "";
  };
}

import { HG_PERMISSIONS } from "./hg_permission_codes";
import { hgEvaluateAccess } from "./hg_access_evaluator";

// 仅为服务端已有 IAM 权限声明的真实业务页配置门槛；占位页及独立服务仍由原管理员守卫保护。
export const HG_OPERATION_PERMISSIONS = Object.freeze({
  user_list: HG_PERMISSIONS.USER_READ,
  admin_list: HG_PERMISSIONS.IAM_READ,
  admin_add: HG_PERMISSIONS.IAM_GRANT,
  admin_role_assign: HG_PERMISSIONS.IAM_GRANT,
  user_permission: HG_PERMISSIONS.IAM_READ,
  role_list: HG_PERMISSIONS.IAM_READ,
  role_permission_catalog: HG_PERMISSIONS.IAM_READ, // 只读目录也供持有全局 IAM 读权限的活动管理员查看。
  role_scope_type: HG_PERMISSIONS.IAM_READ,
  role_scope_type_create: HG_PERMISSIONS.IAM_GRANT,
  role_scope_type_edit: HG_PERMISSIONS.IAM_GRANT,
  role_employee: HG_PERMISSIONS.IAM_READ,
  role_create: HG_PERMISSIONS.IAM_GRANT,
  role_edit: HG_PERMISSIONS.IAM_GRANT,
  permission_menu: HG_PERMISSIONS.OPS_MENU_READ,
  resource_file: HG_PERMISSIONS.OPS_FILE_READ,
  resource_file_list: HG_PERMISSIONS.OPS_FILE_READ,
  resource_media_inventory: HG_PERMISSIONS.MEDIA_INVENTORY_READ,
  resource_media_scenes: HG_PERMISSIONS.MEDIA_SCENE_READ,
  bilibili_douga_tags: HG_PERMISSIONS.OPS_TAG_READ,
  coin_operations: HG_PERMISSIONS.ASSET_BALANCE_READ,
  hg_recharge_sku: HG_PERMISSIONS.RECHARGE_READ,
  mall_commerce_categories: [HG_PERMISSIONS.MALL_REVIEW, HG_PERMISSIONS.MALL_TEMPLATE_READ],
  mall_commerce_attributes: HG_PERMISSIONS.MALL_ATTRIBUTE_READ,
  mall_sim_bank: HG_PERMISSIONS.MALL_SIM_BANK_READ,
  mall_sim_logistics: HG_PERMISSIONS.MALL_SIM_LOGISTICS_WRITE,
  mall_sim_cases: HG_PERMISSIONS.MALL_SIM_TRADE_READ,
  mall_payment_reconcile: HG_PERMISSIONS.MALL_SIM_TRADE_READ,
  mall_pending_merchants: HG_PERMISSIONS.MALL_REVIEW,
  mall_pending_products: HG_PERMISSIONS.MALL_REVIEW,
  mall_pending_media: HG_PERMISSIONS.MALL_REVIEW,
  mall_pending_edits: HG_PERMISSIONS.MALL_REVIEW,
  system_notify_channel: HG_PERMISSIONS.NOTIFICATION_CHANNEL_READ,
  system_notify_delivery_records: HG_PERMISSIONS.NOTIFICATION_DELIVERY_READ,
  system_notify_template: HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ,
  // 复核列表与模板页使用相同读取权限；提交发布另行检查发布权限。
  system_notify_template_publish: HG_PERMISSIONS.NOTIFICATION_TEMPLATE_READ,
  // 本人记录入口仍对仅有创建权限或仅有记录权限的账号可见。
  system_notify_send: [
    HG_PERMISSIONS.NOTIFICATION_SEND_CREATE,
    HG_PERMISSIONS.NOTIFICATION_SEND_READ,
  ],
  system_notify_send_create: HG_PERMISSIONS.NOTIFICATION_SEND_CREATE,
  system_notify_send_review: HG_PERMISSIONS.NOTIFICATION_SEND_APPROVE,
});

/** 仅为目录写操作做展示预判；是否持有有效全局超管绑定由服务端核验。 */
export function hgCanWritePermissionCatalog(snapshot) {
  return Array.isArray(snapshot?.roles) && snapshot.roles.includes("super_admin") &&
    [HG_PERMISSIONS.IAM_READ, HG_PERMISSIONS.IAM_GRANT]
      .every((permission) => hgEvaluateAccess(snapshot, { permission }).allowed);
}

/** 根据页面职责检查入口权限，具体读取与操作仍由对应能力控制。 */
export function hgCanOpenOperation(snapshot, key) {
  if (key === "admin_role_manage") {
    // 保留原申请流程的权限组合：读取角色目录需要 IAM 读权限，进入办理页还需要授权权限。
    return [HG_PERMISSIONS.IAM_READ, HG_PERMISSIONS.IAM_GRANT]
      .every((permission) => hgEvaluateAccess(snapshot, { permission }).allowed);
  }
  if (key === "role_permission_catalog_create" || key === "role_permission_catalog_edit") {
    return hgCanWritePermissionCatalog(snapshot);
  }
  if (key === "role_scope_resource" || key === "role_scope_resource_edit" || key === "role_scope_resource_create") {
    const hgRequired = [HG_PERMISSIONS.IAM_GRANT, HG_PERMISSIONS.IAM_GRANT_DIRECT]; // 管理查询及详情沿用后端双授权门槛。
    if (key === "role_scope_resource_create") hgRequired.push(HG_PERMISSIONS.IAM_READ); // 新建表单还要读取已启用的类型字典。
    return hgRequired.every((permission) => hgEvaluateAccess(snapshot, { permission }).allowed);
  }
  if (key === "mall_commerce_attribute_create" || key === "mall_commerce_attribute_edit") {
    const hgWrite = key === "mall_commerce_attribute_create" ? HG_PERMISSIONS.MALL_ATTRIBUTE_CREATE : HG_PERMISSIONS.MALL_ATTRIBUTE_UPDATE;
    return [HG_PERMISSIONS.MALL_ATTRIBUTE_READ, hgWrite].every((permission) => hgEvaluateAccess(snapshot, { permission }).allowed);
  }
  if (key === "resource_media_scene_edit") {
    return [HG_PERMISSIONS.MEDIA_SCENE_READ, HG_PERMISSIONS.MEDIA_SCENE_WRITE]
      .every((permission) => hgEvaluateAccess(snapshot, { permission }).allowed);
  }
  const permission = HG_OPERATION_PERMISSIONS[key];
  return !permission || (Array.isArray(permission) ? permission : [permission])
    .some((code) => hgEvaluateAccess(snapshot, { permission: code }).allowed);
}

/** 逐层过滤叶子和空分类，避免嵌套通知菜单泄露无权访问的入口。 */
export function hgFilterOperationMenu(items, snapshot, simulation = false) {
  return items.map((item) => item.children
    ? { ...item, children: hgFilterOperationMenu(item.children, snapshot, simulation) }
    : item).filter((item) => item.children ? item.children.length > 0 :
    (!item.simulationOnly || simulation) && hgCanOpenOperation(snapshot, item.key));
}

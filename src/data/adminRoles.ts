/**
 * 管理后台内部角色与可见范围（演示版轻量权限）
 * 自营工作台已并入管理后台，自营运营通过角色控制可见菜单。
 */
import { ModuleKey } from '../types';

export type AdminRole = 'admin' | 'sales' | 'selfop' | 'purchase' | 'warehouse' | 'finance';

export const ADMIN_ROLE_OPTIONS: { key: AdminRole; label: string }[] = [
  { key: 'admin', label: '管理员' },
  { key: 'sales', label: '销售运营' },
  { key: 'selfop', label: '自营运营' },
  { key: 'purchase', label: '采购员' },
  { key: 'warehouse', label: '仓管' },
  { key: 'finance', label: '财务' },
];

/** 各角色可见的一级模块 */
export const ROLE_MODULES: Record<AdminRole, ModuleKey[]> = {
  admin: Object.values(ModuleKey),
  sales: [ModuleKey.DASHBOARD, ModuleKey.SALES, ModuleKey.PRODUCT, ModuleKey.STATISTICS],
  selfop: [ModuleKey.DASHBOARD, ModuleKey.SALES, ModuleKey.PURCHASE],
  purchase: [ModuleKey.DASHBOARD, ModuleKey.PURCHASE, ModuleKey.INVENTORY, ModuleKey.PARTNER, ModuleKey.STATISTICS],
  warehouse: [ModuleKey.DASHBOARD, ModuleKey.INVENTORY, ModuleKey.PURCHASE],
  finance: [ModuleKey.DASHBOARD, ModuleKey.FINANCE, ModuleKey.STATISTICS],
};

/** 各角色登录后的默认落地页 */
export const ROLE_HOME: Record<AdminRole, string> = {
  admin: '/dashboard',
  sales: '/sales/sales-overview',
  selfop: '/sales/selfop-orders',
  purchase: '/purchase/purchase-overview',
  warehouse: '/inventory/inventory-overview',
  finance: '/finance/finance-overview',
};

/**
 * 模块内菜单白名单（未配置的角色不限制菜单）
 * selfop：只保留工作台概览 / 待办、自营履约、自营采购、销售退货
 */
export const ROLE_MENU_KEYS: Partial<Record<AdminRole, string[]>> = {
  selfop: ['overview', 'todo', 'selfop', 'sales-return', 'selfop-purchase'],
};

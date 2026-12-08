import { create } from 'zustand';
import { ModuleKey } from '../types';
import { MODULE_CONFIGS } from '../data/modules';
import { ADMIN_ROLE_OPTIONS, type AdminRole } from '../data/adminRoles';

interface AppState {
  /** 当前激活模块 */
  currentModule: ModuleKey;
  /** 当前激活子菜单 key */
  currentSubMenu: string;
  /** 侧边栏是否折叠 */
  sidebarCollapsed: boolean;
  /** 管理后台内部角色（演示版轻量权限） */
  adminRole: AdminRole;
  /** 切换模块 */
  switchModule: (key: ModuleKey, subMenu?: string) => void;
  /** 切换子菜单 */
  switchSubMenu: (key: string) => void;
  /** 折叠/展开侧边栏 */
  toggleSidebar: () => void;
  /** 切换内部角色 */
  setAdminRole: (role: AdminRole) => void;
}

/** 从 localStorage 恢复侧边栏折叠状态 */
const getInitialCollapsed = (): boolean => {
  try {
    return localStorage.getItem('sidebarCollapsed') === 'true';
  } catch {
    return false;
  }
};

/** 从 localStorage 恢复内部角色 */
const getInitialRole = (): AdminRole => {
  try {
    const saved = localStorage.getItem('adminRole');
    return ADMIN_ROLE_OPTIONS.some((o) => o.key === saved) ? (saved as AdminRole) : 'admin';
  } catch {
    return 'admin';
  }
};

export const useAppStore = create<AppState>((set, get) => ({
  currentModule: ModuleKey.DASHBOARD,
  currentSubMenu: 'overview',
  sidebarCollapsed: getInitialCollapsed(),
  adminRole: getInitialRole(),

  switchModule: (key: ModuleKey, subMenu?: string) => {
    const menus = MODULE_CONFIGS[key]?.menus ?? [];
    const firstMenu = subMenu ?? (menus.length > 0 ? menus[0].key : key);
    set({ currentModule: key, currentSubMenu: firstMenu });
  },

  switchSubMenu: (key: string) => {
    set({ currentSubMenu: key });
  },

  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    set({ sidebarCollapsed: next });
    try {
      localStorage.setItem('sidebarCollapsed', String(next));
    } catch {
      // ignore
    }
  },

  setAdminRole: (role) => {
    set({ adminRole: role });
    try {
      localStorage.setItem('adminRole', role);
    } catch {
      // ignore
    }
  },
}));

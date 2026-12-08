import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppStore } from '../../stores/appStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { MODULE_CONFIGS, moduleMenuPath, resolveMenuByPath } from '../../data/modules';
import { ROLE_MENU_KEYS } from '../../data/adminRoles';
import clsx from 'clsx';
import type { MenuItem } from '../../types';

/** 侧边栏 */
export default function Sidebar() {
  const navigate = useNavigate();
  const currentModule = useAppStore((s) => s.currentModule);
  const switchModule = useAppStore((s) => s.switchModule);
  const currentSubMenu = useAppStore((s) => s.currentSubMenu);
  const location = useLocation();

  /* 页面内跳转（navigate）时同步侧边栏选中态：路由反查模块与子菜单，分组自动展开 */
  useEffect(() => {
    const r = resolveMenuByPath(location.pathname);
    if (!r) return;
    if (r.module !== currentModule) {
      switchModule(r.module, r.subMenu);
    } else if (r.subMenu !== currentSubMenu) {
      switchSubMenu(r.subMenu);
      const parent = config?.menus.find((m) => m.children?.some((c) => c.key === r.subMenu));
      if (parent) setExpandedKeys((prev) => new Set([...prev, parent.key]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const switchSubMenu = useAppStore((s) => s.switchSubMenu);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);

  const config = MODULE_CONFIGS[currentModule];
  const adminRole = useAppStore((s) => s.adminRole);
  const allowedMenuKeys = ROLE_MENU_KEYS[adminRole];
  /** 按角色过滤菜单：配置了白名单的角色只显示白名单菜单 */
  const menus = useMemo<MenuItem[]>(() => {
    const raw = config?.menus ?? [];
    if (!allowedMenuKeys) return raw;
    return raw
      .map((menu) => {
        if (allowedMenuKeys.includes(menu.key)) return menu;
        const children = menu.children?.filter((child) => allowedMenuKeys.includes(child.key));
        return children && children.length > 0 ? { ...menu, children } : null;
      })
      .filter((menu): menu is MenuItem => !!menu);
  }, [config, allowedMenuKeys]);

  /* 库存预警数量：低于安全库存的商品数，显示在「库存管理 → 库存预警」菜单后 */
  const batches = useInventoryStore((s) => s.batches);
  const safetyStock = useInventoryStore((s) => s.safetyStock);
  const alertCount = useMemo(
    () => useInventoryStore.getState().lowStockRows((pid) => safetyStock[pid] ?? 50).length,
    [batches, safetyStock],
  );

  // 展开的菜单组
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());

  const handleMenuClick = (menuKey: string) => {
    switchSubMenu(menuKey);
    navigate(moduleMenuPath(currentModule, menuKey));
  };

  const handleToggleExpand = (menuKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(menuKey)) {
        next.delete(menuKey);
      } else {
        next.add(menuKey);
      }
      return next;
    });
  };

  const isChildActive = (menu: MenuItem) => {
    return menu.children?.some((child) => currentSubMenu === child.key) ?? false;
  };

  return (
    <aside className={clsx('sidebar', sidebarCollapsed && 'collapsed')}>
      <div className="sidebar-header">
        <span className="sidebar-module-title">{config?.label ?? ''}</span>
        <button className="sidebar-toggle" onClick={toggleSidebar} title="折叠/展开">
          <svg viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      </div>
      <nav className="sidebar-nav">
        {menus.map((menu) => {
          const hasChildren = menu.children && menu.children.length > 0;
          const expanded = expandedKeys.has(menu.key);
          const childActive = isChildActive(menu);

          if (hasChildren) {
            return (
              <div key={menu.key} className={clsx('sidebar-nav-group', childActive && 'group-active')}>
                <div
                  className={clsx('sidebar-nav-item', childActive && 'active')}
                  onClick={() => handleToggleExpand(menu.key)}
                  data-tooltip={menu.label}
                >
                  <span className="sidebar-nav-item-icon">{menu.icon}</span>
                  <span className="sidebar-nav-item-text">{menu.label}</span>
                  <span className={clsx('sidebar-nav-arrow', expanded && 'expanded')}>
                    <svg viewBox="0 0 16 16" fill="none"><path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </span>
                </div>
                <div className={clsx('sidebar-nav-children', expanded && 'expanded')}>
                  {menu.children!.map((child) => (
                    <div
                      key={child.key}
                      className={clsx('sidebar-nav-child-item', currentSubMenu === child.key && 'active')}
                      onClick={() => handleMenuClick(child.key)}
                    >
                      <span className="sidebar-nav-child-dot" />
                      <span className="sidebar-nav-child-text">{child.label}</span>
                      {child.key === 'inventory-alert' && alertCount > 0 && (
                        <span
                          title={`库存预警 ${alertCount} 个商品`}
                          style={{
                            marginLeft: 'auto', minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                            fontSize: 11, fontWeight: 600, lineHeight: 1,
                            background: 'var(--color-semantic-error)', color: '#fff',
                          }}
                        >{alertCount}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          return (
            <div
              key={menu.key}
              className={clsx('sidebar-nav-item', currentSubMenu === menu.key && 'active')}
              data-tooltip={menu.label}
              onClick={() => handleMenuClick(menu.key)}
            >
              <span className="sidebar-nav-item-icon">{menu.icon}</span>
              <span className="sidebar-nav-item-text">{menu.label}</span>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}

import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import TopNav from './TopNav';
import Sidebar from './Sidebar';
import { setTerminalDocTitle } from '../../data/terminals';
import { useAppStore } from '../../stores/appStore';
import { ModuleKey } from '../../types';
import { resolveMenuByPath } from '../../data/modules';
import { ROLE_HOME, ROLE_MODULES } from '../../data/adminRoles';

/** 内容区域 + 布局外壳 */
export default function ContentArea() {
  return (
    <div className="main-wrapper">
      <Sidebar />
      <main className="content-area">
        <Outlet />
      </main>
    </div>
  );
}

/** 仅有布局壳（TopNav + Sidebar + Outlet），被 AppLayout 使用 */
export function AppLayout() {
  const location = useLocation();
  const adminRole = useAppStore((s) => s.adminRole);
  useEffect(() => { setTerminalDocTitle('admin'); }, []);

  /** 路由守卫：当前角色不允许访问的模块，跳回角色首页 */
  const resolved = resolveMenuByPath(location.pathname)?.module;
  const firstSeg = location.pathname.split('/').filter(Boolean)[0] ?? '';
  const module = resolved ?? (Object.values(ModuleKey).includes(firstSeg as ModuleKey)
    ? (firstSeg as ModuleKey)
    : ModuleKey.DASHBOARD);
  if (!ROLE_MODULES[adminRole].includes(module)) {
    return <Navigate to={ROLE_HOME[adminRole]} replace />;
  }

  return (
    <div className="app-layout">
      <TopNav />
      <ContentArea />
    </div>
  );
}

import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import TopNav from './TopNav';
import Sidebar from './Sidebar';
import { setTerminalDocTitle } from '../../data/terminals';
import { useAuthStore } from '../../stores/authStore';
import { useSessionTimeout } from '../../hooks/useSessionTimeout';
import { useTerminalSync } from '../../hooks/useTerminalSync';
import { useCrossTabLogout } from '../../hooks/useCrossTabLogout';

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

/** 登录守卫：未登录或会话失效时跳转登录页，并带上原地址以便登录后回到原页面；已登录则渲染后台布局 */
export function RequireAdmin() {
  const session = useAuthStore((s) => s.session);
  const location = useLocation();
  useSessionTimeout(true);

  if (!session) {
    const from = location.pathname + location.search;
    return <Navigate to={from === '/' ? '/login' : `/login?redirect=${encodeURIComponent(from)}`} replace />;
  }
  return <AppLayout />;
}

/** 仅有布局壳（TopNav + Sidebar + Outlet）；须经 RequireAdmin 守卫后渲染 */
export function AppLayout() {
  useEffect(() => { setTerminalDocTitle('admin'); }, []);
  // 与自营工作台标签页实时同步业务数据；其他标签页退出登录时本页同步退出
  useTerminalSync();
  useCrossTabLogout();

  return (
    <div className="app-layout">
      <TopNav />
      <ContentArea />
    </div>
  );
}

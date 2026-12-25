import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAppStore } from '../../stores/appStore';
import { useAuthStore } from '../../stores/authStore';
import BrandLogo from '../../components/common/BrandLogo';
import { setTerminalDocTitle, TERMINALS } from '../../data/terminals';
import { useSessionTimeout } from '../../hooks/useSessionTimeout';
import { useTerminalSync } from '../../hooks/useTerminalSync';
import { useCrossTabLogout } from '../../hooks/useCrossTabLogout';
import '../partner/partner.css';
import './selfop.css';

/* ── 一级菜单配置（参照合作商工作台） ── */
const SELFOP_MENUS: { key: string; label: string; path: string; icon: ReactNode; children?: { label: string; path: string }[] }[] = [
  {
    key: 'dashboard', label: '工作台', path: '/selfop/dashboard',
    icon: <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="11" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="3" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="11" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/></svg>,
  },
  {
    key: 'orders', label: '订单管理', path: '/selfop/orders',
    icon: <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="2" width="12" height="16" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 6h6M7 9h6M7 12h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>,
  },
  {
    key: 'logistics', label: '物流跟踪', path: '/selfop/logistics',
    icon: <svg viewBox="0 0 20 20" fill="none"><path d="M2 5h10v9H2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M12 8h4l2 2.5V14h-6" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><circle cx="6" cy="15.5" r="1.7" stroke="currentColor" strokeWidth="1.2"/><circle cx="15" cy="15.5" r="1.7" stroke="currentColor" strokeWidth="1.2"/></svg>,
  },
  {
    key: 'purchase', label: '采购', path: '/selfop/purchase',
    icon: <svg viewBox="0 0 20 20" fill="none"><path d="M3 5h12l-1.2 8H4.2L3 5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M7 5V3.5a2 2 0 014 0V5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>,
    children: [
      { label: '采购进度', path: '/selfop/purchase' },
      { label: '采购申请', path: '/selfop/demand' },
      { label: '采购订单', path: '/selfop/purchase-orders' },
      { label: '采购收货', path: '/selfop/purchase-inbound' },
      { label: '直发确认', path: '/selfop/direct-confirm' },
      { label: '采购退货', path: '/selfop/purchase-returns' },
      { label: '采购对账结算', path: '/selfop/purchase-settlement' },
      { label: '采购付款', path: '/selfop/purchase-payment' },
      { label: '采购收票', path: '/selfop/purchase-invoice' },
    ],
  },
  {
    key: 'outbound', label: '出库作业', path: '/selfop/outbound',
    icon: <svg viewBox="0 0 20 20" fill="none"><path d="M3 11v4.5A1.5 1.5 0 004.5 17h11a1.5 1.5 0 001.5-1.5V11" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><path d="M10 3v9M6.5 6.5L10 3l3.5 3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
  {
    key: 'returns', label: '退货处理', path: '/selfop/returns',
    icon: <svg viewBox="0 0 20 20" fill="none"><path d="M4 8h11a3 3 0 010 6H9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><path d="M7 5L4 8l3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
  {
    key: 'settlement', label: '结算进度', path: '/selfop/settlement',
    icon: <svg viewBox="0 0 20 20" fill="none"><rect x="2" y="5" width="16" height="10" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M5 9h2M5 12h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><circle cx="14" cy="10" r="2" stroke="currentColor" strokeWidth="1.2"/></svg>,
  },
  {
    key: 'stock', label: '库存查询', path: '/selfop/stock',
    icon: <svg viewBox="0 0 20 20" fill="none"><path d="M3 6l7-3.5L17 6v8l-7 3.5L3 14V6z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M3 6l7 3.5L17 6M10 9.5v8" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/></svg>,
  },
  {
    key: 'system', label: '设置', path: '/selfop/account',
    icon: <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>,
    children: [
      { label: '账号信息', path: '/selfop/account' },
    ],
  },
];

/**
 * 自营工作台布局：参照合作商工作台的简约侧边栏（品牌 + 菜单 + 用户），无顶栏。
 * 登录态沿用管理后台账号：可在本工作台登录页直接登录，也可从后台右上角「工作台入口」单点进入；未登录或退出后回自营工作台登录页。
 */
export default function SelfopLayout() {
  const session = useAuthStore((s) => s.session);
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);

  // 自营工作台色调与合作商工作台一致（商品模块翡翠绿主题）；卸载时恢复主系统当前模块主题
  useEffect(() => {
    setTerminalDocTitle('selfop');
    document.body.dataset.module = TERMINALS.selfop.themeModule;
    return () => {
      document.body.dataset.module = useAppStore.getState().currentModule;
    };
  }, []);
  // 与管理后台标签页实时同步业务数据；会话空闲超时、其他标签页退出登录时本页同步退出
  useTerminalSync();
  useSessionTimeout(true);
  useCrossTabLogout();

  // 当前激活的一级菜单 key
  const activeKey = SELFOP_MENUS.find(m =>
    location.pathname === m.path || m.children?.some(c => location.pathname === c.path),
  )?.key ?? 'dashboard';
  /** 已展开的折叠菜单（独立于当前选中菜单：切到其他一级菜单时不自动折叠；路由进入子菜单时自动展开） */
  const [expandedKeys, setExpandedKeys] = useState<string[]>([activeKey]);
  useEffect(() => {
    const menu = SELFOP_MENUS.find(m => m.key === activeKey);
    if (menu?.children?.length) setExpandedKeys(prev => (prev.includes(activeKey) ? prev : [...prev, activeKey]));
  }, [activeKey]);

  if (!session) {
    const from = location.pathname + location.search;
    return <Navigate to={`/selfop/login?redirect=${encodeURIComponent(from)}`} replace />;
  }
  const user = session.user;

  const handleLogout = () => {
    useAuthStore.getState().signOut();
    navigate('/selfop/login', { replace: true });
  };

  /** 回到管理后台：从后台右上角打开时原标签页还在，就切回去并关闭本页；否则在当前标签页打开后台 */
  const backToAdmin = () => {
    const opener = window.opener as Window | null;
    if (opener && !opener.closed) {
      opener.focus();
      window.close();
      return;
    }
    navigate('/dashboard');
  };

  return (
    <div className="partner-shell selfop-shell">
      {/* 侧边栏 */}
      <aside className={`pk-side selfop-side${collapsed ? ' collapsed' : ''}`}>
        {/* 品牌 */}
        <div className="pk-brand">
          <div className="pk-brand-mark"><BrandLogo /></div>
          <div className="pk-brand-text">
            <div className="pk-brand-name">淡茶半盏</div>
            <div className="pk-brand-sub">{TERMINALS.selfop.brandSub}</div>
          </div>
        </div>

        {/* 菜单 */}
        <nav className="pk-nav">
          <div className="pk-nav-label">MENU</div>
          {SELFOP_MENUS.map(menu => {
            const isActive = activeKey === menu.key;
            const hasChildren = !!(menu.children && menu.children.length > 0);
            const isOpen = hasChildren && expandedKeys.includes(menu.key);
            return (
              <div key={menu.key}>
                <button
                  className={`pk-nav-item${isActive ? ' active' : ''}`}
                  onClick={() => {
                    if (hasChildren) {
                      setExpandedKeys(prev => (prev.includes(menu.key) ? prev.filter(k => k !== menu.key) : [...prev, menu.key]));
                      navigate(menu.children![0]?.path ?? menu.path);
                    } else {
                      navigate(menu.path);
                    }
                  }}
                  title={menu.label}
                >
                  {menu.icon}
                  <span className="pk-nav-item-text">{menu.label}</span>
                  {hasChildren && (
                    <span className={`pk-nav-arrow${isOpen ? ' open' : ''}`}>
                      <svg viewBox="0 0 16 16" fill="none"><path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </span>
                  )}
                </button>
                {isOpen && !collapsed && (
                  <div className="pk-subnav">
                    {menu.children!.map(child => (
                      <button
                        key={child.path}
                        className={`pk-subnav-item${location.pathname === child.path ? ' active' : ''}`}
                        onClick={() => navigate(child.path)}
                      >
                        {child.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* 底部：当前登录的后台用户 + 返回管理后台 + 收起菜单 */}
        <div className="pk-side-foot">
          <div className="pk-user" title={`${user.name}（${user.role}）· @${user.username}`}>
            <div className="pk-avatar">{user.name.charAt(0)}</div>
            <div className="pk-user-text">
              <div className="pk-user-name">{user.name}</div>
              <div className="pk-user-role">{user.role} · {user.department}</div>
            </div>
            <button className="pk-icon-btn" onClick={handleLogout} title="退出登录">
              <svg viewBox="0 0 16 16" fill="none"><path d="M6 14H3.5A1.5 1.5 0 012 12.5v-9A1.5 1.5 0 013.5 2H6M10.5 11l3-3-3-3M13.5 8H6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </div>
          <button className="pk-collapse pk-back" onClick={backToAdmin} title="回到管理后台（保留本工作台的登录状态）">
            <svg viewBox="0 0 16 16" fill="none"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            {!collapsed && <span>返回管理后台</span>}
          </button>
          <button className="pk-collapse" onClick={() => setCollapsed(!collapsed)} title={collapsed ? '展开菜单' : '收起菜单'}>
            <svg viewBox="0 0 16 16" fill="none" style={{ transform: collapsed ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }}>
              <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {!collapsed && <span>收起菜单</span>}
          </button>
        </div>
      </aside>

      {/* 内容 */}
      <main className="pk-main">
        <Outlet />
      </main>
    </div>
  );
}

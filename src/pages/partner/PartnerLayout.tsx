import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAppStore } from '../../stores/appStore';
import { useSupplierStore } from '../../stores/supplierStore';
import BrandLogo from '../../components/common/BrandLogo';
import './partner.css';

/** 登录态存取 */
export interface PartnerAuth {
  username: string;
  name: string;
  /** 关联供应商 ID（登录时按终端账号匹配） */
  supplierId?: string;
  /** 登录账号角色（admin=管理员 / operator=操作员） */
  role?: 'admin' | 'operator';
  /** 登录账号 ID（账号管理页定位本人账号） */
  accountId?: string;
  /** 勾选「记住密码」时的登录态过期时间戳；未勾选时不存在（登录态随标签页关闭失效） */
  expiresAt?: number;
}

const PARTNER_AUTH_KEY = 'partnerAuth';
const PARTNER_REMEMBER_MS = 7 * 24 * 3600 * 1000;

export function getPartnerAuth(): PartnerAuth | null {
  // 先查持久存储（记住密码），再查标签页会话；已过期即清除
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const raw = storage.getItem(PARTNER_AUTH_KEY);
      if (!raw) continue;
      const auth = JSON.parse(raw) as PartnerAuth;
      if (auth.expiresAt !== undefined && auth.expiresAt <= Date.now()) {
        storage.removeItem(PARTNER_AUTH_KEY);
        return null;
      }
      return auth;
    } catch {
      storage.removeItem(PARTNER_AUTH_KEY);
    }
  }
  return null;
}

/** 写入登录态：remember 为 true（或传入的登录态已带过期时间）时 7 天内免登录，否则仅当前标签页有效 */
export function setPartnerAuth(auth: PartnerAuth, remember?: boolean) {
  clearPartnerAuth();
  const keep = remember ?? auth.expiresAt !== undefined;
  const next: PartnerAuth = keep ? { ...auth, expiresAt: Date.now() + PARTNER_REMEMBER_MS } : auth;
  try {
    (keep ? localStorage : sessionStorage).setItem(PARTNER_AUTH_KEY, JSON.stringify(next));
  } catch {
    /* 存储不可用时登录态仅保留在当前页面内 */
  }
}

export function clearPartnerAuth() {
  localStorage.removeItem(PARTNER_AUTH_KEY);
  sessionStorage.removeItem(PARTNER_AUTH_KEY);
}

/** 一级菜单配置（serviceOnly=仅服务商可见；supplyOnly=品牌商/供应商/服务商均可见，服务商凭名下寄存仓接收供货订单代发） */
const PARTNER_MENUS: { key: string; label: string; path: string; icon: ReactNode; serviceOnly?: boolean; supplierOnly?: boolean; supplyOnly?: boolean; supplyAll?: boolean; children?: { label: string; path: string; supplyOnly?: boolean; supplyAll?: boolean; serviceOnly?: boolean }[] }[] = [
  {
    key: 'dashboard', label: '工作台', path: '/partner/dashboard',
    icon: <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="11" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="3" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="11" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/></svg>,
  },
  {
    key: 'customers', label: '客户池', path: '/partner/customers',
    icon: <svg viewBox="0 0 20 20" fill="none"><circle cx="7" cy="7" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M2 16a5 5 0 0110 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="15" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.2"/></svg>,
  },
  {
    key: 'orders', label: '订单处理', path: '/partner/orders',
    icon: <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="2" width="12" height="16" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 6h6M7 9h6M7 12h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>,
    children: [
      { label: '销售订单', path: '/partner/orders', serviceOnly: true },
      { label: '供货订单', path: '/partner/supply-orders', supplyAll: true },
    ],
  },
  {
    key: 'reports', label: '报备管理', path: '/partner/reports', serviceOnly: true,
    icon: <svg viewBox="0 0 20 20" fill="none"><path d="M6 3h8a1 1 0 011 1v12l-5-2.5L5 16V4a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M8 7h4M8 10h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>,
  },
  {
    key: 'referrals', label: '业务推介', path: '/partner/referrals',
    icon: <svg viewBox="0 0 20 20" fill="none"><path d="M10 2.5L12 7l4.5.5-3.3 3 .9 4.5L10 12.7 5.9 15l.9-4.5-3.3-3L8 7l2-4.5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/></svg>,
  },
  {
    key: 'quotes', label: '供货报价', path: '/partner/quotes', supplyOnly: true,
    icon: <svg viewBox="0 0 20 20" fill="none"><path d="M10 3v10M10 13l4-4M10 13l-4-4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M3 16.5h14" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><path d="M13 3.5h4v4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
  {
    key: 'settlement', label: '结算管理', path: '/partner/settlement',
    icon: <svg viewBox="0 0 20 20" fill="none"><rect x="2" y="5" width="16" height="10" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M5 9h2M5 12h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><circle cx="14" cy="10" r="2" stroke="currentColor" strokeWidth="1.2"/></svg>,
  },
  {
    key: 'scores', label: '积分管理', path: '/partner/scores',
    icon: <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.3"/><path d="M7.2 10.8L5.5 17l4.5-2.5L14.5 17l-1.7-6.2" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M8 7l1.4 1.4L12.2 5.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
  {
    key: 'system', label: '设置', path: '/partner/account',
    icon: <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>,
    children: [
      { label: '账号管理', path: '/partner/account' },
      { label: '门店信息', path: '/partner/profile/store' },
      { label: '基本信息', path: '/partner/profile/basic' },
      { label: '联系信息', path: '/partner/profile/contact' },
      { label: '仓库信息', path: '/partner/profile/warehouse' },
      { label: '资质文件', path: '/partner/profile/qualification' },
      { label: '结算信息', path: '/partner/profile/finance' },
    ],
  },
];

/** 品牌茶叶图形（统一使用公共 BrandLogo 组件） */
export const TeaLeafMark = BrandLogo;

/** 合作商终端布局：简约侧边栏（品牌 + 菜单 + 合作商信息 + 用户），无顶栏 */
export default function PartnerLayout() {
  const auth = getPartnerAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  /** 当前登录合作商档案（按登录态关联 ID 或终端账号匹配，与管理后台实时联动） */
  const suppliers = useSupplierStore(s => s.suppliers);
  const partner = auth
    ? suppliers.find(s => s.id === auth.supplierId) ?? suppliers.find(s => s.terminal.enabled && s.terminal.username === auth.username)
    : undefined;

  // 合作商工作台使用翡翠绿主题（商品模块色）；卸载时恢复主系统当前模块主题
  useEffect(() => {
    document.title = '淡茶半盏 — 合作商工作台';
    document.body.dataset.module = 'product';
    return () => {
      document.body.dataset.module = useAppStore.getState().currentModule;
    };
  }, []);

  // 当前激活的一级菜单 key
  const activeKey = PARTNER_MENUS.find(m =>
    location.pathname === m.path || m.children?.some(c => location.pathname === c.path),
  )?.key ?? 'dashboard';
  /** 已展开的折叠菜单（独立于当前选中菜单：切到其他一级菜单时不自动折叠；路由进入子菜单时自动展开） */
  const [expandedKeys, setExpandedKeys] = useState<string[]>([activeKey]);
  useEffect(() => {
    const menu = PARTNER_MENUS.find(m => m.key === activeKey);
    if (menu?.children?.length) setExpandedKeys(prev => (prev.includes(activeKey) ? prev : [...prev, activeKey]));
  }, [activeKey]);

  if (!auth) return <Navigate to="/partner/login" replace />;

  const handleLogout = () => {
    clearPartnerAuth();
    navigate('/partner/login');
  };

  return (
    <div className="partner-shell">
      {/* 侧边栏 */}
      <aside className={`pk-side${collapsed ? ' collapsed' : ''}`}>
        {/* 品牌 */}
        <div className="pk-brand">
          <div className="pk-brand-mark"><TeaLeafMark /></div>
          <div className="pk-brand-text">
            <div className="pk-brand-name">淡茶半盏</div>
            <div className="pk-brand-sub">合作商工作台</div>
          </div>
        </div>

        {/* 菜单 */}
        <nav className="pk-nav">
          <div className="pk-nav-label">MENU</div>
          {PARTNER_MENUS.filter(menu => (!menu.serviceOnly && !menu.supplierOnly && !menu.supplyOnly && !menu.supplyAll) || (menu.serviceOnly && partner?.types.includes('service')) || (menu.supplierOnly && partner?.types.includes('supplier')) || (menu.supplyOnly && (partner?.types.includes('brand') || partner?.types.includes('supplier'))) || (menu.supplyAll && (partner?.types.includes('brand') || partner?.types.includes('supplier') || partner?.types.includes('service')))).map(menu => {
            const isActive = activeKey === menu.key;
            /* 子菜单按合作商类型过滤：销售订单仅服务商；供货订单品牌商 / 供应商 / 服务商均可见（服务商名下寄存仓代发）；供货报价仅品牌商 / 供应商 */
            const children = menu.children?.filter(child =>
              (!child.serviceOnly || partner?.types.includes('service'))
              && (!child.supplyOnly || partner?.types.includes('brand') || partner?.types.includes('supplier'))
              && (!child.supplyAll || partner?.types.includes('brand') || partner?.types.includes('supplier') || partner?.types.includes('service')));
            const hasChildren = !!(children && children.length > 0);
            const isOpen = hasChildren && expandedKeys.includes(menu.key);
            return (
              <div key={menu.key}>
                <button
                  className={`pk-nav-item${isActive ? ' active' : ''}`}
                  onClick={() => {
                    if (hasChildren) {
                      setExpandedKeys(prev => (prev.includes(menu.key) ? prev.filter(k => k !== menu.key) : [...prev, menu.key]));
                      navigate(children![0]?.path ?? menu.path);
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
                    {children!.map(child => (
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

        {/* 底部：合作商名称及编号 + 用户 */}
        <div className="pk-side-foot">
          {partner && (
            <div className="pk-partner-block" title={partner.name}>
              <div className="pk-partner-name">{partner.name}</div>
              <div className="pk-partner-code mono">{partner.shortName?.trim() || '—'} · {partner.code ?? '—'}</div>
            </div>
          )}
          <div className="pk-user">
            <div className="pk-avatar">{auth.name.charAt(0)}</div>
            <div className="pk-user-text">
              <div className="pk-user-name">{auth.name}</div>
              <div className="pk-user-role">{auth.role === 'operator' ? '操作员账号' : '合作商管理员'}</div>
            </div>
            <button className="pk-icon-btn" onClick={handleLogout} title="退出登录">
              <svg viewBox="0 0 16 16" fill="none"><path d="M6 14H3.5A1.5 1.5 0 012 12.5v-9A1.5 1.5 0 013.5 2H6M10.5 11l3-3-3-3M13.5 8H6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </div>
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

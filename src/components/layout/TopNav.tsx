import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../../stores/appStore';
import { TOPNAV_TABS, MODULE_HOME_PATH } from '../../data/modules';
import { ModuleKey } from '../../types';
import BrandLogo from '../common/BrandLogo';
import { TERMINAL_SWITCH_LIST, type TerminalDef } from '../../data/terminals';
import { useAuthStore } from '../../stores/authStore';
import { openWithSso } from '../../services/terminalSso';

/** 终端切换按钮图标（与合作商/自营/客户三端一一对应） */
const TERMINAL_ICONS: Record<string, React.ReactNode> = {
  partner: (
    <svg viewBox="0 0 16 16" fill="none" style={{ width: 13, height: 13 }}>
      <path d="M2 3h12v9H2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
      <path d="M2 6h12M5.5 6v6" stroke="currentColor" strokeWidth="1.2"/>
    </svg>
  ),
  selfop: (
    <svg viewBox="0 0 16 16" fill="none" style={{ width: 13, height: 13 }}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="1.3"/>
      <path d="M5 8l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  customer: (
    <svg viewBox="0 0 16 16" fill="none" style={{ width: 13, height: 13 }}>
      <circle cx="6.5" cy="5.5" r="2.6" stroke="currentColor" strokeWidth="1.3"/>
      <path d="M2.5 13a4 4 0 018 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
      <circle cx="12.5" cy="10" r="1.6" stroke="currentColor" strokeWidth="1.2"/>
      <path d="M14 11.5l1.5 1.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
    </svg>
  ),
};

/** 一级菜单间距档位：浏览器变窄时先逐步收缩内边距与间距（间距最小 4px、最大 6px），最小档仍放不下再折叠进「更多」 */
const NAV_DENSITIES = [
  { pad: 20, gap: 6 },
  { pad: 16, gap: 6 },
  { pad: 12, gap: 5 },
  { pad: 9, gap: 5 },
  { pad: 6, gap: 4 },
];

/** 顶部导航栏 */
export default function TopNav() {
  const navigate = useNavigate();
  const currentModule = useAppStore((s) => s.currentModule);
  const switchModule = useAppStore((s) => s.switchModule);
  /** 全部一级菜单 */
  const navTabs = TOPNAV_TABS;
  const tabsRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  /** 可见模块 Tab 数量（空间不足时后面的折叠进「更多」） */
  const [visibleCount, setVisibleCount] = useState(navTabs.length);
  /** 当前间距档位 */
  const [density, setDensity] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  /** 当前登录用户（右上角头像与用户菜单） */
  const user = useAuthStore((s) => s.session?.user);

  const densityStyle = {
    '--topnav-tab-pad-x': `${NAV_DENSITIES[density].pad}px`,
    '--topnav-tab-gap': `${NAV_DENSITIES[density].gap}px`,
  } as React.CSSProperties;

  /** 用隐藏镜像测量每个 Tab 的自然宽度：先逐档收缩间距，最小档仍放不下再计算折叠数量 */
  useLayoutEffect(() => {
    const nav = tabsRef.current;
    const mirror = measureRef.current;
    if (!nav || !mirror) return;
    const measure = () => {
      const tabs = Array.from(mirror.querySelectorAll<HTMLElement>('.topnav-tab'));
      if (tabs.length === 0) return;
      const available = nav.clientWidth;
      let chosen = NAV_DENSITIES[NAV_DENSITIES.length - 1];
      let widths: number[] = [];
      for (const lv of NAV_DENSITIES) {
        mirror.style.setProperty('--topnav-tab-pad-x', `${lv.pad}px`);
        const ws = tabs.map((el) => el.getBoundingClientRect().width);
        const total = ws.reduce((s, w) => s + w, 0) + lv.gap * (ws.length - 1);
        if (total <= available) {
          chosen = lv;
          widths = ws;
          break;
        }
      }
      if (widths.length === 0) {
        mirror.style.setProperty('--topnav-tab-pad-x', `${chosen.pad}px`);
        widths = tabs.map((el) => el.getBoundingClientRect().width);
      }
      setDensity(NAV_DENSITIES.indexOf(chosen));

      /** 最小档仍放不下：后面的收进「更多」 */
      const moreWidth = chosen.pad * 2 + 64;
      let used = 0;
      let count = 0;
      for (let i = 0; i < widths.length; i += 1) {
        const add = widths[i] + (i > 0 ? chosen.gap : 0);
        const needMore = i < widths.length - 1;
        if (used + add + (needMore ? moreWidth + chosen.gap : 0) <= available) {
          used += add;
          count += 1;
        } else {
          break;
        }
      }
      setVisibleCount(Math.max(1, Math.min(widths.length, count)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [navTabs.length]);

  /** 点击外部 / Esc 关闭下拉 */
  useEffect(() => {
    if (!moreOpen && !terminalOpen && !userOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (moreOpen && !moreRef.current?.contains(t)) setMoreOpen(false);
      if (terminalOpen && !terminalRef.current?.contains(t)) setTerminalOpen(false);
      if (userOpen && !userRef.current?.contains(t)) setUserOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMoreOpen(false); setTerminalOpen(false); setUserOpen(false); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen, terminalOpen, userOpen]);

  const handleTabClick = (key: ModuleKey) => {
    switchModule(key);
    navigate(MODULE_HOME_PATH[key]);
    setMoreOpen(false);
  };

  /** 工作台入口：点击后在新标签页打开对应终端；被浏览器 / 预览器拦截时回退为当前页跳转 */
  const openTerminal = (terminal: TerminalDef) => {
    setTerminalOpen(false);
    // 自营工作台：带着后台登录态（单点登录票据）打开登录页由票据接管直接进入，并保留 opener 供「返回管理后台」切回本页
    if (terminal.key === 'selfop') {
      if (!openWithSso(terminal.loginPath)) navigate(terminal.loginPath);
      return;
    }
    const win = window.open(terminal.loginPath, '_blank');
    if (win) {
      win.opener = null;
      return;
    }
    navigate(terminal.loginPath);
  };

  /** 退出登录：清除会话并回到登录页 */
  const handleLogout = () => {
    setUserOpen(false);
    useAuthStore.getState().signOut();
    navigate('/login', { replace: true });
  };

  const visibleTabs = navTabs.slice(0, visibleCount);
  const hiddenTabs = navTabs.slice(visibleCount);
  const activeHidden = hiddenTabs.some((t) => t.key === currentModule);

  return (
    <header className="topnav">
      {/* 品牌 */}
      <div className="topnav-brand">
        <BrandLogo className="topnav-brand-icon" />
        <span className="topnav-brand-text">淡茶半盏</span>
      </div>

      {/* 模块 Tab（空间不足时后面的收进「更多」） */}
      <nav className="topnav-tabs" ref={tabsRef} style={densityStyle}>
        {visibleTabs.map((tab) => (
          <button
            key={tab.key}
            className={`topnav-tab ${currentModule === tab.key ? 'active' : ''}`}
            onClick={() => handleTabClick(tab.key)}
          >
            {tab.label}
          </button>
        ))}
        {hiddenTabs.length > 0 && (
          <div className="topnav-more-wrap" ref={moreRef}>
            <button
              className={`topnav-tab topnav-more-btn ${activeHidden ? 'active' : ''}`}
              onClick={() => setMoreOpen((v) => !v)}
              title="展开更多一级菜单"
            >
              更多
              <svg viewBox="0 0 12 12" fill="none" style={{ width: 10, height: 10, transform: moreOpen ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}>
                <path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
            {moreOpen && (
              <div className="topnav-more-menu">
                {hiddenTabs.map((tab) => (
                  <button
                    key={tab.key}
                    className={`topnav-more-item ${currentModule === tab.key ? 'active' : ''}`}
                    onClick={() => handleTabClick(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* 右侧工具栏 */}
      <div className="topnav-right">
        <div className="topnav-search">
          <svg className="topnav-search-icon" viewBox="0 0 16 16" fill="none">
            <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.3"/>
            <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
          </svg>
          <input type="text" className="topnav-search-input" placeholder="搜索订单、商品、客户..." />
        </div>
        <button className="topnav-icon-btn" title="通知">
          <svg viewBox="0 0 20 20" fill="none">
            <path d="M10 2a5 5 0 015 5v3l2 2H3l2-2V7a5 5 0 015-5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
            <path d="M8 15a2 2 0 004 0" stroke="currentColor" strokeWidth="1.3"/>
          </svg>
          <span className="notification-dot"></span>
        </button>
        {/* 终端入口：自营工作台 / 合作商工作台 / 客户采买平台 */}
        <div className="topnav-terminal-wrap" ref={terminalRef}>
          <button
            className="topnav-terminal-btn"
            onClick={() => setTerminalOpen((v) => !v)}
            title="切换工作台入口"
          >
            <svg viewBox="0 0 16 16" fill="none" style={{ width: 13, height: 13 }}>
              <rect x="2" y="2.5" width="12" height="4" rx="1" stroke="currentColor" strokeWidth="1.2"/>
              <rect x="2" y="8.5" width="12" height="4" rx="1" stroke="currentColor" strokeWidth="1.2"/>
            </svg>
            工作台入口
            <svg viewBox="0 0 12 12" fill="none" style={{ width: 10, height: 10, transform: terminalOpen ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}>
              <path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          {terminalOpen && (
            <div className="topnav-terminal-menu">
              {TERMINAL_SWITCH_LIST.map((t) => (
                <button
                  key={t.key}
                  className="topnav-terminal-item"
                  onClick={() => openTerminal(t)}
                  title={t.name}
                >
                  {TERMINAL_ICONS[t.key]}
                  <span className="topnav-terminal-item-name">{t.name}</span>
                  <span className="topnav-terminal-item-short">{t.short}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {/* 当前登录用户：点击展开账号信息与退出登录 */}
        <div className="topnav-user-wrap" ref={userRef}>
          <button
            className="topnav-avatar"
            title={user ? `${user.name}（${user.role}）` : undefined}
            aria-label="账号菜单"
            aria-expanded={userOpen}
            onClick={() => setUserOpen((v) => !v)}
          >
            {user?.name.charAt(0) ?? ''}
          </button>
          {userOpen && user && (
            <div className="topnav-terminal-menu topnav-user-menu">
              <div className="topnav-user-head">
                <div className="topnav-user-name">{user.name}</div>
                <div className="topnav-user-meta">{user.role} · {user.department} · @{user.username}</div>
              </div>
              <button className="topnav-terminal-item topnav-user-logout" onClick={handleLogout}>
                <svg viewBox="0 0 16 16" fill="none" style={{ width: 14, height: 14 }}>
                  <path d="M6.5 2.5H3.5v11h3M10 5l3 3-3 3M13 8H6.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <span className="topnav-terminal-item-name">退出登录</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 隐藏镜像：仅用于测量每个 Tab 的自然宽度 */}
      <div className="topnav-measure" ref={measureRef} aria-hidden="true" style={densityStyle}>
        {navTabs.map((tab) => (
          <button key={tab.key} className="topnav-tab">
            {tab.label}
          </button>
        ))}
      </div>

      {/* 模块色指示条 */}
      <div className="topnav-module-indicator"></div>
    </header>
  );
}

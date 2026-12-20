import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import BrandLogo from '../../components/common/BrandLogo';
import CaptchaImage from '../../components/common/CaptchaImage';
import { LoginCarousel, LoginTitleRow, type LoginSlide } from '../../components/common/LoginKit';
import { authApi, AuthApiError, lockStateOf, type CaptchaChallenge } from '../../services/authApi';
import { useAuthStore } from '../../stores/authStore';
import { useAppStore } from '../../stores/appStore';
import { useLockCountdown } from '../../hooks/useLockCountdown';
import { TERMINALS } from '../../data/terminals';
import './login.css';

const REMEMBERED_KEY = 'dacha-admin-remembered';

/** 左侧品牌轮播内容 */
const SLIDES: LoginSlide[] = [
  {
    eyebrow: 'ADMIN CONSOLE',
    title: ['一屏总览', '全局在握'],
    desc: '淡茶半盏管理后台。采购、销售、仓储、财务与统计在同一处协同，订单流转、库存变动与经营数据统一处理，让每一笔生意都有迹可循。',
    stats: ['11 个一级模块', '一体化作业台'],
  },
  {
    eyebrow: 'ORDER FLOW',
    title: ['订单流转', '有迹可循'],
    desc: '销售履约、分发比单与采购交付全链路打通，从下单、接单到发货妥投，每一步状态与时间清晰可见。',
    stats: ['履约全程可追溯', '比单定标透明'],
  },
  {
    eyebrow: 'INVENTORY',
    title: ['库存变动', '实时可见'],
    desc: '入库、出库、调拨与盘点同步更新，多仓库存一目了然，低于安全库存即时预警。',
    stats: ['多仓统一管理', '库存即时预警'],
  },
  {
    eyebrow: 'INSIGHT',
    title: ['经营数据', '一目了然'],
    desc: '销售、采购、库存与财务多维度统计，同比环比趋势随时掌握，为经营决策提供依据。',
    stats: ['多维经营统计', '同比环比分析'],
  },
];
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** 管理后台登录页：左侧品牌视觉 + 右侧登录表单（版式与合作商登录页一致，配色为翡翠绿） */
export default function AdminLogin() {
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const session = useAuthStore((s) => s.session);
  const signIn = useAuthStore((s) => s.signIn);

  const [username, setUsername] = useState(() => localStorage.getItem(REMEMBERED_KEY) ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(() => localStorage.getItem(REMEMBERED_KEY) !== null);
  const [challenge, setChallenge] = useState<CaptchaChallenge>({ id: '', code: '' });
  const [captchaText, setCaptchaText] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0);

  useEffect(() => {
    document.title = TERMINALS.admin.docTitle;
    document.body.dataset.module = 'dashboard';
    return () => {
      document.body.dataset.module = useAppStore.getState().currentModule;
    };
  }, []);

  // 会话超时被动退出后的提示（展示一次后清除）
  useEffect(() => {
    if (useAuthStore.getState().logoutReason === 'timeout') setInfo('登录已超时，已自动退出，请重新登录');
    useAuthStore.setState({ logoutReason: null });
  }, []);

  const refreshCaptcha = useCallback(async () => {
    const next = await authApi.issueCaptcha();
    setChallenge(next);
    setCaptchaText('');
  }, []);

  useEffect(() => {
    void refreshCaptcha();
  }, [refreshCaptcha]);

  // 账号锁定倒计时：到期后恢复可登录并更换验证码
  const lockedRemain = useLockCountdown(lockedUntil, setLockedUntil, refreshCaptcha);

  /** 仅允许站内相对路径，防止跳转到外部站点 */
  const redirect = search.get('redirect') ?? '';
  const redirectSafe = redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/login')
    ? redirect
    : '/dashboard';

  if (session) return <Navigate to="/dashboard" replace />;

  const checkLock = () => {
    const until = lockStateOf(username).lockedUntil;
    if (until > Date.now()) {
      setError('');
      setLockedUntil(until);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading || lockedRemain > 0) return;
    const uname = username.trim();
    if (!uname) return setError('请输入账号');
    if (!password) return setError('请输入密码');
    if (!captchaText.trim()) return setError('请输入验证码');
    setError('');
    setLoading(true);
    try {
      const result = await authApi.login({ username: uname, password, captchaId: challenge.id, captchaText });
      // 仅记住账号用于回填，密码不落盘
      if (remember) localStorage.setItem(REMEMBERED_KEY, uname);
      else localStorage.removeItem(REMEMBERED_KEY);
      signIn(result, remember);
      navigate(redirectSafe, { replace: true });
    } catch (err) {
      if (err instanceof AuthApiError) {
        setError(err.message);
        if (err.code === 'ACCOUNT_LOCKED') setLockedUntil(Date.now() + err.retryAfterSec * 1000);
      } else {
        setError('登录失败，请稍后重试');
      }
      setPassword('');
      void refreshCaptcha();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="al-login">
      {/* 左侧品牌视觉 */}
      <div className="al-login-side">
        <svg className="al-login-leaf" viewBox="0 0 200 200" fill="none" style={{ width: 520, height: 520, right: -120, top: -120, opacity: 0.07 }}>
          <path d="M100 20C60 55 40 90 40 120a60 60 0 00120 0c0-30-20-65-40-100z" stroke="#fff" strokeWidth="2.5" />
          <path d="M100 55c-20 20-35 42-35 62a35 35 0 0070 0c0-20-15-42-35-62z" stroke="#fff" strokeWidth="2.5" />
        </svg>
        <svg className="al-login-leaf" viewBox="0 0 200 200" fill="none" style={{ width: 380, height: 380, left: -100, bottom: -100, opacity: 0.05 }}>
          <path d="M100 20C60 55 40 90 40 120a60 60 0 00120 0c0-30-20-65-40-100z" stroke="#fff" strokeWidth="2.5" />
        </svg>

        <div className="al-login-brand">
          <div className="al-login-brand-mark"><BrandLogo /></div>
          <div>
            <div className="al-login-brand-name">淡茶半盏</div>
            <div className="al-login-brand-sub">DANCHA BANZHAN</div>
          </div>
        </div>

        <LoginCarousel slides={SLIDES} />

        <div className="al-login-feats">
          <div className="al-login-feat">
            <div className="al-login-feat-t">全链路订单</div>
            <div className="al-login-feat-d">销售履约、分发比单与采购交付一体流转</div>
          </div>
          <div className="al-login-feat">
            <div className="al-login-feat-t">库存与仓储</div>
            <div className="al-login-feat-d">入库、出库、调拨与预警实时可见</div>
          </div>
          <div className="al-login-feat">
            <div className="al-login-feat-t">经营数据</div>
            <div className="al-login-feat-d">销售、采购、财务多维度统计</div>
          </div>
        </div>
      </div>

      {/* 右侧登录表单 */}
      <div className="al-login-main">
        <form className="al-login-form" onSubmit={handleSubmit} noValidate>
          <LoginTitleRow title="欢迎登录" kind="admin" label="供应链管理后台" />
          <div className="al-login-form-sub">登录管理后台，处理采购、销售、仓储、财务等日常事务</div>

          <div className="al-login-field">
            <label className="al-login-label" htmlFor="al-username">账号</label>
            <input
              id="al-username"
              className="al-login-input"
              placeholder="请输入账号"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(e) => { setUsername(e.target.value); setError(''); }}
              onBlur={checkLock}
            />
          </div>

          <div className="al-login-field">
            <label className="al-login-label" htmlFor="al-password">密码</label>
            <div className="al-login-input-wrap">
              <input
                id="al-password"
                className="al-login-input"
                type={showPassword ? 'text' : 'password'}
                placeholder="请输入密码"
                autoComplete="current-password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
              />
              <button
                type="button"
                className="al-login-eye"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                title={showPassword ? '隐藏密码' : '显示密码'}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? (
                  <svg viewBox="0 0 20 20" fill="none"><path d="M3 3l14 14M10 6.5a7 7 0 017 3.5 10 10 0 01-2.3 2.7M6.2 7.1A9.6 9.6 0 003 10a7 7 0 007 3.5 6.6 6.6 0 003-.7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
                ) : (
                  <svg viewBox="0 0 20 20" fill="none"><path d="M3 10a7 7 0 0114 0 7 7 0 01-14 0z" stroke="currentColor" strokeWidth="1.4"/><circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.4"/></svg>
                )}
              </button>
            </div>
          </div>

          <div className="al-login-field">
            <label className="al-login-label" htmlFor="al-captcha">验证码</label>
            <div className="al-login-captcha">
              <input
                id="al-captcha"
                className="al-login-input"
                placeholder="请输入右侧字符"
                autoComplete="off"
                maxLength={4}
                value={captchaText}
                onChange={(e) => { setCaptchaText(e.target.value); setError(''); }}
              />
              <CaptchaImage code={challenge.code} onRefresh={() => void refreshCaptcha()} className="al-captcha-img" />
            </div>
          </div>

          <label className="al-login-remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            记住密码（7 天内免登录）
          </label>

          {info && <div className="al-login-info" role="status">{info}</div>}
          {error && <div className="al-login-error" role="alert">{error}</div>}

          <button
            className={`al-login-btn${lockedRemain > 0 ? ' al-login-btn-locked' : ''}`}
            type="submit"
            disabled={loading || lockedRemain > 0}
          >
            {loading ? '登录中…' : lockedRemain > 0 ? `账号已锁定，请在 ${mmss(lockedRemain)} 后重试` : '登 录'}
          </button>

          <div className="al-login-demo">演示账号 <b>admin</b>　密码 <b>123456</b></div>

          <button type="button" className="al-login-link" onClick={() => navigate('/partner/login')}>
            合作商工作台登录 →
          </button>
          <button type="button" className="al-login-link" onClick={() => navigate('/customer/login')}>
            客户采买平台登录 →
          </button>
        </form>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import BrandLogo from '../../components/common/BrandLogo';
import CaptchaImage from '../../components/common/CaptchaImage';
import { LoginCarousel, LoginTitleRow, type LoginSlide } from '../../components/common/LoginKit';
import { authApi, AuthApiError, lockStateOf, type CaptchaChallenge } from '../../services/authApi';
import { useAuthStore } from '../../stores/authStore';
import { useAppStore } from '../../stores/appStore';
import { useLockCountdown } from '../../hooks/useLockCountdown';
import { setTerminalDocTitle, TERMINALS } from '../../data/terminals';
import '../partner/partner.css';
import './selfop.css';

const REMEMBERED_KEY = 'dacha-selfop-remembered';
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** 左侧工作台特色轮播内容 */
const SLIDES: LoginSlide[] = [
  {
    eyebrow: 'SELF-OP WORKBENCH',
    title: ['自营履约', '一站完成'],
    desc: '自营业务专属工作终端。从接单、出库发货、以销定采到采购入仓、付款结算，自营订单涉及的全链路操作都能在工作台内从前到后办理。',
    stats: ['自营全链路', '订单到结算一站式'],
  },
  {
    eyebrow: 'ORDER FULFILLMENT',
    title: ['订单处理', '出库直发'],
    desc: '自营订单在线接单，按待安排数量出库发货或发起以销定采；跨仓分配、拣货实拣、物流妥投与退货处理一应俱全。',
    stats: ['出库 / 以销定采双路径', '多仓分配与拣货'],
  },
  {
    eyebrow: 'PURCHASE & INBOUND',
    title: ['以销定采', '入仓确认'],
    desc: '整箱采购、尾货去向、寄存并代发按计划执行；采购收货、差异处理、寄存入库与直发确认同步确认应付。',
    stats: ['整箱 / 尾货 / 寄存', '入仓即确认应付'],
  },
  {
    eyebrow: 'CLEAR SETTLEMENT',
    title: ['对账付款', '清晰可查'],
    desc: '采购对账结算、预付款与付款登记、收票与办结在同一工作台完成；结算进度与库存查询实时可见。',
    stats: ['先款后货 / 账期结算', '收票付款全程留痕'],
  },
];

/** 自营工作台登录页：参照合作商工作台（左侧品牌视觉 + 右侧极简表单）；凭管理后台账号直接登录，也支持从管理后台单点进入 */
export default function SelfopLogin() {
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
    setTerminalDocTitle('selfop');
    document.body.dataset.module = TERMINALS.selfop.themeModule;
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

  /** 仅允许站内自营工作台路径，防止跳转到外部站点或登录页自身 */
  const redirect = search.get('redirect') ?? '';
  const redirectSafe = redirect.startsWith('/selfop') && !redirect.startsWith('//') && !redirect.startsWith('/selfop/login')
    ? redirect
    : '/selfop/dashboard';

  if (session) return <Navigate to={redirectSafe} replace />;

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
    <div className="pk-login selfop-login">
      {/* 左侧品牌视觉 */}
      <div className="pk-login-side">
        {/* 背景茶叶装饰 */}
        <svg className="pk-login-leaf" viewBox="0 0 200 200" fill="none" style={{ width: 520, height: 520, right: -120, top: -120, opacity: 0.07 }}>
          <path d="M100 20C60 55 40 90 40 120a60 60 0 00120 0c0-30-20-65-40-100z" stroke="#fff" strokeWidth="2.5" />
          <path d="M100 55c-20 20-35 42-35 62a35 35 0 0070 0c0-20-15-42-35-62z" stroke="#fff" strokeWidth="2.5" />
        </svg>
        <svg className="pk-login-leaf" viewBox="0 0 200 200" fill="none" style={{ width: 380, height: 380, left: -100, bottom: -100, opacity: 0.05 }}>
          <path d="M100 20C60 55 40 90 40 120a60 60 0 00120 0c0-30-20-65-40-100z" stroke="#fff" strokeWidth="2.5" />
        </svg>

        {/* 品牌 */}
        <div className="pk-login-brand">
          <div className="pk-login-brand-mark"><BrandLogo /></div>
          <div>
            <div className="pk-login-brand-name">淡茶半盏</div>
            <div className="pk-login-brand-sub">DANCHA BANZHAN</div>
          </div>
        </div>

        {/* 主视觉：工作台特色轮播 */}
        <LoginCarousel slides={SLIDES} />

        {/* 底部特性 */}
        <div className="pk-login-feats">
          <div className="pk-login-feat">
            <div className="pk-login-feat-t">自营履约</div>
            <div className="pk-login-feat-d">接单、出库、以销定采与退货全链路办理</div>
          </div>
          <div className="pk-login-feat">
            <div className="pk-login-feat-t">采购入仓</div>
            <div className="pk-login-feat-d">采购订单、收货验收、直发确认与寄存入库</div>
          </div>
          <div className="pk-login-feat">
            <div className="pk-login-feat-t">对账付款</div>
            <div className="pk-login-feat-d">采购结算、付款登记、收票与办结清晰可查</div>
          </div>
        </div>
      </div>

      {/* 右侧登录表单 */}
      <div className="pk-login-main">
        <form className="pk-login-form" onSubmit={handleSubmit} noValidate>
          <LoginTitleRow title="欢迎登录" kind="selfop" label="自营工作台" />
          <div className="pk-login-form-sub">登录自营工作台，处理自营订单、出库发货、以销定采与采购结算事务</div>

          <div className="pk-login-field">
            <label className="pk-login-label" htmlFor="selfop-username">账号</label>
            <input
              id="selfop-username"
              className="pk-login-input"
              placeholder="请输入账号"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={e => { setUsername(e.target.value); setError(''); }}
              onBlur={checkLock}
            />
          </div>
          <div className="pk-login-field">
            <label className="pk-login-label" htmlFor="selfop-password">密码</label>
            <div className="pk-login-input-wrap">
              <input
                id="selfop-password"
                className="pk-login-input"
                type={showPassword ? 'text' : 'password'}
                placeholder="请输入密码"
                autoComplete="current-password"
                value={password}
                onChange={e => { setPassword(e.target.value); setError(''); }}
              />
              <button
                type="button"
                className="pk-login-eye"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                title={showPassword ? '隐藏密码' : '显示密码'}
                onClick={() => setShowPassword(v => !v)}
              >
                {showPassword ? (
                  <svg viewBox="0 0 20 20" fill="none"><path d="M3 3l14 14M10 6.5a7 7 0 017 3.5 10 10 0 01-2.3 2.7M6.2 7.1A9.6 9.6 0 003 10a7 7 0 007 3.5 6.6 6.6 0 003-.7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                ) : (
                  <svg viewBox="0 0 20 20" fill="none"><path d="M3 10a7 7 0 0114 0 7 7 0 01-14 0z" stroke="currentColor" strokeWidth="1.4" /><circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.4" /></svg>
                )}
              </button>
            </div>
          </div>
          <div className="pk-login-field">
            <label className="pk-login-label" htmlFor="selfop-captcha">验证码</label>
            <div className="pk-login-captcha">
              <input
                id="selfop-captcha"
                className="pk-login-input"
                placeholder="请输入右侧字符"
                autoComplete="off"
                maxLength={4}
                value={captchaText}
                onChange={e => { setCaptchaText(e.target.value); setError(''); }}
              />
              <CaptchaImage code={challenge.code} onRefresh={refreshCaptcha} className="pk-captcha-img" />
            </div>
          </div>

          <label className="pk-login-remember">
            <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
            记住密码（7 天内免登录）
          </label>

          {info && <div className="pk-login-info" role="status">{info}</div>}
          {error && <div className="pk-login-error" role="alert">{error}</div>}

          <button
            className={`pk-login-btn${lockedRemain > 0 ? ' pk-login-btn-locked' : ''}`}
            type="submit"
            disabled={loading || lockedRemain > 0}
            style={{ marginTop: error || info ? 0 : 8 }}
          >
            {loading ? '登录中…' : lockedRemain > 0 ? `账号已锁定，请在 ${mmss(lockedRemain)} 后重试` : '登 录'}
          </button>

          <div className="pk-login-demo">演示账号 <b>admin</b>　密码 <b>123456</b>（与后台账号通用）</div>

          <button type="button" className="pk-login-back" onClick={() => navigate('/login')}>
            ← 返回平台主系统
          </button>
        </form>
      </div>
    </div>
  );
}

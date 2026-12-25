import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { setPartnerAuth, TeaLeafMark } from './PartnerLayout';
import { useSupplierStore, getTerminalAccounts } from '../../stores/supplierStore';
import { captchaMatches, createLoginLimiter, generateCaptcha, type CaptchaChallenge } from '../../services/loginGuard';
import { useLockCountdown } from '../../hooks/useLockCountdown';
import CaptchaImage from '../../components/common/CaptchaImage';
import { LoginCarousel, LoginTitleRow, type LoginSlide } from '../../components/common/LoginKit';
import './partner.css';

const today = () => new Date().toISOString().slice(0, 10);

/** 左侧工作台特色轮播内容 */
const SLIDES: LoginSlide[] = [
  {
    eyebrow: 'PARTNER PORTAL',
    title: ['携手同行', '茶香致远'],
    desc: '合作商专属工作终端。承接平台订单分发，经营本地客户关系，报备商机与商品，按月清晰结算，与淡茶半盏共同服务每一位爱茶之人。',
    stats: ['专属工作终端', '供应商与服务商双身份'],
  },
  {
    eyebrow: 'ORDER FULFILLMENT',
    title: ['订单履约', '一键处理'],
    desc: '承接指定、报备与比单分发的订单，在线报名、接单、发货并确认妥投，直送客户与入库两种配送方式灵活选择。',
    stats: ['直送 / 入库双配送', '接单发货在线办理'],
  },
  {
    eyebrow: 'CUSTOMER MARKETING',
    title: ['客户营销', '价差清晰'],
    desc: '经营本地客户池，维护客户关系；可下单商品与价差空间一目了然，生意机会随手可得。',
    stats: ['本地客户池', '商品价差透明'],
  },
  {
    eyebrow: 'CLEAR SETTLEMENT',
    title: ['按月对账', '清晰结算'],
    desc: '发货订单按月汇总生成对账单，费用明细逐笔可查，在线确认对账，结算进度实时可见。',
    stats: ['按月汇总对账', '费用明细可查'],
  },
];

const REMEMBERED_KEY = 'dacha-partner-remembered';
/** 连续密码错误上限与锁定时长（与管理后台登录一致） */
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const limiter = createLoginLimiter('dacha-partner-login-fails', LOGIN_MAX_FAILS, LOGIN_LOCK_MS);

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** 合作商终端登录页：左侧品牌视觉 + 右侧极简表单（验证码、记住密码、失败限次锁定） */
export default function PartnerLogin() {
  const navigate = useNavigate();
  useEffect(() => { document.title = '淡茶半盏 — 合作商工作台'; }, []);

  const [username, setUsername] = useState(() => localStorage.getItem(REMEMBERED_KEY) ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(() => localStorage.getItem(REMEMBERED_KEY) !== null);
  const [challenge, setChallenge] = useState<CaptchaChallenge>(() => generateCaptcha());
  const [captchaText, setCaptchaText] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0);

  const refreshCaptcha = useCallback(() => {
    setChallenge(generateCaptcha());
    setCaptchaText('');
  }, []);

  // 账号锁定倒计时：到期后恢复可登录并更换验证码
  const lockedRemain = useLockCountdown(lockedUntil, setLockedUntil, refreshCaptcha);

  const checkLock = () => {
    const until = limiter.stateOf(username).lockedUntil;
    if (until > Date.now()) {
      setError('');
      setLockedUntil(until);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading || lockedRemain > 0) return;
    const uname = username.trim();
    if (!uname || !password.trim()) return setError('请输入账号和密码');
    if (!captchaText.trim()) return setError('请输入验证码');
    const lock = limiter.stateOf(uname);
    if (lock.lockedUntil > Date.now()) {
      setError(`密码连续错误 ${LOGIN_MAX_FAILS} 次，账号已锁定，请 ${mmss(Math.ceil((lock.lockedUntil - Date.now()) / 1000))} 后重试`);
      setLockedUntil(lock.lockedUntil);
      return;
    }
    // 验证码一次性校验：无论对错都作废，需重新获取
    const captchaOk = captchaMatches(challenge, captchaText);
    refreshCaptcha();
    if (!captchaOk) return setError('验证码错误，请重新输入');
    setError('');
    setLoading(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (!navigator.onLine) return setError('网络连接异常，请检查网络后重试');
      // 遍历开通终端的账号列表（管理员 + 操作员）匹配登录
      let matchedSupplier = null;
      let matchedAccount = null;
      for (const s of useSupplierStore.getState().suppliers) {
        if (!s.terminal.enabled) continue;
        const acc = getTerminalAccounts(s.terminal).find(a => a.username === uname);
        if (acc) { matchedSupplier = s; matchedAccount = acc; break; }
      }
      if (!matchedAccount) {
        limiter.recordFail(uname);
        return setError('账号不存在，请确认终端已开通且账号正确');
      }
      if (matchedAccount.status !== 'active') {
        return setError('该账号已停用，请联系管理员启用');
      }
      if (matchedAccount.password && password.trim() !== matchedAccount.password) {
        const next = limiter.recordFail(uname);
        if (next.lockedUntil) {
          setLockedUntil(next.lockedUntil);
          return setError(`密码连续错误 ${LOGIN_MAX_FAILS} 次，账号已锁定，请 15 分钟后再试`);
        }
        return setError(`账号或密码错误，再错 ${LOGIN_MAX_FAILS - next.count} 次将锁定 15 分钟`);
      }
      limiter.clear(uname);
      const displayName = matchedAccount.name || matchedSupplier?.contactPerson || '合作商';
      // 登录成功：回写该账号「最近登录」日期（与管理端「终端管理」Tab 联动展示）
      if (matchedSupplier && matchedAccount.lastLogin !== today()) {
        useSupplierStore.getState().updateTerminalAccounts(
          matchedSupplier.id,
          getTerminalAccounts(matchedSupplier.terminal).map(a =>
            a.id === matchedAccount.id ? { ...a, lastLogin: today() } : a),
        );
      }
      // 仅记住账号用于回填，密码不落盘
      if (remember) localStorage.setItem(REMEMBERED_KEY, uname);
      else localStorage.removeItem(REMEMBERED_KEY);
      setPartnerAuth({
        username: uname,
        name: displayName,
        supplierId: matchedSupplier?.id,
        role: matchedAccount.role,
        accountId: matchedAccount.id,
      }, remember);
      navigate('/partner/dashboard');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pk-login">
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
          <div className="pk-login-brand-mark"><TeaLeafMark /></div>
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
            <div className="pk-login-feat-t">订单履约</div>
            <div className="pk-login-feat-d">直送 / 入库双配送，供应商与服务商双模式</div>
          </div>
          <div className="pk-login-feat">
            <div className="pk-login-feat-t">客户营销</div>
            <div className="pk-login-feat-d">可下单商品与价差空间一目了然</div>
          </div>
          <div className="pk-login-feat">
            <div className="pk-login-feat-t">清晰结算</div>
            <div className="pk-login-feat-d">发货订单按月汇总，费用透明</div>
          </div>
        </div>
      </div>

      {/* 右侧登录表单 */}
      <div className="pk-login-main">
        <form className="pk-login-form" onSubmit={handleSubmit} noValidate>
          <LoginTitleRow title="欢迎登录" kind="partner" label="合作商工作台" />
          <div className="pk-login-form-sub">登录合作商工作台，处理订单、报价、比单与结算事务</div>

          <div className="pk-login-field">
            <label className="pk-login-label" htmlFor="pk-username">账号</label>
            <input
              id="pk-username"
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
            <label className="pk-login-label" htmlFor="pk-password">密码</label>
            <div className="pk-login-input-wrap">
              <input
                id="pk-password"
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
                  <svg viewBox="0 0 20 20" fill="none"><path d="M3 3l14 14M10 6.5a7 7 0 017 3.5 10 10 0 01-2.3 2.7M6.2 7.1A9.6 9.6 0 003 10a7 7 0 007 3.5 6.6 6.6 0 003-.7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
                ) : (
                  <svg viewBox="0 0 20 20" fill="none"><path d="M3 10a7 7 0 0114 0 7 7 0 01-14 0z" stroke="currentColor" strokeWidth="1.4"/><circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.4"/></svg>
                )}
              </button>
            </div>
          </div>
          <div className="pk-login-field">
            <label className="pk-login-label" htmlFor="pk-captcha">验证码</label>
            <div className="pk-login-captcha">
              <input
                id="pk-captcha"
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

          {error && <div className="pk-login-error" role="alert">{error}</div>}

          <button
            className={`pk-login-btn${lockedRemain > 0 ? ' pk-login-btn-locked' : ''}`}
            type="submit"
            disabled={loading || lockedRemain > 0}
            style={{ marginTop: error ? 0 : 8 }}
          >
            {loading ? '登录中…' : lockedRemain > 0 ? `账号已锁定，请在 ${mmss(lockedRemain)} 后重试` : '登 录'}
          </button>

          <div className="pk-login-demo">演示账号 <b>admin</b>　密码 <b>123456</b></div>

          <button type="button" className="pk-login-back" style={{ color: '#01795D', fontWeight: 600, fontSize: 13 }} onClick={() => navigate('/partner/register')}>
            还没有账号？立即注册入驻 →
          </button>

          <button type="button" className="pk-login-back" onClick={() => navigate('/dashboard')}>
            ← 返回平台主系统
          </button>
        </form>
      </div>
    </div>
  );
}

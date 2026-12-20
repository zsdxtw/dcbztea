/**
 * 管理后台登录接口层
 *
 * 页面只依赖本文件导出的 `authApi` 与类型；当前为前端模拟实现（项目无后端）。
 * 接入真实服务时保持 `AuthApi` 契约不变，仅替换 `authApi` 的实现：
 *   - 传输加密由 HTTPS 负责（全站强制 HTTPS + HSTS），口令在服务端用慢哈希（bcrypt / argon2）加盐存储；
 *   - 验证码由服务端签发并一次性核销，登录失败次数与锁定在服务端按账号 + IP 计数；
 *   - Token 由服务端签发（HttpOnly Cookie 或短期 JWT + 刷新令牌），前端不自行生成。
 */
import { ADMIN_ACCOUNTS, modulesOfRole } from '../data/adminUsers';
import { createLoginLimiter, generateCaptcha, type CaptchaChallenge, type LockState } from './loginGuard';
import type { ModuleKey } from '../types';

export interface LoginParams {
  username: string;
  password: string;
  captchaId: string;
  captchaText: string;
}

export interface AuthUserInfo {
  username: string;
  name: string;
  role: string;
  department: string;
  /** 权限初始化：登录时按角色解析出的可访问模块 */
  modules: ModuleKey[];
}

export interface LoginResult {
  token: string;
  /** 会话有效期（秒） */
  expiresIn: number;
  user: AuthUserInfo;
}

export type { CaptchaChallenge };

export type AuthErrorCode =
  | 'CAPTCHA_INVALID'
  | 'CREDENTIALS_INVALID'
  | 'ACCOUNT_LOCKED'
  | 'ACCOUNT_DISABLED'
  | 'NETWORK_ERROR'
  | 'CRYPTO_UNAVAILABLE';

export class AuthApiError extends Error {
  constructor(
    public code: AuthErrorCode,
    message: string,
    /** 账号锁定时：剩余锁定秒数 */
    public retryAfterSec = 0,
  ) {
    super(message);
  }
}

export interface AuthApi {
  issueCaptcha(): Promise<CaptchaChallenge>;
  login(params: LoginParams): Promise<LoginResult>;
  logout(token: string): Promise<void>;
}

/** 连续密码错误上限与锁定时长 */
export const LOGIN_MAX_FAILS = 5;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;
/** 会话有效期：记住登录 7 天，否则按空闲超时 */
export const SESSION_REMEMBER_SEC = 7 * 24 * 3600;
export const SESSION_IDLE_SEC = 30 * 60;

const LAST_LOGIN_KEY = 'dacha-admin-last-login';

const readJson = <T>(key: string): Record<string, T> | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, T>) : null;
  } catch {
    return null;
  }
};

const writeJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 存储不可用时忽略 */
  }
};

const limiter = createLoginLimiter('dacha-admin-login-fails', LOGIN_MAX_FAILS, LOGIN_LOCK_MS);

/** 当前登录失败记录（登录页展示锁定倒计时用） */
export const lockStateOf = (username: string): LockState => limiter.stateOf(username);

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** 口令摘要：加盐 SHA-256（WebCrypto，仅 HTTPS / localhost 可用） */
export const digestPassword = async (salt: string, password: string): Promise<string> => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`));
  return toHex(new Uint8Array(buf));
};

/** 登录时间回写（「系统 → 用户管理」最后登录列读取） */
export const recordLastLogin = (username: string) => {
  const all = readJson<string>(LAST_LOGIN_KEY) ?? {};
  const pad = (n: number) => String(n).padStart(2, '0');
  const d = new Date();
  writeJson(LAST_LOGIN_KEY, {
    ...all,
    [username]: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
  });
};

export const lastLoginOf = (username: string): string | undefined => readJson<string>(LAST_LOGIN_KEY)?.[username];

/** 模拟网络延迟 */
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 已签发的验证码（模拟服务端保存，登录时一次性核销） */
const captchaStore = new Map<string, string>();

const mockAuthApi: AuthApi = {
  async issueCaptcha() {
    const challenge = generateCaptcha();
    captchaStore.set(challenge.id, challenge.code);
    if (captchaStore.size > 50) captchaStore.delete(captchaStore.keys().next().value as string);
    return challenge;
  },

  async login({ username, password, captchaId, captchaText }: LoginParams) {
    await delay(400);
    if (!navigator.onLine) {
      throw new AuthApiError('NETWORK_ERROR', '网络连接异常，请检查网络后重试');
    }
    if (!crypto.subtle) {
      throw new AuthApiError('CRYPTO_UNAVAILABLE', '当前访问地址不支持安全加密，请使用 HTTPS 或 localhost 访问');
    }
    const name = username.trim();
    const lock = limiter.stateOf(name);
    if (lock.lockedUntil > Date.now()) {
      throw new AuthApiError('ACCOUNT_LOCKED', `密码连续错误 ${LOGIN_MAX_FAILS} 次，账号已锁定`, Math.ceil((lock.lockedUntil - Date.now()) / 1000));
    }
    // 验证码一次性核销：无论对错都作废，需重新获取
    const expected = captchaStore.get(captchaId);
    captchaStore.delete(captchaId);
    if (!expected || expected !== captchaText.trim().toUpperCase()) {
      throw new AuthApiError('CAPTCHA_INVALID', '验证码错误，请重新输入');
    }
    const account = ADMIN_ACCOUNTS.find((a) => a.username === name);
    // 账号不存在与密码错误返回同一提示，避免暴露账号是否存在
    const matched = account?.status === 'active' && (await digestPassword(account.salt, password)) === account.passwordHash;
    if (account?.status === 'inactive') {
      throw new AuthApiError('ACCOUNT_DISABLED', '该账号已停用，请联系管理员启用');
    }
    if (!account || !matched) {
      const next = limiter.recordFail(name);
      if (next.lockedUntil) {
        throw new AuthApiError('ACCOUNT_LOCKED', `密码连续错误 ${LOGIN_MAX_FAILS} 次，账号已锁定`, Math.ceil(LOGIN_LOCK_MS / 1000));
      }
      const left = LOGIN_MAX_FAILS - next.count;
      throw new AuthApiError('CREDENTIALS_INVALID', `账号或密码错误，再错 ${left} 次将锁定 15 分钟`);
    }
    limiter.clear(name);
    recordLastLogin(name);
    return {
      token: toHex(crypto.getRandomValues(new Uint8Array(32))),
      expiresIn: SESSION_IDLE_SEC,
      user: {
        username: account.username,
        name: account.name,
        role: account.role,
        department: account.department,
        modules: modulesOfRole(account.role),
      },
    };
  },

  async logout(_token: string) {
    await delay(150);
    captchaStore.clear();
  },
};

export const authApi: AuthApi = mockAuthApi;

/**
 * 管理后台登录态（会话）Store
 *
 * - Token 与用户信息（含按角色解析的模块权限）只保存在会话对象中，不保存密码；
 * - 「记住登录」写入 localStorage（7 天内免登录），否则写入 sessionStorage（关闭标签页即失效）；
 * - 会话按空闲超时自动失效，有操作时顺延；过期或主动退出后清除；
 * - 单点登录：从另一终端带票据打开本标签页时，启动阶段凭票据接管登录态（只写本标签页 sessionStorage）；
 *   任一标签页退出后广播，其他标签页同步退出。
 */
import { create } from 'zustand';
import { authApi, SESSION_IDLE_SEC, SESSION_REMEMBER_SEC, type AuthUserInfo, type LoginResult } from '../services/authApi';
import { consumeTicketFromUrl } from '../services/ssoTicket';
import { broadcastSignOut } from '../services/authSync';

export interface AuthSession {
  token: string;
  issuedAt: number;
  /** 空闲失效时间戳（有操作时顺延） */
  expiresAt: number;
  /** 记住登录时的最晚失效时间戳；非记住登录为 null */
  absoluteUntil: number | null;
  remember: boolean;
  user: AuthUserInfo;
}

export type LogoutReason = 'timeout' | null;

interface AuthState {
  session: AuthSession | null;
  /** 被动退出原因（登录页展示提示后清除） */
  logoutReason: LogoutReason;
  signIn: (result: LoginResult, remember: boolean) => void;
  signOut: (reason?: 'timeout') => void;
  /** 有操作时顺延空闲失效时间；会话已失效时清除并返回 false */
  touch: () => boolean;
}

const SESSION_KEY = 'dacha-admin-session';

const isSessionValid = (s: AuthSession | null): s is AuthSession =>
  !!s && Date.now() < s.expiresAt && (s.absoluteUntil === null || Date.now() < s.absoluteUntil);

/** 读取登录态：两个存储各查一次，过期即清除 */
const loadSession = (): { session: AuthSession | null; timedOut: boolean } => {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const raw = storage.getItem(SESSION_KEY);
      if (!raw) continue;
      const session = JSON.parse(raw) as AuthSession;
      if (isSessionValid(session)) return { session, timedOut: false };
      storage.removeItem(SESSION_KEY);
      return { session: null, timedOut: true };
    } catch {
      storage.removeItem(SESSION_KEY);
    }
  }
  return { session: null, timedOut: false };
};

const saveSession = (session: AuthSession | null) => {
  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    if (session) (session.remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* 存储不可用（如隐私模式）时会话仅保留在内存中 */
  }
};

/** 接管另一终端带来的登录态：只写本标签页的 sessionStorage，不动 localStorage 里的原登录态（否则原标签页会被登出） */
const adoptSession = (session: AuthSession) => {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* 存储不可用时登录态仅保留在当前页面内 */
  }
};

/**
 * 启动：先读本标签页已有的登录态；没有时核销地址栏上的单点登录票据（同时去掉票据参数）。
 * 勾选了「记住登录」的会话本身就在 localStorage 里，新标签页直接可用，此时票据只做核销。
 */
const bootstrap = (): { session: AuthSession | null; timedOut: boolean } => {
  const loaded = loadSession();
  const handed = consumeTicketFromUrl();
  if (loaded.session || !handed || !isSessionValid(handed)) return loaded;
  adoptSession(handed);
  return { session: handed, timedOut: false };
};

const initial = bootstrap();

export const useAuthStore = create<AuthState>((set, get) => ({
  session: initial.session,
  logoutReason: initial.timedOut ? 'timeout' : null,
  signIn: ({ token, user }: LoginResult, remember) => {
    const now = Date.now();
    const session: AuthSession = {
      token,
      issuedAt: now,
      expiresAt: now + SESSION_IDLE_SEC * 1000,
      absoluteUntil: remember ? now + SESSION_REMEMBER_SEC * 1000 : null,
      remember,
      user,
    };
    saveSession(session);
    set({ session, logoutReason: null });
  },
  signOut: (reason) => {
    const session = get().session;
    if (session) {
      void authApi.logout(session.token);
      broadcastSignOut(reason ?? null);
    }
    saveSession(null);
    set({ session: null, logoutReason: reason ?? null });
  },
  touch: () => {
    const session = get().session;
    if (!isSessionValid(session)) {
      if (session) get().signOut('timeout');
      return false;
    }
    const next: AuthSession = {
      ...session,
      expiresAt: Math.min(Date.now() + SESSION_IDLE_SEC * 1000, session.absoluteUntil ?? Infinity),
    };
    saveSession(next);
    set({ session: next });
    return true;
  },
}));

/**
 * 管理后台登录态（会话）Store
 *
 * - Token 与用户信息（含按角色解析的模块权限）只保存在会话对象中，不保存密码；
 * - 「记住登录」写入 localStorage（7 天内免登录），否则写入 sessionStorage（关闭标签页即失效）；
 * - 会话按空闲超时自动失效，有操作时顺延；过期或主动退出后清除。
 */
import { create } from 'zustand';
import { authApi, SESSION_IDLE_SEC, SESSION_REMEMBER_SEC, type AuthUserInfo, type LoginResult } from '../services/authApi';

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

const initial = loadSession();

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
    if (session) void authApi.logout(session.token);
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

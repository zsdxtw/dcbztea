/**
 * 登录防护工具（管理后台 / 合作商工作台登录页共用）
 * - 图形验证码生成；
 * - 登录失败限次锁定：按账号记录连续失败次数，达到上限后锁定一段时间（记录保存在本地，接入后端后应改由服务端按账号 + IP 计数）。
 */
export interface CaptchaChallenge {
  id: string;
  /** 验证码内容（仅前端校验场景使用，用于绘制） */
  code: string;
}

export interface LockState {
  /** 已连续失败次数 */
  count: number;
  /** 锁定截止时间戳；0 表示未锁定 */
  lockedUntil: number;
}

/** 验证码字符集：去除易混淆的 0/O、1/I */
const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export const generateCaptcha = (): CaptchaChallenge => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return {
    id: toHex(bytes.slice(0, 4)),
    code: Array.from(bytes.slice(4), (b) => CAPTCHA_CHARS[b % CAPTCHA_CHARS.length]).join(''),
  };
};

/** 校验用户输入的验证码（不区分大小写） */
export const captchaMatches = (challenge: CaptchaChallenge, text: string): boolean =>
  challenge.code.length > 0 && text.trim().toUpperCase() === challenge.code;

const readAll = (key: string): Record<string, LockState> => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, LockState>) : {};
  } catch {
    return {};
  }
};

const writeAll = (key: string, all: Record<string, LockState>) => {
  try {
    localStorage.setItem(key, JSON.stringify(all));
  } catch {
    /* 存储不可用时锁定状态仅保留在本次会话内 */
  }
};

/** 创建登录限次器：maxFails 次连续失败后锁定 lockMs 毫秒 */
export const createLoginLimiter = (storageKey: string, maxFails: number, lockMs: number) => ({
  stateOf: (username: string): LockState => readAll(storageKey)[username.trim()] ?? { count: 0, lockedUntil: 0 },
  /** 记录一次失败并返回最新状态 */
  recordFail: (username: string): LockState => {
    const all = readAll(storageKey);
    const prev = all[username.trim()] ?? { count: 0, lockedUntil: 0 };
    const count = prev.count + 1;
    const next: LockState = count >= maxFails ? { count: 0, lockedUntil: Date.now() + lockMs } : { count, lockedUntil: 0 };
    writeAll(storageKey, { ...all, [username.trim()]: next });
    return next;
  },
  clear: (username: string) => {
    const all = readAll(storageKey);
    delete all[username.trim()];
    writeAll(storageKey, all);
  },
});

/**
 * 退出登录广播：任一标签页退出（含会话超时）后，其他同源标签页同步退出。
 * 走 localStorage 的 storage 事件（只有其他标签页会收到），因此不会自我循环。
 */

const LOGOUT_KEY = 'dacha-admin-logout';

interface LogoutBeacon {
  at: number;
  reason: 'timeout' | null;
}

/** 广播本次退出；存储不可用时其他标签页收不到，各自仍按自身的空闲超时退出 */
export function broadcastSignOut(reason: 'timeout' | null) {
  const beacon: LogoutBeacon = { at: Date.now(), reason };
  try {
    localStorage.setItem(LOGOUT_KEY, JSON.stringify(beacon));
  } catch {
    /* 存储不可用时忽略 */
  }
}

/** 订阅其他标签页的退出广播，返回取消订阅函数 */
export function onRemoteSignOut(onSignOut: (reason: 'timeout' | null) => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key !== LOGOUT_KEY || !e.newValue) return;
    try {
      onSignOut((JSON.parse(e.newValue) as LogoutBeacon).reason ?? null);
    } catch {
      onSignOut(null);
    }
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

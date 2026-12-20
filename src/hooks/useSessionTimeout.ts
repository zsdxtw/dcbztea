import { useEffect } from 'react';
import { useAuthStore } from '../stores/authStore';

/** 空闲检测间隔与操作顺延节流 */
const TICK_MS = 30 * 1000;
const TOUCH_THROTTLE_MS = 10 * 1000;

/**
 * 会话超时：登录后监听用户操作，有操作则顺延空闲失效时间；
 * 定时检查会话有效性，失效（空闲超时 / 超出记住登录期限）时自动退出并标记原因。
 */
export function useSessionTimeout(enabled: boolean) {
  const token = useAuthStore((s) => s.session?.token);

  useEffect(() => {
    if (!enabled || !token) return;
    let lastTouch = 0;

    const onActivity = () => {
      const now = Date.now();
      if (document.visibilityState === 'hidden' || now - lastTouch < TOUCH_THROTTLE_MS) return;
      lastTouch = now;
      useAuthStore.getState().touch();
    };

    const onTick = () => {
      const store = useAuthStore.getState();
      if (store.session && !store.touch()) store.signOut('timeout');
    };

    const events = ['mousedown', 'keydown', 'mousemove', 'touchstart', 'wheel'];
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const timer = window.setInterval(onTick, TICK_MS);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(timer);
    };
  }, [enabled, token]);
}

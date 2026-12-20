import { useEffect, useState } from 'react';

/**
 * 账号锁定倒计时：传入锁定截止时间戳，返回剩余秒数；
 * 倒计时归零时把锁定状态清零（由 onChange 写回）并触发 onUnlock（通常用于更换验证码）。
 */
export function useLockCountdown(
  lockedUntil: number,
  onChange: (nextLockedUntil: number) => void,
  onUnlock: () => void,
): number {
  const [remain, setRemain] = useState(0);

  useEffect(() => {
    if (!lockedUntil) {
      setRemain(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setRemain(left);
      if (left === 0) {
        onChange(0);
        onUnlock();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
    // onChange / onUnlock 由调用方保证引用稳定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedUntil]);

  return remain;
}

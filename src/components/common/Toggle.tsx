import clsx from 'clsx';
import { useState } from 'react';

interface ToggleProps {
  active?: boolean;
  onChange?: (active: boolean) => void;
  /** 禁用（如自有仓「接受寄存」固定打开且不可改） */
  disabled?: boolean;
}

/** 开关组件（左右滑动的二选一按钮） */
export default function Toggle({ active: controlledActive, onChange, disabled }: ToggleProps) {
  const [internalActive, setInternalActive] = useState(controlledActive ?? false);
  const isActive = controlledActive !== undefined ? controlledActive : internalActive;

  const handleClick = () => {
    if (disabled) return;
    const next = !isActive;
    if (controlledActive === undefined) {
      setInternalActive(next);
    }
    onChange?.(next);
  };

  return (
    <button
      className={clsx('toggle', isActive && 'active')}
      onClick={handleClick}
      type="button"
      aria-pressed={isActive}
      disabled={disabled}
      style={disabled ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
    />
  );
}

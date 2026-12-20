import { useEffect } from 'react';

/**
 * Tab 触发元素选择器：项目内列表 / 卡片 / 抽屉 Tab 统一样式类。
 * 后续新增 Tab 控件须复用这些类名，或给触发元素加 `data-tab-trigger`，
 * 即可自动获得「切换 Tab 保持当前页面滚动位置」能力。
 */
export const TAB_TRIGGER_SELECTOR = [
  '.tab-card-simple',
  '.tab-card-desc',
  '.pk-tab',
  '.drawer-tab',
  '.segment-item',
  '[role="tab"]',
  '[data-tab-trigger]',
].join(',');

const SPACER_ATTR = 'data-tab-scroll-spacer';

/** 查找元素最近的纵向滚动容器 */
function findScrollContainer(el: HTMLElement): HTMLElement | null {
  let p = el.parentElement;
  while (p) {
    const cs = getComputedStyle(p);
    if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) return p;
    p = p.parentElement;
  }
  return null;
}

/**
 * 全局 Tab 切换滚动位置保持：
 * 点击 Tab 时记录当前滚动容器位置；切换后若列表变短导致内容高度不足，
 * 在容器末尾临时补一个等高占位撑住滚动高度，再恢复原 scrollTop，
 * 使整页停留在当前上下位置，不会跳回顶部。
 */
export function useKeepScrollOnTabSwitch() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      const trigger = target?.closest<HTMLElement>(TAB_TRIGGER_SELECTOR);
      if (!trigger) return;
      /* 顶部模块导航属于路由切换，不在此规则内 */
      if (trigger.closest('.topnav-tabs')) return;
      if ((trigger as HTMLButtonElement).disabled || trigger.getAttribute('aria-disabled') === 'true') return;

      const scroller = findScrollContainer(trigger);
      if (!scroller) return;
      const savedTop = scroller.scrollTop;

      const restore = () => {
        if (!scroller.isConnected) return;
        scroller.querySelectorAll<HTMLElement>(`[${SPACER_ATTR}]`).forEach((n) => n.remove());
        if (savedTop <= 0) {
          scroller.scrollTop = 0;
          return;
        }
        const deficit = savedTop + scroller.clientHeight - scroller.scrollHeight;
        if (deficit > 0) {
          const spacer = document.createElement('div');
          spacer.setAttribute(SPACER_ATTR, '1');
          spacer.setAttribute('aria-hidden', 'true');
          spacer.style.cssText = `height:${deficit}px;flex:0 0 auto;pointer-events:none;`;
          scroller.appendChild(spacer);
        }
        scroller.scrollTop = savedTop;
      };

      /* 立即恢复并在下一帧 / 下一个宏任务兜底，覆盖同步与异步渲染导致的列表高度变化 */
      queueMicrotask(restore);
      requestAnimationFrame(restore);
      setTimeout(restore, 0);
    };

    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
}

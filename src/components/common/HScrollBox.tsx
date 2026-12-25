/**
 * 宽表横向滚动容器（HScrollBox）
 * 内容横向溢出时渲染样式化横向滚动条，双向同步：拖动代理条滚动内容 / 滚动内容时代理条跟随；
 * 不溢出时不渲染代理条。
 *
 * 定位规则（随列表内容，而非一律固定在浏览器视口底部）：
 * - 列表底边超出视口（数据占满屏幕高度）：代理条定位在视口底边，跟随当前可视区域内
 *   最后一条列表记录的底部；
 * - 列表末尾进入视口（滚动到最后一条数据）：代理条回到文档流，自动定位到最后一条记录下方。
 * 通过 window 捕获监听任意内层滚动容器的滚动事件实时切换两种状态；
 * fixed 定位不受祖先 overflow 影响，Chrome / Firefox / Edge 表现一致。
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

const HSCROLL_CSS = [
  '.hscroll-grid{scrollbar-width:none;-ms-overflow-style:none;}',
  '.hscroll-grid::-webkit-scrollbar{display:none;}',
  /* Firefox：滚动条颜色与 Chrome / Edge（webkit 伪元素）保持一致 */
  '.hscroll-bar{scrollbar-width:auto;scrollbar-color:var(--color-neutral-300) var(--color-neutral-100);}',
  '.hscroll-bar::-webkit-scrollbar{height:10px;}',
  '.hscroll-bar::-webkit-scrollbar-thumb{background:var(--color-neutral-300);border-radius:5px;}',
  '.hscroll-bar::-webkit-scrollbar-track{background:var(--color-neutral-100);}',
].join('');

interface HScrollBoxProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export default function HScrollBox({ children, className, style }: HScrollBoxProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);
  const [overflow, setOverflow] = useState(false);
  const [contentWidth, setContentWidth] = useState(0);
  /** 列表底边超出视口 → 代理条固定在视口底边；否则回到文档流（最后一条记录下方） */
  const [pinned, setPinned] = useState(false);
  /** 代理条与表格水平对齐（fixed 定位需手动对齐左边界与宽度） */
  const [barBox, setBarBox] = useState({ left: 0, width: 0 });

  /* 溢出与定位检测：观察首层子元素尺寸变化（列宽拖拽/数据变化）+ 窗口缩放 + 任意内层滚动 */
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = gridRef.current;
      if (!el) return;
      const nextOver = el.scrollWidth > el.clientWidth + 1;
      setOverflow(nextOver);
      setContentWidth(el.scrollWidth);
      const r = el.getBoundingClientRect();
      setPinned(nextOver && r.bottom > window.innerHeight + 1);
      setBarBox((prev) => (prev.left === r.left && prev.width === r.width ? prev : { left: r.left, width: r.width }));
    };
    /* 合并到下一帧执行：避免 ResizeObserver 回调内同步 setState 触发
     * 「ResizeObserver loop completed with undelivered notifications」报错（拖拽列宽时高发） */
    const check = () => {
      if (raf) return;
      raf = requestAnimationFrame(measure);
    };
    measure();
    const ro = new ResizeObserver(check);
    if (gridRef.current?.firstElementChild) ro.observe(gridRef.current.firstElementChild);
    if (gridRef.current) ro.observe(gridRef.current);
    window.addEventListener('resize', check);
    /* scroll 不冒泡：用捕获监听页面主滚动容器 / 窗口的滚动，实时切换吸底状态 */
    window.addEventListener('scroll', check, true);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', check);
      window.removeEventListener('scroll', check, true);
    };
  }, []);

  const onGridScroll = () => {
    if (syncing.current) return;
    syncing.current = true;
    if (barRef.current) barRef.current.scrollLeft = gridRef.current?.scrollLeft ?? 0;
    syncing.current = false;
  };
  const onBarScroll = () => {
    if (syncing.current) return;
    syncing.current = true;
    if (gridRef.current) gridRef.current.scrollLeft = barRef.current?.scrollLeft ?? 0;
    syncing.current = false;
  };

  /* 代理条样式：吸底（fixed 视口底边）与文档流（最后一条记录下方）两种状态 */
  const barBase: CSSProperties = {
    overflowX: 'auto', overflowY: 'hidden',
    background: 'var(--color-neutral-50)',
    borderTop: '1px solid var(--color-neutral-150)',
  };

  return (
    <>
      <style>{HSCROLL_CSS}</style>
      <div
        ref={gridRef}
        onScroll={onGridScroll}
        className={`hscroll-grid${className ? ` ${className}` : ''}`}
        style={{ overflowX: 'auto', ...style }}
      >
        {children}
      </div>
      {overflow && (
        <div
          ref={barRef}
          onScroll={onBarScroll}
          className="hscroll-bar"
          style={pinned
            ? { ...barBase, position: 'fixed', bottom: 0, left: barBox.left, width: barBox.width, zIndex: 40 }
            : { ...barBase, marginTop: 6, marginBottom: 12, borderRadius: '0 0 var(--radius-md) var(--radius-md)' }}
        >
          <div style={{ width: contentWidth, height: 2 }} />
        </div>
      )}
    </>
  );
}

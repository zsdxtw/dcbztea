import { useEffect, useRef, useState, type ReactNode } from 'react';
import './loginKit.css';

/* ── 登录页左侧品牌轮播（管理后台 / 合作商工作台共用） ── */

export interface LoginSlide {
  eyebrow: string;
  /** 两行主标题 */
  title: readonly [string, string];
  desc: string;
  /** 主标题下的两个标签 */
  stats: readonly [string, string];
}

const SLIDE_MS = 5000;

/** 品牌轮播：自动切换，悬停暂停，可点击下方圆点切换。系统开启「减少动态效果」时不自动播放 */
export function LoginCarousel({ slides }: { slides: readonly LoginSlide[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reducedMotion = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches).current;

  useEffect(() => {
    if (paused || reducedMotion) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % slides.length), SLIDE_MS);
    return () => window.clearInterval(timer);
  }, [paused, reducedMotion, index, slides.length]);

  const slide = slides[index];

  return (
    <div
      className="lk-carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="lk-carousel-stage" aria-live="polite">
        <div className="lk-carousel-slide" key={index}>
          <div className="lk-carousel-eyebrow">{slide.eyebrow}</div>
          <h1 className="lk-carousel-title">{slide.title[0]}<br />{slide.title[1]}</h1>
          <div className="lk-carousel-desc">{slide.desc}</div>
          <div className="lk-carousel-stats">
            {slide.stats.map((s) => <span className="lk-carousel-stat" key={s}>{s}</span>)}
          </div>
        </div>
      </div>
      <div className="lk-carousel-dots">
        {slides.map((it, i) => (
          <button
            key={it.eyebrow}
            type="button"
            className={`lk-carousel-dot${i === index ? ' active' : ''}`}
            aria-label={`第 ${i + 1} 张：${it.title.join('')}`}
            aria-current={i === index}
            onClick={() => setIndex(i)}
          />
        ))}
      </div>
    </div>
  );
}

/* ── 标题行与系统标识（「欢迎登录」之后，区分供应链管理系统 / 合作商工作台） ── */

const BADGE_ICONS: Record<'admin' | 'partner' | 'selfop', ReactNode> = {
  admin: (
    <svg viewBox="0 0 16 16" fill="none">
      <rect x="2.5" y="2.5" width="4.6" height="4.6" rx="1.1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="8.9" y="2.5" width="4.6" height="4.6" rx="1.1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="2.5" y="8.9" width="4.6" height="4.6" rx="1.1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="8.9" y="8.9" width="4.6" height="4.6" rx="1.1" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  ),
  partner: (
    <svg viewBox="0 0 16 16" fill="none">
      <circle cx="5.8" cy="5.4" r="2.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M1.8 13a4 4 0 018 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="11.6" cy="6.4" r="1.9" stroke="currentColor" strokeWidth="1.1" />
      <path d="M11.2 10.4a3.2 3.2 0 013 2.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  ),
  selfop: (
    <svg viewBox="0 0 16 16" fill="none">
      <rect x="2.2" y="2.8" width="11.6" height="9.2" rx="1.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 6h2M5 8.6h4M5 11h1.6M10.6 6h.6M10.6 8.6h.6M10.6 11h.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  ),
};

/** 标题行：「欢迎登录」+ 系统标识 */
export function LoginTitleRow({ title, kind, label }: { title: string; kind: 'admin' | 'partner' | 'selfop'; label: string }) {
  return (
    <div className="lk-title-row">
      <h2 className="lk-title-row-text">{title}</h2>
      <span className={`lk-badge lk-badge-${kind}`}>
        <span className="lk-badge-icon">{BADGE_ICONS[kind]}</span>
        <span className="lk-badge-text">{label}</span>
      </span>
    </div>
  );
}

import { useState } from 'react';
import { createPortal } from 'react-dom';
import Button from './Button';

/** 商品缩略图：点击后弹出 400×400 大图预览（与接单弹窗商品明细一致） */
export function ZoomImage({ src, alt, size = 40 }: { src: string; alt: string; size?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <img
        src={src}
        alt={alt}
        title="点击查看大图"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        style={{ width: size, height: size, minWidth: size, maxWidth: size, objectFit: 'cover', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-neutral-100)', cursor: 'zoom-in', flexShrink: 0, boxSizing: 'border-box' }}
      />
      {open && createPortal(
        <div
          className="category-dialog-overlay"
          onClick={(e) => { e.stopPropagation(); setOpen(false); }}
          style={{ zIndex: 1100 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--space-3)' }}>
            <div style={{
              width: 400, height: 400, borderRadius: 'var(--radius-lg)', overflow: 'hidden',
              background: '#fff', border: '1px solid var(--color-neutral-150)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <img src={src} alt={alt} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            </div>
            <Button variant="ghost" onClick={() => setOpen(false)}>关闭</Button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

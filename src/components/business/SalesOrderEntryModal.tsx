import OrderEntry from '../../pages/sales/OrderEntry';
import type { ExternalOrder } from '../../types';

/**
 * 新建销售单弹窗（销售单列表 / 销售单处理 / 自营工作台共用）
 * 弹窗内容与「新建销售单」页面完全一致，保存后订单进入「销售单处理」；
 * selfopMode=true 时用于自营工作台：保存后同时生成 1 张自营履约单并进入待接单。
 */
export default function SalesOrderEntryModal({ open, onClose, selfopMode = false, onCreated }: {
  open: boolean;
  onClose: () => void;
  selfopMode?: boolean;
  onCreated?: (order: ExternalOrder) => void;
}) {
  if (!open) return null;
  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div
        className="category-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 1180, maxWidth: '94vw', height: '90vh', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 'var(--space-4) var(--space-6)', borderBottom: '1px solid var(--color-neutral-200)', flexShrink: 0 }}>
          <div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)' }}>新建销售单</div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>
              {selfopMode ? '自营工作台 / 订单处理 / 新建销售单（同时生成自营履约单）' : '销售 / 销售单管理 / 新建销售单'}
            </div>
          </div>
          <button className="drawer-close" onClick={onClose} title="关闭">
            <svg viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <OrderEntry embedded onClose={onClose} selfopMode={selfopMode} onCreated={onCreated} />
        </div>
      </div>
    </div>
  );
}

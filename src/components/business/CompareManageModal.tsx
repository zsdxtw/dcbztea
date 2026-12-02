import CompareManage from '../../pages/sales/CompareManage';
import Button from '../common/Button';

/** 比单管理弹窗：履约单分发「比单管理」按钮内嵌展示，不跳转页面 */
export default function CompareManageModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div
        className="category-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 1180, maxWidth: '96vw', height: '88vh', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <div style={{ padding: 'var(--space-4) var(--space-5) var(--space-3)', borderBottom: '1px solid var(--color-neutral-100)', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
          <div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)' }}>比单管理</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginTop: 2 }}>
              比单固定仅服务商参加 · 扣点模式；采购价 = 比单报价 ×（1 − 淡茶扣点）
            </div>
          </div>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 'var(--space-4) 0' }}>
          <CompareManage embedded />
        </div>
      </div>
    </div>
  );
}

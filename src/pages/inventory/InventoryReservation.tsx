/**
 * 仓储 · 库存管理 · 库存预留（设计文档 5.5）
 * 预留记录占用可用量：出库确认后转已完成，取消 / 作废释放。
 */
import { useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useInventoryStore } from '../../stores/inventoryStore';
import { productDisplayName } from '../../utils/productSpec';

export default function InventoryReservation() {
  const reservations = useInventoryStore((s) => s.reservations);
  const [tab, setTab] = useState<'active' | 'released' | 'done'>('active');
  const shown = reservations.filter((r) => r.status === tab);

  return (
    <>
      <ContentHeader title="库存预留" breadcrumbs={['仓储', '库存管理', '库存预留']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          预留记录由<strong>自营供应方案</strong>和<strong>销售出库单</strong>产生，占用可用量（可用 = 实物 − 预留 − 不可用）。
          出库确认后预留转已完成；履约单取消或出库单作废时释放预留。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['active', '有效预留'], ['released', '已释放'], ['done', '已完成']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {label}<span className="tab-card-simple-count">{reservations.filter((r) => r.status === k).length}</span>
            </button>
          ))}
        </div>
        <Card style={{ padding: 0 }}>
          <Table
            headers={['履约单', '客户', '仓库', '商品', '预留数量', '状态', '创建时间', '操作']}
            rows={shown.map((r) => [
              <span key="o" className="cell-mono-emph">{r.orderCode}</span>,
              <span key="c" style={{ fontSize: 'var(--text-sm)' }}>{r.customerName ?? '—'}</span>,
              <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{r.warehouseName}</span>,
              <span key="p" style={{ fontSize: 'var(--text-sm)' }}>{productDisplayName(r.productName, r.productId)}</span>,
              <span key="q" className="mono" style={{ color: r.status === 'active' ? '#B26A00' : undefined }}>{r.qty}</span>,
              <span key="s" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: r.status === 'active' ? '#FBF3E2' : r.status === 'done' ? '#E8F5E9' : '#F5F5F5', color: r.status === 'active' ? '#9A7A1C' : r.status === 'done' ? '#01795D' : '#9E9E9E' }}>
                {r.status === 'active' ? '有效' : r.status === 'done' ? '已完成' : '已释放'}
              </span>,
              <span key="t" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.createTime}</span>,
              <div key="act" className="row-actions">
                {r.status === 'active' && <Button size="sm" variant="ghost" onClick={() => useInventoryStore.getState().releaseByOrder(r.orderId)}>释放</Button>}
              </div>,
            ])}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无预留记录</div>}
        </Card>
      </div>
    </>
  );
}

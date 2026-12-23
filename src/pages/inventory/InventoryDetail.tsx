/**
 * 仓储 · 库存管理 · 库存明细（设计文档 4.3 / 8.7）
 * 按商品、仓库、批次查五个数（实物、预留、不可用、可用、在途）和批次成本。
 * embedded 时只渲染主体（筛选 + 台账），页头由所在页面提供（自营工作台「库存查询」）。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Table from '../../components/common/Table';
import { PagePanel } from '../selfop/selfopChrome';
import { useInventoryStore } from '../../stores/inventoryStore';
import { specOfProduct, productDisplayName } from '../../utils/productSpec';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

export default function InventoryDetail({ embedded = false }: { embedded?: boolean } = {}) {
  const batches = useInventoryStore((s) => s.batches);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [kw, setKw] = useState('');
  const [whId, setWhId] = useState('');

  const rows = useMemo(() => batches
    .filter((b) => (!whId || b.warehouseId === whId) && (!kw.trim() || b.productName.includes(kw.trim()) || b.batchNo.includes(kw.trim())))
    .sort((a, b) => a.productName.localeCompare(b.productName) || a.inboundTime.localeCompare(b.inboundTime)), [batches, whId, kw]);

  const totals = rows.reduce((s, b) => ({
    qty: s.qty + b.qty, reserved: s.reserved + b.reserved, unavailable: s.unavailable + b.unavailable, inTransit: s.inTransit + b.inTransit, value: s.value + b.qty * b.cost,
  }), { qty: 0, reserved: 0, unavailable: 0, inTransit: 0, value: 0 });

  const toolbarBody = (
    <>
      <input className="filter-input" placeholder="搜索商品、批次号..." value={kw} onChange={(e) => setKw(e.target.value)} style={{ width: 240 }} />
      <select className="filter-select" value={whId} onChange={(e) => setWhId(e.target.value)}>
        <option value="">全部仓库</option>
        {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.category === 'partner' ? '（寄存）' : w.category === 'external' ? '（外部仓）' : ''}</option>)}
      </select>
      <span style={{ marginLeft: 'auto', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', alignSelf: 'center' }}>
        实物 <strong className="mono">{totals.qty}</strong> · 预留 <strong className="mono">{totals.reserved}</strong> · 在途 <strong className="mono">{totals.inTransit}</strong> · 金额 <strong className="mono">{money(totals.value)}</strong>
      </span>
    </>
  );

  const toolbar = embedded
    ? <div className="pk-list-toolbar">{toolbarBody}</div>
    : <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>{toolbarBody}</div>;

  const ledger = (
    <PagePanel embedded={embedded}>
      {embedded && toolbar}
      <Table
        headers={['商品', '仓库', '批次号', '生产日期', '入库时间', '实物', '预留', '不可用', '在途', '可用', '批次成本', '库位']}
        rows={rows.map((b) => [
          <span key="p" className="cell-emph">{productDisplayName(b.productName, b.productId)}<span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{specOfProduct(b.productId, b.spec)}</span></span>,
          <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{b.warehouseName}</span>,
          <span key="b" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{b.batchNo}</span>,
          <span key="pd" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{b.productionDate ?? '—'}</span>,
          <span key="it" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{b.inboundTime}</span>,
          <span key="q" className="mono">{b.qty}</span>,
          <span key="r" className="mono" style={{ color: b.reserved > 0 ? '#B26A00' : undefined }}>{b.reserved}</span>,
          <span key="u" className="mono" style={{ color: b.unavailable > 0 ? '#C13A54' : undefined }}>{b.unavailable}</span>,
          <span key="tr" className="mono" style={{ color: b.inTransit > 0 ? '#0277BD' : undefined }}>{b.inTransit}</span>,
          <span key="a" className="mono" style={{ fontWeight: 600, color: '#01795D' }}>{Math.max(0, b.qty - b.reserved - b.unavailable)}</span>,
          <span key="c" className="mono">{money(b.cost)}</span>,
          <span key="l" style={{ fontSize: 'var(--text-sm)' }}>{b.location ?? '—'}</span>,
        ])}
      />
      {rows.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无库存记录</div>}
    </PagePanel>
  );

  if (embedded) return <>{ledger}</>;

  return (
    <>
      <ContentHeader title="库存明细" breadcrumbs={['仓储', '库存管理', '库存明细']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          全平台一张台账：按<strong>商品 × 仓库 × 批次</strong>记实物、预留、不可用、可用、在途五个数，成本取批次成本。
          平台库存 = 自有仓库存 + 合作仓寄存库存；合作商自己的货不记。
        </div>
        {toolbar}
        {ledger}
      </div>
    </>
  );
}

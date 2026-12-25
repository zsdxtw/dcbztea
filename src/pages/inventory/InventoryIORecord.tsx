/**
 * 仓储 · 库存管理 · 库存流水（设计文档 5.5）
 * 每一笔库存变动和它的来源单据，由库存 store 在过账时写入。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Pagination from '../../components/common/Pagination';
import { useInventoryStore } from '../../stores/inventoryStore';
import { productDisplayName } from '../../utils/productSpec';

const BIZ_TYPES = ['采购入库', '寄存入库', '退货入库', '其他入库', '销售出库', '采购退货出库', '其他出库', '调拨出库', '调拨入库', '盘盈', '盘亏'];

export default function InventoryIORecord() {
  const movements = useInventoryStore((s) => s.movements);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [kw, setKw] = useState('');
  const [biz, setBiz] = useState('');
  const [whId, setWhId] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const rows = useMemo(() => movements.filter((m) => {
    if (biz && m.bizType !== biz) return false;
    if (whId && m.warehouseId !== whId) return false;
    if (kw.trim() && !m.productName.includes(kw.trim()) && !m.docCode.includes(kw.trim())) return false;
    return true;
  }), [movements, biz, whId, kw]);

  const paged = useMemo(
    () => rows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [rows, currentPage, pageSize],
  );

  return (
    <>
      <ContentHeader title="库存流水" breadcrumbs={['仓储', '库存管理', '库存流水']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          库存余额不能直接改，只能由单据过账改动；<strong>每一次变动写一条流水</strong>，来源单据可追溯。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <input className="filter-input" placeholder="搜索商品、来源单据..." value={kw} onChange={(e) => { setKw(e.target.value); setCurrentPage(1); }} style={{ width: 240 }} />
          <select className="filter-select" value={biz} onChange={(e) => { setBiz(e.target.value); setCurrentPage(1); }}>
            <option value="">全部业务类型</option>
            {BIZ_TYPES.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <select className="filter-select" value={whId} onChange={(e) => { setWhId(e.target.value); setCurrentPage(1); }}>
            <option value="">全部仓库</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', alignSelf: 'center' }}>共 {rows.length} 条</span>
        </div>
        <Card style={{ padding: 0 }}>
          <Table
            headers={['时间', '业务类型', '来源单据', '仓库', '商品', '批次', '变动数量', '变动后数量', '操作人', '备注']}
            rows={paged.map((m) => [
              <span key="t" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{m.time}</span>,
              <span key="b" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: ['采购入库', '寄存入库', '退货入库', '其他入库', '调拨入库', '盘盈'].includes(m.bizType) ? '#E8F5E9' : '#FDECEA', color: ['采购入库', '寄存入库', '退货入库', '其他入库', '调拨入库', '盘盈'].includes(m.bizType) ? '#01795D' : '#C13A54', whiteSpace: 'nowrap' }}>{m.bizType}</span>,
              <span key="d" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{m.docCode}</span>,
              <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{m.warehouseName}</span>,
              <span key="p" style={{ fontSize: 'var(--text-sm)' }}>{productDisplayName(m.productName, m.productId)}</span>,
              <span key="ba" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{m.batchNo ?? '—'}</span>,
              <span key="c" className="mono" style={{ color: m.changeQty > 0 ? '#01795D' : '#C13A54' }}>{m.changeQty > 0 ? `+${m.changeQty}` : m.changeQty}</span>,
              <span key="a" className="mono">{m.afterQty}</span>,
              <span key="o" style={{ fontSize: 'var(--text-sm)' }}>{m.operator}</span>,
              <span key="r" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>{m.remark || '—'}</span>,
            ])}
          />
          {rows.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无库存流水。收货入库、销售出库、调拨等过账后自动生成。</div>}
          <Pagination total={rows.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="条" />
        </Card>
      </div>
    </>
  );
}

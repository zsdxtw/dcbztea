/**
 * 仓储 · 库存管理 · 寄存库存（评审报告 7.5 / Q9）
 * 寄存的货已买断、货权归淡茶半盏，寄存在合作商仓。按「合作商 × 商品 × 批次」列出数量、入库日期、库龄、批次成本、金额；
 * 可按合作商、商品、库龄区间筛选；处置入口：调拨回自有仓、退回供货方、查看流水。库龄提醒天数在「库存规则」配置。
 * embedded 时只渲染主体（汇总 + 筛选 + 列表），页头由所在页面提供；readOnly 时不提供调拨、退货两个处置入口（自营工作台「库存查询」）。
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { PagePanel } from '../selfop/selfopChrome';
import { openAdminPage } from '../../services/terminalSso';
import { useInventoryStore } from '../../stores/inventoryStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { productDisplayName } from '../../utils/productSpec';
import type { StockBatch } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

/** 出入库流水页（管理后台） */
const IO_RECORD_PATH = '/inventory/inventory-io-record';

export default function InventoryConsignStock({ embedded = false, readOnly = false }: { embedded?: boolean; readOnly?: boolean } = {}) {
  const navigate = useNavigate();
  const batches = useInventoryStore((s) => s.batches);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const consignAgeDays = useInventoryStore((s) => s.consignAgeDays);
  const docs = usePurchaseStore((s) => s.docs);
  const [supplier, setSupplier] = useState('');
  const [kw, setKw] = useState('');
  const [ageRange, setAgeRange] = useState<'' | 'under' | 'over'>('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  type Row = StockBatch & { supplierName: string; age: number; value: number };
  const rows = useMemo(() => useInventoryStore.getState().consignStockRows() as Row[], [batches, warehouses]);
  const suppliers = useMemo(() => [...new Set(rows.map((r) => r.supplierName))], [rows]);

  const filtered = useMemo(() => rows.filter((r) => {
    if (supplier && r.supplierName !== supplier) return false;
    if (kw.trim() && !r.productName.includes(kw.trim())) return false;
    if (ageRange === 'under' && r.age > consignAgeDays) return false;
    if (ageRange === 'over' && r.age <= consignAgeDays) return false;
    return true;
  }), [rows, supplier, kw, ageRange, consignAgeDays]);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const totalQty = filtered.reduce((s, r) => s + r.qty, 0);
  const totalValue = filtered.reduce((s, r) => s + r.value, 0);
  const aging = filtered.filter((r) => r.age > consignAgeDays);

  /** 调拨回自有仓：带入库存调拨（生成待出库的调拨单，到「库存调拨」确认出库、收货入库） */
  const transfer = (r: Row) => {
    const own = warehouses.find((w) => (w.category === 'independent' || w.category === 'store') && w.enabled) ?? warehouses.find((w) => w.category === 'independent' || w.category === 'store');
    if (!own) { alert('没有可用的自有仓'); return; }
    const res = useInventoryStore.getState().createTransfer({ fromWarehouseId: r.warehouseId, toWarehouseId: own.id, items: [{ productId: r.productId, qty: r.qty }], operator: '仓管' });
    alert(res.ok ? `${res.msg}：${r.qty} 件 → ${own.name}，请到「库内作业 → 库存调拨」确认出库并收货入库` : res.msg);
  };
  /** 退回供货方：带入采购退货（寄存退货，合作商确认收回后寄存库存减少，不需要出库） */
  const returnToSupplier = (r: Row) => {
    const hit = docs.flatMap((d) => (d.shipments ?? []).filter((s) => s.destination === 'consign' && s.warehouseId === r.warehouseId && s.items.some((x) => x.productId === r.productId)).map((s) => ({ d, s })))
      .find(({ d }) => d.supplierName === r.supplierName)
      ?? docs.flatMap((d) => (d.shipments ?? []).filter((s) => s.destination === 'consign' && s.warehouseId === r.warehouseId && s.items.some((x) => x.productId === r.productId)).map((s) => ({ d, s })))[0];
    if (!hit) { alert('没有找到该寄存库存对应的采购单，无法发起采购退货'); return; }
    const res = usePurchaseStore.getState().createReturn({
      docId: hit.d.id, shipmentId: hit.s.id, items: [{ productId: r.productId, qty: r.qty }],
      reason: `寄存库存退回供货方（${r.supplierName}）`, scheme: 'refund', source: 'manual',
    });
    if (!res.ok) { alert(res.msg); return; }
    usePurchaseStore.getState().confirmReturn(res.doc!.id);
    alert(`采购退货单 ${res.doc!.code} 已生成并通知供货方，待确认收回后寄存库存减少`);
  };
  /** 查看流水：管理后台的出入库流水页；在工作台里时新标签页打开后台 */
  const openIoRecord = () => { embedded ? openAdminPage(IO_RECORD_PATH, navigate) : navigate(IO_RECORD_PATH); };

  const summary = embedded ? (
    <div className="pk-stats cols-3" style={{ marginBottom: 18 }}>
      {([['寄存批次数', String(filtered.length), ''], ['寄存数量', String(totalQty), '件'], ['寄存金额', money(totalValue), '元']] as [string, string, string][]).map(([label, value, unit]) => (
        <div key={label} className="pk-stat">
          <div className="pk-stat-label">{label}</div>
          <div className="pk-stat-value">{value}{unit && <small>{unit}</small>}</div>
        </div>
      ))}
    </div>
  ) : (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
      {([['寄存批次数', String(filtered.length)], ['寄存数量', String(totalQty)], ['寄存金额', money(totalValue)]] as [string, string][]).map(([label, value]) => (
        <Card key={label} style={{ padding: 'var(--space-4)' }}>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{label}</div>
          <div className="mono" style={{ fontSize: 'var(--text-xl)', fontWeight: 600 }}>{value}</div>
        </Card>
      ))}
    </div>
  );

  const toolbarBody = (
    <>
      <select className="filter-select" value={supplier} onChange={(e) => { setSupplier(e.target.value); setCurrentPage(1); }}>
        <option value="">全部合作商</option>
        {suppliers.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <input className="filter-input" placeholder="搜索商品名称..." value={kw} onChange={(e) => { setKw(e.target.value); setCurrentPage(1); }} style={{ width: 220 }} />
      <select className="filter-select" value={ageRange} onChange={(e) => { setAgeRange(e.target.value as typeof ageRange); setCurrentPage(1); }}>
        <option value="">全部库龄</option>
        <option value="under">{consignAgeDays} 天以内</option>
        <option value="over">超过 {consignAgeDays} 天（提醒）</option>
      </select>
      <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: aging.length > 0 ? '#C13A54' : 'var(--color-neutral-400)' }}>
        库龄提醒 {aging.length} 个批次 · {aging.reduce((s, r) => s + r.qty, 0)} 件
      </span>
    </>
  );

  const toolbar = embedded
    ? <div className="pk-list-toolbar">{toolbarBody}</div>
    : <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>{toolbarBody}</div>;

  const list = (
    <PagePanel embedded={embedded}>
      {embedded && toolbar}
      <Table
        headers={['合作商', '寄存仓', '商品', '批次号', '数量', '可用 / 预留', '入库日期', '库龄', '批次成本', '金额', '操作']}
        rows={paged.map((r) => [
          <span key="s" className="cell-emph">{r.supplierName}</span>,
          <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{r.warehouseName}</span>,
          <span key="p" style={{ fontSize: 'var(--text-sm)' }}>{productDisplayName(r.productName, r.productId)}</span>,
          <span key="b" className="mono">{r.batchNo}</span>,
          <span key="q" className="mono" style={{ fontWeight: 600 }}>{r.qty}</span>,
          <span key="a" className="mono">{Math.max(0, r.qty - r.reserved - r.unavailable)} / {r.reserved}</span>,
          <span key="d" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.inboundTime.slice(0, 10)}</span>,
          <span key="ag" className="mono" style={{ color: r.age > consignAgeDays ? '#C13A54' : r.age > consignAgeDays / 2 ? '#B26A00' : '#01795D' }}>{r.age} 天</span>,
          <span key="c" className="mono">{money(r.cost)}</span>,
          <span key="v" className="mono">{money(r.value)}</span>,
          <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
            {!readOnly && <Button size="sm" variant="ghost" onClick={() => transfer(r)}>调拨回自有仓</Button>}
            {!readOnly && <Button size="sm" variant="ghost" onClick={() => returnToSupplier(r)}>退回供货方</Button>}
            <Button size="sm" variant="ghost" onClick={openIoRecord}>查看流水</Button>
          </div>,
        ])}
      />
      {filtered.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无寄存库存。寄存入库确认后出现在这里。</div>}
      <Pagination total={filtered.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="个批次" />
    </PagePanel>
  );

  if (embedded) return <>{summary}{list}</>;

  return (
    <>
      <ContentHeader title="寄存库存" breadcrumbs={['仓储', '库存管理', '寄存库存']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          寄存的货在入库确认时已确认应付，<strong>货权归淡茶半盏</strong>，只是存放在合作商仓。库龄 = 当前日期 − 入库日期，超过「库存规则」里的库龄提醒天数（当前 {consignAgeDays} 天）进入提醒。
          处置入口：<strong>调拨回自有仓</strong>（带入库存调拨）、<strong>退回供货方</strong>（带入采购退货）、继续待售。
        </div>
        {summary}
        {toolbar}
        {list}
      </div>
    </>
  );
}

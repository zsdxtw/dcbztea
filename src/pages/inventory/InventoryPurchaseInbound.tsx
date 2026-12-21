/**
 * 仓储 · 出入库作业 · 采购收货（设计文档 7.1 / 8.5）
 * 列表按采购发货单，只放入自有仓的；收货验收 → 确认入库（入库单 RK-）。
 * 合格数量确认应付，不合格数量自动生成拒收采购退货单。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { productDisplayName } from '../../utils/productSpec';
import { PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf } from '../../types';
import type { PurchaseDoc, PurchaseShipment } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;
const today = () => new Date().toISOString().slice(0, 10);

interface DraftLine { productId: string; productName: string; qty: number; arrivalQty: string; qualifiedQty: string; unqualifiedQty: string; batchNo: string; productionDate: string; location: string }

export default function InventoryPurchaseInbound() {
  const docs = usePurchaseStore((s) => s.docs);
  const list = useMemo(() => docs.flatMap((d) => (d.shipments ?? [])
    .filter((s) => s.destination === 'own_warehouse')
    .map((s) => ({ doc: d, shipment: s }))), [docs]);
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [receiving, setReceiving] = useState<{ doc: PurchaseDoc; shipment: PurchaseShipment } | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [notice, setNotice] = useState('');

  const shown = useMemo(
    () => list.filter((x) => (tab === 'pending' ? x.shipment.status === 'in_transit' : tab === 'done' ? x.shipment.status === 'accepted' : true)),
    [list, tab],
  );
  const paged = useMemo(
    () => shown.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [shown, currentPage, pageSize],
  );

  const openReceive = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    setReceiving({ doc, shipment });
    setLines(shipment.items.map((it) => ({
      productId: it.productId, productName: it.productName, qty: it.qty,
      arrivalQty: String(it.qty), qualifiedQty: String(it.qty), unqualifiedQty: '0',
      batchNo: it.batchNo || `B${today().replace(/-/g, '')}${String(Math.floor(Math.random() * 900) + 100)}`,
      productionDate: today(), location: '',
    })));
    setNotice('');
  };

  const submit = () => {
    if (!receiving) return;
    const { doc, shipment } = receiving;
    const valid = lines.filter((l) => Number(l.arrivalQty) > 0 || Number(l.unqualifiedQty) > 0);
    if (valid.length === 0) { setNotice('请填写到货数量'); return; }
    for (const l of valid) {
      if (!l.batchNo.trim()) { setNotice(`请填写「${productDisplayName(l.productName, l.productId)}」批次号`); return; }
      if (Number(l.qualifiedQty) + Number(l.unqualifiedQty) !== Number(l.arrivalQty)) {
        setNotice(`「${productDisplayName(l.productName, l.productId)}」合格 + 不合格必须等于到货数量`); return;
      }
    }
    const warehouseId = shipment.warehouseId ?? useInventoryStore.getState().defaultInboundWarehouse()?.id ?? 'wh-ind-01';
    const inbound = useInventoryStore.getState().postInbound({
      type: 'purchase', sourceCode: shipment.code, warehouseId, operator: '仓管',
      items: valid.map((l) => ({
        productId: l.productId, qty: Number(l.arrivalQty),
        qualifiedQty: Number(l.qualifiedQty), unqualifiedQty: Number(l.unqualifiedQty),
        batchNo: l.batchNo.trim(), productionDate: l.productionDate, location: l.location,
        cost: doc.items.find((it) => it.productId === l.productId)?.price ?? 0,
      })),
    });
    for (const l of valid) useInventoryStore.getState().reduceInTransit(warehouseId, l.productId, Number(l.arrivalQty));
    usePurchaseStore.getState().confirmPayable(doc.id, shipment.id, {
      items: valid.map((l) => ({ productId: l.productId, signedQty: Number(l.qualifiedQty) })),
      diffQty: valid.reduce((s, l) => s + Number(l.unqualifiedQty), 0),
      diffNote: '收货验收差异',
    });
    const rejected = valid.filter((l) => Number(l.unqualifiedQty) > 0);
    if (rejected.length > 0) {
      usePurchaseStore.getState().createReturn({
        docId: doc.id, shipmentId: shipment.id,
        items: rejected.map((l) => ({ productId: l.productId, qty: Number(l.unqualifiedQty) })),
        reason: '收货验收不合格', source: 'receive_reject', scheme: 'replace',
      });
    }
    setNotice('');
    setReceiving(null);
  };

  const inputStyle = { width: 90 } as const;

  return (
    <>
      <ContentHeader title="采购收货" breadcrumbs={['仓储', '出入库作业', '采购收货']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          只处理<strong>入自有仓</strong>的采购发货单：收货验收 → 确认入库（入库单 <span className="mono">RK-</span>）。
          合格数量入库并<strong>确认应付</strong>；不合格数量自动生成一张拒收的<strong>采购退货单</strong>。寄存合作仓的发货单在「采购管理 → 直发确认」确认寄存入库。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待收货'], ['done', '已入库'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => { setTab(k); setCurrentPage(1); }}>
              {label}<span className="tab-card-simple-count">{k === 'pending' ? list.filter((x) => x.shipment.status === 'in_transit').length : k === 'done' ? list.filter((x) => x.shipment.status === 'accepted').length : list.length}</span>
            </button>
          ))}
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', alignSelf: 'center' }}>共 {shown.length} 张采购发货单</span>
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            headers={['发货单号', '采购单号', '采购类型', '供货方', '收货仓', '商品 / 应收数量', '物流公司 / 单号', '预计到货', '状态', '操作']}
            rows={paged.map(({ doc, shipment }) => [
              <span key="c" className="cell-mono-emph">{shipment.code}</span>,
              <span key="po" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{doc.code}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_BUSINESS_TYPE_LABELS[purchaseBusinessTypeOf(doc)]}</span>,
              <span key="s" className="cell-emph">{doc.supplierName}</span>,
              <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{shipment.warehouseName ?? '—'}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{shipment.items.map((it) => `${productDisplayName(it.productName, it.productId)} ×${it.qty}`).join('、')}</span>,
              <span key="l" style={{ fontSize: 'var(--text-sm)' }}>{shipment.logisticsCompany ?? '—'}<span className="mono" style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{shipment.trackingNo ?? '—'}</span></span>,
              <span key="e" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{shipment.expectedArrival ?? '—'}</span>,
              <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: shipment.status === 'accepted' ? '#E8F5E9' : '#E1F5FE', color: shipment.status === 'accepted' ? '#01795D' : '#0277BD', whiteSpace: 'nowrap' }}>
                {shipment.status === 'accepted' ? '已入库' : shipment.status === 'void' ? '已作废' : '在途'}
              </span>,
              <div key="act" className="row-actions">
                {shipment.status === 'in_transit' && <Button size="sm" onClick={() => openReceive(doc, shipment)}>收货验收</Button>}
                {shipment.status === 'accepted' && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{shipment.inboundCode ?? '已入库'} · 应付 {money(shipment.payableAmount)}</span>}
              </div>,
            ])}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无待收货的采购发货单。供货方登记发货（去向入自有仓）后出现在这里。</div>}
          <Pagination total={shown.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="张采购发货单" />
        </Card>
      </div>

      {receiving && (
        <div className="category-dialog-overlay" onClick={() => setReceiving(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 980, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>收货验收 · {receiving.shipment.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              收货仓：<strong>{receiving.shipment.warehouseName ?? '—'}</strong> · 采购单 {receiving.doc.code} · 供货方 {receiving.doc.supplierName}
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>应收</th><th>到货</th><th>合格</th><th>不合格</th><th>批次号</th><th>生产日期</th><th>库位</th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.productId}>
                    <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, l.productId)}</td>
                    <td className="mono">{l.qty}</td>
                    <td><input className="filter-input mono" style={inputStyle} type="number" min={0} value={l.arrivalQty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, arrivalQty: e.target.value } : x)))} /></td>
                    <td><input className="filter-input mono" style={inputStyle} type="number" min={0} value={l.qualifiedQty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qualifiedQty: e.target.value } : x)))} /></td>
                    <td><input className="filter-input mono" style={inputStyle} type="number" min={0} value={l.unqualifiedQty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, unqualifiedQty: e.target.value } : x)))} /></td>
                    <td><input className="filter-input mono" style={{ width: 130 }} value={l.batchNo} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, batchNo: e.target.value } : x)))} /></td>
                    <td><input className="filter-input" style={{ width: 130 }} type="date" value={l.productionDate} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, productionDate: e.target.value } : x)))} /></td>
                    <td><input className="filter-input" style={{ width: 90 }} placeholder="选填" value={l.location} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-2)' }}>
              合计入库：<strong className="mono">{lines.reduce((s, l) => s + Number(l.qualifiedQty || 0), 0)}</strong> 件 · 不合格：<strong className="mono" style={{ color: '#C13A54' }}>{lines.reduce((s, l) => s + Number(l.unqualifiedQty || 0), 0)}</strong> 件
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setReceiving(null)}>取消</Button>
              <Button onClick={submit}>确认入库</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

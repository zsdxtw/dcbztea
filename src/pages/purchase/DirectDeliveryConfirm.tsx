/**
 * 采购 · 采购管理 · 直发确认（设计文档 5.4 / 8.3）
 * 按采购发货单：确认寄存入库（寄存）、确认交付（直发已签收 / 寄存已入库）、登记差异。
 * 确认交付即确认应付，所有发货单确认后采购单进入待对账。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { productDisplayName } from '../../utils/productSpec';
import {
  PURCHASE_DESTINATION_LABELS, PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf,
} from '../../types';
import type { PurchaseDoc, PurchaseShipment } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

export default function DirectDeliveryConfirm() {
  const docs = usePurchaseStore((s) => s.docs);
  const orders = useOrderFlowStore((s) => s.orders);
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');
  const [consign, setConsign] = useState<{ doc: PurchaseDoc; shipment: PurchaseShipment } | null>(null);
  const [lines, setLines] = useState<{ productId: string; productName: string; qty: number; qty2: string; batchNo: string; productionDate: string }[]>([]);
  const [diff, setDiff] = useState<{ doc: PurchaseDoc; shipment: PurchaseShipment } | null>(null);
  const [diffQty, setDiffQty] = useState('0');
  const [diffNote, setDiffNote] = useState('');
  const [notice, setNotice] = useState('');

  const list = useMemo(() => docs.flatMap((d) => (d.shipments ?? [])
    .filter((s) => s.destination !== 'own_warehouse')
    .map((s) => ({ doc: d, shipment: s }))), [docs]);
  const shown = list.filter((x) => (tab === 'pending' ? !x.shipment.payableConfirmed && x.shipment.status !== 'void' : tab === 'done' ? x.shipment.payableConfirmed : true));
  const orderOf = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const openConsign = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    setConsign({ doc, shipment });
    setLines(shipment.items.map((it) => ({
      productId: it.productId, productName: it.productName, qty: it.qty, qty2: String(it.qty),
      batchNo: it.batchNo || `B${new Date().toISOString().slice(0, 10).replace(/-/g, '')}${String(Math.floor(Math.random() * 900) + 100)}`,
      productionDate: new Date().toISOString().slice(0, 10),
    })));
    setNotice('');
  };
  const submitConsign = () => {
    if (!consign) return;
    const r = usePurchaseStore.getState().confirmConsignInbound(consign.doc.id, consign.shipment.id, {
      items: lines.filter((l) => Number(l.qty2) > 0).map((l) => ({ productId: l.productId, qty: Number(l.qty2), batchNo: l.batchNo, productionDate: l.productionDate })),
      operator: '采购员',
    });
    if (!r.ok) { setNotice(r.msg); return; }
    setConsign(null);
  };
  const confirmDelivery = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    const r = usePurchaseStore.getState().confirmPayable(doc.id, shipment.id, { operator: '采购员' });
    if (!r.ok) alert(r.msg);
  };
  const openDiff = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    setDiff({ doc, shipment }); setDiffQty('0'); setDiffNote('');
  };
  const submitDiff = () => {
    if (!diff) return;
    const items = diff.shipment.items.map((it) => ({
      productId: it.productId,
      signedQty: Math.max(0, (diff.shipment.destination === 'own_warehouse' ? (it.qualifiedQty ?? it.qty) : it.qty) - Number(diffQty)),
    }));
    const r = usePurchaseStore.getState().confirmPayable(diff.doc.id, diff.shipment.id, { items, diffQty: Number(diffQty), diffNote, operator: '采购员' });
    if (!r.ok) { alert(r.msg); return; }
    setDiff(null);
  };

  return (
    <>
      <ContentHeader title="直发确认" breadcrumbs={['采购', '采购管理', '直发确认']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          <strong>交付确认</strong>：直发客户的发货单在客户签收后确认；寄存合作仓的发货单先确认寄存入库（增加寄存库存），再确认交付。
          确认交付即<strong>确认应付</strong>（签收 / 入库数量 × 采购实价）；有差异先登记差异。所有发货单确认后采购单进入待对账。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待确认'], ['done', '已确认'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {label}<span className="tab-card-simple-count">{k === 'pending' ? list.filter((x) => !x.shipment.payableConfirmed && x.shipment.status !== 'void').length : k === 'done' ? list.filter((x) => x.shipment.payableConfirmed).length : list.length}</span>
            </button>
          ))}
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', alignSelf: 'center' }}>按采购发货单，不按采购单</span>
        </div>
        <Card style={{ padding: 0 }}>
          <Table
            headers={['采购单号', '采购类型', '发货单号', '去向', '关联履约单', '供货方', '收货方', '商品/数量', '签收或入库', '差异', '确认应付', '操作']}
            rows={shown.map(({ doc, shipment }) => {
              const order = orderOf.get(doc.orderId ?? doc.childOrderId);
              const signed = shipment.items.reduce((s, it) => s + (it.signedQty ?? 0), 0);
              return [
                <span key="po" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{doc.code}</span>,
                <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_BUSINESS_TYPE_LABELS[purchaseBusinessTypeOf(doc)]}</span>,
                <span key="s" className="cell-mono-emph">{shipment.code}</span>,
                <span key="d" style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_DESTINATION_LABELS[shipment.destination]}</span>,
                <span key="o" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{doc.childOrderCode}</span>,
                <span key="sp" className="cell-emph">{doc.supplierName}</span>,
                <span key="r" style={{ fontSize: 'var(--text-sm)' }}>{shipment.destination === 'customer' ? `客户 · ${order?.customerName ?? '—'}` : shipment.warehouseName ?? '—'}</span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{shipment.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
                <span key="q" className="mono">{signed || shipment.items.reduce((s, it) => s + (it.qualifiedQty ?? it.arrivalQty ?? 0), 0) || '—'}</span>,
                <span key="df" className="mono" style={{ color: shipment.diffQty ? '#C13A54' : undefined }}>{shipment.diffQty ?? (shipment.diffNote ? '—' : '0')}</span>,
                <span key="a" className="mono" style={{ fontWeight: 500 }}>{shipment.payableConfirmed ? money(shipment.payableAmount) : '—'}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  {shipment.destination === 'consign' && shipment.status === 'pending_consign' && <Button size="sm" onClick={() => openConsign(doc, shipment)}>确认寄存入库</Button>}
                  {!shipment.payableConfirmed && shipment.status !== 'pending_consign' && shipment.status !== 'void' && (
                    <Button size="sm" onClick={() => confirmDelivery(doc, shipment)}>确认交付</Button>
                  )}
                  {!shipment.payableConfirmed && shipment.status !== 'void' && <Button size="sm" variant="ghost" onClick={() => openDiff(doc, shipment)}>登记差异</Button>}
                  {shipment.payableConfirmed && <span style={{ fontSize: 'var(--text-xs)', color: '#01795D' }}>已确认应付</span>}
                </div>,
              ];
            })}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无直发 / 寄存的采购发货单</div>}
        </Card>
      </div>

      {consign && (
        <div className="category-dialog-overlay" onClick={() => setConsign(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 800, maxWidth: '94vw', height: '72vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>确认寄存入库 · {consign.shipment.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>寄存仓：{consign.shipment.warehouseName}。确认后该合作仓寄存库存增加，在途减少。</div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>应寄存</th><th>实存数量</th><th>批次号</th><th>生产日期</th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.productId}>
                    <td style={{ fontWeight: 500 }}>{productDisplayName(l.productName, l.productId)}</td>
                    <td className="mono">{l.qty}</td>
                    <td><input className="filter-input mono" style={{ width: 90 }} type="number" min={0} value={l.qty2} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty2: e.target.value } : x)))} /></td>
                    <td><input className="filter-input mono" style={{ width: 140 }} value={l.batchNo} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, batchNo: e.target.value } : x)))} /></td>
                    <td><input className="filter-input" style={{ width: 130 }} type="date" value={l.productionDate} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, productionDate: e.target.value } : x)))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setConsign(null)}>取消</Button>
              <Button onClick={submitConsign}>确认寄存入库</Button>
            </div>
          </div>
        </div>
      )}

      {diff && (
        <div className="category-dialog-overlay" onClick={() => setDiff(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>登记差异 · {diff.shipment.code}</div>
            <div style={{ marginBottom: 'var(--space-2)' }}><label className="drawer-label">差异数量</label><input className="filter-input mono" style={{ width: '100%' }} type="number" min={0} value={diffQty} onChange={(e) => setDiffQty(e.target.value)} /></div>
            <div style={{ marginBottom: 'var(--space-3)' }}><label className="drawer-label">差异说明</label><input className="filter-input" style={{ width: '100%' }} value={diffNote} onChange={(e) => setDiffNote(e.target.value)} placeholder="如：少发 / 破损" /></div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-3)' }}>应付按实际签收数量 × 采购实价确认；有争议的走采购退货。</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setDiff(null)}>取消</Button>
              <Button onClick={submitDiff}>确认交付并登记差异</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

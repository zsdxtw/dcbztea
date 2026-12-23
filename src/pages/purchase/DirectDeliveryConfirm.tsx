/**
 * 采购 · 采购管理 · 直发确认（设计文档 5.4 / 8.3）
 * 只处理直发客户的采购发货单：客户签收后确认交付、登记签收差异。确认交付即确认应付（签收数 × 采购实价），所有发货单确认后采购单进入待对账。
 * 寄存入库确认已移到「仓储 › 出入库作业 › 采购收货 › 寄存入库」。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { useSelfOrderIdSet } from '../selfop/selfopShared';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { usePurchaseStore, businessTypeLabelOf } from '../../stores/purchaseStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { productDisplayName } from '../../utils/productSpec';
import {
  PURCHASE_DESTINATION_LABELS,
} from '../../types';
import type { PurchaseDoc, PurchaseShipment } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联自营履约单的采购发货单（自营工作台用） */
  selfOnly?: boolean;
}

export default function DirectDeliveryConfirm({ embedded = false, selfOnly = false }: Props) {
  const allDocs = usePurchaseStore((s) => s.docs);
  const selfOrderIds = useSelfOrderIdSet();
  const docs = useMemo(
    () => (selfOnly ? allDocs.filter((d) => selfOrderIds.has(d.orderId ?? '') || selfOrderIds.has(d.childOrderId ?? '')) : allDocs),
    [allDocs, selfOnly, selfOrderIds],
  );
  const orders = useOrderFlowStore((s) => s.orders);
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');
  const [diff, setDiff] = useState<{ doc: PurchaseDoc; shipment: PurchaseShipment } | null>(null);
  const [diffQty, setDiffQty] = useState('0');
  const [diffNote, setDiffNote] = useState('');
  const [notice, setNotice] = useState('');

  const list = useMemo(() => docs.flatMap((d) => (d.shipments ?? [])
    .filter((s) => s.destination === 'customer')
    .map((s) => ({ doc: d, shipment: s }))), [docs]);
  const shown = list.filter((x) => (tab === 'pending' ? !x.shipment.payableConfirmed && x.shipment.status !== 'void' : tab === 'done' ? x.shipment.payableConfirmed : true));
  const orderOf = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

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
      {!embedded && <ContentHeader title="直发确认" breadcrumbs={['采购', '采购管理', '直发确认']} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 采购"
            title="直发确认"
            desc={<>只展示自营订单的直发客户发货单：客户签收后「确认交付」即确认应付（签收数量 × 采购实价）；签收少于直发数量时「登记差异」，差额不补发，有争议走采购退货。寄存入库请到「采购收货」。</>}
          />
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          <strong>交付确认</strong>：直发客户的发货单在客户签收后确认交付，即<strong>确认应付</strong>（签收数量 × 采购实价）；客户签收数量少于直发数量时登记差异，差额不补发，有争议走采购退货。所有发货单确认后采购单进入待对账。
          寄存合作仓的入库确认在「仓储 › 出入库作业 › 采购收货 › 寄存入库」办理。
        </div>
        )}
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待确认'], ['done', '已确认'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {label}<span className="tab-card-simple-count">{k === 'pending' ? list.filter((x) => !x.shipment.payableConfirmed && x.shipment.status !== 'void').length : k === 'done' ? list.filter((x) => x.shipment.payableConfirmed).length : list.length}</span>
            </button>
          ))}
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', alignSelf: 'center' }}>按采购发货单，不按采购单</span>
        </div>
        <PagePanel embedded={embedded}>
          <Table
            headers={['采购单号', '采购类型', '发货单号', '去向', '关联履约单', '供货方', '收货方', '商品/数量', '签收或入库', '差异', '确认应付', '操作']}
            rows={shown.map(({ doc, shipment }) => {
              const order = orderOf.get(doc.orderId ?? doc.childOrderId);
              const signed = shipment.items.reduce((s, it) => s + (it.signedQty ?? 0), 0);
              return [
                <span key="po" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{doc.code}</span>,
                <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{businessTypeLabelOf(doc)}</span>,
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
                  {!shipment.payableConfirmed && shipment.status !== 'void' && (
                    <Button size="sm" onClick={() => confirmDelivery(doc, shipment)}>确认交付</Button>
                  )}
                  {!shipment.payableConfirmed && shipment.status !== 'void' && <Button size="sm" variant="ghost" onClick={() => openDiff(doc, shipment)}>登记差异</Button>}
                  {shipment.payableConfirmed && <span style={{ fontSize: 'var(--text-xs)', color: '#01795D' }}>已确认应付</span>}
                </div>,
              ];
            })}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无直发的采购发货单</div>}
        </PagePanel>
      </div>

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

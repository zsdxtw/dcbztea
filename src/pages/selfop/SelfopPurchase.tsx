import { useMemo, useState } from 'react';
import { PageHead } from '../partner/PartnerUI';
import ContentHeader from '../../components/layout/ContentHeader';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import SelfOrderDetailDrawer from '../../components/selfop/SelfOrderDetailDrawer';
import { isSelfOrder } from './selfopShared';
import { teaProducts } from '../../data/teaProducts';
import { PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

const pill = (text: string, bg: string, color: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/** 自营履约 · 自营采购：以销定采采购单跟踪 + 发起备货采购（已并入管理后台采购菜单） */
export default function SelfopPurchase({ embedded = false }: { embedded?: boolean }) {
  const orders = useOrderFlowStore((s) => s.orders);
  const docs = usePurchaseStore((s) => s.docs);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [productId, setProductId] = useState(teaProducts[0].id);
  const [qty, setQty] = useState('10');
  const [destination, setDestination] = useState<'own_warehouse' | 'consign'>('own_warehouse');
  const [whId, setWhId] = useState('');
  const [notice, setNotice] = useState('');

  const selfOrders = useMemo(() => orders.filter(isSelfOrder), [orders]);
  const selfOrderIds = new Set(selfOrders.map((o) => o.id));
  const poList = useMemo(() => docs.filter((d) => (d.source === 'self' || d.type === 'sales') && selfOrderIds.has(d.childOrderId)), [docs, selfOrderIds]);
  const orderOf = (childOrderId: string) => selfOrders.find((o) => o.id === childOrderId);

  const submitApply = () => {
    if (!(Number(qty) > 0)) { setNotice('请填写数量'); return; }
    const wh = warehouses.find((w) => w.id === whId);
    usePurchaseStore.getState().createApplication({
      source: 'selfop', kind: 'stock', applicant: '自营运营',
      items: [{
        productId, productName: teaProducts.find((p) => p.id === productId)?.name ?? productId,
        spec: teaProducts.find((p) => p.id === productId)?.spec, qty: Number(qty),
        destination, warehouseId: wh?.id, warehouseName: wh?.name,
      }],
      remark: '自营履约发起备货采购',
    });
    setApplyOpen(false); setNotice('');
  };

  return (
    <div className={embedded ? '' : 'pk-page'}>
      {embedded ? (
        <ContentHeader title="自营采购" breadcrumbs={['采购', '采购管理', '自营采购']} />
      ) : (
        <PageHead
          eyebrow="采购"
          title="以销定采采购单"
          desc={<>自营供应方案提交后生成的以销定采采购单（共 {poList.length} 张，供货方仅限品牌商 / 供应商）：供货方确认 → 登记发货 → 入仓 / 直发；到货后回订单「出库发货」。也可以主动发起备货采购。</>}
          actions={<Button onClick={() => { setApplyOpen(true); setNotice(''); setWhId(warehouses.find((w) => w.category !== 'partner')?.id ?? ''); }}>发起备货采购</Button>}
        />
      )}
      <div className="pk-panel" style={{ padding: 0 }}>
        <Table
          headers={['采购单号', '关联销售订单', '供货方', '类型', '商品(已发/量)', '采购金额', '确认', '执行', '发货单', '操作']}
          rows={poList.map((d) => {
            const o = orderOf(d.childOrderId);
            return [
              <span key="c" className="cell-mono-emph">{d.code}</span>,
              <span key="so" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{d.childOrderCode}</span>,
              <span key="s" className="cell-emph">{d.supplierName}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_BUSINESS_TYPE_LABELS[purchaseBusinessTypeOf(d)]}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>
                {d.items[0]?.productName}{d.items.length > 1 ? ` 等${d.items.length}种` : ''}
                <span className="mono">（{d.items.reduce((s, it) => s + it.shippedQty, 0)}/{d.items.reduce((s, it) => s + it.quantity, 0)}）</span>
              </span>,
              <span key="a" className="mono">{money(d.amount)}</span>,
              <span key="ct">{pill(PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending'], '#EDF3FB', '#1D64B0')}</span>,
              <span key="et">{pill(PURCHASE_EXEC_LABELS[d.execStatus ?? 'pending_ship'], '#E1F5FE', '#0277BD')}</span>,
              <span key="sh" className="mono">{(d.shipments ?? []).length}</span>,
              <div key="act" className="row-actions">
                {o && <Button size="sm" variant="ghost" onClick={() => setSelectedId(o.id)}>去订单</Button>}
              </div>,
            ];
          })}
        />
        {poList.length === 0 && <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--color-neutral-400)' }}>暂无以销定采采购单（在订单详情「供应方案」提交采购后生成）</div>}
      </div>

      {selectedId && <SelfOrderDetailDrawer orderId={selectedId} onClose={() => setSelectedId(null)} />}

      {applyOpen && (
        <div className="category-dialog-overlay" onClick={() => setApplyOpen(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 'var(--space-3)' }}>发起备货采购</div>
            <div style={{ marginBottom: 'var(--space-2)' }}>
              <label className="drawer-label">商品</label>
              <select className="filter-select" style={{ width: '100%' }} value={productId} onChange={(e) => setProductId(e.target.value)}>
                {teaProducts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
              <div style={{ flex: 1 }}><label className="drawer-label">数量</label><input className="filter-input mono" style={{ width: '100%' }} type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} /></div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">去向</label>
                <select className="filter-select" style={{ width: '100%' }} value={destination} onChange={(e) => setDestination(e.target.value as typeof destination)}>
                  <option value="own_warehouse">入自有仓</option>
                  <option value="consign">寄存合作仓</option>
                </select>
              </div>
            </div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">收货仓</label>
              <select className="filter-select" style={{ width: '100%' }} value={whId} onChange={(e) => setWhId(e.target.value)}>
                <option value="">请选择</option>
                {warehouses.filter((w) => destination === 'own_warehouse' ? w.category !== 'partner' : w.category === 'partner' && (w.acceptsConsignment ?? true)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-3)' }}>提交后生成采购申请（CGSQ-），由采购员在「采购管理 → 采购申请」生成采购单。</div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setApplyOpen(false)}>取消</Button>
              <Button onClick={submitApply}>提交申请</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

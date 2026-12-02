import { useEffect, useMemo, useState } from 'react';
import Button from '../common/Button';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../common/DetailDrawer';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { EXTERNAL_CHANNEL_LABELS, platformLabelOf } from '../../data/externalOrders';
import { resolveSupplierQuote } from '../../utils/purchasePricing';
import { selfStageOf, STAGE_META } from './selfStage';
import {
  FULFILLMENT_STAGE_LABELS, FULFILLMENT_STAGE_COLORS, stageOfOrder, fulfillmentTimes,
} from '../../utils/fulfillment';
import { PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_DOC_TYPE_LABELS } from '../../types';
import type { PurchaseShipmentDestination, SelfShipment } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;
const LOGISTICS = ['顺丰速运', '京东物流', '德邦物流', '中通快递', '圆通速递'];
const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

interface PlanRow {
  productId: string;
  productName: string;
  orderQty: number;
  ownUse: string;
  consignUse: string;
  purchaseQty: string;
  supplierId: string;
  destination: PurchaseShipmentDestination;
  warehouseId: string;
  consignWarehouseId: string;
}

export default function SelfOrderDetailDrawer({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const store = useOrderFlowStore;
  const orders = useOrderFlowStore((s) => s.orders);
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const suppliers = useSupplierStore((s) => s.suppliers);
  const invBatches = useInventoryStore((s) => s.batches);
  const current = orders.find((o) => o.id === orderId) ?? null;
  const currentPos = useMemo(() => (current ? purchaseDocs.filter((d) => d.childOrderId === current.id || d.orderId === current.id) : []), [purchaseDocs, current]);

  const [returning, setReturning] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitQty, setSplitQty] = useState<Record<string, string>>({});
  const [planOpen, setPlanOpen] = useState(false);
  const [planRows, setPlanRows] = useState<PlanRow[]>([]);
  const [planError, setPlanError] = useState('');
  const [outboundOpen, setOutboundOpen] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [company, setCompany] = useState('顺丰速运');
  const [tracking, setTracking] = useState('');

  useEffect(() => {
    setReturning(false); setSplitOpen(false); setSplitQty({}); setPlanOpen(false); setPlanError(''); setOutboundOpen(false); setPayingId(null);
  }, [orderId]);

  if (!current) return null;
  const stage = selfStageOf(current, currentPos);
  const meta = STAGE_META[stage];
  const inv = useInventoryStore.getState();
  void invBatches;
  const ownWarehouses = inv.warehouses.filter((w) => w.category !== 'partner' && w.enabled);
  const consignWarehouses = inv.warehouses.filter((w) => w.category === 'partner' && w.enabled && (w.acceptsConsignment ?? true));
  const buySuppliers = suppliers.filter((s) => s.status === 'active' && (s.types.includes('brand') || s.types.includes('supplier')));

  const orderOutbounds = inv.outbounds.filter((o) => o.orderId === current.id && o.status !== 'void');

  const openPlan = () => {
    const ownDefault = inv.defaultOutboundWarehouse() ?? ownWarehouses[0];
    setPlanRows(current.items.map((it) => {
      const ownAvailable = inv.ownAvailableOf(it.productId);
      const ownUse = Math.min(it.quantity, ownAvailable);
      return {
        productId: it.productId, productName: it.productName, orderQty: it.quantity,
        ownUse: String(ownUse), consignUse: '0', purchaseQty: String(Math.max(0, it.quantity - ownUse)),
        supplierId: buySuppliers[0]?.id ?? '',
        destination: 'customer', warehouseId: ownDefault?.id ?? '',
        consignWarehouseId: consignWarehouses[0]?.id ?? '',
      };
    }));
    setPlanError(''); setPlanOpen(true);
  };

  const submitPlan = () => {
    for (const r of planRows) {
      const own = Number(r.ownUse) || 0;
      const consign = Number(r.consignUse) || 0;
      const purchase = Number(r.purchaseQty) || 0;
      if (own + consign + purchase < r.orderQty) { setPlanError(`「${r.productName}」库存直发 + 采购数量不足订单数量`); return; }
      if (own > 0 && own > inv.availableOf(r.productId, r.warehouseId)) { setPlanError(`「${r.productName}」自有仓可用不足`); return; }
      if (consign > 0 && (!r.consignWarehouseId || consign > inv.availableOf(r.productId, r.consignWarehouseId))) { setPlanError(`「${r.productName}」合作仓寄售可用不足或未选合作仓`); return; }
      if (purchase > 0 && !r.supplierId) { setPlanError(`请为「${r.productName}」的采购部分选择供货方`); return; }
      if (purchase > 0 && r.destination !== 'customer' && !r.warehouseId) { setPlanError(`请为「${r.productName}」选择收货仓`); return; }
    }
    const ownLines = planRows.filter((r) => Number(r.ownUse) > 0);
    if (ownLines.length > 0) {
      const whId = ownLines[0].warehouseId;
      const r = inv.createSalesOutbound({
        orderId: current.id, orderCode: current.code, customerName: current.customerName,
        warehouseId: whId, items: ownLines.map((x) => ({ productId: x.productId, qty: Number(x.ownUse) })),
        operator: '自营运营', reserve: true,
      });
      if (!r.ok) { setPlanError(r.msg); return; }
    }
    const consignLines = planRows.filter((r) => Number(r.consignUse) > 0);
    const consignGroups = new Map<string, PlanRow[]>();
    for (const r of consignLines) consignGroups.set(r.consignWarehouseId, [...(consignGroups.get(r.consignWarehouseId) ?? []), r]);
    for (const [whId, rows] of consignGroups) {
      if (!whId) { setPlanError('请选择寄售出库的合作仓'); return; }
      const r = inv.createSalesOutbound({
        orderId: current.id, orderCode: current.code, customerName: current.customerName,
        warehouseId: whId, items: rows.map((x) => ({ productId: x.productId, qty: Number(x.consignUse) })),
        operator: '自营运营', reserve: true,
      });
      if (!r.ok) { setPlanError(r.msg); return; }
    }
    // 采购部分：按供货方分组生成采购单（不同商品可选不同供货方 / 去向）
    const groups = new Map<string, PlanRow[]>();
    for (const r of planRows.filter((x) => Number(x.purchaseQty) > 0)) {
      groups.set(r.supplierId, [...(groups.get(r.supplierId) ?? []), r]);
    }
    for (const [supplierId, rows] of groups) {
      const supplier = suppliers.find((s) => s.id === supplierId);
      if (!supplier) { setPlanError('供货方不存在'); return; }
      const result = usePurchaseStore.getState().createDoc({
        type: 'sales', supplierId, supplierName: supplier.name, order: current, paymentStage: 'after_receipt',
        items: rows.map((r) => ({
          productId: r.productId, quantity: Number(r.purchaseQty),
          price: resolveSupplierQuote(supplierId, r.productId, r.productName).price,
          destination: r.destination,
          warehouseId: r.destination === 'customer' ? undefined : r.warehouseId,
          warehouseName: inv.warehouses.find((w) => w.id === r.warehouseId)?.name,
        })),
      });
      if (!result.ok) { setPlanError(result.msg); return; }
    }
    setPlanOpen(false);
  };

  const submitOutbound = (outboundId: string) => {
    const r = useInventoryStore.getState().pickOutbound(outboundId, { logisticsCompany: company, trackingNo: tracking, operator: '自营运营' });
    if (!r.ok) { alert(r.msg); return; }
    store.getState().advancePartner(current.id, 'shipping');
    setPayingId(null);
  };

  const ownShipments = current.selfShipments ?? [];
  const poPackages = currentPos.flatMap((d) => (d.shipments ?? []).filter((x) => x.status !== 'void').map((x) => ({
    id: x.id, packageNo: x.code, supplierName: d.supplierName,
    items: x.items.map((i) => ({ productName: i.productName, qty: i.qty })),
    logisticsCompany: x.logisticsCompany ?? '—', trackingNo: x.trackingNo ?? '—',
    status: x.status === 'accepted' ? 'delivered' : 'shipped', childOrderCode: d.childOrderCode,
  })));
  const allDelivered = ownShipments.every((x) => x.status === 'delivered') && poPackages.every((x) => x.status === 'delivered') && (ownShipments.length + poPackages.length) > 0;

  const renderShipmentRow = (pkg: SelfShipment) => (
    <div key={pkg.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-2) var(--space-3)', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-md)', flexWrap: 'wrap' }}>
      <span className="mono" style={{ fontWeight: 500, minWidth: 130 }}>{pkg.packageNo}</span>
      <span style={{ fontSize: 'var(--text-sm)', minWidth: 80 }}>{pkg.warehouseName}</span>
      <span style={{ fontSize: 'var(--text-sm)', flex: 1 }}>{pkg.items.map((i) => `${i.productName}×${i.qty}`).join('、')}</span>
      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{pkg.logisticsCompany} <span className="mono">{pkg.trackingNo}</span></span>
      {pkg.status === 'delivered' ? pill('#E0F2F1', '#00695C', '已妥投') : pill('#E1F5FE', '#0277BD', '运输中')}
      {pkg.status !== 'delivered' && <Button size="sm" variant="ghost" onClick={() => store.getState().deliverSelfShipment(current.id, pkg.id)}>模拟妥投</Button>}
    </div>
  );

  return (
    <DetailDrawer
      open
      onClose={onClose}
      badge="WB"
      title={current.code}
      statusTag={pill(meta.bg, meta.color, meta.label)}
      subtitle={`${platformLabelOf(current)} · ${EXTERNAL_CHANNEL_LABELS[current.sourceChannel]} · ${current.customerName} · ${money(current.totalAmount)}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          {current.processStatus === 'self_pending' && (
            <>
              <Button variant="danger" onClick={() => setReturning(true)}>退回分发</Button>
              <Button onClick={() => store.getState().acceptSelfOrder(current.id)}>接单</Button>
            </>
          )}
          {stage === 'accepted' && (
            <>
              <Button variant="ghost" onClick={() => { setSplitQty({}); setSplitOpen(true); }}>拆单</Button>
              <Button onClick={openPlan}>供应方案</Button>
            </>
          )}
          {stage === 'shipping' && !allDelivered && <Button onClick={() => store.getState().deliverSelfShipment(current.id)}>全部妥投（模拟物流）</Button>}
          {stage === 'transit' && <Button onClick={() => store.getState().confirmReceipt(current.id)}>确认收货</Button>}
        </>
      }
    >
      <DrawerSection title="订单信息">
        <InfoGrid>
          <InfoItem label="销售单编号" mono emph>{current.code}</InfoItem>
          {current.parentCode && <InfoItem label="关联母销售单" mono>{current.parentCode}</InfoItem>}
          <InfoItem label="客户">{current.customerName}（{current.customerType}）</InfoItem>
          <InfoItem label="订单金额" mono emph>{money(current.totalAmount)}</InfoItem>
          <InfoItem label="来源">{platformLabelOf(current)} · {EXTERNAL_CHANNEL_LABELS[current.sourceChannel]}</InfoItem>
          <InfoItem label="录入时间">{current.entryTime}</InfoItem>
          <InfoItem label="收货人">{current.receiver}（{current.receiverPhone}）</InfoItem>
          <InfoItem label="收货地址" span={3}>{current.receiverAddress}</InfoItem>
        </InfoGrid>
      </DrawerSection>

      <DrawerSection title="履约时间线">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          {(() => { const st = stageOfOrder(current); const sc = FULFILLMENT_STAGE_COLORS[st]; return pill(sc.bg, sc.color, FULFILLMENT_STAGE_LABELS[st]); })()}
          <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>待接单 → 已接单 → 运输中 / 妥投 → 已确收</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 12 }}>
          {fulfillmentTimes(current).map((t) => (
            <div key={t.label}>
              <div style={{ fontSize: 12, color: 'var(--color-neutral-500)', marginBottom: 2 }}>{t.label}</div>
              <div className="mono" style={{ fontSize: 13, fontWeight: 500, color: t.value === '—' ? 'var(--color-neutral-400)' : 'var(--color-neutral-800)', whiteSpace: 'nowrap' }}>{t.value}</div>
            </div>
          ))}
        </div>
      </DrawerSection>

      <DrawerSection title={`商品明细（${current.items.length} 种）`}>
        <table className="detail-inline-table">
          <thead><tr><th>商品名称</th><th>规格</th><th>订单数量</th><th>自有仓可用</th><th>寄售可用</th><th>已出库 / 采购</th></tr></thead>
          <tbody>
            {current.items.map((it) => {
              const outQty = orderOutbounds.filter((o) => o.status === 'done').flatMap((o) => o.items).filter((x) => x.productId === it.productId).reduce((s, x) => s + x.qty, 0);
              const poQty = currentPos.flatMap((d) => d.items).filter((x) => x.productId === it.productId).reduce((s, x) => s + x.quantity, 0);
              return (
                <tr key={it.productId}>
                  <td style={{ fontWeight: 500 }}>{it.productName}</td>
                  <td>{it.spec}</td>
                  <td className="mono">{it.quantity}</td>
                  <td className="mono" style={{ color: inv.ownAvailableOf(it.productId) > 0 ? '#01795D' : '#C13A54' }}>{inv.ownAvailableOf(it.productId)}</td>
                  <td className="mono" style={{ color: inv.consignAvailableOf(it.productId) > 0 ? '#0DAFC6' : undefined }}>{inv.consignAvailableOf(it.productId)}</td>
                  <td className="mono">{outQty} / {poQty}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </DrawerSection>

      {current.processStatus === 'self_pending' && returning && (
        <DrawerSection title="接单（自营）">
          <div style={{ padding: 'var(--space-3)', border: '1px solid #FBEDEF', background: '#FFF8F9', borderRadius: 'var(--radius-md)' }}>
            <div style={{ fontSize: 'var(--text-sm)', lineHeight: 1.7, marginBottom: 'var(--space-2)' }}>
              确认退回 <strong className="mono">{current.code}</strong> 至履约分配？退回后重新进入分发-待处理。
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <Button variant="ghost" size="sm" onClick={() => setReturning(false)}>关闭</Button>
              <Button variant="danger" size="sm" onClick={() => { store.getState().returnToDistribute(current.id); setReturning(false); onClose(); }}>确认退回</Button>
            </div>
          </div>
        </DrawerSection>
      )}

      {stage === 'accepted' && (
        <DrawerSection title="执行操作（已接单）">
          {splitOpen ? (
            <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-2)' }}>
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 500, marginBottom: 'var(--space-2)' }}>拆单 · 按商品+数量拆出子订单</div>
              <table className="detail-inline-table">
                <thead><tr><th>商品</th><th>剩余数量</th><th>拆出数量</th></tr></thead>
                <tbody>
                  {current.items.map((it) => (
                    <tr key={it.productId}>
                      <td>{it.productName}</td>
                      <td className="mono">{it.quantity}</td>
                      <td><input className="filter-input mono" type="number" min={0} max={it.quantity} placeholder="0" value={splitQty[it.productName] ?? ''} style={{ width: 90 }} onChange={(e) => setSplitQty((f) => ({ ...f, [it.productName]: e.target.value }))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
                <Button size="sm" variant="ghost" onClick={() => setSplitOpen(false)}>关闭</Button>
                <Button size="sm" disabled={!current.items.some((it) => Number(splitQty[it.productName] ?? 0) > 0)} onClick={() => {
                  const parts = current.items.map((it) => ({ productName: it.productName, quantity: Number(splitQty[it.productName] ?? 0) })).filter((x) => x.quantity > 0);
                  store.getState().splitOrder(current.id, parts);
                  setSplitOpen(false);
                }}>确认拆单</Button>
              </div>
            </div>
          ) : planOpen ? (
            <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 4 }}>供应方案 · {current.code}</div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-2)' }}>
                每个商品行填库存直发（自有仓 / 合作仓寄售）和采购数量；采购部分选供货方（品牌商 / 供应商）和去向。库存直发提交后生成预留和待出库单。
              </div>
              <table className="detail-inline-table" style={{ marginBottom: 'var(--space-2)' }}>
                <thead><tr><th>商品</th><th>订单</th><th>自有仓可用</th><th>自有直发</th><th>寄售可用</th><th>寄售直发</th><th>采购数量</th><th>供货方</th><th>采购去向</th><th>收货仓</th></tr></thead>
                <tbody>
                  {planRows.map((r, i) => {
                    const upd = (patch: Partial<PlanRow>) => setPlanRows((rs) => rs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                    return (
                      <tr key={r.productId}>
                        <td style={{ fontWeight: 500 }}>{r.productName}</td>
                        <td className="mono">{r.orderQty}</td>
                        <td className="mono">{inv.ownAvailableOf(r.productId)}</td>
                        <td><input className="filter-input mono" style={{ width: 70 }} type="number" min={0} value={r.ownUse} onChange={(e) => upd({ ownUse: e.target.value })} /></td>
                        <td className="mono">{inv.consignAvailableOf(r.productId)}</td>
                        <td>
                          <input className="filter-input mono" style={{ width: 70 }} type="number" min={0} value={r.consignUse} onChange={(e) => upd({ consignUse: e.target.value })} />
                          {Number(r.consignUse) > 0 && (
                            <select className="filter-select" style={{ width: 120, marginTop: 4 }} value={r.consignWarehouseId} onChange={(e) => upd({ consignWarehouseId: e.target.value })}>
                              {consignWarehouses.filter((w) => inv.availableOf(r.productId, w.id) > 0).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                            </select>
                          )}
                        </td>
                        <td><input className="filter-input mono" style={{ width: 70 }} type="number" min={0} value={r.purchaseQty} onChange={(e) => upd({ purchaseQty: e.target.value })} /></td>
                        <td>
                          <select className="filter-select" style={{ width: 170 }} value={r.supplierId} onChange={(e) => upd({ supplierId: e.target.value })}>
                            <option value="">选择供货方</option>
                            {buySuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                        </td>
                        <td>
                          <select className="filter-select" style={{ width: 120 }} value={r.destination} onChange={(e) => upd({ destination: e.target.value as PurchaseShipmentDestination })}>
                            <option value="customer">直发客户</option>
                            <option value="own_warehouse">入自有仓</option>
                            <option value="consign">寄存合作仓</option>
                          </select>
                        </td>
                        <td>
                          {r.destination === 'customer' ? <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>客户收货信息</span> : (
                            <select className="filter-select" style={{ width: 130 }} value={r.warehouseId} onChange={(e) => upd({ warehouseId: e.target.value })}>
                              <option value="">选择仓</option>
                              {inv.warehouses.filter((w) => r.destination === 'own_warehouse' ? w.category !== 'partner' : w.category === 'partner').map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                            </select>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {planError && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{planError}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
                <Button variant="ghost" size="sm" onClick={() => setPlanOpen(false)}>关闭</Button>
                <Button size="sm" onClick={submitPlan}>提交方案</Button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <Button size="sm" variant="ghost" onClick={() => { setSplitQty({}); setSplitOpen(true); }}>拆单</Button>
              <Button size="sm" onClick={openPlan}>供应方案</Button>
              {orderOutbounds.filter((o) => o.status === 'pending').length > 0 && <Button size="sm" variant="ghost" onClick={() => setOutboundOpen((v) => !v)}>出库发货（{orderOutbounds.filter((o) => o.status === 'pending').length}）</Button>}
            </div>
          )}
          {outboundOpen && (
            <div style={{ marginTop: 'var(--space-2)' }}>
              {orderOutbounds.filter((o) => o.status === 'pending').map((o) => (
                <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', padding: 'var(--space-2) 0', borderBottom: '1px dashed var(--color-neutral-100)', flexWrap: 'wrap' }}>
                  <span className="mono" style={{ fontWeight: 500 }}>{o.code}</span>
                  <span style={{ fontSize: 'var(--text-sm)' }}>{o.warehouseName}{o.consign ? ' · 寄售' : ''}</span>
                  <span style={{ fontSize: 'var(--text-sm)' }}>{o.items.map((x) => `${x.productName}×${x.qty}`).join('、')}</span>
                  {payingId === o.id ? (
                    <>
                      <select className="filter-select" style={{ width: 110 }} value={company} onChange={(e) => setCompany(e.target.value)}>
                        {LOGISTICS.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <input className="filter-input mono" placeholder="快递单号" style={{ width: 150 }} value={tracking} onChange={(e) => setTracking(e.target.value)} />
                      <Button size="sm" disabled={!tracking.trim()} onClick={() => submitOutbound(o.id)}>确认出库</Button>
                      <Button size="sm" variant="ghost" onClick={() => setPayingId(null)}>取消</Button>
                    </>
                  ) : (
                    <Button size="sm" onClick={() => { setPayingId(o.id); setTracking(''); }}>出库发货</Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </DrawerSection>
      )}

      {currentPos.length > 0 && (
        <DrawerSection title={`采购单进度（${currentPos.length}）`}>
          <table className="detail-inline-table">
            <thead><tr><th>采购单号</th><th>类型</th><th>供货方</th><th>商品 / 数量</th><th>确认</th><th>执行</th><th>发货单</th></tr></thead>
            <tbody>
              {currentPos.map((d) => (
                <tr key={d.id}>
                  <td className="mono">{d.code}</td>
                  <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_DOC_TYPE_LABELS[d.type]}</td>
                  <td style={{ fontSize: 'var(--text-sm)' }}>{d.supplierName}</td>
                  <td style={{ fontSize: 'var(--text-sm)' }}>{d.items.map((x) => `${x.productName}×${x.quantity}`).join('、')}</td>
                  <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending']}</td>
                  <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_EXEC_LABELS[d.execStatus ?? 'pending_ship']}</td>
                  <td className="mono">{(d.shipments ?? []).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DrawerSection>
      )}

      {(ownShipments.length > 0 || poPackages.length > 0) && (
        <DrawerSection title={`发货包裹（${ownShipments.length + poPackages.length} 个）`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {ownShipments.map(renderShipmentRow)}
            {poPackages.map((pkg) => (
              <div key={pkg.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-2) var(--space-3)', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-md)', flexWrap: 'wrap' }}>
                <span className="mono" style={{ fontWeight: 500, minWidth: 130 }}>{pkg.packageNo}</span>
                <span style={{ fontSize: 'var(--text-sm)', minWidth: 80 }}>{pkg.supplierName}</span>
                <span style={{ fontSize: 'var(--text-sm)', flex: 1 }}>{pkg.items.map((i) => `${i.productName}×${i.qty}`).join('、')}</span>
                <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{pkg.logisticsCompany} <span className="mono">{pkg.trackingNo}</span></span>
                {pkg.status === 'delivered' ? pill('#E0F2F1', '#00695C', '已妥投') : pill('#E1F5FE', '#0277BD', '运输中')}
                {pkg.status !== 'delivered' && <Button size="sm" variant="ghost" onClick={() => usePurchaseStore.getState().deliverPackage(pkg.childOrderCode, pkg.id)}>模拟妥投</Button>}
              </div>
            ))}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-2)' }}>全部包裹妥投后订单进入「妥投」，由管理后台确认收货。</div>
        </DrawerSection>
      )}

      {stage === 'transit' && (
        <DrawerSection title="妥投 · 待确认收货">
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.7 }}>全部包裹已投递，待客户确认收货；确收后进入销售结算。</div>
        </DrawerSection>
      )}
      {stage === 'confirmed' && (
        <DrawerSection title="已确收">
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.7 }}>客户已确认收货，分发状态分发已完成。</div>
        </DrawerSection>
      )}

      <DrawerSection title="处理轨迹">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          {current.history.map((h, i) => (
            <div key={i} style={{ display: 'flex', gap: 'var(--space-3)', fontSize: 'var(--text-sm)' }}>
              <span className="mono" style={{ color: 'var(--color-neutral-400)', flexShrink: 0 }}>{h.time}</span>
              <span style={{ fontWeight: 500, flexShrink: 0 }}>{h.action}</span>
              {h.detail && <span style={{ color: 'var(--color-neutral-500)' }}>{h.detail}</span>}
            </div>
          ))}
        </div>
      </DrawerSection>
    </DetailDrawer>
  );
}

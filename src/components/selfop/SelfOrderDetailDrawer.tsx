import { useEffect, useMemo, useState } from 'react';
import { specOfProduct, productDisplayName } from '../../utils/productSpec';
import Button from '../common/Button';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../common/DetailDrawer';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { EXTERNAL_CHANNEL_LABELS, platformLabelOf } from '../../data/externalOrders';
import { selfStageOf, acceptedSub, STAGE_META } from './selfStage';
import { buildSelfLedger } from '../../utils/selfLedger';
import {
  FULFILLMENT_STAGE_LABELS, FULFILLMENT_STAGE_COLORS, stageOfOrder, fulfillmentTimes,
} from '../../utils/fulfillment';
import {
  PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf, DELIVERY_MODE_LABELS,
} from '../../types';
import type { SelfShipment } from '../../types';
import SelfOutboundDialog from './SelfOutboundDialog';
import SelfDemandDialog from './SelfDemandDialog';
import { ProductItemsTable } from '../../pages/sales/SalesOrderDetail';
import ShipmentRecordsTable from '../business/ShipmentRecordsTable';
import { buildFulfillGroup } from '../../utils/fulfillmentRows';
import { fulfillmentNoOf } from '../../utils/orderCodes';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;
const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

export default function SelfOrderDetailDrawer({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const store = useOrderFlowStore;
  const orders = useOrderFlowStore((s) => s.orders);
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const outbounds = useInventoryStore((s) => s.outbounds);
  const batches = useInventoryStore((s) => s.batches);
  const current = orders.find((o) => o.id === orderId) ?? null;

  const [splitOpen, setSplitOpen] = useState(false);
  const [splitQty, setSplitQty] = useState<Record<string, string>>({});
  const [outboundOpen, setOutboundOpen] = useState(false);
  const [demandOpen, setDemandOpen] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setSplitOpen(false); setSplitQty({}); setOutboundOpen(false); setDemandOpen(false); setNotice('');
  }, [orderId]);

  const currentPos = useMemo(
    () => (current ? purchaseDocs.filter((d) => d.childOrderId === current.id || d.orderId === current.id) : []),
    [purchaseDocs, current],
  );
  const currentApps = useMemo(
    () => (current ? applications.filter((a) => a.orderId === current.id) : []),
    [applications, current],
  );

  const inv = useInventoryStore.getState();
  const ledger = useMemo(
    () => (current
      ? buildSelfLedger({ order: current, outbounds, applications, docs: purchaseDocs })
      : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current, outbounds, applications, purchaseDocs, batches],
  );

  if (!current || !ledger) return null;

  const stage = selfStageOf(current, currentPos, { shipped: ledger.shipped, ordered: ledger.ordered });
  const meta = STAGE_META[stage];
  const canArrange = stage === 'accepted' && ledger.allocatable > 0;
  /* 包裹明细与列表同口径（一履约单最多 1 条发货记录、可含多个内部包裹） */
  const group = buildFulfillGroup(current, purchaseDocs);
  const packages = group.packages;
  const shippedText = { shipped: group.shippedQty, ordered: group.orderedQty };

  const ownShipments = current.selfShipments ?? [];
  const poPackages = currentPos.flatMap((d) => (d.shipments ?? []).filter((x) => x.status !== 'void').map((x) => ({
    id: x.id, packageNo: x.code, supplierName: d.supplierName,
    items: x.items.map((i) => ({ productName: i.productName, qty: i.qty })),
    logisticsCompany: x.logisticsCompany ?? '—', trackingNo: x.trackingNo ?? '—',
    status: x.status === 'accepted' ? 'delivered' : 'shipped', childOrderCode: d.childOrderCode,
  })));
  const allDelivered = ownShipments.every((x) => x.status === 'delivered')
    && poPackages.every((x) => x.status === 'delivered')
    && (ownShipments.length + poPackages.length) > 0;

  const renderShipmentRow = (pkg: SelfShipment) => (
    <div key={pkg.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-2) var(--space-3)', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-md)', flexWrap: 'wrap' }}>
      <span className="mono" style={{ fontWeight: 500, minWidth: 130 }}>{pkg.packageNo}</span>
      <span style={{ fontSize: 'var(--text-sm)', minWidth: 80 }}>{pkg.warehouseName}</span>
      <span style={{ fontSize: 'var(--text-sm)', flex: 1 }}>{pkg.items.map((i) => `${productDisplayName(i.productName, i.productId)}×${i.qty}`).join('、')}</span>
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
          {canArrange && (
            <>
              <Button variant="ghost" onClick={() => { setSplitQty({}); setSplitOpen((v) => !v); }}>拆单</Button>
              <Button variant="ghost" onClick={() => { setNotice(''); setDemandOpen(true); }}>以销定采</Button>
              <Button onClick={() => { setNotice(''); setOutboundOpen(true); }}>出库发货</Button>
            </>
          )}
          {stage === 'shipping' && !allDelivered && <Button onClick={() => store.getState().deliverSelfShipment(current.id)}>全部妥投（模拟物流）</Button>}
          {stage === 'transit' && <Button onClick={() => store.getState().confirmReceipt(current.id)}>确认收货</Button>}
        </>
      }
    >
      {notice && (
        <div style={{ padding: '8px 12px', background: '#E8F5E9', color: '#01795D', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-3)' }}>{notice}</div>
      )}

      <DrawerSection title={`商品明细（${current.items.length} 种 · 已发 ${ledger.shipped}/${ledger.ordered} 件）`}>
        <ProductItemsTable
          items={current.items}
          customerCode={current.customerCode}
          customerName={current.customerName}
          salesPath={current.salesPath}
          platformCustomerId={current.platformCustomerId}
          platform={current.platform}
          platformRateSnapshot={current.platformRateSnapshot}
          footerAmount={current.totalAmount}
          extraHead="发货进度"
          extraCell={(it) => {
            const l = ledger.byProduct[it.productId];
            if (!l) return null;
            return (
              <span>
                <span className="mono" style={{ fontWeight: 500, color: l.shipped > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>已发 {l.shipped} / {l.ordered}</span>
                {(l.pendingOutbound > 0 || l.purchasing > 0) && (
                  <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}>
                    {[l.pendingOutbound > 0 ? `待出库 ${l.pendingOutbound}` : '', l.purchasing > 0 ? `采购中 ${l.purchasing}` : ''].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
            );
          }}
        />
      </DrawerSection>

      <DrawerSection title={`包裹明细（${packages.length} 个包裹 · 已发 ${shippedText.shipped}/${shippedText.ordered} 件）`}>
        <ShipmentRecordsTable
          packages={packages}
          onDeliver={(pid) => store.getState().deliverSelfShipment(current.id, pid)}
          onConfirm={(pid) => store.getState().confirmShipment(current.id, pid)}
        />
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-2)', lineHeight: 1.7 }}>
          部分发货时发出部分生成新履约单（同 m 下下一个未用 n），未发剩余保留原履约单号；一次发货多包裹仅占 1 个 n 并共享内部 shipmentId，不再生成对外发货单号。全部包裹确收后订单进入「已确收」。
        </div>
      </DrawerSection>

      {(currentApps.length > 0 || currentPos.length > 0) && (
        <DrawerSection title={`采购进度（申请 ${currentApps.length} · 采购单 ${currentPos.length}）`}>
          {currentApps.length > 0 && (
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-2)' }}>
              <thead><tr><th>采购申请</th><th>场景</th><th>允许直发</th><th>商品 / 数量</th><th>期望到货</th><th>状态</th><th>已转采购单</th></tr></thead>
              <tbody>
                {currentApps.map((a) => (
                  <tr key={a.id}>
                    <td className="mono">{a.code}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{a.kind === 'sales' ? '以销定采' : '采购备货'}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{(a.allowDirect ?? true) ? '允许' : '仅入库'}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{a.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}</td>
                    <td className="mono" style={{ fontSize: 'var(--text-sm)' }}>{a.expectedDate ?? '—'}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{a.status === 'pending' ? '待下单' : a.status === 'ordered' ? '已转采购单' : '已取消'}</td>
                    <td className="mono" style={{ fontSize: 'var(--text-xs)' }}>{a.docCode ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {currentPos.length > 0 && (
            <table className="detail-inline-table">
              <thead><tr><th>采购单号</th><th>类型</th><th>供货方</th><th>商品 / 数量</th><th>确认</th><th>执行</th><th>包裹数</th></tr></thead>
              <tbody>
                {currentPos.map((d) => (
                  <tr key={d.id}>
                    <td className="mono">{d.code}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_BUSINESS_TYPE_LABELS[purchaseBusinessTypeOf(d)]}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{d.supplierName}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{d.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.quantity}`).join('、')}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending']}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_EXEC_LABELS[d.execStatus ?? 'pending_ship']}</td>
                    <td className="mono">{(d.shipments ?? []).length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-2)' }}>
            采购进度只读：供货方、采购价与直发 / 入库数量由采购在「采购 → 采购管理 → 采购申请 → 生成采购单」确定。
          </div>
        </DrawerSection>
      )}

      <DrawerSection title="订单与收货信息">
        <InfoGrid>
          <InfoItem label="销售履约单号" mono emph>{fulfillmentNoOf(current.code, current.parentCode)}</InfoItem>
          {current.parentCode && <InfoItem label="关联母销售单" mono>{current.parentCode}</InfoItem>}
          <InfoItem label="客户">{current.customerName}（{current.customerType}）</InfoItem>
          <InfoItem label="订单金额" mono emph>{money(current.totalAmount)}</InfoItem>
          <InfoItem label="来源">{platformLabelOf(current)} · {EXTERNAL_CHANNEL_LABELS[current.sourceChannel]}</InfoItem>
          <InfoItem label="录入时间">{current.entryTime}</InfoItem>
          <InfoItem label="收货人">{current.receiver}（{current.receiverPhone}）</InfoItem>
          <InfoItem label="配送方式">{DELIVERY_MODE_LABELS[current.deliveryMode ?? 'direct']}</InfoItem>
          <InfoItem label="收货地址" span={3}>{current.receiverAddress}</InfoItem>
          {current.deliveryMode === 'warehouse' && (
            <>
              <InfoItem label="入仓收货人">{current.warehouseReceiver || '—'}（{current.warehousePhone || '—'}）</InfoItem>
              <InfoItem label="入仓地址" span={3}>{`${current.warehouseRegion ?? ''}${current.warehouseAddress ?? ''}` || '—'}</InfoItem>
            </>
          )}
        </InfoGrid>
      </DrawerSection>

      <DrawerSection title="履约时间线">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          {(() => { const st = stageOfOrder(current); const sc = FULFILLMENT_STAGE_COLORS[st]; return pill(sc.bg, sc.color, FULFILLMENT_STAGE_LABELS[st]); })()}
          <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>待接单 → 已接单 → 运输中 → 已妥投 → 已确收（按包裹确收）</span>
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

      {splitOpen && canArrange && (
        <DrawerSection title="拆单 · 按商品+数量拆出子订单">
          <table className="detail-inline-table">
            <thead><tr><th>商品</th><th>可安排数量</th><th>拆出数量</th></tr></thead>
            <tbody>
              {ledger.lines.map((l) => (
                <tr key={l.productId}>
                  <td>{productDisplayName(l.productName, l.productId)}</td>
                  <td className="mono">{l.allocatable}</td>
                  <td><input className="filter-input mono" type="number" min={0} max={l.allocatable} placeholder="0" value={splitQty[l.productName] ?? ''} style={{ width: 90 }} onChange={(e) => setSplitQty((f) => ({ ...f, [l.productName]: e.target.value }))} /></td>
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
        </DrawerSection>
      )}

      {stage === 'transit' && (
        <DrawerSection title="待确收">
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.7 }}>全部包裹已投递，待客户确认收货；确收后进入销售结算。</div>
        </DrawerSection>
      )}
      {stage === 'confirmed' && (
        <DrawerSection title="已确收">
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.7 }}>客户已确认收货，分发状态为分发已完成。</div>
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

      {outboundOpen && (
        <SelfOutboundDialog
          order={current}
          ledger={ledger}
          onClose={() => setOutboundOpen(false)}
          onDone={(msg) => { setOutboundOpen(false); setNotice(msg); }}
        />
      )}
      {demandOpen && (
        <SelfDemandDialog
          order={current}
          ledger={ledger}
          onClose={() => setDemandOpen(false)}
          onDone={(msg) => { setDemandOpen(false); setNotice(msg); }}
        />
      )}
    </DetailDrawer>
  );
}

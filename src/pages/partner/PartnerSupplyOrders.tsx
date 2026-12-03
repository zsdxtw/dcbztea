/**
 * 合作商工作台 · 供货订单（设计文档 6.3 / 8.8）
 * 给品牌商和供应商开放：备货采购 / 以销定采的采购单在这里接单、登记发货、确认寄存入库、给寄售库存代发货。
 * 转派履约仍在「订单管理」。
 */
import { useMemo, useState } from 'react';
import { PageHead } from './PartnerUI';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { getPartnerAuth } from './PartnerLayout';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_DESTINATION_LABELS } from '../../types';
import type { PurchaseDoc, PurchaseShipment, PurchaseShipmentDestination } from '../../types';

export default function PartnerSupplyOrders() {
  const auth = getPartnerAuth();
  const suppliers = useSupplierStore((s) => s.suppliers);
  const docs = usePurchaseStore((s) => s.docs);
  const returns = usePurchaseStore((s) => s.returns);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const outbounds = useInventoryStore((s) => s.outbounds);
  const partner = suppliers.find((s) => s.id === auth?.supplierId) ?? suppliers.find((s) => s.terminal.enabled && s.terminal.username === auth?.username);
  const supplierId = partner?.id ?? '';
  const myWarehouseIds = new Set(warehouses.filter((w) => w.supplierId === supplierId).map((w) => w.id));

  const [tab, setTab] = useState<'pending' | 'accepted' | 'shipped' | 'consign' | 'done' | 'return'>('pending');
  const [shipping, setShipping] = useState<PurchaseDoc | null>(null);
  const [destination, setDestination] = useState<PurchaseShipmentDestination>('own_warehouse');
  const [warehouseId, setWarehouseId] = useState('');
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [company, setCompany] = useState('顺丰速运');
  const [tracking, setTracking] = useState('');
  const [notice, setNotice] = useState('');
  const [consignShipment, setConsignShipment] = useState<{ doc: PurchaseDoc; shipment: PurchaseShipment } | null>(null);
  const [consignQty, setConsignQty] = useState<Record<string, string>>({});

  const myDocs = useMemo(() => docs.filter((d) => d.supplierId === supplierId && (d.type === 'stock' || d.type === 'sales')), [docs, supplierId]);
  const myOutbounds = outbounds.filter((o) => o.status === 'pending' && o.consign && myWarehouseIds.has(o.warehouseId));
  const myReturns = returns.filter((r) => r.supplierId === supplierId && ['returning', 'pending_supplier'].includes(r.status));

  const shown = myDocs.filter((d) => {
    if (tab === 'pending') return d.confirmStatus === 'pending';
    if (tab === 'accepted') return d.confirmStatus === 'confirmed' && d.items.some((it) => it.shippedQty < it.quantity);
    if (tab === 'shipped') return (d.shipments ?? []).some((s) => s.status === 'pending_consign');
    if (tab === 'done') return d.settleStatus === 'settled' || (d.execStatus === 'completed' && d.settleStatus !== 'none');
    return true;
  });

  if (!partner) {
    return <div className="pk-page"><PageHead eyebrow="供货" title="供货订单" desc="当前登录账号未关联合作商档案。" /></div>;
  }

  const openShip = (d: PurchaseDoc) => {
    setShipping(d);
    const first = d.items[0];
    setDestination((first?.destination as PurchaseShipmentDestination) ?? 'own_warehouse');
    /* 采购单未指定寄存仓时留空，由合作商在发货时选择自己名下的合作仓 */
    setWarehouseId(first?.warehouseId ?? '');
    setQtys(Object.fromEntries(d.items.map((it) => [it.productId, String(Math.max(0, it.quantity - it.shippedQty))])));
    setCompany('顺丰速运'); setTracking(''); setNotice('');
  };
  const submitShip = () => {
    if (!shipping) return;
    if (destination !== 'customer' && !warehouseId) {
      setNotice(destination === 'consign' ? '请选择寄存的本合作商仓库' : '请选择收货仓');
      return;
    }
    const r = usePurchaseStore.getState().registerShipmentByDoc(shipping.id, {
      destination,
      warehouseId: destination === 'customer' ? undefined : warehouseId,
      items: Object.entries(qtys).map(([productId, qty]) => ({ productId, qty: Number(qty) })),
      logisticsCompany: destination === 'customer' ? company : undefined,
      trackingNo: destination === 'customer' ? tracking : undefined,
      operator: partner.name,
    });
    if (!r.ok) { setNotice(r.msg); return; }
    setShipping(null);
  };

  const openConsign = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    setConsignShipment({ doc, shipment });
    setConsignQty(Object.fromEntries(shipment.items.map((it) => [it.productId, String(it.qty)])));
  };

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="供货"
        title="供货订单"
        desc={<>品牌商 / 供应商的备货采购与以销定采采购单：接单、登记发货、确认寄存入库、寄售代发。转派履约单请到「订单管理」处理。</>}
      />
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {([['pending', '待确认'], ['accepted', '已接单'], ['shipped', '已发货 · 待寄存入库'], ['done', '已完成'], ['all', '全部'], ['return', '退货']] as const).map(([k, label]) => (
          <button key={k} className={`pk-tab${tab === k ? ' active' : ''}`} onClick={() => setTab(k as typeof tab)} style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid var(--color-neutral-200)', background: tab === k ? 'var(--color-module-current-base)' : '#fff', color: tab === k ? '#fff' : 'inherit', fontSize: 13, cursor: 'pointer' }}>
            {label}
          </button>
        ))}
        <span style={{ marginLeft: 'auto', alignSelf: 'center', fontSize: 12, color: 'var(--color-neutral-400)' }}>寄售代发 {myOutbounds.length} 单</span>
      </div>

      {tab === 'return' ? (
        <div className="pk-panel" style={{ padding: 0 }}>
          <Table
            headers={['退货单号', '原采购单', '退货商品/数量', '退货金额', '原因', '状态', '操作']}
            rows={myReturns.map((r) => [
              <span key="c" className="cell-mono-emph">{r.code}</span>,
              <span key="p" className="mono" style={{ fontSize: 12 }}>{r.docCode}</span>,
              <span key="i" style={{ fontSize: 12 }}>{r.items.map((x) => `${x.productName}×${x.qty}`).join('、')}</span>,
              <span key="a" className="mono">¥{r.amount.toLocaleString()}</span>,
              <span key="r" style={{ fontSize: 12 }}>{r.reason}</span>,
              <span key="s" style={{ fontSize: 12 }}>{r.status === 'returning' ? '退货在途' : '待确认收回'}</span>,
              <Button key="act" size="sm" variant="ghost" onClick={() => { const x = usePurchaseStore.getState().completeReturn(r.id, partner.name); if (!x.ok) alert(x.msg); }}>确认收回</Button>,
            ])}
          />
          {myReturns.length === 0 && <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--color-neutral-400)' }}>暂无待处理退货</div>}
        </div>
      ) : (
        <>
          <div className="pk-panel" style={{ padding: 0 }}>
            <Table
              headers={['采购单号', '采购类型', '去向', '商品/数量', '采购金额', '确认', '执行', '操作']}
              rows={shown.map((d) => [
                <span key="c" className="cell-mono-emph">{d.code}</span>,
                <span key="t" style={{ fontSize: 12 }}>{d.type === 'stock' ? '备货采购' : '以销定采'}</span>,
                <span key="d" style={{ fontSize: 12 }}>{[...new Set(d.items.map((it) => it.destination).filter(Boolean))].map((x) => PURCHASE_DESTINATION_LABELS[x as PurchaseShipmentDestination]).join(' / ') || '—'}</span>,
                <span key="i" style={{ fontSize: 12 }}>{d.items.map((it) => `${it.productName}×${it.quantity}`).join('、')}</span>,
                <span key="a" className="mono">¥{d.amount.toLocaleString()}</span>,
                <span key="ct" style={{ fontSize: 12 }}>{PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending']}</span>,
                <span key="et" style={{ fontSize: 12 }}>{PURCHASE_EXEC_LABELS[d.execStatus ?? 'pending_ship']}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  {d.confirmStatus === 'pending' && <Button size="sm" onClick={() => usePurchaseStore.getState().confirmDoc(d.id)}>接单</Button>}
                  {d.confirmStatus === 'pending' && <Button size="sm" variant="ghost" onClick={() => usePurchaseStore.getState().rejectDoc(d.id, '供货方拒绝接单')}>拒绝</Button>}
                  {d.confirmStatus === 'confirmed' && d.items.some((it) => it.shippedQty < it.quantity) && <Button size="sm" onClick={() => openShip(d)}>登记发货</Button>}
                  {(d.shipments ?? []).filter((s) => s.status === 'pending_consign').map((s) => (
                    <Button key={s.id} size="sm" onClick={() => openConsign(d, s)}>确认寄存入库（{s.code}）</Button>
                  ))}
                </div>,
              ])}
            />
            {shown.length === 0 && <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--color-neutral-400)' }}>当前分类下暂无供货订单</div>}
          </div>

          {myOutbounds.length > 0 && (
            <div className="pk-panel" style={{ padding: 0, marginTop: 16 }}>
              <div style={{ padding: '12px 16px', fontSize: 14, fontWeight: 600 }}>寄售代发 · 待发货出库单</div>
              <Table
                headers={['出库单号', '履约单', '寄售仓', '商品/数量', '操作']}
                rows={myOutbounds.map((o) => [
                  <span key="c" className="cell-mono-emph">{o.code}</span>,
                  <span key="o" className="mono" style={{ fontSize: 12 }}>{o.orderCode}</span>,
                  <span key="w" style={{ fontSize: 12 }}>{o.warehouseName}</span>,
                  <span key="i" style={{ fontSize: 12 }}>{o.items.map((x) => `${x.productName}×${x.qty}`).join('、')}</span>,
                  <Button key="act" size="sm" onClick={() => {
                    const tracking = prompt('请输入快递单号');
                    if (!tracking) return;
                    const r = useInventoryStore.getState().pickOutbound(o.id, { logisticsCompany: '顺丰速运', trackingNo: tracking, operator: partner.name });
                    if (!r.ok) alert(r.msg);
                  }}>按出库单发货</Button>,
                ])}
              />
            </div>
          )}
        </>
      )}

      {shipping && (
        <div className="category-dialog-overlay" onClick={() => setShipping(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 720 }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>登记发货 · {shipping.code}</div>
            {shipping.type === 'sales' && (() => {
              const requested = shipping.requestedAmount ?? shipping.items.reduce((s, i) => s + (i.requestedQty ?? i.quantity), 0);
              const actual = shipping.items.reduce((s, i) => s + i.quantity, 0);
              const surplus = Math.max(0, actual - requested);
              return (
                <div style={{ fontSize: 12, color: '#8A6A12', background: '#FBF3E2', padding: '8px 12px', borderRadius: 8, marginBottom: 12, lineHeight: 1.7 }}>
                  以销定采：发货方式为 <strong>{shipping.deliveryMode === 'direct' ? '直发客户' : '先入仓再发货'}</strong>。
                  申请数量 <strong>{requested}</strong>，采购数量 <strong>{actual}</strong>
                  {surplus > 0 && <>，多余 <strong>{surplus}</strong> 件请单独发往 <strong>{shipping.surplusWarehouseName ?? '（未指定）'}</strong></>}。
                </div>
              );
            })()}
            <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
              <div>
                <label className="drawer-label">去向</label>
                <select className="filter-select" value={destination} onChange={(e) => { setDestination(e.target.value as PurchaseShipmentDestination); setWarehouseId(''); }}>
                  <option value="customer">直发客户</option>
                  <option value="own_warehouse">入淡茶自有仓</option>
                  <option value="consign">寄存合作仓</option>
                </select>
              </div>
              {destination !== 'customer' && (
                <div>
                  <label className="drawer-label">收货仓</label>
                  <select className="filter-select" style={{ minWidth: 200 }} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                    <option value="">{destination === 'consign' ? '请选择本合作商仓库' : '请选择收货仓'}</option>
                    {warehouses.filter((w) => destination === 'own_warehouse' ? w.category !== 'partner' : w.supplierId === supplierId && w.category === 'partner').map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
              )}
              {destination === 'customer' && (
                <>
                  <div><label className="drawer-label">物流公司</label><input className="filter-input" style={{ width: 130 }} value={company} onChange={(e) => setCompany(e.target.value)} /></div>
                  <div><label className="drawer-label">物流单号</label><input className="filter-input mono" style={{ width: 150 }} value={tracking} onChange={(e) => setTracking(e.target.value)} /></div>
                </>
              )}
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 12 }}>
              <thead><tr><th>商品</th><th>采购数量</th><th>已发</th><th>本次发货</th></tr></thead>
              <tbody>
                {shipping.items.map((it) => (
                  <tr key={it.productId}>
                    <td style={{ fontWeight: 500 }}>{it.productName}</td>
                    <td className="mono">{it.quantity}</td>
                    <td className="mono">{it.shippedQty}</td>
                    <td><input className="filter-input mono" style={{ width: 90 }} type="number" min={0} value={qtys[it.productId] ?? ''} onChange={(e) => setQtys((m) => ({ ...m, [it.productId]: e.target.value }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <Button variant="ghost" onClick={() => setShipping(null)}>取消</Button>
              <Button onClick={submitShip}>确认发货</Button>
            </div>
          </div>
        </div>
      )}

      {consignShipment && (
        <div className="category-dialog-overlay" onClick={() => setConsignShipment(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 560 }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>确认寄存入库 · {consignShipment.shipment.code}</div>
            <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', marginBottom: 12 }}>寄存仓：{consignShipment.shipment.warehouseName}</div>
            {consignShipment.shipment.items.map((it) => (
              <div key={it.productId} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                <span style={{ flex: 1, fontSize: 13 }}>{it.productName}</span>
                <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>应寄存 {it.qty}</span>
                <input className="filter-input mono" style={{ width: 100 }} type="number" value={consignQty[it.productId] ?? ''} onChange={(e) => setConsignQty((m) => ({ ...m, [it.productId]: e.target.value }))} />
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setConsignShipment(null)}>取消</Button>
              <Button onClick={() => {
                const r = usePurchaseStore.getState().confirmConsignInbound(consignShipment.doc.id, consignShipment.shipment.id, {
                  items: consignShipment.shipment.items.map((it) => ({
                    productId: it.productId, qty: Number(consignQty[it.productId] ?? it.qty),
                    batchNo: `B${Date.now().toString().slice(-8)}`, productionDate: new Date().toISOString().slice(0, 10),
                  })),
                  operator: partner.name,
                });
                if (!r.ok) { alert(r.msg); return; }
                setConsignShipment(null);
              }}>确认寄存入库</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

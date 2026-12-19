/**
 * 合作商工作台 · 订单管理 · 供货订单
 * 给品牌商和供应商开放：备货采购 / 以销定采的采购单在这里接单、登记发货、确认寄存入库、给寄售库存代发货。
 * 页面结构与「销售订单」保持一致；转派履约仍在「订单管理 → 销售订单」。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PageHead, Pill, type PillTone } from './PartnerUI';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { getPartnerAuth } from './PartnerLayout';
import { usePurchaseStore } from '../../stores/purchaseStore';
import HScrollBox from '../../components/common/HScrollBox';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { productDisplayName } from '../../utils/productSpec';
import { PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_DESTINATION_LABELS, PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf } from '../../types';
import type {
  PurchaseConfirmStatus, PurchaseDoc, PurchaseExecStatus, PurchaseShipment, PurchaseShipmentDestination,
} from '../../types';

type SupplyTab = 'pending' | 'accepted' | 'shipped' | 'done' | 'all' | 'return';

const SUPPLY_TABS: { key: SupplyTab; label: string; icon: ReactNode }[] = [
  { key: 'pending', label: '待确认', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M10 6v4l2.5 1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
  { key: 'accepted', label: '已接单', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M7 10l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg> },
  { key: 'shipped', label: '已发货 · 待寄存入库', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><path d="M3 6.5h9V14H3zM12 9.5h3l2 3V14h-5" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><circle cx="6.5" cy="15.5" r="1.6" stroke="currentColor" strokeWidth="1.3"/><circle cx="14.5" cy="15.5" r="1.6" stroke="currentColor" strokeWidth="1.3"/></svg> },
  { key: 'done', label: '已完成', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><path d="M10 3l7 3v8l-7 3-7-3V6l7-3z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M7 10.5l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg> },
  { key: 'all', label: '全部', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M6.5 8h7M6.5 11.5h4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
  { key: 'return', label: '退货', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><path d="M5 6h8a4 4 0 010 8H8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><path d="M7.5 3.5L5 6l2.5 2.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg> },
];

const CONFIRM_TONE: Record<PurchaseConfirmStatus, PillTone> = {
  pending: 'amber', confirmed: 'green', rejected: 'red', cancelled: 'gray',
};
const EXEC_TONE: Record<PurchaseExecStatus, PillTone> = {
  pending_ship: 'amber', partial_ship: 'purple', fully_ship: 'blue', completed: 'green',
};

/** Tab 过滤口径（与销售订单的「全部 / 待接单 / 已接单 / 已发货 / 已完成」保持一致） */
const tabMatch = (d: PurchaseDoc, tab: SupplyTab): boolean => {
  if (tab === 'pending') return d.confirmStatus === 'pending';
  if (tab === 'accepted') return d.confirmStatus === 'confirmed' && d.items.some((it) => it.shippedQty < it.quantity);
  if (tab === 'shipped') return (d.shipments ?? []).some((s) => s.status === 'pending_consign');
  if (tab === 'done') return d.settleStatus === 'settled' || (d.execStatus === 'completed' && d.settleStatus !== 'none');
  return true;
};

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

  const [tab, setTab] = useState<SupplyTab>('pending');
  const [keyword, setKeyword] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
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

  /** 筛选后的数据：搜索 + 采购类型，再按 Tab 口径过滤 */
  const filtered = useMemo(() => {
    const kw = keyword.trim();
    return myDocs.filter((d) => {
      if (typeFilter && d.type !== typeFilter) return false;
      if (kw && !d.code.includes(kw) && !d.items.some((it) => it.productName.includes(kw))) return false;
      return true;
    });
  }, [myDocs, keyword, typeFilter]);

  const shown = useMemo(() => (tab === 'return' ? [] : filtered.filter((d) => tabMatch(d, tab))), [filtered, tab]);
  const counts = useMemo(() => {
    const out: Record<SupplyTab, number> = { pending: 0, accepted: 0, shipped: 0, done: 0, all: myDocs.length, return: myReturns.length };
    (['pending', 'accepted', 'shipped', 'done'] as const).forEach((k) => { out[k] = myDocs.filter((d) => tabMatch(d, k)).length; });
    return out;
  }, [myDocs, myReturns.length]);

  useEffect(() => { setPage(1); }, [tab, keyword, typeFilter]);

  const pagedShown = shown.slice((page - 1) * pageSize, page * pageSize);

  if (!partner) {
    return <div className="pk-page"><PageHead eyebrow="合作商终端 · 订单管理" title="供货订单" desc="当前登录账号未关联合作商档案。" /></div>;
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
        eyebrow="合作商终端 · 订单管理"
        title="供货订单"
        desc="品牌商 / 供应商的备货采购与以销定采采购单：接单、登记发货、确认寄存入库、寄售代发。转派履约的销售订单请到「订单管理 → 销售订单」处理。"
      />

      {/* 状态 Tab 卡片（与销售订单一致的样式） */}
      <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
        {SUPPLY_TABS.map((t) => (
          <button key={t.key} className={`tab-card-simple${tab === t.key ? ' active' : ''}`} onClick={() => setTab(t.key)}>
            {t.icon}
            {t.label}
            <span className="tab-card-simple-count">{counts[t.key]} 单</span>
          </button>
        ))}
      </div>

      {tab === 'return' ? (
        <div className="pk-panel">
          <div className="pk-panel-body">
            <div className="pk-table-panel" style={{ margin: 0 }}>
            <HScrollBox className="table-wrapper">
              <table>
                <thead>
                  <tr><th>序号</th><th>退货单号</th><th>原采购单</th><th>退货商品/数量</th><th>退货金额</th><th>原因</th><th>状态</th><th>操作</th></tr>
                </thead>
                <tbody>
                  {myReturns.map((r, idx) => (
                    <tr key={r.id}>
                      <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{idx + 1}</td>
                      <td className="cell-mono-emph">{r.code}</td>
                      <td className="mono" style={{ fontSize: 12 }}>{r.docCode}</td>
                      <td style={{ fontSize: 13 }}>{r.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}</td>
                      <td className="mono">¥{r.amount.toLocaleString()}</td>
                      <td style={{ fontSize: 13 }}>{r.reason}</td>
                      <td><Pill tone={r.status === 'returning' ? 'blue' : 'amber'}>{r.status === 'returning' ? '退货在途' : '待确认收回'}</Pill></td>
                      <td><div className="row-actions"><Button size="sm" variant="ghost" onClick={() => { const x = usePurchaseStore.getState().completeReturn(r.id, partner.name); if (!x.ok) alert(x.msg); }}>确认收回</Button></div></td>
                    </tr>
                  ))}
                  {myReturns.length === 0 && (
                    <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>暂无待处理退货</td></tr>
                  )}
                </tbody>
              </table>
              </HScrollBox>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="pk-panel">
            <div className="pk-panel-head" style={{ flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
              <input
                className="filter-input"
                placeholder="搜索采购单号、商品..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                style={{ width: 230, height: 32, fontSize: 13 }}
              />
              <span style={{ fontSize: 13, color: 'var(--pk-ink2)', fontWeight: 500 }}>采购类型：</span>
              <select className="filter-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ height: 32, fontSize: 13 }}>
                <option value="">全部</option>
                <option value="stock">备货采购</option>
                <option value="sales">以销定采</option>
              </select>
              <span style={{ marginLeft: 'auto', alignSelf: 'center', fontSize: 12, color: 'var(--pk-ink3)' }}>寄售代发 {myOutbounds.length} 单</span>
            </div>
            <div className="pk-panel-body">
              <div className="pk-table-panel" style={{ margin: 0 }}>
              <HScrollBox className="table-wrapper">
                <table style={{ minWidth: 1080 }}>
                  <thead>
                    <tr>
                      <th>序号</th><th>采购单号</th><th>采购类型</th><th>去向</th><th>商品/数量</th>
                      <th>采购金额</th><th>确认状态</th><th>执行状态</th><th>下单时间</th><th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedShown.map((d, idx) => (
                      <tr key={d.id}>
                        <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                        <td className="cell-mono-emph">{d.code}</td>
                        <td><Pill tone={d.type === 'stock' ? 'blue' : 'purple'}>{PURCHASE_BUSINESS_TYPE_LABELS[purchaseBusinessTypeOf(d)]}</Pill></td>
                        <td style={{ fontSize: 13 }}>
                          {[...new Set(d.items.map((it) => it.destination).filter(Boolean))].map((x) => PURCHASE_DESTINATION_LABELS[x as PurchaseShipmentDestination]).join(' / ') || '—'}
                        </td>
                        <td style={{ fontSize: 13, maxWidth: 240 }}>{d.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.quantity}`).join('、')}</td>
                        <td className="mono">¥{d.amount.toLocaleString()}</td>
                        <td><Pill tone={CONFIRM_TONE[d.confirmStatus ?? 'pending']}>{PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending']}</Pill></td>
                        <td><Pill tone={EXEC_TONE[d.execStatus ?? 'pending_ship']}>{PURCHASE_EXEC_LABELS[d.execStatus ?? 'pending_ship']}</Pill></td>
                        <td className="cell-muted">{d.createTime}</td>
                        <td>
                          <div className="row-actions">
                            {d.confirmStatus === 'pending' && <Button size="sm" onClick={() => usePurchaseStore.getState().confirmDoc(d.id)}>接单</Button>}
                            {d.confirmStatus === 'pending' && <Button size="sm" variant="ghost" onClick={() => usePurchaseStore.getState().rejectDoc(d.id, '供货方拒绝接单')}>拒绝</Button>}
                            {d.confirmStatus === 'confirmed' && d.items.some((it) => it.shippedQty < it.quantity) && <Button size="sm" onClick={() => openShip(d)}>登记发货</Button>}
                            {(d.shipments ?? []).filter((s) => s.status === 'pending_consign').map((s) => (
                              <Button key={s.id} size="sm" onClick={() => openConsign(d, s)}>确认寄存入库（{s.code}）</Button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {shown.length === 0 && (
                      <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>当前分类下暂无供货订单</td></tr>
                    )}
                  </tbody>
                </table>
              </HScrollBox>
              </div>
              {shown.length > 0 && (
                <Pagination total={shown.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="单供货订单" />
              )}
            </div>
          </div>

          {myOutbounds.length > 0 && (
            <div className="pk-panel" style={{ marginTop: 16 }}>
              <div className="pk-panel-head" style={{ justifyContent: 'space-between' }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>寄售代发 · 待发货出库单</span>
                <span style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>共 {myOutbounds.length} 单</span>
              </div>
              <div className="pk-panel-body">
                <div className="pk-table-panel" style={{ margin: 0 }}>
                <HScrollBox className="table-wrapper">
                  <table>
                    <thead><tr><th>序号</th><th>出库单号</th><th>履约单</th><th>寄售仓</th><th>商品/数量</th><th>操作</th></tr></thead>
                    <tbody>
                      {myOutbounds.map((o, idx) => (
                        <tr key={o.id}>
                          <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{idx + 1}</td>
                          <td className="cell-mono-emph">{o.code}</td>
                          <td className="mono" style={{ fontSize: 12 }}>{o.orderCode}</td>
                          <td style={{ fontSize: 13 }}>{o.warehouseName}</td>
                          <td style={{ fontSize: 13 }}>{o.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}</td>
                          <td>
                            <div className="row-actions">
                              <Button size="sm" onClick={() => {
                                const trackingNo = prompt('请输入快递单号');
                                if (!trackingNo) return;
                                const r = useInventoryStore.getState().pickOutbound(o.id, { logisticsCompany: '顺丰速运', trackingNo, operator: partner.name });
                                if (!r.ok) alert(r.msg);
                              }}>按出库单发货</Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </HScrollBox>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {shipping && (
        <div className="category-dialog-overlay" onClick={() => setShipping(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 720, height: '72vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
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
                    <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}</td>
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
                <span style={{ flex: 1, fontSize: 13 }}>{productDisplayName(it.productName, it.productId)}</span>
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

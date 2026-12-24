/**
 * 合作商工作台 · 订单处理 · 供货订单
 * 给品牌商和供应商开放：备货采购 / 以销定采的采购单在这里接单、登记发货、确认寄存入库、给寄存库存代发货。
 * 页面结构与「销售订单」保持一致；转派履约仍在「订单处理 → 销售订单」。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PageHead, Pill, type PillTone } from './PartnerUI';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { getPartnerAuth } from './PartnerLayout';
import { usePurchaseStore, businessTypeLabelOf, prepayDueOf, prepaidOf, isPrepaidEnough } from '../../stores/purchaseStore';
import { shipOutbound, completePurchaseReturn } from '../../utils/outboundFlow';
import HScrollBox from '../../components/common/HScrollBox';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { productDisplayName } from '../../utils/productSpec';
import { PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_DESTINATION_LABELS } from '../../types';
import type {
  PurchaseConfirmStatus, PurchaseDoc, PurchaseExecStatus, PurchaseShipment, PurchaseShipmentDestination, OutboundDoc, StockBatch,
} from '../../types';

type SupplyTab = 'pending' | 'accepted' | 'shipped' | 'done' | 'all' | 'return';

const SUPPLY_TABS: { key: SupplyTab; label: string; icon: ReactNode }[] = [
  { key: 'pending', label: '待处理', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M10 6v4l2.5 1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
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
  const batches = useInventoryStore((s) => s.batches);
  const consignAgeDays = useInventoryStore((s) => s.consignAgeDays);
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
  const [consignBatches, setConsignBatches] = useState<Record<string, string>>({});
  const [consignDates, setConsignDates] = useState<Record<string, string>>({});
  /* 原地寄存 / 寄存代发 */
  const [inPlace, setInPlace] = useState(false);
  const [batchNoInput, setBatchNoInput] = useState('');
  const [productionDateInput, setProductionDateInput] = useState('');
  const [dropship, setDropship] = useState<OutboundDoc | null>(null);

  const myDocs = useMemo(() => docs.filter((d) => d.supplierId === supplierId && (d.type === 'stock' || d.type === 'sales')), [docs, supplierId]);
  /** 寄存发货：自营库存发货选择本合作商寄存仓后推送的出库单（与采购/以销定采订单融合展示在上方列表） */
  const myDropships = outbounds.filter((o) => o.consign && o.type === 'sales' && myWarehouseIds.has(o.warehouseId));
  const myOutbounds = myDropships.filter((o) => o.status === 'pending');
  /** 寄存明细弹窗：仓储 › 寄存库存 中当前合作商名下合作仓的寄存批次 */
  const [showConsignDetail, setShowConsignDetail] = useState(false);
  const consignRows = useMemo(() => (useInventoryStore.getState().consignStockRows() as (StockBatch & { supplierName: string; age: number; value: number })[])
    .filter((r) => myWarehouseIds.has(r.warehouseId)),
    [batches, warehouses, supplierId]);
  const myReturns = returns.filter((r) => r.supplierId === supplierId && ['returning', 'pending_supplier'].includes(r.status));

  /** 筛选后的数据：搜索 + 供货类型，再按 Tab 口径过滤（采购单 + 寄存发货出库单融合） */
  const filtered = useMemo(() => {
    const kw = keyword.trim();
    return myDocs.filter((d) => {
      if (typeFilter === 'dropship') return false;
      if (typeFilter && d.type !== typeFilter) return false;
      if (kw && !d.code.includes(kw) && !d.items.some((it) => it.productName.includes(kw))) return false;
      return true;
    });
  }, [myDocs, keyword, typeFilter]);
  const filteredDropships = useMemo(() => {
    const kw = keyword.trim();
    return myDropships.filter((o) => {
      if (typeFilter && typeFilter !== 'dropship') return false;
      if (kw && !o.code.includes(kw) && !(o.orderCode ?? '').includes(kw) && !o.items.some((it) => productDisplayName(it.productName, it.productId).includes(kw))) return false;
      return true;
    });
  }, [myDropships, keyword, typeFilter]);
  /** 寄存发货出库单 Tab 口径：待处理 = 待发货，已完成 = 已出库，全部 = 全部 */
  const dropshipMatch = (o: OutboundDoc, t: SupplyTab): boolean => {
    if (t === 'pending') return o.status === 'pending';
    if (t === 'done') return o.status === 'done';
    if (t === 'all') return true;
    return false;
  };

  type SupplyRow = { kind: 'purchase'; d: PurchaseDoc } | { kind: 'dropship'; o: OutboundDoc };
  const shownRows = useMemo<SupplyRow[]>(() => {
    if (tab === 'return') return [];
    const docRows: SupplyRow[] = filtered.filter((d) => tabMatch(d, tab)).map((d) => ({ kind: 'purchase', d }));
    const outRows: SupplyRow[] = filteredDropships.filter((o) => dropshipMatch(o, tab)).map((o) => ({ kind: 'dropship', o }));
    return [...docRows, ...outRows].sort((a, b) => {
      const ta = a.kind === 'purchase' ? a.d.createTime : a.o.createTime;
      const tb = b.kind === 'purchase' ? b.d.createTime : b.o.createTime;
      return tb.localeCompare(ta);
    });
  }, [filtered, filteredDropships, tab]);
  const counts = useMemo(() => {
    const out: Record<SupplyTab, number> = { pending: 0, accepted: 0, shipped: 0, done: 0, all: myDocs.length + myDropships.length, return: myReturns.length };
    out.pending = myDocs.filter((d) => tabMatch(d, 'pending')).length + myDropships.filter((o) => dropshipMatch(o, 'pending')).length;
    out.accepted = myDocs.filter((d) => tabMatch(d, 'accepted')).length;
    out.shipped = myDocs.filter((d) => tabMatch(d, 'shipped')).length;
    out.done = myDocs.filter((d) => tabMatch(d, 'done')).length + myDropships.filter((o) => dropshipMatch(o, 'done')).length;
    return out;
  }, [myDocs, myDropships, myReturns.length]);

  useEffect(() => { setPage(1); }, [tab, keyword, typeFilter]);

  const pagedRows = shownRows.slice((page - 1) * pageSize, page * pageSize);

  if (!partner) {
    return <div className="pk-page"><PageHead eyebrow="合作商终端 · 订单处理" title="供货订单" desc="当前登录账号未关联合作商档案。" /></div>;
  }

  const rowsOf = (d: PurchaseDoc) => d.items.flatMap((it) => (it.allocations?.length ? it.allocations : [undefined]).map((a) => ({ it, a })));
  const rowKey = (productId: string, allocationId?: string) => `${productId}|${allocationId ?? ''}`;
  const remainingOfRow = (d: PurchaseDoc, productId: string, allocationId?: string) => {
    const it = d.items.find((x) => x.productId === productId);
    if (!it) return 0;
    if (!allocationId) return it.quantity - it.shippedQty;
    const alloc = it.allocations?.find((x) => x.id === allocationId);
    if (!alloc) return 0;
    const shipped = (d.shipments ?? []).filter((s) => s.status !== 'void')
      .reduce((s, sh) => s + sh.items.filter((x) => x.productId === productId && x.allocationId === allocationId).reduce((b, x) => b + x.qty, 0), 0);
    return alloc.qty - shipped;
  };
  const openShip = (d: PurchaseDoc) => {
    setShipping(d);
    const first = d.items[0];
    const firstAlloc = first?.allocations?.[0];
    setDestination(firstAlloc?.destination ?? first?.destination ?? 'own_warehouse');
    /* 采购单未指定寄存仓时留空，由合作商在发货时选择自己名下的合作仓 */
    setWarehouseId(firstAlloc?.warehouseId ?? first?.warehouseId ?? '');
    setInPlace(false); setQtys({});
    setCompany('顺丰速运'); setTracking(''); setNotice('');
  };
  const submitShip = () => {
    if (!shipping) return;
    if (destination !== 'customer' && !warehouseId) {
      setNotice(destination === 'consign' ? '请选择寄存的本合作商仓库' : '请选择收货仓');
      return;
    }
    const rows = rowsOf(shipping).filter(({ it, a }) => (a?.destination ?? it.destination) === destination
      && (destination === 'customer' || !a?.warehouseId || a.warehouseId === warehouseId));
    const items = rows.map(({ it, a }) => ({ productId: it.productId, allocationId: a?.id, qty: Number(qtys[rowKey(it.productId, a?.id)] ?? remainingOfRow(shipping, it.productId, a?.id)) })).filter((x) => x.qty > 0);
    if (destination === 'consign' && inPlace) {
      /* 原地寄存：登记发货与确认寄存入库合成一步 */
      const r = usePurchaseStore.getState().registerConsignInbound(shipping.id, {
        warehouseId,
        items: items.map((x) => ({ ...x, batchNo: batchNoInput || `B${Date.now().toString().slice(-8)}`, productionDate: productionDateInput || undefined })),
        operator: partner.name,
      });
      if (!r.ok) { setNotice(r.msg); return; }
      setShipping(null);
      return;
    }
    const r = usePurchaseStore.getState().registerShipmentByDoc(shipping.id, {
      destination,
      warehouseId: destination === 'customer' ? undefined : warehouseId,
      items,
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
    setConsignBatches(Object.fromEntries(shipment.items.map((it) => [it.productId, ''])));
    setConsignDates(Object.fromEntries(shipment.items.map((it) => [it.productId, ''])));
  };
  /** 寄存代发：弹窗填快递，和后台走同一个出库逻辑并回写履约单 */
  const openDropship = (o: OutboundDoc) => {
    setDropship(o);
    setCompany('顺丰速运'); setTracking(''); setNotice('');
  };
  const submitDropship = () => {
    if (!dropship) return;
    const r = shipOutbound(dropship.id, { logisticsCompany: company, trackingNo: tracking, operator: partner.name });
    if (!r.ok) { setNotice(r.msg); return; }
    setDropship(null);
  };

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="合作商终端 · 订单处理"
        title="供货订单"
        desc="品牌商 / 供应商的备货采购与以销定采采购单：接单、登记发货、确认寄存入库；自营库存发货选择本合作商寄存仓后生成的出库单以「寄存发货」类型直接汇总到本列表，由合作商按出库单整单拣货发货并回填物流。转派履约的销售订单请到「订单处理 → 销售订单」处理。"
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
                      <td><div className="row-actions"><Button size="sm" variant="ghost" onClick={() => { const x = completePurchaseReturn(r.id, partner.name); if (!x.ok) alert(x.msg); else alert(x.msg); }}>确认收回</Button></div></td>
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
                <option value="dropship">寄存发货</option>
              </select>
              <span style={{ marginLeft: 'auto', alignSelf: 'center', fontSize: 12, color: 'var(--pk-ink3)' }}>寄存发货 {myOutbounds.length} 单</span>
              <Button size="sm" variant="ghost" onClick={() => setShowConsignDetail(true)}>寄存明细</Button>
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
                    {pagedRows.map((row, idx) => (row.kind === 'purchase' ? (
                      <tr key={row.d.id}>
                        <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                        <td className="cell-mono-emph">{row.d.code}</td>
                        <td><Pill tone={row.d.type === 'stock' ? 'blue' : 'purple'}>{businessTypeLabelOf(row.d)}</Pill></td>
                        <td style={{ fontSize: 13 }}>
                          {[...new Set(row.d.items.flatMap((it) => it.allocations?.length ? it.allocations.map((a) => a.destination) : [it.destination].filter(Boolean)))].map((x) => PURCHASE_DESTINATION_LABELS[x as PurchaseShipmentDestination]).join(' / ') || '—'}
                        </td>
                        <td style={{ fontSize: 13, maxWidth: 240 }}>{row.d.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.quantity}`).join('、')}</td>
                        <td className="mono">¥{row.d.amount.toLocaleString()}</td>
                        <td><Pill tone={CONFIRM_TONE[row.d.confirmStatus ?? 'pending']}>{PURCHASE_CONFIRM_LABELS[row.d.confirmStatus ?? 'pending']}</Pill></td>
                        <td><Pill tone={EXEC_TONE[row.d.execStatus ?? 'pending_ship']}>{PURCHASE_EXEC_LABELS[row.d.execStatus ?? 'pending_ship']}</Pill></td>
                        <td className="cell-muted">{row.d.createTime}</td>
                        <td>
                          <div className="row-actions">
                            {row.d.confirmStatus === 'pending' && <Button size="sm" onClick={() => usePurchaseStore.getState().confirmDoc(row.d.id)}>接单</Button>}
                            {row.d.confirmStatus === 'pending' && <Button size="sm" variant="ghost" onClick={() => usePurchaseStore.getState().rejectDoc(row.d.id, '供货方拒绝接单')}>拒绝</Button>}
                            {row.d.confirmStatus === 'confirmed' && row.d.items.some((it) => it.shippedQty < it.quantity) && <Button size="sm" onClick={() => openShip(row.d)}>{row.d.items.some((it) => it.allocations?.length) ? '按计划发货' : '登记发货'}</Button>}
                            {row.d.settleStatus === 'pending_prepay' && <span style={{ fontSize: 12, color: '#C62828' }}>待预付 · 暂不能发货</span>}
                            {(row.d.shipments ?? []).filter((s) => s.status === 'pending_consign').map((s) => (
                              <Button key={s.id} size="sm" onClick={() => openConsign(row.d, s)}>确认寄存入库（{s.code}）</Button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      <tr key={row.o.id}>
                        <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                        <td className="cell-mono-emph">{row.o.code}</td>
                        <td><Pill tone="green">寄存发货</Pill></td>
                        <td style={{ fontSize: 13 }}>{row.o.warehouseName}（寄存仓）</td>
                        <td style={{ fontSize: 13, maxWidth: 240 }}>{row.o.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}</td>
                        <td className="mono">—</td>
                        <td style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>—</td>
                        <td><Pill tone={row.o.status === 'done' ? 'green' : 'amber'}>{row.o.status === 'done' ? '已出库' : row.o.auto ? '待自营确认出库' : '待发货'}</Pill></td>
                        <td className="cell-muted">{row.o.createTime}</td>
                        <td>
                          <div className="row-actions">
                            {row.o.status === 'pending' && (
                              <Button size="sm" disabled={!!row.o.auto} title={row.o.auto ? '到货自动生成，需自营运营确认后才能发货' : undefined} onClick={() => openDropship(row.o)}>按出库单发货</Button>
                            )}
                            {row.o.status !== 'pending' && <span style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>{row.o.orderCode ? `履约单 ${row.o.orderCode}` : '—'}</span>}
                          </div>
                        </td>
                      </tr>
                    )))}
                    {shownRows.length === 0 && (
                      <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>当前分类下暂无供货订单</td></tr>
                    )}
                  </tbody>
                </table>
              </HScrollBox>
              </div>
              {shownRows.length > 0 && (
                <Pagination total={shownRows.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="单供货订单" />
              )}
            </div>
          </div>
        </>
      )}

      {shipping && (
        <div className="category-dialog-overlay" onClick={() => setShipping(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 860, maxWidth: '94vw', height: '80vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ fontSize: 18, fontWeight: 600, flex: 1 }}>登记发货 · {shipping.code}</div>
              <Button size="sm" variant="ghost" onClick={() => { const r = usePurchaseStore.getState().shipByPlan(shipping.id, partner.name); if (!r.ok) { setNotice(r.msg); return; } alert(r.msg); setShipping(null); }}>按计划一键发货</Button>
            </div>
            {prepayDueOf(shipping) > 0 && (
              <div style={{ fontSize: 12, color: isPrepaidEnough(shipping) ? '#01795D' : '#C13A54', background: isPrepaidEnough(shipping) ? '#E8F5E9' : '#FDECEA', padding: '8px 12px', borderRadius: 8, margin: '10px 0', lineHeight: 1.7 }}>
                本单为先款后货：发货前应付 ¥{prepayDueOf(shipping).toLocaleString()}，已到账 ¥{prepaidOf(shipping).toLocaleString()}。{isPrepaidEnough(shipping) ? '预付款已到账，可以发货。' : '预付款未到账，暂不能登记发货。'}
              </div>
            )}
            <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', margin: '4px 0 12px', lineHeight: 1.6 }}>
              按采购计划列出待发清单：可以一键按计划生成发货单，也可以分批、少发。每张发货单一个去向；直发客户需填写物流；寄存的货本来就在自己仓里，可勾选「原地寄存」一步完成登记发货与寄存入库。
            </div>
            <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
              <div>
                <label className="drawer-label">去向</label>
                <select className="filter-select" value={destination} onChange={(e) => { setDestination(e.target.value as PurchaseShipmentDestination); setWarehouseId(''); setInPlace(false); }}>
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
                    {warehouses.filter((w) => destination === 'own_warehouse' ? (w.category === 'independent' || w.category === 'store') : w.supplierId === supplierId && w.category === 'partner' && (w.acceptsConsignment ?? true)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
              )}
              {destination === 'customer' && (
                <>
                  <div><label className="drawer-label">物流公司</label><input className="filter-input" style={{ width: 130 }} value={company} onChange={(e) => setCompany(e.target.value)} /></div>
                  <div><label className="drawer-label">物流单号</label><input className="filter-input mono" style={{ width: 150 }} value={tracking} onChange={(e) => setTracking(e.target.value)} /></div>
                </>
              )}
              {destination === 'consign' && (
                <>
                  <label style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6, alignSelf: 'flex-end', paddingBottom: 4 }}>
                    <input type="checkbox" checked={inPlace} onChange={(e) => setInPlace(e.target.checked)} /> 原地寄存（登记发货并确认寄存入库）
                  </label>
                  {inPlace && (
                    <>
                      <div><label className="drawer-label">批次号 *</label><input className="filter-input mono" style={{ width: 150 }} value={batchNoInput} onChange={(e) => setBatchNoInput(e.target.value)} placeholder="按实物批次填写" /></div>
                      <div><label className="drawer-label">生产日期</label><input className="filter-input" type="date" style={{ width: 150 }} value={productionDateInput} onChange={(e) => setProductionDateInput(e.target.value)} /></div>
                    </>
                  )}
                </>
              )}
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 12 }}>
              <thead><tr><th>商品</th><th>计划去向</th><th>计划数量</th><th>已发</th><th>剩余可发</th><th>本次发货</th></tr></thead>
              <tbody>
                {rowsOf(shipping).map(({ it, a }) => {
                  const dest = a?.destination ?? it.destination ?? 'own_warehouse';
                  const left = remainingOfRow(shipping, it.productId, a?.id);
                  const matched = dest === destination && (dest === 'customer' || !a?.warehouseId || a.warehouseId === warehouseId);
                  return (
                    <tr key={rowKey(it.productId, a?.id)} style={{ opacity: matched ? 1 : 0.55 }}>
                      <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}{a && <span style={{ display: 'block', fontSize: 11, color: 'var(--color-neutral-400)' }}>{a.counted ? '计入需求' : '尾货'}{a.consignDropship ? ' · 寄存并代发' : ''}</span>}</td>
                      <td style={{ fontSize: 13 }}>{PURCHASE_DESTINATION_LABELS[dest]}{dest !== 'customer' && a?.warehouseName ? ` · ${a.warehouseName}` : ''}</td>
                      <td className="mono">{a?.qty ?? it.quantity}</td>
                      <td className="mono">{(a?.qty ?? it.quantity) - left}</td>
                      <td className="mono" style={{ color: left > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{left}</td>
                      <td><input className="filter-input mono" disabled={!matched || left <= 0} style={{ width: 90 }} type="number" min={0} max={left} value={matched ? (qtys[rowKey(it.productId, a?.id)] ?? String(left)) : ''} onChange={(e) => setQtys((m) => ({ ...m, [rowKey(it.productId, a?.id)]: e.target.value }))} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <Button variant="ghost" onClick={() => setShipping(null)}>关闭</Button>
              <Button onClick={submitShip}>{destination === 'consign' && inPlace ? '登记寄存入库' : '确认发货'}</Button>
            </div>
          </div>
        </div>
      )}

      {consignShipment && (
        <div className="category-dialog-overlay" onClick={() => setConsignShipment(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 600, maxWidth: '94vw' }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>确认寄存入库 · {consignShipment.shipment.code}</div>
            <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', marginBottom: 12 }}>寄存仓：{consignShipment.shipment.warehouseName}。实存数量不能超过发货数量；批次号按实物填写。</div>
            {consignShipment.shipment.items.map((it) => (
              <div key={it.productId} style={{ display: 'grid', gridTemplateColumns: '1fr 110px 140px 150px', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 13 }}>{productDisplayName(it.productName, it.productId)}<span style={{ marginLeft: 6, fontSize: 12, color: 'var(--color-neutral-400)' }}>发货 {it.qty}</span></span>
                <input className="filter-input mono" type="number" min={0} max={it.qty} title="实存数量" value={consignQty[it.productId] ?? ''} onChange={(e) => setConsignQty((m) => ({ ...m, [it.productId]: e.target.value }))} />
                <input className="filter-input mono" placeholder="批次号 *" value={consignBatches[it.productId] ?? ''} onChange={(e) => setConsignBatches((m) => ({ ...m, [it.productId]: e.target.value }))} />
                <input className="filter-input" type="date" title="生产日期" value={consignDates[it.productId] ?? ''} onChange={(e) => setConsignDates((m) => ({ ...m, [it.productId]: e.target.value }))} />
              </div>
            ))}
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setConsignShipment(null)}>关闭</Button>
              <Button onClick={() => {
                const r = usePurchaseStore.getState().confirmConsignInbound(consignShipment.doc.id, consignShipment.shipment.id, {
                  items: consignShipment.shipment.items.map((it) => ({
                    productId: it.productId, qty: Number(consignQty[it.productId] ?? it.qty),
                    batchNo: consignBatches[it.productId] ?? '', productionDate: consignDates[it.productId] || undefined,
                  })),
                  operator: partner.name,
                });
                if (!r.ok) { setNotice(r.msg); return; }
                alert(r.msg);
                setConsignShipment(null); setNotice('');
              }}>确认寄存入库</Button>
            </div>
          </div>
        </div>
      )}

      {/* 寄存明细：仓储 › 寄存库存，仅当前合作商名下合作仓 */}
      {showConsignDetail && (() => {
        const totalQty = consignRows.reduce((s, r) => s + r.qty, 0);
        const aging = consignRows.filter((r) => r.age > consignAgeDays);
        return (
          <div className="category-dialog-overlay" onClick={() => setShowConsignDetail(false)}>
            <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 980, maxWidth: '96vw', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ fontSize: 18, fontWeight: 600, flex: 1 }}>寄存明细 · {partner.name}</div>
                <Button size="sm" variant="ghost" onClick={() => setShowConsignDetail(false)}>关闭</Button>
              </div>
              <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', margin: '6px 0 12px', lineHeight: 1.7 }}>
                淡茶半盏寄存在贵司合作仓的商品批次（货权归淡茶半盏，与「仓储 › 寄存库存」同源，仅展示贵司名下合作仓）：
                共 <strong className="mono">{consignRows.length}</strong> 个批次 · <strong className="mono">{totalQty}</strong> 件
                {aging.length > 0 && <span style={{ color: '#C13A54' }}> · 库龄超过 {consignAgeDays} 天 {aging.length} 个批次（{aging.reduce((s, r) => s + r.qty, 0)} 件）</span>}
              </div>
              <div className="pk-table-panel" style={{ margin: 0 }}>
                <HScrollBox className="table-wrapper">
                  <table>
                    <thead>
                      <tr><th>序号</th><th>寄存仓</th><th>商品</th><th>批次号</th><th>数量</th><th>可用 / 预留</th><th>入库日期</th><th>库龄</th></tr>
                    </thead>
                    <tbody>
                      {consignRows.map((r, idx) => (
                        <tr key={r.id}>
                          <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{idx + 1}</td>
                          <td style={{ fontSize: 13 }}>{r.warehouseName}</td>
                          <td style={{ fontSize: 13 }}>{productDisplayName(r.productName, r.productId)}</td>
                          <td className="mono">{r.batchNo}</td>
                          <td className="mono" style={{ fontWeight: 600 }}>{r.qty}</td>
                          <td className="mono">{Math.max(0, r.qty - r.reserved - r.unavailable)} / {r.reserved}</td>
                          <td className="mono" style={{ fontSize: 12 }}>{r.inboundTime.slice(0, 10)}</td>
                          <td className="mono" style={{ color: r.age > consignAgeDays ? '#C13A54' : r.age > consignAgeDays / 2 ? '#B26A00' : '#01795D' }}>{r.age} 天</td>
                        </tr>
                      ))}
                      {consignRows.length === 0 && (
                        <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>暂无寄存库存。淡茶半盏的寄存入库确认后出现在这里。</td></tr>
                      )}
                    </tbody>
                  </table>
                </HScrollBox>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 寄存代发：填快递后与后台共用出库逻辑，回写履约单 */}
      {dropship && (
        <div className="category-dialog-overlay" onClick={() => setDropship(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520, maxWidth: '94vw' }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>寄存代发 · {dropship.code}</div>
            <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', marginBottom: 12 }}>
              履约单 {dropship.orderCode} · 寄存仓 {dropship.warehouseName} · {dropship.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}。发货后履约单的已发货数量与包裹同步更新。
            </div>
            <div style={{ fontSize: 12, color: '#9A7A1C', background: '#FFF8E6', border: '1px solid #F0E0B0', borderRadius: 8, padding: '8px 12px', marginBottom: 12, lineHeight: 1.7 }}>
              寄存代发需按出库单<strong>整单一次性发出</strong>，暂不支持部分发货；如本仓库存缺货，请合作商自行备货补齐后一起发货。
            </div>
            {(() => {
              const inv = useInventoryStore.getState();
              const ownReservedOf = (productId: string) => inv.reservations
                .filter((r) => r.outboundId === dropship.id && r.status === 'active' && r.productId === productId)
                .reduce((s, r) => s + r.qty, 0);
              const rows = dropship.items.map((it) => {
                const usable = batches
                  .filter((b) => b.warehouseId === dropship.warehouseId && b.productId === it.productId && b.qty > 0)
                  .reduce((s, b) => s + Math.max(0, b.qty - b.unavailable - b.reserved), 0) + ownReservedOf(it.productId);
                return { productId: it.productId, name: productDisplayName(it.productName, it.productId), need: it.qty, usable };
              });
              const short = rows.some((r) => r.usable < r.need);
              return (
                <>
                  <div style={{ border: '1px solid var(--color-neutral-200)', borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: 12.5 }}>
                    {rows.map((r) => (
                      <div key={r.productId} style={{ display: 'flex', justifyContent: 'space-between', lineHeight: 2 }}>
                        <span>{r.name} × {r.need}</span>
                        <span className="mono" style={{ color: r.usable < r.need ? '#C13A54' : '#1E7A4B' }}>本仓可用 {r.usable}{r.usable < r.need ? `（缺 ${r.need - r.usable}）` : ''}</span>
                      </div>
                    ))}
                  </div>
                  {short && (
                    <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>
                      本仓寄存库存不足，无法整单发出。请先自行备货补齐库存后再发货（寄存代发不支持部分发货）。
                    </div>
                  )}
                </>
              );
            })()}
            <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
              <div style={{ flex: 1 }}><label className="drawer-label">快递公司 *</label><input className="filter-input" style={{ width: '100%' }} value={company} onChange={(e) => setCompany(e.target.value)} /></div>
              <div style={{ flex: 1 }}><label className="drawer-label">快递单号 *</label><input className="filter-input mono" style={{ width: '100%' }} value={tracking} onChange={(e) => setTracking(e.target.value)} /></div>
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <Button variant="ghost" onClick={() => setDropship(null)}>关闭</Button>
              <Button onClick={submitDropship}>确认发货</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

﻿/**
 * 采购 · 采购管理 · 采购订单（设计文档 6.1 / 8.2）
 * 三类采购单统一台账：备货采购 / 以销定采 / 转派履约。
 * 采购单独立编号 CG-YYMMDD0001；确认 / 执行 / 结算三块状态分开显示。
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { useSelfOrderIdSet } from '../selfop/selfopShared';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../../components/common/DetailDrawer';
import { usePurchaseStore, businessTypeLabelOf, defaultPaymentTermsOf, prepayDueOf, prepaidOf, isPrepaidEnough, paymentTermsLabel } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';
import { resolveSupplierQuote } from '../../utils/purchasePricing';
import { productDisplayName, specOfProduct, specWithBox } from '../../utils/productSpec';
import {
  PURCHASE_CONFIRM_LABELS, PURCHASE_DESTINATION_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_SETTLE_LABELS,
  PURCHASE_SHIPMENT_STATUS_LABELS, PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf, PURCHASE_PAY_METHOD_LABELS,
} from '../../types';
import type { PurchaseDoc, PurchaseAllocation, PurchaseBusinessType, PurchaseDocItem, PurchasePaymentTerms, PurchaseShipmentDestination, PurchasePriceMode } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;
const PRICE_MODE_LABELS: Record<PurchasePriceMode, string> = { quote: '报价', commission: '扣点', compare: '比单', manual: '手工输入' };
const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);
const SETTLE_TONE: Record<string, { bg: string; color: string }> = {
  none: { bg: '#F5F5F5', color: '#9E9E9E' }, pending_prepay: { bg: '#FDECEA', color: '#C62828' }, prepaid: { bg: '#E0F2F1', color: '#00695C' },
  pending_reconcile: { bg: '#FBF3E2', color: '#9A7A1C' }, reconciling: { bg: '#E8EAF6', color: '#3949AB' }, settling: { bg: '#EDF3FB', color: '#1D64B0' }, settled: { bg: '#E8F5E9', color: '#01795D' },
};
const CONFIRM_TONE: Record<string, { bg: string; color: string }> = {
  pending: { bg: '#FBF3E2', color: '#9A7A1C' }, confirmed: { bg: '#EDF3FB', color: '#1D64B0' },
  rejected: { bg: '#FDECEA', color: '#C62828' }, cancelled: { bg: '#F5F5F5', color: '#9E9E9E' },
};

interface NewLine { productId: string; quantity: string; price: string; destination: PurchaseShipmentDestination; warehouseId: string }

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联自营履约单的采购单（自营工作台用） */
  selfOnly?: boolean;
}

export default function PurchaseOrders({ embedded = false, selfOnly = false }: Props) {
  const navigate = useNavigate();
  const allDocs = usePurchaseStore((s) => s.docs);
  const selfOrderIds = useSelfOrderIdSet();
  const docs = useMemo(
    () => (selfOnly ? allDocs.filter((d) => selfOrderIds.has(d.orderId ?? '') || selfOrderIds.has(d.childOrderId ?? '')) : allDocs),
    [allDocs, selfOnly, selfOrderIds],
  );
  const suppliers = useSupplierStore((s) => s.suppliers);
  const quoteSettings = useSupplierStore((s) => s.quoteSettings);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [type, setType] = useState<'' | PurchaseBusinessType>('');
  const [confirm, setConfirm] = useState('');
  const [kw, setKw] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [detail, setDetail] = useState<PurchaseDoc | null>(null);
  const [creating, setCreating] = useState(false);
  const [shipping, setShipping] = useState<PurchaseDoc | null>(null);
  const [returning, setReturning] = useState<PurchaseDoc | null>(null);

  /* 新建采购单 */
  const [supplierId, setSupplierId] = useState('');
  const [paymentTerms, setPaymentTerms] = useState<PurchasePaymentTerms>({ method: 'on_delivery' });
  const [quick, setQuick] = useState<'' | 'arriving' | 'reconcile' | 'prepay'>('');
  /* 预付款登记 / 修改付款条件 */
  const [prepaying, setPrepaying] = useState(false);
  const [ppAmount, setPpAmount] = useState('');
  const [ppDate, setPpDate] = useState('');
  const [ppMethod, setPpMethod] = useState('银行转账');
  const [ppVoucher, setPpVoucher] = useState('');
  const [editingTerms, setEditingTerms] = useState(false);
  const [termsDraft, setTermsDraft] = useState<PurchasePaymentTerms>({ method: 'on_delivery' });
  const [returnScheme, setReturnScheme] = useState<'refund' | 'replace'>('refund');
  const [lines, setLines] = useState<NewLine[]>([]);
  const [notice, setNotice] = useState('');
  const [productKw, setProductKw] = useState('');

  /* 发货登记 */
  const [shipDestination, setShipDestination] = useState<PurchaseShipmentDestination>('customer');
  const [shipWarehouse, setShipWarehouse] = useState('');
  const [shipQty, setShipQty] = useState<Record<string, string>>({});
  const [shipCompany, setShipCompany] = useState('顺丰速运');
  const [shipTracking, setShipTracking] = useState('');

  /* 申请退货 */
  const [returnQty, setReturnQty] = useState<Record<string, string>>({});
  const [returnReason, setReturnReason] = useState('');

  /* 发货登记：按计划分配行填写本次发货数量（key = 商品|分配行） */
  const destOfRow = (d: PurchaseDoc, a: PurchaseAllocation | undefined, it: PurchaseDocItem) => a?.destination ?? it.destination ?? (d.type === 'transfer' ? 'customer' : 'own_warehouse');
  /** 发货登记用的行：有计划分配按分配行，旧单按商品行 */
  const shipRowsOf = (d: PurchaseDoc) => d.items.flatMap((it) => (it.allocations?.length ? it.allocations : [undefined]).map((a) => ({ it, a })));
  const shipKey = (productId: string, allocationId?: string) => `${productId}|${allocationId ?? ''}`;
  /** 分配行剩余可发数量 */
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
  /** 快捷筛选：待到货 / 待对账 / 待预付 */
  const quickMatch = (d: PurchaseDoc, q: typeof quick) => {
    if (!q) return true;
    if (q === 'prepay') return d.settleStatus === 'pending_prepay';
    if (q === 'reconcile') return d.settleStatus === 'pending_reconcile';
    return d.confirmStatus === 'confirmed' && (d.shipments ?? []).some((x) => ['in_transit', 'pending_consign', 'pending_accept'].includes(x.status));
  };

  const shown = useMemo(() => docs.filter((d) => {
    if (type && !(d.businessTypes ?? [purchaseBusinessTypeOf(d)]).includes(type)) return false;
    if (!quickMatch(d, quick)) return false;
    if (confirm && d.confirmStatus !== confirm) return false;
    if (kw.trim() && !d.code.includes(kw.trim()) && !d.supplierName.includes(kw.trim()) && !d.childOrderCode.includes(kw.trim())) return false;
    return true;
  }), [docs, type, quick, confirm, kw]);

  const pagedShown = useMemo(
    () => shown.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [shown, currentPage, pageSize],
  );

  const supplier = suppliers.find((s) => s.id === supplierId);
  const supplyProducts = useMemo(() => {
    if (!supplierId) return [];
    const setting = quoteSettings[supplierId];
    return teaProducts.filter((p) => setting?.supplyProducts?.[p.id] !== false && (!productKw.trim() || p.name.includes(productKw.trim())));
  }, [supplierId, quoteSettings, productKw]);

  const openCreate = () => {
    setSupplierId(''); setLines([]); setNotice(''); setProductKw(''); setPaymentTerms({ method: 'on_delivery' }); setCreating(true);
  };
  const addLine = (productId: string) => {
    if (lines.some((l) => l.productId === productId)) return;
    const p = teaProducts.find((x) => x.id === productId);
    const quote = supplierId ? resolveSupplierQuote(supplierId, productId, p?.name).price : p?.marketPrice ?? 0;
    const own = warehouses.find((w) => (w.category === 'independent' || w.category === 'store') && w.enabled) ?? warehouses.find((w) => w.category === 'independent' || w.category === 'store');
    setLines((ls) => [...ls, { productId, quantity: '1', price: String(quote), destination: 'own_warehouse', warehouseId: own?.id ?? '' }]);
  };
  const submitCreate = () => {
    if (!supplier) { setNotice('请选择供货方（仅品牌商 / 供应商）'); return; }
    if (lines.length === 0) { setNotice('请添加采购商品'); return; }
    const r = usePurchaseStore.getState().createDoc({
      type: 'stock', supplierId: supplier.id, supplierName: supplier.name, paymentTerms,
      items: lines.map((l) => ({
        productId: l.productId, quantity: Number(l.quantity), price: Number(l.price),
        destination: l.destination,
        warehouseId: l.destination === 'customer' ? undefined : l.warehouseId,
        warehouseName: warehouses.find((w) => w.id === l.warehouseId)?.name,
      })),
    });
    if (!r.ok) { setNotice(r.msg); return; }
    setCreating(false);
  };

  const openShip = (d: PurchaseDoc) => {
    setShipping(d);
    const first = d.items[0];
    const firstAlloc = first?.allocations?.[0];
    setShipDestination((firstAlloc?.destination ?? first?.destination as PurchaseShipmentDestination) ?? (d.type === 'transfer' ? 'customer' : 'own_warehouse'));
    setShipWarehouse(firstAlloc?.warehouseId ?? first?.warehouseId ?? warehouses.find((w) => w.category === 'independent' || w.category === 'store')?.id ?? '');
    setShipQty({});
    setShipCompany('顺丰速运'); setShipTracking(''); setNotice('');
  };
  const submitShip = () => {
    if (!shipping) return;
    const r = usePurchaseStore.getState().registerShipmentByDoc(shipping.id, {
      destination: shipDestination,
      warehouseId: shipDestination === 'customer' ? undefined : shipWarehouse,
      items: shipRowsOf(shipping).filter(({ it, a }) => destOfRow(shipping, a, it) === shipDestination
        && (shipDestination === 'customer' || !a?.warehouseId || a.warehouseId === shipWarehouse))
        .map(({ it, a }) => ({ productId: it.productId, allocationId: a?.id, qty: Number(shipQty[shipKey(it.productId, a?.id)] ?? remainingOfRow(shipping, it.productId, a?.id)) }))
        .filter((x) => x.qty > 0),
      logisticsCompany: shipDestination === 'customer' ? shipCompany : undefined,
      trackingNo: shipDestination === 'customer' ? shipTracking : undefined,
      operator: '采购员代登记',
    });
    if (!r.ok) { setNotice(r.msg); return; }
    setShipping(null); setNotice('');
  };

  const openReturn = (d: PurchaseDoc) => {
    setReturning(d);
    setReturnQty(Object.fromEntries(d.items.map((it) => [it.productId, '0'])));
    setReturnReason('');
  };
  const submitReturn = () => {
    if (!returning) return;
    const items = Object.entries(returnQty).filter(([, v]) => Number(v) > 0).map(([productId, qty]) => ({ productId, qty: Number(qty) }));
    const r = usePurchaseStore.getState().createReturn({ docId: returning.id, items, reason: returnReason, scheme: returnScheme });
    if (!r.ok) { alert(r.msg); return; }
    setReturning(null);
  };

  const rowActions = (d: PurchaseDoc) => (
    <div className="row-actions" style={{ whiteSpace: 'nowrap' }}>
      {d.confirmStatus === 'pending' && <Button size="sm" onClick={() => usePurchaseStore.getState().confirmDoc(d.id)}>{d.type === 'transfer' ? '代接单' : '代确认'}</Button>}
      {d.confirmStatus === 'confirmed' && d.items.some((it) => it.shippedQty < it.quantity) && (
        <Button size="sm" variant="ghost" onClick={() => openShip(d)}>{d.items.some((it) => it.allocations?.length) ? '按计划发货' : '代登记发货'}</Button>
      )}
      {d.settleStatus === 'pending_prepay' && <Button size="sm" variant="ghost" onClick={() => { setDetail(d); setPrepaying(true); setPpAmount(String(Math.max(0, prepayDueOf(d) - prepaidOf(d)))); setPpDate(new Date().toISOString().slice(0, 10)); }}>登记预付款</Button>}
      {d.settleStatus === 'settling' && <Button size="sm" variant="ghost" onClick={() => navigate(embedded ? '/selfop/purchase-payment' : '/finance/purchase-payment')}>去付款</Button>}
      {d.type === 'transfer' && d.confirmStatus === 'confirmed' && (
        <Button size="sm" variant="ghost" onClick={() => navigate(embedded ? '/selfop/direct-confirm' : '/purchase/direct-delivery-confirm')}>确认交付</Button>
      )}
      {['stock', 'sales'].includes(d.type) && d.confirmStatus === 'pending' && (
        <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('取消后采购申请回到待下单（需重下），对应数量回到自营订单的待安排，确定取消？')) { const r = usePurchaseStore.getState().cancelDoc(d.id); if (!r.ok) alert(r.msg); } }}>取消</Button>
      )}
      {d.confirmStatus === 'confirmed' && d.items.some((it) => (it.shippedQty ?? 0) > 0) && (
        <Button size="sm" variant="ghost" onClick={() => openReturn(d)}>申请退货</Button>
      )}
      {d.type === 'transfer' && d.childOrderCode !== '—' && (
        <Button size="sm" variant="ghost" onClick={() => navigate(embedded ? '/selfop/orders' : '/sales/sales-fulfillment')}>去履约单</Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => setDetail(d)}>查看</Button>
    </div>
  );

  return (
    <>
      {!embedded && <ContentHeader title="采购履约单" breadcrumbs={['采购', '采购管理', '采购履约单']} actions={<Button onClick={openCreate}>新建采购履约单</Button>} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 采购"
            title="采购履约单"
            desc={<>只展示自营订单发起的采购履约单：可代确认 / 代接单、按计划发货或代登记发货、登记预付款、修改付款条件、申请退货，并查看关联销售履约单。</>}
          />
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          采购履约单由采购单在「采购单处理」分发给不同供应商/品牌商生成，编号为<strong>采购单号-LYnn</strong>；每张采购履约单对应一次物流交付，多次交货时参照销售模块生成新的采购履约单。
          三类采购共用一张单据：<strong>入库采购</strong>（备货 / 以销定采先入仓）、<strong>直发采购</strong>（以销定采直发客户）、<strong>转派采购</strong>（分发给服务商）。
          采购价唯一来源是合作商报价；转派按扣点、比单、手工口径。采购发货单按去向分直发客户 / 入自有仓 / 入外部仓 / 寄存合作仓。
        </div>
        )}
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['', '全部'], ['inbound', '入库采购'], ['direct', '直发采购'], ['transfer', '转派采购']] as const).map(([k, label]) => (
            <button key={k || 'all'} className={`tab-card-simple${type === k ? ' active' : ''}`} onClick={() => { setType(k); setCurrentPage(1); }}>
              {label}<span className="tab-card-simple-count">{k === '' ? docs.length : docs.filter((d) => (d.businessTypes ?? [purchaseBusinessTypeOf(d)]).includes(k)).length}</span>
            </button>
          ))}
          {!embedded && (
            <>
              <select className="filter-select" value={quick} onChange={(e) => { setQuick(e.target.value as typeof quick); setCurrentPage(1); }} style={{ marginLeft: 'var(--space-2)' }}>
                <option value="">全部结算进度</option>
                <option value="prepay">待预付</option>
                <option value="arriving">待到货</option>
                <option value="reconcile">待对账</option>
              </select>
              <select className="filter-select" value={confirm} onChange={(e) => { setConfirm(e.target.value); setCurrentPage(1); }}>
                <option value="">全部确认状态</option>
                <option value="pending">待确认</option>
                <option value="confirmed">已确认</option>
                <option value="rejected">已拒绝</option>
                <option value="cancelled">已取消</option>
              </select>
              <input className="filter-input" placeholder="搜索采购履约单号、采购单号、供货方、销售履约单..." value={kw} onChange={(e) => { setKw(e.target.value); setCurrentPage(1); }} style={{ width: 260 }} />
              <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>共 {shown.length} 单 · 金额 {money(shown.reduce((s, d) => s + d.amount, 0))}</span>
            </>
          )}
        </div>

        <PagePanel embedded={embedded}>
          {embedded && (
            <div className="pk-list-toolbar">
              <select className="filter-select" value={quick} onChange={(e) => { setQuick(e.target.value as typeof quick); setCurrentPage(1); }}>
                <option value="">全部结算进度</option>
                <option value="prepay">待预付</option>
                <option value="arriving">待到货</option>
                <option value="reconcile">待对账</option>
              </select>
              <select className="filter-select" value={confirm} onChange={(e) => { setConfirm(e.target.value); setCurrentPage(1); }}>
                <option value="">全部确认状态</option>
                <option value="pending">待确认</option>
                <option value="confirmed">已确认</option>
                <option value="rejected">已拒绝</option>
                <option value="cancelled">已取消</option>
              </select>
              <input className="filter-input" placeholder="搜索采购履约单号、采购单号、供货方、销售履约单..." value={kw} onChange={(e) => { setKw(e.target.value); setCurrentPage(1); }} style={{ width: 260 }} />
              <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>共 {shown.length} 单 · 金额 {money(shown.reduce((s, d) => s + d.amount, 0))}</span>
            </div>
          )}
          <Table
            headers={['采购履约单号', '所属采购单号', '采购类型', '供货方', '关联销售履约单', '商品', '采购金额', '确认状态', '执行状态', '结算状态', '下单时间', '操作']}
            rows={pagedShown.map((d) => [
              <span key="c" className="cell-mono-emph">{d.code}</span>,
              <span key="pc" className="mono" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{d.parentCode ?? '—'}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)', fontWeight: 500 }}>{businessTypeLabelOf(d)}</span>,
              <span key="s" className="cell-emph">{d.supplierName}</span>,
              <span key="o" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{d.childOrderCode === '—' ? '—' : d.childOrderCode}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{d.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.quantity}`).join('、')}</span>,
              <span key="a" className="mono" style={{ fontWeight: 500 }}>{money(d.amount)}</span>,
              <span key="ct">{pill(CONFIRM_TONE[d.confirmStatus ?? 'pending'].bg, CONFIRM_TONE[d.confirmStatus ?? 'pending'].color, PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending'])}</span>,
              <span key="et">{pill('#E1F5FE', '#0277BD', PURCHASE_EXEC_LABELS[d.execStatus ?? 'pending_ship'])}</span>,
              <span key="st">{pill(SETTLE_TONE[d.settleStatus ?? 'none'].bg, SETTLE_TONE[d.settleStatus ?? 'none'].color, PURCHASE_SETTLE_LABELS[d.settleStatus ?? 'none'])}</span>,
              <span key="tt" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{d.createTime}</span>,
              <span key="act">{rowActions(d)}</span>,
            ])}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无采购单。转派履约在销售分发后自动生成；备货采购点右上角「新建采购单」。</div>}
          <Pagination total={shown.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="张订单" />
        </PagePanel>
      </div>

      {/* 新建采购单 */}
      {creating && (
        <div className="category-dialog-overlay" onClick={() => setCreating(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 900, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>新建采购单 · 备货采购</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              供货方只能是品牌商和供应商；商品只能选「是否供货 = 是」的；带出采购报价，可改成采购实价。每行选择去向和收货仓。
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 2 }}>
                <label className="drawer-label">供货方 *</label>
                <select className="filter-select" style={{ width: '100%' }} value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setLines([]); if (e.target.value) setPaymentTerms(defaultPaymentTermsOf(e.target.value)); }}>
                  <option value="">请选择品牌商 / 供应商</option>
                  {suppliers.filter((s) => s.status === 'active' && (s.types.includes('brand') || s.types.includes('supplier'))).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}（{s.types.includes('brand') ? '品牌商' : '供应商'}）</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">付款方式</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select className="filter-select" style={{ flex: 1 }} value={paymentTerms.method} onChange={(e) => setPaymentTerms({ method: e.target.value as PurchasePaymentTerms['method'], ...(e.target.value === 'prepay' ? { prepaidRatio: 30 } : { creditDays: 30 }) })}>
                    <option value="prepay">先款后货</option><option value="on_delivery">货到付款</option><option value="credit">账期结算</option>
                  </select>
                  {paymentTerms.method === 'prepay'
                    ? <input className="filter-input mono" title="预付比例 %" style={{ width: 90 }} type="number" min={1} max={100} value={paymentTerms.prepaidRatio ?? 30} onChange={(e) => setPaymentTerms((t) => ({ ...t, prepaidRatio: Math.min(100, Math.max(1, Number(e.target.value) || 1)) }))} />
                    : <input className="filter-input mono" title="账期天数" style={{ width: 90 }} type="number" min={0} value={paymentTerms.creditDays ?? 0} onChange={(e) => setPaymentTerms((t) => ({ ...t, creditDays: Number(e.target.value) || 0 }))} />}
                </div>
              </div>
            </div>
            {supplierId && (
              <>
                <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
                  <input className="filter-input" placeholder="搜索商品..." value={productKw} onChange={(e) => setProductKw(e.target.value)} style={{ width: 220 }} />
                  <select className="filter-select" value="" onChange={(e) => { if (e.target.value) addLine(e.target.value); }}>
                    <option value="">+ 添加商品</option>
                    {supplyProducts.filter((p) => !lines.some((l) => l.productId === p.id)).map((p) => <option key={p.id} value={p.id}>{productDisplayName(p.name, p.id)} · {specWithBox(p)}</option>)}
                  </select>
                </div>
                <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
                  <thead><tr><th>商品</th><th>报价</th><th>采购实价</th><th>数量</th><th>去向</th><th>收货仓</th><th>操作</th></tr></thead>
                  <tbody>
                    {lines.map((l, i) => {
                      const p = teaProducts.find((x) => x.id === l.productId);
                      const quote = resolveSupplierQuote(supplierId, l.productId, p?.name).price;
                      return (
                        <tr key={l.productId}>
                          <td style={{ fontWeight: 500 }}>{p ? productDisplayName(p.name, p.id) : ''}<span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{specWithBox(p)}</span></td>
                          <td className="mono">{money(quote)}</td>
                          <td><input className="filter-input mono" style={{ width: 100, minWidth: 0 }} type="number" min={1} value={l.price} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} /></td>
                          <td><input className="filter-input mono" style={{ width: 80, minWidth: 0 }} type="number" min={1} value={l.quantity} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} /></td>
                          <td>
                            <select className="filter-select" value={l.destination} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, destination: e.target.value as PurchaseShipmentDestination, warehouseId: '' } : x)))}>
                              <option value="own_warehouse">入自有仓</option>
                              <option value="consign">寄存合作仓</option>
                            </select>
                          </td>
                          <td>
                            <select className="filter-select" value={l.warehouseId} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, warehouseId: e.target.value } : x)))}>
                              <option value="">{l.destination === 'consign' ? '由合作商选择' : '请选择'}</option>
                              {warehouses.filter((w) => l.destination === 'own_warehouse' ? (w.category === 'independent' || w.category === 'store') : w.category === 'partner' && (w.acceptsConsignment ?? true)).map((w) => (
                                <option key={w.id} value={w.id}>{w.name}</option>
                              ))}
                            </select>
                          </td>
                          <td><Button size="sm" variant="ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>移除</Button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setCreating(false)}>取消</Button>
              <Button onClick={submitCreate}>创建采购单</Button>
            </div>
          </div>
        </div>
      )}

      {/* 代登记发货：按计划列出待发清单，可一键按计划生成，也可分批、少发 */}
      {shipping && (
        <div className="category-dialog-overlay" onClick={() => setShipping(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 860, maxWidth: '94vw', height: '80vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', flex: 1 }}>代登记发货 · {shipping.code}</div>
              <Button size="sm" variant="ghost" onClick={() => { const r = usePurchaseStore.getState().shipByPlan(shipping.id, '采购员代登记'); if (!r.ok) { setNotice(r.msg); return; } alert(r.msg); setShipping(null); }}>按计划一键发货</Button>
            </div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', margin: '4px 0 var(--space-3)', lineHeight: 1.6 }}>
              供货方：{shipping.supplierName}。每张采购发货单只填一个去向，可以分批发、少发；登记时不校验与计划一致，但累计不能超过计划。{prepayDueOf(shipping) > 0 ? ` 先款后货：发货前应付 ${money(prepayDueOf(shipping))}，已到账 ${money(prepaidOf(shipping))}${isPrepaidEnough(shipping) ? '，可以发货' : '，未到账不能发货'}。` : ''}
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
              <div>
                <label className="drawer-label">去向</label>
                <select className="filter-select" value={shipDestination} onChange={(e) => { setShipDestination(e.target.value as PurchaseShipmentDestination); setShipWarehouse(''); }}>
                  <option value="customer">直发客户</option>
                  <option value="own_warehouse">入自有仓</option>
                  <option value="consign">寄存合作仓</option>
                </select>
              </div>
              {shipDestination !== 'customer' && (
                <div>
                  <label className="drawer-label">收货仓</label>
                  <select className="filter-select" value={shipWarehouse} onChange={(e) => setShipWarehouse(e.target.value)}>
                    <option value="">请选择</option>
                    {warehouses.filter((w) => shipDestination === 'own_warehouse'
                      ? (w.category === 'independent' || w.category === 'store')
                      : w.category === 'partner' && w.supplierId === shipping.supplierId && (w.acceptsConsignment ?? true)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
              )}
              {shipDestination === 'customer' && (
                <>
                  <div><label className="drawer-label">物流公司</label><input className="filter-input" style={{ width: 140 }} value={shipCompany} onChange={(e) => setShipCompany(e.target.value)} /></div>
                  <div><label className="drawer-label">物流单号</label><input className="filter-input mono" style={{ width: 160 }} value={shipTracking} onChange={(e) => setShipTracking(e.target.value)} /></div>
                </>
              )}
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>计划去向</th><th>收货仓</th><th>计划数量</th><th>已发</th><th>剩余可发</th><th>本次发货</th></tr></thead>
              <tbody>
                {shipRowsOf(shipping).map(({ it, a }) => {
                  const dest = destOfRow(shipping, a, it);
                  const left = remainingOfRow(shipping, it.productId, a?.id);
                  const matched = dest === shipDestination && (dest === 'customer' || !a?.warehouseId || a.warehouseId === shipWarehouse);
                  return (
                    <tr key={shipKey(it.productId, a?.id)} style={{ opacity: matched ? 1 : 0.55 }}>
                      <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}{a && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{a.counted ? '计入需求' : '尾货'}{a.consignDropship ? ' · 寄存并代发' : ''}</span>}</td>
                      <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_DESTINATION_LABELS[dest]}</td>
                      <td style={{ fontSize: 'var(--text-sm)' }}>{dest === 'customer' ? '客户' : a?.warehouseName ?? it.warehouseName ?? '—'}</td>
                      <td className="mono">{a?.qty ?? it.quantity}</td>
                      <td className="mono">{a ? a.qty - left : it.shippedQty}</td>
                      <td className="mono" style={{ color: left > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{left}</td>
                      <td><input className="filter-input mono" disabled={!matched || left <= 0} style={{ width: 100, minWidth: 0 }} type="number" min={0} max={left} value={matched ? (shipQty[shipKey(it.productId, a?.id)] ?? String(left)) : ''} onChange={(e) => setShipQty((m) => ({ ...m, [shipKey(it.productId, a?.id)]: e.target.value }))} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setShipping(null)}>关闭</Button>
              <Button onClick={submitShip}>确认发货</Button>
            </div>
          </div>
        </div>
      )}

      {/* 登记预付款：直接挂采购单，不经结算单 */}
      {prepaying && detail && (
        <div className="category-dialog-overlay" onClick={() => setPrepaying(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 4 }}>登记预付款 · {detail.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              先款后货：发货前应付 {money(prepayDueOf(detail))}，已到账 {money(prepaidOf(detail))}，待付 {money(Math.max(0, prepayDueOf(detail) - prepaidOf(detail)))}。到账金额达到发货前应付后，采购单变为「已预付」，供货方才能发货。
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 1 }}><label className="drawer-label">预付款金额 *</label><input className="filter-input mono" style={{ width: '100%' }} type="number" min={1} value={ppAmount} onChange={(e) => setPpAmount(e.target.value)} /></div>
              <div style={{ flex: 1 }}><label className="drawer-label">付款日期 *</label><input className="filter-input" style={{ width: '100%' }} type="date" value={ppDate} onChange={(e) => setPpDate(e.target.value)} /></div>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">付款方式</label>
                <select className="filter-select" style={{ width: '100%' }} value={ppMethod} onChange={(e) => setPpMethod(e.target.value)}>
                  {['银行转账', '银行承兑', '现金', '其他'].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}><label className="drawer-label">凭证附件</label><input className="filter-input" style={{ width: '100%' }} value={ppVoucher} onChange={(e) => setPpVoucher(e.target.value)} placeholder="填写付款凭证文件名（演示）" /></div>
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setPrepaying(false)}>关闭</Button>
              <Button onClick={() => {
                const r = usePurchaseStore.getState().registerPrepayment(detail.id, { amount: Number(ppAmount) || 0, date: ppDate, method: ppMethod, voucher: ppVoucher || undefined, operator: '财务' });
                if (!r.ok) { setNotice(r.msg); return; }
                setPrepaying(false); setNotice(''); setDetail(usePurchaseStore.getState().docs.find((d) => d.id === detail.id) ?? null);
              }}>确认登记</Button>
            </div>
          </div>
        </div>
      )}

      {/* 申请退货 */}
      {returning && (
        <div className="category-dialog-overlay" onClick={() => setReturning(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 640, height: '70vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>申请退货 · {returning.code}</div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>可退数量</th><th>退货数量</th></tr></thead>
              <tbody>
                {returning.items.map((it) => (
                  <tr key={it.productId}>
                    <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}</td>
                    <td className="mono">{Math.max(0, (it.qualifiedQty ?? it.shippedQty) - (it.returnedQty ?? 0))}</td>
                    <td><input className="filter-input mono" style={{ width: 100 }} type="number" min={0} value={returnQty[it.productId] ?? '0'} onChange={(e) => setReturnQty((m) => ({ ...m, [it.productId]: e.target.value }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">处理方案</label>
              <div style={{ display: 'flex', gap: 'var(--space-4)', marginBottom: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
                <label><input type="radio" checked={returnScheme === 'refund'} onChange={() => setReturnScheme('refund')} /> 退款（冲减应付）</label>
                <label><input type="radio" checked={returnScheme === 'replace'} onChange={() => setReturnScheme('replace')} /> 换货（不冲减应付）</label>
              </div>
              <label className="drawer-label">退货原因 *</label>
              <input className="filter-input" style={{ width: '100%' }} value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="如：入库后发现受潮" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setReturning(null)}>取消</Button>
              <Button onClick={submitReturn}>提交退货单</Button>
            </div>
          </div>
        </div>
      )}

      {/* 修改付款条件：未确认应付前可改 */}
      {editingTerms && detail && (
        <div className="category-dialog-overlay" onClick={() => setEditingTerms(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 'var(--space-3)' }}>修改付款条件 · {detail.code}</div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label className="drawer-label">付款方式</label>
                <select className="filter-select" style={{ width: '100%' }} value={termsDraft.method} onChange={(e) => setTermsDraft((t) => ({ ...t, method: e.target.value as PurchasePaymentTerms['method'] }))}>
                  <option value="prepay">先款后货</option><option value="on_delivery">货到付款</option><option value="credit">账期结算</option>
                </select>
              </div>
              {termsDraft.method === 'prepay' && (
                <div style={{ width: 140 }}><label className="drawer-label">预付比例（%）</label><input className="filter-input mono" style={{ width: '100%' }} type="number" min={1} max={100} value={termsDraft.prepaidRatio ?? 100} onChange={(e) => setTermsDraft((t) => ({ ...t, prepaidRatio: Math.min(100, Math.max(1, Number(e.target.value) || 1)) }))} /></div>
              )}
              {termsDraft.method !== 'prepay' && (
                <div style={{ width: 140 }}><label className="drawer-label">账期天数</label><input className="filter-input mono" style={{ width: '100%' }} type="number" min={0} value={termsDraft.creditDays ?? 0} onChange={(e) => setTermsDraft((t) => ({ ...t, creditDays: Number(e.target.value) || 0 }))} /></div>
              )}
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setEditingTerms(false)}>关闭</Button>
              <Button onClick={() => {
                const r = usePurchaseStore.getState().updatePaymentTerms(detail.id, termsDraft);
                if (!r.ok) { setNotice(r.msg); return; }
                setEditingTerms(false); setNotice(''); setDetail(usePurchaseStore.getState().docs.find((d) => d.id === detail.id) ?? null);
              }}>保存</Button>
            </div>
          </div>
        </div>
      )}

      {/* 详情抽屉 */}
      <DetailDrawer
        open={!!detail}
        onClose={() => setDetail(null)}
        badge="CG"
        title={detail?.code ?? ''}
        subtitle={detail ? `${businessTypeLabelOf(detail)} · ${detail.supplierName} · ${paymentTermsLabel(detail.paymentTerms)} · 关联 ${detail.childOrderCode}` : ''}
        footer={<Button variant="ghost" onClick={() => setDetail(null)}>关闭</Button>}
      >
        {detail && (
          <>
            <DrawerSection title="采购信息">
              <InfoGrid>
                <InfoItem label="采购单号" mono emph>{detail.code}</InfoItem>
                <InfoItem label="采购类型">{businessTypeLabelOf(detail)}</InfoItem>
                <InfoItem label="供货方">{detail.supplierName}</InfoItem>
                <InfoItem label="关联履约单" mono>{detail.childOrderCode}</InfoItem>
                <InfoItem label="确认状态">{PURCHASE_CONFIRM_LABELS[detail.confirmStatus ?? 'pending']}</InfoItem>
                <InfoItem label="执行状态">{PURCHASE_EXEC_LABELS[detail.execStatus ?? 'pending_ship']}</InfoItem>
                <InfoItem label="结算状态">{PURCHASE_SETTLE_LABELS[detail.settleStatus ?? 'none']}</InfoItem>
                <InfoItem label="付款条件">
                  {paymentTermsLabel(detail.paymentTerms)}
                  {detail.type !== 'transfer' && !(detail.shipments ?? []).some((s) => s.payableConfirmed) && (detail.confirmStatus ?? 'pending') !== 'cancelled' && (
                    <Button size="sm" variant="ghost" onClick={() => setEditingTerms(true)}>修改</Button>
                  )}
                </InfoItem>
                <InfoItem label="采购金额" mono emph>{money(detail.amount)}</InfoItem>
                {prepayDueOf(detail) > 0 && (
                  <InfoItem label="预付款（挂采购单）">
                    发货前应付 {money(prepayDueOf(detail))} · 已到账 <span style={{ color: isPrepaidEnough(detail) ? '#01795D' : '#B26A00', fontWeight: 600 }}>{money(prepaidOf(detail))}</span>
                    {' '}<Button size="sm" variant="ghost" onClick={() => { setPrepaying(true); setPpAmount(String(Math.max(0, prepayDueOf(detail) - prepaidOf(detail)))); setPpDate(new Date().toISOString().slice(0, 10)); setNotice(''); }}>登记预付款</Button>
                  </InfoItem>
                )}
                <InfoItem label="已确认应付" mono>{money(detail.payableAmount ?? 0)}{(detail.returnDeduction ?? 0) > 0 && <span style={{ color: '#9E9E9E', fontSize: 'var(--text-xs)' }}> · 已冲减 {money(detail.returnDeduction ?? 0)}</span>}</InfoItem>
                {(detail.refundPending?.length ?? 0) > 0 && (
                  <InfoItem label="退款待处理">
                    {money(detail.refundPending!.reduce((s, r) => s + r.amount, 0))}
                    <Button size="sm" variant="ghost" onClick={() => {
                      usePurchaseStore.setState((s) => ({ docs: s.docs.map((d) => (d.id === detail.id ? { ...d, refundPending: [], history: [...(d.history ?? []), { time: new Date().toISOString().slice(0, 16).replace('T', ' '), action: '供货方退款到账', detail: detail.refundPending!.map((r) => r.refCode).join('、') }] } : d)) }));
                      setDetail(usePurchaseStore.getState().docs.find((d) => d.id === detail.id) ?? null);
                    }}>登记退款到账</Button>
                  </InfoItem>
                )}
                <InfoItem label="下单时间">{detail.createTime}</InfoItem>
              </InfoGrid>
            </DrawerSection>
            <DrawerSection title="计划分配（采购单记计划，发货单记实际）">
              {detail.items.every((it) => !it.allocations?.length) ? (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>该采购单没有计划分配（按整单入库 / 直发）。</div>
              ) : (
                <table className="detail-inline-table">
                  <thead><tr><th>商品</th><th>采购数量</th><th>箱规</th><th>去向</th><th>收货仓</th><th>计划数量</th><th>计入需求</th><th>寄存并代发</th><th>已发</th></tr></thead>
                  <tbody>
                    {shipRowsOf(detail).filter(({ a }) => !!a).map(({ it, a }) => {
                      const left = remainingOfRow(detail, it.productId, a?.id);
                      return (
                        <tr key={`${it.productId}-${a?.id}`}>
                          <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}</td>
                          <td className="mono">{it.quantity}{(it.surplusQty ?? 0) > 0 && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: '#B26A00' }}>尾货 {it.surplusQty}</span>}</td>
                          <td className="mono">{it.caseQty ? `${it.caseQty} / 箱${it.fullCase ? ' · 整箱' : ''}` : '散买'}</td>
                          <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_DESTINATION_LABELS[a!.destination]}</td>
                          <td style={{ fontSize: 'var(--text-sm)' }}>{a!.destination === 'customer' ? detail.childOrderCode : a!.warehouseName ?? '—'}</td>
                          <td className="mono">{a!.qty}</td>
                          <td style={{ fontSize: 'var(--text-sm)', color: a!.counted ? '#01795D' : '#B26A00' }}>{a!.counted ? '是' : '否（尾货）'}</td>
                          <td style={{ fontSize: 'var(--text-sm)' }}>{a!.consignDropship ? '是' : '—'}</td>
                          <td className="mono">{a!.qty - left} / {a!.qty}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </DrawerSection>
            <DrawerSection title={`商品明细（${detail.items.length}）`}>
              <table className="detail-inline-table">
                <thead><tr><th>商品</th><th>数量</th><th>采购报价</th><th>采购实价</th><th>取价方式</th><th>到货 / 合格</th><th>签收</th><th>已退</th></tr></thead>
                <tbody>
                  {detail.items.map((it) => (
                    <tr key={it.productId}>
                      <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}<span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{specOfProduct(it.productId, it.spec)}</span></td>
                      <td className="mono">{it.quantity}{it.requestedQty !== undefined && it.requestedQty !== it.quantity && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: '#B26A00' }}>申请 {it.requestedQty}</span>}</td>
                      <td className="mono">{money(it.quotePrice ?? it.price)}</td>
                      <td className="mono">{money(it.price)}</td>
                      <td style={{ fontSize: 'var(--text-sm)' }}>{PRICE_MODE_LABELS[it.priceMode ?? 'quote']}{it.dachaRate !== undefined ? ` · 扣点 ${it.dachaRate}%` : ''}</td>
                      <td className="mono">{it.arrivalQty ?? 0} / {it.qualifiedQty ?? 0}</td>
                      <td className="mono">{it.signedQty ?? 0}</td>
                      <td className="mono">{it.returnedQty ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DrawerSection>
            <DrawerSection title={`采购发货单（${(detail.shipments ?? []).length}）`}>
              {(detail.shipments ?? []).length === 0 ? (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无发货登记。确认后由供货方或采购员代登记发货。</div>
              ) : (
                <table className="detail-inline-table">
                  <thead><tr><th>发货单号</th><th>去向</th><th>收货方</th><th>商品 / 数量</th><th>物流</th><th>状态</th><th>应付</th></tr></thead>
                  <tbody>
                    {(detail.shipments ?? []).map((s) => (
                      <tr key={s.id}>
                        <td className="mono">{s.code}</td>
                        <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_DESTINATION_LABELS[s.destination]}</td>
                        <td style={{ fontSize: 'var(--text-sm)' }}>{s.destination === 'customer' ? `客户 · ${detail.childOrderCode}` : s.warehouseName ?? '—'}</td>
                        <td style={{ fontSize: 'var(--text-sm)' }}>{s.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}${x.counted === false ? '（尾货）' : ''}`).join('、')}</td>
                        <td style={{ fontSize: 'var(--text-xs)' }}>{s.logisticsCompany ? `${s.logisticsCompany} ${s.trackingNo}` : '—'}</td>
                        <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_SHIPMENT_STATUS_LABELS[s.status]}{s.inboundCode ? ` · ${s.inboundCode}` : ''}{s.autoOutboundCode ? <span style={{ color: '#01795D' }}> · 已自动生成出库单 {s.autoOutboundCode}</span> : null}{(s.rejectPendingQty ?? 0) > 0 ? <span style={{ color: '#C13A54' }}> · 不合格 {s.rejectPendingQty} 待处理</span> : null}</td>
                        <td className="mono">{s.payableConfirmed ? money(s.payableAmount) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </DrawerSection>
            <DrawerSection title="处理记录">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(detail.history ?? []).map((h, i) => (
                  <div key={i} style={{ display: 'flex', gap: 10, fontSize: 'var(--text-sm)' }}>
                    <span className="mono" style={{ color: 'var(--color-neutral-400)', flexShrink: 0 }}>{h.time}</span>
                    <span style={{ fontWeight: 500 }}>{h.action}</span>
                    {h.detail && <span style={{ color: 'var(--color-neutral-500)' }}>{h.detail}</span>}
                  </div>
                ))}
              </div>
            </DrawerSection>
          </>
        )}
      </DetailDrawer>
    </>
  );
}

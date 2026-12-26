import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import SplitDraftBuilder, { REMAINDER_DRAFT_ID, type DraftFulfillment } from './SplitDraftBuilder';
import Button from '../common/Button';
import { usePurchaseStore, defaultPaymentTermsOf, type PurchaseDispatchPlanInput } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';
import { productDisplayName, specOfProduct } from '../../utils/productSpec';
import { resolveSupplierQuote } from '../../utils/purchasePricing';
import {
  PURCHASE_DESTINATION_LABELS, PURCHASE_PAY_METHOD_LABELS,
  type PurchaseApplication, type PurchasePayMethod, type PurchasePaymentTerms, type PurchaseShipmentDestination,
} from '../../types';

/** 单个商品行的采购安排草稿（一张采购履约单 = 一个供应商 + 一个去向） */
interface ItemDraft {
  price: string;
  fullCase: boolean;
  warehouseId: string;
  /** 该去向采购数量 */
  qty: string;
  /** 入仓后发货数量（直发客户时等于采购数量，不需要输入） */
  shipQty: string;
}

/** 一个采购履约单 TAB 的配置：供应商 + 去向（拆单维度） */
interface TabConfig {
  supplierId: string;
  destination: PurchaseShipmentDestination;
  terms: PurchasePaymentTerms;
  items: Record<string, ItemDraft>;
}

interface Props {
  app: PurchaseApplication;
  onClose: () => void;
  onDone: (msg: string) => void;
}

const DEST_ORDER: PurchaseShipmentDestination[] = ['own_warehouse', 'external_warehouse', 'consign', 'customer'];
const num = (s: string) => Number(s) || 0;
const pad2 = (n: number) => String(n).padStart(2, '0');

/** 入仓后发货数量（直发客户的行发货数量即该行采购数量） */
const shippedOf = (it: ItemDraft, destination: PurchaseShipmentDestination) => (destination === 'customer' ? num(it.qty) : num(it.shipQty));
/** 该行尾货 = 采购数量 − 发货数量 */
const tailOf = (it: ItemDraft, destination: PurchaseShipmentDestination) => Math.max(0, num(it.qty) - shippedOf(it, destination));

/** 采购单分发弹窗：分发拆单维度 = 供应商 + 去向，一一生成采购履约单（TAB），并联动 1:1 销售履约单 */
export default function PurchaseDispatchDialog({ app, onClose, onDone }: Props) {
  const suppliers = useSupplierStore((s) => s.suppliers);
  const warehouses = useInventoryStore((s) => s.warehouses);

  const [drafts, setDrafts] = useState<DraftFulfillment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [configs, setConfigs] = useState<Record<string, TabConfig>>({});
  const [error, setError] = useState('');

  /* ── 可选的供货方（启用中的品牌商 / 供应商） ── */
  const selectableSuppliers = useMemo(
    () => suppliers.filter((s) => s.status === 'active' && (s.types.includes('brand') || s.types.includes('supplier'))),
    [suppliers],
  );

  const ownWarehouses = useMemo(() => warehouses.filter((w) => w.enabled && (w.category === 'independent' || w.category === 'store')), [warehouses]);
  const externalWarehouses = useMemo(() => warehouses.filter((w) => w.enabled && w.category === 'external'), [warehouses]);
  const consignWarehousesOf = (supplierId: string) =>
    warehouses.filter((w) => w.enabled && w.category === 'partner' && w.supplierId === supplierId && w.acceptsConsignment !== false);
  const warehousesFor = (destination: PurchaseShipmentDestination, supplierId: string) => {
    if (destination === 'own_warehouse') return ownWarehouses;
    if (destination === 'external_warehouse') return externalWarehouses;
    if (destination === 'consign') return consignWarehousesOf(supplierId);
    return [];
  };
  const defaultWarehouseOf = (destination: PurchaseShipmentDestination, supplierId: string) =>
    warehousesFor(destination, supplierId)[0]?.id ?? '';

  const allowDirect = !(app.kind === 'sales' && app.allowDirect === false);
  const destOptions = DEST_ORDER.filter((d) => d !== 'customer' || allowDirect);

  /* ── 待采购商品（映射成拆单器行结构） ── */
  const builderItems = useMemo(
    () => app.items.map((it) => ({
      productId: it.productId, productName: it.productName, spec: it.spec ?? '',
      quantity: it.qty, price: 0,
    })),
    [app],
  );
  const draftedQtyOf = (productId: string) =>
    drafts.reduce((s, d) => s + d.items.filter((x) => x.productId === productId).reduce((a, x) => a + x.quantity, 0), 0);
  const remainderItems = useMemo(
    () => builderItems
      .map((it) => ({ ...it, quantity: it.quantity - draftedQtyOf(it.productId) }))
      .filter((it) => it.quantity > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [builderItems, drafts],
  );
  const tabs = useMemo(() => {
    const list = drafts.map((d, i) => ({ id: d.id, label: `采购履约单${pad2(i + 1)}`, items: d.items }));
    if (remainderItems.length > 0) {
      list.push({ id: REMAINDER_DRAFT_ID, label: drafts.length === 0 ? '整单（剩余）' : '剩余部分', items: remainderItems });
    }
    return list;
  }, [drafts, remainderItems]);

  const activeTab = tabs.find((t) => t.id === selectedId) ?? null;
  const activeTabId = activeTab?.id ?? null;
  const activeCfg = activeTabId ? configs[activeTabId] : undefined;

  /* 选中 TAB 不存在（如删除当前 TAB）时自动定位到第一张 */
  useEffect(() => {
    if (tabs.length === 0) { if (selectedId !== null) setSelectedId(null); return; }
    if (!tabs.some((t) => t.id === selectedId)) setSelectedId(tabs[0].id);
  }, [tabs, selectedId]);

  /* 为新 TAB 初始化配置（默认去向取申请商品的预设去向；每个商品一条采购数量） */
  useEffect(() => {
    if (!activeTab || !activeTabId || configs[activeTabId]) return;
    const appItemOf = (productId: string) => app.items.find((x) => x.productId === productId);
    const firstSrc = appItemOf(activeTab.items[0]?.productId ?? '');
    let dest: PurchaseShipmentDestination = firstSrc?.destination ?? 'own_warehouse';
    if (dest === 'customer' && !allowDirect) dest = 'own_warehouse';
    const items: Record<string, ItemDraft> = {};
    for (const it of activeTab.items) {
      const src = appItemOf(it.productId);
      const preset = src?.warehouseId && warehousesFor(dest, '').some((w) => w.id === src.warehouseId) ? src.warehouseId : '';
      const whId = dest === 'customer' ? '' : (preset || defaultWarehouseOf(dest, ''));
      const market = teaProducts.find((p) => p.id === it.productId)?.marketPrice ?? 0;
      items[it.productId] = {
        price: String(market || ''),
        fullCase: false,
        warehouseId: whId,
        qty: String(it.quantity),
        shipQty: app.kind === 'sales' && dest !== 'customer' ? String(it.quantity) : '',
      };
    }
    setConfigs((m) => ({ ...m, [activeTabId]: { supplierId: '', destination: dest, terms: { method: 'on_delivery' }, items } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId, activeTab, configs]);

  const patchCfg = (fn: (c: TabConfig) => TabConfig) => {
    if (!activeTabId) return;
    setConfigs((m) => ({ ...m, [activeTabId]: fn(m[activeTabId]) }));
  };
  const patchItem = (productId: string, fn: (it: ItemDraft) => ItemDraft) =>
    patchCfg((c) => ({ ...c, items: { ...c.items, [productId]: fn(c.items[productId]) } }));

  /** 切换供货方：带出采购报价，合作仓 / 外部仓切到可用默认仓 */
  const changeSupplier = (supplierId: string) => {
    if (!activeTab || !activeTabId) return;
    const sup = selectableSuppliers.find((s) => s.id === supplierId);
    patchCfg((c) => {
      const items: Record<string, ItemDraft> = {};
      for (const [pid, it] of Object.entries(c.items)) {
        const appItem = app.items.find((x) => x.productId === pid);
        const price = sup ? resolveSupplierQuote(supplierId, pid, appItem?.productName).price : (teaProducts.find((p) => p.id === pid)?.marketPrice ?? 0);
        const validWh = c.destination === 'customer' || warehousesFor(c.destination, supplierId).some((w) => w.id === it.warehouseId);
        items[pid] = {
          ...it,
          price: String(price || ''),
          warehouseId: c.destination === 'customer' ? '' : (validWh ? it.warehouseId : defaultWarehouseOf(c.destination, supplierId)),
        };
      }
      return {
        ...c,
        supplierId,
        terms: supplierId ? defaultPaymentTermsOf(supplierId) : { method: 'on_delivery' },
        items,
      };
    });
    setError('');
  };

  /** 切换本采购履约单的去向（整张 TAB 统一去向，拆单维度 = 供应商 + 去向） */
  const changeDestination = (destination: PurchaseShipmentDestination) => {
    if (!activeTabId) return;
    patchCfg((c) => {
      const items: Record<string, ItemDraft> = {};
      for (const [pid, it] of Object.entries(c.items)) {
        items[pid] = {
          ...it,
          warehouseId: destination === 'customer' ? '' : defaultWarehouseOf(destination, c.supplierId),
          shipQty: destination === 'customer' ? '' : (it.shipQty || (app.kind === 'sales' ? it.qty : '')),
        };
      }
      return { ...c, destination, items };
    });
    setError('');
  };

  /** 整箱采购：采购数量按箱规向上取整 */
  const toggleFullCase = (productId: string, on: boolean) => {
    const caseQty = teaProducts.find((p) => p.id === productId)?.perBoxSpec?.quantity ?? 0;
    if (on && !(caseQty > 0)) { setError(`${productDisplayName(app.items.find((x) => x.productId === productId)?.productName ?? productId, productId)} 档案没有箱规，按散买处理`); return; }
    patchItem(productId, (it) => {
      if (!on) return { ...it, fullCase: false };
      const total = num(it.qty);
      if (!(total > 0)) return { ...it, fullCase: true };
      const target = Math.ceil(total / caseQty) * caseQty;
      return { ...it, fullCase: true, qty: String(target) };
    });
  };

  /** 汇总某 TAB 的采购数量 / 已发货数量 / 尾货 / 金额 */
  const totalsOf = (tabId: string) => {
    const cfg = configs[tabId];
    let qty = 0; let shipped = 0; let tail = 0; let amount = 0;
    if (cfg) {
      for (const it of Object.values(cfg.items)) {
        qty += num(it.qty);
        shipped += shippedOf(it, cfg.destination);
        tail += tailOf(it, cfg.destination);
        amount += num(it.qty) * num(it.price);
      }
    }
    return { qty, shipped, tail, amount };
  };

  const configuredTabIds = tabs.filter((t) => {
    const cfg = configs[t.id];
    if (!cfg?.supplierId) return false;
    return Object.values(cfg.items).every((it) => num(it.price) > 0 && num(it.qty) > 0 && (cfg.destination === 'customer' || !!it.warehouseId));
  }).map((t) => t.id);

  /** 校验单个 TAB，返回错误文案（空串=通过） */
  const validateTab = (tabId: string, label: string): string => {
    const cfg = configs[tabId];
    const tab = tabs.find((t) => t.id === tabId);
    if (!cfg || !tab) return `${label} 尚未配置`;
    if (!cfg.supplierId) return `${label} 请选择供应商 / 品牌商`;
    const sup = selectableSuppliers.find((s) => s.id === cfg.supplierId);
    if (!sup) return `${label} 的供货方仅限启用中的品牌商 / 供应商`;
    if (!destOptions.includes(cfg.destination)) return `${label} 本采购单不允许直发客户`;
    if (!['prepay', 'on_delivery', 'credit'].includes(cfg.terms.method)) return `${label} 请选择付款方式`;
    const dest = cfg.destination;
    for (const it of tab.items) {
      const row = cfg.items[it.productId];
      const name = productDisplayName(it.productName, it.productId);
      if (!row) return `${label} · ${name} 尚未配置采购安排`;
      if (!(num(row.price) > 0)) return `${label} · ${name} 缺少采购价（无报价时请手工填写）`;
      if (!(num(row.qty) > 0)) return `${label} · ${name} 请填写去向采购数量`;
      if (dest !== 'customer') {
        if (!row.warehouseId) return `${label} · ${name} 请选择${PURCHASE_DESTINATION_LABELS[dest]}的收货仓`;
        const wh = warehouses.find((w) => w.id === row.warehouseId);
        if (!wh) return `${label} · ${name} 收货仓不存在`;
        if (dest === 'own_warehouse' && (wh.category === 'partner' || wh.category === 'external')) return `${label} · ${name} 入自有仓只能选择自有仓`;
        if (dest === 'external_warehouse' && wh.category !== 'external') return `${label} · ${name} 入外部仓只能选择外部仓`;
        if (dest === 'consign') {
          if (wh.category !== 'partner') return `${label} · ${name} 寄存只能选择合作仓`;
          if (wh.supplierId !== cfg.supplierId) return `${label} · ${name} 寄存只能选择供货方 ${sup.name} 名下的合作仓`;
          if (wh.acceptsConsignment === false) return `${label} · ${name} 的寄存仓已关闭接受寄存`;
        }
        if (num(row.shipQty) < 0) return `${label} · ${name} 入仓后发货数量不能为负`;
        if (num(row.shipQty) > num(row.qty)) return `${label} · ${name} 入仓后发货数量（${num(row.shipQty)}）不能超过该去向采购数量（${num(row.qty)}）`;
      }
      const sum = num(row.qty);
      const shipped = shippedOf(row, dest);
      /* 以销定采：采购交货数量 = 该 TAB 拆出商品的交货数量；入仓后发货 + 直发客户 = 采购交货数量；
         去向采购数量可大于采购交货数量（整箱多采等），差额计入尾货 */
      if (app.kind === 'sales') {
        if (sum < it.quantity) {
          return `${label} · ${name} 去向采购数量（${sum}）不能小于采购交货数量（${it.quantity}）`;
        }
        if (shipped !== it.quantity) {
          return `${label} · ${name} 入仓后发货数量 + 直发客户数量（${shipped}）必须等于采购交货数量（${it.quantity}），当前尾货 ${sum - shipped}`;
        }
      }
      const caseQty = teaProducts.find((p) => p.id === it.productId)?.perBoxSpec?.quantity ?? 0;
      if (row.fullCase && caseQty > 0 && sum % caseQty !== 0) return `${label} · ${name} 整箱采购数量必须是箱规（${caseQty}）的整数倍`;
    }
    return '';
  };

  const confirmAll = () => {
    if (tabs.length === 0) { setError('请先拆出采购履约单'); return; }
    /* 拆单维度 = 供应商 + 去向：同一组合只生成一张采购履约单 */
    const seen = new Map<string, string>();
    for (const tab of tabs) {
      const cfg = configs[tab.id];
      if (cfg?.supplierId && destOptions.includes(cfg.destination)) {
        const key = `${cfg.supplierId}|${cfg.destination}`;
        if (seen.has(key)) {
          setSelectedId(tab.id);
          setError(`同一供应商 + 去向只能生成一张采购履约单：${tab.label} 与 ${seen.get(key)} 均为「${PURCHASE_DESTINATION_LABELS[cfg.destination]}」，请合并或调整去向`);
          return;
        }
        seen.set(key, tab.label);
      }
    }
    for (const tab of tabs) {
      const msg = validateTab(tab.id, tab.label);
      if (msg) {
        setSelectedId(tab.id);
        setError(msg);
        return;
      }
    }
    const plans: PurchaseDispatchPlanInput[] = tabs.map((tab) => {
      const cfg = configs[tab.id];
      const sup = selectableSuppliers.find((s) => s.id === cfg.supplierId);
      return {
        supplierId: cfg.supplierId,
        supplierName: sup?.name ?? '',
        paymentTerms: cfg.terms,
        items: tab.items.map((it) => {
          const row = cfg.items[it.productId];
          return {
            productId: it.productId,
            price: num(row.price),
            quantity: num(row.qty),
            deliveryQty: it.quantity,
            fullCase: row.fullCase,
            allocations: [{
              destination: cfg.destination,
              warehouseId: cfg.destination === 'customer' ? undefined : (row.warehouseId || undefined),
              qty: num(row.qty),
              shipQty: cfg.destination === 'customer' ? num(row.qty) : num(row.shipQty),
            }],
          };
        }),
      };
    });
    const r = usePurchaseStore.getState().dispatchApplication(app.id, plans);
    if (!r.ok) { setError(r.msg); return; }
    onDone(r.msg);
  };

  const activeTotals = activeTabId ? totalsOf(activeTabId) : { qty: 0, shipped: 0, tail: 0, amount: 0 };
  const th: CSSProperties = { textAlign: 'left', fontWeight: 500, color: 'var(--color-neutral-500)', padding: '4px 6px', fontSize: 'var(--text-xs)', whiteSpace: 'nowrap' };
  const td: CSSProperties = { padding: '4px 6px', verticalAlign: 'middle' };
  const activeDest = activeCfg?.destination ?? 'own_warehouse';

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div
        className="category-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 1120, maxWidth: '96vw', height: '92vh', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto' }}
      >
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>分发采购单 · {app.code}</div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-2)', lineHeight: 1.7 }}>
          分发拆单维度为<strong>供应商 + 去向</strong>：每一张<strong>采购履约单</strong>对应一个供应商与一个去向（未拆出的剩余数量为末尾虚线 TAB）。
          在标签内选择<strong>供应商 / 品牌商</strong>、<strong>去向</strong>与付款方式，再为每个商品填写该去向的采购数量与收货仓
          {allowDirect ? '' : '（本采购单不允许直发客户，去向不提供直发客户）'}。
          以销定采须满足：入仓后发货数量 + 直发客户数量 = 采购交货数量；采购履约单生成后自动按规则 1:1 生成 / 绑定销售履约单。
        </div>

        <SplitDraftBuilder
          items={builderItems}
          drafts={drafts}
          onChange={(next) => { setDrafts(next); setError(''); }}
          selectedId={selectedId}
          onSelect={(id) => { setSelectedId(id); setError(''); }}
          compact
          remainderTab
          configuredIds={configuredTabIds}
          tabLabelPrefix="采购履约单"
        />

        {!activeTab && (
          <div style={{ marginTop: 'var(--space-4)', padding: 'var(--space-5)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)', border: '1px dashed var(--color-neutral-200)', borderRadius: 'var(--radius-md)' }}>
            请先在上方拆出采购履约单，再选择采购履约单标签安排采购
          </div>
        )}

        {activeTab && activeTabId && activeCfg && (
          <div style={{ marginTop: 'var(--space-4)', borderTop: '1px solid var(--color-neutral-100)', paddingTop: 'var(--space-3)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-2)', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 'var(--text-md)', fontWeight: 'var(--font-semibold)', color: 'var(--color-module-current-base)' }}>{activeTab.label} · 采购安排</span>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                {app.kind === 'sales' ? '采购交货数量' : '待采购数量'} {activeTab.items.reduce((s, it) => s + it.quantity, 0)} 件
                {app.allowDirect === false ? ' · 不允许直发客户' : ''}
              </span>
            </div>

            {/* 第一行：供货方（供应商 / 品牌商）+ 去向（整张采购履约单统一）+ 付款方式 */}
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: '2 1 260px', minWidth: 220 }}>
                <label className="drawer-label">供应商 / 品牌商 <span style={{ color: 'var(--color-danger, #C13A54)' }}>*</span></label>
                <select
                  className="filter-select"
                  style={{ width: '100%' }}
                  value={activeCfg.supplierId}
                  onChange={(e) => changeSupplier(e.target.value)}
                >
                  <option value="">请选择供应商或品牌商</option>
                  {selectableSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}（{s.types.includes('brand') ? '品牌商' : '供应商'}）
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ width: 180 }}>
                <label className="drawer-label">去向 <span style={{ color: 'var(--color-danger, #C13A54)' }}>*</span></label>
                <select
                  className="filter-select"
                  style={{ width: '100%' }}
                  value={activeCfg.destination}
                  onChange={(e) => changeDestination(e.target.value as PurchaseShipmentDestination)}
                >
                  {destOptions.map((d) => <option key={d} value={d}>{PURCHASE_DESTINATION_LABELS[d]}</option>)}
                </select>
              </div>
              <div style={{ width: 170 }}>
                <label className="drawer-label">付款方式</label>
                <select
                  className="filter-select"
                  style={{ width: '100%' }}
                  value={activeCfg.terms.method}
                  onChange={(e) => patchCfg((c) => ({ ...c, terms: { ...c.terms, method: e.target.value as PurchasePayMethod } }))}
                >
                  {(Object.keys(PURCHASE_PAY_METHOD_LABELS) as PurchasePayMethod[]).map((m) => (
                    <option key={m} value={m}>{PURCHASE_PAY_METHOD_LABELS[m]}</option>
                  ))}
                </select>
              </div>
              {app.expectedDate && (
                <div style={{ width: 150 }}>
                  <label className="drawer-label">需求到货时间</label>
                  <input className="filter-input" readOnly value={app.expectedDate} style={{ width: '100%', background: 'var(--color-neutral-50)' }} />
                </div>
              )}
            </div>

            {/* 商品明细：每张采购履约单 = 同一供应商 + 同一去向 */}
            {activeTab.items.map((it) => {
              const row = activeCfg.items[it.productId];
              if (!row) return null;
              const itemQty = num(row.qty);
              const itemShipped = shippedOf(row, activeDest);
              const itemTail = tailOf(row, activeDest);
              const caseQty = teaProducts.find((p) => p.id === it.productId)?.perBoxSpec?.quantity ?? 0;
              const whList = warehousesFor(activeDest, activeCfg.supplierId);
              return (
                <div key={it.productId} style={{ border: '1px solid var(--color-neutral-200)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-3)', overflow: 'hidden' }}>
                  {/* 商品行头 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: '8px 10px', background: 'var(--color-neutral-25, #FAFAF8)', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 240px', minWidth: 200 }}>
                      <div style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                        {specOfProduct(it.productId, it.spec)} · {app.kind === 'sales' ? '采购交货数量' : '待采购数量'} {it.quantity} 件
                      </div>
                    </div>
                    <label style={{ fontSize: 'var(--text-xs)', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
                      <input
                        type="checkbox"
                        checked={row.fullCase}
                        onChange={(e) => toggleFullCase(it.productId, e.target.checked)}
                      />
                      整箱采购{caseQty > 0 ? `（${caseQty} / 箱）` : ''}
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>采购实价</span>
                      <input
                        className="filter-input mono"
                        type="number"
                        min={0}
                        value={row.price}
                        onChange={(e) => patchItem(it.productId, (x) => ({ ...x, price: e.target.value }))}
                        style={{ width: 100, height: 28 }}
                      />
                    </div>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>
                      采购数量 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>{itemQty}</strong>
                      {' · '}{app.kind === 'sales' ? '发货数量' : '入仓后发货'} <strong className="mono" style={{ color: app.kind === 'sales' && itemShipped !== it.quantity ? '#C13A54' : undefined }}>{itemShipped}{app.kind === 'sales' ? ` / 应交货 ${it.quantity}` : ''}</strong>
                      {' · '}尾货 <strong className="mono" style={{ color: itemTail > 0 ? '#9A7A1C' : 'var(--color-neutral-400)' }}>{itemTail}</strong>
                      {' · '}金额 <strong className="mono">¥{(itemQty * num(row.price)).toLocaleString()}</strong>
                    </span>
                  </div>

                  {/* 去向配置（每商品一行：收货仓、采购数量、入仓后发货数量） */}
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th style={{ ...th, width: 260 }}>收货仓（{PURCHASE_DESTINATION_LABELS[activeDest]}）</th>
                        <th style={{ ...th, width: 130 }}>采购数量</th>
                        <th style={{ ...th, width: 150 }}>入仓后发货数量</th>
                        <th style={{ ...th, width: 80 }}>尾货</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td style={td}>
                          {activeDest === 'customer' ? (
                            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>直发客户（无需收货仓）</span>
                          ) : (
                            <select
                              className="filter-select"
                              style={{ width: '100%', minWidth: 0, height: 28 }}
                              value={row.warehouseId}
                              onChange={(e) => patchItem(it.productId, (x) => ({ ...x, warehouseId: e.target.value }))}
                            >
                              <option value="">{activeDest === 'consign' && !activeCfg.supplierId ? '请先选择供应商' : (activeDest === 'consign' && whList.length === 0 ? '该供应商暂无可用合作仓' : '请选择收货仓')}</option>
                              {whList.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                            </select>
                          )}
                        </td>
                        <td style={td}>
                          <input
                            className="filter-input mono"
                            type="number"
                            min={1}
                            style={{ width: 100, height: 28, minWidth: 0 }}
                            value={row.qty}
                            onChange={(e) => patchItem(it.productId, (x) => ({ ...x, qty: e.target.value }))}
                          />
                        </td>
                        <td style={td}>
                          {activeDest === 'customer' ? (
                            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>直发数量 = {num(row.qty)}</span>
                          ) : (
                            <input
                              className="filter-input mono"
                              type="number"
                              min={0}
                              max={num(row.qty) || undefined}
                              placeholder="0"
                              style={{ width: 110, height: 28, minWidth: 0 }}
                              value={row.shipQty}
                              onChange={(e) => patchItem(it.productId, (x) => ({ ...x, shipQty: e.target.value }))}
                            />
                          )}
                        </td>
                        <td className="mono" style={{ ...td, color: itemTail > 0 ? '#9A7A1C' : 'var(--color-neutral-400)' }}>{itemTail}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              );
            })}

            <div style={{ fontSize: 'var(--text-sm)', textAlign: 'right', borderTop: '1px solid var(--color-neutral-100)', paddingTop: 'var(--space-2)' }}>
              {activeTab.label}（{activeCfg.supplierId ? selectableSuppliers.find((s) => s.id === activeCfg.supplierId)?.name : '未选供应商'} · {PURCHASE_DESTINATION_LABELS[activeDest]}）
              合计采购数量 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>{activeTotals.qty}</strong> 件
              {' · '}已发货 <strong className="mono">{activeTotals.shipped}</strong>
              {' · '}尾货 <strong className="mono" style={{ color: activeTotals.tail > 0 ? '#9A7A1C' : 'var(--color-neutral-400)' }}>{activeTotals.tail}</strong>
              {' · '}合计金额 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>¥{activeTotals.amount.toLocaleString()}</strong>
            </div>
          </div>
        )}

        {error && (
          <div style={{ marginTop: 'var(--space-3)', padding: '8px 12px', background: '#FFEBEE', color: '#C62828', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)' }}>{error}</div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-4)', borderTop: '1px solid var(--color-neutral-100)', paddingTop: 'var(--space-3)' }}>
          <span style={{ marginRight: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', alignSelf: 'center' }}>
            已拆出 {tabs.length} 张采购履约单（供应商 + 去向一一对应），已配置 {configuredTabIds.length} 张
          </span>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          <Button onClick={confirmAll}>
            {tabs.length > 1 ? `确认全部分发（${tabs.length} 张）` : '确认分发'}
          </Button>
        </div>
      </div>
    </div>
  );
}

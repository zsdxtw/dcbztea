/**
 * 采购 · 采购管理 · 采购申请（设计文档 7.1 / 8.1）
 * 需求池改为申请单（暂不审批）：待下单 → 生成采购单 / 取消。
 * 参考区：「待处理缺口」列出仍有缺口但未发起以销定采的自营订单（缺口统一在自营订单发起）。
 * 也可作为「采购申请」嵌入自营工作台（embedded + salesOnly）：只列以销定采申请，保留生成采购单，不提供取消与新建备货申请。
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { usePurchaseStore, buildSupplyPlan, defaultPaymentTermsOf } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';
import { productCategoryLabels } from '../../data/productCategories';
import { productDisplayName, specOfProduct, specWithBox } from '../../utils/productSpec';
import { resolveSupplierQuote } from '../../utils/purchasePricing';
import type { PurchaseApplication, PurchaseApplicationItem, PurchasePaymentTerms, PurchaseShipmentDestination } from '../../types';

const SOURCE_LABELS: Record<string, string> = { manual: '手工', warning: '库存预警', shortage: '销售缺口', selfop: '自营补货' };

const money = (n: number) => `¥${n.toLocaleString()}`;

/** 商品所属一级分类（兼容两类数据：茶叶一段式、非茶三段式，与新建销售单同口径） */
const L1_OF_L2: Record<string, string> = {
  '绿茶': '茶叶', '红茶': '茶叶', '青茶': '茶叶', '白茶': '茶叶', '黄茶': '茶叶', '黑茶': '茶叶', '花草茶': '茶叶',
  '茶壶': '茶具', '茶杯': '茶具', '茶盘茶台': '茶具', '茶道配件': '茶具',
  '茶食品': '茶周边', '礼盒套装': '茶周边', '茶叶罐/包装': '茶周边',
  '泡茶水': '其他', '茶书茶画': '其他', '茶香/香道': '其他',
};
const l1OfProduct = (p: { category: string; categories?: string[] }): string =>
  L1_OF_L2[p.category.split('-')[0]] ?? p.categories?.[0] ?? '';

const PICKER_PAGE_SIZE = 12;

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只列以销定采申请（自营工作台用） */
  salesOnly?: boolean;
}

export default function PurchaseDemand({ embedded = false, salesOnly = false }: Props) {
  const navigate = useNavigate();
  const applications = usePurchaseStore((s) => s.applications);
  const suppliers = useSupplierStore((s) => s.suppliers);
  const orders = useOrderFlowStore((s) => s.orders);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [tab, setTab] = useState<'pending' | 'partial' | 'ordered' | 'cancelled' | 'all'>('pending');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [creating, setCreating] = useState(false);
  const [ordering, setOrdering] = useState<PurchaseApplication | null>(null);
  const [detail, setDetail] = useState<PurchaseApplication | null>(null);
  const [notice, setNotice] = useState('');

  /* 新建申请 */
  const [lines, setLines] = useState<{ productId: string; qty: string; destination: PurchaseShipmentDestination; warehouseId: string }[]>([]);
  const [expectedDate, setExpectedDate] = useState('');
  const [remark, setRemark] = useState('');
  /* 商品选择：分类 + 品牌 + 名称搜索（与新建销售单商品明细同口径） */
  const [itemCategory, setItemCategory] = useState('');
  const [itemBrand, setItemBrand] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [pickerPage, setPickerPage] = useState(1);

  /* 生成采购单：每个商品行可选不同供货方（按供货方拆成多张采购单）+ 每行计划分配（去向行） */
  const [rowSupplier, setRowSupplier] = useState<Record<string, string>>({});
  const [supplierTerms, setSupplierTerms] = useState<Record<string, PurchasePaymentTerms>>({});
  const [batchSupplier, setBatchSupplier] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>({});
  /** 勾选要生成的商品行：没勾的留在申请里，申请变「部分转单」 */
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  type AllocDraft = { key: number; destination: PurchaseShipmentDestination; warehouseId?: string; qty: number; counted: boolean; consignDropship: boolean };
  type RowDraft = { fullCase: boolean; allocations: AllocDraft[] };
  const [rowDrafts, setRowDrafts] = useState<Record<string, RowDraft>>({});
  const allocKey = useRef(0);
  const newAlloc = (a: Partial<AllocDraft>): AllocDraft => ({ key: ++allocKey.current, destination: 'own_warehouse', qty: 0, counted: true, consignDropship: false, ...a });
  /** 本页可见的申请：自营工作台只列关联自营订单的以销定采申请（不含无主/非自营申请） */
  const selfOrderIdSet = useMemo(() => new Set(orders.filter((o) => o.path === 'self' || o.processStatus === 'self_pending').map((o) => o.id)), [orders]);
  const scoped = salesOnly
    ? applications.filter((a) => a.kind === 'sales' && !!a.orderId && selfOrderIdSet.has(a.orderId))
    : applications;
  const shown = scoped.filter((a) => (tab === 'all' ? true : a.status === tab));
  const pagedShown = useMemo(
    () => shown.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [shown, currentPage, pageSize],
  );
  const selectableSuppliers = useMemo(
    () => suppliers.filter((s) => s.status === 'active' && (s.types.includes('brand') || s.types.includes('supplier'))),
    [suppliers],
  );

  /** 参考区：自营订单还有缺口、但尚未发起以销定采（缺口在自营订单里发起，采购不直接下单） */
  const selfGaps = useMemo(() => {
    const pendingSalesOrderIds = new Set(applications.filter((a) => a.kind === 'sales' && a.status === 'pending' && a.orderId).map((a) => a.orderId));
    const rows: { code: string; customer: string; items: { productName: string; netQty: number }[] }[] = [];
    for (const o of orders.filter((x) => x.path === 'self' && x.processStatus === 'processed' && !pendingSalesOrderIds.has(x.id))) {
      const gap = buildSupplyPlan(o).filter((l) => l.netQty > 0);
      if (gap.length > 0) rows.push({ code: o.code, customer: o.customerName, items: gap.map((g) => ({ productName: g.productName, netQty: g.netQty })) });
    }
    return rows;
  }, [orders, applications]);

  /** 商品选择列表：仅上架商品，按一级分类 + 品牌 + 名称过滤（与新建销售单一致） */
  const pickerProducts = useMemo(() => {
    const kw = itemSearch.trim();
    return teaProducts.filter((p) => p.shelfStatus === 'on' && (!itemCategory || l1OfProduct(p) === itemCategory) && (!itemBrand || p.brand === itemBrand) && (!kw || p.name.includes(kw)));
  }, [itemCategory, itemBrand, itemSearch]);
  const pickerTotalPages = Math.max(1, Math.ceil(pickerProducts.length / PICKER_PAGE_SIZE));
  const pagedPickerProducts = pickerProducts.slice((pickerPage - 1) * PICKER_PAGE_SIZE, pickerPage * PICKER_PAGE_SIZE);
  useEffect(() => { setPickerPage(1); }, [itemCategory, itemBrand, itemSearch]);
  /** 品牌下拉选项：联动所选分类 */
  const pickerBrands = useMemo(
    () => [...new Set(teaProducts.filter((p) => p.shelfStatus === 'on' && (!itemCategory || l1OfProduct(p) === itemCategory)).map((p) => p.brand))],
    [itemCategory],
  );

  /** 去向对应的默认收货仓 */
  const warehouseOf = (destination: PurchaseShipmentDestination) =>
    destination === 'own_warehouse'
      ? warehouses.find((w) => (w.category === 'independent' || w.category === 'store') && w.enabled) ?? warehouses.find((w) => w.category === 'independent' || w.category === 'store')
      : warehouses.find((w) => w.category === 'partner' && (w.acceptsConsignment ?? true));

  /** 点击商品卡片：未添加→加入明细；已添加→从明细删除 */
  const toggleProduct = (productId: string) => {
    setLines((ls) => {
      if (ls.some((l) => l.productId === productId)) return ls.filter((l) => l.productId !== productId);
      const wh = warehouseOf('own_warehouse');
      return [...ls, { productId, qty: '1', destination: 'own_warehouse', warehouseId: wh?.id ?? '' }];
    });
  };

  const openCreate = () => {
    setLines([]);
    setItemCategory(''); setItemBrand(''); setItemSearch(''); setPickerPage(1);
    setExpectedDate(''); setRemark(''); setNotice(''); setCreating(true);
  };
  const submitCreate = () => {
    const items = lines.filter((l) => Number(l.qty) > 0).map((l) => ({
      productId: l.productId, productName: teaProducts.find((p) => p.id === l.productId)?.name ?? l.productId,
      spec: teaProducts.find((p) => p.id === l.productId)?.spec,
      qty: Number(l.qty), destination: l.destination,
      warehouseId: l.destination === 'customer' ? undefined : l.warehouseId,
      warehouseName: warehouses.find((w) => w.id === l.warehouseId)?.name,
    }));
    if (items.length === 0) { setNotice('请填写申请数量'); return; }
    usePurchaseStore.getState().createApplication({ source: 'manual', items, expectedDate, remark, applicant: '采购员' });
    setCreating(false);
  };

  const openOrder = (a: PurchaseApplication) => {
    setOrdering(a);
    const presetSupplier = a.supplierId ?? '';
    setBatchSupplier(presetSupplier);
    setRowSupplier(Object.fromEntries(a.items.map((it) => [it.productId, presetSupplier])));
    setSupplierTerms(presetSupplier ? { [presetSupplier]: defaultPaymentTermsOf(presetSupplier) } : {});
    setPrices(Object.fromEntries(a.items.map((it) => [it.productId, String(presetSupplier ? resolveSupplierQuote(presetSupplier, it.productId, it.productName).price : (teaProducts.find((p) => p.id === it.productId)?.marketPrice ?? ''))])));
    setSelected(Object.fromEntries(a.items.map((it) => [it.productId, true])));
    const own = warehouses.find((w) => (w.category === 'independent' || w.category === 'store') && w.enabled) ?? warehouses.find((w) => w.category === 'independent' || w.category === 'store');
    /* 默认去向：申请已带收货仓的沿用，否则入自有仓；数量 = 申请数量，全部计入需求 */
    setRowDrafts(Object.fromEntries(a.items.map((it) => {
      const preset = it.warehouseId ? warehouses.find((w) => w.id === it.warehouseId) : undefined;
      const destination: PurchaseShipmentDestination = preset ? (preset.category === 'partner' ? 'consign' : 'own_warehouse') : (it.destination === 'consign' ? 'consign' : 'own_warehouse');
      const wh = preset ?? (destination === 'consign' ? undefined : own);
      return [it.productId, { fullCase: false, allocations: [newAlloc({ destination, warehouseId: wh?.id, qty: it.qty })] }];
    })));
    setNotice('');
  };
  const patchRow = (productId: string, fn: (r: RowDraft) => RowDraft) => setRowDrafts((m) => ({ ...m, [productId]: fn(m[productId]) }));
  const patchAlloc = (productId: string, key: number, p: Partial<AllocDraft>) =>
    patchRow(productId, (r) => ({ ...r, allocations: r.allocations.map((a) => (a.key === key ? { ...a, ...p } : a)) }));
  const quantityOf = (productId: string) => (rowDrafts[productId]?.allocations ?? []).reduce((s, a) => s + (Number(a.qty) || 0), 0);
  const countedOf = (productId: string) => (rowDrafts[productId]?.allocations ?? []).filter((a) => a.counted).reduce((s, a) => s + (Number(a.qty) || 0), 0);
  /** 打开整箱采购：采购数量按箱规向上取整，多出的尾货按默认去向生成一行去向行（不计入需求） */
  /** 切换某商品行的供货方：带出该供货方报价，并把寄存去向的收货仓切到该供货方名下合作仓 */
  const applySupplierToRow = (it: PurchaseApplicationItem, sid: string) => {
    setRowSupplier((m) => ({ ...m, [it.productId]: sid }));
    if (!sid) return;
    setPrices((m) => ({ ...m, [it.productId]: String(resolveSupplierQuote(sid, it.productId, it.productName).price) }));
    setSupplierTerms((m) => (m[sid] ? m : { ...m, [sid]: defaultPaymentTermsOf(sid) }));
    const firstConsign = warehouses.find((w) => w.category === 'partner' && w.supplierId === sid && (w.acceptsConsignment ?? true));
    patchRow(it.productId, (r) => ({
      ...r,
      allocations: r.allocations.map((a) => (a.destination === 'consign' ? { ...a, warehouseId: firstConsign?.id ?? '' } : a)),
    }));
  };
  const applyBatchSupplier = (sid: string) => {
    setBatchSupplier(sid);
    if (!ordering || !sid) return;
    ordering.items.forEach((it) => applySupplierToRow(it, sid));
  };
  const toggleFullCase = (it: PurchaseApplicationItem, on: boolean) => {
    const caseQty = teaProducts.find((p) => p.id === it.productId)?.perBoxSpec?.quantity ?? 0;
    if (!on) { patchRow(it.productId, (r) => ({ ...r, fullCase: false })); return; }
    if (!(caseQty > 0)) { setNotice(`${productDisplayName(it.productName, it.productId)} 档案没有箱规，按散买处理`); return; }
    const sid = rowSupplier[it.productId];
    patchRow(it.productId, (r) => {
      const current = r.allocations.reduce((s, a) => s + (Number(a.qty) || 0), 0);
      const target = Math.ceil(Math.max(1, current) / caseQty) * caseQty;
      const extra = target - current;
      if (extra <= 0) return { ...r, fullCase: true };
      /* 尾货默认去向：供货方接受尾货寄存就寄存供货方仓，否则入自有仓（D3） */
      const consignWh = sid ? warehouses.find((w) => w.category === 'partner' && w.supplierId === sid && (w.acceptsConsignment ?? true)) : undefined;
      const own = warehouses.find((w) => (w.category === 'independent' || w.category === 'store') && w.enabled) ?? warehouses.find((w) => w.category === 'independent' || w.category === 'store');
      return {
        ...r, fullCase: true,
        allocations: [...r.allocations, newAlloc({ destination: consignWh ? 'consign' : 'own_warehouse', warehouseId: (consignWh ?? own)?.id, qty: extra, counted: false })],
      };
    });
  };
  /** 已勾选商品行按供货方分组（每个供货方生成一张采购单） */
  const supplierGroups = useMemo(() => {
    if (!ordering) return [] as { id: string; name: string; items: PurchaseApplicationItem[]; qty: number; amount: number }[];
    const map = new Map<string, { id: string; name: string; items: PurchaseApplicationItem[]; qty: number; amount: number }>();
    for (const it of ordering.items) {
      if (!selected[it.productId]) continue;
      const sid = rowSupplier[it.productId];
      const sup = selectableSuppliers.find((s) => s.id === sid);
      if (!sup) continue;
      const g = map.get(sid) ?? { id: sid, name: sup.name, items: [], qty: 0, amount: 0 };
      const q = quantityOf(it.productId);
      g.items.push(it);
      g.qty += q;
      g.amount += q * (Number(prices[it.productId] ?? 0) || 0);
      map.set(sid, g);
    }
    return [...map.values()];
  }, [ordering, selected, rowSupplier, selectableSuppliers, rowDrafts, prices]);
  const submitOrder = () => {
    if (!ordering) return;
    const rows = ordering.items.filter((it) => selected[it.productId]);
    if (rows.length === 0) { setNotice('请至少勾选一个商品行'); return; }
    for (const it of rows) {
      if (!rowSupplier[it.productId]) { setNotice(`请为「${productDisplayName(it.productName, it.productId)}」选择供货方（品牌商 / 供应商）`); return; }
    }
    const grouped = new Map<string, PurchaseApplicationItem[]>();
    for (const it of rows) {
      const sid = rowSupplier[it.productId];
      grouped.set(sid, [...(grouped.get(sid) ?? []), it]);
    }
    const createdCodes: string[] = [];
    for (const [sid, gRows] of grouped) {
      const sup = selectableSuppliers.find((s) => s.id === sid);
      if (!sup) { setNotice('供货方仅限启用中的品牌商 / 供应商'); return; }
      const terms = supplierTerms[sid] ?? defaultPaymentTermsOf(sid);
      const r = usePurchaseStore.getState().createDocFromApplication(ordering.id, {
        supplierId: sup.id, supplierName: sup.name, paymentTerms: terms,
        items: gRows.map((it) => ({
          productId: it.productId,
          price: Number(prices[it.productId] ?? 0),
          quantity: quantityOf(it.productId),
          fullCase: rowDrafts[it.productId]?.fullCase,
          allocations: (rowDrafts[it.productId]?.allocations ?? []).map((a) => ({
            destination: a.destination, warehouseId: a.warehouseId, qty: Number(a.qty) || 0, counted: a.counted, consignDropship: a.consignDropship,
          })),
        })),
      });
      if (!r.ok) { setNotice(`${sup.name}：${r.msg}${createdCodes.length ? `（已生成 ${createdCodes.join('、')}）` : ''}`); return; }
      createdCodes.push(r.doc!.code);
    }
    setOrdering(null);
  };

  /** 参考区内容：自营订单仍有缺口、但还没发起以销定采 */
  const gapSection = (
    <>
      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-2)' }}>
        以下自营订单仍有待安排数量、但还没发起以销定采；缺口统一在自营工作台「订单处理 › 自营订单」发起，采购菜单不直接下单。
      </div>
      <div className={embedded ? 'pk-table-panel' : undefined} style={{ margin: 0 }}>
        <Table
          headers={['履约单', '客户', '缺口商品', '操作']}
          rows={selfGaps.map((g) => [
            <span key="c" className="mono">{g.code}</span>,
            <span key="cu" style={{ fontSize: 'var(--text-sm)' }}>{g.customer}</span>,
            <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{g.items.map((x) => `${productDisplayName(x.productName)}×${x.netQty}`).join('、')}</span>,
            <Button key="act" size="sm" variant="ghost" onClick={() => navigate(embedded ? '/selfop/orders' : '/sales/order-distribute')}>{embedded ? '去自营订单 →' : '去履约单 →'}</Button>,
          ])}
        />
        {selfGaps.length === 0 && <div style={{ padding: 'var(--space-4)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无待处理缺口</div>}
      </div>
    </>
  );

  return (
    <>
      {!embedded && <ContentHeader title="采购申请" breadcrumbs={['采购', '采购管理', '采购申请']} actions={<Button onClick={openCreate}>新建备货采购申请</Button>} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 采购"
            title="采购申请"
            desc={<>自营订单「以销定采」生成的采购申请在这里转成<strong>采购单</strong>：确定供货方、付款条件、采购价、采购数量，并为每个商品行设置去向（直发客户 / 入自有仓 / 寄存合作仓）。备货采购申请在管理后台「采购 › 采购申请」处理。</>}
          />
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          采购申请是<strong>自营订单与采购之间的交接单据</strong>：采购场景分<strong>以销定采</strong>（自营订单发起，含商品与数量、是否允许直发）与<strong>采购备货</strong>（管理后台 / 库存预警发起）。
          待下单 →「生成采购单」时由采购确定<strong>供货方、付款条件、采购价、采购数量</strong>，并为每个商品行设置<strong>去向行</strong>（直发客户 / 入自有仓 / 寄存合作仓）；同一供货方的需求合成<strong>一张采购单</strong>，整箱进货多出的是尾货（不计入需求）。
        </div>
        )}
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待下单'], ['partial', '部分转单'], ['ordered', '已转采购单'], ['cancelled', '已取消'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => { setTab(k); setCurrentPage(1); }}>
              {label}<span className="tab-card-simple-count">{k === 'all' ? scoped.length : scoped.filter((a) => a.status === k).length}</span>
            </button>
          ))}
        </div>
        <PagePanel embedded={embedded} style={{ marginBottom: 'var(--space-4)' }}>
          <Table
            headers={['申请单号', '采购场景', '采购类型', '关联履约单', '申请商品', '数量合计', '允许直发', '期望到货日', '申请人', '申请时间', '状态', '操作']}
            rows={pagedShown.map((a) => [
              <span key="c" className="cell-mono-emph">{a.code}</span>,
              <span key="k">
                <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: a.kind === 'sales' ? '#E8EAF6' : '#F0F6E4', color: a.kind === 'sales' ? '#3949AB' : '#5C7A2A', whiteSpace: 'nowrap' }}>
                  {a.kind === 'sales' ? '以销定采' : '采购备货'}
                </span>
                <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>{SOURCE_LABELS[a.source]}</span>
              </span>,
              <span key="ty" style={{ fontSize: 'var(--text-sm)' }}>
                {a.kind === 'sales'
                  ? (a.purchaseType === 'direct' ? '直发采购' : a.purchaseType === 'inbound' ? '入库采购' : '生成采购单时分配')
                  : '入库采购'}
              </span>,
              <span key="o" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{a.orderCode ?? '—'}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{a.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
              <span key="q" className="mono">{a.items.reduce((s, it) => s + it.qty, 0)}</span>,
              <span key="d" style={{ fontSize: 'var(--text-sm)' }}>
                {a.kind === 'sales'
                  ? ((a.allowDirect ?? true)
                    ? <span style={{ color: '#01795D' }}>允许直发客户</span>
                    : <span style={{ color: '#B26A00' }}>仅入库采购</span>)
                  : [...new Set(a.items.map((it) => it.destination === 'consign' ? '寄存合作仓' : '入自有仓'))].join(' / ')}
              </span>,
              <span key="e" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{a.expectedDate ?? '—'}</span>,
              <span key="p" style={{ fontSize: 'var(--text-sm)' }}>{a.applicant}</span>,
              <span key="t" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{a.createTime}</span>,
              <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: a.status === 'pending' ? '#FBF3E2' : a.status === 'partial' ? '#E8EAF6' : a.status === 'ordered' ? '#E8F5E9' : '#F5F5F5', color: a.status === 'pending' ? '#9A7A1C' : a.status === 'partial' ? '#3949AB' : a.status === 'ordered' ? '#01795D' : '#9E9E9E' }}>
                {a.status === 'pending' ? (a.needRedo ? '待下单 · 需重下' : '待下单') : a.status === 'partial' ? '部分转单' : a.status === 'ordered' ? '已转采购单' : '已取消'}
              </span>,
              <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                {(a.status === 'pending' || a.status === 'partial') && <Button size="sm" onClick={() => openOrder(a)}>{a.status === 'partial' ? '继续生成采购单' : '生成采购单'}</Button>}
                {!embedded && (a.status === 'pending' || a.status === 'partial') && <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('取消后该申请对应的数量回到自营订单的待安排，确定取消？')) usePurchaseStore.getState().cancelApplication(a.id); }}>取消</Button>}
                <Button size="sm" variant="ghost" onClick={() => setDetail(a)}>查看</Button>
              </div>,
            ])}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无采购申请</div>}
          <Pagination total={shown.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="条申请" />
        </PagePanel>

        {/* 参考区：工作台里用终端面板，管理后台里仍用 Card */}
        {embedded ? (
          <div className="pk-panel">
            <div className="pk-panel-head"><span className="pk-panel-title">{`参考区 · 待处理缺口（${selfGaps.length}）`}</span></div>
            <div className="pk-panel-body">{gapSection}</div>
          </div>
        ) : (
          <Card title={`参考区 · 待处理缺口（${selfGaps.length}）`}>{gapSection}</Card>
        )}
      </div>

      {/* 新建申请 */}
      {creating && (
        <div className="category-dialog-overlay" onClick={() => setCreating(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 1000, maxWidth: '96vw', height: '88vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>新建备货采购申请</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              选择商品并填写申请数量、去向与收货仓；提交后生成备货采购申请，由采购员在采购申请列表生成采购单。
            </div>

            {/* 添加商品：分类 + 品牌筛选 + 名称搜索 → 商品卡片（首图），点击即添加（与新建销售单一致） */}
            <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>添加商品：</span>
              <select className="filter-select" value={itemCategory} onChange={(e) => setItemCategory(e.target.value)} style={{ width: 130 }} title="按一级分类筛选">
                <option value="">全部分类</option>
                {Object.values(productCategoryLabels).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select className="filter-select" value={itemBrand} onChange={(e) => setItemBrand(e.target.value)} style={{ width: 160 }}>
                <option value="">全部品牌</option>
                {pickerBrands.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
              <input className="filter-input" placeholder="搜索商品名称..." value={itemSearch} onChange={(e) => setItemSearch(e.target.value)} style={{ width: 200 }} />
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>共 {pickerProducts.length} 款</span>
            </div>
            {pickerProducts.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', padding: 2 }}>
                {pagedPickerProducts.map((p) => {
                  const added = lines.some((l) => l.productId === p.id);
                  const img = p.mainImages?.[0];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProduct(p.id)}
                      title={added ? '已添加，点击从明细中删除' : '点击添加到申请'}
                      style={{
                        display: 'flex', gap: 10, alignItems: 'center', textAlign: 'left', cursor: 'pointer',
                        padding: 8, borderRadius: 'var(--radius-md)', border: `1px solid ${added ? 'var(--color-module-current-base)' : 'var(--color-neutral-200)'}`,
                        background: added ? 'var(--color-module-current-lightest)' : 'var(--color-neutral-0)',
                      }}
                    >
                      {img ? (
                        <img src={img} alt={p.name} style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 'var(--radius-sm)', flexShrink: 0, border: '1px solid var(--color-neutral-100)' }} />
                      ) : (
                        <span style={{ width: 44, height: 44, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--color-neutral-400)' }}>无图</span>
                      )}
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{productDisplayName(p.name, p.id)}</span>
                        <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.brand} · {specWithBox(p)}</span>
                        <span className="mono" style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-module-current-base)' }}>市场价 {money(p.marketPrice)}{added ? ' · 已添加' : ''}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {pickerTotalPages > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 'var(--space-3)' }}>
                <button type="button" disabled={pickerPage <= 1} onClick={() => setPickerPage(pickerPage - 1)}
                  style={{ minWidth: 26, height: 26, borderRadius: 6, cursor: pickerPage <= 1 ? 'not-allowed' : 'pointer', border: '1px solid var(--color-neutral-200)', background: 'var(--color-neutral-0)', color: 'var(--color-neutral-600)', fontSize: 12, padding: '0 8px', opacity: pickerPage <= 1 ? 0.5 : 1 }}>上一页</button>
                {Array.from({ length: pickerTotalPages }, (_, i) => i + 1).map((n) => (
                  <button key={n} type="button" onClick={() => setPickerPage(n)}
                    style={{
                      minWidth: 26, height: 26, padding: '0 6px', borderRadius: 6, cursor: 'pointer',
                      border: `1px solid ${pickerPage === n ? 'var(--color-module-current-base)' : 'var(--color-neutral-200)'}`,
                      background: pickerPage === n ? 'var(--color-module-current-base)' : 'var(--color-neutral-0)',
                      color: pickerPage === n ? '#fff' : 'var(--color-neutral-600)',
                      fontSize: 12, fontWeight: 500, fontFamily: 'var(--font-family-mono)',
                    }}>{n}</button>
                ))}
                <button type="button" disabled={pickerPage >= pickerTotalPages} onClick={() => setPickerPage(pickerPage + 1)}
                  style={{ minWidth: 26, height: 26, borderRadius: 6, cursor: pickerPage >= pickerTotalPages ? 'not-allowed' : 'pointer', border: '1px solid var(--color-neutral-200)', background: 'var(--color-neutral-0)', color: 'var(--color-neutral-600)', fontSize: 12, padding: '0 8px', opacity: pickerPage >= pickerTotalPages ? 0.5 : 1 }}>下一页</button>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginLeft: 8 }}>共 {pickerProducts.length} 款 · 第 {pickerPage} / {pickerTotalPages} 页</span>
              </div>
            )}

            {/* 已选商品明细（与新建销售单商品明细同结构，列换成采购申请需要的去向与收货仓） */}
            <table className="detail-inline-table order-entry-items" style={{ tableLayout: 'fixed' }}>
              <thead><tr><th style={{ width: 46 }}>序号</th><th style={{ width: 50 }}>图片</th><th>商品名称</th><th style={{ width: 72 }}>品牌</th><th style={{ width: 84 }}>规格</th><th style={{ width: 104 }}>市场价</th><th style={{ width: 70 }}>数量</th><th style={{ width: 118 }}>去向</th><th style={{ width: 150 }}>收货仓</th><th style={{ width: 52 }} /></tr></thead>
              <tbody>
                {lines.length === 0 && (
                  <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--color-neutral-400)', padding: 'var(--space-3)' }}>尚未添加商品，点击上方商品卡片即可添加（可按分类、品牌筛选或搜索）</td></tr>
                )}
                {lines.map((l, i) => {
                  const p = teaProducts.find((x) => x.id === l.productId);
                  const img = p?.mainImages?.[0];
                  return (
                    <tr key={l.productId}>
                      <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                      <td>{img ? <img src={img} alt={p?.name ?? ''} style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-neutral-100)' }} /> : <span style={{ display: 'inline-flex', width: 44, height: 44, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--color-neutral-400)' }}>无图</span>}</td>
                      <td>
                        <div style={{ fontWeight: 'var(--font-medium)' }}>{p ? productDisplayName(p.name, p.id) : l.productId}</div>
                      </td>
                      <td style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p?.brand ?? ''}>{p?.brand ?? '—'}</td>
                      <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={specWithBox(p)}>{p ? specWithBox(p) : '—'}</td>
                      <td>
                        <div className="mono" style={{ fontSize: 'var(--text-sm)' }}>{p ? money(p.marketPrice) : '—'}</div>
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={`京东价：${p?.jdPrice ?? '—'} / 天猫价：${p?.tmallPrice ?? '—'}`}>京东 {p?.jdPrice ?? '—'} / 天猫 {p?.tmallPrice ?? '—'}</div>
                      </td>
                      <td><input className="filter-input mono" type="number" min={1} value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }} /></td>
                      <td>
                        <select className="filter-select" style={{ width: '100%', minWidth: 0 }} value={l.destination} onChange={(e) => {
                          const destination = e.target.value as PurchaseShipmentDestination;
                          const wh = destination === 'own_warehouse' ? warehouseOf(destination) : undefined;
                          setLines((ls) => ls.map((x, j) => (j === i ? { ...x, destination, warehouseId: wh?.id ?? '' } : x)));
                        }}>
                          <option value="own_warehouse">入自有仓</option>
                          <option value="consign">寄存合作仓</option>
                        </select>
                      </td>
                      <td>
                        <select className="filter-select" style={{ width: '100%', minWidth: 0 }} value={l.warehouseId} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, warehouseId: e.target.value } : x)))}>
                          <option value="">{l.destination === 'consign' ? '由合作商选择' : '请选择仓'}</option>
                          {warehouses.filter((w) => l.destination === 'own_warehouse' ? (w.category === 'independent' || w.category === 'store') : w.category === 'partner' && (w.acceptsConsignment ?? true)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                        </select>
                      </td>
                      <td><Button size="sm" variant="ghost" onClick={() => toggleProduct(l.productId)}>删除</Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ fontSize: 'var(--text-sm)', textAlign: 'right', borderTop: '1px solid var(--color-neutral-100)', paddingTop: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              已选 <strong className="mono">{lines.length}</strong> 种 · 合计数量 <strong className="mono" style={{ color: 'var(--color-module-current-base)', fontSize: 'var(--text-md)' }}>{lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)}</strong> 件
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 1 }}><label className="drawer-label">期望到货日</label><input className="filter-input" type="date" style={{ width: '100%' }} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} /></div>
              <div style={{ flex: 2 }}><label className="drawer-label">申请说明</label><input className="filter-input" style={{ width: '100%' }} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="如：安全库存预警 / 季节备货" /></div>
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setCreating(false)}>取消</Button>
              <Button onClick={submitCreate}>提交申请</Button>
            </div>
          </div>
        </div>
      )}

      {/* 生成采购单：基本 / 商品行（含计划分配）/ 底部勾选合计 */}
      {ordering && (
        <div className="category-dialog-overlay" onClick={() => setOrdering(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 1080, maxWidth: '96vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>生成采购单 · {ordering.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
              一个采购申请可向不同品牌商 / 供应商采购：为每个商品行选择供货方（或统一批量设置），系统按供货方拆成多张采购单，各供货方单独设置付款方式。
              {ordering.kind === 'sales'
                ? `每个商品行下设置「去向行」（直发客户 / 入自有仓 / 寄存合作仓），去向数量合计 = 采购数量；计入需求的数量不超过申请数量，多出的是尾货。${ordering.allowDirect === false ? ' 本申请由自营设定「不允许直发」，不能选直发客户。' : ''}`
                : '按采购报价带出采购实价，可手动修改；每个商品行设置去向与收货仓。'}
              只勾选部分商品行时，其余留在申请里，申请变为「部分转单」。
            </div>

            {/* 基本 */}
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
              <div style={{ flex: 2, minWidth: 280 }}>
                <label className="drawer-label">批量设置供货方（可选）</label>
                <select className="filter-select" style={{ width: '100%' }} value={batchSupplier} onChange={(e) => applyBatchSupplier(e.target.value)}>
                  <option value="">请选择品牌商 / 供应商（统一设置全部商品行）</option>
                  {selectableSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>
                  供货方由采购确定（仅品牌商 / 供应商）；可在下方商品行逐行改选不同供货方，保存后按供货方拆成多张采购单。
                </div>
              </div>
              {ordering.expectedDate && (
                <div style={{ width: 170 }}>
                  <label className="drawer-label">需求到货时间</label>
                  <input className="filter-input" readOnly style={{ width: '100%', background: 'var(--color-neutral-50)' }} value={ordering.expectedDate} />
                </div>
              )}
            </div>

            {/* 商品行 + 去向行 */}
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-2)' }}>
              <thead>
                <tr>
                  <th style={{ width: 36 }}>生成</th><th>商品 / 规格（箱规）</th><th style={{ width: 72 }}>需求数量</th><th style={{ width: 190 }}>供货方</th><th style={{ width: 88 }}>整箱采购</th>
                  <th style={{ width: 78 }}>采购数量</th><th style={{ width: 78 }}>尾货数量</th><th style={{ width: 104 }}>采购实价</th><th style={{ width: 96 }}>金额</th>
                </tr>
              </thead>
              <tbody>
                {ordering.items.map((it) => {
                  const p = teaProducts.find((x) => x.id === it.productId);
                  const draft = rowDrafts[it.productId];
                  const quantity = quantityOf(it.productId);
                  const counted = countedOf(it.productId);
                  const price = Number(prices[it.productId] ?? 0) || 0;
                  const sid = rowSupplier[it.productId] ?? '';
                  const rowSup = selectableSuppliers.find((s) => s.id === sid);
                  const consignWhs = sid ? warehouses.filter((w) => w.category === 'partner' && w.supplierId === sid && (w.acceptsConsignment ?? true)) : [];
                  const ownWhs = warehouses.filter((w) => (w.category === 'independent' || w.category === 'store') && w.enabled);
                  return (
                    <Fragment key={it.productId}>
                      <tr>
                        <td><input type="checkbox" checked={!!selected[it.productId]} onChange={(e) => setSelected((m) => ({ ...m, [it.productId]: e.target.checked }))} /></td>
                        <td style={{ fontWeight: 500 }}>
                          {productDisplayName(it.productName, it.productId)}
                          <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                            {specOfProduct(it.productId, it.spec)}{p?.perBoxSpec?.quantity ? ` · 箱规 ${p.perBoxSpec.quantity}` : ' · 无箱规（散买）'}
                          </span>
                        </td>
                        <td className="mono">{it.qty}</td>
                        <td>
                          <select className="filter-select" style={{ width: '100%', minWidth: 0 }} value={sid} onChange={(e) => applySupplierToRow(it, e.target.value)}>
                            <option value="">请选择供货方</option>
                            {selectableSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                          {rowSup && (
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>
                              {rowSup.allowSplit === false ? '不允许拆箱' : '允许拆箱'}
                            </div>
                          )}
                        </td>
                        <td>
                          <button type="button" role="switch" aria-checked={!!draft?.fullCase} title="整箱采购：采购数量按箱规向上取整" onClick={() => toggleFullCase(it, !draft?.fullCase)}
                            style={{ position: 'relative', width: 38, height: 20, borderRadius: 999, border: 'none', cursor: 'pointer', padding: 0, background: draft?.fullCase ? 'var(--color-module-current-base)' : 'var(--color-neutral-300)' }}>
                            <span style={{ position: 'absolute', top: 2, left: draft?.fullCase ? 20 : 2, width: 16, height: 16, borderRadius: '50%', background: '#fff' }} />
                          </button>
                        </td>
                        <td className="mono" style={{ fontWeight: 600 }}>{quantity}</td>
                        <td className="mono" style={{ color: quantity - counted > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>{Math.max(0, quantity - counted)}</td>
                        <td><input className="filter-input mono" style={{ width: 100, minWidth: 0 }} type="number" min={1} value={prices[it.productId] ?? ''} onChange={(e) => setPrices((m) => ({ ...m, [it.productId]: e.target.value }))} /></td>
                        <td className="mono">{money(Math.round(price * quantity))}</td>
                      </tr>
                      <tr>
                        <td colSpan={9} style={{ background: 'var(--color-neutral-25, #FAFAF8)', padding: '6px 12px 10px 44px' }}>
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)', marginBottom: 4 }}>去向行（计划）：合计 = 采购数量；计入需求合计 ≤ 需求数量；未计入需求的是尾货</div>
                          {(draft?.allocations ?? []).map((a) => (
                            <div key={a.key} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4, flexWrap: 'wrap' }}>
                              <select className="filter-select" value={a.destination} onChange={(e) => {
                                const destination = e.target.value as PurchaseShipmentDestination;
                                const wh = destination === 'own_warehouse' ? ownWhs[0] : destination === 'consign' ? consignWhs[0] : undefined;
                                patchAlloc(it.productId, a.key, { destination, warehouseId: wh?.id, consignDropship: false });
                              }}>
                                <option value="own_warehouse">入自有仓</option>
                                <option value="consign">寄存合作仓</option>
                                <option value="customer" disabled={ordering.kind === 'sales' && ordering.allowDirect === false}>直发客户</option>
                              </select>
                              {a.destination !== 'customer' && (
                                <select className="filter-select" style={{ minWidth: 150 }} value={a.warehouseId ?? ''} onChange={(e) => patchAlloc(it.productId, a.key, { warehouseId: e.target.value })}>
                                  <option value="">请选择收货仓</option>
                                  {(a.destination === 'consign' ? consignWhs : ownWhs).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                                </select>
                              )}
                              {a.destination === 'consign' && consignWhs.length === 0 && <span style={{ fontSize: 'var(--text-xs)', color: '#C13A54' }}>供货方名下没有接受寄存的合作仓</span>}
                              <input className="filter-input mono" type="number" min={0} style={{ width: 80 }} value={a.qty} onChange={(e) => patchAlloc(it.productId, a.key, { qty: Number(e.target.value) || 0 })} />
                              <label style={{ fontSize: 'var(--text-xs)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <input type="checkbox" checked={a.counted} onChange={(e) => patchAlloc(it.productId, a.key, { counted: e.target.checked, consignDropship: e.target.checked ? a.consignDropship : false })} /> 计入需求
                              </label>
                              {a.destination === 'consign' && ordering.kind === 'sales' && (
                                <label style={{ fontSize: 'var(--text-xs)', display: 'inline-flex', alignItems: 'center', gap: 4 }} title="寄存入库确认后，自动为履约单预留并生成出库单，供货方在终端填快递发出">
                                  <input type="checkbox" checked={a.consignDropship} disabled={!a.counted} onChange={(e) => patchAlloc(it.productId, a.key, { consignDropship: e.target.checked })} /> 寄存并代发
                                </label>
                              )}
                              <Button size="sm" variant="ghost" disabled={draft?.allocations.length === 1} onClick={() => patchRow(it.productId, (r) => ({ ...r, allocations: r.allocations.filter((x) => x.key !== a.key) }))}>删</Button>
                            </div>
                          ))}
                          <Button size="sm" variant="ghost" onClick={() => {
                            const own = ownWhs[0];
                            patchRow(it.productId, (r) => ({ ...r, allocations: [...r.allocations, newAlloc({ warehouseId: own?.id })] }));
                          }}>+ 添加去向（如尾货）</Button>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {/* 按供货方拆单：每个供货方一张采购单，各自设置付款方式 */}
            {supplierGroups.length > 0 && (
              <div style={{ border: '1px solid var(--color-neutral-150)', borderRadius: 'var(--radius-md)', padding: 'var(--space-2) var(--space-3)', marginBottom: 'var(--space-2)' }}>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)', marginBottom: 4 }}>
                  按供货方生成采购单（共 {supplierGroups.length} 张）：每个供货方单独设置付款方式，默认取合作商档案结算方式，可在此修改
                </div>
                {supplierGroups.map((g, gi) => {
                  const t = supplierTerms[g.id] ?? defaultPaymentTermsOf(g.id);
                  const setT = (patch: Partial<PurchasePaymentTerms>) => setSupplierTerms((m) => ({ ...m, [g.id]: { ...t, ...patch } }));
                  const prepayAmt = Math.round(g.amount * (t.prepaidRatio ?? 100) / 100);
                  return (
                    <div key={g.id} style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap', padding: '6px 0', borderTop: gi > 0 ? '1px dashed var(--color-neutral-100)' : undefined }}>
                      <span style={{ minWidth: 190, fontSize: 'var(--text-sm)', fontWeight: 500 }}>{g.name}</span>
                      <span className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{g.items.length} 行 · {g.qty} 件 · {money(g.amount)}</span>
                      <select className="filter-select" value={t.method} onChange={(e) => {
                        const method = e.target.value as PurchasePaymentTerms['method'];
                        setT(method === 'prepay' ? { method, prepaidRatio: t.prepaidRatio ?? 30 }
                          : method === 'on_delivery' ? { method, creditDays: t.creditDays ?? 15 }
                            : { method, creditDays: t.creditDays ?? 30 });
                      }}>
                        <option value="prepay">先款后货</option>
                        <option value="on_delivery">货到付款</option>
                        <option value="credit">账期结算</option>
                      </select>
                      {t.method === 'prepay' ? (
                        <label style={{ fontSize: 'var(--text-xs)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          预付
                          <input className="filter-input mono" type="number" min={1} max={100} style={{ width: 72, minWidth: 0 }} value={t.prepaidRatio ?? 30}
                            onChange={(e) => setT({ prepaidRatio: Math.min(100, Math.max(1, Number(e.target.value) || 1)) })} />%
                        </label>
                      ) : (
                        <label style={{ fontSize: 'var(--text-xs)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          账期
                          <input className="filter-input mono" type="number" min={0} style={{ width: 72, minWidth: 0 }} value={t.creditDays ?? ''}
                            onChange={(e) => setT({ creditDays: Number(e.target.value) || 0 })} />天
                        </label>
                      )}
                      {t.method === 'prepay' && (
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>发货前应付 <strong className="mono">{money(prepayAmt)}</strong></span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <div style={{ fontSize: 'var(--text-sm)', textAlign: 'right', borderTop: '1px solid var(--color-neutral-100)', paddingTop: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              已勾选 <strong className="mono">{ordering.items.filter((it) => selected[it.productId]).length}</strong> 行 · 合计数量 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>
                {ordering.items.filter((it) => selected[it.productId]).reduce((s, it) => s + quantityOf(it.productId), 0)}
              </strong> 件 · 合计金额 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>
                {money(ordering.items.filter((it) => selected[it.productId]).reduce((s, it) => s + quantityOf(it.productId) * (Number(prices[it.productId] ?? 0) || 0), 0))}
              </strong>
              {supplierGroups.length > 0 && <> · 将生成 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>{supplierGroups.length}</strong> 张采购单</>}
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setOrdering(null)}>关闭</Button>
              <Button onClick={submitOrder}>生成采购单{supplierGroups.length > 1 ? `（${supplierGroups.length} 张）` : ''}</Button>
            </div>
          </div>
        </div>
      )}
      {/* 查看 */}
      {detail && (
        <div className="category-dialog-overlay" onClick={() => setDetail(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 600 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>采购申请 · {detail.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              {detail.kind === 'sales' ? '以销定采' : '备货采购'} · 来源 {SOURCE_LABELS[detail.source]} · 申请人 {detail.applicant} · {detail.createTime}{detail.docCode ? ` · 已转 ${detail.docCode}` : ''}
              {detail.orderCode ? ` · 关联履约单 ${detail.orderCode}` : ''}
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>申请数量</th><th>去向</th><th>收货仓</th></tr></thead>
              <tbody>
                {detail.items.map((it) => (
                  <tr key={it.productId}>
                    <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}</td>
                    <td className="mono">{it.qty}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{detail.kind === 'sales'
                      ? '生成采购单时确定'
                      : it.destination === 'customer' ? '直发客户' : it.destination === 'consign' ? '寄存合作仓' : '入自有仓'}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{detail.kind === 'sales' ? '—' : it.warehouseName ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>说明：{detail.remark ?? '—'} · 期望到货 {detail.expectedDate ?? '—'}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Button variant="ghost" onClick={() => setDetail(null)}>关闭</Button></div>
          </div>
        </div>
      )}
    </>
  );
}

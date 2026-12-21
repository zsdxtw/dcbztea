/**
 * 采购 · 采购管理 · 采购申请（设计文档 7.1 / 8.1）
 * 需求池改为申请单（暂不审批）：待下单 → 生成采购单 / 取消。
 * 参考区：「待处理缺口」列出仍有缺口但未发起以销定采的自营订单（缺口统一在自营订单发起）。
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { usePurchaseStore, buildSupplyPlan } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';
import { productCategoryLabels } from '../../data/productCategories';
import { productDisplayName, specOfProduct, specWithBox } from '../../utils/productSpec';
import { resolveSupplierQuote } from '../../utils/purchasePricing';
import type { PurchaseApplication, PurchaseShipmentDestination } from '../../types';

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

export default function PurchaseDemand() {
  const navigate = useNavigate();
  const applications = usePurchaseStore((s) => s.applications);
  const suppliers = useSupplierStore((s) => s.suppliers);
  const orders = useOrderFlowStore((s) => s.orders);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [tab, setTab] = useState<'pending' | 'ordered' | 'cancelled' | 'all'>('pending');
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

  /* 生成采购单 */
  const [supplierId, setSupplierId] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [paymentStage, setPaymentStage] = useState<'prepay' | 'after_receipt'>('after_receipt');
  /* 以销定采：按商品拆分直发 / 入库数量、多余数量去向 */
  const [directQty, setDirectQty] = useState<Record<string, string>>({});
  const [warehouseQty, setWarehouseQty] = useState<Record<string, string>>({});
  const [deliveryWarehouseId, setDeliveryWarehouseId] = useState('');
  const [surplusDestination, setSurplusDestination] = useState<'own_warehouse' | 'consign'>('own_warehouse');
  const [surplusWarehouseId, setSurplusWarehouseId] = useState('');

  const shown = applications.filter((a) => (tab === 'all' ? true : a.status === tab));
  const pagedShown = useMemo(
    () => shown.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [shown, currentPage, pageSize],
  );
  const supplier = suppliers.find((s) => s.id === supplierId);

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
      ? warehouses.find((w) => w.category !== 'partner' && w.enabled) ?? warehouses.find((w) => w.category !== 'partner')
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
    setSupplierId(presetSupplier); setPaymentStage('after_receipt');
    setPrices(Object.fromEntries(a.items.map((it) => [it.productId, String(presetSupplier ? resolveSupplierQuote(presetSupplier, it.productId, it.productName).price : (teaProducts.find((p) => p.id === it.productId)?.marketPrice ?? ''))])));
    /* 默认全部入库采购；允许直发时由采购按商品改填直发数量 */
    setDirectQty(Object.fromEntries(a.items.map((it) => [it.productId, '0'])));
    setWarehouseQty(Object.fromEntries(a.items.map((it) => [it.productId, String(it.qty)])));
    const own = warehouses.find((w) => w.category !== 'partner' && w.enabled) ?? warehouses.find((w) => w.category !== 'partner');
    setDeliveryWarehouseId(own?.id ?? '');
    setSurplusDestination('own_warehouse');
    setSurplusWarehouseId(own?.id ?? '');
    setNotice('');
  };
  /** 以销定采每行：直发 + 入库 = 实际采购数量，多余 = 实际 − 申请 */
  const rowTotalOf = (productId: string, applied: number) =>
    (Number(directQty[productId] ?? 0) || 0) + (Number(warehouseQty[productId] ?? 0) || 0) || applied;
  const submitOrder = () => {
    if (!ordering || !supplier) { setNotice('请选择供货方（仅品牌商 / 供应商）'); return; }
    const isSales = ordering.kind === 'sales';
    const allowDirect = ordering.allowDirect ?? true;
    if (isSales && !allowDirect && ordering.items.some((it) => (Number(directQty[it.productId] ?? 0) || 0) > 0)) {
      setNotice('该申请由自营设定「不允许直发」，直发数量必须为 0'); return;
    }
    if (isSales && ordering.items.some((it) => rowTotalOf(it.productId, it.qty) < it.qty)) {
      setNotice('每个商品的实际采购数量（直发 + 入库）不能小于申请数量'); return;
    }
    const hasSurplus = isSales && ordering.items.some((it) => rowTotalOf(it.productId, it.qty) > it.qty);
    const needWarehouse = isSales && ordering.items.some((it) => (Number(warehouseQty[it.productId] ?? 0) || 0) > 0);
    if (isSales && needWarehouse && !deliveryWarehouseId) { setNotice('请选择入库采购的入仓仓'); return; }
    const r = usePurchaseStore.getState().createDocFromApplication(ordering.id, {
      supplierId: supplier.id, supplierName: supplier.name, paymentStage,
      items: ordering.items.map((it) => ({
        productId: it.productId,
        price: Number(prices[it.productId] ?? 0),
        ...(isSales
          ? {
            directQty: Number(directQty[it.productId] ?? 0) || 0,
            warehouseQty: Number(warehouseQty[it.productId] ?? 0) || 0,
          }
          : { quantity: it.qty }),
      })),
      deliveryMode: undefined,
      warehouseId: isSales && needWarehouse ? deliveryWarehouseId : undefined,
      warehouseDestination: isSales && needWarehouse
        ? (warehouses.find((w) => w.id === deliveryWarehouseId)?.category === 'partner' ? 'consign' : 'own_warehouse')
        : undefined,
      surplusDestination: isSales ? surplusDestination : undefined,
      surplusWarehouseId: isSales && hasSurplus ? surplusWarehouseId : undefined,
    });
    if (!r.ok) { setNotice(r.msg); return; }
    setOrdering(null);
  };

  return (
    <>
      <ContentHeader title="采购申请" breadcrumbs={['采购', '采购管理', '采购申请']} actions={<Button onClick={openCreate}>新建备货采购申请</Button>} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          采购申请是<strong>自营订单与采购之间的交接单据</strong>：采购场景分<strong>以销定采</strong>（自营订单发起，含商品与数量、是否允许直发）与<strong>采购备货</strong>（管理后台 / 库存预警发起）。
          待下单 →「生成采购单」时由采购确定<strong>供货方、采购价、实际采购数量</strong>，并按商品分配<strong>直发客户 / 入库采购</strong>数量；两种类型自动拆成两张采购单。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待下单'], ['ordered', '已转采购单'], ['cancelled', '已取消'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => { setTab(k); setCurrentPage(1); }}>
              {label}<span className="tab-card-simple-count">{k === 'all' ? applications.length : applications.filter((a) => a.status === k).length}</span>
            </button>
          ))}
        </div>
        <Card style={{ padding: 0, marginBottom: 'var(--space-4)' }}>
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
              <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: a.status === 'pending' ? '#FBF3E2' : a.status === 'ordered' ? '#E8F5E9' : '#F5F5F5', color: a.status === 'pending' ? '#9A7A1C' : a.status === 'ordered' ? '#01795D' : '#9E9E9E' }}>
                {a.status === 'pending' ? '待下单' : a.status === 'ordered' ? '已转采购单' : '已取消'}
              </span>,
              <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                {a.status === 'pending' && <Button size="sm" onClick={() => openOrder(a)}>生成采购单</Button>}
                {a.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => usePurchaseStore.getState().cancelApplication(a.id)}>取消</Button>}
                <Button size="sm" variant="ghost" onClick={() => setDetail(a)}>查看</Button>
              </div>,
            ])}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无采购申请</div>}
          <Pagination total={shown.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="条申请" />
        </Card>

        <Card title={`参考区 · 待处理缺口（${selfGaps.length}）`}>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-2)' }}>
            以下自营订单仍有待安排数量、但还没发起以销定采；缺口统一在「销售 → 自营履约 → 自营订单」发起，采购菜单不直接下单。
          </div>
          <Table
            headers={['履约单', '客户', '缺口商品', '操作']}
            rows={selfGaps.map((g) => [
              <span key="c" className="mono">{g.code}</span>,
              <span key="cu" style={{ fontSize: 'var(--text-sm)' }}>{g.customer}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{g.items.map((x) => `${productDisplayName(x.productName)}×${x.netQty}`).join('、')}</span>,
              <Button key="act" size="sm" variant="ghost" onClick={() => navigate('/sales/order-distribute')}>去履约单 →</Button>,
            ])}
          />
          {selfGaps.length === 0 && <div style={{ padding: 'var(--space-4)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无待处理缺口</div>}
        </Card>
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
                          {warehouses.filter((w) => l.destination === 'own_warehouse' ? w.category !== 'partner' : w.category === 'partner' && (w.acceptsConsignment ?? true)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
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

      {/* 生成采购单 */}
      {ordering && (
        <div className="category-dialog-overlay" onClick={() => setOrdering(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: ordering.kind === 'sales' ? 900 : 760, maxWidth: '96vw', height: '80vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>生成采购单 · {ordering.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              {ordering.kind === 'sales'
                ? `以销定采：确定供货方后，按商品分别填写「直发客户 / 入库采购」数量（合计可大于申请数量，如整箱进货），两种类型自动拆成两张采购单。${ordering.allowDirect === false ? ' 本申请由自营设定「不允许直发」，只能入库采购。' : ''}`
                : '选供货方（品牌商 / 供应商），按采购报价带出，可改成采购实价。'}
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 2 }}>
                <label className="drawer-label">供货方 *</label>
                <select className="filter-select" style={{ width: '100%' }} value={supplierId} onChange={(e) => {
                  const id = e.target.value; setSupplierId(id);
                  setPrices(Object.fromEntries(ordering.items.map((it) => [it.productId, String(resolveSupplierQuote(id, it.productId, it.productName).price)])));
                }}>
                  <option value="">请选择品牌商 / 供应商</option>
                  {suppliers.filter((s) => s.status === 'active' && (s.types.includes('brand') || s.types.includes('supplier'))).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>供货方由采购确定（仅品牌商 / 供应商）；自营以销定采只提供商品与数量</div>
              </div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">付款节点</label>
                <select className="filter-select" style={{ width: '100%' }} value={paymentStage} onChange={(e) => setPaymentStage(e.target.value as typeof paymentStage)}>
                  <option value="after_receipt">入库或签收后付款</option>
                  <option value="prepay">先款后货</option>
                </select>
              </div>
            </div>
            {ordering.kind === 'sales' && (
              <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
                <div>
                  <label className="drawer-label">入库采购入仓仓 *</label>
                  <select className="filter-select" value={deliveryWarehouseId} onChange={(e) => setDeliveryWarehouseId(e.target.value)}>
                    <option value="">请选择入仓仓</option>
                    {warehouses.filter((w) => w.category !== 'partner' || (w.acceptsConsignment ?? true)).map((w) => (
                      <option key={w.id} value={w.id}>{w.name}{w.category === 'partner' ? '（合作仓寄存）' : ''}</option>
                    ))}
                  </select>
                </div>
                {ordering.items.some((it) => rowTotalOf(it.productId, it.qty) > it.qty) && (
                  <>
                    <div>
                      <label className="drawer-label">多余数量去向 *</label>
                      <select className="filter-select" value={surplusDestination} onChange={(e) => {
                        const v = e.target.value as typeof surplusDestination;
                        setSurplusDestination(v);
                        const wh = warehouses.find((w) => v === 'consign' ? w.category === 'partner' && (w.acceptsConsignment ?? true) : w.category !== 'partner');
                        setSurplusWarehouseId(wh?.id ?? '');
                      }}>
                        <option value="own_warehouse">入自有仓</option>
                        <option value="consign">寄存合作仓</option>
                      </select>
                    </div>
                    <div>
                      <label className="drawer-label">多余数量收货仓 *</label>
                      <select className="filter-select" value={surplusWarehouseId} onChange={(e) => setSurplusWarehouseId(e.target.value)}>
                        <option value="">请选择</option>
                        {warehouses.filter((w) => surplusDestination === 'consign' ? w.category === 'partner' && (w.acceptsConsignment ?? true) : w.category !== 'partner').map((w) => (
                          <option key={w.id} value={w.id}>{w.name}</option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>
            )}
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead>
                <tr>
                  <th>商品</th><th>申请数量</th>
                  {ordering.kind === 'sales' && <th style={{ width: 110 }}>直发客户</th>}
                  {ordering.kind === 'sales' && <th style={{ width: 110 }}>入库采购</th>}
                  {ordering.kind === 'sales' && <th>合计</th>}
                  {ordering.kind === 'sales' && <th>多余数量</th>}
                  <th style={{ width: 120 }}>采购实价</th>
                </tr>
              </thead>
              <tbody>
                {ordering.items.map((it) => {
                  const direct = Number(directQty[it.productId] ?? 0) || 0;
                  const warehouseUse = Number(warehouseQty[it.productId] ?? 0) || 0;
                  const total = ordering.kind === 'sales' ? (direct + warehouseUse || it.qty) : it.qty;
                  const allowDirect = ordering.allowDirect ?? true;
                  return (
                    <tr key={it.productId}>
                      <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}<span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{specOfProduct(it.productId, it.spec)}</span></td>
                      <td className="mono">{it.qty}</td>
                      {ordering.kind === 'sales' && (
                        <td>
                          <input
                            className="filter-input mono" type="number" min={0}
                            disabled={!allowDirect}
                            placeholder={allowDirect ? '0' : '不允许'}
                            value={directQty[it.productId] ?? '0'}
                            onChange={(e) => setDirectQty((m) => ({ ...m, [it.productId]: e.target.value }))}
                            style={{ width: 90, minWidth: 0 }}
                          />
                        </td>
                      )}
                      {ordering.kind === 'sales' && (
                        <td>
                          <input
                            className="filter-input mono" type="number" min={0}
                            value={warehouseQty[it.productId] ?? '0'}
                            onChange={(e) => setWarehouseQty((m) => ({ ...m, [it.productId]: e.target.value }))}
                            style={{ width: 90, minWidth: 0 }}
                          />
                        </td>
                      )}
                      {ordering.kind === 'sales' && (
                        <td className="mono" style={{ fontWeight: 500, color: total < it.qty ? '#C13A54' : undefined }}>{total}</td>
                      )}
                      {ordering.kind === 'sales' && (
                        <td className="mono" style={{ color: total > it.qty ? '#B26A00' : 'var(--color-neutral-400)' }}>{Math.max(0, total - it.qty)}</td>
                      )}
                      <td><input className="filter-input mono" style={{ width: 100, minWidth: 0 }} type="number" min={1} value={prices[it.productId] ?? ''} onChange={(e) => setPrices((m) => ({ ...m, [it.productId]: e.target.value }))} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setOrdering(null)}>取消</Button>
              <Button onClick={submitOrder}>生成采购单</Button>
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

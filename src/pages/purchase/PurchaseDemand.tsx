/**
 * 采购 · 采购管理 · 采购申请（设计文档 7.1 / 8.1）
 * 需求池改为申请单（暂不审批）：待下单 → 生成采购单 / 取消。
 * 参考区：「待处理缺口」列出已接单但未提交供应方案的自营订单缺口。
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { usePurchaseStore, buildSupplyPlan } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';
import { resolveSupplierQuote } from '../../utils/purchasePricing';
import type { PurchaseApplication, PurchaseShipmentDestination } from '../../types';

const SOURCE_LABELS: Record<string, string> = { manual: '手工', warning: '库存预警', shortage: '销售缺口', selfop: '自营补货' };

export default function PurchaseDemand() {
  const navigate = useNavigate();
  const applications = usePurchaseStore((s) => s.applications);
  const suppliers = useSupplierStore((s) => s.suppliers);
  const orders = useOrderFlowStore((s) => s.orders);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [tab, setTab] = useState<'pending' | 'ordered' | 'cancelled' | 'all'>('pending');
  const [creating, setCreating] = useState(false);
  const [ordering, setOrdering] = useState<PurchaseApplication | null>(null);
  const [detail, setDetail] = useState<PurchaseApplication | null>(null);
  const [notice, setNotice] = useState('');

  /* 新建申请 */
  const [lines, setLines] = useState<{ productId: string; qty: string; destination: PurchaseShipmentDestination; warehouseId: string }[]>([]);
  const [expectedDate, setExpectedDate] = useState('');
  const [remark, setRemark] = useState('');

  /* 生成采购单 */
  const [supplierId, setSupplierId] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [paymentStage, setPaymentStage] = useState<'prepay' | 'after_receipt'>('after_receipt');

  const shown = applications.filter((a) => (tab === 'all' ? true : a.status === tab));
  const supplier = suppliers.find((s) => s.id === supplierId);

  /** 参考区：自营已接单未提交供应方案的缺口 */
  const selfGaps = useMemo(() => {
    const rows: { code: string; customer: string; items: { productName: string; netQty: number }[] }[] = [];
    for (const o of orders.filter((x) => x.path === 'self' && ['self_pending', 'self_accepted'].includes(x.processStatus) && !x.selfPo)) {
      const gap = buildSupplyPlan(o).filter((l) => l.netQty > 0);
      if (gap.length > 0) rows.push({ code: o.code, customer: o.customerName, items: gap.map((g) => ({ productName: g.productName, netQty: g.netQty })) });
    }
    return rows;
  }, [orders]);

  const openCreate = () => {
    const own = warehouses.find((w) => w.category !== 'partner' && w.defaultInbound) ?? warehouses.find((w) => w.category !== 'partner');
    setLines([{ productId: teaProducts[0].id, qty: '1', destination: 'own_warehouse', warehouseId: own?.id ?? '' }]);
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
    setSupplierId(''); setPaymentStage('after_receipt');
    setPrices(Object.fromEntries(a.items.map((it) => [it.productId, String(teaProducts.find((p) => p.id === it.productId)?.marketPrice ?? '')])));
    setNotice('');
  };
  const submitOrder = () => {
    if (!ordering || !supplier) { setNotice('请选择供货方'); return; }
    const r = usePurchaseStore.getState().createDocFromApplication(ordering.id, {
      supplierId: supplier.id, supplierName: supplier.name, paymentStage,
      items: ordering.items.map((it) => ({ productId: it.productId, price: Number(prices[it.productId] ?? 0) })),
    });
    if (!r.ok) { setNotice(r.msg); return; }
    setOrdering(null);
  };

  return (
    <>
      <ContentHeader title="采购申请" breadcrumbs={['采购', '采购管理', '采购申请']} actions={<Button onClick={openCreate}>新建采购申请</Button>} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          采购申请是<strong>需求来源</strong>，暂不审批：待下单 → 生成采购单（选供货方、带出采购报价、可改采购实价）。
          直接新建采购单时系统会自动补一条已转采购单的申请，保证每张采购单都能查到需求来源。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待下单'], ['ordered', '已转采购单'], ['cancelled', '已取消'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {label}<span className="tab-card-simple-count">{k === 'all' ? applications.length : applications.filter((a) => a.status === k).length}</span>
            </button>
          ))}
        </div>
        <Card style={{ padding: 0, marginBottom: 'var(--space-4)' }}>
          <Table
            headers={['申请单号', '来源', '申请商品', '数量合计', '去向', '期望到货日', '申请人', '申请时间', '状态', '操作']}
            rows={shown.map((a) => [
              <span key="c" className="cell-mono-emph">{a.code}</span>,
              <span key="s" style={{ fontSize: 'var(--text-sm)' }}>{SOURCE_LABELS[a.source]}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{a.items.map((it) => `${it.productName}×${it.qty}`).join('、')}</span>,
              <span key="q" className="mono">{a.items.reduce((s, it) => s + it.qty, 0)}</span>,
              <span key="d" style={{ fontSize: 'var(--text-sm)' }}>{[...new Set(a.items.map((it) => it.destination === 'customer' ? '直发客户' : it.destination === 'consign' ? '寄存合作仓' : '入自有仓'))].join(' / ')}</span>,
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
        </Card>

        <Card title={`合并采购建议（按商品）`} style={{ marginBottom: 'var(--space-4)' }}>
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            {[...applications.filter((a) => a.status === 'pending').flatMap((a) => a.items).reduce((m, it) => {
              m.set(it.productId, { name: it.productName, qty: (m.get(it.productId)?.qty ?? 0) + it.qty });
              return m;
            }, new Map<string, { name: string; qty: number }>()).values()].map((x) => (
              <span key={x.name} style={{ padding: '4px 12px', borderRadius: 'var(--radius-full)', border: '1px solid var(--color-neutral-200)', fontSize: 'var(--text-sm)', background: 'var(--color-neutral-50)' }}>
                {x.name} · <strong className="mono" style={{ color: '#B26A00' }}>{x.qty}</strong> 件
              </span>
            ))}
            {applications.filter((a) => a.status === 'pending').length === 0 && <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无待下单申请，无需合并</span>}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 8 }}>同一商品的待下单申请可合并成一张采购单，减少单据和运费；建议同一供货方、同一去向合并。</div>
        </Card>

        <Card title={`参考区 · 待处理缺口（${selfGaps.length}）`}>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-2)' }}>
            以下自营订单已接单但还没提交供应方案，缺口在自营订单详情里处理，采购菜单不直接下单。
          </div>
          <Table
            headers={['履约单', '客户', '缺口商品', '操作']}
            rows={selfGaps.map((g) => [
              <span key="c" className="mono">{g.code}</span>,
              <span key="cu" style={{ fontSize: 'var(--text-sm)' }}>{g.customer}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{g.items.map((x) => `${x.productName}×${x.netQty}`).join('、')}</span>,
              <Button key="act" size="sm" variant="ghost" onClick={() => navigate('/sales/order-distribute')}>去履约单 →</Button>,
            ])}
          />
          {selfGaps.length === 0 && <div style={{ padding: 'var(--space-4)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无待处理缺口</div>}
        </Card>
      </div>

      {/* 新建申请 */}
      {creating && (
        <div className="category-dialog-overlay" onClick={() => setCreating(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 820, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>新建采购申请</div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
              {lines.map((l, i) => (
                <div key={i} style={{ flex: 1, border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-md)', padding: 'var(--space-2)' }}>
                  <select className="filter-select" style={{ width: '100%', marginBottom: 6 }} value={l.productId} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, productId: e.target.value } : x)))}>
                    {teaProducts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 6 }}>
                    <input className="filter-input mono" style={{ width: 80 }} type="number" min={1} value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                    <select className="filter-select" style={{ flex: 1 }} value={l.destination} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, destination: e.target.value as PurchaseShipmentDestination } : x)))}>
                      <option value="own_warehouse">入自有仓</option>
                      <option value="consign">寄存合作仓</option>
                    </select>
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                    <select className="filter-select" style={{ flex: 1 }} value={l.warehouseId} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, warehouseId: e.target.value } : x)))}>
                      <option value="">请选择仓</option>
                      {warehouses.filter((w) => l.destination === 'own_warehouse' ? w.category !== 'partner' : w.category === 'partner' && (w.acceptsConsignment ?? true)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                    <Button size="sm" variant="ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>移除</Button>
                  </div>
                </div>
              ))}
              <Button variant="ghost" onClick={() => setLines((ls) => [...ls, { productId: teaProducts[0].id, qty: '1', destination: 'own_warehouse', warehouseId: '' }])}>+ 加一行</Button>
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
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 760 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>生成采购单 · {ordering.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>选供货方（品牌商 / 供应商），按采购报价带出，可改成采购实价。</div>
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
              </div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">付款节点</label>
                <select className="filter-select" style={{ width: '100%' }} value={paymentStage} onChange={(e) => setPaymentStage(e.target.value as typeof paymentStage)}>
                  <option value="after_receipt">入库或签收后付款</option>
                  <option value="prepay">先款后货</option>
                </select>
              </div>
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>数量</th><th>采购实价</th></tr></thead>
              <tbody>
                {ordering.items.map((it) => (
                  <tr key={it.productId}>
                    <td style={{ fontWeight: 500 }}>{it.productName}<span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{it.spec}</span></td>
                    <td className="mono">{it.qty}</td>
                    <td><input className="filter-input mono" style={{ width: 110 }} type="number" min={1} value={prices[it.productId] ?? ''} onChange={(e) => setPrices((m) => ({ ...m, [it.productId]: e.target.value }))} /></td>
                  </tr>
                ))}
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
              来源 {SOURCE_LABELS[detail.source]} · 申请人 {detail.applicant} · {detail.createTime}{detail.docCode ? ` · 已转 ${detail.docCode}` : ''}
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>数量</th><th>去向</th><th>收货仓</th></tr></thead>
              <tbody>
                {detail.items.map((it) => (
                  <tr key={it.productId}>
                    <td style={{ fontWeight: 500 }}>{it.productName}</td>
                    <td className="mono">{it.qty}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{it.destination === 'customer' ? '直发客户' : it.destination === 'consign' ? '寄存合作仓' : '入自有仓'}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{it.warehouseName ?? '—'}</td>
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

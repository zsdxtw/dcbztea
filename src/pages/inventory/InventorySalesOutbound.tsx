/**
 * 仓储 · 出入库作业 · 销售出库（设计文档 7.2 / 8.6）
 * 自有仓：待出库 → 拣货 → 复核 → 出库登记；合作仓寄存：合作商发货或后台代登记。
 * 系统按先进先出给出批次建议，成本跟实际出库批次走。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { useInventoryStore, productNameOf } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { productDisplayName } from '../../utils/productSpec';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import type { OutboundDoc } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

export default function InventorySalesOutbound() {
  const outbounds = useInventoryStore((s) => s.outbounds);
  const batches = useInventoryStore((s) => s.batches);
  const orders = useOrderFlowStore((s) => s.orders);
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [picking, setPicking] = useState<OutboundDoc | null>(null);
  const [company, setCompany] = useState('顺丰速运');
  const [tracking, setTracking] = useState('');
  const [notice, setNotice] = useState('');

  const shown = useMemo(
    () => outbounds.filter((o) => (tab === 'pending' ? o.status === 'pending' : tab === 'done' ? o.status === 'done' : true)),
    [outbounds, tab],
  );
  const paged = useMemo(
    () => shown.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [shown, currentPage, pageSize],
  );
  const orderOf = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const plan = useMemo(() => {
    if (!picking) return [];
    const inv = useInventoryStore.getState();
    return picking.items.map((it) => ({
      ...it,
      allocations: inv.fifoPlan(it.productId, picking.warehouseId, it.qty),
      available: inv.availableOf(it.productId, picking.warehouseId),
    }));
  }, [picking, batches]);

  const submit = () => {
    if (!picking) return;
    if (!company.trim() || !tracking.trim()) { setNotice('请填写快递公司和单号'); return; }
    const r = useInventoryStore.getState().pickOutbound(picking.id, { logisticsCompany: company, trackingNo: tracking, operator: '仓管' });
    if (!r.ok) { setNotice(r.msg); return; }
    // 联动履约单：自营订单回写包裹与已发货数量；转派订单推进运输中
    const order = picking.orderId ? orders.find((o) => o.id === picking.orderId) : undefined;
    if (order) {
      if (order.path === 'self') {
        /* 复用仓储刚生成的内部包裹标识，避免同一履约单二次生成包裹 */
        const salesNo = useInventoryStore.getState().salesShipments.find((x) => x.outboundCode === picking.code)?.code;
        useOrderFlowStore.getState().selfOutboundCompleted(order.id, {
          code: picking.code,
          warehouseId: picking.warehouseId,
          warehouseName: picking.warehouseName,
          logisticsCompany: company.trim(),
          trackingNo: tracking.trim(),
          items: picking.items.map((it) => ({ productId: it.productId, productName: it.productName, qty: it.qty })),
          packageNo: salesNo,
        });
      } else {
        useOrderFlowStore.getState().advancePartner(order.id, 'shipping');
      }
    }
    setPicking(null); setNotice('');
  };

  return (
    <>
      <ContentHeader title="销售出库" breadcrumbs={['仓储', '出入库作业', '销售出库']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          出库是一个<strong>共用作业</strong>：自营运营在「销售 → 自营履约 → 自营订单 → 出库发货」选仓选商品提交，出库单进入本页由仓管执行。
          自有仓按<strong>先进先出</strong>给批次建议；合作仓的寄存库存由合作商发货，或在这里代登记。确认出库同时生成内部<strong>包裹标识</strong>（<span className="mono">PKG-…</span>，不生成对外发货单号），并回写自营订单的<strong>已发货数量</strong>。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待出库'], ['done', '已出库'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => { setTab(k); setCurrentPage(1); }}>
              {label}<span className="tab-card-simple-count">{k === 'pending' ? outbounds.filter((o) => o.status === 'pending').length : k === 'done' ? outbounds.filter((o) => o.status === 'done').length : outbounds.length}</span>
            </button>
          ))}
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', alignSelf: 'center' }}>共 {shown.length} 张出库单</span>
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            headers={['出库单号', '履约单', '客户', '发货仓', '商品 / 数量', '快递 / 单号', '状态', '操作']}
            rows={paged.map((o) => {
              const order = o.orderId ? orderOf.get(o.orderId) : undefined;
              return [
                <span key="c" className="cell-mono-emph">{o.code}</span>,
                <span key="o" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{order ? fulfillmentNoOf(order.code, order.parentCode) : (o.orderCode ?? '—')}</span>,
                <span key="cu" style={{ fontSize: 'var(--text-sm)' }}>{order?.customerName ?? o.customerName ?? '—'}</span>,
                <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{o.warehouseName}{o.consign ? <span style={{ color: '#0DAFC6' }}> · 寄存</span> : null}</span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{o.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
                <span key="l" style={{ fontSize: 'var(--text-sm)' }}>{o.logisticsCompany ?? '—'}<span className="mono" style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{o.trackingNo ?? '—'}</span></span>,
                <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: o.status === 'done' ? '#E8F5E9' : o.status === 'void' ? '#F5F5F5' : '#E1F5FE', color: o.status === 'done' ? '#01795D' : o.status === 'void' ? '#9E9E9E' : '#0277BD' }}>
                  {o.status === 'done' ? '已出库' : o.status === 'void' ? '已作废' : '待出库'}
                </span>,
                <div key="act" className="row-actions">
                  {o.status === 'pending' && <Button size="sm" onClick={() => { setPicking(o); setCompany('顺丰速运'); setTracking(''); setNotice(''); }}>{o.consign ? '登记发货' : '拣货出库'}</Button>}
                  {o.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => useInventoryStore.getState().voidOutbound(o.id)}>作废</Button>}
                </div>,
              ];
            })}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无销售出库单。自营订单「出库发货」提交后自动生成待出库单。</div>}
          <Pagination total={shown.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="张出库单" />
        </Card>
      </div>

      {picking && (
        <div className="category-dialog-overlay" onClick={() => setPicking(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 900, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>{picking.consign ? '寄存发货登记' : '拣货出库'} · {picking.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              发货仓：<strong>{picking.warehouseName}</strong>{picking.consign ? '（合作仓 · 寄存库存）' : ''} · 履约单 {picking.orderCode ?? '—'}
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>出库数量</th><th>可用</th><th>先进先出批次建议</th></tr></thead>
              <tbody>
                {plan.map((p) => (
                  <tr key={p.productId}>
                    <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(p.productName, p.productId)}</td>
                    <td className="mono">{p.qty}</td>
                    <td className="mono" style={{ color: p.available < p.qty ? '#C13A54' : '#01795D' }}>{p.available}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>
                      {p.allocations.length === 0 ? <span style={{ color: '#C13A54' }}>库存不足</span> : p.allocations.map((a) => (
                        <span key={a.batchNo} style={{ display: 'inline-block', marginRight: 10 }}>
                          <span className="mono">{a.batchNo}</span> · {a.qty} 件 · 成本 {money(a.cost)}{a.location ? ` · 库位 ${a.location}` : ''}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">快递公司 *</label>
                <input className="filter-input" style={{ width: '100%' }} value={company} onChange={(e) => setCompany(e.target.value)} />
              </div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">快递单号 *</label>
                <input className="filter-input mono" style={{ width: '100%' }} value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="请输入物流单号" />
              </div>
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-3)' }}>
              确认出库后：实物与预留一起减少，写库存流水，生成销售发货单；合作仓寄存库存同步减少。
              <span style={{ marginLeft: 6 }}>出库商品：{picking.items.map((i) => productDisplayName(productNameOf(i.productId), i.productId)).join('、')}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setPicking(null)}>取消</Button>
              <Button onClick={submit}>确认出库</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

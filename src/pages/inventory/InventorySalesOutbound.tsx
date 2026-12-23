/**
 * 仓储 · 出入库作业 · 销售出库（设计文档 7.2 / 8.6）
 * 待出库 → 拣货（批次可改、可打印拣货单）→ 实拣（短拣填原因）→ 物流（可合并包裹）→ 出库完成。
 * 系统按先进先出锁定批次并给出拣货建议；成本跟实际出库批次走。仓管可按「我的仓库」只看自己仓的单。
 * 也可作为「出库作业」嵌入自营工作台（embedded + selfOnly）：只看自营履约单的出库单，操作相同。
 */
import { useEffect, useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { isSelfOrder } from '../selfop/selfopShared';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { shipOutbound } from '../../utils/outboundFlow';
import { productDisplayName } from '../../utils/productSpec';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import type { OutboundDoc } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;
type PickRow = { productId: string; batchNo: string; qty: number };

/** 打印拣货单 */
function printPickList(doc: OutboundDoc, rows: PickRow[]) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  const lines = rows.map((r) => `<tr><td>${r.batchNo}</td><td>${r.qty}</td></tr>`).join('');
  const items = doc.items.map((it) => `<tr><td>${it.productName}</td><td>${it.qty}</td><td>${rows.filter((r) => r.productId === it.productId).map((r) => `${r.batchNo} × ${r.qty}`).join('；')}</td></tr>`).join('');
  w.document.write(`<html><head><title>拣货单 ${doc.code}</title><style>body{font-family:-apple-system,"PingFang SC",sans-serif;padding:24px;color:#222}table{border-collapse:collapse;width:100%;margin-top:12px}td,th{border:1px solid #999;padding:6px 10px;font-size:14px;text-align:left}h1{font-size:20px;margin:0}</style></head><body>
    <h1>拣货单 ${doc.code}</h1>
    <p>履约单：${doc.orderCode ?? '—'}　客户：${doc.customerName ?? '—'}　发货仓：${doc.warehouseName}　打印时间：${new Date().toLocaleString('zh-CN')}</p>
    <table><thead><tr><th>商品</th><th>应拣</th><th>拣货批次</th></tr></thead><tbody>${items}</tbody></table>
    <table><thead><tr><th>批次号</th><th>数量</th></tr></thead><tbody>${lines}</tbody></table>
    <p>拣货人：____________　复核人：____________</p>
    </body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联到自营履约单的出库单（自营工作台用） */
  selfOnly?: boolean;
}

export default function InventorySalesOutbound({ embedded = false, selfOnly = false }: Props) {
  const outbounds = useInventoryStore((s) => s.outbounds);
  const batches = useInventoryStore((s) => s.batches);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const salesShipments = useInventoryStore((s) => s.salesShipments);
  const orders = useOrderFlowStore((s) => s.orders);
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  /** 我的仓库：仓管只看自己仓的单 */
  const [myWarehouse, setMyWarehouse] = useState('');
  const [picking, setPicking] = useState<OutboundDoc | null>(null);
  const [rows, setRows] = useState<PickRow[]>([]);
  const [company, setCompany] = useState('顺丰速运');
  const [tracking, setTracking] = useState('');
  const [shortReason, setShortReason] = useState('');
  const [mergeCode, setMergeCode] = useState('');
  const [notice, setNotice] = useState('');
  const [voidTarget, setVoidTarget] = useState<OutboundDoc | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const orderOf = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  /** 自营工作台只看销售出库且订单为自营履约单的出库单；关联不到自营订单的（采购退货出库、其他出库、无主出库）一律不展示 */
  const scoped = useMemo(
    () => (selfOnly
      ? outbounds.filter((o) => {
        if (o.type !== 'sales' || !o.orderId) return false;
        const order = orderOf.get(o.orderId);
        return !!order && isSelfOrder(order);
      })
      : outbounds),
    [outbounds, selfOnly, orderOf],
  );
  const countOf = (status: 'pending' | 'done') => scoped.filter((o) => o.status === status).length;

  const shown = useMemo(
    () => scoped.filter((o) => (tab === 'pending' ? o.status === 'pending' : tab === 'done' ? o.status === 'done' : true))
      .filter((o) => !myWarehouse || o.warehouseId === myWarehouse),
    [scoped, tab, myWarehouse],
  );
  const paged = useMemo(
    () => shown.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [shown, currentPage, pageSize],
  );

  /** 打开拣货弹窗：按先进先出锁定批次带入拣货行 */
  useEffect(() => {
    if (!picking) return;
    const inv = useInventoryStore.getState();
    const next: PickRow[] = [];
    for (const it of picking.items) {
      for (const a of inv.fifoPlan(it.productId, picking.warehouseId, it.qty)) next.push({ productId: it.productId, batchNo: a.batchNo, qty: a.qty });
    }
    setRows(next);
    setShortReason('');
    setMergeCode('');
  }, [picking]);

  /** 同一履约单、同一仓库的其他包裹：可勾选合并成一个包裹 */
  const mergeOptions = useMemo(() => {
    if (!picking?.orderId) return [];
    return salesShipments.filter((x) => x.outboundCode && outbounds.some((o) => o.code === x.outboundCode && o.orderId === picking.orderId && o.status === 'done' && o.warehouseId === picking.warehouseId));
  }, [picking, salesShipments, outbounds]);

  const pickedOf = (productId: string) => rows.filter((r) => r.productId === productId).reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const batchOptionsOf = (productId: string) => batches
    .filter((b) => b.warehouseId === picking!.warehouseId && b.productId === productId && b.qty > 0)
    .sort((a, b) => a.inboundTime.localeCompare(b.inboundTime));

  const submit = () => {
    if (!picking) return;
    if (!company.trim() || !tracking.trim()) { setNotice('请填写快递公司和单号'); return; }
    const short = picking.items.some((it) => pickedOf(it.productId) < it.qty);
    if (short && !shortReason.trim()) { setNotice('实拣数量少于应拣，请填写短拣原因'); return; }
    const r = shipOutbound(picking.id, {
      logisticsCompany: company, trackingNo: tracking, operator: '仓管',
      picks: rows.map((x) => ({ productId: x.productId, qty: Number(x.qty) || 0, batchNo: x.batchNo })),
      shortReason: short ? shortReason : undefined,
      mergePackageCode: mergeCode || undefined,
    });
    if (!r.ok) { setNotice(r.msg); return; }
    /* 非自营履约（转派订单）的出库单：推进履约到运输中 */
    const order = picking.orderId ? orders.find((o) => o.id === picking.orderId) : undefined;
    if (order && order.path !== 'self') useOrderFlowStore.getState().advancePartner(order.id, 'shipping');
    setPicking(null); setNotice('');
  };

  const confirmVoid = () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) { setNotice('请填写作废原因'); return; }
    const r = useInventoryStore.getState().voidOutbound(voidTarget.id, voidReason);
    if (!r.ok) { setNotice(r.msg); return; }
    if (voidTarget.orderId) useOrderFlowStore.getState().logSelfOrder(voidTarget.orderId, '出库单作废', `${voidTarget.code} · ${voidTarget.warehouseName} · 原因：${voidReason.trim()}；预留已释放，数量回到待安排`);
    setVoidTarget(null); setVoidReason(''); setNotice('');
  };

  return (
    <>
      {!embedded && <ContentHeader title="销售出库" breadcrumbs={['仓储', '出入库作业', '销售出库']} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 出库作业"
            title="出库作业"
            desc={<>自营订单「出库发货」提交后，出库单进入本页拣货出库：按<strong>先进先出</strong>锁定批次（可改选），实拣少于应拣须填原因，差额回到履约单的「待安排」。确认出库生成内部包裹标识（<span className="mono">PKG-…</span>）并回写自营订单的已发货数量；到货自动生成的出库单需先在自营订单里确认。</>}
          />
        ) : (
          <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
            出库是一个<strong>共用作业</strong>：自营运营在自营工作台「订单处理 › 自营订单 › 出库发货」选仓选商品提交，出库单进入本页由仓管执行。
            拣货单按<strong>先进先出</strong>锁定批次，仓管可以改选批次；实拣少于应拣必须填写原因，差额回到履约单的「待安排」。确认出库生成内部<strong>包裹标识</strong>（<span className="mono">PKG-…</span>），并回写自营订单的<strong>已发货数量</strong>。
            到货自动生成的出库单需自营运营在自营订单里确认后才能出库。
          </div>
        )}
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['pending', '待出库'], ['done', '已出库'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => { setTab(k); setCurrentPage(1); }}>
              {label}<span className="tab-card-simple-count">{k === 'all' ? scoped.length : countOf(k)}</span>
            </button>
          ))}
          {!embedded && (
            <>
              <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>我的仓库</span>
              <select className="filter-select" value={myWarehouse} onChange={(e) => { setMyWarehouse(e.target.value); setCurrentPage(1); }}>
                <option value="">全部仓库</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </>
          )}
        </div>

        <PagePanel embedded={embedded}>
          {embedded && (
            <div className="pk-list-toolbar">
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>我的仓库</span>
              <select className="filter-select" value={myWarehouse} onChange={(e) => { setMyWarehouse(e.target.value); setCurrentPage(1); }}>
                <option value="">全部仓库</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
          )}
          <Table
            headers={['出库单号', '履约单', '客户', '发货仓', '商品 / 数量', '快递 / 单号', '状态', '操作']}
            rows={paged.map((o) => {
              const order = o.orderId ? orderOf.get(o.orderId) : undefined;
              return [
                <span key="c" className="cell-mono-emph">{o.code}{o.auto && o.status === 'pending' ? <span style={{ marginLeft: 6, color: '#9A7A1C' }}>· 待自营确认</span> : null}</span>,
                <span key="o" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{order ? fulfillmentNoOf(order.code, order.parentCode) : (o.orderCode ?? '—')}</span>,
                <span key="cu" style={{ fontSize: 'var(--text-sm)' }}>{order?.customerName ?? o.customerName ?? '—'}</span>,
                <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{o.warehouseName}{o.consign ? <span style={{ color: '#0DAFC6' }}> · 寄存</span> : null}</span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{o.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
                <span key="l" style={{ fontSize: 'var(--text-sm)' }}>{o.logisticsCompany ?? '—'}<span className="mono" style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{o.trackingNo ?? '—'}</span></span>,
                <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: o.status === 'done' ? '#E8F5E9' : o.status === 'void' ? '#F5F5F5' : '#E1F5FE', color: o.status === 'done' ? '#01795D' : o.status === 'void' ? '#9E9E9E' : '#0277BD' }}>
                  {o.status === 'done' ? '已出库' : o.status === 'void' ? `已作废${o.voidReason ? ` · ${o.voidReason}` : ''}` : '待出库'}
                </span>,
                <div key="act" className="row-actions">
                  {o.status === 'pending' && <Button size="sm" disabled={!!o.auto} onClick={() => { setPicking(o); setCompany('顺丰速运'); setTracking(''); setNotice(''); }}>{o.consign ? '登记发货' : '拣货出库'}</Button>}
                  {o.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => { setVoidTarget(o); setVoidReason(''); }}>作废</Button>}
                </div>,
              ];
            })}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无销售出库单。自营订单「出库发货」提交后自动生成待出库单。</div>}
          <Pagination total={shown.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="张出库单" />
        </PagePanel>
      </div>

      {picking && (
        <div className="category-dialog-overlay" onClick={() => setPicking(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 960, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>{picking.consign ? '寄存发货登记' : '拣货出库'} · {picking.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              发货仓：<strong>{picking.warehouseName}</strong>{picking.consign ? '（合作仓 · 寄存库存）' : ''} · 履约单 {picking.orderCode ?? '—'}
            </div>

            {/* 拣货：批次可改 */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-2)' }}>
              <strong style={{ fontSize: 'var(--text-sm)' }}>一、拣货（批次可改）</strong>
              <Button size="sm" variant="ghost" onClick={() => printPickList(picking, rows)}>打印拣货单</Button>
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>应拣</th><th>本仓可用</th><th>拣货批次 × 数量</th><th /></tr></thead>
              <tbody>
                {picking.items.map((p) => {
                  const available = useInventoryStore.getState().availableOf(p.productId, picking.warehouseId);
                  return (
                    <tr key={p.productId}>
                      <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(p.productName, p.productId)}</td>
                      <td className="mono">{p.qty}</td>
                      <td className="mono" style={{ color: available < p.qty ? '#C13A54' : '#01795D' }}>{available}</td>
                      <td style={{ fontSize: 'var(--text-sm)' }}>
                        {rows.filter((r) => r.productId === p.productId).map((r, i) => (
                          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                            <select className="filter-select" value={r.batchNo} onChange={(e) => setRows((prev) => prev.map((x, idx) => (x === r ? { ...x, batchNo: e.target.value } : x)))}>
                              {batchOptionsOf(p.productId).map((b) => <option key={b.id} value={b.batchNo}>{b.batchNo}（可用 {Math.max(0, b.qty - b.reserved - b.unavailable)}{b.location ? ` · ${b.location}` : ''}）</option>)}
                            </select>
                            <input className="filter-input mono" style={{ width: 90 }} type="number" min={0} value={r.qty} onChange={(e) => setRows((prev) => prev.map((x, idx) => (x === r ? { ...x, qty: Number(e.target.value) } : x)))} />
                            <Button size="sm" variant="ghost" onClick={() => setRows((prev) => prev.filter((x) => x !== r))}>删</Button>
                          </div>
                        ))}
                        <Button size="sm" variant="ghost" onClick={() => {
                          const first = batchOptionsOf(p.productId)[0];
                          if (first) setRows((prev) => [...prev, { productId: p.productId, batchNo: first.batchNo, qty: 0 }]);
                        }}>改选批次</Button>
                      </td>
                      <td />
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* 实拣 */}
            <strong style={{ fontSize: 'var(--text-sm)' }}>二、实拣</strong>
            <table className="detail-inline-table" style={{ marginTop: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>应拣</th><th>实拣</th><th>差额</th></tr></thead>
              <tbody>
                {picking.items.map((p) => {
                  const picked = pickedOf(p.productId);
                  return (
                    <tr key={p.productId}>
                      <td>{productDisplayName(p.productName, p.productId)}</td>
                      <td className="mono">{p.qty}</td>
                      <td className="mono" style={{ fontWeight: 600 }}>{picked}</td>
                      <td className="mono" style={{ color: picked < p.qty ? '#C13A54' : '#01795D' }}>{picked - p.qty > 0 ? '超出应拣' : picked < p.qty ? `短拣 ${p.qty - picked}` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {picking.items.some((it) => pickedOf(it.productId) < it.qty) && (
              <div style={{ marginBottom: 'var(--space-3)' }}>
                <label className="drawer-label">短拣原因 *</label>
                <input className="filter-input" style={{ width: '100%' }} value={shortReason} onChange={(e) => setShortReason(e.target.value)} placeholder="如：货架实物少于账面、批次破损；差额将回到履约单的待安排" />
              </div>
            )}

            {/* 物流 */}
            <strong style={{ fontSize: 'var(--text-sm)' }}>三、物流</strong>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', marginTop: 'var(--space-2)' }}>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">快递公司 *</label>
                <input className="filter-input" style={{ width: '100%' }} value={company} onChange={(e) => setCompany(e.target.value)} />
              </div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">快递单号 *</label>
                <input className="filter-input mono" style={{ width: '100%' }} value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="请输入物流单号" />
              </div>
            </div>
            {mergeOptions.length > 0 && (
              <div style={{ marginBottom: 'var(--space-3)' }}>
                <label className="drawer-label">合并包裹（同一客户本仓已生成的包裹）</label>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <label style={{ fontSize: 'var(--text-sm)' }}><input type="radio" name="merge" checked={!mergeCode} onChange={() => setMergeCode('')} /> 不合并，生成新包裹</label>
                  {mergeOptions.map((x) => (
                    <label key={x.code} style={{ fontSize: 'var(--text-sm)' }}><input type="radio" name="merge" checked={mergeCode === x.code} onChange={() => setMergeCode(x.code)} /> 并入 {x.code}（{x.logisticsCompany} {x.trackingNo}）</label>
                  ))}
                </div>
              </div>
            )}
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-3)' }}>
              确认出库后：实物与预留一起减少，写库存流水，生成包裹标识并回写履约单的已发货数量；合作仓寄存库存同步减少。
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setPicking(null)}>关闭</Button>
              <Button onClick={submit}>确认出库</Button>
            </div>
          </div>
        </div>
      )}

      {/* 作废：二次确认并填原因 */}
      {voidTarget && (
        <div className="category-dialog-overlay" onClick={() => setVoidTarget(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>作废出库单 {voidTarget.code}？</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
              作废后本单的库存预留会释放，数量回到履约单的「待安排」；该履约单其他出库单的预留不受影响。
            </div>
            <label className="drawer-label">作废原因 *</label>
            <textarea className="filter-input" style={{ width: '100%', minHeight: 72 }} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="作废原因会写进履约单轨迹" />
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginTop: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => { setVoidTarget(null); setNotice(''); }}>取消</Button>
              <Button variant="danger" onClick={confirmVoid}>确认作废</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

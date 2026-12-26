import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { PageHead } from '../partner/PartnerUI';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { orderPlatformRate } from '../../stores/customerStore';
import { useReturnStore } from '../../stores/returnStore';
import SelfOrderDetailDrawer from '../../components/selfop/SelfOrderDetailDrawer';
import SelfOutboundDialog from '../../components/selfop/SelfOutboundDialog';
import SelfDemandDialog from '../../components/selfop/SelfDemandDialog';
import SelfBackOrderDialog from '../../components/selfop/SelfBackOrderDialog';
import SalesOrderEntryModal from '../../components/business/SalesOrderEntryModal';
import { buildSelfLedger, pendingConfirmOutbounds } from '../../utils/selfLedger';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import { productDisplayName } from '../../utils/productSpec';
import {
  buildFulfillGroup, flattenFulfillGroups, groupMatchesKeyword,
  ROW_STATUS_META, type FulfillGroup, type FulfillRow, type FulfillRowStatus,
} from '../../utils/fulfillmentRows';
import { useSelfOrders } from './selfopShared';
import { regionTextOf } from '../../data/regions';
import { PARTNER_DELIVERY_LABELS } from '../../data/partner';
import { LogisticsTrailDialog, logisticsViewOf, type LogisticsView } from '../sales/SalesOrderDetail';
import type { ExternalOrder } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

/** 列表默认列宽（与表头列一一对应，打开页面时的初始列宽） */
const ORDER_COL_WIDTHS = [58, 187, 116, 98, 352, 90, 93, 180, 169, 84, 218, 93, 111, 272];

/** 销售路径标签（与合作商销售订单列表一致） */
const salesPathLabelOf = (o: Pick<ExternalOrder, 'salesPath'>) => (o.salesPath === 'via_platform' ? '经平台销售' : '直接销售');

/** 销售路径（弹窗版）：经平台销售注明具体平台与平台扣点 */
const salesPathDetailOf = (o: ExternalOrder) => (o.salesPath === 'via_platform'
  ? `经平台销售（${o.platformCustomerName ?? '—'} · 扣点 ${orderPlatformRate(o)}%）`
  : '直接销售');

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/** 阶段 TAB 键：'' 全部；其余为行状态键；closed = 已取消 / 已退货合并页签（列表内状态各展示各的） */
type StageTab = '' | FulfillRowStatus | 'closed';
const tabOfStatus = (s: FulfillRowStatus): StageTab => (s === 'cancelled' || s === 'returned' ? 'closed' : s);

/** 阶段 TAB（一单一个阶段：待处理 / 采购中 / 待出库 / 运输中 / 已妥投 / 已确收 / 已取消退货）；默认选中待处理 */
const STAGE_TABS: { key: StageTab; label: string }[] = [
  { key: '', label: '全部' },
  { key: 'pending_handle', label: '待处理' },
  { key: 'purchasing', label: '采购中' },
  { key: 'pending_outbound', label: '待出库' },
  { key: 'shipped', label: '运输中' },
  { key: 'delivered', label: '已妥投' },
  { key: 'confirmed', label: '已确收' },
  { key: 'closed', label: '已取消/退货' },
];

/** 自营工作台 · 订单处理 › 自营订单：自营接单后进入已接单（出库发货 / 以销定采两条并行操作） */
export default function SelfopOrders() {
  const orders = useSelfOrders();
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const outbounds = useInventoryStore((s) => s.outbounds);
  const returns = useReturnStore((s) => s.returns);

  const posOf = (o: ExternalOrder) => purchaseDocs.filter((d) => d.childOrderId === o.id || d.orderId === o.id);
  const ledgerOf = (o: ExternalOrder) => buildSelfLedger({ order: o, outbounds, applications, docs: purchaseDocs });

  /** 初始页签：地址栏 ?tab= 指定（工作台首页待办跳转）时不合法则回待处理；规则：打开菜单默认选中「待处理」 */
  const [search] = useSearchParams();
  const [tab, setTab] = useState<StageTab>(() => {
    const wanted = search.get('tab') as StageTab | null;
    return wanted && STAGE_TABS.some((t) => t.key === wanted) ? wanted : 'pending_handle';
  });
  const [keyword, setKeyword] = useState('');
  const [filterPath, setFilterPath] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [outboundId, setOutboundId] = useState<string | null>(null);
  const [demandId, setDemandId] = useState<string | null>(null);
  /** 到货自动生成的出库单：待自营确认（规则 5） */
  const [confirmOutboundOf, setConfirmOutboundOf] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  /** 物流跟踪弹窗（点击包裹物流列打开，同合作商销售订单列表） */
  const [logView, setLogView] = useState<LogisticsView | null>(null);
  /** 新建销售单弹窗（同时生成 1 张自营履约单，待处理） */
  const [createOpen, setCreateOpen] = useState(false);
  /** 退回弹窗（待处理，参照合作商销售订单的退回） */
  const [backOrder, setBackOrder] = useState<ExternalOrder | null>(null);
  /** 确认妥投弹窗（运输中包裹人工确认妥投） */
  const [delivering, setDelivering] = useState<{ order: ExternalOrder; group: FulfillGroup; fulfillmentCode: string } | null>(null);
  /** 确认收货弹窗（已妥投包裹人工确认收货） */
  const [confirming, setConfirming] = useState<{ order: ExternalOrder; group: FulfillGroup; fulfillmentCode: string } | null>(null);

  /** 自营订单 → 分组（一履约单一行；多包裹合并展示） */
  const groups = useMemo(() => orders
    .filter((o) => !filterPath || (o.salesPath ?? 'direct') === filterPath)
    .map((o) => buildFulfillGroup(o, posOf(o), returns, { applications, outbounds })), [orders, purchaseDocs, applications, outbounds, filterPath, returns]);

  const matchedGroups = useMemo(() => {
    const kw = keyword.trim();
    if (!kw) return groups;
    return groups.filter((g) => groupMatchesKeyword(g, kw));
  }, [groups, keyword]);

  const rows = useMemo(() => flattenFulfillGroups(matchedGroups), [matchedGroups]);
  const filtered = useMemo(() => (tab === '' ? rows : rows.filter((r) => tabOfStatus(r.status) === tab)), [rows, tab]);
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  const countOf = (k: StageTab) => (k === '' ? rows.length : rows.filter((r) => tabOfStatus(r.status) === k).length);
  const dialogOrder = [...orders].find((o) => o.id === (outboundId ?? demandId)) ?? null;

  /** 整单推进包裹（履约单 : 包裹 = 1:N，行操作针对整张履约单） */
  const deliverAllPackages = (o: ExternalOrder, g: FulfillGroup, pid?: string) => {
    const targets = pid ? [pid] : g.packages.filter((p) => p.status === 'shipped').map((p) => p.id);
    let msg = '';
    targets.forEach((id) => { msg = useOrderFlowStore.getState().deliverSelfShipment(o.id, id).msg; });
    if (msg) setNotice(msg);
  };
  const confirmAllPackages = (o: ExternalOrder, g: FulfillGroup, pid?: string) => {
    const targets = pid ? [pid] : g.packages.filter((p) => p.status === 'delivered').map((p) => p.id);
    let msg = '';
    targets.forEach((id) => { msg = useOrderFlowStore.getState().confirmShipment(o.id, id).msg; });
    if (msg) setNotice(msg);
  };

  /** 单行对应履约单的采购单（发货进度口径与自营账一致） */
  const groupOf = (r: FulfillRow): FulfillGroup => matchedGroups.find((g) => g.key === r.groupKey)!;

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="自营工作台 · 订单管理"
        title="自营订单"
        desc={<>订单由「履约单分发」选择自营后进入本页，也可在自营工作台直接<strong>新建销售单</strong>（同时生成 1 张自营履约单，默认接单直接进入<strong>待处理</strong>，不设待接单）。待处理订单有两个操作：<strong>库存发货</strong>（选仓选商品，提交即拆出新的销售履约单进入<strong>待出库</strong>）、<strong>以销定采</strong>（选商品数量与是否允许直发，提交即拆出新的销售履约单进入<strong>采购中</strong>）。拆单时原履约单保留剩余数量与原编号，新履约单在同一履约主体下 m 不变、n 依次递增；采购分发按供应商+去向一一生成采购履约单并 1:1 对应销售履约单。</>}
      />

      {notice && (
        <div style={{ marginBottom: 'var(--space-3)', padding: 'var(--space-2) var(--space-3)', background: 'var(--color-module-current-lightest)', color: 'var(--color-module-current-dark)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)' }}>{notice}</div>
      )}

        {/* 状态阶段 Tab */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          {STAGE_TABS.map(({ key, label }) => (
            <button key={key || 'all'} className={`tab-card-simple${tab === key ? ' active' : ''}`} style={{ transition: 'none' }} onClick={() => { setTab(key); setPage(1); }}>
              {label}
              <span className="tab-card-simple-count">{countOf(key)} 条</span>
            </button>
          ))}
        </div>

        <div className="pk-panel">
          <div className="pk-panel-head" style={{ flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
            <input
              className="filter-input"
              placeholder="搜索履约单号 / 销售单号 / 客户 / 收货人 / 包裹号 / 快递单号..."
              value={keyword}
              onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
              style={{ width: 380, height: 32, fontSize: 13 }}
            />
            <select className="filter-select" value={filterPath} onChange={(e) => { setFilterPath(e.target.value); setPage(1); }} style={{ height: 32, fontSize: 13 }}>
              <option value="">全部销售路径</option>
              <option value="direct">直接销售</option>
              <option value="via_platform">经平台销售</option>
            </select>
            <span style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>
              共 {matchedGroups.length} 张履约单 · 当前筛选 {filtered.length} 张 · 金额 {money(matchedGroups.reduce((s, g) => s + g.order.totalAmount, 0))}
            </span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
              <Button onClick={() => { setNotice(''); setCreateOpen(true); }}>新建销售单</Button>
            </div>
          </div>
          <div className="pk-panel-body">
          <div className="pk-table-panel" style={{ margin: 0 }}>
          <Table
            defaultColWidths={ORDER_COL_WIDTHS}
            headers={['序号', '销售履约单号', '客户', '销售路径', '商品', '品类/数量', '订单金额', '收货人/电话', '收货地区', '配送方式', '包裹物流', '状态', '下单日期', '操作']}
            rows={paged.map((r, idx) => {
              const o = r.order;
              const g = groupOf(r);
              const lg = ledgerOf(o);
              const meta = ROW_STATUS_META[r.status];
              /** 品类数：本履约单内含有的不同商品数（同合作商销售订单列表） */
              const categoryCount = new Set(o.items.map((it) => it.productId || it.productName)).size;
              const productName = productDisplayName(o.items[0].productName, o.items[0].productId);
              /* 待处理行：可继续安排库存发货 / 以销定采 */
              const isStay = r.rowKind === 'stay';
              const canArrange = isStay && r.status === 'pending_handle' && lg.allocatable > 0;
              const autoPending = pendingConfirmOutbounds(outbounds, o.id);
              return [
                <span key="no" className="mono cell-muted">{(page - 1) * pageSize + idx + 1}</span>,
                <span key="c" className="cell-mono-emph" style={{ whiteSpace: 'nowrap' }}>{r.fulfillmentCode}</span>,
                <span key="cu" className="cell-emph" title={o.customerName} style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.customerName}</span>,
                <span key="sp" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{salesPathLabelOf(o)}</span>,
                <span key="i" title={productName} style={{ display: 'block', fontSize: 'var(--text-sm)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{productName}</span>,
                <span key="ct" className="mono" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{categoryCount}种/{r.orderedQty}份</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-semibold)', color: 'var(--color-module-current-base)', whiteSpace: 'nowrap' }}>{money(o.totalAmount)}</span>,
                <span key="rc" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.receiver} / <span className="mono">{o.receiverPhone}</span></span>,
                <span key="rg" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{regionTextOf(o.customerRegion, o.receiverAddress)}</span>,
                <span key="dm" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{PARTNER_DELIVERY_LABELS[o.deliveryMode ?? 'direct']}</span>,
                <span key="lg" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>
                  {r.shipment && r.shipment.logisticsCompany && r.shipment.logisticsCompany !== '—'
                    ? (
                      <span
                        style={{ color: 'var(--color-module-current-base)', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted' }}
                        title="点击查看物流详情"
                        onClick={() => setLogView(logisticsViewOf(o, {
                          company: r.shipment!.logisticsCompany,
                          tracking: r.shipment!.trackingNo,
                          status: r.shipment!.status,
                          shippedAt: r.shipment!.shippedAt,
                          warehouseName: r.shipment!.kind === 'self' ? r.shipment!.sourceName : undefined,
                          supplierName: r.shipment!.kind === 'po' ? r.shipment!.sourceName : undefined,
                        }))}
                      >
                        {r.shipment.logisticsCompany}
                        {r.shipment.trackingNo && r.shipment.trackingNo !== '—' && <>：<span className="mono">{r.shipment.trackingNo}</span></>}
                      </span>
                    )
                    : <span style={{ color: 'var(--color-neutral-400)' }}>—</span>}
                </span>,
                <span key="st">{pill(meta.bg, meta.color, meta.label)}</span>,
                <span key="t" className="mono cell-muted" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.entryTime.slice(0, 10)}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  {canArrange && <Button size="sm" onClick={() => { setNotice(''); setDemandId(o.id); }}>以销定采</Button>}
                  {canArrange && <Button size="sm" onClick={() => { setNotice(''); setOutboundId(o.id); }}>库存发货</Button>}
                  {autoPending.length > 0 && <Button size="sm" variant="ghost" style={{ color: '#9A7A1C' }} onClick={() => setConfirmOutboundOf(o.id)}>待确认出库 {autoPending.length}</Button>}
                  {r.status === 'shipped' && g.packages.some((p) => p.status === 'shipped') && (
                    <Button size="sm" onClick={() => { setNotice(''); setDelivering({ order: o, group: g, fulfillmentCode: r.fulfillmentCode }); }}>妥投</Button>
                  )}
                  {r.status === 'delivered' && (
                    <Button size="sm" onClick={() => { setNotice(''); setConfirming({ order: o, group: g, fulfillmentCode: r.fulfillmentCode }); }}>确认收货</Button>
                  )}
                  {r.status === 'pending_handle' && (
                    <Button size="sm" variant="ghost" onClick={() => { setNotice(''); setBackOrder(o); }}>退回</Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setSelectedId(o.id)}>查看</Button>
                </div>,
              ];
            })}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              暂无自营订单（履约单分发转自营后进入此处）
            </div>
          )}
        </div>
        {filtered.length > 0 && (
          <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="条记录" />
        )}
          </div>
        </div>

      {/* 详情抽屉（共享组件） */}
      {selectedId && (
        <SelfOrderDetailDrawer orderId={selectedId} onClose={() => setSelectedId(null)} />
      )}

      {/* 列表直连弹窗：出库发货 / 以销定采 */}
      {dialogOrder && outboundId && (
        <SelfOutboundDialog
          order={dialogOrder}
          ledger={ledgerOf(dialogOrder)}
          onClose={() => setOutboundId(null)}
          onDone={(msg) => { setOutboundId(null); setNotice(msg); }}
        />
      )}
      {/* 到货自动预留的出库单：自营确认后仓库即可出库，不用再填一次出库弹窗 */}
      {confirmOutboundOf && (() => {
        const list = pendingConfirmOutbounds(outbounds, confirmOutboundOf);
        const order = orders.find((o) => o.id === confirmOutboundOf);
        return (
          <div className="category-dialog-overlay" onClick={() => setConfirmOutboundOf(null)}>
            <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 720, maxWidth: '94vw' }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>待确认出库 · {order ? fulfillmentNoOf(order.code, order.parentCode) : ''}</div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
                以销定采的货到货后，系统已按「计入需求」的数量为该履约单预留库存并生成出库单（多采的尾货留在可用）。确认后仓库或合作商即可出库；不需要的可作废，数量回到待安排。
              </div>
              <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
                <thead><tr><th>出库单号</th><th>发货仓</th><th>商品 / 数量</th><th>操作</th></tr></thead>
                <tbody>
                  {list.map((ob) => (
                    <tr key={ob.id}>
                      <td className="mono" style={{ fontWeight: 500 }}>{ob.code}</td>
                      <td style={{ fontSize: 'var(--text-sm)' }}>{ob.warehouseName}{ob.consign ? '（寄存）' : ''}</td>
                      <td style={{ fontSize: 'var(--text-sm)' }}>{ob.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}</td>
                      <td><div className="row-actions">
                        <Button size="sm" onClick={() => { const r = useInventoryStore.getState().confirmAutoOutbound(ob.id); if (r.ok) { useOrderFlowStore.getState().logSelfOrder(confirmOutboundOf, '确认出库', `${ob.code} · ${ob.warehouseName}，已通知仓库出库`); setNotice(r.msg); } }}>确认出库</Button>
                        <Button size="sm" variant="ghost" onClick={() => { const reason = window.prompt('作废原因（写进履约单轨迹）'); if (!reason) return; const r = useInventoryStore.getState().voidOutbound(ob.id, reason); if (r.ok) { useOrderFlowStore.getState().logSelfOrder(confirmOutboundOf, '出库单作废', `${ob.code} · ${ob.warehouseName} · 原因：${reason}；预留已释放，数量回到待安排`); setNotice(r.msg); } }}>作废</Button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
                <Button variant="ghost" onClick={() => setConfirmOutboundOf(null)}>关闭</Button>
                <Button onClick={() => {
                  list.forEach((ob) => { if (useInventoryStore.getState().confirmAutoOutbound(ob.id).ok) useOrderFlowStore.getState().logSelfOrder(confirmOutboundOf, '确认出库', `${ob.code} · ${ob.warehouseName}，已通知仓库出库`); });
                  setConfirmOutboundOf(null); setNotice('已全部确认出库，仓库可以出库');
                }}>全部确认出库</Button>
              </div>
            </div>
          </div>
        );
      })()}
      {dialogOrder && demandId && (
        <SelfDemandDialog
          order={dialogOrder}
          ledger={ledgerOf(dialogOrder)}
          onClose={() => setDemandId(null)}
          onDone={(msg) => { setDemandId(null); setNotice(msg); }}
        />
      )}

      {/* 确认妥投弹窗：人工确认后已发包裹变为已妥投，履约单进入已妥投 */}
      {delivering && (() => {
        const shipped = delivering.group.packages.filter((p) => p.status === 'shipped');
        const shippedQty = shipped.reduce((s, p) => s + p.items.reduce((a, it) => a + it.qty, 0), 0);
        return (
          <div className="category-dialog-overlay" onClick={() => setDelivering(null)}>
            <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 460 }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>确认妥投</div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-4)', lineHeight: 1.7 }}>
                确认履约单 <strong className="mono">{delivering.fulfillmentCode}</strong>
                {shipped.length > 0 ? <> 的 {shipped.length} 个在途包裹（{shippedQty} 件）</> : ''}
                （{delivering.order.customerName} · {money(delivering.order.totalAmount)}）已妥投？
                确认后已发包裹变为<strong>已妥投</strong>，履约单进入<strong>已妥投</strong>，待确认收货。
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
                <Button variant="ghost" onClick={() => setDelivering(null)}>关闭</Button>
                <Button onClick={() => {
                  const target = delivering;
                  setDelivering(null);
                  deliverAllPackages(target.order, target.group);
                }}>确认妥投</Button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 确认收货弹窗：人工确认后已妥投包裹变为已确收，履约单进入已确收 */}
      {confirming && (() => {
        const delivered = confirming.group.packages.filter((p) => p.status === 'delivered');
        const deliveredQty = delivered.reduce((s, p) => s + p.items.reduce((a, it) => a + it.qty, 0), 0);
        return (
          <div className="category-dialog-overlay" onClick={() => setConfirming(null)}>
            <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 460 }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>确认收货</div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-4)', lineHeight: 1.7 }}>
                确认履约单 <strong className="mono">{confirming.fulfillmentCode}</strong>
                {delivered.length > 0 ? <> 的 {delivered.length} 个已妥投包裹（{deliveredQty} 件）</> : ''}
                （{confirming.order.customerName} · {money(confirming.order.totalAmount)}）已签收？
                确认后已妥投包裹变为<strong>已确收</strong>，履约单进入<strong>已确收</strong>。
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
                <Button variant="ghost" onClick={() => setConfirming(null)}>关闭</Button>
                <Button onClick={() => {
                  const target = confirming;
                  setConfirming(null);
                  confirmAllPackages(target.order, target.group);
                }}>确认收货</Button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 物流跟踪弹窗（点击包裹物流列） */}
      {logView && <LogisticsTrailDialog view={logView} onClose={() => setLogView(null)} />}

      {/* 新建销售单：内容与后台一致；保存后直接生成 1 张销售单 + 1 张自营履约单（待处理） */}
      <SalesOrderEntryModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        selfopMode
        onCreated={(order) => {
          const store = useOrderFlowStore.getState();
          const split = store.splitSalesOrderToFulfillments(order.id, [order.items.map((it) => ({ ...it, quantity: it.quantity }))]);
          if (split.ok && split.created?.[0]) {
            store.chooseSelfPath(split.created[0].id);
            setNotice(`已生成销售单 ${order.code} 及自营履约单，履约单默认接单进入待处理`);
          } else if (!split.ok) {
            setNotice(split.msg);
          }
        }}
      />

      {/* 退回弹窗（参照合作商工作台销售订单）：整单 / 部分退回，退回部分生成新履约单回到平台待分发 */}
      {backOrder && (
        <SelfBackOrderDialog
          order={backOrder}
          onClose={() => setBackOrder(null)}
          onDone={(msg) => setNotice(msg)}
        />
      )}
    </div>
  );
}



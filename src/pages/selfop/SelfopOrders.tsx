import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Card from '../../components/common/Card';
import Pagination from '../../components/common/Pagination';
import ShipmentRecordsTable from '../../components/business/ShipmentRecordsTable';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { useReturnStore } from '../../stores/returnStore';
import SelfOrderDetailDrawer from '../../components/selfop/SelfOrderDetailDrawer';
import SelfOutboundDialog from '../../components/selfop/SelfOutboundDialog';
import SelfDemandDialog from '../../components/selfop/SelfDemandDialog';
import { acceptedSub, type SelfStage } from '../../components/selfop/selfStage';
import { buildSelfLedger } from '../../utils/selfLedger';
import { progressLabelOf } from '../../utils/shipmentProgress';
import { productDisplayName } from '../../utils/productSpec';
import { stageOfOrder } from '../../utils/fulfillment';
import {
  buildFulfillGroup, flattenFulfillGroups, groupMatchesKeyword,
  ROW_STATUS_META, type FulfillGroup, type FulfillRow, type FulfillRowStatus,
} from '../../utils/fulfillmentRows';
import { useSelfOrders } from './selfopShared';
import { DELIVERY_MODE_LABELS, type ExternalOrder } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/** 阶段 TAB 键：'' 全部；其余为行状态键；closed = 已取消 / 已退货合并页签（列表内状态各展示各的） */
type StageTab = '' | FulfillRowStatus | 'closed';
const tabOfStatus = (s: FulfillRowStatus): StageTab => (s === 'cancelled' || s === 'returned' ? 'closed' : s);

/** 阶段 TAB（按履约单行状态筛选：一履约单一行）；默认选中待接单 */
const STAGE_TABS: { key: StageTab; label: string }[] = [
  { key: '', label: '全部' },
  { key: 'pending_accept', label: '待接单' },
  { key: 'accepted', label: '已接单' },
  { key: 'shipped', label: '运输中' },
  { key: 'delivered', label: '已妥投' },
  { key: 'confirmed', label: '已确收' },
  { key: 'closed', label: '已取消/退货' },
];

/** 自营履约 · 自营订单：自营接单后进入已接单（出库发货 / 以销定采两条并行操作） */
export default function SelfopOrders() {
  const orders = useSelfOrders();
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const outbounds = useInventoryStore((s) => s.outbounds);
  const returns = useReturnStore((s) => s.returns);

  const posOf = (o: ExternalOrder) => purchaseDocs.filter((d) => d.childOrderId === o.id || d.orderId === o.id);
  const ledgerOf = (o: ExternalOrder) => buildSelfLedger({ order: o, outbounds, applications, docs: purchaseDocs });

  const [tab, setTab] = useState<StageTab>('pending_accept');
  const [keyword, setKeyword] = useState('');
  const [filterPath, setFilterPath] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [outboundId, setOutboundId] = useState<string | null>(null);
  const [demandId, setDemandId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  /** 行内展开的包裹明细（仅内部包裹标识） */
  const [expanded, setExpanded] = useState<string | null>(null);

  /** 自营订单 → 分组（一履约单一行；多包裹合并展示） */
  const groups = useMemo(() => orders
    .filter((o) => !filterPath || (o.salesPath ?? 'direct') === filterPath)
    .map((o) => buildFulfillGroup(o, posOf(o), returns)), [orders, purchaseDocs, filterPath, returns]);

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
    <>
      <ContentHeader title="自营订单" breadcrumbs={['销售', '自营履约', '自营订单']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          自营订单由履约单分发选择「自营」后进入本页，先<strong>待接单</strong>（与合作商工作台同口径）→ <strong>接单</strong>后进入已接单（待发货）。
          已接单订单有两个操作：<strong>出库发货</strong>（选仓选商品 → 生成销售出库单，由「仓储 → 销售出库」拣货出库并填物流，完成后自动回写已发货数量）、
          <strong>以销定采</strong>（选商品数量 + 是否允许直发 → 生成采购申请，由采购确定供货方与直发 / 入库数量）。
          列表按<strong>履约单号</strong>唯一（一履约单一行），一张履约单最多 1 条发货记录、可含多个内部包裹（不生成对外发货单号）。
          部分发货时发出部分按方案 A 取同 m 下下一个未用 n 生成新履约单，未发剩余保留原履约单号。
          <strong>已取消</strong>＝下单人在订单还未开始发货时取消；<strong>已退货</strong>＝下单人在订单已经开始运输时发起退货（管理后台在「销售退货」发起）。
        </div>

        {notice && (
          <div style={{ marginBottom: 'var(--space-3)', padding: 'var(--space-2) var(--space-3)', background: '#E8F5E9', color: '#01795D', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)' }}>{notice}</div>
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

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <input
            className="filter-input"
            placeholder="搜索履约单号 / 销售单号 / 客户 / 收货人 / 包裹号 / 快递单号..."
            value={keyword}
            onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
            style={{ width: 380 }}
          />
          <select className="filter-select" value={filterPath} onChange={(e) => { setFilterPath(e.target.value); setPage(1); }}>
            <option value="">全部销售路径</option>
            <option value="direct">直接销售</option>
            <option value="via_platform">经平台销售</option>
          </select>
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
            共 {matchedGroups.length} 张履约单 · 当前筛选 {filtered.length} 张 · 金额 {money(matchedGroups.reduce((s, g) => s + g.order.totalAmount, 0))}
          </span>
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            headers={['序号', '销售履约单号', '销售路径', '配送方式', '客户', '商品', '金额', '已发货', '状态', '收货地区', '包裹物流', '录入时间', '操作']}
            rows={paged.map((r, idx) => {
              const o = r.order;
              const g = groupOf(r);
              const lg = ledgerOf(o);
              const meta = ROW_STATUS_META[r.status];
              const isVia = o.salesPath === 'via_platform';
              /* 待发货剩余行：仍可继续安排（接单后）；待接单行只能接单 */
              const isStay = r.rowKind === 'stay';
              const canArrange = isStay && r.status === 'accepted' && lg.allocatable > 0;
              const canAccept = isStay && r.status === 'pending_accept';
              const progress = {
                ordered: g.orderedQty,
                shipped: g.shippedQty,
                fullyShipped: g.remainingQty === 0,
                packages: g.packages,
                delivered: g.packages.filter((p) => p.status !== 'shipped').length,
                confirmed: g.packages.filter((p) => p.status === 'confirmed').length,
              };
              /* 副标签：已接单剩余行显示进度 / 待办；待接单行显示待办；已取消 / 已退货行不显示待发提示 */
              const subLabel = !isStay
                ? `${r.shipment?.source ?? ''} ${r.shipment?.logisticsCompany ?? ''}`.trim()
                : r.status === 'accepted'
                  ? (progressLabelOf(progress, stageOfOrder(o)) || acceptedSub(lg))
                  : r.status === 'pending_accept'
                    ? (lg.pendingOutbound > 0 ? `待出库 ${lg.pendingOutbound}` : '等待自营接单')
                    : '';
              const rest = [lg.pendingOutbound > 0 ? `待出库 ${lg.pendingOutbound}` : '', lg.purchasing > 0 ? `采购中 ${lg.purchasing}` : '']
                .filter(Boolean).join(' · ');
              return [
                <span key="no" className="mono cell-muted">{(page - 1) * pageSize + idx + 1}</span>,
                <span key="c" className="cell-mono-emph" style={{ whiteSpace: 'nowrap' }}>
                  {r.fulfillmentCode}
                  {o.parentCode && <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>母单 {o.parentCode}</span>}
                  <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                    {r.status === 'pending_accept' ? '待接单（未发货）' : r.status === 'accepted' ? `待发剩余 ${r.remainingQty} 件` : `共 ${r.orderedQty} 件`}
                  </span>
                </span>,
                <span key="sp">{isVia
                  ? <><span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: '#E3F2FD', color: '#0F64B5', whiteSpace: 'nowrap' }}>经平台销售</span><span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: '#0F64B5' }}>{o.platformCustomerName ?? '—'}</span></>
                  : <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: '#E8F5E9', color: '#2E7D32', whiteSpace: 'nowrap' }}>直接销售</span>}</span>,
                <span key="dm" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{DELIVERY_MODE_LABELS[o.deliveryMode ?? 'direct']}</span>,
                <span key="cu" className="cell-emph">
                  {o.customerName}
                  <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{o.customerType}</span>
                </span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{productDisplayName(o.items[0].productName, o.items[0].productId)}{o.items.length > 1 ? ` 等${o.items.length}种` : ''} · 共{g.orderedQty}件</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-semibold)' }}>{money(o.totalAmount)}</span>,
                <span key="sh">
                  <span className="mono" style={{ fontWeight: 500, color: g.remainingQty === 0 ? '#01795D' : g.shippedQty > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>
                    {g.shippedQty} / {g.orderedQty}
                  </span>
                  <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}>
                    {g.remainingQty === 0 ? '已全部发出' : (rest || `未安排 ${lg.allocatable}`)}
                  </span>
                </span>,
                <span key="st">
                  {pill(meta.bg, meta.color, meta.label)}
                  {subLabel && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)', marginTop: 2, whiteSpace: 'nowrap' }}>{subLabel}</span>}
                </span>,
                <span key="rg" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.customerRegion || '—'}</span>,
                <span key="lg" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>
                  {g.packages.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setExpanded((cur) => (cur === r.key ? null : r.key))}
                      style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', textAlign: 'left', color: 'inherit', font: 'inherit' }}
                      title="展开 / 收起包裹明细（内部包裹标识）"
                    >
                      <span style={{ display: 'block' }}>{g.packages[0].source} · {g.packages[0].logisticsCompany}</span>
                      <span className="mono" style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-module-current-base)' }}>
                        {g.packages[0].trackingNo}
                        {g.packages.length > 1 ? ` 等 ${g.packages.length} 个包裹` : ''} {expanded === r.key ? '▴' : '▾'}
                      </span>
                    </button>
                  ) : '—'}
                </span>,
                <span key="t" className="mono cell-muted" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.entryTime.slice(0, 10)}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  {canAccept && <Button size="sm" onClick={() => { setNotice(''); const res = useOrderFlowStore.getState().acceptSelfOrder(o.id); setNotice(res.msg); }}>接单</Button>}
                  {canArrange && <Button size="sm" variant="ghost" onClick={() => { setNotice(''); setDemandId(o.id); }}>以销定采</Button>}
                  {canArrange && <Button size="sm" onClick={() => { setNotice(''); setOutboundId(o.id); }}>出库发货</Button>}
                  {g.packages.some((p) => p.status === 'shipped') && (
                    <Button size="sm" variant="ghost" onClick={() => deliverAllPackages(o, g)}>妥投</Button>
                  )}
                  {g.packages.some((p) => p.status === 'delivered') && (
                    <Button size="sm" variant="ghost" onClick={() => confirmAllPackages(o, g)}>确认收货</Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setSelectedId(o.id)}>查看</Button>
                </div>,
              ];
            })}
            expandedRows={paged.map((r) => (expanded === r.key ? (
              <div style={{ padding: 'var(--space-3) var(--space-4)' }}>
                <ShipmentRecordsTable
                  packages={groupOf(r).packages}
                  onDeliver={(pid) => deliverAllPackages(r.order, groupOf(r), pid)}
                  onConfirm={(pid) => confirmAllPackages(r.order, groupOf(r), pid)}
                />
              </div>
            ) : null))}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              暂无自营订单（管理后台「履约单分发」转自营后进入此处）
            </div>
          )}
        </Card>

        {filtered.length > 0 && (
          <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="条记录" />
        )}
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
      {dialogOrder && demandId && (
        <SelfDemandDialog
          order={dialogOrder}
          ledger={ledgerOf(dialogOrder)}
          onClose={() => setDemandId(null)}
          onDone={(msg) => { setDemandId(null); setNotice(msg); }}
        />
      )}
    </>
  );
}

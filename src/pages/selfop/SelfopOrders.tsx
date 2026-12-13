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
import SelfOrderDetailDrawer from '../../components/selfop/SelfOrderDetailDrawer';
import SelfOutboundDialog from '../../components/selfop/SelfOutboundDialog';
import SelfDemandDialog from '../../components/selfop/SelfDemandDialog';
import { selfStageOf, acceptedSub, STAGE_META, type SelfStage } from '../../components/selfop/selfStage';
import { buildSelfLedger } from '../../utils/selfLedger';
import { shipProgressOf, progressLabelOf } from '../../utils/shipmentProgress';
import { stageOfOrder } from '../../utils/fulfillment';
import { useSelfOrders } from './selfopShared';
import type { ExternalOrder } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/** 自营履约 · 自营订单：订单进自营即已接单（出库发货 / 以销定采两条并行操作） */
export default function SelfopOrders() {
  const orders = useSelfOrders();
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const outbounds = useInventoryStore((s) => s.outbounds);

  const posOf = (o: ExternalOrder) => purchaseDocs.filter((d) => d.childOrderId === o.id || d.orderId === o.id);
  const ledgerOf = (o: ExternalOrder) => buildSelfLedger({ order: o, outbounds, applications, docs: purchaseDocs });
  const stageOf = (o: ExternalOrder): SelfStage => {
    const lg = ledgerOf(o);
    return selfStageOf(o, posOf(o), { shipped: lg.shipped, ordered: lg.ordered });
  };

  const [tab, setTab] = useState<SelfStage | ''>('');
  const [keyword, setKeyword] = useState('');
  const [filterPath, setFilterPath] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [outboundId, setOutboundId] = useState<string | null>(null);
  const [demandId, setDemandId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  /** 行内展开的发货记录（按订单编号） */
  const [expanded, setExpanded] = useState<string | null>(null);

  const inTab = (o: ExternalOrder, k: SelfStage | '') => (k === '' ? true : stageOf(o) === k);
  const countOf = (k: SelfStage | '') => (k === '' ? orders.length : orders.filter((o) => inTab(o, k)).length);

  const filtered = useMemo(() => orders.filter((o) => {
    if (tab && !inTab(o, tab)) return false;
    if (filterPath && (o.salesPath ?? 'direct') !== filterPath) return false;
    const kw = keyword.trim();
    if (kw && !o.code.includes(kw) && !(o.externalOrderNo ?? '').includes(kw)
      && !o.customerName.includes(kw) && !o.receiver.includes(kw)) return false;
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [orders, tab, filterPath, keyword, purchaseDocs, applications, outbounds]);

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  const dialogOrder = [...orders].find((o) => o.id === (outboundId ?? demandId)) ?? null;

  return (
    <>
      <ContentHeader title="自营订单" breadcrumbs={['销售', '自营履约', '自营订单']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          自营订单由履约单分发选择「自营」后进入本页，<strong>来单即接单</strong>（已接单 = 待发货）。
          已接单订单有两个操作：<strong>出库发货</strong>（选仓选商品 → 生成销售出库单，由「仓储 → 销售出库」拣货出库并填物流，完成后自动回写已发货数量）、
          <strong>以销定采</strong>（选商品数量 + 是否允许直发 → 生成采购申请，由采购确定供货方与直发 / 入库数量）。
          一个订单可多次部分发货，未发完的订单主状态保持「待发货」；发货后点击「物流」列可展开查看每个发货单，并按发货单确认收货。
        </div>

        {notice && (
          <div style={{ marginBottom: 'var(--space-3)', padding: 'var(--space-2) var(--space-3)', background: '#E8F5E9', color: '#01795D', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)' }}>{notice}</div>
        )}

        {/* 状态阶段 Tab */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['', '全部'], ['accepted', '待发货'], ['shipping', '运输中'], ['transit', '待确收'], ['confirmed', '已确收'], ['cancelled', '已取消']] as const).map(([k, label]) => (
            <button key={k || 'all'} className={`tab-card-simple${tab === k ? ' active' : ''}`} style={{ transition: 'none' }} onClick={() => { setTab(k as typeof tab); setPage(1); }}>
              {label}
              <span className="tab-card-simple-count">{countOf(k as SelfStage | '')} 单</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <input
            className="filter-input"
            placeholder="搜索销售单编号、平台单号、客户、收货人..."
            value={keyword}
            onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
            style={{ width: 300 }}
          />
          <select className="filter-select" value={filterPath} onChange={(e) => { setFilterPath(e.target.value); setPage(1); }}>
            <option value="">全部销售路径</option>
            <option value="direct">直接销售</option>
            <option value="via_platform">经平台销售</option>
          </select>
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
            共 {filtered.length} 单 · 金额 {money(filtered.reduce((s, o) => s + o.totalAmount, 0))}
          </span>
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            headers={['序号', '销售单编号', '销售路径', '客户', '商品', '金额', '已发货', '状态', '收货地区', '物流', '录入时间', '操作']}
            rows={paged.map((o, idx) => {
              const lg = ledgerOf(o);
              const pos = posOf(o);
              const st = selfStageOf(o, pos, { shipped: lg.shipped, ordered: lg.ordered });
              const meta = STAGE_META[st];
              const progress = shipProgressOf(o, pos);
              const isVia = o.salesPath === 'via_platform';
              const canArrange = st === 'accepted' && lg.allocatable > 0;
              /* 副标签：部分发货 / 部分妥投 / 部分确收；没有「部分」时显示待办提示 */
              const subLabel = progressLabelOf(progress, stageOfOrder(o)) || (st === 'accepted' ? acceptedSub(lg) : '');
              const rest = [lg.pendingOutbound > 0 ? `待出库 ${lg.pendingOutbound}` : '', lg.purchasing > 0 ? `采购中 ${lg.purchasing}` : '']
                .filter(Boolean).join(' · ');
              return [
                <span key="no" className="mono cell-muted">{(page - 1) * pageSize + idx + 1}</span>,
                <span key="c" className="cell-mono-emph" style={{ whiteSpace: 'nowrap' }}>
                  {o.code}
                  {o.parentCode && <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>母单 {o.parentCode}</span>}
                </span>,
                <span key="sp">{isVia
                  ? <><span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: '#E3F2FD', color: '#0F64B5', whiteSpace: 'nowrap' }}>经平台销售</span><span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: '#0F64B5' }}>{o.platformCustomerName ?? '—'}</span></>
                  : <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: '#E8F5E9', color: '#2E7D32', whiteSpace: 'nowrap' }}>直接销售</span>}</span>,
                <span key="cu" className="cell-emph">
                  {o.customerName}
                  <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{o.customerType}</span>
                </span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.items[0].productName}{o.items.length > 1 ? ` 等${o.items.length}种` : ''} · 共{lg.ordered}件</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-semibold)' }}>{money(o.totalAmount)}</span>,
                <span key="sh">
                  <span className="mono" style={{ fontWeight: 500, color: progress.fullyShipped ? '#01795D' : lg.shipped > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>
                    {lg.shipped} / {lg.ordered}
                  </span>
                  <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}>
                    {progress.fullyShipped ? '已全部发出' : (rest || `未安排 ${lg.allocatable}`)}
                  </span>
                </span>,
                <span key="st">
                  {pill(meta.bg, meta.color, meta.label)}
                  {subLabel && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)', marginTop: 2, whiteSpace: 'nowrap' }}>{subLabel}</span>}
                </span>,
                <span key="rg" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.customerRegion || '—'}</span>,
                <span key="lg" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>
                  {progress.packages.length > 0 ? (
                    <button
                      type="button"
                      className="mono"
                      onClick={() => setExpanded((cur) => (cur === o.code ? null : o.code))}
                      style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: 'var(--color-module-current-base)', font: 'inherit', textDecoration: 'underline', textDecorationStyle: 'dotted' }}
                      title="展开 / 收起发货单"
                    >
                      {progress.packages.length} 个发货单 · {progress.delivered} 妥投 {expanded === o.code ? '▴' : '▾'}
                    </button>
                  ) : '—'}
                </span>,
                <span key="t" className="mono cell-muted" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.entryTime.slice(0, 10)}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  {canArrange && <Button size="sm" variant="ghost" onClick={() => { setNotice(''); setDemandId(o.id); }}>以销定采</Button>}
                  {canArrange && <Button size="sm" onClick={() => { setNotice(''); setOutboundId(o.id); }}>出库发货</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setSelectedId(o.id)}>查看</Button>
                </div>,
              ];
            })}
            expandedRows={paged.map((o) => (expanded === o.code ? (
              <div style={{ padding: 'var(--space-3) var(--space-4)' }}>
                <ShipmentRecordsTable
                  packages={shipProgressOf(o, posOf(o)).packages}
                  onDeliver={(pid) => useOrderFlowStore.getState().deliverSelfShipment(o.id, pid)}
                  onConfirm={(pid) => useOrderFlowStore.getState().confirmShipment(o.id, pid)}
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
          <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="张自营订单" />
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

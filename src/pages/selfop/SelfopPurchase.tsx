import { useMemo, useState } from 'react';
import { PageHead } from '../partner/PartnerUI';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import SelfOrderDetailDrawer from '../../components/selfop/SelfOrderDetailDrawer';
import { isSelfOrder } from './selfopShared';
import { productDisplayName } from '../../utils/productSpec';
import { PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

const pill = (text: string, bg: string, color: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/** 自营工作台 · 采购 › 采购进度：自营订单发起的采购申请 / 采购单只读跟踪 */
export default function SelfopPurchase() {
  const orders = useOrderFlowStore((s) => s.orders);
  const docs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [poPage, setPoPage] = useState(1);
  const [poPageSize, setPoPageSize] = useState(10);

  const selfOrders = useMemo(() => orders.filter(isSelfOrder), [orders]);
  const selfOrderIds = useMemo(() => new Set(selfOrders.map((o) => o.id)), [selfOrders]);
  const poList = useMemo(() => docs.filter((d) => {
    if (d.source !== 'self' && d.type !== 'sales') return false;
    return (d.childOrderId && selfOrderIds.has(d.childOrderId)) || (d.orderId && selfOrderIds.has(d.orderId));
  }), [docs, selfOrderIds]);
  const orderOf = (childOrderId?: string, orderId?: string) => selfOrders.find((o) => o.id === (childOrderId || orderId));
  /** 自营订单发起的采购申请（以销定采） */
  const appList = useMemo(
    () => applications.filter((a) => a.kind === 'sales' && a.orderId && selfOrderIds.has(a.orderId)),
    [applications, selfOrderIds],
  );
  const pagedApps = useMemo(
    () => appList.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [appList, currentPage, pageSize],
  );
  const pagedPos = useMemo(
    () => poList.slice((poPage - 1) * poPageSize, poPage * poPageSize),
    [poList, poPage, poPageSize],
  );

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="自营工作台 · 采购"
        title="采购进度"
        desc={<>自营订单发起以销定采后生成的采购申请与采购单（共 {appList.length} 张申请 / {poList.length} 张采购单，供货方仅限品牌商 / 供应商）：确认 → 登记发货 → 入仓 / 直发；直发自动回写订单已发货数量，入库到货后回自营订单「出库发货」。以销定采申请转采购单请到「采购申请」，采购单执行与到货处理请到「采购订单」「采购收货」「直发确认」。</>}
      />
      <div className="pk-panel" style={{ marginBottom: 'var(--space-4)' }}>
        <div className="pk-panel-head">
          <div className="pk-panel-title">采购申请（以销定采 · {appList.length} 张）</div>
        </div>
        <div className="pk-panel-body" style={{ paddingTop: 2 }}>
        <div className="pk-table-panel" style={{ margin: 0 }}>
        <Table
          headers={['采购申请', '关联销售订单', '允许直发', '商品 / 数量', '期望到货', '状态', '已转采购单', '操作']}
          rows={pagedApps.map((a) => {
            const o = a.orderId ? orderOf(a.orderId) : undefined;
            return [
              <span key="c" className="cell-mono-emph">{a.code}</span>,
              <span key="so" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{a.orderCode ?? '—'}</span>,
              <span key="ad" style={{ fontSize: 'var(--text-sm)', color: (a.allowDirect ?? true) ? '#01795D' : '#B26A00' }}>{(a.allowDirect ?? true) ? '允许' : '仅入库'}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{a.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
              <span key="e" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{a.expectedDate ?? '—'}</span>,
              <span key="st">{pill(a.status === 'pending' ? '待下单' : a.status === 'ordered' ? '已转采购单' : '已取消',
                a.status === 'pending' ? '#FBF3E2' : a.status === 'ordered' ? '#E8F5E9' : '#F5F5F5',
                a.status === 'pending' ? '#9A7A1C' : a.status === 'ordered' ? '#01795D' : '#9E9E9E')}</span>,
              <span key="dc" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{a.docCode ?? '—'}</span>,
              <div key="act" className="row-actions">
                {o && <Button size="sm" variant="ghost" onClick={() => setSelectedId(o.id)}>去订单</Button>}
              </div>,
            ];
          })}
        />
        {appList.length === 0 && <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--color-neutral-400)' }}>暂无自营以销定采申请（在自营订单「以销定采」提交后生成）</div>}
        </div>
        <Pagination total={appList.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="张申请" />
        </div>
      </div>

      <div className="pk-panel">
        <div className="pk-panel-head">
          <div className="pk-panel-title">采购单（{poList.length} 张）</div>
        </div>
        <div className="pk-panel-body" style={{ paddingTop: 2 }}>
        <div className="pk-table-panel" style={{ margin: 0 }}>
        <Table
          headers={['采购单号', '关联销售订单', '供货方', '类型', '商品(已发/量)', '采购金额', '确认', '执行', '发货单', '操作']}
          rows={pagedPos.map((d) => {
            const o = orderOf(d.childOrderId, d.orderId);
            return [
              <span key="c" className="cell-mono-emph">{d.code}</span>,
              <span key="so" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{d.childOrderCode}</span>,
              <span key="s" className="cell-emph">{d.supplierName}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_BUSINESS_TYPE_LABELS[purchaseBusinessTypeOf(d)]}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>
                {productDisplayName(d.items[0]?.productName, d.items[0]?.productId)}{d.items.length > 1 ? ` 等${d.items.length}种` : ''}
                <span className="mono">（{d.items.reduce((s, it) => s + it.shippedQty, 0)}/{d.items.reduce((s, it) => s + it.quantity, 0)}）</span>
              </span>,
              <span key="a" className="mono">{money(d.amount)}</span>,
              <span key="ct">{pill(PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending'], '#EDF3FB', '#1D64B0')}</span>,
              <span key="et">{pill(PURCHASE_EXEC_LABELS[d.execStatus ?? 'pending_ship'], '#E1F5FE', '#0277BD')}</span>,
              <span key="sh" className="mono">{(d.shipments ?? []).length}</span>,
              <div key="act" className="row-actions">
                {o && <Button size="sm" variant="ghost" onClick={() => setSelectedId(o.id)}>去订单</Button>}
              </div>,
            ];
          })}
        />
        {poList.length === 0 && <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--color-neutral-400)' }}>暂无以销定采采购单（在本工作台「采购申请」或管理后台「采购 › 采购申请」生成采购单后显示）</div>}
        </div>
        <Pagination total={poList.length} page={poPage} pageSize={poPageSize} onPage={setPoPage} onPageSize={setPoPageSize} label="张采购单" />
        </div>
      </div>

      {selectedId && <SelfOrderDetailDrawer orderId={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

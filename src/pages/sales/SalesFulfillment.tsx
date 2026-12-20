import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Pagination from '../../components/common/Pagination';
import Button from '../../components/common/Button';
import DetailDrawer from '../../components/common/DetailDrawer';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { usePriceStore } from '../../stores/priceStore';
import { useSettlementStore, statementOfOrder } from '../../stores/settlementStore';
import { useReturnStore } from '../../stores/returnStore';
import { SalesOrderDetailTabs, LogisticsTrailDialog, logisticsViewOf, type LogisticsView } from './SalesOrderDetail';
import { CUSTOMER_COL_WIDTH, PARTNER_COL_WIDTH } from './SalesOrders';
import TakebackDialog from '../../components/business/TakebackDialog';
import { EXTERNAL_PLATFORM_LABELS, EXTERNAL_CHANNEL_LABELS, SOURCE_TAG_LABELS, platformLabelOf } from '../../data/externalOrders';
import { regionTextOf } from '../../data/regions';
import { buildFamilies, familyStatesOf, orderProgressOf, FAMILY_STATE_COLORS, isAggregateMother } from '../../utils/salesOrderFamily';
import {
  buildFulfillGroups, flattenFulfillGroups, groupMatchesKeyword,
  ROW_STATUS_META, type FulfillRow,
} from '../../utils/fulfillmentRows';
import type { ExternalOrder } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

/** 列内容最小宽度：客户列、履约主体列同销售单列表 */
const COL_MIN_WIDTHS = { 客户: CUSTOMER_COL_WIDTH, 履约主体: PARTNER_COL_WIDTH };

/** 辅色实心小按钮（同履约单分发列表的「取回」）：列表操作列的 取回 / 确认收货 */
const SECONDARY_BTN: CSSProperties = { background: 'var(--color-module-current-secondary)', borderColor: 'var(--color-module-current-secondary)', color: '#fff' };

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

const statePill = (text: string) => {
  const c = (FAMILY_STATE_COLORS as Record<string, { bg: string; color: string }>)[text] ?? { bg: '#F5F5F5', color: '#9E9E9E' };
  return pill(c.bg, c.color, text);
};

/** 行状态药丸（一履约单一行，多包裹综合状态） */
const rowPill = (r: FulfillRow) => {
  const m = ROW_STATUS_META[r.status];
  return pill(m.bg, m.color, m.label);
};

/** 履约状态 TAB（按行状态筛选：一张履约单可同时出现在运输中 / 已妥投 等不同 TAB 下）；已取消 / 已退货合并为一个页签，列表内状态各展示各的；默认选中待接单 */
const FULFILL_CHAIN = ['待接单', '已接单', '运输中', '已妥投', '已确收', '已取消/退货'] as const;
const TAB_OF_STATUS: Record<string, string> = {
  pending_accept: '待接单', accepted: '已接单', shipped: '运输中', delivered: '已妥投', confirmed: '已确收',
  cancelled: '已取消/退货', returned: '已取消/退货',
};

/** 履约单履约：一履约单一行（履约单 : 发货记录 = 1 : 0..1；履约单 : 包裹 = 1 : N），按履约单状态筛选 */
export default function SalesFulfillment() {
  const orders = useOrderFlowStore((s) => s.orders);
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const returns = useReturnStore((s) => s.returns);
  const products = usePriceStore((s) => s.products);
  const [tab, setTab] = useState<string>('待接单');
  /** 列表分页：每页条数（10/20/50，右下角下拉）与当前页 */
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  /** 履约单详情抽屉（右侧拉出，样式同销售单列表详情） */
  const [view, setView] = useState<{ root: string; child?: string } | null>(null);
  const salesStatements = useSettlementStore((s) => s.salesStatements);
  const families = useMemo(() => buildFamilies(orders), [orders]);
  /** 关键字：支持输入履约单号精准查询该履约单下全部关联记录 */
  const [keyword, setKeyword] = useState('');
  /** 待接单取回弹窗 */
  const [recallOf, setRecallOf] = useState<ExternalOrder | null>(null);
  /** 操作结果提示（取回 / 确认收货） */
  const [actionMsg, setActionMsg] = useState('');
  /** 确认收货弹窗（已妥投履约单，人工确认后全部已妥投包裹 → 已确收） */
  const [confirming, setConfirming] = useState<FulfillRow | null>(null);
  /** 物流跟踪弹窗（点击列表包裹物流列） */
  const [logView, setLogView] = useState<LogisticsView | null>(null);

  /** 品牌/数量：本单商品去重品牌数 + 商品总数量（与履约单分发列表同口径） */
  const brandQtyOf = (o: ExternalOrder) => {
    const brands = new Set(o.items.map((it) => products.find((p) => p.id === it.productId)?.brand
      ?? products.find((p) => p.name === it.productName)?.brand ?? '其他'));
    const qty = o.items.reduce((s, it) => s + it.quantity, 0);
    return `${brands.size}种/${qty}份`;
  };

  /** 履约单 → 分组（已在结算单中的履约单抽离到「履约单结算」阶段） */
  const groups = useMemo(() => {
    const list = orders
      // 履约环节含已分发及已取消的订单（未分发 / 待分发 / 比单中留在销售单处理 / 履约单分发）
      .filter((o) => !['unprocessed', 'pending', 'comparing'].includes(o.processStatus))
      // 已纳入销售结算单的履约单抽离到「履约单结算」阶段，不在履约列表展示
      .filter((o) => !statementOfOrder(salesStatements, o.id))
      // 已拆单且不再承担履约的母销售单只作聚合（部分转出后原单仍有履约身份，保留展示）
      .filter((o) => !!o.parentCode || !isAggregateMother(o, orders));
    const withIdx = list
      .slice()
      .sort((a, b) => b.entryTime.localeCompare(a.entryTime));
    return buildFulfillGroups(withIdx, purchaseDocs, returns);
  }, [orders, purchaseDocs, salesStatements, returns]);

  /** 关键字过滤（命中履约单号 / 销售单号时该履约单全部记录保留） */
  const matchedGroups = useMemo(() => {
    const kw = keyword.trim();
    if (!kw) return groups;
    return groups.filter((g) => groupMatchesKeyword(g, kw));
  }, [groups, keyword]);

  /** 平铺行：一履约单一行 */
  const rows = useMemo(() => flattenFulfillGroups(matchedGroups), [matchedGroups]);

  const inTab = (r: FulfillRow) => tab === '' || TAB_OF_STATUS[r.status] === tab;
  const filtered = useMemo(() => rows.filter(inTab), [rows, tab]);
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => { setPage(1); }, [tab, pageSize, keyword]);
  const countOf = (k: string) => (k === '' ? rows.length : rows.filter((r) => TAB_OF_STATUS[r.status] === k).length);

  return (
    <>
      <ContentHeader title="履约单履约" breadcrumbs={['销售', '销售单管理', '履约单履约']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          按<strong>销售履约单号</strong>唯一维度跟踪履约进度（履约单号格式 <span className="mono">母销售单号-LYm[n]</span>，采用 35 进制字符序，不回收不回绕）：
          待接单 → 已接单 → 运输中 / 已妥投 → 已确收，并记录<strong>来单 / 接单 / 发货 / 妥投 / 确收</strong>五个时间节点。
          <strong>已取消</strong>＝下单人在订单还未开始发货时取消；<strong>已退货</strong>＝下单人在订单已经开始运输时发起退货（仅生成退货单，不改变原履约单号）；
          「取回 / 退回」是履约方把分发到名下的订单退回管理后台重新分发，不属于取消或退货。
          一张履约单最多有 1 条发货记录、可含多个包裹（共享内部 shipmentId，不生成对外发货单号）；部分发货时发出部分取同 m 下下一个未用 n 生成新履约单，原履约单号保留给未发剩余。
        </div>

        {actionMsg && (
          <div style={{ marginBottom: 'var(--space-3)', padding: '10px 14px', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', background: '#E8F5E9', color: '#01795D' }}>{actionMsg}</div>
        )}

        <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <button className={`tab-card-simple${tab === '' ? ' active' : ''}`} style={{ transition: 'none' }} onClick={() => setTab('')}>
            全部<span className="tab-card-simple-count">{rows.length} 单</span>
          </button>
          {FULFILL_CHAIN.map((s) => (
            <button key={s} className={`tab-card-simple${tab === s ? ' active' : ''}`} style={{ transition: 'none' }} onClick={() => setTab(s)}>
              {s}
              <span className="tab-card-simple-count">{countOf(s)} 单</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <input
            className="filter-input"
            placeholder="输入履约单号 / 销售单号 / 客户 / 包裹号 / 快递单号..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 360 }}
          />
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
            共 {matchedGroups.length} 张履约单 · 当前筛选 {filtered.length} 张（一履约单一行）
          </span>
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            colMinWidths={COL_MIN_WIDTHS}
            headers={['序号', '销售履约单号', '订单来源', '销售路径', '客户', '履约主体', '收件人 / 地区', '品牌/数量', '金额', '订单进度', '履约状态', '包裹物流', '录入时间', '操作']}
            rows={paged.map((r, idx) => {
              const o = r.order;
              const g = matchedGroups.find((x) => x.key === r.groupKey)!;
              const pkg = r.shipment;
              return [
                <span key="no" className="mono cell-muted">{(page - 1) * pageSize + idx + 1}</span>,
                <span key="c" className="cell-mono-emph" style={{ whiteSpace: 'nowrap' }}>
                  {r.fulfillmentCode}
                  {o.externalOrderNo && (
                    <span className="mono" style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                      平台单号 {o.externalOrderNo}
                    </span>
                  )}
                  {r.rowKind === 'stay' && (r.status === 'pending_accept' || r.status === 'accepted') && (
                    <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                      {r.status === 'pending_accept' ? '待接单（未发货）' : `待发剩余 ${r.qty} 件`}
                    </span>
                  )}
                </span>,
                <span key="src">
                  {o.salesPath === 'via_platform'
                    ? (o.platformCustomerName ?? (o.platform ? EXTERNAL_PLATFORM_LABELS[o.platform] : '经平台销售'))
                    : '淡茶半盏'}
                  <span style={{ display: 'block' }}>{pill(
                    o.sourceChannel === 'push' ? '#F3E5F5' : '#E3F2FD',
                    o.sourceChannel === 'push' ? '#7B1FA2' : '#0F64B5',
                    EXTERNAL_CHANNEL_LABELS[o.sourceChannel],
                  )}</span>
                  {o.sourceTag && (
                    <span style={{ display: 'block', marginTop: 2 }}>{pill(
                      SOURCE_TAG_LABELS[o.sourceTag].bg,
                      SOURCE_TAG_LABELS[o.sourceTag].color,
                      SOURCE_TAG_LABELS[o.sourceTag].label,
                    )}</span>
                  )}
                </span>,
                <span key="sp">
                  {o.salesPath === 'via_platform'
                    ? pill('#E3F2FD', '#0F64B5', '经平台销售')
                    : pill('#E8F5E9', '#2E7D32', '直接销售')}
                </span>,
                <span key="cu" className="cell-emph">{o.customerName}</span>,
                <span key="pt" style={{ fontSize: 'var(--text-sm)' }}>{o.partnerName ?? (o.path === 'self' ? '淡茶半盏（自营）' : '—')}</span>,
                <span key="rcv" style={{ minWidth: 0 }}>
                  <span className="cell-emph" style={{ fontSize: 'var(--text-sm)', display: 'block' }}>{o.receiver}</span>
                  <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}>{regionTextOf(o.customerRegion, o.receiverAddress)}</span>
                </span>,
                <span key="bq" className="mono" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{brandQtyOf(o)}</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-semibold)' }}>{money(o.totalAmount)}</span>,
                <span key="pg" style={{ whiteSpace: 'nowrap' }}>{statePill(orderProgressOf(o))}</span>,
                <span key="fs" style={{ whiteSpace: 'nowrap' }}>{rowPill(r)}</span>,
                pkg
                  ? (pkg.logisticsCompany !== '—' && pkg.trackingNo !== '—'
                    ? <span
                        key="pkg"
                        style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap', color: 'var(--color-module-current-base)', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted' }}
                        title="点击查看物流详情"
                        onClick={() => setLogView(logisticsViewOf(o, {
                          company: pkg.logisticsCompany,
                          tracking: pkg.trackingNo,
                          status: pkg.status,
                          shippedAt: pkg.shippedAt,
                          warehouseName: pkg.kind === 'self' ? pkg.sourceName : undefined,
                          supplierName: pkg.kind === 'po' ? pkg.sourceName : undefined,
                        }))}
                      >
                        {pkg.logisticsCompany} <span className="mono">{pkg.trackingNo}</span>
                        {r.packages.length > 1 && <span style={{ color: 'var(--color-neutral-500)', marginLeft: 4 }}>等 {r.packages.length} 个包裹</span>}
                      </span>
                    : <span key="pkg" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}>—</span>)
                  : <span key="pkg" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}>
                      {g.packages.length > 0 ? `${g.packages.length} 个包裹 · ${g.packages.filter((x) => x.status !== 'shipped').length} 妥投` : '—'}
                    </span>,
                <span key="t" className="cell-muted" style={{ whiteSpace: 'nowrap' }}>{o.entryTime.slice(0, 10)}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  <Button size="sm" variant="ghost" onClick={() => setView({ root: g.salesCode, child: o.code })}>查看</Button>
                  {r.rowKind === 'stay' && (r.status === 'pending_accept' || r.status === 'accepted') && r.remainingQty > 0 && (
                    <Button size="sm" style={SECONDARY_BTN} onClick={() => { setRecallOf(o); setActionMsg(''); }}>取回</Button>
                  )}
                  {r.status === 'delivered' && (
                    <Button size="sm" style={SECONDARY_BTN} onClick={() => setConfirming(r)}>确认收货</Button>
                  )}
                </div>,
              ];
            })}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              暂无该阶段履约单。
            </div>
          )}
        </Card>

        {/* 列表分页（公共组件：下方页码数字 + 右下角每页条数下拉） */}
        <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="条" />
      </div>

      {/* 待接单取回弹窗（整体 / 部分两段式） */}
      <TakebackDialog
        order={recallOf}
        onClose={() => setRecallOf(null)}
        onDone={(m) => { setActionMsg(m); setTimeout(() => setActionMsg(''), 3600); }}
      />

      {/* 确认收货弹窗（已妥投履约单：人工确认后全部已妥投包裹 → 已确收） */}
      {confirming && (
        <div className="category-dialog-overlay" onClick={() => setConfirming(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 460 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>确认收货</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-4)', lineHeight: 1.7 }}>
              确认履约单 <strong className="mono">{confirming.fulfillmentCode}</strong>
              {confirming.packages.length > 0 ? <> 的 {confirming.packages.length} 个包裹（{confirming.qty} 件）</> : ''}
              （{confirming.order.customerName} · {money(confirming.order.totalAmount)}）已签收？
              确认后全部已妥投包裹变为<strong>已确收</strong>，履约单进入<strong>已确收</strong>。
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setConfirming(null)}>关闭</Button>
              <Button onClick={() => {
                const store = useOrderFlowStore.getState();
                const res = store.confirmReceipt(confirming.order.id);
                setConfirming(null);
                setActionMsg(res.msg);
                setTimeout(() => setActionMsg(''), 3600);
              }}>确认收货</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── 履约单详情抽屉（右侧拉出，展示样式与销售单列表详情一致） ── */}
      <DetailDrawer
        open={!!view}
        onClose={() => setView(null)}
        badge="XS"
        title={view?.root ?? ''}
        statusTag={(() => {
          const fam = families.find((f) => f.rootCode === view?.root);
          if (!fam) return null;
          const st = familyStatesOf(fam);
          return <>{statePill(st.orderStatus)}{statePill(st.distribute)}{statePill(st.fulfill)}{statePill(st.settle)}</>;
        })()}
        subtitle={(() => {
          const m = families.find((f) => f.rootCode === view?.root)?.mother;
          return m ? `${platformLabelOf(m)} · ${m.customerName}（${m.customerType}） · ${m.receiver} ${m.receiverPhone}` : '';
        })()}
        footer={
          <Button variant="ghost" onClick={() => setView(null)}>关闭</Button>
        }
      >
        {(() => {
          const fam = families.find((f) => f.rootCode === view?.root);
          if (!fam) return null;
          return (
            <SalesOrderDetailTabs
              key={`${fam.rootCode}-${view?.child ?? 'ful'}`}
              family={fam}
              poDocs={purchaseDocs}
              salesOrderCode={fam.rootCode}
              fulfillmentCode={view?.child}
              defaultTab={view?.child ? 'fulfillment' : 'fulfillment'}
            />
          );
        })()}
      </DetailDrawer>

      {/* 物流跟踪弹窗（点击列表「包裹物流」列的物流公司 / 单号） */}
      {logView && <LogisticsTrailDialog view={logView} onClose={() => setLogView(null)} />}
    </>
  );
}

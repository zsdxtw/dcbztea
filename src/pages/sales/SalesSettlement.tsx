/**
 * 销售 · 履约单结算（履约单维度结算进度视图）
 * 列字段与「履约单履约」保持一致（不含履约状态 / 包裹物流），履约状态相关列替换为：
 * 所属销售结算单、收款状态、开票状态。
 * 展示已纳入销售结算单的履约单（自「履约单分发 / 履约单履约」抽离进入本页）；
 * 新建销售结算单在「销售 → 销售结算」页（生成销售结算单弹窗）。
 * 也可作为「结算进度」嵌入自营工作台（embedded + selfOnly）：只看自营履约单、只读，并在列表上方给出结算汇总。
 */
import { useEffect, useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import DetailDrawer from '../../components/common/DetailDrawer';
import { useNavigate } from 'react-router-dom';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useSettlementStore, statementOfOrder } from '../../stores/settlementStore';
import SalesOrderInfoModal from '../../components/business/SalesOrderInfoModal';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { isSelfOrder } from '../selfop/selfopShared';
import { SalesOrderDetailTabs } from './SalesOrderDetail';
import { CUSTOMER_COL_WIDTH, PARTNER_COL_WIDTH } from './SalesOrders';
import { EXTERNAL_PLATFORM_LABELS, EXTERNAL_CHANNEL_LABELS, SOURCE_TAG_LABELS, platformLabelOf } from '../../data/externalOrders';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import { regionTextOf } from '../../data/regions';
import { buildFamilies, familyStatesOf, fulfillStateOf, orderProgressOf, receiveStateOf, invoiceStateOf, FAMILY_STATE_COLORS, fulfillmentUnitsOf } from '../../utils/salesOrderFamily';

const money = (n: number) => `¥${n.toLocaleString()}`;

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

const statePill = (text: string) => {
  const c = (FAMILY_STATE_COLORS as Record<string, { bg: string; color: string }>)[text] ?? { bg: '#F5F5F5', color: '#9E9E9E' };
  return pill(c.bg, c.color, text);
};

/** 销售履约单号：未拆分的销售单本身即履约单（母单虚拟 LY11）；拆分后取子履约单编号（与履约单履约列表同口径） */
const fulfillmentCodeOf = (o: { code: string; parentCode?: string }): string => fulfillmentNoOf(o.code, o.parentCode);
/** 销售单号：子履约单指向母销售单；未拆分时为自身 */
const salesOrderCodeOf = (o: { code: string; parentCode?: string }): string => o.parentCode ?? o.code;

/** 销售结算单阶段（对账中 / 结算中 / 已办结 / 有异议） */
function statementStage(s: { status: string } | undefined): string {
  if (!s) return '—';
  if (s.status === 'closed') return '已办结';
  if (s.status === 'disputed') return '有异议';
  if (s.status === 'confirmed') return '结算中';
  return '对账中';
}

interface Props {
  /** 嵌入自营工作台：终端页头、表格面板与结算汇总；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看自营履约单（自营工作台用） */
  selfOnly?: boolean;
}

export default function SalesSettlement({ embedded = false, selfOnly = false }: Props) {
  const navigate = useNavigate();
  const orders = useOrderFlowStore((s) => s.orders);
  const poDocs = usePurchaseStore((s) => s.docs);
  const statements = useSettlementStore((s) => s.salesStatements);
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const families = useMemo(() => buildFamilies(orders), [orders]);
  const [keyword, setKeyword] = useState('');
  /** 履约单详情抽屉（右侧拉出，样式同销售单列表详情） */
  const [view, setView] = useState<{ root: string; child?: string } | null>(null);
  const [linkOrderCode, setLinkOrderCode] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  /** 品类/数量：本单不同商品数 + 商品总数量（与履约单履约列表同口径） */
  const categoryQtyOf = (o: { items: { productId: string; productName: string; quantity: number }[] }) => {
    const kinds = new Set(o.items.map((it) => it.productId || it.productName)).size;
    const qty = o.items.reduce((s, it) => s + it.quantity, 0);
    return `${kinds}种/${qty}份`;
  };

  /** 履约单元：统一取 fulfillmentUnitsOf（子履约单 + 在履约中的母单虚拟 LY11），仅展示已纳入销售结算单的 */
  const units = useMemo(() => {
    return families
      .flatMap((f) => fulfillmentUnitsOf(f).map((u) => ({ o: u.underlying, rootCode: f.rootCode })))
      .filter(({ o }) => !['unprocessed', 'pending', 'comparing', 'cancelled'].includes(o.processStatus))
      .filter(({ o }) => !selfOnly || isSelfOrder(o))
      .filter(({ o }) => !!statementOfOrder(statements, o.id))
      .map(({ o, rootCode }) => {
        const pos = poDocs.filter((d) => d.childOrderId === o.id);
        const stmt = statementOfOrder(statements, o.id);
        return {
          order: o,
          rootCode,
          stmt,
          stage: statementStage(stmt),
          received: receiveStateOf(o, pos),
          invoiced: invoiceStateOf(o),
          progress: orderProgressOf(o, pos),
          fulfill: fulfillStateOf(o),
        };
      })
      .sort((a, b) => b.order.entryTime.localeCompare(a.order.entryTime));
  }, [families, statements, poDocs, selfOnly]);

  /** 自营工作台的结算汇总：已确收的自营履约单里，还没进结算单的（待对账）与已进结算单的（待收款 / 未开票） */
  const selfSummary = useMemo(() => {
    if (!selfOnly) return null;
    const confirmed = families
      .flatMap((f) => fulfillmentUnitsOf(f).map((u) => u.underlying))
      .filter((o) => isSelfOrder(o) && o.fulfillment?.stage === 'confirmed' && !['unprocessed', 'pending', 'comparing', 'cancelled'].includes(o.processStatus));
    const toReconcile = confirmed.filter((o) => !statementOfOrder(statements, o.id));
    const inStatement = confirmed.filter((o) => !!statementOfOrder(statements, o.id));
    return {
      toReconcile: toReconcile.length,
      toReconcileAmount: toReconcile.reduce((s, o) => s + o.totalAmount, 0),
      inStatement: inStatement.length,
      unpaid: inStatement.filter((o) => receiveStateOf(o, poDocs.filter((d) => d.childOrderId === o.id)) === '未收款').length,
      uninvoiced: inStatement.filter((o) => invoiceStateOf(o) === '未开票').length,
    };
  }, [families, statements, poDocs, selfOnly]);

  const filtered = useMemo(() => {
    const kw = keyword.trim();
    if (!kw) return units;
    return units.filter((u) => fulfillmentCodeOf(u.order).includes(kw) || u.order.customerName.includes(kw) || (u.stmt?.code ?? '').includes(kw));
  }, [units, keyword]);

  const paged = useMemo(() => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize), [filtered, currentPage, pageSize]);

  useEffect(() => {
    if (keyword) return;
  }, [keyword]);

  useEffect(() => { setCurrentPage(1); }, [keyword, pageSize]);

  const colMinWidths = { 销售履约单号: 168, 销售单号: 133, 客户: CUSTOMER_COL_WIDTH, 履约主体: PARTNER_COL_WIDTH, 所属销售结算单: 150, 收款状态: 90, 开票状态: 90, 订单进度: 90 };

  return (
    <>
      {!embedded && <ContentHeader title="履约单结算" breadcrumbs={['销售', '销售管理', '履约单结算']} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <>
            <PageHead
              eyebrow="自营工作台 · 结算"
              title="结算进度"
              desc={<>自营履约单的结算进度（只读）：客户确认收货后等待生成<strong>销售结算单</strong>，进入结算单后跟进<strong>收款、开票</strong>状态。生成结算单、确认对账、登记收款与开票都在管理后台「销售 › 销售结算」处理。</>}
            />
            {selfSummary && (
              <div className="pk-stats">
                <div className="pk-stat">
                  <div className="pk-stat-label">已确收待对账</div>
                  <div className="pk-stat-value">{selfSummary.toReconcile}<small>单</small></div>
                  <div className="pk-stat-sub">确认收货后等待生成结算单 · {money(selfSummary.toReconcileAmount)}</div>
                </div>
                <div className="pk-stat">
                  <div className="pk-stat-label">已进入结算</div>
                  <div className="pk-stat-value">{selfSummary.inStatement}<small>单</small></div>
                  <div className="pk-stat-sub">已纳入销售结算单</div>
                </div>
                <div className="pk-stat">
                  <div className="pk-stat-label">待收款</div>
                  <div className="pk-stat-value">{selfSummary.unpaid}<small>单</small></div>
                  <div className="pk-stat-sub">结算单内尚未收款</div>
                </div>
                <div className="pk-stat accent">
                  <div className="pk-stat-label">未开票</div>
                  <div className="pk-stat-value">{selfSummary.uninvoiced}<small>单</small></div>
                  <div className="pk-stat-sub">尚未登记开票</div>
                </div>
              </div>
            )}
          </>
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          展示<strong>已纳入销售结算单</strong>的履约单（自「履约单分发 / 履约单履约」抽离进入本页）：所属<strong>销售结算单</strong>（对账中 / 结算中 / 已办结）与
          <strong>收款、开票状态</strong>。新建销售结算单请在「销售 → 销售结算」页点击「生成销售结算单」。
        </div>
        )}

        {!embedded && (
          <div style={{ marginBottom: 'var(--space-3)', display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}>
            <input className="filter-input" placeholder="搜索履约单号、客户、结算单号..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 300 }} />
            <span style={{ marginLeft: 'auto', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              共 {units.length} 张履约单已进入结算阶段
            </span>
            <Button variant="ghost" onClick={() => navigate('/sales/sales-settlement-confirm')}>去销售结算 →</Button>
          </div>
        )}

        <PagePanel embedded={embedded}>
          {embedded && (
            <div className="pk-list-toolbar">
              <input className="filter-input" placeholder="搜索履约单号、客户、结算单号..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 300 }} />
              <span style={{ marginLeft: 'auto', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
                共 {units.length} 张{selfOnly ? '自营' : ''}履约单已进入结算阶段
              </span>
            </div>
          )}
          <Table
            colMinWidths={colMinWidths}
            headers={['序号', '销售履约单号', '销售单号', '订单来源', '销售路径', '客户', '履约主体', '收件人 / 地区', '品类/数量', '金额', '订单进度', '所属销售结算单', '收款状态', '开票状态', '录入时间', '操作']}
            rows={paged.map((u, idx) => {
              const o = u.order;
              return [
                <span key="no" className="mono cell-muted">{(currentPage - 1) * pageSize + idx + 1}</span>,
                <span key="c" className="cell-mono-emph" style={{ whiteSpace: 'nowrap' }}>{fulfillmentCodeOf(o)}<span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{o.externalOrderNo ?? '—'}</span></span>,
                <span
                  key="link"
                  className="mono"
                  style={{ fontSize: 'var(--text-sm)', color: 'var(--color-module-current-base)', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted', whiteSpace: 'nowrap' }}
                  title="点击查看销售单订单信息"
                  onClick={() => setLinkOrderCode(salesOrderCodeOf(o))}
                >
                  {salesOrderCodeOf(o)}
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
                <span key="bq" className="mono" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{categoryQtyOf(o)}</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-semibold)' }}>{money(o.totalAmount)}</span>,
                <span key="pg" style={{ whiteSpace: 'nowrap' }}>{statePill(u.progress)}</span>,
                <span key="stmt" className="mono" style={{ fontSize: 'var(--text-xs)', whiteSpace: 'nowrap' }}>
                  {u.stmt ? `${u.stmt.code}（${u.stage}）` : '—'}
                </span>,
                <span key="rc" style={{ whiteSpace: 'nowrap' }}>{statePill(u.received)}</span>,
                <span key="iv" style={{ whiteSpace: 'nowrap' }}>{statePill(u.invoiced)}</span>,
                <span key="t" className="cell-muted" style={{ whiteSpace: 'nowrap' }}>{o.entryTime.slice(0, 10)}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  <Button size="sm" variant="ghost" onClick={() => setView({ root: u.rootCode, child: o.code })}>查看</Button>
                </div>,
              ];
            })}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              暂无已纳入销售结算单的履约单（生成销售结算单后展示）。
            </div>
          )}
          <Pagination total={filtered.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="条" />
        </PagePanel>
      </div>
      <SalesOrderInfoModal code={linkOrderCode} onClose={() => setLinkOrderCode(null)} />

      {/* 履约单详情抽屉（右侧拉出，展示样式与销售单列表详情一致） */}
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
        footer={<Button variant="ghost" onClick={() => setView(null)}>关闭</Button>}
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
              defaultTab="fulfillment"
            />
          );
        })()}
      </DetailDrawer>
    </>
  );
}

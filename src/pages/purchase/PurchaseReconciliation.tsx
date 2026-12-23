/**
 * 采购 · 采购管理 · 采购对账结算（原「采购结算」与「采购单结算」合并）
 * 负责对账阶段：确认对账（合作商终端在线确认为主；未开终端的品牌商等由后台代确认）、登记异议、调整明细后再次确认。
 * 结算单带出结算金额、已预付、待付款；结算阶段（收票 / 付款 / 办结）在财务菜单，本页只读展示其进度。
 * 「采购单结算」视图：一张采购单从下单到付款的全程（结算状态六个值）。
 * 设计见 docs/销售单结算流程设计建议.md 第六节、9.1（阶段显性化）。
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { useSelfOrderIdSet } from '../selfop/selfopShared';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import StatusTag from '../../components/common/StatusTag';
import PurchaseStatementCreateDialog from '../../components/business/PurchaseStatementCreateDialog';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../../components/common/DetailDrawer';
import { usePurchaseStore, businessTypeLabelOf, prepaidOf } from '../../stores/purchaseStore';
import { useSettlementStore, purchasePaidOfPo, purchaseStatementOfPo } from '../../stores/settlementStore';
import { purchaseNetOf, purchaseInvoicedOf, purchasePaidOf, purchaseUnpaidOf, PURCHASE_SETTLE_LABELS } from '../../types';
import type { PurchaseStatement, PurchaseSettleStatus } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

const STATUS_LABELS: Record<PurchaseStatement['status'], string> = {
  pending: '待确认', confirmed: '已确认', disputed: '有异议', closed: '已办结',
};
const STATUS_VARIANT: Record<PurchaseStatement['status'], 'warning' | 'success' | 'error' | 'default'> = {
  pending: 'warning', confirmed: 'success', disputed: 'error', closed: 'default',
};
function stageOf(s: PurchaseStatement): '对账中' | '结算中' | '已办结' {
  if (s.status === 'closed') return '已办结';
  if (s.status === 'confirmed') return '结算中';
  return '对账中';
}

type DialogKind = 'dispute' | 'adjust' | null;

const PO_SETTLE_VARIANT: Record<PurchaseSettleStatus, 'success' | 'warning' | 'error' | 'info' | 'default'> = {
  none: 'default', pending_prepay: 'error', prepaid: 'info', pending_reconcile: 'warning', reconciling: 'info', settling: 'info', settled: 'success',
};

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联自营履约单的采购单与结算单（自营工作台用） */
  selfOnly?: boolean;
}

export default function PurchaseReconciliation({ embedded = false, selfOnly = false }: Props) {
  const allPoDocs = usePurchaseStore((s) => s.docs);
  const selfOrderIds = useSelfOrderIdSet();
  const poDocs = useMemo(
    () => (selfOnly ? allPoDocs.filter((d) => selfOrderIds.has(d.orderId ?? '') || selfOrderIds.has(d.childOrderId ?? '')) : allPoDocs),
    [allPoDocs, selfOnly, selfOrderIds],
  );
  const selfPoIds = useMemo(() => new Set(poDocs.map((d) => d.id)), [poDocs]);
  const allStatements = useSettlementStore((s) => s.purchaseStatements);
  /** 自营工作台只展示全部明细都属于自营采购单的结算单，避免带出非自营采购单金额 */
  const purchaseStatements = useMemo(
    () => (selfOnly ? allStatements.filter((s) => s.lines.length > 0 && s.lines.every((l) => selfPoIds.has(l.poId))) : allStatements),
    [allStatements, selfOnly, selfPoIds],
  );
  const store = useSettlementStore;
  const [msg, setMsg] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('view') === 'po' ? 'po' : 'stmt';
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [reason, setReason] = useState('');
  const [removeIds, setRemoveIds] = useState<string[]>([]);
  const [adjustAmount, setAdjustAmount] = useState('0');

  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 4500); };
  const run = (res: { ok: boolean; msg: string }) => { flash(res.msg); if (res.ok) setDialog(null); };

  /** 采购单结算进度（采购单结算视图） */
  const poRows = useMemo(() => poDocs.filter((d) => d.confirmStatus !== 'cancelled' && d.confirmStatus !== 'rejected').map((d) => {
    const stmt = purchaseStatementOfPo(purchaseStatements, d.id);
    const paid = purchasePaidOfPo(purchaseStatements, d.id);
    const prepaid = prepaidOf(d);
    return { po: d, stmt, paid, prepaid, payable: d.payableAmount ?? 0, unpaid: Math.max(0, (d.payableAmount ?? 0) - prepaid - paid), status: d.settleStatus ?? 'none' };
  }), [poDocs, purchaseStatements]);

  const filtered = useMemo(() => purchaseStatements.filter((s) => {
    if (status && s.status !== status) return false;
    const k = keyword.trim();
    if (k && !(s.code.includes(k) || s.supplierName.includes(k) || s.lines.some((l) => l.poCode.includes(k) || l.orderCode.includes(k)))) return false;
    return true;
  }), [purchaseStatements, status, keyword]);

  const current = selectedId ? purchaseStatements.find((s) => s.id === selectedId) ?? null : null;
  const openAdjust = (id: string) => { setSelectedId(id); setReason(''); setRemoveIds([]); setAdjustAmount('0'); setDialog('adjust'); };

  const statusPill = (s: PurchaseStatement) => <StatusTag variant={STATUS_VARIANT[s.status]} label={STATUS_LABELS[s.status]} />;

  return (
    <>
      {!embedded && <ContentHeader title="采购对账结算" breadcrumbs={['采购', '采购管理', '采购对账结算']} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 采购"
            title="采购对账结算"
            desc={<>只展示自营订单采购单对应的结算单与采购单结算进度：生成结算单、后台代确认、登记异议、调整明细、去付款；结算金额 = 已确认应付（自动带入已预付），待付款 = 结算金额 − 已预付 − 已付。</>}
          />
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          本页负责采购结算单的<strong>对账阶段</strong>：后台代确认、登记异议（<strong>未开立合作商终端的品牌商等合作商一律由后台代确认</strong>；
          有终端的合作商在终端「结算管理」在线确认或提出异议）。有异议的结算单可<strong>调整明细</strong>（移出采购单、修正金额）后再次确认。
          结算金额 = 纳入采购单的已确认应付，自动带入<strong>已预付</strong>；待付款 = 结算金额 − 已预付 − 本次已付。确认后金额锁定，<strong>结算阶段</strong>（收票、付款、办结）在财务菜单完成。
        </div>
        )}

        {msg && (
          <div style={{ marginBottom: 'var(--space-3)', padding: '10px 14px', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', background: '#E8F5E9', color: '#01795D' }}>{msg}</div>
        )}

        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: embedded ? 'var(--space-3)' : 'var(--space-4)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['stmt', '采购结算单'], ['po', '采购单结算']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${view === k ? ' active' : ''}`} onClick={() => setSearchParams(k === 'po' ? { view: 'po' } : {})}>{label}</button>
          ))}
          {!embedded && (
            <>
              <input className="filter-input" placeholder={view === 'po' ? '搜索采购单号、供货方...' : '搜索结算单号、合作商、采购单号、履约单号...'} value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 320 }} />
              <span style={{ marginLeft: 'auto' }} />
              {view === 'stmt' && <Button onClick={() => setCreateOpen(true)}>+ 生成采购结算单</Button>}
              {view === 'stmt' && (
                <select className="filter-select" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">全部状态</option>
                  {(Object.keys(STATUS_LABELS) as (keyof typeof STATUS_LABELS)[]).map((k) => <option key={k} value={k}>{STATUS_LABELS[k]}</option>)}
                </select>
              )}
            </>
          )}
        </div>

        <PurchaseStatementCreateDialog open={createOpen} onClose={() => setCreateOpen(false)} scopePoIds={selfOnly ? selfPoIds : undefined} />

      {/* ── 采购单结算视图：一张采购单从下单到付款的全程 ── */}
      {view === 'po' && (
        <PagePanel embedded={embedded}>
          {embedded && (
            <div className="pk-list-toolbar">
              <input className="filter-input" placeholder="搜索采购单号、供货方..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 320 }} />
              <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>共 {poRows.length} 张采购单</span>
            </div>
          )}
          <Table
            headers={['采购单号', '供货方', '采购类型', '结算状态', '已确认应付', '已预付', '已付', '未付', '所在结算单', '操作']}
            rows={poRows.filter((r) => !keyword.trim() || r.po.code.includes(keyword.trim()) || r.po.supplierName.includes(keyword.trim())).map((r) => [
              <span key="c" className="cell-mono-emph">{r.po.code}</span>,
              <span key="s" className="cell-emph">{r.po.supplierName}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{businessTypeLabelOf(r.po)}</span>,
              <StatusTag key="st" variant={PO_SETTLE_VARIANT[r.status]} label={PURCHASE_SETTLE_LABELS[r.status]} />,
              <span key="a" className="mono">{money(r.payable)}</span>,
              <span key="pp" className="mono">{r.prepaid > 0 ? money(r.prepaid) : '—'}</span>,
              <span key="pd" className="mono">{r.paid > 0 ? money(r.paid) : '—'}</span>,
              <span key="un" className="mono" style={{ color: r.unpaid > 0 ? '#B26A00' : 'var(--color-neutral-400)', fontWeight: r.unpaid > 0 ? 600 : 400 }}>{money(r.unpaid)}</span>,
              <span key="st2" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.stmt?.code ?? '—'}</span>,
              <div key="act" className="row-actions">
                {r.status === 'pending_prepay' && <Button size="sm" onClick={() => navigate(embedded ? '/selfop/purchase-payment' : '/finance/finance-purchase-payment')}>去付预付款</Button>}
                {r.status === 'settling' && r.unpaid > 0.001 && <Button size="sm" onClick={() => navigate(embedded ? '/selfop/purchase-payment' : '/finance/finance-purchase-payment')}>去付款</Button>}
                {r.status === 'reconciling' && r.stmt && <Button size="sm" variant="ghost" onClick={() => { setSearchParams({}); setSelectedId(r.stmt!.id); }}>查看结算单</Button>}
              </div>,
            ])}
          />
          {poRows.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无采购单</div>}
        </PagePanel>
      )}
        {view === 'stmt' && (
        <PagePanel embedded={embedded}>
          {embedded && (
            <div className="pk-list-toolbar">
              <input className="filter-input" placeholder="搜索结算单号、合作商、采购单号、履约单号..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 320 }} />
              <select className="filter-select" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">全部状态</option>
                {(Object.keys(STATUS_LABELS) as (keyof typeof STATUS_LABELS)[]).map((k) => <option key={k} value={k}>{STATUS_LABELS[k]}</option>)}
              </select>
              <div className="pk-list-toolbar-right">
                <Button onClick={() => setCreateOpen(true)}>+ 生成采购结算单</Button>
              </div>
            </div>
          )}
          <Table
            headers={['结算单号', '合作商', '确认方式', '账期', '结算金额', '已预付', '待付款', '已收票', '已付', '付款到期日', '阶段', '状态', '操作']}
            rows={filtered.map((s) => {
              const stage = stageOf(s);
              const paid = purchasePaidOf(s);
              return [
                <span key="c" className="cell-mono-emph">{s.code}</span>,
                <span key="s" className="cell-emph">{s.supplierName}</span>,
                <span key="ht" style={{ fontSize: 'var(--text-xs)', color: s.hasTerminal ? 'var(--color-neutral-500)' : '#E65100', fontWeight: s.hasTerminal ? 400 : 500 }}>{s.hasTerminal ? '终端在线确认' : '后台代确认'}</span>,
                <span key="p" className="cell-muted" style={{ fontSize: 'var(--text-xs)' }}>{s.period}</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{money(purchaseNetOf(s))}{s.adjustments.length > 0 && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>原 ¥{money(s.amount)} · 调整 {s.adjustments.reduce((x, y) => x + y.amount, 0)}</span>}</span>,
                <span key="pp" className="mono" style={{ color: s.carriedPrepaid > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{s.carriedPrepaid > 0 ? money(s.carriedPrepaid) : '—'}</span>,
                <span key="un" className="mono" style={{ color: purchaseUnpaidOf(s) > 0 ? '#B26A00' : 'var(--color-neutral-400)', fontWeight: 600 }}>{money(purchaseUnpaidOf(s))}</span>,
                <span key="i" className="mono" style={{ color: purchaseInvoicedOf(s) > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{money(purchaseInvoicedOf(s))}</span>,
                <span key="pd" className="mono" style={{ color: paid > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{money(paid)}</span>,
                <span key="d" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{s.dueDate ?? '—'}</span>,
                <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: stage === '已办结' ? '#E8F5E9' : stage === '结算中' ? '#FBF3E2' : '#E3F2FD', color: stage === '已办结' ? '#01795D' : stage === '结算中' ? '#9A7A1C' : '#0F64B5', whiteSpace: 'nowrap' }}>{stage}</span>,
                statusPill(s),
                <div key="act" className="row-actions">
                  {(s.status === 'pending' || s.status === 'disputed') && <Button size="sm" onClick={() => run(store.getState().confirmPurchaseStatement(s.id))}>后台代确认</Button>}
                  {s.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => { setSelectedId(s.id); setReason(''); setDialog('dispute'); }}>登记异议</Button>}
                  {s.status === 'disputed' && <Button size="sm" variant="ghost" onClick={() => openAdjust(s.id)}>调整明细</Button>}
                  {s.status === 'confirmed' && purchaseUnpaidOf(s) > 0.001 && <Button size="sm" variant="ghost" onClick={() => navigate(embedded ? '/selfop/purchase-payment' : '/finance/finance-purchase-payment')}>去付款</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setSelectedId(s.id)}>查看</Button>
                </div>,
              ];
            })}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              暂无采购结算单（点「+ 生成采购结算单」勾选待对账的采购单后展示）。
            </div>
          )}
        </PagePanel>
        )}
      </div>

      {/* ── 结算单详情抽屉（对账段 + 结算段两段式） ── */}
      <DetailDrawer
        open={!!current}
        onClose={() => setSelectedId(null)}
        badge="CG"
        title={current?.code ?? ''}
        statusTag={current ? statusPill(current) : null}
        subtitle={current ? `${current.supplierName} · 阶段：${stageOf(current)}${current.dueDate ? ` · 付款到期日 ${current.dueDate}` : ''}` : ''}
        footer={current && (current.status === 'pending' || current.status === 'disputed') ? (
          <>
            <Button variant="ghost" onClick={() => setSelectedId(null)}>关闭</Button>
            <Button variant="ghost" onClick={() => { setReason(''); setDialog('dispute'); }}>登记异议</Button>
            {current.status === 'disputed' && <Button variant="ghost" onClick={() => openAdjust(current.id)}>调整明细</Button>}
            <Button onClick={() => run(store.getState().confirmPurchaseStatement(current.id))}>{current.status === 'disputed' ? '再次确认对账' : '后台代确认'}</Button>
          </>
        ) : <Button variant="ghost" onClick={() => setSelectedId(null)}>关闭</Button>}
      >
        {current && (
          <>
            {/* 对账段 */}
            <DrawerSection title="对账阶段（业务确认）">
              <InfoGrid cols={4}>
                <InfoItem label="合作商" emph>{current.supplierName}</InfoItem>
                <InfoItem label="合作商终端">{current.hasTerminal ? '已开立（终端在线确认）' : '未开立（后台代确认）'}</InfoItem>
                <InfoItem label="账期">{current.period}</InfoItem>
                <InfoItem label="结算金额" mono>{money(purchaseNetOf(current))}</InfoItem>
                <InfoItem label="已预付" mono>{money(current.carriedPrepaid)}</InfoItem>
                <InfoItem label="待付款" mono>{money(purchaseUnpaidOf(current))}</InfoItem>
                <InfoItem label="付款到期日" mono>{current.dueDate ?? '—'}</InfoItem>
                {current.confirmedBy && <InfoItem label="确认人">{current.confirmedBy}</InfoItem>}
                {current.confirmedAt && <InfoItem label="确认时间">{current.confirmedAt}</InfoItem>}
                {current.disputeReason && <InfoItem label="异议原因" span={2}>{current.disputeReason}</InfoItem>}
              </InfoGrid>
            </DrawerSection>

            <DrawerSection title={`对账明细（${current.lines.length} 张采购单）`}>
              <table className="detail-inline-table">
                <thead><tr><th>采购单号</th><th>关联履约单</th><th>已确认应付</th><th>已预付</th></tr></thead>
                <tbody>
                  {current.lines.map((l) => (
                    <tr key={l.poId}>
                      <td className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{l.poCode}</td>
                      <td className="mono" style={{ fontSize: 'var(--text-sm)' }}>{l.orderCode}</td>
                      <td className="mono">{money(l.amount)}</td>
                      <td className="mono">{money(prepaidOf(poDocs.find((d) => d.id === l.poId) ?? { prepayments: [] } as never))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {current.adjustments.length > 0 && (
                <table className="detail-inline-table" style={{ marginTop: 'var(--space-3)' }}>
                  <thead><tr><th>调整行</th><th>金额</th><th>日期</th><th>原因</th></tr></thead>
                  <tbody>
                    {current.adjustments.map((a) => (
                      <tr key={a.id}><td>调整</td><td className="mono" style={{ color: a.amount < 0 ? '#C13A54' : '#01795D' }}>{a.amount > 0 ? '+' : ''}{money(a.amount)}</td><td className="mono">{a.date}</td><td className="cell-muted">{a.reason}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </DrawerSection>

            {/* 结算段（财务，只读） */}
            <DrawerSection title={`结算阶段（财务 · ${stageOf(current) === '已办结' ? '已办结' : '进行中'}）`}>
              <InfoGrid cols={4}>
                <InfoItem label="已收票" mono>{money(purchaseInvoicedOf(current))} / {money(purchaseNetOf(current))}</InfoItem>
                <InfoItem label="已付款" mono>{money(purchasePaidOf(current))}</InfoItem>
                <InfoItem label="待付款" mono>{money(purchaseUnpaidOf(current))}</InfoItem>
                <InfoItem label="办结时间">{current.closedAt ?? '—'}</InfoItem>
              </InfoGrid>
              {current.noInvoiceClose && <div style={{ fontSize: 'var(--text-xs)', color: '#9A7A1C', marginTop: 'var(--space-1)' }}>无票办结：{current.noInvoiceClose.reason}（{current.noInvoiceClose.operator} · {current.noInvoiceClose.time}）</div>}
              {current.refunds.length > 0 && (
                <table className="detail-inline-table" style={{ marginTop: 'var(--space-3)' }}>
                  <thead><tr><th>退款</th><th>关联单据</th><th>金额</th><th>状态</th><th>操作</th></tr></thead>
                  <tbody>
                    {current.refunds.map((r) => (
                      <tr key={r.id}>
                        <td>供货方退款</td><td className="mono">{r.refCode}</td><td className="mono">{money(r.amount)}</td>
                        <td style={{ fontSize: 'var(--text-sm)', color: r.receivedAt ? '#01795D' : '#C13A54' }}>{r.receivedAt ? `已到账 ${r.receivedAt}` : '退款待处理'}</td>
                        <td>{!r.receivedAt && <Button size="sm" variant="ghost" onClick={() => run(store.getState().registerRefundReceived(current.id, r.id))}>登记到账</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {(current.invoices.length > 0 || current.payments.length > 0) && (
                <table className="detail-inline-table" style={{ marginTop: 'var(--space-3)' }}>
                  <thead><tr><th>类型</th><th>发票号 / 账户</th><th>金额</th><th>日期</th><th>备注</th></tr></thead>
                  <tbody>
                    {current.invoices.map((i) => (
                      <tr key={i.id}><td>进项发票</td><td className="mono">{i.invoiceNo}</td><td className="mono">{money(i.amount)}</td><td className="mono">{i.date}</td><td className="cell-muted">—</td></tr>
                    ))}
                    {current.payments.map((p) => (
                      <tr key={p.id}><td>付款</td><td>{p.account ?? '—'}</td><td className="mono">{money(p.amount)}</td><td className="mono">{p.date}</td><td className="cell-muted">{p.remark ?? '—'}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-2)' }}>
                收票 / 付款登记在财务菜单（发票管理、付款管理）操作；本页只读展示进度。已付（含预付）与已收票均覆盖结算金额后自动办结（或无票办结），办结时其下采购单置为已结算。
              </div>
            </DrawerSection>

            <DrawerSection title={`操作记录（${current.ops.length}）`}>
              <table className="detail-inline-table">
                <thead><tr><th style={{ width: 120 }}>时间</th><th style={{ width: 160 }}>操作人</th><th>动作</th><th>说明</th></tr></thead>
                <tbody>
                  {current.ops.map((o, i) => (
                    <tr key={i}><td className="mono">{o.time}</td><td>{o.operator}</td><td>{o.action}</td><td className="cell-muted">{o.detail ?? '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </DrawerSection>
          </>
        )}
      </DetailDrawer>

      {/* ── 登记异议弹窗 ── */}
      {dialog === 'dispute' && current && (
        <div className="category-dialog-overlay" onClick={() => setDialog(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 480 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>登记异议 · {current.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
              登记后可调整明细并重新确认（合作商终端或后台代确认）。
            </div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>异议原因 *</label>
              <input className="filter-input" value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: '100%' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
              <Button variant="ghost" onClick={() => setDialog(null)}>关闭</Button>
              <Button disabled={!reason.trim()} onClick={() => run(store.getState().disputePurchaseStatement(current.id, reason))}>确认</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── 调整明细弹窗（仅「有异议」的结算单）：移出采购单、修正金额后再次确认 ── */}
      {dialog === 'adjust' && current && (
        <div className="category-dialog-overlay" onClick={() => setDialog(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 720, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>调整明细 · {current.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
              异议原因：{current.disputeReason ?? '—'}。可移出有争议的采购单（移出后回到待对账），或填写修正金额（冲减填负数、补差填正数），调整后再次确认对账。
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th style={{ width: 44 }}>移出</th><th>采购单号</th><th>关联履约单</th><th>已确认应付</th><th>已预付</th></tr></thead>
              <tbody>
                {current.lines.map((l) => (
                  <tr key={l.poId}>
                    <td style={{ textAlign: 'center' }}><input type="checkbox" checked={removeIds.includes(l.poId)} onChange={(e) => setRemoveIds((prev) => (e.target.checked ? [...prev, l.poId] : prev.filter((x) => x !== l.poId)))} /></td>
                    <td className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{l.poCode}</td>
                    <td className="mono" style={{ fontSize: 'var(--text-sm)' }}>{l.orderCode}</td>
                    <td className="mono">{money(l.amount)}</td>
                    <td className="mono">{money(prepaidOf(poDocs.find((d) => d.id === l.poId) ?? { prepayments: [] } as never))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>修正金额（不改金额填 0）</label>
                <input className="filter-input mono" style={{ width: '100%' }} type="number" value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} placeholder="冲减填负数，如 -200" />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>调整原因 *</label>
                <input className="filter-input" style={{ width: '100%' }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="如：数量差异，按实际签收调整" />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setDialog(null)}>关闭</Button>
              <Button disabled={!reason.trim()} onClick={() => { setRemoveIds([]); setAdjustAmount('0'); run(store.getState().adjustPurchaseStatement(current.id, { removePoIds: removeIds, amount: Number(adjustAmount) || 0, reason })); }}>确认调整</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

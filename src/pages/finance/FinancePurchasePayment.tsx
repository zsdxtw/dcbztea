/**
 * 财务 · 对账结算 · 付款管理（合作商付款操作页 + 台账）
 * - 待付款：已确认的采购结算单，按「待付款 = 结算金额 − 已预付 − 本次已付」分批登记；收票与付款均覆盖结算金额后自动办结
 * - 预付款：先款后货的采购单，预付款直接挂采购单（不经结算单）；到账金额达到发货前应付后采购单「已预付」，供货方才能发货
 * - 付款登记含付款方式、凭证附件；付收款双方账户可选（余额管理账户 / 合作商档案结算账户），手填新增自动回写
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { useSelfOrderIdSet } from '../selfop/selfopShared';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import StatusTag from '../../components/common/StatusTag';
import { useSettlementStore } from '../../stores/settlementStore';
import { usePurchaseStore, prepayDueOf, prepaidOf, businessTypeLabelOf } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { purchaseNetOf, purchaseInvoicedOf, purchasePaidOf, purchaseUnpaidOf } from '../../types';
import type { BankAccountInfo, PurchaseStatement, PurchaseDoc } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;
const PAY_METHODS = ['银行转账', '银行承兑', '现金', '其他'];

/** 账户尾号显示 */
const accTail = (a?: BankAccountInfo) => (a ? `${a.accountName}（${a.bankName} · 尾号 ${a.accountNo.replace(/\s/g, '').slice(-4)}）` : '—');

type Dialog =
  | { kind: 'pay'; id: string; code: string; supplier: string }
  | { kind: 'prepay'; docId: string; code: string; supplier: string }
  | { kind: 'noInvoice'; id: string; code: string }
  | null;

const EMPTY_ACC: BankAccountInfo = { accountName: '', accountNo: '', bankName: '' };

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联自营履约单的采购单与结算单（自营工作台用） */
  selfOnly?: boolean;
}

export default function FinancePurchasePayment({ embedded = false, selfOnly = false }: Props) {
  const allStatements = useSettlementStore((s) => s.purchaseStatements);
  const companyAccounts = useSettlementStore((s) => s.companyAccounts);
  const allDocs = usePurchaseStore((s) => s.docs);
  const selfOrderIds = useSelfOrderIdSet();
  const docs = useMemo(
    () => (selfOnly ? allDocs.filter((d) => selfOrderIds.has(d.orderId ?? '') || selfOrderIds.has(d.childOrderId ?? '')) : allDocs),
    [allDocs, selfOnly, selfOrderIds],
  );
  const selfPoIds = useMemo(() => new Set(docs.map((d) => d.id)), [docs]);
  /** 自营工作台只展示全部明细都属于自营采购单的结算单，避免带出非自营金额 */
  const purchaseStatements = useMemo(
    () => (selfOnly ? allStatements.filter((s) => s.lines.length > 0 && s.lines.every((l) => selfPoIds.has(l.poId))) : allStatements),
    [allStatements, selfOnly, selfPoIds],
  );
  const suppliers = useSupplierStore((s) => s.suppliers);
  const [keyword, setKeyword] = useState('');
  const [view, setView] = useState<'pending' | 'prepay' | 'records' | 'refunds'>('pending');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [form, setForm] = useState({ amount: '', date: new Date().toISOString().slice(0, 10), remark: '', method: PAY_METHODS[0], voucher: '', reason: '' });
  /** 银行转账：付款账户（淡茶半盏）/ 收款账户（合作商）；src=选中索引或 __manual */
  const [payerAcc, setPayerAcc] = useState<{ src: string; info: BankAccountInfo }>({ src: '0', info: EMPTY_ACC });
  const [payeeAcc, setPayeeAcc] = useState<{ src: string; info: BankAccountInfo }>({ src: '', info: EMPTY_ACC });
  const [msg, setMsg] = useState('');
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 5000); };
  const run = (res: { ok: boolean; msg: string }) => { flash(res.msg); if (res.ok) setDialog(null); };

  /** 待付款：已确认且有未付金额的采购结算单 */
  const pending = useMemo(() => purchaseStatements
    .filter((s) => s.status === 'confirmed')
    .map((s) => {
      const net = purchaseNetOf(s);
      const paid = purchasePaidOf(s);
      return { stmt: s, code: s.code, supplier: s.supplierName, amount: net, prepaid: s.carriedPrepaid, paid, balance: purchaseUnpaidOf(s), invoiced: purchaseInvoicedOf(s) };
    })
    .filter((x) => x.balance > 0.001), [purchaseStatements]);

  /** 已付清、未收满票：可无票办结 */
  const noInvoiceReady = useMemo(() => purchaseStatements
    .filter((s) => s.status === 'confirmed' && purchaseUnpaidOf(s) <= 0.001 && purchaseInvoicedOf(s) < purchaseNetOf(s) - 0.001)
    .map((s) => ({ stmt: s, code: s.code, supplier: s.supplierName, net: purchaseNetOf(s), invoiced: purchaseInvoicedOf(s), noInvoiceClose: s.noInvoiceClose })), [purchaseStatements]);

  /** 待预付：先款后货、预付款未到账的采购单 */
  const prepayList = useMemo(() => docs
    .filter((d) => prepayDueOf(d) > 0 && d.confirmStatus !== 'cancelled' && d.confirmStatus !== 'rejected')
    .map((d) => ({ doc: d, code: d.code, supplier: d.supplierName, type: businessTypeLabelOf(d), due: prepayDueOf(d), paid: prepaidOf(d), left: Math.max(0, prepayDueOf(d) - prepaidOf(d)), ready: prepaidOf(d) >= prepayDueOf(d) - 0.001 }))
    .sort((a, b) => Number(a.ready) - Number(b.ready)), [docs]);

  /** 付款记录：结算单付款 + 采购单预付款 */
  const records = useMemo(() => [
    ...purchaseStatements.flatMap((s) => s.payments.map((p) => ({
      id: p.id, kind: '付款', code: s.code, supplier: s.supplierName, amount: p.amount, date: p.date, method: p.method ?? '', voucher: p.voucher ?? '',
      account: p.account ?? '', payer: p.payerAccount, payee: p.payeeAccount, remark: p.remark ?? '',
    }))),
    ...docs.flatMap((d) => (d.prepayments ?? []).map((p) => ({
      id: p.id, kind: '预付款', code: d.code, supplier: d.supplierName, amount: p.amount, date: p.date, method: p.method ?? '', voucher: p.voucher ?? '',
      account: '', payer: undefined, payee: undefined, remark: p.remark ?? '',
    }))),
  ].sort((a, b) => b.date.localeCompare(a.date)), [purchaseStatements, docs]);

  /** 退款待处理：结算单办结后发生退货 / 金额调减后多付 */
  const refunds = useMemo(() => purchaseStatements.flatMap((s) => s.refunds.filter((r) => !r.receivedAt).map((r) => ({
    id: r.id, stmtId: s.id, code: s.code, supplier: s.supplierName, amount: r.amount, refCode: r.refCode,
  }))), [purchaseStatements]);

  const kw = keyword.trim();
  const match = (code: string, supplier: string) => !kw || code.includes(kw) || supplier.includes(kw);
  const filteredPending = pending.filter((p) => match(p.code, p.supplier));
  const filteredPrepay = prepayList.filter((p) => match(p.code, p.supplier));
  const filteredRecords = records.filter((r) => match(r.code, r.supplier));
  const filteredRefunds = refunds.filter((r) => match(r.code, r.supplier));
  const totalPaid = records.reduce((s, r) => s + r.amount, 0);

  /** 当前合作商的收款账户选项 */
  const payeeOptions = useMemo(() => {
    if (!dialog || dialog.kind === 'noInvoice') return [];
    const sup = suppliers.find((x) => x.name === dialog.supplier);
    return sup?.bankAccount?.accountNo ? [sup.bankAccount] : [];
  }, [dialog, suppliers]);

  const payerOptions = useMemo(() => companyAccounts.map((a) => ({ accountName: a.name, accountNo: a.accountNo, bankName: a.bankName })), [companyAccounts]);

  const openPay = (x: typeof pending[0]) => {
    setDialog({ kind: 'pay', id: x.stmt.id, code: x.code, supplier: x.supplier });
    setForm({ ...form, amount: String(x.balance), remark: '', voucher: '', reason: '' });
    setPayerAcc({ src: companyAccounts[0] ? '0' : '__manual', info: EMPTY_ACC });
    setPayeeAcc({ src: '', info: EMPTY_ACC });
  };
  const openPrepay = (x: typeof prepayList[0]) => {
    setDialog({ kind: 'prepay', docId: x.doc.id, code: x.code, supplier: x.supplier });
    setForm({ ...form, amount: String(x.left), remark: '', voucher: '', reason: '' });
    setPayerAcc({ src: companyAccounts[0] ? '0' : '__manual', info: EMPTY_ACC });
    setPayeeAcc({ src: '', info: EMPTY_ACC });
  };

  /** 解析选中的账户（下拉或手填） */
  const resolveAcc = (acc: { src: string; info: BankAccountInfo }, options: BankAccountInfo[]): { acc?: BankAccountInfo; manual: boolean } => {
    if (acc.src === '__manual') return { acc: acc.info.accountNo.trim() ? acc.info : undefined, manual: true };
    const idx = Number(acc.src);
    return { acc: Number.isFinite(idx) ? options[idx] : undefined, manual: false };
  };

  return (
    <>
      {!embedded && <ContentHeader title="付款管理" breadcrumbs={['财务', '对账结算', '付款管理']} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 采购"
            title="采购付款"
            desc={<>只展示自营订单采购单对应的付款：待付款（已确认采购结算单）、预付款（先款后货采购单）、付款记录与退款待处理；登记付款方式、账户、凭证，已付清未收满票可无票办结。累计付款 {money(totalPaid)}。</>}
          />
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          合作商付款操作与台账。<strong>待付款</strong>：对已确认的采购结算单付款，待付款 = 结算金额 − 已预付 − 本次已付；收票与付款均覆盖结算金额后自动办结，也可「无票办结」并留痕。
          <strong>预付款</strong>：先款后货的采购单，预付款直接挂采购单，到账金额达到发货前应付后供货方才能发货。累计付款 <strong className="mono">{money(totalPaid)}</strong>。
        </div>
        )}

        {msg && (
          <div style={{ marginBottom: 'var(--space-3)', padding: '10px 14px', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', background: '#E8F5E9', color: '#01795D' }}>{msg}</div>
        )}

        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['pending', `待付款 ${pending.length}`], ['prepay', `预付款 ${prepayList.length}`], ['records', `付款记录 ${records.length}`], ['refunds', `退款待处理 ${refunds.length}`]] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${view === k ? ' active' : ''}`} onClick={() => setView(k)}>{label}</button>
          ))}
          {!embedded && <input className="filter-input" placeholder="搜索单号、合作商..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 260 }} />}
        </div>

        {view === 'pending' && (
          <PagePanel embedded={embedded}>
            {embedded && (
              <div className="pk-list-toolbar">
                <input className="filter-input" placeholder="搜索单号、合作商..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 260 }} />
              </div>
            )}
            <Table
              headers={['结算单号', '合作商', '结算金额', '已预付', '已付', '待付款', '收票进度', '付款到期日', '状态', '操作']}
              rows={filteredPending.map((x) => [
                <span key="c" className="cell-mono-emph">{x.code}</span>,
                <span key="s" className="cell-emph">{x.supplier}</span>,
                <span key="n" className="mono">{money(x.amount)}</span>,
                <span key="pp" className="mono" style={{ color: '#01795D' }}>{money(x.prepaid)}</span>,
                <span key="p" className="mono" style={{ color: '#01795D' }}>{money(x.paid)}</span>,
                <span key="b" className="mono" style={{ color: '#B26A00', fontWeight: 'var(--font-semibold)' }}>{money(x.balance)}</span>,
                <span key="iv" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{money(x.invoiced)} / {money(x.amount)}</span>,
                <span key="d" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{x.stmt.dueDate ?? '—'}</span>,
                <StatusTag key="st" variant="warning" label="已确认 · 待付款" />,
                <div key="act" className="row-actions">
                  <Button size="sm" onClick={() => openPay(x)}>付款登记</Button>
                </div>,
              ])}
            />
            {filteredPending.length === 0 && (
              <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无待付款结算单（采购结算单确认后展示）</div>
            )}
            {noInvoiceReady.length > 0 && (
              <>
                <div style={{ padding: '12px 16px 4px', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)' }}>已付清、未收满票（可无票办结并留痕）</div>
                <Table
                  headers={['结算单号', '合作商', '结算金额', '已收票', '未收票', '操作']}
                  rows={noInvoiceReady.map((x) => [
                    <span key="c" className="cell-mono-emph">{x.code}</span>,
                    <span key="s" className="cell-emph">{x.supplier}</span>,
                    <span key="n" className="mono">{money(x.net)}</span>,
                    <span key="i" className="mono">{money(x.invoiced)}</span>,
                    <span key="u" className="mono" style={{ color: '#B26A00' }}>{money(Math.max(0, x.net - x.invoiced))}</span>,
                    <div key="act" className="row-actions">
                      <Button size="sm" variant="ghost" onClick={() => { setDialog({ kind: 'noInvoice', id: x.stmt.id, code: x.code }); setForm({ ...form, reason: '' }); }}>无票办结</Button>
                    </div>,
                  ])}
                />
              </>
            )}
          </PagePanel>
        )}

        {view === 'prepay' && (
          <PagePanel embedded={embedded}>
            {embedded && (
              <div className="pk-list-toolbar">
                <input className="filter-input" placeholder="搜索单号、合作商..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 260 }} />
              </div>
            )}
            <Table
              headers={['采购单号', '供货方', '采购类型', '发货前应付', '已到账', '待付', '预付状态', '操作']}
              rows={filteredPrepay.map((x) => [
                <span key="c" className="cell-mono-emph">{x.code}</span>,
                <span key="s" className="cell-emph">{x.supplier}</span>,
                <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{x.type}</span>,
                <span key="d" className="mono">{money(x.due)}</span>,
                <span key="p" className="mono" style={{ color: '#01795D' }}>{money(x.paid)}</span>,
                <span key="l" className="mono" style={{ color: x.left > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>{money(x.left)}</span>,
                <StatusTag key="st" variant={x.ready ? 'success' : 'error'} label={x.ready ? '已预付 · 可以发货' : '待预付 · 不能发货'} />,
                <div key="act" className="row-actions">
                  <Button size="sm" disabled={x.left <= 0} onClick={() => openPrepay(x)}>预付款登记</Button>
                </div>,
              ])}
            />
            {filteredPrepay.length === 0 && (
              <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无先款后货的采购单</div>
            )}
          </PagePanel>
        )}

        {view === 'refunds' && (
          <PagePanel embedded={embedded}>
            {embedded && (
              <div className="pk-list-toolbar">
                <input className="filter-input" placeholder="搜索单号、合作商..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 260 }} />
              </div>
            )}
            <Table
              headers={['结算单号', '合作商', '关联单据', '退款金额', '操作']}
              rows={filteredRefunds.map((r) => [
                <span key="c" className="cell-mono-emph">{r.code}</span>,
                <span key="s" className="cell-emph">{r.supplier}</span>,
                <span key="r" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.refCode}</span>,
                <span key="a" className="mono" style={{ color: '#C13A54', fontWeight: 600 }}>{money(r.amount)}</span>,
                <div key="act" className="row-actions">
                  <Button size="sm" onClick={() => run(useSettlementStore.getState().registerRefundReceived(r.stmtId, r.id))}>登记退款到账</Button>
                </div>,
              ])}
            />
            {filteredRefunds.length === 0 && (
              <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无退款待处理（结算单办结后发生退货、或金额调减后多付时出现）</div>
            )}
          </PagePanel>
        )}

        {view === 'records' && (
          <PagePanel embedded={embedded}>
            {embedded && (
              <div className="pk-list-toolbar">
                <input className="filter-input" placeholder="搜索单号、合作商..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 260 }} />
              </div>
            )}
            <Table
              headers={['付款日期', '类型', '单号', '合作商', '付款金额', '付款方式', '凭证', '付款账户（淡茶半盏）', '收款账户（合作商）', '备注']}
              rows={filteredRecords.map((r) => [
                <span key="d" className="mono">{r.date}</span>,
                <span key="k" style={{ fontSize: 'var(--text-xs)', color: r.kind === '预付款' ? '#9A7A1C' : '#1D64B0' }}>{r.kind}</span>,
                <span key="c" className="cell-mono-emph">{r.code}</span>,
                <span key="s" className="cell-emph">{r.supplier}</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-medium)', color: '#01795D' }}>{money(r.amount)}</span>,
                <span key="m" style={{ fontSize: 'var(--text-sm)' }}>{r.method || '—'}</span>,
                <span key="v" className="cell-muted" style={{ fontSize: 'var(--text-xs)' }}>{r.voucher || '—'}</span>,
                <span key="pa" className="cell-muted" style={{ fontSize: 'var(--text-xs)' }}>{r.payer ? accTail(r.payer) : (r.account || '—')}</span>,
                <span key="ea" className="cell-muted" style={{ fontSize: 'var(--text-xs)' }}>{accTail(r.payee)}</span>,
                <span key="rm" className="cell-muted" style={{ fontSize: 'var(--text-sm)' }}>{r.remark || '—'}</span>,
              ])}
            />
            {filteredRecords.length === 0 && (
              <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无付款记录（付款登记后展示）</div>
            )}
          </PagePanel>
        )}
      </div>

      {/* 付款 / 预付款 / 无票办结弹窗 */}
      {dialog && dialog.kind === 'noInvoice' && (
        <div className="category-dialog-overlay" onClick={() => setDialog(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>无票办结 · {dialog.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
              该结算单已付款但尚未收满发票。无票办结后结算单办结、采购单置为已结算，办结原因会留在操作记录里。
            </div>
            <label className="drawer-label">无票办结原因 *</label>
            <input className="filter-input" style={{ width: '100%' }} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="如：供货方为小规模纳税人暂不开票" />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
              <Button variant="ghost" onClick={() => setDialog(null)}>关闭</Button>
              <Button disabled={!form.reason.trim()} onClick={() => run(useSettlementStore.getState().closePurchaseStatementWithoutInvoice(dialog.id, form.reason))}>确认无票办结</Button>
            </div>
          </div>
        </div>
      )}
      {dialog && dialog.kind !== 'noInvoice' && (() => {
        const stmt = dialog.kind === 'pay' ? purchaseStatements.find((x) => x.id === dialog.id) : undefined;
        const doc: PurchaseDoc | undefined = dialog.kind === 'prepay' ? docs.find((x) => x.id === dialog.docId) : undefined;
        const summary = stmt
          ? `结算金额 ${money(purchaseNetOf(stmt))} · 已预付 ${money(stmt.carriedPrepaid)} · 已付 ${money(purchasePaidOf(stmt))} · 待付款 ${money(purchaseUnpaidOf(stmt))}`
          : doc ? `发货前应付 ${money(prepayDueOf(doc))} · 已到账 ${money(prepaidOf(doc))} · 待付 ${money(Math.max(0, prepayDueOf(doc) - prepaidOf(doc)))}` : '';
        const balance = stmt ? purchaseUnpaidOf(stmt) : doc ? Math.max(0, prepayDueOf(doc) - prepaidOf(doc)) : 0;
        return (
          <div className="category-dialog-overlay" onClick={() => setDialog(null)}>
            <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 600 }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>
                {dialog.kind === 'prepay' ? '预付款登记（挂采购单）' : '付款登记'} · {dialog.code}
              </div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
                {dialog.supplier} · {summary}（支持分批登记）
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
                <div>
                  <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>{dialog.kind === 'prepay' ? '预付款金额' : '付款金额'} *</label>
                  <input className="filter-input" type="number" max={balance} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} style={{ width: '100%' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>付款日期</label>
                  <input className="filter-input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} style={{ width: '100%' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>付款方式</label>
                  <select className="filter-select" style={{ width: '100%' }} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                    {PAY_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>凭证附件</label>
                  <input className="filter-input" value={form.voucher} onChange={(e) => setForm({ ...form, voucher: e.target.value })} placeholder="填写付款凭证文件名（演示）" style={{ width: '100%' }} />
                </div>
              </div>
              {/* 付收款双方账户 */}
              <div style={{ padding: 'var(--space-3)', background: 'var(--color-neutral-50)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-3)' }}>
                <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>付款账户（淡茶半盏）</label>
                <select className="filter-select" style={{ width: '100%' }} value={payerAcc.src} onChange={(e) => setPayerAcc({ src: e.target.value, info: EMPTY_ACC })}>
                  <option value="">{payerOptions.length ? `从余额管理账户选择（${payerOptions.length}）` : '请手动填写'}</option>
                  {payerOptions.map((b, i) => <option key={i} value={String(i)}>{b.accountName} · {b.bankName} · {b.accountNo}</option>)}
                  <option value="__manual">手动填写新账户（登记后回写余额管理）</option>
                </select>
                {payerAcc.src === '__manual' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 'var(--space-2)', marginTop: 8 }}>
                    <input className="filter-input" placeholder="户名 *" value={payerAcc.info.accountName} onChange={(e) => setPayerAcc({ ...payerAcc, info: { ...payerAcc.info, accountName: e.target.value } })} />
                    <input className="filter-input" placeholder="账号 *" value={payerAcc.info.accountNo} onChange={(e) => setPayerAcc({ ...payerAcc, info: { ...payerAcc.info, accountNo: e.target.value } })} />
                    <input className="filter-input" placeholder="开户行" value={payerAcc.info.bankName} onChange={(e) => setPayerAcc({ ...payerAcc, info: { ...payerAcc.info, bankName: e.target.value } })} />
                  </div>
                )}
              </div>
              <div style={{ padding: 'var(--space-3)', background: 'var(--color-neutral-50)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-3)' }}>
                <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>收款账户（合作商）</label>
                <select className="filter-select" style={{ width: '100%' }} value={payeeAcc.src} onChange={(e) => setPayeeAcc({ src: e.target.value, info: EMPTY_ACC })}>
                  <option value="">{payeeOptions.length ? `从合作商档案结算账户选择（${payeeOptions.length}）` : '该合作商档案暂无结算账户，请手动填写'}</option>
                  {payeeOptions.map((b, i) => <option key={i} value={String(i)}>{b.accountName} · {b.bankName} · {b.accountNo}</option>)}
                  <option value="__manual">手动填写新账户（登记后回写合作商档案）</option>
                </select>
                {payeeAcc.src === '__manual' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 'var(--space-2)', marginTop: 8 }}>
                    <input className="filter-input" placeholder="户名 *" value={payeeAcc.info.accountName} onChange={(e) => setPayeeAcc({ ...payeeAcc, info: { ...payeeAcc.info, accountName: e.target.value } })} />
                    <input className="filter-input" placeholder="账号 *" value={payeeAcc.info.accountNo} onChange={(e) => setPayeeAcc({ ...payeeAcc, info: { ...payeeAcc.info, accountNo: e.target.value } })} />
                    <input className="filter-input" placeholder="开户行" value={payeeAcc.info.bankName} onChange={(e) => setPayeeAcc({ ...payeeAcc, info: { ...payeeAcc.info, bankName: e.target.value } })} />
                  </div>
                )}
              </div>
              <div style={{ marginBottom: 'var(--space-3)' }}>
                <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>备注</label>
                <input className="filter-input" value={form.remark} onChange={(e) => setForm({ ...form, remark: e.target.value })} style={{ width: '100%' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
                <Button variant="ghost" onClick={() => setDialog(null)}>关闭</Button>
                <Button
                  disabled={!(Number(form.amount) > 0)}
                  onClick={() => {
                    const p = resolveAcc(payerAcc, payerOptions);
                    const e2 = resolveAcc(payeeAcc, payeeOptions);
                    // 手填新增回写：余额管理账户 / 合作商档案结算账户
                    if (p.manual && p.acc) useSettlementStore.getState().addCompanyAccount({ name: p.acc.accountName, accountNo: p.acc.accountNo, bankName: p.acc.bankName });
                    if (e2.manual && e2.acc) useSupplierStore.getState().addSupplierBankAccount(dialog.supplier, e2.acc);
                    const base = { amount: Number(form.amount), date: form.date, method: form.method, voucher: form.voucher || undefined, remark: form.remark || undefined };
                    run(dialog.kind === 'prepay'
                      ? usePurchaseStore.getState().registerPrepayment(dialog.docId, { ...base, operator: '财务' })
                      : useSettlementStore.getState().registerPurchasePayment(dialog.id, { ...base, account: p.acc?.accountName, payerAccount: p.acc, payeeAccount: e2.acc }));
                  }}
                >{dialog.kind === 'prepay' ? '确认预付款' : '确认付款'}</Button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}

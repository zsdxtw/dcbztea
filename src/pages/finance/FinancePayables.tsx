import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { usePurchaseStore, businessTypeLabelOf, paymentTermsLabel, prepaidOf, prepayDueOf, dueDateOf } from '../../stores/purchaseStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { useSettlementStore, purchasePaidOfPo, purchaseStatementOfPo } from '../../stores/settlementStore';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/**
 * 财务 · 应收应付 · 应付管理（供应商及合作商应付账款）
 * 按「采购发货单的已确认应付」取数：入自有仓在收货验收合格入库确认；寄存在寄存入库确认；直发在客户签收确认。
 * 未付 = 已确认应付 − 已预付 − 结算单已付；退货冲减按三级处理（采购单 / 结算单调整行 / 退款待处理）。
 * 付款在「付款管理」办理，本页行内可直接跳转。
 */
export default function FinancePayables() {
  const navigate = useNavigate();
  const docs = usePurchaseStore((s) => s.docs);
  const orders = useOrderFlowStore((s) => s.orders);
  const statements = useSettlementStore((s) => s.purchaseStatements);
  const [tab, setTab] = useState<'' | 'unsettled' | 'settled' | 'overdue'>('');

  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const rows = useMemo(() => docs.filter((d) => d.confirmStatus !== 'cancelled' && d.confirmStatus !== 'rejected').map((d) => {
    const o = orderById.get(d.childOrderId);
    const payable = d.payableAmount ?? 0;
    const prepaid = prepaidOf(d);
    const paid = purchasePaidOfPo(statements, d.id);
    const unpaid = Math.max(0, payable - prepaid - paid);
    const stmt = purchaseStatementOfPo(statements, d.id);
    /* 付款到期日：进了结算单取结算单的到期日；否则按最近一次应付确认日 + 账期 */
    const lastConfirmed = [...(d.shipments ?? [])].filter((s) => s.payableConfirmed).map((s) => s.createTime).sort().pop();
    const dueDate = stmt?.dueDate ?? (lastConfirmed ? dueDateOf(d.paymentTerms, lastConfirmed) : undefined);
    const overdue = unpaid > 0.001 && !!dueDate && dueDate < new Date().toISOString().slice(0, 10);
    const settled = unpaid <= 0.001 && payable > 0;
    return {
      code: d.code, supplier: d.supplierName, type: businessTypeLabelOf(d), terms: paymentTermsLabel(d.paymentTerms),
      orderCode: d.childOrderCode, motherCode: o?.parentCode ?? d.motherCode,
      payable, prepaid, paid, unpaid, dueDate, overdue, settled,
      status: d.settleStatus ?? 'none', statement: stmt?.code,
      pendingShipments: (d.shipments ?? []).filter((s) => !s.payableConfirmed && s.status !== 'void').length,
    };
  }), [docs, orderById, statements]);

  const filtered = tab === '' ? rows : rows.filter((r) => (tab === 'settled' ? r.settled : tab === 'overdue' ? r.overdue : !r.settled && r.payable > 0));
  const totalPayable = rows.reduce((s, r) => s + r.payable, 0);
  const totalUnpaid = rows.reduce((s, r) => s + r.unpaid, 0);
  const totalPrepaid = rows.reduce((s, r) => s + r.prepaid, 0);

  const go = (r: typeof rows[number]) => {
    if (r.status === 'pending_reconcile') navigate('/purchase/purchase-statements');
    else navigate('/finance/finance-purchase-payment');
  };

  return (
    <>
      <ContentHeader title="应付管理" breadcrumbs={['财务', '应收应付', '应付管理']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          管理平台向<strong>供应商及合作商</strong>采购产生的应付账款，按<strong>采购发货单的已确认应付</strong>取数：入自有仓在收货验收合格入库时确认，寄存在寄存入库时确认，直发在客户签收时确认（货权转移时确认）。
          <strong>未付 = 已确认应付 − 已预付 − 结算单已付</strong>；退货按三级冲减应付。付款到期日 = 确认对账日 + 账期。
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
          {([['已确认应付合计', totalPayable], ['已预付', totalPrepaid], ['未付余额', totalUnpaid]] as [string, number][]).map(([label, value]) => (
            <Card key={label} style={{ padding: 'var(--space-4)' }}>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{label}</div>
              <div className="mono" style={{ fontSize: 'var(--text-xl)', fontWeight: 600, color: label === '未付余额' ? '#B26A00' : 'var(--color-neutral-900)' }}>{money(value)}</div>
            </Card>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-4)', flexWrap: 'wrap' }}>
          {([['', '全部'], ['unsettled', '未付'], ['overdue', '已逾期'], ['settled', '已付清']] as const).map(([k, label]) => (
            <button key={k || 'all'} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k as typeof tab)}>
              {label}
              <span className="tab-card-simple-count">{k === '' ? rows.length : rows.filter((r) => (k === 'settled' ? r.settled : k === 'overdue' ? r.overdue : !r.settled && r.payable > 0)).length}</span>
            </button>
          ))}
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            headers={['采购单号', '供应商', '采购类型', '付款条件', '关联履约单', '已确认应付', '已预付', '已付', '未付', '付款到期日', '结算状态', '操作']}
            rows={filtered.map((r) => [
              <span key="c" className="cell-mono-emph">{r.code}</span>,
              <span key="s" className="cell-emph">{r.supplier}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{r.type}</span>,
              <span key="pt" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>{r.terms}</span>,
              <span key="so" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.orderCode}<span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>母单 {r.motherCode}</span></span>,
              <span key="a" className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{money(r.payable)}{r.pendingShipments > 0 ? <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', fontWeight: 400 }}>另有 {r.pendingShipments} 张发货单未确认</span> : null}</span>,
              <span key="pp" className="mono" style={{ color: r.prepaid > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{r.prepaid > 0 ? money(r.prepaid) : '—'}</span>,
              <span key="pd" className="mono" style={{ color: r.paid > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{money(r.paid)}{r.statement ? <span style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 400 }}>{r.statement}</span> : null}</span>,
              <span key="un" className="mono" style={{ color: r.unpaid > 0 ? '#B26A00' : 'var(--color-neutral-400)', fontWeight: r.unpaid > 0 ? 600 : 400 }}>{money(r.unpaid)}</span>,
              <span key="d" className="mono" style={{ fontSize: 'var(--text-sm)', color: r.overdue ? '#C13A54' : undefined }}>{r.dueDate ?? '—'}{r.overdue ? ' · 已逾期' : ''}</span>,
              r.settled
                ? pill('#E8F5E9', '#01795D', '已付清')
                : r.status === 'pending_prepay'
                  ? pill('#FDECEA', '#C62828', '待预付')
                  : r.status === 'pending_reconcile'
                    ? pill('#FBF3E2', '#9A7A1C', '已确认应付 · 待对账')
                    : r.status === 'reconciling'
                      ? pill('#E8EAF6', '#3949AB', '对账中')
                      : r.status === 'settling'
                        ? pill('#EDF3FB', '#1D64B0', '结算中 · 待付款')
                        : pill('#F5F5F5', '#9E9E9E', r.payable > 0 ? '部分确认' : '未到确认节点'),
              <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                {r.unpaid > 0.001 && r.status === 'settling' && <Button size="sm" onClick={() => go(r)}>去付款</Button>}
                {r.unpaid > 0.001 && r.status === 'pending_reconcile' && <Button size="sm" variant="ghost" onClick={() => go(r)}>去对账</Button>}
                {r.status === 'pending_prepay' && <Button size="sm" onClick={() => go(r)}>去付预付款</Button>}
              </div>,
            ])}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无应付记录</div>
          )}
        </Card>

        <div style={{ marginTop: 'var(--space-3)', display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={() => navigate('/finance/finance-purchase-payment')}>去付款管理 →</Button>
        </div>
      </div>
    </>
  );
}

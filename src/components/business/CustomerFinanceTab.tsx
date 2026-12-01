/**
 * 客户详情抽屉 · 「结算与资金」TAB
 * 聚合展示：资金概览（预存余额 / 应收未收 / 待开票 / 退货处理中）+ 结算信息（含账期天数、授信额度、客户扣点、税号）
 * + 预存余额与流水（跳转收款管理预收款登记）+ 应收与结算单（跳转销售结算 / 收款管理）+ 退货记录（跳转销售退货）
 * + 结算账户 + 开票信息。
 */
import { useNavigate } from 'react-router-dom';
import { DrawerSection, InfoGrid, InfoItem } from '../common/DetailDrawer';
import Button from '../common/Button';
import StatusTag from '../common/StatusTag';
import { netOf, receivedOf, invoicedOf, type CustomerFinanceSummary } from '../../stores/settlementStore';
import type { CustomerItem } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

const STMT_STATUS_LABEL: Record<string, { label: string; variant: 'warning' | 'info' | 'success' | 'error' | 'default' }> = {
  pending: { label: '待确认', variant: 'warning' },
  confirmed: { label: '结算中', variant: 'info' },
  disputed: { label: '有异议', variant: 'error' },
  closed: { label: '已办结', variant: 'success' },
};

const TXN_TYPE_LABEL: Record<string, { label: string; color: string; sign: string }> = {
  recharge: { label: '预存充值', color: '#01795D', sign: '+' },
  consume: { label: '余额支付', color: '#CB405D', sign: '-' },
  refund: { label: '退货退回', color: '#0F64B5', sign: '+' },
};

interface EditFinanceDraft {
  settlementMethod: string;
  paymentTermDays: string;
  creditLimit: string;
  taxNo: string;
  customerRate: string;
}

interface Props {
  customer: CustomerItem;
  fin: CustomerFinanceSummary;
  editFinance: EditFinanceDraft | null;
  setEditFinance: (v: EditFinanceDraft | null) => void;
}

export default function CustomerFinanceTab({ customer, fin, editFinance, setEditFinance }: Props) {
  const navigate = useNavigate();

  return (
    <>
      {/* 1. 资金概览（四列） */}
      <DrawerSection title="资金概览">
        <InfoGrid cols={4}>
          <InfoItem label="预存余额" mono emph valueStyle={{ color: fin.walletBalance > 0 ? '#01795D' : undefined }}>
            {fin.wallet ? money(fin.walletBalance) : '—'}
          </InfoItem>
          <InfoItem label="应收未收" mono emph valueStyle={{ color: fin.receivableUnpaid > 0 ? 'var(--color-module-current-secondary)' : undefined }}>
            {fin.receivableUnpaid > 0 ? `${money(fin.receivableUnpaid)}（${fin.unpaidStmtCount} 单）` : '¥0'}
          </InfoItem>
          <InfoItem label="待开票" mono>{fin.pendingInvoice > 0 ? money(fin.pendingInvoice) : '¥0'}</InfoItem>
          <InfoItem label="退货处理中" mono>
            {fin.activeReturnCount > 0 ? `${fin.activeReturnCount} 单 / ${money(fin.activeReturnAmount)}` : '0 单'}
          </InfoItem>
        </InfoGrid>
        {fin.viaPlatformSales > 0 && (
          <div style={{ marginTop: 8, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)', padding: '6px 10px', borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-50)' }}>
            经平台销售累计 {money(fin.viaPlatformSales)}，其应收账款归属对应平台客户结算。
          </div>
        )}
      </DrawerSection>

      {/* 2. 结算信息（可编辑：结算方式 / 账期天数 / 授信额度 / 客户扣点 / 税号） */}
      {customer.type !== 'personal' && (
        <DrawerSection title="结算信息">
          {editFinance ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--space-3)' }}>
              <div>
                <label className="drawer-label">结算方式</label>
                <select
                  className="filter-select"
                  style={{ width: '100%' }}
                  value={editFinance.settlementMethod}
                  onChange={(e) => setEditFinance({ ...editFinance, settlementMethod: e.target.value })}
                >
                  <option value="">请选择</option>
                  <option value="月结">月结</option>
                  <option value="季结">季结</option>
                  <option value="见票结算">见票结算</option>
                  <option value="预付">预付（预存）</option>
                  <option value="现款">现款</option>
                </select>
              </div>
              <div>
                <label className="drawer-label">账期天数（天，参考用）</label>
                <input
                  className="filter-input mono"
                  type="number"
                  min={0}
                  max={365}
                  placeholder="如 30"
                  style={{ width: '100%', minWidth: 0 }}
                  value={editFinance.paymentTermDays}
                  onChange={(e) => setEditFinance({ ...editFinance, paymentTermDays: e.target.value })}
                />
              </div>
              <div>
                <label className="drawer-label">授信额度（元，参考用）</label>
                <input
                  className="filter-input mono"
                  type="number"
                  min={0}
                  placeholder="如 200000"
                  style={{ width: '100%', minWidth: 0 }}
                  value={editFinance.creditLimit}
                  onChange={(e) => setEditFinance({ ...editFinance, creditLimit: e.target.value })}
                />
              </div>
              <div>
                <label className="drawer-label">客户扣点（%，0-100）</label>
                <input
                  className="filter-input mono"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="留空=未设置"
                  style={{ width: '100%', minWidth: 0 }}
                  value={editFinance.customerRate}
                  onChange={(e) => setEditFinance({ ...editFinance, customerRate: e.target.value })}
                />
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label className="drawer-label">税号</label>
                <input
                  className="filter-input mono"
                  style={{ width: '100%', minWidth: 0 }}
                  value={editFinance.taxNo}
                  onChange={(e) => setEditFinance({ ...editFinance, taxNo: e.target.value })}
                />
              </div>
            </div>
          ) : (
            <InfoGrid cols={4}>
              <InfoItem label="结算方式" emph>{customer.settlementMethod || '—'}</InfoItem>
              <InfoItem label="账期天数" mono>{customer.paymentTermDays != null ? `${customer.paymentTermDays} 天` : '—'}</InfoItem>
              <InfoItem label="授信额度" mono>{customer.creditLimit != null ? money(customer.creditLimit) : '—'}</InfoItem>
              <InfoItem label="客户扣点" mono emph>{customer.customerRate != null ? `${customer.customerRate}%` : '—'}</InfoItem>
              <InfoItem label="税号" span={2} mono>{customer.taxNo || '—'}</InfoItem>
            </InfoGrid>
          )}
        </DrawerSection>
      )}

      {/* 3. 预存余额与流水 */}
      <DrawerSection
        title={`预存余额${fin.wallet ? `（当前 ${money(fin.walletBalance)}）` : ''}`}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>
            {fin.wallet
              ? `累计充值 ${money(fin.walletRecharged)} · 流水 ${fin.wallet.txns.length} 笔（预存充值与余额支付在财务收款管理操作）`
              : '暂无预存账户（在财务「收款管理」登记预收款后自动建账）'}
          </span>
          <Button size="sm" variant="ghost" onClick={() => navigate('/finance/finance-sales-collection')}>预收款登记 →</Button>
        </div>
        {fin.wallet && fin.wallet.txns.length > 0 && (
          <table className="detail-inline-table">
            <thead>
              <tr><th>时间</th><th>类型</th><th style={{ textAlign: 'right' }}>金额</th><th style={{ textAlign: 'right' }}>变动后余额</th><th>关联单号</th><th>说明</th></tr>
            </thead>
            <tbody>
              {fin.wallet.txns.slice(0, 10).map((t) => {
                const m = TXN_TYPE_LABEL[t.type] ?? { label: t.type, color: 'inherit', sign: '' };
                return (
                  <tr key={t.id}>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{t.time}</td>
                    <td style={{ color: m.color, fontWeight: 'var(--font-medium)' }}>{m.label}</td>
                    <td className="mono" style={{ textAlign: 'right', color: m.color, fontWeight: 'var(--font-medium)' }}>{m.sign}{money(t.amount)}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>{money(t.balanceAfter)}</td>
                    <td className="mono">{t.refCode || '—'}</td>
                    <td style={{ color: 'var(--color-neutral-500)' }}>{t.note || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </DrawerSection>

      {/* 4. 应收与结算单 */}
      <DrawerSection title={`应收与结算单（${fin.statements.length}）`}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
          <Button size="sm" variant="ghost" onClick={() => navigate('/sales/sales-settlement-confirm')}>去销售结算 →</Button>
          <Button size="sm" variant="ghost" onClick={() => navigate('/finance/finance-sales-collection')}>收款登记 →</Button>
        </div>
        {fin.statements.length > 0 ? (
          <table className="detail-inline-table">
            <thead>
              <tr>
                <th>结算单号</th><th>来源</th><th style={{ textAlign: 'right' }}>净额</th>
                <th style={{ textAlign: 'right' }}>已收</th><th style={{ textAlign: 'right' }}>未收</th>
                <th style={{ textAlign: 'right' }}>已开票</th><th>状态</th>
              </tr>
            </thead>
            <tbody>
              {fin.statements.map((s) => {
                const net = netOf(s);
                const rec = receivedOf(s);
                const inv = invoicedOf(s);
                const unpaid = Math.max(0, net - rec);
                const st = STMT_STATUS_LABEL[s.status] ?? { label: s.status, variant: 'default' as const };
                return (
                  <tr key={s.id}>
                    <td className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{s.code}</td>
                    <td>{s.source === 'customer' ? '客户发起' : '淡茶发起'}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>{money(net)}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>{money(rec)}</td>
                    <td className="mono" style={{ textAlign: 'right', color: unpaid > 0 ? 'var(--color-module-current-secondary)' : undefined, fontWeight: unpaid > 0 ? 'var(--font-semibold)' : undefined }}>{money(unpaid)}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>{money(inv)}</td>
                    <td><StatusTag variant={st.variant} label={st.label} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div style={{ padding: 'var(--space-3)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无销售结算单</div>
        )}
      </DrawerSection>

      {/* 5. 退货记录 */}
      <DrawerSection title={`退货记录（${fin.returns.length}）`}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 'var(--space-2)' }}>
          <Button size="sm" variant="ghost" onClick={() => navigate('/sales/sales-return')}>去销售退货 →</Button>
        </div>
        {fin.returns.length > 0 ? (
          <table className="detail-inline-table">
            <thead>
              <tr><th>退货单号</th><th>关联履约单</th><th>方案</th><th style={{ textAlign: 'right' }}>金额</th><th>状态</th><th>发起日期</th></tr>
            </thead>
            <tbody>
              {fin.returns.map((r) => (
                <tr key={r.id}>
                  <td className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{r.code}</td>
                  <td className="mono">{r.sourceOrderCode}</td>
                  <td>{r.solution === 'refund' ? '退款' : '换货'}</td>
                  <td className="mono" style={{ textAlign: 'right', color: '#CB405D' }}>{money(r.refundAmount)}</td>
                  <td>{r.status}</td>
                  <td className="mono">{r.applyTime}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div style={{ padding: 'var(--space-3)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无退货记录</div>
        )}
      </DrawerSection>

      {/* 6. 结算账户 */}
      {customer.type !== 'personal' && (
        <DrawerSection title={`结算账户（${(customer.bankAccounts ?? []).length}）`}>
          {(customer.bankAccounts ?? []).length > 0 ? (
            <table className="detail-inline-table">
              <thead><tr><th>户名</th><th>账号</th><th>开户行</th><th>行号</th></tr></thead>
              <tbody>
                {(customer.bankAccounts ?? []).map((b, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 'var(--font-medium)' }}>{b.accountName}</td>
                    <td className="mono">{b.accountNo}</td>
                    <td>{b.bankName}</td>
                    <td className="mono">{b.bankNo || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div style={{ padding: 'var(--space-3)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无结算账户（收款登记手填新账户后自动回写）</div>
          )}
        </DrawerSection>
      )}

      {/* 7. 开票信息 */}
      {customer.type !== 'personal' && (
        <DrawerSection title={`开票信息（${(customer.invoiceInfos ?? []).length}）`}>
          {(customer.invoiceInfos ?? []).length > 0 ? (
            <table className="detail-inline-table">
              <thead><tr><th>发票主体</th><th>税号</th><th>税率</th></tr></thead>
              <tbody>
                {(customer.invoiceInfos ?? []).map((inv, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 'var(--font-medium)' }}>{inv.invoiceEntity}</td>
                    <td className="mono">{inv.taxNo}</td>
                    <td className="mono">{inv.taxRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div style={{ padding: 'var(--space-3)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无开票信息</div>
          )}
        </DrawerSection>
      )}
    </>
  );
}

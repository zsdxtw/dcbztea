/**
 * 采购 · 概览（设计文档 6.1）
 * 统计卡、待办、近期采购单全部取采购单真实数据。
 */
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf, PURCHASE_CONFIRM_LABELS } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

export default function PurchaseOverview() {
  const navigate = useNavigate();
  const docs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const returns = usePurchaseStore((s) => s.returns);
  const inv = useInventoryStore();

  const stats = useMemo(() => {
    const pending = docs.filter((d) => d.confirmStatus === 'pending').length;
    const reconcile = docs.filter((d) => d.settleStatus === 'pending_reconcile').length;
    const amount = docs.filter((d) => d.confirmStatus === 'confirmed' || d.confirmStatus === 'pending').reduce((s, d) => s + d.amount, 0);
    const pendingReceipt = docs.flatMap((d) => d.shipments ?? []).filter((s) => s.destination === 'own_warehouse' && s.status === 'in_transit').length;
    const pendingPayable = docs.flatMap((d) => d.shipments ?? []).filter((s) => s.status !== 'void' && !s.payableConfirmed).length;
    return { pending, reconcile, amount, pendingReceipt, pendingPayable };
  }, [docs]);

  const recent = [...docs].sort((a, b) => b.createTime.localeCompare(a.createTime)).slice(0, 8);
  const byType = (['inbound', 'direct', 'transfer'] as const).map((t) => ({ t, count: docs.filter((d) => purchaseBusinessTypeOf(d) === t).length, amount: docs.filter((d) => purchaseBusinessTypeOf(d) === t).reduce((s, d) => s + d.amount, 0) }));

  const card = (label: string, value: string, sub: string, onClick?: () => void) => (
    <div onClick={onClick} style={{ flex: 1, minWidth: 180, padding: 'var(--space-4)', background: '#fff', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-lg)', cursor: onClick ? 'pointer' : undefined }}>
      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{label}</div>
      <div className="mono" style={{ fontSize: 24, fontWeight: 600, color: 'var(--color-module-current-base)', marginTop: 4 }}>{value}</div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>{sub}</div>
    </div>
  );

  return (
    <>
      <ContentHeader title="采购概览" breadcrumbs={['采购', '概览']} actions={<Button onClick={() => navigate('/purchase/purchase-orders')}>采购订单 →</Button>} />
      <div className="content-body">
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
          {card('待确认采购单', String(stats.pending), '等待供货方接单 / 采购员代确认', () => navigate('/purchase/purchase-orders'))}
          {card('待对账', String(stats.reconcile), '应付已确认，等待生成采购结算单', () => navigate('/purchase/purchase-statements?view=po'))}
          {card('在途采购金额', money(stats.amount), '已确认 / 待确认采购单合计', () => navigate('/purchase/purchase-orders'))}
          {card('待收货发货单', String(stats.pendingReceipt), '入自有仓、还在途', () => navigate('/inventory/inventory-purchase-receipt'))}
          {card('待确认应付', String(stats.pendingPayable), '直发 / 寄存发货单待交付确认', () => navigate('/purchase/direct-delivery-confirm'))}
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-4)', flexWrap: 'wrap' }}>
          {byType.map((b) => (
            <Card key={b.t} title={PURCHASE_BUSINESS_TYPE_LABELS[b.t]} style={{ flex: 1, minWidth: 220 }}>
              <div className="mono" style={{ fontSize: 20, fontWeight: 600 }}>{b.count} 单</div>
              <div className="mono" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginTop: 2 }}>{money(b.amount)}</div>
            </Card>
          ))}
          <Card title="库存与预警" style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontSize: 'var(--text-sm)' }}>平台可用 <strong className="mono">{inv.summary().available}</strong> · 在途 <strong className="mono">{inv.summary().inTransit}</strong></div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 4 }}>采购申请 {applications.filter((a) => a.status === 'pending').length} 张待下单 · 采购退货 {returns.filter((r) => r.status !== 'done' && r.status !== 'cancelled').length} 张处理中</div>
            <Button size="sm" variant="ghost" style={{ marginTop: 6 }} onClick={() => navigate('/inventory/inventory-overview')}>库存总览 →</Button>
          </Card>
        </div>

        <Card title="近期采购单" style={{ padding: 0 }}>
          <Table
            headers={['采购单号', '采购类型', '供货方', '采购金额', '确认状态', '执行状态', '下单时间']}
            rows={recent.map((d) => [
              <span key="c" className="cell-mono-emph">{d.code}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_BUSINESS_TYPE_LABELS[purchaseBusinessTypeOf(d)]}</span>,
              <span key="s" className="cell-emph">{d.supplierName || '—'}</span>,
              <span key="a" className="mono">{money(d.amount)}</span>,
              <span key="ct" style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending']}</span>,
              <span key="et" style={{ fontSize: 'var(--text-sm)' }}>{d.execStatus === 'completed' ? '已完成' : d.execStatus === 'fully_ship' ? '全部发货' : d.execStatus === 'partial_ship' ? '部分发货' : '待发货'}</span>,
              <span key="tt" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{d.createTime}</span>,
            ])}
          />
        </Card>
      </div>
    </>
  );
}

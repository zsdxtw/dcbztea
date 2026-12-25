/**
 * 统计 · 采购分析（第三期：接真实采购单数据）
 */
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import LineChart from '../../components/charts/LineChart';
import PieChart from '../../components/charts/PieChart';
import Button from '../../components/common/Button';
import Table from '../../components/common/Table';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { teaProducts } from '../../data/teaProducts';
import { PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf } from '../../types';

const COLORS = ['#01795D', '#0F64B5', '#CB405D', '#eb5c20', '#9D73BD', '#5F4027', '#FD7E99'];

export default function StatisticsPurchase() {
  const docs = usePurchaseStore((s) => s.docs).filter((d) => d.confirmStatus !== 'cancelled' && d.confirmStatus !== 'rejected');
  const typeRows = (['inbound', 'direct', 'transfer'] as const).map((t) => ({
    name: PURCHASE_BUSINESS_TYPE_LABELS[t],
    value: docs.filter((d) => purchaseBusinessTypeOf(d) === t).reduce((s, d) => s + d.amount, 0),
  }));
  const categoryMap = new Map<string, number>();
  for (const d of docs) {
    for (const it of d.items) {
      const p = teaProducts.find((x) => x.id === it.productId);
      const cat = (p?.category ?? '其他').split('-')[0];
      categoryMap.set(cat, (categoryMap.get(cat) ?? 0) + it.price * it.quantity);
    }
  }
  const categoryRows = [...categoryMap.entries()].sort((a, b) => b[1] - a[1]).map(([name, value], i) => ({ name, value, color: COLORS[i % COLORS.length] }));

  /** 近 7 天采购额（按下单日期聚合） */
  const days = [...Array(7)].map((_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const dayAmounts = days.map((day) => docs.filter((d) => d.createTime.slice(5, 10) === day).reduce((s, d) => s + d.amount, 0));

  const total = docs.reduce((s, d) => s + d.amount, 0);
  const payable = docs.reduce((s, d) => s + (d.payableAmount ?? 0), 0);

  return (
    <>
      <ContentHeader title="采购分析" breadcrumbs={['统计', '采购分析']} actions={<Button variant="ghost">导出报表</Button>} />
      <div className="content-body">
        <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-4)', flexWrap: 'wrap' }}>
          <Card title="采购单量" style={{ flex: 1 }}><div className="mono" style={{ fontSize: 24, fontWeight: 600 }}>{docs.length} 单</div></Card>
          <Card title="采购金额" style={{ flex: 1 }}><div className="mono" style={{ fontSize: 24, fontWeight: 600 }}>¥{Math.round(total).toLocaleString()}</div></Card>
          <Card title="已确认应付" style={{ flex: 1 }}><div className="mono" style={{ fontSize: 24, fontWeight: 600, color: '#01795D' }}>¥{Math.round(payable).toLocaleString()}</div></Card>
        </div>
        <div className="grid-2" style={{ marginBottom: 'var(--space-4)' }}>
          <Card title="近 7 天采购额">
            <LineChart data={{ labels: days, series: [{ name: '采购额', color: 'var(--color-tea-green)', data: dayAmounts }] }} />
          </Card>
          <Card title="采购类型占比">
            <PieChart data={typeRows.map((r, i) => ({ ...r, color: COLORS[i % COLORS.length] }))} />
          </Card>
        </div>
        <div className="grid-2">
          <Card title="茶类采购金额占比">
            <PieChart data={categoryRows} />
          </Card>
          <Card title="采购金额明细（按茶类）" style={{ padding: 0 }}>
            <Table
              headers={['茶类', '采购金额', '占比']}
              rows={categoryRows.map((r) => [
                <span key="n" className="cell-emph">{r.name}</span>,
                <span key="v" className="mono">¥{Math.round(r.value).toLocaleString()}</span>,
                <span key="p" className="mono">{total > 0 ? `${Math.round((r.value / total) * 100)}%` : '—'}</span>,
              ])}
            />
          </Card>
        </div>
      </div>
    </>
  );
}

/**
 * 统计 · 库存分析（第三期：接库存台账）
 */
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import PieChart from '../../components/charts/PieChart';
import Table from '../../components/common/Table';
import { useInventoryStore } from '../../stores/inventoryStore';
import { productDisplayName } from '../../utils/productSpec';

const COLORS = ['#01795D', '#0F64B5', '#CB405D', '#eb5c20', '#9D73BD', '#5F4027', '#7BA6D1'];

export default function StatisticsInventory() {
  const batches = useInventoryStore((s) => s.batches);
  const inv = useInventoryStore();
  const summary = inv.summary();
  const byWarehouse = inv.warehouses.map((w) => {
    const s = inv.warehouseSummary(w.id);
    return { name: w.name, value: s.available, amount: s.value };
  }).filter((x) => x.value > 0 || x.amount > 0);
  const productMap = new Map<string, { name: string; qty: number; value: number }>();
  for (const b of batches) {
    const cur = productMap.get(b.productId) ?? { name: productDisplayName(b.productName, b.productId), qty: 0, value: 0 };
    cur.qty += Math.max(0, b.qty - b.reserved - b.unavailable);
    cur.value += b.qty * b.cost;
    productMap.set(b.productId, cur);
  }
  const productRows = [...productMap.values()].sort((a, b) => b.value - a.value).slice(0, 20);

  return (
    <>
      <ContentHeader title="库存分析" breadcrumbs={['统计', '库存分析']} />
      <div className="content-body">
        <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-4)', flexWrap: 'wrap' }}>
          <Card title="平台可用" style={{ flex: 1 }}><div className="mono" style={{ fontSize: 24, fontWeight: 600 }}>{summary.available}</div><div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>自有仓 {summary.ownAvailable} · 寄售 {summary.consignAvailable}</div></Card>
          <Card title="库存金额" style={{ flex: 1 }}><div className="mono" style={{ fontSize: 24, fontWeight: 600 }}>¥{Math.round(summary.value).toLocaleString()}</div><div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>按批次成本</div></Card>
          <Card title="在途 / 预留" style={{ flex: 1 }}><div className="mono" style={{ fontSize: 24, fontWeight: 600 }}>{summary.inTransit} / {summary.reserved}</div><div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>在途 / 预留</div></Card>
        </div>
        <div className="grid-2">
          <Card title="各仓可用库存分布">
            <PieChart data={byWarehouse.map((w, i) => ({ name: w.name, value: w.value, color: COLORS[i % COLORS.length] }))} />
          </Card>
          <Card title="库存金额 TOP 20" style={{ padding: 0 }}>
            <Table
              headers={['商品', '可用数量', '库存金额']}
              rows={productRows.map((p) => [
                <span key="n" className="cell-emph">{p.name}</span>,
                <span key="q" className="mono">{p.qty}</span>,
                <span key="v" className="mono">¥{Math.round(p.value).toLocaleString()}</span>,
              ])}
            />
          </Card>
        </div>
      </div>
    </>
  );
}

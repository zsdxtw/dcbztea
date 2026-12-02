/**
 * 仓储 · 仓储设置 · 库存规则（设计文档 6.2 / 8.7）
 * 安全库存、临期预警天数；安全库存用于库存总览的预警与建议补货量。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';

const KEY = 'tea_inventory_safety';
const EXP_KEY = 'tea_inventory_expiry_days';

const load = (): Record<string, number> => {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch { /* ignore */ }
  return {};
};

export default function InventoryAlertSettings() {
  const batches = useInventoryStore((s) => s.batches);
  const [safety, setSafety] = useState<Record<string, number>>(load);
  const [expiryDays, setExpiryDays] = useState<number>(() => Number(localStorage.getItem(EXP_KEY) ?? 90));
  const [notice, setNotice] = useState('');

  const products = useMemo(() => teaProducts.map((p) => ({ id: p.id, name: p.name, available: useInventoryStore.getState().platformAvailableOf(p.id) })), [batches]);

  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(safety));
    localStorage.setItem(EXP_KEY, String(expiryDays));
    setNotice('库存规则已保存，库存总览的预警和建议补货量已按新规则计算');
    setTimeout(() => setNotice(''), 3000);
  };

  return (
    <>
      <ContentHeader title="库存规则" breadcrumbs={['仓储', '仓储设置', '库存规则']} actions={<Button onClick={save}>保存规则</Button>} />
      <div className="content-body">
        {notice && <div style={{ padding: '10px 14px', background: '#E8F5E9', color: '#01795D', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-3)' }}>{notice}</div>}
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          安全库存按商品维护：平台可用低于安全库存时进入库存预警，建议补货量 = 安全库存 − 平台可用。
          临期预警天数用于库存总览的批次临期提示（第三期）。
        </div>
        <Card title="临期预警" style={{ marginBottom: 'var(--space-4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <span style={{ fontSize: 'var(--text-sm)' }}>提前预警天数</span>
            <input className="filter-input mono" style={{ width: 120 }} type="number" min={1} value={expiryDays} onChange={(e) => setExpiryDays(Number(e.target.value) || 90)} />
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>按生产日期 + 商品保质期计算</span>
          </div>
        </Card>
        <Card title="安全库存（按商品）" style={{ padding: 0 }}>
          <Table
            headers={['商品', '平台可用', '安全库存', '状态']}
            rows={products.slice(0, 80).map((p) => {
              const s = safety[p.id] ?? 50;
              return [
                <span key="n" className="cell-emph">{p.name}</span>,
                <span key="a" className="mono">{p.available}</span>,
                <input key="s" className="filter-input mono" style={{ width: 100 }} type="number" min={0} value={s} onChange={(e) => setSafety((m) => ({ ...m, [p.id]: Number(e.target.value) || 0 }))} />,
                <span key="st" style={{ fontSize: 'var(--text-xs)', color: p.available < s ? '#C13A54' : '#01795D' }}>{p.available < s ? `低于安全库存，建议补 ${s - p.available}` : '正常'}</span>,
              ];
            })}
          />
        </Card>
      </div>
    </>
  );
}

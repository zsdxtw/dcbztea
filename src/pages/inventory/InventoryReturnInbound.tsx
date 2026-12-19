/**
 * 仓储 · 出入库作业 · 退货入库（设计文档 7.7 / 第三期）
 * 客户寄回的货质检后入库：良品进入可用库存，次品进入不可用；入库单 RK-。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useReturnStore } from '../../stores/returnStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';
import { productDisplayName } from '../../utils/productSpec';

const today = () => new Date().toISOString().slice(0, 10);

export default function InventoryReturnInbound() {
  const returns = useReturnStore((s) => s.returns);
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [lines, setLines] = useState<{ productId: string; productName: string; qty: number; good: string; bad: string; batchNo: string; productionDate: string }[]>([]);
  const [notice, setNotice] = useState('');

  const list = useMemo(() => returns.filter((r) => r.status === 'shipped'), [returns]);
  const current = returns.find((r) => r.id === inspecting);

  const open = (id: string) => {
    const ret = returns.find((r) => r.id === id);
    if (!ret) return;
    setInspecting(id);
    setLines(ret.items.map((it) => {
      const p = teaProducts.find((x) => x.name === it.productName);
      return {
        productId: it.productId ?? p?.id ?? it.productName,
        productName: it.productName, qty: it.quantity,
        good: String(it.quantity), bad: '0',
        batchNo: `RT${today().replace(/-/g, '')}${String(Math.floor(Math.random() * 900) + 100)}`,
        productionDate: today(),
      };
    }));
    setNotice('');
  };

  const submit = () => {
    if (!current) return;
    const wh = useInventoryStore.getState().defaultInboundWarehouse();
    const valid = lines.filter((l) => Number(l.good) > 0 || Number(l.bad) > 0);
    if (valid.length === 0) { setNotice('请填写良品或次品数量'); return; }
    useInventoryStore.getState().postInbound({
      type: 'return', sourceCode: current.code, warehouseId: wh?.id ?? 'wh-ind-01', operator: '仓管',
      items: valid.map((l) => ({
        productId: l.productId, qty: Number(l.good) + Number(l.bad),
        qualifiedQty: Number(l.good), unqualifiedQty: Number(l.bad),
        batchNo: l.batchNo, productionDate: l.productionDate,
        cost: Math.round((teaProducts.find((p) => p.id === l.productId)?.salesPrice ?? 100) * 0.62),
      })),
    });
    useReturnStore.getState().setStatus(current.id, 'received', `质检入库：良品 ${valid.reduce((s, l) => s + Number(l.good), 0)} 件，次品 ${valid.reduce((s, l) => s + Number(l.bad), 0)} 件`);
    setInspecting(null);
  };

  return (
    <>
      <ContentHeader title="退货入库" breadcrumbs={['仓储', '出入库作业', '退货入库']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          客户寄回的退货在「销售退货」里确认寄回后进入这里：<strong>质检入库</strong>。良品进入可用库存，次品进入不可用数量，入库单 <span className="mono">RK-</span>。
        </div>
        <Card style={{ padding: 0 }}>
          <Table
            headers={['退货单号', '原销售单', '客户', '退货商品 / 数量', '处理方案', '寄回物流', '状态', '操作']}
            rows={list.map((r) => [
              <span key="c" className="cell-mono-emph">{r.code}</span>,
              <span key="o" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.sourceOrderCode}</span>,
              <span key="cu" style={{ fontSize: 'var(--text-sm)' }}>{r.customerName}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{r.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.quantity}`).join('、')}</span>,
              <span key="s" style={{ fontSize: 'var(--text-sm)' }}>{r.solution === 'refund' ? '退款' : '换货'}</span>,
              <span key="l" style={{ fontSize: 'var(--text-sm)' }}>{r.returnLogistics ? `${r.returnLogistics.company} ${r.returnLogistics.trackingNo}` : '—'}</span>,
              <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: '#E1F5FE', color: '#0277BD' }}>待质检</span>,
              <Button key="act" size="sm" onClick={() => open(r.id)}>质检入库</Button>,
            ])}
          />
          {list.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无待质检的退货。客户寄回后在此质检入库。</div>}
        </Card>
      </div>

      {current && (
        <div className="category-dialog-overlay" onClick={() => setInspecting(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 900, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>退货质检入库 · {current.code}</div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>退货数量</th><th>良品</th><th>次品</th><th>批次号</th><th>生产日期</th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.productId + i}>
                    <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, l.productId)}</td>
                    <td className="mono">{l.qty}</td>
                    <td><input className="filter-input mono" style={{ width: 80 }} type="number" min={0} value={l.good} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, good: e.target.value } : x)))} /></td>
                    <td><input className="filter-input mono" style={{ width: 80 }} type="number" min={0} value={l.bad} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, bad: e.target.value } : x)))} /></td>
                    <td><input className="filter-input mono" style={{ width: 140 }} value={l.batchNo} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, batchNo: e.target.value } : x)))} /></td>
                    <td><input className="filter-input" style={{ width: 130 }} type="date" value={l.productionDate} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, productionDate: e.target.value } : x)))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setInspecting(null)}>取消</Button>
              <Button onClick={submit}>确认入库</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * 仓储 · 库内作业 · 库存盘点（设计文档 7.7）
 * 新建盘点（记下账面数量）→ 录入实盘 → 提交差异 → 审核通过后按实盘调整库存。
 */
import { useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useInventoryStore } from '../../stores/inventoryStore';
import { productDisplayName } from '../../utils/productSpec';
import type { StocktakeDoc } from '../../types';

export default function InventoryCheck() {
  const stocktakes = useInventoryStore((s) => s.stocktakes);
  const warehouses = useInventoryStore((s) => s.warehouses).filter((w) => (w.category === 'independent' || w.category === 'store') && w.enabled);
  const [tab, setTab] = useState<'counting' | 'pending_review' | 'done'>('counting');
  const [open, setOpen] = useState(false);
  const [whId, setWhId] = useState(warehouses[0]?.id ?? '');
  const [editing, setEditing] = useState<StocktakeDoc | null>(null);
  const [actuals, setActuals] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');

  const shown = stocktakes.filter((s) => s.status === tab);

  const create = () => {
    if (!whId) { setNotice('请选择仓库'); return; }
    useInventoryStore.getState().createStocktake({ warehouseId: whId, operator: '仓管' });
    setOpen(false); setNotice('');
  };
  const openEdit = (d: StocktakeDoc) => {
    setEditing(d);
    setActuals(Object.fromEntries(d.items.map((it) => [`${it.productId}|${it.batchNo}`, String(it.actualQty)])));
  };
  const saveEdit = (submit: boolean) => {
    if (!editing) return;
    const rows = editing.items.map((it) => ({ productId: it.productId, batchNo: it.batchNo, actualQty: Number(actuals[`${it.productId}|${it.batchNo}`] ?? it.actualQty) }));
    useInventoryStore.getState().updateStocktakeActual(editing.id, rows);
    if (submit) useInventoryStore.getState().submitStocktake(editing.id);
    setEditing(null);
  };
  const approve = (id: string) => {
    const r = useInventoryStore.getState().approveStocktake(id);
    if (!r.ok) alert(r.msg);
  };

  return (
    <>
      <ContentHeader title="库存盘点" breadcrumbs={['仓储', '库内作业', '库存盘点']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          盘点单 <span className="mono">CCPD-</span>：新建时记下账面数量 → 录入实盘 → 提交差异 → 审核通过。审核后生成盘盈 / 盘亏调整流水，库存变为实盘数量。只盘<strong>自有仓</strong>。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['counting', '盘点中'], ['pending_review', '待审核'], ['done', '已完成']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {label}<span className="tab-card-simple-count">{stocktakes.filter((s) => s.status === k).length}</span>
            </button>
          ))}
          <span style={{ marginLeft: 'auto' }}><Button onClick={() => { setOpen(true); setNotice(''); }}>新建盘点</Button></span>
        </div>
        <Card style={{ padding: 0 }}>
          <Table
            headers={['盘点单号', '仓库', '商品行数', '差异', '状态', '创建时间', '操作']}
            rows={shown.map((d) => {
              const diff = d.items.reduce((s, it) => s + (it.actualQty - it.bookQty), 0);
              return [
                <span key="c" className="cell-mono-emph">{d.code}</span>,
                <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{d.warehouseName}</span>,
                <span key="n" className="mono">{d.items.length}</span>,
                <span key="d" className="mono" style={{ color: diff === 0 ? 'var(--color-neutral-400)' : diff > 0 ? '#01795D' : '#C13A54' }}>{diff > 0 ? `+${diff}` : diff}</span>,
                <span key="s" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: d.status === 'done' ? '#E8F5E9' : d.status === 'pending_review' ? '#FBF3E2' : '#E1F5FE', color: d.status === 'done' ? '#01795D' : d.status === 'pending_review' ? '#9A7A1C' : '#0277BD' }}>
                  {d.status === 'done' ? '已完成' : d.status === 'pending_review' ? '待审核' : '盘点中'}
                </span>,
                <span key="t" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{d.createTime}</span>,
                <div key="act" className="row-actions">
                  {d.status === 'counting' && <Button size="sm" onClick={() => openEdit(d)}>录入实盘</Button>}
                  {d.status === 'pending_review' && <Button size="sm" onClick={() => approve(d.id)}>审核通过</Button>}
                  {d.status === 'pending_review' && <Button size="sm" variant="ghost" onClick={() => openEdit(d)}>查看</Button>}
                </div>,
              ];
            })}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无盘点单</div>}
        </Card>
      </div>

      {open && (
        <div className="category-dialog-overlay" onClick={() => setOpen(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 480 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>新建盘点</div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">盘点仓库（自有仓）*</label>
              <select className="filter-select" style={{ width: '100%' }} value={whId} onChange={(e) => setWhId(e.target.value)}>
                <option value="">请选择</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-3)' }}>默认盘点该仓全部有库存的商品和批次。</div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setOpen(false)}>取消</Button>
              <Button onClick={create}>创建盘点单</Button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div className="category-dialog-overlay" onClick={() => setEditing(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 760, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>盘点录入 · {editing.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>{editing.warehouseName} · 实盘数量与账面不一致时提交差异</div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>批次</th><th>账面数量</th><th>实盘数量</th><th>差异</th></tr></thead>
              <tbody>
                {editing.items.map((it) => {
                  const key = `${it.productId}|${it.batchNo}`;
                  const act = Number(actuals[key] ?? it.actualQty);
                  return (
                    <tr key={key}>
                      <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                      <td className="mono" style={{ fontSize: 'var(--text-xs)' }}>{it.batchNo}</td>
                      <td className="mono">{it.bookQty}</td>
                      <td><input className="filter-input mono" style={{ width: 90 }} type="number" min={0} value={actuals[key] ?? ''} disabled={editing.status !== 'counting'} onChange={(e) => setActuals((m) => ({ ...m, [key]: e.target.value }))} /></td>
                      <td className="mono" style={{ color: act === it.bookQty ? 'var(--color-neutral-400)' : act > it.bookQty ? '#01795D' : '#C13A54' }}>{act === it.bookQty ? '0' : act > it.bookQty ? `+${act - it.bookQty}` : act - it.bookQty}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setEditing(null)}>关闭</Button>
              {editing.status === 'counting' && <Button variant="ghost" onClick={() => saveEdit(false)}>暂存</Button>}
              {editing.status === 'counting' && <Button onClick={() => saveEdit(true)}>提交差异</Button>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

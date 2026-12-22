/**
 * 仓储 · 库内作业 · 库存调拨（设计文档 7.7）
 * 调出、在途、调入三步；可在自有仓之间，也可从合作仓调回自有仓。
 */
import { useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';
import { productDisplayName } from '../../utils/productSpec';

export default function InventoryTransfer() {
  const transfers = useInventoryStore((s) => s.transfers);
  const warehouses = useInventoryStore((s) => s.warehouses).filter((w) => w.enabled);
  const [tab, setTab] = useState<'pending' | 'in_transit' | 'done'>('pending');
  const [open, setOpen] = useState(false);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [productId, setProductId] = useState(teaProducts[0].id);
  const [qty, setQty] = useState('1');
  const [notice, setNotice] = useState('');
  const [receiving, setReceiving] = useState<string | null>(null);
  const [receivedQty, setReceivedQty] = useState<Record<string, string>>({});

  const shown = transfers.filter((t) => t.status === tab);

  const create = () => {
    const r = useInventoryStore.getState().createTransfer({ fromWarehouseId: fromId, toWarehouseId: toId, items: [{ productId, qty: Number(qty) }] });
    if (!r.ok) { setNotice(r.msg); return; }
    setOpen(false); setNotice('');
  };
  const confirmOut = (id: string) => {
    const r = useInventoryStore.getState().confirmTransferOut(id);
    if (!r.ok) alert(r.msg);
  };
  const openReceive = (id: string) => {
    const t = transfers.find((x) => x.id === id);
    if (!t) return;
    setReceiving(id);
    setReceivedQty(Object.fromEntries(t.items.map((it) => [it.productId, String(it.qty)])));
  };
  const submitReceive = () => {
    if (!receiving) return;
    const r = useInventoryStore.getState().receiveTransfer(receiving, Object.fromEntries(Object.entries(receivedQty).map(([k, v]) => [k, Number(v)])));
    if (!r.ok) { alert(r.msg); return; }
    setReceiving(null);
  };

  return (
    <>
      <ContentHeader title="库存调拨" breadcrumbs={['仓储', '库内作业', '库存调拨']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          调拨单 <span className="mono">CCDB-</span>：待调出 → 在途 → 收货确认。从合作仓调出时只能调该仓的<strong>寄存可用量</strong>；调出仓确认后记在途，调入仓收货后增加库存。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待调出'], ['in_transit', '在途'], ['done', '已完成']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {label}<span className="tab-card-simple-count">{transfers.filter((t) => t.status === k).length}</span>
            </button>
          ))}
          <span style={{ marginLeft: 'auto' }}><Button onClick={() => { setOpen(true); setNotice(''); setFromId(warehouses[0]?.id ?? ''); setToId(''); }}>新建调拨</Button></span>
        </div>
        <Card style={{ padding: 0 }}>
          <Table
            headers={['调拨单号', '调出仓', '调入仓', '商品 / 数量', '状态', '创建时间', '操作']}
            rows={shown.map((t) => [
              <span key="c" className="cell-mono-emph">{t.code}</span>,
              <span key="f" style={{ fontSize: 'var(--text-sm)' }}>{t.fromWarehouseName}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{t.toWarehouseName}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{t.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.receivedQty ?? it.qty}`).join('、')}</span>,
              <span key="s" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: t.status === 'done' ? '#E8F5E9' : t.status === 'in_transit' ? '#E1F5FE' : '#FBF3E2', color: t.status === 'done' ? '#01795D' : t.status === 'in_transit' ? '#0277BD' : '#9A7A1C' }}>
                {t.status === 'done' ? '已完成' : t.status === 'in_transit' ? '在途' : '待调出'}
              </span>,
              <span key="d" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{t.createTime}</span>,
              <div key="act" className="row-actions">
                {t.status === 'pending' && <Button size="sm" onClick={() => confirmOut(t.id)}>调出确认</Button>}
                {t.status === 'in_transit' && <Button size="sm" onClick={() => openReceive(t.id)}>收货确认</Button>}
              </div>,
            ])}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无调拨单</div>}
        </Card>
      </div>

      {open && (
        <div className="category-dialog-overlay" onClick={() => setOpen(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 560 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>新建调拨</div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">调出仓 *</label>
              <select className="filter-select" style={{ width: '100%' }} value={fromId} onChange={(e) => setFromId(e.target.value)}>
                <option value="">请选择</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.category === 'partner' ? '（合作仓·寄存）' : w.category === 'external' ? '（外部仓）' : ''}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">调入仓 *</label>
              <select className="filter-select" style={{ width: '100%' }} value={toId} onChange={(e) => setToId(e.target.value)}>
                <option value="">请选择</option>
                {warehouses.filter((w) => w.id !== fromId).map((w) => <option key={w.id} value={w.id}>{w.name}{w.category === 'partner' ? '（合作仓·寄存）' : w.category === 'external' ? '（外部仓）' : ''}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 2 }}>
                <label className="drawer-label">商品</label>
                <select className="filter-select" style={{ width: '100%' }} value={productId} onChange={(e) => setProductId(e.target.value)}>
                  {teaProducts.map((p) => <option key={p.id} value={p.id}>{productDisplayName(p.name, p.id)}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">数量</label>
                <input className="filter-input mono" style={{ width: '100%' }} type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />
              </div>
            </div>
            {fromId && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-3)' }}>
              调出仓可用：<strong className="mono">{useInventoryStore.getState().availableOf(productId, fromId)}</strong> 件
            </div>}
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setOpen(false)}>取消</Button>
              <Button onClick={create}>创建调拨单</Button>
            </div>
          </div>
        </div>
      )}

      {receiving && (() => {
        const t = transfers.find((x) => x.id === receiving);
        if (!t) return null;
        return (
          <div className="category-dialog-overlay" onClick={() => setReceiving(null)}>
            <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 560 }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>调入收货 · {t.code}</div>
              {t.items.map((it) => (
                <div key={it.productId} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
                  <span style={{ flex: 1, fontSize: 'var(--text-sm)' }}>{productDisplayName(it.productName, it.productId)}</span>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>应调 {it.qty}</span>
                  <input className="filter-input mono" style={{ width: 110 }} type="number" value={receivedQty[it.productId] ?? ''} onChange={(e) => setReceivedQty((m) => ({ ...m, [it.productId]: e.target.value }))} />
                </div>
              ))}
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-3)' }}>短少的数量留在调拨在途，查明原因后用其他出入库调整。</div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
                <Button variant="ghost" onClick={() => setReceiving(null)}>取消</Button>
                <Button onClick={submitReceive}>确认收货</Button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}

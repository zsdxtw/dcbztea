/**
 * 仓储 · 出入库作业 · 其他出入库（设计文档 7.7）
 * 入库：盘盈、赠品、样品归还；出库：报损、样品、领用。只对自有仓，原因必填，审核后过账。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useInventoryStore } from '../../stores/inventoryStore';
import { teaProducts } from '../../data/teaProducts';
import { productDisplayName } from '../../utils/productSpec';

const IN_TYPES = ['盘盈', '赠品', '样品归还'];
const OUT_TYPES = ['报损', '样品', '领用'];

export default function InventoryOtherIO() {
  const otherIos = useInventoryStore((s) => s.otherIos);
  const warehouses = useInventoryStore((s) => s.warehouses).filter((w) => w.category === 'independent' || w.category === 'store');
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<'in' | 'out'>('in');
  const [type, setType] = useState(IN_TYPES[0]);
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState(teaProducts[0].id);
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');

  const shown = useMemo(() => otherIos.filter((x) => (tab === 'pending' ? x.status === 'pending' : tab === 'done' ? x.status === 'done' : true)), [otherIos, tab]);

  const submit = () => {
    if (!warehouseId) { setNotice('请选择仓库'); return; }
    if (!reason.trim()) { setNotice('请填写原因'); return; }
    if (!(Number(qty) > 0)) { setNotice('请填写数量'); return; }
    useInventoryStore.getState().createOtherIo({
      direction, type, warehouseId, reason: reason.trim(), operator: '仓管',
      items: [{ productId, qty: Number(qty) }],
    });
    setOpen(false); setNotice(''); setReason(''); setQty('1');
  };

  const approve = (id: string) => {
    const r = useInventoryStore.getState().approveOtherIo(id);
    if (!r.ok) alert(r.msg);
  };

  return (
    <>
      <ContentHeader title="其他出入库" breadcrumbs={['仓储', '出入库作业', '其他出入库']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          只对<strong>自有仓</strong>。入库：盘盈、赠品、样品归还；出库：报损、样品、领用。原因必填，<strong>审核通过后过账</strong>，每次变动写一条库存流水。
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {([['pending', '待审核'], ['done', '已完成'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {label}<span className="tab-card-simple-count">{k === 'pending' ? otherIos.filter((x) => x.status === 'pending').length : k === 'done' ? otherIos.filter((x) => x.status === 'done').length : otherIos.length}</span>
            </button>
          ))}
          <span style={{ marginLeft: 'auto' }}><Button onClick={() => { setOpen(true); setNotice(''); }}>新建单据</Button></span>
        </div>
        <Card style={{ padding: 0 }}>
          <Table
            headers={['单据号', '类型', '方向', '仓库', '商品 / 数量', '原因', '状态', '操作']}
            rows={shown.map((d) => [
              <span key="c" className="cell-mono-emph">{d.code}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{d.type}</span>,
              <span key="d" style={{ fontSize: 'var(--text-sm)', color: d.direction === 'in' ? '#01795D' : '#C13A54' }}>{d.direction === 'in' ? '入库' : '出库'}</span>,
              <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{d.warehouseName}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{d.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
              <span key="r" style={{ fontSize: 'var(--text-sm)' }}>{d.reason}</span>,
              <span key="s" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: d.status === 'done' ? '#E8F5E9' : '#FBF3E2', color: d.status === 'done' ? '#01795D' : '#9A7A1C' }}>{d.status === 'done' ? '已完成' : '待审核'}</span>,
              <div key="act" className="row-actions">
                {d.status === 'pending' && <Button size="sm" onClick={() => approve(d.id)}>审核通过</Button>}
              </div>,
            ])}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无其他出入库单据</div>}
        </Card>
      </div>

      {open && (
        <div className="category-dialog-overlay" onClick={() => setOpen(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 560 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>新建其他出入库</div>
            <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
              <Button role="tab" variant={direction === 'in' ? 'primary' : 'ghost'} onClick={() => { setDirection('in'); setType(IN_TYPES[0]); }}>入库</Button>
              <Button role="tab" variant={direction === 'out' ? 'primary' : 'ghost'} onClick={() => { setDirection('out'); setType(OUT_TYPES[0]); }}>出库</Button>
            </div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">类型</label>
              <select className="filter-select" style={{ width: '100%' }} value={type} onChange={(e) => setType(e.target.value)}>
                {(direction === 'in' ? IN_TYPES : OUT_TYPES).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">仓库 *</label>
              <select className="filter-select" style={{ width: '100%' }} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                <option value="">请选择自有仓</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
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
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">原因 *</label>
              <input className="filter-input" style={{ width: '100%' }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="如：仓库盘点盘盈 / 样品领用" />
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setOpen(false)}>取消</Button>
              <Button onClick={submit}>提交审核</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

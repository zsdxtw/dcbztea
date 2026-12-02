/**
 * 仓储 · 仓储设置 · 仓库档案（设计文档 4.1 / 4.2）
 * 自有仓（独立仓、门店仓）与合作仓（品牌商仓、供应商仓、服务商仓）统一档案；
 * 合作仓可设是否接受寄存；自有仓可设默认收货仓 / 默认发货仓。
 */
import { useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useInventoryStore } from '../../stores/inventoryStore';
import type { Warehouse, WarehouseKind } from '../../types';

const KIND_LABELS: Record<WarehouseKind, string> = {
  independent: '独立仓', store: '门店仓', brand: '品牌商仓', supplier: '供应商仓', service: '服务商仓',
};
const OWN_KINDS: WarehouseKind[] = ['independent', 'store'];

export default function InventorySettings() {
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [editing, setEditing] = useState<Warehouse | null>(null);
  const [draft, setDraft] = useState<Warehouse | null>(null);
  const [notice, setNotice] = useState('');

  const open = (w: Warehouse) => { setEditing(w); setDraft({ ...w }); setNotice(''); };
  const add = () => {
    const w: Warehouse = {
      id: '', name: '', code: '', address: '', manager: '', phone: '',
      category: 'independent', enabled: true, isDefault: false, kind: 'independent', ownership: '淡茶半盏',
    };
    setEditing(w); setDraft(w); setNotice('');
  };
  const save = () => {
    if (!draft) return;
    if (!draft.name.trim() || !draft.code.trim()) { setNotice('请填写仓库名称和编码'); return; }
    if (draft.category === 'partner' && !draft.supplierId) { setNotice('合作仓必须关联合作商'); return; }
    if (editing?.id) useInventoryStore.getState().updateWarehouse(editing.id, draft);
    else useInventoryStore.getState().addWarehouse(draft);
    setEditing(null); setDraft(null);
  };

  return (
    <>
      <ContentHeader title="仓库档案" breadcrumbs={['仓储', '仓储设置', '仓库档案']} actions={<Button onClick={add}>新增仓库</Button>} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          仓库分两类：<strong>自有仓</strong>（独立仓、门店仓，货权淡茶半盏，记平台库存）和<strong>合作仓</strong>（品牌商仓、供应商仓、服务商仓，只记寄售库存）。
          只有「接受寄存 = 是」的合作仓能作为寄存去向；只有自有仓能设默认收货仓 / 默认发货仓。
        </div>
        <Card style={{ padding: 0 }}>
          <Table
            headers={['仓库名称', '编码', '类型', '货权', '接受寄存', '默认收货', '默认发货', '联系人', '电话', '地址', '状态', '操作']}
            rows={warehouses.map((w) => [
              <span key="n" className="cell-emph">{w.name}</span>,
              <span key="c" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{w.code}</span>,
              <span key="k" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: w.category === 'partner' ? '#E0F7FA' : '#EDF3FB', color: w.category === 'partner' ? '#00838F' : '#1D64B0', whiteSpace: 'nowrap' }}>
                {KIND_LABELS[w.kind ?? (w.category === 'store' ? 'store' : w.category === 'partner' ? 'supplier' : 'independent')]}
              </span>,
              <span key="o" style={{ fontSize: 'var(--text-sm)' }}>{w.ownership ?? (w.category === 'partner' ? w.supplierName ?? '—' : '淡茶半盏')}</span>,
              <span key="a" style={{ fontSize: 'var(--text-sm)' }}>{w.category === 'partner' ? (w.acceptsConsignment ? '是' : '否') : '—'}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{w.category !== 'partner' ? (w.defaultInbound ? '是' : '—') : '—'}</span>,
              <span key="d" style={{ fontSize: 'var(--text-sm)' }}>{w.category !== 'partner' ? (w.defaultOutbound ? '是' : '—') : '—'}</span>,
              <span key="m" style={{ fontSize: 'var(--text-sm)' }}>{w.manager}</span>,
              <span key="p" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{w.phone}</span>,
              <span key="ad" style={{ fontSize: 'var(--text-xs)' }}>{w.address}</span>,
              <span key="st" style={{ fontSize: 'var(--text-xs)', color: w.enabled ? '#01795D' : '#9E9E9E' }}>{w.enabled ? '启用' : '停用'}</span>,
              <Button key="act" size="sm" variant="ghost" onClick={() => open(w)}>编辑</Button>,
            ])}
          />
        </Card>
      </div>

      {editing && draft && (
        <div className="category-dialog-overlay" onClick={() => { setEditing(null); setDraft(null); }}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 620 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>{editing.id ? '编辑仓库' : '新增仓库'}</div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
              <div style={{ flex: 1 }}><label className="drawer-label">仓库名称 *</label><input className="filter-input" style={{ width: '100%' }} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
              <div style={{ flex: 1 }}><label className="drawer-label">编码 *</label><input className="filter-input mono" style={{ width: '100%' }} value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} /></div>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">仓库类型</label>
                <select className="filter-select" style={{ width: '100%' }} value={draft.kind ?? 'independent'} onChange={(e) => {
                  const kind = e.target.value as WarehouseKind;
                  setDraft({ ...draft, kind, category: OWN_KINDS.includes(kind) ? (kind === 'store' ? 'store' : 'independent') : 'partner', acceptsConsignment: !OWN_KINDS.includes(kind) });
                }}>
                  {Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}><label className="drawer-label">联系人</label><input className="filter-input" style={{ width: '100%' }} value={draft.manager} onChange={(e) => setDraft({ ...draft, manager: e.target.value })} /></div>
              <div style={{ flex: 1 }}><label className="drawer-label">电话</label><input className="filter-input" style={{ width: '100%' }} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></div>
            </div>
            <div style={{ marginBottom: 'var(--space-2)' }}><label className="drawer-label">地址</label><input className="filter-input" style={{ width: '100%' }} value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></div>
            <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', marginBottom: 'var(--space-2)' }}>
              <label style={{ fontSize: 'var(--text-sm)' }}><input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> 启用</label>
              {draft.category === 'partner' ? (
                <label style={{ fontSize: 'var(--text-sm)' }}><input type="checkbox" checked={!!draft.acceptsConsignment} onChange={(e) => setDraft({ ...draft, acceptsConsignment: e.target.checked })} /> 接受寄存</label>
              ) : (
                <>
                  <label style={{ fontSize: 'var(--text-sm)' }}><input type="checkbox" checked={!!draft.defaultInbound} onChange={(e) => setDraft({ ...draft, defaultInbound: e.target.checked })} /> 默认收货仓</label>
                  <label style={{ fontSize: 'var(--text-sm)' }}><input type="checkbox" checked={!!draft.defaultOutbound} onChange={(e) => setDraft({ ...draft, defaultOutbound: e.target.checked })} /> 默认发货仓</label>
                </>
              )}
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => { setEditing(null); setDraft(null); }}>取消</Button>
              <Button onClick={save}>保存</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * 采购 · 采购管理 · 采购退货（设计文档 7.6 / 8.4）
 * 来源：收货拒收（自动）、入库后质量问题、销售退货联动。退货完成后冲减应付。
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { useSelfOrderIdSet } from '../selfop/selfopShared';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { completePurchaseReturn } from '../../utils/outboundFlow';
import { productDisplayName } from '../../utils/productSpec';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;
const SOURCE_LABELS: Record<string, string> = { receive_reject: '收货拒收', manual: '入库后质量问题', sales_return: '销售退货联动' };
const STATUS_META: Record<string, { label: string; bg: string; color: string }> = {
  pending: { label: '待确认', bg: '#FBF3E2', color: '#9A7A1C' },
  confirmed: { label: '已确认', bg: '#EDF3FB', color: '#1D64B0' },
  pending_outbound: { label: '待出库', bg: '#E1F5FE', color: '#0277BD' },
  returning: { label: '退货在途', bg: '#F3EFFA', color: '#7A5BA6' },
  pending_supplier: { label: '待供货方确认', bg: '#FFF3E0', color: '#B26A00' },
  done: { label: '已完成', bg: '#E8F5E9', color: '#01795D' },
  cancelled: { label: '已取消', bg: '#F5F5F5', color: '#9E9E9E' },
};

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联自营履约单的采购退货单（自营工作台用） */
  selfOnly?: boolean;
}

export default function PurchaseReturn({ embedded = false, selfOnly = false }: Props) {
  const navigate = useNavigate();
  const allReturns = usePurchaseStore((s) => s.returns);
  const allDocs = usePurchaseStore((s) => s.docs);
  const selfOrderIds = useSelfOrderIdSet();
  const docs = useMemo(
    () => (selfOnly ? allDocs.filter((d) => selfOrderIds.has(d.orderId ?? '') || selfOrderIds.has(d.childOrderId ?? '')) : allDocs),
    [allDocs, selfOnly, selfOrderIds],
  );
  const selfDocIds = useMemo(() => new Set(docs.map((d) => d.id)), [docs]);
  const returns = useMemo(
    () => (selfOnly ? allReturns.filter((r) => (r.docId ? selfDocIds.has(r.docId) : false)) : allReturns),
    [allReturns, selfOnly, selfDocIds],
  );
  const [tab, setTab] = useState<string>('pending');
  const [creating, setCreating] = useState(false);
  const [docId, setDocId] = useState('');
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [scheme, setScheme] = useState<'refund' | 'replace'>('refund');
  const [notice, setNotice] = useState('');

  const tabs = ['pending', 'pending_outbound', 'returning', 'pending_supplier', 'done', 'all'];
  const shown = returns.filter((r) => (tab === 'all' ? true : r.status === tab));
  const doc = useMemo(() => docs.find((d) => d.id === docId), [docs, docId]);

  const openCreate = () => { setCreating(true); setDocId(''); setQtys({}); setReason(''); setScheme('refund'); setNotice(''); };
  const submit = () => {
    if (!doc) { setNotice('请选择原采购单'); return; }
    const items = Object.entries(qtys).filter(([, v]) => Number(v) > 0).map(([productId, qty]) => ({ productId, qty: Number(qty) }));
    const r = usePurchaseStore.getState().createReturn({ docId: doc.id, items, reason, scheme });
    if (!r.ok) { setNotice(r.msg); return; }
    setCreating(false);
  };

  return (
    <>
      {!embedded && <ContentHeader title="采购退货" breadcrumbs={['采购', '采购管理', '采购退货']} actions={<Button onClick={openCreate}>新建退货单</Button>} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 采购"
            title="采购退货"
            desc={<>只展示自营订单采购单的退货单：确认、取消、自有仓「去出库」、合作商代确认收货。退货单冲减应付（未进结算单直接减、在未办结结算单里自动冲减、已办结标退款待处理）。</>}
          />
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          采购退货单 <span className="mono">CGTH-</span> 冲减应付：没进结算单的直接减应付；在未办结结算单里的自动冲减；已办结的标记退款待处理。
          <strong>自有仓</strong>的货走「采购退货出库」；<strong>寄存库存</strong>不用出库，合作商确认收回即减。
        </div>
        )}
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          {tabs.map((k) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {k === 'all' ? '全部' : STATUS_META[k].label}<span className="tab-card-simple-count">{k === 'all' ? returns.length : returns.filter((r) => r.status === k).length}</span>
            </button>
          ))}
        </div>
        <PagePanel embedded={embedded}>
          {embedded && (
            <div className="pk-list-toolbar">
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>共 {shown.length} 张退货单</span>
              <div className="pk-list-toolbar-right">
                <Button onClick={openCreate}>新建退货单</Button>
              </div>
            </div>
          )}
          <Table
            headers={['退货单号', '来源', '原采购单', '供货方', '退货商品/数量', '退货金额', '方案', '状态', '创建时间', '操作']}
            rows={shown.map((r) => {
              const meta = STATUS_META[r.status];
              return [
                <span key="c" className="cell-mono-emph">{r.code}</span>,
                <span key="s" style={{ fontSize: 'var(--text-sm)' }}>{SOURCE_LABELS[r.source]}</span>,
                <span key="po" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.docCode ?? '—'}</span>,
                <span key="sp" className="cell-emph">{r.supplierName}</span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{r.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
                <span key="a" className="mono">{money(r.amount)}</span>,
                <span key="sc" style={{ fontSize: 'var(--text-sm)' }}>{r.scheme === 'refund' ? '退款' : '换货'}{r.consign ? ' · 寄存' : ''}</span>,
                <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: meta.bg, color: meta.color, whiteSpace: 'nowrap' }}>{meta.label}</span>,
                <span key="t" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{r.createTime}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  {r.status === 'pending' && <Button size="sm" onClick={() => { const x = usePurchaseStore.getState().confirmReturn(r.id); if (!x.ok) alert(x.msg); }}>确认</Button>}
                  {r.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => usePurchaseStore.getState().cancelReturn(r.id)}>取消</Button>}
                  {r.status === 'pending_outbound' && <Button size="sm" onClick={() => navigate(embedded ? '/selfop/purchase-return-outbound' : '/inventory/inventory-purchase-return-outbound')}>去出库</Button>}
                  {['returning', 'pending_supplier'].includes(r.status) && <Button size="sm" onClick={() => { const x = completePurchaseReturn(r.id); if (!x.ok) alert(x.msg); else alert(x.msg); }}>代确认收货</Button>}
                </div>,
              ];
            })}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无采购退货单</div>}
        </PagePanel>
      </div>

      {creating && (
        <div className="category-dialog-overlay" onClick={() => setCreating(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 680, height: '72vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>新建采购退货单</div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">原采购单 *</label>
              <select className="filter-select" style={{ width: '100%' }} value={docId} onChange={(e) => { setDocId(e.target.value); setQtys({}); }}>
                <option value="">请选择</option>
                {docs.filter((d) => d.confirmStatus === 'confirmed' && d.items.some((it) => (it.qualifiedQty ?? it.shippedQty) - (it.returnedQty ?? 0) > 0)).map((d) => (
                  <option key={d.id} value={d.id}>{d.code} · {d.supplierName}</option>
                ))}
              </select>
            </div>
            {doc && (
              <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
                <thead><tr><th>商品</th><th>可退数量</th><th>退货数量</th></tr></thead>
                <tbody>
                  {doc.items.map((it) => (
                    <tr key={it.productId}>
                      <td style={{ fontWeight: 500 }}>{productDisplayName(it.productName, it.productId)}</td>
                      <td className="mono">{Math.max(0, (it.qualifiedQty ?? it.shippedQty) - (it.returnedQty ?? 0))}</td>
                      <td><input className="filter-input mono" style={{ width: 100 }} type="number" min={0} value={qtys[it.productId] ?? '0'} onChange={(e) => setQtys((m) => ({ ...m, [it.productId]: e.target.value }))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 1 }}><label className="drawer-label">退货原因 *</label><input className="filter-input" style={{ width: '100%' }} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
              <div style={{ width: 140 }}>
                <label className="drawer-label">方案</label>
                <select className="filter-select" style={{ width: '100%' }} value={scheme} onChange={(e) => setScheme(e.target.value as typeof scheme)}>
                  <option value="refund">退款</option>
                  <option value="replace">换货</option>
                </select>
              </div>
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setCreating(false)}>取消</Button>
              <Button onClick={submit}>创建退货单</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { productDisplayName } from '../../utils/productSpec';
import {
  PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_SETTLE_LABELS,
  type PurchaseApplication, type PurchaseDoc,
} from '../../types';

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

const APP_STATUS: Record<string, { label: string; bg: string; color: string }> = {
  pending: { label: '待处理', bg: '#FFF3E0', color: '#B26A00' },
  partial: { label: '部分分发', bg: '#EDE7F6', color: '#5E35B1' },
  ordered: { label: '已分发', bg: '#E8F5E9', color: '#2E7D32' },
  cancelled: { label: '已取消', bg: '#F5F5F5', color: '#9E9E9E' },
};

type ViewMode = 'group' | 'flat';
type StatusFilter = '' | 'pending' | 'partial' | 'ordered' | 'cancelled';

const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: '', label: '全部' },
  { key: 'pending', label: '待处理' },
  { key: 'partial', label: '部分分发' },
  { key: 'ordered', label: '已分发' },
  { key: 'cancelled', label: '已取消' },
];

interface FamilyItem { productId: string; productName: string; qty: number }
interface Family {
  code: string;
  app?: PurchaseApplication;
  kind: string;
  orderCode?: string;
  items: FamilyItem[];
  children: PurchaseDoc[];
  status: string;
  createTime: string;
  supplierName: string;
}

const docQtyOf = (d: PurchaseDoc) => d.items.reduce((s, it) => s + it.quantity, 0);
const itemsTextOf = (items: { productId?: string; productName: string; quantity?: number; qty?: number }[]) =>
  items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty ?? it.quantity ?? 0}`).join('、') || '—';

/** 采购单列表：支持按采购单（含其下采购履约单展开）与按采购履约单平铺两种视图 */
export default function PurchaseOrderList() {
  const applications = usePurchaseStore((s) => s.applications);
  const docs = usePurchaseStore((s) => s.docs);
  const suppliers = useSupplierStore((s) => s.suppliers);

  const [viewMode, setViewMode] = useState<ViewMode>('group');
  const [status, setStatus] = useState<StatusFilter>('');
  const [keyword, setKeyword] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const supplierNameOf = (id: string, fallback?: string) => suppliers.find((s) => s.id === id)?.name ?? fallback ?? '—';

  /** 采购单家族：采购单（含待采购商品） + 其下分发出的采购履约单；无采购单记录的履约单按 parentCode 归为一个虚拟采购单 */
  const families = useMemo<Family[]>(() => {
    const childrenByCode = new Map<string, PurchaseDoc[]>();
    for (const d of docs) {
      const key = d.parentCode ?? d.code.replace(/-LY\d+$/, '');
      childrenByCode.set(key, [...(childrenByCode.get(key) ?? []), d]);
    }
    const list: Family[] = [];
    const covered = new Set<string>();
    for (const app of applications) {
      covered.add(app.code);
      list.push({
        code: app.code,
        app,
        kind: app.kind === 'sales' ? '以销定采' : '采购备货',
        orderCode: app.orderCode,
        items: (app.originalItems ?? app.items).map((it) => ({ productId: it.productId, productName: it.productName, qty: it.qty })),
        children: (childrenByCode.get(app.code) ?? []).sort((a, b) => a.code.localeCompare(b.code)),
        status: app.status === 'pending' && app.needRedo ? 'pending' : app.status,
        createTime: app.createTime,
        supplierName: app.supplierName ?? '—',
      });
    }
    for (const [code, children] of childrenByCode) {
      if (covered.has(code)) continue;
      const sorted = [...children].sort((a, b) => a.code.localeCompare(b.code));
      const first = sorted[0];
      const itemMap = new Map<string, FamilyItem>();
      for (const d of sorted) {
        for (const it of d.items) {
          const prev = itemMap.get(it.productId);
          itemMap.set(it.productId, { productId: it.productId, productName: it.productName, qty: (prev?.qty ?? 0) + it.quantity });
        }
      }
      list.push({
        code,
        kind: first.type === 'stock' ? '采购备货' : '以销定采',
        orderCode: first.childOrderCode,
        items: [...itemMap.values()],
        children: sorted,
        status: sorted.some((d) => d.confirmStatus === 'pending') ? 'partial' : 'ordered',
        createTime: sorted.map((d) => d.createTime).sort()[0] ?? '',
        supplierName: [...new Set(sorted.map((d) => supplierNameOf(d.supplierId, d.supplierName)))].join('、'),
      });
    }
    return list.sort((a, b) => (b.createTime || '').localeCompare(a.createTime || '') || b.code.localeCompare(a.code));
  }, [applications, docs, suppliers]);

  const kw = keyword.trim().toLowerCase();

  const filteredFamilies = useMemo(() => families.filter((f) => {
    if (status && f.status !== status) return false;
    if (!kw) return true;
    const text = [
      f.code, f.orderCode ?? '', f.kind, f.supplierName,
      ...f.items.map((it) => it.productName),
      ...f.children.flatMap((d) => [d.code, d.supplierName, d.childOrderCode ?? '']),
    ].join(' ').toLowerCase();
    return text.includes(kw);
  }), [families, status, kw]);

  const filteredDocs = useMemo(() => docs.filter((d) => {
    if (status === 'pending' && d.confirmStatus !== 'pending') return false;
    if (status === 'partial' && d.execStatus !== 'partial_ship') return false;
    if (status === 'ordered' && (d.confirmStatus !== 'confirmed' || d.status === 'cancelled')) return false;
    if (status === 'cancelled' && d.status !== 'cancelled' && d.confirmStatus !== 'cancelled') return false;
    if (!kw) return true;
    const text = [
      d.code, d.parentCode ?? '', d.supplierName, d.childOrderCode ?? '',
      ...d.items.map((it) => it.productName),
    ].join(' ').toLowerCase();
    return text.includes(kw);
  }), [docs, status, kw]);

  const pagedFamilies = filteredFamilies.slice((page - 1) * pageSize, page * pageSize);
  const pagedDocs = [...filteredDocs].sort((a, b) => (b.createTime || '').localeCompare(a.createTime || '') || b.code.localeCompare(a.code))
    .slice((page - 1) * pageSize, page * pageSize);

  /** 采购履约单状态进展：确认 → 执行 → 结算 三段药丸 */
  const progressPills = (d: PurchaseDoc) => {
    const cs = d.confirmStatus ?? 'pending';
    const es = d.execStatus ?? 'pending_ship';
    const ss = d.settleStatus ?? 'none';
    return (
      <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
        {pill(
          cs === 'pending' ? '#FFF3E0' : cs === 'confirmed' ? '#E8F1FB' : cs === 'rejected' ? '#FFEBEE' : '#F5F5F5',
          cs === 'pending' ? '#B26A00' : cs === 'confirmed' ? '#0F64B5' : cs === 'rejected' ? '#C62828' : '#9E9E9E',
          PURCHASE_CONFIRM_LABELS[cs],
        )}
        {cs !== 'cancelled' && cs !== 'rejected' && (
          pill(
            es === 'completed' ? '#E8F5E9' : es === 'pending_ship' ? '#F5F5F5' : '#EDE7F6',
            es === 'completed' ? '#2E7D32' : es === 'pending_ship' ? '#9E9E9E' : '#5E35B1',
            PURCHASE_EXEC_LABELS[es],
          )
        )}
        {cs !== 'cancelled' && cs !== 'rejected' && ss !== 'none' && (
          pill(
            ss === 'settled' ? '#E8F5E9' : '#E8F1FB',
            ss === 'settled' ? '#2E7D32' : '#0F64B5',
            PURCHASE_SETTLE_LABELS[ss],
          )
        )}
      </span>
    );
  };

  const toggleExpand = (code: string) => setExpanded((m) => ({ ...m, [code]: !m[code] }));

  const switchView = (v: ViewMode) => { setViewMode(v); setPage(1); };

  return (
    <div>
      <ContentHeader title="采购单列表" breadcrumbs={['采购', '采购管理', '采购单列表']} actions={<Button onClick={() => switchView(viewMode === 'group' ? 'flat' : 'group')}>{viewMode === 'group' ? '按采购履约单平铺显示' : '按采购单显示'}</Button>} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          采购单与采购履约单的全局视图：<strong>按采购单</strong>展示需求的采购单及其分发出的采购履约单（展开查看）；<strong>按采购履约单平铺</strong>逐张展示采购履约单及其状态进展（确认 / 执行 / 结算）。采购单在「采购单处理」分发生成采购履约单，编号 <strong>CG-YYMMDD####-LYnn</strong>。
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', border: '1px solid var(--color-neutral-200)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
            <button
              onClick={() => switchView('group')}
              style={{
                padding: '6px 14px', border: 'none', cursor: 'pointer', fontSize: 'var(--text-sm)', fontWeight: 500,
                background: viewMode === 'group' ? 'var(--color-module-current-base)' : 'var(--color-neutral-0)',
                color: viewMode === 'group' ? '#fff' : 'var(--color-neutral-600)',
              }}
            >按采购单显示</button>
            <button
              onClick={() => switchView('flat')}
              style={{
                padding: '6px 14px', border: 'none', borderLeft: '1px solid var(--color-neutral-200)', cursor: 'pointer', fontSize: 'var(--text-sm)', fontWeight: 500,
                background: viewMode === 'flat' ? 'var(--color-module-current-base)' : 'var(--color-neutral-0)',
                color: viewMode === 'flat' ? '#fff' : 'var(--color-neutral-600)',
              }}
            >按采购履约单平铺显示</button>
          </div>
          <div style={{ display: 'inline-flex', gap: 4 }}>
            {STATUS_TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => { setStatus(t.key); setPage(1); }}
                style={{
                  padding: '4px 10px', borderRadius: 'var(--radius-full)', cursor: 'pointer', fontSize: 'var(--text-xs)',
                  border: `1px solid ${status === t.key ? 'var(--color-module-current-base)' : 'var(--color-neutral-200)'}`,
                  background: status === t.key ? 'var(--color-module-current-lightest, #EEF5FC)' : 'var(--color-neutral-0)',
                  color: status === t.key ? 'var(--color-module-current-base)' : 'var(--color-neutral-500)',
                }}
              >{t.label}</button>
            ))}
          </div>
          <input
            className="filter-input"
            placeholder={viewMode === 'group' ? '搜索采购单号、关联销售履约单、商品、供货方...' : '搜索采购履约单号、所属采购单号、供货方、商品...'}
            value={keyword}
            onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
            style={{ width: 300, marginLeft: 'auto' }}
          />
        </div>

        {viewMode === 'group' ? (
          <>
            <Table
              headers={['采购单号', '采购场景', '关联销售履约单', '商品明细', '数量合计', '采购履约单', '供货方', '创建时间', '状态', '操作']}
              rows={pagedFamilies.map((f) => [
                <span key="code" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <button
                    onClick={() => toggleExpand(f.code)}
                    title={expanded[f.code] ? '收起采购履约单' : '展开采购履约单'}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: 'var(--color-neutral-400)', fontSize: 12 }}
                  >{expanded[f.code] ? '▾' : '▸'}</button>
                  <span className="cell-mono-emph">{f.code}</span>
                </span>,
                <span key="kind">{f.kind}{f.app?.kind === 'sales' && f.app.allowDirect === false ? ' · 不可直发' : ''}</span>,
                <span key="order" className="mono" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{f.orderCode ?? '—'}</span>,
                <span key="items" style={{ fontSize: 'var(--text-sm)' }}>{itemsTextOf(f.items)}</span>,
                <span key="qty" className="mono">{f.items.reduce((s, it) => s + it.qty, 0)}</span>,
                <button
                  key="children"
                  onClick={() => toggleExpand(f.code)}
                  title="查看采购履约单"
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: 'var(--color-module-current-base)', fontSize: 'var(--text-sm)', fontWeight: 500 }}
                >{f.children.length} 张</button>,
                <span key="sup" style={{ fontSize: 'var(--text-sm)' }}>{f.supplierName}</span>,
                <span key="time" className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>{f.createTime || '—'}</span>,
                <span key="status">{pill(
                  (APP_STATUS[f.status] ?? APP_STATUS.pending).bg,
                  (APP_STATUS[f.status] ?? APP_STATUS.pending).color,
                  (APP_STATUS[f.status] ?? APP_STATUS.pending).label,
                )}</span>,
                <Button key="op" size="sm" variant="ghost" onClick={() => toggleExpand(f.code)}>{expanded[f.code] ? '收起' : '查看采购履约单'}</Button>,
              ])}
              expandedRows={pagedFamilies.map((f) => (expanded[f.code] ? (
                <div key={`ex_${f.code}`} style={{ padding: '10px 14px', background: 'var(--color-neutral-25, #FAFAF8)' }}>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)', marginBottom: 6 }}>
                    采购单 {f.code} 下的采购履约单（{f.children.length} 张）{f.children.length === 0 ? ' · 尚未分发，请前往「采购单处理」分发' : ''}
                  </div>
                  {f.children.length > 0 && (
                    <table className="detail-inline-table" style={{ margin: 0 }}>
                      <thead>
                        <tr>
                          <th>采购履约单号</th>
                          <th>供货方</th>
                          <th>商品明细</th>
                          <th>采购数量</th>
                          <th>采购金额</th>
                          <th>关联销售履约单</th>
                          <th>状态进展</th>
                        </tr>
                      </thead>
                      <tbody>
                        {f.children.map((d) => (
                          <tr key={d.id}>
                            <td className="mono" style={{ fontWeight: 500, color: 'var(--color-module-current-base)' }}>{d.code}</td>
                            <td>{supplierNameOf(d.supplierId, d.supplierName)}</td>
                            <td style={{ fontSize: 'var(--text-sm)' }}>{itemsTextOf(d.items)}</td>
                            <td className="mono">{docQtyOf(d)}</td>
                            <td className="mono">¥{d.amount.toLocaleString()}</td>
                            <td className="mono" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{d.childOrderCode ?? '—'}</td>
                            <td>{progressPills(d)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ) : null))}
            />
            <Pagination total={filteredFamilies.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="张采购单" />
          </>
        ) : (
          <>
            <Table
              headers={['采购履约单号', '所属采购单号', '供货方', '关联销售履约单', '商品明细', '采购数量', '采购金额', '下单时间', '状态进展']}
              rows={pagedDocs.map((d) => [
                <span key="code" className="cell-mono-emph">{d.code}</span>,
                <span key="parent" className="mono" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{d.parentCode ?? '—'}</span>,
                <span key="sup" style={{ fontSize: 'var(--text-sm)' }}>{supplierNameOf(d.supplierId, d.supplierName)}</span>,
                <span key="order" className="mono" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{d.childOrderCode ?? '—'}</span>,
                <span key="items" style={{ fontSize: 'var(--text-sm)' }}>{itemsTextOf(d.items)}</span>,
                <span key="qty" className="mono">{docQtyOf(d)}</span>,
                <span key="amt" className="mono">¥{d.amount.toLocaleString()}</span>,
                <span key="time" className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>{d.createTime}</span>,
                <span key="prog">{progressPills(d)}</span>,
              ])}
            />
            <Pagination total={filteredDocs.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="张采购履约单" />
          </>
        )}
      </div>
    </div>
  );
}

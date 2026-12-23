import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { PageHead } from '../partner/PartnerUI';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { isSelfOrder } from './selfopShared';
import { productDisplayName } from '../../utils/productSpec';
import { fulfillmentNoOf } from '../../utils/orderCodes';

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/** 包裹行（自营分仓包裹 或 采购单直发包裹） */
interface PackageRow {
  id: string;
  packageNo: string;
  orderCode: string;
  orderId: string;
  sourceType: 'own' | 'po';
  fromName: string;
  itemsText: string;
  logisticsCompany: string;
  trackingNo: string;
  status: 'shipped' | 'delivered' | 'confirmed';
  time: string;
}

/** 自营工作台 · 订单处理 › 物流跟踪：自营分仓包裹 + 以销定采直发包裹，按妥投推进 */
export default function SelfopLogistics() {
  const navigate = useNavigate();
  const orders = useOrderFlowStore((s) => s.orders);
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const store = useOrderFlowStore;
  const [filter, setFilter] = useState<'' | 'shipped' | 'delivered'>('');
  const [source, setSource] = useState('');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const rows = useMemo<PackageRow[]>(() => {
    const list: PackageRow[] = [];
    for (const o of orders.filter(isSelfOrder)) {
      for (const p of o.selfShipments ?? []) {
        list.push({
          id: p.id, packageNo: p.packageNo, orderCode: fulfillmentNoOf(o.code, o.parentCode), orderId: o.id, sourceType: 'own',
          fromName: p.warehouseName,
          itemsText: p.items.map((i) => `${productDisplayName(i.productName, i.productId)}×${i.qty}`).join('、'),
          logisticsCompany: p.logisticsCompany, trackingNo: p.trackingNo,
          status: p.status, time: p.status !== 'shipped' ? (p.deliveredAt ?? p.shippedAt) : p.shippedAt,
        });
      }
      for (const d of purchaseDocs.filter((x) => x.childOrderId === o.id)) {
        for (const p of d.packages.filter((x) => x.status !== 'void')) {
          list.push({
            id: `${d.id}:${p.id}`, packageNo: p.packageNo, orderCode: fulfillmentNoOf(o.code, o.parentCode), orderId: o.id, sourceType: 'po',
            fromName: `${d.supplierName}（直发）`,
            itemsText: p.items.map((i) => `${productDisplayName(i.productName, i.productId)}×${i.qty}`).join('、'),
            logisticsCompany: p.logisticsCompany, trackingNo: p.trackingNo,
            status: p.status as 'shipped' | 'delivered', time: p.shippedAt,
          });
        }
      }
    }
    return list.sort((a, b) => b.time.localeCompare(a.time));
  }, [orders, purchaseDocs]);

  const filtered = useMemo(() => rows.filter((r) => {
    if (filter && r.status !== filter) return false;
    if (source && r.sourceType !== source) return false;
    const kw = keyword.trim();
    if (kw && !r.packageNo.includes(kw) && !r.orderCode.includes(kw) && !r.trackingNo.includes(kw) && !r.fromName.includes(kw)) return false;
    return true;
  }), [rows, filter, source, keyword]);

  const countOf = (k: '' | 'shipped' | 'delivered') => (k === '' ? rows.length : rows.filter((r) => r.status === k).length);
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  const shipped = countOf('shipped');

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="自营工作台 · 物流跟踪"
        title="物流跟踪"
        desc={<>汇总自营订单的全部包裹：自营分仓发货 {rows.filter((r) => r.sourceType === 'own').length} 个 · 采购直发 {rows.filter((r) => r.sourceType === 'po').length} 个，运输中 {shipped} 个。物流投递完成后推进妥投；订单全部包裹妥投后待确认收货。</>}
      />

        <div style={{ display: 'flex', gap: 8, marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['', '全部'], ['shipped', '运输中'], ['delivered', '已妥投']] as const).map(([k, label]) => (
            <button key={k || 'all'} className={`tab-card-simple${filter === k ? ' active' : ''}`} style={{ transition: 'none' }} onClick={() => { setFilter(k as typeof filter); setPage(1); }}>
              {label}
              <span className="tab-card-simple-count">{countOf(k)} 个</span>
            </button>
          ))}
        </div>

        <div className="pk-panel">
          <div className="pk-panel-head" style={{ flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
            <input
              className="filter-input"
              placeholder="搜索包裹号、销售单号、快递单号、发货方..."
              value={keyword}
              onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
              style={{ width: 300, height: 32, fontSize: 13 }}
            />
            <select className="filter-select" value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }} style={{ height: 32, fontSize: 13 }}>
              <option value="">全部来源</option>
              <option value="own">自营分仓</option>
              <option value="po">采购直发</option>
            </select>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--pk-ink3)' }}>共 {filtered.length} 个包裹</span>
          </div>
          <div className="pk-panel-body">
          <div className="pk-table-panel" style={{ margin: 0 }}>
          <Table
            headers={['序号', '包裹号', '关联订单', '发货方', '商品', '快递', '状态', '时间', '操作']}
            rows={paged.map((r, idx) => [
              <span key="no" className="mono cell-muted">{(page - 1) * pageSize + idx + 1}</span>,
              <span key="p" className="cell-mono-emph">{r.packageNo}</span>,
              <span key="o" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.orderCode}</span>,
              <span key="f" style={{ fontSize: 'var(--text-sm)' }}>{r.fromName}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{r.itemsText}</span>,
              <span key="l" style={{ fontSize: 'var(--text-sm)' }}>{r.logisticsCompany} <span className="mono">{r.trackingNo}</span></span>,
              r.status === 'delivered'
                ? pill('#E0F2F1', '#00695C', '已妥投')
                : pill('#E1F5FE', '#0277BD', '运输中'),
              <span key="t" className="cell-muted" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{r.time}</span>,
              <div key="act" className="row-actions">
                {r.status !== 'delivered' && (
                  <Button size="sm" variant="ghost" onClick={() => store.getState().deliverSelfShipment(r.orderId, r.sourceType === 'own' ? r.id : undefined)}>模拟妥投</Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => navigate('/selfop/orders')}>去订单</Button>
              </div>,
            ])}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无物流包裹（采购&amp;发货 / 到货出库后生成）</div>
          )}
        </div>
          {filtered.length > 0 && (
            <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="个包裹" />
          )}
          </div>
        </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Card from '../../components/common/Card';
import Pagination from '../../components/common/Pagination';
import { usePurchaseStore } from '../../stores/purchaseStore';
import SelfOrderDetailDrawer from '../../components/selfop/SelfOrderDetailDrawer';
import { selfStageOf, acceptedSub, STAGE_META, packageStatsOf, type SelfStage } from '../../components/selfop/selfStage';
import { useSelfOrders } from './selfopShared';
import type { ExternalOrder } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/** 自营履约 · 自营订单：自营订单全链路处理（原自营工作台订单管理，已并入管理后台） */
export default function SelfopOrders() {
  const orders = useSelfOrders();
  const purchaseDocs = usePurchaseStore((s) => s.docs);

  const posOf = (o: ExternalOrder) => purchaseDocs.filter((d) => d.childOrderId === o.id);
  const stageOf = (o: ExternalOrder): SelfStage => selfStageOf(o, posOf(o));

  const [tab, setTab] = useState<SelfStage | ''>('');
  const [keyword, setKeyword] = useState('');
  const [filterPath, setFilterPath] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  /* TAB 口径对齐合作商工作台：「已发货」= 运输中 + 妥投 合并桶，行内仍显示细档 */
  const inTab = (o: ExternalOrder, k: SelfStage | '') =>
    k === '' ? true : k === 'shipping' ? stageOf(o) === 'shipping' || stageOf(o) === 'transit' : stageOf(o) === k;
  const countOf = (k: SelfStage | '') => (k === '' ? orders.length : orders.filter((o) => inTab(o, k)).length);

  const filtered = useMemo(() => orders.filter((o) => {
    if (tab && !inTab(o, tab)) return false;
    if (filterPath && (o.salesPath ?? 'direct') !== filterPath) return false;
    const kw = keyword.trim();
    if (kw && !o.code.includes(kw) && !(o.externalOrderNo ?? '').includes(kw)
      && !o.customerName.includes(kw) && !o.receiver.includes(kw)) return false;
    return true;
  }), [orders, tab, filterPath, keyword, purchaseDocs]);

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <>
      <ContentHeader title="自营订单" breadcrumbs={['销售', '自营履约', '自营订单']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          自营订单由履约单分发选择「自营」后进入本页：<strong>待安排</strong> 提交供应方案 → <strong>已接单</strong> 拆单 / 出库发货 → <strong>已发货</strong> 跟踪运输与妥投 → <strong>已确收</strong>。
          库存发货与以销定采可组合；采购部分按「采购类型 + 供货方」生成采购申请（供货方仅限品牌商 / 供应商，服务商只承接转派、不参与自营采购），由采购员生成采购单并跟踪到货。
        </div>

        {/* 状态阶段 Tab */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['', '全部'], ['pending', '待安排'], ['accepted', '已接单'], ['shipping', '已发货'], ['confirmed', '已确收'], ['cancelled', '已取消']] as const).map(([k, label]) => (
            <button key={k || 'all'} className={`tab-card-simple${tab === k ? ' active' : ''}`} style={{ transition: 'none' }} onClick={() => { setTab(k as typeof tab); setPage(1); }}>
              {label}
              <span className="tab-card-simple-count">{countOf(k as SelfStage | '')} 单</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <input
            className="filter-input"
            placeholder="搜索销售单编号、平台单号、客户、收货人..."
            value={keyword}
            onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
            style={{ width: 300 }}
          />
          <select className="filter-select" value={filterPath} onChange={(e) => { setFilterPath(e.target.value); setPage(1); }}>
            <option value="">全部销售路径</option>
            <option value="direct">直接销售</option>
            <option value="via_platform">经平台销售</option>
          </select>
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
            共 {filtered.length} 单 · 金额 {money(filtered.reduce((s, o) => s + o.totalAmount, 0))}
          </span>
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            headers={['序号', '销售单编号', '销售路径', '客户', '商品', '金额', '采购', '状态', '物流', '操作']}
            rows={paged.map((o, idx) => {
              const st = stageOf(o);
              const meta = STAGE_META[st];
              const pos = posOf(o);
              const pkgs = packageStatsOf(o, pos);
              const isVia = o.salesPath === 'via_platform';
              return [
                <span key="no" className="mono cell-muted">{(page - 1) * pageSize + idx + 1}</span>,
                <span key="c" className="cell-mono-emph" style={{ whiteSpace: 'nowrap' }}>
                  {o.code}
                  {o.parentCode && <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>母单 {o.parentCode}</span>}
                </span>,
                <span key="sp">{isVia
                  ? <><span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: '#E3F2FD', color: '#0F64B5', whiteSpace: 'nowrap' }}>经平台销售</span><span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: '#0F64B5' }}>{o.platformCustomerName ?? '—'}</span></>
                  : <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: '#E8F5E9', color: '#2E7D32', whiteSpace: 'nowrap' }}>直接销售</span>}</span>,
                <span key="cu" className="cell-emph">
                  {o.customerName}
                  <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{o.customerType}</span>
                </span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.items[0].productName}{o.items.length > 1 ? ` 等${o.items.length}种` : ''} ×{o.items.reduce((s, it) => s + it.quantity, 0)}</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-semibold)' }}>{money(o.totalAmount)}</span>,
                <span key="po" style={{ fontSize: 'var(--text-sm)' }}>
                  {pos.length > 0 ? pos.map((d) => d.code).join('、') : '—'}
                  {o.selfPo && pos.length > 0 && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{o.selfPo.mode === 'direct' ? '直发客户' : '入库制'}</span>}
                </span>,
                <span key="st">
                  {pill(meta.bg, meta.color, meta.label)}
                  {st === 'accepted' && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>{acceptedSub(o, pos)}</span>}
                </span>,
                <span key="lg" style={{ fontSize: 'var(--text-sm)' }}>
                  {pkgs.total > 0 ? `${pkgs.total} 包裹 · ${pkgs.delivered + pkgs.confirmed} 妥投` : '—'}
                </span>,
                <div key="act" className="row-actions">
                  <Button size="sm" variant="ghost" onClick={() => setSelectedId(o.id)}>查看</Button>
                </div>,
              ];
            })}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              暂无自营订单（管理后台「履约单分发」转自营后进入此处）
            </div>
          )}
        </Card>

        {filtered.length > 0 && (
          <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="张自营订单" />
        )}
      </div>

      {/* 详情抽屉（共享组件） */}
      {selectedId && (
        <SelfOrderDetailDrawer orderId={selectedId} onClose={() => setSelectedId(null)} />
      )}
    </>
  );
}

/**
 * 仓储 · 出入库作业 · 采购退货出库（设计文档 7.6）
 * 把退回供货方的货出库：仅自有仓的货需要出库；寄存库存退货不需要出库。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { useSelfOrderIdSet } from '../selfop/selfopShared';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { shipPurchaseReturn } from '../../utils/outboundFlow';
import { useInventoryStore } from '../../stores/inventoryStore';
import { productDisplayName } from '../../utils/productSpec';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联自营履约单采购单的退货出库单（自营工作台用） */
  selfOnly?: boolean;
}

export default function InventoryPurchaseReturnOutbound({ embedded = false, selfOnly = false }: Props) {
  const allReturns = usePurchaseStore((s) => s.returns);
  const docs = usePurchaseStore((s) => s.docs);
  const selfOrderIds = useSelfOrderIdSet();
  const selfPoIds = useMemo(
    () => new Set(docs.filter((d) => selfOrderIds.has(d.orderId ?? '') || selfOrderIds.has(d.childOrderId ?? '')).map((d) => d.id)),
    [docs, selfOrderIds],
  );
  const returns = useMemo(
    () => (selfOnly ? allReturns.filter((r) => (r.docId ? selfPoIds.has(r.docId) : false)) : allReturns),
    [allReturns, selfOnly, selfPoIds],
  );
  const [shipping, setShipping] = useState<string | null>(null);
  const [company, setCompany] = useState('德邦物流');
  const [tracking, setTracking] = useState('');
  const [notice, setNotice] = useState('');
  const list = returns.filter((r) => r.status === 'pending_outbound');

  const submit = () => {
    if (!shipping) return;
    const r = shipPurchaseReturn(shipping, { logisticsCompany: company, trackingNo: tracking, operator: '仓管' });
    if (!r.ok) { setNotice(r.msg); return; }
    setShipping(null); setNotice('');
  };

  return (
    <>
      {!embedded && <ContentHeader title="采购退货出库" breadcrumbs={['仓储', '出入库作业', '采购退货出库']} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 采购"
            title="采购退货出库"
            desc={<>只展示自营订单采购单的待出库退货单：货在自有仓的填退回物流并确认出库（库存按先进先出扣减并写流水）；货在合作仓寄存的不用出库，由合作商确认收回。</>}
          />
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          采购退货单确认后，货在<strong>自有仓</strong>的在这里办理出库（填退回物流）；货在<strong>合作仓寄存</strong>的不用出库，由合作商确认收回。
          出库后库存减少，等待供货方确认收货。
        </div>
        )}
        <PagePanel embedded={embedded}>
          <Table
            headers={['退货单号', '原采购单', '供货方', '退货商品 / 数量', '退货金额', '退货原因', '状态', '操作']}
            rows={list.map((r) => [
              <span key="c" className="cell-mono-emph">{r.code}</span>,
              <span key="po" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r.docCode ?? '—'}</span>,
              <span key="s" className="cell-emph">{r.supplierName}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{r.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
              <span key="a" className="mono">{money(r.amount)}</span>,
              <span key="r" style={{ fontSize: 'var(--text-sm)' }}>{r.reason}</span>,
              <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: '#E1F5FE', color: '#0277BD' }}>待出库</span>,
              <Button key="act" size="sm" onClick={() => { setShipping(r.id); setCompany('德邦物流'); setTracking(''); setNotice(''); }}>退货出库</Button>,
            ])}
          />
          {list.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无待出库的采购退货单。先在「采购管理 → 采购退货」确认退货。</div>}
        </PagePanel>
      </div>

      {shipping && (
        <div className="category-dialog-overlay" onClick={() => setShipping(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>采购退货出库</div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">物流公司 *</label>
              <input className="filter-input" style={{ width: '100%' }} value={company} onChange={(e) => setCompany(e.target.value)} />
            </div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">物流单号 *</label>
              <input className="filter-input mono" style={{ width: '100%' }} value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="请输入退回物流单号" />
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-3)' }}>
              默认从 {useInventoryStore.getState().defaultOutboundWarehouse()?.name ?? '杭州总仓'} 出库；库存按先进先出扣减并写流水。
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setShipping(null)}>取消</Button>
              <Button onClick={submit}>确认出库</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

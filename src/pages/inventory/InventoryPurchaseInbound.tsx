/**
 * 仓储 · 出入库作业 · 采购收货（设计文档 5.3 / 7.4）
 * 页签：待收货（自有仓）/ 寄存入库 / 已入库 / 差异待处理。仓管可按「我的仓库」只看自己仓的单。
 * 收货验收是一个弹窗，分三块：到货 → 质检 → 差异处理。合格数入库过账并确认应付（成本 = 采购实价）；
 * 不合格不进可用库存，挂在发货单的「差异待处理」上；以销定采的货过账时按规则 5 自动为履约单预留并生成待出库单。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { useSelfOrderIdSet } from '../selfop/selfopShared';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { usePurchaseStore, businessTypeLabelOf } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { completePurchaseReturn } from '../../utils/outboundFlow';
import { productDisplayName } from '../../utils/productSpec';
import type { PurchaseDoc, PurchaseShipment } from '../../types';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

interface DraftLine {
  productId: string; productName: string; qty: number;
  arrivalQty: string; qualifiedQty: string; unqualifiedQty: string;
  batchNo: string; productionDate: string; location: string;
}
type Tab = 'pending' | 'consign' | 'done' | 'diff';

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联自营履约单的采购发货单（自营工作台用） */
  selfOnly?: boolean;
}

export default function InventoryPurchaseInbound({ embedded = false, selfOnly = false }: Props) {
  const allDocs = usePurchaseStore((s) => s.docs);
  const selfOrderIds = useSelfOrderIdSet();
  const docs = useMemo(
    () => (selfOnly ? allDocs.filter((d) => selfOrderIds.has(d.orderId ?? '') || selfOrderIds.has(d.childOrderId ?? '')) : allDocs),
    [allDocs, selfOnly, selfOrderIds],
  );
  const warehouses = useInventoryStore((s) => s.warehouses);
  const [tab, setTab] = useState<Tab>('pending');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [myWarehouse, setMyWarehouse] = useState('');
  const [receiving, setReceiving] = useState<{ doc: PurchaseDoc; shipment: PurchaseShipment } | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [rejectScheme, setRejectScheme] = useState<'replace' | 'refund'>('replace');
  const [shortAction, setShortAction] = useState<'wait' | 'close'>('wait');
  const [overReason, setOverReason] = useState('');
  const [consigning, setConsigning] = useState<{ doc: PurchaseDoc; shipment: PurchaseShipment } | null>(null);
  const [cLines, setCLines] = useState<{ productId: string; qty: string; batchNo: string; productionDate: string }[]>([]);
  const [notice, setNotice] = useState('');

  /** 全部采购发货单（入库 + 寄存），按页签口径筛选 */
  const list = useMemo(() => docs.flatMap((d) => (d.shipments ?? []).filter((s) => s.destination !== 'customer').map((s) => ({ doc: d, shipment: s }))), [docs]);
  const rejectPendingOf = (s: PurchaseShipment) => s.rejectPendingQty ?? 0;
  const shown = useMemo(() => list.filter(({ shipment }) => {
    if (myWarehouse && shipment.warehouseId !== myWarehouse) return false;
    if (tab === 'pending') return shipment.destination === 'own_warehouse' && shipment.status === 'in_transit';
    if (tab === 'consign') return shipment.destination === 'consign' && shipment.status === 'pending_consign';
    if (tab === 'done') return shipment.status === 'accepted';
    return rejectPendingOf(shipment) > 0;
  }), [list, tab, myWarehouse]);
  const paged = useMemo(() => shown.slice((currentPage - 1) * pageSize, currentPage * pageSize), [shown, currentPage, pageSize]);
  const countOf = (k: Tab) => list.filter(({ shipment }) => k === 'pending' ? shipment.destination === 'own_warehouse' && shipment.status === 'in_transit'
    : k === 'consign' ? shipment.destination === 'consign' && shipment.status === 'pending_consign'
      : k === 'done' ? shipment.status === 'accepted' : rejectPendingOf(shipment) > 0).length;

  const openReceive = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    setReceiving({ doc, shipment });
    /* 批次号不再默认随机值，提示按实物批次填写 */
    setLines(shipment.items.map((it) => ({
      productId: it.productId, productName: it.productName, qty: it.qty,
      arrivalQty: String(it.qty), qualifiedQty: String(it.qty), unqualifiedQty: '0',
      batchNo: it.batchNo ?? '', productionDate: '', location: '',
    })));
    setRejectScheme('replace'); setShortAction('wait'); setOverReason('');
    setNotice('');
  };
  const openConsign = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    setConsigning({ doc, shipment });
    setCLines(shipment.items.map((it) => ({ productId: it.productId, qty: String(it.qty), batchNo: '', productionDate: '' })));
    setNotice('');
  };

  const submit = () => {
    if (!receiving) return;
    const { doc, shipment } = receiving;
    const valid = lines.filter((l) => Number(l.arrivalQty) > 0);
    if (valid.length === 0) { setNotice('请填写到货数量'); return; }
    for (const l of valid) {
      if (!l.batchNo.trim()) { setNotice(`请按实物批次填写「${productDisplayName(l.productName, l.productId)}」批次号`); return; }
      if (Number(l.qualifiedQty) + Number(l.unqualifiedQty) !== Number(l.arrivalQty)) {
        setNotice(`「${productDisplayName(l.productName, l.productId)}」合格 + 不合格必须等于到货数量`); return;
      }
    }
    const over = valid.filter((l) => Number(l.arrivalQty) > l.qty);
    if (over.length > 0 && !overReason.trim()) { setNotice('实到数量大于应收属于多收，收下需填写原因'); return; }
    const shortage = valid.some((l) => Number(l.arrivalQty) < l.qty);
    if (shortage && shortAction === 'close' && !window.confirm('关闭短少后采购单按实到数量核减，差额不再补发，确定关闭？')) return;
    const warehouseId = shipment.warehouseId ?? useInventoryStore.getState().defaultInboundWarehouse()?.id ?? 'wh-ind-01';
    /* 1. 合格数入库过账：库存增加（成本 = 采购实价），同时确认应付 */
    const inbound = useInventoryStore.getState().postInbound({
      type: 'purchase', sourceCode: shipment.code, warehouseId, operator: '仓管',
      items: valid.map((l) => ({
        productId: l.productId, qty: Number(l.arrivalQty),
        qualifiedQty: Number(l.qualifiedQty), unqualifiedQty: Number(l.unqualifiedQty),
        batchNo: l.batchNo.trim(), productionDate: l.productionDate || undefined, location: l.location || undefined,
        cost: doc.items.find((it) => it.productId === l.productId)?.price ?? 0,
      })),
    });
    for (const l of valid) useInventoryStore.getState().reduceInTransit(warehouseId, l.productId, Number(l.arrivalQty));
    const received = valid.map((l) => ({ productId: l.productId, signedQty: Number(l.qualifiedQty) }));
    const unqualified = valid.reduce((s, l) => s + Number(l.unqualifiedQty), 0);
    /* 2. 等待补发：短少留在在途；关闭短少：核减采购单该行数量 */
    const store = usePurchaseStore.getState();
    const r = shortage && shortAction === 'close'
      ? store.closeShortage(doc.id, shipment.id, { items: received })
      : store.confirmPayable(doc.id, shipment.id, { items: received, diffQty: unqualified, diffNote: overReason.trim() ? `多收：${overReason.trim()}` : '收货验收' });
    if (!r.ok) { setNotice(r.msg); return; }
    /* 3. 不合格不进可用库存：换货生成换货方案的采购退货单；退款生成退款方案并冲减应付 */
    const rejected = valid.filter((l) => Number(l.unqualifiedQty) > 0);
    if (rejected.length > 0) {
      const ret = store.createReturn({
        docId: doc.id, shipmentId: shipment.id,
        items: rejected.map((l) => ({ productId: l.productId, qty: Number(l.unqualifiedQty) })),
        reason: '收货验收不合格', source: 'receive_reject', scheme: rejectScheme,
      });
      if (ret.ok && ret.doc) {
        if (rejectScheme === 'refund') completePurchaseReturn(ret.doc.id, '仓管');
      }
      usePurchaseStore.setState((s) => ({
        docs: s.docs.map((d) => (d.id === doc.id
          ? { ...d, shipments: (d.shipments ?? []).map((x) => (x.id === shipment.id ? { ...x, inboundCode: inbound.code, rejectPendingQty: rejectScheme === 'refund' ? 0 : unqualified, rejectScheme } : x)) }
          : d)),
      }));
    }
    /* 4. 到货自动预留：以销定采计入需求的数量为履约单预留并生成待出库单 */
    const auto = store.autoReserveByShipment(doc.id, shipment.id, valid.map((l) => ({
      productId: l.productId, qty: Number(l.qualifiedQty), counted: shipment.items.find((x) => x.productId === l.productId)?.counted,
    })));
    setReceiving(null);
    setNotice('');
    alert(`收货完成：入库单 ${inbound.code}${rejected.length > 0 ? `，不合格 ${unqualified} 件已登记${rejectScheme === 'refund' ? '退款方案并冲减应付' : '换货方案，待供货方补发'}` : ''}${auto.codes.length > 0 ? `；已为履约单自动预留并生成出库单 ${auto.codes.join('、')}，待自营确认后出库` : ''}`);
  };

  const submitConsign = () => {
    if (!consigning) return;
    const r = usePurchaseStore.getState().confirmConsignInbound(consigning.doc.id, consigning.shipment.id, {
      items: cLines.filter((l) => Number(l.qty) > 0).map((l) => ({ productId: l.productId, qty: Number(l.qty), batchNo: l.batchNo, productionDate: l.productionDate || undefined })),
      operator: '采购员（代确认）',
    });
    if (!r.ok) { setNotice(r.msg); return; }
    setConsigning(null);
  };

  /** 换货方案的不合格：供货方补发到货后关闭差异 */
  const closeReject = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    const ret = usePurchaseStore.getState().returns.find((r) => r.docId === doc.id && r.shipmentId === shipment.id && r.source === 'receive_reject' && r.status !== 'done' && r.status !== 'cancelled');
    if (ret) { const x = completePurchaseReturn(ret.id, '仓管'); if (!x.ok) { alert(x.msg); return; } }
    usePurchaseStore.setState((s) => ({ docs: s.docs.map((d) => (d.id === doc.id ? { ...d, shipments: (d.shipments ?? []).map((x) => (x.id === shipment.id ? { ...x, rejectPendingQty: 0 } : x)) } : d)) }));
  };

  const inputStyle = { width: 90 } as const;
  const over = lines.some((l) => Number(l.arrivalQty) > l.qty);
  const short = lines.some((l) => Number(l.arrivalQty) > 0 && Number(l.arrivalQty) < l.qty);

  return (
    <>
      {!embedded && <ContentHeader title="采购收货" breadcrumbs={['仓储', '出入库作业', '采购收货']} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 采购"
            title="采购收货"
            desc={<>只展示自营订单的采购发货单：入自有仓「收货验收」（到货、质检、差异处理），寄存合作仓「确认寄存入库」。合格数入库并确认应付；以销定采的货到货后自动为履约单预留并生成待确认出库单。</>}
          />
        ) : (
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          <strong>入仓确认应付，出仓结转成本</strong>：合格数入库过账（成本 = 采购实价）并确认应付；不合格不进可用库存，挂在发货单的「差异待处理」上（换货不冲减、退款冲减）。
          实到少于应收可「等待补发」或「关闭短少」；多于应收默认拒收，收下需填原因并照价确认。寄存合作仓的货在这里确认寄存入库；以销定采的货到货后自动为履约单预留并生成出库单。
        </div>
        )}
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['pending', '待收货（自有仓）'], ['consign', '寄存入库'], ['done', '已入库'], ['diff', '差异待处理']] as [Tab, string][]).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => { setTab(k); setCurrentPage(1); }}>
              {label}<span className="tab-card-simple-count">{countOf(k)}</span>
            </button>
          ))}
          {!embedded && (
            <>
              <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>我的仓库</span>
              <select className="filter-select" value={myWarehouse} onChange={(e) => { setMyWarehouse(e.target.value); setCurrentPage(1); }}>
                <option value="">全部仓库</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </>
          )}
        </div>

        <PagePanel embedded={embedded}>
          {embedded && (
            <div className="pk-list-toolbar">
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>我的仓库</span>
              <select className="filter-select" value={myWarehouse} onChange={(e) => { setMyWarehouse(e.target.value); setCurrentPage(1); }}>
                <option value="">全部仓库</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
          )}
          <Table
            headers={['发货单号', '采购单号', '采购类型', '供货方', '去向', '收货仓', '商品 / 应收数量', '实到 / 合格', '状态', '操作']}
            rows={paged.map(({ doc, shipment }) => [
              <span key="c" className="cell-mono-emph">{shipment.code}</span>,
              <span key="po" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{doc.code}</span>,
              <span key="t" style={{ fontSize: 'var(--text-sm)' }}>{businessTypeLabelOf(doc)}</span>,
              <span key="s" className="cell-emph">{doc.supplierName}</span>,
              <span key="d" style={{ fontSize: 'var(--text-sm)' }}>{shipment.destination === 'consign' ? '寄存合作仓' : '入自有仓'}</span>,
              <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{shipment.warehouseName ?? '—'}</span>,
              <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{shipment.items.map((it) => `${productDisplayName(it.productName, it.productId)} ×${it.qty}${it.counted === false ? '（尾货）' : ''}`).join('、')}</span>,
              <span key="q" className="mono">{shipment.items.reduce((s, it) => s + (it.arrivalQty ?? 0), 0) || '—'} / {shipment.items.reduce((s, it) => s + (it.qualifiedQty ?? it.signedQty ?? 0), 0) || '—'}</span>,
              <span key="st" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: shipment.status === 'accepted' ? '#E8F5E9' : '#E1F5FE', color: shipment.status === 'accepted' ? '#01795D' : '#0277BD', whiteSpace: 'nowrap' }}>
                {shipment.status === 'accepted' ? `已入库${shipment.inboundCode ? ` · ${shipment.inboundCode}` : ''}` : shipment.status === 'pending_consign' ? '待寄存入库' : shipment.status === 'void' ? '已作废' : '在途'}
              </span>,
              <div key="act" className="row-actions">
                {shipment.status === 'in_transit' && <Button size="sm" onClick={() => openReceive(doc, shipment)}>收货验收</Button>}
                {shipment.status === 'pending_consign' && <Button size="sm" onClick={() => openConsign(doc, shipment)}>确认寄存入库</Button>}
                {shipment.status === 'accepted' && rejectPendingOf(shipment) > 0 && <Button size="sm" onClick={() => closeReject(doc, shipment)}>补发已到，关闭差异</Button>}
                {shipment.status === 'accepted' && rejectPendingOf(shipment) === 0 && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>应付 {money(shipment.payableAmount)}{shipment.autoOutboundCode ? ` · 已生成出库单 ${shipment.autoOutboundCode}` : ''}</span>}
              </div>,
            ])}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
            {tab === 'pending' ? '暂无待收货的采购发货单。供货方登记发货（去向入自有仓）后出现在这里。' : tab === 'consign' ? '暂无待寄存入库的发货单。供货方登记寄存后出现在这里（原地寄存的已在登记时一步完成）。' : tab === 'diff' ? '暂无差异待处理的发货单。' : '暂无已入库的发货单。'}
          </div>}
          <Pagination total={shown.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="张采购发货单" />
        </PagePanel>
      </div>

      {/* 收货验收：到货 → 质检 → 差异处理 */}
      {receiving && (
        <div className="category-dialog-overlay" onClick={() => setReceiving(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 1080, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>收货验收 · {receiving.shipment.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              收货仓：<strong>{receiving.shipment.warehouseName ?? '—'}</strong> · 采购单 {receiving.doc.code} · 供货方 {receiving.doc.supplierName}
              {receiving.doc.orderId ? ' · 以销定采：计入需求的到货数量将自动为履约单预留' : ''}
            </div>

            <strong style={{ fontSize: 'var(--text-sm)' }}>一、到货</strong>
            <table className="detail-inline-table" style={{ marginTop: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>应收</th><th>实到</th><th>差异</th></tr></thead>
              <tbody>
                {lines.map((l, i) => {
                  const diff = Number(l.arrivalQty) - l.qty;
                  return (
                    <tr key={l.productId}>
                      <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, l.productId)}</td>
                      <td className="mono">{l.qty}</td>
                      <td><input className="filter-input mono" style={inputStyle} type="number" min={0} value={l.arrivalQty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, arrivalQty: e.target.value, qualifiedQty: e.target.value, unqualifiedQty: '0' } : x)))} /></td>
                      <td className="mono" style={{ color: diff > 0 ? '#B26A00' : diff < 0 ? '#C13A54' : 'var(--color-neutral-400)' }}>
                        {diff > 0 ? `多收 ${diff}` : diff < 0 ? `短少 ${-diff}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <strong style={{ fontSize: 'var(--text-sm)' }}>二、质检</strong>
            <table className="detail-inline-table" style={{ marginTop: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>商品</th><th>实到</th><th>合格</th><th>不合格</th><th>批次号</th><th>生产日期</th><th>库位</th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.productId}>
                    <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, l.productId)}</td>
                    <td className="mono">{l.arrivalQty}</td>
                    <td><input className="filter-input mono" style={inputStyle} type="number" min={0} value={l.qualifiedQty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qualifiedQty: e.target.value } : x)))} /></td>
                    <td><input className="filter-input mono" style={inputStyle} type="number" min={0} value={l.unqualifiedQty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, unqualifiedQty: e.target.value } : x)))} /></td>
                    <td><input className="filter-input mono" style={{ width: 150 }} placeholder="按实物批次填写" value={l.batchNo} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, batchNo: e.target.value } : x)))} /></td>
                    <td><input className="filter-input" style={{ width: 140 }} type="date" value={l.productionDate} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, productionDate: e.target.value } : x)))} /></td>
                    <td><input className="filter-input" style={{ width: 90 }} placeholder="选填" value={l.location} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              合计入库：<strong className="mono">{lines.reduce((s, l) => s + Number(l.qualifiedQty || 0), 0)}</strong> 件 · 不合格：<strong className="mono" style={{ color: '#C13A54' }}>{lines.reduce((s, l) => s + Number(l.unqualifiedQty || 0), 0)}</strong> 件
            </div>

            <strong style={{ fontSize: 'var(--text-sm)' }}>三、差异处理</strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', marginTop: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
              {short && (
                <div>
                  <div style={{ fontSize: 'var(--text-sm)', marginBottom: 4 }}>短少（实到 &lt; 应收）</div>
                  <div style={{ display: 'flex', gap: 'var(--space-4)', fontSize: 'var(--text-sm)' }}>
                    <label><input type="radio" checked={shortAction === 'wait'} onChange={() => setShortAction('wait')} /> 等待补发：短少留在在途，应付只按实到的合格数确认</label>
                    <label><input type="radio" checked={shortAction === 'close'} onChange={() => setShortAction('close')} /> 关闭短少：核减采购单该行数量，差额不补发</label>
                  </div>
                </div>
              )}
              {lines.some((l) => Number(l.unqualifiedQty) > 0) && (
                <div>
                  <div style={{ fontSize: 'var(--text-sm)', marginBottom: 4 }}>不合格：不进可用库存，挂在发货单的「差异待处理」上</div>
                  <div style={{ display: 'flex', gap: 'var(--space-4)', fontSize: 'var(--text-sm)' }}>
                    <label><input type="radio" checked={rejectScheme === 'replace'} onChange={() => setRejectScheme('replace')} /> 换货：等供货方补发，自动生成换货方案的采购退货单（不冲减应付）</label>
                    <label><input type="radio" checked={rejectScheme === 'refund'} onChange={() => setRejectScheme('refund')} /> 退款：生成退款方案的采购退货单并冲减应付</label>
                  </div>
                </div>
              )}
              {over && (
                <div>
                  <div style={{ fontSize: 'var(--text-sm)', marginBottom: 4, color: '#B26A00' }}>多收（实到 &gt; 应收）：默认拒收。要收下需二次确认并填写原因，收下的照常入库、照价确认应付。</div>
                  <input className="filter-input" style={{ width: '100%' }} value={overReason} onChange={(e) => setOverReason(e.target.value)} placeholder="多收原因，如：供货方整箱发货无法拆箱" />
                </div>
              )}
              {!short && !over && lines.every((l) => Number(l.unqualifiedQty) === 0) && <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>本次到货无差异，合格数直接入库过账。</div>}
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setReceiving(null)}>关闭</Button>
              <Button onClick={submit}>确认入库</Button>
            </div>
          </div>
        </div>
      )}

      {/* 寄存入库确认：供货方在终端确认，采购员可以代确认 */}
      {consigning && (
        <div className="category-dialog-overlay" onClick={() => setConsigning(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 640, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 12 }}>确认寄存入库 · {consigning.shipment.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 12, lineHeight: 1.6 }}>
              寄存仓：{consigning.shipment.warehouseName}。实存数量不能超过发货数量；寄存入库即确认应付（货权转移），批次号按实物填写。
              {consigning.shipment.items.some((x) => x.counted !== false && consigning.doc.items.find((i) => i.productId === x.productId)?.allocations?.find((a) => a.id === x.allocationId)?.consignDropship) ? ' 本单含寄存并代发：入库确认后自动为履约单预留并生成出库单。' : ''}
            </div>
            {cLines.map((l, i) => {
              const ship = consigning.shipment.items.find((x) => x.productId === l.productId);
              return (
                <div key={l.productId} style={{ display: 'grid', gridTemplateColumns: '1fr 110px 150px 150px', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 'var(--text-sm)' }}>{productDisplayName(ship?.productName ?? l.productId, l.productId)}<span style={{ marginLeft: 6, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>发货 {ship?.qty}</span></span>
                  <input className="filter-input mono" type="number" min={0} max={ship?.qty} title="实存数量" value={l.qty} onChange={(e) => setCLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                  <input className="filter-input mono" placeholder="批次号 *" value={l.batchNo} onChange={(e) => setCLines((ls) => ls.map((x, j) => (j === i ? { ...x, batchNo: e.target.value } : x)))} />
                  <input className="filter-input" type="date" title="生产日期" value={l.productionDate} onChange={(e) => setCLines((ls) => ls.map((x, j) => (j === i ? { ...x, productionDate: e.target.value } : x)))} />
                </div>
              );
            })}
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)', marginTop: 12 }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setConsigning(null)}>关闭</Button>
              <Button onClick={submitConsign}>确认寄存入库</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

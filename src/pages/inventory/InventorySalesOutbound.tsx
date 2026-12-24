/**
 * 仓储 · 出入库作业 · 销售出库（设计文档 7.2 / 8.6）
 * 待出库 → 拣货（批次可改、可打印拣货单）→ 实拣（短拣填原因）→ 物流（可合并包裹）→ 出库完成。
 * 系统按先进先出锁定批次并给出拣货建议；成本跟实际出库批次走。仓管可按「我的仓库」只看自己仓的单。
 * 也可作为「出库作业」嵌入自营工作台（embedded + selfOnly）：只看自营履约单的出库单，操作相同。
 */
import { useEffect, useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../../components/common/DetailDrawer';
import { ZoomImage } from '../../components/common/ZoomImage';
import { PageHead } from '../partner/PartnerUI';
import { PagePanel } from '../selfop/selfopChrome';
import { isSelfOrder } from '../selfop/selfopShared';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { shipOutbound } from '../../utils/outboundFlow';
import { productDisplayName, specOfProductName } from '../../utils/productSpec';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import { regionTextOf } from '../../data/regions';
import { teaProducts } from '../../data/teaProducts';
import { LogisticsTrailDialog, logisticsViewOf, type LogisticsView } from '../sales/SalesOrderDetail';
import type { ExternalOrder, OutboundDoc } from '../../types';

/** 物流公司选项（与合作伙伴工作台 / 销售退货保持一致） */
const LOGISTICS_COMPANIES = ['顺丰速运', '京东物流', '德邦物流', '中通快递', '圆通速递', '韵达快递', '邮政EMS'];

type PickRow = { key: string; productId: string; batchNo: string; qty: number };

/** 状态药丸 */
function OutboundStatusPill({ doc }: { doc: OutboundDoc }) {
  const done = doc.status === 'done';
  const voided = doc.status === 'void';
  return (
    <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: done ? '#E8F5E9' : voided ? '#F5F5F5' : '#E1F5FE', color: done ? '#01795D' : voided ? '#9E9E9E' : '#0277BD', whiteSpace: 'nowrap' }}>
      {done ? '已出库' : voided ? `已作废${doc.voidReason ? ` · ${doc.voidReason}` : ''}` : '待出库'}
    </span>
  );
}

/** 收货信息（取自出库单关联的履约单） */
function receiverInfoOf(order?: ExternalOrder) {
  return {
    receiver: order?.receiver || '—',
    phone: order?.receiverPhone || '—',
    region: order ? regionTextOf(order.customerRegion, order.receiverAddress) : '—',
    address: order?.receiverAddress || '—',
  };
}

const logisticsStatusText = (status: string) => (status === 'confirmed' ? '已确收' : status === 'delivered' ? '已妥投' : '运输中');

/** 打印拣货单 */
function printPickList(doc: OutboundDoc, rows: PickRow[]) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  const lines = rows.map((r) => `<tr><td>${r.batchNo}</td><td>${r.qty}</td></tr>`).join('');
  const items = doc.items.map((it) => `<tr><td>${it.productName}</td><td>${it.qty}</td><td>${rows.filter((r) => r.productId === it.productId).map((r) => `${r.batchNo} × ${r.qty}`).join('；')}</td></tr>`).join('');
  w.document.write(`<html><head><title>拣货单 ${doc.code}</title><style>body{font-family:-apple-system,"PingFang SC",sans-serif;padding:24px;color:#222}table{border-collapse:collapse;width:100%;margin-top:12px}td,th{border:1px solid #999;padding:6px 10px;font-size:14px;text-align:left}h1{font-size:20px;margin:0}</style></head><body>
    <h1>拣货单 ${doc.code}</h1>
    <p>履约单：${doc.orderCode ?? '—'}　客户：${doc.customerName ?? '—'}　发货仓：${doc.warehouseName}　打印时间：${new Date().toLocaleString('zh-CN')}</p>
    <table><thead><tr><th>商品</th><th>应拣</th><th>拣货批次</th></tr></thead><tbody>${items}</tbody></table>
    <table><thead><tr><th>批次号</th><th>数量</th></tr></thead><tbody>${lines}</tbody></table>
    <p>拣货人：____________　复核人：____________</p>
    </body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

interface Props {
  /** 嵌入自营工作台：终端页头与表格面板；不传时为管理后台页面 */
  embedded?: boolean;
  /** 只看关联到自营履约单的出库单（自营工作台用） */
  selfOnly?: boolean;
}

export default function InventorySalesOutbound({ embedded = false, selfOnly = false }: Props) {
  const outbounds = useInventoryStore((s) => s.outbounds);
  const batches = useInventoryStore((s) => s.batches);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const salesShipments = useInventoryStore((s) => s.salesShipments);
  const orders = useOrderFlowStore((s) => s.orders);
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  /** 我的仓库：仓管只看自己仓的单 */
  const [myWarehouse, setMyWarehouse] = useState('');
  const [picking, setPicking] = useState<OutboundDoc | null>(null);
  const [rows, setRows] = useState<PickRow[]>([]);
  const [company, setCompany] = useState('顺丰速运');
  const [tracking, setTracking] = useState('');
  const [shortReason, setShortReason] = useState('');
  const [mergeCode, setMergeCode] = useState('');
  const [notice, setNotice] = useState('');
  const [voidTarget, setVoidTarget] = useState<OutboundDoc | null>(null);
  const [voidReason, setVoidReason] = useState('');
  /** 出库单详情抽屉 */
  const [detail, setDetail] = useState<OutboundDoc | null>(null);
  /** 物流跟踪弹窗 */
  const [logView, setLogView] = useState<LogisticsView | null>(null);
  /** 寄存代发 · 后台代登记发货弹窗（仅填快递信息，操作人记合作商名） */
  const [proxyTarget, setProxyTarget] = useState<OutboundDoc | null>(null);
  const [proxyCompany, setProxyCompany] = useState('顺丰速运');
  const [proxyTracking, setProxyTracking] = useState('');
  const [proxyNotice, setProxyNotice] = useState('');
  /** 拣货批次行唯一键 */
  const [rowSeq, setRowSeq] = useState(0);

  const orderOf = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  /** 是否外部仓出库（外部仓：需先联系外部仓拣货发货，再由操作员在销售出库登记快递单号） */
  const isExternalWarehouse = (warehouseId: string) => warehouses.find((w) => w.id === warehouseId)?.category === 'external';
  /** 展示范围：管理后台展示全部出库单；自营工作台只看关联自营履约单的销售出库单。合作仓（寄存代发）在此只读：可查看、可作废，仅管理后台可「代登记发货」 */
  const scoped = useMemo(
    () => (selfOnly
      ? outbounds.filter((o) => {
        if (o.type !== 'sales' || !o.orderId) return false;
        const order = orderOf.get(o.orderId);
        return !!order && isSelfOrder(order);
      })
      : outbounds),
    [outbounds, selfOnly, orderOf],
  );
  /** 合作仓对应合作商名称（寄存代发由该合作商线下发货，后台代登记物流） */
  const partnerNameOf = (warehouseId: string) => {
    const w = warehouses.find((x) => x.id === warehouseId);
    return w?.ownership || w?.supplierName || w?.name || '合作商';
  };
  /** 仓库类型：自有仓 / 合作仓 / 外部仓 */
  const whCategoryOf = (o: OutboundDoc): '自有仓' | '合作仓' | '外部仓' => {
    const w = warehouses.find((x) => x.id === o.warehouseId);
    if (w?.category === 'external') return '外部仓';
    if (w?.category === 'partner' || o.consign) return '合作仓';
    return '自有仓';
  };
  /** 合作仓（寄存代发）与外部仓统一流程：线下仓库拣货发货后，由管理后台「待登记发货」登记物流 */
  const needsProxy = (o: OutboundDoc) => whCategoryOf(o) !== '自有仓';
  /** 待登记发货的操作人：合作仓记合作商名，外部仓记外部仓名称 */
  const proxyOperatorOf = (o: OutboundDoc) => {
    const w = warehouses.find((x) => x.id === o.warehouseId);
    return w?.ownership || w?.supplierName || w?.name || (o.consign ? '合作商' : '外部仓');
  };
  const countOf = (status: 'pending' | 'done') => scoped.filter((o) => o.status === status).length;

  const shown = useMemo(
    () => scoped.filter((o) => (tab === 'pending' ? o.status === 'pending' : tab === 'done' ? o.status === 'done' : true))
      .filter((o) => !myWarehouse || o.warehouseId === myWarehouse),
    [scoped, tab, myWarehouse],
  );
  const paged = useMemo(
    () => shown.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [shown, currentPage, pageSize],
  );

  /** 出库单对应的内部包裹记录 */
  const shipmentOf = (o: OutboundDoc) =>
    salesShipments.find((x) => x.outboundCode === o.code)
    ?? (o.trackingNo ? salesShipments.find((x) => x.trackingNo === o.trackingNo) : undefined);

  /** 生成物流跟踪视图（无关联履约单时以最小订单对象兜底） */
  const logisticsOf = (o: OutboundDoc): LogisticsView | null => {
    if (!o.logisticsCompany || !o.trackingNo) return null;
    const order = o.orderId ? orderOf.get(o.orderId) : undefined;
    const ship = shipmentOf(o);
    const stage = order?.fulfillment?.stage;
    const status = stage === 'confirmed' ? 'confirmed'
      : stage === 'transit' ? 'delivered'
        : ship && ship.status !== 'void' ? ship.status : 'shipped';
    const orderLike = {
      ...(order ?? {}),
      customerRegion: order?.customerRegion ?? '',
      receiverAddress: order?.receiverAddress ?? '',
    } as ExternalOrder;
    return logisticsViewOf(orderLike, {
      company: o.logisticsCompany,
      tracking: o.trackingNo,
      status,
      shippedAt: ship?.time ?? o.createTime,
      warehouseName: o.warehouseName,
    });
  };

  /** 打开拣货弹窗：按先进先出锁定批次带入拣货行 */
  useEffect(() => {
    if (!picking) return;
    const inv = useInventoryStore.getState();
    const next: PickRow[] = [];
    let seq = rowSeq;
    for (const it of picking.items) {
      for (const a of inv.fifoPlan(it.productId, picking.warehouseId, it.qty)) {
        seq += 1;
        next.push({ key: `r${seq}`, productId: it.productId, batchNo: a.batchNo, qty: a.qty });
      }
    }
    setRowSeq(seq);
    setRows(next);
    setShortReason('');
    setMergeCode('');
    // rowSeq 仅用于生成行键，不作为重置触发条件
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking]);

  /** 同一履约单、同一仓库的其他包裹：可勾选合并成一个包裹 */
  const mergeOptions = useMemo(() => {
    if (!picking?.orderId) return [];
    return salesShipments.filter((x) => x.outboundCode && outbounds.some((o) => o.code === x.outboundCode && o.orderId === picking.orderId && o.status === 'done' && o.warehouseId === picking.warehouseId));
  }, [picking, salesShipments, outbounds]);

  const pickedOf = (productId: string) => rows.filter((r) => r.productId === productId).reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const batchOptionsOf = (productId: string) => batches
    .filter((b) => b.warehouseId === picking!.warehouseId && b.productId === productId && b.qty > 0)
    .sort((a, b) => a.inboundTime.localeCompare(b.inboundTime));

  const openPicking = (o: OutboundDoc) => {
    setPicking(o);
    setCompany('顺丰速运');
    setTracking('');
    setNotice('');
  };

  const submit = () => {
    if (!picking) return;
    if (!company.trim() || !tracking.trim()) { setNotice('请填写快递公司和单号'); return; }
    const short = picking.items.some((it) => pickedOf(it.productId) < it.qty);
    if (short && !shortReason.trim()) { setNotice('实拣数量少于应拣，请填写短拣原因'); return; }
    const r = shipOutbound(picking.id, {
      logisticsCompany: company, trackingNo: tracking, operator: '仓管',
      picks: rows.map((x) => ({ productId: x.productId, qty: Number(x.qty) || 0, batchNo: x.batchNo })),
      shortReason: short ? shortReason : undefined,
      mergePackageCode: mergeCode || undefined,
    });
    if (!r.ok) { setNotice(r.msg); return; }
    /* 非自营履约（转派订单）的出库单：推进履约到运输中 */
    const order = picking.orderId ? orders.find((o) => o.id === picking.orderId) : undefined;
    if (order && order.path !== 'self') useOrderFlowStore.getState().advancePartner(order.id, 'shipping');
    setPicking(null); setNotice('');
  };

  const openProxy = (o: OutboundDoc) => {
    setProxyTarget(o);
    setProxyCompany('顺丰速运');
    setProxyTracking('');
    setProxyNotice('');
  };

  /** 后台代登记发货：合作商寄存代发已线下发货，操作员只登记物流；operator 记合作商名 */
  const submitProxy = () => {
    if (!proxyTarget) return;
    if (!proxyCompany.trim() || !proxyTracking.trim()) { setProxyNotice('请填写快递公司和单号'); return; }
    const r = shipOutbound(proxyTarget.id, {
      logisticsCompany: proxyCompany, trackingNo: proxyTracking,
      operator: proxyOperatorOf(proxyTarget),
    });
    if (!r.ok) { setProxyNotice(r.msg); return; }
    setProxyTarget(null);
  };

  const confirmVoid = () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) { setNotice('请填写作废原因'); return; }
    const r = useInventoryStore.getState().voidOutbound(voidTarget.id, voidReason);
    if (!r.ok) { setNotice(r.msg); return; }
    if (voidTarget.orderId) useOrderFlowStore.getState().logSelfOrder(voidTarget.orderId, '出库单作废', `${voidTarget.code} · ${voidTarget.warehouseName} · 原因：${voidReason.trim()}；预留已释放，数量回到待安排`);
    setVoidTarget(null); setVoidReason(''); setNotice('');
  };

  /** 拣货弹窗汇总 */
  const pickingOrder = picking?.orderId ? orderOf.get(picking.orderId) : undefined;
  const pickingReceiver = receiverInfoOf(pickingOrder);
  const pickingFulfillNo = pickingOrder ? fulfillmentNoOf(pickingOrder.code, pickingOrder.parentCode) : (picking?.orderCode ?? '—');
  const totalQty = picking ? picking.items.reduce((s, it) => s + it.qty, 0) : 0;
  const totalPicked = picking ? picking.items.reduce((s, it) => s + pickedOf(it.productId), 0) : 0;
  const hasShort = picking ? picking.items.some((it) => pickedOf(it.productId) < it.qty) : false;
  const hasOver = picking ? picking.items.some((it) => pickedOf(it.productId) > it.qty) : false;

  return (
    <>
      {!embedded && <ContentHeader title="销售出库" breadcrumbs={['仓储', '出入库作业', '销售出库']} />}
      <div className={embedded ? 'pk-page' : 'content-body'}>
        {embedded ? (
          <PageHead
            eyebrow="自营工作台 · 出库作业"
            title="出库作业"
            desc={<>自营订单「出库发货」提交后，出库单进入本页拣货出库：按<strong>先进先出</strong>锁定批次（可改选），实拣少于应拣须填原因，差额回到履约单的「待安排」。确认出库生成内部包裹标识（<span className="mono">PKG-…</span>）并回写自营订单的已发货数量；到货自动生成的出库单需先在自营订单里确认。合作仓（寄存代发）与外部仓出库单由线下拣货发货后，点击「待登记发货」填写快递信息即可出库（管理后台与自营出库作业均可登记）。</>}
          />
        ) : (
          <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
            出库是一个<strong>共用作业</strong>：自营运营在自营工作台「订单处理 › 自营订单 › 出库发货」选仓选商品提交，出库单进入本页由仓管执行。
            拣货单按<strong>先进先出</strong>锁定批次，仓管可以改选批次；实拣少于应拣必须填写原因，差额回到履约单的「待安排」。确认出库生成内部<strong>包裹标识</strong>（<span className="mono">PKG-…</span>），并回写自营订单的<strong>已发货数量</strong>。
            到货自动生成的出库单需自营运营在自营订单里确认后才能出库。
          </div>
        )}
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['pending', '待出库'], ['done', '已出库'], ['all', '全部']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${tab === k ? ' active' : ''}`} onClick={() => { setTab(k); setCurrentPage(1); }}>
              {label}<span className="tab-card-simple-count">{k === 'all' ? scoped.length : countOf(k)}</span>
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
            headers={['序号', '出库单号', '销售履约单', '收货地区', '发货仓', '仓库类型', '商品 / 数量', '快递 / 单号', '状态', '创建时间', '操作']}
            /* 默认列宽（在 1456px 基础上新增「仓库类型」列） */
            defaultColWidths={[48, 160, 180, 178, 104, 82, 222, 122, 94, 128, 235]}
            rows={paged.map((o, idx) => {
              const order = o.orderId ? orderOf.get(o.orderId) : undefined;
              const receiver = receiverInfoOf(order);
              const view = o.status === 'done' ? logisticsOf(o) : null;
              return [
                <span key="no" className="mono" style={{ color: 'var(--color-neutral-400)' }}>{(currentPage - 1) * pageSize + idx + 1}</span>,
                <span key="c" className="cell-mono-emph">{o.code}{o.auto && o.status === 'pending' ? <span style={{ marginLeft: 6, color: '#9A7A1C' }}>· 待自营确认</span> : null}</span>,
                <span key="o" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{order ? fulfillmentNoOf(order.code, order.parentCode) : (o.orderCode ?? '—')}</span>,
                <span key="rg" style={{ fontSize: 'var(--text-sm)' }}>{receiver.region}</span>,
                <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{o.warehouseName}</span>,
                <span key="wt" style={{ fontSize: 'var(--text-sm)', color: whCategoryOf(o) === '自有仓' ? 'var(--color-neutral-500)' : whCategoryOf(o) === '合作仓' ? '#0DAFC6' : '#B26A00' }}>{whCategoryOf(o)}{o.consign ? ' · 寄存' : ''}</span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)' }}>{o.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.qty}`).join('、')}</span>,
                view ? (
                  <span
                    key="l"
                    style={{ fontSize: 'var(--text-sm)', color: 'var(--color-module-current-base)', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted' }}
                    title="点击查看物流进度"
                    onClick={() => setLogView(view)}
                  >
                    {o.logisticsCompany}
                    <span className="mono" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>{o.trackingNo}</span>
                  </span>
                ) : (
                  <span key="l" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>—</span>
                ),
                <OutboundStatusPill key="st" doc={o} />,
                <span key="t" className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)', whiteSpace: 'nowrap' }}>{o.createTime}</span>,
                <div key="act" className="row-actions">
                  {o.status === 'pending' && !needsProxy(o) && <Button size="sm" disabled={!!o.auto} onClick={() => openPicking(o)}>拣货出库</Button>}
                  {o.status === 'pending' && needsProxy(o) && <Button size="sm" disabled={!!o.auto} onClick={() => openProxy(o)}>待登记发货</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setDetail(o)}>查看</Button>
                  {o.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => { setVoidTarget(o); setVoidReason(''); }}>作废</Button>}
                </div>,
              ];
            })}
          />
          {shown.length === 0 && <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无销售出库单。自营订单「出库发货」提交后自动生成待出库单。</div>}
          <Pagination total={shown.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="张出库单" />
        </PagePanel>
      </div>

      {/* 出库单详情抽屉 */}
      {detail && (() => {
        const order = detail.orderId ? orderOf.get(detail.orderId) : undefined;
        const receiver = receiverInfoOf(order);
        const fulfillmentNo = order ? fulfillmentNoOf(order.code, order.parentCode) : (detail.orderCode ?? '—');
        const view = detail.status === 'done' ? logisticsOf(detail) : null;
        const ship = shipmentOf(detail);
        const itemTotal = detail.items.reduce((s, it) => s + it.qty, 0);
        return (
          <DetailDrawer
            open
            onClose={() => setDetail(null)}
            badge="CK"
            title={detail.code}
            statusTag={<OutboundStatusPill doc={detail} />}
            subtitle={`发货仓 ${detail.warehouseName}（${whCategoryOf(detail)}${detail.consign ? ' · 寄存库存' : ''}${needsProxy(detail) ? ` · 由 ${proxyOperatorOf(detail)} 发货` : ''}） · 履约单 ${fulfillmentNo}`}
            hideFooter
            footer={(
              <>
                <Button variant="ghost" onClick={() => setDetail(null)}>关闭</Button>
                {detail.status === 'pending' && (
                  <>
                    <Button variant="ghost" onClick={() => { const target = detail; setDetail(null); setVoidTarget(target); setVoidReason(''); }}>作废</Button>
                    {needsProxy(detail)
                      ? <Button disabled={!!detail.auto} onClick={() => { const target = detail; setDetail(null); openProxy(target); }}>待登记发货</Button>
                      : <Button disabled={!!detail.auto} onClick={() => { const target = detail; setDetail(null); openPicking(target); }}>拣货出库</Button>}
                  </>
                )}
              </>
            )}
          >
            <DrawerSection title="收货信息">
              <InfoGrid cols={4}>
                <InfoItem label="收件人">{receiver.receiver}</InfoItem>
                <InfoItem label="联系电话" mono>{receiver.phone}</InfoItem>
                <InfoItem label="客户" span={2}>{order?.customerName ?? detail.customerName ?? '—'}</InfoItem>
                <InfoItem label="收货地区">{receiver.region}</InfoItem>
                <InfoItem label="详细地址" span={3}>{receiver.address}</InfoItem>
              </InfoGrid>
            </DrawerSection>

            <DrawerSection title="单据信息">
              <InfoGrid cols={4}>
                <InfoItem label="出库单号" mono>{detail.code}</InfoItem>
                <InfoItem label="销售履约单" mono>{fulfillmentNo}</InfoItem>
                <InfoItem label="出库类型">{detail.consign ? '寄存出库（合作仓）' : isExternalWarehouse(detail.warehouseId) ? '外部仓出库' : '销售出库（自有仓）'}</InfoItem>
                <InfoItem label="发货仓">{detail.warehouseName}{isExternalWarehouse(detail.warehouseId) ? '（外部仓）' : ''}</InfoItem>
                <InfoItem label="创建时间" mono>{detail.createTime}</InfoItem>
                <InfoItem label="操作人">{detail.operator || '—'}</InfoItem>
                {detail.shortReason && <InfoItem label="短拣原因" span={2} valueStyle={{ color: '#C13A54' }}>{detail.shortReason}</InfoItem>}
                {detail.voidReason && <InfoItem label="作废原因" span={2} valueStyle={{ color: '#C13A54' }}>{detail.voidReason}</InfoItem>}
              </InfoGrid>
            </DrawerSection>

            <DrawerSection title={`商品明细（${detail.items.length} 种 · ${detail.status === 'done' ? '实拣' : '应拣'} ${itemTotal} 件）`}>
              <table className="detail-inline-table">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>序号</th>
                    <th>商品名称</th>
                    <th style={{ width: 130 }}>规格</th>
                    <th style={{ width: 80 }}>数量</th>
                    <th style={{ width: 150 }}>批次</th>
                    <th style={{ width: 160 }}>备注</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((it, i) => (
                    <tr key={i}>
                      <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                      <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                      <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{specOfProductName(it.productName) || '—'}</td>
                      <td className="mono">{it.qty}</td>
                      <td className="mono" style={{ fontSize: 'var(--text-sm)' }}>{it.batchNo ?? '—'}</td>
                      <td style={{ fontSize: 'var(--text-sm)', color: it.reason ? '#C13A54' : 'var(--color-neutral-400)' }}>{it.reason ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DrawerSection>

            <DrawerSection title="物流信息">
              {detail.status === 'done' && detail.logisticsCompany ? (
                <>
                  <InfoGrid cols={4}>
                    <InfoItem label="快递公司">{detail.logisticsCompany}</InfoItem>
                    <InfoItem label="快递单号" mono>
                      {view
                        ? <span style={{ color: 'var(--color-module-current-base)', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted' }} title="点击查看物流进度" onClick={() => setLogView(view)}>{detail.trackingNo ?? '—'}</span>
                        : (detail.trackingNo ?? '—')}
                    </InfoItem>
                    <InfoItem label="包裹标识" mono>{ship?.code ?? `PKG-${detail.code}`}</InfoItem>
                    <InfoItem label="物流状态">{view ? logisticsStatusText(view.status) : '—'}</InfoItem>
                    <InfoItem label="出库时间" mono>{ship?.time ?? detail.createTime}</InfoItem>
                    <InfoItem label="发货仓">{detail.warehouseName}</InfoItem>
                  </InfoGrid>
                  <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>点击快递单号可查看物流进度与完整轨迹。</div>
                </>
              ) : detail.status === 'void' ? (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>出库单已作废，无物流信息。</div>
              ) : (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>尚未出库。确认出库后生成包裹标识并登记快递单号，可在此查看物流进度。</div>
              )}
            </DrawerSection>
          </DetailDrawer>
        );
      })()}

      {picking && (
        <div className="category-dialog-overlay" onClick={() => setPicking(null)}>
          <div
            className="category-dialog"
            onClick={(e) => e.stopPropagation()}
            style={{ width: 1180, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
          >
            {/* 头部：标题 + 路径说明 + 关闭，样式同新建销售单弹窗 */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 'var(--space-4) var(--space-6)', borderBottom: '1px solid var(--color-neutral-200)', flexShrink: 0 }}>
              <div>
                <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)' }}>{picking.consign ? '寄存发货登记' : '拣货出库'} · {picking.code}</div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>
                  仓储 / 出入库作业 / 销售出库 · 发货仓：{picking.warehouseName}{picking.consign ? '（合作仓 · 寄存库存）' : ''}{isExternalWarehouse(picking.warehouseId) ? '（外部仓 · 需联系外部仓拣货发货）' : ''} · 履约单 {pickingFulfillNo} · 客户 {pickingOrder?.customerName ?? picking.customerName ?? '—'}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginTop: 'var(--space-3)', flexWrap: 'wrap' }}>
                  {([
                    ['1', '拣货及核对', hasShort ? `短拣 ${Math.max(0, totalQty - totalPicked)} 件` : hasOver ? '实拣超出应拣' : '数量一致'],
                    ['2', '物流发货', '登记快递单号'],
                  ] as const).map(([n, label, sub], i) => (
                    <span key={n} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {i > 0 && <span style={{ width: 18, height: 1, background: 'var(--color-neutral-300)', marginRight: 2 }} />}
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 'var(--radius-full)', background: 'var(--color-module-current-lightest)', color: 'var(--color-module-current-base)', fontSize: 'var(--text-xs)', fontWeight: 500 }}>
                        <span style={{ width: 16, height: 16, borderRadius: '50%', background: 'var(--color-module-current-base)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 600 }}>{n}</span>
                        {label}
                        <span style={{ color: hasShort && n === '1' ? '#C13A54' : 'var(--color-neutral-400)', fontWeight: 400 }}>{sub}</span>
                      </span>
                    </span>
                  ))}
                </div>
              </div>
              <button className="drawer-close" onClick={() => setPicking(null)} title="关闭">
                <svg viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
              </button>
            </div>

            {/* 主体：可滚动 */}
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 'var(--space-5) var(--space-6)' }}>
              <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
                按<strong>先进先出</strong>锁定拣货批次（可按实际货架改选批次或拆批）；实拣少于应拣须填写原因，差额回到履约单的「待安排」；确认出库后生成内部包裹标识并回写履约单的已发货数量。
                {isExternalWarehouse(picking.warehouseId) && <span style={{ color: '#B26A00' }}> 外部仓出库：请先联系外部仓完成拣货发货，再在此填写快递公司与快递单号确认出库。</span>}
                {hasShort && <span style={{ color: '#C13A54' }}> 当前短拣 {Math.max(0, totalQty - totalPicked)} 件，请填写短拣原因。</span>}
              </div>

              {/* 单据信息 + 收货信息 */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
                <Card title="单据信息">
                  <InfoGrid cols={2}>
                    <InfoItem label="出库单号" mono>{picking.code}</InfoItem>
                    <InfoItem label="销售履约单" mono>{pickingFulfillNo}</InfoItem>
                    <InfoItem label="发货仓">{picking.warehouseName}{picking.consign ? ' · 寄存' : ''}</InfoItem>
                    <InfoItem label="创建时间" mono>{picking.createTime}</InfoItem>
                  </InfoGrid>
                </Card>
                <Card title="收货信息">
                  <InfoGrid cols={2}>
                    <InfoItem label="收件人">{pickingReceiver.receiver}</InfoItem>
                    <InfoItem label="联系电话" mono>{pickingReceiver.phone}</InfoItem>
                    <InfoItem label="收货地区">{pickingReceiver.region}</InfoItem>
                    <InfoItem label="详细地址">{pickingReceiver.address}</InfoItem>
                  </InfoGrid>
                </Card>
              </div>

              {/* 拣货及核对 */}
              <Card title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><span style={{ width: 20, height: 20, borderRadius: '50%', background: 'var(--color-module-current-lightest)', color: 'var(--color-module-current-base)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600, flexShrink: 0 }}>1</span>拣货及核对 <span style={{ fontSize: 'var(--text-xs)', fontWeight: 400, color: 'var(--color-neutral-400)', marginLeft: 8 }}>按先进先出锁定批次，可改选批次或拆批；实拣少于应拣须填写原因</span></span>}>
                <table className="detail-inline-table" style={{ margin: 0 }}>
                  <thead>
                    <tr>
                      <th style={{ width: 44 }}>序号</th>
                      <th style={{ width: 56 }}>图片</th>
                      <th>商品名称</th>
                      <th style={{ width: 130 }}>规格</th>
                      <th style={{ width: 56 }}>应拣</th>
                      <th style={{ width: 72 }}>本仓可用</th>
                      <th style={{ width: 350 }}>拣货批次 × 数量</th>
                      <th style={{ width: 92 }}>核对</th>
                    </tr>
                  </thead>
                  <tbody>
                    {picking.items.map((p, idx) => {
                      const available = useInventoryStore.getState().availableOf(p.productId, picking.warehouseId);
                      const productRows = rows.filter((r) => r.productId === p.productId);
                      const picked = pickedOf(p.productId);
                      const diff = picked - p.qty;
                      const opts = batchOptionsOf(p.productId);
                      const prod = teaProducts.find((x) => x.id === p.productId) ?? teaProducts.find((x) => x.name === p.productName);
                      const img = prod?.mainImages?.[0];
                      return (
                        <tr key={p.productId}>
                          <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{idx + 1}</td>
                          <td>
                            {img
                              ? <ZoomImage src={img} alt={productDisplayName(p.productName, p.productId)} size={40} />
                              : <span style={{ display: 'inline-flex', width: 40, height: 40, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--color-neutral-400)' }}>无图</span>}
                          </td>
                          <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(p.productName, p.productId)}</td>
                          <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{specOfProductName(p.productName) || '—'}</td>
                          <td className="mono">{p.qty}</td>
                          <td className="mono" style={{ color: available < p.qty ? '#C13A54' : '#01795D' }}>{available}</td>
                          <td style={{ fontSize: 'var(--text-sm)' }}>
                            {productRows.map((r) => (
                              <div key={r.key} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                                <select
                                  className="filter-select"
                                  style={{ flex: 1, minWidth: 0 }}
                                  value={r.batchNo}
                                  onChange={(e) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, batchNo: e.target.value } : x)))}
                                >
                                  {!opts.some((b) => b.batchNo === r.batchNo) && <option value={r.batchNo}>{r.batchNo}（当前不可用）</option>}
                                  {opts.map((b) => <option key={b.id} value={b.batchNo}>{b.batchNo}（可用 {Math.max(0, b.qty - b.reserved - b.unavailable)}{b.location ? ` · ${b.location}` : ''}）</option>)}
                                </select>
                                <input
                                  className="filter-input mono"
                                  style={{ width: 56, minWidth: 0, padding: '0 6px' }}
                                  type="number"
                                  min={0}
                                  value={r.qty}
                                  onChange={(e) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, qty: Number(e.target.value) } : x)))}
                                />
                                <Button size="sm" variant="ghost" onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}>移除</Button>
                              </div>
                            ))}
                            {productRows.length === 0 && (
                              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 4 }}>未分配批次，将按短拣处理</div>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                const first = opts[0];
                                if (!first) return;
                                const seq = rowSeq + 1;
                                setRowSeq(seq);
                                setRows((prev) => [...prev, { key: `r${seq}`, productId: p.productId, batchNo: first.batchNo, qty: 0 }]);
                              }}
                            >＋ 添加批次</Button>
                          </td>
                          <td>
                            <div className="mono" style={{ fontWeight: 600, color: diff === 0 ? '#01795D' : diff < 0 ? '#C13A54' : '#9A7A1C' }}>{picked}</div>
                            <span style={{ display: 'inline-block', marginTop: 2, padding: '1px 6px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, whiteSpace: 'nowrap', background: diff === 0 ? '#E8F5E9' : diff < 0 ? '#FDECEA' : '#FFF7E0', color: diff === 0 ? '#01795D' : diff < 0 ? '#C13A54' : '#9A7A1C' }}>
                              {diff === 0 ? '数量一致' : diff < 0 ? `短拣 ${-diff}` : `超出 ${diff}`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {hasShort ? (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <label className="drawer-label">短拣原因 *</label>
                    <input className="filter-input" style={{ width: '100%' }} value={shortReason} onChange={(e) => { setShortReason(e.target.value); setNotice(''); }} placeholder="如：货架实物少于账面、批次破损；差额将回到履约单的待安排" />
                  </div>
                ) : (
                  <div style={{ marginTop: 'var(--space-3)', fontSize: 'var(--text-xs)', color: hasOver ? '#9A7A1C' : '#01795D' }}>
                    {hasOver ? '实拣数量超出应拣，请调整批次数量后再确认出库。' : '实拣数量与应拣一致，无需填写短拣原因。'}
                  </div>
                )}
              </Card>

              {/* 物流发货 */}
              <Card title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><span style={{ width: 20, height: 20, borderRadius: '50%', background: 'var(--color-module-current-lightest)', color: 'var(--color-module-current-base)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600, flexShrink: 0 }}>2</span>物流发货</span>} style={{ marginTop: 'var(--space-4)' }}>
                <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
                  <div style={{ flex: 1 }}>
                    <label className="drawer-label">快递公司 *</label>
                    <select className="filter-select" style={{ width: '100%' }} value={company} onChange={(e) => { setCompany(e.target.value); setNotice(''); }}>
                      {company && !LOGISTICS_COMPANIES.includes(company) && <option value={company}>{company}</option>}
                      {LOGISTICS_COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div style={{ flex: 1 }}>
                    <label className="drawer-label">快递单号 *</label>
                    <input className="filter-input mono" style={{ width: '100%' }} value={tracking} onChange={(e) => { setTracking(e.target.value); setNotice(''); }} placeholder="请输入物流单号" />
                  </div>
                </div>
                {mergeOptions.length > 0 && (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <label className="drawer-label">合并包裹（同一客户本仓已生成的包裹）</label>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <label style={{ fontSize: 'var(--text-sm)' }}><input type="radio" name="merge" checked={!mergeCode} onChange={() => setMergeCode('')} /> 不合并，生成新包裹</label>
                      {mergeOptions.map((x) => (
                        <label key={x.code} style={{ fontSize: 'var(--text-sm)' }}><input type="radio" name="merge" checked={mergeCode === x.code} onChange={() => setMergeCode(x.code)} /> 并入 {x.code}（{x.logisticsCompany} {x.trackingNo}）</label>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-3)', lineHeight: 1.7 }}>
                  确认出库后：实物与预留一起减少，写库存流水，生成包裹标识并回写履约单的已发货数量；合作仓寄存库存同步减少。
                </div>
              </Card>
            </div>

            {/* 底部：左侧提示/校验信息，右侧按钮，样式同新建销售单弹窗 */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', padding: 'var(--space-3) var(--space-6)', borderTop: '1px solid var(--color-neutral-100)', background: 'var(--color-neutral-0)', flexShrink: 0 }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--text-sm)', color: notice ? '#C62828' : 'var(--color-neutral-500)' }}>
                {notice || (
                  <>
                    应拣合计 <strong className="mono">{totalQty}</strong> 件 · 实拣合计 <strong className="mono" style={{ color: hasShort || hasOver ? '#C13A54' : '#01795D' }}>{totalPicked}</strong> 件
                    {hasShort && <span style={{ color: '#C13A54', marginLeft: 8 }}>短拣 {Math.max(0, totalQty - totalPicked)} 件，请填写短拣原因</span>}
                    {hasOver && <span style={{ color: '#9A7A1C', marginLeft: 8 }}>实拣数量超出应拣，请调整</span>}
                  </>
                )}
              </span>
              <span style={{ display: 'flex', gap: 'var(--space-3)', flexShrink: 0 }}>
                <Button variant="ghost" onClick={() => setPicking(null)}>关闭</Button>
                <Button variant="ghost" className="btn-secondary-fill" onClick={() => printPickList(picking, rows)}>打印拣货单</Button>
                <Button onClick={submit}>{picking.consign ? '确认登记发货' : '确认出库'}</Button>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 作废：二次确认并填原因 */}
      {voidTarget && (
        <div className="category-dialog-overlay" onClick={() => setVoidTarget(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>作废出库单 {voidTarget.code}？</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
              作废后本单的库存预留会释放，数量回到履约单的「待安排」；该履约单其他出库单的预留不受影响。
            </div>
            <label className="drawer-label">作废原因 *</label>
            <textarea className="filter-input" style={{ width: '100%', minHeight: 72 }} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="作废原因会写进履约单轨迹" />
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginTop: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => { setVoidTarget(null); setNotice(''); }}>取消</Button>
              <Button variant="danger" onClick={confirmVoid}>确认作废</Button>
            </div>
          </div>
        </div>
      )}

      {/* 寄存代发 · 后台代登记发货（仅管理后台可用） */}
      {proxyTarget && (
        <div className="category-dialog-overlay" onClick={() => setProxyTarget(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>待登记发货 · {proxyTarget.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.8 }}>
              发货仓 {proxyTarget.warehouseName}（{whCategoryOf(proxyTarget)}） · 由 <strong>{proxyOperatorOf(proxyTarget)}</strong> 拣货发货。
              {proxyTarget.consign ? '合作商已线下拣货发货后' : '已联系外部仓拣货发货后'}，在此登记快递信息即可确认出库并回写履约单；操作人记为 {proxyOperatorOf(proxyTarget)}。
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">快递公司 *</label>
                <select className="filter-select" style={{ width: '100%' }} value={proxyCompany} onChange={(e) => { setProxyCompany(e.target.value); setProxyNotice(''); }}>
                  {LOGISTICS_COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">快递单号 *</label>
                <input className="filter-input mono" style={{ width: '100%' }} value={proxyTracking} onChange={(e) => { setProxyTracking(e.target.value); setProxyNotice(''); }} placeholder="请输入物流单号" />
              </div>
            </div>
            {proxyNotice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{proxyNotice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setProxyTarget(null)}>关闭</Button>
              <Button onClick={submitProxy}>确认出库</Button>
            </div>
          </div>
        </div>
      )}

      {/* 物流跟踪弹窗 */}
      {logView && <LogisticsTrailDialog view={logView} onClose={() => setLogView(null)} />}
    </>
  );
}

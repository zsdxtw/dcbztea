/**
 * 合作商工作台 · 寄存收发
 * 寄存仓的出入库统一管理，所有合作商均可见。页面按方向分为「出库 / 入库」两个列表：
 * - 出库：代发出库（按出库单整单拣货发货给客户并回填物流，回写履约单）、调库出库（管理后台发起调库后，本合作商做调出确认）；
 * - 入库：采购入库（确认采购商品寄存到本合作商寄存仓）、调库入库（确认其他仓库调拨到本合作商寄存仓的收货）。
 * 采购下单、登记发货、退货等采购履约动作仍在「供货订单」处理。
 */
import { useEffect, useMemo, useState } from 'react';
import { PageHead, Pill } from './PartnerUI';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import HScrollBox from '../../components/common/HScrollBox';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../../components/common/DetailDrawer';
import { ZoomImage } from '../../components/common/ZoomImage';
import { getPartnerAuth } from './PartnerLayout';
import { shipOutbound } from '../../utils/outboundFlow';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { productDisplayName, specOfProductName } from '../../utils/productSpec';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import { regionTextOf } from '../../data/regions';
import { teaProducts } from '../../data/teaProducts';
import { WAREHOUSE_CATEGORY_LABELS } from '../../data/warehouses';
import { LogisticsTrailDialog, logisticsViewOf, type LogisticsView } from '../sales/SalesOrderDetail';
import type { ExternalOrder, OutboundDoc, PurchaseDoc, PurchaseShipment, StockBatch, TransferDoc } from '../../types';

type Direction = 'out' | 'in';

/** 出库记录：寄存代发出库单 / 寄存调库调出单 */
type OutRow = { kind: 'dropship'; o: OutboundDoc } | { kind: 'tr-out'; t: TransferDoc };
/** 采购寄存入库发货单 */
type PurInRow = { doc: PurchaseDoc; shipment: PurchaseShipment };
/** 入库记录：采购寄存入库 / 寄存调库调入 */
type InRow = ({ kind: 'pur-in' } & PurInRow) | { kind: 'tr-in'; t: TransferDoc };

type StatusTone = 'green' | 'amber' | 'gray' | 'blue';

/** 出库类型 / 入库类型（列表「类型」筛选；空串为全部） */
const OUT_TYPE_OPTIONS: { key: '' | 'dropship' | 'tr-out'; label: string }[] = [
  { key: '', label: '全部出库类型' },
  { key: 'dropship', label: '代发出库' },
  { key: 'tr-out', label: '调库出库' },
];
const IN_TYPE_OPTIONS: { key: '' | 'pur-in' | 'tr-in'; label: string }[] = [
  { key: '', label: '全部入库类型' },
  { key: 'pur-in', label: '采购入库' },
  { key: 'tr-in', label: '调库入库' },
];
/** 出库状态筛选：待出库（含待调出）/ 已出库（含调拨在途、已完成）/ 已作废 */
const OUT_STATUS_OPTIONS: { key: '' | 'pending' | 'done' | 'void'; label: string }[] = [
  { key: '', label: '全部' },
  { key: 'pending', label: '待出库' },
  { key: 'done', label: '已出库' },
  { key: 'void', label: '已作废' },
];
/** 入库状态筛选：待入库（含调拨待收货）/ 已入库 / 待调出（调拨单尚未从调出仓发出） */
const IN_STATUS_OPTIONS: { key: '' | 'pending' | 'done' | 'wait'; label: string }[] = [
  { key: '', label: '全部' },
  { key: 'pending', label: '待入库' },
  { key: 'done', label: '已入库' },
  { key: 'wait', label: '待调出' },
];

/** 快递公司选项（与合作商销售订单 / 退货保持一致） */
const LOGISTICS_COMPANIES = ['顺丰速运', '京东物流', '德邦物流', '中通快递', '圆通速递', '韵达快递', '邮政EMS'];

/** 物流信息可点击样式（参照销售订单：主色 + 点状下划线，整体点击弹物流跟踪） */
const LOGI_LINK_STYLE = {
  fontSize: 13, color: 'var(--pk-accent)', cursor: 'pointer', whiteSpace: 'nowrap' as const,
  textDecoration: 'underline', textDecorationStyle: 'dotted' as const, textUnderlineOffset: 3,
};

const itemsTextOf = (items: { productName: string; productId: string; qty: number }[]) =>
  items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、');

export default function PartnerConsignInOut() {
  const auth = getPartnerAuth();
  const suppliers = useSupplierStore((s) => s.suppliers);
  const warehouses = useInventoryStore((s) => s.warehouses);
  const batches = useInventoryStore((s) => s.batches);
  const consignAgeDays = useInventoryStore((s) => s.consignAgeDays);
  const outbounds = useInventoryStore((s) => s.outbounds);
  const salesShipments = useInventoryStore((s) => s.salesShipments);
  const transfers = useInventoryStore((s) => s.transfers);
  const docs = usePurchaseStore((s) => s.docs);
  const orders = useOrderFlowStore((s) => s.orders);
  const partner = suppliers.find((s) => s.id === auth?.supplierId) ?? suppliers.find((s) => s.terminal.enabled && s.terminal.username === auth?.username);
  const supplierId = partner?.id ?? '';
  const myWarehouses = useMemo(() => warehouses.filter((w) => w.supplierId === supplierId), [warehouses, supplierId]);
  const myWarehouseIds = useMemo(() => new Set(myWarehouses.map((w) => w.id)), [myWarehouses]);

  /** 页面方向：出库 / 入库（单行切换，类型与状态在列表上方筛选） */
  const [direction, setDirection] = useState<Direction>('out');
  const [typeFilter, setTypeFilter] = useState('');
  /** 状态页签：进入页面 / 切换方向默认选中「待出库」「待入库」 */
  const [statusFilter, setStatusFilter] = useState('pending');
  const [keyword, setKeyword] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  /** 页面顶部操作结果提示 */
  const [pageNotice, setPageNotice] = useState<{ text: string; ok: boolean } | null>(null);
  /** 发货弹窗校验提示 */
  const [dialogNotice, setDialogNotice] = useState('');
  /** 确认寄存入库弹窗校验提示 */
  const [consignNotice, setConsignNotice] = useState('');
  /** 收货确认弹窗校验提示 */
  const [receiveNotice, setReceiveNotice] = useState('');

  const [dropship, setDropship] = useState<OutboundDoc | null>(null);
  const [dropshipDetail, setDropshipDetail] = useState<OutboundDoc | null>(null);
  const [transferDetail, setTransferDetail] = useState<TransferDoc | null>(null);
  /** 物流跟踪弹窗（点击物流公司 / 运单号查看物流进度，参照销售订单） */
  const [logView, setLogView] = useState<LogisticsView | null>(null);
  const [showConsignDetail, setShowConsignDetail] = useState(false);
  const [company, setCompany] = useState('顺丰速运');
  const [tracking, setTracking] = useState('');

  const [consignShipment, setConsignShipment] = useState<PurInRow | null>(null);
  const [consignQty, setConsignQty] = useState<Record<string, string>>({});
  const [consignBatches, setConsignBatches] = useState<Record<string, string>>({});
  const [consignDates, setConsignDates] = useState<Record<string, string>>({});
  const [purchaseDetail, setPurchaseDetail] = useState<PurInRow | null>(null);

  const [receiving, setReceiving] = useState<TransferDoc | null>(null);
  const [receivedQty, setReceivedQty] = useState<Record<string, string>>({});

  /** 寄存代发出库单：自营库存发货选择本合作商寄存仓后推送的出库单 */
  const myDropships = useMemo(
    () => outbounds.filter((o) => o.consign && o.type === 'sales' && myWarehouseIds.has(o.warehouseId)),
    [outbounds, myWarehouseIds],
  );
  /** 寄存调库调出单：从本合作商名下寄存仓调出的调拨单 */
  const myOutTransfers = useMemo(
    () => transfers.filter((t) => myWarehouseIds.has(t.fromWarehouseId)),
    [transfers, myWarehouseIds],
  );
  /** 采购寄存入库：发货去向为寄存、且寄存仓属于本合作商名下合作仓的采购发货单 */
  const myPurIns = useMemo<PurInRow[]>(() => {
    const list: PurInRow[] = [];
    for (const d of docs) {
      for (const s of d.shipments ?? []) {
        if (s.destination !== 'consign' || s.status === 'void') continue;
        if (!s.warehouseId || !myWarehouseIds.has(s.warehouseId)) continue;
        list.push({ doc: d, shipment: s });
      }
    }
    return list.sort((a, b) => b.shipment.createTime.localeCompare(a.shipment.createTime));
  }, [docs, myWarehouseIds]);
  /** 寄存调库入库单：调入仓为本合作商名下寄存仓的调拨单 */
  const myInTransfers = useMemo(
    () => transfers.filter((t) => myWarehouseIds.has(t.toWarehouseId)),
    [transfers, myWarehouseIds],
  );
  /** 寄存明细：仓储 › 寄存库存 中当前合作商名下合作仓的寄存批次 */
  const consignRows = useMemo(
    () => (useInventoryStore.getState().consignStockRows() as (StockBatch & { supplierName: string; age: number; value: number })[])
      .filter((r) => myWarehouseIds.has(r.warehouseId)),
    [batches, warehouses, myWarehouseIds],
  );

  const purInPendingOf = (s: PurchaseShipment) => s.status === 'pending_consign';

  /** 出库记录状态：代发 = 待出库 / 已出库 / 已作废；调库 = 待调出 / 调拨在途 / 已完成 */
  const outStatusOf = (r: OutRow): { key: 'pending' | 'done' | 'in_transit' | 'void'; label: string; tone: StatusTone } => {
    if (r.kind === 'dropship') {
      if (r.o.status === 'done') return { key: 'done', label: '已出库', tone: 'green' };
      if (r.o.status === 'void') return { key: 'void', label: '已作废', tone: 'gray' };
      return { key: 'pending', label: r.o.auto ? '待自营确认出库' : '待出库', tone: 'amber' };
    }
    if (r.t.status === 'done') return { key: 'done', label: '已完成', tone: 'green' };
    if (r.t.status === 'in_transit') return { key: 'in_transit', label: '调拨在途', tone: 'blue' };
    return { key: 'pending', label: '待调出', tone: 'amber' };
  };
  /** 入库记录状态：采购入库 = 待入库 / 已入库；调库入库 = 待收货 / 已入库 / 待调出 */
  const inStatusOf = (r: InRow): { key: 'pending' | 'done' | 'wait'; label: string; tone: StatusTone } => {
    if (r.kind === 'pur-in') {
      return purInPendingOf(r.shipment)
        ? { key: 'pending', label: '待入库', tone: 'amber' }
        : { key: 'done', label: '已入库', tone: 'green' };
    }
    if (r.t.status === 'done') return { key: 'done', label: '已入库', tone: 'green' };
    if (r.t.status === 'in_transit') return { key: 'pending', label: '待收货', tone: 'blue' };
    return { key: 'wait', label: '待调出', tone: 'amber' };
  };

  const outRows = useMemo<OutRow[]>(() => {
    const timeOf = (r: OutRow) => (r.kind === 'dropship' ? r.o.createTime : r.t.createTime);
    return [
      ...myDropships.map((o): OutRow => ({ kind: 'dropship', o })),
      ...myOutTransfers.map((t): OutRow => ({ kind: 'tr-out', t })),
    ].sort((a, b) => timeOf(b).localeCompare(timeOf(a)));
  }, [myDropships, myOutTransfers]);
  const inRows = useMemo<InRow[]>(() => {
    const timeOf = (r: InRow) => (r.kind === 'pur-in' ? r.shipment.createTime : r.t.createTime);
    return [
      ...myPurIns.map((x): InRow => ({ kind: 'pur-in', ...x })),
      ...myInTransfers.map((t): InRow => ({ kind: 'tr-in', t })),
    ].sort((a, b) => timeOf(b).localeCompare(timeOf(a)));
  }, [myPurIns, myInTransfers]);

  /** 出库基础范围（类型 / 寄存仓 / 关键字，不含状态）：状态平铺 TAB 的计数与列表共用 */
  const outBase = useMemo(() => {
    const kw = keyword.trim();
    return outRows.filter((r) => {
      if (typeFilter && r.kind !== typeFilter) return false;
      if (r.kind === 'dropship') {
        if (warehouseFilter && r.o.warehouseId !== warehouseFilter) return false;
        if (kw && !`${r.o.code} ${r.o.orderCode ?? ''} ${r.o.trackingNo ?? ''} ${r.o.logisticsCompany ?? ''} ${itemsTextOf(r.o.items)}`.includes(kw)) return false;
      } else {
        if (warehouseFilter && r.t.fromWarehouseId !== warehouseFilter) return false;
        if (kw && !`${r.t.code} ${r.t.toWarehouseName} ${itemsTextOf(r.t.items)}`.includes(kw)) return false;
      }
      return true;
    });
  }, [outRows, typeFilter, warehouseFilter, keyword]);
  /** 入库基础范围（类型 / 寄存仓 / 关键字，不含状态） */
  const inBase = useMemo(() => {
    const kw = keyword.trim();
    return inRows.filter((r) => {
      if (typeFilter && r.kind !== typeFilter) return false;
      if (r.kind === 'pur-in') {
        if (warehouseFilter && r.shipment.warehouseId !== warehouseFilter) return false;
        if (kw && !`${r.shipment.code} ${r.doc.code} ${r.shipment.warehouseName ?? ''} ${r.shipment.trackingNo ?? ''} ${itemsTextOf(r.shipment.items)}`.includes(kw)) return false;
      } else {
        if (warehouseFilter && r.t.toWarehouseId !== warehouseFilter) return false;
        if (kw && !`${r.t.code} ${r.t.fromWarehouseName} ${itemsTextOf(r.t.items)}`.includes(kw)) return false;
      }
      return true;
    });
  }, [inRows, typeFilter, warehouseFilter, keyword]);
  /** 出库状态计数：调拨在途并入「已出库」 */
  const outStatusCounts = useMemo<Record<string, number>>(() => {
    const c: Record<string, number> = { '': outBase.length, pending: 0, done: 0, void: 0 };
    for (const r of outBase) {
      const k = outStatusOf(r).key;
      const bucket = k === 'in_transit' ? 'done' : k;
      c[bucket] = (c[bucket] ?? 0) + 1;
    }
    return c;
  }, [outBase]);
  const inStatusCounts = useMemo<Record<string, number>>(() => {
    const c: Record<string, number> = { '': inBase.length, pending: 0, done: 0, wait: 0 };
    for (const r of inBase) {
      const k = inStatusOf(r).key;
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [inBase]);
  const outFiltered = useMemo(() => {
    if (!statusFilter) return outBase;
    return outBase.filter((r) => {
      const st = outStatusOf(r).key;
      if (statusFilter === 'pending') return st === 'pending';
      if (statusFilter === 'done') return st === 'done' || st === 'in_transit';
      if (statusFilter === 'void') return st === 'void';
      return true;
    });
  }, [outBase, statusFilter]);
  const inFiltered = useMemo(() => {
    if (!statusFilter) return inBase;
    return inBase.filter((r) => inStatusOf(r).key === statusFilter);
  }, [inBase, statusFilter]);

  useEffect(() => { setPage(1); }, [direction, typeFilter, statusFilter, keyword, warehouseFilter, pageSize]);

  /** 切换出库 / 入库：类型筛选重置，状态默认选中待处理页签（待出库 / 待入库） */
  const switchDirection = (d: Direction) => {
    setDirection(d); setTypeFilter(''); setStatusFilter('pending'); setPage(1);
  };

  if (!partner) {
    return <div className="pk-page"><PageHead eyebrow="合作商终端 · 寄存收发" title="寄存收发" desc="当前登录账号未关联合作商档案。" /></div>;
  }

  const total = direction === 'out' ? outFiltered.length : inFiltered.length;
  const paged = direction === 'out' ? outFiltered.slice((page - 1) * pageSize, page * pageSize) : inFiltered.slice((page - 1) * pageSize, page * pageSize);

  /** 寄存代发关联的履约单（取收货信息与履约单号） */
  const orderOfOutbound = (o: OutboundDoc): ExternalOrder | undefined => (o.orderId ? orders.find((x) => x.id === o.orderId) : undefined);
  const receiverInfoOf = (order?: ExternalOrder) => ({
    receiver: order?.receiver || '—',
    phone: order?.receiverPhone || '—',
    region: order ? regionTextOf(order.customerRegion, order.receiverAddress) : '—',
    address: order?.receiverAddress || '—',
  });
  const fulfillNoOfOutbound = (o: OutboundDoc) => {
    const order = orderOfOutbound(o);
    return order ? fulfillmentNoOf(order.code, order.parentCode) : (o.orderCode ?? '—');
  };

  /** 物流跟踪：点击物流公司 / 运单号弹窗展示物流进度（参照销售订单的物流跟踪弹窗） */
  const openLogistics = (
    pkg: { company: string; tracking: string; status: 'shipped' | 'delivered'; shippedAt?: string; warehouseName?: string },
    dest: { region?: string; address?: string },
  ) => {
    const order = { customerRegion: dest.region ?? '', receiverAddress: dest.address ?? '' } as unknown as ExternalOrder;
    setLogView(logisticsViewOf(order, pkg));
  };
  /** 寄存代发出库单：打开物流跟踪（列表物流列与出库单详情抽屉共用） */
  const openLogisticsOfOutbound = (o: OutboundDoc) => {
    if (!o.logisticsCompany) return;
    const order = orderOfOutbound(o);
    openLogistics(
      { company: o.logisticsCompany, tracking: o.trackingNo || '', status: 'shipped', shippedAt: o.createTime, warehouseName: o.warehouseName },
      { region: order?.customerRegion, address: order?.receiverAddress },
    );
  };
  /** 采购寄存入库发货单：打开物流跟踪（列表物流列与入库单详情抽屉共用） */
  const openLogisticsOfShipment = (s: PurchaseShipment) => {
    if (!s.logisticsCompany) return;
    openLogistics(
      {
        company: s.logisticsCompany,
        tracking: s.trackingNo || '',
        status: s.status === 'pending_consign' ? 'shipped' : 'delivered',
        shippedAt: s.createTime,
        warehouseName: s.warehouseName,
      },
      { address: s.receiverAddress || s.warehouseName || '' },
    );
  };

  /** 寄存代发：弹窗填快递，和后台走同一个出库逻辑并回写履约单 */
  const openDropship = (o: OutboundDoc) => {
    setDropship(o);
    setCompany('顺丰速运'); setTracking(''); setDialogNotice('');
  };
  const submitDropship = () => {
    if (!dropship) return;
    const r = shipOutbound(dropship.id, { logisticsCompany: company, trackingNo: tracking, operator: partner.name });
    if (!r.ok) { setDialogNotice(r.msg); return; }
    setDropship(null); setDialogNotice('');
    setPageNotice({ text: `出库单 ${dropship.code} 已发货，履约单与包裹信息同步更新`, ok: true });
  };

  /** 调出确认：消耗寄存仓可用库存，货源出库并记在途（调入仓收货由对方合作商或管理后台库内作业确认） */
  const confirmTransferOut = (t: TransferDoc) => {
    const r = useInventoryStore.getState().confirmTransferOut(t.id);
    if (!r.ok) { setPageNotice({ text: r.msg, ok: false }); return; }
    setPageNotice({ text: `调拨单 ${t.code} 已调出，货源出库并记在途，等待调入仓 ${t.toWarehouseName} 收货确认`, ok: true });
  };

  /** 打开确认寄存入库弹窗 */
  const openConsign = (doc: PurchaseDoc, shipment: PurchaseShipment) => {
    setConsignShipment({ doc, shipment });
    setConsignQty(Object.fromEntries(shipment.items.map((it) => [it.productId, String(it.qty)])));
    setConsignBatches(Object.fromEntries(shipment.items.map((it) => [it.productId, ''])));
    setConsignDates(Object.fromEntries(shipment.items.map((it) => [it.productId, ''])));
    setConsignNotice('');
  };
  const submitConsign = () => {
    if (!consignShipment) return;
    const { doc, shipment } = consignShipment;
    const r = usePurchaseStore.getState().confirmConsignInbound(doc.id, shipment.id, {
      items: shipment.items.map((it) => ({
        productId: it.productId,
        qty: Number(consignQty[it.productId] ?? it.qty),
        batchNo: consignBatches[it.productId] ?? '',
        productionDate: consignDates[it.productId] || undefined,
      })),
      operator: partner.name,
    });
    if (!r.ok) { setConsignNotice(r.msg); return; }
    setConsignShipment(null); setConsignNotice('');
    setPageNotice({ text: r.msg, ok: true });
  };

  /** 调库入库：收货确认 */
  const openReceive = (t: TransferDoc) => {
    setReceiving(t); setReceiveNotice('');
    setReceivedQty(Object.fromEntries(t.items.map((it) => [it.productId, String(it.qty)])));
  };
  const submitReceive = () => {
    if (!receiving) return;
    const r = useInventoryStore.getState().receiveTransfer(
      receiving.id,
      Object.fromEntries(Object.entries(receivedQty).map(([k, v]) => [k, Number(v)])),
    );
    if (!r.ok) { setReceiveNotice(r.msg); return; }
    setReceiving(null); setReceiveNotice('');
    setPageNotice({ text: `调拨单 ${receiving.code} 已收货，${receiving.toWarehouseName} 库存已增加`, ok: true });
  };

  const emptyText = direction === 'out'
    ? '当前筛选下暂无出库单据（代发出库单由自营库存发货选择本合作商寄存仓后生成；调库出库由管理后台发起调库后生成）'
    : '当前筛选下暂无入库单据（采购入库由「供货订单」登记发货选择「寄存合作仓」后生成；调库入库由其他仓调拨到本合作商寄存仓后生成）';

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="合作商终端 · 寄存收发"
        title="寄存收发"
        desc={<>管理寄存在本合作商合作仓的商品出入库：<strong>出库</strong>包含代发出库（按出库单发货给客户）与调库出库（调出确认，调库由管理后台发起）；<strong>入库</strong>包含采购入库与调库入库的收货确认。可随时查看「寄存明细」了解寄存批次与库龄。采购下单、登记发货、退货在「供货订单」处理。</>}
      />

      {/* 方向切换：出库单 / 入库单合并在同一胶囊内 */}
      <div style={{ marginBottom: 'var(--space-3)' }}>
        <div className="pk-doc-chip pk-dir-switch">
          <div className="pk-dir-options">
            {(['out', 'in'] as const).map((d) => {
              const active = direction === d;
              return (
                <button
                  key={d}
                  data-tab-trigger={active ? true : undefined}
                  onClick={() => switchDirection(d)}
                  className={`pk-dir-opt${active ? ' active' : ''}`}
                >
                  {d === 'out' ? '出库单' : '入库单'}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 状态 TAB 平铺：出库（全部 / 待出库 / 已出库 / 已作废）、入库（全部 / 待入库 / 已入库 / 待调出） */}
      <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
        {direction === 'out'
          ? OUT_STATUS_OPTIONS.map((t) => (
            <button key={t.key || 'all'} className={`tab-card-simple${statusFilter === t.key ? ' active' : ''}`} onClick={() => setStatusFilter(t.key)}>
              {t.label}<span className="tab-card-simple-count">{outStatusCounts[t.key] ?? 0} 单</span>
            </button>
          ))
          : IN_STATUS_OPTIONS.map((t) => (
            <button key={t.key || 'all'} className={`tab-card-simple${statusFilter === t.key ? ' active' : ''}`} onClick={() => setStatusFilter(t.key)}>
              {t.label}<span className="tab-card-simple-count">{inStatusCounts[t.key] ?? 0} 单</span>
            </button>
          ))}
      </div>

      {pageNotice && (
        <div style={{ marginBottom: 'var(--space-3)', padding: '8px 14px', background: pageNotice.ok ? '#E8F5E9' : '#FDECEA', color: pageNotice.ok ? '#01795D' : '#C13A54', borderRadius: 10, fontSize: 13, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ flex: 1 }}>{pageNotice.text}</span>
          <button onClick={() => setPageNotice(null)} style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 14 }}>×</button>
        </div>
      )}

      <div className="pk-panel">
        <div className="pk-panel-head" style={{ flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
          <input
            className="filter-input"
            placeholder={direction === 'out' ? '搜索单据编号、履约单号、快递单号、商品...' : '搜索单据编号、采购单号、快递单号、商品...'}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 260, height: 32, fontSize: 13 }}
          />
          <span style={{ fontSize: 13, color: 'var(--pk-ink2)', fontWeight: 500 }}>{direction === 'out' ? '出库类型' : '入库类型'}：</span>
          <select className="filter-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ height: 32, fontSize: 13 }}>
            {(direction === 'out' ? OUT_TYPE_OPTIONS : IN_TYPE_OPTIONS).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
          <span style={{ fontSize: 13, color: 'var(--pk-ink2)', fontWeight: 500 }}>寄存仓：</span>
          <select className="filter-select" value={warehouseFilter} onChange={(e) => setWarehouseFilter(e.target.value)} style={{ height: 32, fontSize: 13 }}>
            <option value="">全部</option>
            {myWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
            <Button onClick={() => setShowConsignDetail(true)}>寄存明细</Button>
          </div>
        </div>
        <div className="pk-panel-body">
          <div className="pk-table-panel" style={{ margin: 0 }}>
            <HScrollBox className="table-wrapper">
              {direction === 'out' ? (
                <table style={{ minWidth: 1100 }}>
                  <thead>
                    <tr>
                      <th>序号</th><th>出库单号</th><th>出库类型</th><th>寄存仓</th><th>去向</th>
                      <th>商品/数量</th><th>物流/单号</th><th>状态</th><th>创建时间</th><th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(paged as OutRow[]).map((r, idx) => {
                      const st = outStatusOf(r);
                      if (r.kind === 'dropship') {
                        const o = r.o;
                        return (
                          <tr key={o.id}>
                            <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                            <td className="cell-mono-emph">{o.code}</td>
                            <td><Pill tone="green">代发出库</Pill></td>
                            <td style={{ fontSize: 13 }}>{o.warehouseName}</td>
                            <td className="mono" style={{ fontSize: 12 }}>履约单 {fulfillNoOfOutbound(o)}</td>
                            <td style={{ fontSize: 13, maxWidth: 240 }}>{itemsTextOf(o.items)}</td>
                            <td style={{ fontSize: 13 }}>
                              {o.status === 'done' && o.logisticsCompany
                                ? (
                                  <span style={LOGI_LINK_STYLE} title="点击查看物流详情" onClick={() => openLogisticsOfOutbound(o)}>
                                    {o.logisticsCompany}
                                    {o.trackingNo && o.trackingNo !== '—' && <>：<span className="mono">{o.trackingNo}</span></>}
                                  </span>
                                )
                                : <span style={{ color: 'var(--pk-ink3)' }}>—</span>}
                            </td>
                            <td><Pill tone={st.tone}>{st.label}</Pill></td>
                            <td className="cell-muted">{o.createTime}</td>
                            <td>
                              <div className="row-actions">
                                {o.status === 'pending' && (
                                  <Button size="sm" disabled={!!o.auto} title={o.auto ? '到货自动生成，需自营运营确认后才能发货' : undefined} onClick={() => openDropship(o)}>发货</Button>
                                )}
                                <Button size="sm" variant="ghost" onClick={() => setDropshipDetail(o)}>查看</Button>
                              </div>
                            </td>
                          </tr>
                        );
                      }
                      const t = r.t;
                      return (
                        <tr key={t.id}>
                          <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                          <td className="cell-mono-emph">{t.code}</td>
                          <td><Pill tone="blue">调库出库</Pill></td>
                          <td style={{ fontSize: 13 }}>{t.fromWarehouseName}</td>
                          <td style={{ fontSize: 13 }}>{t.toWarehouseName}{warehouses.find((w) => w.id === t.toWarehouseId) ? `（${WAREHOUSE_CATEGORY_LABELS[warehouses.find((w) => w.id === t.toWarehouseId)!.category]}）` : ''}</td>
                          <td style={{ fontSize: 13, maxWidth: 240 }}>{itemsTextOf(t.items)}</td>
                          <td style={{ fontSize: 13, color: 'var(--pk-ink3)' }}>库内调拨，不走快递</td>
                          <td><Pill tone={st.tone}>{st.label}</Pill></td>
                          <td className="cell-muted">{t.createTime}</td>
                          <td>
                            <div className="row-actions">
                              {t.status === 'pending' && <Button size="sm" onClick={() => confirmTransferOut(t)}>调出确认</Button>}
                              <Button size="sm" variant="ghost" onClick={() => setTransferDetail(t)}>查看</Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {total === 0 && (
                      <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>{emptyText}</td></tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <table style={{ minWidth: 1020 }}>
                  <thead>
                    <tr>
                      <th>序号</th><th>单据编号</th><th>入库类型</th><th>寄存仓</th><th>来源</th>
                      <th>商品/数量</th><th>物流/单号</th><th>状态</th><th>创建时间</th><th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(paged as InRow[]).map((r, idx) => {
                      const st = inStatusOf(r);
                      if (r.kind === 'pur-in') {
                        const { doc, shipment } = r;
                        return (
                          <tr key={shipment.id}>
                            <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                            <td className="cell-mono-emph">{shipment.code}</td>
                            <td><Pill tone="green">采购入库</Pill></td>
                            <td style={{ fontSize: 13 }}>{shipment.warehouseName ?? '—'}</td>
                            <td className="mono" style={{ fontSize: 12 }}>采购单 {doc.code}</td>
                            <td style={{ fontSize: 13, maxWidth: 240 }}>{itemsTextOf(shipment.items)}</td>
                            <td style={{ fontSize: 13 }}>
                              {shipment.logisticsCompany
                                ? (
                                  <span style={LOGI_LINK_STYLE} title="点击查看物流详情" onClick={() => openLogisticsOfShipment(shipment)}>
                                    {shipment.logisticsCompany}
                                    {shipment.trackingNo && shipment.trackingNo !== '—' && <>：<span className="mono">{shipment.trackingNo}</span></>}
                                  </span>
                                )
                                : <span style={{ color: 'var(--pk-ink3)' }}>—</span>}
                            </td>
                            <td><Pill tone={st.tone}>{st.label}</Pill></td>
                            <td className="cell-muted">{shipment.createTime}</td>
                            <td>
                              <div className="row-actions">
                                {purInPendingOf(shipment) && <Button size="sm" onClick={() => openConsign(doc, shipment)}>确认入库</Button>}
                                <Button size="sm" variant="ghost" onClick={() => setPurchaseDetail({ doc, shipment })}>查看</Button>
                              </div>
                            </td>
                          </tr>
                        );
                      }
                      const t = r.t;
                      return (
                        <tr key={t.id}>
                          <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                          <td className="cell-mono-emph">{t.code}</td>
                          <td><Pill tone="purple">调库入库</Pill></td>
                          <td style={{ fontSize: 13 }}>{t.toWarehouseName}</td>
                          <td style={{ fontSize: 13 }}>{t.fromWarehouseName}{warehouses.find((w) => w.id === t.fromWarehouseId) ? `（${WAREHOUSE_CATEGORY_LABELS[warehouses.find((w) => w.id === t.fromWarehouseId)!.category]}）` : ''}</td>
                          <td style={{ fontSize: 13, maxWidth: 240 }}>{itemsTextOf(t.items)}</td>
                          <td style={{ fontSize: 13, color: 'var(--pk-ink3)' }}>库内调拨，不走快递</td>
                          <td><Pill tone={st.tone}>{st.label}</Pill></td>
                          <td className="cell-muted">{t.createTime}</td>
                          <td>
                            <div className="row-actions">
                              {t.status === 'in_transit' && <Button size="sm" onClick={() => openReceive(t)}>收货确认</Button>}
                              {t.status === 'pending' && <span style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>待调出仓确认调出</span>}
                              <Button size="sm" variant="ghost" onClick={() => setTransferDetail(t)}>查看</Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {total === 0 && (
                      <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>{emptyText}</td></tr>
                    )}
                  </tbody>
                </table>
              )}
            </HScrollBox>
          </div>
          {total > 0 && (
            <Pagination total={total} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="张单据" />
          )}
        </div>
      </div>
      {/* 寄存代发：填快递后与后台共用出库逻辑，回写履约单 */}
      {dropship && (
        <div className="category-dialog-overlay" onClick={() => setDropship(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 760, maxWidth: '94vw' }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>寄存代发 · {dropship.code}</div>
            <div style={{ fontSize: 12, color: '#9A7A1C', background: '#FFF8E6', border: '1px solid #F0E0B0', borderRadius: 8, padding: '8px 12px', marginBottom: 12, lineHeight: 1.7 }}>
              寄存代发需按出库单<strong>整单一次性发出</strong>，暂不支持部分发货；如本仓库存缺货，请合作商自行备货补齐后一起发货。
            </div>
            <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', marginBottom: 12 }}>
              履约单 {fulfillNoOfOutbound(dropship)} · 寄存仓 {dropship.warehouseName} · {dropship.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}。发货后履约单的已发货数量与包裹同步更新。
            </div>
            {(() => {
              const order = orderOfOutbound(dropship);
              const receiver = receiverInfoOf(order);
              return (
                <div style={{ border: '1px solid var(--color-neutral-200)', borderRadius: 8, padding: '10px 12px', marginBottom: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>收货信息</div>
                  <InfoGrid cols={2}>
                    <InfoItem label="收件人">{receiver.receiver}</InfoItem>
                    <InfoItem label="联系电话" mono>{receiver.phone}</InfoItem>
                    <InfoItem label="收货地区">{receiver.region}</InfoItem>
                    <InfoItem label="详细地址">{receiver.address}</InfoItem>
                  </InfoGrid>
                </div>
              );
            })()}
            {(() => {
              const inv = useInventoryStore.getState();
              const ownReservedOf = (productId: string) => inv.reservations
                .filter((r) => r.outboundId === dropship.id && r.status === 'active' && r.productId === productId)
                .reduce((s, r) => s + r.qty, 0);
              const rows = dropship.items.map((it) => {
                const prod = teaProducts.find((x) => x.id === it.productId) ?? teaProducts.find((x) => x.name === it.productName);
                const usable = batches
                  .filter((b) => b.warehouseId === dropship.warehouseId && b.productId === it.productId && b.qty > 0)
                  .reduce((s, b) => s + Math.max(0, b.qty - b.unavailable - b.reserved), 0) + ownReservedOf(it.productId);
                return {
                  productId: it.productId,
                  name: productDisplayName(it.productName, it.productId),
                  spec: specOfProductName(it.productName, (prod as { spec?: string } | undefined)?.spec),
                  img: prod?.mainImages?.[0],
                  need: it.qty,
                  usable,
                };
              });
              const short = rows.some((r) => r.usable < r.need);
              return (
                <>
                  <table className="detail-inline-table" style={{ marginBottom: 12 }}>
                    <thead>
                      <tr>
                        <th style={{ width: 44 }}>序号</th>
                        <th style={{ width: 56 }}>图片</th>
                        <th>商品</th>
                        <th style={{ width: 130 }}>规格</th>
                        <th style={{ width: 70 }}>数量</th>
                        <th style={{ width: 110 }}>寄存可用</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={r.productId}>
                          <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                          <td>
                            {r.img
                              ? <ZoomImage src={r.img} alt={r.name} size={28} />
                              : <span title="无图" style={{ display: 'inline-block', width: 28, height: 28, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                          </td>
                          <td style={{ fontWeight: 500 }}>{r.name}</td>
                          <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{r.spec || '—'}</td>
                          <td className="mono">{r.need}</td>
                          <td className="mono" style={{ color: r.usable < r.need ? '#C13A54' : '#1E7A4B', fontWeight: 600 }}>
                            {r.usable}{r.usable < r.need ? `（缺 ${r.need - r.usable}）` : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {short && (
                    <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>
                      本仓寄存库存不足，无法整单发出。请先自行备货补齐库存后再发货（寄存代发不支持部分发货）。
                    </div>
                  )}
                </>
              );
            })()}
            <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">快递公司 *</label>
                <select className="filter-select" style={{ width: '100%' }} value={company} onChange={(e) => setCompany(e.target.value)}>
                  {LOGISTICS_COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}><label className="drawer-label">快递单号 *</label><input className="filter-input mono" style={{ width: '100%' }} value={tracking} onChange={(e) => setTracking(e.target.value)} /></div>
            </div>
            {dialogNotice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>{dialogNotice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <Button variant="ghost" onClick={() => setDropship(null)}>关闭</Button>
              <Button onClick={submitDropship}>确认发货</Button>
            </div>
          </div>
        </div>
      )}

      {/* 确认寄存入库：采购商品寄存到本合作商合作仓 */}
      {consignShipment && (
        <div className="category-dialog-overlay" onClick={() => setConsignShipment(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 640, maxWidth: '94vw' }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 6 }}>确认寄存入库 · {consignShipment.shipment.code}</div>
            <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', marginBottom: 12 }}>
              寄存仓：{consignShipment.shipment.warehouseName ?? '—'} · 采购单 {consignShipment.doc.code}。实存数量不能超过发货数量；批次号按实物填写，确认后寄存库存增加。
            </div>
            {consignShipment.shipment.items.map((it) => (
              <div key={it.productId} style={{ display: 'grid', gridTemplateColumns: '1fr 110px 140px 150px', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 13 }}>{productDisplayName(it.productName, it.productId)}<span style={{ marginLeft: 6, fontSize: 12, color: 'var(--color-neutral-400)' }}>发货 {it.qty}</span></span>
                <input className="filter-input mono" type="number" min={0} max={it.qty} title="实存数量" value={consignQty[it.productId] ?? ''} onChange={(e) => setConsignQty((m) => ({ ...m, [it.productId]: e.target.value }))} />
                <input className="filter-input mono" placeholder="批次号 *" value={consignBatches[it.productId] ?? ''} onChange={(e) => setConsignBatches((m) => ({ ...m, [it.productId]: e.target.value }))} />
                <input className="filter-input" type="date" title="生产日期" value={consignDates[it.productId] ?? ''} onChange={(e) => setConsignDates((m) => ({ ...m, [it.productId]: e.target.value }))} />
              </div>
            ))}
            {consignNotice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>{consignNotice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setConsignShipment(null)}>关闭</Button>
              <Button onClick={submitConsign}>确认寄存入库</Button>
            </div>
          </div>
        </div>
      )}

      {/* 调库入库：收货确认 */}
      {receiving && (
        <div className="category-dialog-overlay" onClick={() => setReceiving(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 560, maxWidth: '94vw' }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 6 }}>收货确认 · {receiving.code}</div>
            <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', marginBottom: 12 }}>
              调出仓：{receiving.fromWarehouseName} · 入库仓：{receiving.toWarehouseName}。确认收货后库存增加；短少的数量留在调拨在途，查明原因后用其他出入库调整。
            </div>
            {receiving.items.map((it) => (
              <div key={it.productId} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                <span style={{ flex: 1, fontSize: 13 }}>{productDisplayName(it.productName, it.productId)}</span>
                <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>应调 {it.qty}</span>
                <input className="filter-input mono" style={{ width: 100 }} type="number" min={0} max={it.qty} value={receivedQty[it.productId] ?? ''} onChange={(e) => setReceivedQty((m) => ({ ...m, [it.productId]: e.target.value }))} />
              </div>
            ))}
            {receiveNotice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 8, fontSize: 13, marginBottom: 8 }}>{receiveNotice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setReceiving(null)}>取消</Button>
              <Button onClick={submitReceive}>确认收货</Button>
            </div>
          </div>
        </div>
      )}

      {/* 寄存明细抽屉：仓储 › 寄存库存，仅当前合作商名下合作仓 */}
      {showConsignDetail && (() => {
        const totalQty = consignRows.reduce((s, r) => s + r.qty, 0);
        const totalAvail = consignRows.reduce((s, r) => s + Math.max(0, r.qty - r.reserved - r.unavailable), 0);
        const aging = consignRows.filter((r) => r.age > consignAgeDays);
        return (
          <DetailDrawer
            open
            onClose={() => setShowConsignDetail(false)}
            badge="寄"
            title="寄存明细"
            subtitle={`${partner.name} 名下寄存仓 · 与「仓储 › 寄存库存」同源`}
            hideFooter
            footer={<Button variant="ghost" onClick={() => setShowConsignDetail(false)}>关闭</Button>}
          >
            <DrawerSection title="寄存汇总">
              <InfoGrid cols={4}>
                <InfoItem label="合作商" span={2}>{partner.name}</InfoItem>
                <InfoItem label="批次数" mono>{consignRows.length}</InfoItem>
                <InfoItem label="寄存总量" mono>{totalQty} 件</InfoItem>
                <InfoItem label="可用量" mono>{totalAvail} 件</InfoItem>
                {aging.length > 0 && (
                  <InfoItem label="库龄预警" span={4} valueStyle={{ color: '#C13A54' }}>
                    超过 {consignAgeDays} 天：{aging.length} 个批次（{aging.reduce((s, r) => s + r.qty, 0)} 件）
                  </InfoItem>
                )}
              </InfoGrid>
            </DrawerSection>
            <DrawerSection title={`寄存批次（${consignRows.length} 个）`}>
              <div className="pk-table-panel" style={{ margin: 0 }}>
                <HScrollBox className="table-wrapper">
                  <table>
                    <thead>
                      <tr><th>序号</th><th>寄存仓</th><th>图片</th><th>商品</th><th>规格</th><th>批次号</th><th>数量</th><th>可用 / 预留</th><th>入库日期</th><th>库龄</th></tr>
                    </thead>
                    <tbody>
                      {consignRows.map((r, idx) => {
                        const prod = teaProducts.find((x) => x.id === r.productId) ?? teaProducts.find((x) => x.name === r.productName);
                        return (
                          <tr key={r.id}>
                            <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{idx + 1}</td>
                            <td style={{ fontSize: 13 }}>{r.warehouseName}</td>
                            <td>
                              {prod?.mainImages?.[0]
                                ? <ZoomImage src={prod.mainImages[0]} alt={r.productName} size={28} />
                                : <span style={{ display: 'inline-block', width: 28, height: 28, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                            </td>
                            <td style={{ fontSize: 13 }}>{productDisplayName(r.productName, r.productId)}</td>
                            <td style={{ fontSize: 13, color: 'var(--pk-ink3)' }}>{specOfProductName(r.productName, (prod as { spec?: string } | undefined)?.spec) || '—'}</td>
                            <td className="mono">{r.batchNo}</td>
                            <td className="mono" style={{ fontWeight: 600 }}>{r.qty}</td>
                            <td className="mono">{Math.max(0, r.qty - r.reserved - r.unavailable)} / {r.reserved}</td>
                            <td className="mono" style={{ fontSize: 12 }}>{r.inboundTime.slice(0, 10)}</td>
                            <td className="mono" style={{ color: r.age > consignAgeDays ? '#C13A54' : r.age > consignAgeDays / 2 ? '#B26A00' : '#01795D' }}>{r.age} 天</td>
                          </tr>
                        );
                      })}
                      {consignRows.length === 0 && (
                        <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>暂无寄存库存。淡茶半盏的寄存入库确认后出现在这里。</td></tr>
                      )}
                    </tbody>
                  </table>
                </HScrollBox>
              </div>
            </DrawerSection>
          </DetailDrawer>
        );
      })()}

      {/* 寄存代发出库单详情抽屉（参照仓储 › 销售出库详情） */}
      {dropshipDetail && (() => {
        const o = dropshipDetail;
        const order = orderOfOutbound(o);
        const receiver = receiverInfoOf(order);
        const fulfillNo = fulfillNoOfOutbound(o);
        const ship = salesShipments.find((x) => x.outboundCode === o.code);
        const totalQty = o.items.reduce((s, it) => s + it.qty, 0);
        return (
          <DetailDrawer
            open
            onClose={() => setDropshipDetail(null)}
            badge="CK"
            title={o.code}
            statusTag={<Pill tone={o.status === 'done' ? 'green' : o.status === 'void' ? 'gray' : 'amber'}>{o.status === 'done' ? '已出库' : o.status === 'void' ? '已作废' : o.auto ? '待自营确认出库' : '待发货'}</Pill>}
            subtitle={`寄存代发 · 寄存仓 ${o.warehouseName} · 履约单 ${fulfillNo}`}
            hideFooter
            footer={<Button variant="ghost" onClick={() => setDropshipDetail(null)}>关闭</Button>}
          >
            <DrawerSection title="收货信息">
              <InfoGrid cols={4}>
                <InfoItem label="收件人">{receiver.receiver}</InfoItem>
                <InfoItem label="联系电话" mono>{receiver.phone}</InfoItem>
                <InfoItem label="客户" span={2}>{order?.customerName ?? o.customerName ?? '—'}</InfoItem>
                <InfoItem label="收货地区">{receiver.region}</InfoItem>
                <InfoItem label="详细地址" span={3}>{receiver.address}</InfoItem>
              </InfoGrid>
            </DrawerSection>

            <DrawerSection title="单据信息">
              <InfoGrid cols={4}>
                <InfoItem label="出库单号" mono>{o.code}</InfoItem>
                <InfoItem label="销售履约单" mono>{fulfillNo}</InfoItem>
                <InfoItem label="出库类型">寄存代发（合作仓代发）</InfoItem>
                <InfoItem label="寄存仓">{o.warehouseName}</InfoItem>
                <InfoItem label="创建时间" mono>{o.createTime}</InfoItem>
                <InfoItem label="操作人">{o.operator || '—'}</InfoItem>
                {o.shortReason && <InfoItem label="短拣原因" span={2} valueStyle={{ color: '#C13A54' }}>{o.shortReason}</InfoItem>}
                {o.voidReason && <InfoItem label="作废原因" span={2} valueStyle={{ color: '#C13A54' }}>{o.voidReason}</InfoItem>}
              </InfoGrid>
            </DrawerSection>

            <DrawerSection title={`商品明细（${o.items.length} 种 · ${totalQty} 件）`}>
              <table className="detail-inline-table">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>序号</th>
                    <th style={{ width: 56 }}>图片</th>
                    <th>商品名称</th>
                    <th style={{ width: 130 }}>规格</th>
                    <th style={{ width: 80 }}>数量</th>
                    <th style={{ width: 150 }}>批次</th>
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((it, i) => {
                    const prod = teaProducts.find((x) => x.id === it.productId) ?? teaProducts.find((x) => x.name === it.productName);
                    return (
                      <tr key={i}>
                        <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                        <td>
                          {prod?.mainImages?.[0]
                            ? <ZoomImage src={prod.mainImages[0]} alt={it.productName} size={28} />
                            : <span style={{ display: 'inline-block', width: 28, height: 28, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                        </td>
                        <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                        <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{specOfProductName(it.productName, (prod as { spec?: string } | undefined)?.spec) || '—'}</td>
                        <td className="mono">{it.qty}</td>
                        <td className="mono" style={{ fontSize: 'var(--text-sm)' }}>{it.batchNo ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DrawerSection>

            <DrawerSection title="物流信息">
              {o.status === 'done' && o.logisticsCompany ? (
                <InfoGrid cols={4}>
                  <InfoItem label="快递公司">{o.logisticsCompany}</InfoItem>
                  <InfoItem label="快递单号" mono>
                    {o.trackingNo
                      ? <span style={LOGI_LINK_STYLE} title="点击查看物流详情" onClick={() => openLogisticsOfOutbound(o)}>{o.trackingNo}</span>
                      : '—'}
                  </InfoItem>
                  <InfoItem label="包裹标识" mono>{ship?.code ?? `PKG-${o.code}`}</InfoItem>
                  <InfoItem label="出库时间" mono>{ship?.time ?? o.createTime}</InfoItem>
                </InfoGrid>
              ) : o.status === 'void' ? (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>出库单已作废，无物流信息。</div>
              ) : (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>尚未发货。点击「发货」填写快递公司与单号后，同步回写履约单的已发货数量与包裹信息。</div>
              )}
            </DrawerSection>
          </DetailDrawer>
        );
      })()}

      {/* 采购寄存入库详情抽屉 */}
      {purchaseDetail && (() => {
        const { doc, shipment } = purchaseDetail;
        const pending = purInPendingOf(shipment);
        const totalQty = shipment.items.reduce((s, it) => s + it.qty, 0);
        return (
          <DetailDrawer
            open
            onClose={() => setPurchaseDetail(null)}
            badge="RK"
            title={shipment.code}
            statusTag={<Pill tone={pending ? 'amber' : 'green'}>{pending ? '待寄存入库' : '已入库'}</Pill>}
            subtitle={`采购寄存入库 · 寄存仓 ${shipment.warehouseName ?? '—'} · 采购单 ${doc.code}`}
            hideFooter
            footer={<Button variant="ghost" onClick={() => setPurchaseDetail(null)}>关闭</Button>}
          >
            <DrawerSection title="入库信息">
              <InfoGrid cols={4}>
                <InfoItem label="发货单号" mono>{shipment.code}</InfoItem>
                <InfoItem label="采购单号" mono>{doc.code}</InfoItem>
                <InfoItem label="供货方">{doc.supplierName || '—'}</InfoItem>
                <InfoItem label="寄存仓">{shipment.warehouseName || '—'}</InfoItem>
                <InfoItem label="状态">{pending ? '待寄存入库' : '已入库'}</InfoItem>
                <InfoItem label="入库单号" mono>{shipment.inboundCode || '—'}</InfoItem>
                <InfoItem label="发货时间" mono>{shipment.createTime}</InfoItem>
                <InfoItem label="物流">
                  {shipment.logisticsCompany
                    ? (
                      <span style={LOGI_LINK_STYLE} title="点击查看物流详情" onClick={() => openLogisticsOfShipment(shipment)}>
                        {shipment.logisticsCompany}
                        {shipment.trackingNo && shipment.trackingNo !== '—' && <>：<span className="mono">{shipment.trackingNo}</span></>}
                      </span>
                    )
                    : '—'}
                </InfoItem>
                {shipment.autoOutboundCode && <InfoItem label="自动生成的出库单" mono span={2}>{shipment.autoOutboundCode}</InfoItem>}
              </InfoGrid>
            </DrawerSection>

            <DrawerSection title={`商品明细（${shipment.items.length} 种 · ${totalQty} 件）`}>
              <table className="detail-inline-table">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>序号</th>
                    <th style={{ width: 56 }}>图片</th>
                    <th>商品名称</th>
                    <th style={{ width: 130 }}>规格</th>
                    <th style={{ width: 90 }}>发货数量</th>
                    <th style={{ width: 90 }}>实收数量</th>
                    <th style={{ width: 130 }}>批次</th>
                  </tr>
                </thead>
                <tbody>
                  {shipment.items.map((it, i) => {
                    const prod = teaProducts.find((x) => x.id === it.productId) ?? teaProducts.find((x) => x.name === it.productName);
                    const received = it.signedQty ?? it.arrivalQty;
                    return (
                      <tr key={i}>
                        <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                        <td>
                          {prod?.mainImages?.[0]
                            ? <ZoomImage src={prod.mainImages[0]} alt={it.productName} size={28} />
                            : <span style={{ display: 'inline-block', width: 28, height: 28, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                        </td>
                        <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                        <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{it.spec || specOfProductName(it.productName, (prod as { spec?: string } | undefined)?.spec) || '—'}</td>
                        <td className="mono">{it.qty}</td>
                        <td className="mono" style={{ color: received !== undefined && received < it.qty ? '#C13A54' : undefined }}>{received ?? '—'}</td>
                        <td className="mono" style={{ fontSize: 'var(--text-sm)' }}>{it.batchNo || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DrawerSection>

            <DrawerSection title="说明">
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.8 }}>
                采购到货寄存入库确认后，寄存库存增加并记入库存流水；若采购分配行勾选「寄存并代发」，入库确认会自动为履约单预留并生成待出库单，随后可在「寄存收发 › 出库」按出库单发货。
              </div>
            </DrawerSection>
          </DetailDrawer>
        );
      })()}

      {/* 寄存调库调拨单详情抽屉（调出 / 调入共用） */}
      {transferDetail && (() => {
        const t = transferDetail;
        const isOutbound = myWarehouseIds.has(t.fromWarehouseId);
        const isInbound = myWarehouseIds.has(t.toWarehouseId);
        const toWh = warehouses.find((w) => w.id === t.toWarehouseId);
        const totalQty = t.items.reduce((s, it) => s + it.qty, 0);
        const receivedTotal = t.items.reduce((s, it) => s + (it.receivedQty ?? 0), 0);
        return (
          <DetailDrawer
            open
            onClose={() => setTransferDetail(null)}
            badge="DB"
            title={t.code}
            statusTag={<Pill tone={t.status === 'done' ? 'green' : t.status === 'in_transit' ? 'blue' : 'amber'}>{t.status === 'done' ? '已完成' : t.status === 'in_transit' ? (isOutbound ? '在途' : '待收货') : '待调出'}</Pill>}
            subtitle={`寄存调库 · ${isOutbound ? '调出' : '调入'} · ${t.fromWarehouseName} → ${t.toWarehouseName}`}
            hideFooter
            footer={<Button variant="ghost" onClick={() => setTransferDetail(null)}>关闭</Button>}
          >
            <DrawerSection title="调拨信息">
              <InfoGrid cols={4}>
                <InfoItem label="调拨单号" mono>{t.code}</InfoItem>
                <InfoItem label="业务类型">寄存调库（库内作业）</InfoItem>
                <InfoItem label="调出仓">{t.fromWarehouseName}{myWarehouseIds.has(t.fromWarehouseId) ? '（寄存仓）' : ''}</InfoItem>
                <InfoItem label="调入仓">{t.toWarehouseName}{toWh ? `（${WAREHOUSE_CATEGORY_LABELS[toWh.category]}）` : ''}</InfoItem>
                <InfoItem label="创建时间" mono>{t.createTime}</InfoItem>
                <InfoItem label="收货时间" mono>{t.receiveTime ?? '—'}</InfoItem>
                {t.status === 'done' && <InfoItem label="实收合计" mono>{receivedTotal} 件</InfoItem>}
              </InfoGrid>
            </DrawerSection>

            <DrawerSection title={`商品明细（${t.items.length} 种 · ${totalQty} 件）`}>
              <table className="detail-inline-table">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>序号</th>
                    <th style={{ width: 56 }}>图片</th>
                    <th>商品名称</th>
                    <th style={{ width: 130 }}>规格</th>
                    <th style={{ width: 90 }}>调拨数量</th>
                    <th style={{ width: 90 }}>实收数量</th>
                  </tr>
                </thead>
                <tbody>
                  {t.items.map((it, i) => {
                    const prod = teaProducts.find((x) => x.id === it.productId) ?? teaProducts.find((x) => x.name === it.productName);
                    return (
                      <tr key={i}>
                        <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                        <td>
                          {prod?.mainImages?.[0]
                            ? <ZoomImage src={prod.mainImages[0]} alt={it.productName} size={28} />
                            : <span style={{ display: 'inline-block', width: 28, height: 28, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                        </td>
                        <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                        <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{specOfProductName(it.productName, (prod as { spec?: string } | undefined)?.spec) || '—'}</td>
                        <td className="mono">{it.qty}</td>
                        <td className="mono" style={{ color: it.receivedQty !== undefined && it.receivedQty < it.qty ? '#C13A54' : undefined }}>{it.receivedQty ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DrawerSection>

            <DrawerSection title="作业说明">
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.8 }}>
                库内调拨不走快递：调出仓在「寄存收发 › 出库」点击「调出确认」后，货源从寄存仓出库并记在途；调入仓为合作商寄存仓时，在「寄存收发 › 入库」点击「收货确认」，调入淡茶自有仓时在管理后台「仓储 › 库内作业 › 库存调拨」收货确认，收货后库存增加，短少数量留在在途。
                {isOutbound && !isInbound && t.status === 'pending' ? ' 当前调拨单待调出确认。' : ''}
                {isInbound && t.status === 'in_transit' ? ' 当前调拨单在途，可点击「收货确认」确认入库。' : ''}
              </div>
            </DrawerSection>
          </DetailDrawer>
        );
      })()}

      {/* 物流跟踪弹窗：点击出库 / 入库列表的物流公司或运单号打开 */}
      {logView && <LogisticsTrailDialog view={logView} onClose={() => setLogView(null)} />}
    </div>
  );
}

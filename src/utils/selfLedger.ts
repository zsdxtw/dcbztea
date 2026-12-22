/**
 * 自营订单商品数量账（自营发货 / 以销定采共用口径）
 *
 * 每个商品一行，四个数量互斥且可累加回订单数量：
 * - 已发货：已完成销售出库（出库单 done → 写入自营包裹）+ 采购直发已登记发货（计入需求的部分）+ 历史包裹
 * - 待出库：已提交出库发货、仓库尚未出库的销售出库单（含到货自动预留生成的出库单）
 * - 采购中：待下单 / 部分转单采购申请的剩余数量 + 采购单「计入需求且未到货、未发」的数量；
 *   尾货（不计入需求）不计入采购中
 * - 待安排：订单数量 − 已发货 − 待出库 − 采购中（入库到货后回到本段）
 */
import type { ExternalOrder, OutboundDoc, PurchaseApplication, PurchaseDoc, PurchaseDocItem, PurchaseShipment } from '../types';

export interface LedgerLine {
  productId: string;
  productName: string;
  ordered: number;
  shipped: number;
  pendingOutbound: number;
  purchasing: number;
  /** 待安排（订单数量 − 其余三段） */
  allocatable: number;
  /** 入库采购已到仓、待自营再次出库发货的数量 */
  arrivedPending: number;
}

export interface SelfLedger {
  lines: LedgerLine[];
  byProduct: Record<string, LedgerLine>;
  ordered: number;
  shipped: number;
  pendingOutbound: number;
  purchasing: number;
  allocatable: number;
  /** 是否存在入库采购到仓待出库 */
  hasArrivedPending: boolean;
}

const emptyLine = (productId: string, productName: string, ordered: number): LedgerLine => ({
  productId, productName, ordered, shipped: 0, pendingOutbound: 0, purchasing: 0, allocatable: ordered, arrivedPending: 0,
});

/** 采购单行「计入需求」的数量（无计划分配的旧单按申请数量，超出部分为尾货） */
export const countedQtyOf = (it: PurchaseDocItem): number =>
  it.allocations?.length ? it.allocations.filter((a) => a.counted).reduce((s, a) => s + a.qty, 0)
    : Math.min(it.quantity, it.requestedQty && it.requestedQty > 0 ? it.requestedQty : it.quantity);

/** 发货单行是否计入需求（旧单未标记时按计入处理） */
const lineCounted = (x: { counted?: boolean }) => x.counted !== false;

export function buildSelfLedger(args: {
  order: ExternalOrder;
  outbounds: OutboundDoc[];
  applications: PurchaseApplication[];
  docs: PurchaseDoc[];
}): SelfLedger {
  const { order, outbounds, applications, docs } = args;
  const lineMap = new Map<string, LedgerLine>();
  for (const it of order.items) {
    lineMap.set(it.productId, emptyLine(it.productId, it.productName, it.quantity));
  }
  const lineOf = (productId: string, productName: string) => {
    if (!lineMap.has(productId)) lineMap.set(productId, emptyLine(productId, productName, 0));
    return lineMap.get(productId)!;
  };

  /* 已发货：自营包裹（出库完成写入）+ 历史手工发货包裹 */
  for (const pkg of order.selfShipments ?? []) {
    for (const it of pkg.items) lineOf(it.productId, it.productName).shipped += it.qty;
  }

  /* 待出库：未完成的销售出库单 */
  for (const ob of outbounds) {
    if (ob.orderId !== order.id || ob.status !== 'pending') continue;
    for (const it of ob.items) lineOf(it.productId, it.productName).pendingOutbound += it.qty;
  }

  /* 采购中：待下单 / 部分转单的采购申请（已取消的不计） */
  for (const app of applications) {
    if (app.orderId !== order.id || (app.status !== 'pending' && app.status !== 'partial')) continue;
    for (const it of app.items) lineOf(it.productId, it.productName).purchasing += it.qty;
  }

  /* 采购中：采购单计入需求且未完成的部分
     - 直发：已登记发货且计入需求的数量计入已发货，未发的计入采购中
     - 入自有仓 / 寄存：已到货（合格 / 实存）且计入需求的数量退出采购中（回到待安排，或已被自动预留计入待出库） */
  for (const doc of docs) {
    if (doc.status === 'cancelled' || doc.confirmStatus === 'rejected' || doc.confirmStatus === 'cancelled') continue;
    if (doc.childOrderId !== order.id && doc.orderId !== order.id) continue;
    for (const it of doc.items) {
      const line = lineOf(it.productId, it.productName);
      const counted = countedQtyOf(it);
      let directShipped = 0;
      let arrived = 0;
      for (const sh of doc.shipments ?? []) {
        if (sh.status === 'void') continue;
        for (const x of sh.items) {
          if (x.productId !== it.productId || !lineCounted(x)) continue;
          if (sh.destination === 'customer') directShipped += x.qty;
          else if (sh.destination === 'own_warehouse') arrived += x.qualifiedQty ?? 0;
          else arrived += x.signedQty ?? 0;
        }
      }
      line.shipped += directShipped;
      line.arrivedPending += arrived;
      line.purchasing += Math.max(0, counted - directShipped - arrived);
    }
  }

  const lines = [...lineMap.values()].map((l) => ({
    ...l,
    allocatable: Math.max(0, l.ordered - l.shipped - l.pendingOutbound - l.purchasing),
  }));

  const total = (key: 'ordered' | 'shipped' | 'pendingOutbound' | 'purchasing' | 'allocatable') =>
    lines.reduce((s, l) => s + l[key], 0);

  return {
    lines,
    byProduct: Object.fromEntries(lines.map((l) => [l.productId, l])),
    ordered: total('ordered'),
    shipped: total('shipped'),
    pendingOutbound: total('pendingOutbound'),
    purchasing: total('purchasing'),
    allocatable: total('allocatable'),
    hasArrivedPending: lines.some((l) => l.arrivedPending > 0),
  };
}

/** 履约单下到货自动生成、尚未经自营确认的出库单 */
export function pendingConfirmOutbounds(outbounds: OutboundDoc[], orderId: string): OutboundDoc[] {
  return outbounds.filter((o) => o.orderId === orderId && o.status === 'pending' && o.auto);
}

/** 采购单中寄存并代发、尚未到货的数量（提示自营关注代发进度） */
export function dropshipPendingQty(docs: PurchaseDoc[], orderId: string): number {
  let qty = 0;
  for (const doc of docs) {
    if (doc.orderId !== orderId && doc.childOrderId !== orderId) continue;
    for (const it of doc.items) {
      for (const a of it.allocations ?? []) {
        if (!a.consignDropship) continue;
        const shipped: number = (doc.shipments ?? []).reduce((s, sh: PurchaseShipment) => s + (sh.status === 'void' ? 0
          : sh.items.filter((x) => x.productId === it.productId && x.allocationId === a.id && !(sh.destination === 'consign' && sh.status === 'pending_accept')).reduce((b, x) => b + x.qty, 0)), 0);
        qty += Math.max(0, a.qty - shipped);
      }
    }
  }
  return qty;
}

/**
 * 自营订单商品数量账（自营发货 / 以销定采共用口径）
 *
 * 每个商品一行，四个数量互斥且可累加回订单数量：
 * - 已发货：已完成销售出库（出库单 done → 写入自营包裹）+ 采购直发已登记发货 + 历史包裹
 * - 待出库：已提交出库发货、仓库尚未出库的销售出库单
 * - 采购中：待下单采购申请 + 采购单未到货（入库采购）/ 未发货（直发采购）的数量
 * - 可安排：订单数量 − 已发货 − 待出库 − 采购中
 */
import type { ExternalOrder, OutboundDoc, PurchaseApplication, PurchaseDoc } from '../types';

export interface LedgerLine {
  productId: string;
  productName: string;
  ordered: number;
  shipped: number;
  pendingOutbound: number;
  purchasing: number;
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

  /* 采购中：待下单采购申请 */
  for (const app of applications) {
    if (app.orderId !== order.id || app.status !== 'pending') continue;
    for (const it of app.items) lineOf(it.productId, it.productName).purchasing += it.qty;
  }

  /* 采购中：已生成采购单未完成部分；直发已发货计入已发货，入库到仓计入到货待出库 */
  for (const doc of docs) {
    if (doc.status === 'cancelled') continue;
    if (doc.childOrderId !== order.id && doc.orderId !== order.id) continue;
    const direct = doc.deliveryMode === 'direct';
    for (const it of doc.items) {
      const line = lineOf(it.productId, it.productName);
      if (direct) {
        line.shipped += it.shippedQty ?? 0;
        line.purchasing += Math.max(0, it.quantity - (it.shippedQty ?? 0));
      } else {
        const arrived = (it.qualifiedQty ?? 0) + (it.signedQty ?? 0);
        line.arrivedPending += arrived;
        line.purchasing += Math.max(0, it.quantity - arrived);
      }
    }
  }

  const lines = [...lineMap.values()].map((l) => ({
    ...l,
    /* 入库到货部分不再计入采购中，自动回到可安排（货已在仓，等自营再次出库发货） */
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

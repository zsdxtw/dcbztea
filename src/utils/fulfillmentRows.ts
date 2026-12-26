/**
 * 履约单行模型（管理后台履约单履约 / 合作商工作台订单 / 自营订单三端共用）
 *
 * 唯一索引：销售履约单号（一履约单一行，不再按发货单拆行）。
 * - 履约单 : 发货记录 = 1 : 0..1；履约单 : 包裹 = 1 : N（同一次发货多包裹共享内部 shipmentId）；
 * - 部分发货按方案 A 拆为新的履约单（同 m 下个 n），因此每张履约单仍只对应一行；
 * - 对外不展示发货单号，包裹号仅作内部物流子记录标识；
 * - 已取消 / 已退货的履约单各只保留一条对应状态的记录。
 */
import type { ExternalOrder, FulfillmentStage, OutboundDoc, PartnerReturn, PurchaseApplication, PurchaseDoc } from '../types';
import { packagesOf, type PackageRow } from './shipmentProgress';
import { fulfillmentNoOf } from './orderCodes';
import { buildSelfLedger } from './selfLedger';

/**
 * 行状态（一履约单一个阶段，拆单保证不混阶段）：
 * - 自营：待处理 / 采购中 / 待出库 / 运输中 / 已妥投 / 已确收 / 已取消 / 已退货（不设待接单）
 * - 合作商：待接单 / 已接单 / 运输中 / 已妥投 / 已确收 / 已取消 / 已退货
 */
export type FulfillRowStatus =
  | 'pending_accept' | 'accepted'
  | 'pending_handle' | 'purchasing' | 'pending_outbound'
  | 'shipped' | 'delivered' | 'confirmed' | 'cancelled' | 'returned';

/** 自营状态派生上下文：传入时按采购申请 / 出库单 / 采购单实时派生「采购中 / 待出库」 */
export interface FulfillStageCtx {
  applications?: PurchaseApplication[];
  outbounds?: OutboundDoc[];
}

/** 判断履约单是否已退货所需的退货单字段 */
export type ReturnRef = Pick<PartnerReturn, 'sourceOrderId' | 'sourceOrderCode' | 'status'>;

/**
 * 履约单是否已退货：按履约单 id / 履约单编号 / 母销售单编号关联退货单（历史退货单可能只记母单号）；
 * 已拒绝的退货单不计。
 */
export const isReturnedOrder = (order: ExternalOrder, returns: ReturnRef[]): boolean =>
  returns.some((r) => r.status !== 'rejected'
    && (r.sourceOrderId === order.id
      || r.sourceOrderCode === order.code
      || r.sourceOrderCode === (order.parentCode ?? order.code)));

export interface FulfillRow {
  /** 唯一索引：履约单 id（一履约单一行） */
  key: string;
  /** 所属分组的 React 键（＝履约单 id，保证拆单母子并存时唯一） */
  groupKey: string;
  fulfillmentCode: string;
  salesCode: string;
  /** stay=尚未发货 / shipment=已有发货记录（含多包裹） */
  rowKind: 'stay' | 'shipment';
  order: ExternalOrder;
  stage: FulfillmentStage;
  status: FulfillRowStatus;
  /** 兼容字段：已不展示发货单号，恒为空串 */
  shipmentNo: string;
  shipment?: PackageRow;
  /** 本行数量：履约单商品总件数 */
  qty: number;
  orderedQty: number;
  shippedQty: number;
  remainingQty: number;
  packages: PackageRow[];
  /** 同一履约单内的序号（恒为 0）与总行数（恒为 1） */
  groupIndex: number;
  groupSize: number;
}

export interface FulfillGroup {
  /** 分组键＝履约单 id（拆单母子并存时避免编号重复） */
  key: string;
  fulfillmentCode: string;
  salesCode: string;
  order: ExternalOrder;
  stage: FulfillmentStage;
  orderedQty: number;
  shippedQty: number;
  remainingQty: number;
  packages: PackageRow[];
  rows: FulfillRow[];
}

/**
 * 销售履约单号：任何一张履约单都有独立编号 `<母销售单>-LY<m><n>`；
 * 未拆分的母销售单以默认履约单 `-LY11` 展示。
 */
export const fulfillmentCodeOf = (o: ExternalOrder): string => fulfillmentNoOf(o.code, o.parentCode);
/** 销售单号（履约单上层订单编号）：子履约单指向母销售单；未拆分时为自身 */
export const salesOrderCodeOf = (o: ExternalOrder): string => o.parentCode ?? o.code;

/** 某履约单下的采购单（发货来源之一：供货方直发） */
export const poDocsOfOrder = (poDocs: PurchaseDoc[], orderCode: string): PurchaseDoc[] =>
  poDocs.filter((d) => d.childOrderCode === orderCode
    || (d.motherCode === orderCode && (!d.childOrderCode || d.childOrderCode === '—')));

/** 合成包裹（无包裹明细但已进入发货阶段的历史 / 演示订单）：包裹号为内部标识 */
export function virtualPackageOf(order: ExternalOrder, stage: FulfillmentStage): PackageRow {
  const isSelf = order.path === 'self';
  /* 运输中及之后的订单包裹物流必有数据：自营仓出库默认顺丰，合作商发货默认自行配送 */
  const hash = [...order.code].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const logisticsCompany = isSelf ? '顺丰速运' : '自行配送';
  const trackingNo = isSelf ? `SF${String((hash * 7919) % 1e12).padStart(12, '0')}` : '自送无单号';
  /* 快递进度已进入已妥投（履约已记录妥投时间）→ 自动归为已妥投 */
  const reachedDelivered = stage === 'transit' || stage === 'confirmed' || !!order.fulfillment?.deliverTime;
  return {
    id: `virtual_${order.id}`,
    no: `PKG-${order.id}`,
    shipmentId: `SHP-${order.id}`,
    source: isSelf ? '仓库出库' : '合作商发货',
    sourceName: isSelf ? '自营分仓' : (order.partnerName ?? '合作商'),
    items: order.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.quantity })),
    logisticsCompany,
    trackingNo,
    status: stage === 'confirmed' ? 'confirmed' : reachedDelivered ? 'delivered' : 'shipped',
    shippedAt: order.fulfillment?.shipTime ?? order.entryTime.slice(0, 10),
    kind: isSelf ? 'self' : 'po',
  };
}

const ROW_ORDER: Record<FulfillRowStatus, number> = {
  pending_accept: 0, accepted: 1, pending_handle: 2, purchasing: 3, pending_outbound: 4,
  shipped: 5, delivered: 6, confirmed: 7, cancelled: 8, returned: 9,
};

/** 行状态标签与配色（自营：待处理/采购中/待出库；合作商：待接单/已接单；共用后续阶段） */
export const ROW_STATUS_META: Record<FulfillRowStatus, { label: string; bg: string; color: string }> = {
  pending_accept: { label: '待接单', bg: '#FFF4E5', color: '#B26A00' },
  accepted: { label: '已接单', bg: '#E8F1FB', color: '#0F64B5' },
  pending_handle: { label: '待处理', bg: '#E8F1FB', color: '#0F64B5' },
  purchasing: { label: '采购中', bg: '#F3E8FF', color: '#6B21A8' },
  pending_outbound: { label: '待出库', bg: '#E0F2FE', color: '#0369A1' },
  shipped: { label: '运输中', bg: '#EEF0FB', color: '#4A4FA0' },
  delivered: { label: '已妥投', bg: '#E6F5F0', color: '#01795D' },
  confirmed: { label: '已确收', bg: '#E8F5E9', color: '#2E7D32' },
  cancelled: { label: '已取消', bg: '#FFEBEE', color: '#C62828' },
  returned: { label: '已退货', bg: '#FBE9E7', color: '#D84315' },
};

/** 自营履约单阶段派生：一单只有一个阶段（待处理 / 采购中 / 待出库 / …） */
export function selfStatusOf(order: ExternalOrder, docs: PurchaseDoc[], ctx?: FulfillStageCtx): FulfillRowStatus {
  const ledger = buildSelfLedger({
    order,
    outbounds: ctx?.outbounds ?? [],
    applications: ctx?.applications ?? [],
    docs,
  });
  if (ledger.pendingOutbound > 0) return 'pending_outbound';
  if (ledger.purchasing > 0) return 'purchasing';
  return 'pending_handle';
}

/** 唯一索引展示：仅履约单号 */
export const rowIndexOf = (r: Pick<FulfillRow, 'fulfillmentCode'>): string => r.fulfillmentCode;

/** 履约主状态 → 无包裹时的行状态（兼容历史数据） */
const statusOfStage = (stage: FulfillmentStage): FulfillRowStatus =>
  stage === 'pending_accept' ? 'pending_accept'
    : stage === 'shipping' ? 'shipped'
      : stage === 'transit' ? 'delivered'
        : stage === 'confirmed' ? 'confirmed' : 'accepted';

/**
 * 单张履约单 → 一行（多包裹合并展示在同一履约单行下）。
 * 已取消 / 已退货的履约单只保留一条对应状态记录。
 * @param returns 全部退货单（用于判定该履约单是否已退货；不传则不判定）
 */
export function buildFulfillGroup(order: ExternalOrder, poDocs: PurchaseDoc[], returns: ReturnRef[] = [], ctx?: FulfillStageCtx): FulfillGroup {
  const docs = poDocsOfOrder(poDocs, order.code);
  const realPackages = packagesOf(order, docs);
  const orderedQty = order.items.reduce((s, it) => s + it.quantity, 0);
  /* 履约状态兜底：尚未接单（待分发 / 比单中 / 待接单）一律视为「待接单」，不能被当成已接单 */
  const notAccepted = ['unprocessed', 'pending', 'comparing', 'self_pending', 'distribute_pending'].includes(order.processStatus);
  const stage: FulfillmentStage = order.fulfillment?.stage ?? (notAccepted ? 'pending_accept' : 'accepted');
  /** 已进入发货阶段却查不到包裹明细的历史 / 演示订单：合成内部包裹（不生成发货单号） */
  const shippedStage = ['shipping', 'transit', 'confirmed'].includes(stage);
  const packages: PackageRow[] = realPackages.length === 0 && shippedStage
    ? [virtualPackageOf(order, stage)]
    : realPackages;
  const shippedQty = packages.reduce((s, p) => s + p.items.reduce((a, i) => a + i.qty, 0), 0);
  const remainingQty = Math.max(0, orderedQty - shippedQty);
  const fulfillmentCode = fulfillmentCodeOf(order);
  const salesCode = salesOrderCodeOf(order);
  const cancelled = order.processStatus === 'cancelled';
  /* 已退货：下单人在订单开始运输后发起退货（已拒绝的不计），整张履约单归入「已退货」 */
  const returned = !cancelled && isReturnedOrder(order, returns);

  let status: FulfillRowStatus;
  if (cancelled) status = 'cancelled';
  else if (returned) status = 'returned';
  else if (packages.length === 0) {
    if (order.path === 'self') {
      /* 自营不设待接单：历史 self_pending 数据直接按待处理展示；有履约方向则按账目派生采购中 / 待出库 */
      const selfDerived = ['unprocessed', 'pending', 'comparing', 'self_pending', 'distribute_pending'].includes(order.processStatus) || stage === 'pending_accept'
        ? 'pending_handle' as const
        : selfStatusOf(order, docs, ctx);
      status = selfDerived;
    } else {
      status = statusOfStage(stage);
    }
  } else {
    /* 多包裹综合：存在在途包裹 → 运输中；全部妥投/确收且存在未确收 → 已妥投；全部确收 → 已确收 */
    const pkgStatuses = packages.map((p) => p.status);
    status = pkgStatuses.every((s) => s === 'confirmed') ? 'confirmed'
      : pkgStatuses.every((s) => s === 'delivered' || s === 'confirmed') ? 'delivered'
        : 'shipped';
  }

  const row: FulfillRow = {
    key: order.id,
    groupKey: order.id,
    fulfillmentCode,
    salesCode,
    rowKind: packages.length > 0 ? 'shipment' : 'stay',
    order,
    stage,
    status,
    shipmentNo: '',
    shipment: packages[0],
    qty: orderedQty,
    orderedQty,
    shippedQty,
    remainingQty,
    packages,
    groupIndex: 0,
    groupSize: 1,
  };

  return {
    key: order.id,
    fulfillmentCode,
    salesCode,
    order,
    stage,
    orderedQty,
    shippedQty,
    remainingQty,
    packages,
    rows: [row],
  };
}

/** 批量构建分组（保持传入顺序） */
export function buildFulfillGroups(orders: ExternalOrder[], poDocs: PurchaseDoc[], returns: ReturnRef[] = [], ctx?: FulfillStageCtx): FulfillGroup[] {
  return orders.map((o) => buildFulfillGroup(o, poDocs, returns, ctx));
}

/** 分组 → 平铺行（每履约单一行） */
export function flattenFulfillGroups(groups: FulfillGroup[]): FulfillRow[] {
  return groups.flatMap((g) => g.rows);
}

/** 履约单整体状态 */
export function groupStatusOf(g: FulfillGroup): FulfillRowStatus {
  return g.rows[0]?.status ?? 'accepted';
}

/** 履约单是否已进入发货阶段（包裹存在，或履约状态已进入运输中及后续） */
export function hasShipmentOf(order: ExternalOrder, poDocs: PurchaseDoc[]): boolean {
  if (['shipping', 'transit', 'confirmed'].includes(order.fulfillment?.stage ?? '')) return true;
  return packagesOf(order, poDocsOfOrder(poDocs, order.code)).length > 0;
}

/**
 * 分组级关键字命中：命中履约单号 / 销售单号时该履约单下全部记录均命中
 * （输入履约单号即可精准查询该履约单）。
 */
export function groupMatchesKeyword(g: FulfillGroup, kw: string): boolean {
  if (!kw) return true;
  if (g.fulfillmentCode.includes(kw) || g.salesCode.includes(kw)) return true;
  return g.rows.some((r) => rowMatchesKeyword(g, r, kw));
}

/** 行级关键字命中：履约单号 / 销售单号 / 包裹内部标识 / 客户 / 收货人 / 平台单号 */
export function rowMatchesKeyword(g: FulfillGroup, r: FulfillRow, kw: string): boolean {
  if (!kw) return true;
  return g.fulfillmentCode.includes(kw)
    || g.salesCode.includes(kw)
    || r.order.customerName.includes(kw)
    || (r.order.receiver ?? '').includes(kw)
    || (r.order.externalOrderNo ?? '').includes(kw)
    || r.packages.some((p) => p.no.includes(kw) || p.trackingNo.includes(kw) || p.logisticsCompany.includes(kw));
}

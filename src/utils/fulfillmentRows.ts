/**
 * 履约单 × 发货单 行模型（管理后台履约单履约 / 合作商工作台订单 / 自营订单三端共用）
 *
 * 唯一索引：销售履约单号 + 销售发货单号（未发货的剩余行发货单号为空）。
 * 一张履约单可拆成多条记录：
 * - 每张发货单一条（运输中 / 已妥投 / 已确收），保留原履约单号并展示对应发货单号；
 * - 未发完的剩余部分一条「已接单」记录（发货单号为空，可继续发货）；
 * - 未接单为「待接单」，全部发出后不再有剩余行；
 * - 已取消 / 已退货的履约单各只保留一条对应状态的记录。
 */
import type { ExternalOrder, FulfillmentStage, PartnerReturn, PurchaseDoc } from '../types';
import { packagesOf, type PackageRow } from './shipmentProgress';
import { genShipmentCode, fulfillmentNoOf } from './orderCodes';

/**
 * 行状态：待接单 / 已接单（含剩余未发）/ 运输中 / 已妥投 / 已确收 / 已取消 / 已退货
 * - 已取消：下单人在订单还未开始发货时取消
 * - 已退货：下单人在订单已经开始运输时发起退货（见 isReturnedOrder）
 */
export type FulfillRowStatus = 'pending_accept' | 'accepted' | 'shipped' | 'delivered' | 'confirmed' | 'cancelled' | 'returned';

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
  /** 唯一索引：履约单号 + 发货单号（剩余行为 `履约单号|`） */
  key: string;
  /** 所属分组的 React 键（＝履约单 id，保证拆单母子并存时唯一） */
  groupKey: string;
  fulfillmentCode: string;
  salesCode: string;
  /** 销售发货单号（剩余行为空） */
  shipmentNo: string;
  /** stay=未发货剩余行（含整单未发）/ shipment=发货单行 */
  rowKind: 'stay' | 'shipment';
  order: ExternalOrder;
  stage: FulfillmentStage;
  status: FulfillRowStatus;
  shipment?: PackageRow;
  /** 本行数量：发货单行=该发货单件数；剩余行=未发件数（无发货单时为订单件数） */
  qty: number;
  orderedQty: number;
  shippedQty: number;
  remainingQty: number;
  packages: PackageRow[];
  /** 同一履约单内的序号（0 起）与总行数 */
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
 * 销售履约单号：**任何一张履约单都有独立编号**——整单转履约生成 `XSLY-<销售单10位>01`；
 * 拆单后取子履约单编号（`XSLY-<销售单10位><nn>`）。发货单号为 `履约单号-FHnn`。
 */
export const fulfillmentCodeOf = (o: ExternalOrder): string => fulfillmentNoOf(o.code, o.parentCode);
/** 销售单号（履约单上层订单编号）：子履约单指向母销售单；未拆分时为自身 */
export const salesOrderCodeOf = (o: ExternalOrder): string => o.parentCode ?? o.code;

/** 某履约单下的采购单（发货单来源之一：供货方直发） */
export const poDocsOfOrder = (poDocs: PurchaseDoc[], orderCode: string): PurchaseDoc[] =>
  poDocs.filter((d) => d.childOrderCode === orderCode
    || (d.motherCode === orderCode && (!d.childOrderCode || d.childOrderCode === '—')));

/**
 * 合成发货单号（无发货单明细但已进入发货阶段的历史 / 演示订单）：
 * 按编号规则取该履约单下的第一张发货单（履约基号-FH01），同一履约单结果稳定。
 */
export const virtualShipmentNoOf = (fulfillmentCode: string): string => genShipmentCode(fulfillmentCode, []);

/** 合成发货单（与合成发货单号配套，供列表行与发货记录展示） */
export function virtualPackageOf(order: ExternalOrder, no: string, stage: FulfillmentStage): PackageRow {
  const isSelf = order.path === 'self';
  return {
    id: `virtual_${order.id}`,
    no,
    source: isSelf ? '仓库出库' : '合作商发货',
    sourceName: isSelf ? '自营分仓' : (order.partnerName ?? '合作商'),
    items: order.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.quantity })),
    logisticsCompany: '—',
    trackingNo: '—',
    status: stage === 'confirmed' ? 'confirmed' : stage === 'transit' ? 'delivered' : 'shipped',
    shippedAt: order.fulfillment?.shipTime ?? order.entryTime.slice(0, 10),
    kind: isSelf ? 'self' : 'po',
  };
}

const ROW_ORDER: Record<FulfillRowStatus, number> = {
  pending_accept: 0, accepted: 1, shipped: 2, delivered: 3, confirmed: 4, cancelled: 5, returned: 6,
};

/** 行状态标签与配色（三端一致：待接单 / 已接单 / 运输中 / 已妥投 / 已确收 / 已取消 / 已退货） */
export const ROW_STATUS_META: Record<FulfillRowStatus, { label: string; bg: string; color: string }> = {
  pending_accept: { label: '待接单', bg: '#FFF4E5', color: '#B26A00' },
  accepted: { label: '已接单', bg: '#E8F1FB', color: '#0F64B5' },
  shipped: { label: '运输中', bg: '#EEF0FB', color: '#4A4FA0' },
  delivered: { label: '已妥投', bg: '#E6F5F0', color: '#01795D' },
  confirmed: { label: '已确收', bg: '#E8F5E9', color: '#2E7D32' },
  cancelled: { label: '已取消', bg: '#FFEBEE', color: '#C62828' },
  returned: { label: '已退货', bg: '#FBE9E7', color: '#D84315' },
};

/** 唯一索引展示：履约单号 + 发货单号（未发货只显示履约单号） */
export const rowIndexOf = (r: Pick<FulfillRow, 'fulfillmentCode' | 'shipmentNo'>): string =>
  r.shipmentNo ? `${r.fulfillmentCode} / ${r.shipmentNo}` : r.fulfillmentCode;

/** 履约主状态 → 无发货单时的行状态（兼容历史数据） */
const statusOfStage = (stage: FulfillmentStage): FulfillRowStatus =>
  stage === 'pending_accept' ? 'pending_accept'
    : stage === 'shipping' ? 'shipped'
      : stage === 'transit' ? 'delivered'
        : stage === 'confirmed' ? 'confirmed' : 'accepted';

/**
 * 单张履约单 → 行集合（发货单行 + 未发完的剩余行）。
 * 已取消的履约单只保留一条已取消记录；已退货的履约单只保留一条已退货记录。
 * @param returns 全部退货单（用于判定该履约单是否已退货；不传则不判定）
 */
export function buildFulfillGroup(order: ExternalOrder, poDocs: PurchaseDoc[], returns: ReturnRef[] = []): FulfillGroup {
  const docs = poDocsOfOrder(poDocs, order.code);
  const realPackages = packagesOf(order, docs);
  const orderedQty = order.items.reduce((s, it) => s + it.quantity, 0);
  /* 履约状态兜底：尚未接单（待分发 / 比单中 / 待接单）一律视为「待接单」，不能被当成已接单 */
  const notAccepted = ['unprocessed', 'pending', 'comparing', 'self_pending', 'distribute_pending'].includes(order.processStatus);
  const stage: FulfillmentStage = order.fulfillment?.stage ?? (notAccepted ? 'pending_accept' : 'accepted');
  /**
   * 已进入发货阶段（运输中 / 已妥投 / 已确收）却查不到发货单明细的历史 / 演示订单：
   * 按编号规则合成一张发货单（履约基号-FH01）并**并入 packages**，
   * 保证列表有发货单号的同时，详情「发货记录」也能看到这张发货单。
   */
  const shippedStage = ['shipping', 'transit', 'confirmed'].includes(stage);
  const packages: PackageRow[] = realPackages.length === 0 && shippedStage
    ? [virtualPackageOf(order, virtualShipmentNoOf(fulfillmentCodeOf(order)), stage)]
    : realPackages;
  const shippedQty = packages.reduce((s, p) => s + p.items.reduce((a, i) => a + i.qty, 0), 0);
  const remainingQty = Math.max(0, orderedQty - shippedQty);
  const fulfillmentCode = fulfillmentCodeOf(order);
  const salesCode = salesOrderCodeOf(order);
  const cancelled = order.processStatus === 'cancelled';
  /* 已退货：下单人在订单开始运输后发起退货（已拒绝的不计），整张履约单归入「已退货」 */
  const returned = !cancelled && isReturnedOrder(order, returns);

  const base = {
    groupKey: order.id, fulfillmentCode, salesCode, order, stage, orderedQty, shippedQty, remainingQty, packages,
  };

  const mkRow = (patch: Pick<FulfillRow, 'rowKind' | 'status'> & Partial<FulfillRow>): FulfillRow => ({
    key: `${order.id}|${patch.shipmentNo ?? ''}`,
    shipmentNo: '',
    qty: 0,
    groupIndex: 0,
    groupSize: 0,
    ...base,
    ...patch,
  });

  const singleRow = (status: FulfillRowStatus) => ({
    key: order.id, fulfillmentCode, salesCode, order, stage,
    orderedQty, shippedQty, remainingQty, packages,
    rows: [mkRow({ rowKind: 'stay', status, qty: orderedQty })],
  });

  if (cancelled) return singleRow('cancelled');
  if (returned) return singleRow('returned');

  const rows: FulfillRow[] = [];
  /* 未发完的剩余行排在最前：发货入口就在这里；全部发出后不再出现。
     已有发货单即视为已进入发货阶段，剩余行固定为「已接单」 */
  if (remainingQty > 0 || packages.length === 0) {
    rows.push(mkRow({
      rowKind: 'stay',
      status: packages.length === 0 ? statusOfStage(stage) : 'accepted',
      shipmentNo: '',
      qty: remainingQty > 0 ? remainingQty : orderedQty,
    }));
  }
  packages.forEach((p) => {
    rows.push(mkRow({
      rowKind: 'shipment',
      status: p.status,
      shipmentNo: p.no,
      shipment: p,
      qty: p.items.reduce((a, i) => a + i.qty, 0),
    }));
  });

  rows.forEach((r, i) => { r.groupIndex = i; r.groupSize = rows.length; });
  return {
    key: order.id, fulfillmentCode, salesCode, order, stage,
    orderedQty, shippedQty, remainingQty, packages, rows,
  };
}

/** 批量构建分组（保持传入顺序） */
export function buildFulfillGroups(orders: ExternalOrder[], poDocs: PurchaseDoc[], returns: ReturnRef[] = []): FulfillGroup[] {
  return orders.map((o) => buildFulfillGroup(o, poDocs, returns));
}

/** 分组 → 平铺行（默认平铺展示用） */
export function flattenFulfillGroups(groups: FulfillGroup[]): FulfillRow[] {
  return groups.flatMap((g) => g.rows);
}

/** 履约单整体状态（行状态取最靠前的一个；全部确收即已确收） */
export function groupStatusOf(g: FulfillGroup): FulfillRowStatus {
  if (g.rows.some((r) => r.status === 'cancelled')) return 'cancelled';
  return g.rows.reduce<FulfillRowStatus>(
    (min, r) => (ROW_ORDER[r.status] < ROW_ORDER[min] ? r.status : min),
    'confirmed',
  );
}

/** 履约单是否已进入发货阶段（发货单存在，或履约状态已进入运输中及后续） */
export function hasShipmentOf(order: ExternalOrder, poDocs: PurchaseDoc[]): boolean {
  if (['shipping', 'transit', 'confirmed'].includes(order.fulfillment?.stage ?? '')) return true;
  return packagesOf(order, poDocsOfOrder(poDocs, order.code)).length > 0;
}

/**
 * 分组级关键字命中：命中履约单号 / 销售单号时该履约单下全部记录均命中
 * （输入履约单号即可精准查询该履约单下的全部关联记录）。
 */
export function groupMatchesKeyword(g: FulfillGroup, kw: string): boolean {
  if (!kw) return true;
  if (g.fulfillmentCode.includes(kw) || g.salesCode.includes(kw)) return true;
  return g.rows.some((r) => rowMatchesKeyword(g, r, kw));
}

/** 行级关键字命中：履约单号 / 销售单号 / 发货单号 / 客户 / 收货人 / 平台单号 */
export function rowMatchesKeyword(g: FulfillGroup, r: FulfillRow, kw: string): boolean {
  if (!kw) return true;
  return g.fulfillmentCode.includes(kw)
    || g.salesCode.includes(kw)
    || (r.shipmentNo !== '' && r.shipmentNo.includes(kw))
    || r.order.customerName.includes(kw)
    || r.order.receiver.includes(kw)
    || (r.order.externalOrderNo ?? '').includes(kw);
}

/**
 * 履约单发货进度与包裹行 —— 管理后台 / 自营订单 / 合作商工作台共用口径
 *
 * 关系：履约单 : 发货记录 = 1 : 0..1；履约单 : 包裹 = 1 : N。
 * 同一次发货可含多个包裹，包裹共享同一内部 shipmentId；不再生成 `-FH` 发货单号，
 * 对外业务键统一使用履约单号，包裹号仅作内部标识。
 *
 * 主状态链不变：待接单 → 已接单 → 运输中 → 已妥投 → 已确收。
 * 「部分」一律用进度副标签表达，不新增主状态：
 * - 未发完：主状态停在已接单，副标签「部分发货 · 已发 x/M 件」
 * - 发完后：部分包裹妥投 = 副标签「部分妥投 a/n」；部分包裹确收 = 副标签「部分确收 a/n」
 * - 全部包裹确收后履约单才进入已确收
 */
import type { ExternalOrder, FulfillmentStage, PurchaseDoc } from '../types';

export type PackageStatus = 'shipped' | 'delivered' | 'confirmed';

export interface PackageRow {
  id: string;
  /** 内部包裹标识（不再作为对外发货单号展示） */
  no: string;
  /** 内部发货记录 ID：同一履约单一次发货的多包裹共享 */
  shipmentId?: string;
  /** 来源：仓库出库 / 供货方直发 / 合作商发货 */
  source: '仓库出库' | '供货方直发' | '合作商发货';
  /** 来源明细：发货仓库名或供货方名称 */
  sourceName: string;
  /** 供货方直发对应的采购发货记录（内部 ID） */
  poCode?: string;
  items: { productId: string; productName: string; qty: number }[];
  logisticsCompany: string;
  trackingNo: string;
  status: PackageStatus;
  shippedAt: string;
  /** 自营包裹（order.selfShipments）/ 采购单包裹 */
  kind: 'self' | 'po';
}

export interface ShipProgress {
  /** 订单数量合计 */
  ordered: number;
  /** 已发货数量合计（仓库出库 + 供货方直发已登记发货） */
  shipped: number;
  /** 是否已全部发出 */
  fullyShipped: boolean;
  packages: PackageRow[];
  /** 已妥投及已确收的包裹数 */
  delivered: number;
  /** 已确收的包裹数 */
  confirmed: number;
}

/** 履约单下的全部包裹（自营包裹 + 供货方直发包裹；作废的除外） */
export function packagesOf(order: Pick<ExternalOrder, 'selfShipments'>, poDocs: PurchaseDoc[]): PackageRow[] {
  const own: PackageRow[] = (order.selfShipments ?? []).map((x) => ({
    id: x.id,
    no: x.packageNo,
    shipmentId: x.shipmentId ?? x.id,
    source: x.source === 'partner' ? '合作商发货' as const : '仓库出库' as const,
    sourceName: x.warehouseName,
    items: x.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.qty })),
    logisticsCompany: x.logisticsCompany,
    trackingNo: x.trackingNo,
    /* 快递进度已记录妥投时间（物流跟踪已妥投）→ 自动按已妥投处理 */
    status: x.status === 'shipped' && x.deliveredAt ? 'delivered' as const : x.status,
    shippedAt: x.shippedAt,
    kind: 'self',
  }));
  const po: PackageRow[] = poDocs.flatMap((d) => (d.shipments ?? [])
    .filter((x) => x.status !== 'void' && x.destination === 'customer')
    .map((x) => ({
      id: x.id,
      no: `${x.code}-P1`,
      shipmentId: x.id,
      source: '供货方直发' as const,
      sourceName: d.supplierName,
      poCode: x.code,
      items: x.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.qty })),
      /* 已进入运输的包裹物流数据必有：缺省按自行配送兜底，不展示占位符 */
      logisticsCompany: (x.logisticsCompany ?? '').trim() || '自行配送',
      trackingNo: (x.trackingNo ?? '').trim() || '自送无单号',
      status: x.status === 'accepted' ? 'confirmed' as const : x.status === 'in_transit' ? 'shipped' as const : 'delivered' as const,
      shippedAt: x.createTime,
      kind: 'po' as const,
    })));
  return [...own, ...po];
}

/** 发货进度：已发数量按商品累计后与订单数量比较 */
export function shipProgressOf(order: Pick<ExternalOrder, 'items' | 'selfShipments'>, poDocs: PurchaseDoc[]): ShipProgress {
  const packages = packagesOf(order, poDocs);
  const ordered = order.items.reduce((s, it) => s + it.quantity, 0);
  const shipped = packages.reduce((s, p) => s + p.items.reduce((a, i) => a + i.qty, 0), 0);
  return {
    ordered,
    shipped,
    fullyShipped: ordered > 0 && shipped >= ordered,
    packages,
    delivered: packages.filter((p) => p.status !== 'shipped').length,
    confirmed: packages.filter((p) => p.status === 'confirmed').length,
  };
}

/** 进度副标签（没有「部分」情况时返回空串） */
export function progressLabelOf(p: ShipProgress, stage: FulfillmentStage): string {
  const n = p.packages.length;
  if (!p.fullyShipped && p.shipped > 0) {
    return `部分发货 · 已发 ${p.shipped}/${p.ordered} 件${p.delivered > 0 ? ` · 已妥投 ${p.delivered}/${n}` : ''}`;
  }
  if (stage === 'cancelled') return '';
  if (n > 0 && p.confirmed > 0 && p.confirmed < n) return `部分确收 ${p.confirmed}/${n}`;
  if (n > 0 && p.delivered > 0 && p.delivered < n) return `部分妥投 ${p.delivered}/${n}`;
  return '';
}

export const PACKAGE_STATUS_LABELS: Record<PackageStatus, { label: string; bg: string; color: string }> = {
  shipped: { label: '运输中', bg: '#E1F5FE', color: '#0277BD' },
  delivered: { label: '已妥投', bg: '#E0F2F1', color: '#00695C' },
  confirmed: { label: '已确收', bg: '#E8F5E9', color: '#2E7D32' },
};

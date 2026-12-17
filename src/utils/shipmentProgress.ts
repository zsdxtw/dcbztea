/**
 * 履约单发货进度与发货单（包裹）行 —— 管理后台 / 自营订单 / 合作商工作台共用口径
 *
 * 主状态链不变：待接单 → 已接单 → 运输中 → 已妥投 → 已确收。
 * 「部分」一律用进度副标签表达，不新增主状态：
 * - 未发完：主状态停在已接单，副标签「部分发货 · 已发 x/M 件」
 * - 发完后：部分包裹妥投 = 副标签「部分妥投 a/n」；部分发货单确收 = 副标签「部分确收 a/n」
 * - 确收按发货单进行，全部发货单确收后履约单才进入已确收
 */
import type { ExternalOrder, FulfillmentStage, PurchaseDoc } from '../types';

export type PackageStatus = 'shipped' | 'delivered' | 'confirmed';

export interface PackageRow {
  id: string;
  /** 发货单号：统一展示销售发货单号 */
  no: string;
  /** 来源：仓库出库 / 供货方直发 / 合作商发货 */
  source: '仓库出库' | '供货方直发' | '合作商发货';
  /** 来源明细：发货仓库名或供货方名称 */
  sourceName: string;
  /** 供货方直发对应的采购发货单号 */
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
  /** 已妥投及已确收的发货单数 */
  delivered: number;
  /** 已确收的发货单数 */
  confirmed: number;
}

/** 履约单下的全部发货单（自营包裹 + 供货方直发包裹；作废的除外） */
export function packagesOf(order: Pick<ExternalOrder, 'selfShipments'>, poDocs: PurchaseDoc[]): PackageRow[] {
  const own: PackageRow[] = (order.selfShipments ?? []).map((x) => ({
    id: x.id,
    no: x.packageNo,
    source: x.source === 'partner' ? '合作商发货' as const : '仓库出库' as const,
    sourceName: x.warehouseName,
    items: x.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.qty })),
    logisticsCompany: x.logisticsCompany,
    trackingNo: x.trackingNo,
    status: x.status,
    shippedAt: x.shippedAt,
    kind: 'self',
  }));
  const po: PackageRow[] = poDocs.flatMap((d) => (d.shipments ?? [])
    .filter((x) => x.status !== 'void' && x.destination === 'customer')
    .map((x) => ({
      id: x.id,
      /* 「销售发货单号」列只展示销售发货单号：历史数据缺 salesShipmentCode 时显示占位，不拿采购发货单号冒充 */
      no: x.salesShipmentCode ?? '—',
      source: '供货方直发' as const,
      sourceName: d.supplierName,
      poCode: x.code,
      items: x.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.qty })),
      logisticsCompany: x.logisticsCompany ?? '—',
      trackingNo: x.trackingNo ?? '—',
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

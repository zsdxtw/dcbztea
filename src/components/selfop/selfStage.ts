/**
 * 自营订单阶段推导（自营订单页统一口径）
 * 一履约单一个阶段（统一拆单保证）：待处理 → 采购中 / 待出库 → 运输中 → 已妥投 → 已确收；已取消 / 已退货贯穿。
 * 自营不设待接单：分发即默认接单；历史 self_pending / pending_accept 数据按待处理展示。
 * 采购中 / 待出库 由自营账目（采购申请 / 采购单 / 出库单）实时派生。
 */
import type { ExternalOrder } from '../../types';

export type SelfStage = 'pending_handle' | 'purchasing' | 'pending_outbound' | 'shipping' | 'transit' | 'confirmed' | 'cancelled';

export const STAGE_META: Record<SelfStage, { label: string; bg: string; color: string }> = {
  pending_handle: { label: '待处理', bg: '#E3F2FD', color: '#0F64B5' },
  purchasing: { label: '采购中', bg: '#F3E8FF', color: '#6B21A8' },
  pending_outbound: { label: '待出库', bg: '#E0F2FE', color: '#0369A1' },
  shipping: { label: '运输中', bg: '#EEF0FB', color: '#4A4FA0' },
  transit: { label: '已妥投', bg: '#E0F2F1', color: '#00695C' },
  confirmed: { label: '已确收', bg: '#E8F5E9', color: '#2E7D32' },
  cancelled: { label: '已取消', bg: '#FFEBEE', color: '#C62828' },
};

/**
 * 自营阶段：以履约主状态为准；未接单历史数据（self_pending / pending_accept）一律按待处理。
 * ledger 传入时做派生：待出库（有未完成出库单）/ 采购中（有采购在途）/ 待处理。
 */
export function selfStageOf(
  o: ExternalOrder,
  _pos?: unknown,
  ledger?: { shipped: number; ordered: number; pendingOutbound?: number; purchasing?: number; allocatable?: number },
): SelfStage {
  if (o.processStatus === 'cancelled') return 'cancelled';
  const stage = o.fulfillment?.stage;
  if (stage === 'pending_accept' || (!stage && o.processStatus === 'self_pending')) return 'pending_handle';
  if (stage === 'confirmed') return 'confirmed';
  if (stage === 'transit') return 'transit';
  if (stage === 'shipping') {
    if (ledger && ledger.ordered > 0 && ledger.shipped < ledger.ordered) {
      if ((ledger.pendingOutbound ?? 0) > 0) return 'pending_outbound';
      if ((ledger.purchasing ?? 0) > 0) return 'purchasing';
      return 'pending_handle';
    }
    return 'shipping';
  }
  if ((ledger?.pendingOutbound ?? 0) > 0) return 'pending_outbound';
  if ((ledger?.purchasing ?? 0) > 0) return 'purchasing';
  return 'pending_handle';
}

/** 已接单（待发货）的待办提示：还有货没安排 / 已提交出库待仓库出库 / 采购在途 */
export function acceptedSub(ledger?: { pendingOutbound: number; purchasing: number; allocatable: number }): string {
  if (!ledger) return '待出库发货';
  if (ledger.pendingOutbound > 0) return '待仓库出库';
  if (ledger.allocatable > 0) return ledger.purchasing > 0 ? '待安排 · 采购在途' : '待出库发货';
  return '采购在途';
}

/** 自营订单的包裹总数与妥投数（仓库出库包裹 + 供货方直发包裹） */
export function packageStatsOf(packages: { status: string }[]): { total: number; delivered: number; confirmed: number } {
  return {
    total: packages.length,
    delivered: packages.filter((x) => x.status === 'delivered').length,
    confirmed: packages.filter((x) => x.status === 'confirmed').length,
  };
}

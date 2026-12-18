/**
 * 自营订单阶段推导（自营订单页统一口径）
 * 主状态与履约状态链一致：待接单 → 已接单 → 运输中 → 已妥投 → 已确收；已取消 / 已退货贯穿（名称与自营订单列表页签一致）。
 * 待接单口径与合作商工作台完全一致（fulfillment.stage = pending_accept，分发状态 self_pending）。
 * 「部分发货」不作为主状态：未发完的订单主状态保持已接单，由进度副标签显示「部分发货 · 已发 x/M 件」；
 * 妥投 / 确收的「部分」同样用副标签（部分妥投 a/n、部分确收 a/n）表达，见 utils/shipmentProgress。
 */
import type { ExternalOrder } from '../../types';

export type SelfStage = 'pending_accept' | 'accepted' | 'shipping' | 'transit' | 'confirmed' | 'cancelled';

export const STAGE_META: Record<SelfStage, { label: string; bg: string; color: string }> = {
  pending_accept: { label: '待接单', bg: '#FFF4E5', color: '#B26A00' },
  accepted: { label: '已接单', bg: '#E3F2FD', color: '#0F64B5' },
  shipping: { label: '运输中', bg: '#EEF0FB', color: '#4A4FA0' },
  transit: { label: '已妥投', bg: '#E0F2F1', color: '#00695C' },
  confirmed: { label: '已确收', bg: '#E8F5E9', color: '#2E7D32' },
  cancelled: { label: '已取消', bg: '#FFEBEE', color: '#C62828' },
};

/**
 * 自营阶段：以履约主状态为准；未接单（self_pending / pending_accept）一律为待接单。
 * ledger 传入时做历史数据兜底——未发完却已置为运输中的订单，仍按已接单（待发货）展示。
 */
export function selfStageOf(o: ExternalOrder, _pos?: unknown, ledger?: { shipped: number; ordered: number }): SelfStage {
  if (o.processStatus === 'cancelled') return 'cancelled';
  const stage = o.fulfillment?.stage;
  if (stage === 'pending_accept' || (!stage && o.processStatus === 'self_pending')) return 'pending_accept';
  if (stage === 'confirmed') return 'confirmed';
  if (stage === 'transit') return 'transit';
  if (stage === 'shipping') {
    if (ledger && ledger.ordered > 0 && ledger.shipped < ledger.ordered) return 'accepted';
    return 'shipping';
  }
  return 'accepted';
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

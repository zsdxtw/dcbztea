/**
 * 自营工作台共享工具：自营订单集合（订阅）与统计
 * 数据边界：path === 'self' 的销售单（与管理后台共用同一 orderFlowStore，双端实时联动）
 */
import { useMemo } from 'react';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { isAggregateMother } from '../../utils/salesOrderFamily';
import type { ExternalOrder } from '../../types';

/** 自营待接单分发状态（已安排及后续的分发状态均为「分发已完成」，自营订单以 path=self 识别） */
export const SELF_STATUSES = ['self_pending'];

/** 是否自营订单（分发转自营后的全链路） */
export const isSelfOrder = (o: ExternalOrder): boolean =>
  o.path === 'self' || SELF_STATUSES.includes(o.processStatus);

/** 自营订单集合（响应式）：已拆单且不再承担履约的母销售单只作聚合，不作为履约单出现在列表 */
export function useSelfOrders(): ExternalOrder[] {
  const orders = useOrderFlowStore((s) => s.orders);
  return useMemo(
    () => orders.filter((o) => isSelfOrder(o) && !isAggregateMother(o, orders)),
    [orders],
  );
}

/** 自营订单 ID 集合（响应式，含母单）：用于工作台内嵌入页面按自营订单范围过滤采购单 / 出库单 / 结算单 */
export function useSelfOrderIdSet(): Set<string> {
  const orders = useOrderFlowStore((s) => s.orders);
  return useMemo(() => new Set(orders.filter(isSelfOrder).map((o) => o.id)), [orders]);
}

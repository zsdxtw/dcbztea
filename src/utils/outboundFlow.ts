/**
 * 出库完成与采购退货的跨 store 动作（页面统一调用，避免各页各写一套）
 */
import { useInventoryStore } from '../stores/inventoryStore';
import { useOrderFlowStore } from '../stores/orderFlowStore';
import { usePurchaseStore } from '../stores/purchaseStore';
import { useSettlementStore } from '../stores/settlementStore';

/** 销售出库完成：仓储拣货出库 → 按实拣数量回写履约单（后台仓管与合作商寄存代发共用同一逻辑） */
export function shipOutbound(
  outboundId: string,
  input: { logisticsCompany: string; trackingNo: string; operator?: string; picks?: { productId: string; qty: number; batchNo?: string }[]; shortReason?: string; mergePackageCode?: string },
): { ok: boolean; msg: string } {
  const inv = useInventoryStore.getState();
  const doc = inv.outbounds.find((x) => x.id === outboundId);
  if (!doc) return { ok: false, msg: '出库单不存在' };
  const r = inv.pickOutbound(outboundId, { ...input, logisticsCompany: input.logisticsCompany.trim(), trackingNo: input.trackingNo.trim() });
  if (!r.ok || !r.lines) return r;
  if (!doc.orderId) return { ok: false, msg: '出库单未关联履约单，已出库但未回写履约单' };
  const originalOrder = useOrderFlowStore.getState().orders.find((o) => o.id === doc.orderId);
  const w = useOrderFlowStore.getState().selfOutboundCompleted(doc.orderId, {
    code: doc.code,
    warehouseId: doc.warehouseId, warehouseName: doc.warehouseName,
    logisticsCompany: input.logisticsCompany.trim(), trackingNo: input.trackingNo.trim(),
    items: r.lines,
    packageNo: inv.salesShipments.find((x) => x.outboundCode === doc.code)?.code,
  });
  if (!w.ok) return w;
  if (w.newOrderId && w.newOrderCode) {
    /* 部分发货拆单：出库单与打包记录改挂新履约单，采购申请 / 未发货采购单按实发数量同步拆分 */
    inv.reassignOutbound(doc.id, { orderId: w.newOrderId, orderCode: w.newOrderCode });
    usePurchaseStore.getState().splitSourcesForNewChild(
      doc.orderId,
      {
        childOrderId: w.newOrderId,
        childOrderCode: w.newOrderCode,
        motherCode: originalOrder?.parentCode ?? originalOrder?.code ?? doc.orderCode ?? w.newOrderCode,
      },
      r.lines,
    );
  }
  return { ok: true, msg: `${r.msg}；履约单已同步更新` };
}

/** 采购退货出库完成（自有仓）：库存出库 + 采购单冲减应付 + 结算单联动 */
export function shipPurchaseReturn(id: string, input: { logisticsCompany: string; trackingNo: string; operator?: string }) {
  const ret = usePurchaseStore.getState().returns.find((r) => r.id === id);
  const r = usePurchaseStore.getState().markReturnShipped(id, input);
  if (r.ok && ret) useSettlementStore.getState().applyReturnToStatement(ret);
  return r;
}

/** 采购退货完成（代确认收货 / 寄存库存收回）：采购单冲减应付 + 结算单联动 */
export function completePurchaseReturn(id: string, operator?: string) {
  const ret = usePurchaseStore.getState().returns.find((r) => r.id === id);
  const r = usePurchaseStore.getState().completeReturn(id, operator);
  if (r.ok && ret) {
    const s = useSettlementStore.getState().applyReturnToStatement(ret);
    return { ok: true, msg: [r.msg, s.msg].filter(Boolean).join('；') };
  }
  return r;
}

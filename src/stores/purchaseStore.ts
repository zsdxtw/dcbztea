﻿/**
 * 采购 Store（《采购及仓储模块需求设计说明书》二、三、四）
 *
 * 三类采购共用一张单据：备货采购（stock）/ 以销定采（sales）/ 转派履约（transfer）。
 * 采购单独立编号 CG-YYMMDD0001，所有操作按采购单 ID 定位。
 * 采购发货单挂在采购单下，每张一个去向（直发客户 / 入自有仓 / 寄存合作仓）。
 * 应付按采购发货单确认；采购退货冲减应付。
 * 库存变动统一走 inventoryStore（入库、在途、寄存、出库）。
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  ExternalOrder, PurchaseAllocation, PurchaseApplication, PurchaseApplicationItem, PurchaseBusinessType, PurchaseConfirmStatus, PurchaseDoc, PurchaseDocItem,
  PurchaseDocSource, PurchaseDocType, PurchaseExecStatus, PurchasePaymentTerms, PurchasePriceMode, PurchaseReturnDoc, PurchaseReturnSource, PurchaseSettleStatus,
  PurchaseShipment, PurchaseShipmentDestination, PurchaseShipmentItem, ShipmentPackage,
} from '../types';
import { PURCHASE_DESTINATION_LABELS } from '../types';
import { externalOrderSeeds } from '../data/externalOrders';
import { useSupplierStore } from './supplierStore';
import { orderPlatformRate } from './customerStore';
import { useInventoryStore, genDailyCode, productNameOf, productSpecOf } from './inventoryStore';
import type { SupplyPlanLine } from '../types';
import {
  soRootOf, fulfillmentNoOf, nextPurchaseLyDispatchCode, nextPurchaseLyDerivedCode, purchaseParentCodeOf,
} from '../utils/orderCodes';
import { commissionPriceOf, dachaRateOf, resolveSupplierQuote } from '../utils/purchasePricing';
import { teaProducts } from '../data/teaProducts';
import { buildSelfLedger } from '../utils/selfLedger';
import { useOrderFlowStore } from './orderFlowStore';

const now = () => new Date().toISOString().slice(0, 10);
const nowMin = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const pad2 = (n: number) => String(n).padStart(2, '0');

export { soRootOf, genDailyCode };

/** 按计划批量发货时临时抑制「多次交货拆出新采购履约单」，避免同批多张发货单之间互相拆单 */
let suppressFulfillmentSplit = false;

/** 采购单号：CG-年月日6位+4位顺序号（按日从 0001 起，删除不回收） */
export function genPurchaseCode(docs: PurchaseDoc[]): string {
  return genDailyCode('CG', docs.map((d) => d.code));
}

/** 采购单号分配（新）：采购单与采购履约单共用同一按日序号池，避免采购单与履约单编号冲突 */
export function genPurchaseOrderCode(apps: Pick<PurchaseApplication, 'code'>[], docs: PurchaseDoc[]): string {
  const bases = [
    ...apps.map((a) => a.code),
    ...docs.map((d) => d.parentCode ?? purchaseParentCodeOf(d.code)),
  ];
  return genDailyCode('CG', bases);
}

/**
 * 采购履约单号（分发取号）：<采购单号>-LY<m><n>，同一采购单下按履约主体 / 履约单依次取 m（n = 1）。
 * 分发给同一主体多张采购履约单时也依次取不同 m。
 */
export function nextPurchaseFulfillmentCode(parentCode: string, docs: Pick<PurchaseDoc, 'code'>[]): string {
  return nextPurchaseLyDispatchCode(parentCode, docs.map((d) => d.code));
}

/** 采购履约单派生号（分批发货 / 多次交货）：同 m 下下一个 n；未发剩余保留原采购履约单号 */
export function nextDerivedPurchaseFulfillmentCode(sourceCode: string, docs: Pick<PurchaseDoc, 'code'>[]): string {
  return nextPurchaseLyDerivedCode(sourceCode, docs.map((d) => d.code));
}

/** 采购口径单价（唯一来源：合作商报价，取消 55% 兜底） */
const purchasePriceOf = (it: { productId: string; productName?: string }, supplierId: string): number =>
  resolveSupplierQuote(supplierId, it.productId, it.productName).price;

/** 自营采购供货方：仅品牌商 / 供应商可向平台供货（服务商只承接转派，不参与自营采购） */
const isSelfPurchaseSupplier = (supplierId: string): boolean => {
  const s = useSupplierStore.getState().suppliers.find((x) => x.id === supplierId);
  return !!s && (s.types.includes('brand') || s.types.includes('supplier'));
};

/**
 * 合作模式感知的采购口径单价：
 * - 扣点模式（服务商）：采购价 = 销售实价 ×（1 − 淡茶扣点）
 * - 差价模式（服务商手工价 / 自营采购报价）：按合作商报价
 */
const coopAwarePriceOf = (child: ExternalOrder, it: { productId: string; productName?: string; price: number }, supplierId: string): number => {
  const supplier = useSupplierStore.getState().suppliers.find((s) => s.id === supplierId);
  const coopMode = child.coopMode ?? (supplier?.types.includes('service') ? 'service' : 'supplier');
  if (coopMode === 'service') return commissionPriceOf(it.price, dachaRateOf(child, supplierId));
  return purchasePriceOf(it, supplierId);
};

/** 采购类型：转派履约 / 以销定采 / 备货采购 */
const typeOfSource = (source: PurchaseDocSource): PurchaseDocType =>
  source === 'distribute' ? 'transfer' : source === 'self' ? 'sales' : 'stock';

/* ───────────────────────── 状态重算 ───────────────────────── */

const shipmentFinal = (s: PurchaseShipment) => s.status === 'accepted' || s.status === 'void';

/** 明细行累计数量（发货 / 到货 / 合格 / 签收） */
function accumulateItems(items: PurchaseDocItem[], shipments: PurchaseShipment[]): PurchaseDocItem[] {
  const active = shipments.filter((s) => s.status !== 'void');
  const sum = (productId: string, fn: (x: PurchaseShipmentItem) => number) => active
    .reduce((total, sh) => total + sh.items.filter((x) => x.productId === productId).reduce((a, x) => a + fn(x), 0), 0);
  return items.map((it) => ({
    ...it,
    shippedQty: sum(it.productId, (x) => x.qty),
    arrivalQty: sum(it.productId, (x) => x.arrivalQty ?? 0),
    qualifiedQty: sum(it.productId, (x) => x.qualifiedQty ?? 0),
    signedQty: sum(it.productId, (x) => x.signedQty ?? 0),
  }));
}

/** 采购单三块状态 + 兼容汇总状态 + 包裹镜像 */
function recalcDoc(input: PurchaseDoc): PurchaseDoc {
  const shipments = input.shipments ?? [];
  const active = shipments.filter((s) => s.status !== 'void');
  const items = accumulateItems(input.items, shipments);
  const total = items.reduce((s, i) => s + i.quantity, 0);
  const shipped = items.reduce((s, i) => s + i.shippedQty, 0);

  const confirmStatus: PurchaseConfirmStatus = input.confirmStatus
    ?? (input.status === 'pending' ? 'pending'
      : input.status === 'rejected' ? 'rejected'
        : input.status === 'cancelled' ? 'cancelled' : 'confirmed');

  const execStatus: PurchaseExecStatus = confirmStatus === 'cancelled' || confirmStatus === 'rejected'
    ? 'pending_ship'
    : total === 0 || shipped === 0 ? 'pending_ship'
      : shipped < total ? 'partial_ship'
        : active.every(shipmentFinal) ? 'completed' : 'fully_ship';

  const allPayable = active.length > 0 && active.every((s) => s.payableConfirmed);
  const amount = items.reduce((s, i) => s + i.price * i.quantity, 0);
  /* 结算状态六个值全部有写入路径：待预付 → 已预付 →（到货）待对账 → 对账中 → 结算中 → 已结算 */
  const prepayDue = input.paymentTerms?.method === 'prepay' || (!input.paymentTerms && input.paymentStage === 'prepay')
    ? Math.round(amount * (input.paymentTerms?.prepaidRatio ?? 100) / 100) : 0;
  const prepaid = prepaidOf(input);
  const inStatement = input.settleStatus === 'reconciling' || input.settleStatus === 'settling';
  const settleStatus: PurchaseSettleStatus = input.status === 'settled' || input.settleStatus === 'settled'
    ? 'settled'
    : allPayable
      ? (inStatement ? input.settleStatus! : 'pending_reconcile')
      : prepayDue > 0
        ? (prepaid >= prepayDue - 0.001 ? 'prepaid' : 'pending_prepay')
        : (input.settleStatus === 'pending_prepay' || input.settleStatus === 'prepaid' || inStatement ? 'none' : (input.settleStatus ?? 'none'));

  const status = confirmStatus === 'cancelled' ? 'cancelled' as const
    : confirmStatus === 'rejected' ? 'rejected' as const
      : confirmStatus === 'pending' ? 'pending' as const
        : settleStatus === 'settled' ? 'settled' as const
          : allPayable ? 'delivered' as const
            : items.some((i) => (i.arrivalQty ?? 0) > 0 || (i.signedQty ?? 0) > 0) ? 'received' as const
              : execStatus === 'completed' || execStatus === 'fully_ship' ? 'fully_shipped' as const
                : execStatus === 'partial_ship' ? 'partial_shipped' as const
                  : 'confirmed' as const;

  const packages: ShipmentPackage[] = active.map((sh) => ({
    id: sh.id,
    packageNo: sh.code,
    logisticsCompany: sh.logisticsCompany ?? '—',
    trackingNo: sh.trackingNo ?? '—',
    shippedAt: sh.createTime,
    items: sh.items.map((x) => ({ productId: x.productId, productName: x.productName, qty: x.qty })),
    status: sh.status === 'accepted' ? 'confirmed' : 'shipped',
    settled: sh.payableConfirmed,
    operator: sh.operator,
  }));

  const destinations = new Set(active.map((s) => s.destination));
  /* 尚无发货单时保留下单时选择的发货方式（以销定采先入仓再发货 / 直发客户）；有发货单后按实际去向派生 */
  const deliveryMode = active.length > 0
    ? (destinations.has('own_warehouse') || destinations.has('consign') ? 'warehouse' : 'direct')
    : (input.deliveryMode ?? (destinations.has('own_warehouse') || destinations.has('consign') ? 'warehouse' : 'direct'));
  const payableAmount = active.reduce((s, sh) => s + (sh.payableConfirmed ? sh.payableAmount : 0), 0);
  /* 业务类型下沉到行：一张采购单可同时含直发、入库、寄存，列表显示组合 */
  const businessTypes: PurchaseBusinessType[] = input.type === 'transfer'
    ? ['transfer']
    : [...new Set(items.flatMap((it) => (it.allocations?.length ? it.allocations : it.destination ? [{ destination: it.destination }] : [])
      .map((a) => (a.destination === 'customer' ? 'direct' : 'inbound'))))];

  return {
    ...input,
    items,
    shipments,
    packages,
    confirmStatus,
    execStatus,
    settleStatus,
    status,
    deliveryMode,
    businessTypes,
    amount,
    payableAmount: Math.max(0, payableAmount - (input.returnDeduction ?? 0)),
  };
}

/** 采购单业务类型组合文案，如「直发 + 入库」 */
export function businessTypeLabelOf(doc: PurchaseDoc): string {
  const list = doc.businessTypes ?? (doc.deliveryMode === 'direct' ? ['direct'] : ['inbound']);
  if (list.includes('transfer')) return '转派采购';
  return list.map((t) => (t === 'direct' ? '直发' : '入库')).join(' + ');
}

/** 付款条件文案 */
export function paymentTermsLabel(t?: PurchasePaymentTerms): string {
  if (!t) return '货到付款';
  if (t.method === 'prepay') return `先款后货 · 预付 ${t.prepaidRatio ?? 100}%`;
  if (t.method === 'on_delivery') return `货到付款${t.creditDays ? ` · ${t.creditDays} 天` : ''}`;
  return `账期结算${t.creditDayOfMonth ? ` · 次月 ${t.creditDayOfMonth} 日前` : t.creditDays ? ` · ${t.creditDays} 天` : ''}`;
}

/** 付款到期日 = 确认日 + 账期（次月 N 日前：确认日的次月 N 日） */
export function dueDateOf(terms: PurchasePaymentTerms | undefined, from: string): string | undefined {
  const base = new Date(`${from.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(base.getTime())) return undefined;
  if (terms?.method === 'credit' && terms.creditDayOfMonth) {
    const d = new Date(base.getFullYear(), base.getMonth() + 1, Math.min(terms.creditDayOfMonth, 28));
    return d.toISOString().slice(0, 10);
  }
  const days = terms?.creditDays ?? 0;
  if (!days) return undefined;
  base.setDate(base.getDate() + days);
  return base.toISOString().slice(0, 10);
}

/** 短少核减：按未计入需求的分配先减、再减计入需求的分配，保持合计 = 采购数量 */
export function cutPlan(it: PurchaseDocItem, qty: number): PurchaseDocItem {
  let left = qty;
  const order = [...(it.allocations ?? [])].sort((a, b) => Number(a.counted) - Number(b.counted));
  const allocations = order.map((a) => {
    if (left <= 0) return a;
    const cut = Math.min(a.qty, left);
    left -= cut;
    return cut > 0 ? { ...a, qty: a.qty - cut } : a;
  }).filter((a) => a.qty > 0);
  return { ...it, quantity: Math.max(0, it.quantity - qty), surplusQty: Math.max(0, (it.surplusQty ?? 0) - (qty - left)), allocations: allocations.length ? allocations : undefined };
}

/** 到货自动预留（规则 5）：以销定采的货过账时，按计入需求且履约单尚未发出的数量预留并生成待出库单 */
function autoReserve(doc: PurchaseDoc, items: { productId: string; qty: number }[], warehouseId: string): { ok: boolean; msg: string; codes: string[] } {
  const order = useOrderFlowStore.getState().orders.find((o) => o.id === doc.orderId);
  if (!order) return { ok: false, msg: '', codes: [] };
  const inv = useInventoryStore.getState();
  /* 其他采购单的在途数量仍占用需求；本单本次到货的数量按履约单剩余待发数量预留，尾货留可用 */
  const ledger = buildSelfLedger({
    order, outbounds: inv.outbounds,
    applications: usePurchaseStore.getState().applications,
    docs: usePurchaseStore.getState().docs.filter((d) => d.id !== doc.id),
  });
  const codes: string[] = [];
  for (const x of items) {
    const line = ledger.byProduct[x.productId];
    const need = Math.min(x.qty, line ? line.allocatable : 0);
    if (need <= 0) continue;
    const r = inv.createSalesOutbound({
      orderId: order.id, orderCode: order.code, customerName: order.customerName, warehouseId,
      items: [{ productId: x.productId, qty: need }], operator: '系统自动预留',
    });
    if (r.ok && r.doc) {
      useInventoryStore.setState((s) => ({ outbounds: s.outbounds.map((o) => (o.id === r.doc!.id ? { ...o, auto: true } : o)) }));
      codes.push(r.doc.code);
    }
  }
  return { ok: codes.length > 0, msg: '', codes };
}


/** 退货冲减应付（只记一次）：换货不冲减；退款冲减采购单应付，已预付多出的部分标记退款待处理 */
export function deductReturn(doc: PurchaseDoc, ret: PurchaseReturnDoc): PurchaseDoc {
  const items = doc.items.map((it) => {
    const line = ret.items.find((x) => x.productId === it.productId);
    return line ? { ...it, returnedQty: (it.returnedQty ?? 0) + line.qty } : it;
  });
  if (ret.scheme !== 'refund' || (doc.deductedReturns ?? []).includes(ret.id)) return { ...doc, items };
  const payableAfter = Math.max(0, (doc.payableAmount ?? 0) - ret.amount);
  const over = Math.max(0, prepaidOf(doc) - payableAfter);
  return {
    ...doc,
    items,
    returnDeduction: (doc.returnDeduction ?? 0) + ret.amount,
    deductedReturns: [...(doc.deductedReturns ?? []), ret.id],
    refundPending: over > 0.001 ? [...(doc.refundPending ?? []), { amount: over, refCode: ret.code }] : doc.refundPending,
  };
}

/* ───────────────────────── 种子数据 ───────────────────────── */

/** 由子销售订单派生初始采购单（转派直送 / 自营以销定采），并按子单履约状态生成采购发货单 */
function seedDocs(): PurchaseDoc[] {
  const docs: PurchaseDoc[] = [];
  let pkgSeq = 1;
  const inv = useInventoryStore.getState();
  const defaultOwn = inv.defaultInboundWarehouse()?.id ?? inv.ownWarehouses()[0]?.id ?? 'wh-ind-01';

  const mkShipment = (
    doc: PurchaseDoc, destination: PurchaseShipmentDestination,
    items: PurchaseShipmentItem[], status: PurchaseShipment['status'],
    payableConfirmed: boolean, codeSeq: number,
  ): PurchaseShipment => {
    const wh = destination === 'customer' ? undefined : inv.warehouses.find((w) => w.id === defaultOwn);
    return {
      id: `ps_seed_${pkgSeq}`, code: `${doc.code}-S${pad2(codeSeq)}`, docId: doc.id, docCode: doc.code,
      destination,
      warehouseId: wh?.id, warehouseName: wh?.name,
      receiverName: destination === 'customer' ? '客户' : undefined,
      items,
      logisticsCompany: '顺丰速运', trackingNo: `SF${7000000000 + pkgSeq * 13579}`,
      status, payableConfirmed,
      payableAmount: payableConfirmed ? items.reduce((s, x) => s + (x.signedQty ?? x.qty) * (doc.items.find((i) => i.productId === x.productId)?.price ?? 0), 0) : 0,
      createTime: `${doc.createTime} 09:30`,
    };
  };

  for (const o of externalOrderSeeds) {
    if (o.path === 'distribute' && o.partnerId && o.partnerName
      && ['distribute_pending', 'processed'].includes(o.processStatus)) {
      const winQuote = o.compare?.quotes.find((q) => q.supplierId === o.partnerId);
      const priceOf = o.transferSource === 'compare' && winQuote
        ? (it: { productId: string; price: number; quantity: number }) => {
          // 比单：采购价 / 结算价即比单报价（不乘扣点）
          const unit = winQuote.unitPrices?.[it.productId];
          if (unit !== undefined) return Math.round(unit);
          const totalAmt = Math.max(1, o.items.reduce((s, i) => s + i.price * i.quantity, 0));
          return Math.round((winQuote.amount * (it.price * it.quantity)) / totalAmt / Math.max(1, it.quantity));
        }
        : undefined;
      const doc = buildDoc(o, 'distribute', priceOf, o.transferTime ?? o.entryTime, { code: genPurchaseCode(docs), priceMode: priceOf ? 'compare' : undefined });
      const shipments: PurchaseShipment[] = [];
      if (o.processStatus === 'distribute_pending') {
        doc.confirmStatus = 'pending';
      } else {
        const ps = o.partnerStatus;
        if (ps === 'accepted') doc.confirmStatus = 'confirmed';
        else if (ps === 'shipping') {
          doc.confirmStatus = 'confirmed';
          doc.items.forEach((it) => {
            const q1 = Math.max(1, Math.floor(it.quantity * 0.6));
            const q2 = it.quantity - q1;
            shipments.push(mkShipment(doc, 'customer', [{ productId: it.productId, productName: it.productName, spec: it.spec, qty: q1 }], 'in_transit', false, shipments.length + 1));
            if (q2 > 0) shipments.push(mkShipment(doc, 'customer', [{ productId: it.productId, productName: it.productName, spec: it.spec, qty: q2 }], 'in_transit', false, shipments.length + 1));
          });
        } else if (ps === 'transit') {
          doc.confirmStatus = 'confirmed';
          doc.items.forEach((it) => shipments.push(mkShipment(doc, 'customer', [{ productId: it.productId, productName: it.productName, spec: it.spec, qty: it.quantity, signedQty: it.quantity }], 'pending_accept', false, shipments.length + 1)));
        } else if (ps === 'confirmed') {
          doc.confirmStatus = 'confirmed';
          doc.items.forEach((it) => shipments.push(mkShipment(doc, 'customer', [{ productId: it.productId, productName: it.productName, spec: it.spec, qty: it.quantity, signedQty: it.quantity, arrivalQty: it.quantity }], 'accepted', true, shipments.length + 1)));
        }
      }
      doc.shipments = shipments;
      docs.push(recalcDoc(doc));
    } else if (o.path === 'self' && o.selfPo && o.processStatus === 'processed') {
      const directMap = new Map<string, number>();
      for (const sh of o.selfShipments ?? []) {
        for (const it of sh.items) directMap.set(it.productId, (directMap.get(it.productId) ?? 0) + it.qty);
      }
      const remain = o.items
        .map((it) => ({ ...it, quantity: it.quantity - (directMap.get(it.productId) ?? 0) }))
        .filter((it) => it.quantity > 0);
      if (remain.length === 0) continue;
      const child = { ...o, items: remain };
      const doc = buildDoc(child, 'self', (it) => purchasePriceOf(it, o.selfPo!.supplierId), o.selfPo!.purchaseDate, { code: genPurchaseCode(docs), priceMode: 'quote' });
      const stage = o.fulfillment?.stage;
      const confirmed = stage === 'confirmed';
      const shipments: PurchaseShipment[] = [];
      if (o.selfPo!.mode === 'direct') {
        if (stage === 'transit' || confirmed) {
          doc.confirmStatus = 'confirmed';
          doc.items.forEach((it) => shipments.push(mkShipment(doc, 'customer', [{
            productId: it.productId, productName: it.productName, spec: it.spec, qty: it.quantity,
            signedQty: confirmed ? it.quantity : undefined,
          }], confirmed ? 'accepted' : 'pending_accept', confirmed, shipments.length + 1)));
        }
      } else {
        doc.confirmStatus = 'confirmed';
        const received = o.history.some((h) => h.action === '到货入库');
        if (received) {
          doc.items.forEach((it) => shipments.push(mkShipment(doc, 'own_warehouse', [{
            productId: it.productId, productName: it.productName, spec: it.spec, qty: it.quantity,
            arrivalQty: it.quantity, qualifiedQty: it.quantity,
          }], 'accepted', true, shipments.length + 1)));
        }
      }
      doc.shipments = shipments;
      docs.push(recalcDoc(doc));
    }
  }

  /** 种子：一张备货采购单，含入自有仓在途 + 寄存待入库确认两张采购发货单（演示多去向） */
  const ownWh = inv.defaultInboundWarehouse();
  const consignWh = inv.warehouses.find((w) => w.category === 'partner' && w.supplierId === '11' && (w.acceptsConsignment ?? true));
  const seedSupplier = useSupplierStore.getState().suppliers.find((s) => s.id === '11');
  if (ownWh && consignWh && seedSupplier) {
    const mkItem = (productId: string, quantity: number, destination: PurchaseShipmentDestination, wh: typeof ownWh): PurchaseDocItem => {
      const quote = resolveSupplierQuote(seedSupplier.id, productId);
      return {
        productId, productName: productNameOf(productId), spec: productSpecOf(productId),
        quantity, shippedQty: 0, price: quote.price, quotePrice: quote.price, priceMode: 'quote',
        destination, warehouseId: wh.id, warehouseName: wh.name,
      };
    };
    const items = [
      mkItem('2', 120, 'own_warehouse', ownWh),
      mkItem('15', 50, 'consign', consignWh),
    ];
    const stockCode = genPurchaseCode(docs);
    const stockDoc: PurchaseDoc = {
      id: 'po_seed_stock_1', code: stockCode, source: 'manual', type: 'stock',
      deliveryMode: 'warehouse', childOrderId: '', childOrderCode: '—', motherCode: '—',
      supplierId: seedSupplier.id, supplierName: seedSupplier.name,
      items, amount: items.reduce((s, it) => s + it.price * it.quantity, 0),
      status: 'confirmed', confirmStatus: 'confirmed', settleStatus: 'none', createTime: `${now()} 10:00`,
      packages: [], paymentStage: 'after_receipt',
      shipments: [
        {
          id: 'ps_seed_own_1', code: `${stockCode}-S01`, docId: 'po_seed_stock_1', docCode: '',
          destination: 'own_warehouse', warehouseId: ownWh.id, warehouseName: ownWh.name,
          items: [{ productId: '2', productName: productNameOf('2'), spec: productSpecOf('2'), qty: 120, arrivalQty: 0, qualifiedQty: 0, signedQty: 0 }],
          logisticsCompany: '顺丰速运', trackingNo: 'SF7000012001', expectedArrival: now(),
          status: 'in_transit', payableConfirmed: false, payableAmount: 0, createTime: `${now()} 10:10`,
        },
        {
          id: 'ps_seed_consign_1', code: `${stockCode}-S02`, docId: 'po_seed_stock_1', docCode: '',
          destination: 'consign', warehouseId: consignWh.id, warehouseName: consignWh.name,
          items: [{ productId: '15', productName: productNameOf('15'), spec: productSpecOf('15'), qty: 50, arrivalQty: 0, qualifiedQty: 0, signedQty: 0 }],
          logisticsCompany: '德邦物流', trackingNo: 'DB7000050001', expectedArrival: now(),
          status: 'pending_consign', payableConfirmed: false, payableAmount: 0, createTime: `${now()} 10:12`,
        },
      ],
      history: [{ time: `${now()} 10:00`, action: '新建采购单', detail: '备货采购 · 杭州云茶供应链管理有限公司' }],
    };
    stockDoc.shipments!.forEach((s) => { s.docCode = stockDoc.code; });
    const recalculated = recalcDoc(stockDoc);
    docs.push(recalculated);
    inv.addInTransit(ownWh.id, '2', productNameOf('2'), 120);
    inv.addInTransit(consignWh.id, '15', productNameOf('15'), 50);
  }

  /** 追加覆盖各类状态的备货采购种子单（已拒绝 / 已取消 / 已结算 / 待预付） */
  const mkStockDoc = (
    id: string,
    supplierId: string,
    productId: string,
    quantity: number,
    createTime: string,
    patch: Partial<PurchaseDoc>,
  ): PurchaseDoc | null => {
    const supplier = useSupplierStore.getState().suppliers.find((x) => x.id === supplierId);
    if (!supplier) return null;
    const quote = resolveSupplierQuote(supplier.id, productId);
    const item: PurchaseDocItem = {
      productId, productName: productNameOf(productId), spec: productSpecOf(productId),
      quantity, shippedQty: 0, price: quote.price, quotePrice: quote.price, priceMode: 'quote',
      destination: 'own_warehouse', warehouseId: ownWh?.id, warehouseName: ownWh?.name,
    };
    return {
      id, code: genPurchaseCode(docs), source: 'manual', type: 'stock',
      deliveryMode: 'warehouse', childOrderId: '', childOrderCode: '—', motherCode: '—',
      supplierId: supplier.id, supplierName: supplier.name,
      items: [item], amount: item.price * item.quantity,
      status: 'pending', confirmStatus: 'confirmed', settleStatus: 'none', createTime,
      packages: [], paymentStage: 'after_receipt', shipments: [],
      history: [{ time: createTime, action: '新建采购单', detail: `备货采购 · ${supplier.name}` }],
      ...patch,
    };
  };

  const rejected = mkStockDoc('po_seed_rejected_1', '8', '3', 40, '2026-12-08 10:00', {
    confirmStatus: 'rejected',
    history: [
      { time: '2026-12-08 10:00', action: '新建采购单', detail: '备货采购 · 四川省峨眉山竹叶青茶业有限公司' },
      { time: '2026-12-08 15:20', action: '供货方拒绝', detail: '该规格库存不足，暂无法接单' },
    ],
  });
  if (rejected) docs.push(recalcDoc(rejected));

  const cancelled = mkStockDoc('po_seed_cancelled_1', '5', '13', 20, '2026-12-09 09:30', {
    confirmStatus: 'cancelled',
    history: [
      { time: '2026-12-09 09:30', action: '新建采购单', detail: '备货采购 · 福建品品香茶业有限公司' },
      { time: '2026-12-09 11:05', action: '取消采购单', detail: '备货计划调整，取消采购' },
    ],
  });
  if (cancelled) docs.push(recalcDoc(cancelled));

  const settled = mkStockDoc('po_seed_settled_1', '4', '18', 60, '2026-12-05 09:00', {
    settleStatus: 'settled',
    history: [
      { time: '2026-12-05 09:00', action: '新建采购单', detail: '备货采购 · 云南大益茶业集团有限公司' },
      { time: '2026-12-05 10:30', action: '供货方确认', detail: '已确认，安排发货' },
      { time: '2026-12-07 14:00', action: '到货入库', detail: '杭州总仓 · 60 件全部合格' },
      { time: '2026-12-10 10:00', action: '采购结算完成', detail: '已结算' },
    ],
  });
  if (settled) {
    const price = settled.items[0].price;
    settled.shipments = [{
      id: 'ps_seed_settled_1', code: `${settled.code}-S01`, docId: settled.id, docCode: settled.code,
      destination: 'own_warehouse', warehouseId: ownWh?.id, warehouseName: ownWh?.name,
      items: [{
        productId: '18', productName: productNameOf('18'), spec: productSpecOf('18'), qty: 60,
        arrivalQty: 60, qualifiedQty: 60, signedQty: 60, batchNo: 'B20261205001',
      }],
      logisticsCompany: '顺丰速运', trackingNo: 'SF7000060001', createTime: '2026-12-05 11:00',
      status: 'accepted', payableConfirmed: true, payableAmount: price * 60,
      inboundCode: 'RK-2612070001', operator: '仓管',
    }];
    docs.push(recalcDoc(settled));
  }

  /* 先款后货（预付 30%）：预付款未足额 → 待预付，供货方暂不能发货 */
  const prepay = mkStockDoc('po_seed_prepay_1', '3', '30', 15, '2026-12-16 10:20', {
    paymentStage: 'prepay', paymentTerms: { method: 'prepay', prepaidRatio: 30 },
    prepayments: [{ id: 'ppay_seed_prepay_1', amount: 150, date: '2026-12-17 10:00', method: '银行转账', voucher: '预付款回单.jpg', operator: '财务', remark: '首批预付款（未足额）' }],
    history: [
      { time: '2026-12-16 10:20', action: '新建采购单', detail: '备货采购 · 八马茶业股份有限公司 · 先款后货 · 预付 30%' },
      { time: '2026-12-16 11:00', action: '供货方确认', detail: '已确认，等待预付货款' },
      { time: '2026-12-17 10:00', action: '预付款到账', detail: '¥150 · 未达到发货前应付，暂不能发货' },
    ],
  });
  if (prepay) docs.push(recalcDoc(prepay));
  /* 先款后货（预付 30%）：预付款已足额 → 已预付，可以发货 */
  const prepaidDoc = mkStockDoc('po_seed_prepay_2', '2', '5', 20, '2026-12-17 09:30', {
    paymentStage: 'prepay', paymentTerms: { method: 'prepay', prepaidRatio: 30 },
    history: [
      { time: '2026-12-17 09:30', action: '新建采购单', detail: '备货采购 · 福建正山堂茶业有限责任公司 · 先款后货 · 预付 30%' },
      { time: '2026-12-17 10:10', action: '供货方确认', detail: '已确认，等待预付货款' },
      { time: '2026-12-18 09:00', action: '预付款到账', detail: '已达到发货前应付，可以发货' },
    ],
  });
  if (prepaidDoc) {
    const due = Math.round(prepaidDoc.items[0].price * prepaidDoc.items[0].quantity * 30 / 100);
    prepaidDoc.prepayments = [{ id: 'ppay_seed_prepay_2', amount: due, date: '2026-12-18 09:00', method: '银行转账', operator: '财务', remark: '发货前预付 30%' }];
    docs.push(recalcDoc(prepaidDoc));
  }

  /* 种子编号升版：采购单号保留为 parentCode，采购履约单号 = <采购单号>-LY11（首发 m=1 n=1） */
  for (const d of docs) {
    if (/^CG-\d{10}$/.test(d.code)) {
      const base = d.code;
      d.parentCode = base;
      d.code = `${base}-LY11`;
      for (const s of d.shipments ?? []) {
        s.docCode = d.code;
        if (s.code.startsWith(`${base}-S`)) s.code = `${base}-LY11-S${s.code.slice(`${base}-S`.length)}`;
      }
      for (const s of d.packages ?? []) {
        if (s.packageNo.startsWith(`${base}-S`)) s.packageNo = `${base}-LY11-S${s.packageNo.slice(`${base}-S`.length)}`;
      }
    }
  }
  return docs;
}

/* ───────────────────────── 构造采购单 ───────────────────────── */

interface BuildOpts { code?: string; parentCode?: string; id?: string; priceMode?: PurchasePriceMode }

/** 构造一张采购单（不含状态后处理） */
function buildDoc(
  child: ExternalOrder,
  source: PurchaseDocSource,
  priceOf: ((it: { productId: string; productName?: string; price: number; quantity: number }) => number) | undefined,
  createTime: string,
  opts?: BuildOpts,
): PurchaseDoc {
  const supplierId = child.partnerId ?? child.selfPo?.supplierId ?? '';
  const supplier = useSupplierStore.getState().suppliers.find((s) => s.id === supplierId);
  const serviceMode = (child.coopMode ?? (supplier?.types.includes('service') ? 'service' : 'supplier')) === 'service';
  const priceMode: PurchasePriceMode = opts?.priceMode ?? (serviceMode ? 'commission' : 'quote');
  const rate = dachaRateOf(child, supplierId);
  const items: PurchaseDocItem[] = child.items.map((it) => {
    const quote = resolveSupplierQuote(supplierId, it.productId, it.productName);
    const price = priceOf ? priceOf(it) : coopAwarePriceOf(child, it, supplierId);
    return {
      productId: it.productId, productName: it.productName, spec: it.spec,
      quantity: it.quantity, shippedQty: 0, price, quotePrice: quote.price,
      priceMode,
      dachaRate: rate,
      platformRate: orderPlatformRate(child),
      ...(priceMode === 'commission' || priceMode === 'compare' ? { dachaRate: rate } : {}),
    };
  });
  return recalcDoc({
    id: opts?.id ?? `po_${child.id}`,
    code: opts?.code ?? `CG-${child.id}`,
    parentCode: opts?.parentCode,
    source,
    type: typeOfSource(source),
    deliveryMode: 'direct',
    childOrderId: child.id,
    childOrderCode: child.code,
    motherCode: child.parentCode ?? child.code,
    supplierId,
    supplierName: child.partnerName ?? child.selfPo?.supplierName ?? supplier?.name ?? '',
    items,
    amount: items.reduce((s, it) => s + it.price * it.quantity, 0),
    status: 'pending',
    confirmStatus: source === 'self' ? 'confirmed' : 'pending',
    createTime,
    packages: [],
    shipments: [],
    orderId: child.id,
    paymentStage: 'after_receipt',
    history: [{ time: createTime, action: '生成采购单', detail: `${typeOfSource(source)} · ${supplier?.name ?? ''}` }],
  });
}

interface CreateInput {
  child: ExternalOrder;
  source: PurchaseDocSource;
  itemSubset?: { productId: string; quantity: number }[];
  priceOf?: (it: { productId: string; productName?: string; price: number; quantity: number }) => number;
  priceMode?: PurchasePriceMode;
  deliveryMode?: 'direct' | 'warehouse';
  supplierId?: string;
  supplierName?: string;
  applicationId?: string;
  destinations?: { productId: string; destination: PurchaseShipmentDestination; warehouseId?: string }[];
}

/** 直接新建采购单（备货采购 / 以销定采） */
export interface NewPurchaseOrderInput {
  type: 'stock' | 'sales';
  source?: PurchaseDocSource;
  supplierId: string;
  supplierName: string;
  paymentStage?: 'prepay' | 'after_receipt';
  /** 付款条件三要素 */
  paymentTerms?: PurchasePaymentTerms;
  applicationId?: string;
  order?: ExternalOrder;
  /** 采购申请转单时直接带入的履约单信息（无需再传整单对象） */
  orderId?: string;
  orderCode?: string;
  motherCode?: string;
  /** 以销定采：先入仓再发货 / 直发客户 */
  deliveryMode?: 'warehouse' | 'direct';
  /** 以销定采：多余数量去向 */
  surplusDestination?: 'own_warehouse' | 'consign';
  surplusWarehouseId?: string;
  surplusWarehouseName?: string;
  /** 以销定采：申请数量合计 */
  requestedAmount?: number;
  items: {
    productId: string;
    quantity: number;
    price?: number;
    /** 申请数量（实际采购数量可大于申请数量） */
    requestedQty?: number;
    destination: PurchaseShipmentDestination;
    warehouseId?: string;
    warehouseName?: string;
    /** 整箱采购开关 */
    fullCase?: boolean;
    /** 计划分配（去向行） */
    allocations?: PurchaseAllocation[];
  }[];
}

/** 生成采购单弹窗的一行输入 */
export interface ApplicationDocItemInput {
  productId: string;
  price: number;
  /** 采购数量 */
  quantity: number;
  /** 整箱采购 */
  fullCase?: boolean;
  /** 计划分配：合计 = 采购数量；计入需求合计 ≤ 申请数量 */
  allocations: { destination: PurchaseShipmentDestination; warehouseId?: string; qty: number; counted: boolean; consignDropship?: boolean }[];
}

/** 采购单分发弹窗：一张采购履约单 TAB 的配置（供货方 + 各商品去向行与数量） */
export interface PurchaseDispatchPlanInput {
  supplierId: string;
  supplierName: string;
  paymentTerms?: PurchasePaymentTerms;
  items: {
    productId: string;
    price: number;
    /** 采购数量（= 各去向行采购数量合计，可因整箱多采大于采购交货数量） */
    quantity: number;
    /**
     * 采购交货数量：该 TAB 拆出的商品数量（采购后要交货给客户的数量，不支持只发部分）。
     * 必须 ≤ 采购单待采购数量；以销定采须满足 入仓后发货数量 + 直发客户数量 = 采购交货数量。
     * 不传时按采购数量处理（备货采购）。
     */
    deliveryQty?: number;
    fullCase?: boolean;
    allocations: {
      destination: PurchaseShipmentDestination;
      warehouseId?: string;
      /** 去向采购数量 */
      qty: number;
      /** 入仓后发货数量（入自有仓 / 入外部仓 / 寄存合作仓）；直发客户即直发数量 */
      shipQty?: number;
    }[];
  }[];
}

/** 付款条件默认值：取合作商档案的结算方式（先款结 → 先款后货；见票结 → 货到付款；其余 → 账期结算） */
export function defaultPaymentTermsOf(supplierId: string): PurchasePaymentTerms {
  const s = useSupplierStore.getState().suppliers.find((x) => x.id === supplierId);
  const m = s?.settlementMethod;
  if (m === 'prepaid') return { method: 'prepay', prepaidRatio: 30 };
  if (m === 'invoice') return { method: 'on_delivery', creditDays: 15 };
  const days = Number((s?.paymentTerms ?? '').match(/(\d+)\s*天/)?.[1]);
  return { method: 'credit', creditDays: days > 0 ? days : 30 };
}

/** 先款后货：发货前应付 = 采购金额 × 预付比例 */
export function prepayDueOf(doc: PurchaseDoc): number {
  const method = doc.paymentTerms?.method ?? (doc.paymentStage === 'prepay' ? 'prepay' : 'after_receipt');
  if (method !== 'prepay') return 0;
  const ratio = doc.paymentTerms?.prepaidRatio ?? 100;
  return Math.round(doc.amount * ratio / 100);
}
/** 采购单已到账预付款 */
export const prepaidOf = (doc: PurchaseDoc): number => (doc.prepayments ?? []).reduce((s, p) => s + p.amount, 0);
/** 预付款是否到账（发货拦截用） */
export const isPrepaidEnough = (doc: PurchaseDoc): boolean => prepaidOf(doc) >= prepayDueOf(doc) - 0.001;

/** 一行的「计入需求」数量（无计划分配的旧单：入库按采购数量，直发按采购数量，尾货 = 采购数量 − 申请数量不计入） */
export function countedQtyOf(it: PurchaseDocItem): number {
  if (it.allocations?.length) return it.allocations.filter((a) => a.counted).reduce((s, a) => s + a.qty, 0);
  return Math.min(it.quantity, it.requestedQty && it.requestedQty > 0 ? it.requestedQty : it.quantity);
}

/** 合作商档案：是否允许拆箱（未维护默认允许） */
export const supplierAllowsSplit = (supplierId: string): boolean =>
  useSupplierStore.getState().suppliers.find((x) => x.id === supplierId)?.allowSplit !== false;

interface PurchaseState {
  docs: PurchaseDoc[];
  /** 采购申请（单据化，暂不审批） */
  applications: PurchaseApplication[];
  /** 采购退货单 */
  returns: PurchaseReturnDoc[];

  /* ── 采购申请 ── */
  createApplication: (input: {
    source?: PurchaseApplication['source'];
    /** 采购场景：采购备货（默认）/ 以销定采 */
    kind?: PurchaseApplication['kind'];
    /** 第三版：入库采购 / 直发采购 */
    purchaseType?: 'inbound' | 'direct';
    /** 以销定采：是否允许供货方直发客户（false = 只能入库采购） */
    allowDirect?: boolean;
    /** 预选供货方（以销定采由采购在生成采购单时决定，不再由自营指定） */
    supplierId?: string;
    supplierName?: string;
    orderId?: string;
    orderCode?: string;
    items: PurchaseApplicationItem[];
    expectedDate?: string;
    applicant?: string;
    remark?: string;
  }) => PurchaseApplication;
  /** 库存预警自动生成采购申请（备货采购）：跳过已在待下单申请中的商品，无新增返回 null */
  createWarningApplication: (items: {
    productId: string;
    productName: string;
    qty: number;
    destination?: PurchaseShipmentDestination;
    warehouseId?: string;
    warehouseName?: string;
  }[], remark?: string) => PurchaseApplication | null;
  cancelApplication: (id: string) => void;
  /** 采购申请 → 采购单：同一供货方的需求合成一张采购单；只转勾选的商品行，其余留在申请里（部分转单） */
  createDocFromApplication: (id: string, input: {
    supplierId: string;
    supplierName: string;
    paymentTerms: PurchasePaymentTerms;
    items: ApplicationDocItemInput[];
  }) => { ok: boolean; msg: string; doc?: PurchaseDoc; docs?: PurchaseDoc[] };

  /** 采购单分发：按拆出的多个采购履约单 TAB 一次生成多张采购履约单 */
  dispatchApplication: (id: string, plans: PurchaseDispatchPlanInput[]) => { ok: boolean; msg: string; docs?: PurchaseDoc[] };

  /* ── 采购单 ── */
  createDoc: (input: NewPurchaseOrderInput) => { ok: boolean; msg: string; doc?: PurchaseDoc };
  /** 由子销售订单生成采购单（转派 1:1 / 自营以销定采） */
  createFromChild: (input: CreateInput) => PurchaseDoc;
  confirmDoc: (docId: string) => { ok: boolean; msg: string };
  rejectDoc: (docId: string, reason?: string) => void;
  cancelDoc: (docId: string) => { ok: boolean; msg: string };
  /** 代登记发货 → 采购发货单（可按计划分配行发货） */
  registerShipmentByDoc: (docId: string, input: {
    destination: PurchaseShipmentDestination;
    warehouseId?: string;
    items: { productId: string; qty: number; batchNo?: string; productionDate?: string; allocationId?: string }[];
    logisticsCompany?: string;
    trackingNo?: string;
    expectedArrival?: string;
    operator?: string;
  }) => { ok: boolean; msg: string; shipment?: PurchaseShipment };
  /** 原地寄存一步入库：登记寄存发货并直接确认寄存入库（货本来就在供货方自己仓里） */
  registerConsignInbound: (docId: string, input: {
    warehouseId: string;
    items: { productId: string; qty: number; allocationId?: string; batchNo: string; productionDate?: string }[];
    operator?: string;
  }) => { ok: boolean; msg: string };
  /** 按计划一键生成发货单：入库 / 寄存的未发分配各生成一张发货单；直发需填物流，返回需手工登记的直发数量 */
  shipByPlan: (docId: string, operator?: string) => { ok: boolean; msg: string; made: number };
  /** 寄存入库确认（合作商 / 采购员代操作）；实存不能超过发货数量；寄存并代发自动预留并生成出库单 */
  confirmConsignInbound: (docId: string, shipmentId: string, input: {
    items: { productId: string; qty: number; batchNo: string; productionDate?: string }[];
    operator?: string;
  }) => { ok: boolean; msg: string };
  /** 到货自动预留：按「计入需求」的数量为履约单预留并生成待出库单（自营确认后仓库出库） */
  autoReserveByShipment: (docId: string, shipmentId: string, items: { productId: string; qty: number; counted?: boolean }[]) => { ok: boolean; msg: string; codes: string[] };
  /** 确认交付 → 确认应付 */
  confirmPayable: (docId: string, shipmentId: string, input?: {
    items?: { productId: string; signedQty: number }[];
    diffQty?: number;
    diffNote?: string;
    operator?: string;
  }) => { ok: boolean; msg: string };
  /** 关闭短少部分：核减采购单该行数量，发货单按实到完结 */
  closeShortage: (docId: string, shipmentId: string, input?: { items: { productId: string; signedQty: number }[] }) => { ok: boolean; msg: string };
  /** 标记采购单已结算（由采购结算单办结联动） */
  settleDoc: (docId: string) => void;
  /** 回写采购单结算状态（结算单生成 / 确认 / 办结联动） */
  patchSettle: (docId: string, status: PurchaseSettleStatus) => void;
  /** 预付款登记（直接挂采购单；到账金额达到发货前应付 → 已预付） */
  registerPrepayment: (docId: string, input: { amount: number; date: string; method?: string; voucher?: string; operator?: string; remark?: string }) => { ok: boolean; msg: string };
  /** 修改采购单付款条件（未到货确认应付前可改） */
  updatePaymentTerms: (docId: string, terms: PurchasePaymentTerms) => { ok: boolean; msg: string };

  /* ── 采购退货 ── */
  createReturn: (input: {
    docId: string;
    shipmentId?: string;
    items: { productId: string; qty: number }[];
    reason: string;
    scheme?: 'refund' | 'replace';
    source?: PurchaseReturnDoc['source'];
    operator?: string;
  }) => { ok: boolean; msg: string; doc?: PurchaseReturnDoc };
  confirmReturn: (id: string) => { ok: boolean; msg: string };
  /** 采购退货出库完成（自有仓） */
  markReturnShipped: (id: string, input: { logisticsCompany: string; trackingNo: string; operator?: string }) => { ok: boolean; msg: string };
  /** 代确认收货 / 寄存库存收回 → 退货完成，冲减应付 */
  completeReturn: (id: string, operator?: string) => { ok: boolean; msg: string };
  cancelReturn: (id: string) => void;

  /* ── 兼容旧接口（按履约单号） ── */
  findByChild: (childCode: string) => PurchaseDoc | undefined;
  findByOrderId: (orderId: string) => PurchaseDoc | undefined;
  confirmByChild: (childCode: string) => void;
  registerShipment: (childCode: string, input: { logisticsCompany: string; trackingNo: string; items: { productId: string; qty: number }[]; operator?: string }) => { ok: boolean; msg: string };
  /** 方案 A 部分发货：将本次已发货的包裹与商品从原采购单拆出，关联到新履约单；原单保留未发剩余 */
  splitShipmentForNewChild: (docId: string, shipmentId: string, target: { childOrderId: string; childOrderCode: string; motherCode: string }) => void;
  /** 自营出库部分发货：按实发数量把原履约单的采购申请 / 未发货采购单拆给新履约单 */
  splitSourcesForNewChild: (
    sourceOrderId: string,
    target: { childOrderId: string; childOrderCode: string; motherCode: string },
    lines: { productId: string; productName: string; qty: number }[],
  ) => void;
  voidPackage: (childCode: string, packageId: string) => { ok: boolean; msg: string };
  deliverPackage: (childCode: string, packageId: string) => void;
  deliverAllByChild: (childCode: string) => void;
  confirmAllByChild: (childCode: string) => void;
  /** 按发货单妥投（履约单维度定位供货方直发包裹）：在途包裹 → 待确收 */
  deliverPackageOfOrder: (orderId: string, shipmentId: string) => { ok: boolean; msg: string };
  /** 按发货单确认收货（履约单维度定位供货方直发包裹）：仅已妥投包裹可确收，同时确认应付 */
  confirmPackageOfOrder: (orderId: string, shipmentId: string) => { ok: boolean; msg: string };
  settleByChild: (childCode: string, packageNos?: string[]) => void;
  removeByChild: (childCode: string) => void;
  /** 履约单部分转出：按商品扣减该履约单下采购单的未发货数量（扣到 0 的行删除，整单无行则作废） */
  reduceUnshippedByChild: (childCode: string, lines: { productName: string; quantity: number }[]) => void;
  receiveByChild: (childCode: string) => void;
  listByChildOrder: (childOrderId: string) => PurchaseDoc[];
}

export const usePurchaseStore = create<PurchaseState>()(persist((set, get) => {
  const patchDoc = (id: string, fn: (d: PurchaseDoc) => PurchaseDoc) => {
    set((s) => ({ docs: s.docs.map((d) => (d.id === id ? recalcDoc(fn(d)) : d)) }));
  };
  const docOfChild = (childCode: string) => get().docs.find((d) => d.childOrderCode === childCode);

  const buildDocByInput = (input: NewPurchaseOrderInput): PurchaseDoc => {
    const supplier = useSupplierStore.getState().suppliers.find((s) => s.id === input.supplierId);
    const items: PurchaseDocItem[] = input.items
      .filter((it) => it.quantity > 0)
      .map((it) => {
        const quote = resolveSupplierQuote(input.supplierId, it.productId);
        return {
          productId: it.productId,
          productName: productNameOf(it.productId),
          spec: productSpecOf(it.productId),
          quantity: it.quantity,
          shippedQty: 0,
          price: it.price ?? quote.price,
          quotePrice: quote.price,
          priceMode: 'quote' as PurchasePriceMode,
          requestedQty: it.requestedQty,
          destination: it.destination,
          warehouseId: it.warehouseId,
          warehouseName: it.warehouseName,
          fullCase: it.fullCase,
          allocations: it.allocations,
        };
      });
    void supplier;
    const terms: PurchasePaymentTerms = input.paymentTerms
      ?? { method: input.paymentStage === 'prepay' ? 'prepay' : 'on_delivery' };
    const parentApp = input.applicationId ? get().applications.find((a) => a.id === input.applicationId) : undefined;
    const parentCode = parentApp?.code ?? genPurchaseOrderCode(get().applications, get().docs);
    const docCode = nextPurchaseFulfillmentCode(parentCode, get().docs);
    return recalcDoc({
      id: `po_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      code: docCode,
      parentCode,
      source: input.source ?? 'manual',
      type: input.type,
      deliveryMode: input.deliveryMode ?? (input.items.every((it) => it.destination === 'customer') ? 'direct' : 'warehouse'),
      childOrderId: input.order?.id ?? input.orderId ?? '',
      childOrderCode: input.order?.code ?? input.orderCode ?? '—',
      motherCode: input.order?.parentCode ?? input.order?.code ?? input.motherCode ?? input.orderCode ?? '—',
      supplierId: input.supplierId,
      supplierName: input.supplierName,
      items,
      amount: items.reduce((s, it) => s + it.price * it.quantity, 0),
      status: 'pending',
      confirmStatus: 'pending',
      settleStatus: terms.method === 'prepay' ? 'pending_prepay' : 'none',
      createTime: nowMin(),
      packages: [],
      shipments: [],
      orderId: input.order?.id ?? input.orderId,
      applicationId: input.applicationId,
      paymentStage: terms.method === 'prepay' ? 'prepay' : 'after_receipt',
      paymentTerms: terms,
      surplusDestination: input.surplusDestination,
      surplusWarehouseId: input.surplusWarehouseId,
      surplusWarehouseName: input.surplusWarehouseName,
      requestedAmount: input.requestedAmount,
      history: [{ time: nowMin(), action: '新建采购单', detail: `${input.type === 'stock' ? '备货采购' : '以销定采'} · ${input.supplierName}` }],
    });
  };

  const seed = seedDocs();
  /** 种子采购申请：一条待下单、一条已转采购单 */
  const seedApplications: PurchaseApplication[] = [
    {
      id: 'pa_seed_1', code: 'CG-2612010001', source: 'warning', kind: 'stock',
      items: [
        { productId: '7', productName: productNameOf('7'), spec: '50g/罐', qty: 60, destination: 'own_warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓' },
        { productId: '21', productName: productNameOf('21'), spec: productSpecOf('21'), qty: 200, destination: 'own_warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓' },
      ],
      expectedDate: '2026-12-10', applicant: '采购员小陈', createTime: '2026-12-01 10:20', status: 'pending',
      remark: '安全库存预警转采购申请',
    },
    ...(seed[0] ? [{
      id: 'pa_seed_2', code: seed[0]?.parentCode ?? 'CG-2612010002', source: 'shortage' as const, kind: 'sales' as const,
      items: seed[0].items.map((it) => ({
        productId: it.productId, productName: it.productName, spec: it.spec, qty: it.quantity,
        destination: 'customer' as const,
      })),
      expectedDate: '2026-12-05', applicant: '销售运营', createTime: seed[0].createTime, status: 'ordered' as const,
      docCode: seed[0].code, remark: '直接下单补录的需求来源',
    }] : []),
    {
      id: 'pa_seed_3', code: 'CG-2612020001', source: 'manual', kind: 'stock',
      items: [
        { productId: '10', productName: productNameOf('10'), spec: productSpecOf('10'), qty: 30, destination: 'own_warehouse', warehouseId: 'wh-ind-02', warehouseName: '武夷仓区' },
      ],
      expectedDate: '2026-12-12', applicant: '采购员小陈', createTime: '2026-12-02 09:40', status: 'cancelled',
      remark: '备货计划调整，申请已取消',
    },
    {
      /* 以销定采 · 待下单 · 允许直发客户（关联自营待接单订单 XS-2612190001） */
      id: 'pa_seed_4', code: 'CG-2612190001', source: 'shortage', kind: 'sales', allowDirect: true,
      orderId: 'eo_self_pending_1', orderCode: 'XS-2612190001',
      items: [
        { productId: '1', productName: productNameOf('1'), spec: productSpecOf('1'), qty: 20, destination: 'customer' },
      ],
      expectedDate: '2026-12-23', applicant: '自营运营', createTime: '2026-12-19 09:35', status: 'pending',
      remark: '以销定采 · XS-2612190001 · 允许直发客户',
    },
    {
      /* 以销定采 · 待下单 · 不允许直发（仅入库采购，到货后回自营订单出库发货） */
      id: 'pa_seed_5', code: 'CG-2612190002', source: 'shortage', kind: 'sales', allowDirect: false,
      orderId: 'eo_self_pending_2', orderCode: 'XS-2612190002',
      items: [
        { productId: '2', productName: productNameOf('2'), spec: productSpecOf('2'), qty: 30, destination: 'own_warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓' },
        { productId: '5', productName: productNameOf('5'), spec: productSpecOf('5'), qty: 10, destination: 'own_warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓' },
      ],
      expectedDate: '2026-12-25', applicant: '自营运营', createTime: '2026-12-19 10:15', status: 'pending',
      remark: '以销定采 · XS-2612190002 · 仅入库采购',
    },
    {
      /* 自营补货 · 待下单 · 入库到寄存合作仓 */
      id: 'pa_seed_6', code: 'CG-2612170001', source: 'selfop', kind: 'stock',
      items: [
        { productId: '15', productName: productNameOf('15'), spec: productSpecOf('15'), qty: 50, destination: 'consign', warehouseId: 'wh-pt-11-pw1', warehouseName: '云茶滨江中心仓' },
      ],
      expectedDate: '2026-12-21', applicant: '自营运营', createTime: '2026-12-17 14:20', status: 'pending',
      remark: '自营履约发起备货采购 · 寄存合作仓',
    },
    {
      /* 自营补货 · 已转采购单 · 多商品多去向（入自有仓 + 寄存合作仓），关联种子采购单 po_seed_stock_1 */
      id: 'pa_seed_7', code: seed.find((d) => d.id === 'po_seed_stock_1')?.parentCode ?? 'CG-2612160001', source: 'selfop', kind: 'stock',
      items: (() => {
        const stockDoc = seed.find((d) => d.id === 'po_seed_stock_1');
        if (stockDoc) {
          return stockDoc.items.map((it) => ({
            productId: it.productId, productName: it.productName, spec: it.spec, qty: it.quantity,
            destination: it.destination ?? ('own_warehouse' as const),
            warehouseId: it.warehouseId, warehouseName: it.warehouseName,
          }));
        }
        return [
          { productId: '2', productName: productNameOf('2'), spec: productSpecOf('2'), qty: 120, destination: 'own_warehouse' as const, warehouseId: 'wh-ind-01', warehouseName: '杭州总仓' },
          { productId: '15', productName: productNameOf('15'), spec: productSpecOf('15'), qty: 50, destination: 'consign' as const, warehouseId: 'wh-pt-11-pw1', warehouseName: '云茶滨江中心仓' },
        ];
      })(),
      expectedDate: '2026-12-20', applicant: '自营运营', createTime: '2026-12-16 09:20', status: 'ordered',
      docCode: seed.find((d) => d.id === 'po_seed_stock_1')?.code,
      remark: '自营补货申请已转采购单（入自有仓 + 寄存合作仓）',
    },
    {
      /* 以销定采 · 已取消（订单改由平台仓发货） */
      id: 'pa_seed_8', code: 'CG-2612150001', source: 'shortage', kind: 'sales', allowDirect: true,
      orderId: 'eo_self_confirmed_2', orderCode: 'XS-2612150002',
      items: [
        { productId: '1', productName: productNameOf('1'), spec: productSpecOf('1'), qty: 12, destination: 'customer' },
        { productId: '13', productName: productNameOf('13'), spec: productSpecOf('13'), qty: 6, destination: 'customer' },
      ],
      expectedDate: '2026-12-18', applicant: '自营运营', createTime: '2026-12-15 10:10', status: 'cancelled',
      remark: '订单改由平台仓发货，以销定采申请取消',
    },
  ];
  /** 种子采购退货：基于真实种子采购单派生，覆盖待确认 / 已确认 / 待出库 / 退货中 / 待供货方 / 已完成 / 已取消 */
  const seedReturns: PurchaseReturnDoc[] = (() => {
    const list: PurchaseReturnDoc[] = [];
    const docOf = (id: string) => seed.find((d) => d.id === id);
    const mk = (
      id: string, code: string, docId: string, productId: string, qty: number,
      status: PurchaseReturnDoc['status'], scheme: PurchaseReturnDoc['scheme'], consign: boolean,
      reason: string, createTime: string, source: PurchaseReturnSource = 'manual',
    ) => {
      const doc = docOf(docId);
      const it = doc?.items.find((x) => x.productId === productId);
      if (!doc || !it) return;
      const q = Math.min(qty, it.quantity);
      list.push({
        id, code, source,
        docId: doc.id, docCode: doc.code, supplierId: doc.supplierId, supplierName: doc.supplierName,
        items: [{ productId: it.productId, productName: it.productName, spec: it.spec, qty: q, price: it.price, amount: q * it.price }],
        amount: q * it.price, reason, scheme, consign, status, createTime,
      });
    };
    mk('pr_seed_1', 'CGTH-2612120001', 'po_seed_stock_1', '2', 5, 'pending', 'refund', false, '入库后发现受潮', '2026-12-12 15:10');
    mk('pr_seed_2', 'CGTH-2612120002', 'po_seed_settled_1', '18', 3, 'confirmed', 'replace', false, '包装破损，申请换货', '2026-12-12 16:30');
    mk('pr_seed_3', 'CGTH-2612130001', 'po_seed_settled_1', '18', 2, 'pending_outbound', 'refund', false, '日期喷码不清晰', '2026-12-13 10:00');
    mk('pr_seed_4', 'CGTH-2612140001', 'po_seed_settled_1', '18', 2, 'returning', 'refund', false, '客户反馈口感异常', '2026-12-14 11:20');
    mk('pr_seed_5', 'CGTH-2612140002', 'po_seed_stock_1', '15', 10, 'pending_supplier', 'refund', true, '寄存仓临期批次退回', '2026-12-14 14:00');
    mk('pr_seed_6', 'CGTH-2612150001', 'po_seed_settled_1', '18', 4, 'done', 'refund', false, '到货数量短少，退回冲减应付', '2026-12-15 09:30');
    mk('pr_seed_7', 'CGTH-2612150002', 'po_seed_stock_1', '2', 1, 'cancelled', 'refund', false, '误操作发起，已撤回', '2026-12-15 10:10');
    return list;
  })();


  /** 发货前校验：采购单已确认、先款后货须预付到账 */
  const canShipCheck = (doc: PurchaseDoc): string | null => {
    if (doc.confirmStatus !== 'confirmed') return '采购单尚未确认，不能发货';
    if (prepayDueOf(doc) > 0 && !isPrepaidEnough(doc)) {
      return `先款后货：预付款未到账，不能发货（已到账 ¥${prepaidOf(doc).toLocaleString()} / 发货前应付 ¥${prepayDueOf(doc).toLocaleString()}）`;
    }
    return null;
  };
  /** 一行按计划分配的剩余可发数量（无分配行的旧单按商品行剩余） */
  const remainingOf = (doc: PurchaseDoc, productId: string, allocationId?: string) => {
    const it = doc.items.find((x) => x.productId === productId);
    if (!it) return 0;
    if (!allocationId || !it.allocations?.length) return it.quantity - it.shippedQty;
    const alloc = it.allocations.find((a) => a.id === allocationId);
    if (!alloc) return 0;
    const shipped = (doc.shipments ?? []).filter((s) => s.status !== 'void')
      .reduce((s, sh) => s + sh.items.filter((x) => x.productId === productId && x.allocationId === allocationId).reduce((a, x) => a + x.qty, 0), 0);
    return alloc.qty - shipped;
  };
  type ShipLine = { productId: string; qty: number; batchNo?: string; productionDate?: string; allocationId?: string };
  const buildShipmentLines = (doc: PurchaseDoc, input: { items: ShipLine[] }) => {
    const lines = input.items.filter((x) => x.qty > 0);
    if (lines.length === 0) return { msg: '请填写本次发货数量', lines: [] as ShipLine[] };
    for (const line of lines) {
      const left = remainingOf(doc, line.productId, line.allocationId);
      const name = productNameOf(line.productId);
      if (left <= 0) return { msg: `${name} 该去向已无剩余可发数量`, lines: [] as ShipLine[] };
      if (line.qty > left) return { msg: line.allocationId ? `${name} 本次发货数量超出该去向剩余可发（${left}）` : `${name} 本次发货数量超出剩余可发（${left}）`, lines: [] as ShipLine[] };
    }
    return { msg: '', lines };
  };
  /** 新建一张采购发货单并写入采购单（入仓 / 寄存加在途） */
  const appendShipment = (doc: PurchaseDoc, shipment: PurchaseShipment, detail: string) => {
    if (shipment.destination !== 'customer' && shipment.warehouseId) {
      for (const l of shipment.items) useInventoryStore.getState().addInTransit(shipment.warehouseId!, l.productId, productNameOf(l.productId), l.qty);
    }
    patchDoc(doc.id, (d) => ({
      ...d,
      shipments: [...(d.shipments ?? []), shipment],
      history: [...(d.history ?? []), { time: nowMin(), action: '登记发货', detail: `${shipment.code} · ${detail}` }],
    }));
  };
  /**
   * 分批发货成对拆单（方案 A，含转派采购履约单）：
   * 首次交货只发出部分 → 发出部分生成新采购履约单（同 m 下一个 n）并由新销售履约单承接（同 m 下一个 n）；
   * 未发剩余保留原采购履约单与原编号；销售侧同步拆单，采购履约单与销售履约单始终 1:1。
   */
  const splitRemainderToNewFulfillment = (docId: string, shipmentId: string) => {
    const doc = get().docs.find((d) => d.id === docId);
    if (!doc || !doc.parentCode) return;
    if ((doc.shipments ?? []).some((s) => s.id !== shipmentId && s.status !== 'void')) return;
    const ship = (doc.shipments ?? []).find((s) => s.id === shipmentId);
    if (!ship) return;
    const sentOfProduct = (productId: string) => ship.items.filter((x) => x.productId === productId).reduce((s, x) => s + x.qty, 0);
    const sentOfAlloc = (productId: string, allocId: string) => ship.items
      .filter((x) => x.productId === productId && x.allocationId === allocId).reduce((s, x) => s + x.qty, 0);

    /* 未发剩余（保留在原采购履约单） */
    const leftItems = doc.items.map((it) => {
      if (it.allocations?.length) {
        const allocs = it.allocations.map((a) => ({ ...a, qty: a.qty - sentOfAlloc(it.productId, a.id) })).filter((a) => a.qty > 0);
        return { it, qty: allocs.reduce((s, a) => s + a.qty, 0), allocs };
      }
      return { it, qty: it.quantity - sentOfProduct(it.productId), allocs: undefined as PurchaseAllocation[] | undefined };
    }).filter((x) => x.qty > 0);
    if (leftItems.length === 0) return;

    /* 本次发出部分（拆出到新采购履约单） */
    const sentItems: PurchaseDocItem[] = doc.items.map((it): PurchaseDocItem | null => {
      const allocs = it.allocations?.length
        ? it.allocations.map((a) => ({ ...a, qty: sentOfAlloc(it.productId, a.id) })).filter((a) => a.qty > 0)
        : it.allocations;
      const qty = it.allocations?.length ? allocs!.reduce((s, a) => s + a.qty, 0) : sentOfProduct(it.productId);
      return qty > 0 ? { ...it, quantity: qty, shippedQty: 0, allocations: allocs?.length ? allocs : it.allocations, surplusQty: 0 } : null;
    }).filter((x): x is PurchaseDocItem => x !== null);
    if (sentItems.length === 0) return;

    const newCode = nextDerivedPurchaseFulfillmentCode(doc.code, get().docs);
    const stamp = Date.now();
    const newDocId = `po_${stamp}_${Math.floor(Math.random() * 10000)}`;
    const oldShipCode = ship.code;
    const newShipCode = `${newCode}-S01`;

    /* 销售侧成对拆单：发出部分拆出新销售履约单（同 m 下一个 n），剩余保留原销售履约单 */
    let salesTarget: { id: string; code: string } | null = null;
    const salesFlow = useOrderFlowStore.getState();
    const srcSales = salesFlow.orders.find((o) => o.id === (doc.childOrderId || doc.orderId))
      ?? salesFlow.orders.find((o) => o.code === doc.childOrderCode);
    if (srcSales && (srcSales.path === 'self' || srcSales.path === 'distribute')) {
      const salesLines = sentItems.map((it) => ({ productId: it.productId, qty: it.quantity })).filter((x) => x.qty > 0);
      const sp = useOrderFlowStore.getState().splitFulfillmentOnPurchaseShip(
        srcSales.id,
        salesLines,
        `采购分批发货（${oldShipCode}）发出部分拆出 → 与采购履约单 ${newCode} 1:1 对应；剩余保留原销售履约单 ${srcSales.code}`,
      );
      if (sp.ok && sp.targetId && sp.targetCode) salesTarget = { id: sp.targetId, code: sp.targetCode };
    }

    const fulTargetCode = salesTarget?.code ?? doc.childOrderCode;
    const fulTargetId = salesTarget?.id ?? doc.childOrderId ?? doc.orderId ?? '';
    const movedShip: PurchaseShipment = {
      ...ship,
      code: newShipCode,
      docId: newDocId,
      docCode: newCode,
      ...(salesTarget ? { salesFulfillmentCode: fulfillmentNoOf(salesTarget.code) } : {}),
    };
    const newDoc: PurchaseDoc = recalcDoc({
      ...doc,
      id: newDocId,
      code: newCode,
      parentCode: doc.parentCode,
      items: sentItems,
      shipments: [movedShip],
      packages: [],
      prepayments: [],
      childOrderId: fulTargetId,
      childOrderCode: fulTargetCode ?? '—',
      orderId: fulTargetId,
      motherCode: salesTarget ? soRootOf(salesTarget.code) : doc.motherCode,
      history: [{
        time: nowMin(), action: '分批发货拆出（方案 A）',
        detail: `本次发出部分（${oldShipCode} → ${newShipCode}）由 ${doc.code} 拆出 → 新采购履约单 ${newCode}（同 m 下一个 n）；对应销售履约单 ${fulTargetCode ?? '—'}；未发剩余保留原采购履约单 ${doc.code}`,
      }],
    });
    set((s) => ({
      docs: [newDoc, ...s.docs.map((d) => (d.id === docId ? recalcDoc({
        ...d,
        items: leftItems.map(({ it, qty, allocs }) => ({ ...it, quantity: qty, allocations: allocs })),
        shipments: (d.shipments ?? []).filter((x) => x.id !== shipmentId),
        history: [...(d.history ?? []), {
          time: nowMin(), action: '分批发货拆出（方案 A）',
          detail: `本次发出 ${oldShipCode} 已拆出 → 新采购履约单 ${newCode}（对应销售履约单 ${fulTargetCode ?? '—'}）；未发剩余保留原采购履约单 ${doc.code}`,
        }],
      }) : d))],
    }));
    /* 底层销售发货记录改挂新销售履约单与新发货单号 */
    useInventoryStore.setState((st) => ({
      salesShipments: st.salesShipments.map((x) => (x.purchaseShipmentCode === oldShipCode || x.code === oldShipCode
        ? {
            ...x,
            code: newShipCode,
            purchaseShipmentCode: newShipCode,
            ...(salesTarget ? { orderCode: fulfillmentNoOf(salesTarget.code) } : {}),
          }
        : x)),
    }));
  };
  /** 寄存并代发的到货数量：发货单行对应「寄存并代发」的分配行 */
  const dropshipLines = (doc: PurchaseDoc, shipment: PurchaseShipment, items: { productId: string; qty: number; allocationId?: string }[]) =>
    items.filter((x) => {
      const line = shipment.items.find((s) => s.productId === x.productId && (!x.allocationId || s.allocationId === x.allocationId || !s.allocationId));
      const alloc = doc.items.find((i) => i.productId === x.productId)?.allocations?.find((a) => a.id === line?.allocationId);
      return !!alloc?.consignDropship;
    });
  /** 寄存入库确认的落账：实存封顶、库存增加、应付确认、寄存并代发自动预留 */
  const finishConsign = (doc: PurchaseDoc, shipment: PurchaseShipment, input: { items: { productId: string; qty: number; batchNo: string; productionDate?: string; allocationId?: string }[]; operator?: string }) => {
    if (shipment.destination !== 'consign' || shipment.status !== 'pending_consign') return { ok: false, msg: '该发货单不在待寄存入库状态' };
    if (!shipment.warehouseId) return { ok: false, msg: '缺少寄存合作仓' };
    const items = input.items.filter((x) => x.qty > 0);
    if (items.length === 0) return { ok: false, msg: '请填写实存数量' };
    /* 同一商品可拆多条去向行：带分配行时按「商品 + 分配行」匹配发货单行 */
    for (const x of items) {
      const line = shipment.items.find((s) => s.productId === x.productId && (!x.allocationId || s.allocationId === x.allocationId || !s.allocationId));
      if (!line) return { ok: false, msg: `${productNameOf(x.productId)} 不在本发货单内` };
      if (line.qty - (line.signedQty ?? 0) <= 0) return { ok: false, msg: `${productNameOf(x.productId)} 已完成寄存入库` };
      if (x.qty > line.qty) return { ok: false, msg: `${productNameOf(x.productId)} 实存数量（${x.qty}）不能超过发货数量（${line.qty}）` };
      if (!x.batchNo?.trim()) return { ok: false, msg: `请填写${productNameOf(x.productId)}的实物批次号` };
    }
    const inbound = useInventoryStore.getState().postInbound({
      type: 'consign', sourceCode: shipment.code, warehouseId: shipment.warehouseId,
      operator: input.operator ?? doc.supplierName,
      items: items.map((x) => ({
        productId: x.productId, qty: x.qty, qualifiedQty: x.qty,
        batchNo: x.batchNo, productionDate: x.productionDate,
        cost: doc.items.find((i) => i.productId === x.productId)?.price ?? 0,
      })),
    });
    for (const x of items) useInventoryStore.getState().reduceInTransit(shipment.warehouseId!, x.productId, x.qty);
    /* 寄存并代发：入库确认即为履约单预留并生成待出库单 */
    const drop = dropshipLines(doc, shipment, items);
    const auto = drop.length > 0 ? autoReserve(doc, drop, shipment.warehouseId!) : { ok: false, msg: '', codes: [] as string[] };
    patchDoc(doc.id, (d) => ({
      ...d,
      shipments: (d.shipments ?? []).map((s) => (s.id === shipment.id
        ? {
            ...s, status: 'pending_accept' as const, inboundCode: inbound.code,
            ...(auto.codes.length > 0 ? { autoOutboundCode: auto.codes.join('、') } : {}),
            items: s.items.map((x) => {
              const got = items.find((y) => y.productId === x.productId && (!y.allocationId || y.allocationId === x.allocationId || !x.allocationId));
              return got ? { ...x, batchNo: got.batchNo, productionDate: got.productionDate, arrivalQty: got.qty, qualifiedQty: got.qty, signedQty: got.qty } : x;
            }),
          }
        : s)),
      history: [...(d.history ?? []), { time: nowMin(), action: '确认寄存入库', detail: `${shipment.code} → ${inbound.code} · ${shipment.warehouseName}${auto.codes.length > 0 ? ` · 已自动生成出库单 ${auto.codes.join('、')}` : ''}` }],
    }));
    return { ok: true, msg: `寄存入库完成（${inbound.code}），寄存库存已增加${auto.codes.length > 0 ? `；已为履约单预留并生成出库单 ${auto.codes.join('、')}` : ''}` };
  };


  /** 采购单被拒绝 / 取消：申请回到待下单并标记「需重下」，对应数量回到履约单的待安排 */
  const backToApplication = (docId: string, reason: string) => {
    const doc = get().docs.find((d) => d.id === docId);
    if (!doc?.applicationId) return;
    set((s) => ({
      applications: s.applications.map((a) => {
        if (a.id !== doc.applicationId || a.status === 'cancelled') return a;
        const items = doc.items.reduce((list, it) => {
          const back = countedQtyOf(it);
          return back > 0 ? list.map((x) => (x.productId === it.productId ? { ...x, qty: x.qty + back } : x)) : list;
        }, a.items);
        return { ...a, items, status: 'pending' as const, needRedo: true, remark: [a.remark, reason].filter(Boolean).join('；') };
      }),
    }));
  };

  return {
    docs: seed,
    applications: seedApplications,
    returns: seedReturns,

    /* ── 采购申请 ── */
    createApplication: ({ source = 'manual', kind = 'stock', purchaseType, allowDirect, supplierId, supplierName, orderId, orderCode, items, expectedDate, applicant = '采购员', remark }) => {
      const doc: PurchaseApplication = {
        id: `pa_${Date.now()}`, code: genPurchaseOrderCode(get().applications, get().docs),
        source, kind,
        /* 备货申请固定入库采购；以销定采不在申请阶段定类型，由采购按商品分配直发 / 入库 */
        purchaseType: purchaseType ?? (kind === 'stock' ? 'inbound' : undefined),
        allowDirect: kind === 'sales' ? (allowDirect ?? true) : undefined,
        supplierId, supplierName,
        orderId, orderCode, items, expectedDate, applicant, createTime: nowMin(), status: 'pending', remark,
      };
      set((s) => ({ applications: [doc, ...s.applications] }));
      return doc;
    },
    createWarningApplication: (items, remark) => {
      const inv = useInventoryStore.getState();
      /* 已在待下单申请中、已转采购单未办结，或已有足够在途补货的商品不重复生成 */
      const coveredIds = new Set(
        get().applications
          .filter((a) => a.status === 'pending' || (a.status === 'ordered' && a.source === 'warning'
            && !['completed', 'cancelled'].includes(get().docs.find((d) => d.code === a.docCode)?.execStatus ?? 'cancelled')))
          .flatMap((a) => a.items.map((i) => i.productId)),
      );
      const fresh = items.filter((it) => it.qty > 0 && !coveredIds.has(it.productId) && inv.inTransitOf(it.productId) < it.qty);
      if (fresh.length === 0) return null;
      return get().createApplication({
        source: 'warning',
        kind: 'stock',
        items: fresh.map((it) => ({
          productId: it.productId, productName: it.productName, qty: it.qty,
          destination: it.destination ?? 'own_warehouse', warehouseId: it.warehouseId, warehouseName: it.warehouseName,
        })),
        applicant: '系统',
        remark: remark ?? `安全库存预警自动生成 · 备货采购 · ${fresh.length} 个商品`,
      });
    },
    cancelApplication: (id) => set((s) => ({ applications: s.applications.map((a) => (a.id === id && a.status === 'pending' ? { ...a, status: 'cancelled' as const } : a)) })),
    /**
     * 采购申请 → 采购单（采购员决策环节）
     * 以销定采：按商品分别确定「直发客户 / 入库采购」数量与实际采购数量，
     * 两种类型自动拆成两张采购单（一张采购单只含一个采购类型 + 一个供货方）。
     */
    createDocFromApplication: (id, input) => {
      const app = get().applications.find((a) => a.id === id);
      if (!app) return { ok: false, msg: '采购申请不存在' };
      if (app.status !== 'pending' && app.status !== 'partial') return { ok: false, msg: '该申请已处理' };
      const isSales = app.kind === 'sales';
      const allowDirect = app.allowDirect ?? true;
      const inv = useInventoryStore.getState();
      const allowSplit = supplierAllowsSplit(input.supplierId);
      if (input.items.length === 0) return { ok: false, msg: '请至少勾选一个商品行' };
      const nameOf = (productId: string) => productNameOf(productId);

      /* ── 校验（全部通过后再建单，避免只建成一半） ── */
      for (const row of input.items) {
        const appItem = app.items.find((x) => x.productId === row.productId);
        if (!appItem) return { ok: false, msg: `${nameOf(row.productId)} 不在采购申请内` };
        if (!(row.price > 0)) return { ok: false, msg: `${nameOf(row.productId)} 缺少采购价（无报价时请手工填写）` };
        if (!(row.quantity > 0)) return { ok: false, msg: `${nameOf(row.productId)} 采购数量必须大于 0` };
        const caseQty = teaProducts.find((p) => p.id === row.productId)?.perBoxSpec?.quantity ?? 0;
        if (row.fullCase && caseQty > 0 && row.quantity % caseQty !== 0) {
          return { ok: false, msg: `${nameOf(row.productId)} 整箱采购数量必须是箱规（${caseQty}）的整数倍` };
        }
        const allocs = row.allocations ?? [];
        if (allocs.length === 0 || allocs.some((a) => !(a.qty > 0))) return { ok: false, msg: `请为 ${nameOf(row.productId)} 设置去向数量` };
        const allocSum = allocs.reduce((s, a) => s + a.qty, 0);
        if (allocSum !== row.quantity) return { ok: false, msg: `${nameOf(row.productId)} 去向数量合计（${allocSum}）必须等于采购数量（${row.quantity}）` };
        const counted = allocs.filter((a) => a.counted).reduce((s, a) => s + a.qty, 0);
        if (isSales && counted > appItem.qty) return { ok: false, msg: `${nameOf(row.productId)} 计入需求的数量（${counted}）不能超过申请数量（${appItem.qty}）` };
        if (isSales && !allowSplit && row.fullCase && allocs.some((a) => a.destination === 'customer') && counted < row.quantity) {
          return { ok: false, msg: `供货方不允许拆箱，${nameOf(row.productId)} 整箱采购只能整箱直发或整箱入自有仓` };
        }
        for (const a of allocs) {
          if (a.destination !== 'customer' && !a.warehouseId) return { ok: false, msg: `请为 ${nameOf(row.productId)} 选择收货仓` };
          if (a.consignDropship && a.destination !== 'consign') return { ok: false, msg: `${nameOf(row.productId)} 只有寄存去向可以寄存并代发` };
          if (a.consignDropship && !a.counted) return { ok: false, msg: `${nameOf(row.productId)} 寄存并代发的数量必须计入需求` };
          const wh = a.warehouseId ? inv.warehouses.find((w) => w.id === a.warehouseId) : undefined;
          if (a.destination === 'consign') {
            if (!wh || wh.category !== 'partner') return { ok: false, msg: `${nameOf(row.productId)} 寄存只能选择合作仓` };
            if (wh.supplierId !== input.supplierId) return { ok: false, msg: `${nameOf(row.productId)} 寄存只能选择供货方 ${input.supplierName} 名下的仓` };
            if (wh.acceptsConsignment === false) return { ok: false, msg: `${wh.name} 已关闭接受寄存，不能作为寄存仓` };
          }
          if (a.destination === 'own_warehouse' && (!wh || wh.category === 'partner')) {
            return { ok: false, msg: `${nameOf(row.productId)} 入自有仓只能选择自有仓` };
          }
          if (isSales && !allowDirect && a.destination === 'customer') return { ok: false, msg: '该申请不允许直发客户，请改为入库或寄存' };
        }
      }

      /* ── 建单：一张申请生成一张采购单（同一供货方），业务类型由行去向决定 ── */
      const stamp = Date.now();
      const items = input.items.map((row, idx) => {
        const appItem = app.items.find((x) => x.productId === row.productId)!;
        const caseQty = teaProducts.find((p) => p.id === row.productId)?.perBoxSpec?.quantity;
        const counted = row.allocations.filter((a) => a.counted).reduce((s, a) => s + a.qty, 0);
        const allocations: PurchaseAllocation[] = row.allocations.map((a, i) => ({
          id: `al_${stamp}_${idx}_${i}`, destination: a.destination, qty: a.qty, counted: a.counted, consignDropship: a.consignDropship,
          warehouseId: a.warehouseId, warehouseName: a.warehouseId ? inv.warehouses.find((w) => w.id === a.warehouseId)?.name : undefined,
        }));
        return {
          productId: row.productId, productName: productNameOf(row.productId), spec: productSpecOf(row.productId),
          quantity: row.quantity, shippedQty: 0, price: row.price, quotePrice: row.price, priceMode: 'quote' as PurchasePriceMode,
          requestedQty: appItem.qty, caseQty, fullCase: !!row.fullCase,
          surplusQty: Math.max(0, row.quantity - counted),
          destination: allocations[0].destination, warehouseId: allocations[0].warehouseId, warehouseName: allocations[0].warehouseName,
          allocations,
        };
      });
      const r = get().createDoc({
        type: isSales ? 'sales' : 'stock',
        source: isSales ? 'self' : 'manual',
        supplierId: input.supplierId, supplierName: input.supplierName,
        paymentTerms: input.paymentTerms, applicationId: id,
        orderId: app.orderId, orderCode: app.orderCode, motherCode: app.orderCode,
        requestedAmount: app.items.reduce((s, it) => s + it.qty, 0),
        items,
      });
      if (!r.ok) return r;
      /* 未转出的商品行留在申请里 → 部分转单；全部转出 → 已转采购单 */
      const converted = new Map(input.items.map((x) => [x.productId, x.allocations.filter((a) => a.counted).reduce((s, a) => s + a.qty, 0)]));
      const rest = app.items
        .map((it) => ({ ...it, qty: Math.max(0, it.qty - (converted.get(it.productId) ?? 0)) }))
        .filter((it) => it.qty > 0);
      const docCode = [app.docCode, r.doc!.code].filter(Boolean).join('、');
      set((s) => ({
        applications: s.applications.map((a) => (a.id === id
          ? { ...a, items: rest, status: (rest.length > 0 ? 'partial' : 'ordered') as PurchaseApplication['status'], docCode, needRedo: false }
          : a)),
      }));
      return { ok: true, msg: `已生成采购履约单 ${r.doc!.code}${rest.length > 0 ? `，申请剩余 ${rest.length} 个商品行待下单` : ''}`, doc: r.doc, docs: [r.doc!] };
    },

    dispatchApplication: (id, plans) => {
      const app = get().applications.find((a) => a.id === id);
      if (!app) return { ok: false, msg: '采购单不存在' };
      if (app.status !== 'pending' && app.status !== 'partial') return { ok: false, msg: '该采购单已处理' };
      if (plans.length === 0) return { ok: false, msg: '请先拆出采购履约单' };
      const isSales = app.kind === 'sales';
      const inv = useInventoryStore.getState();
      const nameOf = (productId: string) => productNameOf(productId);
      const planCodes = plans.map((_, i) => `采购履约单${String(i + 1).padStart(2, '0')}`);

      /* ── 校验（全部通过后再建单，避免只生成一部分） ── */
      try {
        plans.forEach((plan, pi) => {
          const tag = planCodes[pi];
          const fail: (msg: string) => never = (msg) => { throw new Error(msg); };
          if (!plan.supplierId) fail(`${tag} 请选择供应商或品牌商`);
          if (!isSelfPurchaseSupplier(plan.supplierId)) fail(`${tag} 的供货方仅限品牌商 / 供应商`);
          if (!plan.items?.length) fail(`${tag} 缺少待采购商品`);
          for (const row of plan.items) {
            const appItem = app.items.find((x) => x.productId === row.productId);
            if (!appItem) fail(`${nameOf(row.productId)} 不在采购单内`);
            if (!(row.price > 0)) fail(`${nameOf(row.productId)} 缺少采购价（无报价时请手工填写）`);
            if (!(row.quantity > 0)) fail(`${nameOf(row.productId)} 采购数量必须大于 0`);
            const delivery = row.deliveryQty ?? row.quantity;
            if (!(delivery > 0)) fail(`${nameOf(row.productId)} 采购交货数量必须大于 0`);
            if (delivery > appItem.qty) fail(`${nameOf(row.productId)} 采购交货数量（${delivery}）不能超过待采购数量（${appItem.qty}）`);
            const caseQty = teaProducts.find((p) => p.id === row.productId)?.perBoxSpec?.quantity ?? 0;
            if (row.fullCase && caseQty > 0 && row.quantity % caseQty !== 0) fail(`${nameOf(row.productId)} 整箱采购数量必须是箱规（${caseQty}）的整数倍`);
            const allocs = row.allocations ?? [];
            if (allocs.length === 0 || allocs.some((a) => !(a.qty > 0))) fail(`请为 ${nameOf(row.productId)} 设置去向行与采购数量`);
            const allocSum = allocs.reduce((s, a) => s + a.qty, 0);
            if (allocSum !== row.quantity) fail(`${nameOf(row.productId)} 去向采购数量合计（${allocSum}）必须等于采购数量（${row.quantity}）`);
            let shipped = 0;
            for (const a of allocs) {
              if (isSales && app.allowDirect === false && a.destination === 'customer') fail(`${nameOf(row.productId)} 本采购单不允许直发客户`);
              if (a.destination !== 'customer' && !a.warehouseId) fail(`请为 ${nameOf(row.productId)} 选择收货仓`);
              const ship = a.destination === 'customer' ? a.qty : (a.shipQty ?? 0);
              if (ship < 0) fail(`${nameOf(row.productId)} 入仓后发货数量不能为负`);
              if (a.destination !== 'customer' && ship > a.qty) fail(`${nameOf(row.productId)} 入仓后发货数量（${ship}）不能超过该去向采购数量（${a.qty}）`);
              shipped += ship;
              const wh = a.warehouseId ? inv.warehouses.find((w) => w.id === a.warehouseId) : undefined;
              if (a.destination === 'consign') {
                if (!wh || wh.category !== 'partner') fail(`${nameOf(row.productId)} 寄存只能选择合作仓`);
                if (wh.supplierId !== plan.supplierId) fail(`${nameOf(row.productId)} 寄存只能选择供货方 ${plan.supplierName} 名下的仓`);
                if (wh.acceptsConsignment === false) fail(`${wh.name} 已关闭接受寄存，不能作为寄存仓`);
              }
              if (a.destination === 'own_warehouse' && wh && (wh.category === 'partner' || wh.category === 'external')) fail(`${nameOf(row.productId)} 入自有仓只能选择自有仓`);
              if (a.destination === 'external_warehouse' && (!wh || wh.category !== 'external')) fail(`${nameOf(row.productId)} 入外部仓只能选择外部仓`);
            }
            if (isSales && allocSum < delivery) fail(`${nameOf(row.productId)} 去向采购数量合计（${allocSum}）不能小于采购交货数量（${delivery}）`);
            if (isSales && shipped !== delivery) fail(`${nameOf(row.productId)} 入仓后发货数量 + 直发客户数量（${shipped}）必须等于采购交货数量（${delivery}）`);
          }
        });
        /* 销售侧预校验：分发数量不得超过对应自营销售履约单剩余数量（分发即按供应商+去向拆销售履约单） */
        if (isSales && app.orderId) {
          const src = useOrderFlowStore.getState().orders.find((o) => o.id === app.orderId);
          if (src) {
            const need = new Map<string, number>();
            for (const plan of plans) for (const row of plan.items) for (const a of (row.allocations ?? [])) {
              const ship = a.destination === 'customer' ? a.qty : (a.shipQty ?? 0);
              if (ship > 0) need.set(row.productId, (need.get(row.productId) ?? 0) + ship);
            }
            for (const [pid, q] of need) {
              const have = src.items.filter((it) => it.productId === pid).reduce((s, it) => s + it.quantity, 0);
              if (q > have) throw new Error(`${nameOf(pid)} 分发去向数量（${q}）超过对应销售履约单剩余数量（${have}）`);
            }
          }
        }
      } catch (e) {
        return { ok: false, msg: (e as Error).message };
      }

      /* ── 建单：分发拆单维度 = 供应商 + 去向，一一生成采购履约单（<采购单号>-LY<m><n>，分发 m 依次递增 n=1） ── */
      const created: PurchaseDoc[] = [];
      const stamp = Date.now();
      let seq = 0;
      let createMsg = '';
      plans.forEach((plan, pi) => {
        /* 同一计划内如仍含多个去向，按去向再拆，保证一张采购履约单只对应一个（供应商 + 去向） */
        const destKeys: PurchaseShipmentDestination[] = [];
        for (const row of plan.items) for (const a of (row.allocations ?? [])) {
          if (!destKeys.includes(a.destination)) destKeys.push(a.destination);
        }
        destKeys.forEach((dest) => {
          if (createMsg) return;
          const groupRows = plan.items.map((row) => {
            const allocs = (row.allocations ?? []).filter((a) => a.destination === dest);
            if (allocs.length === 0) return null;
            const gQty = allocs.reduce((s, a) => s + a.qty, 0);
            const gShip = allocs.reduce((s, a) => s + (a.destination === 'customer' ? a.qty : (a.shipQty ?? 0)), 0);
            return { row, allocs, gQty, gShip };
          }).filter((x): x is NonNullable<typeof x> => !!x);
          if (groupRows.length === 0) return;
          const groupSeq = seq;
          seq += 1;
          const items: NewPurchaseOrderInput['items'] = groupRows.map(({ row, allocs, gQty }, idx) => {
            const appItem = app.items.find((x) => x.productId === row.productId)!;
            const allocations: PurchaseAllocation[] = allocs.map((a, i) => {
              const ship = a.destination === 'customer' ? a.qty : (a.shipQty ?? 0);
              return {
                id: `al_${stamp}_${pi}_${groupSeq}_${idx}_${i}`, destination: a.destination, qty: a.qty, shipQty: ship,
                counted: ship > 0,
                warehouseId: a.warehouseId,
                warehouseName: a.warehouseId ? inv.warehouses.find((w) => w.id === a.warehouseId)?.name : undefined,
              };
            });
            return {
              productId: row.productId, quantity: gQty, price: row.price, requestedQty: appItem.qty,
              destination: allocations[0].destination, warehouseId: allocations[0].warehouseId, warehouseName: allocations[0].warehouseName,
              fullCase: !!row.fullCase, allocations,
            };
          });

          /* 销售侧联动：以销定采分发即按（供应商 + 去向）一一拆出销售履约单，与采购履约单 1:1 对应；剩余保留原销售履约单 */
          let salesTarget: { id: string; code: string } | null = null;
          if (isSales && app.orderId) {
            const salesLines = groupRows
              .map(({ row, gShip }) => ({ productId: row.productId, qty: gShip }))
              .filter((x) => x.qty > 0);
            const srcOrder = useOrderFlowStore.getState().orders.find((o) => o.id === app.orderId);
            if (srcOrder && salesLines.length > 0) {
              const sp = useOrderFlowStore.getState().splitFulfillmentOnPurchaseShip(
                app.orderId,
                salesLines,
                `采购分发（${plan.supplierName} · ${PURCHASE_DESTINATION_LABELS[dest]}）→ 与采购履约单 1:1 对应`,
              );
              if (!sp.ok || !sp.targetId || !sp.targetCode) {
                createMsg = sp.msg || '销售履约单拆单失败';
                return;
              }
              salesTarget = { id: sp.targetId, code: sp.targetCode };
            }
          }

          const r = get().createDoc({
            type: isSales ? 'sales' : 'stock',
            source: isSales ? 'self' : 'manual',
            supplierId: plan.supplierId, supplierName: plan.supplierName,
            paymentTerms: plan.paymentTerms ?? defaultPaymentTermsOf(plan.supplierId),
            applicationId: id,
            orderId: salesTarget?.id ?? app.orderId,
            orderCode: salesTarget?.code ?? app.orderCode,
            motherCode: app.orderCode,
            requestedAmount: app.items.reduce((s, it) => s + it.qty, 0),
            items,
          });
          if (r.ok && r.doc) {
            const surplusMap = new Map(groupRows.map(({ row, gQty, gShip }) => [row.productId, Math.max(0, gQty - gShip)]));
            const doc = recalcDoc({
              ...r.doc,
              items: r.doc.items.map((it) => ({ ...it, surplusQty: surplusMap.get(it.productId) ?? it.surplusQty })),
              childOrderId: salesTarget?.id ?? r.doc.childOrderId,
              childOrderCode: salesTarget?.code ?? r.doc.childOrderCode,
              orderId: salesTarget?.id ?? r.doc.orderId,
              motherCode: salesTarget ? soRootOf(salesTarget.code) : r.doc.motherCode,
              history: [
                ...(r.doc.history ?? []),
                {
                  time: nowMin(), action: '采购分发拆单',
                  detail: `${plan.supplierName} · ${PURCHASE_DESTINATION_LABELS[dest]} → 采购履约单 ${r.doc.code}；对应销售履约单 ${salesTarget?.code ?? app.orderCode}`,
                },
              ],
            });
            set((s) => ({ docs: s.docs.map((d) => (d.id === doc.id ? doc : d)) }));
            created.push(doc);
          }
        });
      });
      if (createMsg) return { ok: false, msg: createMsg };
      if (created.length === 0) return { ok: false, msg: '生成采购履约单失败' };

      /* 扣减待采购数量：全部拆完 → 已转采购履约单；仍有剩余 → 部分转单 */
      const taken = new Map<string, number>();
      for (const plan of plans) for (const row of plan.items) taken.set(row.productId, (taken.get(row.productId) ?? 0) + (row.deliveryQty ?? row.quantity));
      const rest = app.items
        .map((it) => ({ ...it, qty: Math.max(0, it.qty - (taken.get(it.productId) ?? 0)) }))
        .filter((it) => it.qty > 0);
      const docCode = [app.docCode, ...created.map((d) => d.code)].filter(Boolean).join('、');
      const originalItems = app.originalItems ?? app.items;
      set((s) => ({
        applications: s.applications.map((a) => (a.id === id
          ? { ...a, items: rest, originalItems, status: (rest.length > 0 ? 'partial' : 'ordered') as PurchaseApplication['status'], docCode, needRedo: false, supplierId: plans[0].supplierId, supplierName: plans[0].supplierName }
          : a)),
      }));
      return { ok: true, msg: `已生成 ${created.length} 张采购履约单（${created.map((d) => d.code).join('、')}）`, docs: created };
    },

    /* ── 采购单 ── */
    createDoc: (input) => {
      if (!isSelfPurchaseSupplier(input.supplierId)) return { ok: false, msg: '采购供货方仅限品牌商 / 供应商（服务商只承接转派履约）' };
      if (input.items.length === 0) return { ok: false, msg: '请添加采购商品' };
      for (const it of input.items) {
        if (!(it.quantity > 0)) return { ok: false, msg: '采购数量必须大于 0' };
        if (!(it.price ?? 0) || (it.price ?? 0) <= 0) return { ok: false, msg: `${productNameOf(it.productId)} 缺少采购价（无报价时请手工填写）` };
        if (it.destination !== 'customer' && !it.warehouseId) return { ok: false, msg: '请选择收货仓' };
      }
      const doc = buildDocByInput(input);
      doc.items = doc.items.map((it) => {
        const src = input.items.find((x) => x.productId === it.productId);
        return { ...it, price: src?.price ?? it.price, spec: src ? '' : it.spec };
      });
      set((s) => ({ docs: [recalcDoc(doc), ...s.docs] }));
      // 直接下单补一条已转采购单的采购申请，保证每张采购单都能查到需求来源
      if (!input.applicationId) {
        const app: PurchaseApplication = {
          id: `pa_${Date.now()}`, code: doc.parentCode ?? genPurchaseOrderCode(get().applications, get().docs),
          source: input.order ? 'shortage' : 'manual',
          kind: input.order ? 'sales' : 'stock',
          purchaseType: input.order ? (input.deliveryMode === 'direct' ? 'direct' : 'inbound') : 'inbound',
          supplierId: input.supplierId,
          supplierName: input.supplierName,
          orderId: input.order?.id, orderCode: input.order?.code,
          items: input.items.map((it) => ({
            productId: it.productId, productName: productNameOf(it.productId), spec: productSpecOf(it.productId),
            qty: it.quantity, destination: it.destination, warehouseId: it.warehouseId, warehouseName: it.warehouseName,
          })),
          applicant: input.order ? '自营运营' : '采购员', createTime: nowMin(), status: 'ordered', docCode: doc.code,
          remark: input.order ? `自营履约单 ${input.order.code} 以销定采补录` : '直接下单补录的需求来源',
        };
        set((s) => ({ applications: [app, ...s.applications] }));
      }
      return { ok: true, msg: `采购单 ${doc.code} 已创建`, doc };
    },

    createFromChild: ({ child, source, priceOf, priceMode, itemSubset, supplierId, supplierName, applicationId, destinations }) => {
      const supplierKey = supplierId ?? child.partnerId ?? child.selfPo?.supplierId ?? '';
      const existed = get().docs.find((d) => d.childOrderCode === child.code && d.supplierId === supplierKey);
      if (existed) return existed;
      const parentCode = genPurchaseOrderCode(get().applications, get().docs);
      const doc = buildDoc(child, source, priceOf, now(), {
        code: nextPurchaseFulfillmentCode(parentCode, get().docs),
        parentCode,
        id: `po_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        priceMode,
      });
      if (itemSubset && itemSubset.length > 0) {
        doc.items = doc.items
          .filter((it) => itemSubset.some((x) => x.productId === it.productId))
          .map((it) => ({ ...it, quantity: itemSubset.find((x) => x.productId === it.productId)!.quantity }));
      }
      doc.items = doc.items.map((it) => {
        const dest = destinations?.find((x) => x.productId === it.productId);
        return dest ? { ...it, destination: dest.destination, warehouseId: dest.warehouseId } : it;
      });
      if (supplierId && supplierName) {
        doc.supplierId = supplierId;
        doc.supplierName = supplierName;
      }
      doc.applicationId = applicationId;
      set((s) => ({ docs: [recalcDoc(doc), ...s.docs] }));
      return recalcDoc(doc);
    },

    confirmDoc: (docId) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      if (doc.confirmStatus !== 'pending') return { ok: false, msg: '采购单不在待确认状态' };
      patchDoc(docId, (d) => ({ ...d, confirmStatus: 'confirmed', history: [...(d.history ?? []), { time: nowMin(), action: '合作商接单', detail: '采购单已确认' }] }));
      return { ok: true, msg: '采购单已确认' };
    },
    rejectDoc: (docId, reason) => {
      patchDoc(docId, (d) => ({
        ...d, confirmStatus: 'rejected',
        history: [...(d.history ?? []), { time: nowMin(), action: '拒绝接单', detail: reason || '供货方拒绝接单' }],
      }));
      backToApplication(docId, '供货方拒绝接单，需重新下单');
    },
    cancelDoc: (docId) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      if (doc.items.some((it) => (it.shippedQty ?? 0) > 0)) return { ok: false, msg: '已发货的采购单不能取消，请走采购退货' };
      if (prepaidOf(doc) > 0) return { ok: false, msg: '已有预付款到账，请先与供货方处理退款再取消采购单' };
      patchDoc(docId, (d) => ({
        ...d, confirmStatus: 'cancelled',
        history: [...(d.history ?? []), { time: nowMin(), action: '取消采购单', detail: '未发货，取消采购单' }],
      }));
      backToApplication(docId, '采购单已取消，需重新下单');
      return { ok: true, msg: '采购单已取消' };
    },

    registerShipmentByDoc: (docId, input) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      const blocked = canShipCheck(doc);
      if (blocked) return { ok: false, msg: blocked };
      if (input.destination !== 'customer' && !input.warehouseId) return { ok: false, msg: '请选择收货仓' };
      if (input.destination === 'customer' && (!input.logisticsCompany?.trim() || !input.trackingNo?.trim())) {
        return { ok: false, msg: '直发客户请填写物流公司与物流单号' };
      }
      const { msg, lines } = buildShipmentLines(doc, input);
      if (msg) return { ok: false, msg };
      const wh = input.warehouseId ? useInventoryStore.getState().warehouses.find((w) => w.id === input.warehouseId) : undefined;
      const seq = (doc.shipments?.length ?? 0) + 1;
      const shipment: PurchaseShipment = {
        id: `ps_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        code: `${doc.code}-S${pad2(seq)}`, docId: doc.id, docCode: doc.code,
        destination: input.destination,
        warehouseId: wh?.id, warehouseName: wh?.name,
        receiverName: input.destination === 'customer' ? '客户收货人' : undefined,
        items: lines.map((l) => {
          const it = doc.items.find((x) => x.productId === l.productId)!;
          const alloc = it.allocations?.find((a) => a.id === l.allocationId);
          return {
            productId: l.productId, productName: it.productName, spec: it.spec, qty: l.qty,
            batchNo: l.batchNo, productionDate: l.productionDate,
            allocationId: l.allocationId, counted: alloc ? alloc.counted : undefined,
            arrivalQty: 0, qualifiedQty: 0, signedQty: 0,
          };
        }),
        logisticsCompany: input.logisticsCompany?.trim(),
        trackingNo: input.trackingNo?.trim(),
        expectedArrival: input.expectedArrival,
        status: input.destination === 'consign' ? 'pending_consign' : 'in_transit',
        payableConfirmed: false, payableAmount: 0,
        createTime: nowMin(), operator: input.operator ?? '采购员',
      };
      if (input.destination === 'customer' && doc.childOrderCode && doc.childOrderCode !== '—') {
        /* 底层发货单据（内部 ID，一个发货单据可贯穿采购与销售）对外统一按履约单号关联 */
        const fulCode = fulfillmentNoOf(doc.childOrderCode);
        useInventoryStore.getState().addSalesShipment({
          code: shipment.code,
          orderCode: fulCode, purchaseShipmentCode: shipment.code,
          logisticsCompany: shipment.logisticsCompany ?? '—', trackingNo: shipment.trackingNo ?? '—',
          items: shipment.items.filter((x) => x.counted !== false).map((x) => ({ productId: x.productId, productName: x.productName, qty: x.qty })),
        });
        shipment.salesFulfillmentCode = fulCode;
      }
      appendShipment(doc, shipment, `${PURCHASE_DESTINATION_LABELS[input.destination]} · ${lines.reduce((s, x) => s + x.qty, 0)} 件`);
      if (!suppressFulfillmentSplit) splitRemainderToNewFulfillment(docId, shipment.id);
      return { ok: true, msg: `采购发货单 ${shipment.code} 已生成`, shipment };
    },

    /** 原地寄存：登记寄存发货与确认寄存入库合成一步 */
    registerConsignInbound: (docId, input) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      const blocked = canShipCheck(doc);
      if (blocked) return { ok: false, msg: blocked };
      if (input.items.some((l) => !l.batchNo?.trim())) return { ok: false, msg: '请填写实物批次号' };
      const r = get().registerShipmentByDoc(docId, { destination: 'consign', warehouseId: input.warehouseId, items: input.items, operator: input.operator });
      if (!r.ok || !r.shipment) return r;
      const fresh = get().docs.find((d) => d.id === docId)!;
      const shipment = fresh.shipments!.find((s) => s.id === r.shipment!.id)!;
      const c = finishConsign(fresh, shipment, input);
      if (!c.ok) {
        /* 入库失败则作废刚登记的发货单，回退在途 */
        patchDoc(docId, (d) => ({
          ...d,
          shipments: (d.shipments ?? []).map((s) => (s.id === r.shipment!.id ? { ...s, status: 'void' as const } : s)),
        }));
        for (const l of r.shipment!.items) useInventoryStore.getState().reduceInTransit(r.shipment!.warehouseId!, l.productId, l.qty);
      }
      return c;
    },

    /** 按计划一键发货：入库 / 寄存的未发分配按去向 + 收货仓各生成一张发货单；直发需填物流，返回待手工登记的直发数量 */
    shipByPlan: (docId, operator) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在', made: 0 };
      const blocked = canShipCheck(doc);
      if (blocked) return { ok: false, msg: blocked, made: 0 };
      const groups = new Map<string, { destination: PurchaseShipmentDestination; warehouseId?: string; items: { productId: string; qty: number; allocationId: string }[] }>();
      for (const it of doc.items) {
        for (const a of it.allocations ?? []) {
          const left = remainingOf(doc, it.productId, a.id);
          if (left <= 0 || a.destination === 'customer') continue;
          const key = `${a.destination}|${a.warehouseId ?? ''}`;
          const g = groups.get(key) ?? { destination: a.destination, warehouseId: a.warehouseId, items: [] };
          g.items.push({ productId: it.productId, qty: left, allocationId: a.id });
          groups.set(key, g);
        }
      }
      let made = 0;
      const stamp = nowMin().replace(/[-: ]/g, '').slice(2, 12);
      suppressFulfillmentSplit = true;
      try {
        for (const g of groups.values()) {
          if (g.destination === 'consign') {
            /* 原地寄存一步完成 */
            const r = get().registerConsignInbound(docId, {
              warehouseId: g.warehouseId!, operator,
              items: g.items.map((x) => ({ productId: x.productId, qty: x.qty, allocationId: x.allocationId, batchNo: `B${stamp}` })),
            });
            if (r.ok) made += 1;
          } else {
            const r = get().registerShipmentByDoc(docId, {
              destination: 'own_warehouse', warehouseId: g.warehouseId, operator, items: g.items,
              logisticsCompany: '供货方发货', trackingNo: `AUTO-${stamp}-${made + 1}`,
            });
            if (r.ok) made += 1;
          }
        }
      } finally {
        suppressFulfillmentSplit = false;
      }
      const directLeft = doc.items.reduce((s, it) => s + (it.allocations ?? []).filter((a) => a.destination === 'customer').reduce((a, x) => a + remainingOf(doc, it.productId, x.id), 0), 0);
      return { ok: true, msg: `已按计划生成 ${made} 张发货单${directLeft > 0 ? `；直发 ${directLeft} 件需填写物流后登记发货` : ''}`, made };
    },

    confirmConsignInbound: (docId, shipmentId, input) => {
      const doc = get().docs.find((d) => d.id === docId);
      const shipment = doc?.shipments?.find((x) => x.id === shipmentId);
      if (!doc || !shipment) return { ok: false, msg: '采购发货单不存在' };
      return finishConsign(doc, shipment, input);
    },

    autoReserveByShipment: (docId, shipmentId, items) => {
      const doc = get().docs.find((d) => d.id === docId);
      const shipment = doc?.shipments?.find((x) => x.id === shipmentId);
      if (!doc || !shipment || !shipment.warehouseId) return { ok: false, msg: '采购发货单不存在', codes: [] };
      return autoReserve(doc, items.filter((x) => x.counted !== false), shipment.warehouseId);
    },

    confirmPayable: (docId, shipmentId, input) => {
      const doc = get().docs.find((d) => d.id === docId);
      const shipment = doc?.shipments?.find((x) => x.id === shipmentId);
      if (!doc || !shipment) return { ok: false, msg: '采购发货单不存在' };
      if (shipment.status === 'accepted' || shipment.status === 'void') return { ok: false, msg: '该发货单已处理' };
      const priceOf = (productId: string) => doc.items.find((i) => i.productId === productId)?.price ?? 0;
      const items = shipment.items.map((x) => {
        const override = input?.items?.find((y) => y.productId === x.productId);
        const baseQty = shipment.destination === 'own_warehouse' ? (x.qualifiedQty ?? x.arrivalQty ?? x.qty) : x.qty;
        const signedQty = override ? override.signedQty : baseQty;
        return {
          ...x,
          signedQty,
          arrivalQty: shipment.destination === 'own_warehouse' ? (x.arrivalQty || signedQty) : signedQty,
          ...(shipment.destination === 'own_warehouse' ? { qualifiedQty: signedQty } : {}),
        };
      });
      const payableAmount = items.reduce((s, x) => s + (x.signedQty ?? 0) * priceOf(x.productId), 0);
      const diffQty = items.reduce((s, x) => s + Math.max(0, x.qty - (x.signedQty ?? 0)), 0) + (input?.diffQty ?? 0);
      patchDoc(docId, (d) => ({
        ...d,
        shipments: (d.shipments ?? []).map((s) => (s.id === shipmentId
          ? { ...s, status: 'accepted', payableConfirmed: true, payableAmount, items, diffQty: diffQty || undefined, diffNote: input?.diffNote }
          : s)),
        history: [...(d.history ?? []), { time: nowMin(), action: '确认交付 · 应付确认', detail: `${shipment.code} 应付 ¥${payableAmount.toLocaleString()}${diffQty > 0 ? ` · 差异 ${diffQty} 件` : ''}` }],
      }));
      return { ok: true, msg: `应付已确认（¥${payableAmount.toLocaleString()}）` };
    },

    /** 关闭短少：核减采购单该行数量，发货单按实到完结；履约单的采购中随之回到待安排。传入实到数量时可在未确认应付前直接关闭 */
    closeShortage: (docId, shipmentId, input) => {
      const doc = get().docs.find((d) => d.id === docId);
      const shipment = doc?.shipments?.find((x) => x.id === shipmentId);
      if (!doc || !shipment) return { ok: false, msg: '采购发货单不存在' };
      if (shipment.payableConfirmed && !input) return { ok: false, msg: '该发货单已确认应付' };
      const priceOf = (productId: string) => doc.items.find((i) => i.productId === productId)?.price ?? 0;
      const receivedOf = (x: PurchaseShipmentItem) => input?.items.find((y) => y.productId === x.productId)?.signedQty
        ?? (shipment.destination === 'own_warehouse' ? (x.qualifiedQty ?? 0) : (x.signedQty ?? 0));
      const items = shipment.items.map((x) => ({
        ...x, signedQty: receivedOf(x),
        ...(shipment.destination === 'own_warehouse' ? { arrivalQty: x.arrivalQty || receivedOf(x), qualifiedQty: receivedOf(x) } : {}),
      }));
      const payableAmount = items.reduce((s, x) => s + (x.signedQty ?? 0) * priceOf(x.productId), 0);
      patchDoc(docId, (d) => ({
        ...d,
        items: d.items.map((it) => {
          const line = items.find((x) => x.productId === it.productId);
          const shortage = line ? Math.max(0, line.qty - (line.signedQty ?? 0)) : 0;
          return shortage > 0 ? cutPlan(it, shortage) : it;
        }),
        shipments: (d.shipments ?? []).map((s) => (s.id === shipmentId ? { ...s, status: 'accepted' as const, payableConfirmed: true, payableAmount, items, diffNote: '已关闭短少部分，采购数量按实到核减' } : s)),
        history: [...(d.history ?? []), { time: nowMin(), action: '关闭短少', detail: `${shipment.code} 按实到数量完结，差额不补发` }],
      }));
      return { ok: true, msg: '已关闭短少部分，发货单完结' };
    },

    settleDoc: (docId) => patchDoc(docId, (d) => ({ ...d, settleStatus: 'settled', status: 'settled' })),
    patchSettle: (docId, status) => patchDoc(docId, (d) => ({ ...d, settleStatus: status })),

    registerPrepayment: (docId, input) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      const due = prepayDueOf(doc);
      if (due <= 0) return { ok: false, msg: '该采购单不是先款后货，无需登记预付款' };
      const paid = prepaidOf(doc);
      if (!(input.amount > 0)) return { ok: false, msg: '预付款金额须大于 0' };
      if (paid + input.amount > due + 0.001) return { ok: false, msg: `预付款超出发货前应付（剩余 ¥${(due - paid).toLocaleString()}）` };
      const pay = { id: `ppay_${Date.now()}`, amount: input.amount, date: input.date, method: input.method, voucher: input.voucher, operator: input.operator, remark: input.remark };
      const enough = paid + input.amount >= due - 0.001;
      patchDoc(docId, (d) => ({
        ...d,
        prepayments: [...(d.prepayments ?? []), pay],
        history: [...(d.history ?? []), { time: nowMin(), action: '预付款到账', detail: `¥${input.amount.toLocaleString()}${enough ? ' · 已达到发货前应付，可以发货' : ''}` }],
      }));
      return { ok: true, msg: `预付款 ¥${input.amount.toLocaleString()} 已登记${enough ? '，采购单已预付，可以发货' : `（累计 ¥${(paid + input.amount).toLocaleString()} / 发货前应付 ¥${due.toLocaleString()}）`}` };
    },

    updatePaymentTerms: (docId, terms) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      if ((doc.shipments ?? []).some((s) => s.payableConfirmed)) return { ok: false, msg: '已有确认应付的发货单，付款条件不能再改' };
      if (prepaidOf(doc) > 0 && terms.method !== 'prepay') return { ok: false, msg: '已有预付款到账，不能改为后付款' };
      const ratio = Math.round(doc.amount * (terms.prepaidRatio ?? 100) / 100);
      if (terms.method === 'prepay' && prepaidOf(doc) > ratio + 0.001) return { ok: false, msg: '预付比例调低后已付预付款超过发货前应付，请先处理多付部分' };
      patchDoc(docId, (d) => ({
        ...d,
        paymentTerms: terms, paymentStage: terms.method === 'prepay' ? 'prepay' : 'after_receipt',
        history: [...(d.history ?? []), { time: nowMin(), action: '修改付款条件', detail: paymentTermsLabel(terms) }],
      }));
      return { ok: true, msg: '付款条件已更新' };
    },


    /* ── 采购退货 ── */
    createReturn: ({ docId, shipmentId, items, reason, scheme = 'refund', source = 'manual', operator }) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      if (!reason.trim()) return { ok: false, msg: '请填写退货原因' };
      const lines = items.filter((x) => x.qty > 0);
      if (lines.length === 0) return { ok: false, msg: '请填写退货数量' };
      for (const line of lines) {
        const it = doc.items.find((x) => x.productId === line.productId);
        if (!it) return { ok: false, msg: '商品不在采购单内' };
        const max = (it.signedQty ?? it.qualifiedQty ?? it.shippedQty) - (it.returnedQty ?? 0);
        if (line.qty > Math.max(0, max)) return { ok: false, msg: `${it.productName} 可退数量不足（${Math.max(0, max)}）` };
      }
      const shipment = doc.shipments?.find((s) => s.id === shipmentId);
      const consignShipment = shipment?.destination === 'consign'
        ? shipment
        : (doc.shipments ?? []).find((s) => s.destination === 'consign' && s.items.some((i) => lines.some((l) => l.productId === i.productId)));
      const consign = !!consignShipment;
      const returnItems = lines.map((l) => {
        const it = doc.items.find((x) => x.productId === l.productId)!;
        return { productId: l.productId, productName: it.productName, spec: it.spec, qty: l.qty, price: it.price, amount: l.qty * it.price };
      });
      const docRet: PurchaseReturnDoc = {
        id: `ct_${Date.now()}`, code: genDailyCode('CGTH', get().returns.map((x) => x.code)),
        source, docId, docCode: doc.code, shipmentId: consignShipment?.id ?? shipmentId, supplierId: doc.supplierId, supplierName: doc.supplierName,
        items: returnItems, amount: returnItems.reduce((s, x) => s + x.amount, 0),
        reason: reason.trim(), scheme, consign, status: 'pending', createTime: nowMin(),
      };
      set((s) => ({ returns: [docRet, ...s.returns] }));
      void operator;
      return { ok: true, msg: `采购退货单 ${docRet.code} 已创建`, doc: docRet };
    },
    confirmReturn: (id) => {
      const ret = get().returns.find((r) => r.id === id);
      if (!ret || ret.status !== 'pending') return { ok: false, msg: '退货单不在待确认状态' };
      set((s) => ({ returns: s.returns.map((r) => (r.id === id ? { ...r, status: (ret.consign ? 'pending_supplier' : 'pending_outbound') as PurchaseReturnDoc['status'] } : r)) }));
      return { ok: true, msg: ret.consign ? '已通知供货方，等待确认收回寄存库存' : '已确认，请到采购退货出库办理出库' };
    },
    markReturnShipped: (id, input) => {
      const ret = get().returns.find((r) => r.id === id);
      if (!ret || ret.status !== 'pending_outbound') return { ok: false, msg: '退货单不在待出库状态' };
      const doc = ret.docId ? get().docs.find((d) => d.id === ret.docId) : undefined;
      const shipment = doc?.shipments?.find((s) => s.id === ret.shipmentId);
      const warehouseId = shipment?.warehouseId ?? useInventoryStore.getState().defaultOutboundWarehouse()?.id ?? 'wh-ind-01';
      if (!input.logisticsCompany.trim() || !input.trackingNo.trim()) return { ok: false, msg: '请填写退货物流公司与单号' };
      useInventoryStore.getState().createOtherIo({
        direction: 'out', type: '采购退货出库', warehouseId,
        reason: `采购退货 ${ret.code} · ${ret.reason}`,
        operator: input.operator ?? '仓管',
        items: ret.items.map((it) => ({ productId: it.productId, qty: it.qty })),
      });
      const created = useInventoryStore.getState().otherIos[0];
      if (created) {
        const r = useInventoryStore.getState().approveOtherIo(created.id);
        if (!r.ok) return r;
      }
      // 退款方案冲减应付（三级：未进结算单冲采购单；进了结算单由结算单联动加负数调整行）
      if (doc) patchDoc(doc.id, (d) => deductReturn(d, ret));
      set((s) => ({ returns: s.returns.map((r) => (r.id === id ? { ...r, status: 'returning' as const } : r)) }));
      return { ok: true, msg: '退货出库完成，库存已减少，等待供货方确认收货' };
    },
    completeReturn: (id, operator) => {
      const ret = get().returns.find((r) => r.id === id);
      if (!ret) return { ok: false, msg: '退货单不存在' };
      const doc = ret.docId ? get().docs.find((d) => d.id === ret.docId) : undefined;
      if (ret.consign) {
        const shipment = doc?.shipments?.find((s) => s.id === ret.shipmentId);
        const warehouseId = shipment?.warehouseId;
        if (warehouseId) {
          for (const it of ret.items) {
            const before = useInventoryStore.getState().availableOf(it.productId, warehouseId);
            const consume = Math.min(before, it.qty);
            if (consume > 0) {
              useInventoryStore.getState().createOtherIo({
                direction: 'out', type: '采购退货出库', warehouseId,
                reason: `寄存库存退回 ${ret.code}`, operator: operator ?? '采购员',
                items: [{ productId: it.productId, qty: consume }],
              });
              const created = useInventoryStore.getState().otherIos[0];
              if (created) useInventoryStore.getState().approveOtherIo(created.id);
            }
          }
        }
      }
      /* 已退数量只在冲减时记一次（出库时已记过的不再重复） */
      if (doc) {
        patchDoc(doc.id, (d) => {
          const next = deductReturn(d, ret);
          return { ...next, history: [...(d.history ?? []), { time: nowMin(), action: '采购退货完成', detail: `${ret.code}${ret.scheme === 'refund' ? ` 冲减应付 ¥${ret.amount.toLocaleString()}` : ' · 换货方案不冲减应付'}` }] };
        });
      }
      set((s) => ({ returns: s.returns.map((r) => (r.id === id ? { ...r, status: 'done' as const } : r)) }));
      return { ok: true, msg: ret.scheme === 'refund' ? `退货完成，应付已冲减 ¥${ret.amount.toLocaleString()}` : '退货完成（换货方案，不冲减应付）' };
    },
    cancelReturn: (id) => set((s) => ({ returns: s.returns.map((r) => (r.id === id && r.status === 'pending' ? { ...r, status: 'cancelled' as const } : r)) })),

    /* ── 兼容旧接口 ── */
    findByChild: (childCode) => get().docs.find((d) => d.childOrderCode === childCode),
    findByOrderId: (orderId) => get().docs.find((d) => d.orderId === orderId || d.childOrderId === orderId),
    confirmByChild: (childCode) => {
      const doc = docOfChild(childCode);
      if (doc) get().confirmDoc(doc.id);
    },
    registerShipment: (childCode, input) => {
      const doc = docOfChild(childCode);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      return get().registerShipmentByDoc(doc.id, {
        destination: doc.deliveryMode === 'warehouse' ? 'own_warehouse' : 'customer',
        warehouseId: doc.deliveryMode === 'warehouse' ? (useInventoryStore.getState().defaultInboundWarehouse()?.id ?? 'wh-ind-01') : undefined,
        items: input.items,
        logisticsCompany: input.logisticsCompany,
        trackingNo: input.trackingNo,
        operator: input.operator,
      });
    },
    voidPackage: (childCode, packageId) => {
      const doc = docOfChild(childCode);
      const shipment = doc?.shipments?.find((s) => s.id === packageId || s.code === packageId);
      if (!doc || !shipment) return { ok: false, msg: '包裹不存在' };
      if (shipment.payableConfirmed) return { ok: false, msg: '已确认应付的发货单不可作废（请走退货流程）' };
      patchDoc(doc.id, (d) => ({
        ...d,
        shipments: (d.shipments ?? []).map((s) => (s.id === shipment.id ? { ...s, status: 'void' as const } : s)),
        history: [...(d.history ?? []), { time: nowMin(), action: '作废发货单', detail: shipment.code }],
      }));
      if (shipment.destination !== 'customer' && shipment.warehouseId) {
        for (const it of shipment.items) useInventoryStore.getState().reduceInTransit(shipment.warehouseId, it.productId, it.qty);
      }
      return { ok: true, msg: `发货单 ${shipment.code} 已作废` };
    },
    deliverPackage: (childCode, packageId) => {
      const doc = docOfChild(childCode);
      const shipment = doc?.shipments?.find((s) => s.id === packageId || s.code === packageId);
      if (!doc || !shipment) return;
      patchDoc(doc.id, (d) => ({
        ...d,
        shipments: (d.shipments ?? []).map((s) => (s.id === shipment.id
          ? { ...s, status: s.destination === 'own_warehouse' ? s.status : 'pending_accept' as const }
          : s)),
      }));
    },
    deliverAllByChild: (childCode) => {
      const doc = docOfChild(childCode);
      if (!doc) return;
      patchDoc(doc.id, (d) => ({
        ...d,
        shipments: (d.shipments ?? []).map((s) => (s.status === 'in_transit' && s.destination === 'customer' ? { ...s, status: 'pending_accept' as const } : s)),
        history: [...(d.history ?? []), { time: nowMin(), action: '确认签收', detail: '全部直发包裹已妥投' }],
      }));
    },
    confirmAllByChild: (childCode) => {
      const doc = docOfChild(childCode);
      if (!doc) return;
      for (const s of doc.shipments ?? []) {
        if (s.status === 'pending_accept') get().confirmPayable(doc.id, s.id);
      }
    },
    deliverPackageOfOrder: (orderId, shipmentId) => {
      const doc = get().docs.find((d) => (d.orderId === orderId || d.childOrderId === orderId) && (d.shipments ?? []).some((x) => x.id === shipmentId));
      const shipment = doc?.shipments?.find((x) => x.id === shipmentId);
      if (!doc || !shipment) return { ok: false, msg: '发货单不存在' };
      if (shipment.status !== 'in_transit') return { ok: false, msg: '该发货单不在运输中' };
      patchDoc(doc.id, (d) => ({
        ...d,
        shipments: (d.shipments ?? []).map((x) => (x.id === shipmentId ? { ...x, status: 'pending_accept' as const } : x)),
        history: [...(d.history ?? []), { time: nowMin(), action: '发货单妥投', detail: shipment.code }],
      }));
      return { ok: true, msg: shipment.code };
    },
    confirmPackageOfOrder: (orderId, shipmentId) => {
      const doc = get().docs.find((d) => (d.orderId === orderId || d.childOrderId === orderId) && (d.shipments ?? []).some((x) => x.id === shipmentId));
      const shipment = doc?.shipments?.find((x) => x.id === shipmentId);
      if (!doc || !shipment) return { ok: false, msg: '发货单不存在' };
      if (shipment.status === 'accepted') return { ok: false, msg: '该发货单已确收' };
      if (shipment.status !== 'pending_accept') return { ok: false, msg: '该发货单尚未妥投，不能确认收货' };
      get().confirmPayable(doc.id, shipment.id);
      return { ok: true, msg: shipment.code };
    },
    splitShipmentForNewChild: (docId, shipmentId, target) => {
      const doc = get().docs.find((d) => d.id === docId);
      const shipment = doc?.shipments?.find((s) => s.id === shipmentId);
      if (!doc || !shipment) return;
      const shippedMap = new Map<string, number>();
      shipment.items.forEach((si) => shippedMap.set(si.productId, (shippedMap.get(si.productId) ?? 0) + si.qty));
      const remainItems = doc.items
        .map((it) => {
          const q = shippedMap.get(it.productId) ?? 0;
          return { ...it, quantity: it.quantity - q, shippedQty: Math.max(0, (it.shippedQty ?? 0) - q) };
        })
        .filter((it) => it.quantity > 0);
      const newItems = shipment.items.map((si) => {
        const src = doc.items.find((it) => it.productId === si.productId);
        return src
          ? { ...src, quantity: si.qty, shippedQty: si.qty }
          : { productId: si.productId, productName: si.productName, spec: '', quantity: si.qty, shippedQty: si.qty, price: 0, amount: 0 };
      });
      const newId = `po_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      const newCode = `CG-${target.childOrderCode}`;
      const newDoc = recalcDoc({
        ...doc,
        id: newId,
        code: newCode,
        items: newItems as PurchaseDocItem[],
        childOrderId: target.childOrderId,
        childOrderCode: target.childOrderCode,
        shipments: [{ ...shipment, docId: newId, docCode: newCode, salesFulfillmentCode: target.childOrderCode }],
        history: [...(doc.history ?? []), { time: nowMin(), action: '部分发货拆分采购单', detail: `由 ${doc.code} 拆出已发部分，关联新履约单 ${target.childOrderCode}` }],
      });
      const remainHistory = { time: nowMin(), action: '部分发货拆分采购单', detail: `已发部分转由 ${newCode} 承接（履约单 ${target.childOrderCode}），本单保留未发剩余` };
      set((s) => ({
        docs: [
          newDoc,
          ...s.docs.map((d) => (d.id === docId
            ? recalcDoc({ ...d, items: remainItems, shipments: (d.shipments ?? []).filter((x) => x.id !== shipmentId), history: [...(d.history ?? []), remainHistory] })
            : d)),
        ],
      }));
      useInventoryStore.getState().updateSalesShipmentOrderCode(shipment.code, target.childOrderCode);
    },
    splitSourcesForNewChild: (sourceOrderId, target, lines) => {
      const need = new Map<string, number>();
      for (const l of lines) {
        if (l.qty > 0) need.set(l.productId, (need.get(l.productId) ?? 0) + l.qty);
      }
      if (![...need.values()].some((q) => q > 0)) return;
      const takeNeed = (productId: string, max: number) => {
        const left = need.get(productId) ?? 0;
        const q = Math.min(max, left);
        if (q > 0) need.set(productId, left - q);
        return q;
      };

      /* 1. 采购申请：未下单 / 部分转单的申请按实发数量拆到新履约单 */
      const appCodes = get().applications.map((a) => a.code);
      const newApps: PurchaseApplication[] = [];
      const appUpdates = new Map<string, PurchaseApplication>();
      for (const app of get().applications) {
        if (app.orderId !== sourceOrderId || (app.status !== 'pending' && app.status !== 'partial')) continue;
        const movedItems: PurchaseApplicationItem[] = [];
        const restItems: PurchaseApplicationItem[] = [];
        for (const it of app.items) {
          const q = takeNeed(it.productId, it.qty);
          if (q > 0) movedItems.push({ ...it, qty: q });
          if (it.qty - q > 0) restItems.push({ ...it, qty: it.qty - q });
        }
        if (movedItems.length === 0) continue;
        const code = genPurchaseOrderCode([...get().applications, ...newApps], get().docs);
        appCodes.push(code);
        newApps.push({
          ...app,
          id: `pa_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          code,
          orderId: target.childOrderId,
          orderCode: target.childOrderCode,
          items: movedItems,
          status: 'pending',
          docCode: undefined,
          needRedo: false,
          remark: [app.remark, `由履约单 ${app.orderCode ?? ''} 部分发货拆出 → ${target.childOrderCode}`].filter(Boolean).join(' · '),
        });
        appUpdates.set(app.id, {
          ...app,
          items: restItems,
          status: restItems.length === 0 ? (app.status === 'partial' ? 'ordered' : 'cancelled') : app.status,
          remark: [app.remark, `已发部分采购申请拆至 ${target.childOrderCode}`].filter(Boolean).join(' · '),
        });
      }
      if (newApps.length > 0 || appUpdates.size > 0) {
        set((s) => ({
          applications: [
            ...newApps,
            ...s.applications.map((a) => appUpdates.get(a.id) ?? a),
          ],
        }));
      }

      /* 2. 采购单：只拆尚未发货的采购单（已有发货 / 到货 / 预付的记录保留在原单，避免拆断应付与对账） */
      const docCodes = get().docs.map((d) => d.code);
      const newDocs: PurchaseDoc[] = [];
      const docUpdates = new Map<string, PurchaseDoc>();
      for (const doc of get().docs) {
        if (doc.childOrderId !== sourceOrderId && doc.orderId !== sourceOrderId) continue;
        if (['cancelled', 'rejected', 'settled'].includes(doc.status)) continue;
        if (doc.confirmStatus === 'cancelled' || doc.confirmStatus === 'rejected') continue;
        if ((doc.shipments ?? []).some((s) => s.status !== 'void')) continue;
        if ((doc.prepayments?.length ?? 0) > 0) continue;
        const movedItems: PurchaseDocItem[] = [];
        const restItems: PurchaseDocItem[] = [];
        for (const it of doc.items) {
          const q = takeNeed(it.productId, it.quantity);
          if (q <= 0) {
            restItems.push(it);
            continue;
          }
          if (it.allocations?.length) {
            let left = q;
            const movedAllocs: PurchaseAllocation[] = [];
            const restAllocs: PurchaseAllocation[] = [];
            it.allocations.forEach((a, idx) => {
              const take = Math.min(a.qty, left);
              if (take > 0) {
                movedAllocs.push({ ...a, id: `al_split_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`, qty: take });
                left -= take;
              }
              if (a.qty - take > 0) restAllocs.push({ ...a, qty: a.qty - take });
            });
            movedItems.push({
              ...it,
              quantity: q,
              shippedQty: 0,
              arrivalQty: 0,
              qualifiedQty: 0,
              signedQty: 0,
              returnedQty: 0,
              requestedQty: it.requestedQty ? Math.min(it.requestedQty, q) : undefined,
              allocations: movedAllocs,
              destination: movedAllocs[0]?.destination ?? it.destination,
              warehouseId: movedAllocs[0]?.warehouseId ?? it.warehouseId,
              warehouseName: movedAllocs[0]?.warehouseName ?? it.warehouseName,
            });
            if (it.quantity - q > 0) {
              restItems.push({
                ...it,
                quantity: it.quantity - q,
                requestedQty: it.requestedQty ? Math.max(0, it.requestedQty - q) : undefined,
                allocations: restAllocs.length > 0 ? restAllocs : undefined,
                destination: restAllocs[0]?.destination ?? it.destination,
                warehouseId: restAllocs[0]?.warehouseId ?? it.warehouseId,
                warehouseName: restAllocs[0]?.warehouseName ?? it.warehouseName,
              });
            }
          } else {
            movedItems.push({
              ...it,
              quantity: q,
              shippedQty: 0,
              arrivalQty: 0,
              qualifiedQty: 0,
              signedQty: 0,
              returnedQty: 0,
              requestedQty: it.requestedQty ? Math.min(it.requestedQty, q) : undefined,
            });
            if (it.quantity - q > 0) {
              restItems.push({
                ...it,
                quantity: it.quantity - q,
                requestedQty: it.requestedQty ? Math.max(0, it.requestedQty - q) : undefined,
              });
            }
          }
        }
        if (movedItems.length === 0) continue;
        let newCode = `CG-${target.childOrderCode}`;
        if (docCodes.includes(newCode)) {
          let n = 2;
          while (docCodes.includes(`${newCode}-${n}`)) n += 1;
          newCode = `${newCode}-${n}`;
        }
        docCodes.push(newCode);
        const newId = `po_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
        const newDoc = recalcDoc({
          ...doc,
          id: newId,
          code: newCode,
          orderId: target.childOrderId,
          childOrderId: target.childOrderId,
          childOrderCode: target.childOrderCode,
          motherCode: target.motherCode,
          items: movedItems,
          shipments: [],
          packages: [],
          applicationId: undefined,
          history: [{ time: nowMin(), action: '部分发货拆分采购单', detail: `由 ${doc.code} 按已发数量拆出，关联新履约单 ${target.childOrderCode}` }],
        });
        newDocs.push(newDoc);
        docUpdates.set(doc.id, recalcDoc({
          ...doc,
          items: restItems,
          ...(restItems.length === 0 ? { confirmStatus: 'cancelled' as const, status: 'cancelled' as const } : {}),
          history: [
            ...(doc.history ?? []),
            { time: nowMin(), action: '部分发货拆分采购单', detail: `已发部分转由 ${newCode} 承接（履约单 ${target.childOrderCode}），本单保留剩余` },
          ],
        }));
      }
      if (newDocs.length > 0 || docUpdates.size > 0) {
        set((s) => ({
          docs: [
            ...newDocs,
            ...s.docs.map((d) => docUpdates.get(d.id) ?? d),
          ],
        }));
      }
    },
    settleByChild: (childCode, packageNos) => {
      const doc = docOfChild(childCode);
      if (!doc) return;
      if (packageNos && packageNos.length > 0) {
        get().settleDoc(doc.id);
        return;
      }
      get().settleDoc(doc.id);
    },
    removeByChild: (childCode) => {
      const doc = docOfChild(childCode);
      if (!doc) return;
      if (doc.items.some((it) => (it.shippedQty ?? 0) > 0)) {
        patchDoc(doc.id, (d) => ({ ...d, confirmStatus: 'cancelled', history: [...(d.history ?? []), { time: nowMin(), action: '履约单取回', detail: '已发货部分保留，未发货部分作废' }] }));
        return;
      }
      patchDoc(doc.id, (d) => ({ ...d, confirmStatus: 'cancelled', history: [...(d.history ?? []), { time: nowMin(), action: '履约单取回/退回', detail: '采购单作废并留痕' }] }));
    },
    /** 履约单部分转出：按商品扣减该履约单下采购单的未发货数量（扣到 0 的行删除，整单无行则作废） */
    reduceUnshippedByChild: (childCode, lines) => {
      const docs = get().docs.filter((d) => d.childOrderCode === childCode);
      if (docs.length === 0 || lines.length === 0) return;
      let need = lines.map((l) => ({ ...l }));
      for (const doc of docs) {
        const cut: { productName: string; qty: number }[] = [];
        const nextItems = doc.items.map((it) => {
          const target = need.find((n) => n.productName === it.productName);
          if (!target || target.quantity <= 0) return it;
          const unshipped = Math.max(0, it.quantity - (it.shippedQty ?? 0));
          const q = Math.min(unshipped, target.quantity);
          if (q <= 0) return it;
          target.quantity -= q;
          cut.push({ productName: it.productName, qty: q });
          return { ...it, quantity: it.quantity - q };
        }).filter((it) => it.quantity > 0);
        if (cut.length === 0) continue;
        const detail = cut.map((c) => `${c.productName}×${c.qty}`).join('、');
        if (nextItems.length === 0) {
          patchDoc(doc.id, (d) => ({ ...d, confirmStatus: 'cancelled', history: [...(d.history ?? []), { time: nowMin(), action: '履约单部分转出', detail: `${detail} 转出，采购单作废` }] }));
        } else {
          patchDoc(doc.id, (d) => ({ ...d, items: nextItems, history: [...(d.history ?? []), { time: nowMin(), action: '履约单部分转出', detail: `${detail} 随履约单转出，扣减未发货数量` }] }));
        }
      }
    },
    receiveByChild: (childCode) => {
      const doc = docOfChild(childCode);
      if (!doc) return;
      const wh = useInventoryStore.getState().defaultInboundWarehouse();
      for (const s of doc.shipments ?? []) {
        if (s.status !== 'in_transit' || s.destination !== 'own_warehouse') continue;
        const inbound = useInventoryStore.getState().postInbound({
          type: 'purchase', sourceCode: s.code, warehouseId: s.warehouseId ?? wh?.id ?? 'wh-ind-01',
          operator: '仓管',
          items: s.items.map((it) => ({
            productId: it.productId, qty: it.qty, qualifiedQty: it.qty,
            batchNo: it.batchNo || `B${Date.now().toString().slice(-8)}`,
            productionDate: it.productionDate,
            cost: doc.items.find((i) => i.productId === it.productId)?.price ?? 0,
          })),
        });
        if (s.warehouseId) for (const it of s.items) useInventoryStore.getState().reduceInTransit(s.warehouseId, it.productId, it.qty);
        patchDoc(doc.id, (d) => ({
          ...d,
          shipments: (d.shipments ?? []).map((x) => (x.id === s.id
            ? { ...x, status: 'accepted' as const, inboundCode: inbound.code, payableConfirmed: true, payableAmount: x.items.reduce((sum, i) => sum + i.qty * (d.items.find((di) => di.productId === i.productId)?.price ?? 0), 0), items: x.items.map((i) => ({ ...i, arrivalQty: i.qty, qualifiedQty: i.qty, signedQty: i.qty })) }
            : x)),
        }));
      }
    },
    listByChildOrder: (childOrderId) => get().docs.filter((d) => d.childOrderId === childOrderId || d.orderId === childOrderId),
  };
}, {
  /* 采购单需跨工作台标签页共享：管理后台新建后，合作商工作台新标签页可直接看到 */
  name: 'dacha-purchase-store',
  storage: createJSONStorage(() => localStorage),
  /* 升级版本号以重置旧缓存：付款条件、计划分配、预付款等新字段按新口径重新生成示例数据 */
  version: 6,
  partialize: (s) => ({ docs: s.docs, applications: s.applications, returns: s.returns }),
}));

/** 多标签页同步：任一标签页新建/确认/发货采购单后，其他标签页实时重新水合 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'dacha-purchase-store' && e.newValue) {
      void usePurchaseStore.persist.rehydrate();
    }
  });
}

/** 由自营子单 + 库存台账生成默认供应方案行（库存优先直发，缺口为净需求） */
export function buildSupplyPlan(child: { items: { productId: string; productName: string; spec: string; quantity: number }[] }): SupplyPlanLine[] {
  const inv = useInventoryStore.getState();
  return child.items.map((it) => {
    const stockQty = inv.platformAvailableOf(it.productId);
    const stockUseQty = Math.min(it.quantity, stockQty);
    return {
      productId: it.productId, productName: it.productName, spec: it.spec,
      orderQty: it.quantity, stockQty,
      netQty: it.quantity - stockUseQty,
      stockUseQty, purchaseQty: it.quantity - stockUseQty,
    };
  });
}

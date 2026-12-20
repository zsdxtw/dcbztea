/**
 * 采购 Store（《采购及仓储模块需求设计说明书》二、三、四）
 *
 * 三类采购共用一张单据：备货采购（stock）/ 以销定采（sales）/ 转派履约（transfer）。
 * 采购单独立编号 CG-YYMMDD0001，所有操作按采购单 ID 定位。
 * 采购发货单挂在采购单下，每张一个去向（直发客户 / 入自有仓 / 寄存合作仓）。
 * 应付按采购发货单确认；采购退货冲减应付。
 * 库存变动统一走 inventoryStore（入库、在途、寄售、出库）。
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  ExternalOrder, PurchaseApplication, PurchaseApplicationItem, PurchaseConfirmStatus, PurchaseDoc, PurchaseDocItem,
  PurchaseDocSource, PurchaseDocType, PurchaseExecStatus, PurchasePriceMode, PurchaseReturnDoc, PurchaseReturnSource, PurchaseSettleStatus,
  PurchaseShipment, PurchaseShipmentDestination, PurchaseShipmentItem, ShipmentPackage,
} from '../types';
import { externalOrderSeeds } from '../data/externalOrders';
import { useSupplierStore } from './supplierStore';
import { orderPlatformRate } from './customerStore';
import { useInventoryStore, genDailyCode, productNameOf, productSpecOf } from './inventoryStore';
import type { SupplyPlanLine } from '../types';
import { soRootOf, fulfillmentNoOf } from '../utils/orderCodes';
import { commissionPriceOf, dachaRateOf, resolveSupplierQuote } from '../utils/purchasePricing';

const now = () => new Date().toISOString().slice(0, 10);
const nowMin = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const pad2 = (n: number) => String(n).padStart(2, '0');

export { soRootOf, genDailyCode };

/** 采购单号：CG-年月日6位+4位顺序号（按日从 0001 起，删除不回收） */
export function genPurchaseCode(docs: PurchaseDoc[]): string {
  return genDailyCode('CG', docs.map((d) => d.code));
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
  const settleStatus: PurchaseSettleStatus = input.status === 'settled' || input.settleStatus === 'settled'
    ? 'settled'
    : allPayable
      ? (input.settleStatus && input.settleStatus !== 'none' ? input.settleStatus : 'pending_reconcile')
      : (input.settleStatus ?? 'none');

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
    amount: items.reduce((s, i) => s + i.price * i.quantity, 0),
    payableAmount,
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

  const prepay = mkStockDoc('po_seed_prepay_1', '3', '30', 15, '2026-12-16 10:20', {
    paymentStage: 'prepay', settleStatus: 'pending_prepay',
    history: [
      { time: '2026-12-16 10:20', action: '新建采购单', detail: '备货采购 · 八马茶业股份有限公司' },
      { time: '2026-12-16 11:00', action: '供货方确认', detail: '已确认，等待预付货款' },
    ],
  });
  if (prepay) docs.push(recalcDoc(prepay));

  return docs;
}

/* ───────────────────────── 构造采购单 ───────────────────────── */

interface BuildOpts { code?: string; id?: string; priceMode?: PurchasePriceMode }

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
  }[];
}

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
  createDocFromApplication: (id: string, input: {
    supplierId: string;
    supplierName: string;
    items?: {
      productId: string;
      price: number;
      quantity?: number;
      mode?: 'warehouse' | 'direct';
      /** 按商品拆分的直发数量（直发客户） */
      directQty?: number;
      /** 按商品拆分的入库数量（入库采购） */
      warehouseQty?: number;
    }[];
    paymentStage?: 'prepay' | 'after_receipt';
    /** 统一发货方式（未按商品指定 mode 时使用） */
    deliveryMode?: 'warehouse' | 'direct';
    /** 先入仓时的入仓仓 */
    warehouseId?: string;
    warehouseDestination?: 'own_warehouse' | 'consign';
    /** 实际采购数量大于申请数量时，多余数量的去向 */
    surplusDestination?: 'own_warehouse' | 'consign';
    surplusWarehouseId?: string;
  }) => { ok: boolean; msg: string; doc?: PurchaseDoc; docs?: PurchaseDoc[] };

  /* ── 采购单 ── */
  createDoc: (input: NewPurchaseOrderInput) => { ok: boolean; msg: string; doc?: PurchaseDoc };
  /** 由子销售订单生成采购单（转派 1:1 / 自营以销定采） */
  createFromChild: (input: CreateInput) => PurchaseDoc;
  confirmDoc: (docId: string) => { ok: boolean; msg: string };
  rejectDoc: (docId: string, reason?: string) => void;
  cancelDoc: (docId: string) => { ok: boolean; msg: string };
  /** 代登记发货 → 采购发货单 */
  registerShipmentByDoc: (docId: string, input: {
    destination: PurchaseShipmentDestination;
    warehouseId?: string;
    items: { productId: string; qty: number; batchNo?: string; productionDate?: string }[];
    logisticsCompany?: string;
    trackingNo?: string;
    expectedArrival?: string;
    operator?: string;
  }) => { ok: boolean; msg: string };
  /** 寄存入库确认（合作商 / 采购员代操作） */
  confirmConsignInbound: (docId: string, shipmentId: string, input: {
    items: { productId: string; qty: number; batchNo: string; productionDate?: string }[];
    operator?: string;
  }) => { ok: boolean; msg: string };
  /** 确认交付 → 确认应付 */
  confirmPayable: (docId: string, shipmentId: string, input?: {
    items?: { productId: string; signedQty: number }[];
    diffQty?: number;
    diffNote?: string;
    operator?: string;
  }) => { ok: boolean; msg: string };
  /** 关闭短少部分，让发货单完结 */
  closeShortage: (docId: string, shipmentId: string) => { ok: boolean; msg: string };
  /** 标记采购单已结算（由采购结算单办结联动） */
  settleDoc: (docId: string) => void;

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
  /** 代确认收货 / 寄售库存收回 → 退货完成，冲减应付 */
  completeReturn: (id: string, operator?: string) => { ok: boolean; msg: string };
  cancelReturn: (id: string) => void;

  /* ── 兼容旧接口（按履约单号） ── */
  findByChild: (childCode: string) => PurchaseDoc | undefined;
  findByOrderId: (orderId: string) => PurchaseDoc | undefined;
  confirmByChild: (childCode: string) => void;
  registerShipment: (childCode: string, input: { logisticsCompany: string; trackingNo: string; items: { productId: string; qty: number }[]; operator?: string }) => { ok: boolean; msg: string };
  /** 方案 A 部分发货：将本次已发货的包裹与商品从原采购单拆出，关联到新履约单；原单保留未发剩余 */
  splitShipmentForNewChild: (docId: string, shipmentId: string, target: { childOrderId: string; childOrderCode: string; motherCode: string }) => void;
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
        };
      });
    void supplier;
    return recalcDoc({
      id: `po_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      code: genPurchaseCode(get().docs),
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
      settleStatus: input.paymentStage === 'prepay' ? 'pending_prepay' : 'none',
      createTime: nowMin(),
      packages: [],
      shipments: [],
      orderId: input.order?.id ?? input.orderId,
      applicationId: input.applicationId,
      paymentStage: input.paymentStage ?? 'after_receipt',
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
      id: 'pa_seed_1', code: 'CGSQ-2612010001', source: 'warning', kind: 'stock',
      items: [
        { productId: '7', productName: productNameOf('7'), spec: '50g/罐', qty: 60, destination: 'own_warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓' },
        { productId: '21', productName: productNameOf('21'), spec: productSpecOf('21'), qty: 200, destination: 'own_warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓' },
      ],
      expectedDate: '2026-12-10', applicant: '采购员小陈', createTime: '2026-12-01 10:20', status: 'pending',
      remark: '安全库存预警转采购申请',
    },
    ...(seed[0] ? [{
      id: 'pa_seed_2', code: 'CGSQ-2612010002', source: 'shortage' as const, kind: 'sales' as const,
      items: seed[0].items.map((it) => ({
        productId: it.productId, productName: it.productName, spec: it.spec, qty: it.quantity,
        destination: 'customer' as const,
      })),
      expectedDate: '2026-12-05', applicant: '销售运营', createTime: seed[0].createTime, status: 'ordered' as const,
      docCode: seed[0].code, remark: '直接下单补录的需求来源',
    }] : []),
    {
      id: 'pa_seed_3', code: 'CGSQ-2612020001', source: 'manual', kind: 'stock',
      items: [
        { productId: '10', productName: productNameOf('10'), spec: productSpecOf('10'), qty: 30, destination: 'own_warehouse', warehouseId: 'wh-ind-02', warehouseName: '武夷仓区' },
      ],
      expectedDate: '2026-12-12', applicant: '采购员小陈', createTime: '2026-12-02 09:40', status: 'cancelled',
      remark: '备货计划调整，申请已取消',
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
    mk('pr_seed_5', 'CGTH-2612140002', 'po_seed_stock_1', '15', 10, 'pending_supplier', 'refund', true, '寄售仓临期批次退回', '2026-12-14 14:00');
    mk('pr_seed_6', 'CGTH-2612150001', 'po_seed_settled_1', '18', 4, 'done', 'refund', false, '到货数量短少，退回冲减应付', '2026-12-15 09:30');
    mk('pr_seed_7', 'CGTH-2612150002', 'po_seed_stock_1', '2', 1, 'cancelled', 'refund', false, '误操作发起，已撤回', '2026-12-15 10:10');
    return list;
  })();

  return {
    docs: seed,
    applications: seedApplications,
    returns: seedReturns,

    /* ── 采购申请 ── */
    createApplication: ({ source = 'manual', kind = 'stock', purchaseType, allowDirect, supplierId, supplierName, orderId, orderCode, items, expectedDate, applicant = '采购员', remark }) => {
      const doc: PurchaseApplication = {
        id: `pa_${Date.now()}`, code: genDailyCode('CGSQ', get().applications.map((x) => x.code)),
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
      if (app.status !== 'pending') return { ok: false, msg: '该申请已处理' };
      const isSales = app.kind === 'sales';
      const allowDirect = app.allowDirect ?? true;
      /** 统一发货方式：申请已定类型时以此为准，否则用弹窗选择 */
      const fallbackMode: 'warehouse' | 'direct' =
        app.purchaseType === 'direct' ? 'direct' : app.purchaseType === 'inbound' ? 'warehouse' : (input.deliveryMode ?? 'warehouse');

      /** 每行按「直发数量 / 入库数量」拆分（同一商品可同时直发与入库） */
      const rows = app.items.map((it) => {
        const override = input.items?.find((x) => x.productId === it.productId);
        const price = override?.price || resolveSupplierQuote(input.supplierId, it.productId, it.productName).price;
        let directQty = 0;
        let warehouseQty = 0;
        if (!isSales) {
          warehouseQty = it.qty;
        } else if (override && (override.directQty !== undefined || override.warehouseQty !== undefined)) {
          directQty = Number(override.directQty ?? 0) || 0;
          warehouseQty = Number(override.warehouseQty ?? 0) || 0;
        } else {
          const q = override?.quantity ?? it.qty;
          const mode = override?.mode ?? fallbackMode;
          if (mode === 'direct') directQty = q; else warehouseQty = q;
        }
        return { it, price, directQty, warehouseQty, totalQty: directQty + warehouseQty };
      });

      /* ── 校验（全部通过后再建单，避免只建成一半） ── */
      if (rows.some((r) => !(r.price > 0))) {
        return { ok: false, msg: `${productNameOf(rows.find((r) => !(r.price > 0))!.it.productId)} 缺少采购价（无报价时请手工填写）` };
      }
      if (isSales) {
        if (rows.every((r) => r.totalQty <= 0)) return { ok: false, msg: '请填写本次采购数量' };
        if (!allowDirect && rows.some((r) => r.directQty > 0)) return { ok: false, msg: '该申请不允许直发客户，请改为入库采购' };
        if (rows.some((r) => r.totalQty < r.it.qty)) {
          const bad = rows.find((r) => r.totalQty < r.it.qty)!;
          return { ok: false, msg: `${bad.it.productName} 实际采购数量不能小于申请数量（${bad.it.qty}）` };
        }
        if (rows.some((r) => r.warehouseQty > 0) && !input.warehouseId && !app.items.some((it) => it.warehouseId)) {
          return { ok: false, msg: '请选择入库采购的入仓仓' };
        }
        if (rows.some((r) => r.totalQty > r.it.qty) && !input.surplusWarehouseId) {
          return { ok: false, msg: '实际采购数量大于申请数量，请选择多余数量的收货仓' };
        }
      }

      /** 拆成发货方式维度的采购行：同一商品直发 + 入库各生成一行 */
      const pieces = rows.flatMap((r) => {
        const surplus = Math.max(0, r.totalQty - r.it.qty);
        const list: { it: PurchaseApplicationItem; price: number; mode: 'direct' | 'warehouse'; quantity: number; surplusQty: number }[] = [];
        if (r.directQty > 0) list.push({ it: r.it, price: r.price, mode: 'direct', quantity: r.directQty, surplusQty: r.warehouseQty > 0 ? 0 : surplus });
        if (r.warehouseQty > 0) list.push({ it: r.it, price: r.price, mode: 'warehouse', quantity: r.warehouseQty, surplusQty: surplus });
        return list;
      });


      const inv = useInventoryStore.getState();
      const surplusWh = input.surplusWarehouseId ? inv.warehouses.find((w) => w.id === input.surplusWarehouseId) : undefined;
      const made: PurchaseDoc[] = [];
      for (const mode of ['direct', 'warehouse'] as const) {
        const group = pieces.filter((r) => r.mode === mode);
        if (group.length === 0) continue;
        const items = group.map((r) => {
          const whId = input.warehouseId ?? r.it.warehouseId;
          const deliveryWarehouse = mode === 'direct' ? undefined : inv.warehouses.find((w) => w.id === whId);
          return {
            productId: r.it.productId,
            quantity: r.quantity,
            price: r.price,
            requestedQty: r.it.qty,
            destination: (mode === 'direct'
              ? 'customer'
              : (input.warehouseDestination ?? r.it.destination ?? 'own_warehouse') === 'consign' ? 'consign' : 'own_warehouse') as PurchaseShipmentDestination,
            warehouseId: deliveryWarehouse?.id,
            warehouseName: deliveryWarehouse?.name,
            ...(r.surplusQty > 0 ? {
              surplusQty: r.surplusQty,
              surplusDestination: input.surplusDestination,
              surplusWarehouseId: input.surplusWarehouseId,
              surplusWarehouseName: surplusWh?.name,
            } : {}),
          };
        });
        const r = get().createDoc({
          type: isSales ? 'sales' : 'stock',
          source: isSales ? 'self' : 'manual',
          supplierId: input.supplierId, supplierName: input.supplierName,
          paymentStage: input.paymentStage ?? 'after_receipt', applicationId: id,
          orderId: app.orderId, orderCode: app.orderCode, motherCode: app.orderCode,
          deliveryMode: mode === 'direct' ? 'direct' : 'warehouse',
          surplusDestination: isSales ? input.surplusDestination : undefined,
          surplusWarehouseId: surplusWh?.id, surplusWarehouseName: surplusWh?.name,
          requestedAmount: app.items.reduce((s, it) => s + it.qty, 0),
          items,
        });
        if (!r.ok) return r;
        if (r.doc) made.push(r.doc);
      }
      const codeText = made.map((d) => d.code).join('、');
      set((s) => ({ applications: s.applications.map((a) => (a.id === id ? { ...a, status: 'ordered' as const, docCode: codeText } : a)) }));
      return { ok: true, msg: `已生成采购单 ${codeText}`, doc: made[0], docs: made };
    },


    /* ── 采购单 ── */
    createDoc: (input) => {
      if (!isSelfPurchaseSupplier(input.supplierId)) return { ok: false, msg: '采购供货方仅限品牌商 / 供应商（服务商只承接转派履约）' };
      if (input.items.length === 0) return { ok: false, msg: '请添加采购商品' };
      for (const it of input.items) {
        if (!(it.quantity > 0)) return { ok: false, msg: '采购数量必须大于 0' };
        if (!(it.price ?? 0) || (it.price ?? 0) <= 0) return { ok: false, msg: `${productNameOf(it.productId)} 缺少采购价（无报价时请手工填写）` };
        if (it.destination === 'own_warehouse' && !it.warehouseId) return { ok: false, msg: '请选择收货仓' };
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
          id: `pa_${Date.now()}`, code: genDailyCode('CGSQ', get().applications.map((x) => x.code)),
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
      const doc = buildDoc(child, source, priceOf, now(), {
        code: genPurchaseCode(get().docs),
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
    rejectDoc: (docId, reason) => patchDoc(docId, (d) => ({
      ...d, confirmStatus: 'rejected',
      history: [...(d.history ?? []), { time: nowMin(), action: '拒绝接单', detail: reason || '供货方拒绝接单' }],
    })),
    cancelDoc: (docId) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      if (doc.items.some((it) => (it.shippedQty ?? 0) > 0)) return { ok: false, msg: '已发货的采购单不能取消，请走采购退货' };
      patchDoc(docId, (d) => ({
        ...d, confirmStatus: 'cancelled',
        history: [...(d.history ?? []), { time: nowMin(), action: '取消采购单', detail: '未发货，取消采购单' }],
      }));
      return { ok: true, msg: '采购单已取消' };
    },

    registerShipmentByDoc: (docId, input) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return { ok: false, msg: '采购单不存在' };
      if (doc.confirmStatus !== 'confirmed') return { ok: false, msg: '采购单尚未确认，不能发货' };
      if (!['own_warehouse', 'consign'].includes(input.destination) && (!input.logisticsCompany?.trim() || !input.trackingNo?.trim())) {
        return { ok: false, msg: '直发客户请填写物流公司与物流单号' };
      }
      if (input.destination !== 'customer' && !input.warehouseId) return { ok: false, msg: '请选择收货仓' };
      const lines = input.items.filter((x) => x.qty > 0);
      if (lines.length === 0) return { ok: false, msg: '请填写本次发货数量' };
      for (const line of lines) {
        const it = doc.items.find((x) => x.productId === line.productId);
        if (!it) return { ok: false, msg: '商品不在采购单内' };
        if (line.qty > it.quantity - it.shippedQty) return { ok: false, msg: `${it.productName} 本次发货数量超出剩余可发（${it.quantity - it.shippedQty}）` };
      }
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
          return {
            productId: l.productId, productName: it.productName, spec: it.spec, qty: l.qty,
            batchNo: l.batchNo, productionDate: l.productionDate,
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
      if (input.destination !== 'customer') {
        for (const l of lines) useInventoryStore.getState().addInTransit(wh!.id, l.productId, productNameOf(l.productId), l.qty);
      } else if (doc.childOrderCode && doc.childOrderCode !== '—') {
        /* 底层发货单据（内部 ID，一个发货单据可贯穿采购与销售）对外统一按履约单号关联 */
        const fulCode = fulfillmentNoOf(doc.childOrderCode);
        useInventoryStore.getState().addSalesShipment({
          code: shipment.code,
          orderCode: fulCode, purchaseShipmentCode: shipment.code,
          logisticsCompany: shipment.logisticsCompany ?? '—', trackingNo: shipment.trackingNo ?? '—',
          items: shipment.items.map((x) => ({ productId: x.productId, productName: x.productName, qty: x.qty })),
        });
        shipment.salesFulfillmentCode = fulCode;
      }
      patchDoc(docId, (d) => ({
        ...d,
        shipments: [...(d.shipments ?? []), shipment],
        history: [...(d.history ?? []), { time: nowMin(), action: '登记发货', detail: `${shipment.code} · ${input.destination === 'customer' ? '直发客户' : input.destination === 'consign' ? '寄存合作仓' : '入自有仓'} · ${lines.reduce((s, x) => s + x.qty, 0)} 件` }],
      }));
      return { ok: true, msg: `采购发货单 ${shipment.code} 已生成` };
    },

    confirmConsignInbound: (docId, shipmentId, input) => {
      const doc = get().docs.find((d) => d.id === docId);
      const shipment = doc?.shipments?.find((x) => x.id === shipmentId);
      if (!doc || !shipment) return { ok: false, msg: '采购发货单不存在' };
      if (shipment.destination !== 'consign' || shipment.status !== 'pending_consign') return { ok: false, msg: '该发货单不在待寄存入库状态' };
      if (!shipment.warehouseId) return { ok: false, msg: '缺少寄存合作仓' };
      const items = input.items.filter((x) => x.qty > 0);
      if (items.length === 0) return { ok: false, msg: '请填写实存数量' };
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
      patchDoc(docId, (d) => ({
        ...d,
        shipments: (d.shipments ?? []).map((s) => (s.id === shipmentId
          ? {
              ...s, status: 'pending_accept', inboundCode: inbound.code,
              items: s.items.map((x) => {
                const got = items.find((y) => y.productId === x.productId);
                return got ? { ...x, batchNo: got.batchNo, productionDate: got.productionDate, arrivalQty: got.qty, qualifiedQty: got.qty, signedQty: got.qty } : x;
              }),
            }
          : s)),
        history: [...(d.history ?? []), { time: nowMin(), action: '确认寄存入库', detail: `${shipment.code} → ${inbound.code} · ${shipment.warehouseName}` }],
      }));
      return { ok: true, msg: `寄存入库完成（${inbound.code}），寄售库存已增加` };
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

    closeShortage: (docId, shipmentId) => {
      const doc = get().docs.find((d) => d.id === docId);
      const shipment = doc?.shipments?.find((x) => x.id === shipmentId);
      if (!doc || !shipment) return { ok: false, msg: '采购发货单不存在' };
      const priceOf = (productId: string) => doc.items.find((i) => i.productId === productId)?.price ?? 0;
      const items = shipment.items.map((x) => ({
        ...x,
        signedQty: shipment.destination === 'own_warehouse' ? (x.qualifiedQty ?? 0) : (x.signedQty ?? 0),
      }));
      const payableAmount = items.reduce((s, x) => s + (x.signedQty ?? 0) * priceOf(x.productId), 0);
      patchDoc(docId, (d) => ({
        ...d,
        shipments: (d.shipments ?? []).map((s) => (s.id === shipmentId ? { ...s, status: 'accepted', payableConfirmed: true, payableAmount, items, diffNote: '已关闭短少部分' } : s)),
      }));
      return { ok: true, msg: '已关闭短少部分，发货单完结' };
    },

    settleDoc: (docId) => patchDoc(docId, (d) => ({ ...d, settleStatus: 'settled', status: 'settled' })),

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
      return { ok: true, msg: ret.consign ? '已通知供货方，等待确认收回寄售库存' : '已确认，请到采购退货出库办理出库' };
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
      // 冲减采购单行已退数量
      if (doc) {
        patchDoc(doc.id, (d) => ({
          ...d,
          items: d.items.map((it) => {
            const line = ret.items.find((x) => x.productId === it.productId);
            return line ? { ...it, returnedQty: (it.returnedQty ?? 0) + line.qty } : it;
          }),
          history: [...(d.history ?? []), { time: nowMin(), action: '采购退货出库', detail: `${ret.code} · ${input.logisticsCompany} ${input.trackingNo}` }],
        }));
      }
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
                reason: `寄售库存退回 ${ret.code}`, operator: operator ?? '采购员',
                items: [{ productId: it.productId, qty: consume }],
              });
              const created = useInventoryStore.getState().otherIos[0];
              if (created) useInventoryStore.getState().approveOtherIo(created.id);
            }
          }
        }
      }
      if (doc) {
        patchDoc(doc.id, (d) => ({
          ...d,
          returnedQty: d.items.reduce((s, it) => s + (it.returnedQty ?? 0), 0),
          payableAmount: Math.max(0, (d.payableAmount ?? 0) - ret.amount),
          history: [...(d.history ?? []), { time: nowMin(), action: '采购退货完成', detail: `${ret.code} 冲减应付 ¥${ret.amount.toLocaleString()}` }],
          items: d.items.map((it) => {
            const line = ret.items.find((x) => x.productId === it.productId);
            return line ? { ...it, returnedQty: (it.returnedQty ?? 0) + line.qty } : it;
          }),
        }));
      }
      set((s) => ({ returns: s.returns.map((r) => (r.id === id ? { ...r, status: 'done' as const } : r)) }));
      return { ok: true, msg: `退货完成，应付已冲减 ¥${ret.amount.toLocaleString()}` };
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
  version: 2,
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

/**
 * 订单分发（销售订单入口）Store（管理端 ↔ 合作商终端共享）
 *
 * 状态机（分发状态只表达分发过程，履约进度见 fulfillment.stage 履约状态）：
 * pending 待分发（手工录入 / 直连推送，订单分发弹窗选路径；支持按商品+数量拆单）
 *   ├ 自营：self_pending 自营待接单（履约状态 pending_accept，与合作商待接单同口径）→ 自营接单后分发状态置 processed 分发已完成（已接单）
 *   └ 分发：指定 / 报备匹配（纯人工选报备，可多选，确认后直接转出报备服务商）→ distribute_pending 转派待接单（履约状态一般为待接单）
 *       比单 comparing 转派比单中（按商品报名、底价限制、可限地区）：截止后按商品维度积分排名定标；
 *            同一合作商多商品合并生成一个子订单，未报名商品合并子订单退回待分发+「比单未成」标签
 * 订单进入不自动匹配报备：所有订单先进销售单处理待人工处理，报备匹配均由管理员手动发起，无中间待确认状态。
 * 履约状态：pending_accept 待接单 → accepted 已接单 → shipping 运输中 / transit 妥投 → confirmed 已确收
 *           （履约状态进入已接单及后续 → 分发状态自动置 processed；cancelled 已取消贯穿分发与履约状态）
 * 结算：按履约单核销（保留内部包裹分摊标记 settled）→ 未结算/部分结算/已结算；开票：invoiceStatus 未开票/部分开票/已开票
 * 拆单家族：子订单 parentCode 指向母销售单编号，列表独立展示，详情按「母销售单/履约单N」Tab 切换
 */
import { create } from 'zustand';
import type {
  CompareFloorRule, ExternalOrder, ExternalOrderItem, ExternalPlatform, FlowSettings, FulfillmentStage, PartnerCoopMode, PartnerDeliveryMode,
  PartnerOrder, PartnerOrderStatus, PartnerReport, PlatformOrder, RegionScope, TransferSource,
} from '../types';
import { partnerInRegion } from '../types';
import { externalOrderSeeds } from '../data/externalOrders';
import { receiveStateOf, isAggregateMother } from '../utils/salesOrderFamily';
import { matchesReport, useReportStore } from './reportStore';
import { useSupplierStore } from './supplierStore';
import { orderPlatformRate } from './customerStore';
import { usePriceStore } from './priceStore';
import { useScoreStore, getScoreSummary } from './scoreStore';
import { usePurchaseStore } from './purchaseStore';
import { compareLinePriceOf, commissionPriceOf, dachaRateOf, dachaRateSettingOf, resolveSupplierQuote } from '../utils/purchasePricing';
import { packagesOf, shipProgressOf } from '../utils/shipmentProgress';
import {
  creditScoreOf, floorTotalOf, itemFloorUnitOf, itemMaxQuoteUnitOf, maxQuoteUnitOf, normalizeWeights, quoteScoreOf, totalScoreOf,
} from '../utils/compareScoring';
import { hasShipmentOf } from '../utils/fulfillmentRows';
import {
  genSalesOrderCode, nextGlobalFulfillmentCode, nextPartialShipmentCode, nextPartialReturnCode,
  soRootOf, fulfillmentNoOf, compareFulfillmentCodes,
} from '../utils/orderCodes';
import type { CompareQuote, CompareScoreBreakdown, FulfillmentTimeline } from '../types';

const now = () => new Date().toISOString().slice(0, 10);
const nowSec = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const nowTs = () => Date.now();
const nowMin = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

/** 生成母销售单编号：XS + 年月日(YYMMDD) + 4 位序号（0001 起，同日递增） */
const genOrderCode = (orders: ExternalOrder[]): string =>
  genSalesOrderCode(orders.filter((o) => !o.parentCode).map((o) => o.code));

/** 已归档/退役的履约单编号：保留历史、不回收、不复用（随演示数据重置） */
const retiredFulfillmentCodes = new Map<string, string[]>();
const retireFulfillmentCode = (soCode: string, code: string) => {
  const arr = retiredFulfillmentCodes.get(soCode) ?? [];
  if (!arr.includes(code)) arr.push(code);
  retiredFulfillmentCodes.set(soCode, arr);
};
const retiredCodesOf = (soCode: string): string[] => retiredFulfillmentCodes.get(soCode) ?? [];

/** 生成履约单编号：全局分配器（同一销售单全局最大 m + 1，n = 1），跳过已占用与已退役编号 */
const genFulfillmentCode = (soCode: string, orders: ExternalOrder[]): string =>
  nextGlobalFulfillmentCode(soCode, existingFulfillmentCodesOf(soCode, orders));

/** 某销售单下已占用的全部履约单编号（子履约单 + 在履约中的母单履约号 + 已退役历史号） */
const existingFulfillmentCodesOf = (soCode: string, orders: ExternalOrder[], excludeId?: string): string[] => {
  const codes = orders.filter((o) => o.parentCode === soCode && o.id !== excludeId).map((o) => o.code);
  const mother = orders.find((o) => o.code === soCode && !o.parentCode);
  if (mother && mother.path) codes.push(fulfillmentNoOf(mother.code));
  codes.push(...retiredCodesOf(soCode));
  return codes;
};

/** 内部发货记录 / 包裹 ID（仅内部关联，不再生成对外发货单号） */
const genInternalId = (prefix: string): string => `${prefix}-${nowTs()}-${Math.floor(Math.random() * 10000)}`;

/** 内部包裹记录（同一次发货的多包裹共享 shipmentId） */
type SelfPkg = NonNullable<ExternalOrder['selfShipments']>[number];

/** 按商品行构造一次发货的包裹子记录 */
const makeSelfPackages = (
  order: ExternalOrder,
  packages: { lines: { productId: string; productName: string; qty: number }[]; warehouseId?: string; warehouseName: string; logisticsCompany: string; trackingNo: string; partner?: boolean }[],
): SelfPkg[] => {
  const shipmentId = genInternalId('SHP');
  return packages.map((p, i) => ({
    id: genInternalId('SS'),
    shipmentId,
    packageNo: genInternalId(`PKG-${order.code.slice(-4)}-${i + 1}`),
    warehouseId: p.warehouseId ?? 'partner',
    warehouseName: p.warehouseName,
    source: p.partner ? 'partner' as const : undefined,
    logisticsCompany: p.logisticsCompany,
    trackingNo: p.trackingNo,
    items: p.lines.map((l) => ({ productId: l.productId, productName: l.productName, qty: l.qty })),
    status: 'shipped' as const,
    shippedAt: nowMin(),
  }));
};

/**
 * 方案 A 部分发货：一次发货只取同 m 下一个未用 n，发出部分生成新履约单（parentCode 仍指向母销售单），
 * 剩余未发数量保留在原履约单号；一次发货多包裹共享同一内部 shipmentId，挂在新履约单下。
 * 返回 null 表示本次发货后无剩余（全部发完，由原履约单直接产生唯一发货记录）。
 */
const buildPartialShipment = (
  order: ExternalOrder,
  allOrders: ExternalOrder[],
  lines: { productId?: string; productName: string; qty: number }[],
  pkgs: SelfPkg[],
  actionLabel: string,
): { newOrder: ExternalOrder; patch: Partial<ExternalOrder> } | null => {
  const qtyOf = (it: ExternalOrderItem) =>
    lines.filter((l) => (l.productId && it.productId && l.productId === it.productId) || l.productName === it.productName)
      .reduce((s, l) => s + l.qty, 0);
  const shippedItems: ExternalOrderItem[] = [];
  const remainItems: ExternalOrderItem[] = [];
  for (const it of order.items) {
    const q = qtyOf(it);
    if (q > 0) shippedItems.push({ ...it, quantity: Math.min(q, it.quantity) });
    const left = it.quantity - Math.min(q, it.quantity);
    if (left > 0) remainItems.push({ ...it, quantity: left });
  }
  if (shippedItems.length === 0) return null;
  const remainQty = remainItems.reduce((s, it) => s + it.quantity, 0);
  if (remainQty <= 0) return null;
  const root = order.parentCode ?? order.code;
  const sourceCode = fulfillmentNoOf(order.code, order.parentCode);
  const existing = existingFulfillmentCodesOf(root, allOrders);
  const newCode = nextPartialShipmentCode(sourceCode, [...existing, sourceCode]);
  const newOrder: ExternalOrder = {
    ...order,
    id: `eo_${nowTs()}_ship_${Math.floor(Math.random() * 10000)}`,
    code: newCode,
    parentCode: root,
    items: shippedItems,
    totalAmount: shippedItems.reduce((s, it) => s + it.price * it.quantity, 0),
    selfShipments: pkgs.length > 0 ? pkgs : undefined,
    fulfillment: fulfil(order, { stage: 'shipping', shipTime: nowMin(), acceptTime: order.fulfillment?.acceptTime ?? nowMin() }),
    compare: undefined,
    reportMatches: undefined,
    settleOnTime: undefined,
    invoiceStatus: undefined,
    settled: undefined,
    settlementStarted: undefined,
    history: [{
      time: now(),
      action: `${actionLabel}（部分发货）`,
      detail: `由履约单 ${sourceCode} 部分发出 ${shippedItems.map((i) => `${i.productName}×${i.quantity}`).join('、')} → 按方案 A 分配新履约单 ${newCode}（同 m 下一个 n），未发剩余保留原履约单 ${sourceCode}`,
    }],
  };
  const patch: Partial<ExternalOrder> = {
    items: remainItems,
    totalAmount: remainItems.reduce((s, it) => s + it.price * it.quantity, 0),
    selfShipments: pkgs.length > 0 ? [] : order.selfShipments,
  };
  return { newOrder, patch };
};

/**
 * 按履约方向拆出履约单（统一拆单，一单一个阶段）：
 * - 部分拆出：拆出部分生成新履约单（同一履约主体 m 不变、n 依次递增）；剩余保留原履约单与原编号
 * - 整单拆出（无剩余）：直接复用原履约单，不生成新编号
 */
const splitFulfillmentByLines = (
  orders: ExternalOrder[],
  id: string,
  lines: { productId: string; qty: number }[],
  opt: { action: string; stayNote: string; movedStage?: 'accepted' | 'shipping'; newAction?: string; newDetail?: string },
): { ok: false; msg: string } | {
  ok: true; newOrders: ExternalOrder[]; target: ExternalOrder; created: boolean; msg: string;
} => {
  const order = orders.find((o) => o.id === id);
  if (!order) return { ok: false, msg: '履约单不存在' };
  if (order.processStatus === 'cancelled') return { ok: false, msg: '已取消履约单不可拆分' };
  const wanted = new Map<string, number>();
  for (const ln of lines) {
    if (ln.qty > 0) wanted.set(ln.productId, (wanted.get(ln.productId) ?? 0) + ln.qty);
  }
  if (wanted.size === 0) return { ok: false, msg: '请填写拆出数量' };
  const movedItems: ExternalOrderItem[] = [];
  const remainItems: ExternalOrderItem[] = [];
  for (const it of order.items) {
    const want = wanted.get(it.productId) ?? 0;
    if (want > it.quantity) return { ok: false, msg: `「${it.productName}」拆出数量 ${want} 超过履约单数量 ${it.quantity}` };
    if (want > 0) movedItems.push({ ...it, quantity: want });
    const left = it.quantity - want;
    if (left > 0) remainItems.push({ ...it, quantity: left });
    wanted.delete(it.productId);
  }
  if (wanted.size > 0) return { ok: false, msg: '拆出商品不在该履约单中' };
  const sumItems = (arr: ExternalOrderItem[]) => arr.reduce((s, i) => s + i.price * i.quantity, 0);
  const movedText = movedItems.map((i) => `${i.productName}×${i.quantity}`).join('、');
  const sourceCode = fulfillmentNoOf(order.code, order.parentCode);

  /* 整单拆出：原单直接承接新的履约方向，编号不变 */
  if (remainItems.length === 0) {
    const target: ExternalOrder = {
      ...order,
      history: [...order.history, { time: now(), action: opt.action, detail: opt.newDetail ?? `${movedText}（整单）→ ${opt.stayNote}` }],
    };
    return {
      ok: true,
      newOrders: orders.map((o) => (o.id === id ? target : o)),
      target,
      created: false,
      msg: `履约单 ${sourceCode} 整单承接（${movedText}），编号不变`,
    };
  }

  const root = order.parentCode ?? order.code;
  const existing = existingFulfillmentCodesOf(root, orders);
  const newCode = nextPartialShipmentCode(sourceCode, [...existing, sourceCode]);
  const isSelf = order.path === 'self';
  const stageAfter = opt.movedStage ?? (isSelf ? 'accepted' : 'shipping');
  const newOrder: ExternalOrder = {
    ...order,
    id: `eo_${nowTs()}_dir_${Math.floor(Math.random() * 100000)}`,
    code: newCode,
    parentCode: root,
    items: movedItems,
    totalAmount: sumItems(movedItems),
    selfShipments: undefined,
    fulfillment: fulfil(order, {
      stage: stageAfter,
      ...(order.fulfillment?.acceptTime ? {} : { acceptTime: nowMin() }),
      ...(stageAfter === 'shipping' ? { shipTime: order.fulfillment?.shipTime ?? nowMin() } : {}),
    }),
    ...(isSelf ? {} : { partnerStatus: stageAfter === 'shipping' ? 'shipping' as const : (order.partnerStatus ?? 'accepted' as const) }),
    compare: undefined,
    reportMatches: undefined,
    settleOnTime: undefined,
    invoiceStatus: undefined,
    settled: undefined,
    settlementStarted: undefined,
    history: [{
      time: now(),
      action: opt.action,
      detail: opt.newDetail ?? `${movedText}，由 ${sourceCode} 拆出 → 新履约单 ${newCode}（同一履约主体 m 不变、n 依次递增）；剩余保留原履约单 ${sourceCode}`,
    }],
  };
  const stay: ExternalOrder = {
    ...order,
    items: remainItems,
    totalAmount: sumItems(remainItems),
    history: [...order.history, {
      time: now(),
      action: opt.action,
      detail: `${movedText} 已拆出 → 新履约单 ${newCode}（同 m 下一个 n）；剩余保留原号 ${sourceCode}（${opt.stayNote}）`,
    }],
  };
  return {
    ok: true,
    newOrders: [newOrder, ...orders.map((o) => (o.id === id ? stay : o))],
    target: newOrder,
    created: true,
    msg: `已拆出 ${newCode}（${movedText}），剩余保留 ${sourceCode}`,
  };
};

/** 履约时间线补丁：保留已有节点时间，只更新本次流转的状态与时间 */
const fulfil = (order: ExternalOrder | undefined, patch: Partial<FulfillmentTimeline>): FulfillmentTimeline => ({
  ...(order?.fulfillment ?? { stage: 'pending_accept' }),
  ...patch,
} as FulfillmentTimeline);

/**
 * 发货写入的履约状态补丁：全部发出 → 运输中；未发完 → 至少「已接单」。
 * 兜底历史 / 比单中单订单（无履约时间线或仍为待接单）在发货后不会被错误地留在待接单 / 比单中。
 */
const shipStagePatch = (
  order: ExternalOrder,
  fullyShipped: boolean,
): Partial<FulfillmentTimeline> => {
  const cur = order.fulfillment?.stage;
  /* 未发完：主状态按规则保持「已接单」（已妥投 / 已确收不回退）；全部发出才进入运输中 */
  const stage: FulfillmentStage = fullyShipped
    ? 'shipping'
    : (cur === 'transit' || cur === 'confirmed' ? cur : 'accepted');
  return {
    stage,
    shipTime: order.fulfillment?.shipTime ?? nowMin(),
    ...(order.fulfillment?.acceptTime ? {} : { acceptTime: nowMin() }),
  };
};

/** 待接单取回来源标签（按原分发来源：自营 / 指定 / 报备 / 比单） */
const takebackSourceOf = (o: ExternalOrder): { tag: ExternalOrder['sourceTag']; label: string } => {
  if (o.path === 'self') return { tag: 'self_takeback', label: '自营取回' };
  if (o.transferSource === 'report') return { tag: 'report_takeback', label: '报备取回' };
  if (o.transferSource === 'compare') return { tag: 'compare_takeback', label: '比单取回' };
  return { tag: 'assign_takeback', label: '指定取回' };
};

/** 订单 → 平台订单结构（复用报备匹配逻辑） */
const toPlatformOrder = (o: ExternalOrder): PlatformOrder => ({
  id: o.id,
  code: o.code,
  customerName: o.customerName,
  customerType: o.customerType,
  customerRegion: o.customerRegion,
  items: o.items.map((it) => ({ productName: it.productName, spec: it.spec, quantity: it.quantity, price: it.price })),
  totalAmount: o.totalAmount,
  deliveryMode: o.deliveryMode ?? 'direct',
  coopMode: 'supplier',
  orderDate: o.entryTime,
  expectedShipDate: o.entryTime,
  receiver: o.receiver,
  receiverPhone: o.receiverPhone,
  receiverAddress: o.receiverAddress,
  remark: o.remark,
});

/** 报备记录是否命中该订单（人工匹配弹窗·命中提示参考，仅作展示不作自动流转） */
export function reportMatchesOrder(order: ExternalOrder, report: PartnerReport): boolean {
  return matchesReport(toPlatformOrder(order), report);
}

export interface AddExternalInput {
  /** 销售路径:direct=直接销售(路径1-4) / via_platform=经平台销售(路径5:淡茶→平台客户→直营客户) */
  salesPath: 'direct' | 'via_platform';
  /** 来源平台(经平台销售必选;直连推送为其所属平台渠道;直接销售可空) */
  platform?: ExternalPlatform;
  /** 平台订单号(经平台销售时=平台给淡茶半盏的采购单号) */
  externalOrderNo?: string;
  /** 平台客户(经平台销售的采购买方) */
  platformCustomerId?: string;
  platformCustomerName?: string;
  /** 平台扣点快照%（订单价格快照规则：下单即固化，销平台报价/实价随单；缺省回退客户档案现值） */
  platformRateSnapshot?: number;
  /** 客户下单时间(客户在平台/渠道侧下单的时间) */
  customerOrderTime?: string;
  /** 客户侧订单号(客户在自己下单渠道的订单号,非必输) */
  customerOrderNo?: string;
  /** 关联客户档案 ID（客户名精确匹配档案时回填；销售单按客户编号关联客户） */
  customerId?: string;
  customerCode?: string;
  customerName: string;
  customerType: string;
  customerRegion: string;
  items: ExternalOrderItem[];
  /** 配送方式：direct=直送客户（默认）/ warehouse=入仓配送 */
  deliveryMode?: PartnerDeliveryMode;
  /** 入仓配送的入仓收货信息（direct 时为空） */
  warehouseReceiver?: string;
  warehousePhone?: string;
  warehouseRegion?: string;
  warehouseAddress?: string;
  receiver: string;
  receiverPhone: string;
  receiverAddress: string;
  remark?: string;
  operator?: string;
  sourceChannel?: 'manual' | 'push';
}

interface OrderFlowState {
  orders: ExternalOrder[];
  settings: FlowSettings;

  /* ── 录入 / 处理 / 删除 / 修改 ── */
  addExternalOrder: (input: AddExternalInput) => ExternalOrder;
  /** 销售单处理：未拆单时整单送去分发（销售单本身即一张履约单，不生成子单） */
  dispatchSalesOrder: (id: string) => { ok: boolean; msg: string };
  /** 销售单处理：按拆单草稿（含剩余合并组）生成履约单，母单标记已分发 */
  splitSalesOrderToFulfillments: (id: string, groups: ExternalOrderItem[][]) => { ok: boolean; msg: string; created?: ExternalOrder[] };
  /** 履约单分发：按拆单草稿生成子履约单（原订单为子单时替换，为母单时保留） */
  splitFulfillmentByDrafts: (id: string, groups: ExternalOrderItem[][]) => { ok: boolean; msg: string; created?: ExternalOrder[] };
  /** 删除订单（仅手工录入的待处理订单） */
  deleteOrder: (id: string) => { ok: boolean; msg: string };
  /** 修改订单信息（待处理/待接单/比单中可改） */
  updateOrder: (id: string, patch: Partial<Pick<ExternalOrder, 'externalOrderNo' | 'customerOrderNo' | 'customerOrderTime' | 'customerName' | 'customerType' | 'customerRegion' | 'receiver' | 'receiverPhone' | 'receiverAddress' | 'remark' | 'items'>>) => { ok: boolean; msg: string };

  /* ── 路径选择与分发 ── */
  /** 选择自营路径：分发到自营默认接单，直接进入待处理（processed / accepted），不设待接单 */
  chooseSelfPath: (id: string) => void;
  /** 自营接单（兼容历史 self_pending 数据）：待接单 → 已接单（待处理） */
  acceptSelfOrder: (id: string) => { ok: boolean; msg: string };
  /**
   * 自营履约单按履约方向拆出新销售履约单（统一拆单：一单一个阶段）：
   * 部分拆出 → 新单（同 m 下 n 递增）；剩余保留原单与原号；整单拆出 → 复用原单不换号。
   */
  splitSelfFulfillment: (id: string, lines: { productId: string; qty: number }[], opt?: { action?: string; stayNote?: string }) => { ok: boolean; msg: string; targetId?: string; targetCode?: string; created?: boolean };
  /**
   * 采购分批发货成对拆单（销售侧）：按已发数量拆出新的销售履约单承接发出部分，
   * 剩余保留原销售履约单与原编号；采购侧由 purchaseStore 同步拆出新采购履约单。
   */
  splitFulfillmentOnPurchaseShip: (id: string, lines: { productId: string; qty: number }[], detail?: string) => { ok: boolean; msg: string; targetId?: string; targetCode?: string; created?: boolean };
  /** 指定转派（仅服务商可承接；品牌商 / 供应商只参与自营采购） */
  assignPartner: (id: string, supplierId: string, supplierName: string, coopMode?: PartnerCoopMode, purchasePrices?: Record<string, number>) => { ok: boolean; msg: string };
  /** 人工匹配报备（订单分发弹窗·报备匹配，可多选），确认后直接转出报备服务商 */
  matchReportManual: (id: string, reportCodes: string[]) => { ok: boolean; msg: string };
  /** 分发-待处理订单按商品+数量拆单：拆出履约单（母销售单编号+FO01/02…），母子在列表独立展示 */
  splitOrder: (id: string, parts: { productName: string; quantity: number }[]) => { ok: boolean; msg: string };
  /** 快速拆单：brand=按品牌分组（同品牌一单）、product=按商品逐个拆单；首个分组保留母销售单，其余生成履约单 */
  quickSplit: (id: string, mode: 'brand' | 'product') => { ok: boolean; msg: string };
  /** 重新分发：退回待处理重新选择路径 */
  resetToPending: (id: string, note?: string) => void;
  /**
   * 待接单取回（管理后台）：从自营 / 合作商主动取回订单。
   * 不传 parts = 整体取回（履约单编号不变）；传 parts = 部分取回（剩余部分沿用原编号，取回部分生成新履约单）。
   * 取回后进入履约单分发，来源标注「自营/指定/报备/比单 取回」。
   */
  recallPendingOrder: (id: string, parts?: { productName: string; quantity: number }[]) => { ok: boolean; msg: string };
  /** 合作商退回（整单 / 部分未发）：退回部分生成新履约单，剩余沿用原编号 */
  partnerReturnOrder: (id: string) => { ok: boolean; msg: string };
  /**
   * 履约单部分转出（取回 / 退回共用，可转出数量 = 订单数量 − 已发货数量）：
   * 转走部分按规则生成新履约单（母单号-LYnn）回到分发-待处理；留下部分沿用原履约单编号；
   * 零发货且退回全部未发 → 原编号整体回到待分发，不生成新单。
   */
  splitBackOrder: (id: string, parts?: { productName: string; quantity: number }[], opts?: { source?: 'recall' | 'partner' }) => { ok: boolean; msg: string };

  /* ── 自营执行（自营接单后进入已接单：出库发货 / 以销定采两条并行操作） ── */
  /** 追加自营操作轨迹（出库发货 / 以销定采提交后记录，不改状态） */
  noteSelfAction: (id: string, action: string, detail?: string) => void;
  /**
   * 销售出库完成回写（管理后台「仓储 → 销售出库」拣货出库后调用）：
   * 写入自营包裹（物流单号）→ 履约运输中（写发货时间），已发货数量随之增加。
   * packageNo 传入时复用仓储已生成的**内部包裹标识**，避免同一履约单二次取号造成跳号。
   */
  selfOutboundCompleted: (id: string, outbound: {
    code: string; warehouseId: string; warehouseName: string;
    logisticsCompany: string; trackingNo: string;
    items: { productId: string; productName: string; qty: number }[];
    /** 仓储侧已生成的内部包裹标识（`PKG-...`），缺省时按履约单内序号新取 */
    packageNo?: string;
  }) => { ok: boolean; msg: string; newOrderId?: string; newOrderCode?: string };
  /** 自营履约单轨迹追加一条记录（出库单作废原因等） */
  logSelfOrder: (id: string, action: string, detail: string) => void;
  /**
   * 转派订单登记发货后回写（合作商工作台「发货」）：写发货时间；
   * 全部数量发出才进入运输中，未发完保持已接单（副标签显示部分发货）。
   */
  shipmentRegistered: (id: string) => { ok: boolean; msg: string };
  /**
   * 合作商登记发货（无采购单关联时的兜底）：按本次发货数量登记内部包裹（PKG-...），
   * 支持多次部分发货；一次发货多包裹共享内部 shipmentId，不生成对外发货单号。
   */
  partnerShipmentRegistered: (id: string, input: {
    logisticsCompany: string; trackingNo: string;
    items: { productId: string; productName: string; qty: number }[];
  }) => { ok: boolean; msg: string };
  /**
   * 包裹妥投（不传 shipmentId = 该履约单全部在途包裹一次妥投）。
   * 全部数量发出且全部包裹妥投 → 履约已妥投；未发完时只推进包裹，主状态保持已接单。
   */
  deliverSelfShipment: (id: string, shipmentId?: string) => { ok: boolean; msg: string };
  /** 包裹确认收货：全部包裹确收 → 履约单已确收 */
  confirmShipment: (id: string, shipmentId: string) => { ok: boolean; msg: string };
  /** 整单确认收货（管理后台手工/联机，自营/分发链通用）：全部包裹妥投 → 履约单已确收 */
  confirmReceipt: (id: string) => { ok: boolean; msg: string };

  /* ── 结算 / 开票 / 取消 ── */
  /** 发起对账结算（已确收履约单 → 订单进度＝结算中） */
  startSettlement: (id: string) => { ok: boolean; msg: string };
  /** 结算（按履约单核销，保留内部包裹分摊）：不传 packageNos 核销全部已妥投包裹 → 已收款；传入 → 部分核销 */
  settleOrder: (id: string, opts?: { packageNos?: string[]; onTime?: boolean }) => { ok: boolean; msg: string };
  /** 取消订单（已确收前可取消）：订单进度变为已取消（分发/履约状态不再展示已取消） */
  cancelOrder: (id: string, reason?: string) => { ok: boolean; msg: string };
  /** 登记开票：partial=部分开票 / full=全部开票 */
  registerInvoice: (id: string, mode: 'partial' | 'full') => { ok: boolean; msg: string };
  /** 手工办结（已收款但未开票时，将订单进度置为已办结） */
  closeOrder: (id: string) => { ok: boolean; msg: string };

  /* ── 比单（公开报名制） ── */
  startCompare: (id: string, floorRule: CompareFloorRule, weights: { quote: number; score: number }, region?: RegionScope) => { ok: boolean; msg: string };
  /** 合作商报名（报价不得低于底价） */
  /** 按商品单价报名：unitPrices = 商品 ID → 报名单价（数量按订单数量固定），逐商品校验最低报价 ≤ 单价 ≤ 最高报价 */
  signUpCompare: (id: string, supplierId: string, supplierName: string, unitPrices: Record<string, number>, itemNames?: string[]) => { ok: boolean; msg: string };
  cancelCompareSignUp: (id: string, supplierId: string) => { ok: boolean; msg: string };
  /** 延长报名截止时间（分钟） */
  extendCompare: (id: string, minutes: number) => void;
  /** 评分定标（截止后按报价+积分排名） */
  finalizeCompare: (id: string, force?: boolean) => { ok: boolean; msg: string };
  /** 直接选定合作商（填理由，转为指定转派） */
  awardCompare: (id: string, supplierId: string, reason: string) => { ok: boolean; msg: string };
  /** 到时自动定标：报名已截止且未定标的比单逐单评分定标，返回完成单数 */
  autoFinalizeCompare: () => number;

  /* ── 履约与结算 ── */
  /** 履约推进（partnerStatus/processStatus 由 patchOrder 收口自动镜像，仅写履约时间线） */
  advancePartner: (id: string, status: PartnerOrderStatus) => void;

  /* ── 设置 ── */
  updateSettings: (patch: Partial<FlowSettings>) => void;
}

export const useOrderFlowStore = create<OrderFlowState>((set, get) => {
  /** 内部：更新单笔订单并追加轨迹 */
  /** 履约状态镜像表（P1：fulfillment.stage 为单真源，分发链 partnerStatus 由此派生） */
  const PARTNER_STAGE_MIRROR: Record<string, PartnerOrderStatus> = {
    pending_accept: 'pending', accepted: 'accepted', shipping: 'shipping',
    transit: 'transit', confirmed: 'confirmed', cancelled: 'cancelled',
  };
  const patchOrder = (id: string, patch: Partial<ExternalOrder>, history?: { action: string; detail?: string }) => {
    set((s) => ({
      orders: s.orders.map((o) => {
        if (o.id !== id) return o;
        const next = { ...o, ...patch, history: history ? [...o.history, { time: now(), ...history }] : o.history };
        /* P2 收口：履约状态进入已接单及后续 → 分发状态自动置为分发已完成（不再依赖各 action 手写） */
        const stage = next.fulfillment?.stage;
        if (stage && ['accepted', 'shipping', 'transit', 'confirmed'].includes(stage)
          && next.processStatus !== 'processed' && next.processStatus !== 'cancelled') {
          next.processStatus = 'processed';
        }
        /* P1 收口：分发链履约状态镜像同步 partnerStatus（单真源 fulfillment.stage，双写不再靠各 action 自觉） */
        if (next.path === 'distribute' && stage && stage in PARTNER_STAGE_MIRROR) {
          next.partnerStatus = PARTNER_STAGE_MIRROR[stage];
        }
        return next;
      }),
    }));
  };

  /**
   * 内部：转出合作商（报备/指定/比单共用）→ 转派待接单
   * 采购取价（设计文档 5.3）：
   *  - 比单：仅服务商，采购价 / 结算价 = 比单报价（按商品报名单价，不乘扣点；历史整单报价按行金额占比分摊）
   *  - 报备：仅服务商·固定扣点，采购价 = 销售实价 ×（1 − 淡茶扣点）
   *  - 指定：仅服务商，可选扣点（同上）或差价（手工输入采购价）
   * 转派（指定 / 比单 / 报备）只允许服务商承接；品牌商 / 供应商只用于自营采购入库、采购直发。
   */
  const transfer = (
    id: string, supplierId: string, supplierName: string, source: TransferSource, detail: string,
    opts?: { coopMode?: PartnerCoopMode; purchasePrices?: Record<string, number> },
  ) => {
    const cur = get().orders.find((o) => o.id === id);
    // 报备 / 比单固定扣点模式（服务商）；指定由分发弹窗按合作商类型选择
    const coopMode: PartnerCoopMode | undefined =
      source === 'report' || source === 'compare' ? 'service' : opts?.coopMode;
    const manualPrices = opts?.purchasePrices && Object.keys(opts.purchasePrices).length > 0
      ? opts.purchasePrices : undefined;
    const dachaRateSnapshot = cur ? dachaRateSettingOf(cur, supplierId) : null;
    /* 比单不设拒接环节：定标即直接派到履约主体作为已接单订单；退回按已接单退回逻辑处理 */
    const directAccept = source === 'compare';
    patchOrder(id, {
      processStatus: directAccept ? 'processed' : 'distribute_pending',
      path: 'distribute',
      partnerId: supplierId,
      partnerName: supplierName,
      transferSource: source,
      transferTime: now(),
      partnerStatus: undefined,
      ...(dachaRateSnapshot !== null ? { dachaRateSnapshot } : {}),
      ...(coopMode ? { coopMode } : {}),
      ...(manualPrices ? { purchasePrices: manualPrices } : {}),
      fulfillment: directAccept
        ? fulfil(cur, { stage: 'accepted', acceptTime: nowMin() })
        : fulfil(cur, { stage: 'pending_accept', arriveTime: nowMin() }),
    }, { action: source === 'report' ? '报备匹配转出' : source === 'assign' ? '指定转派' : '比单定标派单', detail: `${detail} → ${supplierName} · ${directAccept ? '直接派为已接单（无拒接环节）' : '等待合作商接单'}` });
    // 三单联动：转派定案自动生成直送采购单（取价方式随单固化）
    const after = get().orders.find((o) => o.id === id);
    if (after) {
      const winQuote = after.compare?.quotes.find((q) => q.supplierId === supplierId);
      if (source === 'compare' && winQuote) {
        // 比单：采购价 / 结算价 = 比单报价（按商品报名单价；历史无单价快照的报价回退行金额占比分摊）
        const orderTotal = Math.max(1, after.items.reduce((s, i) => s + i.price * i.quantity, 0));
        usePurchaseStore.getState().createFromChild({
          child: after,
          source: 'distribute',
          deliveryMode: 'direct',
          priceMode: 'compare',
          priceOf: (it) => {
            const unit = winQuote.unitPrices?.[it.productId];
            return unit !== undefined
              ? Math.round(unit)
              : compareLinePriceOf(winQuote.amount, orderTotal, it.price, it.quantity);
          },
        });
      } else if (source === 'assign' && after.coopMode === 'supplier' && manualPrices) {
        // 指定服务商·差价模式：采购价逐商品手工输入（未填行回退合作商报价）
        usePurchaseStore.getState().createFromChild({
          child: after,
          source: 'distribute',
          deliveryMode: 'direct',
          priceMode: 'manual',
          priceOf: (it) => manualPrices[it.productId] ?? resolveSupplierQuote(supplierId, it.productId, it.productName).price,
        });
      } else {
        // 指定 · 报备服务商淡茶扣点（createFromChild 内按 coopMode 计算）
        usePurchaseStore.getState().createFromChild({
          child: after,
          source: 'distribute',
          deliveryMode: 'direct',
          priceMode: 'commission',
        });
      }
    }
  };

  /** 内部：由母销售单构造子订单（比单按商品分拆定案共用；code 由全局分配器传入） */
  const makeSplitChild = (
    mother: ExternalOrder, rootCode: string, code: string, items: ExternalOrderItem[],
    extra: Partial<ExternalOrder>, lastAction: string, lastDetail: string,
  ): ExternalOrder => ({
    ...mother,
    id: `eo_${nowTs()}_${Math.floor(Math.random() * 100000)}`,
    code,
    parentCode: rootCode,
    items,
    totalAmount: items.reduce((s, it) => s + it.price * it.quantity, 0),
    reportMatches: undefined,
    sourceTag: undefined,
    compare: undefined,
    dispatchState: undefined,
    partnerId: undefined, partnerName: undefined, transferSource: undefined, transferTime: undefined,
    dachaRateSnapshot: undefined,
    partnerStatus: undefined, settleOnTime: undefined, invoiceStatus: undefined,
    selfPo: undefined, selfShipments: undefined,
    processStatus: 'pending', path: undefined, distributeMode: undefined,
    ...extra,
    history: [...mother.history, { time: now(), action: lastAction, detail: lastDetail }],
  });

  return {
    orders: externalOrderSeeds,
    settings: {
      compareMinutes: 30,
      /** 默认评分权重（百分比，合计 100）：发起比单时作为默认值，随订单快照固化 */
      compareWeights: { quote: 70, score: 30 },
    },

    /* ── 录入 / 删除 / 修改 ── */
    addExternalOrder: (input) => {
      const orders = get().orders;
      const order: ExternalOrder = {
        id: `eo_${nowTs()}`,
        code: genOrderCode(orders),
        ...input,
        deliveryMode: input.deliveryMode ?? 'direct',
        sourceChannel: input.sourceChannel ?? 'manual',
        operator: input.operator || '运营人员',
        totalAmount: input.items.reduce((s, it) => s + it.price * it.quantity, 0),
        entryTime: nowSec(),
        processStatus: 'unprocessed',
        dispatchState: 'unprocessed',
        history: [{
          time: now(),
          action: input.sourceChannel === 'push' ? '直连推送订单' : '手工录入订单',
          detail: (input.sourceChannel === 'push' ? '平台 API 自动同步' : '手工录入')
            + (input.salesPath === 'via_platform'
              ? ` · 经平台销售（${input.platformCustomerName ?? '—'} · 平台扣点快照 ${input.platformRateSnapshot ?? 0}%，销平台实价随单固化）`
              : ' · 直接销售')
            + (input.customerOrderNo ? ` · 客户侧单号 ${input.customerOrderNo}` : '')
            + ' · 进入销售单处理',
        }],
      };
      // 订单进入不自动匹配报备：一律先进销售单处理，由管理员人工发起报备匹配
      set({ orders: [order, ...orders] });
      return order;
    },

    dispatchSalesOrder: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '销售单不存在' };
      if (order.dispatchState !== 'unprocessed' || order.processStatus !== 'unprocessed') {
        return { ok: false, msg: '仅未分发的销售单可送去分发' };
      }
      if (get().orders.some((o) => o.parentCode === order.code)) {
        return { ok: false, msg: '该销售单已生成履约单，请勿重复送去分发' };
      }
      const fulCode = fulfillmentNoOf(order.code, order.parentCode);
      patchOrder(id, { dispatchState: 'dispatched', processStatus: 'pending' }, {
        action: '送去分发',
        detail: `未拆单，整单作为一张履约单（${fulCode}）进入履约单分发（待分发）`,
      });
      return { ok: true, msg: `销售单 ${order.code} 已整单送去分发（履约单 ${fulCode}）` };
    },

    splitSalesOrderToFulfillments: (id, groups) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '销售单不存在' };
      if (order.dispatchState !== 'unprocessed' || order.processStatus !== 'unprocessed') {
        return { ok: false, msg: '仅未分发的销售单可生成履约单' };
      }
      if (get().orders.some((o) => o.parentCode === order.code)) {
        return { ok: false, msg: '该销售单已生成履约单' };
      }
      // 校验并归并拆单组
      const normalized: ExternalOrderItem[][] = [];
      const used = new Map<string, number>();
      for (const g of groups) {
        const its = g.filter((it) => it.quantity > 0);
        if (its.length === 0) continue;
        for (const it of its) {
          const src = order.items.find((x) => x.productId === it.productId);
          if (!src) return { ok: false, msg: `商品 ${it.productName} 不在销售单内` };
          const next = (used.get(it.productId) ?? 0) + it.quantity;
          if (next > src.quantity) return { ok: false, msg: `${it.productName} 拆出数量超出销售单数量` };
          used.set(it.productId, next);
        }
        normalized.push(its.map((it) => ({ ...it })));
      }
      // 剩余数量合并为最后一张履约单；未拆单时整单生成一张
      const remainder = order.items
        .map((it) => ({ ...it, quantity: it.quantity - (used.get(it.productId) ?? 0) }))
        .filter((it) => it.quantity > 0);
      const finalGroups = normalized.length === 0
        ? [order.items.map((it) => ({ ...it }))]
        : [...normalized, ...(remainder.length > 0 ? [remainder] : [])];

      const created: ExternalOrder[] = [];
      for (const items of finalGroups) {
        const code = genFulfillmentCode(order.code, [...get().orders, ...created]);
        created.push({
          ...order,
          id: `eo_${nowTs()}_${created.length + 1}_${Math.floor(Math.random() * 1000)}`,
          code,
          parentCode: order.code,
          items,
          totalAmount: items.reduce((s, it) => s + it.price * it.quantity, 0),
          processStatus: 'pending',
          dispatchState: undefined,
          path: undefined,
          distributeMode: undefined,
          partnerId: undefined,
          partnerName: undefined,
          dachaRateSnapshot: undefined,
          transferSource: undefined,
          transferTime: undefined,
          partnerStatus: undefined,
          fulfillment: undefined,
          compare: undefined,
          sourceTag: undefined,
          settleOnTime: undefined,
          settled: undefined,
          invoiceStatus: undefined,
          selfPo: undefined,
          selfShipments: undefined,
          history: [{
            time: now(),
            action: '拆单生成履约单',
            detail: `由销售单 ${order.code} 拆出 · ${items.map((i) => `${i.productName}×${i.quantity}`).join('、')} · 进入履约单分发（待分发）`,
          }],
        });
      }
      set((s) => ({
        orders: [
          ...created,
          ...s.orders.map((o) => (o.id === id
            ? {
              ...o,
              dispatchState: 'dispatched' as const,
              history: [...o.history, {
                time: now(),
                action: '拆单送分发',
                detail: `生成 ${created.length} 张履约单 ${created.map((c) => c.code).join('、')} · 原销售单保留`,
              }],
            }
            : o)),
        ],
      }));
      return { ok: true, msg: `已生成 ${created.length} 张履约单（${created.map((c) => c.code).join('、')}），进入履约单分发（待分发）`, created };
    },

    splitFulfillmentByDrafts: (id, groups) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      const isAcceptedSelf = order.path === 'self' && order.processStatus === 'processed';
      if (order.processStatus !== 'pending' && !isAcceptedSelf) {
        return { ok: false, msg: '仅待分发或自营已接单订单可拆单' };
      }
      const normalized: ExternalOrderItem[][] = [];
      const used = new Map<string, number>();
      for (const g of groups) {
        const its = g.filter((it) => it.quantity > 0);
        if (its.length === 0) continue;
        for (const it of its) {
          const src = order.items.find((x) => x.productId === it.productId);
          if (!src) return { ok: false, msg: `商品 ${it.productName} 不在订单内` };
          const next = (used.get(it.productId) ?? 0) + it.quantity;
          if (next > src.quantity) return { ok: false, msg: `${it.productName} 拆出数量超出订单数量` };
          used.set(it.productId, next);
        }
        normalized.push(its.map((it) => ({ ...it })));
      }
      if (normalized.length === 0) return { ok: false, msg: '请至少生成 1 张履约单' };
      const remainder = order.items
        .map((it) => ({ ...it, quantity: it.quantity - (used.get(it.productId) ?? 0) }))
        .filter((it) => it.quantity > 0);
      const finalGroups = [...normalized, ...(remainder.length > 0 ? [remainder] : [])];
      const rootCode = order.parentCode ?? order.code;
      const isMother = !order.parentCode;
      const childStatus = isAcceptedSelf ? 'processed' as const : 'pending' as const;
      const childPath = isAcceptedSelf ? 'self' as const : order.path;
      const created: ExternalOrder[] = [];
      const baseCodes = existingFulfillmentCodesOf(rootCode, get().orders, id);
      if (!isMother) baseCodes.push(order.code);
      if (!isMother) retireFulfillmentCode(rootCode, order.code);
      if (isMother && order.path) retireFulfillmentCode(rootCode, fulfillmentNoOf(order.code));
      for (const items of finalGroups) {
        const code = nextGlobalFulfillmentCode(rootCode, [...baseCodes, ...created.map((c) => c.code)]);
        created.push({
          ...order,
          id: `eo_${nowTs()}_s${created.length + 1}_${Math.floor(Math.random() * 1000)}`,
          code,
          parentCode: rootCode,
          items,
          totalAmount: items.reduce((s, it) => s + it.price * it.quantity, 0),
          processStatus: childStatus,
          dispatchState: undefined,
          path: childPath,
          reportMatches: undefined,
          sourceTag: undefined,
          compare: undefined,
          transferSource: undefined,
          transferTime: undefined,
          partnerStatus: undefined,
          settleOnTime: undefined,
          settled: undefined,
          invoiceStatus: undefined,
          history: [{
            time: now(),
            action: '拆单生成履约单',
            detail: `从 ${order.code} 拆出 · ${items.map((i) => `${i.productName}×${i.quantity}`).join('、')}${isAcceptedSelf ? ' · 继承自营已接单' : ' · 待分发'}`,
          }],
        });
      }
      set((s) => ({
        orders: [
          ...created,
          ...s.orders
            .filter((o) => !(order.parentCode && o.id === id))
            .map((o) => {
              if (o.id !== id) return o;
              if (isMother && order.path) {
                return {
                  ...o,
                  path: undefined, partnerId: undefined, partnerName: undefined, partnerStatus: undefined,
                  fulfillment: undefined, selfPo: undefined, selfShipments: undefined, compare: undefined,
                  history: [...o.history, { time: now(), action: '拆单', detail: `生成 ${created.length} 张子履约单 ${created.map((c) => c.code).join('、')}（原履约单号 ${fulfillmentNoOf(order.code)} 不回收）` }],
                };
              }
              return { ...o, history: [...o.history, { time: now(), action: '拆单', detail: `生成 ${created.length} 张子履约单 ${created.map((c) => c.code).join('、')}` }] };
            }),
        ],
      }));
      return { ok: true, msg: `已拆为 ${created.length} 张子履约单（${created.map((c) => c.code).join('、')}）`, created };
    },

    deleteOrder: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.sourceChannel !== 'manual') return { ok: false, msg: '直连推送订单不支持删除' };
      if (order.processStatus !== 'pending') return { ok: false, msg: '仅待处理订单可删除' };
      set((s) => ({ orders: s.orders.filter((o) => o.id !== id) }));
      return { ok: true, msg: '订单已删除' };
    },

    updateOrder: (id, patch) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.sourceChannel !== 'manual') return { ok: false, msg: '直连推送订单仅支持接口推送修改，不支持在管理后台修改' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '已取消订单不可修改' };
      /* 权限：客户侧订单号/客户下单时间任意状态可改；收货信息/商品明细需未进入待接单（且不在比单中、未拆分） */
      const coreEditable = order.processStatus === 'pending' || order.processStatus === 'unprocessed';
      const hasChildren = get().orders.some((o) => o.parentCode === order.code);
      const coreKeys = ['receiver', 'receiverPhone', 'receiverAddress', 'remark', 'items'];
      const coreTouched = Object.keys(patch).some((k) => coreKeys.includes(k));
      if (coreTouched && hasChildren) return { ok: false, msg: '该销售单已拆分，收货信息与商品明细请修改其下履约单' };
      if (coreTouched && !coreEditable) return { ok: false, msg: '订单已进入待接单或比单状态，收货信息与商品明细不可修改' };
      const nextItems = patch.items ?? order.items;
      const changedKeys = Object.keys(patch).filter((k) => patch[k as keyof typeof patch] !== undefined);
      patchOrder(id, {
        ...patch,
        ...(patch.items ? { totalAmount: nextItems.reduce((s, it) => s + it.price * it.quantity, 0) } : {}),
      }, { action: '修改订单信息', detail: `管理后台修改：${changedKeys.map((k) => ({ customerOrderNo: '客户侧订单号', customerOrderTime: '客户下单时间', receiver: '收货人', receiverPhone: '联系电话', receiverAddress: '收货地址', remark: '备注', items: '商品明细' }[k] ?? k)).join('、')}` });
      return { ok: true, msg: '订单已修改' };
    },

    /* ── 路径选择与分发 ── */
    chooseSelfPath: (id) => {
      const cur = get().orders.find((o) => o.id === id);
      patchOrder(id, {
        path: 'self',
        processStatus: 'processed',
        fulfillment: fulfil(cur, { stage: 'accepted', arriveTime: nowMin(), acceptTime: nowMin() }),
      }, { action: '分发至自营', detail: '分发到自营默认接单，直接进入「待处理」；可安排库存发货 / 以销定采' });
    },

    acceptSelfOrder: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.path !== 'self') return { ok: false, msg: '仅自营订单可接单' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '订单已取消，不可接单' };
      if (order.processStatus !== 'self_pending') return { ok: false, msg: '该订单不在待接单状态' };
      patchOrder(id, {
        processStatus: 'processed',
        fulfillment: fulfil(order, { stage: 'accepted', acceptTime: nowMin() }),
      }, { action: '自营接单', detail: '自营确认接单 → 进入待处理，可出库发货 / 以销定采' });
      return { ok: true, msg: `已接单：${order.code}，进入待处理，可安排出库发货` };
    },

    splitSelfFulfillment: (id, lines, opt) => {
      const res = splitFulfillmentByLines(get().orders, id, lines, {
        action: opt?.action ?? '拆出履约方向',
        stayNote: opt?.stayNote ?? '待处理',
      });
      if (!res.ok) return res;
      set({ orders: res.newOrders });
      return { ok: true, msg: res.msg, targetId: res.target.id, targetCode: res.target.code, created: res.created };
    },

    splitFulfillmentOnPurchaseShip: (id, lines, detail) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '销售履约单不存在' };
      const isSelf = order.path === 'self';
      const res = splitFulfillmentByLines(get().orders, id, lines, {
        action: '采购分批发货拆单',
        stayNote: isSelf ? '采购中 · 剩余未发' : '已接单 · 剩余未发',
        movedStage: isSelf ? 'accepted' : 'shipping',
        newAction: '采购分批发货拆单',
        newDetail: detail ?? `采购分批发货，发出部分由 ${fulfillmentNoOf(order.code, order.parentCode)} 拆出 → 新销售履约单（同 m 下一个 n）；剩余保留原销售履约单`,
      });
      if (!res.ok) return res;
      set({ orders: res.newOrders });
      return { ok: true, msg: res.msg, targetId: res.target.id, targetCode: res.target.code, created: res.created };
    },

    assignPartner: (id, supplierId, supplierName, coopMode, purchasePrices) => {
      // 转派-指定仅服务商可承接（品牌商 / 供应商只用于自营采购入库、采购直发）
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      const supplier = useSupplierStore.getState().suppliers.find((s) => s.id === supplierId);
      if (!supplier) return { ok: false, msg: '合作商不存在或已停用' };
      if (!supplier.types.includes('service')) return { ok: false, msg: '转派-指定仅支持服务商承接' };
      if (!coopMode) return { ok: false, msg: '请选择本单合作模式（扣点 / 差价）' };
      if (dachaRateSettingOf(order, supplierId) === null) {
        return { ok: false, msg: `该客户未配置服务商「${supplierName}」的淡茶扣点，请先到「客户 → 扣点设置」配置` };
      }
      if (coopMode === 'supplier') {
        const isVia = order.salesPath === 'via_platform';
        const platRate = isVia ? orderPlatformRate(order) : 0;
        for (const it of order.items) {
          const v = purchasePrices?.[it.productId];
          if (!(typeof v === 'number' && Number.isFinite(v) && v > 0)) {
            return { ok: false, msg: `请填写「${it.productName}」的采购价` };
          }
          const cap = isVia ? it.price * (1 - platRate / 100) : it.price;
          if (v >= cap) {
            return {
              ok: false,
              msg: isVia
                ? `「${it.productName}」采购价需小于销售价 ×（1 − 平台扣点）¥${cap.toFixed(2)}`
                : `「${it.productName}」采购价需小于销售价 ¥${it.price}`,
            };
          }
        }
      }
      // coopMode / 手工采购价必须在建采购单前写入，保证采购单取价方式正确
      transfer(id, supplierId, supplierName, 'assign', '运营指定转派', { coopMode, purchasePrices });
      patchOrder(id, { coopMode }, {
        action: '设置合作模式',
        detail: `本单与服务商 ${supplierName} 按${coopMode === 'service' ? '扣点模式' : '差价模式'}合作`,
      });
      return { ok: true, msg: `已指定转出 ${supplierName}，等待接单` };
    },

    matchReportManual: (id, reportCodes) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus !== 'pending') return { ok: false, msg: '仅分发-待处理订单可匹配报备' };
      const codes = [...new Set(reportCodes)].filter(Boolean);
      if (codes.length === 0) return { ok: false, msg: '请至少选择一条报备记录' };
      const reports = useReportStore.getState().reports.filter((r) => codes.includes(r.code) && r.status === 'approved');
      if (reports.length === 0) return { ok: false, msg: '报备记录不存在或未通过审批' };
      const suppliers = useSupplierStore.getState().suppliers;
      // 转派-报备仅服务商承接（品牌商 / 供应商只参与自营采购）
      const serviceReports = reports.filter((r) => {
        const s = suppliers.find((x) => x.name === r.partnerName);
        return !!s?.types.includes('service');
      });
      if (serviceReports.length === 0) return { ok: false, msg: '报备仅服务商可承接，所选报备的合作商不是服务商' };
      const isNoSupply = serviceReports[0].type === 'order' && serviceReports[0].orderKind === 'no_supply';
      const firstSupplier = suppliers.find((s) => s.name === serviceReports[0].partnerName);
      if (!firstSupplier) return { ok: false, msg: '报备合作商档案不存在' };
      if (!isNoSupply && dachaRateSettingOf(order, firstSupplier.id) === null) {
        return { ok: false, msg: `该客户未配置服务商「${firstSupplier.name}」的淡茶扣点，请先到「客户 → 扣点设置」配置` };
      }
      const matches = serviceReports.map((r) => ({
        reportCode: r.code,
        reportType: r.type,
        partnerId: suppliers.find((s) => s.name === r.partnerName)!.id,
        partnerName: r.partnerName,
      }));
      // 一笔订单可对应多条报备：全部记录为匹配信息，转出给首家勾选报备的合作商
      patchOrder(id, { reportMatches: matches });
      // 无货源订单报备：退回分发-待处理，由平台自营或转派服务商（可指定 / 可比单）
      if (serviceReports[0].type === 'order' && serviceReports[0].orderKind === 'no_supply') {
        patchOrder(id, {
          processStatus: 'pending', reportMatches: matches,
          partnerId: undefined, partnerName: undefined, path: undefined, distributeMode: undefined,
        }, {
          action: '人工匹配报备（无货源）',
          detail: `命中 ${matches[0].partnerName} 的无货源订单报备 → 退回分发-待处理，由平台自营或转派服务商（可指定 / 可比单）`,
        });
        return { ok: true, msg: `已匹配无货源报备（${matches[0].partnerName}），订单退回分发-待处理由平台分发` };
      }
      transfer(id, matches[0].partnerId!, matches[0].partnerName, 'report', `人工匹配报备 ${matches.map((m) => m.reportCode).join('、')}`);
      return { ok: true, msg: `已匹配 ${matches.length} 条报备并转出 ${matches[0].partnerName}，等待合作商接单` };
    },

    splitOrder: (id, parts) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      const isAcceptedSelf = order.path === 'self' && order.processStatus === 'processed';
      if (!['pending', 'unprocessed'].includes(order.processStatus) && !isAcceptedSelf) return { ok: false, msg: '仅待分发 / 未分发或自营已接单订单可拆单' };
      const valid = parts.filter((p) => p.quantity > 0);
      if (valid.length === 0) return { ok: false, msg: '请填写要拆出的商品数量' };
      for (const p of valid) {
        const it = order.items.find((x) => x.productName === p.productName);
        if (!it) return { ok: false, msg: `商品 ${p.productName} 不在订单内` };
        if (p.quantity > it.quantity) return { ok: false, msg: `商品 ${p.productName} 拆出数量超出订单数量` };
      }
      const remainItems = order.items
        .map((it) => ({ ...it, quantity: it.quantity - (valid.find((p) => p.productName === it.productName)?.quantity ?? 0) }))
        .filter((it) => it.quantity > 0);
      if (remainItems.length === 0) return { ok: false, msg: '不能拆出全部商品（需保留剩余部分生成履约单）' };
      const rootCode = order.parentCode ?? order.code;
      const isMother = !order.parentCode;
      const childStatus = isAcceptedSelf ? 'processed' as const : 'pending' as const;
      const childPath = isAcceptedSelf ? 'self' as const : order.path;
      const createdFos: ExternalOrder[] = [];
      /* 被拆履约单原号不回收：子履约单被拆时退役原号；母单已形成履约身份时母单号 LY11 一并退役 */
      const baseCodes = existingFulfillmentCodesOf(rootCode, get().orders, id);
      if (!isMother) baseCodes.push(order.code);
      if (!isMother) retireFulfillmentCode(rootCode, order.code);
      if (isMother && order.path) retireFulfillmentCode(rootCode, fulfillmentNoOf(order.code));
      const mkFo = (items: ExternalOrderItem[], note: string): ExternalOrder => {
        const seq = get().orders.filter((o) => o.parentCode === rootCode).length + createdFos.length + 1;
        const code = nextGlobalFulfillmentCode(rootCode, [...baseCodes, ...createdFos.map((f) => f.code)]);
        const fo: ExternalOrder = {
          ...order,
          id: `eo_${nowTs()}_${seq}_${Math.floor(Math.random() * 1000)}`,
          code,
          parentCode: rootCode,
          items,
          totalAmount: items.reduce((s, it) => s + it.price * it.quantity, 0),
          processStatus: childStatus,
          dispatchState: undefined,
          path: childPath,
          reportMatches: undefined,
          sourceTag: undefined,
          settleOnTime: undefined,
          invoiceStatus: undefined,
          history: [{ time: now(), action: '拆单生成履约单', detail: `从 ${order.code} 拆出${note} · ${items.map((i) => `${i.productName}×${i.quantity}`).join('、')}${isAcceptedSelf ? ' · 继承自营已接单' : ''}` }],
        };
        createdFos.push(fo);
        return fo;
      };
      // 拆出部分与剩余部分各生成一张子履约单（母销售单一直存在、状态不变）
      const splitFo = mkFo(valid.map((p) => ({ ...order.items.find((x) => x.productName === p.productName)!, quantity: p.quantity })), '');
      const remainFo = mkFo(remainItems, '（剩余部分）');
      set((s) => ({
        orders: [
          splitFo,
          remainFo,
          ...s.orders
            /* 被拆的本身是子履约单：原单退役移除（原号不回收），由新子履约单承接 */
            .filter((o) => !(order.parentCode && o.id === id))
            .map((o) => {
              if (o.id !== id) return o;
              if (isMother && order.path) {
                /* 已接单母单被拆：母单退居聚合壳，保留历史号不再作为履约单元展示 */
                return {
                  ...o,
                  dispatchState: 'dispatched' as const,
                  path: undefined, partnerId: undefined, partnerName: undefined, partnerStatus: undefined,
                  fulfillment: undefined, selfPo: undefined, selfShipments: undefined, compare: undefined,
                  history: [...o.history, { time: now(), action: '拆单', detail: `拆出子履约单 ${splitFo.code}，剩余部分生成子履约单 ${remainFo.code}，均挂本母销售单下（原履约单号 ${fulfillmentNoOf(order.code)} 不回收）` }],
                };
              }
              return { ...o, dispatchState: 'dispatched' as const, history: [...o.history, { time: now(), action: '拆单', detail: `拆出子履约单 ${splitFo.code}，剩余部分生成子履约单 ${remainFo.code}，均挂本母销售单下（原履约单号 ${order.code} 不回收）` }] };
            }),
        ],
      }));
      return { ok: true, msg: `已拆出子履约单 ${splitFo.code}，剩余部分生成 ${remainFo.code}` };
    },

    quickSplit: (id, mode) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      const isAcceptedSelf = order.path === 'self' && order.processStatus === 'processed';
      if (!['pending', 'unprocessed'].includes(order.processStatus) && !isAcceptedSelf) return { ok: false, msg: '仅待分发 / 未分发或自营已接单订单可拆单' };
      if (order.items.length < 2) return { ok: false, msg: '订单仅 1 种商品，无需拆单' };
      const products = usePriceStore.getState().products;
      const groups: { key: string; items: { productName: string; quantity: number }[] }[] = [];
      for (const it of order.items) {
        const key = mode === 'brand'
          ? (products.find((p) => p.id === it.productId)?.brand ?? products.find((p) => p.name === it.productName)?.brand ?? '其他')
          : it.productName;
        const cur = groups.find((g) => g.key === key);
        if (cur) cur.items.push({ productName: it.productName, quantity: it.quantity });
        else groups.push({ key, items: [{ productName: it.productName, quantity: it.quantity }] });
      }
      const modeLabel = mode === 'brand' ? '品牌' : '商品';
      if (groups.length < 2) return { ok: false, msg: `按${modeLabel}仅一个分组（${groups[0].key}），无需拆单` };
      // 每个分组各生成一张子履约单（同品牌聚在一单 / 每商品一单），母销售单一直存在
      const rootCode = order.parentCode ?? order.code;
      const isMother = !order.parentCode;
      const childStatus = isAcceptedSelf ? 'processed' as const : 'pending' as const;
      const childPath = isAcceptedSelf ? 'self' as const : order.path;
      const fos: ExternalOrder[] = [];
      const baseCodes = existingFulfillmentCodesOf(rootCode, get().orders, id);
      if (!isMother) baseCodes.push(order.code);
      if (!isMother) retireFulfillmentCode(rootCode, order.code);
      if (isMother && order.path) retireFulfillmentCode(rootCode, fulfillmentNoOf(order.code));
      for (const g of groups) {
        const seq = get().orders.filter((o) => o.parentCode === rootCode).length + fos.length + 1;
        const code = nextGlobalFulfillmentCode(rootCode, [...baseCodes, ...fos.map((f) => f.code)]);
        fos.push({
          ...order,
          id: `eo_${nowTs()}_${seq}_${Math.floor(Math.random() * 1000)}`,
          code,
          parentCode: rootCode,
          items: g.items.map((p) => ({ ...order.items.find((x) => x.productName === p.productName)!, quantity: p.quantity })),
          totalAmount: g.items.reduce((s, p) => s + (order.items.find((x) => x.productName === p.productName)!.price * p.quantity), 0),
          processStatus: childStatus,
          dispatchState: undefined,
          path: childPath,
          reportMatches: undefined,
          sourceTag: undefined,
          settleOnTime: undefined,
          invoiceStatus: undefined,
          history: [{ time: now(), action: `快速拆单（按${modeLabel}）`, detail: `分组「${g.key}」→ ${g.items.map((i) => `${i.productName}×${i.quantity}`).join('、')}${isAcceptedSelf ? ' · 继承自营已接单' : ''}` }],
        });
      }
      set((s) => ({
        orders: [
          ...fos,
          ...s.orders
            .filter((o) => !(order.parentCode && o.id === id))
            .map((o) => {
              if (o.id !== id) return o;
              if (isMother && order.path) {
                return {
                  ...o,
                  dispatchState: 'dispatched' as const,
                  path: undefined, partnerId: undefined, partnerName: undefined, partnerStatus: undefined,
                  fulfillment: undefined, selfPo: undefined, selfShipments: undefined, compare: undefined,
                  history: [...o.history, { time: now(), action: `快速拆单（按${modeLabel}）`, detail: `${groups.length} 个分组各生成子履约单 ${fos.map((f) => f.code).join('、')}，均挂本母销售单下（原履约单号 ${fulfillmentNoOf(order.code)} 不回收）` }],
                };
              }
              return { ...o, dispatchState: 'dispatched' as const, history: [...o.history, { time: now(), action: `快速拆单（按${modeLabel}）`, detail: `${groups.length} 个分组各生成子履约单 ${fos.map((f) => f.code).join('、')}，均挂本母销售单下` }] };
            }),
        ],
      }));
      return { ok: true, msg: `已按${modeLabel}拆为 ${fos.length} 张子履约单（${fos.map((f) => f.code).join('、')}）` };
    },

    resetToPending: (id, note) => {
      patchOrder(id, {
        processStatus: 'pending',
        path: undefined,
        distributeMode: undefined,
        partnerId: undefined,
        partnerName: undefined,
        dachaRateSnapshot: undefined,
        transferSource: undefined,
        transferTime: undefined,
        partnerStatus: undefined,
        settleOnTime: undefined,
        selfPo: undefined,
        selfShipments: undefined,
        compare: undefined,
        fulfillment: undefined,
        invoiceStatus: undefined,
        // 报备匹配信息一并清除：重新分发后不再按报备自动分发，由运营手动选择路径
        reportMatches: undefined,
      }, { action: '重新分发', detail: note || '订单进入待分发状态重新选择路径（已清除报备匹配，不再自动按报备转派）' });
    },

    /* ── 自营执行（订单进自营即已接单） ── */
    noteSelfAction: (id, action, detail) => {
      patchOrder(id, {}, { action, detail });
    },

    /* ── 取回（待接单）/ 合作商退回 ── */
    /**
     * 履约单部分转出（管理后台取回 / 合作商退回共用，见「履约单部分转出规则」）：
     * - 转走的部分按规则生成**新的履约单**（`母单号-LYnn`），回到履约单分发-待处理；
     * - 留下的部分**沿用原履约单编号**，保留已发包裹与已发数量，仅扣减履约数量；
     * - 零发货且退回全部未发 → 整体转移：原编号不变直接回到分发-待处理，不生成新单；
     * - 可转出的数量口径 = 订单数量 − 已发货数量（已发部分不能退回）。
     */
    splitBackOrder: (id, parts, opts) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '已取消履约单不可退回 / 取回' };
      /* 已分发给履约主体（合作商 / 自营）才可退回 / 取回；待分发订单请走「重新分发」 */
      if (!order.partnerId && order.path !== 'self') {
        return { ok: false, msg: '该履约单尚未分发给履约主体，无需退回 / 取回' };
      }
      const po = usePurchaseStore.getState();
      const pkgs = packagesOf(order, po.listByChildOrder(id));
      const shippedOf = (productName: string) =>
        pkgs.reduce((s, p) => s + p.items.filter((x) => x.productName === productName).reduce((a, x) => a + x.qty, 0), 0);
      const remainOf = (it: ExternalOrderItem) => Math.max(0, it.quantity - shippedOf(it.productName));
      const shippedTotal = order.items.reduce((s, it) => s + shippedOf(it.productName), 0);
      const remainTotal = order.items.reduce((s, it) => s + remainOf(it), 0);
      if (remainTotal <= 0) return { ok: false, msg: '该履约单已全部发货，没有可退回 / 取回的未发数量' };

      const src = takebackSourceOf(order);
      const from = order.path === 'self' ? '自营' : (order.partnerName ?? '合作商');
      const verb = opts?.source === 'partner' ? '退回' : '取回';
      const rootCode = order.parentCode ?? order.code;

      /* 转走数量：不传 = 全部未发；传了则逐商品校验，不得超过未发数量 */
      let take: { productName: string; quantity: number }[];
      if (parts && parts.length > 0) {
        take = [];
        for (const p of parts) {
          const it = order.items.find((x) => x.productName === p.productName);
          if (!it) return { ok: false, msg: `商品 ${p.productName} 不在履约单内` };
          const q = Math.floor(p.quantity) || 0;
          if (q <= 0) continue;
          const remain = remainOf(it);
          if (q > remain) return { ok: false, msg: `${p.productName} ${verb}数量超出未发货数量（${remain} 件）` };
          take.push({ productName: p.productName, quantity: q });
        }
      } else {
        take = order.items.filter((it) => remainOf(it) > 0).map((it) => ({ productName: it.productName, quantity: remainOf(it) }));
      }
      const takeTotal = take.reduce((s, p) => s + p.quantity, 0);
      if (takeTotal <= 0) return { ok: false, msg: `请填写要${verb}的商品数量` };
      const takeText = take.map((p) => `${p.productName}×${p.quantity}`).join('、');
      /** 转出后不再属于当前履约主体的字段（价格快照随 items 保留） */
      const cleared = () => ({
        path: undefined, partnerId: undefined, partnerName: undefined, partnerStatus: undefined,
        dachaRateSnapshot: undefined, transferSource: undefined, transferTime: undefined,
        distributeMode: undefined, fulfillment: undefined, selfPo: undefined, selfShipments: undefined,
        compare: undefined, reportMatches: undefined, settleOnTime: undefined, invoiceStatus: undefined,
      });

      const baseCodes = existingFulfillmentCodesOf(rootCode, get().orders);

      /* 1) 整体转移：没有任何发货记录且退回全部未发 */
      if (shippedTotal === 0 && takeTotal >= remainTotal) {
        if (opts?.source === 'partner') {
          /* 全部退回：原号保留已退回历史、不回收不复用；退回单按全局新 m（n=1）重新进入待分发 */
          const newCode = nextGlobalFulfillmentCode(rootCode, baseCodes);
          const oldFulCode = fulfillmentNoOf(order.code, order.parentCode);
          po.removeByChild(order.code);
          retireFulfillmentCode(rootCode, oldFulCode);
          if (order.parentCode) {
            patchOrder(id, { ...cleared(), code: newCode, processStatus: 'pending', sourceTag: src.tag },
              { action: src.label, detail: `从${from}整体退回（原履约单号 ${oldFulCode} 保留已退回历史不复用）→ 按编号不回收分配新履约单号 ${newCode}，回到分发-待处理` });
            return { ok: true, msg: `已整体退回，原履约单 ${oldFulCode} 归档不复用；新履约单 ${newCode} 进入分发-待处理` };
          }
          /* 未拆分母单：母单归档为已退回历史，新建子履约单承接待分发 */
          const child: ExternalOrder = {
            ...order,
            ...cleared(),
            id: `eo_${nowTs()}_back_${Math.floor(Math.random() * 1000)}`,
            code: newCode,
            parentCode: rootCode,
            processStatus: 'pending',
            sourceTag: src.tag,
            dispatchState: 'dispatched',
            history: [
              { time: now(), action: src.label, detail: `从${from}整体退回：原履约单号 ${oldFulCode} 保留已退回历史不复用，按编号不回收分配新履约单号 ${newCode}，进入分发-待处理` },
            ],
          };
          set((s) => ({
            orders: [
              child,
              ...s.orders.map((o) => (o.id === id
                ? { ...o, ...cleared(), history: [...o.history, { time: now(), action: src.label, detail: `从${from}整体退回，原履约单号 ${oldFulCode} 归档不复用；新履约单 ${newCode} 由后台待分发` }] }
                : o)),
            ],
          }));
          return { ok: true, msg: `已整体退回，原履约单 ${oldFulCode} 归档不复用；新履约单 ${newCode} 进入分发-待处理` };
        }
        patchOrder(id, { ...cleared(), processStatus: 'pending', sourceTag: src.tag },
          { action: src.label, detail: `从${from}整体${verb} → 回到履约单分发（履约单编号 ${order.code} 不变）；未发货采购单已同步作废` });
        po.removeByChild(order.code);
        return { ok: true, msg: `已整体${verb}，履约单 ${order.code} 进入分发-待处理（来源：${src.label}）` };
      }

      /* 2) 部分转出：转走部分生成新履约单，留下部分沿用原编号（含原 m/n） */
      const newCode = opts?.source === 'partner'
        ? nextPartialReturnCode(fulfillmentNoOf(order.code, order.parentCode), baseCodes)
        : nextGlobalFulfillmentCode(rootCode, baseCodes);
      const takeItems: ExternalOrderItem[] = take.map((p) => ({
        ...order.items.find((x) => x.productName === p.productName)!,
        quantity: p.quantity,
      }));
      const remainItems = order.items
        .map((it) => ({ ...it, quantity: it.quantity - (take.find((p) => p.productName === it.productName)?.quantity ?? 0) }))
        .filter((it) => it.quantity > 0);
      const remainQty = remainItems.reduce((s, it) => s + it.quantity, 0);

      const splitOrder: ExternalOrder = {
        ...order,
        ...cleared(),
        id: `eo_${nowTs()}_back_${Math.floor(Math.random() * 1000)}`,
        code: newCode,
        parentCode: rootCode,
        items: takeItems,
        totalAmount: takeItems.reduce((s, it) => s + it.price * it.quantity, 0),
        processStatus: 'pending',
        sourceTag: src.tag,
        history: [
          ...order.history,
          { time: now(), action: `${src.label}（部分转出）`, detail: `从${from}${verb} ${takeText} → 生成新履约单 ${newCode}，进入分发-待处理` },
        ],
      };

      /* 原单：剩余数量＝原数量−转走数量；剩余全部已发时推进为运输中（已更靠后的状态不回退） */
      const restAllShipped = remainQty > 0 && shippedTotal >= remainQty;
      const stage = order.fulfillment?.stage;
      const stagePatch = restAllShipped && !['shipping', 'transit', 'confirmed'].includes(stage ?? '')
        ? { stage: 'shipping' as const, shipTime: order.fulfillment?.shipTime ?? nowMin() }
        : {};
      patchOrder(id, {
        items: remainItems,
        totalAmount: remainItems.reduce((s, it) => s + it.price * it.quantity, 0),
        ...(Object.keys(stagePatch).length > 0 ? { fulfillment: fulfil(order, stagePatch) } : {}),
      }, {
        action: `${src.label}（部分转出）`,
        detail: `${verb} ${takeText} → 生成新履约单 ${newCode}；剩余部分沿用原履约单 ${order.code}`,
      });
      set((s) => ({ orders: [splitOrder, ...s.orders] }));
      /* 采购联动：按转走数量扣减原履约单下的未发货采购数量（已发 / 已到货部分不动） */
      po.reduceUnshippedByChild(order.code, take);
      return { ok: true, msg: `已${verb} ${takeText}，生成新履约单 ${newCode}；剩余部分沿用 ${order.code}` };
    },

    /** 管理后台取回（整体 / 部分）：转走部分生成新履约单，剩余沿用原编号 */
    recallPendingOrder: (id, parts) => get().splitBackOrder(id, parts, { source: 'recall' }),

    /** 合作商退回（整单 / 部分未发）：转走部分生成新履约单，剩余沿用原编号 */
    partnerReturnOrder: (id) => get().splitBackOrder(id, undefined, { source: 'partner' }),

    logSelfOrder: (id, action, detail) => {
      set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, history: [...o.history, { time: now(), action, detail }] } : o)) }));
    },

    selfOutboundCompleted: (id, outbound) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '订单已取消，不可回写发货' };
      const lines = outbound.items.filter((x) => x.qty > 0);
      if (lines.length === 0) return { ok: false, msg: '出库单无商品明细' };
      const pkgs = makeSelfPackages(order, [{
        lines, warehouseId: outbound.warehouseId, warehouseName: outbound.warehouseName,
        logisticsCompany: outbound.logisticsCompany, trackingNo: outbound.trackingNo,
      }]);
      const pkg = pkgs[0];
      const partial = buildPartialShipment(order, get().orders, lines, pkgs, '仓库出库发货');
      if (partial) {
        const newFulCode = partial.newOrder.code;
        const newOrderWithHistory: ExternalOrder = {
          ...partial.newOrder,
          history: [
            {
              time: now(),
              action: '承接部分发货',
              detail: `由 ${order.code} 部分发货拆出；来源出库单 ${outbound.code} 已改挂至本履约单，原履约单保留未发剩余`,
            },
            ...partial.newOrder.history,
          ],
        };
        set((s) => ({
          orders: [
            newOrderWithHistory,
            ...s.orders.map((o) => (o.id === id
              ? {
                ...o, ...partial.patch,
                history: [...o.history, { time: now(), action: '仓库出库发货（部分发货）', detail: `${outbound.code} · ${newFulCode} · 发出 ${lines.map((x) => `${x.productName}×${x.qty}`).join('、')} → 按方案 A 生成新履约单 ${newFulCode}（发出部分），原履约单 ${o.code} 保留未发剩余` }],
              }
              : o)),
          ],
        }));
        return {
          ok: true,
          msg: `已部分发货：发出部分生成履约单 ${newFulCode}，出库单已改挂新履约单，剩余保留原履约单；内部包裹 ${pkg.packageNo}`,
          newOrderId: newOrderWithHistory.id,
          newOrderCode: newFulCode,
        };
      }
      const nextShipments = [...(order.selfShipments ?? []), ...pkgs];
      const progress = shipProgressOf({ items: order.items, selfShipments: nextShipments }, usePurchaseStore.getState().listByChildOrder(id));
      patchOrder(id, {
        selfShipments: nextShipments,
        fulfillment: fulfil(order, shipStagePatch(order, progress.fullyShipped)),
      }, {
        action: progress.fullyShipped ? '仓库出库发货（已全部发出）' : '仓库出库发货',
        detail: `${outbound.code} · ${outbound.warehouseName} ${outbound.logisticsCompany} ${outbound.trackingNo} · ${lines.map((x) => `${x.productName}×${x.qty}`).join('、')} → 全部发出，履约进入运输中（内部包裹 ${pkg.packageNo}）`,
      });
      return { ok: true, msg: `已全部发出，履约单 ${fulfillmentNoOf(order.code, order.parentCode)} 生成唯一发货记录（内部包裹 ${pkg.packageNo}）` };
    },


    shipmentRegistered: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      /* 无履约时间线的历史单（如比单中单订单）沿用原推进方式 */
      if (!order.fulfillment) {
        get().advancePartner(id, 'shipping');
        return { ok: true, msg: '已登记发货' };
      }
      const po = usePurchaseStore.getState();
      const pos = po.listByChildOrder(id);
      const progress = shipProgressOf(order, pos);
      if (!progress.fullyShipped) {
        /* 方案 A：本次采购直发只发出部分 → 找到本次发货的采购包裹并按新履约单承接发出部分 */
        let hitDocId = '';
        let hitShipId = '';
        let hitLines: { productId: string; productName: string; qty: number }[] = [];
        for (const d of pos) {
          if (d.childOrderCode !== order.code && d.childOrderId !== order.id) continue;
          const list = (d.shipments ?? []).filter((s) => s.status !== 'void' && s.status !== 'pending_consign');
          const last = list[list.length - 1];
          if (last) {
            hitDocId = d.id;
            hitShipId = last.id;
            hitLines = last.items.map((x) => ({ productId: x.productId, productName: x.productName, qty: x.qty }));
          }
        }
        if (hitShipId) {
          const partial = buildPartialShipment(order, get().orders, hitLines, [], '合作商采购直发');
          if (partial) {
            const oldCode = fulfillmentNoOf(order.code, order.parentCode);
            po.splitShipmentForNewChild(hitDocId, hitShipId, {
              childOrderId: partial.newOrder.id,
              childOrderCode: partial.newOrder.code,
              motherCode: order.parentCode ?? order.code,
            });
            set((s) => ({
              orders: [
                partial.newOrder,
                ...s.orders.map((o) => (o.id === id
                  ? { ...o, ...partial.patch, history: [...o.history, { time: now(), action: '合作商发货（部分发货）', detail: `发出 ${hitLines.map((x) => `${x.productName}×${x.qty}`).join('、')} → 按方案 A 生成新履约单 ${partial.newOrder.code}，原履约单 ${oldCode} 保留未发剩余` }] }
                  : o)),
              ],
            }));
            return { ok: true, msg: `已部分发货：发出部分生成履约单 ${partial.newOrder.code}，剩余保留原履约单 ${oldCode}` };
          }
        }
        if (!hitShipId && progress.shipped === 0 && pos.length > 0) {
          /* 成对拆单已在采购分批发货时完成：发出部分已拆出新销售履约单，本单仅保留未发剩余 */
          const oldCode = fulfillmentNoOf(order.code, order.parentCode);
          return { ok: true, msg: `已登记部分发货：发出部分已拆出新销售履约单，剩余保留原履约单 ${oldCode}` };
        }
      }
      patchOrder(id, {
        fulfillment: fulfil(order, shipStagePatch(order, progress.fullyShipped)),
      }, {
        action: progress.fullyShipped ? '全部发货' : '部分发货',
        detail: `已发 ${progress.shipped}/${progress.ordered} 件 · 共 ${progress.packages.length} 个包裹${progress.fullyShipped ? ' → 履约运输中' : ' → 履约保持已接单，待发完剩余数量'}`,
      });
      return { ok: true, msg: progress.fullyShipped ? '已全部发出，履约进入运输中' : `已部分发货（${progress.shipped}/${progress.ordered} 件）` };
    },

    partnerShipmentRegistered: (id, input) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '订单已取消，不可发货' };
      const lines = input.items.filter((x) => x.qty > 0);
      if (lines.length === 0) return { ok: false, msg: '请填写本次发货数量' };
      /* 原履约单 items 即尚未发出的剩余数量（方案 A 下每次部分发货都会拆出已发部分） */
      for (const l of lines) {
        const it = order.items.find((x) => x.productName === l.productName);
        if (!it) return { ok: false, msg: `商品 ${l.productName} 不在订单内` };
        if (l.qty > it.quantity) {
          return { ok: false, msg: `${l.productName} 本次发货数量超出剩余可发（${it.quantity}）` };
        }
      }
      const pkgs = makeSelfPackages(order, [{
        lines, warehouseId: 'partner', warehouseName: order.partnerName ?? '合作商自行配送',
        logisticsCompany: input.logisticsCompany, trackingNo: input.trackingNo, partner: true,
      }]);
      const partial = buildPartialShipment(order, get().orders, lines, pkgs, '合作商发货');
      if (partial) {
        const oldCode = fulfillmentNoOf(order.code, order.parentCode);
        set((s) => ({
          orders: [
            partial.newOrder,
            ...s.orders.map((o) => (o.id === id
              ? { ...o, ...partial.patch, history: [...o.history, { time: now(), action: '合作商发货（部分发货）', detail: `发出 ${lines.map((x) => `${x.productName}×${x.qty}`).join('、')} → 按方案 A 生成新履约单 ${partial.newOrder.code}，原履约单 ${oldCode} 保留未发剩余` }] }
              : o)),
          ],
        }));
        return { ok: true, msg: `已部分发货：发出部分生成履约单 ${partial.newOrder.code}，剩余保留原履约单 ${oldCode}` };
      }
      const nextShipments = [...(order.selfShipments ?? []), ...pkgs];
      patchOrder(id, {
        selfShipments: nextShipments,
        fulfillment: fulfil(order, shipStagePatch(order, true)),
      }, {
        action: '合作商发货（已全部发出）',
        detail: `${input.logisticsCompany} ${input.trackingNo} · ${lines.map((x) => `${x.productName}×${x.qty}`).join('、')} → 全部发出，履约进入运输中（内部包裹 ${pkgs[0].packageNo}）`,
      });
      return { ok: true, msg: `已全部发出，履约进入运输中（内部包裹 ${pkgs[0].packageNo}）` };
    },

    deliverSelfShipment: (id, shipmentId) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus !== 'processed') return { ok: false, msg: '仅已接单订单可推进物流妥投' };
      const pos = usePurchaseStore.getState().listByChildOrder(id);
      /* 无真实包裹明细（历史 / 演示订单，列表以合成包裹展示）：物流妥投即整单推进到已妥投 */
      if (packagesOf(order, pos).length === 0) {
        const stage = order.fulfillment?.stage;
        if (stage !== 'shipping' && stage !== 'transit') return { ok: false, msg: '订单尚未发货，不能确认妥投' };
        if (stage === 'transit') return { ok: true, msg: '订单已妥投，待确认收货' };
        patchOrder(id, { fulfillment: fulfil(order, { stage: 'transit', deliverTime: nowMin() }) }, {
          action: '确认妥投',
          detail: '运输中包裹物流妥投 → 履约已妥投，待确认收货',
        });
        return { ok: true, msg: '全部包裹已妥投，履约状态进入「已妥投」待确认收货' };
      }
      let shipments = order.selfShipments ?? [];
      let note = '';
      if (shipmentId) {
        const target = shipments.find((x) => x.id === shipmentId);
        if (target) {
          note = `包裹 ${target.packageNo}（${target.trackingNo}）物流妥投`;
          shipments = shipments.map((x) => (x.id === shipmentId && x.status === 'shipped' ? { ...x, status: 'delivered' as const, deliveredAt: nowMin() } : x));
        } else {
          /* 供货方直发包裹：按包裹妥投 */
          const r = usePurchaseStore.getState().deliverPackageOfOrder(id, shipmentId);
          if (!r.ok) return r;
          note = `包裹 ${r.msg} 物流妥投`;
        }
      } else if (shipments.length > 0) {
        note = `${shipments.filter((x) => x.status === 'shipped').length} 个包裹物流妥投`;
        shipments = shipments.map((x) => (x.status === 'shipped' ? { ...x, status: 'delivered' as const, deliveredAt: nowMin() } : x));
      }
      /* 整单推进时，供货方直发的在途包裹一并妥投 */
      let poNote = '';
      if (!shipmentId) {
        const inTransit = packagesOf({ selfShipments: shipments }, pos).filter((x) => x.kind === 'po' && x.status === 'shipped').length;
        if (inTransit > 0) {
          pos.forEach((d) => usePurchaseStore.getState().deliverAllByChild(d.childOrderCode));
          poNote = ` · 供货方直发包裹同步妥投 ${inTransit} 个`;
        }
      }
      /* 全部数量发出且全部包裹妥投 → 履约已妥投；未发完只推进包裹 */
      const progress = shipProgressOf({ items: order.items, selfShipments: shipments }, usePurchaseStore.getState().listByChildOrder(id));
      const done = progress.fullyShipped && progress.packages.length > 0 && progress.delivered === progress.packages.length;
      patchOrder(id, {
        selfShipments: shipments.length > 0 ? shipments : order.selfShipments,
        fulfillment: done ? fulfil(order, { stage: 'transit', deliverTime: nowMin() }) : order.fulfillment,
      }, { action: done ? '全部包裹妥投' : '包裹妥投', detail: (note || '物流跟踪') + poNote + (done ? ' → 履约已妥投，待确认收货' : ` → 已妥投 ${progress.delivered}/${progress.packages.length} 个包裹`) });
      return { ok: true, msg: done ? '全部包裹已妥投，履约状态进入「已妥投」待确认收货' : `已妥投 ${progress.delivered}/${progress.packages.length} 个包裹` };
    },

    confirmShipment: (id, shipmentId) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '订单已取消，不可确收' };
      const own = (order.selfShipments ?? []).find((x) => x.id === shipmentId);
      let code = '';
      if (own) {
        if (own.status === 'shipped') return { ok: false, msg: '该包裹尚未妥投，不能确认收货' };
        code = own.packageNo;
        patchOrder(id, {
          selfShipments: (order.selfShipments ?? []).map((x) => (x.id === shipmentId ? { ...x, status: 'confirmed' as const, confirmedAt: nowMin() } : x)),
        }, { action: '包裹确认收货', detail: `${own.packageNo}（${own.trackingNo}）` });
      } else {
        const r = usePurchaseStore.getState().confirmPackageOfOrder(id, shipmentId);
        if (!r.ok) return r;
        code = r.msg;
        patchOrder(id, {}, { action: '包裹确认收货', detail: `${r.msg}（供货方直发）` });
      }
      /* 全部包裹确收 → 履约单已确收 */
      const cur = get().orders.find((o) => o.id === id)!;
      const progress = shipProgressOf(cur, usePurchaseStore.getState().listByChildOrder(id));
      if (progress.packages.length > 0 && progress.confirmed === progress.packages.length) {
        patchOrder(id, { fulfillment: fulfil(cur, { stage: 'confirmed', confirmTime: nowMin() }) }, { action: '客户确认收货', detail: '全部包裹已确收 → 履约单已确收（结算请前往履约单结算）' });
        return { ok: true, msg: '全部包裹已确收，履约状态进入已确收' };
      }
      return { ok: true, msg: `包裹 ${code} 已确认收货（${progress.confirmed}/${progress.packages.length}）` };
    },

    confirmReceipt: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '订单已取消，不可确收' };
      const pos = usePurchaseStore.getState().listByChildOrder(id);
      const pkgs = packagesOf(order, pos);
      const stage = order.fulfillment?.stage;
      const allDelivered = pkgs.length > 0 ? pkgs.every((x) => x.status !== 'shipped') : stage === 'transit';
      if (!allDelivered && stage !== 'transit') return { ok: false, msg: '订单不在妥投状态（全部包裹妥投后可确收）' };
      patchOrder(id, {
        selfShipments: order.selfShipments?.length
          ? order.selfShipments.map((x) => (x.status === 'delivered' ? { ...x, status: 'confirmed' as const, confirmedAt: nowMin() } : x))
          : order.selfShipments,
        fulfillment: fulfil(order, { stage: 'confirmed', confirmTime: nowMin() }),
      }, { action: '客户确认收货', detail: '管理后台对妥投履约单人工/联机确认收货 → 履约单已确收（结算请前往履约单结算，按履约单核销、保留多次收款）' });
      pos.forEach((d) => usePurchaseStore.getState().confirmAllByChild(d.childOrderCode));
      return { ok: true, msg: '已确认收货，履约状态进入已确收' };
    },

    /* ── 结算 / 开票 / 取消 ── */
    startSettlement: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '已取消订单不可发起结算' };
      if (order.fulfillment?.stage !== 'confirmed') return { ok: false, msg: '仅已确收履约单可发起对账结算' };
      if (order.settled && order.invoiceStatus === 'invoiced') return { ok: false, msg: '该履约单已完成收款与开票（已办结）' };
      patchOrder(id, { settlementStarted: true }, {
        action: '发起对账结算',
        detail: `已确收履约单发起对账结算 → 订单进度＝结算中（${order.settled ? '已收款' : '待收款'}·${order.invoiceStatus ? '已开票' : '未开票'}）`,
      });
      return { ok: true, msg: '已发起对账结算，订单进度进入结算中' };
    },

    settleOrder: (id, opts) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '已取消订单不可结算' };
      const onTime = opts?.onTime ?? true;
      const pos = usePurchaseStore.getState().listByChildOrder(id);
      const targetNos = opts?.packageNos;
      // 包裹分摊结算标记：仅已妥投/已确收包裹可核销
      const selfShipments = order.selfShipments?.length
        ? order.selfShipments.map((x) => (
          (!targetNos || targetNos.includes(x.packageNo)) && (x.status === 'delivered' || x.status === 'confirmed')
            ? { ...x, settled: true } : x
        ))
        : order.selfShipments;
      const pkgs = [...(selfShipments ?? []), ...pos.flatMap((d) => d.packages.filter((x) => x.status !== 'void'))];
      /* P6 结算分母 = 已妥投/已确收包裹（未发货包裹不进分母，补发不影响已结算状态） */
      const eligible = pkgs.filter((x) => x.status === 'delivered' || x.status === 'confirmed');
      /* 无包裹的履约单走履约单级核销；指定分摊项但无可核销对象时报错 */
      if (eligible.length === 0 && targetNos) return { ok: false, msg: '暂无已妥投/已确收的包裹可核销' };
      /* P1 拆分：本动作只登记「客户回款」（应收侧），不再联动置采购单已结算——
         采购单（应付侧）由合作商对账单付款核销完成时结算（购销背对背，见 docs/销售单结算流程设计建议.md 5.2） */
      /* 结算标记落库后重读最新包裹状态判定订单级 settled（避免使用结算前快照） */
      const freshPkgs = [...(selfShipments ?? []), ...usePurchaseStore.getState().listByChildOrder(id).flatMap((d) => d.packages.filter((x) => x.status !== 'void'))];
      const freshEligible = freshPkgs.filter((x) => x.status === 'delivered' || x.status === 'confirmed');
      const orderSettled = freshEligible.length === 0 || freshEligible.every((x) => x.settled);
      patchOrder(id, {
        selfShipments,
        settleOnTime: onTime,
        settlementStarted: true,
        ...(orderSettled ? { settled: true as const } : {}),
      }, {
        action: '登记收款',
        detail: `客户回款${targetNos ? `按分摊包裹核销 ${targetNos.length} 张` : eligible.length > 0 ? '（履约单全部已妥投包裹）' : '（履约单级，无包裹）'} · 采购单结算由合作商对账单付款核销驱动`,
      });
      if (eligible.length === 0) return { ok: true, msg: '已登记收款（履约单级，无包裹）' };
      const settledCount = eligible.filter((x) => x.settled).length;
      return { ok: true, msg: orderSettled ? '已登记收款（履约单全部已妥投包裹）' : `部分收款（${settledCount}/${eligible.length} 张已妥投分摊包裹）` };
    },

    cancelOrder: (id, reason) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '订单已取消' };
      /* 已取消仅指下单人在发货开始前取消：已开始运输（运输中 / 已妥投 / 已确收）的订单走销售退货 */
      if (['shipping', 'transit', 'confirmed'].includes(order.fulfillment?.stage ?? '')) {
        return { ok: false, msg: '订单已开始运输，不可取消（如需退回商品请走销售退货）' };
      }
      /* P4：拆分家族母单不可直接取消——母单状态不参与聚合，直接取消会造成不可见矛盾 */
      if (!order.parentCode && get().orders.some((o) => o.parentCode === order.code)) {
        return { ok: false, msg: '该销售单已拆分为多张履约单，请逐张取消其下履约单' };
      }
      /* P3 逆向联动：比单中清 compare 会话（终端倒计时/报名随之消失）；在途包裹记录召回提示 */
      const pos = usePurchaseStore.getState().listByChildOrder(id);
      const inTransit = [...(order.selfShipments ?? []), ...pos.flatMap((d) => d.packages.filter((x) => x.status !== 'void'))]
        .filter((x) => x.status === 'shipped').length;
      const recallNote = inTransit > 0 ? ` · 在途包裹 ${inTransit} 个需线下召回处理` : '';
      patchOrder(id, {
        processStatus: 'cancelled',
        fulfillment: fulfil(order, { stage: 'cancelled' }),
        ...(order.compare ? { compare: undefined } : {}),
      }, { action: '取消订单', detail: `${reason?.trim() || '管理后台取消订单'} · 订单进度变为已取消（分发 / 履约状态不再展示已取消）${recallNote}` });
      return { ok: true, msg: '订单已取消（订单进度＝已取消）' };
    },

    registerInvoice: (id, mode) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '已取消订单不可开票' };
      if (order.fulfillment?.stage !== 'confirmed') return { ok: false, msg: '仅已确收订单可登记开票（预开票场景待业务确认）' };
      patchOrder(id, { invoiceStatus: mode === 'full' ? 'invoiced' : 'partial', settlementStarted: true }, {
        action: mode === 'full' ? '登记开票（全部）' : '登记开票（部分）',
        detail: mode === 'full' ? '全额开票完成 → 已开票' : '部分金额开票 → 已开票',
      });
      return { ok: true, msg: mode === 'full' ? '已登记全额开票（已开票）' : '已登记部分开票（已开票）' };
    },

    closeOrder: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '已取消订单不可办结' };
      const received = order.settled || receiveStateOf(order, usePurchaseStore.getState().listByChildOrder(id)) === '已收款';
      if (!received) return { ok: false, msg: '仅已完成收款的履约单可手工办结（未开票场景）' };
      if (order.closed) return { ok: false, msg: '该履约单已办结' };
      patchOrder(id, { closed: true }, {
        action: '手工办结',
        detail: order.invoiceStatus ? '已收款且已开票，手工办结' : '已收款未开票，手工办结 → 订单进度＝已办结',
      });
      return { ok: true, msg: '已手工办结，订单进度进入已办结' };
    },

    /* ── 比单（公开报名制） ── */
    startCompare: (id, floorRule, weights, region) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus !== 'pending') return { ok: false, msg: '仅待分发的履约单可发起比单' };
      if (hasShipmentOf(order, usePurchaseStore.getState().docs)) {
        return { ok: false, msg: '该履约单已产生发货记录，不可再发起比单' };
      }
      const rateSetting = dachaRateSettingOf(order);
      if (rateSetting === null) {
        return { ok: false, msg: '该客户未配置淡茶扣点，请先到「客户 → 扣点设置」配置后再发起比单' };
      }
      // 最高报价 =（1 − 平台扣点 − 淡茶扣点）× 售价（rateSetting 已含平台扣点，直接销售平台扣点按 0 计），随比单发起快照固化
      const maxQuotes: Record<string, number> = {};
      for (const it of order.items) maxQuotes[it.productId] = maxQuoteUnitOf(it.price, rateSetting);
      // 最低报价校验：折扣 0 < 折 < 100；逐商品最低单价须大于 0；且最低报价不得高于最高报价
      if (floorRule.type === 'discount') {
        if (!(floorRule.value > 0 && floorRule.value < 100)) return { ok: false, msg: '最低报价折扣需大于 0 且小于 100' };
        for (const it of order.items) {
          const floorUnit = itemFloorUnitOf(it.price, floorRule, it.productId);
          if (floorUnit > maxQuotes[it.productId]) {
            return { ok: false, msg: `最低报价不得高于最高报价：商品「${it.productName}」最低单价 ¥${floorUnit} 高于最高报价 ¥${maxQuotes[it.productId]}` };
          }
        }
      } else {
        for (const it of order.items) {
          const minUnit = floorRule.unitPrices?.[it.productId];
          if (minUnit === undefined || !(minUnit > 0)) {
            return { ok: false, msg: `商品「${it.productName}」最低单价需大于 0` };
          }
          if (minUnit > maxQuotes[it.productId]) {
            return { ok: false, msg: `最低报价不得高于最高报价：商品「${it.productName}」最低单价 ¥${minUnit} 高于最高报价 ¥${maxQuotes[it.productId]}` };
          }
        }
      }
      const minutes = get().settings.compareMinutes;
      const floorTotal = Math.round(floorTotalOf(order.items, floorRule));
      const maxTotal = Math.round(order.items.reduce((s, it) => s + maxQuotes[it.productId] * it.quantity, 0));
      const floorNote = floorRule.type === 'discount'
        ? `各商品报名单价不得低于其售价的 ${floorRule.value}% 折扣价、不得高于最高报价（整单最低报价 ¥${floorTotal.toLocaleString()}，整单最高报价 ¥${maxTotal.toLocaleString()}）`
        : `各商品报名单价不得低于设定的最低单价、不得高于最高报价（整单最低报价 ¥${floorTotal.toLocaleString()}，整单最高报价 ¥${maxTotal.toLocaleString()}）`;
      const hasScope = region && (region.province || region.city || region.district);
      // 权重随本单快照固化（百分比，合计 100）；发起后调整默认设置不影响本单
      const w = normalizeWeights(weights.quote, weights.score);
      // 比单固定：仅服务商报名 · 采购价 / 结算价即比单报价（不乘扣点）
      const partnerTypes: ('service' | 'supplier')[] = ['service'];
      const coopMode: PartnerCoopMode = 'service';
      patchOrder(id, {
        path: 'distribute',
        distributeMode: 'compare',
        processStatus: 'comparing',
        coopMode: 'service',
        compare: {
          deadline: nowTs() + minutes * 60 * 1000,
          floorRule,
          floorNote,
          maxQuotes,
          weights: w,
          quotes: [],
          scored: false,
          region: hasScope ? region : undefined,
          partnerTypes,
          coopMode,
        },
      }, { action: '发起比单', detail: `公开报名 · 仅服务商 · ${floorNote} · 评分权重快照 = 报价 ${w.quote}% + 积分 ${w.score}%（总分 10 分制，到时自动定标）${hasScope ? ` · 限 ${[region!.province, region!.city, region!.district].filter(Boolean).join(' ')} 地区合作商` : ''}` });
      return { ok: true, msg: '比单已发起，等待服务商报名' };
    },

    signUpCompare: (id, supplierId, supplierName, unitPrices, itemNames) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order?.compare || order.processStatus !== 'comparing') return { ok: false, msg: '比单已结束' };
      const existed = order.compare.quotes.find((q) => q.supplierId === supplierId);
      if (existed?.cancelled) return { ok: false, msg: '已取消报名，无法再次参与报名' };
      if (existed) return { ok: false, msg: '您已报名过' };
      if (nowTs() > order.compare.deadline) return { ok: false, msg: '报名已截止' };
      const supplier = useSupplierStore.getState().suppliers.find((s) => s.id === supplierId);
      if (!supplier?.types.includes('service')) return { ok: false, msg: '比单仅服务商可报名' };
      if (order.compare.partnerTypes?.length && !order.compare.partnerTypes.some((t) => supplier?.types.includes(t))) {
        return { ok: false, msg: '本单比单仅限指定合作商类型参与' };
      }
      const names = [...new Set(itemNames ?? order.items.map((i) => i.productName))].filter((n) => order.items.some((i) => i.productName === n));
      if (names.length === 0) return { ok: false, msg: '请选择要报名的商品' };
      // 按商品单价报名：数量按订单数量固定，逐商品校验 最低报价 ≤ 报名单价 ≤ 最高报价
      const selItems = order.items.filter((i) => names.includes(i.productName));
      const cleanUnits: Record<string, number> = {};
      for (const it of selItems) {
        const unit = unitPrices?.[it.productId];
        const floorUnit = itemFloorUnitOf(it.price, order.compare.floorRule, it.productId);
        const maxQuote = order.compare.maxQuotes?.[it.productId] ?? maxQuoteUnitOf(it.price, dachaRateOf(order));
        if (unit === undefined || Number.isNaN(unit)) return { ok: false, msg: `商品「${it.productName}」未填写报名单价` };
        if (unit < floorUnit) return { ok: false, msg: `商品「${it.productName}」报名单价不得低于最低报价 ¥${floorUnit}` };
        if (unit > maxQuote) return { ok: false, msg: `商品「${it.productName}」报名单价不得高于最高报价 ¥${maxQuote}` };
        cleanUnits[it.productId] = unit;
      }
      const amount = Math.round(selItems.reduce((s, it) => s + cleanUnits[it.productId] * it.quantity, 0) * 100) / 100;
      set((s) => ({
        orders: s.orders.map((o) =>
          o.id === id && o.compare
            ? { ...o, compare: { ...o.compare, quotes: [...o.compare.quotes, { supplierId, supplierName, amount, quoteTime: nowMin(), items: names, unitPrices: cleanUnits }] } }
            : o,
        ),
      }));
      return { ok: true, msg: `报名成功（${names.join('、')}）` };
    },

    cancelCompareSignUp: (id, supplierId) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order?.compare) return { ok: false, msg: '比单不存在' };
      if (order.processStatus !== 'comparing') return { ok: false, msg: '比单已结束，无法取消报名' };
      if (nowTs() > order.compare.deadline) return { ok: false, msg: '报名已截止，无法取消报名' };
      const quote = order.compare.quotes.find((q) => q.supplierId === supplierId);
      if (quote?.cancelled) return { ok: false, msg: '已取消报名' };
      if (quote) {
        set((s) => ({
          orders: s.orders.map((o) =>
            o.id === id && o.compare
              ? { ...o, compare: { ...o.compare, quotes: o.compare.quotes.map((q) => (q.supplierId === supplierId ? { ...q, cancelled: true } : q)) } }
              : o,
          ),
        }));
        return { ok: true, msg: '已取消报名，放弃本次比单' };
      }
      /* 尚未报名（待接单）直接取消：写入已取消占位记录，仅用于比单管理展示，且后续不可再报名 */
      const supplierName = useSupplierStore.getState().suppliers.find((s) => s.id === supplierId)?.name ?? '';
      set((s) => ({
        orders: s.orders.map((o) =>
          o.id === id && o.compare
            ? { ...o, compare: { ...o.compare, quotes: [...o.compare.quotes, { supplierId, supplierName, amount: 0, quoteTime: nowMin(), items: [], cancelled: true }] } }
            : o,
        ),
      }));
      return { ok: true, msg: '已取消，放弃参与本次比单' };
    },

    extendCompare: (id, minutes) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order?.compare) return;
      set((s) => ({
        orders: s.orders.map((o) =>
          o.id === id && o.compare
            ? {
                ...o,
                compare: { ...o.compare, deadline: Math.max(o.compare.deadline, nowTs()) + minutes * 60 * 1000 },
                history: [...o.history, { time: now(), action: '延长报名截止', detail: `管理后台延长 ${minutes} 分钟` }],
              }
            : o,
        ),
      }));
    },

    finalizeCompare: (id, force = false) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order?.compare || order.processStatus !== 'comparing') return { ok: false, msg: '订单不在比单报名中' };
      const cmp = order.compare;
      if (cmp.scored) return { ok: false, msg: '该比单已定标' };
      // 比单仅服务商可参与：历史非服务商报价不进入评分定标
      const serviceList = useSupplierStore.getState().suppliers;
      const validQuotes = cmp.quotes.filter((q) =>
        !q.cancelled && serviceList.find((s) => s.id === q.supplierId)?.types.includes('service'));
      if (validQuotes.length === 0) return { ok: false, msg: '暂无服务商报名，无法评分' };
      if (!force && nowTs() < cmp.deadline) return { ok: false, msg: '报名未截止（可强制定标）' };

      /* 权重：优先取本单快照（百分比，合计 100）；无快照的历史比单回退全局默认（旧 0–10 值 ×10） */
      const legacy = get().settings.compareWeights;
      const weights = cmp.weights ?? { quote: legacy.quote * 10, score: legacy.score * 10 };
      const entries = useScoreStore.getState().entries;
      const creditOf = (q: CompareQuote) =>
        getScoreSummary({ entries, supplierId: q.supplierId, supplierName: q.supplierName }).total;
      /* 积分得分基准：本次报名者中的最高累计积分（无满分上限） */
      const maxScore = Math.max(...validQuotes.map(creditOf), 0);

      /* 按商品评分：报价得分（单价基准，报价越低得分越高）+ 积分得分 → 加权总分（10 分制） */
      const scores: Record<string, CompareScoreBreakdown> = {};
      const itemRanksBy: Record<string, Record<string, number>> = {};
      const itemTotalsBy: Record<string, Record<string, number>> = {};
      const itemQuoteBy: Record<string, Record<string, number>> = {};
      const scoreScoreBy: Record<string, number> = {};
      const itemAwards: Record<string, string> = {};
      const byPartner = new Map<string, { supplierId: string; supplierName: string; items: ExternalOrderItem[]; amount: number }>();
      for (const item of order.items) {
        const floor = itemFloorUnitOf(item.price, cmp.floorRule, item.productId);
        const maxQuote = itemMaxQuoteUnitOf(cmp, item);
        const candidates = validQuotes
          .filter((q) => (q.items ?? order.items.map((i) => i.productName)).includes(item.productName))
          .map((q) => {
            const bid = q.unitPrices?.[item.productId] ?? item.price;
            const quoteScore = quoteScoreOf(bid, floor, maxQuote);
            const scoreScore = creditScoreOf(creditOf(q), maxScore);
            return { q, bid, quoteScore, scoreScore, total: totalScoreOf(quoteScore, scoreScore, weights.quote, weights.score) };
          });
        if (candidates.length === 0) continue;
        /* 排名：总分高者在前；同分依次比报名单价（低者优先）→ 积分得分 → 报名时间 */
        candidates.sort((a, b) => b.total - a.total
          || a.bid - b.bid
          || b.scoreScore - a.scoreScore
          || a.q.quoteTime.localeCompare(b.q.quoteTime));
        itemAwards[item.productName] = candidates[0].q.supplierName;
        candidates.forEach((c, idx) => {
          (itemRanksBy[c.q.supplierId] ??= {})[item.productName] = idx + 1;
          (itemTotalsBy[c.q.supplierId] ??= {})[item.productName] = c.total;
          (itemQuoteBy[c.q.supplierId] ??= {})[item.productName] = c.quoteScore;
          scoreScoreBy[c.q.supplierId] = c.scoreScore;
        });
        const win = candidates[0];
        const grp = byPartner.get(win.q.supplierId) ?? { supplierId: win.q.supplierId, supplierName: win.q.supplierName, items: [], amount: 0 };
        grp.items.push(item);
        grp.amount += item.price * item.quantity;
        byPartner.set(win.q.supplierId, grp);
      }

      /* 每家展示明细：按其报名商品的金额加权（报名但无评分商品者记 0） */
      for (const q of validQuotes) {
        const myNames = q.items ?? order.items.map((i) => i.productName);
        const myScored = order.items.filter((it) => myNames.includes(it.productName) && itemTotalsBy[q.supplierId]?.[it.productName] !== undefined);
        const wsum = myScored.reduce((s, it) => s + it.price * it.quantity, 0);
        const quoteScore = wsum > 0
          ? myScored.reduce((s, it) => s + (itemQuoteBy[q.supplierId]?.[it.productName] ?? 0) * it.price * it.quantity, 0) / wsum
          : 0;
        const total = wsum > 0
          ? myScored.reduce((s, it) => s + (itemTotalsBy[q.supplierId]?.[it.productName] ?? 0) * it.price * it.quantity, 0) / wsum
          : 0;
        scores[q.supplierId] = {
          quoteScore: Math.round(quoteScore * 100) / 100,
          scoreScore: scoreScoreBy[q.supplierId] ?? 0,
          total: Math.round(total * 10) / 10,
          itemTotals: itemTotalsBy[q.supplierId],
          itemRanks: itemRanksBy[q.supplierId],
          creditSnapshot: creditOf(q),
        };
      }

      /* 中标金额口径：所获产品的销售总价（非报价总价），按供应商汇总；以分（0.01 元）为比较单位、厘位四舍五入
         平局 tie-break：金额相同 → 报价时间早 → 供应商 ID 小 */
      const quoteTimeOf = (supplierId: string) => {
        const q = validQuotes.find((x) => x.supplierId === supplierId);
        return q?.quoteTime ?? '';
      };
      const rawGroups = [...byPartner.values()].map((g) => ({
        ...g,
        cents: Math.round(g.items.reduce((s, it) => s + it.price * it.quantity, 0) * 100),
      }));
      const groups = rawGroups.sort((a, b) =>
        b.cents - a.cents
        || quoteTimeOf(a.supplierId).localeCompare(quoteTimeOf(b.supplierId))
        || a.supplierId.localeCompare(b.supplierId));
      for (const grp of groups) {
        if (dachaRateSettingOf(order, grp.supplierId) === null) {
          return { ok: false, msg: `该客户未配置服务商「${grp.supplierName}」的淡茶扣点，请先到「客户 → 扣点设置」配置后再定标` };
        }
      }

      /* 原号来源：整单直接发起比单先生成 LY11（母单虚拟号），已有履约单则继承原履约单号；由所获销售额最大主体继承 */
      const rootCode = order.parentCode ?? order.code;
      const initiatedCode = fulfillmentNoOf(order.code, order.parentCode);
      const usedCodes = existingFulfillmentCodesOf(rootCode, get().orders);
      if (!usedCodes.includes(initiatedCode)) usedCodes.push(initiatedCode);
      const children: ExternalOrder[] = [];
      const awardedOrders: ExternalOrder[] = [];
      let origUpdated: ExternalOrder | null = null;
      const awardExtra = (grp: { supplierId: string; supplierName: string }) => ({
        processStatus: 'processed' as const,
        path: order.path ?? 'distribute',
        distributeMode: order.distributeMode ?? 'compare',
        partnerId: grp.supplierId, partnerName: grp.supplierName,
        transferSource: 'compare' as const, transferTime: now(),
        coopMode: 'service' as const,
        dachaRateSnapshot: dachaRateSettingOf(order, grp.supplierId) ?? undefined,
        fulfillment: fulfil(order, { stage: 'accepted' as const, acceptTime: nowMin() }),
        compare: undefined,
        settled: undefined, settlementStarted: undefined, invoiceStatus: undefined, settleOnTime: undefined,
      });
      groups.forEach((grp, gi) => {
        const inherit = gi === 0;
        let code: string;
        if (inherit) {
          code = initiatedCode;
        } else {
          code = nextGlobalFulfillmentCode(rootCode, usedCodes);
          usedCodes.push(code);
        }
        const action = '比单定标（按商品综合评分）';
        const detail = `${grp.items.map((i) => i.productName).join('、')} → ${grp.supplierName}（商品总分第 1 · 总分 ${scores[grp.supplierId]?.total ?? '—'} · 销售额 ¥${(grp.cents / 100).toLocaleString()}）· 直接派为已接单${inherit ? ' · 由最大中标主体继承原履约单号' : ' · 取全局下一个未用 m（n=1）'}`;
        if (order.parentCode && inherit) {
          origUpdated = {
            ...order, ...awardExtra(grp), items: grp.items,
            totalAmount: grp.items.reduce((s, i) => s + i.price * i.quantity, 0),
            history: [...order.history, { time: now(), action, detail }],
          };
          awardedOrders.push(origUpdated);
        } else {
          const child = makeSplitChild(order, rootCode, code, grp.items, awardExtra(grp), action, detail);
          children.push(child);
          awardedOrders.push(child);
        }
      });
      const awarded = new Set(Object.keys(itemAwards));
      const remain = order.items.filter((i) => !awarded.has(i.productName));
      if (remain.length > 0) {
        const remainCode = nextGlobalFulfillmentCode(rootCode, usedCodes);
        usedCodes.push(remainCode);
        children.push(makeSplitChild(order, rootCode, remainCode, remain, {
          processStatus: 'pending', sourceTag: 'compare_failed',
        }, '比单无中标／流标剩余', `无中标、流标商品（${remain.map((i) => i.productName).join('、')}）汇总生成新的待分发履约单 ${remainCode}（全局新 m、n=1，原预留号不回收），进入管理后台分发-待处理`));
      }
      if (order.parentCode) {
        if (!origUpdated) retireFulfillmentCode(rootCode, initiatedCode);
        set((s) => ({
          orders: [
            ...children,
            ...(origUpdated
              ? s.orders.map((o) => (o.id === id ? origUpdated! : o))
              : s.orders.filter((o) => o.id !== id)),
          ],
        }));
      } else {
        set((s) => ({
          orders: [
            ...children,
            ...s.orders.map((o) => (o.id === id
              ? {
                ...o, processStatus: 'processed' as const, dispatchState: 'dispatched' as const,
                partnerId: undefined, partnerName: undefined, path: undefined, distributeMode: undefined,
                fulfillment: undefined, compare: undefined, transferSource: undefined, transferTime: undefined,
                history: [...o.history, { time: now(), action: '整单分拆定案完成', detail: `比单定标生成 ${children.length} 张子履约单，均挂本母销售单下（原预留号 ${initiatedCode} 归最大中标主体）` }],
              }
              : o)),
          ],
        }));
      }
      /* 比单评分定标生成的履约单补建应付采购单（直送，按中单价行摊），确保每张中单履约单都有应付依据 */
      for (const child of awardedOrders) {
        if (!child.partnerId || !child.partnerName) continue;
        const winQuote = validQuotes.find((q) => q.supplierId === child.partnerId);
        const childTotal = Math.max(1, child.items.reduce((s, i) => s + i.price * i.quantity, 0));
        usePurchaseStore.getState().createFromChild({
          child,
          source: 'distribute',
          deliveryMode: 'direct',
          ...(winQuote
            ? {
                priceMode: 'compare' as const,
                priceOf: (it: { productId: string; price: number; quantity: number }) => {
                  const unit = winQuote.unitPrices?.[it.productId];
                  return unit !== undefined
                    ? Math.round(unit)
                    : compareLinePriceOf(winQuote.amount, childTotal, it.price, it.quantity);
                },
              }
            : {}),
        });
      }
      const winnerNames = [...new Set(Object.values(itemAwards))];
      return {
        ok: true,
        msg: winnerNames.length
          ? `定标完成：${groups.map((g) => `${g.supplierName} 中选 ${g.items.map((i) => i.productName).join('、')}（已直接派为已接单）`).join('；')}${remain.length ? `；无中标剩余 ${remain.length} 项进入待分发` : ''}`
          : '定标完成：无商品有报名，未中选部分生成新的待分发履约单',
      };
    },

    /** 到时自动定标：报名已截止且未定标的比单逐单评分定标（由页面秒级 tick 驱动） */
    autoFinalizeCompare: () => {
      const now = nowTs();
      const expired = get().orders.filter((o) =>
        o.processStatus === 'comparing' && o.compare && !o.compare.scored && o.compare.deadline <= now);
      let done = 0;
      for (const o of expired) {
        const res = get().finalizeCompare(o.id, false);
        if (res.ok) {
          done += 1;
        } else {
          // 定标失败写轨迹并避免同一原因每秒刷历史（#4：自动定标失败标注）
          const last = o.history[o.history.length - 1];
          if (last?.action !== '自动定标失败' || last?.detail !== res.msg) {
            patchOrder(o.id, {}, { action: '自动定标失败', detail: res.msg });
          }
        }
      }
      return done;
    },

    awardCompare: (id, supplierId, reason) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order?.compare || order.processStatus !== 'comparing') return { ok: false, msg: '订单不在比单报名中' };
      // 比单仅服务商可中单（品牌商 / 供应商只参与自营采购）
      if (!useSupplierStore.getState().suppliers.find((s) => s.id === supplierId)?.types.includes('service')) {
        return { ok: false, msg: '比单仅服务商可中单' };
      }
      const quote = order.compare.quotes.find((q) => q.supplierId === supplierId);
      if (!quote) return { ok: false, msg: '该合作商尚未报名' };
      if (quote.cancelled) return { ok: false, msg: '该合作商已取消报名' };
      const target = quote;
      if (dachaRateSettingOf(order, supplierId) === null) {
        return { ok: false, msg: `该客户未配置服务商「${target.supplierName}」的淡茶扣点，请先到「客户 → 扣点设置」配置后再定标` };
      }
      transfer(id, supplierId, target.supplierName, 'compare', `比单直接选定（${reason.trim() || '管理后台综合判断'}）`);
      // 记录定标结果：直接选定按整单中单，供「比单管理」历史列表展示中单合作商
      set((s) => ({
        orders: s.orders.map((o) => (o.id === id && o.compare
          ? {
              ...o,
              compare: {
                ...o.compare,
                scored: true,
                winnerId: supplierId,
                itemAwards: Object.fromEntries(order.items.map((it) => [it.productName, target.supplierName])),
              },
            }
          : o)),
      }));
      return { ok: true, msg: `已选定 ${target.supplierName}，按比单报价定标` };
    },

    /* ── 履约推进（合作商链：接单 → 发货 → 妥投；确收/结算由管理后台执行） ── */
    advancePartner: (id, status) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return;
      if (order.processStatus === 'cancelled') return;
      const actionLabels: Partial<Record<PartnerOrderStatus, string>> = {
        accepted: '合作商接单',
        shipping: '合作商发货',
        transit: '物流妥投',
        confirmed: '确认收货',
      };
      /* 终端兼容调用：confirmed 视为管理后台确收 */
      if (status === 'confirmed') {
        get().confirmReceipt(id);
        return;
      }
      /** 合作商推进 → 履约时间线（接单/发货/妥投） */
      const stagePatch: Partial<FulfillmentTimeline> =
        status === 'accepted' ? { stage: 'accepted', acceptTime: nowMin() }
          : status === 'shipping' ? { stage: 'shipping', shipTime: nowMin() }
            : status === 'transit' ? { stage: 'transit', deliverTime: nowMin() }
              : {};
      patchOrder(id, {
        // partnerStatus / processStatus 由 patchOrder 收口自动镜像（P1/P2），此处只写履约时间线
        ...(Object.keys(stagePatch).length > 0 ? { fulfillment: fulfil(order, stagePatch) } : {}),
      }, { action: actionLabels[status] ?? '履约推进', detail: status === 'accepted' ? '合作商终端接单 · 分发状态同步为分发已完成' : undefined });
      // PO 状态联动：接单→已确认；妥投→全部包裹妥投
      const po = usePurchaseStore.getState();
      if (status === 'accepted') po.confirmByChild(order.code);
      if (status === 'transit') po.deliverAllByChild(order.code);
    },

    /* ── 设置 ── */
    updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  };
});

/* ── 合作商终端视图 ── */

const TRANSFER_KIND_MAP: Record<string, 'order-self' | 'product' | 'region' | 'assign' | 'compare'> = {
  report: 'order-self',
  assign: 'assign',
  compare: 'compare',
};

/** 履约单收款状态派生（统一口径：分母=已妥投/已确收包裹 + 订单级 settled） */
const settledOf = (o: ExternalOrder): boolean => {
  const docs = usePurchaseStore.getState().docs.filter((d) => d.childOrderId === o.id);
  return receiveStateOf(o, docs) === '已收款';
};

/** 某合作商名下的订单分发订单（映射为合作商订单结构，合作商终端展示/接单/报名） */
export function getPartnerFlowOrders(supplierId: string): PartnerOrder[] {
  const state = useOrderFlowStore.getState();
  const supplier = useSupplierStore.getState().suppliers.find((x) => x.id === supplierId);
  const base = (o: ExternalOrder, over: Partial<PartnerOrder> = {}): PartnerOrder => ({
    id: `ext_${o.id}`,
    code: o.code,
    salesPath: o.salesPath ?? 'direct',
    platformCustomerName: o.platformCustomerName,
    customerName: o.customerName,
    customerType: o.customerType,
    customerRegion: o.customerRegion,
    items: o.items.map((it) => {
      const source = o.transferSource ?? (o.distributeMode === 'compare' ? 'compare' : 'assign');
      const quotePrice = source === 'compare'
        ? o.compare?.quotes.find((q) => q.supplierId === supplierId)?.unitPrices?.[it.productId]
        : undefined;
      /** 客户扣点 = 淡茶扣点 + 平台扣点（未经平台销售时仅淡茶扣点），扣点模式/报备/比单统一口径 */
      const customerRate = dachaRateOf(o, supplierId);
      let settlementPrice: number;
      if (source === 'compare') {
        // 比单：向服务商的采购价 / 结算价即比单报价（按商品报名单价，不乘扣点）
        const winQuote = o.compare?.quotes.find((q) => q.supplierId === supplierId);
        const orderTotal = Math.max(1, o.items.reduce((s, i) => s + i.price * i.quantity, 0));
        settlementPrice = quotePrice !== undefined
          ? quotePrice
          : winQuote
            ? compareLinePriceOf(winQuote.amount, orderTotal, it.price, it.quantity)
            : it.price;
      } else if (source === 'report' || o.coopMode === 'service') {
        // 报备（仅扣点）/ 指定·扣点：结算价 =（1 − 客户扣点）× 单价
        settlementPrice = commissionPriceOf(it.price, customerRate);
      } else {
        // 指定·差价：结算价 = 转派时输入的采购价；无输入或高于售价的演示/历史数据回退扣点口径
        const raw = o.purchasePrices?.[it.productId] ?? resolveSupplierQuote(supplierId, it.productId, it.productName).price;
        settlementPrice = raw > 0 && raw < it.price ? raw : commissionPriceOf(it.price, customerRate);
      }
      // 结算价一定小于单价（比单报价上限为最高报价，由最低/最高报价约束，不参与此截断）
      if (source !== 'compare' && it.price > 0 && settlementPrice >= it.price) settlementPrice = Math.max(0, it.price - 1);
      return {
        productId: it.productId, productName: it.productName, spec: it.spec, quantity: it.quantity, price: it.price,
        settlementPrice,
        ...(quotePrice !== undefined ? { quotePrice } : {}),
      };
    }),
    totalAmount: o.totalAmount,
    deliveryMode: (o.deliveryMode ?? 'direct') as PartnerDeliveryMode,
    warehouseReceiver: o.warehouseReceiver,
    warehousePhone: o.warehousePhone,
    warehouseRegion: o.warehouseRegion,
    warehouseAddress: o.warehouseAddress,
    coopMode: (o.coopMode ?? 'supplier') as PartnerCoopMode,
    status: o.processStatus === 'cancelled'
      ? ('cancelled' as const)
      : o.processStatus === 'distribute_pending' ? ('pending' as const) : (o.partnerStatus ?? ('pending' as const)),
    settled: settledOf(o),
    orderDate: o.entryTime,
    expectedShipDate: o.entryTime,
    receiver: o.receiver,
    receiverPhone: o.receiverPhone,
    receiverAddress: o.receiverAddress,
    remark: o.remark,
    sourceReport: o.transferSource === 'report' ? o.reportMatches?.[0]?.reportCode : undefined,
    transferKind: o.transferSource
      ? TRANSFER_KIND_MAP[o.transferSource]
      : (o.distributeMode === 'compare' ? 'compare' : undefined),
    ...over,
  });
  /* 已拆单且自身不再承担履约的母销售单只作聚合，不作为履约单出现在合作商订单列表 */
  const mine = state.orders.filter((o) => o.partnerId === supplierId && ['distribute_pending', 'processed', 'cancelled'].includes(o.processStatus)
    && !isAggregateMother(o, state.orders));
  const mapped = mine.map((o) => {
    // 比单中单的订单（转派待接单、未接单时）直接进入「已接单」；已推进的状态以 partnerStatus 为准
    if (o.transferSource === 'compare' && o.processStatus === 'distribute_pending' && !o.partnerStatus) {
      // 比单中单/已报名订单归入「已接单」，避免在待接单重复出现「报名」入口
      return base(o, { status: 'accepted' as const, transferKind: 'compare' as const, compareSigned: true });
    }
    return base(o);
  });
  // 进行中的比单（公开报名，地区范围内）：截止后自动从待接单抽走
  const now = Date.now();
  const openCompares = state.orders
    .filter((o) => o.processStatus === 'comparing' && o.compare && o.compare.deadline > now)
    .filter((o) => partnerInRegion(supplier, o.compare?.region))
    .filter((o) => {
      const cmp = o.compare!;
      if (cmp.partnerTypes?.length && !cmp.partnerTypes.some((t) => supplier?.types.includes(t))) return false;
      return true;
    })
    // 已取消报名的合作商不再看到该比单（仅保留在「比单管理」中展示已取消）
    .filter((o) => !o.compare!.quotes.find((q) => q.supplierId === supplierId)?.cancelled)
    .map((o) => {
      const myQuote = o.compare!.quotes.find((q) => q.supplierId === supplierId);
      return base(o, {
        status: 'pending' as const,
        transferKind: 'compare' as const,
        compareSigned: !!myQuote,
        compareDeadline: o.compare!.deadline,
        compareFloorNote: o.compare!.floorNote,
        compareQuoteCount: o.compare!.quotes.filter((q) => !q.cancelled).length,
        compareMyQuote: myQuote?.amount,
      });
    });
  return [...openCompares, ...mapped];
}

/** 采购价参考（自营选供应商时展示）：唯一来源合作商报价（取消 55% 兜底）；仅品牌商 / 供应商可供货 */
export function getSelfPurchaseEstimate(items: ExternalOrderItem[]): { supplierId: string; supplierName: string; amount: number }[] {
  const { suppliers } = useSupplierStore.getState();
  return suppliers
    .filter((s) => s.status === 'active' && (s.types.includes('brand') || s.types.includes('supplier')))
    .map((s) => ({
      supplierId: s.id,
      supplierName: s.name,
      amount: items.reduce((sum, it) => sum + it.quantity * resolveSupplierQuote(s.id, it.productId, it.productName).price, 0),
    }))
    .sort((a, b) => a.amount - b.amount);
}

/**
 * 订单分发（销售订单入口）Store（管理端 ↔ 合作商终端共享）
 *
 * 状态机（分发状态只表达分发过程，履约进度见 fulfillment.stage 履约状态）：
 * pending 待分发（手工录入 / 直连推送，订单分发弹窗选路径；支持按商品+数量拆单）
 *   ├ 自营：self_pending 自营待安排（履约状态一般为待接单）→ 接单后分发状态置 processed 分发已完成
 *   └ 分发：指定 / 报备匹配（纯人工选报备，可多选，确认后直接转出报备服务商）→ distribute_pending 转派待接单（履约状态一般为待接单）
 *       比单 comparing 转派比单中（按商品报名、底价限制、可限地区）：截止后按商品维度积分排名定标；
 *            同一合作商多商品合并生成一个子订单，未报名商品合并子订单退回待分发+「比单未成」标签
 * 订单进入不自动匹配报备：所有订单先进销售单处理待人工处理，报备匹配均由管理员手动发起，无中间待确认状态。
 * 履约状态：pending_accept 待接单 → accepted 已接单 → shipping 运输中 / transit 妥投 → confirmed 已确收
 *           （履约状态进入已接单及后续 → 分发状态自动置 processed；cancelled 已取消贯穿分发与履约状态）
 * 结算：按发货单（包裹）粒度 settled 标记 → 履约单 未结算/部分结算/已结算；开票：invoiceStatus 未开票/部分开票/已开票
 * 拆单家族：子订单 parentCode 指向母销售单编号，列表独立展示，详情按「母销售单/履约单N」Tab 切换
 */
import { create } from 'zustand';
import type {
  CompareFloorRule, ExternalOrder, ExternalOrderItem, ExternalPlatform, FlowSettings, PartnerCoopMode, PartnerOrder,
  PartnerOrderStatus, PartnerReport, PlatformOrder, RegionScope, TransferSource,
} from '../types';
import { partnerInRegion } from '../types';
import { externalOrderSeeds } from '../data/externalOrders';
import { receiveStateOf } from '../utils/salesOrderFamily';
import { matchesReport, useReportStore } from './reportStore';
import { useSupplierStore } from './supplierStore';
import { usePriceStore } from './priceStore';
import { useScoreStore, getScoreSummary } from './scoreStore';
import { usePurchaseStore } from './purchaseStore';
import { compareLinePriceOf, dachaRateOf, dachaRateSettingOf, resolveSupplierQuote } from '../utils/purchasePricing';
import {
  genSalesOrderCode, genFulfillmentCode as genFulfillmentCodeUtil, nextShipmentCode, soRootOf,
} from '../utils/orderCodes';
import type { FulfillmentTimeline } from '../types';

const now = () => new Date().toISOString().slice(0, 10);
const nowSec = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const nowTs = () => Date.now();
const nowMin = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

/** 生成母销售单编号：XS- + 年月日(YYMMDD) + 4 位序号（0001 起，同日递增） */
const genOrderCode = (orders: ExternalOrder[]): string =>
  genSalesOrderCode(orders.filter((o) => !o.parentCode).map((o) => o.code));

/** 生成履约单编号：母销售单编号 + LY + 2 位序号（01 起） */
const genFulfillmentCode = (soCode: string, orders: ExternalOrder[]): string =>
  genFulfillmentCodeUtil(soCode, orders.filter((o) => o.parentCode === soCode).map((o) => o.code));

/** 收集某销售单下全部发货单号（自营包裹 + 采购单包裹），用于 FH 全局顺序编号 */
const collectFamilyShipmentNos = (rootCode: string): string[] => {
  const orders = useOrderFlowStore.getState().orders;
  const docs = usePurchaseStore.getState().docs;
  const selfNos = orders
    .filter((o) => (o.parentCode ?? o.code) === rootCode)
    .flatMap((o) => (o.selfShipments ?? []).map((s) => s.packageNo));
  const poNos = docs
    .filter((d) => d.motherCode === rootCode || soRootOf(d.childOrderCode) === rootCode)
    .flatMap((d) => d.packages.map((p) => p.packageNo));
  return [...selfNos, ...poNos];
};

/** 批量生成该销售单下的发货单编号（销售单编号 + FH + 2 位，跨履约单全局递增） */
const genShipmentNos = (rootCode: string, count: number): string[] => {
  const existing = collectFamilyShipmentNos(rootCode);
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) out.push(nextShipmentCode(rootCode, existing));
  return out;
};

/** 履约时间线补丁：保留已有节点时间，只更新本次流转的状态与时间 */
const fulfil = (order: ExternalOrder | undefined, patch: Partial<FulfillmentTimeline>): FulfillmentTimeline => ({
  ...(order?.fulfillment ?? { stage: 'pending_accept' }),
  ...patch,
} as FulfillmentTimeline);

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
  deliveryMode: 'direct',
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

/** 比单底价金额 */
const floorAmount = (totalAmount: number, rule: CompareFloorRule) =>
  rule.type === 'discount' ? Math.round(totalAmount * rule.value) / 100 : rule.value;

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
  chooseSelfPath: (id: string) => void;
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
  /** 合作商退回（整单）：待接单 → 分发-待处理 */
  partnerReturnOrder: (id: string) => { ok: boolean; msg: string };

  /* ── 自营执行（销售单自营菜单：接单 → 拆单 / 采购&发货 → 运输 → 妥投 → 确认收货） ── */
  /** 接单（详情页）：分发状态置「分发已完成」，履约状态进入已接单 */
  acceptSelfOrder: (id: string) => { ok: boolean; msg: string };
  /** 退回（详情页）：退回履约单分发重新待处理，来源标注「自营退回」 */
  returnToDistribute: (id: string) => { ok: boolean; msg: string };
  /** 采购&发货（详情页）：分仓直发包裹（每仓一快递单号）+ 缺口以销定采（直发/入库制），有物流单号即履约运输中 */
  shipSelfOrder: (id: string, input: {
    shipments: { warehouseId: string; warehouseName: string; logisticsCompany: string; trackingNo: string; items: { productId: string; productName: string; qty: number }[] }[];
    purchase?: { supplierId: string; supplierName: string; mode: 'direct' | 'warehouse'; items: { productId: string; quantity: number }[] };
  }) => { ok: boolean; msg: string };
  /** 到货出库（入库制采购到货后）：按剩余数量生成出库包裹（填物流单号）→ 履约运输中 */
  outboundSelf: (id: string, input: { logisticsCompany: string; trackingNo: string }) => { ok: boolean; msg: string };
  /** 物流妥投推进（系统跟踪物流模拟）：标记自营包裹妥投，全部妥投（含关联采购单包裹）→ 履约妥投 */
  deliverSelfShipment: (id: string, shipmentId?: string) => { ok: boolean; msg: string };
  /** 客户确认收货（管理后台手工/联机，自营/分发链通用）：全部包裹妥投 → 履约已确收 */
  confirmReceipt: (id: string) => { ok: boolean; msg: string };

  /* ── 结算 / 开票 / 取消 ── */
  /** 发起对账结算（已确收履约单 → 订单进度＝结算中） */
  startSettlement: (id: string) => { ok: boolean; msg: string };
  /** 结算（按发货单粒度）：不传 packageNos 结算全部已妥投发货单 → 已收款；传入 → 部分结算 */
  settleOrder: (id: string, opts?: { packageNos?: string[]; onTime?: boolean }) => { ok: boolean; msg: string };
  /** 取消订单（已确收前可取消）：订单进度变为已取消（分发/履约状态不再展示已取消） */
  cancelOrder: (id: string, reason?: string) => { ok: boolean; msg: string };
  /** 登记开票：partial=部分开票 / full=全部开票 */
  registerInvoice: (id: string, mode: 'partial' | 'full') => { ok: boolean; msg: string };
  /** 手工办结（已收款但未开票时，将订单进度置为已办结） */
  closeOrder: (id: string) => { ok: boolean; msg: string };

  /* ── 比单（公开报名制） ── */
  startCompare: (id: string, floorRule: CompareFloorRule, region?: RegionScope) => { ok: boolean; msg: string };
  /** 合作商报名（报价不得低于底价） */
  signUpCompare: (id: string, supplierId: string, supplierName: string, amount: number, itemNames?: string[]) => { ok: boolean; msg: string };
  /** 延长报名截止时间（分钟） */
  extendCompare: (id: string, minutes: number) => void;
  /** 评分定标（截止后按报价+积分排名） */
  finalizeCompare: (id: string, force?: boolean) => { ok: boolean; msg: string };
  /** 直接选定合作商（填理由，转为指定转派） */
  awardCompare: (id: string, supplierId: string, reason: string) => { ok: boolean; msg: string };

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
   *  - 比单：仅服务商·固定扣点，采购价 = 比单报价按行金额占比分摊 ×（1 − 淡茶扣点）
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
    patchOrder(id, {
      processStatus: 'distribute_pending',
      path: 'distribute',
      partnerId: supplierId,
      partnerName: supplierName,
      transferSource: source,
      transferTime: now(),
      partnerStatus: undefined,
      ...(dachaRateSnapshot !== null ? { dachaRateSnapshot } : {}),
      ...(coopMode ? { coopMode } : {}),
      ...(manualPrices ? { purchasePrices: manualPrices } : {}),
      fulfillment: fulfil(cur, { stage: 'pending_accept', arriveTime: nowMin() }),
    }, { action: source === 'report' ? '报备匹配转出' : source === 'assign' ? '指定转派' : '比单转派', detail: `${detail} → ${supplierName} · 等待合作商接单` });
    // 三单联动：转派定案自动生成直送采购单（取价方式随单固化）
    const after = get().orders.find((o) => o.id === id);
    if (after) {
      const winQuote = after.compare?.quotes.find((q) => q.supplierId === supplierId);
      if (source === 'compare' && winQuote) {
        // 比单：中单报价按行金额占比分摊为行单价，再乘（1 − 淡茶扣点）
        const orderTotal = Math.max(1, after.items.reduce((s, i) => s + i.price * i.quantity, 0));
        const rate = dachaRateOf(after, supplierId);
        usePurchaseStore.getState().createFromChild({
          child: after,
          source: 'distribute',
          deliveryMode: 'direct',
          priceMode: 'compare',
          priceOf: (it) => compareLinePriceOf(winQuote.amount, orderTotal, it.price, it.quantity, rate),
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

  /** 内部：由母销售单构造子订单（比单按商品分拆定案共用；seq 为子序号） */
  const makeSplitChild = (
    mother: ExternalOrder, rootCode: string, seq: number, items: ExternalOrderItem[],
    extra: Partial<ExternalOrder>, lastAction: string, lastDetail: string,
  ): ExternalOrder => ({
    ...mother,
    id: `eo_${nowTs()}_${seq}_${Math.floor(Math.random() * 1000)}`,
    code: `${rootCode}-LY${String(seq).padStart(2, '0')}`,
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
      compareWeights: { quote: 5, score: 5 },
    },

    /* ── 录入 / 删除 / 修改 ── */
    addExternalOrder: (input) => {
      const orders = get().orders;
      const order: ExternalOrder = {
        id: `eo_${nowTs()}`,
        code: genOrderCode(orders),
        ...input,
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
      patchOrder(id, { dispatchState: 'dispatched', processStatus: 'pending' }, {
        action: '送去分发',
        detail: `未拆单，整单作为一张履约单（${order.code}-LY01）进入履约单分发（待分发）`,
      });
      return { ok: true, msg: `销售单 ${order.code} 已整单送去分发（该销售单即一张履约单）` };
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
      const childStatus = isAcceptedSelf ? 'processed' as const : 'pending' as const;
      const childPath = isAcceptedSelf ? 'self' as const : order.path;
      const created: ExternalOrder[] = [];
      for (const items of finalGroups) {
        const code = genFulfillmentCode(rootCode, [...get().orders, ...created]);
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
            .map((o) => (o.id === id
              ? { ...o, history: [...o.history, { time: now(), action: '拆单', detail: `生成 ${created.length} 张子履约单 ${created.map((c) => c.code).join('、')}` }] }
              : o)),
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
        processStatus: 'self_pending',
        fulfillment: fulfil(cur, { stage: 'pending_accept', arriveTime: nowMin() }),
      }, { action: '选择自营路径', detail: '进入自营履约 · 待安排（在「销售 → 自营履约 → 自营订单」提交供应方案）' });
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
        return { ok: false, msg: `该客户未配置服务商「${supplierName}」的淡茶扣点，请先到「销售 → 客户管理 → 扣点设置」配置` };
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
        return { ok: false, msg: `该客户未配置服务商「${firstSupplier.name}」的淡茶扣点，请先到「销售 → 客户管理 → 扣点设置」配置` };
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
      const childStatus = isAcceptedSelf ? 'processed' as const : 'pending' as const;
      const childPath = isAcceptedSelf ? 'self' as const : order.path;
      const mkFo = (items: ExternalOrderItem[], note: string): ExternalOrder => {
        const seq = get().orders.filter((o) => o.parentCode === rootCode).length + 1;
        const code = genFulfillmentCode(rootCode, get().orders);
        return {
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
      };
      // 拆出部分与剩余部分各生成一张子履约单（母销售单一直存在、状态不变）
      const splitFo = mkFo(valid.map((p) => ({ ...order.items.find((x) => x.productName === p.productName)!, quantity: p.quantity })), '');
      const remainFo = mkFo(remainItems, '（剩余部分）');
      set((s) => ({
        orders: [
          splitFo,
          remainFo,
          ...s.orders.map((o) => (o.id === id
            ? { ...o, dispatchState: 'dispatched' as const, history: [...o.history, { time: now(), action: '拆单', detail: `拆出子履约单 ${splitFo.code}，剩余部分生成子履约单 ${remainFo.code}，均挂本母销售单下` }] }
            : o)),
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
      const childStatus = isAcceptedSelf ? 'processed' as const : 'pending' as const;
      const childPath = isAcceptedSelf ? 'self' as const : order.path;
      const fos: ExternalOrder[] = [];
      for (const g of groups) {
        const seq = get().orders.filter((o) => o.parentCode === (order.parentCode ?? order.code)).length + fos.length + 1;
        const code = genFulfillmentCode(order.parentCode ?? order.code, [...get().orders, ...fos]);
        fos.push({
          ...order,
          id: `eo_${nowTs()}_${seq}_${Math.floor(Math.random() * 1000)}`,
          code,
          parentCode: order.parentCode ?? order.code,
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
          ...s.orders.map((o) => (o.id === id
            ? { ...o, dispatchState: 'dispatched' as const, history: [...o.history, { time: now(), action: `快速拆单（按${modeLabel}）`, detail: `${groups.length} 个分组各生成子履约单 ${fos.map((f) => f.code).join('、')}，均挂本母销售单下` }] }
            : o)),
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

    /* ── 自营执行（销售单自营菜单） ── */
    acceptSelfOrder: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus !== 'self_pending') return { ok: false, msg: '订单不在自营待安排状态' };
      patchOrder(id, {
        processStatus: 'processed',
        path: 'self',
        fulfillment: fulfil(order, { stage: 'accepted', acceptTime: nowMin() }),
      }, { action: '提交供应方案', detail: '自营履约进入执行中（取消接单环节，提交供应方案即视为已接单）' });
      return { ok: true, msg: '自营履约已进入执行中，可继续出库发货' };
    },

    returnToDistribute: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus !== 'self_pending') return { ok: false, msg: '仅自营待安排订单可退回' };
      patchOrder(id, {
        processStatus: 'pending',
        path: undefined,
        sourceTag: 'self_returned',
      }, { action: '自营退回', detail: '退回履约单分发 · 重新进入分发-待处理（来源标注：自营退回）' });
      return { ok: true, msg: '已退回履约单分发（分发-待处理），来源已标注「自营退回」' };
    },

    /* ── 取回（待接单）/ 合作商退回 ── */
    recallPendingOrder: (id, parts) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (!['self_pending', 'distribute_pending'].includes(order.processStatus)) {
        return { ok: false, msg: '仅待接单订单可取回' };
      }
      const src = takebackSourceOf(order);
      const from = order.path === 'self' ? '自营' : (order.partnerName ?? '合作商');
      const validParts = (parts ?? []).filter((p) => p.quantity > 0);

      // 整体取回：履约单编号不变，直接回到分发-待处理；同步清理未发货采购单（取回联动）
      if (validParts.length === 0) {
        patchOrder(id, {
          processStatus: 'pending',
          path: undefined,
          partnerId: undefined,
          partnerName: undefined,
          dachaRateSnapshot: undefined,
          transferSource: undefined,
          transferTime: undefined,
          partnerStatus: undefined,
          distributeMode: undefined,
          fulfillment: undefined,
          sourceTag: src.tag,
        }, { action: src.label, detail: `从${from}整体取回 → 回到履约单分发（履约单编号 ${order.code} 不变）；未发货采购单已同步作废` });
        usePurchaseStore.getState().removeByChild(order.code);
        return { ok: true, msg: `已整体取回，订单进入分发-待处理（来源：${src.label}）` };
      }

      // 部分取回：校验数量
      for (const p of validParts) {
        const it = order.items.find((x) => x.productName === p.productName);
        if (!it) return { ok: false, msg: `商品 ${p.productName} 不在订单内` };
        if (p.quantity > it.quantity) return { ok: false, msg: `${p.productName} 取回数量超出订单数量` };
      }
      const takenTotal = validParts.reduce((s, p) => s + p.quantity, 0);
      const orderQty = order.items.reduce((s, it) => s + it.quantity, 0);
      if (takenTotal >= orderQty) return { ok: false, msg: '取回全部商品请使用「整体取回」' };

      const rootCode = order.parentCode ?? order.code;
      const newCode = genFulfillmentCode(rootCode, get().orders);
      const takenItems = validParts.map((p) => ({
        ...order.items.find((x) => x.productName === p.productName)!,
        quantity: p.quantity,
      }));
      const remainItems = order.items
        .map((it) => {
          const p = validParts.find((x) => x.productName === it.productName);
          return p ? { ...it, quantity: it.quantity - p.quantity } : it;
        })
        .filter((it) => it.quantity > 0);
      const takenText = takenItems.map((i) => `${i.productName}×${i.quantity}`).join('、');

      const recallOrder: ExternalOrder = {
        ...order,
        id: `eo_${nowTs()}_recall`,
        code: newCode,
        parentCode: rootCode,
        items: takenItems,
        totalAmount: takenItems.reduce((s, it) => s + it.price * it.quantity, 0),
        processStatus: 'pending',
        path: undefined,
        partnerId: undefined,
        partnerName: undefined,
        dachaRateSnapshot: undefined,
        transferSource: undefined,
        transferTime: undefined,
        partnerStatus: undefined,
        distributeMode: undefined,
        fulfillment: undefined,
        sourceTag: src.tag,
        reportMatches: undefined,
        compare: undefined,
        selfShipments: undefined,
        selfPo: undefined,
        history: [
          ...order.history,
          { time: now(), action: `${src.label}（部分）`, detail: `从${from}取回 ${takenText} → 生成新履约单 ${newCode}，进入分发-待处理` },
        ],
      };

      patchOrder(id, {
        items: remainItems,
        totalAmount: remainItems.reduce((s, it) => s + it.price * it.quantity, 0),
      }, { action: `${src.label}（部分）`, detail: `取回 ${takenText} → 生成新履约单 ${newCode}；剩余部分沿用原履约单 ${order.code}` });
      set((s) => ({ orders: [recallOrder, ...s.orders] }));
      return { ok: true, msg: `已部分取回（${takenText}），生成新履约单 ${newCode}，剩余部分沿用 ${order.code}` };
    },

    partnerReturnOrder: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus !== 'distribute_pending') return { ok: false, msg: '仅待接单订单可退回' };
      patchOrder(id, {
        processStatus: 'pending',
        path: undefined,
        partnerId: undefined,
        partnerName: undefined,
        dachaRateSnapshot: undefined,
        transferSource: undefined,
        transferTime: undefined,
        partnerStatus: undefined,
        fulfillment: undefined,
      }, { action: '合作商退回', detail: `${order.partnerName ?? '合作商'}主动退回整单 → 进入分发-待处理；未发货采购单已同步作废` });
      /* P11：合作商退回时清理该子单未发货采购单，避免原合作商名下残留待确认 PO */
      usePurchaseStore.getState().removeByChild(order.code);
      return { ok: true, msg: '已退回整单，订单进入分发-待处理' };
    },

    shipSelfOrder: (id, input) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (!(order.processStatus === 'processed' && order.path === 'self')) return { ok: false, msg: '仅自营已接单订单可采购&发货' };
      const shipments = input.shipments.filter((x) => x.items.some((i) => i.qty > 0));
      for (const sh of shipments) {
        if (!sh.logisticsCompany.trim() || !sh.trackingNo.trim()) return { ok: false, msg: `仓库 ${sh.warehouseName} 的快递公司/单号未填写` };
        for (const line of sh.items.filter((i) => i.qty > 0)) {
          const it = order.items.find((x) => x.productId === line.productId);
          if (!it) return { ok: false, msg: `商品 ${line.productName} 不在订单内` };
        }
      }
      // 分仓发货数量不得超出订单数量
      const alloc = new Map<string, number>();
      for (const sh of shipments) for (const line of sh.items.filter((i) => i.qty > 0)) {
        alloc.set(line.productId, (alloc.get(line.productId) ?? 0) + line.qty);
      }
      for (const it of order.items) {
        if ((alloc.get(it.productId) ?? 0) > it.quantity) return { ok: false, msg: `${it.productName} 分仓发货数量超出订单数量` };
      }
      // 以销定采：数量不得低于缺口（可多采，多出部分入库备货）
      const purchase = input.purchase;
      if (purchase && purchase.items.some((x) => x.quantity > 0) && !purchase.supplierId) {
        return { ok: false, msg: '以销定采请选择供应商' };
      }
      if (purchase) {
        for (const line of purchase.items.filter((x) => x.quantity > 0)) {
          const it = order.items.find((x) => x.productId === line.productId);
          if (!it) return { ok: false, msg: `采购商品 ${line.productId} 不在订单内` };
          const gap = it.quantity - (alloc.get(it.productId) ?? 0);
          if (line.quantity < gap) return { ok: false, msg: `${it.productName} 采购数量不得低于缺口 ${gap}` };
        }
      }
      const selfRoot = order.parentCode ?? order.code;
      const shipNos = genShipmentNos(selfRoot, shipments.length);
      const selfShipments = [
        ...(order.selfShipments ?? []),
        ...shipments.map((sh, i) => ({
          id: `ss_${nowTs()}_${i}`,
          packageNo: shipNos[i],
          warehouseId: sh.warehouseId,
          warehouseName: sh.warehouseName,
          logisticsCompany: sh.logisticsCompany.trim(),
          trackingNo: sh.trackingNo.trim(),
          items: sh.items.filter((x) => x.qty > 0).map((x) => ({ productId: x.productId, productName: x.productName, qty: x.qty })),
          status: 'shipped' as const,
          shippedAt: nowMin(),
        })),
      ];
      // 以销定采生成采购单（直发客户 / 入库制）
      let poNote = '';
      if (purchase) {
        const lines = purchase.items.filter((x) => x.quantity > 0);
        if (lines.length > 0) {
          const po = usePurchaseStore.getState().createFromChild({
            child: order,
            source: 'self',
            deliveryMode: purchase.mode,
            itemSubset: lines,
            supplierId: purchase.supplierId,
            supplierName: purchase.supplierName,
            priceMode: 'quote',
            priceOf: (it) => resolveSupplierQuote(purchase.supplierId, it.productId, it.productName).price,
          });
          const excess = lines.reduce((s2, l) => {
            const it = order.items.find((x) => x.productId === l.productId)!;
            return s2 + Math.max(0, l.quantity - (it.quantity - (alloc.get(it.productId) ?? 0)));
          }, 0);
          poNote = ` · 以销定采 ${po.code}（${purchase.supplierName} · ${purchase.mode === 'direct' ? '直发客户' : '入库制'}）`
            + (excess > 0 ? `，超出缺口 ${excess} 件入库备货` : '');
        }
      }
      const shipNote = shipments.map((sh) => `${sh.warehouseName} ${sh.logisticsCompany.trim()} ${sh.trackingNo.trim()}`).join(' + ');
      patchOrder(id, {
        selfShipments,
        selfPo: purchase && purchase.items.some((x) => x.quantity > 0)
          ? { supplierId: purchase.supplierId, supplierName: purchase.supplierName, mode: purchase.mode, purchaseDate: now() }
          : order.selfPo,
        processStatus: 'processed',
        fulfillment: shipments.length > 0
          ? fulfil(order, { stage: 'shipping', shipTime: nowMin() })
          : order.fulfillment,
      }, {
        action: shipments.length > 0 ? '采购&发货（分仓直发）' : '以销定采下单',
        detail: (shipments.length > 0 ? `${shipNote} → 履约运输中` : '缺口全部以销定采，等待采购到货/直发') + poNote,
      });
      return {
        ok: true,
        msg: shipments.length > 0
          ? `已发货（${shipments.length} 个包裹）${poNote || '，履约状态进入运输中'}`
          : poNote ? `已生成采购单${poNote}，采购在途（履约保持已接单）` : '未填写任何发货或采购内容',
      };
    },

    outboundSelf: (id, input) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (!(order.processStatus === 'processed' && order.path === 'self')) return { ok: false, msg: '仅自营已接单订单可出库发货' };
      if (!input.logisticsCompany.trim() || !input.trackingNo.trim()) return { ok: false, msg: '请填写物流公司与单号' };
      // 剩余未发数量（订单数量 − 已有包裹数量）
      const shippedMap = new Map<string, number>();
      for (const sh of order.selfShipments ?? []) for (const it of sh.items) shippedMap.set(it.productId, (shippedMap.get(it.productId) ?? 0) + it.qty);
      const remainItems = order.items
        .map((it) => ({ productId: it.productId, productName: it.productName, qty: it.quantity - (shippedMap.get(it.productId) ?? 0) }))
        .filter((x) => x.qty > 0);
      if (remainItems.length === 0) return { ok: false, msg: '订单商品已全部发出' };
      const rootNo = order.parentCode ?? order.code;
      const shipNo = genShipmentNos(rootNo, 1)[0];
      patchOrder(id, {
        processStatus: 'processed',
        fulfillment: fulfil(order, { stage: 'shipping', shipTime: nowMin() }),
        selfShipments: [
          ...(order.selfShipments ?? []),
          {
            id: `ss_${nowTs()}`,
            packageNo: shipNo,
            warehouseId: 'wh-ind-01',
            warehouseName: '杭州总仓',
            logisticsCompany: input.logisticsCompany.trim(),
            trackingNo: input.trackingNo.trim(),
            items: remainItems,
            status: 'shipped' as const,
            shippedAt: nowMin(),
          },
        ],
      }, { action: '到货出库发货', detail: `杭州总仓出库 ${remainItems.map((x) => `${x.productName}×${x.qty}`).join('、')} · ${input.logisticsCompany.trim()} ${input.trackingNo.trim()} → 履约运输中` });
      return { ok: true, msg: '已出库发货，履约状态进入运输中' };
    },

    deliverSelfShipment: (id, shipmentId) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (!(order.processStatus === 'processed' && order.path === 'self')) return { ok: false, msg: '仅自营已接单订单可推进物流妥投' };
      let shipments = order.selfShipments ?? [];
      let note = '';
      if (shipmentId) {
        const target = shipments.find((x) => x.id === shipmentId);
        if (!target) return { ok: false, msg: '包裹不存在' };
        if (target.status !== 'delivered') note = `包裹 ${target.packageNo}（${target.trackingNo}）物流妥投`;
        shipments = shipments.map((x) => (x.id === shipmentId ? { ...x, status: 'delivered' as const, deliveredAt: nowMin() } : x));
      } else if (shipments.length > 0) {
        note = `${shipments.filter((x) => x.status !== 'delivered').length} 个自营包裹物流全部妥投`;
        shipments = shipments.map((x) => (x.status === 'delivered' ? x : { ...x, status: 'delivered' as const, deliveredAt: nowMin() }));
      }
      // 关联采购单（直发）包裹同步妥投
      let poNote = '';
      const pos = usePurchaseStore.getState().listByChildOrder(id);
      const activePkgs = pos.flatMap((d) => d.packages.filter((x) => x.status !== 'void'));
      if (activePkgs.some((x) => x.status === 'shipped')) {
        pos.forEach((d) => usePurchaseStore.getState().deliverAllByChild(d.childOrderCode));
        poNote = ` · 关联采购单包裹同步妥投 ${activePkgs.filter((x) => x.status === 'shipped').length} 个`;
      }
      const allOwnDelivered = shipments.every((x) => x.status === 'delivered');
      const poAllDelivered = pos.flatMap((d) => d.packages.filter((x) => x.status !== 'void')).every((x) => x.status === 'delivered');
      const hasAnyPackage = shipments.length > 0 || activePkgs.length > 0;
      const done = hasAnyPackage && allOwnDelivered && poAllDelivered;
      patchOrder(id, {
        selfShipments: shipments.length > 0 ? shipments : order.selfShipments,
        fulfillment: done ? fulfil(order, { stage: 'transit', deliverTime: nowMin() }) : order.fulfillment,
      }, { action: done ? '物流妥投' : '物流跟踪', detail: (note || '关联采购单包裹妥投') + poNote + (done ? ' → 履约妥投，待客户确认收货' : '') });
      return { ok: true, msg: done ? '全部包裹已妥投，履约状态进入「妥投」待确认收货' : '已推进物流妥投' };
    },

    confirmReceipt: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '订单已取消，不可确收' };
      const pos = usePurchaseStore.getState().listByChildOrder(id);
      const pkgs = [...(order.selfShipments ?? []), ...pos.flatMap((d) => d.packages.filter((x) => x.status !== 'void'))];
      const stage = order.fulfillment?.stage;
      const allDelivered = pkgs.length > 0 ? pkgs.every((x) => x.status === 'delivered') : stage === 'transit';
      if (!allDelivered && stage !== 'transit') return { ok: false, msg: '订单不在妥投状态（全部包裹妥投后可确收）' };
      patchOrder(id, {
        selfShipments: order.selfShipments?.length
          ? order.selfShipments.map((x) => (x.status === 'delivered' ? { ...x, status: 'confirmed' as const, confirmedAt: nowMin() } : x))
          : order.selfShipments,
        fulfillment: fulfil(order, { stage: 'confirmed', confirmTime: nowMin() }),
      }, { action: '客户确认收货', detail: '管理后台对妥投订单人工/联机确认收货 → 履约已确收（结算请前往财务结算，按发货单可部分结算）' });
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
      // 发货单结算标记：仅已妥投/已确收包裹可结算
      const selfShipments = order.selfShipments?.length
        ? order.selfShipments.map((x) => (
          (!targetNos || targetNos.includes(x.packageNo)) && (x.status === 'delivered' || x.status === 'confirmed')
            ? { ...x, settled: true } : x
        ))
        : order.selfShipments;
      const pkgs = [...(selfShipments ?? []), ...pos.flatMap((d) => d.packages.filter((x) => x.status !== 'void'))];
      /* P6 结算分母 = 已妥投/已确收包裹（未发货包裹不进分母，补发不影响已结算状态） */
      const eligible = pkgs.filter((x) => x.status === 'delivered' || x.status === 'confirmed');
      /* 无发货单的订单走订单级结算；指定发货单但无可结算对象时报错 */
      if (eligible.length === 0 && targetNos) return { ok: false, msg: '暂无已妥投/已确收的发货单可结算' };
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
        detail: `客户回款${targetNos ? `按发货单核销 ${targetNos.length} 张` : eligible.length > 0 ? '（全部已妥投发货单）' : '（订单级，无发货单）'} · 采购单结算由合作商对账单付款核销驱动`,
      });
      if (eligible.length === 0) return { ok: true, msg: '已登记收款（订单级，无发货单）' };
      const settledCount = eligible.filter((x) => x.settled).length;
      return { ok: true, msg: orderSettled ? '已登记收款（全部已妥投发货单）' : `部分收款（${settledCount}/${eligible.length} 张已妥投发货单）` };
    },

    cancelOrder: (id, reason) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (order.processStatus === 'cancelled') return { ok: false, msg: '订单已取消' };
      if (order.fulfillment?.stage === 'confirmed') return { ok: false, msg: '订单已确认收货，不可取消（如需退回请走销售退货）' };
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
    startCompare: (id, floorRule, region) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order) return { ok: false, msg: '订单不存在' };
      if (dachaRateSettingOf(order) === null) {
        return { ok: false, msg: '该客户未配置淡茶扣点，请先到「销售 → 客户管理 → 扣点设置」配置后再发起比单' };
      }
      const minutes = get().settings.compareMinutes;
      const floor = floorAmount(order.totalAmount, floorRule);
      const floorNote = floorRule.type === 'discount'
        ? `报名报价不得低于订单金额的 ${floorRule.value} 折（¥${floor.toLocaleString()}）`
        : `报名报价不得低于 ¥${floor.toLocaleString()}`;
      const hasScope = region && (region.province || region.city || region.district);
      // 比单固定：仅服务商报名 · 扣点模式（采购价 = 比单报价 ×（1 − 淡茶扣点））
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
          quotes: [],
          scored: false,
          region: hasScope ? region : undefined,
          partnerTypes,
          coopMode,
        },
      }, { action: '发起比单', detail: `公开报名 · 仅服务商 · 扣点模式 · ${floorNote} · 评分 = 报价 ${get().settings.compareWeights.quote}0% + 积分 ${get().settings.compareWeights.score}0%${hasScope ? ` · 限 ${[region!.province, region!.city, region!.district].filter(Boolean).join(' ')} 地区合作商` : ''}` });
      return { ok: true, msg: '比单已发起，等待服务商报名' };
    },

    signUpCompare: (id, supplierId, supplierName, amount, itemNames) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order?.compare || order.processStatus !== 'comparing') return { ok: false, msg: '比单已结束' };
      if (order.compare.quotes.some((q) => q.supplierId === supplierId)) return { ok: false, msg: '您已报名过' };
      if (nowTs() > order.compare.deadline) return { ok: false, msg: '报名已截止' };
      const supplier = useSupplierStore.getState().suppliers.find((s) => s.id === supplierId);
      if (!supplier?.types.includes('service')) return { ok: false, msg: '比单仅服务商可报名' };
      if (order.compare.partnerTypes?.length && !order.compare.partnerTypes.some((t) => supplier?.types.includes(t))) {
        return { ok: false, msg: '本单比单仅限指定合作商类型参与' };
      }
      const names = [...new Set(itemNames ?? order.items.map((i) => i.productName))].filter((n) => order.items.some((i) => i.productName === n));
      if (names.length === 0) return { ok: false, msg: '请选择要报名的商品' };
      // 底价按所选商品金额占比折算
      const selBase = order.items.filter((i) => names.includes(i.productName)).reduce((s, i) => s + i.price * i.quantity, 0);
      const floor = Math.round(floorAmount(order.totalAmount, order.compare.floorRule) * (selBase / order.totalAmount));
      if (amount < floor) return { ok: false, msg: `所选商品报价不得低于折算底价 ¥${floor.toLocaleString()}` };
      set((s) => ({
        orders: s.orders.map((o) =>
          o.id === id && o.compare
            ? { ...o, compare: { ...o.compare, quotes: [...o.compare.quotes, { supplierId, supplierName, amount, quoteTime: nowMin(), items: names }] } }
            : o,
        ),
      }));
      return { ok: true, msg: `报名成功（${names.join('、')}）` };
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
        serviceList.find((s) => s.id === q.supplierId)?.types.includes('service'));
      if (validQuotes.length === 0) return { ok: false, msg: '暂无服务商报名，无法评分' };
      if (!force && nowTs() < cmp.deadline) return { ok: false, msg: '报名未截止（可强制定标）' };

      const { quote: wq, score: ws } = get().settings.compareWeights;
      const entries = useScoreStore.getState().entries;
      const summaries = validQuotes.map((q) => getScoreSummary({ entries, supplierId: q.supplierId, supplierName: q.supplierName }));
      const maxTotal = Math.max(...summaries.map((s) => s.total), 1);
      const minQuote = Math.min(...validQuotes.map((q) => q.amount));

      // 评分明细（展示用：报价分 + 积分分）
      const scores: Record<string, { quoteScore: number; scoreScore: number; total: number }> = {};
      for (const q of validQuotes) {
        const summary = summaries.find((s) => s.supplierId === q.supplierId);
        const quoteScore = Math.round((minQuote / q.amount) * 100);
        const scoreScore = Math.round(((summary?.total ?? 60) / maxTotal) * 100);
        const total = Math.round(((quoteScore * wq + scoreScore * ws) / (wq + ws)) * 10) / 10;
        scores[q.supplierId] = { quoteScore, scoreScore, total };
      }

      // 按商品维度定标：各商品在报名该商品的合作商中按积分总分排第 1 者中单
      const itemAwards: Record<string, string> = {};
      const byPartner = new Map<string, { supplierId: string; supplierName: string; items: ExternalOrderItem[] }>();
      const awarded = new Set<string>();
      for (const item of order.items) {
        const candidates = validQuotes
          .filter((q) => (q.items ?? order.items.map((i) => i.productName)).includes(item.productName))
          .map((q) => ({ q, score: summaries.find((s) => s.supplierId === q.supplierId)?.total ?? 60 }))
          .sort((a, b) => b.score - a.score);
        if (candidates.length === 0) continue;
        const winner = candidates[0].q;
        itemAwards[item.productName] = winner.supplierName;
        awarded.add(item.productName);
        const grp = byPartner.get(winner.supplierId) ?? { supplierId: winner.supplierId, supplierName: winner.supplierName, items: [] };
        grp.items.push(item);
        byPartner.set(winner.supplierId, grp);
      }

      // 定标前校验中选服务商的淡茶扣点（未配置不允许定标）
      for (const grp of byPartner.values()) {
        if (dachaRateSettingOf(order, grp.supplierId) === null) {
          return { ok: false, msg: `该客户未配置服务商「${grp.supplierName}」的淡茶扣点，请先到「销售 → 客户管理 → 扣点设置」配置后再定标` };
        }
      }

      // 按中单合作商分拆子订单；未报名商品合并子订单退回分发-待处理（比单未成）
      const rootCode = order.parentCode ?? order.code;
      let seq = get().orders.filter((o) => o.parentCode === rootCode).length;
      const children: ExternalOrder[] = [];
      for (const grp of byPartner.values()) {
        seq += 1;
        children.push(makeSplitChild(order, rootCode, seq, grp.items, {
          processStatus: 'distribute_pending', path: 'distribute', distributeMode: 'compare',
          partnerId: grp.supplierId, partnerName: grp.supplierName,
          transferSource: 'compare', transferTime: now(),
          coopMode: 'service',
          dachaRateSnapshot: dachaRateSettingOf(order, grp.supplierId) ?? undefined,
          fulfillment: { stage: 'pending_accept', arriveTime: nowMin() },
          compare: { ...cmp, scored: true, scores, itemAwards },
        }, '比单定标（按商品·积分优先）', `${grp.items.map((i) => i.productName).join('、')} → ${grp.supplierName}（积分排名第一）· 等待合作商接单`));
      }
      const remain = order.items.filter((i) => !awarded.has(i.productName));
      if (remain.length > 0) {
        seq += 1;
        children.push(makeSplitChild(order, rootCode, seq, remain, {
          processStatus: 'pending', sourceTag: 'compare_failed',
        }, '比单未成退回', `无报名商品（${remain.map((i) => i.productName).join('、')}）形成子订单，重新进入分发-待处理`));
      }
      if (order.parentCode) {
        set((s) => ({ orders: [...children, ...s.orders.filter((o) => o.id !== id)] }));
      } else {
        set((s) => ({
          orders: [
            ...children,
            ...s.orders.map((o) => (o.id === id
              ? { ...o, processStatus: 'pending' as const, history: [...o.history, { time: now(), action: '整单分拆定案完成', detail: `已生成 ${children.length} 张子履约单，均挂本母销售单下` }] }
              : o)),
          ],
        }));
      }
      /* P5：比单评分定标生成的履约单补建应付采购单（直送，按中单价行摊），
         与「直接选定」走 transfer() 自动建单保持一致，确保每张中单履约单都有应付依据 */
      for (const child of children) {
        if (!child.partnerId || !child.partnerName) continue;
        const winQuote = validQuotes.find((q) => q.supplierId === child.partnerId);
        const childTotal = Math.max(1, child.items.reduce((s, i) => s + i.price * i.quantity, 0));
        const rate = dachaRateOf(child, child.partnerId);
        usePurchaseStore.getState().createFromChild({
          child,
          source: 'distribute',
          deliveryMode: 'direct',
          ...(winQuote
            ? {
                priceMode: 'compare' as const,
                priceOf: (it: { productId: string; price: number; quantity: number }) =>
                  compareLinePriceOf(winQuote.amount, childTotal, it.price, it.quantity, rate),
              }
            : {}),
        });
      }
      const winnerNames = [...new Set(Object.values(itemAwards))];
      return { ok: true, msg: winnerNames.length ? `定标完成：${winnerNames.join('、')} 中单（按商品积分排名）` : '定标完成：无商品有报名' };
    },

    awardCompare: (id, supplierId, reason) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order?.compare || order.processStatus !== 'comparing') return { ok: false, msg: '订单不在比单报名中' };
      // 比单仅服务商可中单（品牌商 / 供应商只参与自营采购）
      if (!useSupplierStore.getState().suppliers.find((s) => s.id === supplierId)?.types.includes('service')) {
        return { ok: false, msg: '比单仅服务商可中单' };
      }
      const target = order.compare.quotes.find((q) => q.supplierId === supplierId);
      if (!target) return { ok: false, msg: '该合作商尚未报名' };
      if (dachaRateSettingOf(order, supplierId) === null) {
        return { ok: false, msg: `该客户未配置服务商「${target.supplierName}」的淡茶扣点，请先到「销售 → 客户管理 → 扣点设置」配置后再定标` };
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
    items: o.items.map((it) => ({ productName: it.productName, spec: it.spec, quantity: it.quantity, price: it.price })),
    totalAmount: o.totalAmount,
    deliveryMode: 'direct' as const,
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
    transferKind: o.transferSource ? TRANSFER_KIND_MAP[o.transferSource] : undefined,
    ...over,
  });
  const mine = state.orders.filter((o) => o.partnerId === supplierId && ['distribute_pending', 'processed', 'cancelled'].includes(o.processStatus));
  const mapped = mine.map((o) => {
    // 比单中单的订单（转派待接单、未接单时）直接进入「已接单」；已推进的状态以 partnerStatus 为准
    if (o.transferSource === 'compare' && o.processStatus === 'distribute_pending' && !o.partnerStatus) {
      return base(o, { status: 'accepted' as const });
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
    .map((o) => {
      const myQuote = o.compare!.quotes.find((q) => q.supplierId === supplierId);
      return base(o, {
        status: 'pending' as const,
        transferKind: 'compare' as const,
        compareSigned: !!myQuote,
        compareDeadline: o.compare!.deadline,
        compareFloorNote: o.compare!.floorNote,
        compareQuoteCount: o.compare!.quotes.length,
        compareMyQuote: myQuote?.amount,
      });
    });
  return [...openCompares, ...mapped];
}

/** 合作商系统报价（比单报名默认带出：按品牌折扣计算整单报价） */
export function getPartnerSystemQuote(supplierId: string, items: ExternalOrderItem[]): number {
  const { quoteSettings } = useSupplierStore.getState();
  const products = usePriceStore.getState().products;
  const setting = quoteSettings[supplierId];
  return items.reduce((sum, it) => {
    const brand = products.find((p) => p.id === it.productId)?.brand ?? products.find((p) => p.name === it.productName)?.brand;
    const discount = brand ? setting?.brandDiscounts?.[brand] : undefined;
    return sum + Math.round(it.price * it.quantity * ((discount ?? 100) / 100));
  }, 0);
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

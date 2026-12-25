/**
 * 销售退货 Store（管理后台发起退货，按履约主体分派至合作商工作台或自营工作台处理；三端共享数据源）
 * P6 退货冲减：退款完成时同步冲减客户对账单应收（未办结对账单）；预付客户退款回钱包余额；
 * 退款完成时按关联采购单（合作商单 / 以销定采的自营单）生成采购退货联动记录。
 */
import { create } from 'zustand';
import { useCustomerStore } from './customerStore';
import type { PartnerReturn, PartnerReturnStatus } from '../types';
import { genReturnCode, soRootOf } from '../utils/orderCodes';
import { useSettlementStore } from './settlementStore';
import { usePurchaseStore } from './purchaseStore';
import { teaProducts } from '../data/teaProducts';

const now = () => new Date().toISOString().slice(0, 10);

export interface AddReturnInput {
  handlerType: 'partner' | 'self';
  supplierId: string;
  supplierName: string;
  sourceOrderId?: string;
  sourceOrderCode: string;
  customerName: string;
  customerContact?: { name: string; phone: string };
  reason: string;
  items: { productId?: string; productName: string; spec: string; price: number; quantity: number; orderQty?: number }[];
  refundAmount: number;
  solution: 'refund' | 'exchange';
}

export interface SetReturnStatusExtra {
  returnLogistics?: { company: string; trackingNo: string };
  exchangeLogistics?: { company: string; trackingNo: string };
}

interface ReturnState {
  /** 全部退货单（管理后台全量可见；合作商终端按 supplierId 过滤；自营工作台按 handlerType==='self' 过滤） */
  returns: PartnerReturn[];
  /** 管理后台基于销售单/履约单发起退货（支持部分退货） */
  addReturn: (input: AddReturnInput) => PartnerReturn;
  /** 状态推进：受理 / 拒绝 / 客户寄回 / 确认收货 / 完成处理 */
  setStatus: (id: string, status: PartnerReturnStatus, note?: string, extra?: SetReturnStatusExtra) => void;
  /** 撤回/删除（仅待受理可撤回） */
  removeReturn: (id: string) => void;
}

/**
 * 演示种子：客户、联系人、商品、价格均取客户/合作商/商品主数据；关联订单为销售模块真实种子订单。
 * 覆盖待受理 / 客户已寄回（换货）/ 已收货（退款）/ 完成处理（退款）及自营退货。
 */
const seedReturns: PartnerReturn[] = [
  {
    id: 'rt_seed_1', code: 'XS-2612060001TH01',
    handlerType: 'partner',
    supplierId: '11', supplierName: '杭州云茶供应链管理有限公司',
    sourceOrderId: 'eo7', sourceOrderCode: 'XS-2612060001-LY11', customerName: '华茗堂茶庄',
    customerContact: { name: '张明华', phone: '010-8234****' },
    items: [{ productId: '1', productName: '西湖龙井·明前特级', spec: '50g/罐', price: 452, quantity: 2, orderQty: 20 }],
    reason: '客户反馈茶叶受潮，包装破损（运输挤压）',
    solution: 'refund', refundAmount: 904,
    status: 'pending', applyTime: '2026-12-15',
    history: [
      { time: '2026-12-15', action: '管理后台发起退货', detail: '华茗堂茶庄 · XS-2612060001 · 西湖龙井·明前特级×2（原单 20）→ 推送至杭州云茶供应链管理有限公司' },
    ],
  },
  {
    id: 'rt_seed_2', code: 'XS-2612120001TH01',
    handlerType: 'partner',
    supplierId: '11', supplierName: '杭州云茶供应链管理有限公司',
    sourceOrderId: 'eo3', sourceOrderCode: 'XS-2612120001-LY11', customerName: '国网采购中心',
    customerContact: { name: '赵经理', phone: '130****2011' },
    items: [{ productId: '36', productName: '雨花茶·特级', spec: '100g/罐', price: 268, quantity: 5, orderQty: 30 }],
    reason: '口味不符，客户希望换货为同价位其他茶品',
    solution: 'exchange', refundAmount: 1340,
    status: 'shipped', applyTime: '2026-12-16', acceptTime: '2026-12-16',
    returnLogistics: { company: '顺丰速运', trackingNo: 'SF139088231102' },
    history: [
      { time: '2026-12-16', action: '管理后台发起退货', detail: '国网采购中心 · XS-2612120001 · 雨花茶·特级×5 → 推送至杭州云茶供应链管理有限公司' },
      { time: '2026-12-16', action: '已受理', detail: '换货处理 · 通知客户寄回原商品' },
      { time: '2026-12-17', action: '客户已寄回', detail: '顺丰速运 SF139088231102' },
    ],
  },
  {
    id: 'rt_seed_3', code: 'XS-2612060001TH02',
    handlerType: 'partner',
    supplierId: '11', supplierName: '杭州云茶供应链管理有限公司',
    sourceOrderId: 'eo7', sourceOrderCode: 'XS-2612060001-LY11', customerName: '华茗堂茶庄',
    customerContact: { name: '张明华', phone: '010-8234****' },
    items: [{ productId: '1', productName: '西湖龙井·明前特级', spec: '50g/罐', price: 452, quantity: 1, orderQty: 20 }],
    reason: '临期商品，客户拒收',
    solution: 'refund', refundAmount: 452,
    status: 'received', applyTime: '2026-12-17', acceptTime: '2026-12-17',
    returnLogistics: { company: '德邦物流', trackingNo: 'DB672011092231' },
    history: [
      { time: '2026-12-17', action: '管理后台发起退货', detail: '华茗堂茶庄 · XS-2612060001 · 西湖龙井·明前特级×1 → 推送至杭州云茶供应链管理有限公司' },
      { time: '2026-12-17', action: '已受理', detail: '退款处理 · 待收货确认' },
      { time: '2026-12-17', action: '客户已寄回', detail: '德邦物流 DB672011092231' },
      { time: '2026-12-17', action: '已收货', detail: '质检确认：包装完好，商品未拆封 · 待退款' },
    ],
  },
  {
    id: 'rt_seed_4', code: 'XS-2612120001TH02',
    handlerType: 'partner',
    supplierId: '11', supplierName: '杭州云茶供应链管理有限公司',
    sourceOrderId: 'eo3', sourceOrderCode: 'XS-2612120001-LY11', customerName: '国网采购中心',
    customerContact: { name: '赵经理', phone: '130****2011' },
    items: [{ productId: '36', productName: '雨花茶·特级', spec: '100g/罐', price: 268, quantity: 2, orderQty: 30 }],
    reason: '客户反馈两罐受潮，申请退款',
    solution: 'refund', refundAmount: 536,
    status: 'completed', applyTime: '2026-12-15', acceptTime: '2026-12-16', finishTime: '2026-12-17',
    history: [
      { time: '2026-12-15', action: '管理后台发起退货', detail: '国网采购中心 · XS-2612120001 · 雨花茶·特级×2 → 推送至杭州云茶供应链管理有限公司' },
      { time: '2026-12-16', action: '已受理', detail: '退款处理' },
      { time: '2026-12-16', action: '已收货', detail: '质检通过' },
      { time: '2026-12-17', action: '完成处理', detail: '退款完成 ¥536' },
    ],
  },
  /** 自营退货种子：关联真实自营订单 eo4（XS-2612100001 · 浦发银行 · 已确收），部分退货 1 / 10 罐 */
  {
    id: 'rt_seed_self_1', code: 'XS-2612100001TH01',
    handlerType: 'self',
    supplierId: 'self', supplierName: '淡茶半盏（自营）',
    sourceOrderId: 'eo4', sourceOrderCode: 'XS-2612100001-LY11', customerName: '浦发银行',
    customerContact: { name: '赵经理', phone: '021-6123****' },
    items: [{ productId: '13', productName: '白毫银针·特级', spec: '50g/罐', price: 787, quantity: 1, orderQty: 10 }],
    reason: '礼盒外罐压痕，客户申请退回 1 罐退款',
    solution: 'refund', refundAmount: 787,
    status: 'pending', applyTime: '2026-12-15',
    history: [
      { time: '2026-12-15', action: '管理后台发起退货', detail: '浦发银行 · XS-2612100001 · 白毫银针·特级×1（原单 10）→ 推送至自营工作台' },
    ],
  },
  /** 自营退货种子：关联自营订单 eo_self_returned_1（XS-2612200001 · 华茗堂茶庄 · 已确收），已完成退款 */
  {
    id: 'rt_seed_self_2', code: 'XS-2612200001TH01',
    handlerType: 'self',
    supplierId: 'self', supplierName: '淡茶半盏（自营）',
    sourceOrderId: 'eo_self_returned_1', sourceOrderCode: 'XS-2612200001-LY11', customerName: '华茗堂茶庄',
    customerContact: { name: '张明华', phone: '010-8234****' },
    items: [{ productId: '1', productName: '西湖龙井·明前特级', spec: '50g/罐', price: 452, quantity: 1, orderQty: 20 }],
    reason: '客户反馈 1 罐包装压损，申请部分退货',
    solution: 'refund', refundAmount: 452,
    status: 'completed', applyTime: '2026-12-21', acceptTime: '2026-12-21', finishTime: '2026-12-21',
    history: [
      { time: '2026-12-21', action: '管理后台发起退货', detail: '华茗堂茶庄 · XS-2612200001 · 西湖龙井·明前特级×1（原单 20）→ 推送至自营工作台' },
      { time: '2026-12-21', action: '已受理', detail: '退款处理' },
      { time: '2026-12-21', action: '已收货', detail: '质检通过' },
      { time: '2026-12-21', action: '完成处理', detail: '退款完成 ¥452' },
    ],
  },
];

export const useReturnStore = create<ReturnState>((set, get) => ({
  returns: seedReturns,

  addReturn: (input) => {
    const { returns } = get();
    const summary = input.items.map((it) => `${it.productName}×${it.quantity}`).join('、');
    const targetLabel = input.handlerType === 'self' ? '销售 → 自营履约' : input.supplierName;
    const item: PartnerReturn = {
      id: `rt_${Date.now()}`,
      code: genReturnCode(input.sourceOrderCode, returns.map((r) => r.code)),
      ...input,
      status: 'pending',
      applyTime: now(),
      history: [{
        time: now(),
        action: '管理后台发起退货',
        detail: `${input.customerName} · ${input.sourceOrderCode} · ${summary} → 推送至${targetLabel}`,
      }],
    };
    set({ returns: [item, ...returns] });
    return item;
  },

  setStatus: (id, status, note, extra) => {
    const target = get().returns.find((r) => r.id === id);
    set({
      returns: get().returns.map((r) => {
        if (r.id !== id) return r;
        const actionLabels: Record<PartnerReturnStatus, string> = {
          pending: '待受理', accepted: '已受理', rejected: '已拒绝',
          shipped: '客户已寄回', received: '已收货', completed: '完成处理',
        };
        return {
          ...r,
          status,
          returnLogistics: extra?.returnLogistics ?? r.returnLogistics,
          exchangeLogistics: extra?.exchangeLogistics ?? r.exchangeLogistics,
          acceptTime: status === 'accepted' ? now() : r.acceptTime,
          finishTime: status === 'completed' || status === 'rejected' ? now() : r.finishTime,
          history: [...r.history, { time: now(), action: actionLabels[status], detail: note }],
        };
      }),
    });
    /* P6 退货冲减（仅退款类退货）：客户对账单应收冲减；预付客户退款回钱包余额 */
    if (target && status === 'completed' && target.solution === 'refund') {
      const settle = useSettlementStore.getState();
      const root = soRootOf(target.sourceOrderCode);
      const stmt = settle.salesStatements.find((s) => s.lines.some(
        (l) => l.orderCode === target.sourceOrderCode || l.orderCode === root,
      ));
      if (stmt && stmt.status !== 'closed') {
        settle.adjustSalesStatement(stmt.id, {
          amount: Math.min(target.refundAmount, stmt.amount),
          reason: `退货退款（${target.code} · ${target.customerName}）`,
          refCode: target.code,
        });
      }
      // 办结后退货提醒——结算单已办结时退货，标记退款 / 红冲待处理
      if (stmt && stmt.status === 'closed') {
        settle.markClosedStatementReturn(stmt.id, `退货退款（${target.code} · ${target.customerName}）· 退款 ¥${target.refundAmount.toLocaleString()} 待处理`);
      }
      // 预付客户（档案结算方式=预付）退款回钱包余额
      const isPrepaid = useCustomerStore.getState().customers.find((c) => c.name === target.customerName)?.settlementMethod === '预付';
      if (isPrepaid) settle.walletRefund(target.customerName, target.refundAmount, target.code, `退货退款回钱包（${target.code}）`);

      /* 采购联动：按履约单号 / 母单号定位关联采购单（合作商单、以销定采的自营单均可定位），登记采购退货联动记录 */
      const po = usePurchaseStore.getState().docs.find((d) => d.childOrderCode === target.sourceOrderCode || d.motherCode === soRootOf(target.sourceOrderCode));
      if (po) {
        set({
          returns: get().returns.map((r) => (r.id === id
            ? { ...r, purchaseLinkage: { poCode: po.code, supplierName: po.supplierName, amount: target.refundAmount, date: now() } }
            : r)),
        });
        // 销售退货联动：自动生成一张待确认的采购退货单（冲减应付）
        usePurchaseStore.getState().createReturn({
          docId: po.id,
          source: 'sales_return',
          items: target.items.map((it) => ({
            productId: it.productId ?? teaProducts.find((p) => p.name === it.productName)?.id ?? it.productName,
            qty: it.quantity,
          })),
          reason: `销售退货联动：${target.customerName} · ${target.reason}`,
          scheme: 'refund',
          operator: '系统联动',
        });
      }
    }
    /* 换货完成：同样生成采购退货单（换货），由采购员确认后通知供货方换货 */
    if (target && status === 'completed' && target.solution === 'exchange') {
      const po = usePurchaseStore.getState().docs.find((d) => d.childOrderCode === target.sourceOrderCode || d.motherCode === soRootOf(target.sourceOrderCode));
      if (po) {
        usePurchaseStore.getState().createReturn({
          docId: po.id, source: 'sales_return', scheme: 'replace',
          items: target.items.map((it) => ({ productId: it.productId ?? teaProducts.find((p) => p.name === it.productName)?.id ?? it.productName, qty: it.quantity })),
          reason: `销售换货联动：${target.customerName} · ${target.reason}`, operator: '系统联动',
        });
      }
    }
  },

  removeReturn: (id) => set({ returns: get().returns.filter((r) => r.id !== id) }),
}));

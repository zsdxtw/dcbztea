/**
 * 采购取价工具（《采购及仓储模块需求设计说明书》2.11）
 *
 * 唯一取价来源：合作商报价（supplierStore.quoteSettings）
 *  单独报价 > 单独折扣 > 品牌统一折扣 > 市场价
 * 转派（指定 / 比单 / 报备）仅服务商承接：
 *  服务商扣点模式 = 销售实价 ×（1 − 淡茶扣点），淡茶扣点 = 服务商淡茶扣点 + 平台扣点
 *  服务商差价模式 = 转派时手工输入
 *  比单 = 比单报价（向服务商的采购价 / 结算价即报价，不再乘扣点）
 *  比单淡茶利润 = 销售单价 ×（1 − 平台扣点）− 报价（直接销售平台扣点按 0 计）
 *  报备 = 销售实价 ×（1 − 淡茶扣点）
 * 品牌商 / 供应商只用于自营采购入库、采购直发，取报价规则见上。
 * 取消「销售实价 × 55%」兜底。
 */
import { teaProducts } from '../data/teaProducts';
import { useSupplierStore } from '../stores/supplierStore';
import { customerByRef, dachaRateSettingOfCustomer, orderPlatformRate } from '../stores/customerStore';
import type { ExternalOrder } from '../types';

/** 报价来源：单独报价 / 单独折扣 / 品牌折扣 / 市场价（未报价） */
export type QuoteSource = 'price' | 'discount' | 'brand' | 'market';

export interface ResolvedQuote {
  price: number;
  source: QuoteSource;
  /** 该商品是否被合作商标记为供货（缺省视为未维护） */
  supplied: boolean;
}

/** 商品档案兜底（ID 对不上时按名称匹配） */
export function findProduct(productId: string, productName?: string) {
  return teaProducts.find((p) => p.id === productId)
    ?? (productName ? teaProducts.find((p) => p.name === productName) : undefined);
}

/**
 * 解析某合作商对某商品的采购报价
 * 规则：单独报价 > 单独折扣 > 品牌统一折扣 > 市场价
 */
export function resolveSupplierQuote(supplierId: string, productId: string, productName?: string): ResolvedQuote {
  const product = findProduct(productId, productName);
  const marketPrice = product?.marketPrice ?? 0;
  const brand = product?.brand ?? '';
  const setting = useSupplierStore.getState().quoteSettings[supplierId];
  const ov = setting?.productOverrides?.[productId];
  if (ov?.type === 'price') return { price: Math.round(ov.value), source: 'price', supplied: true };
  if (ov?.type === 'discount') return { price: Math.round(marketPrice * ov.value) / 100, source: 'discount', supplied: true };
  const bd = setting?.brandDiscounts?.[brand];
  if (bd) return { price: Math.round(marketPrice * bd) / 100, source: 'brand', supplied: true };
  return { price: marketPrice, source: 'market', supplied: setting?.supplyProducts?.[productId] !== false };
}

/**
 * 淡茶扣点生效值（%）= 服务商覆盖 / 客户默认 + 平台扣点（经平台销售才加平台扣点）
 * - 订单已固化 dachaRateSnapshot 时优先取快照
 * - 未配置淡茶扣点返回 null（0 为有效值）
 */
export function dachaRateSettingOf(
  order: Pick<ExternalOrder, 'customerCode' | 'customerName' | 'salesPath' | 'platformCustomerId' | 'platformRateSnapshot' | 'dachaRateSnapshot' | 'partnerId'>,
  supplierId?: string,
): number | null {
  // 快照只对当前承接服务商生效；取回后重新选择其他服务商时按档案现值
  if (typeof order.dachaRateSnapshot === 'number' && (!supplierId || supplierId === order.partnerId)) {
    return order.dachaRateSnapshot;
  }
  const customer = customerByRef(order.customerCode, order.customerName);
  const base = dachaRateSettingOfCustomer(customer, supplierId);
  if (base === null) return null;
  const platform = orderPlatformRate(order);
  return Math.max(0, Math.min(100, base + platform));
}

/** 淡茶扣点（%）：未配置按 0 参与计算；是否已配置请用 dachaRateSettingOf 判断 */
export function dachaRateOf(
  order: Pick<ExternalOrder, 'customerCode' | 'customerName' | 'salesPath' | 'platformCustomerId' | 'platformRateSnapshot' | 'dachaRateSnapshot' | 'partnerId'>,
  supplierId?: string,
): number {
  return dachaRateSettingOf(order, supplierId) ?? 0;
}

/** 扣点模式采购单价 = 销售实价 ×（1 − 淡茶扣点/100） */
export function commissionPriceOf(salesPrice: number, rate: number): number {
  return Math.round(salesPrice * (1 - rate / 100));
}

/**
 * 比单采购/结算单价：有逐商品报名单价时直接取报名单价（= 报价）；
 * 仅整单报价的历史数据按商品行金额占比分摊为单价。比单路径不再扣减扣点。
 */
export function compareLinePriceOf(
  quoteAmount: number,
  orderTotal: number,
  linePrice: number,
  lineQty: number,
): number {
  const total = Math.max(1, orderTotal);
  const lineAmount = linePrice * Math.max(1, lineQty);
  const allocated = (quoteAmount * lineAmount) / total;
  return Math.round(allocated / Math.max(1, lineQty));
}

/** 比单淡茶利润（整行）= 销售单价 ×（1 − 平台扣点/100 − 报价单价）× 数量；直接销售时平台扣点按 0 计 */
export function compareProfitOf(
  saleUnit: number,
  platformRate: number,
  quoteUnit: number,
  qty: number,
): number {
  return Math.round((saleUnit * (1 - platformRate / 100) - quoteUnit) * Math.max(1, qty));
}

/** 淡茶利润（扣点模式/指定、报备）= 淡茶扣点 × 销售实价；比单另算差价部分 */
export function profitOfCommission(salesAmount: number, dachaRate: number): number {
  return Math.round((salesAmount * dachaRate) / 100);
}

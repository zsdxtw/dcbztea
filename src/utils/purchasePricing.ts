/**
 * 采购取价工具（《采购与仓储重塑设计方案》5.3）
 *
 * 唯一取价来源：合作商报价（supplierStore.quoteSettings）
 *  单独报价 > 单独折扣 > 品牌统一折扣 > 市场价
 * 转派（指定 / 比单 / 报备）仅服务商承接：
 *  服务商扣点模式 = 销售实价 ×（1 − 淡茶扣点），淡茶扣点 = 客户扣点 + 平台扣点
 *  服务商差价模式 = 转派时手工输入
 *  比单 = 比单报价 ×（1 − 淡茶扣点）
 *  报备 = 销售实价 ×（1 − 淡茶扣点）
 * 品牌商 / 供应商只用于自营采购入库、采购直发，取报价规则见上。
 * 取消「销售实价 × 55%」兜底。
 */
import { teaProducts } from '../data/teaProducts';
import { useSupplierStore } from '../stores/supplierStore';
import { customerRateOf, orderPlatformRate } from '../stores/customerStore';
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
 * 淡茶扣点（%）= 客户扣点 + 平台扣点（经平台销售才加平台扣点）
 * 平台扣点优先取订单下单快照，旧数据回退客户档案现值。
 */
export function dachaRateOf(order: Pick<ExternalOrder, 'customerCode' | 'customerName' | 'salesPath' | 'platformCustomerId' | 'platformRateSnapshot'>): number {
  const customer = customerRateOf(order.customerCode, order.customerName);
  const platform = orderPlatformRate(order);
  return Math.max(0, Math.min(100, customer + platform));
}

/** 扣点模式采购单价 = 销售实价 ×（1 − 淡茶扣点/100） */
export function commissionPriceOf(salesPrice: number, rate: number): number {
  return Math.round(salesPrice * (1 - rate / 100));
}

/**
 * 比单采购单价：先把整单比单报价按商品行金额占比分摊，再扣淡茶扣点
 * 采购价 = 比单报价 ×（1 − 淡茶扣点）
 */
export function compareLinePriceOf(
  quoteAmount: number,
  orderTotal: number,
  linePrice: number,
  lineQty: number,
  rate: number,
): number {
  const total = Math.max(1, orderTotal);
  const lineAmount = linePrice * Math.max(1, lineQty);
  const allocated = (quoteAmount * lineAmount) / total;
  return Math.round((allocated / Math.max(1, lineQty)) * (1 - rate / 100));
}

/** 淡茶利润（扣点模式/指定、报备）= 客户扣点 × 销售实价；比单另算差价部分 */
export function profitOfCommission(salesAmount: number, customerRate: number): number {
  return Math.round((salesAmount * customerRate) / 100);
}

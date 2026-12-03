/**
 * 规格展示：商品列表统一展示「规格（每箱数量 + 包装单位/箱）」。
 * 例：50g/罐（48罐/箱）。箱规缺失时退回原规格。
 */
import { teaProducts } from '../data/teaProducts';

export function specWithBox(
  p: { spec?: string; packageUnit?: string; perBoxSpec?: { quantity?: number } } | undefined,
  fallback = '',
): string {
  const spec = p?.spec || fallback;
  if (!spec) return '';
  const qty = p?.perBoxSpec?.quantity ?? 0;
  return qty > 0 && p?.packageUnit ? `${spec}（${qty}${p.packageUnit}/箱）` : spec;
}

/** 按商品 ID 取带箱规的规格；找不到商品时退回传入的规格快照 */
export function specOfProduct(productId: string | undefined, fallback = ''): string {
  if (!productId) return fallback;
  const p = teaProducts.find((x) => x.id === productId);
  return p ? specWithBox(p, fallback) : fallback;
}

/** 按商品名称取带箱规的规格（历史数据无商品 ID 时使用） */
export function specOfProductName(productName: string | undefined, fallback = ''): string {
  if (!productName) return fallback;
  const p = teaProducts.find((x) => x.name === productName);
  return p ? specWithBox(p, fallback) : fallback;
}

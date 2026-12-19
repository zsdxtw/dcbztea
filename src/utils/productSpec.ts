/**
 * 规格展示：商品列表统一展示「规格（每箱数量 + 包装单位/箱）」。
 * 例：50g/罐（48罐/箱）。箱规缺失时退回原规格。
 */
import { teaProducts, nonTeaDemoProducts } from '../data/teaProducts';

const allProducts = [...teaProducts, ...nonTeaDemoProducts];

/** 展示商品名称：统一在商品名称前加 [品牌名]（商品一级菜单页面除外） */
export function productDisplayName(name: string | undefined, productId?: string): string {
  if (!name) return '';
  if (/^\[[^\]]+\]/.test(name)) return name;
  const p = (productId ? allProducts.find((x) => x.id === productId) : undefined)
    || allProducts.find((x) => x.name === name);
  return p?.brand ? `[${p.brand}]${name}` : name;
}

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

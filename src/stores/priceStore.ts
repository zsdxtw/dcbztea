import { create } from 'zustand';
import { useCustomerStore } from './customerStore';
import type { TeaProduct, PurchasePriceRule } from '../types';
import { teaProducts, nonTeaDemoProducts } from '../data/teaProducts';
import { purchasePriceRules, salesQuotationRules, calcPlatformNetPrice, type SalesQuotationRule } from '../data/prices';

/**
 * 客户销售报价（销售报（调）价维护，按「商品 + 客户」维度）
 * 取值优先级：单品价格 > 品牌整体折扣（市场价×折扣%）> 未配置。
 * 经平台客户：每个所经平台分别设报价方式（跟随品牌折扣 / 单独折扣 / 单独报价）与平台 SKU；
 * 平台扣点单独用于计算销平台实价，不在平台报价里直接扣减。
 */

/** 经平台报价方式：none=跟随品牌折扣 / discount=单独折扣（市场价×折扣%）/ price=单独报价 */
export type PlatformQuoteMode = 'none' | 'discount' | 'price';

/** 经平台报价（未设置方式时按 price / discount 是否存在兼容旧数据；都没有则跟随品牌折扣） */
export interface CustomerPlatformQuote {
  platformId: string;
  /** 报价方式；缺省时按 price / discount 是否存在兼容 */
  mode?: PlatformQuoteMode;
  /** 平台单独折扣（百分比，按市场价计算） */
  discount?: number;
  /** 平台单独报价（手动设置） */
  price?: number;
  /** 平台 SKU */
  sku: string;
}
/** 单个商品的客户报价（price 缺省 = 按品牌整体折扣计算） */
export interface CustomerProductQuote {
  productId: string;
  /** 单品报价（覆盖单独折扣与品牌折扣；缺省=按单独折扣/品牌折扣） */
  price?: number;
  /** 单品单独折扣（百分比，覆盖品牌整体折扣；与单品报价互斥） */
  discount?: number;
  /** 是否报品（报给该客户可下单；缺省=是；否=合作商终端客户菜单不展示该商品） */
  reported?: boolean;
  /** 经平台客户的各平台报价与 SKU（仅经平台客户有内容；平台 SKU 即客户侧商品编号） */
  platformQuotes: CustomerPlatformQuote[];
  /** 客户侧商品编号（直接销售：客户自采系统中的商品编号，非必输） */
  directCode?: string;
}
/** 单个客户的报价配置 */
export interface CustomerQuoteConfig {
  /** 品牌整体折扣（百分比，如 90 = 市场价的 90%） */
  brandDiscounts: Record<string, number>;
  products: Record<string, CustomerProductQuote>;
}
/** customerId / platformId → 报价配置 */
export type CustomerQuoteMap = Record<string, CustomerQuoteConfig>;

/** 客户×商品 维度库存（报品报（调）价按客户设置，不联动商品全局库存） */
export interface CustomerProductStock {
  /** 可售库存 */
  stock: number;
  /** 预占数量 */
  reserved: number;
  /** 已售数量 */
  sold: number;
}

/** 客户×商品 库存缺省值（按 key 确定性派生，未手动设置时的展示值） */
export function defaultCustomerStock(key: string): CustomerProductStock {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return { stock: 20 + (h % 180), reserved: h % 12, sold: 5 + (h % 60) };
}

/** 读取客户×商品库存（未手动设置过时返回确定性缺省值） */
export function getCustomerStock(map: Record<string, number>, customerId: string, productId: string): CustomerProductStock {
  const key = `${customerId}:${productId}`;
  const d = defaultCustomerStock(key);
  return { stock: map[key] ?? d.stock, reserved: d.reserved, sold: d.sold };
}

/** 客户报价配置（缺省空配置） */
export function getQuoteConfig(map: CustomerQuoteMap, customerId: string): CustomerQuoteConfig {
  return map[customerId] ?? { brandDiscounts: {}, products: {} };
}

/** 有效销售报价：单品价格 > 品牌折扣（市场价×折扣%）> 未配置 */
export function effectiveCustomerQuote(
  map: CustomerQuoteMap, customerId: string, productId: string, products: { id: string; brand: string; marketPrice: number }[],
): number | undefined {
  const cfg = map[customerId];
  const q = cfg?.products[productId];
  const p = products.find((x) => x.id === productId);
  if (!p) return undefined;
  if (q?.price !== undefined) return q.price;
  if (q?.discount !== undefined) return Math.round(p.marketPrice * q.discount) / 100;
  const discount = cfg?.brandDiscounts[p.brand];
  if (discount !== undefined) return Math.round(p.marketPrice * discount) / 100;
  return undefined;
}

/**
 * 有效经平台报价：
 * - 单独报价：取平台报价
 * - 单独折扣：市场价 × 折扣%
 * - 跟随品牌折扣（默认）：市场价 × 该商品所属品牌的统一折扣；品牌未设折扣则无报价
 * 平台扣点不在这里扣减，按价格体系规则单独计算销平台实价。
 */
export function effectivePlatformQuote(
  map: CustomerQuoteMap, customerId: string, productId: string, platformId: string,
  products: { id: string; brand: string; marketPrice: number }[],
): number | undefined {
  const pq = map[customerId]?.products[productId]?.platformQuotes.find((x) => x.platformId === platformId);
  const p = products.find((x) => x.id === productId);
  if (!p) return undefined;
  const mode: PlatformQuoteMode = pq?.mode ?? (pq?.price !== undefined ? 'price' : pq?.discount !== undefined ? 'discount' : 'none');
  if (mode === 'price' && pq?.price !== undefined) return pq.price;
  if (mode === 'discount' && pq && pq.discount !== undefined) return Math.round(p.marketPrice * pq.discount) / 100;
  const brandDiscount = map[customerId]?.brandDiscounts[p.brand];
  if (brandDiscount !== undefined) return Math.round(p.marketPrice * brandDiscount) / 100;
  return undefined;
}

/**
 * 价格体系共享数据源
 * 基准价（市场价/天猫价/京东价/销售价）→ 商品档案（商品管理维护）
 * 采购价（商品+供应商）→ 采购报（调）价维护
 * 销售报价（商品+客户）→ 销售报（调）价维护
 * 价格管理页调价后通过本 store 联动更新以上数据来源
 */
interface PriceStore {
  /** 商品档案（含基准价） */
  products: TeaProduct[];
  /** 采购价规则（商品+供应商） */
  purchaseRules: PurchasePriceRule[];
  /** 销售报价规则（商品+客户） */
  salesQuotations: SalesQuotationRule[];
  /** 客户商品报价配置（客户 → 商品 → 报价/平台报价） */
  customerQuotes: CustomerQuoteMap;
  /** 客户×商品 库存覆盖值（键=customerId:productId；未设置的键用 defaultCustomerStock 派生展示） */
  customerStock: Record<string, number>;

  /** 客户×商品：调整可售量（增加 delta>0 / 减少 delta<0；减少后不得低于 0） */
  adjustCustomerStock: (customerId: string, productId: string, delta: number) => { ok: boolean; msg: string };

  /** 新增商品（商品管理新增时调用） */
  addProduct: (p: TeaProduct) => void;
  /** 批量删除商品 */
  deleteProducts: (ids: string[]) => void;
  /** 更新商品档案字段 */
  updateProduct: (id: string, patch: Partial<TeaProduct>) => void;
  /** 调整商品基准价（价格管理联动商品管理；同步冗余字段） */
  updateProductPrices: (id: string, patch: { marketPrice?: number; tmallPrice?: number; jdPrice?: number; salesPrice?: number }) => void;
  /** 调整采购价（价格管理联动采购报（调）价） */
  updatePurchaseRulePrice: (ruleId: string, price: number) => void;
  /** 调整销售报价（价格管理联动销售报（调）价） */
  updateSalesQuotationPrice: (ruleId: string, price: number) => void;

  /** 客户报价：为该客户配置商品（生成平台报价骨架，报价默认按品牌折扣） */
  addCustomerQuoteProduct: (customerId: string, productId: string) => void;
  /** 客户报价：移除已配置商品 */
  removeCustomerQuoteProduct: (customerId: string, productId: string) => void;
  /** 客户报价：设置单品价格（undefined=清除单品价，回到品牌折扣） */
  setCustomerProductPrice: (customerId: string, productId: string, price: number | undefined) => void;
  /** 客户报价：单品单独折扣/单独报价（patch null=清除单品覆盖，回退品牌折扣；与平台报价子表并存） */
  setCustomerProductOverride: (customerId: string, productId: string, patch: { price?: number; discount?: number } | null) => void;
  /** 客户报价：设置单品是否报品（是=合作商终端客户菜单可见可下单） */
  setCustomerProductReported: (customerId: string, productId: string, reported: boolean) => void;
  /** 客户报价：设置品牌整体折扣（null=删除该品牌折扣） */
  setBrandDiscount: (customerId: string, brand: string, discount: number | null) => void;
  /** 客户报价：设置平台报价方式/折扣/报价与平台 SKU（mode=none 时清除折扣与报价，回到跟随品牌折扣） */
  setCustomerPlatformQuote: (
    customerId: string, productId: string, platformId: string,
    patch: { mode?: PlatformQuoteMode; discount?: number; price?: number; sku?: string },
  ) => void;
  /** 客户报价：设置客户侧商品编号（直接销售，客户自采系统的商品编号；非必输） */
  setCustomerDirectCode: (customerId: string, productId: string, code: string) => void;
}

/** 初始客户报价种子（不经平台 / 经平台 / 品牌折扣三类示例） */
function seedCustomerQuotes(): CustomerQuoteMap {
  const byId = new Map(useCustomerStore.getState().customers.map((c) => [c.id, c]));
  const platformSkeleton = (customerId: string): CustomerPlatformQuote[] => {
    const c = byId.get(customerId);
    return Object.entries(c?.platformDeductions ?? {})
      .filter(([, setting]) => setting.enabled)
      .map(([pid]) => ({ platformId: pid, sku: '' }));
  };
  return {
    // 华茗堂茶庄：不经平台，单品价格示例
    c1: { brandDiscounts: {}, products: {
      '1': { productId: '1', price: 428, platformQuotes: [] },
      '2': { productId: '2', price: 298, platformQuotes: [] },
    } },
    // 浦发银行：经京东慧采（扣8%），品牌折扣 + 单品覆盖示例
    c6: { brandDiscounts: { 西湖牌: 90 }, products: {
      '1': { productId: '1', price: 436, platformQuotes: platformSkeleton('c6') },
    } },
    // 交通银行：经史泰博（扣6%）+得力（扣5%），双平台示例
    c7: { brandDiscounts: {}, products: {
      '7': { productId: '7', price: 988, platformQuotes: platformSkeleton('c7') },
    } },
  };
}

export const usePriceStore = create<PriceStore>((set, get) => ({
  products: [...teaProducts, ...nonTeaDemoProducts],
  purchaseRules: purchasePriceRules,
  salesQuotations: salesQuotationRules,
  customerQuotes: seedCustomerQuotes(),
  customerStock: {},

  /** 客户×商品：调整可售量（该客户的独立可售量，不联动商品全局库存） */
  adjustCustomerStock: (customerId, productId, delta) => {
    const key = `${customerId}:${productId}`;
    const current = getCustomerStock(get().customerStock, customerId, productId).stock;
    const next = current + delta;
    if (next < 0) return { ok: false, msg: `减少后可售量不能低于 0（当前可售量 ${current}）` };
    set((s) => ({ customerStock: { ...s.customerStock, [key]: next } }));
    return { ok: true, msg: `可售量已${delta >= 0 ? '增加' : '减少'} ${Math.abs(delta)}（${current} → ${next}）` };
  },

  addProduct: (p) => set((s) => ({ products: [...s.products, p] })),

  deleteProducts: (ids) => set((s) => ({ products: s.products.filter((p) => !ids.includes(p.id)) })),

  updateProduct: (id, patch) => set((s) => ({
    products: s.products.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    // 下架联动：商品在商品管理中设置为下架后，所有客户该商品是否报品均改为否
    ...(patch.shelfStatus === 'off' ? {
      customerQuotes: Object.fromEntries(Object.entries(s.customerQuotes).map(([cid, cfg]) => [
        cid,
        cfg.products[id]
          ? { ...cfg, products: { ...cfg.products, [id]: { ...cfg.products[id], reported: false } } }
          : cfg,
      ])),
    } : {}),
  })),

  updateProductPrices: (id, patch) => set((s) => {
    const products = s.products.map((p) => (p.id === id ? { ...p, ...patch } : p));
    const target = products.find((p) => p.id === id);
    let purchaseRules = s.purchaseRules;
    let salesQuotations = s.salesQuotations;
    if (patch.marketPrice !== undefined && target) {
      // 联动冗余字段：采购价规则 / 销售报价中的市场价
      purchaseRules = purchaseRules.map((r) => (r.productId === id
        ? { ...r, marketPrice: patch.marketPrice!, discountRate: patch.marketPrice! > 0 ? Math.round((r.purchasePrice / patch.marketPrice!) * 100) : 0 }
        : r));
      salesQuotations = salesQuotations.map((r) => (r.productId === id
        ? { ...r, marketPrice: patch.marketPrice! }
        : r));
    }
    if (patch.salesPrice !== undefined && target) {
      // 联动冗余字段：销售报价中的标准销售价
      salesQuotations = salesQuotations.map((r) => (r.productId === id ? { ...r, salesPrice: patch.salesPrice! } : r));
    }
    return { products, purchaseRules, salesQuotations };
  }),

  updatePurchaseRulePrice: (ruleId, price) => set((s) => ({
    purchaseRules: s.purchaseRules.map((r) => {
      if (r.id !== ruleId) return r;
      const lastAdjustDate = new Date().toISOString().slice(0, 10);
      return {
        ...r,
        purchasePrice: price,
        discountRate: r.marketPrice > 0 ? Math.round((price / r.marketPrice) * 100) : 0,
        lastAdjustDate,
        lastAdjustNote: '价格管理调价',
      };
    }),
  })),

  updateSalesQuotationPrice: (ruleId, price) => set((s) => ({
    salesQuotations: s.salesQuotations.map((r) => {
      if (r.id !== ruleId) return r;
      const updated: SalesQuotationRule = { ...r, quotedPrice: price };
      // 经平台直营客户：联动重算平台实得价
      if (r.quotationType === 'direct_with_platform' && r.platformCommissionRate) {
        updated.platformNetPrice = calcPlatformNetPrice(price, r.platformCommissionRate);
      }
      return updated;
    }),
  })),

  addCustomerQuoteProduct: (customerId, productId) => set((s) => {
    const cfg = getQuoteConfig(s.customerQuotes, customerId);
    if (cfg.products[productId]) return s;
    const c = useCustomerStore.getState().customers.find((x) => x.id === customerId);
    const platforms = Object.entries(c?.platformDeductions ?? {})
      .filter(([, setting]) => setting.enabled)
      .map(([pid]) => pid);
    return {
      customerQuotes: {
        ...s.customerQuotes,
        [customerId]: {
          ...cfg,
          products: { ...cfg.products, [productId]: { productId, platformQuotes: platforms.map((pid) => ({ platformId: pid, sku: '' })) } },
        },
      },
    };
  }),

  removeCustomerQuoteProduct: (customerId, productId) => set((s) => {
    const cfg = s.customerQuotes[customerId];
    if (!cfg?.products[productId]) return s;
    const products = { ...cfg.products };
    delete products[productId];
    return { customerQuotes: { ...s.customerQuotes, [customerId]: { ...cfg, products } } };
  }),

  setCustomerProductPrice: (customerId, productId, price) => set((s) => {
    const cfg = getQuoteConfig(s.customerQuotes, customerId);
    const cur = cfg.products[productId];
    if (!cur) return s;
    return {
      customerQuotes: {
        ...s.customerQuotes,
        [customerId]: { ...cfg, products: { ...cfg.products, [productId]: { ...cur, price } } },
      },
    };
  }),

  /** 单品单独折扣/单独报价（参照合作商终端报价：与品牌折扣分层，patch null=清除单品覆盖） */
  setCustomerProductOverride: (customerId, productId, patch) => set((s) => {
    const cfg = getQuoteConfig(s.customerQuotes, customerId);
    const products = { ...cfg.products };
    if (patch === null) {
      if (products[productId]) {
        const cleared = { ...products[productId], price: undefined, discount: undefined };
        if (cleared.platformQuotes.length > 0) {
          products[productId] = cleared;
        } else {
          delete products[productId];
        }
      }
    } else {
      const base = products[productId] ?? { productId, platformQuotes: [] };
      products[productId] = {
        ...base,
        price: patch.price !== undefined ? patch.price : undefined,
        discount: patch.discount !== undefined ? patch.discount : undefined,
      };
    }
    return { customerQuotes: { ...s.customerQuotes, [customerId]: { ...cfg, products } } };
  }),

  /** 设置单品是否报品（无条目则创建仅含报品标记的条目） */
  setCustomerProductReported: (customerId, productId, reported) => set((s) => {
    const cfg = getQuoteConfig(s.customerQuotes, customerId);
    const cur = cfg.products[productId];
    const products = { ...cfg.products };
    if (cur) {
      products[productId] = { ...cur, reported };
    } else {
      products[productId] = { productId, platformQuotes: [], reported };
    }
    return { customerQuotes: { ...s.customerQuotes, [customerId]: { ...cfg, products } } };
  }),

  /** 设置客户侧商品编号（直接销售；无条目则创建；保留既有报品状态与报价） */
  setCustomerDirectCode: (customerId, productId, code) => set((s) => {
    const cfg = getQuoteConfig(s.customerQuotes, customerId);
    const cur = cfg.products[productId];
    const products = { ...cfg.products };
    const cleaned = code.trim() || undefined;
    if (cur) {
      products[productId] = { ...cur, directCode: cleaned };
    } else {
      products[productId] = { productId, platformQuotes: [], directCode: cleaned };
    }
    return { customerQuotes: { ...s.customerQuotes, [customerId]: { ...cfg, products } } };
  }),

  setBrandDiscount: (customerId, brand, discount) => set((s) => {
    const cfg = getQuoteConfig(s.customerQuotes, customerId);
    const brandDiscounts = { ...cfg.brandDiscounts };
    if (discount === null) delete brandDiscounts[brand];
    else brandDiscounts[brand] = discount;
    return { customerQuotes: { ...s.customerQuotes, [customerId]: { ...cfg, brandDiscounts } } };
  }),

  setCustomerPlatformQuote: (customerId, productId, platformId, patch) => set((s) => {
    const cfg = getQuoteConfig(s.customerQuotes, customerId);
    const products = { ...cfg.products };
    const cur = products[productId] ?? { productId, platformQuotes: [] };
    // 平台行 upsert:无该平台条目则新建,确保输入即时落库
    const exists = cur.platformQuotes.some((pq) => pq.platformId === platformId);
    const platformQuotes = exists
      ? cur.platformQuotes.map((pq) => (pq.platformId === platformId ? { ...pq, ...patch } : pq))
      : [...cur.platformQuotes, { platformId, sku: '', ...patch }];
    products[productId] = { ...cur, platformQuotes };
    return { customerQuotes: { ...s.customerQuotes, [customerId]: { ...cfg, products } } };
  }),
}));

/* ── 区间工具 ── */

/** 商品采购价区间（多供应商） */
export function getPurchaseRange(rules: PurchasePriceRule[], productId: string): { min: number; max: number; count: number } {
  const prices = rules.filter((r) => r.productId === productId && r.status === 'active').map((r) => r.purchasePrice);
  if (prices.length === 0) return { min: 0, max: 0, count: 0 };
  return { min: Math.min(...prices), max: Math.max(...prices), count: prices.length };
}

/** 商品销售报价区间（多客户） */
export function getSalesQuotationRange(rules: SalesQuotationRule[], productId: string): { min: number; max: number; count: number } {
  const prices = rules.filter((r) => r.productId === productId && r.status === 'active').map((r) => r.quotedPrice);
  if (prices.length === 0) return { min: 0, max: 0, count: 0 };
  return { min: Math.min(...prices), max: Math.max(...prices), count: prices.length };
}

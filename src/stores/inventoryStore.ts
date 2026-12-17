/**
 * 库存台账 Store（《采购与仓储重塑设计方案》第四、五章）
 *
 * 唯一台账：按「商品 × 仓库 × 批次」记实物、预留、不可用、在途、可用五个数；
 * 每一次变动都由单据过账写入流水，库存余额不允许页面直接改。
 * 平台库存 = 自有仓库存 + 合作仓寄售库存；合作商自己的货不记。
 * 出库按批次入库时间先进先出，成本跟实际出库批次走。
 */
import { create } from 'zustand';
import type {
  InboundDoc, OtherIoDoc, OutboundDoc, ReservationRecord, SalesShipmentRecord, StockBatch, StockMovement,
  StocktakeDoc, TransferDoc, Warehouse,
} from '../types';
import { independentWarehouses, getStoreWarehouses } from '../data/warehouses';
import { supplierItems } from '../data/suppliers';
import { teaProducts } from '../data/teaProducts';
import { nextShipmentCode, fulfillmentNoOf } from '../utils/orderCodes';

const nowMin = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const today = () => new Date().toISOString().slice(0, 10);
const pad2 = (n: number) => String(n).padStart(2, '0');

/** 库存规则持久化键：安全库存（按商品）、临期预警天数 */
const SAFETY_KEY = 'tea_inventory_safety';
const EXPIRY_KEY = 'tea_inventory_expiry_days';
/** 受限环境（沙箱 iframe / 内部预览器）访问 localStorage 会抛 SecurityError，统一兜底 */
const readStorage = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const writeStorage = (key: string, value: string): void => {
  try { localStorage.setItem(key, value); } catch { /* 忽略不可写环境 */ }
};
const loadSafetyStock = (): Record<string, number> => {
  try { const raw = readStorage(SAFETY_KEY); if (raw) return JSON.parse(raw) as Record<string, number>; } catch { /* ignore */ }
  return {};
};
const loadExpiryDays = (): number => {
  const n = Number(readStorage(EXPIRY_KEY));
  return Number.isFinite(n) && n > 0 ? n : 90;
};

/** 单据编号：前缀-年月日6位+4位顺序号（年月日与顺序号之间不加横线；按日从 0001 起，删除不回收） */
export function genDailyCode(prefix: string, existing: string[]): string {
  const d = new Date();
  const p = `${prefix}-${String(d.getFullYear()).slice(2)}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  const max = existing.reduce((m, code) => {
    if (!code.startsWith(p)) return m;
    const n = Number(code.slice(p.length));
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return `${p}${String(max + 1).padStart(4, '0')}`;
}

const productOf = (productId: string) => teaProducts.find((p) => p.id === productId);

/* ── 仓库档案种子：自有仓 + 门店仓 + 合作仓 ── */
function seedWarehouses(): Warehouse[] {
  const own: Warehouse[] = independentWarehouses.map((w, i) => ({
    ...w,
    kind: 'independent' as const,
    ownership: '淡茶半盏',
    acceptsConsignment: false,
    defaultInbound: i === 0,
    defaultOutbound: i === 0,
    isDefault: i === 0,
  }));
  const stores: Warehouse[] = getStoreWarehouses().map((w) => ({
    ...w, kind: 'store' as const, ownership: '淡茶半盏', acceptsConsignment: false,
  }));
  const partners: Warehouse[] = supplierItems.flatMap((s) => s.warehouses.map((w, idx) => {
    const kind = s.types.includes('brand') ? 'brand' as const : s.types.includes('service') ? 'service' as const : 'supplier' as const;
    return {
      id: `wh-pt-${s.id}-${w.id}`,
      name: w.name,
      code: `WH-PT-${s.id.padStart(3, '0')}-${String(idx + 1).padStart(2, '0')}`,
      address: w.address,
      manager: w.contactPerson,
      phone: w.contactPhone,
      category: 'partner' as const,
      enabled: s.status === 'active',
      isDefault: w.isDefault,
      supplierId: s.id,
      supplierName: s.name,
      kind,
      ownership: s.name,
      acceptsConsignment: true,
    };
  }));
  return [...own, ...stores, ...partners];
}

/* ── 库存批次种子：原常量台账改为档案商品 ID ── */
function seedBatches(warehouses: Warehouse[]): StockBatch[] {
  /** [仓库ID, 商品ID, 数量, 批次序号]（商品 ID 已统一为商品档案 ID） */
  const seed: [string, string, number, number][] = [
    ['wh-ind-01', '1', 40, 1], ['wh-ind-01', '2', 60, 1], ['wh-ind-01', '15', 80, 1],
    ['wh-ind-01', '11', 40, 1], ['wh-ind-01', '21', 200, 1],
    ['wh-ind-02', '10', 30, 1], ['wh-ind-02', '15', 60, 2],
    ['wh-ind-03', '1', 20, 2], ['wh-ind-03', '2', 60, 2], ['wh-ind-03', '11', 40, 2],
    ['wh-ind-04', '13', 10, 1],
    ['wh-ind-05', '15', 60, 3], ['wh-ind-05', '21', 300, 2],
  ];
  return seed.map(([warehouseId, productId, qty, seq], idx) => {
    const p = productOf(productId);
    const w = warehouses.find((x) => x.id === warehouseId);
    const month = 5 + (seq % 3);
    return {
      id: `batch_seed_${idx}`,
      productId,
      productName: p?.name ?? productId,
      spec: p?.spec,
      warehouseId,
      warehouseName: w?.name ?? warehouseId,
      batchNo: `B2026${pad2(month)}${String(seq).padStart(2, '0')}${String(idx + 1).padStart(3, '0')}`,
      productionDate: `2026-${pad2(month)}-${pad2(10 + (idx % 15))}`,
      inboundTime: `2026-${pad2(month + 1)}-${pad2(5 + (idx % 20))} 09:30`,
      qty,
      reserved: 0,
      unavailable: 0,
      inTransit: 0,
      cost: Math.round((p?.salesPrice ?? 100) * 0.62),
      location: `${String.fromCharCode(65 + (idx % 4))}-${pad2((idx % 12) + 1)}`,
    };
  });
}

/* ── 预留种子：给自营待安排订单预占少量库存，演示可用量联动 ── */
function seedReservations(batches: StockBatch[]): ReservationRecord[] {
  const wh = 'wh-ind-01';
  const rows = batches.filter((b) => b.warehouseId === wh && b.productId === '1');
  if (rows.length === 0) return [];
  const qty = 6;
  rows[0].reserved += qty;
  return [{
    id: 'rsv_seed_1', orderId: 'eo9', orderCode: 'XS-2612140001', customerName: '浦发银行',
    warehouseId: wh, warehouseName: '杭州总仓', productId: '1', productName: productOf('1')?.name ?? '西湖龙井',
    qty, status: 'active', createTime: '2026-11-28 10:20',
  }];
}

interface InventoryState {
  warehouses: Warehouse[];
  batches: StockBatch[];
  movements: StockMovement[];
  reservations: ReservationRecord[];
  inbounds: InboundDoc[];
  outbounds: OutboundDoc[];
  transfers: TransferDoc[];
  stocktakes: StocktakeDoc[];
  otherIos: OtherIoDoc[];
  salesShipments: SalesShipmentRecord[];
  /** 库存规则：安全库存（按商品 ID） */
  safetyStock: Record<string, number>;
  /** 库存规则：临期预警天数 */
  expiryDays: number;

  /* ── 库存规则 ── */
  saveInventoryRules: (input: { safetyStock: Record<string, number>; expiryDays: number }) => void;

  /* ── 仓库档案 ── */
  addWarehouse: (input: Omit<Warehouse, 'id'>) => void;
  updateWarehouse: (id: string, patch: Partial<Warehouse>) => void;
  defaultInboundWarehouse: () => Warehouse | undefined;
  defaultOutboundWarehouse: () => Warehouse | undefined;
  ownWarehouses: () => Warehouse[];
  consignWarehouses: (productId?: string) => Warehouse[];

  /* ── 查询 ── */
  availableOf: (productId: string, warehouseId?: string) => number;
  ownAvailableOf: (productId: string) => number;
  consignAvailableOf: (productId: string) => number;
  platformAvailableOf: (productId: string) => number;
  inTransitOf: (productId: string, warehouseId?: string) => number;
  reservedOf: (productId: string, warehouseId?: string) => number;
  batchesOf: (productId: string, warehouseId?: string) => StockBatch[];
  /** 先进先出拣货建议（不扣减） */
  fifoPlan: (productId: string, warehouseId: string, qty: number) => { batchNo: string; inboundTime: string; qty: number; cost: number; location?: string }[];
  warehouseStock: (productId: string) => { warehouseId: string; warehouseName: string; qty: number; consign: boolean }[];
  summary: () => { available: number; ownAvailable: number; consignAvailable: number; reserved: number; inTransit: number; unavailable: number; value: number; skuCount: number };
  warehouseSummary: (warehouseId: string) => { available: number; reserved: number; inTransit: number; value: number };
  expiringBatches: (days?: number) => (StockBatch & { daysLeft: number; shelfLife: number })[];
  lowStockRows: (safetyOf: (productId: string) => number) => { productId: string; productName: string; available: number; safety: number; suggest: number }[];

  /* ── 在途 / 入库 ── */
  addInTransit: (warehouseId: string, productId: string, productName: string, qty: number) => void;
  reduceInTransit: (warehouseId: string, productId: string, qty: number) => void;
  postInbound: (input: {
    type: InboundDoc['type'];
    sourceCode: string;
    warehouseId: string;
    operator: string;
    remark?: string;
    items: { productId: string; qty: number; qualifiedQty?: number; unqualifiedQty?: number; batchNo: string; productionDate?: string; cost: number; location?: string }[];
  }) => InboundDoc;

  /* ── 预留 / 销售出库 ── */
  reserve: (input: { orderId: string; orderCode: string; customerName?: string; warehouseId: string; items: { productId: string; qty: number }[]; outboundId?: string }) => { ok: boolean; msg: string };
  releaseByOrder: (orderId: string) => void;
  createSalesOutbound: (input: {
    orderId: string; orderCode: string; customerName?: string; warehouseId: string;
    items: { productId: string; qty: number }[]; operator?: string; reserve?: boolean;
  }) => { ok: boolean; msg: string; doc?: OutboundDoc };
  pickOutbound: (id: string, input: { logisticsCompany: string; trackingNo: string; operator?: string; picks?: { productId: string; qty: number; batchNo?: string; reason?: string }[] }) => { ok: boolean; msg: string };
  voidOutbound: (id: string) => void;

  /* ── 调拨 ── */
  createTransfer: (input: { fromWarehouseId: string; toWarehouseId: string; items: { productId: string; qty: number }[]; operator?: string }) => { ok: boolean; msg: string; doc?: TransferDoc };
  confirmTransferOut: (id: string) => { ok: boolean; msg: string };
  receiveTransfer: (id: string, received: Record<string, number>) => { ok: boolean; msg: string };

  /* ── 盘点 ── */
  createStocktake: (input: { warehouseId: string; productIds?: string[]; operator?: string }) => StocktakeDoc;
  updateStocktakeActual: (id: string, rows: { productId: string; batchNo: string; actualQty: number }[]) => void;
  submitStocktake: (id: string) => void;
  approveStocktake: (id: string) => { ok: boolean; msg: string };

  /* ── 其他出入库 ── */
  createOtherIo: (input: { direction: 'in' | 'out'; type: string; warehouseId: string; reason: string; operator?: string; items: { productId: string; qty: number; batchNo?: string; productionDate?: string; cost?: number }[] }) => void;
  approveOtherIo: (id: string) => { ok: boolean; msg: string };

  /* ── 销售发货单 ── */
  addSalesShipment: (input: Omit<SalesShipmentRecord, 'id' | 'time' | 'status'>) => SalesShipmentRecord;
  deliverSalesShipment: (code: string) => void;
}

export const useInventoryStore = create<InventoryState>((set, get) => {
  const warehouses = seedWarehouses();
  const batches = seedBatches(warehouses);
  const reservations = seedReservations(batches);

  const pushMovement = (m: Omit<StockMovement, 'id' | 'time'>) => {
    set((s) => ({ movements: [{ id: `mv_${Date.now()}_${Math.floor(Math.random() * 10000)}`, time: nowMin(), ...m }, ...s.movements] }));
  };

  const consumeFifo = (warehouseId: string, productId: string, need: number, opts?: { reduceReserved?: boolean; includeReserved?: boolean }) => {
    const allocations: { batch: StockBatch; qty: number; cost: number }[] = [];
    let left = need;
    const rows = get().batches
      .filter((b) => b.warehouseId === warehouseId && b.productId === productId)
      .sort((a, b) => a.inboundTime.localeCompare(b.inboundTime) || a.batchNo.localeCompare(b.batchNo));
    for (const b of rows) {
      if (left <= 0) break;
      const free = Math.max(0, b.qty - b.unavailable - (opts?.includeReserved ? 0 : b.reserved));
      const take = Math.min(free, left);
      if (take <= 0) continue;
      allocations.push({ batch: b, qty: take, cost: b.cost });
      left -= take;
    }
    if (left > 0) return { ok: false as const, allocations };
    set((s) => ({
      batches: s.batches.map((b) => {
        const a = allocations.find((x) => x.batch.id === b.id);
        if (!a) return b;
        const next = { ...b, qty: b.qty - a.qty };
        if (opts?.reduceReserved) next.reserved = Math.max(0, b.reserved - a.qty);
        return next;
      }),
    }));
    return { ok: true as const, allocations };
  };

  const recalcOutboundReservation = (orderId: string, outboundId: string) => {
    set((s) => ({ reservations: s.reservations.map((r) => (r.orderId === orderId && r.status === 'active' && (!r.outboundId || r.outboundId === outboundId) ? { ...r, status: 'done' as const } : r)) }));
  };

  return {
    warehouses, batches, reservations,
    movements: [],
    inbounds: [],
    outbounds: [],
    transfers: [],
    stocktakes: [],
    otherIos: [],
    salesShipments: [],
    safetyStock: loadSafetyStock(),
    expiryDays: loadExpiryDays(),

    addWarehouse: (input) => set((s) => ({ warehouses: [...s.warehouses, { ...input, id: `wh_${Date.now()}` }] })),
    updateWarehouse: (id, patch) => set((s) => ({ warehouses: s.warehouses.map((w) => (w.id === id ? { ...w, ...patch } : w)) })),
    saveInventoryRules: ({ safetyStock, expiryDays }) => {
      writeStorage(SAFETY_KEY, JSON.stringify(safetyStock));
      writeStorage(EXPIRY_KEY, String(expiryDays));
      set({ safetyStock, expiryDays });
    },
    defaultInboundWarehouse: () => get().warehouses.find((w) => w.category !== 'partner' && w.defaultInbound && w.enabled),
    defaultOutboundWarehouse: () => get().warehouses.find((w) => w.category !== 'partner' && w.defaultOutbound && w.enabled),
    ownWarehouses: () => get().warehouses.filter((w) => w.category !== 'partner'),
    consignWarehouses: (productId) => get().warehouses.filter((w) => w.category === 'partner' && w.enabled
      && (w.acceptsConsignment ?? true)
      && (!productId || get().batches.some((b) => b.warehouseId === w.id && b.productId === productId && b.qty - b.reserved > 0))),

    availableOf: (productId, warehouseId) => get().batches
      .filter((b) => b.productId === productId && (!warehouseId || b.warehouseId === warehouseId))
      .reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0),
    ownAvailableOf: (productId) => get().batches
      .filter((b) => b.productId === productId && get().warehouses.find((w) => w.id === b.warehouseId)?.category !== 'partner')
      .reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0),
    consignAvailableOf: (productId) => get().batches
      .filter((b) => b.productId === productId && get().warehouses.find((w) => w.id === b.warehouseId)?.category === 'partner')
      .reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0),
    platformAvailableOf: (productId) => get().ownAvailableOf(productId) + get().consignAvailableOf(productId),
    inTransitOf: (productId, warehouseId) => get().batches
      .filter((b) => b.productId === productId && (!warehouseId || b.warehouseId === warehouseId))
      .reduce((s, b) => s + b.inTransit, 0),
    reservedOf: (productId, warehouseId) => get().batches
      .filter((b) => b.productId === productId && (!warehouseId || b.warehouseId === warehouseId))
      .reduce((s, b) => s + b.reserved, 0),
    batchesOf: (productId, warehouseId) => get().batches
      .filter((b) => b.productId === productId && (!warehouseId || b.warehouseId === warehouseId))
      .sort((a, b) => a.inboundTime.localeCompare(b.inboundTime)),
    fifoPlan: (productId, warehouseId, qty) => {
      const out: { batchNo: string; inboundTime: string; qty: number; cost: number; location?: string }[] = [];
      let left = qty;
      for (const b of get().batches
        .filter((x) => x.warehouseId === warehouseId && x.productId === productId)
        .sort((a, b2) => a.inboundTime.localeCompare(b2.inboundTime) || a.batchNo.localeCompare(b2.batchNo))) {
        if (left <= 0) break;
        const free = Math.max(0, b.qty - b.reserved - b.unavailable);
        const take = Math.min(free, left);
        if (take <= 0) continue;
        out.push({ batchNo: b.batchNo, inboundTime: b.inboundTime, qty: take, cost: b.cost, location: b.location });
        left -= take;
      }
      return out;
    },
    warehouseStock: (productId) => {
      const m = new Map<string, { warehouseId: string; warehouseName: string; qty: number; consign: boolean }>();
      for (const b of get().batches.filter((x) => x.productId === productId)) {
        const w = get().warehouses.find((x) => x.id === b.warehouseId);
        const free = Math.max(0, b.qty - b.reserved - b.unavailable);
        if (free <= 0) continue;
        const cur = m.get(b.warehouseId) ?? { warehouseId: b.warehouseId, warehouseName: b.warehouseName, qty: 0, consign: w?.category === 'partner' };
        cur.qty += free;
        m.set(b.warehouseId, cur);
      }
      return [...m.values()].sort((a, b) => a.warehouseName.localeCompare(b.warehouseName));
    },
    summary: () => {
      const rows = get().batches;
      const isConsign = (id: string) => get().warehouses.find((w) => w.id === id)?.category === 'partner';
      const available = rows.reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0);
      return {
        available,
        ownAvailable: rows.filter((b) => !isConsign(b.warehouseId)).reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0),
        consignAvailable: rows.filter((b) => isConsign(b.warehouseId)).reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0),
        reserved: rows.reduce((s, b) => s + b.reserved, 0),
        inTransit: rows.reduce((s, b) => s + b.inTransit, 0),
        unavailable: rows.reduce((s, b) => s + b.unavailable, 0),
        value: rows.reduce((s, b) => s + b.qty * b.cost, 0),
        skuCount: new Set(rows.map((b) => b.productId)).size,
      };
    },
    warehouseSummary: (warehouseId) => {
      const rows = get().batches.filter((b) => b.warehouseId === warehouseId);
      return {
        available: rows.reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0),
        reserved: rows.reduce((s, b) => s + b.reserved, 0),
        inTransit: rows.reduce((s, b) => s + b.inTransit, 0),
        value: rows.reduce((s, b) => s + b.qty * b.cost, 0),
      };
    },
    expiringBatches: (days = 90) => {
      const out: (StockBatch & { daysLeft: number; shelfLife: number })[] = [];
      const nowTs = Date.now();
      for (const b of get().batches) {
        if (b.qty <= 0) continue;
        const p = productOf(b.productId);
        const shelfLife = p?.shelfLife ?? 12;
        const base = b.productionDate ? new Date(`${b.productionDate}T00:00:00`).getTime() : new Date(b.inboundTime).getTime();
        const expire = base + shelfLife * 30 * 24 * 3600 * 1000;
        const daysLeft = Math.ceil((expire - nowTs) / (24 * 3600 * 1000));
        if (daysLeft <= days) out.push({ ...b, daysLeft, shelfLife });
      }
      return out.sort((a, b) => a.daysLeft - b.daysLeft);
    },
    lowStockRows: (safetyOf) => {
      const ids = [...new Set(get().batches.map((b) => b.productId))];
      return ids.map((productId) => {
        const p = productOf(productId);
        const available = get().platformAvailableOf(productId);
        const safety = safetyOf(productId);
        return { productId, productName: p?.name ?? productId, available, safety, suggest: Math.max(0, safety - available) };
      }).filter((r) => r.suggest > 0).sort((a, b) => b.suggest - a.suggest);
    },

    addInTransit: (warehouseId, productId, productName, qty) => {
      if (qty <= 0) return;
      const w = get().warehouses.find((x) => x.id === warehouseId);
      set((s) => {
        const idx = s.batches.find((b) => b.warehouseId === warehouseId && b.productId === productId);
        if (idx) return { batches: s.batches.map((b) => (b.id === idx.id ? { ...b, inTransit: b.inTransit + qty } : b)) };
        return {
          batches: [...s.batches, {
            id: `batch_transit_${Date.now()}`, productId, productName, warehouseId,
            warehouseName: w?.name ?? warehouseId, batchNo: '在途', inboundTime: nowMin(),
            qty: 0, reserved: 0, unavailable: 0, inTransit: qty, cost: 0,
          }],
        };
      });
    },
    reduceInTransit: (warehouseId, productId, qty) => {
      if (qty <= 0) return;
      set((s) => {
        let left = qty;
        const rows = s.batches.filter((b) => b.warehouseId === warehouseId && b.productId === productId && b.inTransit > 0);
        const updates = new Map<string, number>();
        for (const b of rows) {
          if (left <= 0) break;
          const take = Math.min(b.inTransit, left);
          updates.set(b.id, b.inTransit - take);
          left -= take;
        }
        return { batches: s.batches.map((b) => (updates.has(b.id) ? { ...b, inTransit: updates.get(b.id)! } : b)) };
      });
    },

    postInbound: ({ type, sourceCode, warehouseId, operator, remark, items }) => {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      const code = genDailyCode('RK', get().inbounds.map((x) => x.code));
      const doc: InboundDoc = {
        id: `in_${Date.now()}`, code, type, sourceCode, warehouseId,
        warehouseName: w?.name ?? warehouseId,
        items: items.map((it) => ({
          productId: it.productId,
          productName: productOf(it.productId)?.name ?? it.productId,
          qty: it.qty,
          qualifiedQty: it.qualifiedQty ?? it.qty,
          unqualifiedQty: it.unqualifiedQty ?? 0,
          batchNo: it.batchNo,
          productionDate: it.productionDate,
          cost: it.cost,
          location: it.location,
        })),
        createTime: nowMin(), operator, remark,
      };
      set((s) => {
        let batches = [...s.batches];
        for (const it of doc.items) {
          if (it.qualifiedQty <= 0) continue;
          const p = productOf(it.productId);
          const idx = batches.findIndex((b) => b.warehouseId === warehouseId && b.productId === it.productId && b.batchNo === it.batchNo);
          if (idx >= 0) {
            batches[idx] = { ...batches[idx], qty: batches[idx].qty + it.qualifiedQty, cost: it.cost || batches[idx].cost, productionDate: it.productionDate ?? batches[idx].productionDate, location: it.location ?? batches[idx].location };
          } else {
            batches.push({
              id: `batch_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
              productId: it.productId, productName: p?.name ?? it.productId, spec: p?.spec,
              warehouseId, warehouseName: doc.warehouseName, batchNo: it.batchNo,
              productionDate: it.productionDate, inboundTime: nowMin(),
              qty: it.qualifiedQty, reserved: 0, unavailable: it.unqualifiedQty ?? 0, inTransit: 0,
              cost: it.cost, location: it.location,
            });
          }
        }
        return { batches, inbounds: [doc, ...s.inbounds] };
      });
      for (const it of doc.items) {
        const after = get().batches.find((b) => b.warehouseId === warehouseId && b.productId === it.productId && b.batchNo === it.batchNo);
        pushMovement({
          bizType: type === 'purchase' ? '采购入库' : type === 'consign' ? '寄存入库' : type === 'return' ? '退货入库' : '其他入库',
          docCode: code, warehouseId, warehouseName: doc.warehouseName,
          productId: it.productId, productName: it.productName, batchNo: it.batchNo,
          changeQty: it.qualifiedQty, afterQty: after?.qty ?? it.qualifiedQty, operator,
        });
      }
      return doc;
    },

    reserve: ({ orderId, orderCode, customerName, warehouseId, items, outboundId }) => {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      for (const it of items) {
        if (it.qty <= 0) continue;
        const available = get().availableOf(it.productId, warehouseId);
        if (available < it.qty) return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 在 ${w?.name ?? warehouseId} 的可用库存不足（可用 ${available}）` };
      }
      set((s) => {
        let batches = [...s.batches];
        const records: ReservationRecord[] = [];
        for (const it of items) {
          let left = it.qty;
          for (const b of batches.filter((x) => x.warehouseId === warehouseId && x.productId === it.productId).sort((a, b2) => a.inboundTime.localeCompare(b2.inboundTime))) {
            if (left <= 0) break;
            const free = Math.max(0, b.qty - b.reserved - b.unavailable);
            const take = Math.min(free, left);
            if (take <= 0) continue;
            batches = batches.map((x) => (x.id === b.id ? { ...x, reserved: x.reserved + take } : x));
            left -= take;
          }
          records.push({
            id: `rsv_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            orderId, orderCode, customerName, warehouseId, warehouseName: w?.name ?? warehouseId,
            productId: it.productId, productName: productOf(it.productId)?.name ?? it.productId,
            qty: it.qty, outboundId, status: 'active', createTime: nowMin(),
          });
        }
        return { batches, reservations: [...records, ...s.reservations] };
      });
      return { ok: true, msg: '预留成功' };
    },
    releaseByOrder: (orderId) => set((s) => {
      const active = s.reservations.filter((r) => r.orderId === orderId && r.status === 'active');
      if (active.length === 0) return {};
      let batches = [...s.batches];
      for (const r of active) {
        let left = r.qty;
        for (const b of batches.filter((x) => x.warehouseId === r.warehouseId && x.productId === r.productId).sort((a, b2) => a.inboundTime.localeCompare(b2.inboundTime))) {
          if (left <= 0) break;
          const take = Math.min(b.reserved, left);
          if (take <= 0) continue;
          batches = batches.map((x) => (x.id === b.id ? { ...x, reserved: x.reserved - take } : x));
          left -= take;
        }
      }
      return {
        batches,
        reservations: s.reservations.map((r) => (r.orderId === orderId && r.status === 'active' ? { ...r, status: 'released' as const } : r)),
      };
    }),
    createSalesOutbound: ({ orderId, orderCode, customerName, warehouseId, items, operator = '系统', reserve = true }) => {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      if (!w) return { ok: false, msg: '发货仓不存在' };
      if (reserve) {
        const r = get().reserve({ orderId, orderCode, customerName, warehouseId, items });
        if (!r.ok) return r;
      }
      const code = `${orderCode}CK${String(get().outbounds.filter((x) => x.orderCode === orderCode).length + 1).padStart(2, '0')}`;
      const doc: OutboundDoc = {
        id: `out_${Date.now()}`, code, type: 'sales', sourceCode: orderCode, orderId, orderCode, customerName,
        warehouseId, warehouseName: w.name, consign: w.category === 'partner',
        items: items.map((it) => ({ productId: it.productId, productName: productOf(it.productId)?.name ?? it.productId, qty: it.qty })),
        status: 'pending', createTime: nowMin(), operator,
      };
      set((s) => ({ outbounds: [doc, ...s.outbounds] }));
      return { ok: true, msg: '出库单已生成', doc };
    },
    pickOutbound: (id, { logisticsCompany, trackingNo, operator = '仓管', picks }) => {
      const doc = get().outbounds.find((x) => x.id === id);
      if (!doc || doc.status !== 'pending') return { ok: false, msg: '出库单不存在或已处理' };
      if (!logisticsCompany.trim() || !trackingNo.trim()) return { ok: false, msg: '请填写快递公司和单号' };
      const merged: { productId: string; qty: number }[] = [];
      for (const it of doc.items) {
        const picked = picks?.filter((p) => p.productId === it.productId).reduce((s, p) => s + p.qty, 0);
        merged.push({ productId: it.productId, qty: picked ?? it.qty });
      }
      for (const it of merged) {
        const res = consumeFifo(doc.warehouseId, it.productId, it.qty, { reduceReserved: true, includeReserved: true });
        if (!res.ok) return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 出库数量超过可用库存` };
        for (const a of res.allocations) {
          const after = get().batches.find((b) => b.id === a.batch.id)?.qty ?? 0;
          pushMovement({
            bizType: '销售出库', docCode: doc.code, warehouseId: doc.warehouseId, warehouseName: doc.warehouseName,
            productId: it.productId, productName: productOf(it.productId)?.name ?? it.productId,
            batchNo: a.batch.batchNo, changeQty: -a.qty, afterQty: after, operator,
          });
        }
      }
      set((s) => ({
        outbounds: s.outbounds.map((x) => (x.id === id ? {
          ...x, status: 'done' as const, logisticsCompany: logisticsCompany.trim(), trackingNo: trackingNo.trim(),
          items: x.items.map((it) => {
            const alloc = get().batches.filter((b) => b.warehouseId === x.warehouseId && b.productId === it.productId && (b.qty > 0 || b.batchNo === '在途'));
            return { ...it, batchNo: alloc[0]?.batchNo, cost: alloc[0]?.cost };
          }),
        } : x)),
      }));
      recalcOutboundReservation(doc.orderId ?? '', id);
      get().addSalesShipment({
        code: nextShipmentCode(fulfillmentNoOf(doc.orderCode ?? doc.code), get().salesShipments.map((x) => x.code)),
        orderCode: doc.orderCode ?? '', outboundCode: doc.code,
        logisticsCompany: logisticsCompany.trim(), trackingNo: trackingNo.trim(),
        items: doc.items.map((it) => ({ productId: it.productId, productName: it.productName, qty: it.qty })),
      });
      return { ok: true, msg: `出库完成（${doc.code}），已生成销售发货单` };
    },
    voidOutbound: (id) => {
      const doc = get().outbounds.find((x) => x.id === id);
      if (!doc || doc.status !== 'pending') return;
      set((s) => ({ outbounds: s.outbounds.map((x) => (x.id === id ? { ...x, status: 'void' as const } : x)) }));
      if (doc.orderId) get().releaseByOrder(doc.orderId);
    },

    createTransfer: ({ fromWarehouseId, toWarehouseId, items, operator = '仓管' }) => {
      const from = get().warehouses.find((w) => w.id === fromWarehouseId);
      const to = get().warehouses.find((w) => w.id === toWarehouseId);
      if (!from || !to) return { ok: false, msg: '调拨仓库不存在' };
      if (from.id === to.id) return { ok: false, msg: '调出仓与调入仓不能相同' };
      for (const it of items) {
        if (it.qty <= 0) return { ok: false, msg: '调拨数量必须大于 0' };
        const avail = get().availableOf(it.productId, fromWarehouseId);
        if (avail < it.qty) return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 在调出仓可用不足（${avail}）` };
      }
      const doc: TransferDoc = {
        id: `tr_${Date.now()}`, code: genDailyCode('CCDB', get().transfers.map((x) => x.code)),
        fromWarehouseId, fromWarehouseName: from.name, toWarehouseId, toWarehouseName: to.name,
        items: items.map((it) => ({ productId: it.productId, productName: productOf(it.productId)?.name ?? it.productId, qty: it.qty })),
        status: 'pending', createTime: nowMin(),
      };
      set((s) => ({ transfers: [doc, ...s.transfers] }));
      void operator;
      return { ok: true, msg: '调拨单已创建', doc };
    },
    confirmTransferOut: (id) => {
      const doc = get().transfers.find((x) => x.id === id);
      if (!doc || doc.status !== 'pending') return { ok: false, msg: '调拨单状态不允许调出' };
      for (const it of doc.items) {
        const res = consumeFifo(doc.fromWarehouseId, it.productId, it.qty);
        if (!res.ok) return { ok: false, msg: '调出仓可用不足' };
        for (const a of res.allocations) {
          const after = get().batches.find((b) => b.id === a.batch.id)?.qty ?? 0;
          pushMovement({
            bizType: '调拨出库', docCode: doc.code, warehouseId: doc.fromWarehouseId, warehouseName: doc.fromWarehouseName,
            productId: it.productId, productName: it.productName, batchNo: a.batch.batchNo,
            changeQty: -a.qty, afterQty: after, operator: '仓管',
          });
        }
        set((s) => ({
          batches: s.batches.map((b) => (b.warehouseId === doc.toWarehouseId && b.productId === it.productId
            ? { ...b, inTransit: b.inTransit + it.qty } : b)),
        }));
      }
      set((s) => ({ transfers: s.transfers.map((x) => (x.id === id ? { ...x, status: 'in_transit' as const } : x)) }));
      return { ok: true, msg: '调出确认完成，进入在途' };
    },
    receiveTransfer: (id, received) => {
      const doc = get().transfers.find((x) => x.id === id);
      if (!doc || doc.status !== 'in_transit') return { ok: false, msg: '调拨单不在在途状态' };
      for (const it of doc.items) {
        const qty = Math.max(0, received[it.productId] ?? it.qty);
        get().reduceInTransit(doc.toWarehouseId, it.productId, it.qty);
        if (qty <= 0) continue;
        const p = productOf(it.productId);
        set((s) => {
          const idx = s.batches.find((b) => b.warehouseId === doc.toWarehouseId && b.productId === it.productId && b.batchNo !== '在途');
          if (idx) {
            return { batches: s.batches.map((b) => (b.id === idx.id ? { ...b, qty: b.qty + qty } : b)) };
          }
          return {
            batches: [...s.batches, {
              id: `batch_tr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
              productId: it.productId, productName: p?.name ?? it.productId, spec: p?.spec,
              warehouseId: doc.toWarehouseId, warehouseName: doc.toWarehouseName,
              batchNo: `TR${Date.now().toString().slice(-6)}`, inboundTime: nowMin(),
              qty, reserved: 0, unavailable: 0, inTransit: 0, cost: Math.round((p?.salesPrice ?? 100) * 0.62),
            }],
          };
        });
        const after = get().batches.filter((b) => b.warehouseId === doc.toWarehouseId && b.productId === it.productId).reduce((s, b) => s + b.qty, 0);
        pushMovement({
          bizType: '调拨入库', docCode: doc.code, warehouseId: doc.toWarehouseId, warehouseName: doc.toWarehouseName,
          productId: it.productId, productName: it.productName, changeQty: qty, afterQty: after, operator: '仓管',
        });
      }
      set((s) => ({ transfers: s.transfers.map((x) => (x.id === id ? { ...x, status: 'done' as const, receiveTime: nowMin(), items: x.items.map((it) => ({ ...it, receivedQty: received[it.productId] ?? it.qty })) } : x)) }));
      return { ok: true, msg: '调入收货完成' };
    },

    createStocktake: ({ warehouseId, productIds, operator = '仓管' }) => {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      const rows = get().batches.filter((b) => b.warehouseId === warehouseId && b.qty > 0 && (!productIds || productIds.includes(b.productId)));
      const doc: StocktakeDoc = {
        id: `st_${Date.now()}`, code: genDailyCode('CCPD', get().stocktakes.map((x) => x.code)),
        warehouseId, warehouseName: w?.name ?? warehouseId,
        items: rows.map((b) => ({ productId: b.productId, productName: b.productName, batchNo: b.batchNo, bookQty: b.qty, actualQty: b.qty })),
        status: 'counting', createTime: nowMin(), operator,
      };
      set((s) => ({ stocktakes: [doc, ...s.stocktakes] }));
      return doc;
    },
    updateStocktakeActual: (id, rows) => set((s) => ({
      stocktakes: s.stocktakes.map((d) => (d.id === id
        ? { ...d, items: d.items.map((it) => { const r = rows.find((x) => x.productId === it.productId && x.batchNo === it.batchNo); return r ? { ...it, actualQty: r.actualQty } : it; }) }
        : d)),
    })),
    submitStocktake: (id) => set((s) => ({ stocktakes: s.stocktakes.map((d) => (d.id === id ? { ...d, status: 'pending_review' as const } : d)) })),
    approveStocktake: (id) => {
      const doc = get().stocktakes.find((x) => x.id === id);
      if (!doc || doc.status !== 'pending_review') return { ok: false, msg: '盘点单不在待审核状态' };
      for (const it of doc.items) {
        const diff = it.actualQty - it.bookQty;
        if (diff === 0) continue;
        set((s) => ({ batches: s.batches.map((b) => (b.warehouseId === doc.warehouseId && b.productId === it.productId && b.batchNo === it.batchNo ? { ...b, qty: Math.max(0, b.qty + diff) } : b)) }));
        const after = get().batches.find((b) => b.warehouseId === doc.warehouseId && b.productId === it.productId && b.batchNo === it.batchNo)?.qty ?? 0;
        pushMovement({
          bizType: diff > 0 ? '盘盈' : '盘亏', docCode: doc.code, warehouseId: doc.warehouseId, warehouseName: doc.warehouseName,
          productId: it.productId, productName: it.productName, batchNo: it.batchNo,
          changeQty: diff, afterQty: after, operator: '采购经理',
        });
      }
      set((s) => ({ stocktakes: s.stocktakes.map((x) => (x.id === id ? { ...x, status: 'done' as const } : x)) }));
      return { ok: true, msg: '盘点审核通过，库存已按实盘调整' };
    },

    createOtherIo: ({ direction, type, warehouseId, reason, operator = '仓管', items }) => {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      const doc: OtherIoDoc = {
        id: `oi_${Date.now()}`, code: genDailyCode('CCQT', get().otherIos.map((x) => x.code)),
        direction, type, warehouseId, warehouseName: w?.name ?? warehouseId,
        items: items.map((it) => ({ ...it, productName: productOf(it.productId)?.name ?? it.productId })),
        reason, status: 'pending', createTime: nowMin(), operator,
      };
      set((s) => ({ otherIos: [doc, ...s.otherIos] }));
    },
    approveOtherIo: (id) => {
      const doc = get().otherIos.find((x) => x.id === id);
      if (!doc || doc.status !== 'pending') return { ok: false, msg: '单据不在待审核状态' };
      for (const it of doc.items) {
        if (doc.direction === 'out') {
          const res = consumeFifo(doc.warehouseId, it.productId, it.qty);
          if (!res.ok) return { ok: false, msg: `${it.productName} 可用库存不足` };
          for (const a of res.allocations) {
            const after = get().batches.find((b) => b.id === a.batch.id)?.qty ?? 0;
            pushMovement({ bizType: '其他出库', docCode: doc.code, warehouseId: doc.warehouseId, warehouseName: doc.warehouseName, productId: it.productId, productName: it.productName, batchNo: a.batch.batchNo, changeQty: -a.qty, afterQty: after, operator: '采购经理' });
          }
        } else {
          const batchNo = it.batchNo || `QT${Date.now().toString().slice(-6)}`;
          get().postInbound({
            type: 'other', sourceCode: doc.code, warehouseId: doc.warehouseId, operator: '采购经理',
            items: [{ productId: it.productId, qty: it.qty, batchNo, productionDate: it.productionDate, cost: it.cost ?? 0 }],
          });
        }
      }
      set((s) => ({ otherIos: s.otherIos.map((x) => (x.id === id ? { ...x, status: 'done' as const } : x)) }));
      return { ok: true, msg: '审核通过，库存已过账' };
    },

    addSalesShipment: (input) => {
      const rec: SalesShipmentRecord = {
        ...input,
        id: `ss_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        time: nowMin(), status: 'shipped',
      };
      set((s) => ({ salesShipments: [rec, ...s.salesShipments] }));
      return rec;
    },
    deliverSalesShipment: (code) => set((s) => ({ salesShipments: s.salesShipments.map((x) => (x.code === code ? { ...x, status: 'delivered' as const } : x)) })),
  };
});

/** 商品档案辅助：按档案 ID 取商品名 */
export function productNameOf(productId: string): string {
  return teaProducts.find((p) => p.id === productId)?.name ?? productId;
}

/** 商品档案辅助：按档案 ID 取规格 */
export function productSpecOf(productId: string): string {
  return teaProducts.find((p) => p.id === productId)?.spec ?? '';
}

/** 当前日期字符串（供页面默认值） */
export const todayStr = (): string => today();

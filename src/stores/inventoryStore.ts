﻿/**
 * 库存台账 Store（《采购及仓储模块需求设计说明书》2.8–2.10、四）
 *
 * 唯一台账：按「商品 × 仓库 × 批次」记实物、预留、不可用、在途、可用五个数；
 * 每一次变动都由单据过账写入流水，库存余额不允许页面直接改。
 * 平台库存 = 自有仓库存 + 合作仓寄存库存；合作商自己的货不记。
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
import { fulfillmentNoOf } from '../utils/orderCodes';

const nowMin = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const today = () => new Date().toISOString().slice(0, 10);
const pad2 = (n: number) => String(n).padStart(2, '0');

/** 库存规则持久化键：安全库存（按商品）、临期预警天数 */
const SAFETY_KEY = 'tea_inventory_safety';
const EXPIRY_KEY = 'tea_inventory_expiry_days';
const CONSIGN_AGE_KEY = 'tea_inventory_consign_age_days';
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
const loadConsignAgeDays = (): number => Number(readStorage(CONSIGN_AGE_KEY)) || 90;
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

/** 销售出库单仓库类型码：ZY 自有仓 / HZ 合作仓 / WB 外部仓 */
export function outboundWhTag(w?: Warehouse): 'ZY' | 'HZ' | 'WB' {
  if (w?.category === 'partner') return 'HZ';
  if (w?.category === 'external') return 'WB';
  return 'ZY';
}

/**
 * 销售出库单编号：CK-yymmdd-ZY/HZ/WBnnnn
 * - yymmdd：生成日期（年后 2 位 + 月 + 日）
 * - ZY / HZ / WB：发货仓类型（自有仓 / 合作仓 / 外部仓）
 * - nnnn：当天内全局顺序号（跨仓库类型共用，从 0001 起，删除不回收）
 */
export function genOutboundCode(warehouse: Warehouse | undefined, existing: string[]): string {
  const d = new Date();
  const day = `${String(d.getFullYear()).slice(2)}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  const head = `CK-${day}-`;
  const max = existing.reduce((m, code) => {
    if (!code.startsWith(head)) return m;
    const n = Number(code.slice(head.length).replace(/^[A-Z]{2}/, ''));
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return `${head}${outboundWhTag(warehouse)}${String(max + 1).padStart(4, '0')}`;
}

const productOf = (productId: string) => teaProducts.find((p) => p.id === productId);

/* ── 仓库档案种子：自有仓 + 门店仓 + 合作仓 ── */
function seedWarehouses(): Warehouse[] {
  const own: Warehouse[] = independentWarehouses.map((w, i) => ({
    ...w,
    code: `CK-ZY${String(i + 1).padStart(4, '0')}`,
    kind: 'independent' as const,
    ownership: '淡茶半盏',
    acceptsConsignment: true,
    isDefault: i === 0,
  }));
  const stores: Warehouse[] = getStoreWarehouses().map((w, i) => ({
    ...w,
    code: `CK-ZY${String(own.length + i + 1).padStart(4, '0')}`,
    kind: 'store' as const,
    ownership: '淡茶半盏',
    acceptsConsignment: true,
  }));
  const partners: Warehouse[] = [];
  supplierItems.forEach((s) => {
    s.warehouses.forEach((w) => {
      const kind = s.types.includes('brand') ? 'brand' as const : s.types.includes('service') ? 'service' as const : 'supplier' as const;
      partners.push({
        id: `wh-pt-${s.id}-${w.id}`,
        name: w.name,
        code: w.code ?? `CK-HZ${String(partners.length + 1).padStart(4, '0')}`,
        province: w.province,
        city: w.city,
        district: w.district,
        address: w.address,
        manager: w.contactPerson,
        phone: w.contactPhone,
        category: 'partner' as const,
        enabled: w.enabled ?? (s.status === 'active'),
        isDefault: w.isDefault,
        supplierId: s.id,
        supplierName: s.name,
        kind,
        ownership: s.shortName?.trim() || s.name,
        acceptsConsignment: w.acceptsConsignment ?? true,
      });
    });
  });
  /* 外部仓（无供应链关系的纯仓库服务公司）：支持库存发货选择，需联系外部仓拣货发货 */
  const usedCodes = new Set([...own, ...stores, ...partners].map((w) => w.code));
  const nextExternalCode = () => {
    let seq = 1;
    let code = '';
    do { code = `CK-HZ${String(seq).padStart(4, '0')}`; seq += 1; } while (usedCodes.has(code));
    usedCodes.add(code);
    return code;
  };
  const external: Warehouse[] = [{
    id: 'wh-ext-01', name: '宁波外部仓', code: nextExternalCode(),
    province: '浙江', city: '宁波市', district: '鄞州区', address: '鄞州大道 128 号物流园 B 区',
    manager: '周经理', phone: '0574-8820****',
    category: 'external', enabled: true, isDefault: false,
    supplierName: '宁波仓储服务有限公司', ownership: '宁波仓储', acceptsConsignment: false,
  }];
  return [...own, ...stores, ...partners, ...external];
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
    ['wh-ind-01', '13', 25, 1], ['wh-ind-01', '18', 56, 2],
    ['wh-pt-11-pw1', '15', 40, 2], ['wh-pt-11-pw1', '2', 30, 1],
    ['wh-pt-11-pw1', '36', 0, 1], ['wh-pt-11-pw2', '21', 32, 2],
    /* 合作仓寄存库存补充：支撑合作商工作台「寄存代发」待发货示例出库单 */
    ['wh-pt-11-pw1', '1', 24, 2], ['wh-pt-11-pw1', '5', 10, 2],
    ['wh-pt-11-pw2', '1', 10, 3], ['wh-pt-11-pw2', '5', 10, 3],
    /* 外部仓示例库存：库存发货选择外部仓时可用（含待发货外部仓出库单锁定） */
    ['wh-ext-01', '13', 8, 2], ['wh-ext-01', '1', 16, 3], ['wh-ext-01', '2', 14, 3], ['wh-ext-01', '5', 6, 3],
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
  const list: ReservationRecord[] = [];
  const reserve = (
    id: string, orderId: string, orderCode: string, customerName: string,
    warehouseId: string, productId: string, qty: number, createTime: string, outboundId?: string,
  ) => {
    const row = batches.find((b) => b.warehouseId === warehouseId && b.productId === productId);
    if (!row) return;
    row.reserved += qty;
    list.push({
      id, orderId, orderCode, customerName,
      warehouseId, warehouseName: row.warehouseName, productId, productName: row.productName,
      qty, outboundId, batchId: row.id, batchNo: row.batchNo,
      status: 'active', createTime,
    });
  };
  /* 自营待出库（自有仓）预留 */
  reserve('rsv_seed_1', 'eo9', 'XS-2612140001-LY11', '浦发银行', 'wh-ind-01', '13', 15, '2026-12-14 10:20', 'out_seed_3');
  /* 合作仓寄存代发（待合作商发货）预留：与 out_seed_7 ~ out_seed_10 一一对应 */
  reserve('rsv_seed_2', 'eo_self_pending_1', 'XS-2612190001-LY11', '华茗堂茶庄', 'wh-pt-11-pw1', '1', 8, '2026-12-20 09:30', 'out_seed_7');
  reserve('rsv_seed_3', 'eo_self_pending_1', 'XS-2612190001-LY11', '华茗堂茶庄', 'wh-pt-11-pw2', '1', 4, '2026-12-20 09:32', 'out_seed_8');
  reserve('rsv_seed_4', 'eo_self_pending_2', 'XS-2612190002-LY11', '国网采购中心', 'wh-pt-11-pw1', '2', 20, '2026-12-20 09:35', 'out_seed_9');
  reserve('rsv_seed_5', 'eo_self_pending_2', 'XS-2612190002-LY11', '国网采购中心', 'wh-pt-11-pw2', '5', 6, '2026-12-20 09:38', 'out_seed_10');
  /* 外部仓（待登记发货）预留：与 out_seed_16 ~ out_seed_18 一一对应 */
  reserve('rsv_seed_6', 'eo_self_pending_1', 'XS-2612190001-LY11', '华茗堂茶庄', 'wh-ext-01', '1', 8, '2026-12-21 09:10', 'out_seed_16');
  reserve('rsv_seed_7', 'eo_self_pending_2', 'XS-2612190002-LY11', '国网采购中心', 'wh-ext-01', '2', 10, '2026-12-21 09:14', 'out_seed_17');
  reserve('rsv_seed_8', 'eo_self_pending_2', 'XS-2612190002-LY11', '国网采购中心', 'wh-ext-01', '5', 4, '2026-12-21 09:18', 'out_seed_18');
  return list;
}

/* ── 单据 / 流水种子：全部引用商品主数据、仓库种子与真实订单/采购单号，覆盖各类状态 ── */
interface SeedDocs {
  inbounds: InboundDoc[];
  outbounds: OutboundDoc[];
  transfers: TransferDoc[];
  stocktakes: StocktakeDoc[];
  otherIos: OtherIoDoc[];
  salesShipments: SalesShipmentRecord[];
  movements: StockMovement[];
}

function seedInventoryDocs(warehouses: Warehouse[], batches: StockBatch[]): SeedDocs {
  const nameOf = (id: string) => productOf(id)?.name ?? id;
  const specOf = (id: string) => productOf(id)?.spec;
  const whName = (id: string) => warehouses.find((w) => w.id === id)?.name ?? id;
  const batchOf = (warehouseId: string, productId: string) => batches.find((b) => b.warehouseId === warehouseId && b.productId === productId);
  const batchNo = (warehouseId: string, productId: string) => batchOf(warehouseId, productId)?.batchNo ?? '—';
  const costOf = (productId: string, rate = 0.62) => Math.round((productOf(productId)?.salesPrice ?? 100) * rate);

  const inbounds: InboundDoc[] = [
    {
      id: 'in_seed_1', code: 'RK-2612010001', type: 'purchase', sourceCode: 'CG-2612010001-LY11',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'),
      items: [
        { productId: '1', productName: nameOf('1'), qty: 40, qualifiedQty: 40, unqualifiedQty: 0, batchNo: batchNo('wh-ind-01', '1'), productionDate: '2026-11-18', cost: costOf('1'), location: 'A-01' },
        { productId: '21', productName: nameOf('21'), qty: 200, qualifiedQty: 200, unqualifiedQty: 0, batchNo: batchNo('wh-ind-01', '21'), productionDate: '2026-11-20', cost: costOf('21'), location: 'B-02' },
      ],
      createTime: '2026-12-01 10:20', operator: '王仓管', remark: '备货采购到货，质检全部合格',
    },
    {
      id: 'in_seed_2', code: 'RK-2612020001', type: 'consign', sourceCode: 'CG-2612020001-LY11',
      warehouseId: 'wh-pt-11-pw1', warehouseName: whName('wh-pt-11-pw1'),
      items: [
        { productId: '15', productName: nameOf('15'), qty: 50, qualifiedQty: 50, unqualifiedQty: 0, batchNo: batchNo('wh-pt-11-pw1', '15'), productionDate: '2026-11-10', cost: costOf('15'), location: 'C-01' },
        { productId: '2', productName: nameOf('2'), qty: 30, qualifiedQty: 30, unqualifiedQty: 0, batchNo: batchNo('wh-pt-11-pw1', '2'), productionDate: '2026-11-12', cost: costOf('2'), location: 'C-02' },
      ],
      createTime: '2026-12-02 09:40', operator: '周仓管', remark: '寄存合作仓（云茶滨江中心仓）入库',
    },
    {
      id: 'in_seed_3', code: 'RK-2612030001', type: 'return', sourceCode: 'XS-2612060001TH02',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'),
      items: [
        { productId: '1', productName: nameOf('1'), qty: 1, qualifiedQty: 1, unqualifiedQty: 0, batchNo: batchNo('wh-ind-01', '1'), productionDate: '2026-11-18', cost: costOf('1'), location: 'A-01' },
      ],
      createTime: '2026-12-03 15:10', operator: '王仓管', remark: '客户退货，质检合格重新入库',
    },
    {
      id: 'in_seed_4', code: 'RK-2612040001', type: 'other', sourceCode: 'CCQT-2612030001',
      warehouseId: 'wh-ind-02', warehouseName: whName('wh-ind-02'),
      items: [
        { productId: '10', productName: nameOf('10'), qty: 30, qualifiedQty: 30, unqualifiedQty: 0, batchNo: batchNo('wh-ind-02', '10'), productionDate: '2026-11-25', cost: costOf('10'), location: 'A-02' },
      ],
      createTime: '2026-12-04 11:30', operator: '刘仓管', remark: '品牌方样品转库存',
    },
    {
      id: 'in_seed_5', code: 'RK-2612160001', type: 'consign', sourceCode: 'CG-2612160001-LY11',
      warehouseId: 'wh-pt-11-pw1', warehouseName: whName('wh-pt-11-pw1'),
      items: [
        { productId: '1', productName: nameOf('1'), qty: 24, qualifiedQty: 24, unqualifiedQty: 0, batchNo: batchNo('wh-pt-11-pw1', '1'), productionDate: '2026-11-20', cost: costOf('1'), location: 'C-03' },
        { productId: '5', productName: nameOf('5'), qty: 15, qualifiedQty: 15, unqualifiedQty: 0, batchNo: batchNo('wh-pt-11-pw1', '5'), productionDate: '2026-11-22', cost: costOf('5'), location: 'C-04' },
      ],
      createTime: '2026-12-16 10:00', operator: '周仓管', remark: '寄存合作仓（云茶滨江中心仓）补货入库',
    },
    {
      id: 'in_seed_6', code: 'RK-2612160002', type: 'consign', sourceCode: 'CG-2612160002-LY11',
      warehouseId: 'wh-pt-11-pw2', warehouseName: whName('wh-pt-11-pw2'),
      items: [
        { productId: '1', productName: nameOf('1'), qty: 10, qualifiedQty: 10, unqualifiedQty: 0, batchNo: batchNo('wh-pt-11-pw2', '1'), productionDate: '2026-11-20', cost: costOf('1'), location: 'C-05' },
        { productId: '5', productName: nameOf('5'), qty: 12, qualifiedQty: 12, unqualifiedQty: 0, batchNo: batchNo('wh-pt-11-pw2', '5'), productionDate: '2026-11-22', cost: costOf('5'), location: 'C-06' },
      ],
      createTime: '2026-12-16 11:00', operator: '吴仓管', remark: '寄存合作仓（云茶宁波分仓）补货入库',
    },
  ];

  const outbounds: OutboundDoc[] = [
    {
      id: 'out_seed_1', code: 'CK-261211-ZY0001', type: 'sales', sourceCode: 'XS-2612100001',
      orderId: 'eo4', orderCode: 'XS-2612100001-LY11', customerName: '浦发银行',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'), consign: false,
      items: [{ productId: '13', productName: nameOf('13'), qty: 10, batchNo: batchNo('wh-ind-01', '13'), cost: costOf('13') }],
      logisticsCompany: '顺丰速运', trackingNo: 'SF7301258801', status: 'done',
      createTime: '2026-12-11 09:10', operator: '王仓管',
    },
    {
      id: 'out_seed_2', code: 'CK-261212-HZ0001', type: 'sales', sourceCode: 'XS-2612120001',
      orderId: 'eo3', orderCode: 'XS-2612120001-LY11', customerName: '国网采购中心',
      warehouseId: 'wh-pt-11-pw1', warehouseName: whName('wh-pt-11-pw1'), consign: true,
      items: [{ productId: '36', productName: nameOf('36'), qty: 30, batchNo: batchNo('wh-pt-11-pw1', '36'), cost: costOf('36') }],
      logisticsCompany: '顺丰速运', trackingNo: 'SF7301269912', status: 'done',
      createTime: '2026-12-12 10:30', operator: '周仓管',
    },
    {
      id: 'out_seed_3', code: 'CK-261214-ZY0001', type: 'sales', sourceCode: 'XS-2612140001',
      orderId: 'eo9', orderCode: 'XS-2612140001-LY11', customerName: '浦发银行',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'), consign: false,
      items: [{ productId: '13', productName: nameOf('13'), qty: 15 }],
      status: 'pending', createTime: '2026-12-14 10:20', operator: '王仓管',
    },
    {
      id: 'out_seed_4', code: 'CK-261206-ZY0001', type: 'sales', sourceCode: 'XS-2612060001',
      orderId: 'eo7', orderCode: 'XS-2612060001-LY11', customerName: '华茗堂茶庄',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'), consign: false,
      items: [{ productId: '1', productName: nameOf('1'), qty: 2 }],
      status: 'void', createTime: '2026-12-08 14:00', operator: '王仓管',
    },
    {
      id: 'out_seed_5', code: 'CGTH-2612150001CK01', type: 'purchase_return', sourceCode: 'CGTH-2612150001',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'),
      items: [{ productId: '18', productName: nameOf('18'), qty: 4, batchNo: batchNo('wh-ind-01', '18'), cost: costOf('18'), reason: '到货数量短少，退回供应商' }],
      status: 'done', createTime: '2026-12-15 14:10', operator: '王仓管',
    },
    {
      id: 'out_seed_6', code: 'CCQT-2612060001', type: 'other', sourceCode: 'CCQT-2612060001',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'),
      items: [{ productId: '15', productName: nameOf('15'), qty: 2, batchNo: batchNo('wh-ind-01', '15'), cost: costOf('15'), reason: '包装破损报损' }],
      status: 'done', createTime: '2026-12-06 16:00', operator: '王仓管',
    },
    /* ── 寄存代发示例：库存发货选择合作仓（云茶供应链名下合作仓）生成，待合作商在「供货订单」按出库单发货 ── */
    {
      id: 'out_seed_7', code: 'CK-261220-HZ0001', type: 'sales', sourceCode: 'XS-2612190001',
      orderId: 'eo_self_pending_1', orderCode: 'XS-2612190001-LY11', customerName: '华茗堂茶庄',
      warehouseId: 'wh-pt-11-pw1', warehouseName: whName('wh-pt-11-pw1'), consign: true,
      items: [{ productId: '1', productName: nameOf('1'), qty: 8, batchNo: batchNo('wh-pt-11-pw1', '1'), cost: costOf('1') }],
      status: 'pending', createTime: '2026-12-20 09:30', operator: '运营老陈',
    },
    {
      id: 'out_seed_8', code: 'CK-261220-HZ0002', type: 'sales', sourceCode: 'XS-2612190001',
      orderId: 'eo_self_pending_1', orderCode: 'XS-2612190001-LY11', customerName: '华茗堂茶庄',
      warehouseId: 'wh-pt-11-pw2', warehouseName: whName('wh-pt-11-pw2'), consign: true,
      items: [{ productId: '1', productName: nameOf('1'), qty: 4, batchNo: batchNo('wh-pt-11-pw2', '1'), cost: costOf('1') }],
      status: 'pending', createTime: '2026-12-20 09:32', operator: '运营老陈',
    },
    {
      id: 'out_seed_9', code: 'CK-261220-HZ0003', type: 'sales', sourceCode: 'XS-2612190002',
      orderId: 'eo_self_pending_2', orderCode: 'XS-2612190002-LY11', customerName: '国网采购中心',
      warehouseId: 'wh-pt-11-pw1', warehouseName: whName('wh-pt-11-pw1'), consign: true,
      items: [{ productId: '2', productName: nameOf('2'), qty: 20, batchNo: batchNo('wh-pt-11-pw1', '2'), cost: costOf('2') }],
      status: 'pending', createTime: '2026-12-20 09:35', operator: '运营老陈',
    },
    {
      id: 'out_seed_10', code: 'CK-261220-HZ0004', type: 'sales', sourceCode: 'XS-2612190002',
      orderId: 'eo_self_pending_2', orderCode: 'XS-2612190002-LY11', customerName: '国网采购中心',
      warehouseId: 'wh-pt-11-pw2', warehouseName: whName('wh-pt-11-pw2'), consign: true,
      items: [{ productId: '5', productName: nameOf('5'), qty: 6, batchNo: batchNo('wh-pt-11-pw2', '5'), cost: costOf('5') }],
      status: 'pending', createTime: '2026-12-20 09:38', operator: '运营老陈',
    },
    /* ── 已完成寄存代发示例：合作商已发货，对应仓储 › 库存流水中的「寄存代发（合作仓出库）」记录 ── */
    {
      id: 'out_seed_11', code: 'CK-261218-HZ0001', type: 'sales', sourceCode: 'XS-2612170001',
      orderCode: 'XS-2612170001-LY11', customerName: '茶里王国',
      warehouseId: 'wh-pt-11-pw1', warehouseName: whName('wh-pt-11-pw1'), consign: true,
      items: [{ productId: '15', productName: nameOf('15'), qty: 6, batchNo: batchNo('wh-pt-11-pw1', '15'), cost: costOf('15') }],
      logisticsCompany: '顺丰速运', trackingNo: 'SF7301255201', status: 'done', createTime: '2026-12-18 14:20', operator: '周仓管',
    },
    {
      id: 'out_seed_12', code: 'CK-261218-HZ0002', type: 'sales', sourceCode: 'XS-2612180001',
      orderCode: 'XS-2612180001-LY11', customerName: '华茗堂茶庄',
      warehouseId: 'wh-pt-11-pw1', warehouseName: whName('wh-pt-11-pw1'), consign: true,
      items: [{ productId: '15', productName: nameOf('15'), qty: 4, batchNo: batchNo('wh-pt-11-pw1', '15'), cost: costOf('15') }],
      logisticsCompany: '中通快递', trackingNo: 'ZT7301268802', status: 'done', createTime: '2026-12-18 16:10', operator: '周仓管',
    },
    {
      id: 'out_seed_13', code: 'CK-261219-HZ0001', type: 'sales', sourceCode: 'XS-2612190003',
      orderCode: 'XS-2612190003-LY11', customerName: '浦发银行',
      warehouseId: 'wh-pt-11-pw2', warehouseName: whName('wh-pt-11-pw2'), consign: true,
      items: [{ productId: '21', productName: nameOf('21'), qty: 8, batchNo: batchNo('wh-pt-11-pw2', '21'), cost: costOf('21') }],
      logisticsCompany: '顺丰速运', trackingNo: 'SF7301271103', status: 'done', createTime: '2026-12-19 10:40', operator: '吴仓管',
    },
    {
      id: 'out_seed_14', code: 'CK-261220-HZ0005', type: 'sales', sourceCode: 'XS-2612200001',
      orderCode: 'XS-2612200001-LY11', customerName: '国网采购中心',
      warehouseId: 'wh-pt-11-pw1', warehouseName: whName('wh-pt-11-pw1'), consign: true,
      items: [{ productId: '5', productName: nameOf('5'), qty: 5, batchNo: batchNo('wh-pt-11-pw1', '5'), cost: costOf('5') }],
      logisticsCompany: '京东物流', trackingNo: 'JD0031889905', status: 'done', createTime: '2026-12-20 16:05', operator: '周仓管',
    },
    {
      id: 'out_seed_15', code: 'CK-261220-HZ0006', type: 'sales', sourceCode: 'XS-2612200002',
      orderCode: 'XS-2612200002-LY11', customerName: '华茗堂茶庄',
      warehouseId: 'wh-pt-11-pw2', warehouseName: whName('wh-pt-11-pw2'), consign: true,
      items: [{ productId: '5', productName: nameOf('5'), qty: 2, batchNo: batchNo('wh-pt-11-pw2', '5'), cost: costOf('5') }],
      logisticsCompany: '中通快递', trackingNo: 'ZT7301271106', status: 'done', createTime: '2026-12-20 16:20', operator: '吴仓管',
    },
    /* ── 外部仓出库示例：待出库（联系外部仓拣货后在此登记发货），销售出库与自营出库作业均展示 ── */
    {
      id: 'out_seed_16', code: 'CK-261221-WB0001', type: 'sales', sourceCode: 'XS-2612190001',
      orderId: 'eo_self_pending_1', orderCode: 'XS-2612190001-LY11', customerName: '华茗堂茶庄',
      warehouseId: 'wh-ext-01', warehouseName: whName('wh-ext-01'), consign: false,
      items: [{ productId: '1', productName: nameOf('1'), qty: 8, batchNo: batchNo('wh-ext-01', '1'), cost: costOf('1') }],
      status: 'pending', createTime: '2026-12-21 09:10', operator: '运营老陈',
    },
    {
      id: 'out_seed_17', code: 'CK-261221-WB0002', type: 'sales', sourceCode: 'XS-2612190002',
      orderId: 'eo_self_pending_2', orderCode: 'XS-2612190002-LY11', customerName: '国网采购中心',
      warehouseId: 'wh-ext-01', warehouseName: whName('wh-ext-01'), consign: false,
      items: [{ productId: '2', productName: nameOf('2'), qty: 10, batchNo: batchNo('wh-ext-01', '2'), cost: costOf('2') }],
      status: 'pending', createTime: '2026-12-21 09:14', operator: '运营老陈',
    },
    {
      id: 'out_seed_18', code: 'CK-261221-WB0003', type: 'sales', sourceCode: 'XS-2612190002',
      orderId: 'eo_self_pending_2', orderCode: 'XS-2612190002-LY11', customerName: '国网采购中心',
      warehouseId: 'wh-ext-01', warehouseName: whName('wh-ext-01'), consign: false,
      items: [{ productId: '5', productName: nameOf('5'), qty: 4, batchNo: batchNo('wh-ext-01', '5'), cost: costOf('5') }],
      status: 'pending', createTime: '2026-12-21 09:18', operator: '运营老陈',
    },
    /* ── 外部仓已完成示例 ── */
    {
      id: 'out_seed_19', code: 'CK-261219-WB0002', type: 'sales', sourceCode: 'XS-2612170001',
      orderCode: 'XS-2612170001-LY11', customerName: '茶里王国',
      warehouseId: 'wh-ext-01', warehouseName: whName('wh-ext-01'), consign: false,
      items: [{ productId: '13', productName: nameOf('13'), qty: 10, batchNo: batchNo('wh-ext-01', '13'), cost: costOf('13') }],
      logisticsCompany: '京东物流', trackingNo: 'JD0031887710', status: 'done', createTime: '2026-12-19 15:30', operator: '运营老陈',
    },
  ];

  const transfers: TransferDoc[] = [
    {
      id: 'tr_seed_1', code: 'CCDB-2612180001',
      fromWarehouseId: 'wh-ind-01', fromWarehouseName: whName('wh-ind-01'),
      toWarehouseId: 'wh-ind-03', toWarehouseName: whName('wh-ind-03'),
      items: [{ productId: '2', productName: nameOf('2'), qty: 10 }],
      status: 'pending', createTime: '2026-12-18 09:00',
    },
    {
      id: 'tr_seed_2', code: 'CCDB-2612170001',
      fromWarehouseId: 'wh-ind-01', fromWarehouseName: whName('wh-ind-01'),
      toWarehouseId: 'wh-ind-02', toWarehouseName: whName('wh-ind-02'),
      items: [{ productId: '1', productName: nameOf('1'), qty: 10 }],
      status: 'in_transit', createTime: '2026-12-17 10:00',
    },
    {
      id: 'tr_seed_3', code: 'CCDB-2612100001',
      fromWarehouseId: 'wh-ind-05', fromWarehouseName: whName('wh-ind-05'),
      toWarehouseId: 'wh-ind-01', toWarehouseName: whName('wh-ind-01'),
      items: [{ productId: '15', productName: nameOf('15'), qty: 20, receivedQty: 20 }],
      status: 'done', createTime: '2026-12-10 09:00', receiveTime: '2026-12-12 15:00',
    },
  ];

  const stocktakes: StocktakeDoc[] = [
    {
      id: 'st_seed_1', code: 'CCPD-2612180001', warehouseId: 'wh-ind-02', warehouseName: whName('wh-ind-02'),
      items: [
        { productId: '10', productName: nameOf('10'), batchNo: batchNo('wh-ind-02', '10'), bookQty: batchOf('wh-ind-02', '10')?.qty ?? 30, actualQty: batchOf('wh-ind-02', '10')?.qty ?? 30 },
        { productId: '15', productName: nameOf('15'), batchNo: batchNo('wh-ind-02', '15'), bookQty: batchOf('wh-ind-02', '15')?.qty ?? 60, actualQty: batchOf('wh-ind-02', '15')?.qty ?? 60 },
      ],
      status: 'counting', createTime: '2026-12-18 10:00', operator: '刘仓管',
    },
    {
      id: 'st_seed_2', code: 'CCPD-2612170001', warehouseId: 'wh-ind-03', warehouseName: whName('wh-ind-03'),
      items: [
        { productId: '1', productName: nameOf('1'), batchNo: batchNo('wh-ind-03', '1'), bookQty: batchOf('wh-ind-03', '1')?.qty ?? 20, actualQty: Math.max(0, (batchOf('wh-ind-03', '1')?.qty ?? 20) - 1) },
        { productId: '2', productName: nameOf('2'), batchNo: batchNo('wh-ind-03', '2'), bookQty: batchOf('wh-ind-03', '2')?.qty ?? 60, actualQty: batchOf('wh-ind-03', '2')?.qty ?? 60 },
      ],
      status: 'pending_review', createTime: '2026-12-17 14:00', operator: '沈仓管',
    },
    {
      id: 'st_seed_3', code: 'CCPD-2612050001', warehouseId: 'wh-ind-04', warehouseName: whName('wh-ind-04'),
      items: [
        { productId: '13', productName: nameOf('13'), batchNo: batchNo('wh-ind-04', '13'), bookQty: batchOf('wh-ind-04', '13')?.qty ?? 10, actualQty: batchOf('wh-ind-04', '13')?.qty ?? 10 },
      ],
      status: 'done', createTime: '2026-12-05 09:30', operator: '吴仓管',
    },
  ];

  const otherIos: OtherIoDoc[] = [
    {
      id: 'oi_seed_1', code: 'CCQT-2612180001', direction: 'in', type: '样品入库',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'),
      items: [{ productId: '21', productName: nameOf('21'), qty: 5, batchNo: 'QT20261218001', productionDate: '2026-11-28', cost: costOf('21') }],
      reason: '品牌方赠送样品入库', status: 'pending', createTime: '2026-12-18 11:00', operator: '王仓管',
    },
    {
      id: 'oi_seed_2', code: 'CCQT-2612050001', direction: 'in', type: '赠品入库',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'),
      items: [{ productId: '15', productName: nameOf('15'), qty: 10, batchNo: 'QT20261205001', productionDate: '2026-11-20', cost: costOf('15') }],
      reason: '活动赠品补录入库', status: 'done', createTime: '2026-12-05 11:20', operator: '王仓管',
    },
    {
      id: 'oi_seed_3', code: 'CCQT-2612180002', direction: 'out', type: '领用出库',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'),
      items: [{ productId: '21', productName: nameOf('21'), qty: 3 }],
      reason: '市场部品鉴活动领用', status: 'pending', createTime: '2026-12-18 15:00', operator: '王仓管',
    },
    {
      id: 'oi_seed_4', code: 'CCQT-2612060001', direction: 'out', type: '报损出库',
      warehouseId: 'wh-ind-01', warehouseName: whName('wh-ind-01'),
      items: [{ productId: '15', productName: nameOf('15'), qty: 2 }],
      reason: '包装破损报损', status: 'done', createTime: '2026-12-06 16:00', operator: '王仓管',
    },
  ];

  const salesShipments: SalesShipmentRecord[] = [
    {
      id: 'ss_seed_1', code: 'PKG-2612100001-01', orderCode: 'XS-2612100001-LY11', outboundCode: 'CK-261211-ZY0001',
      logisticsCompany: '顺丰速运', trackingNo: 'SF7301258801',
      items: [{ productId: '13', productName: nameOf('13'), qty: 10 }],
      time: '2026-12-11 09:40', status: 'delivered',
    },
    {
      id: 'ss_seed_2', code: 'PKG-2612120001-01', orderCode: 'XS-2612120001-LY11', outboundCode: 'CK-261212-HZ0001',
      logisticsCompany: '顺丰速运', trackingNo: 'SF7301269912',
      items: [{ productId: '36', productName: nameOf('36'), qty: 30 }],
      time: '2026-12-12 11:00', status: 'shipped',
    },
    {
      id: 'ss_seed_3', code: 'PKG-2612140004-01', orderCode: 'XS-2612140004-LY11',
      logisticsCompany: '德邦物流', trackingNo: 'DB6720158802',
      items: [{ productId: '7', productName: nameOf('7'), qty: 12 }],
      time: '2026-12-15 09:50', status: 'shipped',
    },
    {
      id: 'ss_seed_4', code: 'PKG-2612060001-01', orderCode: 'XS-2612060001-LY11', outboundCode: 'CK-261206-ZY0001',
      logisticsCompany: '顺丰速运', trackingNo: 'SF7301240001',
      items: [{ productId: '1', productName: nameOf('1'), qty: 2 }],
      time: '2026-12-08 14:30', status: 'void',
    },
  ];

  const m = (
    time: string, bizType: StockMovement['bizType'], docCode: string, warehouseId: string,
    productId: string, batch: string, changeQty: number, afterQty: number, operator: string, remark?: string,
  ): StockMovement => ({
    id: `mv_seed_${time}_${productId}_${docCode}`, time, bizType, docCode,
    warehouseId, warehouseName: whName(warehouseId),
    productId, productName: nameOf(productId), batchNo: batch, changeQty, afterQty, operator, remark,
  });

  const movements: StockMovement[] = [
    m('2026-12-01 10:20', '采购入库', 'RK-2612010001', 'wh-ind-01', '1', batchNo('wh-ind-01', '1'), 40, batchOf('wh-ind-01', '1')?.qty ?? 40, '王仓管', '备货采购到货'),
    m('2026-12-01 10:20', '采购入库', 'RK-2612010001', 'wh-ind-01', '21', batchNo('wh-ind-01', '21'), 200, batchOf('wh-ind-01', '21')?.qty ?? 200, '王仓管', '备货采购到货'),
    m('2026-12-02 09:40', '寄存入库', 'RK-2612020001', 'wh-pt-11-pw1', '15', batchNo('wh-pt-11-pw1', '15'), 50, batchOf('wh-pt-11-pw1', '15')?.qty ?? 50, '周仓管', '寄存合作仓'),
    m('2026-12-02 09:40', '寄存入库', 'RK-2612020001', 'wh-pt-11-pw1', '2', batchNo('wh-pt-11-pw1', '2'), 30, batchOf('wh-pt-11-pw1', '2')?.qty ?? 30, '周仓管', '寄存合作仓'),
    m('2026-12-16 10:00', '寄存入库', 'RK-2612160001', 'wh-pt-11-pw1', '1', batchNo('wh-pt-11-pw1', '1'), 24, batchOf('wh-pt-11-pw1', '1')?.qty ?? 24, '周仓管', '寄存合作仓补货'),
    m('2026-12-16 10:00', '寄存入库', 'RK-2612160001', 'wh-pt-11-pw1', '5', batchNo('wh-pt-11-pw1', '5'), 15, 15, '周仓管', '寄存合作仓补货'),
    m('2026-12-16 11:00', '寄存入库', 'RK-2612160002', 'wh-pt-11-pw2', '1', batchNo('wh-pt-11-pw2', '1'), 10, 10, '吴仓管', '寄存合作仓补货'),
    m('2026-12-16 11:00', '寄存入库', 'RK-2612160002', 'wh-pt-11-pw2', '5', batchNo('wh-pt-11-pw2', '5'), 12, 12, '吴仓管', '寄存合作仓补货'),
    m('2026-12-03 15:10', '退货入库', 'RK-2612030001', 'wh-ind-01', '1', batchNo('wh-ind-01', '1'), 1, (batchOf('wh-ind-01', '1')?.qty ?? 40) + 1, '王仓管', '客户退货质检合格'),
    m('2026-12-04 11:30', '其他入库', 'RK-2612040001', 'wh-ind-02', '10', batchNo('wh-ind-02', '10'), 30, batchOf('wh-ind-02', '10')?.qty ?? 30, '刘仓管', '样品转库存'),
    m('2026-12-05 11:20', '其他入库', 'CCQT-2612050001', 'wh-ind-01', '15', batchNo('wh-ind-01', '15'), 10, (batchOf('wh-ind-01', '15')?.qty ?? 80) + 10, '王仓管', '活动赠品补录'),
    m('2026-12-06 16:00', '其他出库', 'CCQT-2612060001', 'wh-ind-01', '15', batchNo('wh-ind-01', '15'), -2, batchOf('wh-ind-01', '15')?.qty ?? 80, '王仓管', '包装破损报损'),
    m('2026-12-10 18:00', '调拨出库', 'CCDB-2612100001', 'wh-ind-05', '15', batchNo('wh-ind-05', '15'), -20, batchOf('wh-ind-05', '15')?.qty ?? 60, '仓管', '调往杭州总仓'),
    m('2026-12-11 09:40', '销售出库', 'CK-261211-ZY0001', 'wh-ind-01', '13', batchNo('wh-ind-01', '13'), -10, batchOf('wh-ind-01', '13')?.qty ?? 20, '王仓管', '浦发银行订单出库'),
    m('2026-12-12 11:00', '销售出库', 'CK-261212-HZ0001', 'wh-pt-11-pw1', '36', batchNo('wh-pt-11-pw1', '36'), -30, batchOf('wh-pt-11-pw1', '36')?.qty ?? 0, '周仓管', '国网采购中心订单寄存出库'),
    /* 合作仓寄存代发完成流水：来源出库单与 out_seed_11 ~ out_seed_15 一一对应 */
    m('2026-12-18 14:20', '销售出库', 'CK-261218-HZ0001', 'wh-pt-11-pw1', '15', batchNo('wh-pt-11-pw1', '15'), -6, 44, '周仓管', '寄存代发（合作仓出库）'),
    m('2026-12-18 16:10', '销售出库', 'CK-261218-HZ0002', 'wh-pt-11-pw1', '15', batchNo('wh-pt-11-pw1', '15'), -4, 40, '周仓管', '寄存代发（合作仓出库）'),
    m('2026-12-19 10:40', '销售出库', 'CK-261219-HZ0001', 'wh-pt-11-pw2', '21', batchNo('wh-pt-11-pw2', '21'), -8, 32, '吴仓管', '寄存代发（合作仓出库）'),
    m('2026-12-20 16:05', '销售出库', 'CK-261220-HZ0005', 'wh-pt-11-pw1', '5', batchNo('wh-pt-11-pw1', '5'), -5, 10, '周仓管', '寄存代发（合作仓出库）'),
    m('2026-12-20 16:20', '销售出库', 'CK-261220-HZ0006', 'wh-pt-11-pw2', '5', batchNo('wh-pt-11-pw2', '5'), -2, 10, '吴仓管', '寄存代发（合作仓出库）'),
    /* 外部仓出库流水 */
    m('2026-12-19 15:30', '销售出库', 'CK-261219-WB0002', 'wh-ext-01', '13', batchNo('wh-ext-01', '13'), -10, 8, '运营老陈', '外部仓出库'),
    m('2026-12-12 15:00', '调拨入库', 'CCDB-2612100001', 'wh-ind-01', '15', batchNo('wh-ind-01', '15'), 20, (batchOf('wh-ind-01', '15')?.qty ?? 80) + 20, '王仓管', '云南总仓调入'),
    m('2026-12-15 14:10', '采购退货出库', 'CGTH-2612150001CK01', 'wh-ind-01', '18', batchNo('wh-ind-01', '18'), -4, (batchOf('wh-ind-01', '18')?.qty ?? 60) - 4, '王仓管', '退回云南大益茶业'),
    m('2026-12-15 16:00', '盘盈', 'CCPD-2612140001', 'wh-ind-04', '13', batchNo('wh-ind-04', '13'), 1, (batchOf('wh-ind-04', '13')?.qty ?? 10) + 1, '采购经理', '盘点多出 1 罐'),
    m('2026-12-15 16:00', '盘亏', 'CCPD-2612140001', 'wh-ind-03', '11', batchNo('wh-ind-03', '11'), -1, (batchOf('wh-ind-03', '11')?.qty ?? 40) - 1, '采购经理', '盘点短少 1 罐'),
  ];

  return { inbounds, outbounds, transfers, stocktakes, otherIos, salesShipments, movements };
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
  /** 库存规则：寄存库存库龄提醒天数 */
  consignAgeDays: number;

  /* ── 库存规则 ── */
  saveInventoryRules: (input: { safetyStock: Record<string, number>; expiryDays: number; consignAgeDays?: number }) => void;

  /* ── 仓库档案 ── */
  addWarehouse: (input: Omit<Warehouse, 'id'> & { id?: string }) => void;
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
  /** 寄存库存台账：合作仓 × 商品 × 批次（含库龄与金额） */
  consignStockRows: () => (StockBatch & { supplierName: string; age: number; value: number })[];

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
  /** 释放一组预留记录（按锁定批次回退） */
  releaseRecords: (targets: ReservationRecord[]) => void;
  releaseByOrder: (orderId: string) => void;
  /** 释放某张出库单的预留 */
  releaseByOutbound: (outboundId: string) => void;
  createSalesOutbound: (input: {
    orderId: string; orderCode: string; customerName?: string; warehouseId: string;
    items: { productId: string; qty: number }[]; operator?: string; reserve?: boolean;
  }) => { ok: boolean; msg: string; doc?: OutboundDoc };
  pickOutbound: (id: string, input: { logisticsCompany: string; trackingNo: string; operator?: string; picks?: { productId: string; qty: number; batchNo?: string }[]; shortReason?: string; mergePackageCode?: string }) => { ok: boolean; msg: string; lines?: { productId: string; productName: string; qty: number }[] };
  voidOutbound: (id: string, reason?: string) => { ok: boolean; msg: string };
  /** 自营确认到货自动生成的出库单 */
  confirmAutoOutbound: (id: string) => { ok: boolean; msg: string };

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
  /** 部分发货拆出新履约单后，将内部销售包裹记录关联到新履约单号 */
  updateSalesShipmentOrderCode: (code: string, orderCode: string) => void;
  /** 部分发货拆单后，将已完成出库单及对应打包记录改挂到新履约单 */
  reassignOutbound: (id: string, target: { orderId: string; orderCode: string }) => void;
  deliverSalesShipment: (code: string) => void;
}

export const useInventoryStore = create<InventoryState>((set, get) => {
  const warehouses = seedWarehouses();
  const batches = seedBatches(warehouses);
  const reservations = seedReservations(batches);
  const seedDocs = seedInventoryDocs(warehouses, batches);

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

  return {
    warehouses, batches, reservations,
    movements: seedDocs.movements,
    inbounds: seedDocs.inbounds,
    outbounds: seedDocs.outbounds,
    transfers: seedDocs.transfers,
    stocktakes: seedDocs.stocktakes,
    otherIos: seedDocs.otherIos,
    salesShipments: seedDocs.salesShipments,
    safetyStock: loadSafetyStock(),
    expiryDays: loadExpiryDays(),
    consignAgeDays: loadConsignAgeDays(),

    addWarehouse: (input) => set((s) => ({ warehouses: [...s.warehouses, { ...input, id: input.id || `wh_${Date.now()}` }] })),
    updateWarehouse: (id, patch) => set((s) => ({ warehouses: s.warehouses.map((w) => (w.id === id ? { ...w, ...patch } : w)) })),
    saveInventoryRules: ({ safetyStock, expiryDays, consignAgeDays }) => {
      writeStorage(SAFETY_KEY, JSON.stringify(safetyStock));
      writeStorage(EXPIRY_KEY, String(expiryDays));
      const nextAge = consignAgeDays ?? get().consignAgeDays;
      writeStorage(CONSIGN_AGE_KEY, String(nextAge));
      set({ safetyStock, expiryDays, consignAgeDays: nextAge });
    },
    /** 寄存库存台账：合作仓 × 商品 × 批次（含库龄与金额） */
    consignStockRows: () => {
      const inv = get();
      const todayTs = Date.now();
      return inv.batches
        .filter((b) => b.qty > 0 && inv.warehouses.find((w) => w.id === b.warehouseId)?.category === 'partner')
        .map((b) => {
          const wh = inv.warehouses.find((w) => w.id === b.warehouseId);
          const age = Math.max(0, Math.floor((todayTs - new Date(b.inboundTime.replace(' ', 'T')).getTime()) / 86400000));
          return { ...b, supplierName: wh?.ownership ?? wh?.supplierName ?? '—', age, value: b.qty * b.cost };
        })
        .sort((a, b) => b.age - a.age);
    },
    defaultInboundWarehouse: () => get().warehouses.find((w) => (w.category === 'independent' || w.category === 'store') && w.enabled),
    defaultOutboundWarehouse: () => get().warehouses.find((w) => (w.category === 'independent' || w.category === 'store') && w.enabled),
    ownWarehouses: () => get().warehouses.filter((w) => w.category === 'independent' || w.category === 'store'),
    consignWarehouses: (productId) => get().warehouses.filter((w) => w.category === 'partner' && w.enabled
      && (w.acceptsConsignment ?? true)
      && (!productId || get().batches.some((b) => b.warehouseId === w.id && b.productId === productId && b.qty - b.reserved > 0))),

    availableOf: (productId, warehouseId) => get().batches
      .filter((b) => b.productId === productId && (!warehouseId || b.warehouseId === warehouseId))
      .reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0),
    ownAvailableOf: (productId) => get().batches
      .filter((b) => {
        if (b.productId !== productId) return false;
        const c = get().warehouses.find((w) => w.id === b.warehouseId)?.category;
        return c === 'independent' || c === 'store';
      })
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
      const isOwn = (id: string) => {
        const c = get().warehouses.find((w) => w.id === id)?.category;
        return c === 'independent' || c === 'store';
      };
      const available = rows.reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0);
      return {
        available,
        ownAvailable: rows.filter((b) => isOwn(b.warehouseId)).reduce((s, b) => s + Math.max(0, b.qty - b.reserved - b.unavailable), 0),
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
              qty: it.qualifiedQty, reserved: 0, unavailable: 0, inTransit: 0,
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

    /* 预留按批次锁定：每条预留记录对应一个批次，并归属到具体出库单 */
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
            records.push({
              id: `rsv_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
              orderId, orderCode, customerName, warehouseId, warehouseName: w?.name ?? warehouseId,
              productId: it.productId, productName: productOf(it.productId)?.name ?? it.productId,
              qty: take, outboundId, batchId: b.id, batchNo: b.batchNo, status: 'active', createTime: nowMin(),
            });
            left -= take;
          }
        }
        return { batches, reservations: [...records, ...s.reservations] };
      });
      return { ok: true, msg: '预留成功' };
    },
    /** 释放某条预留记录：按锁定批次回退 */
    releaseRecords: (targets: ReservationRecord[]) => {
      if (targets.length === 0) return {};
      const ids = new Set(targets.map((r) => r.id));
      set((s) => {
        let batches = [...s.batches];
        for (const r of targets) {
          let left = r.qty;
          const rows = r.batchId
            ? batches.filter((x) => x.id === r.batchId)
            : batches.filter((x) => x.warehouseId === r.warehouseId && x.productId === r.productId).sort((a, b2) => a.inboundTime.localeCompare(b2.inboundTime));
          for (const b of rows) {
            if (left <= 0) break;
            const take = Math.min(b.reserved, left);
            if (take <= 0) continue;
            batches = batches.map((x) => (x.id === b.id ? { ...x, reserved: x.reserved - take } : x));
            left -= take;
          }
        }
        return { batches, reservations: s.reservations.map((r) => (ids.has(r.id) ? { ...r, status: 'released' as const } : r)) };
      });
    },
    releaseByOrder: (orderId) => { get().releaseRecords(get().reservations.filter((r) => r.orderId === orderId && r.status === 'active')); },
    /** 释放某张出库单的预留（多张出库单时只释放本单，不动其他出库单的预留） */
    releaseByOutbound: (outboundId) => { get().releaseRecords(get().reservations.filter((r) => r.status === 'active' && r.outboundId === outboundId)); },
    /** 自营确认到货自动生成的出库单：确认后仓库才能出库 */
    confirmAutoOutbound: (id) => {
      const doc = get().outbounds.find((x) => x.id === id);
      if (!doc || !doc.auto || doc.status !== 'pending') return { ok: false, msg: '出库单不存在或已处理' };
      set((s) => ({ outbounds: s.outbounds.map((x) => (x.id === id ? { ...x, auto: false } : x)) }));
      return { ok: true, msg: `出库单 ${doc.code} 已确认，仓库可以出库` };
    },
    createSalesOutbound: ({ orderId, orderCode, customerName, warehouseId, items, operator = '系统', reserve = true }) => {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      if (!w) return { ok: false, msg: '发货仓不存在' };
      /* 先按仓汇总校验可用，再一次性写入预留与出库单 */
      const merged = new Map<string, number>();
      for (const it of items) merged.set(it.productId, (merged.get(it.productId) ?? 0) + it.qty);
      const lines = [...merged].map(([productId, qty]) => ({ productId, qty })).filter((x) => x.qty > 0);
      if (reserve) {
        for (const it of lines) {
          const available = get().availableOf(it.productId, warehouseId);
          if (available < it.qty) return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 在 ${w.name} 的可用库存不足（可用 ${available}）` };
        }
      }
      const code = genOutboundCode(w, get().outbounds.map((x) => x.code));
      const doc: OutboundDoc = {
        id: `out_${Date.now()}_${Math.floor(Math.random() * 1000)}`, code, type: 'sales', sourceCode: orderCode, orderId, orderCode, customerName,
        warehouseId, warehouseName: w.name, consign: w.category === 'partner',
        items: lines.map((it) => ({ productId: it.productId, productName: productOf(it.productId)?.name ?? it.productId, qty: it.qty })),
        status: 'pending', createTime: nowMin(), operator,
      };
      if (reserve) {
        const r = get().reserve({ orderId, orderCode, customerName, warehouseId, items: lines, outboundId: doc.id });
        if (!r.ok) return r;
      }
      set((s) => ({ outbounds: [doc, ...s.outbounds] }));
      return { ok: true, msg: '出库单已生成', doc };
    },
    /**
     * 拣货出库：按「先全部校验、再一次性写入」执行。
     * - 批次可改：picks 带批次号时按指定批次扣减（可用 = 可用 + 本出库单锁定的预留）
     * - 实拣：默认等于应拣；小于应拣必须填原因，差额回到履约单「待安排」，预留释放，出库单按实拣完成
     */
    pickOutbound: (id, { logisticsCompany, trackingNo, operator = '仓管', picks, shortReason, mergePackageCode }) => {
      const doc = get().outbounds.find((x) => x.id === id);
      if (!doc || doc.status !== 'pending') return { ok: false, msg: '出库单不存在或已处理' };
      if (doc.auto) return { ok: false, msg: '该出库单为到货自动生成，需自营运营在自营订单中确认出库后，仓库才能出库' };
      if (!logisticsCompany.trim() || !trackingNo.trim()) return { ok: false, msg: '请填写快递公司和单号' };
      if (mergePackageCode && !get().salesShipments.some((x) => x.code === mergePackageCode)) return { ok: false, msg: '要合并的包裹不存在' };
      const ownReserved = (batchId: string, productId: string) => get().reservations
        .filter((r) => r.outboundId === id && r.status === 'active' && r.productId === productId && r.batchId === batchId)
        .reduce((s, r) => s + r.qty, 0);
      type Part = { batch: StockBatch; qty: number };
      const plan: { productId: string; qty: number; parts: Part[] }[] = [];
      for (const it of doc.items) {
        const picked = picks?.filter((p) => p.productId === it.productId) ?? [];
        const pickQty = picks ? picked.reduce((s, p) => s + p.qty, 0) : it.qty;
        if (pickQty > it.qty) return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 实拣数量不能超过应拣数量（${it.qty}）` };
        /* 合作仓寄存代发：不支持部分发货 / 短拣，缺货须由合作商自行备货后整单发出 */
        if (doc.consign && pickQty < it.qty) {
          return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 寄存代发不支持部分发货，请备齐库存后整单发出` };
        }
        if (pickQty < it.qty && !shortReason?.trim()) return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 实拣少于应拣，请填写短拣原因` };
        const parts: Part[] = [];
        let assigned = 0;
        /* 改选批次：逐条校验批次存在、可用充足 */
        for (const p of picked.filter((x) => x.batchNo)) {
          const batch = get().batches.find((b) => b.warehouseId === doc.warehouseId && b.productId === it.productId && b.batchNo === p.batchNo && b.qty > 0);
          if (!batch) return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 在本仓没有批次 ${p.batchNo}` };
          const usable = Math.max(0, batch.qty - batch.unavailable - batch.reserved) + ownReserved(batch.id, it.productId);
          const used = parts.filter((x) => x.batch.id === batch.id).reduce((s, x) => s + x.qty, 0);
          if (p.qty > usable - used + 0.001) return { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 批次 ${p.batchNo} 可出库数量不足（${Math.max(0, usable - used)}）` };
          parts.push({ batch, qty: p.qty });
          assigned += p.qty;
        }
        /* 未指定批次的部分：先进先出，优先消耗本出库单锁定的批次 */
        let left = pickQty - assigned;
        const rows = get().batches.filter((b) => b.warehouseId === doc.warehouseId && b.productId === it.productId && b.qty > 0)
          .sort((a, b) => Number(ownReserved(b.id, it.productId) > 0) - Number(ownReserved(a.id, it.productId) > 0) || a.inboundTime.localeCompare(b.inboundTime));
        for (const b of rows) {
          if (left <= 0) break;
          const used = parts.filter((x) => x.batch.id === b.id).reduce((s, x) => s + x.qty, 0);
          const usable = Math.max(0, b.qty - b.unavailable - b.reserved) + ownReserved(b.id, it.productId);
          const take = Math.min(usable - used, left);
          if (take <= 0) continue;
          const exist = parts.find((x) => x.batch.id === b.id);
          if (exist) exist.qty += take; else parts.push({ batch: b, qty: take });
          left -= take;
        }
        if (left > 0.001) {
          return doc.consign
            ? { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 寄存库存不足（缺 ${left}），寄存代发不支持部分发货，请自行备货后整单发出` }
            : { ok: false, msg: `${productOf(it.productId)?.name ?? it.productId} 出库数量超过可用库存` };
        }
        plan.push({ productId: it.productId, qty: pickQty, parts });
      }
      /* ── 一次性写入 ── */
      set((s) => ({
        batches: s.batches.map((b) => {
          const takes = plan.flatMap((p) => p.parts.filter((x) => x.batch.id === b.id).map((x) => x.qty));
          if (takes.length === 0) return b;
          const take = takes.reduce((a, x) => a + x, 0);
          const own = plan.reduce((s, p) => s + p.parts.filter((x) => x.batch.id === b.id).reduce((u, x) => u + Math.min(x.qty, ownReserved(b.id, p.productId)), 0), 0);
          return { ...b, qty: b.qty - take, reserved: Math.max(0, b.reserved - own) };
        }),
        reservations: s.reservations.map((r) => {
          if (r.outboundId !== id || r.status !== 'active') return r;
          const pickedAll = plan.find((p) => p.productId === r.productId);
          return pickedAll && pickedAll.qty >= (doc.items.find((x) => x.productId === r.productId)?.qty ?? 0) ? { ...r, status: 'done' as const } : { ...r, status: 'short' as ReservationRecord['status'] };
        }),
      }));
      /* 短拣：本出库单剩余的预留释放，差额回到履约单「待安排」 */
      const shortLeft = get().reservations.filter((r) => r.outboundId === id && r.status === 'short');
      if (shortLeft.length > 0) get().releaseRecords(shortLeft);
      for (const p of plan) {
        for (const a of p.parts) {
          const after = get().batches.find((b) => b.id === a.batch.id)?.qty ?? 0;
          pushMovement({
            bizType: '销售出库', docCode: doc.code, warehouseId: doc.warehouseId, warehouseName: doc.warehouseName,
            productId: p.productId, productName: productOf(p.productId)?.name ?? p.productId,
            batchNo: a.batch.batchNo, changeQty: -a.qty, afterQty: after, operator,
            remark: doc.consign
              ? '寄存代发（合作仓出库）'
              : p.qty < (doc.items.find((x) => x.productId === p.productId)?.qty ?? 0) ? `短拣 · ${shortReason?.trim()}` : undefined,
          });
        }
      }
      const realItems = plan.map((p) => {
        const it = doc.items.find((x) => x.productId === p.productId)!;
        return {
          productId: p.productId, productName: it.productName, qty: p.qty,
          batchNo: p.parts.length === 1 ? p.parts[0].batch.batchNo : undefined,
          cost: p.parts.reduce((s, x) => s + x.qty * x.batch.cost, 0) / Math.max(1, p.qty),
          reason: p.qty < it.qty ? shortReason?.trim() : undefined,
        };
      });
      set((s) => ({
        outbounds: s.outbounds.map((x) => (x.id === id
          ? { ...x, status: 'done' as const, logisticsCompany: logisticsCompany.trim(), trackingNo: trackingNo.trim(), items: realItems, shortReason: shortReason?.trim() || undefined }
          : x)),
      }));
      const fulCode = doc.orderCode ? fulfillmentNoOf(doc.orderCode) : '';
      const shipItems = realItems.map((it) => ({ productId: it.productId, productName: it.productName, qty: it.qty }));
      /* 同一客户的多张出库单可合并成一个包裹 */
      if (mergePackageCode) {
        set((s) => ({ salesShipments: s.salesShipments.map((x) => (x.code === mergePackageCode ? { ...x, items: [...x.items, ...shipItems] } : x)) }));
      } else {
        get().addSalesShipment({ code: `PKG-${doc.code}`, orderCode: fulCode, outboundCode: doc.code, logisticsCompany: logisticsCompany.trim(), trackingNo: trackingNo.trim(), items: shipItems });
      }
      const short = realItems.some((it) => it.qty < (doc.items.find((x) => x.productId === it.productId)?.qty ?? 0));
      return { ok: true, msg: `出库完成（${doc.code}）${short ? ' · 按实拣数量完成，差额已回到待安排' : ''}`, lines: realItems.map((it) => ({ productId: it.productId, productName: it.productName, qty: it.qty })) };
    },
    /** 作废出库单：释放本单预留，记录作废原因 */
    voidOutbound: (id, reason = '') => {
      const doc = get().outbounds.find((x) => x.id === id);
      if (!doc || doc.status !== 'pending') return { ok: false, msg: '出库单不存在或已处理' };
      get().releaseByOutbound(id);
      /* 旧数据：预留未归属到出库单时按履约单释放 */
      const legacy = get().reservations.filter((r) => r.orderId === doc.orderId && r.status === 'active' && !r.outboundId);
      if (legacy.length > 0) get().releaseRecords(legacy);
      set((s) => ({ outbounds: s.outbounds.map((x) => (x.id === id ? { ...x, status: 'void' as const, voidReason: reason.trim() || '未填写原因' } : x)) }));
      return { ok: true, msg: `出库单 ${doc.code} 已作废，预留已释放` };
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
    updateSalesShipmentOrderCode: (code, orderCode) => set((s) => ({
      salesShipments: s.salesShipments.map((x) => (x.code === code ? { ...x, orderCode, purchaseShipmentCode: code } : x)),
    })),
    reassignOutbound: (id, target) => set((s) => {
      const doc = s.outbounds.find((x) => x.id === id);
      if (!doc) return {};
      return {
        outbounds: s.outbounds.map((x) => (x.id === id
          ? { ...x, orderId: target.orderId, orderCode: target.orderCode }
          : x)),
        salesShipments: s.salesShipments.map((x) => (x.outboundCode === doc.code ? { ...x, orderCode: target.orderCode } : x)),
      };
    }),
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

/** 仓库设置共享数据源
 * - 独立仓库：自有的纯仓库，本模块维护，可在仓库设置中增删改查
 * - 门店仓库：由「销售 > 门店管理」中的门店数据派生（联动门店地址），在仓库设置中只读展示
 * - 合作仓库：由合作商管理中的仓库数据派生（联动），在仓库设置中只读展示
 */
import type { Warehouse } from '../types';
import { supplierItems } from './suppliers';
import { useStoreStore } from '../stores/storeStore';

/** 独立仓库初始数据（自有的纯仓库） */
export const independentWarehouses: Warehouse[] = [
  { id: 'wh-ind-01', name: '杭州总仓', code: 'CK-ZY0001', province: '浙江', city: '杭州市', district: '西湖区', address: '龙井路88号', manager: '李仓管', phone: '0571-8766****', category: 'independent', enabled: true, isDefault: true },
  { id: 'wh-ind-02', name: '武夷仓区', code: 'CK-ZY0002', province: '福建', city: '南平市', district: '武夷山市', address: '星村镇茶博路12号', manager: '张仓管', phone: '0599-512****', category: 'independent', enabled: true, isDefault: false },
  { id: 'wh-ind-03', name: '苏州分仓', code: 'CK-ZY0003', province: '江苏', city: '苏州市', district: '吴中区', address: '洞庭山路56号', manager: '王仓管', phone: '0512-662****', category: 'independent', enabled: true, isDefault: false },
  { id: 'wh-ind-04', name: '福鼎分仓', code: 'CK-ZY0004', province: '福建', city: '宁德市', district: '福鼎市', address: '点头镇茶青市场旁', manager: '陈仓管', phone: '0593-787****', category: 'independent', enabled: true, isDefault: false },
  { id: 'wh-ind-05', name: '云南总仓', code: 'CK-ZY0005', province: '云南', city: '西双版纳州', district: '勐海县', address: '勐海镇茶厂路33号', manager: '刘仓管', phone: '0691-512****', category: 'independent', enabled: true, isDefault: false },
  { id: 'wh-ind-06', name: '安溪分仓', code: 'CK-ZY0006', province: '福建', city: '泉州市', district: '安溪县', address: '感德镇茶叶市场7号', manager: '赵仓管', phone: '0595-232****', category: 'independent', enabled: false, isDefault: false },
];

/** 自有仓库（仅独立仓库，门店仓库由门店数据派生） */
export const ownWarehouses: Warehouse[] = [...independentWarehouses];

/** 从门店数据派生门店仓库列表（联动「销售 > 门店管理」，门店地址不作为仓库地址的不派生） */
export function getStoreWarehouses(): Warehouse[] {
  const stores = useStoreStore.getState().stores;
  return stores.flatMap((s, idx) => {
    if (s.asWarehouse === false) return [];
    return [{
      id: `wh-store-${s.id}`,
      name: `${s.name}仓`,
      code: `CK-ZY${String(independentWarehouses.length + idx + 1).padStart(4, '0')}`,
      province: s.province,
      city: s.city,
      district: s.district,
      address: s.address,
      manager: s.manager,
      phone: s.phone,
      category: 'store' as const,
      enabled: s.status === 'active',
      isDefault: false,
      supplierId: s.id,
      supplierName: s.name,
      kind: 'store' as const,
      ownership: '淡茶半盏',
      acceptsConsignment: true,
    }];
  });
}

/** 从供应商数据派生合作仓库列表（联合作商管理） */
export function getPartnerWarehouses(): Warehouse[] {
  const out: Warehouse[] = [];
  supplierItems.forEach(s => {
    s.warehouses.forEach(w => {
      out.push({
        id: `wh-pt-${s.id}-${w.id}`,
        name: w.name,
        code: w.code ?? `CK-HZ${String(out.length + 1).padStart(4, '0')}`,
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
        kind: s.types.includes('brand') ? 'brand' as const : s.types.includes('service') ? 'service' as const : 'supplier' as const,
        ownership: s.shortName?.trim() || s.name,
        acceptsConsignment: w.acceptsConsignment ?? true,
      });
    });
  });
  return out;
}

/** 仓库归属类型标签 */
export const WAREHOUSE_CATEGORY_LABELS: Record<Warehouse['category'], string> = {
  independent: '独立仓库',
  store: '门店仓库',
  partner: '合作仓库',
  external: '外部仓库',
};

/** 仓库归属类型颜色 */
export const WAREHOUSE_CATEGORY_COLORS: Record<Warehouse['category'], string> = {
  independent: 'var(--color-module-current-base)',
  store: '#01795D',
  partner: '#0DAFC6',
  external: '#B26A00',
};

/* ── 仓库编号分配：自有仓前缀 CK-ZY、合作仓前缀 CK-HZ，序号全局依次递增（不再按类别分别计数），已分配编号不回收 ── */
const WH_SEQ_KEY = 'tea_wh_seq';

const readStoredSeq = (): number => {
  try { return Number(localStorage.getItem(WH_SEQ_KEY)) || 0; } catch { return 0; }
};
const writeStoredSeq = (value: number): void => {
  try { localStorage.setItem(WH_SEQ_KEY, String(value)); } catch { /* 忽略不可写环境 */ }
};
/** 取全部仓库编号中的最大序号（CK-ZY / CK-HZ 共用同一全局序号） */
const maxCodeSeq = (codes: string[]): number =>
  codes.reduce((max, code) => {
    const match = /^CK-(?:ZY|HZ)(\d+)$/.exec(code ?? '');
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);

/** 预览下一个可用编号（不占用） */
function peekCode(codes: string[], prefix: 'CK-ZY' | 'CK-HZ'): string {
  const seq = Math.max(maxCodeSeq(codes), readStoredSeq());
  writeStoredSeq(seq);
  return `${prefix}${String(seq + 1).padStart(4, '0')}`;
}

/** 分配下一个可用编号（占用后删除不回收） */
function allocateCode(codes: string[], prefix: 'CK-ZY' | 'CK-HZ'): string {
  const seq = Math.max(maxCodeSeq(codes), readStoredSeq()) + 1;
  writeStoredSeq(seq);
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

/** 预览自有仓下一个编号 */
export const peekOwnWarehouseCode = (codes: string[]): string => peekCode(codes, 'CK-ZY');
/** 分配自有仓下一个编号 */
export const allocateOwnWarehouseCode = (codes: string[]): string => allocateCode(codes, 'CK-ZY');
/** 预览合作仓下一个编号 */
export const peekPartnerWarehouseCode = (codes: string[]): string => peekCode(codes, 'CK-HZ');
/** 分配合作仓下一个编号 */
export const allocatePartnerWarehouseCode = (codes: string[]): string => allocateCode(codes, 'CK-HZ');

/** 登记已存在的编号（删除前调用，确保该编号不被再次分配） */
export function reserveWarehouseCode(code: string): void {
  const match = /^CK-(?:ZY|HZ)(\d+)$/.exec(code ?? '');
  if (match) { const n = Number(match[1]); if (n > readStoredSeq()) writeStoredSeq(n); }
}

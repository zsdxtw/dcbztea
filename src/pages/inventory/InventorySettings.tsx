/**
 * 仓储 · 仓储设置 · 仓库档案（设计文档 4.1 / 4.2）
 * 仓库类型只分自有仓与合作仓；自有仓固定接受寄存，合作仓可设是否接受寄存，所属取合作商公司简称；
 * 合作仓含合作商工作台直接新增、门店同步的仓库；仓库编号分配后删除不回收。
 */
import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { useStoreStore } from '../../stores/storeStore';
import { PROVINCE_NAMES, getCityNames, getDistricts } from '../../data/regions';
import { allocateOwnWarehouseCode, allocatePartnerWarehouseCode, peekOwnWarehouseCode, peekPartnerWarehouseCode, reserveWarehouseCode } from '../../data/warehouses';
import type { SupplierItem, SupplierWarehouse, Warehouse, WarehouseKind } from '../../types';

const CATEGORY_LABELS: Record<'own' | 'partner', string> = {
  own: '自有仓',
  partner: '合作仓',
};
const OWN_OWNERSHIP = '淡茶半盏';

const partnerKindOf = (types: string[]): WarehouseKind =>
  types.includes('brand') ? 'brand' : types.includes('service') ? 'service' : 'supplier';

/** 左右滑动二选一开关（与列表内开关样式一致，使用模块主色调） */
function SlideSwitch({ active, disabled, onChange, title }: { active: boolean; disabled?: boolean; onChange?: (active: boolean) => void; title?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      title={title}
      disabled={disabled}
      onClick={() => { if (!disabled) onChange?.(!active); }}
      style={{
        position: 'relative',
        width: 38,
        height: 20,
        borderRadius: 999,
        border: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        background: active ? 'var(--color-module-current-base)' : 'var(--color-neutral-300)',
        transition: 'background 0.15s',
        padding: 0,
        opacity: disabled ? 0.55 : active ? 1 : 0.75,
      }}
    >
      <span style={{ position: 'absolute', top: 2, left: active ? 20 : 2, width: 16, height: 16, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px rgba(0, 0, 0, 0.25)', transition: 'left 0.15s' }} />
    </button>
  );
}

export default function InventorySettings() {
  const warehouses = useInventoryStore((s) => s.warehouses);
  const batches = useInventoryStore((s) => s.batches);
  const updateWarehouse = useInventoryStore((s) => s.updateWarehouse);
  const addWarehouse = useInventoryStore((s) => s.addWarehouse);
  const suppliers = useSupplierStore((s) => s.suppliers);
  const updateSupplier = useSupplierStore((s) => s.updateSupplier);
  const [editing, setEditing] = useState<Warehouse | null>(null);
  const [draft, setDraft] = useState<Warehouse | null>(null);
  const [notice, setNotice] = useState('');

  /** 自有仓（独立仓、门店仓）取自库存仓库档案 */
  const ownWarehouses = useMemo(() => warehouses.filter((w) => w.category !== 'partner'), [warehouses]);

  /** 合作仓由合作商档案动态派生：合作商工作台新增、门店同步的仓库均展示到仓库档案 */
  const partnerWarehouses = useMemo(() => {
    const out: Warehouse[] = [];
    suppliers.forEach((s) => {
      const ownership = s.shortName?.trim() || s.name;
      s.warehouses.forEach((w) => {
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
          category: 'partner',
          enabled: w.enabled ?? (s.status === 'active'),
          isDefault: w.isDefault,
          supplierId: s.id,
          supplierName: s.name,
          kind: partnerKindOf(s.types),
          ownership,
          acceptsConsignment: w.acceptsConsignment ?? true,
        });
      });
    });
    return out;
  }, [suppliers]);

  const allWarehouses = useMemo(() => [...ownWarehouses, ...partnerWarehouses], [ownWarehouses, partnerWarehouses]);
  const [keyword, setKeyword] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'own' | 'partner'>('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [consignFilter, setConsignFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'on' | 'off'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  /** 所属公司筛选项（淡茶半盏 + 合作仓所属公司简称去重） */
  const ownerOptions = useMemo(() => {
    const set = new Set<string>();
    allWarehouses.forEach((w) => {
      const owner = w.category === 'partner' ? (w.ownership || w.supplierName || '') : OWN_OWNERSHIP;
      if (owner) set.add(owner);
    });
    return Array.from(set);
  }, [allWarehouses]);

  /** 按筛选条件过滤仓库列表 */
  const filteredWarehouses = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return allWarehouses.filter((w) => {
      const isPartner = w.category === 'partner';
      if (kw && !`${w.name} ${w.code} ${w.manager} ${w.phone}`.toLowerCase().includes(kw)) return false;
      if (typeFilter !== 'all' && (isPartner ? 'partner' : 'own') !== typeFilter) return false;
      const owner = isPartner ? (w.ownership || w.supplierName || '') : OWN_OWNERSHIP;
      if (ownerFilter !== 'all' && owner !== ownerFilter) return false;
      if (consignFilter !== 'all' && (!!w.acceptsConsignment ? 'yes' : 'no') !== consignFilter) return false;
      if (statusFilter !== 'all' && (w.enabled ? 'on' : 'off') !== statusFilter) return false;
      return true;
    });
  }, [allWarehouses, keyword, typeFilter, ownerFilter, consignFilter, statusFilter]);

  const pagedWarehouses = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredWarehouses.slice(start, start + pageSize);
  }, [filteredWarehouses, currentPage, pageSize]);

  const ownCodes = () => ownWarehouses.map((w) => w.code);
  const partnerCodes = () => suppliers.flatMap((s) => s.warehouses.map((w) => w.code).filter((c): c is string => !!c));

  /** 自有仓下一个编号预览：CK-ZY 起依次编号，已用编号不回收 */
  const nextOwnCode = () => peekOwnWarehouseCode(ownCodes());

  const open = (w: Warehouse) => { setEditing(w); setDraft({ ...w }); setNotice(''); };
  const add = () => {
    const w: Warehouse = {
      id: '', name: '', code: nextOwnCode(), province: '', city: '', district: '', address: '', manager: '', phone: '',
      category: 'independent', enabled: true, isDefault: false, kind: 'independent',
      ownership: OWN_OWNERSHIP, acceptsConsignment: true,
    };
    setEditing(w); setDraft(w); setNotice('');
  };

  /** 仓库下是否存在寄存商品（库存批次有存量或在途） */
  const hasConsignedStock = (warehouseId: string) =>
    batches.some((b) => b.warehouseId === warehouseId && (b.qty > 0 || b.inTransit > 0));

  /** 合作仓在合作商档案中的仓库 ID（id 形如 wh-pt-{supplierId}-{warehouseId}） */
  const parsePartnerWarehouse = (id: string) => {
    if (!id.startsWith('wh-pt-')) return null;
    const rest = id.slice('wh-pt-'.length);
    const idx = rest.indexOf('-');
    if (idx < 0) return null;
    return { supplierId: rest.slice(0, idx), warehouseId: rest.slice(idx + 1) };
  };

  /** 合作商门店同步来的仓库 ID（w_store_ 前缀，对应 supplier.stores[].warehouseId） */
  const isStoreSynced = (wid: string) => wid.startsWith('w_store_');
  /** 找到合作商档案中与仓库关联的门店（按 warehouseId 或 w_store_{storeId} 匹配） */
  const findPartnerStore = (stores: SupplierItem['stores'], wid: string) =>
    stores.find((st) => (st.warehouseId || `w_store_${st.id}`) === wid);

  /** 更新合作仓（同步写入合作商档案与库存仓库档案；门店同步仓同时回写门店信息） */
  const patchPartnerWarehouse = (w: Warehouse, patch: Partial<SupplierWarehouse> & { enabled?: boolean }) => {
    const sup = suppliers.find((s) => s.id === w.supplierId);
    const parsed = parsePartnerWarehouse(w.id);
    if (!sup || !parsed) return;
    updateSupplier({
      ...sup,
      warehouses: sup.warehouses.map((x) => (x.id === parsed.warehouseId ? { ...x, ...patch } : x)),
      stores: isStoreSynced(parsed.warehouseId) && patch.acceptsConsignment !== undefined
        ? sup.stores.map((st) => ((st.warehouseId || `w_store_${st.id}`) === parsed.warehouseId ? { ...st, acceptsConsignment: patch.acceptsConsignment } : st))
        : sup.stores,
    });
    const inv = useInventoryStore.getState();
    if (inv.warehouses.some((x) => x.id === w.id)) inv.updateWarehouse(w.id, patch);
    else inv.addWarehouse({ ...w, ...patch });
  };

  const toggleEnabled = (w: Warehouse, enabled: boolean) => {
    if (w.category === 'partner') patchPartnerWarehouse(w, { enabled });
    else updateWarehouse(w.id, { enabled });
  };
  const toggleConsignment = (w: Warehouse, acceptsConsignment: boolean) => {
    if (w.category !== 'partner') return;
    if (!acceptsConsignment && hasConsignedStock(w.id)) {
      window.alert(`仓库「${w.name}」下仍有寄存商品，不允许关闭寄存。`);
      return;
    }
    patchPartnerWarehouse(w, { acceptsConsignment });
  };

  /** 删除仓库：合作仓同时从合作商档案移除，编号登记保留不回收；门店同步仓同步将门店「不作为仓库地址」 */
  const remove = () => {
    if (!editing?.id) return;
    if (!window.confirm(`确定删除仓库「${editing.name}」吗？删除后仓库编号 ${editing.code} 不收回。`)) return;
    reserveWarehouseCode(editing.code);
    if (editing.category === 'partner') {
      const parsed = parsePartnerWarehouse(editing.id);
      const sup = parsed ? suppliers.find((s) => s.id === parsed.supplierId) : undefined;
      if (parsed && sup) {
        const linkedStore = isStoreSynced(parsed.warehouseId) ? findPartnerStore(sup.stores, parsed.warehouseId) : undefined;
        updateSupplier({
          ...sup,
          warehouses: sup.warehouses.filter((x) => x.id !== parsed.warehouseId),
          stores: linkedStore
            ? sup.stores.map((st) => (st.id === linkedStore.id ? { ...st, asWarehouse: false, warehouseId: undefined } : st))
            : sup.stores,
        });
      }
    } else if (editing.category === 'store') {
      /* 自有门店仓：门店信息内门店地址不再作为仓库地址 */
      const storeId = editing.id.startsWith('wh-store-') ? editing.id.slice('wh-store-'.length) : '';
      if (storeId) useStoreStore.getState().updateStore(storeId, { asWarehouse: false });
    }
    useInventoryStore.setState((s) => ({ warehouses: s.warehouses.filter((x) => x.id !== editing.id) }));
    setEditing(null); setDraft(null); setNotice('');
  };

  const save = () => {
    if (!draft) return;
    if (!draft.name.trim()) { setNotice('请填写仓库名称'); return; }
    const isPartner = draft.category === 'partner';
    if (isPartner && !draft.supplierId) { setNotice('合作仓必须选择所属合作商'); return; }
    if (!draft.province) { setNotice('请选择收货地区'); return; }
    if (isPartner && !draft.acceptsConsignment && editing?.id && hasConsignedStock(editing.id)) {
      setNotice('该合作仓下仍有寄存商品，不允许关闭寄存');
      return;
    }

    if (isPartner) {
      const sup = suppliers.find((s) => s.id === draft.supplierId);
      if (!sup) { setNotice('未找到所属合作商'); return; }
      const old = editing ? parsePartnerWarehouse(editing.id) : null;
      const wid = old && old.supplierId === sup.id ? old.warehouseId : `w${Date.now()}`;
      /* 新增合作仓分配 CK-HZ 新编号；已有仓库保留原编号（更换所属合作商也不变） */
      const code = old ? draft.code : allocatePartnerWarehouseCode(partnerCodes());
      const sw: SupplierWarehouse = {
        id: wid,
        name: draft.name.trim(),
        code,
        province: draft.province,
        city: draft.city,
        district: draft.district,
        address: draft.address,
        contactPerson: draft.manager,
        contactPhone: draft.phone,
        isDefault: draft.isDefault,
        acceptsConsignment: !!draft.acceptsConsignment,
        enabled: draft.enabled,
      };
      // 编辑时更换了所属合作商：从原合作商下移除，并清理台账中的旧仓库
      if (old && old.supplierId !== sup.id) {
        const oldSup = suppliers.find((s) => s.id === old.supplierId);
        if (oldSup) {
          const oldLinked = isStoreSynced(old.warehouseId) ? findPartnerStore(oldSup.stores, old.warehouseId) : undefined;
          updateSupplier({
            ...oldSup,
            warehouses: oldSup.warehouses.filter((x) => x.id !== old.warehouseId),
            stores: oldLinked
              ? oldSup.stores.map((st) => (st.id === oldLinked.id ? { ...st, asWarehouse: false, warehouseId: undefined } : st))
              : oldSup.stores,
          });
        }
        const oldInvId = `wh-pt-${old.supplierId}-${old.warehouseId}`;
        useInventoryStore.setState((s) => ({ warehouses: s.warehouses.filter((x) => x.id !== oldInvId) }));
      }
      /* 门店同步来的仓库：编辑内容回写到合作商门店信息 */
      const linkedStore = isStoreSynced(wid) ? findPartnerStore(sup.stores, wid) : undefined;
      updateSupplier({
        ...sup,
        warehouses: sup.warehouses.some((x) => x.id === wid)
          ? sup.warehouses.map((x) => (x.id === wid ? sw : x))
          : [...sup.warehouses, sw],
        stores: linkedStore
          ? sup.stores.map((st) => (st.id === linkedStore.id
            ? {
              ...st,
              name: sw.name.endsWith('仓') ? sw.name.slice(0, -1) : sw.name,
              province: sw.province,
              city: sw.city,
              district: sw.district,
              address: sw.address,
              manager: sw.contactPerson,
              phone: sw.contactPhone,
              asWarehouse: true,
              acceptsConsignment: sw.acceptsConsignment,
              warehouseId: wid,
            }
            : st))
          : sup.stores,
      });
      const inv = useInventoryStore.getState();
      const id = `wh-pt-${sup.id}-${wid}`;
      const next: Warehouse = {
        id,
        name: sw.name,
        code,
        province: sw.province,
        city: sw.city,
        district: sw.district,
        address: sw.address,
        manager: sw.contactPerson,
        phone: sw.contactPhone,
        category: 'partner',
        enabled: sw.enabled ?? true,
        isDefault: sw.isDefault,
        supplierId: sup.id,
        supplierName: sup.name,
        kind: partnerKindOf(sup.types),
        ownership: sup.shortName?.trim() || sup.name,
        acceptsConsignment: sw.acceptsConsignment,
      };
      if (inv.warehouses.some((x) => x.id === id)) inv.updateWarehouse(id, next);
      else inv.addWarehouse(next);
    } else {
      const next: Warehouse = {
        ...draft,
        name: draft.name.trim(),
        category: draft.category === 'store' ? 'store' : 'independent',
        ownership: OWN_OWNERSHIP,
        acceptsConsignment: true,
        supplierId: undefined,
        supplierName: undefined,
      };
      if (editing?.id && editing.category !== 'partner') updateWarehouse(editing.id, next);
      else {
        next.code = allocateOwnWarehouseCode(ownCodes());
        addWarehouse(next);
      }
      /* 自有门店仓：编辑内容回写到门店信息 */
      if (editing?.id?.startsWith('wh-store-')) {
        const storeId = editing.id.slice('wh-store-'.length);
        useStoreStore.getState().updateStore(storeId, {
          name: next.name.endsWith('仓') ? next.name.slice(0, -1) : next.name,
          province: next.province,
          city: next.city,
          district: next.district,
          address: next.address,
          manager: next.manager,
          phone: next.phone,
          asWarehouse: true,
        });
      }
    }
    setEditing(null); setDraft(null);
  };

  return (
    <>
      <ContentHeader title="仓库档案" breadcrumbs={['仓储', '仓储设置', '仓库档案']} actions={<Button onClick={add}>新增仓库</Button>} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          仓库分两类：<strong>自有仓</strong>（所属淡茶半盏，记平台库存，必须接受寄存）和<strong>合作仓</strong>（只记寄存库存，所属为合作商公司简称）。
          仓库编号：自有仓前缀 CK-ZY、合作仓前缀 CK-HZ，序号全局依次递增，删除后编号不收回；只有「接受寄存 = 接受」的合作仓能作为寄存去向。
        </div>
        <Card style={{ padding: 0 }}>
          {/* 筛选栏 */}
          <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', flexWrap: 'wrap', padding: 'var(--space-4) var(--space-4) 0' }}>
            <input
              className="filter-input"
              placeholder="搜索仓库名称 / 编号 / 联系人 / 电话"
              value={keyword}
              onChange={(e) => { setKeyword(e.target.value); setCurrentPage(1); }}
              style={{ width: 260 }}
            />
            <select className="filter-select" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value as 'all' | 'own' | 'partner'); setCurrentPage(1); }}>
              <option value="all">全部类型</option>
              <option value="own">自有仓</option>
              <option value="partner">合作仓</option>
            </select>
            <select className="filter-select" value={ownerFilter} onChange={(e) => { setOwnerFilter(e.target.value); setCurrentPage(1); }}>
              <option value="all">全部所属公司</option>
              {ownerOptions.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
            <select className="filter-select" value={consignFilter} onChange={(e) => { setConsignFilter(e.target.value as 'all' | 'yes' | 'no'); setCurrentPage(1); }}>
              <option value="all">全部接受寄存</option>
              <option value="yes">接受寄存</option>
              <option value="no">不接受寄存</option>
            </select>
            <select className="filter-select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as 'all' | 'on' | 'off'); setCurrentPage(1); }}>
              <option value="all">全部状态</option>
              <option value="on">启用</option>
              <option value="off">停用</option>
            </select>
          </div>
          <Table
            headers={['序号', '仓库名称', '仓库编号', '仓库类型', '所属公司', '联系人', '联系电话', '仓库地区', '接受寄存', '状态', '操作']}
            rows={pagedWarehouses.map((w, pIdx) => {
              const isPartner = w.category === 'partner';
              const idx = (currentPage - 1) * pageSize + pIdx;
              return [
                <span key="idx" className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>{idx + 1}</span>,
                <span key="n" className="cell-emph">{w.name}</span>,
                <span key="c" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{w.code}</span>,
                <span key="k" style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', background: isPartner ? '#E0F7FA' : '#EDF3FB', color: isPartner ? '#00838F' : '#1D64B0', whiteSpace: 'nowrap' }}>
                  {CATEGORY_LABELS[isPartner ? 'partner' : 'own']}
                </span>,
                <span key="o" style={{ fontSize: 'var(--text-sm)' }}>
                  {isPartner ? (w.ownership || w.supplierName || '') : OWN_OWNERSHIP}
                </span>,
                <span key="m" style={{ fontSize: 'var(--text-sm)' }}>{w.manager}</span>,
                <span key="p" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{w.phone}</span>,
                <span key="ad" style={{ fontSize: 'var(--text-xs)' }}>{[w.province, w.city, w.district].filter(Boolean).join(' / ') || '—'}</span>,
                <span key="a" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {isPartner ? (
                    <>
                      <SlideSwitch
                        active={!!w.acceptsConsignment}
                        title={w.acceptsConsignment ? '接受寄存：是（点击改为否）' : '接受寄存：否（点击改为是）'}
                        onChange={(v) => toggleConsignment(w, v)}
                      />
                      <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: w.acceptsConsignment ? 'var(--color-module-current-base)' : 'var(--color-neutral-400)' }}>
                        {w.acceptsConsignment ? '是' : '否'}
                      </span>
                    </>
                  ) : (
                    <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-module-current-base)' }}>是</span>
                  )}
                </span>,
                <span key="st" style={{ display: 'inline-flex', alignItems: 'center' }}>
                  <SlideSwitch
                    active={w.enabled}
                    title={w.enabled ? '状态：启用（点击改为停用）' : '状态：停用（点击改为启用）'}
                    onChange={(v) => toggleEnabled(w, v)}
                  />
                </span>,
                <Button key="act" size="sm" variant="ghost" onClick={() => open(w)}>编辑</Button>,
              ];
            })}
          />
          <Pagination total={filteredWarehouses.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={(v) => { setPageSize(v); setCurrentPage(1); }} label="条" />
        </Card>
      </div>

      {editing && draft && (
        <div className="category-dialog-overlay" onClick={() => { setEditing(null); setDraft(null); }}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 720 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>{editing.id ? '编辑仓库' : '新增仓库'}</div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
              <div style={{ flex: 1 }}><label className="drawer-label">仓库名称 *</label><input className="filter-input" style={{ width: '100%' }} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">仓库编号</label>
                <input className="filter-input mono" style={{ width: '100%', background: 'var(--color-neutral-50)' }} readOnly value={draft.code || '保存后自动生成'} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">仓库类型</label>
                <select
                  className="filter-select"
                  style={{ width: '100%' }}
                  disabled={!!editing.id}
                  value={draft.category === 'partner' ? 'partner' : 'own'}
                  onChange={(e) => {
                    const isPartner = e.target.value === 'partner';
                    setDraft({
                      ...draft,
                      kind: isPartner ? 'supplier' : 'independent',
                      category: isPartner ? 'partner' : 'independent',
                      code: isPartner ? peekPartnerWarehouseCode(partnerCodes()) : peekOwnWarehouseCode(ownCodes()),
                      acceptsConsignment: true,
                      ownership: isPartner ? draft.ownership : OWN_OWNERSHIP,
                      supplierId: isPartner ? draft.supplierId : undefined,
                      supplierName: isPartner ? draft.supplierName : undefined,
                    });
                  }}
                >
                  <option value="own">{CATEGORY_LABELS.own}</option>
                  <option value="partner">{CATEGORY_LABELS.partner}</option>
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label className="drawer-label">所属公司{draft.category === 'partner' ? ' *' : ''}</label>
                {draft.category === 'partner' ? (
                  <select
                    className="filter-select"
                    style={{ width: '100%' }}
                    value={draft.supplierId ?? ''}
                    onChange={(e) => {
                      const sup = suppliers.find((s) => s.id === e.target.value);
                      setDraft({
                        ...draft,
                        supplierId: sup?.id,
                        supplierName: sup?.name,
                        ownership: sup ? (sup.shortName?.trim() || sup.name) : '',
                      });
                    }}
                  >
                    <option value="">请选择合作商</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}（{s.shortName?.trim() || '未设简称'}）</option>
                    ))}
                  </select>
                ) : (
                  <input className="filter-input" style={{ width: '100%', background: 'var(--color-neutral-50)' }} readOnly value={OWN_OWNERSHIP} />
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
              <div style={{ flex: 1 }}><label className="drawer-label">联系人</label><input className="filter-input" style={{ width: '100%' }} value={draft.manager} onChange={(e) => setDraft({ ...draft, manager: e.target.value })} /></div>
              <div style={{ flex: 1 }}><label className="drawer-label">电话</label><input className="filter-input" style={{ width: '100%' }} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></div>
            </div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label">收货地区</label>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <select
                  className="filter-select"
                  style={{ width: 110 }}
                  value={draft.province ?? ''}
                  onChange={(e) => setDraft({ ...draft, province: e.target.value, city: '', district: '' })}
                >
                  <option value="">省</option>
                  {PROVINCE_NAMES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <select
                  className="filter-select"
                  style={{ width: 110 }}
                  value={draft.city ?? ''}
                  disabled={!draft.province}
                  onChange={(e) => setDraft({ ...draft, city: e.target.value, district: '' })}
                >
                  <option value="">市</option>
                  {getCityNames(draft.province ?? '').map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select
                  className="filter-select"
                  style={{ width: 110 }}
                  value={draft.district ?? ''}
                  disabled={!draft.city}
                  onChange={(e) => setDraft({ ...draft, district: e.target.value })}
                >
                  <option value="">区/县</option>
                  {getDistricts(draft.province ?? '', draft.city ?? '').map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <input
                  className="filter-input"
                  style={{ flex: 1 }}
                  placeholder="详细地址"
                  value={draft.address}
                  onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 'var(--space-3)' }}>
              <label className="drawer-label" style={{ marginBottom: 0 }}>接受寄存</label>
              <SlideSwitch
                active={draft.category !== 'partner' ? true : !!draft.acceptsConsignment}
                disabled={draft.category !== 'partner'}
                title={draft.category !== 'partner' ? '自有仓均接受寄存，不可修改' : (draft.acceptsConsignment ? '接受寄存：是（点击改为否）' : '接受寄存：否（点击改为是）')}
                onChange={(v) => {
                  if (draft.category === 'partner' && !v && editing?.id && hasConsignedStock(editing.id)) {
                    window.alert(`仓库「${draft.name}」下仍有寄存商品，不允许关闭寄存。`);
                    return;
                  }
                  setDraft({ ...draft, acceptsConsignment: v });
                }}
              />
              <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: (draft.category !== 'partner' || draft.acceptsConsignment) ? 'var(--color-module-current-base)' : 'var(--color-neutral-400)' }}>
                {(draft.category !== 'partner' || draft.acceptsConsignment) ? '是' : '否'}
              </span>
            </div>
            {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => { setEditing(null); setDraft(null); }}>关闭</Button>
              <Button onClick={save}>保存</Button>
              {editing.id && <Button onClick={remove}>删除</Button>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

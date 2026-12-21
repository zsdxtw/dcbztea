import { useMemo, useState } from 'react';
import { InfoGrid, InfoItem } from '../../components/common/DetailDrawer';
import { PageHead, Pill } from './PartnerUI';
import { getPartnerAuth } from './PartnerLayout';
import { useSupplierStore } from '../../stores/supplierStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { BrandMultiSelect, BrandAuthUploader } from '../../components/common/BrandPicker';
import { StorePhotoPicker, StorePhotoGallery } from '../../components/common/StorePhotoPicker';
import Toggle from '../../components/common/Toggle';
import { SUPPLIER_TYPE_LABELS, SUPPLIER_TYPE_COLORS, TAX_TYPE_LABELS, SETTLEMENT_METHOD_LABELS } from '../../data/suppliers';
import { PROVINCE_NAMES, getCityNames, getDistricts } from '../../data/regions';
import { allocatePartnerWarehouseCode } from '../../data/warehouses';
import type { SupplierItem, SupplierStore, SupplierWarehouse, BrandAuthFiles, Warehouse } from '../../types';
import './partner.css';

/** 设置菜单下合作商信息子页键（联系信息已并入 basic；store 为终端一级菜单） */
export type ProfileSectionKey = 'basic' | 'contact' | 'warehouse' | 'store' | 'qualification' | 'finance';

/** 可选资质文件（演示 mock 上传） */
const QUALIFICATION_OPTIONS = ['营业执照.pdf', '食品生产许可证.pdf', '食品经营许可证.pdf', 'SC认证证书.pdf', '质量管理体系认证.pdf', '仓储服务资质.pdf'];

/** 各子页配置：direct=true 的页面可直接修改保存，无需平台审批 */
const SECTIONS: Record<ProfileSectionKey, { title: string; desc: string; direct: boolean }> = {
  basic: {
    title: '基本信息',
    desc: '本页信息与淡茶半盏后台「合作商 > 合作商列表」中的合作商档案保持一致。主营品牌、经营范围修改需提交申请，经平台注册审批通过后生效；联系信息请在「联系信息」子页维护。',
    direct: false,
  },
  contact: {
    title: '联系信息',
    desc: '维护联系人、联系邮箱、短信通知手机号（最多 2 个）与联系地址。本页修改后直接生效，无需平台审批。',
    direct: false,
  },
  warehouse: {
    title: '仓库信息',
    desc: '维护履约仓库的名称、收货地区、详细地址、联系人与是否接受寄存。支持直接添加仓库；仓库信息可直接修改保存，无需平台审批，并同步展示至平台「仓储 > 仓库档案」。',
    direct: true,
  },
  store: {
    title: '门店信息',
    desc: '维护线下门店的地址、面积、主营品牌与门店照片；门店地址可选择同时作为仓库地址并设置是否接受寄存，同步至仓库信息。门店信息修改需提交申请，经平台注册审批通过后生效。',
    direct: false,
  },
  qualification: {
    title: '资质文件',
    desc: '维护营业执照、生产许可等资质文件（最多 5 个）及各主营品牌的授权资质。修改需提交申请，经平台注册审批通过后生效。',
    direct: false,
  },
  finance: {
    title: '结算信息',
    desc: '维护税务类型、开票信息与结算银行账号（户名与开票抬头保持一致）。修改需提交申请，经平台注册审批通过后生效。',
    direct: false,
  },
};

const newWarehouse = (): SupplierWarehouse => ({ id: `w${Date.now()}`, name: '', province: '', city: '', district: '', address: '', contactPerson: '', contactPhone: '', isDefault: false, acceptsConsignment: true, enabled: true });
const newStore = (): SupplierStore => ({ id: `st${Date.now()}`, name: '', province: '', city: '', district: '', address: '', area: 0, mainBrands: [], photos: [], status: 'active' });

/** 合作商设置-合作商信息子页：按 section 渲染单个信息分区；
 *  联系信息、仓库信息直接修改保存（免审批），其余分区提交后经平台注册审批生效 */
export default function PartnerProfile({ section }: { section: ProfileSectionKey }) {
  const auth = getPartnerAuth();
  const suppliers = useSupplierStore(s => s.suppliers);
  const approvals = useSupplierStore(s => s.approvals);
  const submitModification = useSupplierStore(s => s.submitModification);
  const updateSupplier = useSupplierStore(s => s.updateSupplier);

  const conf = SECTIONS[section];
  /** 门店信息已提升为终端一级菜单，眉题随之区分 */
  const eyebrow = section === 'store' ? '合作商终端 · 门店信息' : '合作商终端 · 设置';

  const supplier = useMemo(
    () => suppliers.find(s => s.id === auth?.supplierId) ?? suppliers.find(s => s.terminal.enabled && s.terminal.username === auth?.username),
    [suppliers, auth],
  );

  /** 本合作商待审批的修改申请 */
  const pendingApprovals = useMemo(
    () => approvals.filter(a => a.type === 'modify' && a.supplierId === supplier?.id && a.status === 'pending'),
    [approvals, supplier],
  );

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<SupplierItem | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'saved' | 'submitted'; text: string } | null>(null);

  if (!supplier) {
    return (
      <div className="pk-page">
        <PageHead eyebrow={eyebrow} title={conf.title} desc="未找到关联的合作商档案，请联系平台运营。" />
      </div>
    );
  }

  const startEdit = () => {
    setForm({
      ...supplier,
      warehouses: supplier.warehouses.map(w => ({ ...w })),
      stores: supplier.stores.map(st => ({ ...st })),
    });
    setNote('');
    setError('');
    setFeedback(null);
    setEditing(true);
  };

  const patch = (p: Partial<SupplierItem>) => setForm(prev => prev ? { ...prev, ...p } : prev);

  const updateWarehouse = (idx: number, p: Partial<SupplierWarehouse>) => {
    setForm(prev => prev ? { ...prev, warehouses: prev.warehouses.map((w, i) => i === idx ? { ...w, ...p } : w) } : prev);
  };
  const setDefaultWarehouse = (idx: number) => {
    setForm(prev => prev ? { ...prev, warehouses: prev.warehouses.map((w, i) => ({ ...w, isDefault: i === idx })) } : prev);
  };
  const updateStoreRow = (idx: number, p: Partial<SupplierStore>) => {
    setForm(prev => prev ? { ...prev, stores: prev.stores.map((st, i) => i === idx ? { ...st, ...p } : st) } : prev);
  };

  /** 仓库下是否存在寄存商品（库存批次有存量或在途），有则不允许关闭接受寄存 */
  const hasConsignedStock = (supId: string, wid: string) =>
    useInventoryStore.getState().batches.some((b) => b.warehouseId === `wh-pt-${supId}-${wid}` && (b.qty > 0 || b.inTransit > 0));

  /** 将合作商仓库同步至库存仓库台账（仓库档案展示以合作商档案为准，台账保证寄存去向等逻辑可用） */
  const syncPartnerWarehouses = (sup: SupplierItem, list: SupplierWarehouse[]) => {
    const inv = useInventoryStore.getState();
    const kind: Warehouse['kind'] = sup.types.includes('brand') ? 'brand' : sup.types.includes('service') ? 'service' : 'supplier';
    const keep = new Set<string>();
    list.forEach((w, idx) => {
      const id = `wh-pt-${sup.id}-${w.id}`;
      keep.add(id);
      const wh: Warehouse = {
        id,
        name: w.name,
        code: w.code ?? `CK-HZ${String(idx + 1).padStart(4, '0')}`,
        province: w.province,
        city: w.city,
        district: w.district,
        address: w.address,
        manager: w.contactPerson,
        phone: w.contactPhone,
        category: 'partner',
        enabled: w.enabled ?? (sup.status === 'active'),
        isDefault: w.isDefault,
        supplierId: sup.id,
        supplierName: sup.name,
        kind,
        ownership: sup.shortName?.trim() || sup.name,
        acceptsConsignment: w.acceptsConsignment ?? true,
      };
      if (inv.warehouses.some(x => x.id === id)) inv.updateWarehouse(id, wh);
      else inv.addWarehouse(wh);
    });
    const stale = inv.warehouses.filter(x => x.id.startsWith(`wh-pt-${sup.id}-`) && !keep.has(x.id)).map(x => x.id);
    if (stale.length) useInventoryStore.setState(s => ({ warehouses: s.warehouses.filter(x => !stale.includes(x.id)) }));
  };

  /** 主营品牌变更：同步裁剪品牌授权文件与门店主营品牌（保持门店品牌 ⊆ 主营品牌） */
  const handleMainBrandsChange = (next: string[]) => {
    setForm(prev => {
      if (!prev) return prev;
      const authFiles: BrandAuthFiles = {};
      next.forEach(b => { if (prev.brandAuthFiles?.[b]?.length) authFiles[b] = prev.brandAuthFiles![b]; });
      return {
        ...prev,
        mainBrands: next,
        brandAuthFiles: authFiles,
        stores: prev.stores.map(st => ({ ...st, mainBrands: st.mainBrands.filter(b => next.includes(b)) })),
      };
    });
  };

  /** 提交：direct 分区直接保存档案；其余分区提交信息修改申请 → 平台注册审批。
   *  基本信息页的联系信息随提交直接生效（审批通过时档案保留联系字段最新值，见 supplierStore） */
  const handleSubmit = () => {
    if (!form) return;
    if (conf.direct) {
      let nextForm = form;
      if (section === 'warehouse') {
        /* 新增仓库分配 CK-HZ 新编号，已有仓库保留原编号（删除不回收） */
        const pool = suppliers.flatMap(s => s.warehouses.map(w => w.code).filter((c): c is string => !!c));
        const warehouses = form.warehouses.map(w => {
          if (w.code) return w;
          const code = allocatePartnerWarehouseCode(pool);
          pool.push(code);
          return { ...w, code };
        });
        nextForm = { ...form, warehouses };
      }
      updateSupplier(nextForm);
      if (section === 'warehouse') syncPartnerWarehouses(nextForm, nextForm.warehouses);
      setFeedback({ kind: 'saved', text: '修改已直接保存，无需平台审批。' });
      setEditing(false);
      window.scrollTo({ top: 0 });
      return;
    }
    if (section === 'contact') {
      updateSupplier({
        ...supplier,
        contactPerson: form.contactPerson,
        contactPosition: form.contactPosition,
        contactPhone: form.contactPhone,
        contactEmail: form.contactEmail,
        smsNotifyPhones: (form.smsNotifyPhones ?? []).slice(0, 2),
        contactProvince: form.contactProvince,
        contactCity: form.contactCity,
        contactDistrict: form.contactDistrict,
        contactAddress: form.contactAddress,
      });
      setFeedback({ kind: 'saved', text: '联系信息已直接保存，无需平台审批。' });
      setEditing(false);
      window.scrollTo({ top: 0 });
      return;
    }
    if (section === 'store') {
      /* 门店地址同时作为仓库地址：勾选的门店生成/更新对应仓库（id 以 w_store_ 标识），取消勾选或删除门店则移除 */
      const nextWarehouses = form.warehouses.filter(w => !w.id.startsWith('w_store_') || form.stores.some(st => st.asWarehouse && (st.warehouseId || `w_store_${st.id}`) === w.id));
      const codePool = [
        ...suppliers.flatMap(s => s.warehouses.map(w => w.code).filter((c): c is string => !!c)),
        ...form.warehouses.map(w => w.code).filter((c): c is string => !!c),
      ];
      const nextStores = form.stores.map(st => {
        if (!st.asWarehouse) return { ...st, warehouseId: undefined };
        const wid = st.warehouseId || `w_store_${st.id}`;
        const existing = form.warehouses.find(w => w.id === wid);
        const code = existing?.code ?? allocatePartnerWarehouseCode(codePool);
        if (!existing?.code) codePool.push(code);
        const synced: SupplierWarehouse = {
          id: wid,
          name: existing?.name || `${st.name}仓`,
          code,
          province: st.province,
          city: st.city,
          district: st.district,
          address: st.address,
          contactPerson: st.manager ?? existing?.contactPerson ?? '',
          contactPhone: st.phone ?? existing?.contactPhone ?? '',
          isDefault: existing?.isDefault ?? false,
          acceptsConsignment: st.acceptsConsignment ?? true,
          enabled: st.status === 'active',
        };
        const idx = nextWarehouses.findIndex(w => w.id === wid);
        if (idx >= 0) nextWarehouses[idx] = synced;
        else nextWarehouses.push(synced);
        return { ...st, warehouseId: wid };
      });
      /* 门店同步仓库即时写入合作商档案（仓库信息为免审分区），门店信息本身提交审批 */
      updateSupplier({ ...supplier, warehouses: nextWarehouses });
      syncPartnerWarehouses(supplier, nextWarehouses);
      setFeedback({ kind: 'submitted', text: '门店信息修改申请已提交，将在平台注册审批通过后生效；勾选同步的门店仓库已即时更新至仓库信息。' });
      submitModification({ ...form, stores: nextStores, warehouses: nextWarehouses }, auth?.username ?? '合作商', note.trim() || undefined);
      setEditing(false);
      window.scrollTo({ top: 0 });
      return;
    }
    if (section === 'basic') {
      setFeedback({ kind: 'submitted', text: '主营品牌、经营范围的修改申请已提交，将在平台注册审批通过后生效。' });
    } else {
      setFeedback({ kind: 'submitted', text: '修改申请已提交，将在平台注册审批通过后生效。' });
    }
    submitModification(form, auth?.username ?? '合作商', note.trim() || undefined);
    setEditing(false);
    window.scrollTo({ top: 0 });
  };

  /* ── 分区内容（查看态 / 编辑态共用片段） ── */

  const basicView = (
    <>
      <InfoGrid>
        <InfoItem label="合作商编号" mono emph>{supplier.code || '—'}</InfoItem>
        <InfoItem label="合作商名称" emph>{supplier.name}</InfoItem>
        <InfoItem label="合作商简称">{supplier.shortName?.trim() || '—'}</InfoItem>
        <InfoItem label="合作商类型">
          <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
            {supplier.types.map(t => (
              <span key={t} style={{ padding: '1px 8px', borderRadius: 4, fontSize: 12, fontWeight: 500, background: `${SUPPLIER_TYPE_COLORS[t]}15`, color: SUPPLIER_TYPE_COLORS[t], border: `1px solid ${SUPPLIER_TYPE_COLORS[t]}30`, whiteSpace: 'nowrap' }}>{SUPPLIER_TYPE_LABELS[t] ?? t}</span>
            ))}
          </span>
        </InfoItem>
        <InfoItem label="统一社会信用代码" mono>{supplier.unifiedCreditCode}</InfoItem>
        <InfoItem label="公司类型">{supplier.companyType || '—'}</InfoItem>
        <InfoItem label="法定代表人">{supplier.legalRepresentative}</InfoItem>
        <InfoItem label="成立日期">{supplier.establishmentDate || '—'}</InfoItem>
        <InfoItem label="注册资本">{supplier.registeredCapital || '—'}</InfoItem>
        <InfoItem label="渠道来源"><Pill tone="green">终端注册</Pill></InfoItem>
        <InfoItem label="合作时间">{supplier.cooperationDate}</InfoItem>
        <InfoItem label="公司主营品牌" span={3}>
          {(supplier.mainBrands?.length ?? 0) > 0 ? (
            <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6 }}>
              {supplier.mainBrands!.map(b => (
                <span key={b} style={{ padding: '2px 10px', borderRadius: 'var(--radius-full)', fontSize: 12, fontWeight: 500, background: '#E6F2ED', border: '1px solid rgba(1,121,93,0.3)', color: '#01795D' }}>{b}</span>
              ))}
            </span>
          ) : '—'}
        </InfoItem>
        <InfoItem label="注册地址" span={3}>{[supplier.registeredProvince, supplier.registeredCity, supplier.registeredDistrict, supplier.registeredAddress].filter(Boolean).join(' ')}</InfoItem>
        <InfoItem label="经营范围" span={3}>{supplier.businessScope || '—'}</InfoItem>
      </InfoGrid>
    </>
  );

  const contactView = (
    <InfoGrid>
      <InfoItem label="联系人">{supplier.contactPerson}</InfoItem>
      <InfoItem label="联系人职务">{supplier.contactPosition || '—'}</InfoItem>
      <InfoItem label="联系电话" mono>{supplier.contactPhone}</InfoItem>
      <InfoItem label="联系邮箱" mono>{supplier.contactEmail || '—'}</InfoItem>
      <InfoItem label="短信通知手机号" mono span={3}>
        {(supplier.smsNotifyPhones ?? []).length > 0 ? supplier.smsNotifyPhones!.join('、') : '—'}
      </InfoItem>
      <InfoItem label="联系省份">{supplier.contactProvince || '—'}</InfoItem>
      <InfoItem label="联系城市">{supplier.contactCity || '—'}</InfoItem>
      <InfoItem label="联系区县">{supplier.contactDistrict || '—'}</InfoItem>
      <InfoItem label="联系详细地址" span={3}>{supplier.contactAddress || '—'}</InfoItem>
    </InfoGrid>
  );

  const contactEdit = form && (
    <div className="pk-section">
      <h3 className="pk-section-title">联系信息<span style={{ fontSize: 11, fontWeight: 400, color: '#01795D', marginLeft: 8 }}>保存后直接生效</span></h3>
      <div className="pk-reg-grid">
        <div>
          <label className="pk-reg-label">联系人</label>
          <input className="pk-reg-input" value={form.contactPerson} onChange={e => patch({ contactPerson: e.target.value })} />
        </div>
        <div>
          <label className="pk-reg-label">联系人职务</label>
          <input className="pk-reg-input" value={form.contactPosition} onChange={e => patch({ contactPosition: e.target.value })} />
        </div>
        <div>
          <label className="pk-reg-label">联系电话</label>
          <input className="pk-reg-input" value={form.contactPhone} onChange={e => patch({ contactPhone: e.target.value })} />
        </div>
        <div>
          <label className="pk-reg-label">联系邮箱</label>
          <input className="pk-reg-input" value={form.contactEmail} onChange={e => patch({ contactEmail: e.target.value })} />
        </div>
        <div>
          <label className="pk-reg-label">短信通知手机号 1</label>
          <input className="pk-reg-input mono" placeholder="接收订单/审批通知短信" value={form.smsNotifyPhones?.[0] ?? ''} onChange={e => patch({ smsNotifyPhones: [e.target.value, form.smsNotifyPhones?.[1] ?? ''].map(x => x.trim()).filter(Boolean) })} />
        </div>
        <div>
          <label className="pk-reg-label">短信通知手机号 2（可选）</label>
          <input className="pk-reg-input mono" placeholder="第 2 个通知手机号" value={form.smsNotifyPhones?.[1] ?? ''} onChange={e => patch({ smsNotifyPhones: [form.smsNotifyPhones?.[0] ?? '', e.target.value].map(x => x.trim()).filter(Boolean) })} />
        </div>
        <div>
          <label className="pk-reg-label">联系省份</label>
          <select className="pk-reg-select" value={form.contactProvince ?? ''} onChange={e => patch({ contactProvince: e.target.value, contactCity: '', contactDistrict: '' })}>
            <option value="">请选择</option>
            {PROVINCE_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        <div>
          <label className="pk-reg-label">联系城市</label>
          <select className="pk-reg-select" value={form.contactCity ?? ''} disabled={!form.contactProvince} onChange={e => patch({ contactCity: e.target.value, contactDistrict: '' })}>
            <option value="">请选择</option>
            {form.contactProvince && getCityNames(form.contactProvince).map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="pk-reg-label">联系区县</label>
          <select className="pk-reg-select" value={form.contactDistrict ?? ''} disabled={!form.contactCity} onChange={e => patch({ contactDistrict: e.target.value })}>
            <option value="">请选择</option>
            {form.contactProvince && form.contactCity && getDistricts(form.contactProvince, form.contactCity).map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="span-3">
          <label className="pk-reg-label">联系详细地址</label>
          <input className="pk-reg-input" value={form.contactAddress} onChange={e => patch({ contactAddress: e.target.value })} />
        </div>
      </div>
      <div style={{ fontSize: 12, color: '#99A29D', marginTop: 8 }}>短信通知手机号最多设置 2 个，用于接收订单、审批等通知短信。</div>
    </div>
  );

  const warehouseView = (
    <>
      {supplier.warehouses.length === 0 && <div style={{ fontSize: 13, color: '#99A29D' }}>暂无仓库信息，点击「修改信息」补充维护</div>}
      {supplier.warehouses.map((wh, i) => (
        <div key={wh.id} className="pk-item-row">
          <div className="pk-item-idx">{i + 1}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--pk-ink)' }}>{wh.name}</span>
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--pk-ink3)' }}>{wh.code ?? '—'}</span>
              {wh.isDefault && <Pill tone="green">默认</Pill>}
              {(wh.acceptsConsignment ?? true) ? <Pill tone="green">接受寄存</Pill> : <Pill tone="amber">不接受寄存</Pill>}
              {wh.enabled === false && <Pill tone="amber">停用</Pill>}
            </div>
            <div style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>
              收货地区：{[wh.province, wh.city, wh.district].filter(Boolean).join(' / ') || '—'}　·　详细地址：{wh.address || '—'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--pk-ink3)', marginTop: 2 }}>
              {wh.contactPerson} {wh.contactPhone}
            </div>
          </div>
        </div>
      ))}
    </>
  );

  const storeView = (
    <>
      {supplier.stores.length === 0 && <div style={{ fontSize: 13, color: '#99A29D' }}>暂无门店信息，点击「申请修改信息」补充维护</div>}
      {supplier.stores.map((st, i) => (
        <div key={st.id} className="pk-item-row">
          <div className="pk-item-idx">{i + 1}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--pk-ink)' }}>{st.name}</span>
              <span className="mono" style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>{st.area}㎡</span>
              {st.status === 'active' ? <Pill tone="green">营业中</Pill> : <Pill tone="amber">已停业</Pill>}
              {st.asWarehouse && <Pill tone="green">同步为仓库</Pill>}
              {st.asWarehouse && ((st.acceptsConsignment ?? true) ? <Pill tone="green">接受寄存</Pill> : <Pill tone="amber">不接受寄存</Pill>)}
            </div>
            <div style={{ fontSize: 12, color: 'var(--pk-ink3)', marginBottom: (st.photos?.length ?? 0) > 0 ? 8 : 0 }}>
              {[st.province, st.city, st.district].filter(Boolean).join(' / ')} {st.address}{st.mainBrands.length > 0 && `　·　主营：${st.mainBrands.join('、')}`}
            </div>
            {(st.photos?.length ?? 0) > 0 && <StorePhotoGallery photos={st.photos} />}
          </div>
        </div>
      ))}
    </>
  );

  const qualificationView = (
    <>
      {/* 品牌授权资质（按品牌展示，与主营品牌联动） */}
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--pk-ink)', marginBottom: 8 }}>品牌授权资质</div>
        {(Object.keys(supplier.brandAuthFiles ?? {}).length) > 0 ? (
          <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 4 }}>
            {Object.entries(supplier.brandAuthFiles!).map(([brand, files]) => (
              <span key={brand} style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <span style={{ padding: '1px 8px', borderRadius: 4, fontSize: 12, fontWeight: 500, background: '#E6F2ED', color: '#01795D' }}>{brand}</span>
                {(files.length ? files : ['未上传']).map(f => (
                  <span key={f} style={{ padding: '1px 8px', borderRadius: 4, fontSize: 12, background: '#F4F7F6', border: '1px solid var(--pk-line2, #E4EAE8)', color: 'var(--pk-ink2)' }}>{f}</span>
                ))}
              </span>
            ))}
          </span>
        ) : (
          <div style={{ fontSize: 13, color: '#99A29D' }}>暂无品牌授权资质</div>
        )}
      </div>
      {supplier.qualificationFiles.length === 0 && <div style={{ fontSize: 13, color: '#99A29D' }}>暂无资质文件，点击「申请修改信息」补充维护</div>}
      {supplier.qualificationFiles.map((f, i) => (
        <div key={`${f}-${i}`} className="pk-item-row">
          <div className="pk-item-idx">
            <svg viewBox="0 0 16 16" fill="none" style={{ width: 13, height: 13 }}><path d="M4 1.5h5.5L13 5v9.5a1 1 0 01-1 1H4a1 1 0 01-1-1v-12a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><path d="M9.5 1.5V5H13" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/></svg>
          </div>
          <span style={{ fontSize: 13.5, color: 'var(--pk-ink)' }}>{f}</span>
        </div>
      ))}
    </>
  );

  const financeView = (
    <InfoGrid>
      <InfoItem label="税务类型">{TAX_TYPE_LABELS[supplier.taxType] ?? supplier.taxType}</InfoItem>
      <InfoItem label="结算方式">{SETTLEMENT_METHOD_LABELS[supplier.settlementMethod] ?? supplier.settlementMethod}</InfoItem>
      <InfoItem label="开票抬头">{supplier.invoiceInfo.title}</InfoItem>
      <InfoItem label="税号" mono>{supplier.invoiceInfo.taxNo || '—'}</InfoItem>
      <InfoItem label="税率" mono>{supplier.invoiceInfo.taxRate}%</InfoItem>
      <InfoItem label="开户银行">{supplier.bankAccount.bankName || '—'}</InfoItem>
      <InfoItem label="银行账号" mono>{supplier.bankAccount.accountNo || '—'}</InfoItem>
      <InfoItem label="户名">{supplier.bankAccount.accountName || '—'}</InfoItem>
      <InfoItem label="行号" mono>{supplier.bankAccount.bankNo || '—'}</InfoItem>
      <InfoItem label="结算备注" span={3}>{supplier.bankAccount.remark || '—'}</InfoItem>
    </InfoGrid>
  );

  /* ── 编辑态表单（按分区） ── */

  const basicEdit = form && (
    <>
      <div className="pk-section">
        <h3 className="pk-section-title">主营品牌与经营范围</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="pk-reg-label">公司主营品牌（品牌列表来源于平台「商品 &gt; 品牌管理」）</label>
            <BrandMultiSelect value={form.mainBrands ?? []} onChange={handleMainBrandsChange} accent="#01795D" />
            <div style={{ fontSize: 12, color: '#99A29D', marginTop: 6 }}>
              修改主营品牌需经平台审批生效；移除品牌将同步清理「资质文件」中该品牌的授权文件与门店主营品牌
            </div>
          </div>
          <div>
            <label className="pk-reg-label">经营范围</label>
            <textarea className="pk-reg-textarea" value={form.businessScope} onChange={e => patch({ businessScope: e.target.value })} />
          </div>
        </div>
      </div>
    </>
  );

  const warehouseEdit = form && (
    <div className="pk-section">
      <h3 className="pk-section-title">仓库信息</h3>
      {form.warehouses.map((w, i) => (
        <div key={w.id} className="pk-reg-item">
          <div className="pk-reg-item-idx">{i + 1}</div>
          <div className="pk-reg-item-body">
            <div className="pk-reg-grid">
              <div>
                <label className="pk-reg-label">仓库名称</label>
                <input className="pk-reg-input" value={w.name} onChange={e => updateWarehouse(i, { name: e.target.value })} />
              </div>
              <div>
                <label className="pk-reg-label">收货地区-省</label>
                <select className="pk-reg-select" value={w.province ?? ''} onChange={e => updateWarehouse(i, { province: e.target.value, city: '', district: '' })}>
                  <option value="">请选择</option>
                  {PROVINCE_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="pk-reg-label">收货地区-市</label>
                <select className="pk-reg-select" value={w.city ?? ''} disabled={!w.province} onChange={e => updateWarehouse(i, { city: e.target.value, district: '' })}>
                  <option value="">请选择</option>
                  {w.province && getCityNames(w.province).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="pk-reg-label">收货地区-区/县</label>
                <select className="pk-reg-select" value={w.district ?? ''} disabled={!w.city} onChange={e => updateWarehouse(i, { district: e.target.value })}>
                  <option value="">请选择</option>
                  {w.province && w.city && getDistricts(w.province, w.city).map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div className="span-2">
                <label className="pk-reg-label">详细地址</label>
                <input className="pk-reg-input" value={w.address} onChange={e => updateWarehouse(i, { address: e.target.value })} />
              </div>
              <div>
                <label className="pk-reg-label">仓库联系人</label>
                <input className="pk-reg-input" value={w.contactPerson} onChange={e => updateWarehouse(i, { contactPerson: e.target.value })} />
              </div>
              <div>
                <label className="pk-reg-label">联系电话</label>
                <input className="pk-reg-input" value={w.contactPhone} onChange={e => updateWarehouse(i, { contactPhone: e.target.value })} />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#57625C', cursor: 'pointer' }}>
                  <input type="radio" checked={w.isDefault} onChange={() => setDefaultWarehouse(i)} /> 设为默认仓库
                </label>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 18, flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#57625C' }}>
                  接受寄存
                  <Toggle
                    active={w.acceptsConsignment ?? true}
                    onChange={v => {
                      if (!v && hasConsignedStock(supplier.id, w.id)) {
                        window.alert(`仓库「${w.name || '未命名仓库'}」下仍有寄存商品，不允许关闭寄存。`);
                        return;
                      }
                      updateWarehouse(i, { acceptsConsignment: v });
                    }}
                  />
                  <span>{(w.acceptsConsignment ?? true) ? '接受' : '不接受'}</span>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#57625C' }}>
                  状态
                  <Toggle active={w.enabled ?? true} onChange={v => updateWarehouse(i, { enabled: v })} />
                  <span>{(w.enabled ?? true) ? '启用' : '停用'}</span>
                </span>
              </div>
            </div>
          </div>
          <button className="pk-reg-item-del" onClick={() => patch({ warehouses: form.warehouses.filter((_, x) => x !== i) })}>删除</button>
        </div>
      ))}
      <button className="pk-reg-add" onClick={() => patch({ warehouses: [...form.warehouses, newWarehouse()] })}>+ 添加仓库</button>
    </div>
  );

  const storeEdit = form && (
    <div className="pk-section">
      <h3 className="pk-section-title">门店信息</h3>
      {form.stores.map((st, i) => (
        <div key={st.id} className="pk-reg-item">
          <div className="pk-reg-item-idx">{i + 1}</div>
          <div className="pk-reg-item-body">
            <div className="pk-reg-grid">
              <div>
                <label className="pk-reg-label">门店名称</label>
                <input className="pk-reg-input" value={st.name} onChange={e => updateStoreRow(i, { name: e.target.value })} />
              </div>
              <div>
                <label className="pk-reg-label">所在省份</label>
                <select className="pk-reg-select" value={st.province ?? ''} onChange={e => updateStoreRow(i, { province: e.target.value, city: '', district: '' })}>
                  <option value="">请选择</option>
                  {PROVINCE_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="pk-reg-label">城市</label>
                <select className="pk-reg-select" value={st.city ?? ''} disabled={!st.province} onChange={e => updateStoreRow(i, { city: e.target.value, district: '' })}>
                  <option value="">请选择</option>
                  {st.province && getCityNames(st.province).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="pk-reg-label">区县</label>
                <select className="pk-reg-select" value={st.district ?? ''} disabled={!st.city} onChange={e => updateStoreRow(i, { district: e.target.value })}>
                  <option value="">请选择</option>
                  {st.province && st.city && getDistricts(st.province, st.city).map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div>
                <label className="pk-reg-label">详细地址</label>
                <input className="pk-reg-input" value={st.address} onChange={e => updateStoreRow(i, { address: e.target.value })} />
              </div>
              <div>
                <label className="pk-reg-label">门店面积（㎡）</label>
                <input className="pk-reg-input" type="number" value={st.area || ''} onChange={e => updateStoreRow(i, { area: Number(e.target.value) || 0 })} />
              </div>
              <div className="span-2">
                <label className="pk-reg-label">门店主营品牌（可选范围不超过基本信息主营品牌）</label>
                {(form.mainBrands?.length ?? 0) > 0 ? (
                  <BrandMultiSelect value={st.mainBrands} options={form.mainBrands!} onChange={v => updateStoreRow(i, { mainBrands: v })} accent="#01795D" />
                ) : (
                  <div style={{ fontSize: 12.5, color: '#99A29D' }}>请先在「基本信息」中选择公司主营品牌</div>
                )}
              </div>
              <div>
                <label className="pk-reg-label">营业状态</label>
                <select className="pk-reg-select" value={st.status} onChange={e => updateStoreRow(i, { status: e.target.value as SupplierStore['status'] })}>
                  <option value="active">营业中</option>
                  <option value="inactive">已停业</option>
                </select>
              </div>
              <div className="span-3">
                <label className="pk-reg-label">门店照片（最多 5 张）</label>
                <StorePhotoPicker photos={st.photos ?? []} onChange={v => updateStoreRow(i, { photos: v })} accent="#01795D" />
              </div>
              <div className="span-3" style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#57625C' }}>
                  门店地址同时作为仓库地址
                  <Toggle
                    active={!!st.asWarehouse}
                    onChange={v => updateStoreRow(i, { asWarehouse: v, acceptsConsignment: v ? (st.acceptsConsignment ?? true) : st.acceptsConsignment })}
                  />
                  <span>{st.asWarehouse ? '是' : '否'}</span>
                </span>
                {st.asWarehouse && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#57625C' }}>
                    接受寄存
                    <Toggle active={st.acceptsConsignment ?? true} onChange={v => updateStoreRow(i, { acceptsConsignment: v })} />
                    <span>{(st.acceptsConsignment ?? true) ? '接受' : '不接受'}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
          <button className="pk-reg-item-del" onClick={() => patch({ stores: form.stores.filter((_, x) => x !== i) })}>删除</button>
        </div>
      ))}
      <button className="pk-reg-add" onClick={() => patch({ stores: [...form.stores, newStore()] })}>+ 添加门店</button>
    </div>
  );

  const qualificationEdit = form && (
    <div className="pk-section">
      <h3 className="pk-section-title">资质文件（{form.qualificationFiles.length}/5）</h3>
      <div className="pk-reg-grid" style={{ marginBottom: 14 }}>
        {QUALIFICATION_OPTIONS.map(f => (
          <button key={f} type="button" className="pk-reg-add" style={{ textAlign: 'left' }}
            onClick={() => patch({ qualificationFiles: form.qualificationFiles.includes(f) ? form.qualificationFiles.filter(x => x !== f) : [...form.qualificationFiles, f] })}>
            {form.qualificationFiles.includes(f) ? '✓ ' : '+ '}{f.replace('.pdf', '')}
          </button>
        ))}
      </div>
      <div>
        <label className="pk-reg-label">品牌授权资质</label>
        <BrandAuthUploader brands={form.mainBrands ?? []} files={form.brandAuthFiles ?? {}} onChange={next => patch({ brandAuthFiles: next })} accent="#01795D" />
        <div style={{ fontSize: 12, color: '#99A29D', marginTop: 6 }}>
          品牌授权资质随「基本信息」中的主营品牌联动，需为每个主营品牌上传对应授权文件
        </div>
      </div>
    </div>
  );

  const financeEdit = form && (
    <div className="pk-section">
      <h3 className="pk-section-title">结算信息</h3>
      <div className="pk-reg-grid">
        <div>
          <label className="pk-reg-label">税务类型</label>
          <select className="pk-reg-select" value={form.taxType} onChange={e => patch({ taxType: e.target.value as SupplierItem['taxType'] })}>
            {Object.entries(TAX_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="pk-reg-label">开票抬头（与户名保持一致）</label>
          <input className="pk-reg-input" value={form.invoiceInfo.title} onChange={e => patch({ invoiceInfo: { ...form.invoiceInfo, title: e.target.value }, bankAccount: { ...form.bankAccount, accountName: e.target.value } })} />
        </div>
        <div>
          <label className="pk-reg-label">税号</label>
          <input className="pk-reg-input" value={form.invoiceInfo.taxNo} onChange={e => patch({ invoiceInfo: { ...form.invoiceInfo, taxNo: e.target.value } })} />
        </div>
        <div>
          <label className="pk-reg-label">开户银行</label>
          <input className="pk-reg-input" value={form.bankAccount.bankName} onChange={e => patch({ bankAccount: { ...form.bankAccount, bankName: e.target.value } })} />
        </div>
        <div>
          <label className="pk-reg-label">银行账号</label>
          <input className="pk-reg-input" value={form.bankAccount.accountNo} onChange={e => patch({ bankAccount: { ...form.bankAccount, accountNo: e.target.value } })} />
        </div>
        <div>
          <label className="pk-reg-label">户名（与开票抬头保持一致）</label>
          <input className="pk-reg-input" value={form.bankAccount.accountName} onChange={e => patch({ bankAccount: { ...form.bankAccount, accountName: e.target.value }, invoiceInfo: { ...form.invoiceInfo, title: e.target.value } })} />
        </div>
        <div>
          <label className="pk-reg-label">行号</label>
          <input className="pk-reg-input" value={form.bankAccount.bankNo} onChange={e => patch({ bankAccount: { ...form.bankAccount, bankNo: e.target.value } })} />
        </div>
        <div>
          <label className="pk-reg-label">结算备注</label>
          <input className="pk-reg-input" value={form.bankAccount.remark} onChange={e => patch({ bankAccount: { ...form.bankAccount, remark: e.target.value } })} />
        </div>
      </div>
    </div>
  );

  /* ── 编辑态 ── */
  if (editing && form) {
    return (
      <div className="pk-page">
        <PageHead
          eyebrow={eyebrow}
          title={`修改${conf.title}`}
          desc={conf.direct
            ? '本页内容可直接修改保存，无需平台审批。'
            : '修改内容提交后将进入平台「注册审批」流程，审批通过后自动更新合作商档案。'}
        />
        {error && <div className="pk-reg-error">{error}</div>}

        <div className="pk-panel">
          {section === 'basic' && basicEdit}
          {section === 'contact' && contactEdit}
          {section === 'warehouse' && warehouseEdit}
          {section === 'store' && storeEdit}
          {section === 'qualification' && qualificationEdit}
          {section === 'finance' && financeEdit}

          {/* 修改说明（仅需审批分区显示） + 提交 */}
          <div className="pk-section">
            {!conf.direct && (
              <>
                <h3 className="pk-section-title">修改说明</h3>
                <input className="pk-reg-input" placeholder="简要说明本次修改内容（选填）" value={note} onChange={e => setNote(e.target.value)} />
              </>
            )}
            <div className="pk-reg-footer" style={{ marginTop: 18 }}>
              <button className="pk-reg-cancel" onClick={() => setEditing(false)}>关闭</button>
              <button className="pk-reg-submit" onClick={handleSubmit}>{conf.direct ? '保存' : '提交修改申请'}</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ── 查看态 ── */
  return (
    <div className="pk-page">
      <PageHead
        eyebrow={eyebrow}
        title={conf.title}
        desc={conf.desc}
        actions={<button className="pk-reg-submit" style={{ height: 38, padding: '0 22px', fontSize: 13, letterSpacing: 'normal', textIndent: 0 }} onClick={startEdit}>{conf.direct ? '修改信息' : '申请修改信息'}</button>}
      />

      {/* 保存成功 / 审批中提示 */}
      {feedback && (
        <div className="pk-register-tip" style={{ marginBottom: 16 }}>
          <b>{feedback.text}</b>
        </div>
      )}
      {!conf.direct && pendingApprovals.length > 0 && (
        <div className="pk-register-tip" style={{ marginBottom: 16 }}>
          <b>有 {pendingApprovals.length} 条信息修改申请正在平台审批中</b>（
          {pendingApprovals.map(a => a.code).join('、')}
          ）。审批通过前，本页仍显示原档案信息；请勿重复提交相同修改。
        </div>
      )}

      <div className="pk-panel">
        <div className="pk-section">
          <h3 className="pk-section-title">{conf.title}</h3>
          {section === 'basic' && basicView}
          {section === 'contact' && contactView}
          {section === 'warehouse' && warehouseView}
          {section === 'store' && storeView}
          {section === 'qualification' && qualificationView}
          {section === 'finance' && financeView}
        </div>
      </div>
    </div>
  );
}

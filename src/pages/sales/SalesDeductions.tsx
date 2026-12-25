import { useEffect, useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import Toggle from '../../components/common/Toggle';
import Pagination from '../../components/common/Pagination';
import { useCustomerStore } from '../../stores/customerStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { CUSTOMER_TYPE_LABELS } from '../../data/customers';
import { REGIONS } from '../../data/regions';
import type { CustomerItem, CustomerType, PlatformItem } from '../../types';

const TYPE_TABS: CustomerType[] = ['direct', 'channel', 'platform', 'personal'];
const rateText = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? `${v}%` : '未设置');

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

interface DeductionTarget {
  id: string;
  name: string;
  code: string;
  type: CustomerType;
  entity: CustomerItem | PlatformItem;
}

/**
 * 客户 · 扣点设置
 * 客户 × 平台扣点（开关 + 扣点）与淡茶扣点（默认 + 服务商覆盖）统一维护。
 */
export default function SalesDeductions() {
  const customers = useCustomerStore((s) => s.customers);
  const platforms = useCustomerStore((s) => s.platforms);
  const updateCustomer = useCustomerStore((s) => s.updateCustomer);
  const updatePlatform = useCustomerStore((s) => s.updatePlatform);
  const addOpRecord = useCustomerStore((s) => s.addOpRecord);
  const suppliers = useSupplierStore((s) => s.suppliers);

  const [activeType, setActiveType] = useState<CustomerType>('direct');
  const [selectedId, setSelectedId] = useState('');
  const [keyword, setKeyword] = useState('');
  const [settingTab, setSettingTab] = useState<'platform' | 'dacha'>('platform');
  const [supplierKeyword, setSupplierKeyword] = useState('');
  const [supplierProvince, setSupplierProvince] = useState('');
  const [supplierCity, setSupplierCity] = useState('');
  const [platformDrafts, setPlatformDrafts] = useState<Record<string, { enabled: boolean; rate: string }>>({});
  const [dachaDraft, setDachaDraft] = useState('');
  const [overrideDrafts, setOverrideDrafts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  /** 各客户类型可选实体：平台客户以平台主数据为准 */
  const targets = useMemo<DeductionTarget[]>(() => {
    if (activeType === 'platform') {
      return platforms.map((p) => ({ id: p.id, name: p.name, code: p.code || '—', type: 'platform' as const, entity: p }));
    }
    return customers
      .filter((c) => c.type === activeType)
      .map((c) => ({ id: c.id, name: c.name, code: c.customerCode || '—', type: c.type, entity: c }));
  }, [activeType, customers, platforms]);

  const filteredTargets = useMemo(() => {
    const kw = keyword.trim();
    if (!kw) return targets;
    return targets.filter((t) => t.name.includes(kw) || t.code.includes(kw));
  }, [targets, keyword]);

  const pagedTargets = useMemo(
    () => filteredTargets.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filteredTargets, currentPage, pageSize],
  );

  useEffect(() => { setCurrentPage(1); }, [keyword, activeType, pageSize]);

  const current = targets.find((t) => t.id === selectedId) ?? filteredTargets[0] ?? null;

  /** 切换类型 / 选中客户时载入草稿 */
  useEffect(() => {
    if (!targets.some((t) => t.id === selectedId)) {
      setSelectedId(targets[0]?.id ?? '');
    }
  }, [targets, selectedId]);

  useEffect(() => {
    if (!current) {
      setPlatformDrafts({});
      setDachaDraft('');
      setOverrideDrafts({});
      return;
    }
    const setting = current.entity.platformDeductions ?? {};
    setPlatformDrafts(Object.fromEntries(platforms.map((p) => {
      const item = setting[p.id];
      return [p.id, { enabled: item?.enabled === true, rate: typeof item?.rate === 'number' ? String(item.rate) : '' }];
    })));
    setDachaDraft(typeof current.entity.dachaRate === 'number' ? String(current.entity.dachaRate) : '');
    setOverrideDrafts(Object.fromEntries(
      suppliers
        .filter((s) => s.types.includes('service'))
        .map((s) => {
          const v = current.entity.dachaRates?.[s.id];
          return [s.id, typeof v === 'number' ? String(v) : ''];
        }),
    ));
    setNotice('');
  }, [current?.id, platforms, suppliers]);

  const serviceSuppliers = useMemo(
    () => suppliers.filter((s) => s.types.includes('service')),
    [suppliers],
  );

  /** 地区筛选：省份可选城市 */
  const cityOptions = useMemo(
    () => REGIONS.find((p) => p.name === supplierProvince)?.cities.map((c) => c.name) ?? [],
    [supplierProvince],
  );

  /** 淡茶扣点服务商列表：按名称 / 地区筛选 */
  const filteredServiceSuppliers = useMemo(() => {
    const kw = supplierKeyword.trim();
    return serviceSuppliers.filter((s) => {
      if (kw && !s.name.includes(kw) && !(s.code ?? '').includes(kw)) return false;
      if (supplierProvince && s.registeredProvince !== supplierProvince && s.contactProvince !== supplierProvince) return false;
      if (supplierCity && s.registeredCity !== supplierCity && s.contactCity !== supplierCity) return false;
      return true;
    });
  }, [serviceSuppliers, supplierKeyword, supplierProvince, supplierCity]);

  const parseRate = (raw: string): number | null => {
    const text = raw.trim();
    if (text === '') return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : NaN;
  };

  const save = () => {
    if (!current) return;
    const dachaRate = parseRate(dachaDraft);
    if (dachaRate !== null && (Number.isNaN(dachaRate) || dachaRate < 0 || dachaRate > 100)) {
      window.alert('淡茶扣点请输入 0-100 之间的数字（留空表示未设置）');
      return;
    }
    const platformDeductions: Record<string, { enabled: boolean; rate: number | null }> = {};
    for (const p of platforms) {
      const draft = platformDrafts[p.id] ?? { enabled: false, rate: '' };
      const rate = parseRate(draft.rate);
      if (rate !== null && (Number.isNaN(rate) || rate < 0 || rate > 100)) {
        window.alert(`「${p.name}」平台扣点请输入 0-100 之间的数字（留空表示未设置）`);
        return;
      }
      if (draft.enabled && rate !== null && dachaRate !== null && rate + dachaRate > 100) {
        window.alert(`「${p.name}」平台扣点 + 淡茶扣点不能超过 100%`);
        return;
      }
      platformDeductions[p.id] = { enabled: draft.enabled, rate };
    }
    const dachaRates: Record<string, number> = {};
    for (const s of serviceSuppliers) {
      const rate = parseRate(overrideDrafts[s.id] ?? '');
      if (rate === null) continue;
      if (Number.isNaN(rate) || rate < 0 || rate > 100) {
        window.alert(`服务商「${s.name}」淡茶扣点请输入 0-100 之间的数字（留空表示跟随默认）`);
        return;
      }
      for (const p of platforms) {
        const ps = platformDeductions[p.id];
        if (ps?.enabled && typeof ps.rate === 'number' && ps.rate + rate > 100) {
          window.alert(`服务商「${s.name}」淡茶扣点 + 「${p.name}」平台扣点不能超过 100%`);
          return;
        }
      }
      dachaRates[s.id] = rate;
    }
    const patch = { platformDeductions, dachaRate, dachaRates };
    if (current.type === 'platform') {
      updatePlatform(current.id, patch);
    } else {
      updateCustomer(current.id, patch);
    }
    addOpRecord(current.code, '修改扣点设置', `平台 ${Object.values(platformDeductions).filter((x) => x.enabled).length} 个 · 淡茶扣点 ${rateText(dachaRate)} · 服务商覆盖 ${Object.keys(dachaRates).length} 家`);
    setNotice('扣点设置已保存');
  };

  const enabledCount = Object.values(platformDrafts).filter((x) => x.enabled).length;
  const overrideCount = Object.values(overrideDrafts).filter((v) => v.trim() !== '').length;
  const unconfiguredCount = Object.entries(platformDrafts).filter(([id, x]) => {
    const p = platforms.find((pl) => pl.id === id);
    return p && x.enabled && (x.rate.trim() === '');
  }).length;

  return (
    <>
      <ContentHeader title="扣点设置" breadcrumbs={['客户', '扣点设置']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.8 }}>
          统一维护扣点设置：<strong>平台扣点</strong>按「客户 × 平台」设置，先启用平台再设置扣点；<strong>淡茶扣点</strong>为客户默认值，可按服务商单独覆盖。
          计算口径：扣点模式采购价 = 销售实价 ×（1 − 平台扣点 − 淡茶扣点）；经平台下单 / 转派时未配置扣点将阻断并提示。
          <strong>0% 是有效扣点，「未设置」表示未配置。</strong>
        </div>

        <div style={{ display: 'flex', gap: 4, padding: 2, background: 'var(--color-neutral-100)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-4)', width: 'fit-content' }}>
          {TYPE_TABS.map((t) => (
            <button
              key={t}
              data-tab-trigger
              onClick={() => { setActiveType(t); setKeyword(''); setSelectedId(''); }}
              style={{
                padding: '6px 16px', borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer',
                background: activeType === t ? 'var(--color-neutral-0)' : 'transparent',
                color: activeType === t ? 'var(--color-module-current-base)' : 'var(--color-neutral-500)',
                fontSize: 'var(--text-sm)', fontWeight: activeType === t ? 'var(--font-medium)' : 'normal',
                boxShadow: activeType === t ? 'var(--shadow-sm)' : 'none',
              }}
            >
              {CUSTOMER_TYPE_LABELS[t]}
              <span style={{ marginLeft: 6, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                {t === 'platform' ? platforms.length : customers.filter((c) => c.type === t).length}
              </span>
            </button>
          ))}
        </div>

        <Card style={{ padding: 'var(--space-4)' }}>
          <div style={{ display: 'flex', gap: 'var(--space-4)', alignItems: 'flex-start' }}>
            {/* 左侧客户列表 */}
            <div style={{ width: 260, flexShrink: 0, borderRight: '1px solid var(--color-neutral-100)', paddingRight: 'var(--space-4)' }}>
              <input
                className="filter-input"
                placeholder="搜索客户名称 / 编号..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                style={{ width: '100%', marginBottom: 'var(--space-2)' }}
              />
              <div style={{ maxHeight: 560, overflowY: 'auto' }}>
                {pagedTargets.map((t) => {
                  const enabled = Object.values(t.entity.platformDeductions ?? {}).filter((x) => x.enabled).length;
                  const active = current?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setSelectedId(t.id)}
                      style={{
                        width: '100%', textAlign: 'left', border: 'none', cursor: 'pointer',
                        padding: '9px 10px', borderRadius: 'var(--radius-md)', marginBottom: 4,
                        background: active ? 'var(--color-module-current-lightest)' : 'transparent',
                        color: active ? 'var(--color-module-current-base)' : 'var(--color-neutral-700)',
                      }}
                    >
                      <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)' }}>{t.name}</span>
                      <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>
                        {t.code} · {enabled} 个平台 · 淡茶 {rateText(t.entity.dachaRate)}
                      </span>
                    </button>
                  );
                })}
                {filteredTargets.length === 0 && (
                  <div style={{ padding: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)', textAlign: 'center' }}>暂无客户</div>
                )}
              </div>
              <Pagination total={filteredTargets.length} page={currentPage} pageSize={pageSize} onPage={setCurrentPage} onPageSize={setPageSize} label="个客户" />
            </div>

            {/* 右侧扣点配置 */}
            <div style={{ flex: 1, minWidth: 0 }}>
              {!current ? (
                <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>请选择左侧客户</div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)' }}>{current.name}</span>
                    <span className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{current.code}</span>
                    {pill('#E3F2FD', '#0F64B5', CUSTOMER_TYPE_LABELS[current.type])}
                    {unconfiguredCount > 0 && pill('#FFF3E0', '#B26A00', `${unconfiguredCount} 个平台待配置扣点`)}
                  </div>

                  {/* 扣点设置 Tab：平台扣点 / 淡茶扣点 */}
                  <div style={{ display: 'flex', gap: 4, padding: 2, background: 'var(--color-neutral-100)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-3)', width: 'fit-content' }}>
                    {([
                      { key: 'platform' as const, label: '平台扣点设置', badge: `${enabledCount} 个平台已启用` },
                      { key: 'dacha' as const, label: '淡茶扣点设置', badge: `${overrideCount} 家服务商覆盖` },
                    ]).map((tab) => (
                      <button
                        key={tab.key}
                        data-tab-trigger
                        onClick={() => setSettingTab(tab.key)}
                        style={{
                          padding: '6px 16px', borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer',
                          background: settingTab === tab.key ? 'var(--color-neutral-0)' : 'transparent',
                          color: settingTab === tab.key ? 'var(--color-module-current-base)' : 'var(--color-neutral-500)',
                          fontSize: 'var(--text-sm)', fontWeight: settingTab === tab.key ? 'var(--font-medium)' : 'normal',
                          boxShadow: settingTab === tab.key ? 'var(--shadow-sm)' : 'none',
                        }}
                      >
                        {tab.label}
                        <span style={{ marginLeft: 6, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{tab.badge}</span>
                      </button>
                    ))}
                  </div>

                  {settingTab === 'platform' ? (
                    <>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-2)' }}>
                        打开开关表示该客户可经该平台销售；启用后必须配置平台扣点，否则经平台下单会被阻断。
                      </div>
                      <table className="detail-inline-table">
                        <thead><tr><th>平台</th><th style={{ width: 90 }}>启用</th><th style={{ width: 150 }}>平台扣点（%）</th><th style={{ width: 160 }}>状态</th></tr></thead>
                        <tbody>
                          {platforms.map((p) => {
                            const draft = platformDrafts[p.id] ?? { enabled: false, rate: '' };
                            const configured = draft.enabled && draft.rate.trim() !== '';
                            return (
                              <tr key={p.id}>
                                <td>
                                  <span style={{ fontWeight: 'var(--font-medium)' }}>{p.name}</span>
                                  <span className="mono" style={{ marginLeft: 6, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{p.code || '—'}</span>
                                </td>
                                <td>
                                  <Toggle
                                    active={draft.enabled}
                                    onChange={(next) => setPlatformDrafts((prev) => ({ ...prev, [p.id]: { ...draft, enabled: next } }))}
                                  />
                                </td>
                                <td>
                                  <input
                                    className="filter-input mono"
                                    type="number" min={0} max={100}
                                    placeholder="未设置"
                                    disabled={!draft.enabled}
                                    value={draft.rate}
                                    onChange={(e) => setPlatformDrafts((prev) => ({ ...prev, [p.id]: { ...draft, rate: e.target.value } }))}
                                    style={{ width: 120 }}
                                  />
                                </td>
                                <td>
                                  {!draft.enabled
                                    ? pill('#F5F5F5', '#9E9E9E', '未启用')
                                    : configured
                                      ? pill('#E8F5E9', '#01795D', '已启用')
                                      : pill('#FFF3E0', '#B26A00', '已启用 · 未配置')}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 'var(--space-2)' }}>
                        默认值适用于全部服务商；可在下方按服务商单独覆盖。0% 为有效值，留空表示未设置。
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-3)', background: 'var(--color-neutral-50)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-3)' }}>
                        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)' }}>默认淡茶扣点（%）</span>
                        <input
                          className="filter-input mono"
                          type="number" min={0} max={100}
                          placeholder="未设置"
                          value={dachaDraft}
                          onChange={(e) => setDachaDraft(e.target.value)}
                          style={{ width: 140 }}
                        />
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                          {dachaDraft.trim() === '' ? '未设置：转派扣点模式会被阻断' : `生效：${dachaDraft}%`}
                        </span>
                      </div>

                      {/* 服务商筛选：名称 + 地区 */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)', flexWrap: 'wrap' }}>
                        <input
                          className="filter-input"
                          placeholder="搜索服务商名称 / 编号..."
                          value={supplierKeyword}
                          onChange={(e) => setSupplierKeyword(e.target.value)}
                          style={{ width: 220 }}
                        />
                        <select
                          className="filter-select"
                          value={supplierProvince}
                          onChange={(e) => { setSupplierProvince(e.target.value); setSupplierCity(''); }}
                        >
                          <option value="">全部省份</option>
                          {REGIONS.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                        </select>
                        <select
                          className="filter-select"
                          value={supplierCity}
                          disabled={!supplierProvince}
                          onChange={(e) => setSupplierCity(e.target.value)}
                        >
                          <option value="">全部城市</option>
                          {cityOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
                          共 {filteredServiceSuppliers.length} / {serviceSuppliers.length} 家服务商
                        </span>
                      </div>

                      <table className="detail-inline-table">
                        <thead><tr><th>服务商</th><th>地区</th><th style={{ width: 170 }}>单独扣点（%）</th><th style={{ width: 120 }}>生效值</th></tr></thead>
                        <tbody>
                          {filteredServiceSuppliers.map((s) => {
                            const draft = overrideDrafts[s.id] ?? '';
                            const defaultRate = parseRate(dachaDraft);
                            const effective = draft.trim() !== ''
                              ? parseRate(draft)
                              : (defaultRate !== null && !Number.isNaN(defaultRate) ? defaultRate : null);
                            return (
                              <tr key={s.id}>
                                <td style={{ fontWeight: 'var(--font-medium)' }}>{s.name}</td>
                                <td style={{ fontSize: 'var(--text-sm)' }}>{[s.registeredProvince, s.registeredCity].filter(Boolean).join(' / ') || '—'}</td>
                                <td>
                                  <input
                                    className="filter-input mono"
                                    type="number" min={0} max={100}
                                    placeholder={defaultRate !== null && !Number.isNaN(defaultRate) ? `跟随默认（${defaultRate}%）` : '跟随默认（未设置）'}
                                    value={draft}
                                    onChange={(e) => setOverrideDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))}
                                    style={{ width: 140 }}
                                  />
                                </td>
                                <td className="mono" style={{ color: effective === null ? 'var(--color-neutral-400)' : '#01795D', fontWeight: 'var(--font-medium)' }}>
                                  {rateText(effective)}
                                </td>
                              </tr>
                            );
                          })}
                          {filteredServiceSuppliers.length === 0 && (
                            <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--color-neutral-400)', padding: 'var(--space-3)' }}>
                              {serviceSuppliers.length === 0 ? '暂无服务商' : '没有符合筛选条件的服务商'}
                            </td></tr>
                          )}
                        </tbody>
                      </table>
                    </>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
                    <span style={{ fontSize: 'var(--text-sm)', color: notice ? '#01795D' : 'var(--color-neutral-400)' }}>{notice}</span>
                    <Button onClick={save}>保存扣点设置</Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}

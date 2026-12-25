/**
 * 退货处理工作台（合作商工作台 / 自营工作台共用同一组件）
 * 退货由管理后台统一发起，并按履约主体推送至此（合作商不再登记退货）；本页负责受理与后续执行：
 * 受理 / 拒绝 → 联系客户寄回并登记寄回物流 → 确认收货质检 → 完成处理（退款确认 / 换货补发物流）。
 * variant='partner'（默认）：按当前登录合作商过滤 handlerType==='partner' 的退货单；
 * variant='self'：自营工作台，展示 handlerType==='self' 的全部退货单。
 * embedded=true 时作为弹窗嵌入订单处理页（省去页头）。
 */
import { useState, useMemo, useEffect } from 'react';
import { specOfProduct, productDisplayName } from '../../utils/productSpec';
import Button from '../../components/common/Button';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../../components/common/DetailDrawer';
import Pagination from '../../components/common/Pagination';
import HScrollBox from '../../components/common/HScrollBox';
import { PageHead, Pill } from './PartnerUI';
import { getPartnerAuth } from './PartnerLayout';
import { useReturnStore } from '../../stores/returnStore';
import { useSupplierStore } from '../../stores/supplierStore';
import type { PartnerReturn, PartnerReturnStatus } from '../../types';
import './partner.css';

const money = (n: number) => `¥${n.toLocaleString()}`;

const LOGISTICS_COMPANIES = ['顺丰速运', '京东物流', '德邦物流', '中通快递', '圆通速递'];

/** 状态 Tab（待受理 / 已受理·待寄回 / 已寄回·待收货 / 已收货·待处理 / 已完成 / 已拒绝） */
const STATUS_TABS: { key: PartnerReturnStatus | ''; label: string }[] = [
  { key: '', label: '全部' },
  { key: 'pending', label: '待受理' },
  { key: 'accepted', label: '已受理·待寄回' },
  { key: 'shipped', label: '已寄回·待收货' },
  { key: 'received', label: '已收货·待处理' },
  { key: 'completed', label: '已完成' },
  { key: 'rejected', label: '已拒绝' },
];

const STATUS_TONE: Record<PartnerReturnStatus, 'amber' | 'blue' | 'purple' | 'green' | 'gray' | 'red'> = {
  pending: 'amber',
  accepted: 'blue',
  shipped: 'purple',
  received: 'blue',
  completed: 'green',
  rejected: 'red',
};
const STATUS_LABELS: Record<PartnerReturnStatus, string> = {
  pending: '待受理', accepted: '已受理', shipped: '客户已寄回', received: '已收货', completed: '已完成', rejected: '已拒绝',
};

type ActionKind = 'accept' | 'reject' | 'registerReturn' | 'receive' | 'finish';

/** 工作台动作弹窗配置：是否需登记物流、备注要求 */
function actionMetaOf(kind: ActionKind, ret: PartnerReturn) {
  switch (kind) {
    case 'accept':
      return { title: '受理退货', needTracking: false, companyLabel: '', trackingLabel: '', noteLabel: '受理备注（选填，如退货收件地址、寄回要求）', noteRequired: false, notePlaceholder: '如：请客户寄回至××仓，收件人×师傅，到付拒收', confirm: '确认受理' };
    case 'reject':
      return { title: '拒绝退货', needTracking: false, companyLabel: '', trackingLabel: '', noteLabel: '拒绝原因 *', noteRequired: true, notePlaceholder: '请说明拒绝原因，将同步至管理后台', confirm: '确认拒绝' };
    case 'registerReturn':
      return { title: '登记客户寄回', needTracking: true, companyLabel: '物流公司 *', trackingLabel: '物流单号 *', noteLabel: '备注（选填）', noteRequired: false, notePlaceholder: '如：客户已寄出，预计 2 天到达', confirm: '确认登记' };
    case 'receive':
      return { title: '确认收货', needTracking: false, companyLabel: '', trackingLabel: '', noteLabel: '质检备注（选填）', noteRequired: false, notePlaceholder: '如：包装完好，商品未拆封 / 已拆封影响二次销售', confirm: '确认收货' };
    case 'finish':
      return ret.solution === 'exchange'
        ? { title: '完成处理 · 换货补发', needTracking: true, companyLabel: '补发物流公司 *', trackingLabel: '补发物流单号 *', noteLabel: '处理说明（选填）', noteRequired: false, notePlaceholder: '如：已重新发出同款商品', confirm: '确认补发完成' }
        : { title: '完成处理 · 退款', needTracking: false, companyLabel: '', trackingLabel: '', noteLabel: '处理说明（选填，如退款渠道）', noteRequired: false, notePlaceholder: '如：质检通过，原路退回', confirm: '确认退款完成' };
  }
}

/** 退货处理工作台：处理管理后台推送的退货单（受理 → 登记寄回 → 确认收货质检 → 完成退款/换货补发） */
export default function PartnerReturns({ embedded = false, variant = 'partner' }: { embedded?: boolean; variant?: 'partner' | 'self' } = {}) {
  const returns = useReturnStore((s) => s.returns);
  const setStatus = useReturnStore((s) => s.setStatus);
  const suppliers = useSupplierStore((s) => s.suppliers);
  const isSelf = variant === 'self';

  const myId = useMemo(() => {
    if (isSelf) return '';
    const auth = getPartnerAuth();
    return auth?.supplierId ?? suppliers.find((s) => s.terminal.enabled && s.terminal.username === auth?.username)?.id ?? '';
  }, [suppliers, isSelf]);

  const [keyword, setKeyword] = useState('');
  const [filterStatus, setFilterStatus] = useState<PartnerReturnStatus | ''>('');
  const [selected, setSelected] = useState<PartnerReturn | null>(null);
  /** 动作弹窗（受理 / 拒绝 / 登记寄回 / 确认收货 / 完成处理） */
  const [action, setAction] = useState<{ ret: PartnerReturn; kind: ActionKind } | null>(null);
  const [company, setCompany] = useState('顺丰速运');
  const [trackingNo, setTrackingNo] = useState('');
  const [note, setNote] = useState('');
  const [actionErr, setActionErr] = useState('');
  const [msg, setMsg] = useState('');
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 3600); };
  /** 分页 */
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  /** 本工作台可见的退货单：合作商 = 推送给自己且处理方为合作商；自营 = 全部 handlerType==='self' */
  const mine = useMemo(
    () => (isSelf ? returns.filter((r) => r.handlerType === 'self') : returns.filter((r) => r.handlerType === 'partner' && r.supplierId === myId)),
    [returns, myId, isSelf],
  );

  const filtered = useMemo(() => {
    const kw = keyword.trim();
    return mine.filter((r) => {
      if (filterStatus && r.status !== filterStatus) return false;
      if (kw && !r.code.includes(kw) && !r.sourceOrderCode.includes(kw) && !r.customerName.includes(kw) && !r.reason.includes(kw)) return false;
      return true;
    });
  }, [mine, keyword, filterStatus]);

  const statusCounts = useMemo(() => {
    const c: Record<string, number> = { '': mine.length };
    STATUS_TABS.forEach((t) => { if (t.key) c[t.key] = mine.filter((r) => r.status === t.key).length; });
    return c;
  }, [mine]);

  const pagedRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => { setPage(1); }, [keyword, filterStatus, pageSize]);

  const openAction = (ret: PartnerReturn, kind: ActionKind) => {
    setCompany('顺丰速运');
    setTrackingNo('');
    setNote('');
    setActionErr('');
    setAction({ ret, kind });
  };

  const confirmAction = () => {
    if (!action) return;
    const { ret, kind } = action;
    const meta = actionMetaOf(kind, ret);
    const noteTrim = note.trim();
    if (meta.needTracking && !trackingNo.trim()) { setActionErr('请填写物流单号'); return; }
    if (meta.noteRequired && !noteTrim) { setActionErr('请填写拒绝原因'); return; }
    const logistics = meta.needTracking ? { company: company.trim() || '快递', trackingNo: trackingNo.trim() } : undefined;
    const logText = logistics ? `${logistics.company} ${logistics.trackingNo}` : '';
    switch (kind) {
      case 'accept':
        setStatus(ret.id, 'accepted', [`${ret.solution === 'refund' ? '退款' : '换货'}处理`, noteTrim].filter(Boolean).join(' · '));
        flash(`退货单 ${ret.code} 已受理，请联系客户 ${ret.customerContact?.name ?? ret.customerName} 寄回`);
        break;
      case 'reject':
        setStatus(ret.id, 'rejected', `拒绝原因：${noteTrim}`);
        flash(`退货单 ${ret.code} 已拒绝（原因已同步管理后台）`);
        break;
      case 'registerReturn':
        setStatus(ret.id, 'shipped', [logText, noteTrim].filter(Boolean).join(' · '), { returnLogistics: logistics });
        flash(`退货单 ${ret.code} 已登记客户寄回：${logText}`);
        break;
      case 'receive':
        setStatus(ret.id, 'received', noteTrim || '退货商品已签收，待质检确认');
        flash(`退货单 ${ret.code} 已确认收货`);
        break;
      case 'finish':
        if (ret.solution === 'exchange') {
          setStatus(ret.id, 'completed', [`换货补发：${logText}`, noteTrim].filter(Boolean).join(' · '), { exchangeLogistics: logistics });
          flash(`退货单 ${ret.code} 换货补发完成：${logText}`);
        } else {
          setStatus(ret.id, 'completed', noteTrim || `已退款 ${money(ret.refundAmount)}`);
          flash(`退货单 ${ret.code} 退款完成 ${money(ret.refundAmount)}`);
        }
        break;
    }
    setAction(null);
    setSelected(null);
  };

  const statusPill = (st: PartnerReturnStatus) => <Pill tone={STATUS_TONE[st]}>{STATUS_LABELS[st]}</Pill>;
  const solutionPill = (r: PartnerReturn) => (
    <Pill tone={r.solution === 'refund' ? 'green' : 'purple'}>{r.solution === 'refund' ? '退款' : '换货'}</Pill>
  );

  /** 行操作：按状态推进（执行方唯一操作入口，管理后台仅兜底代处理） */
  const rowActions = (r: PartnerReturn) => {
    switch (r.status) {
      case 'pending':
        return (
          <>
            <Button size="sm" onClick={() => openAction(r, 'accept')}>受理</Button>
            <Button size="sm" variant="ghost" onClick={() => openAction(r, 'reject')}>拒绝</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(r)}>查看</Button>
          </>
        );
      case 'accepted':
        return (
          <>
            <Button size="sm" onClick={() => openAction(r, 'registerReturn')}>登记寄回</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(r)}>查看</Button>
          </>
        );
      case 'shipped':
        return (
          <>
            <Button size="sm" onClick={() => openAction(r, 'receive')}>确认收货</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(r)}>查看</Button>
          </>
        );
      case 'received':
        return (
          <>
            <Button size="sm" onClick={() => openAction(r, 'finish')}>{r.solution === 'exchange' ? '补发换货' : '完成退款'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(r)}>查看</Button>
          </>
        );
      default:
        return <Button size="sm" variant="ghost" onClick={() => setSelected(r)}>查看</Button>;
    }
  };

  const actionMeta = action ? actionMetaOf(action.kind, action.ret) : null;

  return (
    <div className="pk-page" style={embedded ? { padding: 0 } : undefined}>
      {!embedded && (
        <PageHead
          eyebrow={isSelf ? '自营工作台 · 退货' : '合作商工作台 · 退货'}
          title={isSelf ? '退货处理' : '退货管理'}
          desc="处理管理后台推送的退货单：受理 → 联系客户寄回并登记物流 → 确认收货质检 → 完成退款 / 换货补发。"
        />
      )}

      {/* 状态 Tab */}
      <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
        {STATUS_TABS.map((t) => (
          <button key={t.key || 'all'} className={`tab-card-simple${filterStatus === t.key ? ' active' : ''}`} style={{ transition: 'none' }} onClick={() => setFilterStatus(t.key)}>
            {t.label}
            <span className="tab-card-simple-count">{statusCounts[t.key] ?? 0} 单</span>
          </button>
        ))}
      </div>

      {msg && <div style={{ marginBottom: 'var(--space-3)', padding: '8px 14px', background: '#E8F5E9', color: '#01795D', borderRadius: 10, fontSize: 13, fontWeight: 500 }}>{msg}</div>}

      <div className="pk-panel">
        <div className="pk-panel-head" style={{ flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
          <input className="filter-input" placeholder="搜索退货编号、履约单号、客户、原因..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 260, height: 32, fontSize: 13 }} />
          <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--pk-ink3)' }}>退货单由管理后台发起并推送，本页仅受理与执行</span>
        </div>
        <div className="pk-panel-body">
        <div className="pk-table-panel" style={{ margin: 0 }}>
        <HScrollBox className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>序号</th><th>退货编号</th><th>关联履约单</th><th>客户 / 联系人</th><th>退货商品</th>
                <th>退款金额</th><th>方案</th><th>状态</th><th>发起时间</th><th>操作</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.map((r, idx) => (
                <tr key={r.id}>
                  <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                  <td className="cell-mono-emph">{r.code}</td>
                  <td className="mono" style={{ fontSize: 13 }}>{r.sourceOrderCode}</td>
                  <td>
                    <span className="cell-emph" style={{ display: 'block' }}>{r.customerName}</span>
                    <span className="mono" style={{ display: 'block', fontSize: 12, color: 'var(--pk-ink3)' }}>
                      {r.customerContact ? `${r.customerContact.name} ${r.customerContact.phone}` : '—'}
                    </span>
                  </td>
                  <td style={{ fontSize: 13 }}>
                    {r.items.map((i) => `${productDisplayName(i.productName, i.productId)}×${i.quantity}${i.orderQty && i.quantity < i.orderQty ? `/${i.orderQty}` : ''}`).join('、')}
                  </td>
                  <td className="mono" style={{ fontWeight: 'var(--font-semibold)', color: 'var(--pk-accent)' }}>{money(r.refundAmount)}</td>
                  <td>{solutionPill(r)}</td>
                  <td>{statusPill(r.status)}</td>
                  <td className="cell-muted">{r.applyTime}</td>
                  <td><div className="row-actions">{rowActions(r)}</div></td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>暂无{filterStatus ? STATUS_LABELS[filterStatus] : ''}退货单</td></tr>
              )}
            </tbody>
          </table>
        </HScrollBox>
        </div>
        {(filtered.length > 0) && (
          <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="张退货单" />
        )}
        </div>
      </div>

      {/* 详情抽屉 */}
      <DetailDrawer
        open={!!selected}
        onClose={() => setSelected(null)}
        badge="TH"
        title={selected?.code ?? ''}
        statusTag={selected ? <>{statusPill(selected.status)}{solutionPill(selected)}</> : null}
        subtitle={selected ? `${selected.customerName} · 关联履约单 ${selected.sourceOrderCode} · ${selected.applyTime}` : ''}
        hideFooter
        footer={<Button variant="ghost" onClick={() => setSelected(null)}>关闭</Button>}
      >
        {selected && (
          <>
            <DrawerSection title="退货信息">
              <InfoGrid>
                <InfoItem label="退货编号" mono emph>{selected.code}</InfoItem>
                <InfoItem label="关联履约单" mono>{selected.sourceOrderCode}</InfoItem>
                <InfoItem label="客户名称" emph>{selected.customerName}</InfoItem>
                <InfoItem label="客户联系人" emph>{selected.customerContact?.name ?? '—'}</InfoItem>
                <InfoItem label="联系电话" mono>{selected.customerContact?.phone ?? '—'}</InfoItem>
                <InfoItem label="处理方案">{selected.solution === 'refund' ? '退款' : '换货'}</InfoItem>
                <InfoItem label="退款金额" mono emph valueStyle={{ color: 'var(--color-module-current-base)' }}>{money(selected.refundAmount)}</InfoItem>
                <InfoItem label="当前状态">{STATUS_LABELS[selected.status]}</InfoItem>
                <InfoItem label="发起时间">{selected.applyTime}</InfoItem>
                <InfoItem label="受理时间">{selected.acceptTime ?? '—'}</InfoItem>
                <InfoItem label="完成时间">{selected.finishTime ?? '—'}</InfoItem>
                <InfoItem label="客户寄回物流" mono>{selected.returnLogistics ? `${selected.returnLogistics.company} ${selected.returnLogistics.trackingNo}` : '—'}</InfoItem>
                <InfoItem label="换货补发物流" mono>{selected.exchangeLogistics ? `${selected.exchangeLogistics.company} ${selected.exchangeLogistics.trackingNo}` : '—'}</InfoItem>
                <InfoItem label="退货原因" span={3}>{selected.reason}</InfoItem>
              </InfoGrid>
            </DrawerSection>

            <DrawerSection title={`退货商品（${selected.items.length} 种）`}>
              <table className="detail-inline-table">
                <thead><tr><th>商品名称</th><th>规格</th><th>单价</th><th>原单数量</th><th>退货数量</th><th>小计</th></tr></thead>
                <tbody>
                  {selected.items.map((it, i) => (
                    <tr key={i}>
                      <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                      <td>{specOfProduct(it.productId, it.spec)}</td>
                      <td className="mono">{money(it.price)}</td>
                      <td className="mono">{it.orderQty ?? '—'}</td>
                      <td className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{it.quantity}</td>
                      <td className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{money(it.price * it.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DrawerSection>

            <DrawerSection title="处理轨迹">
              <table className="detail-inline-table">
                <thead><tr><th>时间</th><th>动作</th><th>说明</th></tr></thead>
                <tbody>
                  {selected.history.map((h, i) => (
                    <tr key={i}>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>{h.time}</td>
                      <td style={{ fontWeight: 'var(--font-medium)', whiteSpace: 'nowrap' }}>{h.action}</td>
                      <td style={{ color: 'var(--color-neutral-500)' }}>{h.detail || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DrawerSection>
          </>
        )}
      </DetailDrawer>

      {/* 动作弹窗（受理 / 拒绝 / 登记寄回 / 确认收货 / 完成处理） */}
      {action && actionMeta && (
        <div className="category-dialog-overlay" onClick={() => setAction(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 560, maxWidth: '94vw' }}>
            <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>{actionMeta.title} · {action.ret.code}</h3>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-600)', marginBottom: 'var(--space-3)', lineHeight: 1.8 }}>
              {action.ret.customerName}
              {action.ret.customerContact && <> · {action.ret.customerContact.name} <span className="mono">{action.ret.customerContact.phone}</span></>}
              <br />
              {action.ret.items.map((i) => `${productDisplayName(i.productName, i.productId)}×${i.quantity}`).join('、')} · 处理方案：
              <strong>{action.ret.solution === 'refund' ? `退款 ${money(action.ret.refundAmount)}` : '换货（重新补发）'}</strong>
              <br />
              退货原因：{action.ret.reason}
            </div>
            {actionMeta.needTracking && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
                <div>
                  <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>{actionMeta.companyLabel}</label>
                  <select className="filter-select" value={company} onChange={(e) => setCompany(e.target.value)} style={{ width: '100%' }}>
                    {LOGISTICS_COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>{actionMeta.trackingLabel}</label>
                  <input className="filter-input mono" style={{ width: '100%' }} placeholder="如 SF1390..." value={trackingNo} onChange={(e) => { setTrackingNo(e.target.value); setActionErr(''); }} />
                </div>
              </div>
            )}
            <div>
              <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>{actionMeta.noteLabel}</label>
              <textarea className="filter-input" style={{ width: '100%', minHeight: 72, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.7 }} placeholder={actionMeta.notePlaceholder} value={note} onChange={(e) => { setNote(e.target.value); setActionErr(''); }} />
            </div>
            {actionErr && <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-sm)', color: '#C62828' }}>{actionErr}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-4)' }}>
              <Button variant="ghost" onClick={() => setAction(null)}>关闭</Button>
              <Button onClick={confirmAction}>{actionMeta.confirm}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

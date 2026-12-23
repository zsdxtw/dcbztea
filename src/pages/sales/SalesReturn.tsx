/**
 * 销售 · 销售退货（管理后台退货管理）
 * 退货唯一发起入口：基于已发货及之后的销售履约单发起（支持部分退货），
 * 按履约主体自动推送至「合作商工作台」或「自营履约」受理与后续联系/收货/换货补发；
 * 管理后台保留「撤回（待受理）」与兜底「代处理」能力。
 */
import { useMemo, useState } from 'react';
import { productDisplayName, specOfProduct } from '../../utils/productSpec';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import StatusTag from '../../components/common/StatusTag';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../../components/common/DetailDrawer';
import SalesReturnCreateDialog from '../../components/business/SalesReturnCreateDialog';
import { useReturnStore } from '../../stores/returnStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useSettlementStore } from '../../stores/settlementStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { soRootOf, fulfillmentNoOf } from '../../utils/orderCodes';
import { buildFamilies } from '../../utils/salesOrderFamily';
import { SalesOrderDetailTabs } from './SalesOrderDetail';
import type { PartnerReturn, PartnerReturnStatus } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;
const LOGISTICS_COMPANIES = ['顺丰速运', '京东物流', '德邦物流', '中通快递', '圆通速递'];

const STATUS_VARIANT: Record<PartnerReturnStatus, 'warning' | 'info' | 'success' | 'error' | 'default'> = {
  pending: 'warning', accepted: 'info', rejected: 'error', shipped: 'info', received: 'warning', completed: 'success',
};
const STATUS_LABEL: Record<PartnerReturnStatus, string> = {
  pending: '待受理', accepted: '已受理（待寄回）', rejected: '已拒绝', shipped: '客户已寄回', received: '已收货（待处理）', completed: '已完成',
};

type Tab = '' | 'pending' | 'processing' | 'received' | 'completed' | 'rejected';
type HandlerFilter = '' | 'partner' | 'self';

interface ProxyModalState {
  ret: PartnerReturn;
  targetStatus: PartnerReturnStatus;
  title: string;
  needLogistics?: 'return' | 'exchange';
}

export default function SalesReturn() {
  const returns = useReturnStore((s) => s.returns);
  const setStatus = useReturnStore((s) => s.setStatus);
  const removeReturn = useReturnStore((s) => s.removeReturn);
  const poDocs = usePurchaseStore((s) => s.docs);
  const salesStatements = useSettlementStore((s) => s.salesStatements);
  const wallets = useSettlementStore((s) => s.wallets);

  const [tab, setTab] = useState<Tab>('');
  const [handlerFilter, setHandlerFilter] = useState<HandlerFilter>('');
  const [keyword, setKeyword] = useState('');
  const [view, setView] = useState<string | null>(null);
  /** 共享销售单/履约单详情（默认定位当前退货关联履约单标签） */
  const [sharedView, setSharedView] = useState<{ root: string; child?: string } | null>(null);
  const flowOrders = useOrderFlowStore((s) => s.orders);
  const families = useMemo(() => buildFamilies(flowOrders), [flowOrders]);
  const [createOpen, setCreateOpen] = useState(false);
  const [proxyModal, setProxyModal] = useState<ProxyModalState | null>(null);
  const [proxyCompany, setProxyCompany] = useState('顺丰速运');
  const [proxyTracking, setProxyTracking] = useState('');
  const [proxyNote, setProxyNote] = useState('');
  const [proxyErr, setProxyErr] = useState('');
  /** 撤回确认（仅待受理可撤回；撤回后退货单从执行方工作台移除） */
  const [withdrawOf, setWithdrawOf] = useState<PartnerReturn | null>(null);
  const [msg, setMsg] = useState('');
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 4500); };

  const inTab = (r: PartnerReturn) => {
    if (tab === '') return true;
    if (tab === 'processing') return ['accepted', 'shipped'].includes(r.status);
    return r.status === tab;
  };
  const countOf = (k: Tab) => returns.filter((r) => (k === '' ? true : k === 'processing' ? ['accepted', 'shipped'].includes(r.status) : r.status === k)).length;

  const filtered = useMemo(() => {
    const kw = keyword.trim();
    return returns
      .filter(inTab)
      .filter((r) => (!handlerFilter ? true : r.handlerType === handlerFilter))
      .filter((r) => (!kw ? true : r.code.includes(kw) || r.customerName.includes(kw) || r.sourceOrderCode.includes(kw) || r.supplierName.includes(kw)));
  }, [returns, tab, handlerFilter, keyword]);

  /** 财务联动推导：所属销售结算单 / 冲减记录 / 办结标记 / 钱包退款 */
  const financeOf = (r: PartnerReturn) => {
    const root = soRootOf(r.sourceOrderCode);
    const stmt = salesStatements.find((s) => s.lines.some((l) => l.orderCode === r.sourceOrderCode || l.orderCode === root || l.orderId === r.sourceOrderId));
    const adjust = stmt?.adjustments.find((a) => a.refCode === r.code);
    const closedNotice = stmt?.status === 'closed' && stmt.closedReturnNotice?.includes(r.code) ? stmt.closedReturnNotice : undefined;
    const walletTxn = wallets.find((w) => w.customerName === r.customerName)?.txns.find((t) => t.refCode === r.code);
    return { stmt, adjust, closedNotice, walletTxn };
  };

  /** 采购联动推导：按履约单号 / 母单号定位关联采购单（合作商单、以销定采的自营单均可定位；自营库存发货的自营单无采购单） */
  const purchaseOf = (r: PartnerReturn) => {
    const po = poDocs.find((d) => d.childOrderCode === r.sourceOrderCode || d.motherCode === soRootOf(r.sourceOrderCode));
    return { linkage: r.purchaseLinkage, po };
  };

  const openProxy = (ret: PartnerReturn, targetStatus: PartnerReturnStatus, title: string, needLogistics?: 'return' | 'exchange') => {
    setProxyCompany('顺丰速运');
    setProxyTracking('');
    setProxyNote('');
    setProxyErr('');
    setProxyModal({ ret, targetStatus, title, needLogistics });
  };

  const confirmProxy = () => {
    if (!proxyModal) return;
    const { ret, targetStatus, needLogistics } = proxyModal;
    if (needLogistics && !proxyTracking.trim()) { setProxyErr('请填写物流单号'); return; }
    const logistics = needLogistics ? { company: proxyCompany, trackingNo: proxyTracking.trim() } : undefined;
    const extra = !needLogistics ? undefined
      : needLogistics === 'return' ? { returnLogistics: logistics } : { exchangeLogistics: logistics };
    const detail = ['管理后台代处理', logistics ? `${logistics.company} ${logistics.trackingNo}` : '', proxyNote.trim()].filter(Boolean).join(' · ');
    setStatus(ret.id, targetStatus, detail, extra);
    flash(`${ret.code} 已由管理后台代处理 → ${STATUS_LABEL[targetStatus]}`);
    setProxyModal(null);
  };

  const tabBtn = (k: Tab, label: string) => (
    <button key={k || 'all'} className={`tab-card-simple${tab === k ? ' active' : ''}`} style={{ transition: 'none' }} onClick={() => setTab(k)}>
      {label}
      <span className="tab-card-simple-count">{countOf(k)}</span>
    </button>
  );

  const current = returns.find((r) => r.id === view) ?? null;

  return (
    <>
      <ContentHeader title="销售退货" breadcrumbs={['销售', '销售退货']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          退货由<strong>管理后台统一发起</strong>（仅限已发货及之后履约单，支持部分退货；未发货请走取消订单），按履约主体自动推送至<strong>合作商工作台</strong>或<strong>自营工作台</strong>受理及后续联系、收货、换货补发；
          管理后台保留<strong>撤回（待受理）</strong>与<strong>代处理</strong>兜底能力。退款完成自动联动财务应收冲减，并按关联采购单生成采购退货联动记录。
        </div>

        {msg && (
          <div style={{ marginBottom: 'var(--space-3)', padding: '10px 14px', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', background: '#E8F5E9', color: '#01795D' }}>{msg}</div>
        )}

        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'center' }}>
          {([['', '全部'], ['pending', '待受理'], ['processing', '处理中'], ['received', '已收货'], ['completed', '已完成'], ['rejected', '已拒绝']] as const).map(([k, label]) => tabBtn(k, label))}
          <select className="filter-select" value={handlerFilter} onChange={(e) => setHandlerFilter(e.target.value as HandlerFilter)} style={{ width: 130 }}>
            <option value="">全部处理方</option>
            <option value="partner">合作商工作台</option>
            <option value="self">自营履约</option>
          </select>
          <input className="filter-input" placeholder="搜索退货单号、客户、销售单号、处理方..." value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 280 }} />
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 'var(--space-2)' }}>
            <Button onClick={() => setCreateOpen(true)}>+ 发起退货</Button>
          </span>
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            headers={['退货单号', '关联履约单', '客户', '推送处理方', '退货商品', '退款金额', '方案', '状态', '财务联动', '采购联动', '操作']}
            rows={filtered.map((r2) => {
              const fin = financeOf(r2);
              const pur = purchaseOf(r2);
              const finText = r2.status === 'rejected' ? '已拒绝'
                : r2.solution === 'exchange' ? '换货不冲减'
                  : fin.closedNotice ? '办结后退货待处理'
                    : fin.adjust ? `已冲减 ${money(fin.adjust.amount)}`
                      : fin.walletTxn ? '已退回钱包'
                        : r2.status === 'completed' ? '—' : '完成后冲减';
              return [
                <span key="c" className="cell-mono-emph">{r2.code}</span>,
                <span key="o" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{r2.sourceOrderCode}</span>,
                <span key="t" className="cell-emph">{r2.customerName}</span>,
                <span key="s" style={{ fontSize: 'var(--text-sm)' }}>
                  <span style={{ fontSize: 'var(--text-xs)', padding: '1px 6px', borderRadius: 'var(--radius-sm)', background: r2.handlerType === 'self' ? '#FFF8E1' : '#E3F2FD', color: r2.handlerType === 'self' ? '#B26A00' : '#0F64B5', marginRight: 6 }}>
                    {r2.handlerType === 'self' ? '自营' : '合作商'}
                  </span>
                  {r2.supplierName}
                </span>,
                <span key="i" style={{ fontSize: 'var(--text-sm)' }}>
                  {r2.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.quantity}${it.orderQty && it.quantity < it.orderQty ? `/${it.orderQty}` : ''}`).join('、')}
                </span>,
                <span key="a" className="mono" style={{ color: '#CB405D', fontWeight: 'var(--font-medium)' }}>{money(r2.refundAmount)}</span>,
                <StatusTag key="sl" variant={r2.solution === 'refund' ? 'warning' : 'info'} label={r2.solution === 'refund' ? '退款' : '换货'} />,
                <StatusTag key="st" variant={STATUS_VARIANT[r2.status]} label={STATUS_LABEL[r2.status]} />,
                <span key="f" style={{ fontSize: 'var(--text-xs)', color: fin.closedNotice ? '#E65100' : fin.adjust || fin.walletTxn ? '#01795D' : 'var(--color-neutral-400)' }}>{finText}</span>,
                <span key="pu" className="mono" style={{ fontSize: 'var(--text-xs)', color: pur.linkage ? 'var(--color-neutral-800)' : 'var(--color-neutral-400)' }}>
                  {pur.linkage
                    ? `${pur.linkage.poCode}（退货 ${money(pur.linkage.amount)}）`
                    : pur.po
                      ? pur.po.code
                      : r2.handlerType === 'self' ? '无采购单' : r2.status === 'completed' ? '—' : '待定位'}
                </span>,
                <div key="act" className="row-actions">
                  {r2.status === 'pending' && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => openProxy(r2, 'accepted', `代受理 · ${r2.code}`)}>代受理</Button>
                      <Button size="sm" variant="ghost" onClick={() => setWithdrawOf(r2)}>撤回</Button>
                    </>
                  )}
                  {r2.status === 'accepted' && (
                    <Button size="sm" variant="ghost" onClick={() => openProxy(r2, 'shipped', `代登记客户寄回 · ${r2.code}`, 'return')}>代登记寄回</Button>
                  )}
                  {r2.status === 'shipped' && (
                    <Button size="sm" variant="ghost" onClick={() => openProxy(r2, 'received', `代确认收货 · ${r2.code}`)}>代确认收货</Button>
                  )}
                  {r2.status === 'received' && (
                    <Button size="sm" variant="ghost" onClick={() => openProxy(r2, 'completed', `代完成处理 · ${r2.code}`, r2.solution === 'exchange' ? 'exchange' : undefined)}>代完成</Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setView(r2.id)}>查看</Button>
                </div>,
              ];
            })}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>当前分类下暂无退货单</div>
          )}
        </Card>
      </div>

      {/* 发起退货弹窗 */}
      <SalesReturnCreateDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(ret) => flash(`退货单 ${ret.code} 已发起并推送至${ret.handlerType === 'self' ? '自营履约' : ret.supplierName}`)}
      />

      {/* 管理后台兜底代处理弹窗 */}
      {proxyModal && (
        <div className="category-dialog-overlay" onClick={() => setProxyModal(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 520, maxWidth: '94vw' }}>
            <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>{proxyModal.title}</h3>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)' }}>
              兜底代处理操作将同步更新至{proxyModal.ret.handlerType === 'self' ? '自营履约' : '合作商工作台'}，并在轨迹中注明「管理后台代处理」。
            </div>
            {proxyModal.needLogistics && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
                <div>
                  <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>
                    {proxyModal.needLogistics === 'return' ? '客户寄回物流公司' : '换货补发物流公司'}
                  </label>
                  <select className="filter-select" value={proxyCompany} onChange={(e) => setProxyCompany(e.target.value)} style={{ width: '100%' }}>
                    {LOGISTICS_COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>物流单号 *</label>
                  <input className="filter-input mono" style={{ width: '100%' }} placeholder="如 SF1390..." value={proxyTracking} onChange={(e) => { setProxyTracking(e.target.value); setProxyErr(''); }} />
                </div>
              </div>
            )}
            <div>
              <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>代处理说明（选填）</label>
              <textarea
                className="filter-input"
                style={{ width: '100%', minHeight: 64, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.7 }}
                placeholder="填写代处理原因或质检 / 退款说明..."
                value={proxyNote}
                onChange={(e) => setProxyNote(e.target.value)}
              />
            </div>
            {proxyErr && <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-sm)', color: '#C62828' }}>{proxyErr}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-4)' }}>
              <Button variant="ghost" onClick={() => setProxyModal(null)}>取消</Button>
              <Button onClick={confirmProxy}>确认代处理</Button>
            </div>
          </div>
        </div>
      )}

      {/* 撤回确认弹窗（待受理） */}
      {withdrawOf && (
        <div className="category-dialog-overlay" onClick={() => setWithdrawOf(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 460, maxWidth: '94vw' }}>
            <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-3)' }}>撤回退货单 · {withdrawOf.code}</h3>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-600)', lineHeight: 1.8 }}>
              仅待受理的退货单可撤回。撤回后该退货单将从
              {withdrawOf.handlerType === 'self' ? '自营履约' : `合作商工作台（${withdrawOf.supplierName}）`}
              的待受理列表移除，且不可恢复。
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-4)' }}>
              <Button variant="ghost" onClick={() => setWithdrawOf(null)}>取消</Button>
              <Button onClick={() => { removeReturn(withdrawOf.id); flash(`已撤回退货单 ${withdrawOf.code}`); setWithdrawOf(null); }}>确认撤回</Button>
            </div>
          </div>
        </div>
      )}

      {/* 退货详情抽屉 */}
      <DetailDrawer
        open={!!current}
        onClose={() => setView(null)}
        badge="TH"
        title={current?.code}
        statusTag={current && <StatusTag variant={STATUS_VARIANT[current.status]} label={STATUS_LABEL[current.status]} />}
        subtitle={current && `${current.customerName} · ${current.supplierName} · ${current.applyTime}`}
        mode="view"
      >
        {current && (() => {
          const fin = financeOf(current);
          const pur = purchaseOf(current);
          const poStage = pur.po ? (pur.po.status === 'settled' ? '已结算' : pur.po.status === 'delivered' ? '已签收' : pur.po.status) : null;
          return (
            <>
              <DrawerSection title="退货信息">
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 'var(--space-2)' }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const fam = families.find((f) => f.all.some((o) => o.code === current.sourceOrderCode || o.id === current.sourceOrderId));
                      if (!fam) { flash('未找到关联履约单'); return; }
                      const target = fam.all.find((o) => o.code === current.sourceOrderCode || o.id === current.sourceOrderId);
                      setSharedView({ root: fam.rootCode, child: target?.code ?? fam.mother.code });
                    }}
                  >查看履约单</Button>
                </div>
                <InfoGrid cols={4}>
                  <InfoItem label="退货单号" emph mono>{current.code}</InfoItem>
                  <InfoItem label="关联履约单" mono>{fulfillmentNoOf(current.sourceOrderCode)}</InfoItem>
                  <InfoItem label="客户" emph>{current.customerName}</InfoItem>
                  <InfoItem label="推送处理方">{current.handlerType === 'self' ? '自营履约（淡茶半盏自营）' : current.supplierName}</InfoItem>
                  <InfoItem label="客户联系人">{current.customerContact ? `${current.customerContact.name} ${current.customerContact.phone}` : '—'}</InfoItem>
                  <InfoItem label="处理方案"><StatusTag variant={current.solution === 'refund' ? 'warning' : 'info'} label={current.solution === 'refund' ? '退款' : '换货'} /></InfoItem>
                  <InfoItem label="退款/货值金额" mono valueStyle={{ color: '#CB405D', fontWeight: 'var(--font-semibold)' }}>{money(current.refundAmount)}</InfoItem>
                  <InfoItem label="发起日期">{current.applyTime}</InfoItem>
                  {current.returnLogistics && (
                    <InfoItem label="客户寄回物流" span={2} mono>{current.returnLogistics.company} {current.returnLogistics.trackingNo}</InfoItem>
                  )}
                  {current.exchangeLogistics && (
                    <InfoItem label="换货补发物流" span={2} mono>{current.exchangeLogistics.company} {current.exchangeLogistics.trackingNo}</InfoItem>
                  )}
                  {current.items.map((it, i) => (
                    <InfoItem key={i} label={`退货商品${current.items.length > 1 ? i + 1 : ''}`} span={2} emph>
                      {productDisplayName(it.productName, it.productId)}（{specOfProduct(it.productId, it.spec)}）× {it.quantity}{it.orderQty ? `（原单 ${it.orderQty}）` : ''} · 单价 {money(it.price)}
                    </InfoItem>
                  ))}
                </InfoGrid>
                <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-700)', background: 'var(--color-bg-tertiary)', borderRadius: 'var(--radius-md)', padding: 'var(--space-2) var(--space-3)', lineHeight: 1.7 }}>
                  退货原因：{current.reason}
                </div>
              </DrawerSection>

              <DrawerSection title="财务联动">
                <InfoGrid cols={4}>
                  <InfoItem label="所属销售结算单" mono>{fin.stmt ? fin.stmt.code : '—（未纳入结算单）'}</InfoItem>
                  <InfoItem label="结算单状态">{fin.stmt ? (fin.stmt.status === 'closed' ? '已办结' : fin.stmt.status === 'confirmed' ? '已确认' : fin.stmt.status === 'disputed' ? '有异议' : '待确认') : '—'}</InfoItem>
                  {fin.adjust && <InfoItem label="应收冲减" span={2} mono emph>已冲减 {money(fin.adjust.amount)}（{fin.adjust.reason}）</InfoItem>}
                  {fin.closedNotice && <InfoItem label="办结后退货标记" span={2} emph valueStyle={{ color: '#E65100' }}>{fin.closedNotice}</InfoItem>}
                  {fin.walletTxn && <InfoItem label="预存钱包退款" span={2} mono emph>已退回钱包 {money(fin.walletTxn.amount)}</InfoItem>}
                  {current.solution === 'exchange' && (
                    <InfoItem label="财务说明" span={2} valueStyle={{ color: 'var(--color-neutral-500)' }}>换货不触发应收冲减</InfoItem>
                  )}
                  {current.solution === 'refund' && current.status !== 'completed' && !fin.adjust && (
                    <InfoItem label="完成时处理" span={2} valueStyle={{ color: 'var(--color-neutral-500)' }}>
                      退款类退货完成时自动冲减{fin.stmt ? `结算单 ${fin.stmt.code}` : '所属对账单'}应收；预付客户退款回预存钱包
                    </InfoItem>
                  )}
                </InfoGrid>
              </DrawerSection>

              <DrawerSection title="采购联动">
                <InfoGrid cols={4}>
                  <InfoItem label="关联采购单" mono emph>{pur.po ? pur.po.code : '—'}</InfoItem>
                  <InfoItem label="供应商 / 合作商">{pur.po?.supplierName ?? (current.handlerType === 'self' ? '—' : current.supplierName)}</InfoItem>
                  <InfoItem label="采购单状态">{poStage ?? '—'}</InfoItem>
                  {pur.linkage && <InfoItem label="采购退货联动" span={2} mono emph>退货 {money(pur.linkage.amount)}（{pur.linkage.date}）</InfoItem>}
                </InfoGrid>
                {!pur.po && (
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-2)' }}>
                    {current.handlerType === 'self'
                      ? '自营库存发货的自营订单无关联采购单，完成时不生成采购退货联动。'
                      : '未定位到关联采购单，完成时不生成采购退货联动。'}
                  </div>
                )}
              </DrawerSection>

              <DrawerSection title="处理轨迹">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  {current.history.map((h, i) => (
                    <div key={i} style={{ display: 'flex', gap: 'var(--space-3)', fontSize: 'var(--text-sm)' }}>
                      <span className="mono" style={{ color: 'var(--color-neutral-400)', flexShrink: 0 }}>{h.time}</span>
                      <span style={{ fontWeight: 'var(--font-medium)', flexShrink: 0 }}>{h.action}</span>
                      {h.detail && <span style={{ color: 'var(--color-neutral-500)' }}>{h.detail}</span>}
                    </div>
                  ))}
                </div>
              </DrawerSection>
            </>
          );
        })()}
      </DetailDrawer>

      {/* 共享销售单/履约单详情抽屉：由退货单「查看履约单」显式进入，默认定位当前履约单标签 */}
      <DetailDrawer
        open={!!sharedView}
        onClose={() => setSharedView(null)}
        badge="XS"
        title={sharedView?.root ?? ''}
        subtitle={sharedView?.child ? `履约单 ${sharedView.child}` : undefined}
        mode="view"
      >
        {sharedView && (() => {
          const fam = families.find((f) => f.rootCode === sharedView.root);
          if (!fam) return <div style={{ padding: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>未找到销售单。</div>;
          return (
            <SalesOrderDetailTabs
              key={`${fam.rootCode}-${sharedView.child ?? 'sales'}`}
              family={fam}
              poDocs={poDocs}
              salesOrderCode={fam.rootCode}
              fulfillmentCode={sharedView.child}
              defaultTab={sharedView.child ? 'fulfillment' : 'sales'}
            />
          );
        })()}
      </DetailDrawer>
    </>
  );
}

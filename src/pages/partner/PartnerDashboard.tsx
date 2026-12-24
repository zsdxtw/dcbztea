import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, Pill, ORDER_STATUS_TONE } from './PartnerUI';
import { getPartnerAuth } from './PartnerLayout';
import { useReportStore, getTransferredOrders } from '../../stores/reportStore';
import { useOrderFlowStore, getPartnerFlowOrders } from '../../stores/orderFlowStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { useScoreStore, getScoreSummary } from '../../stores/scoreStore';
import { partnerOrders, partnerCustomers, partnerSettlements, PARTNER_ORDER_STATUS_LABELS } from '../../data/partner';
import { useNoticeStore, getPublishedNotices } from '../../stores/noticeStore';
import type { PartnerNotice } from '../../types';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/** 合作商工作台：统计带（含订单处理流转/积分实时数据）+ 待办事项 + 快捷入口 + 最新订单 */
export default function PartnerDashboard() {
  const navigate = useNavigate();
  const auth = getPartnerAuth();
  const reports = useReportStore((s) => s.reports);

  /** 订单处理流转中心：我的流转订单 + 商机大厅（比单） */
  const suppliers = useSupplierStore((s) => s.suppliers);
  const flowVersion = useOrderFlowStore((s) => s.orders);
  const compareWeight = useOrderFlowStore((s) => s.settings.compareWeights.score);
  const scoreEntries = useScoreStore((s) => s.entries);

  const notices = useNoticeStore((s) => s.notices);
  /** 已发布公告（置顶优先，再按发布时间倒序，工作台取前 5 条） */
  const publishedNotices = useMemo(() => getPublishedNotices(notices), [notices]);
  const topNotices = publishedNotices.slice(0, 5);
  const [noticeDetail, setNoticeDetail] = useState<PartnerNotice | null>(null);

  const myId = auth?.supplierId ?? suppliers.find((s) => s.terminal.enabled && s.terminal.username === auth?.username)?.id;
  const mySupplier = suppliers.find((s) => s.id === myId);
  const myName = mySupplier?.name ?? auth?.name ?? '';
  /** 服务商看销售订单 / 报备；品牌商、供应商、服务商均可看供货订单（服务商名下寄存仓代发）；供货报价仅品牌商 / 供应商 */
  const isService = !!mySupplier?.types.includes('service');
  const isSupply = !!mySupplier?.types.includes('brand') || !!mySupplier?.types.includes('supplier');
  const isSupplyOrder = isSupply || isService;
  const orderPath = isService ? '/partner/orders' : '/partner/supply-orders';
  /** 报备审批通过后自动转入的订单（仅当前服务商名下） */
  const transferred = getTransferredOrders(isService ? reports.filter((r) => r.partnerName === myName) : []);
  const flowOrders = useMemo(
    () => (isService && myId ? getPartnerFlowOrders(myId) : []),
    [flowVersion, myId, isService],
  );
  const myScore = getScoreSummary({ entries: scoreEntries, supplierId: myId ?? '', supplierName: myName });

  const flowPending = flowOrders.filter((o) => o.status === 'pending').length;
  const flowDoing = flowOrders.filter((o) => o.status === 'accepted' || o.status === 'shipping').length;
  const flowDelivered = flowOrders.filter((o) => o.status === 'confirmed');

  const pendingCount = flowPending + transferred.filter(o => o.status === 'pending').length + (isService ? partnerOrders.filter(o => o.status === 'pending').length : 0);
  const shippingCount = flowDoing
    + transferred.filter(o => o.status === 'accepted' || o.status === 'shipping').length
    + (isService ? partnerOrders.filter(o => o.status === 'accepted' || o.status === 'shipping').length : 0);
  const hallCount = isService ? flowVersion.filter((o) => o.processStatus === 'comparing').length : 0;
  const unsettled = partnerSettlements.find(s => s.status === 'unsettled');
  const waitSettleAmount = (unsettled?.settleAmount ?? 0) + flowDelivered.reduce((sum, o) => sum + o.totalAmount, 0);
  const waitSettleCount = (unsettled?.orderCount ?? 0) + flowDelivered.length;
  const customerCount = partnerCustomers.filter(c => c.status === 'cooperating').length;
  const reportPending = reports.filter(r => r.status === 'pending').length;

  const now = new Date();
  const dateStr = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日 · 星期${WEEKDAYS[now.getDay()]}`;

  const stats = [
    { label: '待接单', value: String(pendingCount), unit: '单', sub: '需尽快确认接单', accent: false },
    { label: '履约中', value: String(shippingCount), unit: '单', sub: '接单 / 发货进行中', accent: false },
    { label: '商机大厅', value: String(hallCount), unit: '单', sub: '比单报名中', accent: false },
    { label: '我的积分', value: String(myScore.total), unit: '分', sub: '积分影响比单评分', accent: false },
    { label: '本月待结算', value: waitSettleAmount.toLocaleString(), unit: '元', sub: `${waitSettleCount} 笔订单待结算`, accent: true },
    { label: '合作客户', value: String(customerCount), unit: '家', sub: '本地营销进行中', accent: false },
  ];

  const todos = [
    { label: isService ? '待接单订单' : '待处理采购单', count: pendingCount, path: orderPath, desc: isService ? '请尽快确认接单并安排发货' : '请尽快确认接单并安排发货' },
    { label: isService ? '履约中订单' : '执行中采购单', count: shippingCount, path: orderPath, desc: isService ? '跟进物流（运输中 / 妥投）' : '跟进发货与入库进度' },
    ...(isService ? [{ label: '审核中报备', count: reportPending, path: '/partner/reports', desc: '报备审核中，请留意审核结果' }] : []),
  ];

  const shortcuts = [
    ...(isService
      ? [
          { label: '销售订单', path: '/partner/orders', desc: '处理平台分发的订单' },
          { label: '新增报备', path: '/partner/reports', desc: '报备订单 / 商品 / 客户' },
        ]
      : []),
    ...(isSupplyOrder
      ? [
          { label: '供货订单', path: '/partner/supply-orders', desc: '处理备货采购 / 以销定采采购单与寄存代发' },
        ]
      : []),
    ...(isSupply
      ? [
          { label: '供货报价', path: '/partner/quotes', desc: '维护商品供货报价与供货状态' },
        ]
      : []),
    { label: '合作客户', path: '/partner/customers', desc: '查看客户与可下单商品' },
    { label: '结算中心', path: '/partner/settlement', desc: '发货订单结算进度' },
  ];

  /** 最新分发订单：流转订单（实时）在前，平台手动分发订单在后 */
  const latest = useMemo(() => (isService ? [
    ...[...flowOrders].sort((a, b) => b.orderDate.localeCompare(a.orderDate)),
    ...partnerOrders,
  ].slice(0, 5) : []), [flowOrders, isService]);

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="合作商终端 · 工作台"
        title="工作台"
        desc={`${auth?.name ?? ''}，您好。今天是 ${dateStr}，祝您生意兴隆。`}
      />

      {/* 统计带 */}
      <div className="pk-stats">
        {stats.map(s => (
          <div key={s.label} className={`pk-stat${s.accent ? ' accent' : ''}`}>
            <div className="pk-stat-label">{s.label}</div>
            <div className="pk-stat-value">{s.value}<small>{s.unit}</small></div>
            <div className="pk-stat-sub">{s.sub}</div>
          </div>
        ))}
      </div>

      {/* 通知公告（管理后台「合作商 → 通知公告」发布，置顶优先） */}
      <div className="pk-panel" style={{ marginBottom: 22 }}>
        <div className="pk-panel-head">
          <span className="pk-panel-title">通知公告</span>
          <span style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>{publishedNotices.length} 条 · 来自平台发布</span>
        </div>
        <div className="pk-rows">
          {topNotices.map(n => (
            <div
              key={n.id}
              className="pk-row"
              style={{ cursor: 'pointer' }}
              onClick={() => setNoticeDetail(n)}
              title="点击查看公告详情"
            >
              {n.pinned && <span style={{ fontSize: 11, fontWeight: 600, color: '#01795D', background: '#E6F2ED', borderRadius: 999, padding: '1px 7px', flexShrink: 0 }}>置顶</span>}
              <span style={{
                fontSize: 11, fontWeight: 600, borderRadius: 999, padding: '1px 7px', flexShrink: 0,
                background: n.level === 'important' ? '#FDECEF' : '#F0F2F1',
                color: n.level === 'important' ? '#CB405D' : 'var(--pk-ink3)',
              }}>{n.level === 'important' ? '重要' : '普通'}</span>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--pk-ink)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.title}</span>
              <span className="cell-muted" style={{ fontSize: 12, flexShrink: 0 }}>{n.publishTime}</span>
              <svg className="pk-row-arrow" viewBox="0 0 16 16" fill="none"><path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </div>
          ))}
          {topNotices.length === 0 && (
            <div style={{ padding: '14px 0', fontSize: 13, color: 'var(--pk-ink3)', textAlign: 'center' }}>暂无公告</div>
          )}
        </div>
      </div>

      <div className="pk-grid pk-grid-32">
        {/* 待办事项 */}
        <div className="pk-panel">
          <div className="pk-panel-head">
            <span className="pk-panel-title">待办事项</span>
            <button className="pk-link" onClick={() => navigate(orderPath)}>
              查看全部
              <svg viewBox="0 0 16 16" fill="none"><path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </div>
          <div className="pk-rows">
            {todos.map(t => (
              <div key={t.label} className="pk-row" onClick={() => navigate(t.path)}>
                <div className="pk-num">{t.count}</div>
                <div className="pk-row-main">
                  <div className="pk-row-title">{t.label}</div>
                  <div className="pk-row-sub">{t.desc}</div>
                </div>
                <svg className="pk-row-arrow" viewBox="0 0 16 16" fill="none"><path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </div>
            ))}
          </div>
        </div>

        {/* 快捷入口 */}
        <div className="pk-panel">
          <div className="pk-panel-head">
            <span className="pk-panel-title">快捷入口</span>
          </div>
          <div className="pk-shortcuts">
            {shortcuts.map(sc => (
              <div key={sc.label} className="pk-shortcut" onClick={() => navigate(sc.path)}>
                <div className="pk-shortcut-t">
                  {sc.label}
                  <svg viewBox="0 0 16 16" fill="none"><path d="M3 13L13 3M6 3h7v7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </div>
                <div className="pk-shortcut-d">{sc.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 公告详情弹窗 */}
      {noticeDetail && (
        <div className="category-dialog-overlay" onClick={() => setNoticeDetail(null)}>
          <div className="category-dialog" onClick={e => e.stopPropagation()} style={{ width: 800, maxWidth: '94vw', height: '80vh', maxHeight: 'calc(100vh - 48px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <h3 style={{ fontSize: 17, fontWeight: 600, marginBottom: 6 }}>
              {noticeDetail.pinned && <span style={{ color: '#01795D', marginRight: 4 }}>[置顶]</span>}
              {noticeDetail.title}
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <span style={{ fontSize: 11, fontWeight: 600, borderRadius: 999, padding: '1px 8px', background: noticeDetail.level === 'important' ? '#FDECEF' : '#F0F2F1', color: noticeDetail.level === 'important' ? '#CB405D' : 'var(--pk-ink3)' }}>
                {noticeDetail.level === 'important' ? '重要' : '普通'}
              </span>
              <span className="cell-muted" style={{ fontSize: 12 }}>{noticeDetail.code} · {noticeDetail.publishTime} · {noticeDetail.publisher}</span>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', fontSize: 13.5, color: 'var(--pk-ink2)', lineHeight: 2, whiteSpace: 'pre-wrap', background: '#F7F9F8', borderRadius: 10, padding: 16 }}>
              {noticeDetail.content}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
              <button className="pk-reg-cancel" style={{ height: 34, padding: '0 16px', fontSize: 13 }} onClick={() => setNoticeDetail(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}

      {/* 最新订单（仅服务商：转派履约订单） */}
      {isService && (
      <div className="pk-panel">
        <div className="pk-panel-head">
          <span className="pk-panel-title">最新分发订单</span>
          <button className="pk-link" onClick={() => navigate('/partner/orders')}>
            全部订单
            <svg viewBox="0 0 16 16" fill="none"><path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
        </div>
        <div className="pk-rows">
          {latest.map(o => (
            <div key={o.id} className="pk-row" onClick={() => navigate('/partner/orders')}>
              <span className="mono" style={{ fontSize: 13, color: 'var(--pk-ink2)' }}>{o.code}</span>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--pk-ink)', flex: 1 }}>{o.customerName}</span>
              <span className="mono" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--pk-accent)' }}>¥{o.totalAmount.toLocaleString()}</span>
              <Pill tone={ORDER_STATUS_TONE[o.status]}>{PARTNER_ORDER_STATUS_LABELS[o.status]}</Pill>
            </div>
          ))}
          {latest.length === 0 && (
            <div style={{ padding: '14px 0', fontSize: 13, color: 'var(--pk-ink3)', textAlign: 'center' }}>暂无分发订单</div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead } from '../partner/PartnerUI';
import { useAuthStore } from '../../stores/authStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useReturnStore } from '../../stores/returnStore';
import { buildSelfLedger } from '../../utils/selfLedger';
import { buildFulfillGroup, ROW_STATUS_META, type FulfillRowStatus } from '../../utils/fulfillmentRows';
import { useSelfOrders } from './selfopShared';
import type { ExternalOrder } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

const greetingOf = () => {
  const hour = new Date().getHours();
  return hour < 12 ? '上午好' : hour < 18 ? '下午好' : '晚上好';
};

/** 行状态 → 自营订单页的页签（已取消 / 已退货同在「已取消/退货」页签） */
const tabOfStatus = (s: FulfillRowStatus): string => (s === 'cancelled' || s === 'returned' ? 'closed' : s);

/** 自营工作台首页：统计带 + 待办事项 + 快捷入口 + 最近自营订单（全部按当前数据实时派生，无模拟数据） */
export default function SelfopDashboard() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.session?.user);
  const orders = useSelfOrders();
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const outbounds = useInventoryStore((s) => s.outbounds);
  const returns = useReturnStore((s) => s.returns);

  /** 每张自营履约单的行状态与数量账（与自营订单页同口径） */
  const rows = useMemo(() => orders.map((o: ExternalOrder) => {
    const group = buildFulfillGroup(o, purchaseDocs.filter((d) => d.childOrderId === o.id || d.orderId === o.id), returns, { applications, outbounds });
    return {
      order: o,
      fulfillmentCode: group.fulfillmentCode,
      status: group.rows[0]?.status ?? 'pending_handle',
      ledger: buildSelfLedger({ order: o, outbounds, applications, docs: purchaseDocs }),
    };
  }), [orders, purchaseDocs, returns, outbounds, applications]);
  const countOf = (...statuses: FulfillRowStatus[]) => rows.filter((r) => statuses.includes(r.status)).length;

  const toArrange = rows.filter((r) => r.status === 'pending_handle' && r.ledger.allocatable > 0).length;
  const purchasing = countOf('purchasing');
  const pendingOutbound = countOf('pending_outbound');
  const selfOrderIds = new Set(orders.map((o) => o.id));
  const pendingOutbounds = outbounds.filter((o) => o.status === 'pending' && !!o.orderId && selfOrderIds.has(o.orderId));
  /** 出库作业只处理自有仓 / 外部仓出库单，合作仓寄存代发在合作商工作台发货，不计入待拣货 */
  const toPick = pendingOutbounds.filter((o) => !o.auto && !o.consign).length;
  const toConfirmOutbound = pendingOutbounds.filter((o) => o.auto).length;
  const shipping = countOf('shipped');
  const delivered = countOf('delivered');
  const demandPending = applications.filter((a) => a.kind === 'sales' && (a.status === 'pending' || a.status === 'partial') && !!a.orderId && selfOrderIds.has(a.orderId)).length;
  const returnsPending = returns.filter((r) => r.handlerType === 'self' && r.status === 'pending').length;
  const monthKey = new Date().toISOString().slice(0, 7);
  const monthAmount = orders.filter((o) => o.entryTime.startsWith(monthKey)).reduce((s, o) => s + o.totalAmount, 0);

  const stats = [
    { label: '待处理', value: String(toArrange), unit: '单', sub: '待安排出库发货 / 以销定采', accent: false },
    { label: '采购中', value: String(purchasing), unit: '单', sub: '以销定采，采购在途', accent: false },
    { label: '待出库', value: String(pendingOutbound), unit: '单', sub: '提交库存发货，待仓库出库', accent: false },
    { label: '待拣货', value: String(toPick), unit: '张', sub: '出库单等待仓库拣货发货', accent: false },
    { label: '运输中', value: String(shipping), unit: '单', sub: '已发货，跟踪至妥投', accent: false },
    { label: '待确认出库', value: String(toConfirmOutbound), unit: '张', sub: '到货自动预留，等待自营确认', accent: false },
    { label: '待确收', value: String(delivered), unit: '单', sub: '已妥投，等待客户确认收货', accent: false },
    { label: '待处理退货', value: String(returnsPending), unit: '张', sub: '管理后台发起的退货单', accent: false },
    { label: '本月自营额', value: (monthAmount / 10000).toFixed(1), unit: '万', sub: money(monthAmount), accent: true },
  ];

  /** 待办：只列有数量的项，点击直达对应页签 */
  const todos = [
    { label: '待处理订单', count: toArrange, desc: '出库发货 / 以销定采', path: '/selfop/orders?tab=pending_handle' },
    { label: '采购中履约单', count: purchasing, desc: '以销定采，跟进采购到货', path: '/selfop/orders?tab=purchasing' },
    { label: '待出库履约单', count: pendingOutbound, desc: '库存发货已提交，待仓库出库', path: '/selfop/orders?tab=pending_outbound' },
    { label: '出库单待拣货', count: toPick, desc: '仓库拣货、登记物流后出库', path: '/selfop/outbound' },
    { label: '到货待确认出库', count: toConfirmOutbound, desc: '以销定采到货已自动预留', path: '/selfop/orders?tab=pending_outbound' },
    { label: '采购申请待转采购单', count: demandPending, desc: '以销定采申请，确定供货方后下单', path: '/selfop/demand' },
    { label: '运输中 / 待确收', count: shipping + delivered, desc: '跟踪物流，妥投后推进确认收货', path: '/selfop/orders?tab=shipped' },
    { label: '退货单待受理', count: returnsPending, desc: '管理后台「销售退货」发起', path: '/selfop/returns' },
  ].filter((t) => t.count > 0);

  const shortcuts = [
    { label: '自营订单', path: '/selfop/orders', desc: '出库发货、以销定采、履约跟踪' },
    { label: '出库作业', path: '/selfop/outbound', desc: '拣货出库、登记物流' },
    { label: '采购申请', path: '/selfop/demand', desc: '以销定采申请转采购单' },
    { label: '库存查询', path: '/selfop/stock', desc: '各仓可用库存与寄存库存' },
  ];

  const recent = [...rows]
    .sort((a, b) => b.order.entryTime.localeCompare(a.order.entryTime) || b.order.code.localeCompare(a.order.code))
    .slice(0, 6);

  const now = new Date();
  const dateStr = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日 · 星期${WEEKDAYS[now.getDay()]}`;

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="自营工作台 · 工作台"
        title="工作台"
        desc={`${greetingOf()}，${user?.name ?? ''}。今天是 ${dateStr}。自营订单在这里完成出库发货 / 以销定采 → 采购跟踪 → 物流跟踪 → 退货处理；采购、仓储、财务的其余作业在管理后台进行，两边数据实时同步。`}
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

      <div className="pk-grid pk-grid-32">
        {/* 待办事项 */}
        <div className="pk-panel">
          <div className="pk-panel-head">
            <span className="pk-panel-title">待办事项</span>
            <button className="pk-link" onClick={() => navigate('/selfop/orders')}>
              全部订单
              <svg viewBox="0 0 16 16" fill="none"><path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </div>
          <div className="pk-rows">
            {todos.length === 0 && <div className="pk-row" style={{ cursor: 'default', color: 'var(--pk-ink3)' }}>暂无待办</div>}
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

      {/* 最近自营订单 */}
      <div className="pk-panel">
        <div className="pk-panel-head">
          <span className="pk-panel-title">最近自营订单</span>
          <button className="pk-link" onClick={() => navigate('/selfop/orders')}>
            查看全部
            <svg viewBox="0 0 16 16" fill="none"><path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
        </div>
        <div className="pk-rows">
          {recent.length === 0 && <div className="pk-row" style={{ cursor: 'default', color: 'var(--pk-ink3)' }}>暂无自营订单（履约单分发转自营后进入）</div>}
          {recent.map(r => {
            const meta = ROW_STATUS_META[r.status];
            return (
              <div key={r.order.id} className="pk-row" onClick={() => navigate(`/selfop/orders?tab=${tabOfStatus(r.status)}`)}>
                <div className="pk-row-main">
                  <div className="pk-row-title mono">{r.fulfillmentCode}</div>
                  <div className="pk-row-sub">{r.order.customerName} · {r.order.entryTime.slice(0, 10)}</div>
                </div>
                <span className="mono" style={{ fontSize: 13, fontWeight: 600, color: 'var(--pk-ink)', whiteSpace: 'nowrap' }}>{money(r.order.totalAmount)}</span>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: meta.color, whiteSpace: 'nowrap' }}>{meta.label}</span>
                <svg className="pk-row-arrow" viewBox="0 0 16 16" fill="none"><path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

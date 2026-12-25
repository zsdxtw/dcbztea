import StatCard from '../../components/common/StatCard';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Tag from '../../components/common/Tag';
import StatusTag, { orderStatusToVariant, orderStatusLabel } from '../../components/common/StatusTag';
import ShortcutItem from '../../components/business/ShortcutItem';
import LineChart from '../../components/charts/LineChart';
import Button from '../../components/common/Button';
import { dashboardStats, salesOrders } from '../../data/mock';
import ContentHeader from '../../components/layout/ContentHeader';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { PURCHASE_CONFIRM_LABELS } from '../../types';
import { productDisplayName } from '../../utils/productSpec';

/** 首页概览 */
export default function DashboardOverview() {
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const inv = useInventoryStore();
  const orders = useOrderFlowStore((s) => s.orders);
  const invBatches = useInventoryStore((s) => s.batches);

  const pendingDistribute = orders.filter((o) => ['pending', 'unprocessed'].includes(o.processStatus)).length;
  const pendingFulfill = orders.filter((o) => o.fulfillment?.stage === 'pending_accept' && o.path === 'distribute').length;
  const pendingPurchase = purchaseDocs.filter((d) => d.confirmStatus === 'pending').length;
  const lowStock = inv.lowStockRows(() => 50);
  const realStats = [
    { label: '待分发履约单', value: String(pendingDistribute), unit: '单', icon: dashboardStats[0]?.icon ?? null },
    { label: '待接单履约单', value: String(pendingFulfill), unit: '单', icon: dashboardStats[1]?.icon ?? null },
    { label: '待确认采购单', value: String(pendingPurchase), unit: '单', icon: dashboardStats[2]?.icon ?? null },
    { label: '平台可用库存', value: String(inv.summary().available), unit: '件', icon: dashboardStats[3]?.icon ?? null },
  ];
  void invBatches;
  const recentPurchase = [...purchaseDocs].sort((a, b) => b.createTime.localeCompare(a.createTime)).slice(0, 5);

  return (
    <>
      <ContentHeader
        title="首页概览"
        breadcrumbs={['工作台', '首页概览']}
        actions={<Button><PlusIcon />新建订单</Button>}
      />
      <div className="content-body">
        {/* 统计卡片 */}
        <div className="stat-cards">
          {realStats.map((s, i) => (
            <StatCard key={i} data={s} />
          ))}
        </div>

        {/* 折线图 + 预警/待办 */}
        <div className="grid-2" style={{ marginBottom: 'var(--space-6)' }}>
          <Card title="六大茶类销售趋势" headerRight={<Button variant="ghost" size="sm">近30天</Button>}>
            <LineChart />
            <div style={{ display: 'flex', gap: 'var(--space-5)', marginTop: 'var(--space-3)', justifyContent: 'center', flexWrap: 'wrap' }}>
              {[
                { name: '绿茶', color: 'var(--color-tea-green)' },
                { name: '白茶', color: 'var(--color-tea-white)' },
                { name: '黄茶', color: 'var(--color-tea-yellow)' },
                { name: '青茶', color: 'var(--color-tea-oolong)' },
                { name: '红茶', color: 'var(--color-tea-red)' },
                { name: '黑茶', color: 'var(--color-tea-dark)' },
              ].map((t) => (
                <span key={t.name} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>
                  <span style={{ width: 10, height: 3, background: t.color, borderRadius: 2, display: 'inline-block' }}></span>
                  {t.name}
                </span>
              ))}
            </div>
          </Card>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
            <Card title="库存预警" headerRight={<span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-semantic-warning)' }}>{lowStock.length} 项预警</span>}>
              <div style={{ padding: 'var(--space-3) 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {lowStock.slice(0, 4).map((r) => (
                  <div key={r.productId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--text-sm)' }}>
                    <span>{productDisplayName(r.productName, r.productId)}</span>
                    <span style={{ color: '#C13A54' }}>可用 {r.available} / 安全 {r.safety} · 建议补 {r.suggest}</span>
                  </div>
                ))}
                {lowStock.length === 0 && <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无库存预警</div>}
              </div>
            </Card>
            <Card title="待办事项" headerRight={<span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-500)' }}>{pendingDistribute + pendingPurchase + applications.filter((a) => a.status === 'pending').length} 项</span>}>
              <div style={{ padding: 'var(--space-3) 0', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 'var(--text-sm)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>待处理销售单</span><strong className="mono">{pendingDistribute}</strong></div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>待确认采购单</span><strong className="mono">{pendingPurchase}</strong></div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>采购申请待下单</span><strong className="mono">{applications.filter((a) => a.status === 'pending').length}</strong></div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>待收货发货单</span><strong className="mono">{purchaseDocs.flatMap((d) => d.shipments ?? []).filter((s) => s.destination === 'own_warehouse' && s.status === 'in_transit').length}</strong></div>
              </div>
            </Card>
          </div>
        </div>

        {/* 采购/销售订单表 */}
        <div className="grid-2" style={{ marginBottom: 'var(--space-6)' }}>
          <Card title="最新采购订单" headerRight={<Button variant="ghost" size="sm">查看全部</Button>}>
            <Table
              headers={['采购单号', '供货方', '商品', '金额', '确认状态']}
              rows={recentPurchase.map((o) => [
                <span className="mono">{o.code}</span>,
                o.supplierName || '—',
                <span style={{ fontSize: 'var(--text-sm)' }}>{o.items.map((it) => `${productDisplayName(it.productName, it.productId)}×${it.quantity}`).join('、')}</span>,
                <span className="mono">¥{o.amount.toLocaleString()}</span>,
                <span style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_CONFIRM_LABELS[o.confirmStatus ?? 'pending']}</span>,
              ])}
            />
          </Card>
          <Card title="最新销售订单" headerRight={<Button variant="ghost" size="sm">查看全部</Button>}>
            <Table
              headers={['订单编号', '客户', '商品', '金额', '状态']}
              rows={salesOrders.map((o) => [
                <span className="mono">{o.code}</span>,
                o.partner,
                <><Tag category={o.teaCategory} /> {productDisplayName(o.product)}</>,
                <span className="mono">{o.amount}</span>,
                <StatusTag variant={orderStatusToVariant(o.status)} label={orderStatusLabel(o.status)} />,
              ])}
            />
          </Card>
        </div>

        {/* 快捷入口 */}
        <Card title="快捷入口">
          <div className="shortcut-grid">
            <ShortcutItem moduleKey="purchase" iconClass="shortcut-icon-purchase" icon={<svg viewBox="0 0 20 20" fill="none"><path d="M3 5h12l-1.2 8H4.2L3 5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M7 5V3.5a2 2 0 014 0V5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>} text="新建采购" />
            <ShortcutItem moduleKey="sales" iconClass="shortcut-icon-sales" icon={<svg viewBox="0 0 20 20" fill="none"><path d="M3 14l3-4 3 2 3-5 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>} text="新建销售" />
            <ShortcutItem moduleKey="inventory" iconClass="shortcut-icon-inventory" icon={<svg viewBox="0 0 20 20" fill="none"><rect x="3" y="5" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M3 9h12" stroke="currentColor" strokeWidth="1.3"/></svg>} text="库存查询" />
            <ShortcutItem moduleKey="product" iconClass="shortcut-icon-product" icon={<svg viewBox="0 0 20 20" fill="none"><path d="M10 2L4 5v8l6 3 6-3V5L10 2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/></svg>} text="商品管理" />
            <ShortcutItem moduleKey="finance" iconClass="shortcut-icon-finance" icon={<svg viewBox="0 0 20 20" fill="none"><rect x="2" y="4" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M5 8h2M5 11h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>} text="财务对账" />
            <ShortcutItem moduleKey="statistics" iconClass="shortcut-icon-statistics" icon={<svg viewBox="0 0 20 20" fill="none"><rect x="3" y="10" width="3" height="6" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="7.5" y="6" width="3" height="10" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="12" y="3" width="3" height="13" rx="0.5" stroke="currentColor" strokeWidth="1.3"/></svg>} text="数据报表" />
            <ShortcutItem moduleKey="settings" iconClass="shortcut-icon-settings" icon={<svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>} text="系统设置" />
            <ShortcutItem icon={<svg viewBox="0 0 20 20" fill="none" style={{ color: 'var(--color-neutral-500)' }}><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M10 7v3l2 2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>} text="帮助中心" />
          </div>
        </Card>
      </div>
    </>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  );
}

/**
 * 仓储 · 库存总览（《采购与仓储重塑设计方案》8.7）
 * 指标：平台可用（自有仓 + 寄售）、预留、在途、不可用、库存金额；待办：待收货 / 待出库 / 预警。
 * 各仓卡片 + 预警列表（转采购申请）。
 */
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useInventoryStore } from '../../stores/inventoryStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

export default function InventoryOverview() {
  const navigate = useNavigate();
  const inv = useInventoryStore();
  const docs = usePurchaseStore((s) => s.docs);
  const orders = useOrderFlowStore((s) => s.orders);
  const applications = usePurchaseStore((s) => s.applications);

  const summary = inv.summary();
  const warehouseCards = inv.warehouses.filter((w) => w.enabled).map((w) => ({ w, s: inv.warehouseSummary(w.id) }));

  /** 待收货：入自有仓、还在途的采购发货单 */
  const pendingReceipts = useMemo(() => docs.flatMap((d) => (d.shipments ?? [])
    .filter((s) => s.destination === 'own_warehouse' && s.status === 'in_transit')
    .map((s) => ({ doc: d, shipment: s }))), [docs]);
  /** 待出库：待处理销售出库单 */
  const pendingOutbounds = inv.outbounds.filter((o) => o.status === 'pending');
  /** 预警：按规则页安全库存计算 */
  const safetyStock = useMemo(() => {
    try {
      const raw = localStorage.getItem('tea_inventory_safety');
      if (raw) return JSON.parse(raw) as Record<string, number>;
    } catch { /* ignore */ }
    return {} as Record<string, number>;
  }, []);
  const safetyOf = (productId: string) => safetyStock[productId] ?? 50;
  const warnings = inv.lowStockRows(safetyOf);
  /** 演示：临期预警（按库存规则设置的预警天数） */
  const expiryDays = Number(localStorage.getItem('tea_inventory_expiry_days') ?? 90) || 90;
  const expiring = inv.expiringBatches(expiryDays);

  const createApplication = (r: { productId: string; productName: string; suggest: number }) => {
    const wh = inv.defaultInboundWarehouse();
    usePurchaseStore.getState().createApplication({
      source: 'warning',
      items: [{ productId: r.productId, productName: r.productName, qty: r.suggest, destination: 'own_warehouse', warehouseId: wh?.id, warehouseName: wh?.name }],
      applicant: '仓管',
      remark: `库存预警：可用 ${inv.platformAvailableOf(r.productId)}，安全库存 ${safetyOf(r.productId)}`,
    });
    navigate('/purchase/purchase-demand');
  };

  const card = (label: string, value: string, sub?: string, color?: string) => (
    <div style={{ flex: 1, minWidth: 170, padding: 'var(--space-4)', background: '#fff', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-lg)' }}>
      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{label}</div>
      <div className="mono" style={{ fontSize: 24, fontWeight: 'var(--font-semibold)', color: color ?? 'var(--color-module-current-base)', marginTop: 4 }}>{value}</div>
      {sub && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>{sub}</div>}
    </div>
  );

  return (
    <>
      <ContentHeader title="库存总览" breadcrumbs={['仓储', '库存总览']} />
      <div className="content-body">
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
          {card('平台可用', summary.available.toLocaleString(), `自有仓 ${summary.ownAvailable} · 寄售 ${summary.consignAvailable}`)}
          {card('预留', summary.reserved.toLocaleString(), '已被履约单占用')}
          {card('在途', summary.inTransit.toLocaleString(), '采购已确认、未入库')}
          {card('不可用', summary.unavailable.toLocaleString(), '质检中 / 冻结 / 次品')}
          {card('库存金额', money(summary.value), `按批次成本 · ${summary.skuCount} 个商品`)}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
          <Card title="待办 · 待收货" >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 22, fontWeight: 'var(--font-semibold)' }} className="mono">{pendingReceipts.length}</span>
              <Button size="sm" variant="ghost" onClick={() => navigate('/inventory/inventory-purchase-receipt')}>去收货 →</Button>
            </div>
          </Card>
          <Card title="待办 · 待出库">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 22, fontWeight: 'var(--font-semibold)' }} className="mono">{pendingOutbounds.length}</span>
              <Button size="sm" variant="ghost" onClick={() => navigate('/inventory/inventory-sales-outbound')}>去出库 →</Button>
            </div>
          </Card>
          <Card title="待办 · 库存预警">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 22, fontWeight: 'var(--font-semibold)', color: warnings.length ? '#C13A54' : undefined }} className="mono">{warnings.length}</span>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>低于安全库存</span>
            </div>
          </Card>
        </div>

        <Card title="各仓库存" style={{ marginBottom: 'var(--space-4)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 'var(--space-3)' }}>
            {warehouseCards.map(({ w, s }) => (
              <div key={w.id} style={{ padding: 'var(--space-3)', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-md)' }}>
                <div style={{ fontWeight: 'var(--font-medium)' }}>{w.name}{w.category === 'partner' && <span style={{ marginLeft: 6, fontSize: 'var(--text-xs)', color: '#0DAFC6' }}>寄售</span>}</div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginBottom: 6 }}>
                  {w.category === 'partner' ? '合作仓' : w.category === 'store' ? '门店仓' : '自有仓'} · 可用 {s.available} · 预留 {s.reserved} · 在途 {s.inTransit}
                </div>
                <div className="mono" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>金额 {money(s.value)}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card title={`库存预警（${warnings.length}）`} style={{ marginBottom: 'var(--space-4)' }}>
          <Table
            headers={['商品', '平台可用', '安全库存', '建议补货量', '操作']}
            rows={warnings.map((r) => [
              <span key="p" className="cell-emph">{r.productName}</span>,
              <span key="a" className="mono" style={{ color: '#C13A54' }}>{r.available}</span>,
              <span key="s" className="mono">{r.safety}</span>,
              <span key="g" className="mono" style={{ color: '#B26A00', fontWeight: 600 }}>{r.suggest}</span>,
              <Button key="act" size="sm" variant="ghost" onClick={() => createApplication(r)}>转采购申请</Button>,
            ])}
          />
          {warnings.length === 0 && <div style={{ padding: 'var(--space-4)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无库存预警</div>}
        </Card>

        <Card title={`临期预警（90 天内 · ${expiring.length}）`}>
          <Table
            headers={['商品', '仓库', '批次', '生产日期', '剩余天数', '数量', '批次成本']}
            rows={expiring.slice(0, 20).map((b) => [
              <span key="p" className="cell-emph">{b.productName}</span>,
              <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{b.warehouseName}</span>,
              <span key="b" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{b.batchNo}</span>,
              <span key="d" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{b.productionDate ?? '—'}</span>,
              <span key="l" className="mono" style={{ color: b.daysLeft < 30 ? '#C13A54' : '#B26A00' }}>{b.daysLeft} 天</span>,
              <span key="q" className="mono">{b.qty}</span>,
              <span key="c" className="mono">{money(b.cost)}</span>,
            ])}
          />
          {expiring.length === 0 && <div style={{ padding: 'var(--space-4)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无临期批次</div>}
        </Card>

        <div style={{ marginTop: 'var(--space-3)', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
          已生成 {applications.length} 张采购申请；自营订单缺口请到「销售单自营 → 供应方案」提交采购。
          {orders.filter((o) => o.path === 'self' && !o.selfPo).length > 0 && ' 当前存在待提交供应方案的自营订单。'}
        </div>
      </div>
    </>
  );
}

/** 供其他页面复用：按商品取默认安全库存 */
export const defaultSafetyOf = (productId: string): number => {
  try {
    const raw = localStorage.getItem('tea_inventory_safety');
    if (raw) {
      const map = JSON.parse(raw) as Record<string, number>;
      if (typeof map[productId] === 'number') return map[productId];
    }
  } catch { /* ignore */ }
  return 50;
};

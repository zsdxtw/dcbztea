/**
 * 仓储 · 库存管理 · 库存预警
 * 安全库存预警 + 临期预警。安全库存低于阈值的商品自动生成采购申请（来源=库存预警），
 * 采购申请转采购单后类型为「备货采购」；已在待下单申请中的商品不重复生成。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import { useInventoryStore } from '../../stores/inventoryStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { productDisplayName } from '../../utils/productSpec';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;

export default function InventoryAlert() {
  const navigate = useNavigate();
  const inv = useInventoryStore();
  const batches = useInventoryStore((s) => s.batches);
  const safetyStock = useInventoryStore((s) => s.safetyStock);
  const expiryDays = useInventoryStore((s) => s.expiryDays);
  const applications = usePurchaseStore((s) => s.applications);
  const [notice, setNotice] = useState('');
  const synced = useRef(false);

  const safetyOf = (productId: string) => safetyStock[productId] ?? 50;
  const warnings = useMemo(
    () => useInventoryStore.getState().lowStockRows(safetyOf),
    [batches, safetyStock],
  );
  const expiring = useMemo(
    () => useInventoryStore.getState().expiringBatches(expiryDays),
    [batches, expiryDays],
  );
  const pendingWarningApps = applications.filter((a) => a.status === 'pending' && a.source === 'warning');
  const pendingWarningAppOf = (productId: string) =>
    pendingWarningApps.find((a) => a.items.some((i) => i.productId === productId));
  const suggestTotal = warnings.reduce((s, r) => s + r.suggest, 0);

  /** 自动生成采购申请（备货采购）：已在待下单申请中的商品由 store 去重 */
  const generate = (rows: typeof warnings, silent = false) => {
    const wh = useInventoryStore.getState().defaultInboundWarehouse();
    const fresh = rows.filter((r) => !pendingWarningAppOf(r.productId));
    if (fresh.length === 0) {
      if (!silent) setNotice('预警商品均已在待下单申请中，无新增采购申请');
      return;
    }
    const app = usePurchaseStore.getState().createWarningApplication(
      fresh.map((r) => ({
        productId: r.productId, productName: r.productName, qty: r.suggest,
        destination: 'own_warehouse' as const, warehouseId: wh?.id, warehouseName: wh?.name,
      })),
      `安全库存预警自动生成 · 备货采购 · ${fresh.length} 个商品`,
    );
    setNotice(app ? `已自动生成采购申请 ${app.code}（备货采购，${fresh.length} 个预警商品进入待下单）` : '');
  };

  /* 进入页面即自动检测：预警商品自动生成本次采购申请 */
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    const state = useInventoryStore.getState();
    const rows = state.lowStockRows((pid) => state.safetyStock[pid] ?? 50);
    const fresh = rows.filter((r) => !usePurchaseStore.getState().applications
      .some((a) => a.status === 'pending' && a.source === 'warning' && a.items.some((i) => i.productId === r.productId)));
    if (rows.length === 0) { setNotice('当前无库存预警商品，无需生成采购申请'); return; }
    if (fresh.length === 0) { setNotice('预警商品均已在待下单申请中，本次未新增采购申请'); return; }
    generate(rows, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const card = (label: string, value: string | number, sub: string, color?: string) => (
    <div style={{ flex: 1, minWidth: 170, padding: 'var(--space-4)', background: '#fff', border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-lg)' }}>
      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{label}</div>
      <div className="mono" style={{ fontSize: 24, fontWeight: 'var(--font-semibold)', color: color ?? 'var(--color-module-current-base)', marginTop: 4 }}>{value}</div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>{sub}</div>
    </div>
  );

  return (
    <>
      <ContentHeader
        title="库存预警"
        breadcrumbs={['仓储', '库存管理', '库存预警']}
        actions={(
          <span style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <Button variant="ghost" onClick={() => navigate('/inventory/inventory-alert-settings')}>库存规则</Button>
            <Button onClick={() => generate(warnings)}>重新检测并生成申请</Button>
          </span>
        )}
      />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          平台可用低于<strong>安全库存</strong>的商品进入预警，建议补货量 = 安全库存 − 平台可用。
          预警商品会<strong>自动生成采购申请</strong>（来源=库存预警，生成采购单后类型为<strong>备货采购</strong>）；已在待下单申请中、已转采购单未办结，或已有足够在途补货的商品不重复生成。
        </div>
        {notice && (
          <div style={{ padding: '10px 14px', background: '#FBF3E2', color: '#8A6A12', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-3)' }}>{notice}</div>
        )}

        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
          {card('预警商品', warnings.length, '低于安全库存', warnings.length ? '#C13A54' : undefined)}
          {card('建议补货量', suggestTotal, '按平台可用计算', '#B26A00')}
          {card('待下单预警申请', pendingWarningApps.length, '已自动生成、待转采购单')}
          {card('临期批次', expiring.length, `${expiryDays} 天内到期`)}
        </div>

        <Card title={`安全库存预警（${warnings.length}）`} style={{ padding: 0, marginBottom: 'var(--space-4)' }}>
          <Table
            headers={['商品', '平台可用', '自有仓', '寄售', '在途', '安全库存', '建议补货', '采购申请', '操作']}
            rows={warnings.map((r) => {
              const app = pendingWarningAppOf(r.productId);
              return [
                <span key="p" className="cell-emph">{productDisplayName(r.productName, r.productId)}</span>,
                <span key="a" className="mono" style={{ color: '#C13A54', fontWeight: 'var(--font-semibold)' }}>{r.available}</span>,
                <span key="o" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{inv.ownAvailableOf(r.productId)}</span>,
                <span key="c" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{inv.consignAvailableOf(r.productId)}</span>,
                <span key="t" className="mono" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{inv.inTransitOf(r.productId)}</span>,
                <span key="s" className="mono">{r.safety}</span>,
                <span key="g" className="mono" style={{ color: '#B26A00', fontWeight: 600 }}>{r.suggest}</span>,
                app
                  ? <span key="ap" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{app.code}</span>
                  : <span key="ap" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>未生成</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  {app
                    ? <Button size="sm" variant="ghost" onClick={() => navigate('/purchase/purchase-demand')}>查看申请</Button>
                    : <Button size="sm" variant="ghost" onClick={() => generate([r])}>生成申请</Button>}
                </div>,
              ];
            })}
          />
          {warnings.length === 0 && <div style={{ padding: 'var(--space-5)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无安全库存预警</div>}
        </Card>

        <Card title={`临期预警（${expiryDays} 天内 · ${expiring.length}）`} style={{ padding: 0 }}>
          <Table
            headers={['商品', '仓库', '批次', '生产日期', '剩余天数', '数量', '批次成本']}
            rows={expiring.slice(0, 50).map((b) => [
              <span key="p" className="cell-emph">{productDisplayName(b.productName, b.productId)}</span>,
              <span key="w" style={{ fontSize: 'var(--text-sm)' }}>{b.warehouseName}</span>,
              <span key="b" className="mono" style={{ fontSize: 'var(--text-xs)' }}>{b.batchNo}</span>,
              <span key="d" className="mono" style={{ fontSize: 'var(--text-sm)' }}>{b.productionDate ?? '—'}</span>,
              <span key="l" className="mono" style={{ color: b.daysLeft < 30 ? '#C13A54' : '#B26A00' }}>{b.daysLeft} 天</span>,
              <span key="q" className="mono">{b.qty}</span>,
              <span key="c" className="mono">{money(b.cost)}</span>,
            ])}
          />
          {expiring.length === 0 && <div style={{ padding: 'var(--space-5)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>暂无临期批次</div>}
        </Card>
      </div>
    </>
  );
}

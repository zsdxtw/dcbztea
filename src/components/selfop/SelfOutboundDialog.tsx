/**
 * 自营订单 · 出库发货弹窗
 * 选择仓库 → 按商品填本次发货数量 → 生成销售出库单（待出库），
 * 由管理后台「仓储 → 出入库作业 → 销售出库」拣货出库并填物流单号，出库完成回写已发货数量。
 */
import { useMemo, useState } from 'react';
import Button from '../common/Button';
import { specOfProduct, productDisplayName } from '../../utils/productSpec';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import type { SelfLedger } from '../../utils/selfLedger';
import type { ExternalOrder } from '../../types';

export default function SelfOutboundDialog({
  order, ledger, onClose, onDone,
}: {
  order: ExternalOrder;
  ledger: SelfLedger;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const warehouses = useInventoryStore((s) => s.warehouses);
  const inv = useInventoryStore.getState();
  const options = useMemo(
    () => warehouses.filter((w) => w.enabled && (w.category !== 'partner' || (w.acceptsConsignment ?? true))),
    [warehouses],
  );
  const [warehouseId, setWarehouseId] = useState(
    () => (inv.defaultOutboundWarehouse() ?? options.find((w) => w.category !== 'partner') ?? options[0])?.id ?? '',
  );
  const [qty, setQty] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const l of ledger.lines) {
      if (l.allocatable <= 0) continue;
      const avail = inv.availableOf(l.productId, (inv.defaultOutboundWarehouse() ?? options.find((w) => w.category !== 'partner') ?? options[0])?.id ?? '');
      const use = Math.min(l.allocatable, avail);
      init[l.productId] = use > 0 ? String(use) : '';
    }
    return init;
  });
  const [notice, setNotice] = useState('');

  const wh = options.find((w) => w.id === warehouseId);
  const rows = ledger.lines.filter((l) => l.ordered > 0 || l.allocatable > 0);

  /** 切换仓库：按该仓可用库存重算建议数量 */
  const switchWarehouse = (id: string) => {
    setWarehouseId(id);
    const next: Record<string, string> = {};
    for (const l of ledger.lines) {
      const use = Math.min(l.allocatable, inv.availableOf(l.productId, id));
      next[l.productId] = use > 0 ? String(use) : '';
    }
    setQty(next);
    setNotice('');
  };

  const submit = () => {
    if (!wh) { setNotice('请选择发货仓库'); return; }
    const lines = ledger.lines
      .map((l) => ({ line: l, value: Number(qty[l.productId] ?? 0) || 0 }))
      .filter((x) => x.value > 0);
    if (lines.length === 0) { setNotice('请填写本次发货数量（留空表示该商品暂不发货）'); return; }
    for (const { line, value } of lines) {
      if (value > line.allocatable) { setNotice(`「${productDisplayName(line.productName, line.productId)}」超出可安排数量（${line.allocatable}）`); return; }
      const avail = inv.availableOf(line.productId, wh.id);
      if (value > avail) { setNotice(`「${productDisplayName(line.productName, line.productId)}」在 ${wh.name} 可用库存不足（${avail}）`); return; }
    }
    const r = inv.createSalesOutbound({
      orderId: order.id,
      orderCode: order.code,
      customerName: order.customerName,
      warehouseId: wh.id,
      items: lines.map(({ line, value }) => ({ productId: line.productId, qty: value })),
      operator: '自营运营',
      reserve: true,
    });
    if (!r.ok) { setNotice(r.msg); return; }
    useOrderFlowStore.getState().noteSelfAction(
      order.id,
      '提交出库发货',
      `${r.doc?.code ?? ''} · ${wh.name} · ${lines.map(({ line, value }) => `${productDisplayName(line.productName, line.productId)}×${value}`).join('、')} → 待仓库出库（仓储 → 销售出库）`,
    );
    onDone(`已生成出库单 ${r.doc?.code ?? ''}，请到「仓储 → 出入库作业 → 销售出库」拣货出库并填物流单号`);
  };

  const total = ledger.lines.reduce((s, l) => s + (Number(qty[l.productId] ?? 0) || 0), 0);

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 900, maxWidth: '96vw', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>出库发货 · {order.code}</div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
          选择仓库与商品数量后生成<strong>销售出库单</strong>，进入「仓储 → 销售出库」由仓管拣货出库并填写物流；出库完成后订单的<strong>已发货数量</strong>自动更新。
          留空的商品不处理，可在下次继续发货。
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-end', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div>
            <label className="drawer-label">发货仓库 *</label>
            <select className="filter-select" style={{ minWidth: 220 }} value={warehouseId} onChange={(e) => switchWarehouse(e.target.value)}>
              {options.map((w) => (
                <option key={w.id} value={w.id}>{w.name}{w.category === 'partner' ? '（合作仓 · 寄售）' : ''}</option>
              ))}
            </select>
          </div>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
            订单可安排 {ledger.allocatable} 件 · 待出库 {ledger.pendingOutbound} 件 · 采购中 {ledger.purchasing} 件
          </span>
        </div>

        <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
          <thead>
            <tr>
              <th>商品</th><th>规格</th><th>订单数量</th><th>已发货</th><th>待出库</th><th>采购中</th><th>可安排</th><th>该仓可用</th><th style={{ width: 110 }}>本次发货</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => {
              const avail = inv.availableOf(l.productId, warehouseId);
              return (
                <tr key={l.productId}>
                  <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, l.productId)}</td>
                  <td style={{ fontSize: 'var(--text-sm)' }}>{specOfProduct(l.productId, order.items.find((x) => x.productId === l.productId)?.spec)}</td>
                  <td className="mono">{l.ordered}</td>
                  <td className="mono" style={{ color: l.shipped > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{l.shipped}</td>
                  <td className="mono" style={{ color: l.pendingOutbound > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>{l.pendingOutbound}</td>
                  <td className="mono" style={{ color: l.purchasing > 0 ? '#0F64B5' : 'var(--color-neutral-400)' }}>{l.purchasing}</td>
                  <td className="mono" style={{ fontWeight: 500 }}>{l.allocatable}</td>
                  <td className="mono" style={{ color: avail > 0 ? '#01795D' : '#C13A54' }}>{avail}</td>
                  <td>
                    <input
                      className="filter-input mono"
                      type="number" min={0} max={l.allocatable}
                      disabled={l.allocatable <= 0}
                      placeholder={l.allocatable <= 0 ? '已安排完' : '0'}
                      value={qty[l.productId] ?? ''}
                      onChange={(e) => setQty((m) => ({ ...m, [l.productId]: e.target.value }))}
                      style={{ width: 90, minWidth: 0 }}
                    />
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--color-neutral-400)', padding: 'var(--space-3)' }}>订单商品已全部发货或已安排</td></tr>
            )}
          </tbody>
        </table>

        {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
          <span style={{ marginRight: 'auto', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>
            本次发货合计 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>{total}</strong> 件
          </span>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button onClick={submit}>生成出库单</Button>
        </div>
      </div>
    </div>
  );
}

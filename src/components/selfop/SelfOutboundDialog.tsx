/**
 * 自营订单 · 出库发货弹窗（评审报告 2.3 / 规则 1）
 * 支持跨仓分配：「各仓可用」可展开（自有仓合计 + 每个合作仓的寄存可用），点某个仓的可用数即把数量填到该仓；
 * 「自动分配」自有仓优先、再寄存仓，一次把待安排数量分完。提交后按仓各生成一张销售出库单（待出库），库存按批次锁定预留；
 * 由「仓储 → 出入库作业 → 销售出库」拣货出库并填物流，出库完成回写已发货数量。
 */
import { useMemo, useState } from 'react';
import Button from '../common/Button';
import { ZoomImage } from '../common/ZoomImage';
import { productDisplayName, specOfProductName } from '../../utils/productSpec';
import { teaProducts } from '../../data/teaProducts';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import type { SelfLedger } from '../../utils/selfLedger';
import type { ExternalOrder, Warehouse } from '../../types';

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
  /** 可发货的仓：自有仓 + 接受寄存的合作仓 */
  const options = useMemo(
    () => warehouses.filter((w) => w.enabled && ((w.category === 'independent' || w.category === 'store') || (w.category === 'partner' && (w.acceptsConsignment ?? true)))),
    [warehouses],
  );
  /** key = 商品|仓库 → 本次从该仓发货数量 */
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState('');

  const keyOf = (productId: string, warehouseId: string) => `${productId}|${warehouseId}`;
  /** 列表展示所有尚未发完的商品行（待安排 / 待出库 / 采购中至少有一段数量） */
  const rows = ledger.lines.filter((l) => l.allocatable > 0 || l.pendingOutbound > 0 || l.purchasing > 0);
  const allocatedOf = (productId: string) => options.reduce((s, w) => s + (Number(alloc[keyOf(productId, w.id)] ?? 0) || 0), 0);
  const setQty = (productId: string, warehouseId: string, value: number) =>
    setAlloc((m) => ({ ...m, [keyOf(productId, warehouseId)]: String(Math.max(0, value)) }));
  /** 点某个仓的可用数：把数量填到该仓（不超过剩余待安排） */
  const fillFrom = (productId: string, w: Warehouse) => {
    const line = ledger.byProduct[productId];
    if (!line) return;
    /* 填入量 = min(该仓可用, 剩余待安排)；各仓库存相互独立，可用按仓取 */
    const room = line.allocatable - allocatedOf(productId) + (Number(alloc[keyOf(productId, w.id)] ?? 0) || 0);
    const take = Math.max(0, Math.min(room, inv.availableOf(productId, w.id)));
    setQty(productId, w.id, take);
    setNotice('');
  };
  /** 自动分配：自有仓优先，再寄存仓，一次把待安排数量分完 */
  const autoAllocate = () => {
    const next: Record<string, string> = {};
    for (const l of rows) {
      let left = l.allocatable;
      for (const w of [...options.filter((x) => x.category === 'independent' || x.category === 'store'), ...options.filter((x) => x.category === 'partner')]) {
        if (left <= 0) break;
        const take = Math.min(left, inv.availableOf(l.productId, w.id));
        if (take <= 0) continue;
        next[keyOf(l.productId, w.id)] = String(take);
        left -= take;
      }
    }
    setAlloc(next);
    setNotice('');
  };

  /** 按仓汇总：将生成几张出库单 */
  const plan = options.map((w) => ({
    w,
    items: rows.map((l) => ({ l, qty: Number(alloc[keyOf(l.productId, w.id)] ?? 0) || 0 })).filter((x) => x.qty > 0),
  })).filter((x) => x.items.length > 0);
  const total = rows.reduce((s, l) => s + allocatedOf(l.productId), 0);

  const submit = () => {
    if (plan.length === 0) { setNotice('请填写本次发货数量（可点「各仓可用」里的数量或「自动分配」）'); return; }
    for (const l of rows) {
      const sum = allocatedOf(l.productId);
      if (sum > l.allocatable) { setNotice(`「${productDisplayName(l.productName, l.productId)}」各仓合计超出待安排数量（${l.allocatable}）`); return; }
    }
    for (const p of plan) {
      for (const { l, qty } of p.items) {
        const avail = inv.availableOf(l.productId, p.w.id);
        if (qty > avail) { setNotice(`「${productDisplayName(l.productName, l.productId)}」在 ${p.w.name} 可用库存不足（${avail}）`); return; }
      }
    }
    const codes: string[] = [];
    for (const p of plan) {
      const r = inv.createSalesOutbound({
        orderId: order.id, orderCode: order.code, customerName: order.customerName, warehouseId: p.w.id,
        items: p.items.map(({ l, qty }) => ({ productId: l.productId, qty })), operator: '自营运营', reserve: true,
      });
      if (!r.ok) { setNotice(r.msg); return; }
      codes.push(r.doc!.code);
      useOrderFlowStore.getState().noteSelfAction(
        order.id, '提交出库发货',
        `${r.doc!.code} · ${p.w.name} · ${p.items.map(({ l, qty }) => `${productDisplayName(l.productName, l.productId)}×${qty}`).join('、')} → 待仓库出库（仓储 → 销售出库）`,
      );
    }
    onDone(`已生成 ${codes.length} 张出库单（${codes.join('、')}），请到「仓储 → 出入库作业 → 销售出库」拣货出库并填物流单号`);
  };

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 980, maxWidth: '96vw', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', flex: 1 }}>出库发货 · {order.code}</div>
        </div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', margin: '4px 0 var(--space-3)', lineHeight: 1.7 }}>
          支持跨仓发货：展开「可用库存」查看自有仓合计与每个合作仓的寄存可用（仅展示有库存的仓库），点某个仓的可用数即把数量填到该仓；也可用「自动分配」一次把待安排数量分完。提交后按仓各生成一张销售出库单。
          订单待安排 <strong className="mono">{ledger.allocatable}</strong> 件 · 待出库 {ledger.pendingOutbound} 件 · 采购中 {ledger.purchasing} 件
        </div>

        <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
          <thead>
            <tr><th style={{ width: 44 }}>序号</th><th style={{ width: 56 }}>图片</th><th>商品名称</th><th>规格</th><th>待安排</th><th>待出库</th><th>采购中</th><th>本次合计</th><th>可用库存（点击数量填入该仓）</th></tr>
          </thead>
          <tbody>
            {rows.map((l, i) => {
              const open = !!expanded[l.productId];
              const prod = teaProducts.find((x) => x.id === l.productId) ?? teaProducts.find((x) => x.name === l.productName);
              const img = prod?.mainImages?.[0];
              const inStockOptions = options.filter((w) => inv.availableOf(l.productId, w.id) > 0);
              return (
                <tr key={l.productId}>
                  <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                  <td>{img
                    ? <ZoomImage src={img} alt={productDisplayName(l.productName, l.productId)} size={25} />
                    : <span title="无图" style={{ display: 'inline-block', width: 25, height: 25, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                  </td>
                  <td style={{ fontWeight: 500 }}>{productDisplayName(l.productName, l.productId)}</td>
                  <td>{specOfProductName(l.productName, (prod as { spec?: string } | undefined)?.spec)}</td>
                  <td className="mono">{l.allocatable}</td>
                  <td className="mono">{l.pendingOutbound}</td>
                  <td className="mono">{l.purchasing}</td>
                  <td className="mono" style={{ fontWeight: 600, color: allocatedOf(l.productId) > l.allocatable ? '#C13A54' : 'var(--color-module-current-base)' }}>{allocatedOf(l.productId)}</td>
                  <td style={{ fontSize: 'var(--text-sm)' }}>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={inStockOptions.length === 0}
                      onClick={() => setExpanded((m) => ({ ...m, [l.productId]: !open }))}>
                      可用库存 {open ? '▲' : '▼'}
                    </button>
                    {open && (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                        {inStockOptions.map((w) => {
                          const avail = inv.availableOf(l.productId, w.id);
                          const cur = Number(alloc[keyOf(l.productId, w.id)] ?? 0) || 0;
                          return (
                            <span key={w.id} title={`${w.name}：可用 ${avail}，点击填入该仓`}
                              onClick={() => avail > 0 && fillFrom(l.productId, w)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 10px', borderRadius: 999, cursor: avail > 0 ? 'pointer' : 'default',
                                border: `1px solid ${cur > 0 ? 'var(--color-module-current-base)' : 'var(--color-neutral-200)'}`, background: cur > 0 ? 'var(--color-module-current-lightest)' : 'var(--color-neutral-0)',
                                fontSize: 'var(--text-xs)', color: 'var(--color-neutral-700)' }}>
                              {w.name}{w.category === 'partner' ? '（寄存）' : ''} · 可用 <span className="mono" style={{ fontWeight: 600 }}>{avail}</span>
                              <input className="filter-input mono so-qty-input" style={{ height: 22 }} type="number" min={0} max={avail}
                                value={alloc[keyOf(l.productId, w.id)] ?? ''} placeholder="0"
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setQty(l.productId, w.id, Math.min(Number(e.target.value) || 0, avail))} />
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', borderTop: '1px solid var(--color-neutral-100)', paddingTop: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
          本次合计 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>{total}</strong> 件 · 将生成 <strong className="mono">{plan.length}</strong> 张出库单
          {plan.length > 0 && <span style={{ marginLeft: 8 }}>{plan.map((p) => `${p.w.name} ${p.items.reduce((s, x) => s + x.qty, 0)} 件`).join('、')}</span>}
        </div>
        {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          <Button variant="ghost" onClick={autoAllocate}>自动分配</Button>
          <Button onClick={submit}>生成出库单</Button>
        </div>
      </div>
    </div>
  );
}

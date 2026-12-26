/**
 * 自营订单 · 以销定采弹窗
 * 选商品填采购交货数量 + 是否允许直发 → 生成采购单（CG-），
 * 由管理后台在「采购 → 采购单处理 → 分发」确定供货方、采购价与去向行后生成采购履约单。
 * 采购交货数量 = 采购后要交货给客户的数量（不支持采购后只发部分），必须 ≤ 订单待安排数量。
 */
import { useState } from 'react';
import Button from '../common/Button';
import { ZoomImage } from '../common/ZoomImage';
import { teaProducts } from '../../data/teaProducts';
import { specOfProduct, productDisplayName } from '../../utils/productSpec';
import { useInventoryStore } from '../../stores/inventoryStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import type { SelfLedger } from '../../utils/selfLedger';
import type { ExternalOrder } from '../../types';

export default function SelfDemandDialog({
  order, ledger, onClose, onDone,
}: {
  order: ExternalOrder;
  ledger: SelfLedger;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const inv = useInventoryStore.getState();
  const [qty, setQty] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const l of ledger.lines) if (l.allocatable > 0) init[l.productId] = String(l.allocatable);
    return init;
  });
  const [allowDirect, setAllowDirect] = useState(true);
  const [expectedDate, setExpectedDate] = useState('');
  const [notice, setNotice] = useState('');

  const rows = ledger.lines.filter((l) => l.ordered > 0 || l.allocatable > 0);
  /** 仓库可用：自有仓（独立仓 / 门店仓）+ 合作仓（接受寄存）+ 外部仓的可用库存合计 */
  const totalAvailableOf = (productId: string) => inv.warehouses
    .filter((w) => w.enabled && (
      w.category === 'independent' || w.category === 'store' || w.category === 'external'
      || (w.category === 'partner' && (w.acceptsConsignment ?? true))
    ))
    .reduce((s, w) => s + inv.availableOf(productId, w.id), 0);

  const submit = () => {
    const lines = ledger.lines
      .map((l) => ({ line: l, value: Number(qty[l.productId] ?? 0) || 0 }))
      .filter((x) => x.value > 0);
    if (lines.length === 0) { setNotice('请填写采购交货数量（留空表示该商品暂不采购）'); return; }
    for (const { line, value } of lines) {
      if (value > line.allocatable) {
        setNotice(`「${productDisplayName(line.productName, line.productId)}」采购交货数量（${value}）不能超过待安排数量（${line.allocatable}）`);
        return;
      }
    }
    /* 统一拆单：以销定采一经发起即拆出新的销售履约单（采购中）；剩余继续留在原单（待处理），原单保留原编号 */
    const flow = useOrderFlowStore.getState();
    const split = flow.splitSelfFulfillment(
      order.id,
      lines.map(({ line, value }) => ({ productId: line.productId, qty: value })),
      { action: '发起以销定采（拆单）', stayNote: '待处理 · 剩余保留原单' },
    );
    if (!split.ok || !split.targetId || !split.targetCode) { setNotice(split.msg || '拆单失败'); return; }
    const targetCode = split.targetCode;
    const targetOrder = useOrderFlowStore.getState().orders.find((o) => o.id === split.targetId) ?? order;
    const app = usePurchaseStore.getState().createApplication({
      source: 'shortage',
      kind: 'sales',
      allowDirect,
      orderId: targetOrder.id,
      orderCode: targetCode,
      expectedDate: expectedDate || undefined,
      applicant: '自营运营',
      items: lines.map(({ line, value }) => ({
        productId: line.productId,
        productName: line.productName,
        spec: targetOrder.items.find((x) => x.productId === line.productId)?.spec,
        qty: value,
        destination: allowDirect ? 'customer' as const : 'own_warehouse' as const,
      })),
      remark: `以销定采 · ${targetCode} · ${allowDirect ? '允许直发客户' : '仅入库采购'}`,
    });
    useOrderFlowStore.getState().noteSelfAction(
      targetOrder.id,
      '以销定采 · 进入采购中',
      `采购单 ${app.code} · ${lines.map(({ line, value }) => `${productDisplayName(line.productName, line.productId)}×${value}`).join('、')} · ${allowDirect ? '允许直发' : '仅入库采购'} → 销售履约单 ${targetCode} 进入采购中`,
    );
    onDone(`已生成采购单 ${app.code}；销售履约单 ${targetCode} 进入「采购中」，剩余保留原履约单 ${order.code}。请到「采购单处理」分发采购履约单`);
  };

  const total = ledger.lines.reduce((s, l) => s + (Number(qty[l.productId] ?? 0) || 0), 0);

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 1000, maxWidth: '96vw', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>以销定采 · {order.code}</div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
          填写需要采购的商品的<strong>采购交货数量</strong>（采购后要交货给客户的数量，不支持采购后只发部分；不得超过订单待安排数量），提交后生成<strong>采购单</strong>。
          供货方、采购价与去向行（直发客户 / 入自有仓 / 入外部仓 / 寄存合作仓）由管理后台采购在「采购单处理 → 分发」时确定。留空的商品不处理，可在下次继续发起。
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-4)', alignItems: 'flex-end', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div>
            <label className="drawer-label">是否允许直发客户</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', height: 32 }}>
              <select
                className="filter-select"
                value={allowDirect ? 'yes' : 'no'}
                onChange={(e) => setAllowDirect(e.target.value === 'yes')}
                style={{ minWidth: 190 }}
              >
                <option value="yes">允许（可直发客户或入库）</option>
                <option value="no">不允许（只能采购入库）</option>
              </select>
            </div>
          </div>
          <div>
            <label className="drawer-label">需求到货时间</label>
            <input className="filter-input" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} style={{ width: 180 }} />
          </div>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
            订单待安排 {ledger.allocatable} 件 · 待出库 {ledger.pendingOutbound} 件 · 采购中 {ledger.purchasing} 件
          </span>
        </div>

        <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
          <thead>
            <tr>
              <th style={{ width: 44 }}>序号</th><th style={{ width: 56 }}>图片</th><th>商品名称</th><th>规格</th><th>数量</th><th>待安排</th><th>待出库</th><th>采购中</th><th>仓库可用</th><th style={{ width: 120 }}>采购交货数量</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l, i) => {
              const prod = teaProducts.find((x) => x.id === l.productId) ?? teaProducts.find((x) => x.name === l.productName);
              const img = prod?.mainImages?.[0];
              const avail = totalAvailableOf(l.productId);
              return (
                <tr key={l.productId}>
                  <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                  <td>{img
                    ? <ZoomImage src={img} alt={productDisplayName(l.productName, l.productId)} size={25} />
                    : <span title="无图" style={{ display: 'inline-block', width: 25, height: 25, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                  </td>
                  <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, l.productId)}</td>
                  <td style={{ fontSize: 'var(--text-sm)' }}>{specOfProduct(l.productId, order.items.find((x) => x.productId === l.productId)?.spec)}</td>
                  <td className="mono">{l.ordered}</td>
                  <td className="mono" style={{ fontWeight: 500 }}>{l.allocatable}</td>
                  <td className="mono" style={{ color: l.pendingOutbound > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>{l.pendingOutbound}</td>
                  <td className="mono" style={{ color: l.purchasing > 0 ? '#0F64B5' : 'var(--color-neutral-400)' }}>{l.purchasing}</td>
                  <td className="mono" style={{ color: avail > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{avail}</td>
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
              <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--color-neutral-400)', padding: 'var(--space-3)' }}>订单商品已全部发货或已安排</td></tr>
            )}
          </tbody>
        </table>

        {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
          <span style={{ marginRight: 'auto', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>
            本次采购交货合计 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>{total}</strong> 件
          </span>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button onClick={submit}>生成采购单</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * 自营订单 · 以销定采弹窗
 * 选商品填采购数量 + 是否允许直发 → 生成采购申请（CGSQ-），
 * 由管理后台在「采购 → 采购管理 → 采购申请」确定供货方、采购价与直发/入库数量后生成采购单。
 */
import { useState } from 'react';
import Button from '../common/Button';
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

  const submit = () => {
    const lines = ledger.lines
      .map((l) => ({ line: l, value: Number(qty[l.productId] ?? 0) || 0 }))
      .filter((x) => x.value > 0);
    if (lines.length === 0) { setNotice('请填写采购数量（留空表示该商品暂不采购）'); return; }
    for (const { line, value } of lines) {
      if (value > line.allocatable) { setNotice(`「${productDisplayName(line.productName, line.productId)}」超出可安排数量（${line.allocatable}）`); return; }
    }
    const app = usePurchaseStore.getState().createApplication({
      source: 'shortage',
      kind: 'sales',
      allowDirect,
      orderId: order.id,
      orderCode: order.code,
      expectedDate: expectedDate || undefined,
      applicant: '自营运营',
      items: lines.map(({ line, value }) => ({
        productId: line.productId,
        productName: line.productName,
        spec: order.items.find((x) => x.productId === line.productId)?.spec,
        qty: value,
        destination: allowDirect ? 'customer' as const : 'own_warehouse' as const,
      })),
      remark: `以销定采 · ${order.code} · ${allowDirect ? '允许直发客户' : '仅入库采购'}`,
    });
    useOrderFlowStore.getState().noteSelfAction(
      order.id,
      '发起以销定采',
      `${app.code} · ${lines.map(({ line, value }) => `${productDisplayName(line.productName, line.productId)}×${value}`).join('、')} · ${allowDirect ? '允许直发' : '仅入库采购'} → 待采购生成采购单`,
    );
    onDone(`已生成采购申请 ${app.code}，请到「采购 → 采购管理 → 采购申请」生成采购单`);
  };

  const total = ledger.lines.reduce((s, l) => s + (Number(qty[l.productId] ?? 0) || 0), 0);

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 880, maxWidth: '96vw', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>以销定采 · {order.code}</div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
          填写需要采购的商品与数量，提交后生成<strong>采购申请</strong>；供货方、采购价、实际采购数量与「直发 / 入库」数量由管理后台采购在生成采购单时确定。
          留空的商品不处理，可在下次继续发起。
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
                <option value="no">不允许（只能入库采购）</option>
              </select>
            </div>
          </div>
          <div>
            <label className="drawer-label">需求到货时间</label>
            <input className="filter-input" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} style={{ width: 180 }} />
          </div>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
            订单可安排 {ledger.allocatable} 件 · 待出库 {ledger.pendingOutbound} 件 · 采购中 {ledger.purchasing} 件
          </span>
        </div>

        <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
          <thead>
            <tr>
              <th>商品</th><th>规格</th><th>订单数量</th><th>已发货</th><th>待出库</th><th>采购中</th><th>可安排</th><th>自有仓可用</th><th style={{ width: 110 }}>采购数量</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.productId}>
                <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, l.productId)}</td>
                <td style={{ fontSize: 'var(--text-sm)' }}>{specOfProduct(l.productId, order.items.find((x) => x.productId === l.productId)?.spec)}</td>
                <td className="mono">{l.ordered}</td>
                <td className="mono" style={{ color: l.shipped > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{l.shipped}</td>
                <td className="mono" style={{ color: l.pendingOutbound > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>{l.pendingOutbound}</td>
                <td className="mono" style={{ color: l.purchasing > 0 ? '#0F64B5' : 'var(--color-neutral-400)' }}>{l.purchasing}</td>
                <td className="mono" style={{ fontWeight: 500 }}>{l.allocatable}</td>
                <td className="mono" style={{ color: inv.ownAvailableOf(l.productId) > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{inv.ownAvailableOf(l.productId)}</td>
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
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--color-neutral-400)', padding: 'var(--space-3)' }}>订单商品已全部发货或已安排</td></tr>
            )}
          </tbody>
        </table>

        {notice && <div style={{ padding: '8px 12px', background: '#FDECEA', color: '#C13A54', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{notice}</div>}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
          <span style={{ marginRight: 'auto', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>
            本次采购合计 <strong className="mono" style={{ color: 'var(--color-module-current-base)' }}>{total}</strong> 件
          </span>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button onClick={submit}>生成采购申请</Button>
        </div>
      </div>
    </div>
  );
}

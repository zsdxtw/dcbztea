/** 自营工作台版退回弹窗：可退数量 = 订单数量 − 已发货数量；整单退回后订单回到平台待分发 */
import { useState } from 'react';
import Button from '../common/Button';
import { ZoomImage } from '../common/ZoomImage';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { packagesOf } from '../../utils/shipmentProgress';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import { productDisplayName, specOfProductName } from '../../utils/productSpec';
import { teaProducts } from '../../data/teaProducts';
import type { ExternalOrder } from '../../types';

export default function SelfBackOrderDialog({ order, onClose, onDone }: {
  order: ExternalOrder;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const label = fulfillmentNoOf(order.code, order.parentCode);
  const pkgs = packagesOf(order, purchaseDocs.filter((d) => d.childOrderCode === order.code || d.childOrderId === order.id));
  const shippedOf = (name: string) => pkgs.reduce((s, p) => s + p.items.filter((x) => x.productName === name).reduce((a, x) => a + x.qty, 0), 0);
  const lines = order.items.map((it) => {
    const shipped = shippedOf(it.productName);
    return { ...it, shipped, remain: Math.max(0, it.quantity - shipped) };
  });
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.productName, String(l.remain)])));
  const [err, setErr] = useState('');
  const shippedTotal = lines.reduce((s, l) => s + l.shipped, 0);
  const remainTotal = lines.reduce((s, l) => s + l.remain, 0);

  const submit = () => {
    const parts = lines
      .map((l) => ({ productName: l.productName, quantity: Number(qty[l.productName]) || 0 }))
      .filter((p) => p.quantity > 0);
    if (parts.length === 0) { setErr('请填写要退回的商品数量'); return; }
    const res = useOrderFlowStore.getState().splitBackOrder(order.id, parts, { source: 'partner' });
    if (!res.ok) { setErr(res.msg); return; }
    onDone(res.msg);
    onClose();
  };

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 780, maxWidth: '94vw' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 8 }}>退回订单 · {label}</div>
        <div style={{ fontSize: 13, color: 'var(--color-neutral-600)', lineHeight: 1.8, marginBottom: 16 }}>
          可退回数量 = 订单数量 − <strong>已发货数量</strong>（已发货部分不可退回）。
          {shippedTotal > 0
            ? <>退回的未发部分将<strong>生成新的履约单</strong>，剩余（已发）部分沿用原履约单编号 <strong className="mono">{label}</strong>。</>
            : <>退回整单后订单进入平台<strong>待分发</strong>，原履约单编号不变；也可只退回部分商品，退走部分生成新履约单。</>}
        </div>
        <table className="detail-inline-table">
          <thead><tr><th style={{ width: 44 }}>序号</th><th style={{ width: 56 }}>图片</th><th>商品名称</th><th>规格</th><th>数量</th><th>已发</th><th>可退</th><th>退回数量</th></tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const prod = teaProducts.find((x) => x.id === l.productId) ?? teaProducts.find((x) => x.name === l.productName);
              const img = prod?.mainImages?.[0];
              return (
                <tr key={l.productName}>
                  <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                  <td>{img
                    ? <ZoomImage src={img} alt={productDisplayName(l.productName, l.productId)} size={25} />
                    : <span title="无图" style={{ display: 'inline-block', width: 25, height: 25, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                  </td>
                  <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, l.productId)}</td>
                  <td>{specOfProductName(l.productName, l.spec)}</td>
                  <td className="mono">{l.quantity}</td>
                  <td className="mono" style={{ color: l.shipped > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{l.shipped}</td>
                  <td className="mono" style={{ color: l.remain > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>{l.remain}</td>
                  <td>
                    <input
                      className="filter-input mono" type="number" min={0} max={l.remain} disabled={l.remain <= 0}
                      placeholder={l.remain > 0 ? String(l.remain) : '—'}
                      value={qty[l.productName] ?? ''}
                      onChange={(e) => { setQty((f) => ({ ...f, [l.productName]: e.target.value })); setErr(''); }}
                      style={{ width: 90 }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--color-neutral-400)' }}>
          可退合计 {remainTotal} 件{shippedTotal > 0 ? ` · 已发货 ${shippedTotal} 件不可退` : ''}
        </div>
        {err && <div style={{ marginTop: 10, fontSize: 13, color: '#C62828' }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          <Button onClick={submit} disabled={remainTotal <= 0}>确认退回</Button>
        </div>
      </div>
    </div>
  );
}

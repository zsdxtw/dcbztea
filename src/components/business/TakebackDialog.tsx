import { useEffect, useMemo, useState } from 'react';
import { productDisplayName, specOfProduct } from '../../utils/productSpec';
import Button from '../common/Button';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { packagesOf } from '../../utils/shipmentProgress';
import type { ExternalOrder } from '../../types';

/**
 * 履约单取回弹窗（履约单履约 / 履约单分发共用）
 * 可转出数量 = 订单数量 − 已发货数量（已发部分不可取回）。
 * 默认整体（取回全部未发）→ 点「部分取回」后可编辑数量：
 * 取回部分生成新履约单，剩余部分沿用原履约单编号；零发货时原编号整体回到分发-待处理。
 */
export default function TakebackDialog({ order, onClose, onDone }: {
  order: ExternalOrder | null;
  onClose: () => void;
  /** 取回成功回调（用于页面顶部提示） */
  onDone?: (msg: string) => void;
}) {
  const [partial, setPartial] = useState(false);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const purchaseDocs = usePurchaseStore((s) => s.docs);

  /** 该履约单的发货单（含合成发货单），按商品汇总已发数量 */
  const shippedOf = useMemo(() => {
    if (!order) return () => 0;
    const pkgs = packagesOf(order, purchaseDocs.filter((d) => d.childOrderCode === order.code
      || (d.motherCode === order.code && (!d.childOrderCode || d.childOrderCode === '—'))));
    return (productName: string) => pkgs
      .reduce((s, p) => s + p.items.filter((x) => x.productName === productName).reduce((a, x) => a + x.qty, 0), 0);
  }, [order, purchaseDocs]);

  useEffect(() => {
    if (order) {
      setPartial(false);
      setQty(Object.fromEntries(order.items.map((it) => [it.productName, String(Math.max(0, it.quantity - shippedOf(it.productName)))])));
      setMsg('');
    }
  }, [order, shippedOf]);

  if (!order) return null;

  const shippedTotal = order.items.reduce((s, it) => s + shippedOf(it.productName), 0);
  const remainTotal = order.items.reduce((s, it) => s + Math.max(0, it.quantity - shippedOf(it.productName)), 0);

  const submit = (all: boolean) => {
    const parts = all
      ? undefined
      : order.items
        .map((it) => ({ productName: it.productName, quantity: Number(qty[it.productName]) || 0 }))
        .filter((p) => p.quantity > 0);
    const res = useOrderFlowStore.getState().recallPendingOrder(order.id, parts);
    if (res.ok) {
      onDone?.(res.msg);
      onClose();
    } else {
      setMsg(res.msg);
    }
  };

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" style={{ width: 700, height: '74vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>取回订单 · {order.code}</div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.7, marginBottom: 'var(--space-4)' }}>
          从 <strong>{order.path === 'self' ? '自营' : (order.partnerName ?? '合作商')}</strong> 取回，取回后进入履约单分发。
          <br />可取回数量 = 订单数量 − <strong>已发货数量</strong>（已发货部分不参与取回）。
          {shippedTotal > 0
            ? <>取回未发部分将<strong>生成新的履约单</strong>，剩余（已发）部分沿用原履约单编号 <strong className="mono">{order.code}</strong>。</>
            : <>整体取回时履约单编号不变；部分取回时<strong>剩余部分沿用原编号 {order.code}</strong>，取回部分按规则生成新履约单。</>}
        </div>
        <table className="detail-inline-table">
          <thead><tr><th>商品名称</th><th>规格</th><th>订单数量</th><th>已发货</th><th>可取回</th><th>取回数量</th></tr></thead>
          <tbody>
            {order.items.map((it) => {
              const shipped = shippedOf(it.productName);
              const remain = Math.max(0, it.quantity - shipped);
              return (
                <tr key={it.productName}>
                  <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                  <td>{specOfProduct(it.productId, it.spec)}</td>
                  <td className="mono">{it.quantity}</td>
                  <td className="mono" style={{ color: shipped > 0 ? '#01795D' : 'var(--color-neutral-400)' }}>{shipped}</td>
                  <td className="mono" style={{ color: remain > 0 ? '#B26A00' : 'var(--color-neutral-400)' }}>{remain}</td>
                  <td>
                    <input
                      className="filter-input mono"
                      type="number"
                      min={0}
                      max={remain}
                      disabled={!partial || remain <= 0}
                      placeholder={remain > 0 ? String(remain) : '—'}
                      value={qty[it.productName] ?? ''}
                      onChange={(e) => setQty((prev) => ({ ...prev, [it.productName]: e.target.value }))}
                      style={{ width: 96, height: 30, background: partial && remain > 0 ? undefined : 'var(--color-neutral-50)', color: partial && remain > 0 ? undefined : 'var(--color-neutral-400)', cursor: partial && remain > 0 ? undefined : 'not-allowed' }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
          可取回合计 {remainTotal} 件{shippedTotal > 0 ? ` · 已发货 ${shippedTotal} 件不可取回` : ''}
        </div>
        {msg && (
          <div style={{ marginTop: 'var(--space-3)', padding: '8px 12px', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', background: '#FFF3E0', color: '#B26A00' }}>{msg}</div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-5)' }}>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          <Button onClick={() => submit(true)} disabled={remainTotal <= 0}>{shippedTotal > 0 ? '取回全部未发' : '整体取回'}</Button>
          {partial ? (
            <Button
              style={{ background: 'var(--color-module-current-secondary)', borderColor: 'var(--color-module-current-secondary)', color: '#fff' }}
              onClick={() => submit(false)}
            >确认部分取回</Button>
          ) : (
            <Button
              style={{ background: 'var(--color-module-current-secondary)', borderColor: 'var(--color-module-current-secondary)', color: '#fff' }}
              onClick={() => setPartial(true)}
              disabled={remainTotal <= 0}
            >部分取回</Button>
          )}
        </div>
      </div>
    </div>
  );
}

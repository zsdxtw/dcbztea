/**
 * 发起销售退货弹窗（管理后台专属）
 * 仅允许选择「已发货及之后（运输中 / 已妥投 / 已确收）」的履约单——未发货的走取消订单；
 * 支持部分商品 / 部分数量退货（校验剩余可退数量），提交后按履约主体自动推送至合作商工作台或自营履约。
 */
import { useEffect, useMemo, useState } from 'react';
import { productDisplayName, specOfProduct } from '../../utils/productSpec';
import Button from '../common/Button';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { useReturnStore } from '../../stores/returnStore';
import { fulfillStateOf, type FulfillState } from '../../utils/salesOrderFamily';
import type { ExternalOrder, PartnerReturn } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;
/** 可发起退货的履约状态：已发货及之后（待接单 / 已接单未发货走取消订单） */
const RETURNABLE_STATES: readonly FulfillState[] = ['运输中', '已妥投', '已确收'];

const isReturnable = (o: ExternalOrder) => RETURNABLE_STATES.includes(fulfillStateOf(o) as FulfillState);

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated?: (ret: PartnerReturn) => void;
  /** 可选预选履约单 id（外部带单进入时使用） */
  initialOrderId?: string;
}

export default function SalesReturnCreateDialog({ open, onClose, onCreated, initialOrderId }: Props) {
  const orders = useOrderFlowStore((s) => s.orders);
  const returns = useReturnStore((s) => s.returns);
  const addReturn = useReturnStore((s) => s.addReturn);

  const [search, setSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [qtyMap, setQtyMap] = useState<Record<number, number>>({});
  const [solution, setSolution] = useState<'refund' | 'exchange'>('refund');
  /** 退款金额人工调整值（空串 = 按商品小计自动计算） */
  const [refundOverride, setRefundOverride] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  /** 可发起退货的履约单元：已发货及之后、未取消（已拆分的母销售单不是履约单元，按子履约单逐张展示） */
  const eligibleOrders = useMemo(() => {
    const rootHasChild = new Set(orders.filter((o) => o.parentCode).map((o) => o.parentCode!));
    return orders
      .filter((o) => Boolean(o.parentCode) || !rootHasChild.has(o.code))
      .filter(isReturnable)
      .sort((a, b) => b.entryTime.localeCompare(a.entryTime));
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const kw = search.trim();
    if (!kw) return eligibleOrders;
    return eligibleOrders.filter((o) =>
      o.code.includes(kw) || (o.parentCode ?? '').includes(kw) || o.customerName.includes(kw)
      || (o.partnerName ?? '').includes(kw),
    );
  }, [eligibleOrders, search]);

  const selectedOrder: ExternalOrder | undefined = useMemo(
    () => eligibleOrders.find((o) => o.id === selectedOrderId),
    [eligibleOrders, selectedOrderId],
  );

  /** 所选履约单各商品的历史已退数量（已拒绝的退货单不计），用于剩余可退校验 */
  const returnedQtyByItem = useMemo(() => {
    const map = new Map<string, number>();
    if (!selectedOrder) return map;
    returns
      .filter((r) => r.status !== 'rejected' && (r.sourceOrderId === selectedOrder.id || r.sourceOrderCode === selectedOrder.code))
      .forEach((r) => {
        r.items.forEach((it) => {
          const key = it.productId || it.productName;
          map.set(key, (map.get(key) ?? 0) + it.quantity);
        });
      });
    return map;
  }, [selectedOrder, returns]);

  const resetSelection = () => {
    setSelectedOrderId('');
    setQtyMap({});
    setRefundOverride('');
    setContactName('');
    setContactPhone('');
  };

  const selectOrder = (o: ExternalOrder) => {
    setSelectedOrderId(o.id);
    setQtyMap({});
    setRefundOverride('');
    setContactName(o.receiver);
    setContactPhone(o.receiverPhone);
    setErr('');
  };

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setReason('');
    setSolution('refund');
    setErr('');
    const preset = initialOrderId ? eligibleOrders.find((o) => o.id === initialOrderId) : undefined;
    if (preset) selectOrder(preset);
    else resetSelection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialOrderId]);

  if (!open) return null;

  const returnedOf = (it: ExternalOrder['items'][number]) => returnedQtyByItem.get(it.productId) ?? returnedQtyByItem.get(it.productName) ?? 0;
  const remainOf = (it: ExternalOrder['items'][number]) => Math.max(0, it.quantity - returnedOf(it));

  const fillAll = () => {
    if (!selectedOrder) return;
    const next: Record<number, number> = {};
    selectedOrder.items.forEach((it, idx) => {
      const rem = remainOf(it);
      if (rem > 0) next[idx] = rem;
    });
    setQtyMap(next);
    setRefundOverride('');
    setErr('');
  };

  const chosenItems = selectedOrder
    ? selectedOrder.items
        .map((it, idx) => ({ it, qty: qtyMap[idx] ?? 0, remain: remainOf(it) }))
        .filter((x) => x.qty > 0)
    : [];

  const autoAmount = chosenItems.reduce((s, x) => s + x.it.price * x.qty, 0);
  const overridden = refundOverride.trim() !== '';
  const finalAmount = overridden ? Number(refundOverride) : autoAmount;

  const submit = () => {
    if (!selectedOrder) { setErr('请先选择需要退货的销售履约单'); return; }
    if (chosenItems.length === 0) { setErr('请至少为一种商品填写退货数量'); return; }
    for (const x of chosenItems) {
      if (!Number.isInteger(x.qty) || x.qty < 1 || x.qty > x.remain) {
        setErr(`「${productDisplayName(x.it.productName, x.it.productId)}」退货数量需在 1 ~ ${x.remain} 之间`);
        return;
      }
    }
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) { setErr('请填写有效的金额'); return; }
    if (solution === 'refund' && overridden && finalAmount > autoAmount) { setErr('退款金额不能超过退货商品小计'); return; }
    if (!reason.trim()) { setErr('请填写退货原因'); return; }

    const isSelf = selectedOrder.path === 'self';
    const created = addReturn({
      handlerType: isSelf ? 'self' : 'partner',
      supplierId: isSelf ? 'self' : (selectedOrder.partnerId ?? ''),
      supplierName: isSelf ? '淡茶半盏（自营）' : (selectedOrder.partnerName ?? '—'),
      sourceOrderId: selectedOrder.id,
      sourceOrderCode: selectedOrder.code,
      customerName: selectedOrder.customerName,
      customerContact: contactName.trim() ? { name: contactName.trim(), phone: contactPhone.trim() } : undefined,
      reason: reason.trim(),
      solution,
      refundAmount: finalAmount,
      items: chosenItems.map(({ it, qty }) => ({
        productId: it.productId,
        productName: it.productName,
        spec: it.spec,
        price: it.price,
        quantity: qty,
        orderQty: it.quantity,
      })),
    });
    onCreated?.(created);
    onClose();
  };

  const handlerLabel = (o: ExternalOrder) => (o.path === 'self' ? '自营履约' : (o.partnerName ?? '—'));

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div
        className="category-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 920, maxWidth: '94vw', height: '88vh', maxHeight: 'calc(100vh - 48px)', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        {/* 标题栏（对齐新建销售单弹窗） */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: '1px solid var(--color-border-primary)', flexShrink: 0 }}>
          <div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)' }}>发起销售退货</div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>
              仅支持已发货及之后的履约单（未发货请走取消订单）；提交后按履约主体自动推送至合作商工作台或自营工作台
            </div>
          </div>
          <button className="drawer-close" onClick={onClose} aria-label="关闭">×</button>
        </div>

        {/* 主体 */}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 24px', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {/* 1. 选择履约单 */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <label className="drawer-label">1. 选择销售履约单 *</label>
              <input
                className="filter-input"
                placeholder="搜索履约单号、母单号、客户、履约主体..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: 280, height: 30, fontSize: 'var(--text-xs)' }}
              />
            </div>
            <div style={{ maxHeight: 176, overflowY: 'auto', border: '1px solid var(--color-border-primary)', borderRadius: 'var(--radius-md)' }}>
              <table className="detail-inline-table" style={{ margin: 0 }}>
                <thead>
                  <tr>
                    <th style={{ width: 34 }} />
                    <th>履约单号</th>
                    <th>客户</th>
                    <th>履约主体（推送目标）</th>
                    <th>履约状态</th>
                    <th style={{ textAlign: 'right' }}>金额</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((o) => {
                    const active = o.id === selectedOrderId;
                    const isSelf = o.path === 'self';
                    return (
                      <tr
                        key={o.id}
                        onClick={() => selectOrder(o)}
                        style={{ cursor: 'pointer', background: active ? 'var(--color-module-current-lightest)' : undefined }}
                      >
                        <td><input type="radio" name="return-order" checked={active} onChange={() => selectOrder(o)} onClick={(e) => e.stopPropagation()} /></td>
                        <td className="mono" style={{ fontWeight: active ? 'var(--font-semibold)' : undefined, whiteSpace: 'nowrap' }}>{o.code}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{o.customerName}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <span style={{ fontSize: 'var(--text-xs)', padding: '1px 6px', borderRadius: 'var(--radius-sm)', background: isSelf ? '#FFF8E1' : '#E3F2FD', color: isSelf ? '#B26A00' : '#0F64B5', marginRight: 6 }}>
                            {isSelf ? '自营' : '合作商'}
                          </span>
                          {isSelf ? '淡茶半盏（自营）' : (o.partnerName ?? '—')}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{fulfillStateOf(o)}</td>
                        <td className="mono" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{money(o.totalAmount)}</td>
                      </tr>
                    );
                  })}
                  {filteredOrders.length === 0 && (
                    <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--color-neutral-400)', padding: '20px 0' }}>暂无可退货的已发货履约单</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. 选择退货商品（支持部分退货） */}
          {selectedOrder && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <label className="drawer-label">2. 选择退货商品与数量（支持部分退货） *</label>
                <Button size="sm" variant="ghost" onClick={fillAll}>一键全退</Button>
              </div>
              <table className="detail-inline-table" style={{ margin: 0 }}>
                <thead>
                  <tr>
                    <th>商品名称</th>
                    <th>规格</th>
                    <th style={{ textAlign: 'right' }}>成交单价</th>
                    <th style={{ textAlign: 'right' }}>原单数量</th>
                    <th style={{ textAlign: 'right' }}>已退数量</th>
                    <th style={{ textAlign: 'right', width: 130 }}>本次退货数量</th>
                    <th style={{ textAlign: 'right' }}>退货小计</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedOrder.items.map((it, idx) => {
                    const returned = returnedOf(it);
                    const rem = Math.max(0, it.quantity - returned);
                    const q = qtyMap[idx] ?? 0;
                    return (
                      <tr key={idx}>
                        <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                        <td>{specOfProduct(it.productId, it.spec)}</td>
                        <td className="mono" style={{ textAlign: 'right' }}>{money(it.price)}</td>
                        <td className="mono" style={{ textAlign: 'right' }}>{it.quantity}</td>
                        <td className="mono" style={{ textAlign: 'right', color: returned > 0 ? '#E65100' : 'var(--color-neutral-400)' }}>{returned}</td>
                        <td style={{ textAlign: 'right' }}>
                          <input
                            type="number"
                            className="filter-input mono"
                            min={0}
                            max={rem}
                            disabled={rem === 0}
                            value={q === 0 ? '' : q}
                            placeholder={rem === 0 ? '无可退' : `0~${rem}`}
                            onChange={(e) => {
                              const raw = e.target.value === '' ? 0 : Math.floor(Number(e.target.value) || 0);
                              const v = Math.min(rem, Math.max(0, raw));
                              setQtyMap((m) => ({ ...m, [idx]: v }));
                              setRefundOverride('');
                              setErr('');
                            }}
                            style={{ width: 92, minWidth: 0, height: 28, textAlign: 'right' }}
                          />
                        </td>
                        <td className="mono" style={{ textAlign: 'right', fontWeight: q > 0 ? 'var(--font-semibold)' : undefined, color: q > 0 ? '#CB405D' : 'var(--color-neutral-400)' }}>
                          {q > 0 ? money(it.price * q) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* 3. 处理方案、金额、联系人与原因 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 'var(--space-3)' }}>
            <div>
              <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>处理方案 *</label>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                {([['refund', '退款', '收货质检后冲减应收 / 退回钱包'], ['exchange', '换货', '收货质检后由履约方补发']] as const).map(([k, label, desc]) => (
                  <label key={k} style={{ flex: 1, display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px', borderRadius: 'var(--radius-md)', cursor: 'pointer', border: `1px solid ${solution === k ? 'var(--color-module-current-base)' : 'var(--color-neutral-200)'}`, background: solution === k ? 'var(--color-module-current-lightest)' : 'transparent' }}>
                    <input type="radio" name="admin-ret-solution" checked={solution === k} onChange={() => { setSolution(k); setErr(''); }} style={{ marginTop: 3 }} />
                    <span>
                      <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)' }}>{label}</span>
                      <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>{desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>
                {solution === 'refund' ? '退款金额（元，默认按商品小计，可协商下调）' : '换货商品货值（元）'}
              </label>
              <input
                className="filter-input mono"
                type="number"
                min={0}
                disabled={solution === 'exchange'}
                value={solution === 'refund' ? (overridden ? refundOverride : String(autoAmount || '')) : String(autoAmount || '')}
                placeholder={autoAmount > 0 ? String(autoAmount) : '请先填写退货数量'}
                onChange={(e) => { setRefundOverride(e.target.value); setErr(''); }}
                style={{ width: '100%' }}
              />
            </div>
            <div>
              <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>客户联系人（供履约方联系客户寄回）</label>
              <input className="filter-input" style={{ width: '100%' }} placeholder="默认取原单收货人" value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </div>
            <div>
              <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>客户联系电话</label>
              <input className="filter-input mono" style={{ width: '100%' }} placeholder="默认取原单收货人电话" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="drawer-label" style={{ display: 'block', marginBottom: 6 }}>退货原因 *</label>
            <textarea
              className="filter-input"
              style={{ width: '100%', minHeight: 64, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.7 }}
              placeholder="请填写客户反馈的退货原因、破损 / 口味 / 临期说明等..."
              value={reason}
              onChange={(e) => { setReason(e.target.value); setErr(''); }}
            />
          </div>
        </div>

        {/* 底部操作栏 */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', padding: '14px 24px', borderTop: '1px solid var(--color-border-primary)', flexShrink: 0, background: 'var(--color-bg-secondary)' }}>
          <div style={{ fontSize: 'var(--text-sm)' }}>
            {err
              ? <span style={{ color: '#C62828' }}>{err}</span>
              : selectedOrder
                ? <span style={{ color: 'var(--color-neutral-500)' }}>
                    已选 <strong>{chosenItems.length}</strong> 种商品 · {solution === 'refund' ? '退款' : '货值'} <strong className="mono" style={{ color: '#CB405D' }}>{money(Number.isFinite(finalAmount) ? finalAmount : 0)}</strong>
                    {' · '}将推送至 <strong>{handlerLabel(selectedOrder)}</strong>
                  </span>
                : <span style={{ color: 'var(--color-neutral-400)' }}>请选择已发货履约单并填写退货数量</span>}
          </div>
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexShrink: 0 }}>
            <Button variant="ghost" onClick={onClose}>关闭</Button>
            <Button onClick={submit}>发起退货并推送</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

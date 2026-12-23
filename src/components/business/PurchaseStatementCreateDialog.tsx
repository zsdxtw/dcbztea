/**
 * 生成采购结算单弹窗（采购 → 采购结算「生成采购结算单」）
 * 样式参照新建销售单弹窗（通栏标题栏 + 可滚动内容区 + 底部操作栏）。
 * 内容 = 勾选同一合作商的采购单生成采购结算单；金额 = 已确认应付，自动带入这些采购单的已预付。
 */
import { useMemo, useState } from 'react';
import Button from '../common/Button';
import Card from '../common/Card';
import { usePurchaseStore, prepaidOf, paymentTermsLabel } from '../../stores/purchaseStore';
import { useSettlementStore, purchaseStatementOfPo } from '../../stores/settlementStore';
import { useSupplierStore } from '../../stores/supplierStore';
import type { PurchaseDoc } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

export default function PurchaseStatementCreateDialog({ open, onClose, scopePoIds }: { open: boolean; onClose: () => void; scopePoIds?: Set<string> }) {
  const allPoDocs = usePurchaseStore((s) => s.docs);
  const poDocs = useMemo(
    () => (scopePoIds ? allPoDocs.filter((d) => scopePoIds.has(d.id)) : allPoDocs),
    [allPoDocs, scopePoIds],
  );
  const purchaseStatements = useSettlementStore((s) => s.purchaseStatements);
  const suppliers = useSupplierStore((s) => s.suppliers);
  const store = useSettlementStore;
  const [msg, setMsg] = useState('');
  const [genSupplier, setGenSupplier] = useState('');
  const [genPeriod, setGenPeriod] = useState('');
  const [genPicked, setGenPicked] = useState<Set<string>>(new Set());

  const hasTerminal = (supplierId: string) => !!suppliers.find((s) => s.id === supplierId)?.terminal?.enabled;

  /** 生成候选：所选合作商下、已到应付确认点、且未纳入任何结算单的采购单 */
  const eligible = (d: PurchaseDoc) => {
    if (purchaseStatementOfPo(purchaseStatements, d.id)) return false;
    if (d.confirmStatus === 'cancelled' || d.confirmStatus === 'rejected' || d.confirmStatus === 'pending') return false;
    /* 仅发货单已全部确认应付（待对账）的采购单可纳入；预付款直接挂采购单，不经结算单 */
    return d.settleStatus === 'pending_reconcile' && (d.payableAmount ?? 0) > 0;
  };
  const candidates = useMemo(() => {
    if (!genSupplier) return [] as PurchaseDoc[];
    return poDocs.filter((d) => d.supplierId === genSupplier && eligible(d));
  }, [genSupplier, poDocs, purchaseStatements]);

  const genAmount = candidates.filter((d) => genPicked.has(d.id)).reduce((s, d) => s + (d.payableAmount ?? d.amount), 0);
  const genPrepaid = candidates.filter((d) => genPicked.has(d.id)).reduce((s, d) => s + prepaidOf(d), 0);
  const genSupplierName = candidates[0]?.supplierName ?? '';
  const genHasTerminal = hasTerminal(genSupplier);

  if (!open) return null;

  const submit = () => {
    if (!genSupplier || genPicked.size === 0) return;
    const res = store.getState().generatePurchaseStatement({
      supplierId: genSupplier,
      supplierName: genSupplierName,
      hasTerminal: genHasTerminal,
      poIds: [...genPicked],
      period: genPeriod,
    });
    if (res.ok) { onClose(); return; }
    setMsg(res.msg);
  };

  const stageText = (d: PurchaseDoc) => paymentTermsLabel(d.paymentTerms);

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 1180, maxWidth: '94vw', height: '90vh', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* 通栏标题栏（参照新建销售单弹窗） */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 'var(--space-4) var(--space-6)', borderBottom: '1px solid var(--color-neutral-200)', flexShrink: 0 }}>
          <div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)' }}>生成采购结算单</div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>采购 / 采购对账结算 · 勾选同一合作商的采购单生成；确认对账在本页列表进行</div>
          </div>
          <button className="drawer-close" onClick={onClose} title="关闭">
            <svg viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </div>

        {/* 可滚动内容区 */}
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 'var(--space-5) var(--space-6)' }}>
          <div style={{ marginBottom: 'var(--space-3)', display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="filter-select" style={{ minWidth: 220 }} value={genSupplier} onChange={(e) => { setGenSupplier(e.target.value); setGenPicked(new Set()); }}>
              <option value="">选择合作商</option>
              {suppliers.filter((s) => poDocs.some((d) => d.supplierId === s.id && eligible(d))).map((s) => {
                const cnt = poDocs.filter((d) => d.supplierId === s.id && eligible(d)).length;
                return <option key={s.id} value={s.id}>{s.name}（{cnt} 单{hasTerminal(s.id) ? '' : ' · 未开终端'}）</option>;
              })}
            </select>
            {genSupplier && (
              <>
                <button className="btn btn-ghost btn-sm" onClick={() => setGenPicked(new Set(candidates.map((d) => d.id)))}>带入本周期全部待对账采购单</button>
                <input className="filter-input" placeholder="账期说明（如 2026-11，仅作参考）" value={genPeriod} onChange={(e) => setGenPeriod(e.target.value)} style={{ width: 220 }} />
                <span style={{ fontSize: 'var(--text-xs)', color: genHasTerminal ? 'var(--color-neutral-400)' : '#E65100', fontWeight: genHasTerminal ? 400 : 500 }}>
                  {genHasTerminal ? '有合作商终端 · 终端在线确认' : '未开合作商终端 · 后台代确认'}
                </span>
              </>
            )}
          </div>

          {genSupplier && candidates.length > 0 && (
            <Card style={{ padding: 0 }}>
              <div style={{ padding: '0 14px 6px' }}>
                <table className="detail-inline-table">
                  <thead>
                    <tr><th style={{ width: 44 }}>纳入</th><th>采购单号</th><th>关联履约单</th><th>付款条件</th><th>已确认应付</th><th>已预付</th><th>待付款</th></tr>
                  </thead>
                  <tbody>
                    {candidates.map((d) => {
                      const checked = genPicked.has(d.id);
                      return (
                        <tr key={d.id}>
                          <td style={{ textAlign: 'center' }}>
                            <input type="checkbox" checked={checked} onChange={() => setGenPicked((prev) => { const n = new Set(prev); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n; })} />
                          </td>
                          <td className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{d.code}</td>
                          <td className="mono" style={{ fontSize: 'var(--text-sm)' }}>{d.childOrderCode}</td>
                          <td style={{ fontSize: 'var(--text-sm)' }}>{stageText(d)}</td>
                          <td className="mono">{money(d.payableAmount ?? d.amount)}</td>
                          <td className="mono">{money(prepaidOf(d))}</td>
                          <td className="mono" style={{ fontWeight: 600 }}>{money(Math.max(0, (d.payableAmount ?? d.amount) - prepaidOf(d)))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {genSupplier && candidates.length === 0 && (
            <div style={{ padding: 'var(--space-5)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>该合作商暂无可纳入结算单的采购单。</div>
          )}
        </div>

        {/* 底部操作栏（参照新建销售单弹窗：左侧错误/摘要，右侧按钮） */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', padding: 'var(--space-3) var(--space-6)', borderTop: '1px solid var(--color-neutral-100)', background: 'var(--color-neutral-0)', flexShrink: 0 }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--text-sm)' }}>
            {msg
              ? <span style={{ color: '#C62828' }}>{msg}</span>
              : genPicked.size > 0
                ? <span style={{ color: 'var(--color-neutral-500)' }}>已选 {genPicked.size} 张 · 结算金额 <strong className="mono">{money(genAmount)}</strong>{genPrepaid > 0 ? <> · 已预付 <strong className="mono">{money(genPrepaid)}</strong> · 待付款 <strong className="mono">{money(genAmount - genPrepaid)}</strong></> : null}</span>
                : <span style={{ color: 'var(--color-neutral-400)' }}>请选择合作商并勾选待结算采购单</span>}
          </span>
          <span style={{ display: 'flex', gap: 'var(--space-3)', flexShrink: 0 }}>
            <Button variant="ghost" onClick={onClose}>关闭</Button>
            <Button disabled={genPicked.size === 0} onClick={submit}>生成采购结算单</Button>
          </span>
        </div>
      </div>
    </div>
  );
}

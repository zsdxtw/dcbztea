import { useMemo, useState } from 'react';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useSettlementStore, statementOfOrder, receivedOf } from '../../stores/settlementStore';
import { receiveStateOf } from '../../utils/salesOrderFamily';
import { productDisplayName } from '../../utils/productSpec';
import type {} from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

/**
 * 财务 · 经营利润（订单 / 客户 / 商品 / 合作商 多维）
 * 口径：收入按<strong>实际回款</strong>计——对账单内按收款核销比例分摊（部分收款按已收金额计），未入对账单按订单级收款标记全额计；
 * 成本 = 关联采购单金额（直发）+ 销售出库单实际出库成本（先进先出批次成本）。
 */
export default function FinanceProfit() {
  const orders = useOrderFlowStore((s) => s.orders);
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const inventoryOutbounds = useInventoryStore((s) => s.outbounds);
  const statements = useSettlementStore((s) => s.salesStatements);
  const [dim, setDim] = useState<'order' | 'customer' | 'product' | 'partner'>('order');

  /** 已完结订单利润行 */
  const orderRows = useMemo(() => {
    return orders
      .filter((o) => o.processStatus !== 'cancelled' && (
        o.settleOnTime !== undefined || (() => {
          const st = statementOfOrder(statements, o.id);
          return !!st && receivedOf(st) > 0;
        })()
      ))
      .map((o) => {
        const pos = purchaseDocs.filter((d) => d.childOrderId === o.id);
        const purchaseCost = pos.reduce((s, d) => s + d.amount, 0);
        // 平台仓出库成本：销售出库单实际出库成本（按先进先出批次）
        const stockCost = inventoryOutbounds
          .filter((doc) => doc.status === 'done' && doc.orderId === o.id)
          .reduce((s, doc) => s + doc.items.reduce((x, i) => x + Math.round((i.cost ?? 0) * i.qty), 0), 0);
        /* 营收按实际回款计（业务确认 E）：对账单内按收款核销 FIFO 分摊；未入对账单按订单级收款标记全额计 */
        const stmt = statementOfOrder(statements, o.id);
        let revenue = 0;
        if (stmt) {
          const idx = stmt.lines.findIndex((l) => l.orderId === o.id);
          if (idx >= 0 && stmt.lines[idx].amount > 0) {
            let pool = receivedOf(stmt);
            for (let i = 0; i <= idx; i += 1) {
              const take = Math.min(stmt.lines[i].amount, Math.max(0, pool));
              pool -= take;
              if (i === idx) revenue = Math.round((take / stmt.lines[idx].amount) * o.totalAmount);
            }
          }
        } else if (receiveStateOf(o, pos) === '已收款') {
          revenue = o.totalAmount;
        }
        const gross = revenue - purchaseCost - stockCost;
        return {
          code: o.code, customer: o.customerName, partner: o.partnerName ?? (o.path === 'self' ? '平台自营' : '—'),
          mode: o.path === 'self' ? '自营履约' : '合作商履约',
          products: o.items.map((it) => it.productName),
          revenue, purchaseCost, stockCost, gross, net: gross,
        };
      });
  }, [orders, purchaseDocs, inventoryOutbounds, statements]);

  const totals = orderRows.reduce((acc, r) => ({
    revenue: acc.revenue + r.revenue, cost: acc.cost + r.purchaseCost + r.stockCost, gross: acc.gross + r.gross,
  }), { revenue: 0, cost: 0, gross: 0 });

  /** 维度聚合 */
  const dimRows = useMemo(() => {
    if (dim === 'order') return null;
    const map = new Map<string, { key: string; mode?: string; orders: number; revenue: number; cost: number }>();
    for (const r of orderRows) {
      const keys: { key: string; mode?: string }[] = dim === 'customer'
        ? [{ key: r.customer }]
        : dim === 'partner'
          ? [{ key: r.partner, mode: r.mode }]
          : r.products.map((p) => ({ key: p }));
      for (const k of keys) {
        const cur = map.get(k.key) ?? { key: k.key, mode: k.mode, orders: 0, revenue: 0, cost: 0 };
        cur.orders += 1;
        cur.revenue += r.revenue;
        cur.cost += r.purchaseCost + r.stockCost;
        map.set(k.key, cur);
      }
    }
    return [...map.values()].sort((a, b) => b.revenue - a.revenue);
  }, [dim, orderRows]);


  return (
    <>
      <ContentHeader title="经营利润" breadcrumbs={['财务', '经营利润']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          从经营角度查看<strong>每张订单 / 客户 / 商品 / 合作商</strong>的利润：收入按<strong>实际回款</strong>计（对账单收款核销分摊，部分收款按已收金额计）；
          成本 = 合作商采购（直发 PO）+ 平台仓出库成本（采购价估算）。
        </div>


        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-4)', marginTop: 'var(--space-4)', flexWrap: 'wrap' }}>
          {([['order', '按订单'], ['customer', '按客户'], ['product', '按商品'], ['partner', '按合作商/自营']] as const).map(([k, label]) => (
            <button key={k} className={`tab-card-simple${dim === k ? ' active' : ''}`} onClick={() => setDim(k as typeof dim)}>{label}</button>
          ))}
        </div>

        <Card style={{ padding: 0 }}>
          {dim === 'order' ? (
            <Table
              headers={['销售订单', '客户', '履约模式', '履约方', '销售收入', '采购成本', '库存成本', '毛利', '毛利率']}
              rows={orderRows.map((r) => [
                <span key="c" className="cell-mono-emph">{r.code}</span>,
                <span key="cu" className="cell-emph">{r.customer}</span>,
                <span key="m" style={{ fontSize: 'var(--text-sm)' }}>{r.mode}</span>,
                <span key="p" style={{ fontSize: 'var(--text-sm)' }}>{r.partner}</span>,
                <span key="rev" className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{money(r.revenue)}</span>,
                <span key="pc" className="mono">{r.purchaseCost > 0 ? money(r.purchaseCost) : '—'}</span>,
                <span key="sc" className="mono">{r.stockCost > 0 ? money(r.stockCost) : '—'}</span>,
                <span key="g" className="mono" style={{ color: 'var(--color-module-current-base)', fontWeight: 'var(--font-semibold)' }}>{money(r.gross)}</span>,
                <span key="r" className="mono">{r.revenue > 0 ? `${Math.round((r.gross / r.revenue) * 100)}%` : '—'}</span>,
              ])}
            />
          ) : (
            <Table
              headers={[dim === 'customer' ? '客户' : dim === 'product' ? '商品' : '合作商/自营', '订单数', '销售收入', '商品成本', '毛利', '毛利率']}
              rows={(dimRows ?? []).map((r) => [
                <span key="k" className="cell-emph">{dim === 'product' ? productDisplayName(r.key) : r.key}</span>,
                <span key="o" className="mono">{r.orders}</span>,
                <span key="rev" className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{money(r.revenue)}</span>,
                <span key="c" className="mono">{money(r.cost)}</span>,
                <span key="g" className="mono" style={{ color: 'var(--color-module-current-base)', fontWeight: 'var(--font-semibold)' }}>{money(r.revenue - r.cost)}</span>,
                <span key="r" className="mono">{r.revenue > 0 ? `${Math.round(((r.revenue - r.cost) / r.revenue) * 100)}%` : '—'}</span>,
              ])}
            />
          )}
          {orderRows.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              暂无已完结订单（确认收货 / 结算完成后进入利润核算）
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

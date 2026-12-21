import { useState, useMemo, useEffect, useRef, Fragment, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react';
import { specOfProductName, productDisplayName } from '../../utils/productSpec';
import Button from '../../components/common/Button';
import { ZoomImage } from '../../components/common/ZoomImage';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../../components/common/DetailDrawer';
import { PageHead, Pill, ORDER_STATUS_TONE } from './PartnerUI';
import { getPartnerAuth } from './PartnerLayout';
import { useReportStore, getTransferredOrders } from '../../stores/reportStore';
import { useOrderFlowStore, getPartnerFlowOrders } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useSupplierStore } from '../../stores/supplierStore';
import { useReturnStore } from '../../stores/returnStore';
import { useSettlementStore, statementOfOrder } from '../../stores/settlementStore';
import PartnerReturns from './PartnerReturns';
import { PROVINCE_NAMES, getCities, getDistricts, regionTextOf } from '../../data/regions';
import Pagination from '../../components/common/Pagination';
import ShipmentRecordsTable from '../../components/business/ShipmentRecordsTable';
import HScrollBox from '../../components/common/HScrollBox';
import { packagesOf, type PackageRow } from '../../utils/shipmentProgress';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import { itemFloorUnitOf, maxQuoteUnitOf } from '../../utils/compareScoring';
import { dachaRateOf } from '../../utils/purchasePricing';
import { buildFulfillGroup, ROW_STATUS_META, type FulfillRowStatus } from '../../utils/fulfillmentRows';
import { teaProducts } from '../../data/teaProducts';
import type { ExternalOrder, PartnerOrder, PartnerOrderStatus } from '../../types';
import { LogisticsTrailDialog, logisticsViewOf, type LogisticsView } from '../sales/SalesOrderDetail';
import {
  partnerOrders as initialOrders,
  PARTNER_DELIVERY_LABELS,
  PARTNER_COOP_LABELS,
  PARTNER_ORDER_STATUS_LABELS,
  PARTNER_TRANSFER_KIND_LABELS,
} from '../../data/partner';

const money = (n: number) => `¥${n.toLocaleString()}`;

/** 销售路径（列表简版）：直接销售 / 经平台销售 */
const salesPathLabelOf = (o: Pick<PartnerOrder, 'salesPath'>) => (o.salesPath === 'via_platform' ? '经平台销售' : '直接销售');

/** 销售路径（详情版）：经平台销售展示具体平台名字 */
const salesPathTextOf = (o: Pick<PartnerOrder, 'salesPath' | 'platformCustomerName'>) => (o.salesPath === 'via_platform'
  ? `经平台销售（${o.platformCustomerName ?? '—'}）`
  : '直接销售');

/** 转入类型 → 来源类型标签（指定 / 报备 / 比单） */
const SOURCE_TYPE_LABELS: Record<string, string> = {
  assign: '指定',
  'order-self': '报备',
  product: '报备',
  customer: '报备',
  compare: '比单',
  'order-opportunity': '商机报备',
};

/** 订单列表表头列定义：默认列宽按当前设计固定，可拖拽表头短竖线调整 */
const ORDER_TABLE_COLS: { label: string; width: number }[] = [
  { label: '序号', width: 52 },
  { label: '销售履约单号', width: 178 },
  { label: '客户', width: 132 },
  { label: '销售路径', width: 96 },
  { label: '商品', width: 320 },
  { label: '品类/数量', width: 96 },
  { label: '订单金额', width: 100 },
  { label: '收件人 / 电话', width: 220 },
  { label: '收货地区', width: 210 },
  { label: '合作模式', width: 80 },
  { label: '来源类型', width: 80 },
  { label: '配送方式', width: 80 },
  { label: '包裹物流', width: 186 },
  { label: '状态', width: 105 },
  { label: '下单日期', width: 112 },
  { label: '操作', width: 240 },
];
const MIN_COL_WIDTH = 48;

/** 物流公司选项（发货弹窗下拉，与销售退货 / 合作商退货保持一致） */
const LOGISTICS_COMPANIES = ['顺丰速运', '京东物流', '德邦物流', '中通快递', '圆通速递', '韵达快递', '邮政EMS'];

/**
 * 订单状态 Tab：全部 / 待接单 / 已接单 / 运输中 / 已妥投 / 已确收 / 结算中 / 已结算 / 已取消/退货（默认选中待接单）
 * 结算中 / 已结算由管理后台推进：结算中＝已发起对账结算但回款未完成，已结算＝回款已完成；
 * 已取消 / 已退货合并为一个页签（列表内状态各展示各的）：
 * 已取消＝下单人在未开始发货时取消；已退货＝下单人在订单开始运输后发起退货
 */
const STATUS_TABS: { key: string; label: string; icon: ReactNode }[] = [
  { key: '', label: '全部', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M6.5 8h7M6.5 11.5h4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
  { key: 'pending', label: '待接单', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M10 6v4l2.5 1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
  { key: 'accepted', label: '已接单', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M7 10l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg> },
  { key: 'shipped', label: '运输中', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><path d="M3 6.5h9V14H3zM12 9.5h3l2 3V14h-5" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><circle cx="6.5" cy="15.5" r="1.6" stroke="currentColor" strokeWidth="1.3"/><circle cx="14.5" cy="15.5" r="1.6" stroke="currentColor" strokeWidth="1.3"/></svg> },
  { key: 'delivered', label: '已妥投', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M7 10.5l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg> },
  { key: 'confirmed', label: '已确收', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><path d="M10 3l7 3v8l-7 3-7-3V6l7-3z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M7 10.5l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg> },
  { key: 'settling', label: '结算中', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><ellipse cx="10" cy="7" rx="5" ry="2.2" stroke="currentColor" strokeWidth="1.3"/><path d="M5 7v3c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2V7M5 10v3c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2v-3" stroke="currentColor" strokeWidth="1.3"/></svg> },
  { key: 'settled', label: '已结算', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M8 7l2 3 2-3M10 10v4.5M7.8 11h4.4M7.8 13h4.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg> },
  { key: 'closed', label: '已取消/退货', icon: <svg viewBox="0 0 20 20" fill="none" style={{ width: 15, height: 15 }}><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M7.5 7.5l5 5M12.5 7.5l-5 5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
];

/** 状态药丸（已发货 TAB 内区分 发货中 / 妥投） */
const statusPillOf = (status: PartnerOrderStatus) => (
  <Pill tone={ORDER_STATUS_TONE[status]}>{PARTNER_ORDER_STATUS_LABELS[status]}</Pill>
);

/** 倒计时（比单截止） */
const countdownOf = (deadline: number, tick: number) => {
  const remain = deadline - tick;
  if (remain <= 0) return '已截止';
  const m = Math.floor(remain / 60000);
  const s = Math.floor((remain % 60000) / 1000);
  return `${m} 分 ${String(s).padStart(2, '0')} 秒`;
};

/** 比单报名弹窗状态（sel 可省略：默认全部商品） */
interface SignUpDialogState {
  order: PartnerOrder;
  sel?: string[];
}

/** 行状态 → 状态 Tab（一履约单一行，按多包裹综合状态分列；已取消 / 已退货同归「已取消/退货」页签） */
const ROW_TAB: Record<FulfillRowStatus, string> = {
  pending_accept: 'pending',
  accepted: 'accepted',
  shipped: 'shipped',
  delivered: 'delivered',
  confirmed: 'confirmed',
  cancelled: 'closed',
  returned: 'closed',
};

/** 行状态药丸色调 */
const ROW_STATUS_TONE: Record<FulfillRowStatus, 'green' | 'gray' | 'purple' | 'amber' | 'blue' | 'red'> = {
  pending_accept: 'amber',
  accepted: 'blue',
  shipped: 'purple',
  delivered: 'green',
  confirmed: 'green',
  cancelled: 'gray',
  returned: 'red',
};

/** 非平台流转订单（报备转入 / 手工单）状态 → 行状态 */
const rowStatusOfPartner = (s: PartnerOrderStatus): FulfillRowStatus =>
  s === 'pending' ? 'pending_accept'
    : s === 'accepted' ? 'accepted'
      : s === 'shipping' ? 'shipped'
        : s === 'transit' ? 'delivered'
          : s === 'confirmed' ? 'confirmed' : 'cancelled';

/** 非平台流转订单的合成内部包裹：已发货 / 已妥投 / 已确收用内部包裹标识，对外只展示履约单号 */
const virtualPartnerPackageOf = (po: PartnerOrder, no: string, st: FulfillRowStatus): PackageRow => ({
  id: `${po.id}_virtual`,
  no,
  source: '合作商发货',
  sourceName: po.coopMode === 'service' ? '服务商履约' : '合作商发货',
  items: po.items.map((it) => ({ productId: '', productName: it.productName, qty: it.quantity })),
  /* 平台流转外的历史 / 手工单发包默认展示自行配送，保证运输中订单包裹物流有数据 */
  logisticsCompany: '自行配送',
  trackingNo: '自送无单号',
  status: st === 'confirmed' ? 'confirmed' : st === 'delivered' ? 'delivered' : 'shipped',
  shippedAt: po.orderDate,
  kind: 'po',
});

/** 列表记录：唯一索引＝销售履约单号（一张履约单一行；多包裹挂同一履约单下） */
interface PartnerRow {
  key: string;
  groupKey: string;
  fulfillmentCode: string;
  o: PartnerOrder;
  status: FulfillRowStatus;
  rowKind: 'stay' | 'shipment';
  shipment?: PackageRow;
  qty: number;
  packages: PackageRow[];
  orderedQty: number;
  shippedQty: number;
  remainingQty: number;
  groupIndex: number;
  settled: boolean;
  /** 已发起对账结算但回款未完成（「结算中」TAB） */
  settling: boolean;
}

/** 比单中订单（进行中的比单，含已报名 / 未报名）：归入「待接单」状态并展示报名截止倒计时 */
const isComparePendingOrder = (o: PartnerOrder): boolean =>
  o.status === 'pending' && (o.compareDeadline !== undefined || !!o.compareSigned || o.transferKind === 'compare');

/** 比单中的记录（列表行保持待接单，展示状态药丸与报名截止倒计时） */
const isCompareRow = (r: PartnerRow): boolean =>
  r.status === 'pending_accept' && isComparePendingOrder(r.o);

/** 比单中订单的状态药丸：已报名显示「比单中」，未报名仍显示「待接单」 */
const compareStatusPillOf = (o: PartnerOrder): ReactNode => (
  o.compareSigned
    ? <Pill tone="purple">比单中</Pill>
    : <Pill tone={ROW_STATUS_TONE.pending_accept}>{ROW_STATUS_META.pending_accept.label}</Pill>
);

/** 比单中标订单（已定标待履约）：合作商端直接进入「已接单」，可发货 */
const isAwardedCompareOrder = (o: PartnerOrder): boolean =>
  o.transferKind === 'compare' && !isComparePendingOrder(o);

/** 发货弹窗状态 */
interface ShipDialogState {
  order: PartnerOrder;
  mode: 'self' | 'logistics';
  company: string;
  trackingNo: string;
  qty: Record<string, string>;
  err: string;
}

/** 比单管理弹窗：按我参与的比单会话罗列记录（比单后生成的履约单维度），展示报价 / 得分 / 排名 / 结果 */
function CompareMgmtDialog({ myId, myName, tick, onClose }: { myId: string; myName: string; tick: number; onClose: () => void }) {
  const flowOrders = useOrderFlowStore((s) => s.orders);
  /** 我参与过的比单会话（去重：定标后母单与子履约单携带同一 compare 快照） */
  const sessions = useMemo(() => {
    const map = new Map<string, {
      cmp: NonNullable<ExternalOrder['compare']>;
      mother: ExternalOrder;
      wonFul?: ExternalOrder;
    }>();
    for (const x of flowOrders) {
      const cmp = x.compare;
      if (!cmp || !cmp.quotes.some((q) => q.supplierId === myId)) continue;
      const key = `${cmp.deadline}|${cmp.floorNote}|${cmp.quotes.length}`;
      const e = map.get(key) ?? { cmp, mother: x };
      /* 定标后母单与子履约单都携带快照：优先取已评分副本（母单可能残留未评分原件） */
      if (cmp.scored) e.cmp = cmp;
      if (x.partnerId === myId && cmp.scored) e.wonFul = x;
      map.set(key, e);
    }
    return [...map.values()].sort((a, b) => b.cmp.deadline - a.cmp.deadline);
  }, [flowOrders, myId]);

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 980, maxWidth: '94vw', height: '82vh', maxHeight: 'calc(100vh - 48px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 6 }}>比单管理</div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
          我参与的各比单订单（按定标后生成的履约单维度罗列）：报名报价、报价得分 / 积分得分（10 分制）、各商品排名与中选结果。
          报名截止后自动按「报价得分 × 报价权重% + 积分得分 × 积分权重%」评分，每个商品取总分第 1 名履约。
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <table className="detail-inline-table" style={{ margin: 0 }}>
            <thead>
              <tr><th>比单订单</th><th>客户</th><th>参加商品</th><th>我的报价</th><th>报价得分 / 积分得分</th><th>排名</th><th>结果</th></tr>
            </thead>
            <tbody>
              {sessions.map(({ cmp, mother, wonFul }) => {
                const myQuote = cmp.quotes.find((q) => q.supplierId === myId);
                const bd = cmp.scores?.[myId];
                /* 未报名直接取消写入的占位记录（items 为空），不展示商品与报价 */
                const cancelledNoSign = !!myQuote?.cancelled && (myQuote.items?.length ?? 0) === 0;
                const myItems = cancelledNoSign ? [] : (myQuote?.items ?? mother.items.map((i) => i.productName));
                const rankText = bd?.itemRanks
                  ? myItems.map((n) => `${productDisplayName(n)} 第${bd.itemRanks?.[n] ?? '—'}名`).join('、')
                  : '—';
                /* 按比单权重计算实际得分：报价得分 × 报价权重% / 积分得分 × 积分权重% */
                const w = cmp.weights ?? { quote: 50, score: 50 };
                const scoreText = bd
                  ? `${Math.round((bd.quoteScore * w.quote / 100) * 100) / 100} / ${Math.round((bd.scoreScore * w.score / 100) * 100) / 100}`
                  : '—';
                const wonItems = cmp.itemAwards
                  ? Object.entries(cmp.itemAwards).filter(([, p]) => p === myName).map(([n]) => n)
                  : [];
                const expired = cmp.deadline <= tick;
                /* 自动定标失败：比单订单轨迹中的最近一次失败原因（未定标且已截止时展示） */
                const failNote = expired && !cmp.scored
                  ? mother.history.filter((h) => h.action === '自动定标失败').slice(-1)[0]
                  : undefined;
                const result = myQuote?.cancelled
                  ? <Pill tone="gray">已取消</Pill>
                  : !cmp.scored
                  ? (expired
                    ? <span>
                        <Pill tone="gray">已截止 · 等待定标</Pill>
                        {failNote && <span style={{ display: 'block', fontSize: 11, color: '#B26A00', marginTop: 2 }}>{failNote.detail}</span>}
                      </span>
                    : <Pill tone="amber">比单中 · 剩 {countdownOf(cmp.deadline, tick)}</Pill>)
                  : wonItems.length > 0
                    ? <span>
                        <Pill tone="green">中选</Pill>
                        <span style={{ display: 'block', fontSize: 12, color: 'var(--pk-ink3)', marginTop: 2 }}>
                          {wonItems.map((n) => productDisplayName(n)).join('、')}{wonFul ? ` · 履约单 ${fulfillmentNoOf(wonFul.code, wonFul.parentCode)}` : ''}
                        </span>
                      </span>
                    : <Pill tone="gray">未中选</Pill>;
                return (
                  <tr key={`${cmp.deadline}|${cmp.floorNote}`}>
                    <td className="cell-mono-emph">{fulfillmentNoOf(mother.code, mother.parentCode)}</td>
                    <td>{mother.customerName}</td>
                    <td style={{ fontSize: 13, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{myItems.length ? myItems.map((n) => productDisplayName(n)).join('、') : '—'}</td>
                    <td className="mono">
                      {myQuote && myQuote.amount > 0 ? money(myQuote.amount) : '—'}
                      {myQuote?.unitPrices && (
                        <span style={{ display: 'block', fontSize: 11, color: 'var(--color-neutral-400)', marginTop: 2, whiteSpace: 'normal' }}>
                          {Object.entries(myQuote.unitPrices).map(([pid, u]) => { const pn = mother.items.find((x) => x.productId === pid)?.productName; return `${pn ? productDisplayName(pn, pid) : pid} ¥${u}`; }).join('、')}
                        </span>
                      )}
                    </td>
                    <td className="mono" title={bd ? `报价得分 × ${w.quote}% / 积分得分 × ${w.score}%` : undefined}>{scoreText}</td>
                    <td style={{ fontSize: 12.5 }}>{rankText}</td>
                    <td>{result}</td>
                  </tr>
                );
              })}
              {sessions.length === 0 && (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--color-neutral-400)', padding: 'var(--space-4)' }}>暂未参加过比单（在待接单中对比单订单点击「报名」参与）</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--space-3)', flexShrink: 0 }}>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
        </div>
      </div>
    </div>
  );
}

/** 比单报名弹窗（按商品单价报名：勾选商品 + 逐商品输入报名单价，单价区间 = 最低报价 ~ 最高报价，校验由 store 完成） */
function SignUpDialog({ state, tick, myId, myName, onClose, onDone }: {
  state: SignUpDialogState;
  tick: number;
  myId: string;
  myName: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const o = state.order;
  const flowOrder = useOrderFlowStore((s) => s.orders).find((x) => x.id === o.id.replace('ext_', ''));
  const floorRule = flowOrder?.compare?.floorRule;
  const myQuote = flowOrder?.compare?.quotes.find((q) => q.supplierId === myId);
  const signed = !!myQuote;
  /** 合作商订单行无商品 ID：按商品名回查流转订单行取 productId（unitPrices 按商品 ID 键提交） */
  const productIdOf = (name: string) => flowOrder?.items.find((x) => x.productName === name)?.productId ?? '';
  /** 商品最高报价 =（1 − 平台扣点 − 淡茶扣点）× 售价，优先取比单发起时的快照；直接销售平台扣点按 0 计 */
  const maxQuoteOf = (name: string, price: number) => {
    const pid = productIdOf(name);
    const snap = pid ? flowOrder?.compare?.maxQuotes?.[pid] : undefined;
    if (snap !== undefined) return snap;
    return flowOrder ? maxQuoteUnitOf(price, dachaRateOf(flowOrder)) : price;
  };
  const [sel, setSel] = useState<string[]>(state.sel ?? o.items.map((it) => it.productName));
  /** 逐商品报名单价（商品名 → 输入值）：默认按合作商品牌折扣折算（不高于最高报价），已报名时回显报名单价 */
  const [units, setUnits] = useState<Record<string, string>>(() => {
    const setting = useSupplierStore.getState().quoteSettings[myId];
    const init: Record<string, string> = {};
    for (const it of o.items) {
      const quoted = myQuote?.unitPrices?.[productIdOf(it.productName)];
      if (quoted !== undefined) { init[it.productName] = String(quoted); continue; }
      const brand = teaProducts.find((p) => p.id === productIdOf(it.productName))?.brand
        ?? teaProducts.find((p) => p.name === it.productName)?.brand;
      const discount = brand ? setting?.brandDiscounts?.[brand] : undefined;
      const computed = Math.round(it.price * ((discount ?? 100) / 100) * 100) / 100;
      init[it.productName] = String(Math.min(computed, maxQuoteOf(it.productName, it.price)));
    }
    return init;
  });
  const [err, setErr] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const selItems = o.items.filter((it) => sel.includes(it.productName));
  const totalAmt = selItems.reduce((s, it) => s + Number(units[it.productName] || 0) * it.quantity, 0);
  const floorUnitOf = (name: string, price: number) => {
    const pid = productIdOf(name);
    return floorRule && pid ? itemFloorUnitOf(price, floorRule, pid) : 0;
  };
  const submit = () => {
    if (signed) { setErr('您已报名过（当前仅可查看）'); return; }
    if (sel.length === 0) { setErr('请选择要报名的商品'); return; }
    const unitPrices: Record<string, number> = {};
    for (const it of selItems) {
      const v = Number(units[it.productName]);
      if (!Number.isFinite(v) || v <= 0) { setErr(`请填写「${productDisplayName(it.productName, it.productId)}」的报名单价`); return; }
      const fu = floorUnitOf(it.productName, it.price);
      if (v < fu) { setErr(`「${productDisplayName(it.productName, it.productId)}」报名单价不得低于最低报价 ¥${fu}`); return; }
      const mq = maxQuoteOf(it.productName, it.price);
      if (v > mq) { setErr(`「${productDisplayName(it.productName, it.productId)}」报名单价不得高于最高报价 ¥${mq}`); return; }
      unitPrices[productIdOf(it.productName) || it.productName] = v;
    }
    const res = useOrderFlowStore.getState().signUpCompare(o.id.replace('ext_', ''), myId, myName, unitPrices, sel);
    if (!res.ok) { setErr(res.msg); return; }
    onDone(res.msg);
    onClose();
  };
  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 980, maxWidth: '94vw', height: '85vh', maxHeight: 'calc(100vh - 48px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>比单报名 · {fulfillmentNoOf(o.code)}</div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
          客户 {o.customerName} · 订单金额 {money(o.totalAmount)}
          {o.compareFloorNote && <span style={{ color: '#B26A00' }}> · {o.compareFloorNote}</span>}
          {o.compareDeadline && <> · 距截止 <strong className="mono" style={{ color: '#B26A00' }}>{countdownOf(o.compareDeadline, tick)}</strong></>}
          {o.compareQuoteCount !== undefined && <> · 已报名 <strong>{o.compareQuoteCount}</strong> 家</>}
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <table className="detail-inline-table" style={{ margin: 0 }}>
            <thead><tr><th style={{ width: 40 }}></th><th style={{ width: 44 }}>序号</th><th style={{ width: 72 }}>图片</th><th>商品名称</th><th>规格</th><th>数量</th><th>售价</th><th>报名单价（元）</th><th>报价区间</th><th>小计</th></tr></thead>
            <tbody>
              {o.items.map((it, idx) => {
                const fu = floorUnitOf(it.productName, it.price);
                const mq = maxQuoteOf(it.productName, it.price);
                const u = Number(units[it.productName]);
                const picked = sel.includes(it.productName);
                const bad = picked && Number.isFinite(u) && (u < fu || u > mq);
                const productId = (it as { productId?: string }).productId ?? productIdOf(it.productName);
                const prod = teaProducts.find((x) => x.id === productId) ?? teaProducts.find((x) => x.name === it.productName);
                const img = prod?.mainImages?.[0];
                return (
                  <tr key={it.productName}>
                    <td><input type="checkbox" checked={picked} disabled={signed} onChange={() => setSel((f) => (f.includes(it.productName) ? f.filter((x) => x !== it.productName) : [...f, it.productName]))} /></td>
                    <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{idx + 1}</td>
                    <td>{img
                      ? <ZoomImage src={img} alt={productDisplayName(it.productName, productId)} size={40} />
                      : <span style={{ display: 'inline-flex', width: 40, height: 40, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--color-neutral-400)' }}>无图</span>}
                    </td>
                    <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, productId)}</td>
                    <td>{specOfProductName(it.productName, it.spec)}</td>
                    <td className="mono">{it.quantity}</td>
                    <td className="mono">{money(it.price)}</td>
                    <td>
                      <input
                        className="filter-input mono" type="number" min={0} step="0.01" disabled={signed}
                        value={units[it.productName] ?? ''}
                        onChange={(e) => { setUnits((m) => ({ ...m, [it.productName]: e.target.value.replace(/[^\d.]/g, '') })); setErr(''); }}
                        style={{ width: 110, borderColor: bad ? '#C62828' : undefined }}
                      />
                    </td>
                    <td className="mono" style={{ fontSize: 12.5, color: 'var(--color-neutral-500)' }}>¥{fu} ~ ¥{mq}</td>
                    <td className="mono">{picked && Number.isFinite(u) && u > 0 ? money(u * it.quantity) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 'var(--space-3)', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)' }}>
              报名合计：{money(Math.round(totalAmt * 100) / 100)}
              <span style={{ color: 'var(--color-neutral-400)', fontWeight: 'var(--font-normal)', marginLeft: 8 }}>已选 {selItems.length} 种商品</span>
            </span>
          </div>
          <div style={{ marginTop: 6, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', lineHeight: 1.7 }}>
            按商品单价报名：数量按订单数量固定、不可修改；每个商品的报名单价不得低于最低报价、不得高于最高报价（最高报价 = 售价 ×（1 − 平台扣点 − 淡茶扣点），直接销售平台扣点按 0 计）。
            比单路径下您的结算价即所报单价；定标规则：总分（10 分制）= 报价得分 × 报价权重% + 积分得分 × 积分权重%，每个商品取总分第 1 名履约（完整规则见管理后台「履约单分发 → 比单设置」）。
          </div>
          {err && <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-sm)', color: '#C62828' }}>{err}</div>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-3)', flexShrink: 0 }}>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          {!signed && <Button onClick={submit}>提交报名</Button>}
          {signed && flowOrder?.processStatus === 'comparing' && (
            <Button variant="danger" onClick={() => { setErr(''); setConfirmCancel(true); }}>取消报名</Button>
          )}
        </div>
      </div>
      {confirmCancel && (
        <div
          onClick={(e) => { e.stopPropagation(); setConfirmCancel(false); }}
          style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div
            className="category-dialog" onClick={(e) => e.stopPropagation()}
            style={{ width: 400, maxWidth: '92vw', textAlign: 'center', padding: 'var(--space-5)' }}
          >
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>确认取消报名？</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.8, marginBottom: 'var(--space-4)' }}>
              取消后将放弃本次比单报名，已提交的报名报价将被撤回，如需参与需在报名截止前重新报名。
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--space-2)' }}>
              <Button variant="ghost" onClick={() => setConfirmCancel(false)}>再想想</Button>
              <Button
                variant="danger"
                onClick={() => {
                  const res = useOrderFlowStore.getState().cancelCompareSignUp(o.id.replace('ext_', ''), myId);
                  if (!res.ok) { setErr(res.msg); setConfirmCancel(false); return; }
                  setConfirmCancel(false);
                  onDone(res.msg);
                  onClose();
                }}
              >确认取消报名</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 发货弹窗：发货方式（自行配送 / 物流公司+单号）+ 按商品填本次发货数量（支持多次部分发货） */
function ShipDialog({ state, onClose, onDone }: {
  state: ShipDialogState;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [mode, setMode] = useState<'self' | 'logistics'>(state.mode);
  const [company, setCompany] = useState(state.company);
  const [trackingNo, setTrackingNo] = useState(state.trackingNo);
  const [qty, setQty] = useState<Record<string, string>>(state.qty);
  const [err, setErr] = useState('');
  const o = state.order;
  const flowId = o.id.replace('ext_', '');
  const doc = usePurchaseStore.getState().docs.find((d) => d.childOrderCode === o.code);
  const hasDoc = !!doc && ['confirmed', 'partial_shipped', 'fully_shipped'].includes(doc.status);
  /** 已发数量（按商品）：有采购单取采购单行已发；否则取该履约单包裹累计 */
  const flowOrder = useOrderFlowStore((s) => s.orders.find((x) => x.id === flowId));
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const shippedOfProduct = (productName: string): number => {
    if (hasDoc) return doc!.items.find((it) => it.productName === productName)?.shippedQty ?? 0;
    if (!flowOrder) return 0;
    const docs = purchaseDocs.filter((d) => d.childOrderCode === o.code);
    return packagesOf({ selfShipments: flowOrder.selfShipments }, docs)
      .reduce((sum, pk) => sum + pk.items.filter((x) => x.productName === productName).reduce((a, x) => a + x.qty, 0), 0);
  };
  /** 本次可发商品行（订单商品为准，剩余数量 0 的行置灰） */
  const lines = o.items.map((it) => ({
    productName: it.productName,
    productId: doc?.items.find((d) => d.productName === it.productName)?.productId ?? '',
    spec: it.spec,
    quantity: it.quantity,
    shipped: shippedOfProduct(it.productName),
  }));
  const shippedTotal = lines.reduce((s, l) => s + l.shipped, 0);
  const orderedTotal = lines.reduce((s, l) => s + l.quantity, 0);

  const submit = () => {
    if (mode === 'logistics' && (!company.trim() || !trackingNo.trim())) { setErr('请填写物流公司与物流单号'); return; }
    const picked = lines
      .map((l) => ({ ...l, send: Number(qty[l.productName] ?? 0) }))
      .filter((l) => l.send > 0);
    if (picked.length === 0) {
      /* 自行配送未填数量：默认把剩余可发数量全部发出 */
      if (mode === 'self') {
        lines.forEach((l) => {
          const remain = l.quantity - l.shipped;
          if (remain > 0) picked.push({ ...l, send: remain });
        });
      }
      if (picked.length === 0) { setErr('请至少填写一种商品的本次发货数量'); return; }
    }
    if (picked.some((l) => l.send > l.quantity - l.shipped)) { setErr('发货数量不能超过剩余可发数量'); return; }

    const logisticsCompany = mode === 'self' ? '自行配送' : company.trim();
    const logisticsNo = mode === 'self' ? '自送无单号' : trackingNo.trim();
    if (hasDoc) {
      const res = usePurchaseStore.getState().registerShipment(o.code, {
        logisticsCompany,
        trackingNo: logisticsNo,
        items: picked.filter((l) => l.productId).map((l) => ({ productId: l.productId, qty: l.send })),
        operator: getPartnerAuth()?.name,
      });
      if (!res.ok) { setErr(res.msg); return; }
      const r = useOrderFlowStore.getState().shipmentRegistered(flowId);
      onDone(r.msg || res.msg);
    } else {
      /* 无采购单关联：按商品数量登记本次发货（支持多次部分发货） */
      const r = useOrderFlowStore.getState().partnerShipmentRegistered(flowId, {
        logisticsCompany,
        trackingNo: logisticsNo,
        items: picked.map((l) => ({ productId: l.productId, productName: l.productName, qty: l.send })),
      });
      if (!r.ok) { setErr(r.msg); return; }
      onDone(r.msg);
    }
    onClose();
  };

  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 800, maxWidth: '94vw', height: '85vh', maxHeight: 'calc(100vh - 48px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>发货 · {flowOrder ? fulfillmentNoOf(flowOrder.code, flowOrder.parentCode) : fulfillmentNoOf(o.code)}</div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--space-3)' }}>
          客户 {o.customerName} · 收货 {o.receiver}（{o.receiverPhone}）· {o.receiverAddress}
          <br />已发 {shippedTotal} / {orderedTotal} 件：部分发货时发出部分取同 m 下下一个未用 n 生成新履约单，原履约单号保留给未发剩余；一次发货多包裹共享内部 shipmentId，不生成对外发货单号。
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {/* 发货方式 */}
          <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
            {([['self', '自行配送', '合作商自行送货上门，无需物流单号'], ['logistics', '物流公司', '填写物流公司与物流单号']] as const).map(([m, label, desc]) => (
              <label key={m} style={{ flex: 1, display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px', borderRadius: 'var(--radius-md)', cursor: 'pointer', border: `1px solid ${mode === m ? '#01795D' : 'var(--color-neutral-200)'}`, background: mode === m ? '#E6F2ED' : 'transparent' }}>
                <input type="radio" name="ship-mode" checked={mode === m} onChange={() => setMode(m)} style={{ marginTop: 3 }} />
                <span>
                  <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)' }}>{label}</span>
                  <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 2 }}>{desc}</span>
                </span>
              </label>
            ))}
          </div>
          {/* 按商品填本次发货数量（支持拆单：同一商品可分多批发货） */}
          <div>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)', marginBottom: 6 }}>本次发货数量（支持拆单：同一商品可分多批发货）</div>
            <table className="detail-inline-table" style={{ margin: 0 }}>
              <thead><tr><th style={{ width: 44 }}>序号</th><th style={{ width: 56 }}>图片</th><th>商品名称</th><th>规格</th><th>数量</th><th>已发</th><th>剩余</th><th>本次发货</th></tr></thead>
              <tbody>
                {lines.map((it, i) => {
                  const remain = it.quantity - it.shipped;
                  const prod = teaProducts.find((x) => x.id === (it as { productId?: string }).productId) ?? teaProducts.find((x) => x.name === it.productName);
                  const img = prod?.mainImages?.[0];
                  return (
                    <tr key={it.productName}>
                      <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                      <td>{img
                        ? <ZoomImage src={img} alt={productDisplayName(it.productName, (it as { productId?: string }).productId)} size={25} />
                        : <span title="无图" style={{ display: 'inline-block', width: 25, height: 25, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                      </td>
                      <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, (it as { productId?: string }).productId)}</td>
                      <td>{specOfProductName(it.productName, it.spec)}</td>
                      <td className="mono">{it.quantity}</td>
                      <td className="mono">{it.shipped}</td>
                      <td className="mono" style={{ color: remain > 0 ? '#9A7A1C' : 'var(--color-neutral-400)' }}>{remain}</td>
                      <td>
                        <input
                          className="filter-input mono" type="number" min={0} max={remain} disabled={remain <= 0}
                          placeholder={remain > 0 ? String(remain) : '—'}
                          value={qty[it.productName] ?? ''}
                          onChange={(e) => { setQty((f) => ({ ...f, [it.productName]: e.target.value })); setErr(''); }}
                          style={{ width: 90 }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          {mode === 'logistics' && (
            <div style={{ display: 'flex', gap: 'var(--space-3)', marginTop: 'var(--space-3)' }}>
              <div style={{ width: 180, flexShrink: 0 }}>
                <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 4 }}>物流公司 *</label>
                <select className="filter-input" style={{ width: '100%' }} value={company} onChange={(e) => { setCompany(e.target.value); setErr(''); }}>
                  <option value="">请选择物流公司</option>
                  {LOGISTICS_COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 4 }}>物流单号 *</label>
                <input className="filter-input mono" placeholder="物流单号" style={{ width: '100%' }} value={trackingNo} onChange={(e) => { setTrackingNo(e.target.value); setErr(''); }} />
              </div>
            </div>
          )}
          {!hasDoc && (
            <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>
              该订单无采购单商品明细关联，按填写数量登记本次发货。
            </div>
          )}
          </div>
          {err && <div style={{ marginTop: 'var(--space-3)', fontSize: 'var(--text-sm)', color: '#C62828' }}>{err}</div>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-3)', flexShrink: 0 }}>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          <Button onClick={submit}>{mode === 'self' ? '确认自行配送' : '确认发货'}</Button>
        </div>
      </div>
    </div>
  );
}

/** 退回弹窗：支持整单 / 部分退回（上限＝未发货数量）；退回部分生成新履约单，剩余部分沿用原单号 */
function ReturnDialog({ order, onClose, onDone }: {
  order: PartnerOrder;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const flowOrders = useOrderFlowStore((s) => s.orders);
  const extId = order.id.replace('ext_', '');
  const ext = flowOrders.find((x) => x.id === extId);
  const label = fulfillmentNoOf(order.code, ext?.parentCode);
  const pkgs = ext ? packagesOf(ext, purchaseDocs.filter((d) => d.childOrderCode === ext.code)) : [];
  const shippedOf = (name: string) => pkgs
    .reduce((s, p) => s + p.items.filter((x) => x.productName === name).reduce((a, x) => a + x.qty, 0), 0);
  const lines = order.items.map((it) => ({ ...it, shipped: shippedOf(it.productName), remain: Math.max(0, it.quantity - shippedOf(it.productName)) }));
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.productName, String(l.remain)])));
  const [err, setErr] = useState('');
  const shippedTotal = lines.reduce((s, l) => s + l.shipped, 0);
  const remainTotal = lines.reduce((s, l) => s + l.remain, 0);

  const submit = () => {
    const parts = lines
      .map((l) => ({ productName: l.productName, quantity: Number(qty[l.productName]) || 0 }))
      .filter((p) => p.quantity > 0);
    if (parts.length === 0) { setErr('请填写要退回的商品数量'); return; }
    const res = useOrderFlowStore.getState().splitBackOrder(extId, parts, { source: 'partner' });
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
              const prod = teaProducts.find((x) => x.id === (l as { productId?: string }).productId) ?? teaProducts.find((x) => x.name === l.productName);
              const img = prod?.mainImages?.[0];
              return (
                <tr key={l.productName}>
                  <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                  <td>{img
                    ? <ZoomImage src={img} alt={productDisplayName(l.productName, (l as { productId?: string }).productId)} size={25} />
                    : <span title="无图" style={{ display: 'inline-block', width: 25, height: 25, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                  </td>
                  <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(l.productName, (l as { productId?: string }).productId)}</td>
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

/** 合作商订单处理：平台转派订单 + 报备转入订单 + 分发转入（指定/报备/比单报名） */
export default function PartnerOrders() {
  const reports = useReportStore((s) => s.reports);
  /** 外部订单分发中心转入的订单（按当前登录合作商过滤） */
  const flowOrdersVersion = useOrderFlowStore((s) => s.orders);
  const compareVersion = useOrderFlowStore((s) => s.settings);
  const suppliers = useSupplierStore((s) => s.suppliers);
  /** 当前登录合作商：销售订单（转派 / 报备转入）仅服务商可查看，品牌商 / 供应商只看供货订单 */
  const me = useMemo(() => {
    const auth = getPartnerAuth();
    const myId = auth?.supplierId ?? suppliers.find((s) => s.terminal.enabled && s.terminal.username === auth?.username)?.id;
    return suppliers.find((s) => s.id === myId);
  }, [suppliers]);
  const isServicePartner = !!me?.types.includes('service');
  /** 报备规则自动转入的订单（仅当前服务商名下；商机订单由平台履约） */
  const transferred = useMemo(
    () => (isServicePartner ? getTransferredOrders(reports.filter((r) => r.partnerName === me?.name)) : []),
    [reports, isServicePartner, me?.name],
  );
  /** 每秒 tick：比单截止倒计时 + 截止后自动抽走 */
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      /* 到时自动定标：报名截止的比单由任一在线端（合作商 / 管理后台）触发评分 */
      useOrderFlowStore.getState().autoFinalizeCompare();
      setTick(Date.now());
    }, 1000);
    return () => clearInterval(t);
  }, []);
  const flowOrders = useMemo(() => {
    if (!isServicePartner || !me) return [];
    return getPartnerFlowOrders(me.id);
    // tick 依赖：比单订单截止后自动从待接单抽走（每秒刷新计算）
  }, [flowOrdersVersion, isServicePartner, me, compareVersion, tick]);

  /** 平台转派的手动订单 */
  const [manualOrders, setManualOrders] = useState<PartnerOrder[]>(initialOrders);
  /** 转入订单的状态覆盖（接单/发货等操作仅存于本次会话） */
  const [transferOverrides, setTransferOverrides] = useState<Record<string, PartnerOrderStatus>>({});
  const [keyword, setKeyword] = useState('');
  const [filterDelivery, setFilterDelivery] = useState('');
  const [filterCoop, setFilterCoop] = useState('');
  const [filterStatus, setFilterStatus] = useState('pending');
  /** 全部状态下的附加筛选：客户 / 收件地区（省/市/县三联）/ 下单日期范围 */
  const [filterCustomer, setFilterCustomer] = useState('');
  const [filterProv, setFilterProv] = useState('');
  const [filterCity, setFilterCity] = useState('');
  const [filterDist, setFilterDist] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  /** 分页 */
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selected, setSelected] = useState<PartnerOrder | null>(null);
  /** 详情页入仓配送：入仓信息 / 收货信息 两个 tab 切换 */
  const [contactTab, setContactTab] = useState<'warehouse' | 'receiver'>('warehouse');
  useEffect(() => { setContactTab('warehouse'); }, [selected?.id]);
  /** 弹窗：比单报名 / 比单管理 / 发货 / 退货处理 */
  const [signUpOf, setSignUpOf] = useState<SignUpDialogState | null>(null);
  /** 待接单比单订单取消确认 */
  const [cancelCompareOf, setCancelCompareOf] = useState<PartnerOrder | null>(null);
  const [compareMgmtOpen, setCompareMgmtOpen] = useState(false);
  const [returnsOpen, setReturnsOpen] = useState(false);
  const [shipOf, setShipOf] = useState<ShipDialogState | null>(null);
  /** 待接单：接单确认弹窗 / 退回确认弹窗 */
  const [acceptOf, setAcceptOf] = useState<PartnerOrder | null>(null);
  const [returnOf, setReturnOf] = useState<PartnerOrder | null>(null);
  /** 确认妥投弹窗（发货单行 / 整单） */
  const [deliverConfirm, setDeliverConfirm] = useState<{ order: PartnerOrder; row?: PartnerRow } | null>(null);
  /** 商品图片大图预览 */
  const [imgPreview, setImgPreview] = useState<string | null>(null);
  /** 表头列宽（默认固定为设计宽度，可拖拽表头短竖线调整） */
  const [colWidths, setColWidths] = useState<number[]>(() => ORDER_TABLE_COLS.map((c) => c.width));
  const [resizingIdx, setResizingIdx] = useState<number | null>(null);
  /** 列被拖拽缩窄后启用内容换行（配合 index.css 中 table[data-col-resized="1"] 规则） */
  const [colResized, setColResized] = useState(false);
  const resizeRef = useRef<{ idx: number; startX: number; startW: number } | null>(null);
  const startColResize = (idx: number) => (e: ReactMouseEvent) => {
    e.preventDefault();
    resizeRef.current = { idx, startX: e.clientX, startW: colWidths[idx] };
    setResizingIdx(idx);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    const onMove = (ev: MouseEvent) => {
      const drag = resizeRef.current;
      if (!drag) return;
      const next = Math.max(MIN_COL_WIDTH, drag.startW + ev.clientX - drag.startX);
      if (next < drag.startW) setColResized(true);
      setColWidths((prev) => prev.map((w, i) => (i === drag.idx ? next : w)));
    };
    const onUp = () => {
      resizeRef.current = null;
      setResizingIdx(null);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  const tableWidth = colWidths.reduce((acc, w) => acc + w, 0);
  const [msg, setMsg] = useState('');
  const flash = (text: string) => { setMsg(text); setTimeout(() => setMsg(''), 3500); };
  /** 一键复制字段内容 */
  const copyField = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`已复制${label}`);
    } catch {
      flash('复制失败，请手动复制');
    }
  };

  const allOrders = useMemo(() => [
    ...flowOrders,
    ...transferred.map((t) => (transferOverrides[t.id] ? { ...t, status: transferOverrides[t.id]! } : t)),
    ...(isServicePartner ? manualOrders : []),
  ], [flowOrders, transferred, transferOverrides, manualOrders, isServicePartner]);

  /** 采购单版本：发货单登记后列表同步刷新 */
  const purchaseDocs = usePurchaseStore((st) => st.docs);
  /** 全部退货单：用于判定平台流转订单是否已退货（按履约单 id / 编号关联） */
  const returns = useReturnStore((st) => st.returns);
  /** 销售结算单：履约单已进入结算单即视为已启动结算（「结算中」页签） */
  const salesStatements = useSettlementStore((st) => st.salesStatements);
  /** 平台流转订单（ext_）→ 外部订单，用于按履约单号汇总成行 */
  const extById = useMemo(() => {
    const m = new Map<string, ExternalOrder>();
    flowOrdersVersion.forEach((o) => m.set(o.id, o));
    return m;
  }, [flowOrdersVersion]);

  /** 合作商订单 → 平台流转外部订单（ext_ / transfer_ 前缀对应，用于物流轨迹按真实收件地生成） */
  const extOf = (po: PartnerOrder): ExternalOrder | undefined => {
    if (po.id.startsWith('ext_')) return extById.get(po.id.slice(4));
    if (po.id.startsWith('transfer_')) return flowOrdersVersion.find((x) => x.code === po.code);
    return undefined;
  };

  /** 客户下拉选项（当前筛选范围内订单客户去重） */
  const customerOptions = useMemo(() => {
    const scope = allOrders.filter(o => {
      if (filterDelivery && o.deliveryMode !== filterDelivery) return false;
      if (filterCoop && o.coopMode !== filterCoop) return false;
      return true;
    });
    return [...new Set(scope.map((o) => o.customerName))];
  }, [allOrders, filterDelivery, filterCoop]);

  /** 展示用销售履约单号：平台流转订单按其履约身份派生，非流转样例单按未拆分默认履约单（-LY11）展示 */
  const fulfillmentLabelOf = (o: PartnerOrder): string => fulfillmentNoOf(o.code, extOf(o)?.parentCode);

  /** 订单级筛选（配送方式 / 合作模式 / 客户 / 收件地区 / 下单日期）：不含量状态与关键字 */
  const baseOrders = useMemo(() => allOrders.filter(o => {
    if (filterDelivery && o.deliveryMode !== filterDelivery) return false;
    if (filterCoop && o.coopMode !== filterCoop) return false;
    if (filterCustomer && o.customerName !== filterCustomer) return false;
    // 收件地区三联（省市县，兼容"南京/南京市"写法）
    if (filterProv) {
      const region = o.customerRegion ?? '';
      if (!region.includes(filterProv)) return false;
      if (filterCity && !region.includes(filterCity.replace(/市$/, ''))) return false;
      if (filterDist && !region.includes(filterDist) && !(o.receiverAddress ?? '').includes(filterDist)) return false;
    }
    // 下单日期范围（含当日）
    if (dateFrom && o.orderDate < dateFrom) return false;
    if (dateTo && o.orderDate > dateTo) return false;
    return true;
  }), [allOrders, filterDelivery, filterCoop, filterCustomer, filterProv, filterCity, filterDist, dateFrom, dateTo]);

  /**
   * 列表记录（唯一索引＝销售履约单号，一履约单一行）：
   * 平台流转订单按履约单展示，行内聚合多个内部包裹与发货进度；
   * 报备转入 / 手工订单无平台履约数据，按单条记录展示。
   */
  const displayRows = useMemo(() => {
    const out: PartnerRow[] = [];
    baseOrders.forEach((po) => {
      const ext = po.id.startsWith('ext_') ? extById.get(po.id.replace('ext_', '')) : undefined;
      if (ext) {
        const g = buildFulfillGroup(ext, purchaseDocs, returns);
        /* 结算中：已发起对账结算（结算标记）或已进入销售结算单（对账单已生成），且回款尚未全部完成 */
        const settled = !!po.settled;
        const settling = !settled && (!!ext.settlementStarted || !!statementOfOrder(salesStatements, ext.id));
        g.rows.forEach((r) => out.push({
          key: `${po.id}|${r.key}`,
          groupKey: po.id,
          fulfillmentCode: r.fulfillmentCode,
          o: po,
          /* 比单中标的订单履约单仍停在待接单阶段，合作商端直接按已接单展示（可发货） */
          status: r.status === 'pending_accept' && isAwardedCompareOrder(po) ? 'accepted' : r.status,
          rowKind: r.rowKind,
          shipment: r.shipment,
          qty: r.qty,
          packages: g.packages,
          orderedQty: g.orderedQty,
          shippedQty: g.shippedQty,
          remainingQty: g.remainingQty,
          groupIndex: r.groupIndex,
          settled,
          settling,
        }));
        return;
      }
      const ordered = po.items.reduce((s, it) => s + it.quantity, 0);
      const st = rowStatusOfPartner(po.status);
      /* 已发货及之后：无平台发货明细的报备转入 / 手工单合成一张内部包裹（对外仍只展示履约单号） */
      const shipped = ['shipped', 'delivered', 'confirmed'].includes(st);
      const no = shipped ? `PKG-${po.code}` : '';
      const pkgs = shipped ? [virtualPartnerPackageOf(po, no, st)] : [];
      out.push({
        key: `${po.id}|${no}`,
        groupKey: po.id,
        fulfillmentCode: fulfillmentNoOf(po.code),
        o: po,
        status: st,
        rowKind: shipped ? 'shipment' : 'stay',
        shipment: pkgs[0],
        qty: ordered,
        packages: pkgs,
        orderedQty: ordered,
        shippedQty: shipped ? ordered : 0,
        remainingQty: shipped ? 0 : ordered,
        groupIndex: 0,
        settled: !!po.settled,
        settling: false,
      });
    });
    return out;
  }, [baseOrders, extById, purchaseDocs, returns, salesStatements]);

  /** 关键字：命中履约单号 / 客户 / 收货人 / 包裹内部标识 / 快递单号 */
  const rows = useMemo(() => {
    const kw = keyword.trim();
    if (!kw) return displayRows;
    return displayRows.filter((r) =>
      r.fulfillmentCode.includes(kw)
      || r.o.code.includes(kw)
      || r.packages.some((p) => p.no.includes(kw) || p.trackingNo.includes(kw))
      || r.o.customerName.includes(kw) || r.o.receiver.includes(kw));
  }, [displayRows, keyword]);

  /** 记录是否属于某状态 Tab：结算中 / 已结算按履约单结算标记，其余按行状态（比单中为待接单，中标后为已接单） */
  const inStatusTab = (r: PartnerRow, key: string): boolean =>
    key === 'settling' ? r.settling
      : key === 'settled' ? r.settled
        : ROW_TAB[r.status] === key;

  /** 各状态 Tab 的记录数 */
  const statusCounts = useMemo(() => {
    const c: Record<string, number> = {};
    STATUS_TABS.forEach(t => {
      c[t.key] = t.key === '' ? rows.length : rows.filter((r) => inStatusTab(r, t.key)).length;
    });
    return c;
  }, [rows]);

  const filtered = useMemo(
    () => (filterStatus === '' ? rows : rows.filter((r) => inStatusTab(r, filterStatus))),
    [rows, filterStatus],
  );
  const pagedRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  /** 行内展开的发货记录（按唯一索引） */
  /** 物流跟踪弹窗（点击列表「包裹物流」列的物流公司 / 单号） */
  const [logView, setLogView] = useState<LogisticsView | null>(null);
  useEffect(() => { setPage(1); }, [keyword, filterDelivery, filterCoop, filterStatus, pageSize, filterCustomer, filterProv, filterCity, filterDist, dateFrom, dateTo]);

  /** 履约单发货进度（订单级汇总，供详情抽屉与汇总行复用） */
  const progressOf = (po: PartnerOrder) => {
    const ext = po.id.startsWith('ext_') ? extById.get(po.id.replace('ext_', '')) : undefined;
    const g = ext ? buildFulfillGroup(ext, purchaseDocs, returns) : null;
    const ordered = g?.orderedQty ?? po.items.reduce((s, it) => s + it.quantity, 0);
    let packages = g?.packages ?? [];
    let shipped = g?.shippedQty ?? 0;
    if (!g) {
      /* 非平台流转订单：已发货及之后合成一个内部包裹，与列表口径一致 */
      const st = rowStatusOfPartner(po.status);
      if (['shipped', 'delivered', 'confirmed'].includes(st)) {
        packages = [virtualPartnerPackageOf(po, `PKG-${po.code}`, st)];
        shipped = ordered;
      }
    }
    return {
      packages, ordered, shipped,
      fullyShipped: ordered > 0 && shipped >= ordered,
      delivered: packages.filter((p) => p.status !== 'shipped').length,
      confirmed: packages.filter((p) => p.status === 'confirmed').length,
    };
  };

  const transferCount = transferred.length;
  /** 当前登录合作商 ID / 名称（比单报名用） */
  const myId = useMemo(() => {
    const auth = getPartnerAuth();
    return auth?.supplierId ?? suppliers.find((s) => s.terminal.enabled && s.terminal.username === auth?.username)?.id ?? '';
  }, [suppliers]);
  const myName = useMemo(() => suppliers.find((s) => s.id === myId)?.name ?? '', [suppliers, myId]);

  /** 我参加过的比单订单（报名过或中单）—— 比单管理弹窗数据 */
  const myCompareOrders = useMemo(() => allOrders.filter((o) =>
    (o.transferKind === 'compare' && (o.compareSigned || o.status !== 'pending' || o.status === 'pending' && o.compareSigned)) ||
    (o.compareMyQuote !== undefined),
  ), [allOrders]);

  /** 退货单（本合作商）：退货处理弹窗数据；处理中 = 未完成 / 未拒绝。仅统计管理后台推送给本合作商的（handlerType='partner'） */
  const myReturns = returns.filter((r) => r.handlerType === 'partner' && r.supplierId === myId);
  const processingReturns = myReturns.filter((r) => !['completed', 'rejected'].includes(r.status)).length;

  const updateStatus = (id: string, status: PartnerOrderStatus) => {
    if (id.startsWith('ext_')) {
      // 外部订单分发中心转入的订单：状态回写 orderFlowStore（结算自动写积分台账）
      useOrderFlowStore.getState().advancePartner(id.replace('ext_', ''), status);
    } else if (id.startsWith('transfer_')) {
      setTransferOverrides((prev) => ({ ...prev, [id]: status }));
    } else {
      setManualOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
    }
    setSelected((prev) => (prev && prev.id === id ? { ...prev, status } : prev));
  };

  const statusPill = (status: PartnerOrderStatus) => statusPillOf(status);

  /** 平台流转订单操作后刷新详情抽屉状态（与履约单状态同口径） */
  const syncSelectedByFlow = (poId: string) => {
    const ext = useOrderFlowStore.getState().orders.find((x) => x.id === poId.replace('ext_', ''));
    const stage = ext?.fulfillment?.stage;
    const st: PartnerOrderStatus | undefined = stage === 'accepted' ? 'accepted'
      : stage === 'shipping' ? 'shipping'
        : stage === 'transit' ? 'transit'
          : stage === 'confirmed' ? 'confirmed' : undefined;
    if (st) setSelected((prev) => (prev && prev.id === poId ? { ...prev, status: st } : prev));
  };

  /** 按发货单确认妥投（发货单行）：全部发出且全部发货单妥投后履约单进入已妥投 */
  const deliverShipmentOf = (r: PartnerRow) => {
    if (!r.o.id.startsWith('ext_')) { updateStatus(r.o.id, 'transit'); return; }
    /* 合成包裹（历史 / 演示订单）无真实包裹 ID，按整单推进妥当处理 */
    const shipmentId = r.shipment && !r.shipment.id.startsWith('virtual_') ? r.shipment.id : undefined;
    const res = useOrderFlowStore.getState().deliverSelfShipment(r.o.id.replace('ext_', ''), shipmentId);
    if (res.msg) flash(res.msg);
    syncSelectedByFlow(r.o.id);
  };

  /** 确认妥投（整单）：平台转派订单回写履约单（全部发出且全部发货单妥投才进入已妥投）；其余订单本地推进 */
  const confirmDelivered = (o: PartnerOrder) => {
    if (o.id.startsWith('ext_')) {
      const res = useOrderFlowStore.getState().deliverSelfShipment(o.id.replace('ext_', ''));
      if (res.msg) flash(res.msg);
      syncSelectedByFlow(o.id);
    } else updateStatus(o.id, 'transit');
  };

  /** 操作按钮（按「履约单 × 发货单」记录维度） */
  const rowActions = (r: PartnerRow) => {
    const o = r.o;
    const platformHandled = o.transferKind === 'order-opportunity';
    if (platformHandled) return <Button size="sm" onClick={() => setSelected(o)}>查看</Button>;
    /* 发货单行：运输中可确认妥投；已妥投由管理后台按发货单确认收货 */
    if (r.rowKind === 'shipment') {
      return (
        <>
          {r.status === 'shipped' && <Button size="sm" className="btn-secondary-fill" onClick={() => setDeliverConfirm({ order: o, row: r })}>确认妥投</Button>}
          {r.status === 'delivered' && <span style={{ fontSize: 12, color: 'var(--color-neutral-400)', alignSelf: 'center' }}>待客户确认收货</span>}
          <Button size="sm" onClick={() => setSelected(o)}>查看</Button>
        </>
      );
    }
    if (r.status === 'cancelled' || r.status === 'returned') return <Button size="sm" onClick={() => setSelected(o)}>查看</Button>;
    if (r.status === 'confirmed') return <Button size="sm" onClick={() => setSelected(o)}>查看</Button>;
    if (r.status === 'delivered') {
      return (
        <>
          <span style={{ fontSize: 12, color: 'var(--color-neutral-400)', alignSelf: 'center' }}>已全部妥投 · 管理后台按包裹确认收货</span>
          <Button size="sm" onClick={() => setSelected(o)}>查看</Button>
        </>
      );
    }
    /* 待接单：比单报名 / 接单 / 退回 */
    if (r.status === 'pending_accept') {
      if (o.transferKind === 'compare') {
        return (
          <>
            {o.compareSigned ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary-fill"
                  onClick={() => setSignUpOf({ order: o })}
                  title="点击查看报名情况"
                >
                  已报名
                </button>
                {/* 仅已报名展示报名截止倒计时，紧靠按钮同一行 */}
                {o.compareDeadline !== undefined && (
                  <span className="mono" style={{ fontSize: 11, color: 'var(--pk-ink3)', whiteSpace: 'nowrap' }}>
                    [{countdownOf(o.compareDeadline, tick).replace(/\s+/g, '')}]
                  </span>
                )}
              </span>
            ) : (
              <>
                <Button size="sm" className="btn-secondary-fill" onClick={() => setSignUpOf({ order: o })}>报名</Button>
                <Button size="sm" onClick={() => setCancelCompareOf(o)}>取消</Button>
              </>
            )}
            <Button size="sm" onClick={() => setSelected(o)}>查看</Button>
          </>
        );
      }
      return (
        <>
          <Button size="sm" className="btn-secondary-fill" onClick={() => setAcceptOf(o)}>接单</Button>
          {o.id.startsWith('ext_') && <Button size="sm" onClick={() => setReturnOf(o)}>退回</Button>}
          <Button size="sm" onClick={() => setSelected(o)}>查看</Button>
        </>
      );
    }
    /* 已接单（含部分发货的剩余部分）：继续发货；有在途发货单可确认妥投；未发部分可退回 */
    return (
      <>
        <Button size="sm" className="btn-secondary-fill" onClick={() => setShipOf({ order: o, mode: 'logistics', company: '', trackingNo: '', qty: {}, err: '' })}>发货</Button>
        {o.id.startsWith('ext_') && r.remainingQty > 0 && <Button size="sm" onClick={() => setReturnOf(o)}>退回</Button>}
        {r.packages.some((pk) => pk.status === 'shipped') && <Button size="sm" className="btn-secondary-fill" onClick={() => setDeliverConfirm({ order: o })}>确认妥投</Button>}
        <Button size="sm" onClick={() => setSelected(o)}>查看</Button>
      </>
    );
  };

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="合作商终端 · 订单处理"
        title="销售订单"
        desc="订单来源：指定 / 报备 / 比单（转派仅服务商承接；进行中的比单订单：未报名状态为「待接单」并可点击「报名」参与，已报名状态为「比单中」，已报名点击「已报名」可查看报名情况，且「已报名」按钮后展示报名截止倒计时，比单中标后归入已接单并进入履约）。配送方式：直送订单（服务商直发客户）与入仓订单（先入合作仓再发）；合作模式：扣点模式 / 差价模式（分发时确定）。列表按「销售履约单号」唯一（一履约单一行，不展示发货单号、不设分组）：一次发货可含多个内部包裹并共享内部 shipmentId；部分发货时发出部分取同 m 下下一个未用 n 生成新履约单，原履约单号保留给未发剩余。已取消＝下单人在订单还未开始发货时取消；已退货＝下单人在订单已经开始运输时发起退货；「退回」是把分发到名下的订单退回管理后台重新分发，不属于取消或退货。"
      />

      {/* 订单状态 Tab 卡片 */}
      <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
        {STATUS_TABS.map(t => (
          <button key={t.key || 'all'} className={`tab-card-simple${filterStatus === t.key ? ' active' : ''}`} onClick={() => setFilterStatus(t.key)}>
            {t.icon}
            {t.label}
            <span className="tab-card-simple-count">{statusCounts[t.key] ?? 0} 条</span>
          </button>
        ))}
      </div>

      {/* 筛选 + 比单管理 */}
      {msg && <div style={{ marginBottom: 'var(--space-3)', padding: '8px 14px', background: '#E8F5E9', color: '#01795D', borderRadius: 10, fontSize: 13, fontWeight: 500 }}>{msg}</div>}

      <div className="pk-panel">
        <div className="pk-panel-head" style={{ flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
          <input className="filter-input" placeholder="搜索履约单号 / 客户 / 收货人..." value={keyword} onChange={e => setKeyword(e.target.value)} style={{ width: 230, height: 32, fontSize: 13 }} />
          <span style={{ fontSize: 13, color: 'var(--pk-ink2)', fontWeight: 500 }}>配送方式：</span>
          <select className="filter-select" value={filterDelivery} onChange={e => setFilterDelivery(e.target.value)} style={{ height: 32, fontSize: 13 }}>
            <option value="">全部</option>
            <option value="direct">直送订单</option>
            <option value="warehouse">入仓订单</option>
          </select>
          <span style={{ fontSize: 13, color: 'var(--pk-ink2)', fontWeight: 500 }}>合作模式：</span>
          <select className="filter-select" value={filterCoop} onChange={e => setFilterCoop(e.target.value)} style={{ height: 32, fontSize: 13 }}>
            <option value="">全部</option>
            <option value="supplier">差价模式</option>
            <option value="service">扣点模式</option>
          </select>
          {filterStatus === '' && (
            <>
              <span style={{ fontSize: 13, color: 'var(--pk-ink2)', fontWeight: 500 }}>客户：</span>
              <select className="filter-select" value={filterCustomer} onChange={e => setFilterCustomer(e.target.value)} style={{ height: 32, fontSize: 13, maxWidth: 170 }}>
                <option value="">全部</option>
                {customerOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <span style={{ fontSize: 13, color: 'var(--pk-ink2)', fontWeight: 500 }}>收件地区：</span>
              <select className="filter-select" value={filterProv} onChange={e => { setFilterProv(e.target.value); setFilterCity(''); setFilterDist(''); }} style={{ height: 32, fontSize: 13 }}>
                <option value="">省份</option>
                {PROVINCE_NAMES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <select className="filter-select" disabled={!filterProv} value={filterCity} onChange={e => { setFilterCity(e.target.value); setFilterDist(''); }} style={{ height: 32, fontSize: 13 }}>
                <option value="">地市</option>
                {(filterProv ? getCities(filterProv).map((c) => c.name) : []).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select className="filter-select" disabled={!filterCity} value={filterDist} onChange={e => setFilterDist(e.target.value)} style={{ height: 32, fontSize: 13 }}>
                <option value="">区县</option>
                {(filterProv && filterCity ? getDistricts(filterProv, filterCity) : []).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <span style={{ fontSize: 13, color: 'var(--pk-ink2)', fontWeight: 500 }}>下单日期：</span>
              <input className="filter-input" type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} style={{ height: 32, fontSize: 13 }} title="开始日期（含当日）" />
              <span style={{ fontSize: 12, color: 'var(--pk-ink3)' }}>至</span>
              <input className="filter-input" type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} style={{ height: 32, fontSize: 13 }} title="结束日期（含当日）" />
            </>
          )}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
            <Button onClick={() => setCompareMgmtOpen(true)}>比单管理</Button>
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <Button onClick={() => setReturnsOpen(true)} title="退货处理（处理客户退货）">退货处理</Button>
              {processingReturns > 0 && (
                <span
                  title={`处理中的退货单数 ${processingReturns}（已完成 / 已拒绝不计数）`}
                  style={{
                    position: 'absolute', top: -7, right: -7, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600,
                    background: 'var(--color-semantic-error)', color: '#fff', border: '2px solid #fff', lineHeight: 1, zIndex: 1,
                  }}
                >{processingReturns}</span>
              )}
            </span>
          </div>
        </div>
        <div className="pk-panel-body">
        <div className="pk-table-panel" style={{ margin: 0 }}>
        <HScrollBox className="table-wrapper">
        <table data-col-resized={colResized ? '1' : undefined} style={{ width: tableWidth, minWidth: tableWidth, tableLayout: 'fixed' }}>
          <colgroup>
            {/* 合作商工作台：一张履约单一行，唯一记录键为销售履约单号；不展示销售单号与发货单号 */}
            {colWidths.map((w, i) => <col key={ORDER_TABLE_COLS[i].label} style={{ width: w }} />)}
          </colgroup>
          <thead>
            <tr>
              {ORDER_TABLE_COLS.map((c, i) => (
                <th key={c.label} style={{ position: 'relative' }}>
                  {c.label}
                  {i < ORDER_TABLE_COLS.length - 1 && (
                    <span
                      className={`pk-col-resizer${resizingIdx === i ? ' is-dragging' : ''}`}
                      title="拖拽调整列宽"
                      onMouseDown={startColResize(i)}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pagedRows.map((r, idx) => {
              const o = r.o;
              const platformHandled = o.transferKind === 'order-opportunity';
              /** 品类数：本履约单内含有的不同商品数 */
              const categoryCount = new Set(o.items.map((it) => it.productId || it.productName)).size;
              /* 副标签：仅部分发货时提示；待发剩余件数不再展示 */
              const subLabel = r.rowKind === 'stay' && r.status === 'accepted' && r.shippedQty > 0 && r.remainingQty > 0
                ? `部分发货 · 已发 ${r.shippedQty}/${r.orderedQty} 件`
                : '';
              return (
                <Fragment key={r.key}>
                <tr>
                  <td className="mono" style={{ color: 'var(--pk-ink3)' }}>{(page - 1) * pageSize + idx + 1}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                      <span className="cell-mono-emph">{r.fulfillmentCode}</span>
                      {platformHandled && <Pill tone="blue">平台履约</Pill>}
                    </div>
                  </td>
                  <td className="cell-emph" title={o.customerName} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.customerName}</td>
                  <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{salesPathLabelOf(o)}</td>
                  <td
                    style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                    title={productDisplayName(o.items[0].productName, (o.items[0] as { productId?: string }).productId)}
                  >
                    {productDisplayName(o.items[0].productName, (o.items[0] as { productId?: string }).productId)}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <span className="mono" style={{ fontSize: 'var(--text-sm)' }}>{categoryCount}种/{r.orderedQty}份</span>
                  </td>
                  <td className="mono" style={{ fontWeight: 'var(--font-semibold)', color: 'var(--pk-accent)' }}>{money(o.totalAmount)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {o.receiver} / <span className="mono">{o.receiverPhone}</span>
                  </td>
                  <td style={{ fontSize: 13 }}>{regionTextOf(o.customerRegion, o.receiverAddress)}</td>
                  <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{PARTNER_COOP_LABELS[o.coopMode]}</td>
                  <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{o.transferKind ? SOURCE_TYPE_LABELS[o.transferKind] : '—'}</td>
                  <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{PARTNER_DELIVERY_LABELS[o.deliveryMode]}</td>
                  {/* 包裹物流：多包裹时主行展示首个包裹物流，其余在详情中查看；未发货显示「—」 */}
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {r.shipment && r.shipment.logisticsCompany && r.shipment.logisticsCompany !== '—'
                      ? <span
                          style={{ fontSize: 13, color: 'var(--pk-accent)', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted' }}
                          title="点击查看物流详情"
                          onClick={() => setLogView(logisticsViewOf(extOf(r.o) ?? (r.o as unknown as ExternalOrder), {
                            company: r.shipment!.logisticsCompany,
                            tracking: r.shipment!.trackingNo,
                            status: r.shipment!.status,
                            shippedAt: r.shipment!.shippedAt,
                            warehouseName: r.shipment!.kind === 'self' ? r.shipment!.sourceName : undefined,
                            supplierName: r.shipment!.kind === 'po' ? r.shipment!.sourceName : undefined,
                          }))}
                        >
                          {r.shipment.logisticsCompany}
                          {r.shipment.trackingNo && r.shipment.trackingNo !== '—' && <>：<span className="mono">{r.shipment.trackingNo}</span></>}
                        </span>
                      : <span style={{ color: 'var(--pk-ink3)' }}>—</span>}
                  </td>
                  {/* 状态：记录状态 + 进度副标签（部分发货 / 本单件数） */}
                  <td>
                    {isCompareRow(r)
                      ? compareStatusPillOf(o)
                      : <Pill tone={ROW_STATUS_TONE[r.status]}>{ROW_STATUS_META[r.status].label}</Pill>}
                    {subLabel && <div style={{ fontSize: 12, color: 'var(--pk-ink3)', marginTop: 2, whiteSpace: 'nowrap' }}>{subLabel}</div>}
                  </td>
                  <td className="cell-muted" style={{ whiteSpace: 'nowrap' }}>{o.orderDate}</td>
                  <td><div className="row-actions pk-row-actions">{rowActions(r)}</div></td>
                </tr>
                </Fragment>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={ORDER_TABLE_COLS.length} style={{ textAlign: 'center', color: 'var(--pk-ink3)', padding: '28px 0' }}>暂无订单</td></tr>
            )}
          </tbody>
        </table>
        </HScrollBox>
        </div>
        {(filtered.length > 0) && (
          <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="条记录" />
        )}
        </div>
      </div>

      {/* 订单详情抽屉 */}
      <DetailDrawer
        open={!!selected}
        onClose={() => setSelected(null)}
        badge="PO"
        title={selected ? fulfillmentLabelOf(selected) : ''}
        statusTag={selected ? (isComparePendingOrder(selected) ? compareStatusPillOf(selected) : statusPill(selected.status)) : null}
        subtitle={selected ? (
          <span style={{ color: 'var(--color-module-current-base)', fontWeight: 'normal' }}>
            {`${selected.customerName} · ${PARTNER_DELIVERY_LABELS[selected.deliveryMode]} · ${PARTNER_COOP_LABELS[selected.coopMode]}${selected.transferKind ? ` · ${SOURCE_TYPE_LABELS[selected.transferKind]}` : ''} · ${salesPathTextOf(selected)}`}
          </span>
        ) : ''}
        hideFooter
        footer={
          selected && (
            <>
              <Button variant="ghost" onClick={() => setSelected(null)}>关闭</Button>
              {isComparePendingOrder(selected) && (
                <Button onClick={() => {
                const target = selected;
                setSelected(null);
                setSignUpOf({ order: target });
              }}>{selected.compareSigned ? '查看报名' : '报名'}</Button>
              )}
              {selected.transferKind !== 'order-opportunity' && selected.status === 'pending' && !isComparePendingOrder(selected) && (
                <>
                  <Button onClick={() => setReturnOf(selected)}>退回</Button>
                  <Button className="btn-secondary-fill" onClick={() => setAcceptOf(selected)}>接单</Button>
                </>
              )}
              {selected.status === 'accepted' && <Button className="btn-secondary-fill" onClick={() => setShipOf({ order: selected, mode: 'logistics', company: '', trackingNo: '', qty: {}, err: '' })}>发货</Button>}
              {selected.status === 'accepted' && selected.id.startsWith('ext_') && <Button onClick={() => setReturnOf(selected)}>退回</Button>}
              {(selected.status === 'shipping' || (selected.status === 'accepted' && progressOf(selected).packages.some((pk) => pk.status === 'shipped'))) && (
                <Button className="btn-secondary-fill" onClick={() => setDeliverConfirm({ order: selected })}>确认妥投</Button>
              )}
              {selected.status === 'transit' && <span style={{ fontSize: 12, color: 'var(--color-neutral-400)', alignSelf: 'center' }}>已妥投 · 待管理后台确认收货</span>}
            </>
          )
        }
      >
        {selected && (
          <>
            {/* 商品明细置顶：合作商打开订单先看到要发什么；不展示平台对客户的市场价 / 销售报价 */}
            {(() => {
              const progress = progressOf(selected);
              const hasQuote = selected.items.some((it) => it.quotePrice !== undefined);
              return (
                <DrawerSection title={`商品明细（${selected.items.length} 种 · 已发 ${progress.shipped}/${progress.ordered} 件）`}>
                  <table className="detail-inline-table">
                    <thead>
                      <tr>
                        <th style={{ width: 44 }}>序号</th><th style={{ width: 84 }}>图片</th><th>商品名称</th><th style={{ width: 90 }}>品牌</th>
                        <th style={{ width: 110 }}>规格</th><th style={{ width: 80 }}>数量</th><th style={{ width: 120 }}>单价（结算价）</th>
                        {hasQuote && <th style={{ width: 100 }}>报价</th>}
                        <th style={{ width: 100, textAlign: 'right' }}>小计</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.items.map((it, i) => {
                        const prod = teaProducts.find((x) => x.id === (it as { productId?: string }).productId) ?? teaProducts.find((x) => x.name === it.productName);
                        const img = prod?.mainImages?.[0];
                        return (
                          <tr key={i}>
                            <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                            <td>{img
                              ? <img
                                  src={img}
                                  alt={productDisplayName(it.productName, (it as { productId?: string }).productId)}
                                  title="点击查看大图"
                                  onClick={() => setImgPreview(img)}
                                  style={{ width: 50, height: 50, minWidth: 50, maxWidth: 50, objectFit: 'cover', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-neutral-100)', cursor: 'zoom-in', boxSizing: 'border-box' }}
                                />
                              : <span style={{ display: 'inline-flex', width: 50, height: 50, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--color-neutral-400)' }}>无图</span>}
                            </td>
                            <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, (it as { productId?: string }).productId)}</td>
                            <td>{prod?.brand ?? '—'}</td>
                            <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{specOfProductName(it.productName, it.spec)}</td>
                            <td className="mono">{it.quantity}</td>
                            <td className="mono">
                              {money(it.price)}
                              {it.settlementPrice !== undefined && (
                                <span style={{ color: 'var(--color-neutral-500)', fontSize: 'var(--text-xs)' }}>（{money(it.settlementPrice)}）</span>
                              )}
                            </td>
                            {hasQuote && <td className="mono">{it.quotePrice !== undefined ? money(it.quotePrice) : '—'}</td>}
                            <td className="mono" style={{ textAlign: 'right', fontWeight: 'var(--font-medium)' }}>{money(it.price * it.quantity)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div style={{ fontSize: 'var(--text-sm)', textAlign: 'right', borderTop: '1px solid var(--color-neutral-100)', marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)' }}>
                    合计：<strong className="mono" style={{ color: 'var(--pk-accent)', fontSize: 'var(--text-md)' }}>{money(selected.items.reduce((sum, it) => sum + it.price * it.quantity, 0))}</strong>
                  </div>
                </DrawerSection>
              );
            })()}

            {selected.deliveryMode !== 'warehouse' && (
              <DrawerSection
                title={(
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span>收货信息</span>
                    <button
                      type="button"
                      className="pk-link"
                      style={{ fontSize: 12, background: 'none', border: 0, padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: 'var(--color-module-current-secondary)' }}
                      onClick={() => copyField(
                        `收货人：${selected.receiver}\n联系电话：${selected.receiverPhone}\n详细地址：${selected.receiverAddress}`,
                        '一键复制完成',
                      )}
                    >一键复制</button>
                  </span>
                )}
              >
                <InfoGrid cols={4}>
                  <InfoItem label="收货人">{selected.receiver}</InfoItem>
                  <InfoItem label="联系电话" mono>{selected.receiverPhone}</InfoItem>
                  <InfoItem label="收货地区">{regionTextOf(selected.customerRegion, selected.receiverAddress)}</InfoItem>
                  <InfoItem label="详细地址">{selected.receiverAddress || '—'}</InfoItem>
                  <InfoItem label="备注" span={4}>{selected.remark || '—'}</InfoItem>
                </InfoGrid>
              </DrawerSection>
            )}
            {selected.deliveryMode === 'warehouse' && (
              <DrawerSection
                title={(
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span className="contact-tabs">
                      <button type="button" className={`contact-tab${contactTab === 'warehouse' ? ' active' : ''}`} onClick={() => setContactTab('warehouse')}>入仓信息</button>
                      <button type="button" className={`contact-tab${contactTab === 'receiver' ? ' active' : ''}`} onClick={() => setContactTab('receiver')}>收货信息</button>
                    </span>
                    <button
                      type="button"
                      className="pk-link"
                      style={{ fontSize: 12, background: 'none', border: 0, padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: 'var(--color-module-current-secondary)' }}
                      onClick={() => (contactTab === 'warehouse'
                        ? copyField(
                          `入仓收货人：${selected.warehouseReceiver || '—'}\n联系电话：${selected.warehousePhone || '—'}\n入仓地区：${selected.warehouseRegion || '—'}\n详细地址：${selected.warehouseAddress || '—'}`,
                          '一键复制完成',
                        )
                        : copyField(
                          `收货人：${selected.receiver}\n联系电话：${selected.receiverPhone}\n详细地址：${selected.receiverAddress}`,
                          '一键复制完成',
                        ))}
                    >一键复制</button>
                  </span>
                )}
              >
                {contactTab === 'warehouse' ? (
                  <InfoGrid cols={4}>
                    <InfoItem label="入仓收货人">{selected.warehouseReceiver || '—'}</InfoItem>
                    <InfoItem label="联系电话" mono>{selected.warehousePhone || '—'}</InfoItem>
                    <InfoItem label="入仓地区">{selected.warehouseRegion || '—'}</InfoItem>
                    <InfoItem label="详细地址">{selected.warehouseAddress || '—'}</InfoItem>
                    <InfoItem label="备注" span={4}>{selected.remark || '—'}</InfoItem>
                  </InfoGrid>
                ) : (
                  <InfoGrid cols={4}>
                    <InfoItem label="收货人">{selected.receiver}</InfoItem>
                    <InfoItem label="联系电话" mono>{selected.receiverPhone}</InfoItem>
                    <InfoItem label="收货地区">{regionTextOf(selected.customerRegion, selected.receiverAddress)}</InfoItem>
                    <InfoItem label="详细地址">{selected.receiverAddress || '—'}</InfoItem>
                  </InfoGrid>
                )}
              </DrawerSection>
            )}
            <DrawerSection title="订单信息">
              <InfoGrid cols={4}>
                <InfoItem label="销售履约单号" mono emph>{fulfillmentLabelOf(selected)}</InfoItem>
                <InfoItem label="客户名称">{selected.customerName}</InfoItem>
                <InfoItem label="销售路径">{salesPathTextOf(selected)}</InfoItem>
                <InfoItem label="配送方式">{PARTNER_DELIVERY_LABELS[selected.deliveryMode]}</InfoItem>
                <InfoItem label="合作模式">{PARTNER_COOP_LABELS[selected.coopMode]}</InfoItem>
                <InfoItem label="来源类型">{selected.transferKind ? SOURCE_TYPE_LABELS[selected.transferKind] : '—'}</InfoItem>
                <InfoItem label="订单状态">{isComparePendingOrder(selected) ? (selected.compareSigned ? '比单中' : '待接单') : PARTNER_ORDER_STATUS_LABELS[selected.status]}</InfoItem>
                <InfoItem label="下单日期">{selected.orderDate}</InfoItem>
                <InfoItem label="预计发货">{selected.expectedShipDate}</InfoItem>
                <InfoItem label="总金额" mono emph valueStyle={{ color: 'var(--color-module-current-base)' }}>{money(selected.totalAmount)}</InfoItem>
                {selected.compareFloorNote && <InfoItem label="比单报价规则" span={4}>{selected.compareFloorNote}</InfoItem>}
                {selected.sourceReport && (
                  <InfoItem label="转入来源" span={4}>
                    {PARTNER_TRANSFER_KIND_LABELS[selected.transferKind ?? 'product']}
                    {' '}（报备编号 <span className="mono">{selected.sourceReport}</span>，审批通过后自动转入）
                  </InfoItem>
                )}
                {selected.transferKind === 'order-opportunity' && (
                  <InfoItem label="履约方式" span={4}>商机报备订单，由平台进货发货处理，本终端仅同步展示、无需履约</InfoItem>
                )}
              </InfoGrid>
            </DrawerSection>

            {/* 包裹明细：一履约单最多 1 条发货记录、可含多个内部包裹 */}
            <DrawerSection title={`包裹明细（${progressOf(selected).packages.length} 个包裹）`}>
              <ShipmentRecordsTable packages={progressOf(selected).packages} />
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-2)', lineHeight: 1.7 }}>
                合作商订单页以销售履约单号唯一成行（不再按发货单拆行、不展示发货单号）；一次发货可含多个内部包裹并共享内部 shipmentId。
                全部数量发出后订单进入「运输中」，管理后台按包裹确认收货，全部包裹确收后订单进入「已确收」。
              </div>
            </DrawerSection>

          </>
        )}
      </DetailDrawer>

      {/* 弹窗：比单报名 / 比单管理 / 发货 / 退货处理 */}
      {signUpOf && <SignUpDialog state={signUpOf} tick={tick} myId={myId} myName={myName} onClose={() => setSignUpOf(null)} onDone={flash} />}
      {cancelCompareOf && (
        <div
          onClick={() => setCancelCompareOf(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 400, maxWidth: '92vw', textAlign: 'center', padding: 'var(--space-5)' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>确认取消报名？</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.8, marginBottom: 'var(--space-4)' }}>
              取消后将放弃本次比单报名，该订单不再出现在待接单中，且不可再参与报名。
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--space-2)' }}>
              <Button variant="ghost" onClick={() => setCancelCompareOf(null)}>再想想</Button>
              <Button
                variant="danger"
                onClick={() => {
                  const res = useOrderFlowStore.getState().cancelCompareSignUp(cancelCompareOf.id.replace('ext_', ''), myId);
                  setCancelCompareOf(null);
                  flash(res.msg);
                }}
              >确认取消报名</Button>
            </div>
          </div>
        </div>
      )}
      {deliverConfirm && (
        <div
          onClick={() => setDeliverConfirm(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 400, maxWidth: '92vw', textAlign: 'center', padding: 'var(--space-5)' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>确认妥投？</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.8, marginBottom: 'var(--space-4)' }}>
              {fulfillmentLabelOf(deliverConfirm.order)} · {deliverConfirm.order.customerName}
              <br />确认后订单将进入「已妥投」状态，待管理后台确认收货；请确保收件人已签收。
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--space-2)' }}>
              <Button variant="ghost" onClick={() => setDeliverConfirm(null)}>再想想</Button>
              <Button
                className="btn-secondary-fill"
                onClick={() => {
                  const target = deliverConfirm;
                  setDeliverConfirm(null);
                  if (target.row) deliverShipmentOf(target.row);
                  else confirmDelivered(target.order);
                }}
              >确认妥投</Button>
            </div>
          </div>
        </div>
      )}
      {compareMgmtOpen && <CompareMgmtDialog myId={myId} myName={myName} tick={tick} onClose={() => setCompareMgmtOpen(false)} />}
      {shipOf && <ShipDialog state={shipOf} onClose={() => setShipOf(null)} onDone={flash} />}
      {returnsOpen && (
        <div className="category-dialog-overlay" onClick={() => setReturnsOpen(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 1100, maxWidth: '94vw', height: '86vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)' }}>退货处理</div>
              <Button variant="ghost" onClick={() => setReturnsOpen(false)}>关闭</Button>
            </div>
            <PartnerReturns embedded />
          </div>
        </div>
      )}

      {/* 物流跟踪弹窗（点击列表「包裹物流」列的物流公司 / 单号） */}
      {logView && <LogisticsTrailDialog view={logView} onClose={() => setLogView(null)} />}

      {/* 商品图片大图预览（与商品详情页主图一致：400×400 正方形） */}
      {imgPreview && (
        <div className="category-dialog-overlay" onClick={() => setImgPreview(null)} style={{ zIndex: 1100 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--space-3)' }}>
            <div style={{
              width: 400, height: 400, borderRadius: 'var(--radius-lg)', overflow: 'hidden',
              background: '#fff', border: '1px solid var(--color-neutral-150)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <img src={imgPreview} alt="商品图片" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            </div>
            <Button variant="ghost" onClick={() => setImgPreview(null)}>关闭</Button>
          </div>
        </div>
      )}

      {/* 接单确认弹窗：展示订单商品列表，确认接单 / 关闭 */}
      {acceptOf && (
        <div className="category-dialog-overlay" onClick={() => setAcceptOf(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 780, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>确认接单 · {fulfillmentLabelOf(acceptOf)}</div>
            <div style={{ fontSize: 13, color: 'var(--color-neutral-500)', marginBottom: 16, lineHeight: 1.7 }}>
              {acceptOf.customerName} · {PARTNER_DELIVERY_LABELS[acceptOf.deliveryMode]} · 订单金额 <span className="mono" style={{ color: 'var(--pk-accent)', fontWeight: 600 }}>{money(acceptOf.totalAmount)}</span>
              <br />接单后请按期备货发货，发货后状态自动流转为「运输中」。
            </div>
            <table className="detail-inline-table">
              <thead><tr><th style={{ width: 44 }}>序号</th><th style={{ width: 56 }}>图片</th><th>商品名称</th><th>规格</th><th>数量</th><th>单价（结算价）</th><th>小计</th></tr></thead>
              <tbody>
                {acceptOf.items.map((it, i) => {
                  const prod = teaProducts.find((x) => x.id === (it as { productId?: string }).productId) ?? teaProducts.find((x) => x.name === it.productName);
                  const img = prod?.mainImages?.[0];
                  return (
                    <tr key={`${it.productName}-${i}`}>
                      <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                      <td>{img
                        ? <img
                            src={img}
                            alt={productDisplayName(it.productName, (it as { productId?: string }).productId)}
                            title="点击查看大图"
                            onClick={() => setImgPreview(img)}
                            style={{ width: 25, height: 25, minWidth: 25, maxWidth: 25, objectFit: 'cover', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-neutral-100)', cursor: 'zoom-in', boxSizing: 'border-box' }}
                          />
                        : <span title="无图" style={{ display: 'inline-block', width: 25, height: 25, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)' }} />}
                      </td>
                      <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                      <td>{specOfProductName(it.productName, it.spec)}</td>
                      <td className="mono">{it.quantity}</td>
                      <td className="mono">
                        {money(it.price)}
                        {it.settlementPrice !== undefined && (
                          <span style={{ color: 'var(--color-neutral-500)', fontSize: 'var(--text-xs)' }}>（{money(it.settlementPrice)}）</span>
                        )}
                      </td>
                      <td className="mono" style={{ fontWeight: 600 }}>{money(it.price * it.quantity)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <Button variant="ghost" onClick={() => setAcceptOf(null)}>关闭</Button>
              <Button onClick={() => { updateStatus(acceptOf.id, 'accepted'); setAcceptOf(null); flash(`已接单：${fulfillmentLabelOf(acceptOf)}`); }}>确认接单</Button>
            </div>
          </div>
        </div>
      )}

      {/* 退回弹窗：整单 / 部分未发退回（退回部分生成新履约单，剩余沿用原单号） */}
      {returnOf && (
        <ReturnDialog
          order={returnOf}
          onClose={() => setReturnOf(null)}
          onDone={(m) => { setReturnOf(null); setSelected(null); flash(m); }}
        />
      )}
    </div>
  );
}

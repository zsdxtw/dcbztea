import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import Button from '../../components/common/Button';
import Pagination from '../../components/common/Pagination';
import DetailDrawer from '../../components/common/DetailDrawer';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { useSettlementStore, statementOfOrder } from '../../stores/settlementStore';
import { useReturnStore } from '../../stores/returnStore';
import { useScoreStore, getScoreSummary } from '../../stores/scoreStore';
import { orderPlatformRate } from '../../stores/customerStore';
import { SalesOrderDetailTabs, LogisticsTrailDialog, logisticsViewOf, type LogisticsView } from './SalesOrderDetail';
import TakebackDialog from '../../components/business/TakebackDialog';
import SalesOrderInfoModal from '../../components/business/SalesOrderInfoModal';
import SplitDraftBuilder, { type DraftFulfillment } from '../../components/business/SplitDraftBuilder';
import DispatchDialog from '../../components/business/DispatchDialog';
import CompareManageModal from '../../components/business/CompareManageModal';
import CompareRuleDialog from '../../components/business/CompareRuleDialog';
import {
  EXTERNAL_PLATFORM_LABELS, EXTERNAL_CHANNEL_LABELS, TRANSFER_SOURCE_LABELS, SOURCE_TAG_LABELS, platformLabelOf,
} from '../../data/externalOrders';
import { REGIONS, getCities, getDistricts, regionTextOf } from '../../data/regions';
import { CUSTOMER_COL_WIDTH, PARTNER_COL_WIDTH } from './SalesOrders';
import {
  buildFamilies, familyStatesOf, fulfillmentUnitsOf, orderProgressOf, receiveStateOf, invoiceStateOf,
  FAMILY_STATE_COLORS,
} from '../../utils/salesOrderFamily';
import { buildFulfillGroup, type FulfillGroup } from '../../utils/fulfillmentRows';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import { productDisplayName } from '../../utils/productSpec';
import { compareLinePriceOf } from '../../utils/purchasePricing';
import { itemFloorUnitOf, itemMaxQuoteUnitOf, quoteScoreOf, round2 } from '../../utils/compareScoring';
import type { ExternalOrder, SalesStatement } from '../../types';

const money = (n: number) => `¥${n.toLocaleString()}`;

const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

const statePill = (text: string) => {
  const c = (FAMILY_STATE_COLORS as Record<string, { bg: string; color: string }>)[text] ?? { bg: '#F5F5F5', color: '#9E9E9E' };
  return pill(c.bg, c.color, text);
};

/* ── 合并后的销售履约单状态链（一履约单一个状态） ── */
type TabKey =
  | ''
  | '待分发' | '待接单' | '比单中' | '已接单'
  | '运输中' | '已妥投' | '已确收' | '结算中' | '已结算' | '已取消/退货';

/** 自营子状态（管理后台统一归入「已接单」，在已接单页签内作为筛选项） */
type SelfSubKey = '待处理' | '采购中' | '待出库';

/**
 * 合并状态链（管理后台口径）：
 * 待接单（含原自营/转派待接单）→ 已接单（自营工作台的「待处理 / 采购中 / 待出库」在管理后台均属「已接单」）
 * → 运输中 → 已妥投 → 已确收 → 结算中 → 已结算 → 已取消/退货
 * 其中 比单中 为独立页签（位于待接单之前）；已接单不再挂子状态页签，选中已接单时通过「自营子状态」筛选项过滤。
 */
interface TabNode { key: TabKey; label: string; hint?: string }

const TAB_TREE: TabNode[] = [
  { key: '', label: '全部' },
  { key: '待分发', label: '待分发' },
  { key: '比单中', label: '比单中', hint: '转派比单过程状态；点击仅展示比单中订单' },
  { key: '待接单', label: '待接单' },
  { key: '已接单', label: '已接单', hint: '含自营订单待处理 / 采购中 / 待出库及合作商已接单订单' },
  { key: '运输中', label: '运输中' },
  { key: '已妥投', label: '已妥投' },
  { key: '已确收', label: '已确收' },
  { key: '结算中', label: '结算中' },
  { key: '已结算', label: '已结算' },
  { key: '已取消/退货', label: '已取消/退货' },
];
const TAB_KEYS: TabKey[] = TAB_TREE.map((n) => n.key);

/** 页签命中：每个页签只命中自身状态的订单 */
function tabMatch(u: UnitRow, k: TabKey): boolean {
  if (k === '') return true;
  return u.tabKey === k;
}

/** 合并状态药丸配色（分发 / 履约 / 结算 / 取消退货统一一套） */
const STATUS_META: Record<string, { bg: string; color: string }> = {
  '待分发': { bg: '#FFF3E0', color: '#E65100' },
  '待接单': { bg: '#FFF4E5', color: '#B26A00' },
  '比单中': { bg: '#F3E5F5', color: '#7B1FA2' },
  '已接单': { bg: '#E8F1FB', color: '#0F64B5' },
  '自营待处理': { bg: '#E3F2FD', color: '#0F64B5' },
  '自营采购中': { bg: '#F3E8FF', color: '#6B21A8' },
  '自营待出库': { bg: '#E0F2FE', color: '#0369A1' },
  '运输中': { bg: '#EEF0FB', color: '#4A4FA0' },
  '已妥投': { bg: '#E6F5F0', color: '#01795D' },
  '已确收': { bg: '#E8F5E9', color: '#2E7D32' },
  '结算中': { bg: '#FBF3E2', color: '#9A7A1C' },
  '已结算': { bg: '#E8F5E9', color: '#01795D' },
  '已取消': { bg: '#FFEBEE', color: '#C62828' },
  '已退货': { bg: '#FBE9E7', color: '#D84315' },
};

/** 销售结算单阶段（与「销售结算」口径一致） */
function statementStage(s: SalesStatement): string {
  if (s.status === 'closed') return '已办结';
  if (s.status === 'disputed') return '有异议';
  if (s.status === 'confirmed') return '结算中';
  return '对账中';
}

/** 路径标签（自营 / 转派-报备 / 转派-指定 / 转派-比单） */
function pathLabel(o: ExternalOrder): string {
  if (o.path === 'self') return '自营';
  if (o.transferSource) return TRANSFER_SOURCE_LABELS[o.transferSource];
  if (o.distributeMode === 'compare') return '转派-比单';
  return '—';
}
function pathKey(o: ExternalOrder): string {
  if (o.path === 'self') return 'self';
  if (o.transferSource) return o.transferSource;
  if (o.distributeMode === 'compare') return 'compare';
  return 'none';
}

const PROVINCE_OPTS = REGIONS.map((r) => r.name);

interface StatusPill { label: string; bg: string; color: string }

interface UnitRow {
  order: ExternalOrder;
  rootCode: string;
  /** 合并状态（对应页签 key） */
  tabKey: Exclude<TabKey, ''>;
  /** 自营子状态（仅自营已接单订单：待处理 / 采购中 / 待出库），用于已接单页签内的筛选 */
  selfSub?: SelfSubKey;
  /** 当前状态列药丸：自营子状态同时展示「已接单 + 子状态」两枚（如 已接单 + 自营采购中） */
  pills: StatusPill[];
  group: FulfillGroup;
  stmt?: SalesStatement;
  stmtStage: string;
  progress: ReturnType<typeof orderProgressOf>;
  received: ReturnType<typeof receiveStateOf>;
  invoiced: ReturnType<typeof invoiceStateOf>;
}

/** 单张履约单 → 合并状态（分发 / 履约 / 结算 / 取消退货 归入唯一状态） */
function deriveTab(
  o: ExternalOrder,
  rowStatus: string | undefined,
  stmt: SalesStatement | undefined,
  cancelled: boolean,
  returned: boolean,
): Exclude<TabKey, ''> {
  if (cancelled || returned) return '已取消/退货';
  if (stmt) return stmt.status === 'closed' ? '已结算' : '结算中';
  if (o.processStatus === 'pending') return '待分发';
  if (o.processStatus === 'comparing') return '比单中';
  /* 原「自营待接单 / 转派待接单」合并为统一「待接单」 */
  if (o.processStatus === 'distribute_pending' || o.processStatus === 'self_pending') return '待接单';
  switch (rowStatus) {
    case 'pending_accept': return '待接单';
    /* 自营工作台的「待处理 / 采购中 / 待出库」在管理后台均归入「已接单」 */
    case 'accepted':
    case 'pending_handle':
    case 'purchasing':
    case 'pending_outbound': return '已接单';
    case 'shipped': return '运输中';
    case 'delivered': return '已妥投';
    case 'confirmed': return '已确收';
    case 'cancelled':
    case 'returned': return '已取消/退货';
    default: return '已接单';
  }
}

/** 自营订单行状态 → 自营子状态（待处理 / 采购中 / 待出库）；非自营返回 undefined */
function selfSubOf(rowStatus: string | undefined): SelfSubKey | undefined {
  if (rowStatus === 'pending_handle') return '待处理';
  if (rowStatus === 'purchasing') return '采购中';
  if (rowStatus === 'pending_outbound') return '待出库';
  return undefined;
}

/** 单张履约单 → 当前状态药丸（自营子状态展示父状态 + 子状态两枚） */
function statusPillsOf(tabKey: Exclude<TabKey, ''>, cancelled: boolean, selfSub?: SelfSubKey): StatusPill[] {
  const meta = (label: string): StatusPill => ({ label, ...(STATUS_META[label] ?? { bg: '#F5F5F5', color: '#9E9E9E' }) });
  switch (tabKey) {
    case '已取消/退货': return [meta(cancelled ? '已取消' : '已退货')];
    case '比单中': return [meta('比单中')];
    case '已接单':
      if (selfSub === '待处理') return [meta('已接单'), meta('自营待处理')];
      if (selfSub === '采购中') return [meta('已接单'), meta('自营采购中')];
      if (selfSub === '待出库') return [meta('已接单'), meta('自营待出库')];
      return [meta('已接单')];
    default: return [meta(tabKey)];
  }
}

/**
 * 销售 · 销售履约单（合并原「履约单分发 / 履约单履约 / 履约单结算」三个菜单与页面）
 * 一履约单一行：状态链 待分发 → 待接单（含转派比单中）→ 已接单（含自营待处理 / 自营采购中 / 自营待出库）→ 运输中 → 已妥投 → 已确收
 * → 结算中 → 已结算 → 已取消/退货；列表统一展示分发方式、包裹物流与结算信息，详情合并分发 / 履约 / 结算三段，操作轨迹置于页面下方。
 */
export default function SalesFulfillments() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const orders = useOrderFlowStore((s) => s.orders);
  const settings = useOrderFlowStore((s) => s.settings);
  const store = useOrderFlowStore;
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const outbounds = useInventoryStore((s) => s.outbounds);
  const salesStatements = useSettlementStore((s) => s.salesStatements);
  const returns = useReturnStore((s) => s.returns);
  const scoreEntries = useScoreStore((s) => s.entries);

  const rawTab = searchParams.get('tab') ?? '';
  const tab: TabKey = (TAB_KEYS as string[]).includes(rawTab) ? rawTab as TabKey : '';
  const setTab = (k: TabKey) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (k) next.set('tab', k);
      else next.delete('tab');
      return next;
    }, { replace: true });
  };

  const [keyword, setKeyword] = useState('');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  /** 「全部」页签下的地区省市县联动 + 分发路径筛选 */
  const [listProv, setListProv] = useState('');
  const [listCity, setListCity] = useState('');
  const [listDist, setListDist] = useState('');
  const [listPath, setListPath] = useState('');
  /** 「已接单」页签下的自营子状态筛选（待处理 / 采购中 / 待出库） */
  const [selfSub, setSelfSub] = useState<SelfSubKey | ''>('');

  /** 销售单信息弹窗（点击销售单号） */
  const [linkOrderCode, setLinkOrderCode] = useState<string | null>(null);
  /** 履约单详情抽屉 */
  const [view, setView] = useState<{ root: string; child?: string } | null>(null);
  /** 取回弹窗 */
  const [recallOf, setRecallOf] = useState<ExternalOrder | null>(null);
  /** 操作结果提示 */
  const [actionMsg, setActionMsg] = useState('');
  /** 确认妥投 / 确认收货弹窗 */
  const [delivering, setDelivering] = useState<UnitRow | null>(null);
  const [confirming, setConfirming] = useState<UnitRow | null>(null);
  /** 物流跟踪弹窗 */
  const [logView, setLogView] = useState<LogisticsView | null>(null);

  /* ── 分发相关弹窗 ── */
  const [flowingId, setFlowingId] = useState<string | null>(null);
  const [flowMsg, setFlowMsg] = useState('');
  const [splitting, setSplitting] = useState<ExternalOrder | null>(null);
  const [splitDrafts, setSplitDrafts] = useState<DraftFulfillment[]>([]);
  const [splitSelected, setSplitSelected] = useState<string | null>(null);
  const [splitNotice, setSplitNotice] = useState('');
  const [enrollOf, setEnrollOf] = useState<string | null>(null);
  const [enrollMsg, setEnrollMsg] = useState('');
  const [awarding, setAwarding] = useState<{ orderId: string; supplierId: string; supplierName: string } | null>(null);
  const [awardReason, setAwardReason] = useState('');
  const [compareOpen, setCompareOpen] = useState(false);
  const [ruleOpen, setRuleOpen] = useState(false);

  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const scoreOf = (id: string, name: string) => getScoreSummary({ entries: scoreEntries, supplierId: id, supplierName: name });

  const families = useMemo(() => buildFamilies(orders), [orders]);
  const flowing = flowingId ? orders.find((o) => o.id === flowingId) ?? null : null;
  const enrollOrder = enrollOf ? orders.find((o) => o.id === enrollOf) ?? null : null;

  const categoryQtyOf = (o: ExternalOrder) => {
    const kinds = new Set(o.items.map((it) => it.productId || it.productName)).size;
    const qty = o.items.reduce((s, it) => s + it.quantity, 0);
    return `${kinds}种/${qty}份`;
  };

  /** 全部履约单单元（子履约单 + 在履约中的母单虚拟 LY11；未送去分发的不在列） */
  const units = useMemo<UnitRow[]>(() => {
    const list: UnitRow[] = [];
    for (const fam of families) {
      for (const u of fulfillmentUnitsOf(fam)) {
        const o = u.underlying;
        if (o.processStatus === 'unprocessed') continue;
        const group = buildFulfillGroup(o, purchaseDocs, returns, { applications, outbounds });
        const row = group.rows[0];
        const stmt = statementOfOrder(salesStatements, o.id);
        const cancelled = o.processStatus === 'cancelled' || o.fulfillment?.stage === 'cancelled';
        const returned = !cancelled && row?.status === 'returned';
        const tabKey = deriveTab(o, row?.status, stmt, cancelled, returned);
        const selfSub = tabKey === '已接单' ? selfSubOf(row?.status) : undefined;
        const docs = purchaseDocs.filter((d) => d.childOrderId === o.id || d.childOrderCode === o.code);
        list.push({
          order: o,
          rootCode: fam.rootCode,
          tabKey,
          selfSub,
          pills: statusPillsOf(tabKey, cancelled, selfSub),
          group,
          stmt,
          stmtStage: stmt ? statementStage(stmt) : '—',
          progress: orderProgressOf(o, docs),
          received: receiveStateOf(o, docs),
          invoiced: invoiceStateOf(o),
        });
      }
    }
    return list.sort((a, b) => b.order.entryTime.localeCompare(a.order.entryTime));
  }, [families, purchaseDocs, applications, outbounds, returns, salesStatements]);

  const countOf = (k: TabKey) => units.filter((u) => tabMatch(u, k)).length;

  /** 关键字匹配：履约单号 / 销售单号 / 客户 / 收货人 / 平台单号 / 包裹号 / 快递单号 / 结算单号 */
  const kwMatch = (u: UnitRow, kw: string) => {
    const o = u.order;
    const code = fulfillmentNoOf(o.code, o.parentCode);
    return code.includes(kw) || o.code.includes(kw) || (o.parentCode ?? '').includes(kw)
      || o.customerName.includes(kw) || (o.receiver ?? '').includes(kw)
      || (o.externalOrderNo ?? '').includes(kw)
      || (u.stmt?.code ?? '').includes(kw)
      || u.group.packages.some((p) => p.no.includes(kw) || p.trackingNo.includes(kw) || p.logisticsCompany.includes(kw));
  };

  const filtered = useMemo(() => units.filter((u) => {
    if (!tabMatch(u, tab)) return false;
    if (tab === '已接单' && selfSub && u.selfSub !== selfSub) return false;
    const kw = keyword.trim();
    if (kw && !kwMatch(u, kw)) return false;
    if (tab === '') {
      if (listPath && pathKey(u.order) !== listPath) return false;
      if (listProv || listCity || listDist) {
        const [p, c, d] = regionTextOf(u.order.customerRegion, u.order.receiverAddress).split(' / ');
        if (listProv && p !== listProv) return false;
        if (listCity && c !== listCity) return false;
        if (listDist && d !== listDist) return false;
      }
    }
    return true;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [units, tab, selfSub, keyword, listPath, listProv, listCity, listDist]);

  const listCityOpts = listProv ? getCities(listProv).map((c) => c.name) : [];
  const listDistOpts = listProv && listCity ? getDistricts(listProv, listCity) : [];

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => { setPage(1); }, [tab, selfSub, keyword, listProv, listCity, listDist, listPath, pageSize]);
  useEffect(() => { if (tab !== '已接单') setSelfSub(''); }, [tab]);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  /** 可取回：待接单，或已接单（不含自营采购中 / 待出库）且仍有未发数量 */
  const canRecall = (u: UnitRow) => u.tabKey === '待接单'
    || (u.tabKey === '已接单' && u.selfSub !== '采购中' && u.selfSub !== '待出库' && u.group.remainingQty > 0);

  const openFlow = (o: ExternalOrder) => { setFlowMsg(''); setFlowingId(o.id); };
  const openSplit = (o: ExternalOrder) => { setSplitting(o); setSplitDrafts([]); setSplitSelected(null); setSplitNotice(''); };
  const flash = (m: string) => { setActionMsg(m); setTimeout(() => setActionMsg(''), 3600); };

  const colMinWidths = {
    销售履约单号: 168, 销售单号: 133, 客户: CUSTOMER_COL_WIDTH, 履约主体: PARTNER_COL_WIDTH,
    当前状态: 92, 分发方式: 96, 包裹物流: 160,
  };

  return (
    <>
      <ContentHeader title="销售履约单" breadcrumbs={['销售', '销售履约单']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          一<strong>销售履约单</strong>一行，合并原「履约单分发 / 履约单履约 / 履约单结算」三段状态：
          <strong>待分发 → 待接单 → 已接单 → 运输中 → 已妥投 → 已确收 → 结算中 → 已结算 → 已取消/退货</strong>。
          原「自营待接单 / 转派待接单」已合并为统一的<strong>待接单</strong>，<strong>比单中</strong>为独立页签（位于待接单之前，仅展示比单中订单）；
          自营工作台的<strong>待处理 / 采购中 / 待出库</strong>在管理后台均属<strong>已接单</strong>（选中已接单页签后可通过「自营子状态」筛选项过滤：待处理 / 采购中 / 待出库；未采购入库前含供应商发货、采购运输中为采购中；
          采购入库后按到库后发货数量立即生成销售出库单进入待出库，寄存仓出库同时进入合作商寄存收发）；
          已纳入销售结算单的履约单进入<strong>结算中 / 已结算</strong>（展示所属结算单、收款与开票状态）；
          履约单号格式 <span className="mono">母销售单号-LY&lt;m&gt;&lt;n&gt;</span>；部分发货时发出部分取同 m 下下一个未用 n 生成新履约单，原履约单号保留给未发剩余。
          <strong>已取消</strong>＝发货前取消；<strong>已退货</strong>＝运输后发起退货（仅生成退货单，不改变原履约单号）；「取回 / 退回」为履约方退回管理后台重新分发。
        </div>

        {(actionMsg || flowMsg) && (
          <div style={{ marginBottom: 'var(--space-3)', padding: '10px 14px', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', background: '#E8F5E9', color: '#01795D' }}>{actionMsg || flowMsg}</div>
        )}

        {/* 合并状态链页签（一履约单一个状态；已接单下的自营子状态通过筛选项过滤） */}
        <div className="tab-tree-bar">
          {TAB_TREE.map((node) => (
            <button
              key={node.key || 'all'}
              className={`tab-card-simple${tab === node.key ? ' active' : ''}`}
              style={{ transition: 'none' }}
              title={node.hint}
              onClick={() => setTab(node.key)}
            >
              {node.label}
              <span className="tab-card-simple-count">{countOf(node.key)} 单</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <input
            className="filter-input"
            placeholder="输入履约单号 / 销售单号 / 客户 / 包裹号 / 快递单号 / 结算单号..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 360 }}
          />
          {tab === '' && (
            <>
              <select className="filter-select" value={listProv} onChange={(e) => { setListProv(e.target.value); setListCity(''); setListDist(''); }}>
                <option value="">全部地区（省）</option>
                {PROVINCE_OPTS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <select className="filter-select" disabled={!listProv} value={listCity} onChange={(e) => { setListCity(e.target.value); setListDist(''); }}>
                <option value="">全部市</option>
                {listCityOpts.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select className="filter-select" disabled={!listCity} value={listDist} onChange={(e) => setListDist(e.target.value)}>
                <option value="">全部区县</option>
                {listDistOpts.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select className="filter-select" value={listPath} onChange={(e) => setListPath(e.target.value)}>
                <option value="">全部分发方式</option>
                <option value="self">自营</option>
                <option value="report">转派-报备</option>
                <option value="assign">转派-指定</option>
                <option value="compare">转派-比单</option>
                <option value="none">未选择</option>
              </select>
            </>
          )}
          {tab === '已接单' && (
            <select
              className="filter-select"
              value={selfSub}
              onChange={(e) => setSelfSub(e.target.value as SelfSubKey | '')}
              title="自营订单子状态筛选"
            >
              <option value="">全部自营子状态</option>
              <option value="待处理">待处理</option>
              <option value="采购中">采购中</option>
              <option value="待出库">待出库</option>
            </select>
          )}
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            {tab === '比单中' && (
              <>
                <Button onClick={() => setRuleOpen(true)} title="查看比单设置与默认参数">比单设置</Button>
                <Button onClick={() => setCompareOpen(true)}>比单管理</Button>
              </>
            )}
            {(tab === '结算中' || tab === '已结算') && (
              <Button variant="ghost" onClick={() => navigate('/sales/sales-settlement-confirm')}>去销售结算 →</Button>
            )}
          </span>
        </div>

        <Card style={{ padding: 0 }}>
          <Table
            colMinWidths={colMinWidths}
            headers={['序号', '销售履约单号', '销售单号', '订单来源', '销售路径', '客户', '履约主体', '收货人/电话', '收货地区', '品类/数量', '金额', '订单进度', '当前状态', '分发方式', '包裹物流', '录入时间', '操作']}
            rows={paged.map((u, idx) => {
              const o = u.order;
              const code = fulfillmentNoOf(o.code, o.parentCode);
              const salesCode = o.parentCode ?? o.code;
              const pkgs = u.group.packages;
              const pkg = pkgs[0];
              return [
                <span key="no" className="mono cell-muted">{(page - 1) * pageSize + idx + 1}</span>,
                <span key="c" className="cell-mono-emph" style={{ whiteSpace: 'nowrap' }}>
                  {code}
                  <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{o.externalOrderNo ?? '—'}</span>
                </span>,
                <span
                  key="link"
                  className="mono"
                  style={{ fontSize: 'var(--text-sm)', color: 'var(--color-module-current-base)', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted', whiteSpace: 'nowrap' }}
                  title="点击查看销售单订单信息"
                  onClick={() => setLinkOrderCode(salesCode)}
                >
                  {salesCode}
                </span>,
                <span key="src">
                  {o.salesPath === 'via_platform'
                    ? (o.platformCustomerName ?? (o.platform ? EXTERNAL_PLATFORM_LABELS[o.platform] : '经平台销售'))
                    : '淡茶半盏'}
                  <span style={{ display: 'block' }}>{pill(
                    o.sourceChannel === 'push' ? '#F3E5F5' : '#E3F2FD',
                    o.sourceChannel === 'push' ? '#7B1FA2' : '#0F64B5',
                    EXTERNAL_CHANNEL_LABELS[o.sourceChannel],
                  )}</span>
                  {o.sourceTag && (
                    <span style={{ display: 'block', marginTop: 2 }}>{pill(
                      SOURCE_TAG_LABELS[o.sourceTag].bg,
                      SOURCE_TAG_LABELS[o.sourceTag].color,
                      SOURCE_TAG_LABELS[o.sourceTag].label,
                    )}</span>
                  )}
                </span>,
                <span key="sp">
                  {o.salesPath === 'via_platform'
                    ? pill('#E3F2FD', '#0F64B5', '经平台销售')
                    : pill('#E8F5E9', '#2E7D32', '直接销售')}
                </span>,
                <span key="cu" className="cell-emph">{o.customerName}</span>,
                <span key="pt" style={{ fontSize: 'var(--text-sm)' }}>{o.partnerName ?? (o.path === 'self' ? '淡茶半盏（自营）' : '—')}</span>,
                <span key="rcv" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{o.receiver} / <span className="mono">{o.receiverPhone}</span></span>,
                <span key="rg" style={{ fontSize: 'var(--text-sm)' }}>{regionTextOf(o.customerRegion, o.receiverAddress)}</span>,
                <span key="bq" className="mono" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{categoryQtyOf(o)}</span>,
                <span key="a" className="mono" style={{ fontWeight: 'var(--font-semibold)' }}>{money(o.totalAmount)}</span>,
                <span key="pg" style={{ whiteSpace: 'nowrap' }}>{statePill(u.progress)}</span>,
                <span key="st" style={{ display: 'inline-flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start', whiteSpace: 'nowrap' }}>
                  {u.pills.map((p) => <span key={p.label}>{pill(p.bg, p.color, p.label)}</span>)}
                </span>,
                <span key="pa" style={{ fontSize: 'var(--text-sm)' }}>{pathLabel(o)}</span>,
                pkg
                  ? (pkg.logisticsCompany !== '—' && pkg.trackingNo !== '—'
                    ? <span
                        key="pkg"
                        style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap', color: 'var(--color-module-current-base)', cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted' }}
                        title="点击查看物流详情"
                        onClick={() => setLogView(logisticsViewOf(o, {
                          company: pkg.logisticsCompany,
                          tracking: pkg.trackingNo,
                          status: pkg.status,
                          shippedAt: pkg.shippedAt,
                          warehouseName: pkg.kind === 'self' ? pkg.sourceName : undefined,
                          supplierName: pkg.kind === 'po' ? pkg.sourceName : undefined,
                        }))}
                      >
                        {pkg.logisticsCompany} <span className="mono">{pkg.trackingNo}</span>
                      </span>
                    : <span key="pkg" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}>—</span>)
                  : <span key="pkg" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}>—</span>,
                <span key="t" className="cell-muted" style={{ whiteSpace: 'nowrap' }}>{o.entryTime.slice(0, 10)}</span>,
                <div key="act" className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                  <Button size="sm" variant="ghost" onClick={() => setView({ root: u.rootCode, child: o.code })}>查看</Button>
                  {u.tabKey === '待分发' && (
                    <>
                      <Button size="sm" onClick={() => openFlow(o)}>分发</Button>
                      <Button size="sm" onClick={() => openSplit(o)}>拆单</Button>
                    </>
                  )}
                  {u.tabKey === '比单中' && (
                    <Button size="sm" onClick={() => { setEnrollOf(o.id); setEnrollMsg(''); }}>报名处理</Button>
                  )}
                  {canRecall(u) && (
                    <Button
                      size="sm"
                      style={{ background: 'var(--color-module-current-secondary)', borderColor: 'var(--color-module-current-secondary)', color: '#fff' }}
                      onClick={() => { setRecallOf(o); setActionMsg(''); }}
                    >取回</Button>
                  )}
                  {u.tabKey === '运输中' && (
                    <Button size="sm" onClick={() => { setDelivering(u); setActionMsg(''); }}>妥投</Button>
                  )}
                  {u.tabKey === '已妥投' && (
                    <Button size="sm" onClick={() => setConfirming(u)}>确认收货</Button>
                  )}
                </div>,
              ];
            })}
          />
          {filtered.length === 0 && (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)' }}>
              暂无该状态的销售履约单。
            </div>
          )}
        </Card>

        <Pagination total={filtered.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} label="条" />
      </div>

      {/* ── 履约单详情抽屉（销售单信息 + 各履约单 Tab；详情合并分发 / 履约 / 结算，操作轨迹在下方） ── */}
      <DetailDrawer
        open={!!view}
        onClose={() => setView(null)}
        badge="XS"
        title={view?.root ?? ''}
        statusTag={(() => {
          const fam = families.find((f) => f.rootCode === view?.root);
          if (!fam) return null;
          const st = familyStatesOf(fam);
          return <>{statePill(st.orderStatus)}{statePill(st.distribute)}{statePill(st.fulfill)}{statePill(st.settle)}</>;
        })()}
        subtitle={(() => {
          const m = families.find((f) => f.rootCode === view?.root)?.mother;
          return m ? `${platformLabelOf(m)} · ${m.customerName}（${m.customerType}） · ${m.receiver} ${m.receiverPhone}` : '';
        })()}
        footer={
          <>
            <Button variant="ghost" onClick={() => setView(null)}>关闭</Button>
            {(() => {
              if (!view?.child) return null;
              const u = units.find((x) => x.order.code === view.child);
              if (!u || !canRecall(u)) return null;
              return (
                <Button
                  style={{ background: 'var(--color-module-current-secondary)', borderColor: 'var(--color-module-current-secondary)', color: '#fff' }}
                  onClick={() => { setRecallOf(u.order); setActionMsg(''); }}
                >取回</Button>
              );
            })()}
          </>
        }
      >
        {(() => {
          const fam = families.find((f) => f.rootCode === view?.root);
          if (!fam) return null;
          return (
            <SalesOrderDetailTabs
              key={`${fam.rootCode}-${view?.child ?? 'ful'}`}
              family={fam}
              poDocs={purchaseDocs}
              salesOrderCode={fam.rootCode}
              fulfillmentCode={view?.child}
              defaultTab="fulfillment"
            />
          );
        })()}
      </DetailDrawer>

      {/* ── 取回弹窗（整体 / 部分两段式） ── */}
      <TakebackDialog
        order={recallOf}
        onClose={() => setRecallOf(null)}
        onDone={(m) => flash(m)}
      />

      {/* ── 确认妥投弹窗（运输中履约单） ── */}
      {delivering && (() => {
        const shipped = delivering.group.packages.filter((x) => x.status === 'shipped');
        const shippedQty = shipped.reduce((s, x) => s + x.items.reduce((a, it) => a + it.qty, 0), 0);
        return (
          <div className="category-dialog-overlay" onClick={() => setDelivering(null)}>
            <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 460 }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>确认妥投</div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-4)', lineHeight: 1.7 }}>
                确认履约单 <strong className="mono">{fulfillmentNoOf(delivering.order.code, delivering.order.parentCode)}</strong>
                {shipped.length > 0 ? <> 的 {shipped.length} 个在途包裹（{shippedQty} 件）</> : ''}
                （{delivering.order.customerName} · {money(delivering.order.totalAmount)}）已妥投？
                确认后已发包裹变为<strong>已妥投</strong>，履约单进入<strong>已妥投</strong>，待确认收货。
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
                <Button variant="ghost" onClick={() => setDelivering(null)}>关闭</Button>
                <Button onClick={() => {
                  const res = useOrderFlowStore.getState().deliverSelfShipment(delivering.order.id);
                  setDelivering(null);
                  flash(res.msg);
                }}>确认妥投</Button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── 确认收货弹窗（已妥投履约单） ── */}
      {confirming && (
        <div className="category-dialog-overlay" onClick={() => setConfirming(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 460 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>确认收货</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-4)', lineHeight: 1.7 }}>
              确认履约单 <strong className="mono">{fulfillmentNoOf(confirming.order.code, confirming.order.parentCode)}</strong>
              {confirming.group.packages.length > 0 ? <> 的 {confirming.group.packages.length} 个包裹（{confirming.group.orderedQty} 件）</> : ''}
              （{confirming.order.customerName} · {money(confirming.order.totalAmount)}）已签收？
              确认后全部已妥投包裹变为<strong>已确收</strong>，履约单进入<strong>已确收</strong>。
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setConfirming(null)}>关闭</Button>
              <Button onClick={() => {
                const res = useOrderFlowStore.getState().confirmReceipt(confirming.order.id);
                setConfirming(null);
                flash(res.msg);
              }}>确认收货</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── 履约单分发弹窗（待分发：四方向分发） ── */}
      <DispatchDialog
        order={flowing}
        mode="fulfillment"
        onClose={() => setFlowingId(null)}
        onDone={(m) => { setFlowMsg(m); flash(m); }}
        onGoSplit={() => {
          if (!flowing) return;
          openSplit(flowing);
        }}
      />

      {/* ── 拆单弹窗（待分发：按商品 + 数量拆出履约单） ── */}
      {splitting && (
        <div className="category-dialog-overlay" onClick={() => setSplitting(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 980, maxWidth: '94vw', height: '90vh', maxHeight: 'calc(100vh - 48px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-1)', flexShrink: 0 }}>拆单 · {splitting.code}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-600)', marginBottom: 'var(--space-2)', flexShrink: 0 }}>
              销售路径：<strong>{splitting.salesPath === 'via_platform' ? `经平台销售（${splitting.platformCustomerName ?? '—'}）` : '直接销售'}</strong>
            </div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7, flexShrink: 0 }}>
              填写拆出数量后点击「拆出」预生成履约单 TAB；可生成多张、删除后数量归还。未拆出的剩余数量作为末尾虚线「剩余部分」TAB，随确认一并生成履约单；无剩余数量时不显示该虚线 TAB。
            </div>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
              <SplitDraftBuilder
                items={splitting.items}
                drafts={splitDrafts}
                onChange={(next) => { setSplitDrafts(next); setSplitNotice(''); }}
                selectedId={splitSelected}
                onSelect={setSplitSelected}
                remainderTab
                externalError={splitNotice}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-3)', flexShrink: 0 }}>
              <Button variant="ghost" onClick={() => { setSplitting(null); setSplitNotice(''); }}>关闭</Button>
              <Button
                onClick={() => {
                  if (splitDrafts.length === 0) {
                    setSplitNotice('请至少生成 1 张履约单 TAB（填写本次拆出数量后点「拆出」）');
                    return;
                  }
                  const res = store.getState().splitFulfillmentByDrafts(splitting.id, splitDrafts.map((d) => d.items));
                  if (!res.ok) { window.alert(res.msg); return; }
                  setSplitting(null);
                  setSplitDrafts([]);
                  setSplitSelected(null);
                  setSplitNotice('');
                }}
              >确认拆单生成履约单</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── 报名处理弹窗（比单中 · 单笔订单） ── */}
      {enrollOrder?.compare && (() => {
        const cmp = enrollOrder.compare;
        return (
          <div className="category-dialog-overlay" onClick={() => setEnrollOf(null)}>
            <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 880, maxWidth: '94vw', height: '85vh', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
              <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-1)' }}>报名处理 · {enrollOrder.code}</div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-600)', marginBottom: 'var(--space-2)' }}>
                销售路径：<strong>{enrollOrder.salesPath === 'via_platform' ? `经平台销售（${enrollOrder.platformCustomerName ?? '—'}）` : '直接销售'}</strong>
              </div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
                该笔<strong>比单中</strong>订单的公开报名情况（仅服务商参加，报价须在最低报价 ~ 最高报价之间），支持<strong>延长报名</strong>、<strong>评分定标</strong>
                （截止前可强制：评分=报价 {settings.compareWeights.quote}0% + 积分 {settings.compareWeights.score}0%，按商品积分排名定标）与<strong>直接选定</strong>（按比单报价定标）。
                比单路径下向服务商的<strong>采购价 / 结算价即比单报价</strong>；淡茶利润 = 销售单价 ×（1 − 平台扣点）− 报价（直接销售平台扣点按 0 计），利润为负的报名标红。
              </div>
              <div style={{ border: '1px solid var(--color-neutral-100)', borderRadius: 'var(--radius-md)', padding: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-2)' }}>
                  <span className="cell-mono-emph">{enrollOrder.code}</span>
                  <span className="cell-emph">{enrollOrder.customerName}</span>
                  <span className="mono" style={{ fontSize: 'var(--text-sm)' }}>{money(enrollOrder.totalAmount)}</span>
                  {cmp.region && pill('#E0F7FA', '#00838F', `限 ${[cmp.region.province, cmp.region.city, cmp.region.district].filter(Boolean).join(' ')}`)}
                  <span style={{ fontSize: 'var(--text-xs)', color: '#B26A00' }}>报价规则：{cmp.floorNote}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 'var(--text-sm)' }}>
                    截止剩余 <strong className="mono" style={{ color: cmp.deadline - tick > 0 ? '#7B1FA2' : '#C62828' }}>
                      {Math.max(0, Math.floor((cmp.deadline - tick) / 60000))} 分 {Math.max(0, Math.floor(((cmp.deadline - tick) % 60000) / 1000))} 秒
                    </strong>
                  </span>
                </div>
                <table className="detail-inline-table" style={{ marginBottom: 'var(--space-2)' }}>
                  <thead><tr><th>报名服务商</th><th>报名报价</th><th>采购/结算价</th><th>淡茶利润</th><th>报价分预览</th><th>积分</th><th>报名商品</th><th>报名时间</th><th>操作</th></tr></thead>
                  <tbody>
                    {cmp.quotes.length === 0 && <tr><td colSpan={9} style={{ color: 'var(--color-neutral-400)', textAlign: 'center', padding: 'var(--space-2)' }}>暂无服务商报名</td></tr>}
                    {cmp.quotes.map((q) => {
                      const sc = scoreOf(q.supplierId, q.supplierName);
                      const quoteItems = q.items ?? enrollOrder.items.map((i) => i.productName);
                      const selItems = enrollOrder.items.filter((it) => quoteItems.includes(it.productName));
                      const salesAmount = selItems.reduce((sum, it) => sum + it.price * it.quantity, 0);
                      const purchaseAmount = q.amount;
                      const platformRate = orderPlatformRate(enrollOrder);
                      const profit = Math.round(salesAmount * (1 - platformRate / 100) - purchaseAmount);
                      const overpriced = profit < 0;
                      const orderTotal = Math.max(1, enrollOrder.items.reduce((sum, it) => sum + it.price * it.quantity, 0));
                      const quoteScores = selItems.map((it) => {
                        const bid = q.unitPrices?.[it.productId] ?? compareLinePriceOf(q.amount, orderTotal, it.price, it.quantity);
                        return quoteScoreOf(bid, itemFloorUnitOf(it.price, cmp.floorRule, it.productId), itemMaxQuoteUnitOf(cmp, it));
                      });
                      const quoteScore = quoteScores.length ? round2(quoteScores.reduce((a, b) => a + b, 0) / quoteScores.length) : 0;
                      return (
                        <tr key={q.supplierId}>
                          <td style={{ fontWeight: 'var(--font-medium)' }}>{q.supplierName}</td>
                          <td className="mono">{money(q.amount)}</td>
                          <td className="mono" style={{ color: overpriced ? '#C62828' : undefined, fontWeight: overpriced ? 'var(--font-semibold)' : undefined }}>
                            {money(purchaseAmount)}
                            {overpriced && <span style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 400 }}>利润为负</span>}
                          </td>
                          <td className="mono" style={{ color: profit > 0 ? '#01795D' : '#C62828' }}>{money(profit)}</td>
                          <td className="mono">{quoteScore}</td>
                          <td className="mono">{sc.total}</td>
                          <td style={{ fontSize: 'var(--text-sm)' }}>{(q.items ?? enrollOrder.items.map((i) => i.productName)).map((n) => productDisplayName(n)).join('、')}</td>
                          <td className="mono">{q.quoteTime}</td>
                          <td><Button size="sm" variant="ghost" onClick={() => { setAwarding({ orderId: enrollOrder.id, supplierId: q.supplierId, supplierName: q.supplierName }); setAwardReason(''); }}>直接选定</Button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                  <Button size="sm" variant="ghost" onClick={() => store.getState().extendCompare(enrollOrder.id, 10)}>延长报名 10 分钟</Button>
                  <Button size="sm" disabled={cmp.quotes.length === 0} onClick={() => {
                    const r = store.getState().finalizeCompare(enrollOrder.id, true);
                    if (r.ok) { setEnrollOf(null); setFlowMsg(r.msg); flash(r.msg); } else setEnrollMsg(r.msg);
                  }}>评分定标（按商品·积分优先）</Button>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>截止前定标为强制定标</span>
                </div>
              </div>
              {enrollMsg && <div style={{ padding: '8px 12px', background: '#E8F5E9', color: '#01795D', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>{enrollMsg}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="ghost" onClick={() => setEnrollOf(null)}>关闭</Button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── 直接选定弹窗 ── */}
      {awarding && (
        <div className="category-dialog-overlay" onClick={() => setAwarding(null)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 500 }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>直接选定服务商</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
              选定 <strong>{awarding.supplierName}</strong>，订单将跳过评分直接按比单报价定标（采购价 / 结算价即比单报价），进入待接单等待其接单。
            </div>
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)', marginBottom: 'var(--space-1)' }}>选定理由 *</label>
              <input className="filter-input" placeholder="如：报价合理且区域履约能力强" value={awardReason} onChange={(e) => setAwardReason(e.target.value)} style={{ width: '100%' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setAwarding(null)}>关闭</Button>
              <Button disabled={!awardReason.trim()} onClick={() => {
                store.getState().awardCompare(awarding.orderId, awarding.supplierId, awardReason);
                setAwarding(null);
                setEnrollOf(null);
              }}>确认选定</Button>
            </div>
          </div>
        </div>
      )}

      {compareOpen && <CompareManageModal onClose={() => setCompareOpen(false)} />}
      {ruleOpen && <CompareRuleDialog onClose={() => setRuleOpen(false)} />}

      {/* ── 销售单信息弹窗（订单信息 / 收货信息 / 商品明细） ── */}
      <SalesOrderInfoModal code={linkOrderCode} onClose={() => setLinkOrderCode(null)} />

      {/* ── 物流跟踪弹窗 ── */}
      {logView && <LogisticsTrailDialog view={logView} onClose={() => setLogView(null)} />}
    </>
  );
}

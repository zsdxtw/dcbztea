/**
 * 结算中心 Store（财务 ↔ 销售 ↔ 采购共享，采销分离 · 两单制）
 *
 * 设计见 docs/销售单结算流程设计建议.md（2026-11-28 修订二）。
 * 全系统两张一级结算单，对账与结算是单据的两个阶段：
 *
 * - 销售结算单（JSXS…，明细行 = 履约单，应收）：
 *   生成（淡茶发起 / 登记客户发起对账）→ 确认对账（业务，销售菜单）→
 *   开票登记、收款登记（财务，发票 / 收款管理）→ 办结。确认后金额锁定。
 * - 客户预存余额（客户维度预付账户）：预收款登记入余额，收款可选余额支付。
 * - 采购结算单（CGJS-…，明细行 = 采购单，应付）：
 *   生成（签收后付款 / 先款后货预付）→ 确认对账（合作商终端在线确认，或后台代确认——
 *   覆盖未开终端的品牌商等合作商与线下已确认场景）→ 收票、付款（财务，发票 / 付款管理）→ 办结。
 *   办结时才将明细采购单置为已结算（发货前预付到位只置预付状态）。
 * - 采销分离：两条线互不触发；采购结算单仅引用履约单号作对照与积分判定。
 */
import { create } from 'zustand';
import { fulfillmentNoOf } from '../utils/orderCodes';
import { useCustomerStore, orderPlatformRate } from './customerStore';
import type {
  CustomerWallet,
  ExternalOrder,
  PartnerReturn,
  PurchaseIncomingInvoice,
  PurchasePayment,
  PurchaseStatement,
  PurchaseStatementAdjustment,
  PurchaseStatementLine,
  PurchaseSettleStatus,
  PurchaseDoc,
  ReceiptMethod,
  SalesStatement,
  StatementLine,
  StatementSource,
  BankAccountInfo,
  CompanyBankAccount,
  InvoiceFile,
} from '../types';
import { externalOrderSeeds } from '../data/externalOrders';
import { purchaseNetOf, purchaseInvoicedOf, purchasePaidOf, purchaseUnpaidOf } from '../types';
import { useOrderFlowStore } from './orderFlowStore';
import { usePurchaseStore, prepaidOf, dueDateOf } from './purchaseStore';

const today = () => new Date().toISOString().slice(0, 10);
const nowStamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const OPERATOR = '管理员';

/* ── 派生助手 ── */

/** 结算对象：直接销售＝客户本人；经平台销售＝平台客户 */
export function settleTargetOf(o: { salesPath?: string; platformCustomerName?: string; customerName: string }): string {
  return o.salesPath === 'via_platform' ? (o.platformCustomerName ?? o.customerName) : o.customerName;
}

/** 销售结算单计入金额：直接销售＝订单金额；经平台销售＝销平台实价（订单金额 ×（1 − 平台扣点快照）） */
export function statementAmountOf(o: { totalAmount: number; salesPath?: string; platformRateSnapshot?: number }): number {
  const rate = orderPlatformRate(o as never);
  return rate > 0 ? Math.round(o.totalAmount * (1 - rate / 100)) : o.totalAmount;
}

/** 结算净额 = 结算金额 − 退货冲减 */
export function netOf(s: SalesStatement): number {
  return s.amount - s.adjustments.reduce((acc, a) => acc + a.amount, 0);
}
export function invoicedOf(s: SalesStatement): number {
  return s.invoices.reduce((acc, i) => acc + i.amount, 0);
}
export function receivedOf(s: SalesStatement): number {
  return s.receipts.reduce((acc, r) => acc + r.amount, 0);
}

/** 履约单所在销售结算单（任意状态） */
export function statementOfOrder(statements: SalesStatement[], orderId: string): SalesStatement | undefined {
  return statements.find((s) => s.lines.some((l) => l.orderId === orderId));
}

/** 采购单在结算单中的已付金额（结算单付款 FIFO 分摊到行 + 带入的已预付按行分摊） */
export function purchasePaidOfPo(statements: PurchaseStatement[], poId: string): number {
  let paid = 0;
  for (const st of statements) {
    const idx = st.lines.findIndex((l) => l.poId === poId);
    if (idx < 0) continue;
    const line = st.lines[idx];
    const paidSum = purchasePaidOf(st);
    const before = st.lines.slice(0, idx).reduce((acc, l) => acc + l.amount, 0);
    const pool = Math.max(0, paidSum - before);
    const prepaidPool = Math.max(0, st.carriedPrepaid - before);
    if (st.status === 'closed') paid = Math.max(paid, line.amount);
    else paid += Math.max(0, Math.min(line.amount, Math.min(line.amount, pool) + Math.min(line.amount, prepaidPool)));
  }
  return paid;
}

/** 采购单所在采购结算单（优先未办结的） */
export function purchaseStatementOfPo(statements: PurchaseStatement[], poId: string): PurchaseStatement | undefined {
  return statements.find((s) => s.status !== 'closed' && s.lines.some((l) => l.poId === poId))
    ?? statements.find((s) => s.lines.some((l) => l.poId === poId));
}

/* ── 单号（前缀-6位创建日期YYMMDD+4位顺序号，日期与顺序号之间无横线；同日从 0001 开始、按现有最大序号 + 1 生成，删除不回收） ── */
const dateKey = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}`;
};
const nextCode = (prefix: string, existing: string[]): string => {
  const dayPrefix = `${prefix}-${dateKey()}`;
  const max = existing.reduce((m, c) => {
    if (!c.startsWith(dayPrefix)) return m;
    const n = Number(c.slice(dayPrefix.length));
    return Number.isFinite(n) ? Math.max(m, n) : m;
  }, 0);
  return `${dayPrefix}${String(max + 1).padStart(4, '0')}`;
};

/* ── 明细行核销：按 FIFO 把金额分摊到行，返回每行累计覆盖金额 ── */
function coverageByLine<T extends { amount: number }>(lines: T[], entries: { amount: number }[]): number[] {
  let pool = entries.reduce((acc, e) => acc + e.amount, 0);
  return lines.map((l) => {
    const take = Math.max(0, Math.min(l.amount, pool));
    pool -= take;
    return take;
  });
}

/* ── 种子 ─ */

/** 销售结算单种子：从已确收未回款的种子订单按结算对象归纳生成（演示部分开票 + 部分收款 + 客户发起对账） */
function seedSalesStatements(): SalesStatement[] {
  const confirmed = externalOrderSeeds.filter(
    (o) => o.processStatus !== 'cancelled' && o.fulfillment?.stage === 'confirmed' && !o.settled,
  );
  const groups = new Map<string, typeof confirmed>();
  for (const o of confirmed) {
    const key = settleTargetOf(o);
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  const out: SalesStatement[] = [];
  let seq = 1;
  const mkLine = (o: typeof confirmed[0]): StatementLine => ({ orderId: o.id, orderCode: fulfillmentNoOf(o.code, o.parentCode), amount: statementAmountOf(o) });
  for (const [target, list] of groups) {
    if (out.length >= 2) break;
    const lines = list.slice(0, 2).map(mkLine);
    const amount = lines.reduce((s, l) => s + l.amount, 0);
    const stmt: SalesStatement = {
      id: `stmt_seed_${seq}`,
      code: `JSXS261123${String(seq).padStart(4, '0')}`,
      source: seq === 2 ? 'customer' : 'dacha',
      settleTarget: target,
      customerType: list[0].salesPath === 'via_platform' ? '平台客户' : list[0].customerType,
      period: '2026-11-01 ~ 2026-11-23（手工生成 · 账期参考）',
      lines,
      amount,
      customerStatementNo: seq === 2 ? 'PF-AR-2026-118' : undefined,
      customerAmount: seq === 2 ? amount - 200 : undefined,
      adjustments: [],
      invoices: [],
      receipts: [],
      status: 'pending',
      createdBy: OPERATOR,
      confirmedBy: seq === 1 ? OPERATOR : undefined,
      confirmedAt: seq === 1 ? '2026-11-23 15:00' : undefined,
      createdAt: '2026-11-23 10:00',
      ops: [
        { time: '2026-11-23 10:00', operator: OPERATOR, action: '生成销售结算单', detail: `${lines.length} 行 · ¥${amount.toLocaleString()}` },
        ...(seq === 1 ? [{ time: '2026-11-23 15:00', operator: OPERATOR, action: '确认对账', detail: '对账阶段完成，金额锁定' }] : []),
      ],
    };
    if (seq === 1) {
      // 演示：已确认 + 部分开票（首张发票覆盖第一行）+ 部分收款（30%）
      stmt.status = 'confirmed';
      const first = lines[0];
      stmt.invoices = [{ id: 'inv_seed_1', invoiceNo: 'FP-02611723', amount: first.amount, date: '2026-11-23', remark: '增值税专用发票' }];
      stmt.receipts = [{ id: 'rc_seed_1', amount: Math.round(amount * 0.3), date: '2026-11-24', method: 'bank', remark: '首批货款（部分收款）' }];
      stmt.ops.push({ time: '2026-11-24 09:20', operator: OPERATOR, action: '开票登记', detail: `FP-02611723 · ¥${first.amount.toLocaleString()}` });
      stmt.ops.push({ time: '2026-11-24 10:05', operator: OPERATOR, action: '收款登记', detail: `部分收款 ¥${Math.round(amount * 0.3).toLocaleString()}` });
    }
    if (seq === 2) {
      stmt.status = 'confirmed';
      stmt.confirmedBy = OPERATOR;
      stmt.confirmedAt = '2026-11-24 11:00';
      stmt.ops.push({ time: '2026-11-24 11:00', operator: OPERATOR, action: '确认对账（客户发起对账）', detail: '差异调整后核对通过' });
    }
    out.push(stmt);
    seq += 1;
  }
  return out;
}

/** 客户预存余额种子：预付客户预存余额 */
function seedWallets() {
  const mk = (customerId: string, customerCode: string, customerName: string, amount: number, time: string) => ({
    customerId,
    customerCode,
    customerName,
    balance: amount,
    txns: [{ id: `wt_${customerId}`, time, type: 'recharge' as const, amount, balanceAfter: amount, note: '预付款充值' }],
  });
  return [
    mk('c3', 'KHZY-0003', '品茗轩', 50000, '2026-11-05 09:30'),
    mk('c5', 'KHZY-0005', '云顶茶舍', 20000, '2026-11-12 14:10'),
  ];
}

/** 采购结算单种子：合作商直发已签收（覆盖有终端的在线确认 + 收票付款办结） */
function seedPurchaseStatements(): PurchaseStatement[] {
  const docs = usePurchaseStore.getState().docs.filter((d) => d.source === 'distribute');
  const first = docs[0];
  if (!first) return [];
  const list = docs.filter((d) => d.supplierId === first.supplierId).slice(0, 2);
  const lines: PurchaseStatementLine[] = list.map((d) => ({ poId: d.id, poCode: d.code, orderCode: d.childOrderCode, amount: d.payableAmount ?? d.amount }));
  const amount = lines.reduce((s, l) => s + l.amount, 0);
  const out: PurchaseStatement[] = [{
    id: 'pstmt_seed_1',
    code: 'CGJS-2611200001',
    supplierId: first.supplierId,
    supplierName: first.supplierName,
    hasTerminal: true,
    period: '2026-11 上半月（手工生成 · 账期参考）',
    lines,
    amount,
    paymentStage: 'after_receipt',
    invoices: [{ id: 'pinv_seed_1', invoiceNo: 'JP-20261001', amount, date: '2026-11-20' }],
    payments: [{ id: 'ppay_seed_1', amount, date: '2026-11-22', account: '招商银行基本户', remark: '按结算单全额付款核销' }],
    adjustments: [],
    carriedPrepaid: 0,
    refunds: [],
    status: 'closed',
    createdBy: OPERATOR,
    confirmedBy: first.supplierName,
    confirmedAt: '2026-11-21 10:00',
    dueDate: '2026-12-21',
    createdAt: '2026-11-20 09:00',
    closedAt: '2026-11-22 16:00',
    ops: [
      { time: '2026-11-20 09:00', operator: OPERATOR, action: '生成采购结算单', detail: `${lines.length} 张采购单 · ¥${amount.toLocaleString()}` },
      { time: '2026-11-21 10:00', operator: first.supplierName, action: '确认对账', detail: '合作商终端在线确认' },
      { time: '2026-11-20 11:00', operator: OPERATOR, action: '收票登记', detail: 'JP-20261001' },
      { time: '2026-11-22 16:00', operator: OPERATOR, action: '付款核销', detail: `全额 ¥${amount.toLocaleString()} → 收票与付款均覆盖结算金额，已办结` },
    ],
  }];
  return out;
}

interface OkResult { ok: boolean; msg: string }

/** 操作记录条目 */
const op = (action: string, detail?: string) => ({ time: nowStamp(), operator: OPERATOR, action, detail });

interface SettlementState {
  /** 销售结算单（应收一级单据） */
  salesStatements: SalesStatement[];
  /** 客户预存余额 */
  wallets: { customerId: string; customerName: string; balance: number; txns: { id: string; time: string; type: 'recharge' | 'consume' | 'refund'; amount: number; balanceAfter: number; refCode?: string; note?: string }[] }[];
  /** 采购结算单（应付一级单据） */
  purchaseStatements: PurchaseStatement[];

  /* ── 销售结算单：生成在销售·履约单结算，确认在销售·销售结算 ── */
  generateSalesStatement: (input: { settleTarget: string; customerType: string; period: string; orderIds: string[] }) => { ok: boolean; msg: string; code?: string };
  registerCustomerStatement: (input: { settleTarget: string; customerType: string; period: string; orderIds: string[]; customerStatementNo: string; customerAmount: number }) => { ok: boolean; msg: string; code?: string };
  confirmSalesStatement: (id: string) => OkResult;
  disputeSalesStatement: (id: string, reason: string) => OkResult;
  adjustSalesStatement: (id: string, input: { amount: number; reason: string; refCode?: string }) => OkResult;
  /** 开票登记（财务 · 发票管理）：对已确认销售结算单，部分开票多张累计覆盖 */
  registerSalesInvoice: (id: string, input: { invoiceNo: string; amount: number; date: string; remark?: string; file?: InvoiceFile }) => OkResult;
  /** 收款登记（财务 · 收款管理）：对已确认销售结算单，部分收款多笔核销；预存客户可选余额支付 */
  registerSalesReceipt: (id: string, input: { amount: number; date: string; method: ReceiptMethod; remark?: string; payerAccount?: BankAccountInfo; receiverAccount?: BankAccountInfo }) => OkResult;
  closeSalesStatement: (id: string) => OkResult;
  /** 新增淡茶半盏银行账户（收付款登记手填新增回写余额管理） */
  addCompanyAccount: (account: { name: string; bankName: string; accountNo: string }) => void;
  /** 淡茶半盏收付款银行账户（财务 · 余额管理维护；收付款登记下拉选择，新增回写本列表） */
  companyAccounts: CompanyBankAccount[];
  /** 第三期：办结后退货提醒（已办结结算单发生退货时的待处理标记） */
  markClosedStatementReturn: (id: string, notice: string) => void;

  /* ── 客户预存余额：登记在财务·收款管理 ── */
  walletRecharge: (customerName: string, amount: number, note?: string) => OkResult;
  walletRefund: (customerName: string, amount: number, refCode?: string, note?: string) => OkResult;

  /* ── 采购结算单：生成在采购 › 采购对账结算，确认在合作商终端 / 采购对账结算 ── */
  /** 生成采购结算单：明细行 = 采购单，金额 = 已确认应付；自动带入这些采购单的已预付 */
  generatePurchaseStatement: (input: { supplierId: string; supplierName: string; hasTerminal: boolean; poIds: string[]; period: string }) => { ok: boolean; msg: string; code?: string };
  confirmPurchaseStatement: (id: string, operator?: string) => OkResult;
  /** 提出异议（合作商终端 / 后台）：有异议的结算单可调整明细后再次确认 */
  disputePurchaseStatement: (id: string, reason: string, operator?: string) => OkResult;
  /** 调整明细：移出采购单、修正金额（冲减为负），仅「有异议」状态可操作 */
  adjustPurchaseStatement: (id: string, input: { removePoIds?: string[]; amount?: number; reason: string }) => OkResult;
  /** 收票登记：累计不超过结算金额 */
  registerIncomingInvoice: (id: string, input: { invoiceNo: string; amount: number; date: string; file?: InvoiceFile }) => OkResult;
  /** 付款登记：可分批；已付（含预付）= 结算金额且已收票 = 结算金额 → 办结 */
  registerPurchasePayment: (id: string, input: { amount: number; date: string; account?: string; remark?: string; method?: string; voucher?: string; payerAccount?: BankAccountInfo; payeeAccount?: BankAccountInfo }) => OkResult;
  /** 无票办结：已付款但未收票，勾选后办结并留痕 */
  closePurchaseStatementWithoutInvoice: (id: string, reason: string) => OkResult;
  /** 采购退货冲减应付：未进结算单冲采购单（由采购 store 处理）；进了结算单加负数调整行；已办结登记退款待处理 */
  applyReturnToStatement: (ret: { id: string; docId?: string; code: string; amount: number; reason: string; scheme: 'refund' | 'replace' }) => OkResult;
  /** 结算单办结后退货：登记供货方退款已到账 */
  registerRefundReceived: (id: string, refundId: string) => OkResult;
}

export const useSettlementStore = create<SettlementState>((set, get) => {
  /** 销售结算单办结判定：收款 + 开票均覆盖净额 → closed */
  const autoCloseSales = (s: SalesStatement): SalesStatement => {
    const net = netOf(s);
    if (s.status !== 'closed' && invoicedOf(s) >= net && receivedOf(s) >= net) {
      return { ...s, status: 'closed', closedAt: nowStamp(), ops: [...s.ops, op('自动办结', '开票与收款均覆盖结算净额')] };
    }
    return s;
  };

    /** 采购单结算状态随结算单阶段回写：生成 / 有异议 → 对账中；确认 → 结算中；办结 → 已结算；移出 → 待对账 */
    const syncPoSettle = (stmt: PurchaseStatement | undefined, ids: string[], status: PurchaseSettleStatus) => {
      const poStore = usePurchaseStore.getState();
      ids.forEach((id) => poStore.patchSettle(id, status));
    };
    /** 采购单已到账预付款（按采购单 ID 查） */
    const prepaidOfDoc = (poId: string): number => {
      const d = usePurchaseStore.getState().docs.find((x) => x.id === poId);
      return d ? prepaidOf(d) : 0;
    };
    /** 办结判定：已付（含预付）= 结算金额，并且已收票 = 结算金额；或已勾选无票办结 */
    const tryClosePurchase = (id: string): boolean => {
      const st = get().purchaseStatements.find((x) => x.id === id);
      if (!st || st.status !== 'confirmed') return false;
      const net = purchaseNetOf(st);
      const paidEnough = st.carriedPrepaid + purchasePaidOf(st) >= net - 0.001;
      const invoicedEnough = purchaseInvoicedOf(st) >= net - 0.001;
      if (!paidEnough || !(invoicedEnough || st.noInvoiceClose)) return false;
      const detail = invoicedEnough ? '收票与付款均覆盖结算金额' : `无票办结（${st.noInvoiceClose!.reason}）`;
      set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === id ? { ...x, status: 'closed' as const, closedAt: nowStamp(), ops: [...x.ops, op('自动办结', detail)] } : x)) }));
      const fresh = get().purchaseStatements.find((x) => x.id === id)!;
      syncPoSettle(fresh, fresh.lines.map((l) => l.poId), 'settled');
      return true;
    };
    /** 已付款（含预付）超过结算净额的部分：登记供货方退款待处理 */
    const markOverpaidRefund = (id: string) => {
      const st = get().purchaseStatements.find((x) => x.id === id);
      if (!st || st.status === 'closed') return;
      const over = st.carriedPrepaid + purchasePaidOf(st) - purchaseNetOf(st);
      if (over <= 0.001) return;
      set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === id
        ? { ...x, refunds: [...x.refunds, { id: `rf_${Date.now()}`, amount: over, refCode: '结算金额调减后的多付款', }], ops: [...x.ops, op('退款待处理', `已付款超出结算金额 ¥${over.toLocaleString()}，等供货方退款后登记`)] }
        : x)) }));
    };
  return {
    salesStatements: seedSalesStatements(),
    wallets: seedWallets(),
    purchaseStatements: seedPurchaseStatements(),
    companyAccounts: [
      { id: 'ca_bank_icbc', name: '工商银行基本户', type: '银行存款', bankName: '中国工商银行杭州分行', accountNo: '1202 0200 1234 5678', balance: 1256800, status: 'active' },
      { id: 'ca_bank_ccb', name: '建设银行一般户', type: '银行存款', bankName: '中国建设银行杭州分行', accountNo: '3302 0100 9876 5432', balance: 580000, status: 'active' },
      { id: 'ca_bank_abc', name: '农业银行一般户', type: '银行存款', bankName: '中国农业银行杭州分行', accountNo: '1302 0300 5678 1234', balance: 320000, status: 'active' },
      { id: 'ca_cash', name: '现金账户', type: '现金', bankName: '—', accountNo: '—', balance: 12500, status: 'active' },
      { id: 'ca_alipay', name: '支付宝账户', type: '其他', bankName: '支付宝', accountNo: 'tea_erp@alipay.com', balance: 399000, status: 'active' },
    ],

    /* ═══ 销售结算单 ═══ */
    addCompanyAccount: (account) => set((s) => ({
      companyAccounts: [...s.companyAccounts, { id: `ca_${Date.now()}`, name: account.name, type: '银行存款', bankName: account.bankName, accountNo: account.accountNo, balance: 0, status: 'active' as const }],
    })),

    generateSalesStatement: ({ settleTarget, customerType, period, orderIds }) => {
      const orders = useOrderFlowStore.getState().orders;
      const picked = orderIds.map((id) => orders.find((o) => o.id === id)).filter(Boolean) as ExternalOrder[];
      if (picked.length === 0) return { ok: false, msg: '请至少勾选 1 张已确收履约单' };
      const invalid = picked.find((o) => o.processStatus === 'cancelled' || o.fulfillment?.stage !== 'confirmed');
      if (invalid) return { ok: false, msg: `履约单 ${invalid.code} 未确收或已取消，不能纳入结算单` };
      const used = get().salesStatements.flatMap((s) => s.lines.map((l) => l.orderId));
      const dup = picked.find((o) => used.includes(o.id));
      if (dup) return { ok: false, msg: `履约单 ${dup.code} 已在销售结算单中，不能重复纳入` };
      const lines: StatementLine[] = picked.map((o) => ({ orderId: o.id, orderCode: fulfillmentNoOf(o.code, o.parentCode), amount: statementAmountOf(o) }));
      const amount = lines.reduce((s, l) => s + l.amount, 0);
      const code = nextCode('JSXS', get().salesStatements.map((s) => s.code));
      const stmt: SalesStatement = {
        id: `stmt_${Date.now()}`,
        code,
        source: 'dacha',
        settleTarget,
        customerType,
        period: period.trim() || '手工生成（账期参考）',
        lines,
        amount,
        adjustments: [],
        invoices: [],
        receipts: [],
        status: 'pending',
        createdBy: OPERATOR,
        createdAt: nowStamp(),
        ops: [op('生成销售结算单（淡茶发起）', `${lines.length} 行 · ¥${amount.toLocaleString()}`)],
      };
      set((s) => ({ salesStatements: [stmt, ...s.salesStatements] }));
      return { ok: true, msg: `销售结算单 ${code} 已生成（待确认），共 ${lines.length} 行 · ¥${amount.toLocaleString()}`, code };
    },

    registerCustomerStatement: ({ settleTarget, customerType, period, orderIds, customerStatementNo, customerAmount }) => {
      const orders = useOrderFlowStore.getState().orders;
      const picked = orderIds.map((id) => orders.find((o) => o.id === id)).filter(Boolean) as ExternalOrder[];
      if (picked.length === 0) return { ok: false, msg: '请至少勾选 1 张已确收履约单' };
      const invalid = picked.find((o) => o.processStatus === 'cancelled' || o.fulfillment?.stage !== 'confirmed');
      if (invalid) return { ok: false, msg: `履约单 ${invalid.code} 未确收或已取消，不能纳入结算单` };
      if (!customerStatementNo.trim()) return { ok: false, msg: '请填写客户对账单号' };
      if (!(customerAmount > 0)) return { ok: false, msg: '请填写客户对账金额' };
      const used = get().salesStatements.flatMap((s) => s.lines.map((l) => l.orderId));
      const dup = picked.find((o) => used.includes(o.id));
      if (dup) return { ok: false, msg: `履约单 ${dup.code} 已在销售结算单中，不能重复纳入` };
      const lines: StatementLine[] = picked.map((o) => ({ orderId: o.id, orderCode: fulfillmentNoOf(o.code, o.parentCode), amount: statementAmountOf(o) }));
      const amount = lines.reduce((s, l) => s + l.amount, 0);
      const diff = customerAmount - amount;
      const code = nextCode('JSXS', get().salesStatements.map((s) => s.code));
      const stmt: SalesStatement = {
        id: `stmt_${Date.now()}`,
        code,
        source: 'customer',
        settleTarget,
        customerType,
        period: period.trim() || '客户发起对账（账期参考）',
        lines,
        amount,
        customerStatementNo: customerStatementNo.trim(),
        customerAmount,
        adjustments: [],
        invoices: [],
        receipts: [],
        status: 'pending',
        createdBy: OPERATOR,
        createdAt: nowStamp(),
        ops: [
          op('登记客户发起对账', `客户对账单号 ${customerStatementNo.trim()} · 客户金额 ¥${customerAmount.toLocaleString()}`),
          op('差异核对', `淡茶侧 ¥${amount.toLocaleString()} · 差异 ${diff >= 0 ? '+' : ''}¥${diff.toLocaleString()}${diff !== 0 ? '（差异调整待确认）' : '（无差异）'}`),
        ],
      };
      set((s) => ({ salesStatements: [stmt, ...s.salesStatements] }));
      return { ok: true, msg: `销售结算单 ${code} 已登记（客户发起对账 · 待确认）${diff !== 0 ? `，差异 ${diff >= 0 ? '+' : ''}¥${diff.toLocaleString()} 待调整` : ''}`, code };
    },

    confirmSalesStatement: (id) => {
      const stmt = get().salesStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status === 'closed') return { ok: false, msg: '结算单已办结' };
      if (stmt.status === 'confirmed') return { ok: false, msg: '结算单已确认，金额已锁定' };
      set((s) => ({
        salesStatements: s.salesStatements.map((x) => (x.id === id
          ? { ...x, status: 'confirmed' as const, confirmedBy: OPERATOR, confirmedAt: nowStamp(), disputeReason: undefined, ops: [...x.ops, op('确认对账', '对账阶段完成，金额锁定 → 进入结算阶段')] }
          : x)),
      }));
      // 回写履约单：确认对账 → 订单进度＝结算中
      const flow = useOrderFlowStore.getState();
      stmt.lines.forEach((l) => flow.startSettlement(l.orderId));
      return { ok: true, msg: `销售结算单 ${stmt.code} 已确认，金额锁定，其下履约单订单进度进入结算中` };
    },

    disputeSalesStatement: (id, reason) => {
      const stmt = get().salesStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (!reason.trim()) return { ok: false, msg: '请填写异议原因' };
      if (stmt.status === 'closed') return { ok: false, msg: '结算单已办结' };
      if (stmt.status === 'confirmed') return { ok: false, msg: '已确认的结算单金额锁定，如有调整请走退货冲减' };
      set((s) => ({ salesStatements: s.salesStatements.map((x) => (x.id === id ? { ...x, status: 'disputed' as const, disputeReason: reason.trim(), ops: [...x.ops, op('登记异议', reason.trim())] } : x)) }));
      return { ok: true, msg: `销售结算单 ${stmt.code} 已标记有异议，调整后重新确认` };
    },

    adjustSalesStatement: (id, { amount, reason, refCode }) => {
      const stmt = get().salesStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status === 'closed') return { ok: false, msg: '结算单已办结，退货冲减请开红字发票后另行处理' };
      if (stmt.status === 'confirmed') return { ok: false, msg: '已确认的结算单金额锁定，不能调整（走退货冲减）' };
      if (!(amount > 0)) return { ok: false, msg: '冲减金额须大于 0' };
      const netAfter = netOf(stmt) - amount;
      if (netAfter < 0) return { ok: false, msg: '冲减后净额不能为负' };
      if (receivedOf(stmt) > netAfter + 0.001) return { ok: false, msg: '冲减金额超过已收金额，请先与客户确认退款' };
      const adj = { id: `adj_${Date.now()}`, amount, date: today(), reason: reason.trim(), refCode };
      set((s) => ({ salesStatements: s.salesStatements.map((x) => (x.id === id ? { ...x, adjustments: [...x.adjustments, adj], ops: [...x.ops, op('差异调整 / 冲减', `${reason.trim()} · -¥${amount.toLocaleString()}`)] } : x)) }));
      set((s2) => ({ salesStatements: s2.salesStatements.map((x) => autoCloseSales(x)) }));
      return { ok: true, msg: `冲减 ¥${amount.toLocaleString()} 已登记，结算净额调整为 ¥${(netOf(get().salesStatements.find((x) => x.id === id)!)).toLocaleString()}` };
    },

    closeSalesStatement: (id) => {
      const stmt = get().salesStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status === 'closed') return { ok: false, msg: '结算单已办结' };
      if (receivedOf(stmt) < netOf(stmt) - 0.001) return { ok: false, msg: '仅收款全部到位的结算单可手工办结（已收款未开票场景）' };
      set((s) => ({ salesStatements: s.salesStatements.map((x) => (x.id === id ? { ...x, status: 'closed' as const, closedAt: nowStamp(), ops: [...x.ops, op('手工办结', '已收款未开票场景')] } : x)) }));
      return { ok: true, msg: `销售结算单 ${stmt.code} 已手工办结（已收款未开票）` };
    },

    /** 第三期：办结后退货提醒——已办结结算单发生退货时的待处理标记 */
    markClosedStatementReturn: (id, notice) => {
      set((s) => ({
        salesStatements: s.salesStatements.map((x) => (x.id === id
          ? { ...x, closedReturnNotice: notice, ops: [...x.ops, op('办结后退货提醒', notice)] }
          : x)),
      }));
    },

    /** 开票登记（财务 · 发票管理）：部分开票，多张发票累计覆盖；行核销回写履约单开票状态 */
    registerSalesInvoice: (id, { invoiceNo, amount, date, remark, file }) => {
      const stmt = get().salesStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status !== 'confirmed') return { ok: false, msg: '仅已确认的销售结算单可开票（先对账确认）' };
      const net = netOf(stmt);
      const invoiced = invoicedOf(stmt);
      if (!(amount > 0)) return { ok: false, msg: '开票金额须大于 0' };
      if (invoiced + amount > net + 0.001) return { ok: false, msg: `开票金额超出未开票余额（剩余 ¥${(net - invoiced).toLocaleString()}）` };
      if (!invoiceNo.trim()) return { ok: false, msg: '请填写发票号' };
      const invoice = { id: `inv_${Date.now()}`, invoiceNo: invoiceNo.trim(), amount, date, remark, file };
      set((s) => ({ salesStatements: s.salesStatements.map((x) => (x.id === id ? { ...x, invoices: [...x.invoices, invoice], ops: [...x.ops, op('开票登记', `${invoice.invoiceNo} · ¥${amount.toLocaleString()}`)] } : x)) }));
      // 行核销 FIFO 回写履约单开票状态
      const fresh = get().salesStatements.find((x) => x.id === id)!;
      const before = coverageByLine(stmt.lines, stmt.invoices);
      const after = coverageByLine(fresh.lines, fresh.invoices);
      const flow = useOrderFlowStore.getState();
      fresh.lines.forEach((l, i) => {
        if (after[i] >= l.amount && before[i] < l.amount) flow.registerInvoice(l.orderId, 'full');
        else if (after[i] > 0 && before[i] === 0) flow.registerInvoice(l.orderId, 'partial');
      });
      set((s2) => ({ salesStatements: s2.salesStatements.map((x) => autoCloseSales(x)) }));
      const done = get().salesStatements.find((x) => x.id === id)!;
      return { ok: true, msg: done.status === 'closed' ? `发票 ${invoice.invoiceNo} 已登记，开票收款齐备 → 已办结` : `发票 ${invoice.invoiceNo} 已登记（累计开票 ¥${invoicedOf(done).toLocaleString()} / ¥${netOf(done).toLocaleString()}）` };
    },

    /** 收款登记（财务 · 收款管理）：部分收款多笔核销；预存客户可选余额支付；行核销回写履约单收款状态 */
    registerSalesReceipt: (id, { amount, date, method, remark, payerAccount, receiverAccount }) => {
      const stmt = get().salesStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status !== 'confirmed') return { ok: false, msg: '仅已确认的销售结算单可收款（先对账确认）' };
      const net = netOf(stmt);
      const received = receivedOf(stmt);
      if (!(amount > 0)) return { ok: false, msg: '收款金额须大于 0' };
      if (received + amount > net + 0.001) return { ok: false, msg: `收款金额超出未收余额（剩余 ¥${(net - received).toLocaleString()}）` };
      // 预存余额支付：核销扣减客户预存余额
      if (method === 'wallet') {
        const wallet = get().wallets.find((w) => w.customerName === stmt.settleTarget);
        if (!wallet) return { ok: false, msg: `结算对象 ${stmt.settleTarget} 暂无预存账户` };
        if (wallet.balance < amount) return { ok: false, msg: `预存余额不足（余额 ¥${wallet.balance.toLocaleString()}）` };
        set((s) => ({
          wallets: s.wallets.map((w) => (w.customerName === stmt.settleTarget
            ? { ...w, balance: w.balance - amount, txns: [{ id: `wt_${Date.now()}`, time: nowStamp(), type: 'consume' as const, amount, balanceAfter: w.balance - amount, refCode: stmt.code, note: '销售结算单收款 · 预存余额支付' }, ...w.txns] }
            : w)),
        }));
      }
      const receipt = { id: `rc_${Date.now()}`, amount, date, method, remark, payerAccount, receiverAccount };
      set((s) => ({ salesStatements: s.salesStatements.map((x) => (x.id === id ? { ...x, receipts: [...x.receipts, receipt], ops: [...x.ops, op('收款登记', `¥${amount.toLocaleString()}${method === 'wallet' ? '（预存余额支付）' : ''}`)] } : x)) }));
      // 行核销 FIFO 回写履约单收款状态
      const fresh = get().salesStatements.find((x) => x.id === id)!;
      const before = coverageByLine(stmt.lines, stmt.receipts);
      const after = coverageByLine(fresh.lines, fresh.receipts);
      const flow = useOrderFlowStore.getState();
      fresh.lines.forEach((l, i) => {
        if (after[i] >= l.amount && before[i] < l.amount) flow.settleOrder(l.orderId, { onTime: true });
      });
      set((s2) => ({ salesStatements: s2.salesStatements.map((x) => autoCloseSales(x)) }));
      const done = get().salesStatements.find((x) => x.id === id)!;
      const methodNote = method === 'wallet' ? '（预存余额支付）' : '';
      return { ok: true, msg: done.status === 'closed' ? `收款已登记${methodNote}，开票收款齐备 → 已办结` : `收款已登记${methodNote}（累计收款 ¥${receivedOf(done).toLocaleString()} / ¥${netOf(done).toLocaleString()}）` };
    },

    /* ═══ 客户预存余额 ═══ */
    walletRecharge: (customerName, amount, note) => {
      if (!(amount > 0)) return { ok: false, msg: '充值金额须大于 0' };
      const cust = useCustomerStore.getState().customers.find((c) => c.name === customerName);
      set((s) => {
        const exist = s.wallets.find((w) => w.customerName === customerName);
        if (exist) {
          return {
            wallets: s.wallets.map((w) => (w.customerName === customerName
              ? { ...w, balance: w.balance + amount, txns: [{ id: `wt_${Date.now()}`, time: nowStamp(), type: 'recharge' as const, amount, balanceAfter: w.balance + amount, note: note ?? '预付款充值' }, ...w.txns] }
              : w)),
          };
        }
        return {
          wallets: [...s.wallets, {
            customerId: cust?.id ?? '', customerCode: cust?.customerCode, customerName, balance: amount,
            txns: [{ id: `wt_${Date.now()}`, time: nowStamp(), type: 'recharge' as const, amount, balanceAfter: amount, note: note ?? '预付款充值' }],
          }],
        };
      });
      return { ok: true, msg: `${customerName} 预存余额登记 ¥${amount.toLocaleString()} 成功` };
    },

    walletRefund: (customerName, amount, refCode, note) => {
      if (!(amount > 0)) return { ok: false, msg: '退款金额须大于 0' };
      const wallet = get().wallets.find((w) => w.customerName === customerName);
      if (!wallet || wallet.balance < amount) return { ok: false, msg: '预存余额不足' };
      set((s) => ({
        wallets: s.wallets.map((w) => (w.customerName === customerName
          ? { ...w, balance: w.balance - amount, txns: [{ id: `wt_${Date.now()}`, time: nowStamp(), type: 'refund' as const, amount, balanceAfter: w.balance - amount, refCode, note: note ?? '退货退款回预存余额' }, ...w.txns] }
          : w)),
      }));
      return { ok: true, msg: `已退款 ¥${amount.toLocaleString()} 至 ${customerName} 预存余额` };
    },

    /* ═══ 采购结算单 ═══ */
    generatePurchaseStatement: ({ supplierId, supplierName, hasTerminal, poIds, period }) => {
      const docs = usePurchaseStore.getState().docs;
      const picked = poIds.map((id) => docs.find((d) => d.id === id)).filter(Boolean) as typeof docs;
      if (picked.length === 0) return { ok: false, msg: '请至少勾选 1 张采购单' };
      const used = get().purchaseStatements.filter((s) => s.status !== 'closed').flatMap((s) => s.lines.map((l) => l.poId));
      const dup = picked.find((d) => used.includes(d.id));
      if (dup) return { ok: false, msg: `采购单 ${dup.code} 已在采购结算单中，不能重复纳入` };
      const notReady = picked.find((d) => !['pending_reconcile', 'reconciling'].includes(d.settleStatus ?? 'none') || !(d.payableAmount! > 0));
      if (notReady) return { ok: false, msg: `采购单 ${notReady.code} 的发货单尚未全部确认应付，不能纳入结算单` };
      const other = picked.find((d) => d.supplierId !== picked[0].supplierId);
      if (other) return { ok: false, msg: '一张结算单只能放同一合作商的采购单' };
      const lines: PurchaseStatementLine[] = picked.map((d) => ({ poId: d.id, poCode: d.code, orderCode: d.childOrderCode, amount: d.payableAmount ?? d.amount }));
      const amount = lines.reduce((s, l) => s + l.amount, 0);
      const carriedPrepaid = picked.reduce((s, d) => s + prepaidOf(d), 0);
      const code = nextCode('CGJS', get().purchaseStatements.map((s) => s.code));
      const stmt: PurchaseStatement = {
        id: `pstmt_${Date.now()}`,
        code,
        supplierId,
        supplierName,
        hasTerminal,
        period: period.trim() || '手工生成（账期参考）',
        lines,
        amount,
        paymentStage: 'after_receipt',
        invoices: [],
        payments: [],
        adjustments: [],
        carriedPrepaid,
        refunds: [],
        status: 'pending',
        createdBy: OPERATOR,
        createdAt: nowStamp(),
        ops: [op('生成采购结算单', `${lines.length} 张采购单 · 结算金额 ¥${amount.toLocaleString()}${carriedPrepaid > 0 ? ` · 已预付 ¥${carriedPrepaid.toLocaleString()}` : ''}`)],
      };
      set((s) => ({ purchaseStatements: [stmt, ...s.purchaseStatements] }));
      syncPoSettle(stmt, lines.map((l) => l.poId), 'reconciling');
      return { ok: true, msg: `采购结算单 ${code} 已生成（待确认），共 ${lines.length} 张采购单 · 结算金额 ¥${amount.toLocaleString()}${carriedPrepaid > 0 ? `，待付款 ¥${(amount - carriedPrepaid).toLocaleString()}` : ''}`, code };
    },

    confirmPurchaseStatement: (id, operator) => {
      const stmt = get().purchaseStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status === 'closed') return { ok: false, msg: '结算单已办结' };
      if (stmt.status === 'confirmed') return { ok: false, msg: '结算单已确认，金额已锁定' };
      const by = operator ?? (stmt.hasTerminal ? stmt.supplierName : '管理员（后台代确认）');
      const confirmedAt = nowStamp();
      /* 付款到期日 = 确认日 + 账期（取明细采购单中最晚的到期日） */
      const docs = usePurchaseStore.getState().docs;
      const dueDate = stmt.lines.map((l) => dueDateOf(docs.find((d) => d.id === l.poId)?.paymentTerms, confirmedAt)).filter((d): d is string => !!d).sort().pop();
      set((s) => ({
        purchaseStatements: s.purchaseStatements.map((x) => (x.id === id
          ? { ...x, status: 'confirmed' as const, confirmedBy: by, confirmedAt, dueDate, disputeReason: undefined, ops: [...x.ops, { time: nowStamp(), operator: by, action: stmt.disputeReason ? '再次确认对账' : '确认对账', detail: `${stmt.hasTerminal ? '合作商终端在线确认' : '管理后台代确认（未开合作商终端）'}${dueDate ? ` · 付款到期日 ${dueDate}` : ''}` }] }
          : x)),
      }));
      syncPoSettle(stmt, stmt.lines.map((l) => l.poId), 'settling');
      const net = purchaseNetOf({ ...stmt, adjustments: [] });
      void net;
      return { ok: true, msg: `采购结算单 ${stmt.code} 已确认（${by}），金额锁定${dueDate ? `，付款到期日 ${dueDate}` : ''}，可登记收票与付款` };
    },

    disputePurchaseStatement: (id, reason, operator) => {
      const stmt = get().purchaseStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (!reason.trim()) return { ok: false, msg: '请填写异议原因' };
      if (stmt.status === 'closed') return { ok: false, msg: '结算单已办结，如有问题请走采购退货' };
      if (stmt.status === 'confirmed' && (purchasePaidOf(stmt) > 0.001 || purchaseInvoicedOf(stmt) > 0.001)) {
        return { ok: false, msg: '结算单已付款或已收票，不能提出异议，请走采购退货冲减' };
      }
      const by = operator ?? (stmt.hasTerminal ? stmt.supplierName : OPERATOR);
      set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === id
        ? { ...x, status: 'disputed' as const, disputeReason: reason.trim(), confirmedBy: undefined, confirmedAt: undefined, dueDate: undefined, ops: [...x.ops, { time: nowStamp(), operator: by, action: '提出异议', detail: reason.trim() }] }
        : x)) }));
      syncPoSettle(stmt, stmt.lines.map((l) => l.poId), 'reconciling');
      return { ok: true, msg: `采购结算单 ${stmt.code} 已提出异议，后台可调整明细后再次确认` };
    },

    adjustPurchaseStatement: (id, { removePoIds = [], amount, reason }) => {
      const stmt = get().purchaseStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status !== 'disputed') return { ok: false, msg: '仅「有异议」的结算单可调整明细' };
      if (!reason.trim()) return { ok: false, msg: '请填写调整原因' };
      if (removePoIds.length === 0 && !(amount && amount !== 0)) return { ok: false, msg: '请移出采购单或填写修正金额' };
      const kept = stmt.lines.filter((l) => !removePoIds.includes(l.poId));
      const removedAmount = stmt.lines.filter((l) => removePoIds.includes(l.poId)).reduce((s, l) => s + l.amount, 0);
      const removedPrepaid = stmt.lines.filter((l) => removePoIds.includes(l.poId)).reduce((s, l) => s + prepaidOfDoc(l.poId), 0);
      const adj: PurchaseStatementAdjustment[] = [];
      if (amount && amount !== 0) {
        adj.push({ id: `adj_${Date.now()}`, amount, reason: reason.trim(), date: today() });
      }
      const next: PurchaseStatement = {
        ...stmt,
        lines: kept,
        amount: kept.reduce((s, l) => s + l.amount, 0),
        carriedPrepaid: stmt.carriedPrepaid - removedPrepaid,
        adjustments: [...stmt.adjustments, ...adj],
        ops: [...stmt.ops, op('调整明细', [
          ...(removedAmount > 0 ? [`移出 ${removePoIds.length} 张采购单（¥${removedAmount.toLocaleString()}）`] : []),
          ...(amount ? [`修正金额 ${amount > 0 ? '+' : ''}¥${amount.toLocaleString()}`] : []),
          `原因：${reason.trim()}`,
        ].join(' · '))],
      };
      set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === id ? next : x)) }));
      syncPoSettle(stmt, removePoIds, 'pending_reconcile');
      return { ok: true, msg: `结算单 ${stmt.code} 明细已调整，结算金额 ¥${next.amount.toLocaleString()}，可再次确认对账` };
    },

    registerIncomingInvoice: (id, { invoiceNo, amount, date, file }) => {
      const stmt = get().purchaseStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status !== 'confirmed') return { ok: false, msg: '仅已确认的结算单可收票（先对账确认）' };
      if (!invoiceNo.trim()) return { ok: false, msg: '请填写发票号' };
      if (!(amount > 0)) return { ok: false, msg: '发票金额须大于 0' };
      const net = purchaseNetOf(stmt);
      const invoiced = purchaseInvoicedOf(stmt);
      if (net - invoiced <= 0.001) return { ok: false, msg: '该结算单已收满发票，不能再登记' };
      if (invoiced + amount > net + 0.001) return { ok: false, msg: `发票金额超出未收票余额（结算金额 ¥${net.toLocaleString()}，剩余 ¥${(net - invoiced).toLocaleString()}）` };
      const inv: PurchaseIncomingInvoice = { id: `pinv_${Date.now()}`, invoiceNo: invoiceNo.trim(), amount, date, file };
      set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === id ? { ...x, invoices: [...x.invoices, inv], ops: [...x.ops, op('收票登记', `${inv.invoiceNo} · ¥${amount.toLocaleString()}`)] } : x)) }));
      const closed = tryClosePurchase(id);
      const fresh = get().purchaseStatements.find((x) => x.id === id)!;
      return { ok: true, msg: closed ? `进项发票 ${inv.invoiceNo} 已登记，收票与付款均覆盖结算金额 → 已办结` : `进项发票 ${inv.invoiceNo} 已登记（累计 ¥${purchaseInvoicedOf(fresh).toLocaleString()} / ¥${purchaseNetOf(fresh).toLocaleString()}）` };
    },

    registerPurchasePayment: (id, { amount, date, account, remark, method, voucher, payerAccount, payeeAccount }) => {
      const stmt = get().purchaseStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status !== 'confirmed') return { ok: false, msg: '仅已确认的结算单可付款（先对账确认）' };
      if (!(amount > 0)) return { ok: false, msg: '付款金额须大于 0' };
      const unpaid = purchaseUnpaidOf(stmt);
      if (unpaid <= 0.001) return { ok: false, msg: '该结算单已无待付款金额' };
      if (amount > unpaid + 0.001) return { ok: false, msg: `付款金额超出待付款余额（结算金额 ¥${purchaseNetOf(stmt).toLocaleString()} − 已预付 ¥${stmt.carriedPrepaid.toLocaleString()} − 已付 ¥${purchasePaidOf(stmt).toLocaleString()} = ¥${unpaid.toLocaleString()}）` };
      const pay: PurchasePayment = { id: `ppay_${Date.now()}`, amount, date, account, method, voucher, remark, payerAccount, payeeAccount };
      set((s) => ({
        purchaseStatements: s.purchaseStatements.map((x) => (x.id === id
          ? { ...x, payments: [...x.payments, pay], ops: [...x.ops, op('付款登记', `¥${amount.toLocaleString()}${account ? ' · ' + account : ''}${method ? ' · ' + method : ''}${voucher ? ' · 凭证 ' + voucher : ''}`)] }
          : x)),
      }));
      const closed = tryClosePurchase(id);
      const fresh = get().purchaseStatements.find((x) => x.id === id)!;
      const left = purchaseUnpaidOf(fresh);
      return { ok: true, msg: closed ? `付款 ¥${amount.toLocaleString()} 已登记，收票与付款均覆盖结算金额 → 结算单 ${stmt.code} 已办结（采购单已结算）` : `付款 ¥${amount.toLocaleString()} 已登记${account ? `（${account}）` : ''}（待付款剩余 ¥${left.toLocaleString()}${fresh.status === 'confirmed' && left <= 0.001 ? '，收票后自动办结' : ''}）` };
    },

    closePurchaseStatementWithoutInvoice: (id, reason) => {
      const stmt = get().purchaseStatements.find((s) => s.id === id);
      if (!stmt) return { ok: false, msg: '结算单不存在' };
      if (stmt.status !== 'confirmed') return { ok: false, msg: '仅已确认的结算单可无票办结' };
      if (!reason.trim()) return { ok: false, msg: '请填写无票办结原因' };
      if (purchaseUnpaidOf(stmt) > 0.001) return { ok: false, msg: '付款未全部到位，不能办结' };
      set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === id ? { ...x, noInvoiceClose: { reason: reason.trim(), operator: OPERATOR, time: nowStamp() } } : x)) }));
      tryClosePurchase(id);
      return { ok: true, msg: `结算单 ${stmt.code} 已无票办结（${reason.trim()}），已留痕` };
    },

    applyReturnToStatement: (ret) => {
      if (ret.scheme !== 'refund' || !ret.docId) return { ok: true, msg: '' };
      const stmt = get().purchaseStatements.find((s) => s.lines.some((l) => l.poId === ret.docId));
      if (!stmt) return { ok: true, msg: '' };
      if (stmt.status === 'closed') {
        const exists = stmt.refunds.some((r) => r.refCode === ret.code);
        if (exists) return { ok: true, msg: '' };
        set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === stmt.id
          ? { ...x, refunds: [...x.refunds, { id: `rf_${Date.now()}`, amount: ret.amount, refCode: ret.code }], closedReturnNotice: `采购退货 ${ret.code} ¥${ret.amount.toLocaleString()} 退款待处理`, ops: [...x.ops, op('办结后退货 · 退款待处理', `${ret.code} · ¥${ret.amount.toLocaleString()}，等供货方退款后登记`)] }
          : x)) }));
        return { ok: true, msg: `结算单 ${stmt.code} 已办结，已标记「退款待处理」¥${ret.amount.toLocaleString()}` };
      }
      const reducible = Math.max(0, purchaseNetOf(stmt));
      const cut = Math.min(ret.amount, reducible);
      if (cut <= 0.001) return { ok: true, msg: '' };
      set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === stmt.id
        ? { ...x, adjustments: [...x.adjustments, { id: `adj_${Date.now()}`, amount: -cut, reason: `采购退货 ${ret.code} · ${ret.reason}`, refCode: ret.code, date: today() }], ops: [...x.ops, op('退货冲减', `${ret.code} · -¥${cut.toLocaleString()}，待付款相应减少`)] }
        : x)) }));
      markOverpaidRefund(stmt.id);
      const fresh = get().purchaseStatements.find((x) => x.id === stmt.id)!;
      return { ok: true, msg: `结算单 ${stmt.code} 已加负数调整行 ¥${cut.toLocaleString()}，待付款 ¥${purchaseUnpaidOf(fresh).toLocaleString()}` };
    },

    registerRefundReceived: (id, refundId) => {
      const stmt = get().purchaseStatements.find((s) => s.id === id);
      if (!stmt || !stmt.refunds.some((r) => r.id === refundId)) return { ok: false, msg: '退款记录不存在' };
      set((s) => ({ purchaseStatements: s.purchaseStatements.map((x) => (x.id === id
        ? {
            ...x,
            closedReturnNotice: x.refunds.every((r) => r.id === refundId || r.receivedAt) ? undefined : x.closedReturnNotice,
            refunds: x.refunds.map((r) => (r.id === refundId ? { ...r, receivedAt: nowStamp() } : r)),
            ops: [...x.ops, op('供货方退款到账', x.refunds.find((r) => r.id === refundId)?.refCode ?? '')],
          }
        : x)) }));
      return { ok: true, msg: '供货方退款已登记到账' };
    },
  };
});

/** 客户 360 资金与经营指标（列表与详情抽屉单一口径派生） */
export interface CustomerFinanceSummary {
  wallet?: CustomerWallet;
  walletBalance: number;
  walletRecharged: number;
  statements: SalesStatement[];
  receivableUnpaid: number;
  unpaidStmtCount: number;
  pendingInvoice: number;
  returns: PartnerReturn[];
  activeReturnCount: number;
  activeReturnAmount: number;
  totalSales: number;
  yearSales: number;
  lastOrderDate?: string;
  /** 经平台销售金额（由平台客户结算，供直营客户详情提示） */
  viaPlatformSales: number;
}

/** 按客户编号优先、名称兜底派生客户资金与销售汇总 */
export function deriveCustomerFinance(
  target: { customerCode?: string; name: string },
  wallets: CustomerWallet[],
  statements: SalesStatement[],
  orders: ExternalOrder[],
  returns: PartnerReturn[],
): CustomerFinanceSummary {
  const code = target.customerCode;
  const name = target.name;
  const matchRef = (cCode?: string, cName?: string) => (code && cCode ? cCode === code : cName === name);

  const wallet = wallets.find((w) => matchRef(w.customerCode, w.customerName));
  const walletBalance = wallet?.balance ?? 0;
  const walletRecharged = wallet ? wallet.txns.filter((t) => t.type === 'recharge').reduce((s, t) => s + t.amount, 0) : 0;

  const stmts = statements.filter((s) => matchRef(s.customerCode, s.settleTarget));
  const openStmts = stmts.filter((s) => s.status !== 'closed');
  const receivableUnpaid = openStmts.reduce((s, x) => s + Math.max(0, netOf(x) - receivedOf(x)), 0);
  const unpaidStmtCount = openStmts.filter((x) => netOf(x) - receivedOf(x) > 0.001).length;
  const pendingInvoice = openStmts.reduce((s, x) => s + Math.max(0, netOf(x) - invoicedOf(x)), 0);

  const custReturns = returns.filter((r) => r.customerName === name);
  const activeReturns = custReturns.filter((r) => !['completed', 'rejected'].includes(r.status));
  const activeReturnCount = activeReturns.length;
  const activeReturnAmount = activeReturns.reduce((s, r) => s + r.refundAmount, 0);

  const thisYear = new Date().getFullYear().toString();
  // 母销售单（不含拆出的子履约单，避免重复统计）
  const motherOrders = orders.filter((o) => !o.parentCode && o.processStatus !== 'cancelled' && (
    matchRef(o.customerCode, o.customerName) || (o.salesPath === 'via_platform' && o.platformCustomerName === name)
  ));
  const totalSales = motherOrders.reduce((s, o) => s + o.totalAmount, 0);
  const yearSales = motherOrders.filter((o) => o.entryTime.startsWith(thisYear)).reduce((s, o) => s + o.totalAmount, 0);
  const lastOrderDate = motherOrders.length > 0
    ? motherOrders.reduce((max, o) => (o.entryTime > max ? o.entryTime : max), '').slice(0, 10)
    : undefined;
  const viaPlatformSales = motherOrders
    .filter((o) => o.salesPath === 'via_platform' && matchRef(o.customerCode, o.customerName))
    .reduce((s, o) => s + o.totalAmount, 0);

  return {
    wallet, walletBalance, walletRecharged,
    statements: stmts, receivableUnpaid, unpaidStmtCount, pendingInvoice,
    returns: custReturns, activeReturnCount, activeReturnAmount,
    totalSales, yearSales, lastOrderDate, viaPlatformSales,
  };
}


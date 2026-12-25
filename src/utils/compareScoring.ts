/**
 * 比单计分规则（10 分制，见 docs/销售模块需求设计说明书.md「比单评分与定标」节）
 *
 * 报名按商品单价：每个所选商品输入该商品的报名单价（数量按订单数量固定），
 * 单价下限 = 该商品底价单价，上限 = 该商品最高报价（= 售价 ×（1 − 平台扣点 − 淡茶扣点），直接销售平台扣点按 0 计）。
 *
 * 总分 = 报价得分 × 报价权重% + 积分得分 × 积分权重%（权重随订单快照固化，合计 100）
 * - 报价得分（按商品）：10 ×（最高报价 − 报名单价）÷（最高报价 − 底价单价），报价越低得分越高，
 *   报名单价 = 底价得 10 分，= 最高报价得 0 分；底价与最高报价相等时统一记 10 分。
 * - 商品底价单价（最低报价）：discount → 售价 × 折扣%；unitPrice → 逐商品设定的最低单价；最低报价不得高于最高报价。
 * - 积分得分 = 10 × 本人累计积分 ÷ 本次报名合作商中的最高累计积分
 *   （无满分上限，积分持续增长适用；积分高者得分高；积分 ≤ 0 记 0 分）。
 * - 分项保留 2 位小数，总分四舍五入到 1 位小数。
 * - 按商品分别定标：每个商品取总分第 1 名；同分依次比报价单价（低者优先）→ 积分 → 报名时间。
 *
 * 比单路径下，向服务商的采购价 / 结算价即比单报价（不再乘扣点）；
 * 淡茶利润 = 销售单价 ×（1 − 平台扣点）− 报价（直接销售时平台扣点按 0 计）。
 */
import type { CompareFloorRule } from '../types';

export const round1 = (n: number) => Math.round(n * 10) / 10;
export const round2 = (n: number) => Math.round(n * 100) / 100;

/** 商品最高报价单价 =（1 − 平台扣点 − 淡茶扣点）× 售价（totalRatePct 为平台扣点 + 淡茶扣点合计，%） */
export const maxQuoteUnitOf = (saleUnit: number, totalRatePct: number): number =>
  round2(Math.max(0, (saleUnit * (100 - totalRatePct)) / 100));

/** 商品底价单价（最低报价）：discount → 售价 × 折扣%；unitPrice → 逐商品设定的最低单价 */
export const itemFloorUnitOf = (saleUnit: number, rule: CompareFloorRule, productId: string): number => {
  if (rule.type === 'discount') return round2((saleUnit * rule.value) / 100);
  return round2(rule.unitPrices?.[productId] ?? 0);
};

/** 商品报价得分：报名单价越低得分越高（底价 10 分 / 最高报价 0 分）；底价=最高报价时记 10 分 */
export const quoteScoreOf = (bidUnit: number, floorUnit: number, maxQuoteUnit: number): number => {
  if (maxQuoteUnit <= floorUnit) return 10;
  return round2(Math.min(10, Math.max(0, (10 * (maxQuoteUnit - bidUnit)) / (maxQuoteUnit - floorUnit))));
};

/** 积分得分：本人累计积分 ÷ 本次报名者最高累计积分 × 10（≤0 记 0 分） */
export const creditScoreOf = (myScore: number, maxScore: number): number => {
  if (maxScore <= 0 || myScore <= 0) return 0;
  return round2((10 * myScore) / maxScore);
};

/** 合成总分：权重为百分比（合计 100） */
export const totalScoreOf = (quoteScore: number, scoreScore: number, wQuotePct: number, wScorePct: number): number =>
  round1((quoteScore * wQuotePct + scoreScore * wScorePct) / 100);

/** 权重归一：两框联动输入的兜底（合计强制 100） */
export const normalizeWeights = (quote: number, score: number): { quote: number; score: number } => {
  const q = Math.min(100, Math.max(0, Math.round(quote)));
  const s = Math.min(100, Math.max(0, Math.round(score)));
  const sum = q + s;
  if (sum === 100) return { quote: q, score: s };
  if (sum <= 0) return { quote: 70, score: 30 };
  return { quote: Math.round((q / sum) * 100), score: 100 - Math.round((q / sum) * 100) };
};

/** 整单底价金额（展示用）：Σ 各商品底价单价 × 数量 */
export const floorTotalOf = (
  items: { productId: string; price: number; quantity: number }[],
  rule: CompareFloorRule,
): number =>
  items.reduce((s, it) => s + itemFloorUnitOf(it.price, rule, it.productId) * it.quantity, 0);

/** 比单最高报价单价（快照优先，缺失时按售价兜底的历史比单） */
export const itemMaxQuoteUnitOf = (
  compare: { maxQuotes?: Record<string, number> },
  item: { productId: string; price: number },
): number => compare.maxQuotes?.[item.productId] ?? item.price;

/** 比单规则说明（比单规则弹窗 / 管理后台详情页共用文案） */
export const COMPARE_RULE_TEXT = [
  '总分 = 报价得分 × 报价权重% + 积分得分 × 积分权重%。',
  '报价得分 = 10 ×（商品最高报价 − 报名单价）÷（商品最高报价 − 商品底价单价）。',
  '积分得分 = 10 × 本人累计积分 ÷ 本次报名合作商中的最高累计积分。',
].join('\n');

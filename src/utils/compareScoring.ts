/**
 * 比单计分规则（10 分制，见 docs/销售模块需求设计说明书.md「比单评分与定标」节）
 *
 * 报名按商品单价：每个所选商品输入该商品的报名单价（数量按订单数量固定），
 * 单价下限 = 该商品底价单价，上限 = 该商品售价。
 *
 * 总分 = 报价得分 × 报价权重% + 积分得分 × 积分权重%（权重随订单快照固化，合计 100）
 * - 报价得分（按商品）：10 ×（售价 − 报名单价）÷（售价 − 底价单价），报价越低得分越高，
 *   报名单价 = 底价得 10 分，= 售价得 0 分；底价与售价相等时统一记 10 分。
 * - 商品底价单价：discount → 售价 × 折扣%；unitPrice → 逐商品设定的最低单价。
 * - 积分得分 = 10 × 本人累计积分 ÷ 本次报名合作商中的最高累计积分
 *   （无满分上限，积分持续增长适用；积分高者得分高；积分 ≤ 0 记 0 分）。
 * - 分项保留 2 位小数，总分四舍五入到 1 位小数。
 * - 按商品分别定标：每个商品取总分第 1 名；同分依次比报价单价（低者优先）→ 积分 → 报名时间。
 */
import type { CompareFloorRule } from '../types';

export const round1 = (n: number) => Math.round(n * 10) / 10;
export const round2 = (n: number) => Math.round(n * 100) / 100;

/** 商品底价单价：discount → 售价 × 折扣%；unitPrice → 逐商品设定的最低单价 */
export const itemFloorUnitOf = (saleUnit: number, rule: CompareFloorRule, productId: string): number => {
  if (rule.type === 'discount') return round2((saleUnit * rule.value) / 100);
  return round2(rule.unitPrices?.[productId] ?? 0);
};

/** 商品报价得分：报名单价越低得分越高（底价 10 分 / 售价 0 分）；底价=售价时记 10 分 */
export const quoteScoreOf = (bidUnit: number, floorUnit: number, saleUnit: number): number => {
  if (saleUnit <= floorUnit) return 10;
  return round2(Math.min(10, Math.max(0, (10 * (saleUnit - bidUnit)) / (saleUnit - floorUnit))));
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

/** 比单规则说明（比单规则弹窗 / 管理后台详情页共用文案） */
export const COMPARE_RULE_TEXT = [
  '总分 = 报价得分 × 报价权重% + 积分得分 × 积分权重%（权重随比单快照固定，合计 100%；总分 0–10 分，保留 1 位小数）。',
  '报名按商品单价：每个所选商品输入该商品的报名单价（数量按订单数量固定、不可修改），单价下限与上限随商品展示——下限为该商品底价单价，上限为该商品售价。',
  '报价得分（按商品）：10 ×（商品售价 − 报名单价）÷（商品售价 − 商品底价单价）。报价 = 底价得 10 分，= 售价得 0 分，报价越低得分越高。',
  '商品底价单价：按售价折扣（各商品售价 × 折扣%）或逐商品设定最低单价，发起比单时确定。',
  '积分得分 = 10 × 本人累计积分 ÷ 本次报名合作商中的最高累计积分（积分无满分上限，积分高者得分高；积分 ≤ 0 记 0 分；定标时积分快照入结果）。',
  '到时自动定标：每个商品在报名该商品的合作商中取总分第 1 名履约；同分依次比报名单价（低者优先）→ 累计积分 → 报名时间。',
  '同一服务商获得多个商品第 1 名合并为一张履约单；多家履约商按所获商品总售价从高到低排序生成履约单（履约单发起比单的，总售价最高一单沿用原履约单号）；无报名商品退回分发待处理。',
].join('\n');

/**
 * 自营工作台 · 退货处理：自营履约订单的退货由管理后台「销售 → 销售退货」发起并推送至此；
 * 处理流程与合作商工作台退货管理同构（复用 PartnerReturns）。
 */
import PartnerReturns from '../partner/PartnerReturns';

export default function SelfopReturns() {
  return <PartnerReturns variant="self" />;
}

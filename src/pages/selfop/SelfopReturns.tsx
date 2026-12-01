/**
 * 自营工作台 · 退货管理
 * 自营履约订单的退货由管理后台发起并推送至此；处理流程与合作商工作台退货管理同构
 * （受理 → 联系客户寄回并登记物流 → 确认收货质检 → 完成退款 / 换货补发）。
 */
import PartnerReturns from '../partner/PartnerReturns';

export default function SelfopReturns() {
  return <PartnerReturns variant="self" />;
}

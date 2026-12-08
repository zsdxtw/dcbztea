/**
 * 自营履约 · 退货管理（原自营工作台退货，已并入管理后台「销售 → 自营履约」）
 * 自营履约订单的退货由管理后台发起并推送至此；处理流程与合作商工作台退货管理同构。
 */
import ContentHeader from '../../components/layout/ContentHeader';
import PartnerReturns from '../partner/PartnerReturns';

export default function SelfopReturns() {
  return (
    <>
      <ContentHeader title="自营退货" breadcrumbs={['销售', '自营履约', '自营退货']} />
      <div className="content-body">
        <div style={{ marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', padding: 'var(--space-3) var(--space-4)', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', lineHeight: 1.7 }}>
          自营履约订单的退货由管理后台「销售 → 销售退货」统一发起并推送至此：受理 → 联系客户寄回并登记物流 → 确认收货质检 → 完成退款 / 换货补发。
          退款完成联动冲减客户应收；采购退货按关联采购单处理。
        </div>
        <PartnerReturns variant="self" embedded />
      </div>
    </>
  );
}

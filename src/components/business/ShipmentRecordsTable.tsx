/**
 * 包裹明细表（履约单 : 发货记录 = 1 : 0..1；履约单 : 包裹 = 1 : N）
 * 管理后台 / 自营订单 / 合作商工作台共用；对外业务键统一为履约单号，此处仅展示内部包裹标识与来源。
 */
import Button from '../common/Button';
import { PACKAGE_STATUS_LABELS, type PackageRow } from '../../utils/shipmentProgress';
import { productDisplayName } from '../../utils/productSpec';

export default function ShipmentRecordsTable({ packages, onDeliver, onConfirm }: {
  packages: PackageRow[];
  /** 按包裹妥投（模拟物流推进） */
  onDeliver?: (packageId: string) => void;
  /** 按包裹确认收货（仅已妥投的包裹可确收） */
  onConfirm?: (packageId: string) => void;
}) {
  if (packages.length === 0) {
    return <div style={{ padding: 'var(--space-3)', fontSize: 'var(--text-sm)', color: 'var(--color-neutral-400)', textAlign: 'center' }}>暂无包裹（一次发货可含多个内部包裹，不生成对外发货单号）</div>;
  }
  const hasAction = !!onDeliver || !!onConfirm;
  return (
    <table className="detail-inline-table" style={{ margin: 0 }}>
      <thead>
        <tr>
          <th>包裹标识（内部）</th><th>来源</th><th>商品</th><th>物流公司 / 单号</th><th>发货时间</th><th style={{ width: 90 }}>状态</th>
          {hasAction && <th style={{ width: 150 }} />}
        </tr>
      </thead>
      <tbody>
        {packages.map((p) => {
          const st = PACKAGE_STATUS_LABELS[p.status];
          return (
            <tr key={p.id}>
              <td className="mono" style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
                {p.no}
                {p.shipmentId && p.no !== p.shipmentId && <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>发货记录 {p.shipmentId}</span>}
              </td>
              <td style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>
                {p.source}
                <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>{p.sourceName}</span>
              </td>
              <td style={{ fontSize: 'var(--text-sm)' }}>{p.items.map((i) => `${productDisplayName(i.productName, i.productId)}×${i.qty}`).join('、')}</td>
              <td style={{ fontSize: 'var(--text-sm)' }}>
                {p.logisticsCompany}
                <span className="mono" style={{ marginLeft: 6 }}>{p.trackingNo}</span>
              </td>
              <td className="mono" style={{ fontSize: 'var(--text-sm)', whiteSpace: 'nowrap' }}>{p.shippedAt}</td>
              <td>
                <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: st.bg, color: st.color, whiteSpace: 'nowrap' }}>{st.label}</span>
              </td>
              {hasAction && (
                <td>
                  <div className="row-actions" style={{ whiteSpace: 'nowrap' }}>
                    {onDeliver && p.status === 'shipped' && <Button size="sm" variant="ghost" onClick={() => onDeliver(p.id)}>妥投</Button>}
                    {onConfirm && p.status === 'delivered' && <Button size="sm" variant="ghost" onClick={() => onConfirm(p.id)}>确认收货</Button>}
                  </div>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

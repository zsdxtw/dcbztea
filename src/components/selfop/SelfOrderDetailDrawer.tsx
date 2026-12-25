import { useEffect, useMemo, useState } from 'react';
import { specOfProductName, productDisplayName } from '../../utils/productSpec';
import Button from '../common/Button';
import DetailDrawer, { DrawerSection, InfoGrid, InfoItem } from '../common/DetailDrawer';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { usePurchaseStore } from '../../stores/purchaseStore';
import { useInventoryStore } from '../../stores/inventoryStore';
import { selfStageOf, acceptedSub, STAGE_META } from './selfStage';
import { buildSelfLedger, pendingConfirmOutbounds } from '../../utils/selfLedger';
import {
  FULFILLMENT_STAGE_LABELS, FULFILLMENT_STAGE_COLORS, stageOfOrder, fulfillmentTimes,
} from '../../utils/fulfillment';
import {
  PURCHASE_CONFIRM_LABELS, PURCHASE_EXEC_LABELS, PURCHASE_BUSINESS_TYPE_LABELS, purchaseBusinessTypeOf,
} from '../../types';
import type { ExternalOrder } from '../../types';
import SelfOutboundDialog from './SelfOutboundDialog';
import SelfDemandDialog from './SelfDemandDialog';
import SelfBackOrderDialog from './SelfBackOrderDialog';
import ShipmentRecordsTable from '../business/ShipmentRecordsTable';
import { buildFulfillGroup } from '../../utils/fulfillmentRows';
import { fulfillmentNoOf } from '../../utils/orderCodes';
import { teaProducts } from '../../data/teaProducts';
import { regionTextOf } from '../../data/regions';
import { PARTNER_DELIVERY_LABELS } from '../../data/partner';

const money = (n: number) => `¥${Math.round(n).toLocaleString()}`;
const pill = (bg: string, color: string, text: string) => (
  <span style={{ padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-xs)', fontWeight: 500, background: bg, color, whiteSpace: 'nowrap' }}>{text}</span>
);

/** 销售路径（详情版）：经平台销售展示具体平台客户名（同合作商销售订单详情） */
const salesPathTextOf = (o: Pick<ExternalOrder, 'salesPath' | 'platformCustomerName'>) => (o.salesPath === 'via_platform'
  ? `经平台销售（${o.platformCustomerName ?? '—'}）`
  : '直接销售');

export default function SelfOrderDetailDrawer({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const store = useOrderFlowStore;
  const orders = useOrderFlowStore((s) => s.orders);
  const purchaseDocs = usePurchaseStore((s) => s.docs);
  const applications = usePurchaseStore((s) => s.applications);
  const outbounds = useInventoryStore((s) => s.outbounds);
  const batches = useInventoryStore((s) => s.batches);
  const current = orders.find((o) => o.id === orderId) ?? null;

  const [outboundOpen, setOutboundOpen] = useState(false);
  const [demandOpen, setDemandOpen] = useState(false);
  const [backOpen, setBackOpen] = useState(false);
  const [confirmOutboundOpen, setConfirmOutboundOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [imgPreview, setImgPreview] = useState<string | null>(null);
  /** 入仓配送：入仓信息 / 收货信息 两个 tab 切换 */
  const [contactTab, setContactTab] = useState<'warehouse' | 'receiver'>('warehouse');

  useEffect(() => {
    setOutboundOpen(false); setDemandOpen(false); setBackOpen(false); setConfirmOutboundOpen(false); setNotice(''); setImgPreview(null); setContactTab('warehouse');
  }, [orderId]);

  const currentPos = useMemo(
    () => (current ? purchaseDocs.filter((d) => d.childOrderId === current.id || d.orderId === current.id) : []),
    [purchaseDocs, current],
  );
  const currentApps = useMemo(
    () => (current ? applications.filter((a) => a.orderId === current.id) : []),
    [applications, current],
  );

  const ledger = useMemo(
    () => (current
      ? buildSelfLedger({ order: current, outbounds, applications, docs: purchaseDocs })
      : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current, outbounds, applications, purchaseDocs, batches],
  );

  if (!current || !ledger) return null;

  const stage = selfStageOf(current, currentPos, { shipped: ledger.shipped, ordered: ledger.ordered });
  const meta = STAGE_META[stage];
  const canAccept = stage === 'pending_accept';
  const canArrange = stage === 'accepted' && ledger.allocatable > 0;
  /* 包裹明细与列表同口径（一履约单最多 1 条发货记录、可含多个内部包裹） */
  const group = buildFulfillGroup(current, purchaseDocs);
  const packages = group.packages;
  const autoPending = pendingConfirmOutbounds(outbounds, current.id);

  const deliverAllPackages = () => {
    const targets = packages.filter((p) => p.status === 'shipped').map((p) => p.id);
    let msg = '';
    targets.forEach((id) => { msg = store.getState().deliverSelfShipment(current.id, id).msg; });
    if (msg) flash(msg);
  };
  const confirmAllPackages = () => {
    const targets = packages.filter((p) => p.status === 'delivered').map((p) => p.id);
    let msg = '';
    targets.forEach((id) => { msg = store.getState().confirmShipment(current.id, id).msg; });
    if (msg) flash(msg);
  };

  const flash = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((cur) => (cur === text ? '' : cur)), 3500);
  };
  /** 一键复制字段内容（同合作商销售订单详情） */
  const copyField = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`已复制${label}`);
    } catch {
      flash('复制失败，请手动复制');
    }
  };

  const deliveryLabel = PARTNER_DELIVERY_LABELS[current.deliveryMode ?? 'direct'];
  /** 入仓配送：入仓信息 / 收货信息 两个 tab 切换；直送客户：仅展示收货信息 */
  const itemTotal = current.items.reduce((sum, it) => sum + it.price * it.quantity, 0);

  return (
    <DetailDrawer
      open
      onClose={onClose}
      badge="SO"
      title={fulfillmentNoOf(current.code, current.parentCode)}
      statusTag={pill(meta.bg, meta.color, meta.label)}
      subtitle={(
        <span style={{ color: 'var(--color-module-current-base)', fontWeight: 'normal' }}>
          {`${current.customerName} · ${deliveryLabel} · ${salesPathTextOf(current)}`}
        </span>
      )}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          {canAccept && (
            <Button onClick={() => {
              const r = store.getState().acceptSelfOrder(current.id);
              flash(r.msg);
            }}>接单</Button>
          )}
          {canArrange && (
            <>
              <Button onClick={() => { setNotice(''); setDemandOpen(true); }}>以销定采</Button>
              <Button onClick={() => { setNotice(''); setOutboundOpen(true); }}>库存发货</Button>
            </>
          )}
          {autoPending.length > 0 && (
            <Button variant="ghost" style={{ color: '#9A7A1C' }} onClick={() => setConfirmOutboundOpen(true)}>待确认出库 {autoPending.length}</Button>
          )}
          {packages.some((p) => p.status === 'shipped') && (
            <Button variant="ghost" onClick={deliverAllPackages}>妥投</Button>
          )}
          {packages.some((p) => p.status === 'delivered') && (
            <Button variant="ghost" onClick={confirmAllPackages}>确认收货</Button>
          )}
          {(stage === 'pending_accept' || stage === 'accepted') && (
            <Button variant="ghost" onClick={() => { setNotice(''); setBackOpen(true); }}>退回</Button>
          )}
        </>
      }
    >
      {notice && (
        <div style={{ padding: '8px 12px', background: '#E8F5E9', color: '#01795D', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-3)' }}>{notice}</div>
      )}

      {/* 商品明细置顶：内容与样式参照合作商工作台销售订单详情（图片 / 品牌 / 规格 / 数量 / 单价 / 小计 / 合计） */}
      <DrawerSection title={`商品明细（${current.items.length} 种 · 已发 ${group.shippedQty}/${group.orderedQty} 件）`}>
        <table className="detail-inline-table">
          <thead>
            <tr>
              <th style={{ width: 44 }}>序号</th>
              <th style={{ width: 84 }}>图片</th>
              <th>商品名称</th>
              <th style={{ width: 90 }}>品牌</th>
              <th style={{ width: 110 }}>规格</th>
              <th style={{ width: 80 }}>数量</th>
              <th style={{ width: 120 }}>单价</th>
              <th style={{ width: 100, textAlign: 'right' }}>小计</th>
            </tr>
          </thead>
          <tbody>
            {current.items.map((it, i) => {
              const prod = teaProducts.find((x) => x.id === it.productId) ?? teaProducts.find((x) => x.name === it.productName);
              const img = prod?.mainImages?.[0];
              return (
                <tr key={i}>
                  <td className="mono" style={{ color: 'var(--color-neutral-400)' }}>{i + 1}</td>
                  <td>{img
                    ? <img
                        src={img}
                        alt={productDisplayName(it.productName, it.productId)}
                        title="点击查看大图"
                        onClick={() => setImgPreview(img)}
                        style={{ width: 50, height: 50, minWidth: 50, maxWidth: 50, objectFit: 'cover', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-neutral-100)', cursor: 'zoom-in', boxSizing: 'border-box' }}
                      />
                    : <span style={{ display: 'inline-flex', width: 50, height: 50, borderRadius: 'var(--radius-sm)', background: 'var(--color-neutral-100)', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--color-neutral-400)' }}>无图</span>}
                  </td>
                  <td style={{ fontWeight: 'var(--font-medium)' }}>{productDisplayName(it.productName, it.productId)}</td>
                  <td>{prod?.brand ?? '—'}</td>
                  <td style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)' }}>{specOfProductName(it.productName, it.spec)}</td>
                  <td className="mono">{it.quantity}</td>
                  <td className="mono">{money(it.price)}</td>
                  <td className="mono" style={{ textAlign: 'right', fontWeight: 'var(--font-medium)' }}>{money(it.price * it.quantity)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div style={{ fontSize: 'var(--text-sm)', textAlign: 'right', borderTop: '1px solid var(--color-neutral-100)', marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)' }}>
          合计：<strong className="mono" style={{ color: 'var(--color-module-current-base)', fontSize: 'var(--text-md)' }}>{money(itemTotal)}</strong>
        </div>
      </DrawerSection>

      {current.deliveryMode === 'warehouse' ? (
        <DrawerSection
          title={(
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span className="contact-tabs">
                <button type="button" className={`contact-tab${contactTab === 'warehouse' ? ' active' : ''}`} onClick={() => setContactTab('warehouse')}>入仓信息</button>
                <button type="button" className={`contact-tab${contactTab === 'receiver' ? ' active' : ''}`} onClick={() => setContactTab('receiver')}>收货信息</button>
              </span>
              <button
                type="button"
                style={{ fontSize: 12, background: 'none', border: 0, padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: 'var(--color-module-current-secondary)' }}
                onClick={() => (contactTab === 'warehouse'
                  ? copyField(
                    `入仓收货人：${current.warehouseReceiver || '—'}\n联系电话：${current.warehousePhone || '—'}\n入仓地区：${current.warehouseRegion || '—'}\n详细地址：${current.warehouseAddress || '—'}`,
                    '一键复制完成',
                  )
                  : copyField(
                    `收货人：${current.receiver}\n联系电话：${current.receiverPhone}\n详细地址：${current.receiverAddress}`,
                    '一键复制完成',
                  ))}
              >一键复制</button>
            </span>
          )}
        >
          {contactTab === 'warehouse' ? (
            <InfoGrid cols={4}>
              <InfoItem label="入仓收货人">{current.warehouseReceiver || '—'}</InfoItem>
              <InfoItem label="联系电话" mono>{current.warehousePhone || '—'}</InfoItem>
              <InfoItem label="入仓地区">{current.warehouseRegion || '—'}</InfoItem>
              <InfoItem label="详细地址">{current.warehouseAddress || '—'}</InfoItem>
              <InfoItem label="备注" span={4}>{current.remark || '—'}</InfoItem>
            </InfoGrid>
          ) : (
            <InfoGrid cols={4}>
              <InfoItem label="收货人">{current.receiver}</InfoItem>
              <InfoItem label="联系电话" mono>{current.receiverPhone}</InfoItem>
              <InfoItem label="收货地区">{regionTextOf(current.customerRegion, current.receiverAddress)}</InfoItem>
              <InfoItem label="详细地址">{current.receiverAddress || '—'}</InfoItem>
            </InfoGrid>
          )}
        </DrawerSection>
      ) : (
        <DrawerSection
          title={(
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span>收货信息</span>
              <button
                type="button"
                style={{ fontSize: 12, background: 'none', border: 0, padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: 'var(--color-module-current-secondary)' }}
                onClick={() => copyField(
                  `收货人：${current.receiver}\n联系电话：${current.receiverPhone}\n详细地址：${current.receiverAddress}`,
                  '一键复制完成',
                )}
              >一键复制</button>
            </span>
          )}
        >
          <InfoGrid cols={4}>
            <InfoItem label="收货人">{current.receiver}</InfoItem>
            <InfoItem label="联系电话" mono>{current.receiverPhone}</InfoItem>
            <InfoItem label="收货地区">{regionTextOf(current.customerRegion, current.receiverAddress)}</InfoItem>
            <InfoItem label="详细地址">{current.receiverAddress || '—'}</InfoItem>
            <InfoItem label="备注" span={4}>{current.remark || '—'}</InfoItem>
          </InfoGrid>
        </DrawerSection>
      )}

      <DrawerSection title="订单信息">
        <InfoGrid cols={4}>
          <InfoItem label="销售履约单号" mono emph>{fulfillmentNoOf(current.code, current.parentCode)}</InfoItem>
          {current.parentCode && <InfoItem label="关联母销售单" mono>{current.parentCode}</InfoItem>}
          <InfoItem label="客户名称">{current.customerName}</InfoItem>
          <InfoItem label="客户类型">{current.customerType || '—'}</InfoItem>
          <InfoItem label="销售路径">{salesPathTextOf(current)}</InfoItem>
          <InfoItem label="配送方式">{deliveryLabel}</InfoItem>
          <InfoItem label="订单状态">{meta.label}</InfoItem>
          <InfoItem label="下单日期">{current.entryTime.slice(0, 10)}</InfoItem>
          <InfoItem label="总金额" mono emph valueStyle={{ color: 'var(--color-module-current-base)' }}>{money(current.totalAmount)}</InfoItem>
        </InfoGrid>
      </DrawerSection>

      <DrawerSection title={`包裹明细（${packages.length} 个包裹 · 已发 ${group.shippedQty}/${group.orderedQty} 件）`}>
        <ShipmentRecordsTable
          packages={packages}
          onDeliver={(pid) => store.getState().deliverSelfShipment(current.id, pid)}
          onConfirm={(pid) => store.getState().confirmShipment(current.id, pid)}
        />
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-2)', lineHeight: 1.7 }}>
          自营订单以销售履约单号唯一成行（不展示发货单号）；一次发货可含多个内部包裹并共享内部 shipmentId。
          全部数量发出后订单进入「运输中」，管理后台按包裹确认收货，全部包裹确收后订单进入「已确收」。
        </div>
      </DrawerSection>

      {(currentApps.length > 0 || currentPos.length > 0) && (
        <DrawerSection title={`采购进度（申请 ${currentApps.length} · 采购单 ${currentPos.length}）`}>
          {currentApps.length > 0 && (
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-2)' }}>
              <thead><tr><th>采购申请</th><th>场景</th><th>允许直发</th><th>商品 / 数量</th><th>期望到货</th><th>状态</th><th>已转采购单</th></tr></thead>
              <tbody>
                {currentApps.map((a) => (
                  <tr key={a.id}>
                    <td className="mono">{a.code}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{a.kind === 'sales' ? '以销定采' : '采购备货'}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{(a.allowDirect ?? true) ? '允许' : '仅入库'}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{a.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}</td>
                    <td className="mono" style={{ fontSize: 'var(--text-sm)' }}>{a.expectedDate ?? '—'}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{a.status === 'pending' ? '待下单' : a.status === 'ordered' ? '已转采购单' : '已取消'}</td>
                    <td className="mono" style={{ fontSize: 'var(--text-xs)' }}>{a.docCode ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {currentPos.length > 0 && (
            <table className="detail-inline-table">
              <thead><tr><th>采购单号</th><th>类型</th><th>供货方</th><th>商品 / 数量</th><th>确认</th><th>执行</th><th>包裹数</th></tr></thead>
              <tbody>
                {currentPos.map((d) => (
                  <tr key={d.id}>
                    <td className="mono">{d.code}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_BUSINESS_TYPE_LABELS[purchaseBusinessTypeOf(d)]}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{d.supplierName}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{d.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.quantity}`).join('、')}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_CONFIRM_LABELS[d.confirmStatus ?? 'pending']}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{PURCHASE_EXEC_LABELS[d.execStatus ?? 'pending_ship']}</td>
                    <td className="mono">{(d.shipments ?? []).length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)', marginTop: 'var(--space-2)' }}>
            采购进度只读：供货方、采购价与直发 / 入库数量由采购在「采购 → 采购管理 → 采购申请 → 生成采购单」确定。
          </div>
        </DrawerSection>
      )}

      {stage === 'confirmed' && (
        <DrawerSection title="已确收">
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', lineHeight: 1.7 }}>客户已确认收货，分发状态为分发已完成。</div>
        </DrawerSection>
      )}

      {/* 履约时间线：位于处理轨迹上方 */}
      <DrawerSection title="履约时间线">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          {(() => { const st = stageOfOrder(current); const sc = FULFILLMENT_STAGE_COLORS[st]; return pill(sc.bg, sc.color, FULFILLMENT_STAGE_LABELS[st]); })()}
          <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>待接单 → 已接单 → 运输中 → 已妥投 → 已确收（按包裹确收）</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 12 }}>
          {fulfillmentTimes(current).map((t) => (
            <div key={t.label}>
              <div style={{ fontSize: 12, color: 'var(--color-neutral-500)', marginBottom: 2 }}>{t.label}</div>
              <div className="mono" style={{ fontSize: 13, fontWeight: 500, color: t.value === '—' ? 'var(--color-neutral-400)' : 'var(--color-neutral-800)', whiteSpace: 'nowrap' }}>{t.value}</div>
            </div>
          ))}
        </div>
      </DrawerSection>

      <DrawerSection title="处理轨迹">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          {current.history.map((h, i) => (
            <div key={i} style={{ display: 'flex', gap: 'var(--space-3)', fontSize: 'var(--text-sm)' }}>
              <span className="mono" style={{ color: 'var(--color-neutral-400)', flexShrink: 0 }}>{h.time}</span>
              <span style={{ fontWeight: 500, flexShrink: 0 }}>{h.action}</span>
              {h.detail && <span style={{ color: 'var(--color-neutral-500)' }}>{h.detail}</span>}
            </div>
          ))}
        </div>
      </DrawerSection>

      {outboundOpen && (
        <SelfOutboundDialog
          order={current}
          ledger={ledger}
          onClose={() => setOutboundOpen(false)}
          onDone={(msg) => { setOutboundOpen(false); setNotice(msg); }}
        />
      )}
      {demandOpen && (
        <SelfDemandDialog
          order={current}
          ledger={ledger}
          onClose={() => setDemandOpen(false)}
          onDone={(msg) => { setDemandOpen(false); setNotice(msg); }}
        />
      )}
      {backOpen && (
        <SelfBackOrderDialog
          order={current}
          onClose={() => setBackOpen(false)}
          onDone={(msg) => { setBackOpen(false); flash(msg); }}
        />
      )}
      {confirmOutboundOpen && (
        <div className="category-dialog-overlay" onClick={() => setConfirmOutboundOpen(false)}>
          <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 720, maxWidth: '94vw' }}>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 4 }}>待确认出库 · {fulfillmentNoOf(current.code, current.parentCode)}</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-500)', marginBottom: 'var(--space-3)', lineHeight: 1.7 }}>
              以销定采的货到货后，系统已按「计入需求」的数量为该履约单预留库存并生成出库单（多采的尾货留在可用）。确认后仓库或合作商即可出库；不需要的可作废，数量回到待安排。
            </div>
            <table className="detail-inline-table" style={{ marginBottom: 'var(--space-3)' }}>
              <thead><tr><th>出库单号</th><th>发货仓</th><th>商品 / 数量</th><th>操作</th></tr></thead>
              <tbody>
                {autoPending.map((ob) => (
                  <tr key={ob.id}>
                    <td className="mono" style={{ fontWeight: 500 }}>{ob.code}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{ob.warehouseName}{ob.consign ? '（寄存）' : ''}</td>
                    <td style={{ fontSize: 'var(--text-sm)' }}>{ob.items.map((x) => `${productDisplayName(x.productName, x.productId)}×${x.qty}`).join('、')}</td>
                    <td><div className="row-actions">
                      <Button size="sm" onClick={() => { const r = useInventoryStore.getState().confirmAutoOutbound(ob.id); if (r.ok) { useOrderFlowStore.getState().logSelfOrder(current.id, '确认出库', `${ob.code} · ${ob.warehouseName}，已通知仓库出库`); flash(r.msg); } }}>确认出库</Button>
                      <Button size="sm" variant="ghost" onClick={() => { const reason = window.prompt('作废原因（写进履约单轨迹）'); if (!reason) return; const r = useInventoryStore.getState().voidOutbound(ob.id, reason); if (r.ok) { useOrderFlowStore.getState().logSelfOrder(current.id, '出库单作废', `${ob.code} · ${ob.warehouseName} · 原因：${reason}；预留已释放，数量回到待安排`); flash(r.msg); } }}>作废</Button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button variant="ghost" onClick={() => setConfirmOutboundOpen(false)}>关闭</Button>
              <Button onClick={() => {
                autoPending.forEach((ob) => { if (useInventoryStore.getState().confirmAutoOutbound(ob.id).ok) useOrderFlowStore.getState().logSelfOrder(current.id, '确认出库', `${ob.code} · ${ob.warehouseName}，已通知仓库出库`); });
                setConfirmOutboundOpen(false); flash('已全部确认出库，仓库可以出库');
              }}>全部确认出库</Button>
            </div>
          </div>
        </div>
      )}

      {/* 商品图片大图预览（同合作商销售订单详情） */}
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
    </DetailDrawer>
  );
}

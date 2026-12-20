/**
 * 订单分发（销售订单入口）Mock 数据源
 * 来源渠道：手工录入（manual）/ 平台直连推送（push）
 * 基础种子覆盖全部状态 + 程序化生成的 53 条随机状态演示订单（buildDemoOrders）
 */
import type { ExternalOrder, ExternalOrderItem, ExternalPlatform, FulfillmentStage } from '../types';
import { customerItems, CUSTOMER_TYPE_LABELS } from './customers';
import { teaProducts } from './teaProducts';
import { platformItems } from './platforms';
import { makeFulfillmentCode } from '../utils/orderCodes';

const minutesLater = (m: number) => Date.now() + m * 60 * 1000;

/** 销售履约单编号：`<母销售单编号>-LY<m><n>`；拆单按全局顺延，n=1 */
const lyCode = (soCode: string, mValue: number): string => makeFulfillmentCode(soCode, mValue, 1);

/** 示例数据一律以客户主数据为唯一依据：取客户档案 */
const customerOf = (name: string) => {
  const c = customerItems.find((x) => x.name === name);
  if (!c) throw new Error(`[示例数据] 客户主数据中不存在：${name}`);
  return c;
};

/** 客户区域展示：省 + 市（直辖市不重复），如 江苏南京 / 北京 / 上海 */
const regionOfCustomer = (c: ReturnType<typeof customerOf>): string => {
  const prov = c.province ?? '';
  const cityShort = (c.city ?? '').replace(/(市|自治州)$/, '');
  if (!prov || !cityShort || prov === cityShort) return prov || c.region;
  return `${prov}${cityShort}`;
};

/** 由客户主数据生成订单客户/收货快照（客户名、类型、区域、收货人与电话地址均来自档案） */
const customerSnapshot = (name: string) => {
  const c = customerOf(name);
  const oc = c.orderContacts?.[0];
  return {
    customerId: c.id,
    customerCode: c.customerCode,
    customerName: c.name,
    customerType: CUSTOMER_TYPE_LABELS[c.type],
    customerRegion: regionOfCustomer(c),
    receiver: oc?.name ?? c.contactPerson,
    receiverPhone: oc?.phone ?? c.contactPhone,
    receiverAddress: oc?.address ?? `${c.province ?? ''}${c.city ?? ''}${c.district ?? ''}${c.contactAddress ?? c.name}`,
  };
};

/** 由商品主数据生成订单明细行（名称/规格/售价均取自主数据） */
const productLine = (productId: string, quantity: number): ExternalOrderItem => {
  const p = teaProducts.find((x) => x.id === productId);
  if (!p) throw new Error(`[示例数据] 商品主数据中不存在：${productId}`);
  return { productId: p.id, productName: p.name, spec: p.spec, quantity, price: p.salesPrice };
};

/** 由平台主数据生成平台客户快照 */
const platformSnapshot = (platformId: string) => {
  const p = platformItems.find((x) => x.id === platformId);
  if (!p) throw new Error(`[示例数据] 平台主数据中不存在：${platformId}`);
  return { platformCustomerId: p.id, platformCustomerName: p.shortName || p.name };
};

const baseSeeds: ExternalOrder[] = [
  /* ── 待处理（手工录入） ── */
  {
    id: 'eo1', code: 'XS-2612140004', platform: 'tmall', externalOrderNo: 'TM-88213907-1',
    salesPath: 'via_platform', ...platformSnapshot('p2'),
    ...customerSnapshot('中信证券'),
    items: [productLine('7', 12)],
    totalAmount: 12288,
    deliveryMode: 'warehouse',
    warehouseReceiver: '深圳云仓收货组', warehousePhone: '0755-8234****',
    warehouseRegion: '广东深圳', warehouseAddress: '深圳市福田区云仓物流园 3 号库',
    remark: '双十一预售尾款订单',
    entryTime: '2026-12-14', operator: '运营小周', sourceChannel: 'manual',
    processStatus: 'unprocessed', dispatchState: 'unprocessed',
    history: [{ time: '2026-12-14', action: '手工录入订单', detail: '天猫平台 · 进入销售单处理' }],
  },

  /* ── 未分发（平台直连推送 · 等待销售单处理） ── */
  {
    id: 'eo_u2', code: 'XS-2612140009', platform: 'jd', externalOrderNo: 'JD-20261122-7781',
    ...customerSnapshot('品茗轩'),
    items: [productLine('2', 8), productLine('10', 6)],
    totalAmount: 5906,
    remark: '京东平台直连推送，待运营处理',
    entryTime: '2026-12-14 09:20:00', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'unprocessed', dispatchState: 'unprocessed',
    history: [{ time: '2026-12-14 09:20:00', action: '直连推送订单', detail: '京东平台 API 自动同步 · 进入销售单处理' }],
  },

  /* ── 待处理（平台直连推送 · 已拆单：LY01 已指定转派 / LY02 待分发） ── */
  {
    id: 'eo8', code: 'XS-2612140005', platform: 'douyin', externalOrderNo: 'DY-99012218',
    ...customerSnapshot('茶里王国'),
    items: [productLine('2', 25), productLine('15', 30)],
    totalAmount: 13600,
    remark: '抖音商城直连推送，自动建单',
    entryTime: '2026-12-14', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'pending',
    history: [
      { time: '2026-12-14', action: '直连推送订单', detail: '抖音商城 API 自动同步' },
      { time: '2026-12-14', action: '拆单', detail: '拆出子履约单 XS-2612140005-LY11、XS-2612140005-LY12，均挂本母销售单下' },
    ],
  },

  /* ── XS-2612140005 子履约单 LY01（碧螺春 · 已指定转派服务商云茶，待接单） ── */
  {
    id: 'eo8_ly1', code: 'XS-2612140005-LY11', parentCode: 'XS-2612140005',
    platform: 'douyin', externalOrderNo: 'DY-99012218',
    ...customerSnapshot('茶里王国'),
    items: [productLine('2', 25)],
    totalAmount: 8200,
    remark: '抖音商城直连推送，自动建单',
    entryTime: '2026-12-14', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'distribute_pending',
    path: 'distribute', distributeMode: 'assign',
    partnerId: '11', partnerName: '杭州云茶供应链管理有限公司',
    transferSource: 'assign', transferTime: '2026-12-14',
    history: [
      { time: '2026-12-14', action: '拆单生成子订单', detail: '从 XS-2612140005 拆出 · 碧螺春·一级×25' },
      { time: '2026-12-14', action: '指定转派', detail: '指定杭州云茶供应链管理有限公司 → 等待服务商接单' },
    ],
  },

  /* ── XS-2612140005 子履约单 LY02（寿眉 · 待分发） ── */
  {
    id: 'eo8_ly2', code: 'XS-2612140005-LY12', parentCode: 'XS-2612140005',
    platform: 'douyin', externalOrderNo: 'DY-99012218',
    ...customerSnapshot('茶里王国'),
    items: [productLine('15', 30)],
    totalAmount: 5400,
    remark: '抖音商城直连推送，自动建单',
    entryTime: '2026-12-14', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'pending',
    history: [{ time: '2026-12-14', action: '拆单生成子订单', detail: '从 XS-2612140005 拆出（剩余部分） · 寿眉·2019年陈×30' }],
  },

  /* ── 自营待安排（等管理后台在销售订单-分发订单接单） ── */
  {
    id: 'eo9', code: 'XS-2612140001', platform: 'tmall', externalOrderNo: 'TM-88012554-3',
    salesPath: 'via_platform', ...platformSnapshot('p1'),
    ...customerSnapshot('浦发银行'),
    items: [productLine('13', 15)],
    totalAmount: 11805,
    deliveryMode: 'warehouse',
    warehouseReceiver: '上海前置仓收货组', warehousePhone: '021-6123****',
    warehouseRegion: '上海浦东', warehouseAddress: '上海市浦东新区张江物流园 B2 库',
    remark: '走京东慧采平台，需提供随货同行单',
    entryTime: '2026-12-14', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'processed',
    path: 'self',
    history: [
      { time: '2026-12-14', action: '手工录入订单', detail: '天猫平台' },
      { time: '2026-12-14', action: '分发至自营（来单即接单）', detail: '可出库发货、以销定采' },
    ],
  },

  /* ── 转派待接单（指定转派：直播渠道大单指定服务商履约） ── */
  {
    id: 'eo5', code: 'XS-2612140006', platform: 'pdd', externalOrderNo: 'PDD-2093184-1',
    ...customerSnapshot('大益茶体验馆'),
    items: [productLine('12', 50)],
    totalAmount: 21300,
    remark: '渠道订单爆单，今晚 8 点前须发出',
    entryTime: '2026-12-14', operator: '运营小周', sourceChannel: 'manual',
    processStatus: 'distribute_pending',
    path: 'distribute', distributeMode: 'assign',
    partnerId: '6', partnerName: '厦门茶叶进出口有限公司',
    transferSource: 'assign', transferTime: '2026-12-14',
    history: [
      { time: '2026-12-14', action: '手工录入订单', detail: '拼多多平台' },
      { time: '2026-12-14', action: '指定转派', detail: '指定厦门茶叶进出口有限公司 → 等待服务商接单' },
    ],
  },

  /* ── 比单中（公开报名制：底价 88 折，已有 2 家报名） ── */
  {
    id: 'eo6', code: 'XS-2612140007', platform: 'jd', externalOrderNo: 'JD-20603995',
    salesPath: 'via_platform', ...platformSnapshot('p3'),
    ...customerSnapshot('交通银行'),
    items: [productLine('11', 40), productLine('10', 22)],
    totalAmount: 21754,
    entryTime: '2026-12-14', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'comparing',
    path: 'distribute', distributeMode: 'compare',
    compare: {
      deadline: minutesLater(40),
      floorRule: { type: 'discount', value: 88 },
      floorNote: '报名报价不得低于订单金额的 88 折（¥19,144）',
      weights: { quote: 70, score: 30 },
      quotes: [
        { supplierId: '6', supplierName: '厦门茶叶进出口有限公司', amount: 19900, quoteTime: '2026-12-14 10:12' },
        { supplierId: '11', supplierName: '杭州云茶供应链管理有限公司', amount: 20300, quoteTime: '2026-12-14 10:40' },
      ],
      scored: false,
    },
    history: [
      { time: '2026-12-14', action: '手工录入订单', detail: '京东平台' },
      { time: '2026-12-14', action: '发起比单', detail: '公开报名 · 底价为订单金额 88 折 · 报价 50% + 积分 50% 评分' },
    ],
  },

  /* ── 转派待接单（报备转出：人工匹配云茶商品报备后直接转出） ── */
  {
    id: 'eo12', code: 'XS-2612140008', platform: 'pdd', externalOrderNo: 'PDD-3355660-2',
    ...customerSnapshot('国网采购中心'),
    items: [productLine('37', 16)],
    totalAmount: 6720,
    remark: '拼多多平台订单',
    entryTime: '2026-12-14', operator: '运营小周', sourceChannel: 'push',
    processStatus: 'distribute_pending',
    reportMatches: [{ reportCode: 'BB20260910003', reportType: 'product', partnerId: '11', partnerName: '杭州云茶供应链管理有限公司' }],
    path: 'distribute',
    partnerId: '11', partnerName: '杭州云茶供应链管理有限公司',
    transferSource: 'report',
    history: [
      { time: '2026-12-14', action: '直连推送订单', detail: '拼多多 API 自动同步' },
      { time: '2026-12-14', action: '人工匹配报备并转出', detail: '人工勾选商品报备 BB20260910003（水金龟 · 江苏区域）→ 杭州云茶供应链管理有限公司 · 等待合作商接单' },
    ],
  },

  /* ── 转派待接单（报备转派：人工匹配云茶商品报备后转出） ── */
  {
    id: 'eo2', code: 'XS-2612140002', platform: 'jd', externalOrderNo: 'JD-20581773',
    ...customerSnapshot('刘先生'),
    items: [productLine('37', 20)],
    totalAmount: 8400,
    entryTime: '2026-12-14', operator: '运营小周', sourceChannel: 'manual',
    processStatus: 'distribute_pending',
    reportMatches: [{ reportCode: 'BB20260910003', reportType: 'product', partnerId: '11', partnerName: '杭州云茶供应链管理有限公司' }],
    path: 'distribute', distributeMode: 'assign',
    partnerId: '11', partnerName: '杭州云茶供应链管理有限公司',
    transferSource: 'report', transferTime: '2026-12-14',
    history: [
      { time: '2026-12-14', action: '手工录入订单', detail: '京东平台' },
      { time: '2026-12-14', action: '人工匹配报备并转出', detail: '人工勾选商品报备 BB20260910003（水金龟 · 江苏区域）→ 杭州云茶供应链管理有限公司 · 等待合作商接单' },
    ],
  },

  /* ── 转派待接单（指定转派 → 云茶，等合作商终端接单） ── */
  {
    id: 'eo10', code: 'XS-2612140003', platform: 'other', externalOrderNo: 'WX-20261024-66',
    ...customerSnapshot('华茗堂茶庄'),
    items: [productLine('1', 18)],
    totalAmount: 8136,
    entryTime: '2026-12-14', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'distribute_pending',
    path: 'distribute', distributeMode: 'assign',
    partnerId: '11', partnerName: '杭州云茶供应链管理有限公司',
    transferSource: 'assign', transferTime: '2026-12-14',
    history: [
      { time: '2026-12-14', action: '手工录入订单', detail: '微信小店' },
      { time: '2026-12-14', action: '指定转派', detail: '指定杭州云茶供应链管理有限公司（积分 61）→ 等待合作商接单' },
    ],
  },

  /* ── 已处理（报备转派 + 合作商已接单 + 发货中） ── */
  {
    id: 'eo3', code: 'XS-2612120001', platform: 'douyin', externalOrderNo: 'DY-7361902',
    ...customerSnapshot('国网采购中心'),
    items: [productLine('36', 30)],
    totalAmount: 8040,
    entryTime: '2026-12-12', operator: '运营老陈', sourceChannel: 'push',
    processStatus: 'processed',
    reportMatches: [{ reportCode: 'BB20261013004', reportType: 'region', partnerId: '11', partnerName: '杭州云茶供应链管理有限公司' }],
    path: 'distribute',
    partnerId: '11', partnerName: '杭州云茶供应链管理有限公司',
    transferSource: 'report', transferTime: '2026-12-12',
    partnerStatus: 'shipping',
    fulfillment: { stage: 'shipping', arriveTime: '2026-12-13 09:30', acceptTime: '2026-12-13 10:05', shipTime: '2026-12-13 16:40' },
    selfShipments: [{
      id: 'ss_eo3_pt', shipmentId: 'SHP-EO3-01', packageNo: 'PKG-2612120001-01',
      source: 'partner',
      warehouseId: 'partner', warehouseName: '杭州云茶供应链管理有限公司发货仓',
      logisticsCompany: '顺丰速运', trackingNo: 'SF139088231109',
      items: [{ productId: '36', productName: '雨花茶·特级', qty: 30 }],
      status: 'shipped', shippedAt: '2026-12-13 16:40',
    }],
    history: [
      { time: '2026-12-12', action: '直连推送订单', detail: '抖音平台 API 同步' },
      { time: '2026-12-12', action: '报备命中自动转出', detail: '命中地区报备 BB20261013004（国网采购中心 · 江苏南京）→ 云茶供应链 · 等待合作商接单' },
      { time: '2026-12-13', action: '合作商接单', detail: '云茶供应链已接单备货 → 已处理' },
      { time: '2026-12-13', action: '合作商发货', detail: '包裹 PKG-2612120001-01 · 顺丰速运 SF139088231109 · 雨花茶·特级×30 → 履约运输中' },
    ],
  },

  /* ── 已处理（自营：管理后台已接单，采购中） ── */
  {
    id: 'eo11', code: 'XS-2612130001', platform: 'jd', externalOrderNo: 'JD-20775210',
    salesPath: 'via_platform', ...platformSnapshot('p2'),
    ...customerSnapshot('交通银行'),
    items: [productLine('3', 40)],
    totalAmount: 11480,
    entryTime: '2026-12-13', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'processed',
    path: 'self',
    selfPo: { supplierId: '8', supplierName: '四川省峨眉山竹叶青茶业有限公司', mode: 'warehouse', purchaseDate: '2026-12-13' },
    history: [
      { time: '2026-12-13', action: '直连推送订单', detail: '京东平台 API 同步' },
      { time: '2026-12-13', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-13', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-13', action: '以销定采', detail: '竹叶青·品味级 缺口 40 件 → 入库制采购单 CG-2610220001（竹叶青茶业）· 采购在途' },
    ],
  },

  /* ── 已完成（自营全链路） ── */
  {
    id: 'eo4', code: 'XS-2612100001', platform: 'tmall', externalOrderNo: 'TM-87390115-2',
    salesPath: 'via_platform', ...platformSnapshot('p1'),
    ...customerSnapshot('浦发银行'),
    items: [productLine('13', 10)],
    totalAmount: 7870,
    remark: '走京东慧采平台，需提供随货同行单',
    entryTime: '2026-12-10', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'processed',
    invoiceStatus: 'invoiced',
    path: 'self',
    selfShipments: [{
      id: 'ss_eo4_1', shipmentId: 'SHP-EO4-01', packageNo: 'PKG-2612100001-01',
      warehouseId: 'wh-ind-04', warehouseName: '福鼎分仓',
      logisticsCompany: '京东物流', trackingNo: 'JD0031874520',
      items: [{ productId: '13', productName: '白毫银针·特级', qty: 10 }],
      status: 'confirmed', settled: true, shippedAt: '2026-12-13 09:30', deliveredAt: '2026-12-13 14:00', confirmedAt: '2026-12-14 10:15',
    }],
    fulfillment: { stage: 'confirmed', arriveTime: '2026-12-10 09:12', acceptTime: '2026-12-11 10:26', shipTime: '2026-12-13 09:30', deliverTime: '2026-12-13 14:00', confirmTime: '2026-12-14 10:15' },
    history: [
      { time: '2026-12-10', action: '手工录入订单', detail: '天猫平台' },
      { time: '2026-12-10', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-11', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-13', action: '采购&发货（分仓直发）', detail: '福鼎分仓 直发 白毫银针·特级×10 · 京东物流 JD0031874520 → 履约运输中' },
      { time: '2026-12-13', action: '物流妥投', detail: 'JD0031874520 已完成投递 → 妥投' },
      { time: '2026-12-14', action: '客户确认收货', detail: '订单完成（确认收货）' },
    ],
  },

  /* ── 已完成（比单转派已结算） ── */
  {
    id: 'eo7', code: 'XS-2612060001', platform: 'other', externalOrderNo: 'WX-20261012-88',
    ...customerSnapshot('华茗堂茶庄'),
    items: [productLine('1', 20)],
    totalAmount: 9040,
    entryTime: '2026-12-06', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'processed',
    invoiceStatus: 'invoiced',
    path: 'distribute', distributeMode: 'compare',
    partnerId: '11', partnerName: '杭州云茶供应链管理有限公司',
    transferSource: 'compare', transferTime: '2026-12-07',
    partnerStatus: 'confirmed', settleOnTime: true,
    history: [
      { time: '2026-12-06', action: '手工录入订单', detail: '微信小店' },
      { time: '2026-12-06', action: '发起比单', detail: '公开报名 · 底价为订单金额 85 折 · 3 家服务商报名' },
      { time: '2026-12-07', action: '比单定标', detail: '杭州云茶 综合得分 92.5 中单 · 等待服务商接单' },
      { time: '2026-12-07', action: '合作商接单', detail: '→ 已处理' },
      { time: '2026-12-07', action: '合作商发货' },
      { time: '2026-12-08', action: '物流妥投' },
      { time: '2026-12-09', action: '结算完成', detail: '按时履约 · 积分 +5' },
    ],
  },
];

/* ═══════════════════════════════════════════════════════════════
 * 自营订单状态示例：覆盖待接单 / 运输中 / 已妥投 / 已确收 / 已取消 / 已退货
 * 含直接销售与经平台销售（入仓）两类销售路径，便于自营订单列表与详情演示
 * ═══════════════════════════════════════════════════════════════ */
const selfStageSeeds: ExternalOrder[] = [
  /* ── 待接单：直接销售 ── */
  {
    id: 'eo_self_pending_1', code: 'XS-2612190001',
    ...customerSnapshot('华茗堂茶庄'),
    items: [productLine('1', 20)],
    totalAmount: 9040,
    remark: '客户年会用茶，需在 12 月 24 日前送达',
    entryTime: '2026-12-19', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'self_pending',
    path: 'self',
    fulfillment: { stage: 'pending_accept', arriveTime: '2026-12-19 09:20' },
    history: [
      { time: '2026-12-19 09:20', action: '手工录入订单', detail: '微信小店' },
      { time: '2026-12-19 09:21', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
    ],
  },
  /* ── 待接单：经平台销售（入仓配送） ── */
  {
    id: 'eo_self_pending_2', code: 'XS-2612190002',
    platform: 'jd', externalOrderNo: 'JD-20261219-3318',
    salesPath: 'via_platform',
    ...platformSnapshot('p1'),
    ...customerSnapshot('国网采购中心'),
    items: [productLine('2', 30), productLine('5', 10)],
    totalAmount: 15140,
    deliveryMode: 'warehouse',
    warehouseReceiver: '华东云仓收货组', warehousePhone: '021-5096****',
    warehouseRegion: '上海浦东', warehouseAddress: '上海市浦东新区张江物流园 B2 库',
    remark: '平台大客户订单，入仓后按平台指令直发终端',
    entryTime: '2026-12-19', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'self_pending',
    path: 'self',
    fulfillment: { stage: 'pending_accept', arriveTime: '2026-12-19 10:05' },
    history: [
      { time: '2026-12-19 10:05', action: '直连推送订单', detail: '京东平台 API 同步' },
      { time: '2026-12-19 10:06', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
    ],
  },
  /* ── 运输中：直接销售（1 个包裹在途） ── */
  {
    id: 'eo_self_shipped_1', code: 'XS-2612180001',
    ...customerSnapshot('茶里王国'),
    items: [productLine('10', 20)],
    totalAmount: 10940,
    entryTime: '2026-12-18', operator: '运营小周', sourceChannel: 'manual',
    processStatus: 'processed',
    path: 'self',
    selfPo: { supplierId: '9', supplierName: '武夷星茶业有限公司', mode: 'direct', purchaseDate: '2026-12-18' },
    fulfillment: { stage: 'shipping', arriveTime: '2026-12-18 09:10', acceptTime: '2026-12-18 09:30', shipTime: '2026-12-18 16:40' },
    selfShipments: [{
      id: 'ss_self_s1', shipmentId: 'SHP-SELF-S1', packageNo: 'PKG-2612180001-1',
      source: 'warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
      logisticsCompany: '顺丰速运', trackingNo: 'SF142889032118',
      items: [{ productId: '10', productName: '大红袍·特级', qty: 20 }],
      status: 'shipped', shippedAt: '2026-12-18 16:40',
    }],
    history: [
      { time: '2026-12-18 09:10', action: '手工录入订单', detail: '企业团购' },
      { time: '2026-12-18 09:11', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-18 09:30', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-18 10:20', action: '以销定采（直发客户）', detail: '直发采购单（武夷星茶业有限公司）· 供应商直发客户' },
      { time: '2026-12-18 16:40', action: '出库发货', detail: '1 个包裹发出 · 顺丰速运 SF142889032118' },
    ],
  },
  /* ── 运输中：经平台销售（入仓分仓发货，1 个包裹在途、1 个已妥投） ── */
  {
    id: 'eo_self_shipped_2', code: 'XS-2612180002',
    platform: 'tmall', externalOrderNo: 'TM-20261218-7745',
    salesPath: 'via_platform',
    ...platformSnapshot('p2'),
    ...customerSnapshot('中信证券'),
    items: [productLine('13', 12), productLine('11', 20)],
    totalAmount: 14304,
    deliveryMode: 'warehouse',
    warehouseReceiver: '华东云仓收货组', warehousePhone: '021-5096****',
    warehouseRegion: '上海浦东', warehouseAddress: '上海市浦东新区张江物流园 B2 库',
    entryTime: '2026-12-18', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'processed',
    path: 'self',
    selfPo: { supplierId: '5', supplierName: '福建品品香茶业有限公司', mode: 'warehouse', purchaseDate: '2026-12-18' },
    fulfillment: { stage: 'shipping', arriveTime: '2026-12-18 08:50', acceptTime: '2026-12-18 09:15', shipTime: '2026-12-18 15:20' },
    selfShipments: [
      {
        id: 'ss_self_s2_1', shipmentId: 'SHP-SELF-S2', packageNo: 'PKG-2612180002-1',
        source: 'warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
        logisticsCompany: '顺丰速运', trackingNo: 'SF143021889001',
        items: [{ productId: '13', productName: '白毫银针·特级', qty: 8 }],
        status: 'shipped', shippedAt: '2026-12-18 15:20',
      },
      {
        id: 'ss_self_s2_2', shipmentId: 'SHP-SELF-S2', packageNo: 'PKG-2612180002-2',
        source: 'warehouse', warehouseId: 'wh-ind-04', warehouseName: '福鼎分仓',
        logisticsCompany: '京东物流', trackingNo: 'JD0031882202',
        items: [{ productId: '13', productName: '白毫银针·特级', qty: 4 }, { productId: '11', productName: '铁观音·清香一级', qty: 20 }],
        status: 'delivered', shippedAt: '2026-12-18 15:20', deliveredAt: '2026-12-19 11:05',
      },
    ],
    history: [
      { time: '2026-12-18 08:50', action: '直连推送订单', detail: '天猫平台 API 同步' },
      { time: '2026-12-18 08:51', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-18 09:15', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-18 10:30', action: '以销定采（入仓）', detail: '入库采购单（福建品品香茶业有限公司）' },
      { time: '2026-12-18 15:20', action: '出库发货', detail: '分仓发出 2 个包裹 · 顺丰速运 SF143021889001 / 京东物流 JD0031882202' },
      { time: '2026-12-19 11:05', action: '物流妥投', detail: '京东物流 JD0031882202 已签收' },
    ],
  },
  /* ── 已妥投：经平台销售（入仓配送） ── */
  {
    id: 'eo_self_delivered_1', code: 'XS-2612170001',
    platform: 'jd', externalOrderNo: 'JD-20261217-8820',
    salesPath: 'via_platform',
    ...platformSnapshot('p1'),
    ...customerSnapshot('国网采购中心'),
    items: [productLine('7', 10)],
    totalAmount: 10240,
    deliveryMode: 'warehouse',
    warehouseReceiver: '华东云仓收货组', warehousePhone: '021-5096****',
    warehouseRegion: '上海浦东', warehouseAddress: '上海市浦东新区张江物流园 B2 库',
    entryTime: '2026-12-17', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'processed',
    path: 'self',
    selfPo: { supplierId: '3', supplierName: '杭州茶厂有限公司', mode: 'warehouse', purchaseDate: '2026-12-17' },
    fulfillment: { stage: 'transit', arriveTime: '2026-12-17 09:00', acceptTime: '2026-12-17 09:25', shipTime: '2026-12-17 14:10', deliverTime: '2026-12-18 10:30' },
    selfShipments: [{
      id: 'ss_self_d1', shipmentId: 'SHP-SELF-D1', packageNo: 'PKG-2612170001-1',
      source: 'warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
      logisticsCompany: '顺丰速运', trackingNo: 'SF142880031702',
      items: [{ productId: '7', productName: '金骏眉·特级', qty: 10 }],
      status: 'delivered', shippedAt: '2026-12-17 14:10', deliveredAt: '2026-12-18 10:30',
    }],
    history: [
      { time: '2026-12-17 09:00', action: '直连推送订单', detail: '京东平台 API 同步' },
      { time: '2026-12-17 09:01', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-17 09:25', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-17 10:15', action: '以销定采（入仓）', detail: '入库采购单（杭州茶厂有限公司）' },
      { time: '2026-12-17 14:10', action: '出库发货', detail: '1 个包裹发出 · 顺丰速运 SF142880031702' },
      { time: '2026-12-18 10:30', action: '物流妥投', detail: '顺丰速运 SF142880031702 已签收 → 待客户确认收货' },
    ],
  },
  /* ── 已妥投：直接销售（分仓 2 个包裹均已妥投） ── */
  {
    id: 'eo_self_delivered_2', code: 'XS-2612170002',
    ...customerSnapshot('茶里王国'),
    items: [productLine('5', 8), productLine('11', 10)],
    totalAmount: 6670,
    entryTime: '2026-12-17', operator: '运营小周', sourceChannel: 'manual',
    processStatus: 'processed',
    path: 'self',
    selfPo: { supplierId: '2', supplierName: '苏州碧螺春茶业有限公司', mode: 'direct', purchaseDate: '2026-12-17' },
    fulfillment: { stage: 'transit', arriveTime: '2026-12-17 09:30', acceptTime: '2026-12-17 09:50', shipTime: '2026-12-17 15:00', deliverTime: '2026-12-18 14:20' },
    selfShipments: [
      {
        id: 'ss_self_d2_1', shipmentId: 'SHP-SELF-D2', packageNo: 'PKG-2612170002-1',
        source: 'warehouse', warehouseId: 'wh-ind-03', warehouseName: '苏州分仓',
        logisticsCompany: '京东物流', trackingNo: 'JD0031882201',
        items: [{ productId: '5', productName: '太平猴魁·特级', qty: 8 }],
        status: 'delivered', shippedAt: '2026-12-17 15:00', deliveredAt: '2026-12-18 13:40',
      },
      {
        id: 'ss_self_d2_2', shipmentId: 'SHP-SELF-D2', packageNo: 'PKG-2612170002-2',
        source: 'warehouse', warehouseId: 'wh-ind-03', warehouseName: '苏州分仓',
        logisticsCompany: '中通快递', trackingNo: 'ZT7620113302',
        items: [{ productId: '11', productName: '铁观音·清香一级', qty: 10 }],
        status: 'delivered', shippedAt: '2026-12-17 15:00', deliveredAt: '2026-12-18 14:20',
      },
    ],
    history: [
      { time: '2026-12-17 09:30', action: '手工录入订单', detail: '企业团购' },
      { time: '2026-12-17 09:31', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-17 09:50', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-17 10:30', action: '以销定采（直发客户）', detail: '直发采购单（苏州碧螺春茶业有限公司）' },
      { time: '2026-12-17 15:00', action: '出库发货', detail: '分仓发出 2 个包裹 · 京东物流 JD0031882201 / 中通快递 ZT7620113302' },
      { time: '2026-12-18 14:20', action: '物流妥投', detail: '全部包裹已签收 → 待客户确认收货' },
    ],
  },
  /* ── 已确收：直接销售（已结算） ── */
  {
    id: 'eo_self_confirmed_1', code: 'XS-2612150001',
    ...customerSnapshot('华茗堂茶庄'),
    items: [productLine('3', 40)],
    totalAmount: 11480,
    entryTime: '2026-12-15', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'processed',
    invoiceStatus: 'invoiced',
    path: 'self',
    selfPo: { supplierId: '8', supplierName: '四川省峨眉山竹叶青茶业有限公司', mode: 'direct', purchaseDate: '2026-12-15' },
    fulfillment: { stage: 'confirmed', arriveTime: '2026-12-15 09:00', acceptTime: '2026-12-15 09:20', shipTime: '2026-12-15 15:30', deliverTime: '2026-12-16 10:15', confirmTime: '2026-12-16 11:00' },
    selfShipments: [{
      id: 'ss_self_c1', shipmentId: 'SHP-SELF-C1', packageNo: 'PKG-2612150001-1',
      source: 'warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
      logisticsCompany: '顺丰速运', trackingNo: 'SF142900771201',
      items: [{ productId: '3', productName: '竹叶青·品味级', qty: 40 }],
      status: 'confirmed', shippedAt: '2026-12-15 15:30', deliveredAt: '2026-12-16 10:15', confirmedAt: '2026-12-16 11:00', settled: true,
    }],
    history: [
      { time: '2026-12-15 09:00', action: '手工录入订单', detail: '企业团购' },
      { time: '2026-12-15 09:01', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-15 09:20', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-15 10:05', action: '以销定采（直发客户）', detail: '直发采购单（四川省峨眉山竹叶青茶业有限公司）' },
      { time: '2026-12-15 15:30', action: '出库发货', detail: '1 个包裹发出 · 顺丰速运 SF142900771201' },
      { time: '2026-12-16 10:15', action: '物流妥投', detail: '顺丰速运 SF142900771201 已签收' },
      { time: '2026-12-16 11:00', action: '确认收货', detail: '客户已确认收货 → 已确收' },
      { time: '2026-12-16 11:05', action: '结算完成', detail: '按履约单结算完成' },
    ],
  },
  /* ── 已确收：经平台销售（入仓配送） ── */
  {
    id: 'eo_self_confirmed_2', code: 'XS-2612150002',
    platform: 'tmall', externalOrderNo: 'TM-20261215-6602',
    salesPath: 'via_platform',
    ...platformSnapshot('p2'),
    ...customerSnapshot('交通银行'),
    items: [productLine('1', 12), productLine('13', 6)],
    totalAmount: 10146,
    deliveryMode: 'warehouse',
    warehouseReceiver: '华东云仓收货组', warehousePhone: '021-5096****',
    warehouseRegion: '上海浦东', warehouseAddress: '上海市浦东新区张江物流园 B2 库',
    entryTime: '2026-12-15', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'processed',
    invoiceStatus: 'invoiced',
    path: 'self',
    selfPo: { supplierId: '5', supplierName: '福建品品香茶业有限公司', mode: 'warehouse', purchaseDate: '2026-12-15' },
    fulfillment: { stage: 'confirmed', arriveTime: '2026-12-15 08:40', acceptTime: '2026-12-15 09:00', shipTime: '2026-12-15 16:20', deliverTime: '2026-12-16 14:30', confirmTime: '2026-12-16 19:40' },
    selfShipments: [{
      id: 'ss_self_c2', shipmentId: 'SHP-SELF-C2', packageNo: 'PKG-2612150002-1',
      source: 'warehouse', warehouseId: 'wh-ind-04', warehouseName: '福鼎分仓',
      logisticsCompany: '顺丰速运', trackingNo: 'SF142815003301',
      items: [{ productId: '1', productName: '西湖龙井·明前特级', qty: 12 }, { productId: '13', productName: '白毫银针·特级', qty: 6 }],
      status: 'confirmed', shippedAt: '2026-12-15 16:20', deliveredAt: '2026-12-16 14:30', confirmedAt: '2026-12-16 19:40', settled: true,
    }],
    history: [
      { time: '2026-12-15 08:40', action: '直连推送订单', detail: '天猫平台 API 同步' },
      { time: '2026-12-15 08:41', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-15 09:00', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-15 09:40', action: '以销定采（入仓）', detail: '入库采购单（福建品品香茶业有限公司）' },
      { time: '2026-12-15 16:20', action: '出库发货', detail: '1 个包裹发出 · 顺丰速运 SF142815003301' },
      { time: '2026-12-16 14:30', action: '物流妥投', detail: '顺丰速运 SF142815003301 已签收' },
      { time: '2026-12-16 19:40', action: '确认收货', detail: '客户已确认收货 → 已确收' },
      { time: '2026-12-16 19:45', action: '结算完成', detail: '按履约单结算完成' },
    ],
  },
  /* ── 已确收：直接销售（分仓 2 个包裹） ── */
  {
    id: 'eo_self_confirmed_3', code: 'XS-2612160001',
    ...customerSnapshot('浦发银行'),
    items: [productLine('2', 20), productLine('10', 10)],
    totalAmount: 12030,
    entryTime: '2026-12-16', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'processed',
    invoiceStatus: 'invoiced',
    settleOnTime: true,
    path: 'self',
    selfPo: { supplierId: '2', supplierName: '苏州碧螺春茶业有限公司', mode: 'direct', purchaseDate: '2026-12-16' },
    fulfillment: { stage: 'confirmed', arriveTime: '2026-12-16 09:10', acceptTime: '2026-12-16 09:30', shipTime: '2026-12-16 15:00', deliverTime: '2026-12-17 10:40', confirmTime: '2026-12-17 11:20' },
    selfShipments: [
      {
        id: 'ss_self_c3_1', shipmentId: 'SHP-SELF-C3', packageNo: 'PKG-2612160001-1',
        source: 'warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
        logisticsCompany: '顺丰速运', trackingNo: 'SF142910011601',
        items: [{ productId: '2', productName: '碧螺春·一级', qty: 20 }],
        status: 'confirmed', shippedAt: '2026-12-16 15:00', deliveredAt: '2026-12-17 09:50', confirmedAt: '2026-12-17 11:20', settled: true,
      },
      {
        id: 'ss_self_c3_2', shipmentId: 'SHP-SELF-C3', packageNo: 'PKG-2612160001-2',
        source: 'warehouse', warehouseId: 'wh-ind-03', warehouseName: '苏州分仓',
        logisticsCompany: '京东物流', trackingNo: 'JD003199002201',
        items: [{ productId: '10', productName: '大红袍·特级', qty: 10 }],
        status: 'confirmed', shippedAt: '2026-12-16 15:00', deliveredAt: '2026-12-17 10:40', confirmedAt: '2026-12-17 11:20', settled: true,
      },
    ],
    history: [
      { time: '2026-12-16 09:10', action: '手工录入订单', detail: '企业团购' },
      { time: '2026-12-16 09:11', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-16 09:30', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-16 10:10', action: '以销定采（直发客户）', detail: '直发采购单（苏州碧螺春茶业有限公司）' },
      { time: '2026-12-16 15:00', action: '出库发货', detail: '分仓发出 2 个包裹 · 顺丰速运 SF142910011601 / 京东物流 JD003199002201' },
      { time: '2026-12-17 10:40', action: '物流妥投', detail: '全部包裹已签收' },
      { time: '2026-12-17 11:20', action: '确认收货', detail: '客户已确认收货 → 已确收' },
      { time: '2026-12-17 11:25', action: '结算完成', detail: '按时履约 · 按履约单结算完成' },
    ],
  },
  /* ── 已取消：直接销售（接单后客户取消） ── */
  {
    id: 'eo_self_cancelled_1', code: 'XS-2612160002',
    ...customerSnapshot('茶里王国'),
    items: [productLine('1', 10)],
    totalAmount: 4520,
    remark: '客户临时取消采购计划',
    entryTime: '2026-12-16', operator: '运营小周', sourceChannel: 'manual',
    processStatus: 'cancelled',
    path: 'self',
    fulfillment: { stage: 'cancelled', arriveTime: '2026-12-16 09:00', acceptTime: '2026-12-16 09:20' },
    history: [
      { time: '2026-12-16 09:00', action: '手工录入订单', detail: '企业团购' },
      { time: '2026-12-16 09:01', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-16 09:20', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-16 13:30', action: '取消订单', detail: '客户取消采购计划 → 订单进度＝已取消' },
    ],
  },
  /* ── 已取消：经平台销售（入仓配送，接单前平台取消） ── */
  {
    id: 'eo_self_cancelled_2', code: 'XS-2612160003',
    platform: 'jd', externalOrderNo: 'JD-20261216-1107',
    salesPath: 'via_platform',
    ...platformSnapshot('p1'),
    ...customerSnapshot('国网采购中心'),
    items: [productLine('5', 12)],
    totalAmount: 6360,
    deliveryMode: 'warehouse',
    warehouseReceiver: '华东云仓收货组', warehousePhone: '021-5096****',
    warehouseRegion: '上海浦东', warehouseAddress: '上海市浦东新区张江物流园 B2 库',
    remark: '平台订单取消',
    entryTime: '2026-12-16', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'cancelled',
    path: 'self',
    fulfillment: { stage: 'cancelled', arriveTime: '2026-12-16 11:30' },
    history: [
      { time: '2026-12-16 11:30', action: '直连推送订单', detail: '京东平台 API 同步' },
      { time: '2026-12-16 11:31', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-16 14:10', action: '取消订单', detail: '平台订单取消 → 订单进度＝已取消' },
    ],
  },
  /* ── 已退货：直接销售（已确收后售后退货） ── */
  {
    id: 'eo_self_returned_1', code: 'XS-2612200001',
    ...customerSnapshot('华茗堂茶庄'),
    items: [productLine('1', 20)],
    totalAmount: 9040,
    remark: '客户反馈 1 罐包装压损，申请部分退货',
    entryTime: '2026-12-20', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'processed',
    invoiceStatus: 'invoiced',
    path: 'self',
    selfPo: { supplierId: '3', supplierName: '杭州茶厂有限公司', mode: 'direct', purchaseDate: '2026-12-20' },
    fulfillment: { stage: 'confirmed', arriveTime: '2026-12-20 09:00', acceptTime: '2026-12-20 09:15', shipTime: '2026-12-20 15:00', deliverTime: '2026-12-21 09:30', confirmTime: '2026-12-21 10:10' },
    selfShipments: [{
      id: 'ss_self_r1', shipmentId: 'SHP-SELF-R1', packageNo: 'PKG-2612200001-1',
      source: 'warehouse', warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
      logisticsCompany: '顺丰速运', trackingNo: 'SF143190022101',
      items: [{ productId: '1', productName: '西湖龙井·明前特级', qty: 20 }],
      status: 'confirmed', shippedAt: '2026-12-20 15:00', deliveredAt: '2026-12-21 09:30', confirmedAt: '2026-12-21 10:10', settled: true,
    }],
    history: [
      { time: '2026-12-20 09:00', action: '手工录入订单', detail: '企业团购' },
      { time: '2026-12-20 09:01', action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: '2026-12-20 09:15', action: '接单（自营）', detail: '履约已接单' },
      { time: '2026-12-20 10:00', action: '以销定采（直发客户）', detail: '直发采购单（杭州茶厂有限公司）' },
      { time: '2026-12-20 15:00', action: '出库发货', detail: '1 个包裹发出 · 顺丰速运 SF143190022101' },
      { time: '2026-12-21 09:30', action: '物流妥投', detail: '顺丰速运 SF143190022101 已签收' },
      { time: '2026-12-21 10:10', action: '确认收货', detail: '客户已确认收货 → 已确收' },
      { time: '2026-12-21 11:20', action: '售后退货', detail: '客户申请退回 1 罐 · 已受理并完成退款' },
    ],
  },
];

/* ── 标签与配色 ── */

/* ═══════════════════════════════════════════════════════════════
 * 演示数据生成器：53 条随机状态订单（确定性索引驱动，覆盖状态机全貌）
 * 含拆单家族（母/子订单、比单未成标签）、按商品比单中间态
 * ═══════════════════════════════════════════════════════════════ */

/** 客户池：由客户主数据派生（仅启用中的客户），收货信息同步取自主数据快照 */
const DEMO_CUSTOMERS: {
  name: string; type: string; prov: string; cityShort: string; city: string; dist: string;
  receiver: string; receiverPhone: string; receiverAddress: string; region: string;
}[] = customerItems.filter((c) => c.status === 'active').map((c) => {
  const snap = customerSnapshot(c.name);
  return {
    name: c.name,
    type: snap.customerType,
    prov: c.province ?? '',
    cityShort: (c.city ?? '').replace(/市$/, ''),
    city: c.city ?? '',
    dist: c.district ?? '',
    receiver: snap.receiver,
    receiverPhone: snap.receiverPhone,
    receiverAddress: snap.receiverAddress,
    region: snap.customerRegion,
  };
});

/** 商品池：由商品主数据派生（名称/规格/售价与主数据保持一致） */
const DEMO_PRODUCTS: { productId: string; name: string; spec: string; price: number }[] = teaProducts.map((p) => ({
  productId: p.id, name: p.name, spec: p.spec, price: p.salesPrice,
}));

/** 冷泡茶（命中 BB20260901006 全国商品报备）与水金龟江苏报备（BB20260910003） */
const DEMO_REPORT_PRODUCTS = {
  national: { productId: '38', name: '冷泡茶便携装', spec: '3g/袋', price: 9 },
  jsRock: { productId: '37', name: '武夷岩茶·水金龟', spec: '50g/罐', price: 420 },
};

/** 服务商池（转派：指定 / 比单 / 报备 仅服务商可承接） */
const DEMO_SERVICE_PARTNERS: { id: string; name: string }[] = [
  { id: '11', name: '杭州云茶供应链管理有限公司' },
  { id: '6', name: '厦门茶叶进出口有限公司' },
];

/** 供货商池（品牌商 / 供应商）：只用于自营采购入库、采购直发 */
const DEMO_SUPPLY_PARTNERS: { id: string; name: string }[] = [
  { id: '3', name: '八马茶业股份有限公司' },
  { id: '4', name: '云南大益茶业集团有限公司' },
  { id: '5', name: '福建品品香茶业有限公司' },
  { id: '2', name: '福建正山堂茶业有限责任公司' },
  { id: '8', name: '四川省峨眉山竹叶青茶业有限公司' },
];

const DEMO_OPERATORS = ['运营小周', '运营老陈', '运营小林', '系统直连'];

/** 简单确定性伪随机 */
const lcg = (seed: number) => (n: number) => {
  let s = seed + n * 2654435761;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
};

/** 平台客户池：由平台主数据派生（经平台销售的中间平台） */
const DEMO_PLATFORM_CUSTOMERS = platformItems.map((p) => ({ id: p.id, name: p.shortName || p.name }));

/** 已定标比单会话（历史比单记录：报名报价、评分明细与按商品中单结果） */
function scoredCompareOf(
  items: ExternalOrderItem[],
  winner: { id: string; name: string },
  rivals: { id: string; name: string }[],
  day: string,
): NonNullable<ExternalOrder['compare']> {
  const total = items.reduce((s, it) => s + it.price * it.quantity, 0);
  const floor = Math.round(total * 0.88);
  const weights = { quote: 70, score: 30 };
  const quotes = [
    { supplierId: winner.id, supplierName: winner.name, amount: Math.round(total * 0.9), quoteTime: `${day} 10:05`, items: items.map((it) => it.productName) },
    ...rivals.slice(0, 2).map((r, idx) => ({
      supplierId: r.id,
      supplierName: r.name,
      amount: Math.round(total * (0.93 + idx * 0.03)),
      quoteTime: `${day} 10:${String(12 + idx * 8).padStart(2, '0')}`,
      items: items.map((it) => it.productName),
    })),
  ];
  /* 演示评分：10 分制（报价得分 = 底价基准；积分得分 = 本人积分 ÷ 报名者最高积分 × 10） */
  const credits = [4500, 3000, 2400];
  const maxCredit = Math.max(...credits);
  const capPct = 100;
  const floorPct = 88;
  const scores: Record<string, { quoteScore: number; scoreScore: number; total: number; itemTotals: Record<string, number>; itemRanks: Record<string, number> }> = {};
  quotes.forEach((q, idx) => {
    const quoteScore = Math.round(10 * ((capPct - (q.amount / total) * 100) / (capPct - floorPct)) * 100) / 100;
    const scoreScore = Math.round((10 * credits[idx]) / maxCredit * 100) / 100;
    const itemTotals: Record<string, number> = {};
    const itemRanks: Record<string, number> = {};
    items.forEach((it) => {
      itemTotals[it.productName] = Math.round((quoteScore * weights.quote + scoreScore * weights.score) / 10) / 10;
      itemRanks[it.productName] = idx + 1;
    });
    scores[q.supplierId] = { quoteScore, scoreScore, total: Math.round((quoteScore * weights.quote + scoreScore * weights.score) / 10) / 10, itemTotals, itemRanks };
  });
  return {
    deadline: new Date(`${day}T12:00:00`).getTime(),
    floorRule: { type: 'discount', value: 88 },
    floorNote: `报名报价不得低于订单金额的 88 折（¥${floor.toLocaleString()}）`,
    weights,
    quotes,
    scored: true,
    scores,
    winnerId: winner.id,
    itemAwards: Object.fromEntries(items.map((it) => [it.productName, winner.name])),
  };
}

/** 销售单编号：XS + YYMMDD + 4 位序号；按日期登记已有最大序号，演示数据续号生成不重复 */
const soDaySeq = new Map<string, number>();
const registerSOCode = (code: string) => {
  const m = /^XS-?(\d{6})(\d{4})$/.exec(code);
  if (m) soDaySeq.set(m[1], Math.max(soDaySeq.get(m[1]) ?? 0, Number(m[2])));
};
baseSeeds.forEach((o) => { registerSOCode(o.code); if (o.parentCode) registerSOCode(o.parentCode); });
selfStageSeeds.forEach((o) => { registerSOCode(o.code); if (o.parentCode) registerSOCode(o.parentCode); });
const nextSOCodeOf = (dateKey: string): string => {
  const n = (soDaySeq.get(dateKey) ?? 0) + 1;
  soDaySeq.set(dateKey, n);
  return `XS-${dateKey}${String(n).padStart(4, '0')}`;
};

/** 生成一条演示订单骨架 */
function buildOne(seq: number, statusPlan: {
  items: ExternalOrderItem[];
  processStatus: ExternalOrder['processStatus'];
  history: { time: string; action: string; detail?: string }[];
  extra?: Partial<ExternalOrder>;
}): ExternalOrder {
  const rnd = lcg(seq)(7);
  const cust = DEMO_CUSTOMERS[seq % DEMO_CUSTOMERS.length];
  const platforms: ExternalPlatform[] = ['tmall', 'jd', 'douyin', 'pdd', 'other'];
  const platform = platforms[Math.floor(rnd() * platforms.length)];
  const channel = rnd() > 0.5 ? 'push' : 'manual';
  const day = 6 + (seq % 9);
  const date = `2026-12-${String(day).padStart(2, '0')}`;
  const items = statusPlan.items;
  /** 约每 3 条订单生成 1 条经平台销售（平台须为该客户主数据已启用的平台） */
  const isViaPlatform = seq % 3 === 0;
  const custRaw = customerOf(cust.name);
  const enabledPlatformIds = Object.entries(custRaw.platformDeductions ?? {})
    .filter(([, v]) => v.enabled)
    .map(([k]) => k);
  const platformCust = isViaPlatform && enabledPlatformIds.length > 0
    ? DEMO_PLATFORM_CUSTOMERS.find((p) => p.id === enabledPlatformIds[(seq / 3) % enabledPlatformIds.length])
    : undefined;
  /* 调用方预分配编号时直接沿用（保证包裹号等派生编号同源，且不跳号） */
  const presetCode = (statusPlan.extra as { code?: string } | undefined)?.code;
  return {
    id: `demo_${seq}`,
    code: presetCode ?? nextSOCodeOf(`2612${String(day).padStart(2, '0')}`),
    platform,
    externalOrderNo: `${platform === 'tmall' ? 'TM' : platform === 'jd' ? 'JD' : platform === 'douyin' ? 'DY' : platform === 'pdd' ? 'PDD' : 'WX'}-DEMO-${1000 + seq}`,
    ...(platformCust ? { salesPath: 'via_platform' as const, platformCustomerId: platformCust.id, platformCustomerName: platformCust.name } : {}),
    ...customerSnapshot(cust.name),
    items,
    totalAmount: items.reduce((s, it) => s + it.price * it.quantity, 0),
    remark: '演示数据',
    entryTime: date,
    operator: channel === 'push' ? '系统直连' : DEMO_OPERATORS[seq % 3],
    sourceChannel: channel,
    processStatus: statusPlan.processStatus,
    history: [
      { time: date, action: channel === 'push' ? '直连推送订单' : '手工录入订单', detail: '演示数据' },
      ...statusPlan.history,
    ],
    ...statusPlan.extra,
  };
}

/** 随机取 1~3 种商品 */
function pickItems(seq: number, forceFirst?: ExternalOrderItem): ExternalOrderItem[] {
  const rnd = lcg(seq)(13);
  const count = 1 + Math.floor(rnd() * 3);
  const pool = [...DEMO_PRODUCTS];
  const items: ExternalOrderItem[] = [];
  if (forceFirst) items.push(forceFirst);
  while (items.length < count) {
    const p = pool[Math.floor(rnd() * pool.length)];
    if (items.some((it) => it.productName === p.name)) continue;
    items.push({ productId: p.productId, productName: p.name, spec: p.spec, quantity: 4 + Math.floor(rnd() * 40), price: p.price });
  }
  return items;
}

/** 53 条演示订单 */
function buildDemoOrders(): ExternalOrder[] {
  const orders: ExternalOrder[] = [];
  let seq = 1;
  const next = () => seq++;
  const D = (s: number) => `2026-12-${String(6 + (s % 9)).padStart(2, '0')}`;

  /* ── 分发-待处理 ×8（含手动拆单家族 B：母 + 子1 + 子2） ── */
  for (let i = 0; i < 8; i++) {
    const s = next();
    const isFamilyB = i < 3;
    orders.push(buildOne(s, {
      items: isFamilyB && i === 0 ? pickItems(s) : pickItems(s),
      processStatus: 'pending',
      history: isFamilyB && i > 0
        ? [{ time: D(s), action: '拆单生成子订单', detail: `从母销售单拆出（演示拆单家族）` }]
        : [],
      extra: isFamilyB && i > 0 ? { parentCode: undefined } : undefined,
    }));
  }
  // 家族 B：前三笔组成母子（第一笔为母，后两笔挂 parentCode）
  const famBMother = orders[orders.length - 8];
  orders[orders.length - 7].parentCode = famBMother.code;
  orders[orders.length - 7].code = `${lyCode(famBMother.code, 1)}`;
  orders[orders.length - 6].parentCode = famBMother.code;
  orders[orders.length - 6].code = `${lyCode(famBMother.code, 2)}`;

  /* ── 待分发 ×4（含人工匹配报备候选商品，报备匹配为人工操作不再自动流转） ── */
  for (let i = 0; i < 4; i++) {
    const s = next();
    const useJs = i % 2 === 0;
    const prod = useJs ? DEMO_REPORT_PRODUCTS.jsRock : DEMO_REPORT_PRODUCTS.national;
    const order = buildOne(s, {
      items: [productLine(prod.productId, 10 + i * 6)],
      processStatus: 'pending',
      history: [{ time: D(s), action: '送去分发', detail: '进入履约单分发 · 待选择分发路径（报备匹配需人工处理）' }],
    });
    if (useJs) {
      // 水金龟江苏区域报备：客户取主数据中江苏的真实客户
      Object.assign(order, customerSnapshot(i % 4 === 0 ? '国网采购中心' : '刘先生'));
    }
    orders.push(order);
  }

  /* ── 自营已接单 ×4（来单即接单，待出库发货 / 以销定采） ── */
  for (let i = 0; i < 4; i++) {
    const s = next();
    orders.push(buildOne(s, {
      items: pickItems(s),
      processStatus: 'processed',
      history: [{ time: D(s), action: '分发至自营（来单即接单）', detail: '可出库发货、以销定采' }],
      extra: { path: 'self' },
    }));
  }

  /* ── 转派待接单 ×4（报备/指定来源循环 · 仅服务商承接） ── */
  for (let i = 0; i < 4; i++) {
    const s = next();
    const p = DEMO_SERVICE_PARTNERS[(i + 1) % DEMO_SERVICE_PARTNERS.length];
    const src = i % 2 === 0 ? 'report' : 'assign';
    orders.push(buildOne(s, {
      items: pickItems(s),
      processStatus: 'distribute_pending',
      history: [{ time: D(s), action: src === 'report' ? '报备匹配确认转出' : '指定转派', detail: `→ ${p.name} · 等待合作商接单` }],
      extra: {
        path: 'distribute', distributeMode: 'assign',
        partnerId: p.id, partnerName: p.name,
        transferSource: src, transferTime: D(s),
        ...(src === 'report' ? { reportMatches: [{ reportCode: 'BB20260901006', reportType: 'product', partnerId: p.id, partnerName: p.name }] } : {}),
      },
    }));
  }

  /* ── 比单中 ×4（公开报名，仅服务商，含按商品子集报名） ── */
  for (let i = 0; i < 4; i++) {
    const s = next();
    const items = pickItems(s);
    const q1 = DEMO_SERVICE_PARTNERS[i % DEMO_SERVICE_PARTNERS.length];
    const q2 = DEMO_SERVICE_PARTNERS[(i + 1) % DEMO_SERVICE_PARTNERS.length];
    const total = items.reduce((sum, it) => sum + it.price * it.quantity, 0);
    orders.push(buildOne(s, {
      items,
      processStatus: 'comparing',
      history: [{ time: D(s), action: '发起比单', detail: `公开报名 · 底价为订单金额 88 折（¥${Math.round(total * 0.88).toLocaleString()}） · 按商品积分排名定标` }],
      extra: {
        path: 'distribute', distributeMode: 'compare',
        compare: {
          deadline: minutesLater(15 + i * 8),
          floorRule: { type: 'discount', value: 88 },
          floorNote: `报名报价不得低于订单金额的 88 折（¥${Math.round(total * 0.88).toLocaleString()}）`,
          weights: { quote: 70, score: 30 },
          quotes: [
            { supplierId: q1.id, supplierName: q1.name, amount: Math.round(total * 0.9), quoteTime: '10:05', items: items.map((it) => it.productName) },
            { supplierId: q2.id, supplierName: q2.name, amount: Math.round(total * 0.86), quoteTime: '10:12', items: [items[0].productName] },
          ],
          scored: false,
        },
      },
    }));
  }

  /* ── 比单中 ×3（待报名：仅厦门已报名，杭州云茶在待接单可见「报名」入口） ── */
  for (let i = 0; i < 3; i++) {
    const s = next();
    const items = pickItems(s);
    const qOnly = DEMO_SERVICE_PARTNERS[1];
    const total = items.reduce((sum, it) => sum + it.price * it.quantity, 0);
    orders.push(buildOne(s, {
      items,
      processStatus: 'comparing',
      history: [{ time: D(s), action: '发起比单', detail: `公开报名 · 底价为订单金额 88 折（¥${Math.round(total * 0.88).toLocaleString()}） · 按商品积分排名定标` }],
      extra: {
        path: 'distribute', distributeMode: 'compare',
        compare: {
          deadline: minutesLater(20 + i * 10),
          floorRule: { type: 'discount', value: 88 },
          floorNote: `报名报价不得低于订单金额的 88 折（¥${Math.round(total * 0.88).toLocaleString()}）`,
          weights: { quote: 70, score: 30 },
          quotes: [
            { supplierId: qOnly.id, supplierName: qOnly.name, amount: Math.round(total * 0.9), quoteTime: '10:05', items: items.map((it) => it.productName) },
          ],
          scored: false,
        },
      },
    }));
  }

  /* ── 转派待接单 ×8（来源循环；含比单分拆家族 C：-1 积分中单子单 + -2 比单未成） ── */
  const sources = ['report', 'assign', 'compare'] as const;
  for (let i = 0; i < 8; i++) {
    const s = next();
    const p = DEMO_SERVICE_PARTNERS[i % DEMO_SERVICE_PARTNERS.length];
    const src = sources[i % sources.length];
    const items = pickItems(s);
    orders.push(buildOne(s, {
      items,
      processStatus: 'distribute_pending',
      history: [{ time: D(s), action: { report: '报备匹配确认转出', assign: '指定转派', compare: '比单定标（按商品·积分优先）' }[src], detail: `→ ${p.name} · 等待合作商接单` }],
      extra: {
        path: 'distribute', distributeMode: 'assign',
        partnerId: p.id, partnerName: p.name,
        transferSource: src, transferTime: D(s),
        ...(src === 'report' ? { reportMatches: [{ reportCode: 'BB20260901006', reportType: 'product', partnerId: p.id, partnerName: p.name }] } : {}),
        ...(src === 'compare' ? {
          compare: scoredCompareOf(items, p, [DEMO_SERVICE_PARTNERS[(i + 1) % DEMO_SERVICE_PARTNERS.length]], D(s)),
          distributeMode: 'compare',
        } : {}),
      },
    }));
  }
  // 比单分拆家族 C：最后两笔改为同母家族（无母单，-1 积分中单 + -2 比单未成退回）
  const famC = orders[orders.length - 2];
  const famC2 = orders[orders.length - 1];
  const motherCodeC = famC.code.replace(/9\d$/, '80');
  famC.parentCode = motherCodeC; famC.code = lyCode(motherCodeC, 1);
  famC.transferSource = 'compare';
  famC.distributeMode = 'compare';
  famC.compare = scoredCompareOf(famC.items, { id: famC.partnerId!, name: famC.partnerName! }, DEMO_SERVICE_PARTNERS.filter((x) => x.id !== famC.partnerId), D(20));
  famC.history.push({ time: D(20), action: '比单定标（按商品·积分优先）', detail: `按商品积分排名第一中单 → ${famC.partnerName} · 等待合作商接单` });
  famC2.parentCode = motherCodeC; famC2.code = lyCode(motherCodeC, 2);
  famC2.processStatus = 'pending';
  famC2.path = undefined; famC2.distributeMode = undefined;
  famC2.partnerId = undefined; famC2.partnerName = undefined;
  famC2.transferSource = undefined; famC2.transferTime = undefined;
  famC2.sourceTag = 'compare_failed';
  famC2.history = [{ time: D(20), action: '拆单生成子订单', detail: '比单定标分拆' }, { time: D(20), action: '比单未成退回', detail: '无报名商品形成子订单，重新进入分发-待处理' }];
  // 母销售单（一直存在：整单分拆后保持不变，履约见其下 FO 子履约单）
  orders.push({
    ...famC, id: 'eo_famC_mother', code: motherCodeC, parentCode: undefined,
    items: [...famC.items, ...famC2.items],
    totalAmount: [...famC.items, ...famC2.items].reduce((s, it) => s + it.price * it.quantity, 0),
    processStatus: 'processed',
    history: [
      { time: D(20), action: '手工录入订单', detail: '母销售单' },
      { time: D(20), action: '发起比单', detail: '公开报名 · 按商品积分排名定标' },
      { time: D(20), action: '整单分拆定案完成', detail: '已生成 2 张子履约单，均挂本母销售单下' },
    ],
  });

  // 比单未成孤儿子单（挂于不存在的母编号，演示「比单未成」标签）：取分发-待处理组第 5 笔改造
  const orphan = orders[7];
  const orphanMother = orphan.code.replace(/9\d$/, '60');
  orphan.parentCode = orphanMother;
  orphan.code = lyCode(orphanMother, 1);
  orphan.sourceTag = 'compare_failed';
  orphan.history = [{ time: D(9), action: '拆单生成子订单', detail: '比单定标分拆' }, { time: D(9), action: '比单未成退回', detail: '无报名商品形成子订单，重新进入分发-待处理' }];
  // 孤儿家族的母销售单容器
  orders.push({
    ...orphan, id: 'eo_orphan_mother', code: orphanMother, parentCode: undefined,
    items: [...orphan.items],
    totalAmount: orphan.items.reduce((s, it) => s + it.price * it.quantity, 0),
    processStatus: 'processed',
    history: [
      { time: D(9), action: '手工录入订单', detail: '母销售单' },
      { time: D(9), action: '发起比单', detail: '公开报名 · 按商品积分排名定标' },
      { time: D(9), action: '整单分拆定案完成', detail: '无报名商品形成子履约单退回，母销售单保持不变' },
    ],
  });

  /* ── 多履约单家族 D（按品牌拆单：母 + LY01/LY02/LY03，状态阶梯 妥投/发货中/待分发） ── */
  {
    const sM = next(); const s1 = next(); const s2 = next(); const s3 = next();
    const mother = buildOne(sM, {
      items: [], processStatus: 'processed',
      history: [{ time: D(sM), action: '手工录入订单', detail: '演示数据' }],
    });
    const c1 = buildOne(s1, { items: [], processStatus: 'pending', history: [] });
    const c2 = buildOne(s2, { items: [], processStatus: 'pending', history: [] });
    const c3 = buildOne(s3, { items: [], processStatus: 'pending', history: [] });
    /* 三个品牌组商品（绿茶组 / 白茶·红茶组 / 陈茶·乌龙组） */
    const g1 = [productLine('1', 20), productLine('2', 15)];
    const g2 = [productLine('7', 8), productLine('13', 10)];
    const g3 = [productLine('15', 30), productLine('12', 12)];
    const sumOf = (items: ExternalOrderItem[]) => items.reduce((s, it) => s + it.price * it.quantity, 0);
    /* 子履约单继承母销售单字段（来源/客户/收货），仅履约信息各异 */
    for (const [c, items, tag] of [[c1, g1, '绿茶组'], [c2, g2, '白茶·红茶组'], [c3, g3, '陈茶·乌龙组']] as const) {
      c.items = items; c.totalAmount = sumOf(items);
      c.platform = mother.platform; c.externalOrderNo = mother.externalOrderNo;
      c.salesPath = mother.salesPath;
      if (mother.platformCustomerName) { c.platformCustomerId = mother.platformCustomerId; c.platformCustomerName = mother.platformCustomerName; }
      c.customerName = mother.customerName; c.customerType = mother.customerType; c.customerRegion = mother.customerRegion;
      c.receiver = mother.receiver; c.receiverPhone = mother.receiverPhone; c.receiverAddress = mother.receiverAddress;
      c.entryTime = mother.entryTime;
      c.parentCode = mother.code;
      c.history = [{ time: mother.entryTime, action: '拆单生成子订单', detail: `按品牌拆出（${tag}）` }];
    }
    c1.code = `${lyCode(mother.code, 1)}`;
    c1.processStatus = 'processed';
    c1.path = 'distribute'; c1.distributeMode = 'assign';
    c1.partnerId = '11'; c1.partnerName = '杭州云茶供应链管理有限公司';
    c1.transferSource = 'assign'; c1.transferTime = mother.entryTime;
    c1.partnerStatus = 'confirmed';
    c1.history.push(
      { time: mother.entryTime, action: '指定转派', detail: '→ 杭州云茶供应链管理有限公司' },
      { time: mother.entryTime, action: '合作商接单', detail: '合作商终端接单' },
      { time: mother.entryTime, action: '合作商发货', detail: '2 个包裹发出' },
      { time: mother.entryTime, action: '确认收货', detail: '全部包裹妥投并确认收货' },
    );
    c2.code = `${lyCode(mother.code, 2)}`;
    c2.processStatus = 'processed';
    c2.path = 'distribute'; c2.distributeMode = 'assign';
    c2.partnerId = '6'; c2.partnerName = '厦门茶叶进出口有限公司';
    c2.transferSource = 'assign'; c2.transferTime = mother.entryTime;
    c2.partnerStatus = 'shipping';
    c2.history.push(
      { time: mother.entryTime, action: '指定转派', detail: '→ 厦门茶叶进出口有限公司' },
      { time: mother.entryTime, action: '合作商接单', detail: '合作商终端接单' },
      { time: mother.entryTime, action: '合作商发货', detail: '分批发货 · 4 个包裹（部分在途）' },
    );
    c3.code = `${lyCode(mother.code, 3)}`;
    c3.history[0].detail = '按品牌拆出（陈茶·乌龙组）· 待分发';
    mother.items = [...g1, ...g2, ...g3];
    mother.totalAmount = sumOf(mother.items);
    mother.processStatus = 'processed';
    mother.history = [
      { time: mother.entryTime, action: '手工录入订单', detail: '母销售单（按品牌拆单演示）' },
      { time: mother.entryTime, action: '按品牌一键拆单', detail: '按商品品牌拆为 3 张子履约单，分别履约' },
    ];
    orders.push(mother, c1, c2, c3);
  }

  /* ── 多履约单家族 E（比单按商品拆单：母 + LY01 已结算 / LY02 比单未成退回，经平台销售） ── */
  {
    const sM = next(); const s1 = next(); const s2 = next();
    const mother = buildOne(sM, {
      items: [], processStatus: 'processed',
      history: [{ time: D(sM), action: '手工录入订单', detail: '母销售单（比单按商品拆单演示）' }],
    });
    const c1 = buildOne(s1, { items: [], processStatus: 'pending', history: [] });
    const c2 = buildOne(s2, { items: [], processStatus: 'pending', history: [] });
    const iA = [productLine('7', 6), productLine('13', 4)];
    const iB = [productLine('15', 20), productLine('11', 10)];
    const sumOf = (items: ExternalOrderItem[]) => items.reduce((s, it) => s + it.price * it.quantity, 0);
    mother.salesPath = 'via_platform';
    mother.platformCustomerId = 'p2'; mother.platformCustomerName = '史泰博';
    for (const [c, items] of [[c1, iA], [c2, iB]] as const) {
      c.items = items; c.totalAmount = sumOf(items);
      c.platform = mother.platform; c.externalOrderNo = mother.externalOrderNo;
      c.salesPath = 'via_platform'; c.platformCustomerId = 'p2'; c.platformCustomerName = '史泰博';
      c.customerName = mother.customerName; c.customerType = mother.customerType; c.customerRegion = mother.customerRegion;
      c.receiver = mother.receiver; c.receiverPhone = mother.receiverPhone; c.receiverAddress = mother.receiverAddress;
      c.entryTime = mother.entryTime;
      c.parentCode = mother.code;
    }
    c1.code = `${lyCode(mother.code, 1)}`;
    c1.processStatus = 'processed';
    c1.invoiceStatus = 'invoiced';
    c1.path = 'distribute'; c1.distributeMode = 'compare';
    c1.partnerId = '11'; c1.partnerName = '杭州云茶供应链管理有限公司';
    c1.transferSource = 'compare'; c1.transferTime = mother.entryTime;
    c1.partnerStatus = 'confirmed'; c1.settleOnTime = true;
    c1.history = [
      { time: mother.entryTime, action: '拆单生成子订单', detail: '按商品拆出（高客单组）' },
      { time: mother.entryTime, action: '比单定标（按商品·积分优先）', detail: '杭州云茶供应链管理有限公司中单' },
      { time: mother.entryTime, action: '合作商发货', detail: '1 个包裹发出' },
      { time: mother.entryTime, action: '确认收货', detail: '包裹妥投并确认收货' },
      { time: mother.entryTime, action: '结算完成', detail: '按时履约 · 积分 +5' },
    ];
    c2.code = `${lyCode(mother.code, 2)}`;
    c2.sourceTag = 'compare_failed';
    c2.history = [
      { time: mother.entryTime, action: '拆单生成子订单', detail: '按商品拆出（口粮茶组）' },
      { time: mother.entryTime, action: '比单未成退回', detail: '无报名商品形成子订单，重新进入分发-待处理' },
    ];
    mother.items = [...iA, ...iB];
    mother.totalAmount = sumOf(mother.items);
    mother.processStatus = 'processed';
    mother.history = [
      { time: mother.entryTime, action: '手工录入订单', detail: '母销售单（经平台销售）' },
      { time: mother.entryTime, action: '发起比单', detail: '公开报名 · 按商品积分排名定标' },
      { time: mother.entryTime, action: '按商品拆分定案', detail: '已生成 2 张子履约单：LY01 中单已结算，LY02 比单未成退回待分发' },
    ];
    orders.push(mother, c1, c2);
  }

  /* ── 多履约单家族 F（四单家族：LY01 已结算 / LY02 发货中 / LY03 转派待接单 / LY04 比单未成退回） ── */
  {
    const sM = next(); const s1 = next(); const s2 = next(); const s3 = next(); const s4 = next();
    const mother = buildOne(sM, {
      items: [], processStatus: 'processed',
      history: [{ time: D(sM), action: '手工录入订单', detail: '演示数据' }],
    });
    const c1 = buildOne(s1, { items: [], processStatus: 'pending', history: [] });
    const c2 = buildOne(s2, { items: [], processStatus: 'pending', history: [] });
    const c3 = buildOne(s3, { items: [], processStatus: 'pending', history: [] });
    const c4 = buildOne(s4, { items: [], processStatus: 'pending', history: [] });
    /* 四个商品组（每履约单一组），金额合计 = 母销售单总额 */
    const i1 = [productLine('1', 12)];
    const i2 = [productLine('7', 6)];
    const i3 = [productLine('15', 36)];
    const i4 = [productLine('11', 18)];
    const sumOf = (items: ExternalOrderItem[]) => items.reduce((s, it) => s + it.price * it.quantity, 0);
    /* 子履约单继承母销售单字段（来源/客户/收货），仅履约信息各异 */
    for (const [c, items] of [[c1, i1], [c2, i2], [c3, i3], [c4, i4]] as const) {
      c.items = items; c.totalAmount = sumOf(items);
      c.platform = mother.platform; c.externalOrderNo = mother.externalOrderNo;
      c.salesPath = mother.salesPath;
      if (mother.platformCustomerName) { c.platformCustomerId = mother.platformCustomerId; c.platformCustomerName = mother.platformCustomerName; }
      c.customerName = mother.customerName; c.customerType = mother.customerType; c.customerRegion = mother.customerRegion;
      c.receiver = mother.receiver; c.receiverPhone = mother.receiverPhone; c.receiverAddress = mother.receiverAddress;
      c.entryTime = mother.entryTime;
      c.parentCode = mother.code;
    }
    c1.code = `${lyCode(mother.code, 1)}`;
    c1.processStatus = 'processed';
    c1.invoiceStatus = 'partial';
    c1.path = 'distribute'; c1.distributeMode = 'assign';
    c1.partnerId = '11'; c1.partnerName = '杭州云茶供应链管理有限公司';
    c1.transferSource = 'assign'; c1.transferTime = mother.entryTime;
    c1.partnerStatus = 'confirmed'; c1.settleOnTime = true;
    c1.history = [
      { time: mother.entryTime, action: '拆单生成子订单', detail: '按商品拆出（龙井组）' },
      { time: mother.entryTime, action: '指定转派', detail: '→ 杭州云茶供应链管理有限公司' },
      { time: mother.entryTime, action: '合作商接单', detail: '合作商终端接单' },
      { time: mother.entryTime, action: '合作商发货', detail: '1 个包裹发出' },
      { time: mother.entryTime, action: '确认收货', detail: '包裹妥投并确认收货' },
      { time: mother.entryTime, action: '结算完成', detail: '按时履约 · 积分 +5' },
    ];
    c2.code = `${lyCode(mother.code, 2)}`;
    c2.processStatus = 'processed';
    c2.path = 'distribute'; c2.distributeMode = 'assign';
    c2.partnerId = '6'; c2.partnerName = '厦门茶叶进出口有限公司';
    c2.transferSource = 'assign'; c2.transferTime = mother.entryTime;
    c2.partnerStatus = 'shipping';
    c2.history = [
      { time: mother.entryTime, action: '拆单生成子订单', detail: '按商品拆出（金骏眉组）' },
      { time: mother.entryTime, action: '指定转派', detail: '→ 厦门茶叶进出口有限公司' },
      { time: mother.entryTime, action: '合作商接单', detail: '合作商终端接单' },
      { time: mother.entryTime, action: '合作商发货', detail: '分批发货 · 2 个包裹（部分在途）' },
    ];
    c3.code = `${lyCode(mother.code, 3)}`;
    c3.processStatus = 'distribute_pending';
    c3.path = 'distribute'; c3.distributeMode = 'assign';
    c3.partnerId = '11'; c3.partnerName = '杭州云茶供应链管理有限公司';
    c3.transferSource = 'assign'; c3.transferTime = mother.entryTime;
    c3.history = [
      { time: mother.entryTime, action: '拆单生成子订单', detail: '按商品拆出（寿眉组）' },
      { time: mother.entryTime, action: '指定转派', detail: '→ 杭州云茶供应链管理有限公司 · 等待服务商接单' },
    ];
    c4.code = `${lyCode(mother.code, 4)}`;
    c4.processStatus = 'pending';
    c4.sourceTag = 'compare_failed';
    c4.history = [
      { time: mother.entryTime, action: '拆单生成子订单', detail: '按商品拆出（铁观音组）' },
      { time: mother.entryTime, action: '比单未成退回', detail: '该组商品比单无合作商报名，退回分发-待处理' },
    ];
    mother.items = [...i1, ...i2, ...i3, ...i4];
    mother.totalAmount = sumOf(mother.items);
    mother.processStatus = 'processed';
    mother.history = [
      { time: mother.entryTime, action: '手工录入订单', detail: '母销售单（四履约单家族演示）' },
      { time: mother.entryTime, action: '按商品一键拆单', detail: '拆为 4 张子履约单：LY01 已确收已结算 / LY02 运输中 / LY03 待接单 / LY04 比单未成退回待分发' },
    ];
    orders.push(mother, c1, c2, c3, c4);
  }

  /* ── 自营链种子 ×4：已接单（采购在途）/ 已接单（到货待发）/ 运输中（分仓直发）/ 妥投（直发采购） ── */
  for (let i = 0; i < 4; i++) {
    const s = next();
    const sup = DEMO_SUPPLY_PARTNERS[(i + 3) % DEMO_SUPPLY_PARTNERS.length];
    const items = pickItems(s);
    const code = nextSOCodeOf(`2612${String(6 + (s % 9)).padStart(2, '0')}`);
    const stage = i % 4; // 0 已接单·采购在途 / 1 已接单·到货待发 / 2 已发货运输中 / 3 妥投
    const hist: ExternalOrder['history'] = [
      { time: D(s), action: '选择自营路径', detail: '进入自营工作台 · 等待接单' },
      { time: D(s), action: '接单（自营）', detail: '履约已接单' },
    ];
    const extra: Record<string, unknown> = { path: 'self' };
    if (stage === 0) {
      // 以销定采（入库制）：采购在途，无物流单号，留在已接单
      extra.processStatus = 'processed';
      extra.fulfillment = { stage: 'accepted', arriveTime: `${D(s)} 09:12`, acceptTime: `${D(s)} 10:26` };
      extra.selfPo = { supplierId: sup.id, supplierName: sup.name, mode: 'warehouse', purchaseDate: D(s) };
      hist.push({ time: D(s), action: '以销定采', detail: `缺口 ${items.reduce((x, it) => x + it.quantity, 0)} 件 → 入库制采购单（${sup.name}）· 采购在途` });
    } else if (stage === 1) {
      // 以销定采（入库制）：已到货入库，待出库发货
      extra.processStatus = 'processed';
      extra.fulfillment = { stage: 'accepted', arriveTime: `${D(s)} 09:12`, acceptTime: `${D(s)} 10:26` };
      extra.selfPo = { supplierId: sup.id, supplierName: sup.name, mode: 'warehouse', purchaseDate: D(s) };
      hist.push({ time: D(s), action: '以销定采', detail: `入库制采购单（${sup.name}）` });
      hist.push({ time: D(s), action: '到货入库', detail: '采购到货验收入库 · 待出库发货' });
    } else if (stage === 2) {
      /* 分仓直发部分发货（方案 A）：母销售单 + LY11 未发剩余（原号）+ LY12 本次发出部分（同 m 下一 n）；
         一次发货两包裹挂同一履约单的同一条发货记录（内部 shipmentId），包裹号仅内部标识 */
      const half = Math.floor(items[0].quantity / 2) || 1;
      const remainFirst = Math.max(1, items[0].quantity - half - 1);
      const shippedItems = items.map((it, idx) => (idx === 0 ? { ...it, quantity: it.quantity - 1 } : it));
      const remainItems = [{ ...items[0], quantity: 1 }];
      const shipTime = `${D(s)} 14:08`;
      const mother = buildOne(s, {
        items, processStatus: 'processed',
        history: [{ time: D(s), action: '选择自营路径', detail: '进入自营工作台 · 等待接单' }],
        extra: { code } as Partial<ExternalOrder>,
      });
      const cRemain = buildOne(s, {
        items: remainItems, processStatus: 'processed', history: [],
        extra: {
          id: `demo_${s}_remain`, code: lyCode(code, 1), parentCode: code,
          path: 'self', selfPo: extra.selfPo,
          fulfillment: { stage: 'accepted', arriveTime: `${D(s)} 09:12`, acceptTime: `${D(s)} 10:26` },
          history: [
            { time: D(s), action: '拆单生成子订单', detail: '部分发货：未发剩余保留原履约单号（LY11）' },
            { time: D(s), action: '接单（自营）', detail: '履约已接单' },
            { time: D(s), action: '部分发货', detail: '本次发出部分拆出 XS-…LY12，本单保留 1 件未发剩余' },
          ],
        } as Partial<ExternalOrder>,
      });
      const cShipped = buildOne(s, {
        items: shippedItems, processStatus: 'processed', history: [],
        extra: {
          id: `demo_${s}_shipped`, code: lyCode(code, 2), parentCode: code,
          path: 'self',
          fulfillment: { stage: 'shipping', arriveTime: `${D(s)} 09:12`, acceptTime: `${D(s)} 10:26`, shipTime },
          selfShipments: [
            {
              id: `ss_${s}_1`, shipmentId: `SHP-D${s}-01`, packageNo: `PKG-D${s}-01`,
              warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
              logisticsCompany: '顺丰速运', trackingNo: `SF${7000000000 + s * 13579}`,
              items: [{ productId: items[0].productId, productName: items[0].productName, qty: half }],
              status: 'shipped', shippedAt: `${D(s)} 10:12`,
            },
            {
              id: `ss_${s}_2`, shipmentId: `SHP-D${s}-01`, packageNo: `PKG-D${s}-02`,
              warehouseId: 'wh-ind-03', warehouseName: '苏州分仓',
              logisticsCompany: '德邦物流', trackingNo: `DB${7000000000 + s * 24681}`,
              items: [
                { productId: items[0].productId, productName: items[0].productName, qty: remainFirst },
                ...items.slice(1).map((it) => ({ productId: it.productId, productName: it.productName, qty: it.quantity })),
              ],
              status: 'delivered', shippedAt: `${D(s)} 10:40`, deliveredAt: `${D(s)} 18:20`,
            },
          ],
          history: [
            { time: D(s), action: '拆单生成子订单', detail: '部分发货：本次发出部分生成新履约单（LY12）' },
            { time: D(s), action: '采购&发货（分仓直发）', detail: `杭州总仓 顺丰 SF${7000000000 + s * 13579} + 苏州分仓 德邦 DB${7000000000 + s * 24681} → 一次发货两包裹` },
            { time: D(s), action: '物流妥投', detail: `DB${7000000000 + s * 24681} 已投递（部分包裹在途）` },
          ],
        } as Partial<ExternalOrder>,
      });
      for (const c of [mother, cRemain, cShipped]) {
        c.platform = mother.platform; c.externalOrderNo = mother.externalOrderNo; c.salesPath = mother.salesPath;
        c.customerName = mother.customerName; c.customerType = mother.customerType; c.customerRegion = mother.customerRegion;
        c.receiver = mother.receiver; c.receiverPhone = mother.receiverPhone; c.receiverAddress = mother.receiverAddress;
        c.entryTime = mother.entryTime;
      }
      orders.push(mother, cRemain, cShipped);
      continue;
    } else {
      // 以销定采（直发客户）：供应商直发包裹已妥投，履约妥投待确认收货
      extra.processStatus = 'processed';
      extra.fulfillment = { stage: 'transit', arriveTime: `${D(s)} 09:12`, acceptTime: `${D(s)} 10:26`, shipTime: `${D(s)} 14:08`, deliverTime: `${D(s)} 18:40` };
      extra.selfPo = { supplierId: sup.id, supplierName: sup.name, mode: 'direct', purchaseDate: D(s) };
      extra.selfShipments = [{
        id: `ss_${s}_3`, shipmentId: `SHP-D${s}-03`, packageNo: `PKG-D${s}-03`,
        warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
        logisticsCompany: '中通快递', trackingNo: `ZT${7000000000 + s * 35791}`,
        items: items.map((it) => ({ productId: it.productId, productName: it.productName, qty: it.quantity })),
        status: 'delivered', shippedAt: `${D(s)} 14:08`, deliveredAt: `${D(s)} 18:40`,
      }];
      hist.push({ time: D(s), action: '以销定采（直发客户）', detail: `直发采购单（${sup.name}）· 供应商直发客户` });
      hist.push({ time: D(s), action: '物流妥投', detail: '供应商直发包裹已全部投递 → 妥投' });
    }
    /* code 一并回传：同一履约单的包裹共享内部 shipmentId，不生成对外发货单号 */
    orders.push(buildOne(s, { items, processStatus: 'processed', history: hist, extra: { ...extra, code } as Partial<ExternalOrder> }));
  }
  const psList = ['accepted', 'accepted', 'shipping', 'shipping', 'transit', 'transit'] as const;
  const psLabel: Record<string, string> = { accepted: '合作商接单', shipping: '合作商发货', transit: '物流妥投' };
  for (let i = 0; i < 6; i++) {
    const s = next();
    const p = DEMO_SERVICE_PARTNERS[(i + 5) % DEMO_SERVICE_PARTNERS.length];
    const src = sources[i % sources.length];
    const ps = psList[i];
    const items = pickItems(s);
    orders.push(buildOne(s, {
      items,
      processStatus: 'processed',
      history: [
        { time: D(s), action: { report: '报备匹配确认转出', assign: '指定转派', compare: '比单定标（按商品·积分优先）' }[src], detail: `→ ${p.name}` },
        { time: D(s), action: psLabel[ps], detail: ps === 'accepted' ? '合作商终端接单 → 分发-已完成' : undefined },
      ],
      extra: {
        path: 'distribute', distributeMode: 'assign',
        partnerId: p.id, partnerName: p.name,
        transferSource: src, transferTime: D(s),
        partnerStatus: ps,
        ...(src === 'compare' ? {
          compare: scoredCompareOf(items, p, [DEMO_SERVICE_PARTNERS[(i + 1) % DEMO_SERVICE_PARTNERS.length]], D(s)),
          distributeMode: 'compare',
        } : {}),
      },
    }));
  }

  /* ── 已确收结算样例 ×6（覆盖 结算中 / 已办结 组合） ── */
  for (let i = 0; i < 6; i++) {
    const s = next();
    const p = DEMO_SERVICE_PARTNERS[(i + 2) % DEMO_SERVICE_PARTNERS.length];
    const src = sources[i % sources.length];
    const onTime = i % 3 !== 0;
    const invoiced = i === 0 || i === 1 || i === 4 || i === 5;
    const manuallyClosed = i === 3;
    orders.push(buildOne(s, {
      items: pickItems(s),
      processStatus: 'processed',
      history: [
        { time: D(s), action: { report: '报备匹配确认转出', assign: '指定转派', compare: '比单定标（按商品·积分优先）' }[src], detail: `→ ${p.name}` },
        { time: D(s), action: '客户确认收货', detail: '履约已确收' },
        { time: D(s), action: '发起对账结算', detail: '订单进度＝结算中' },
        { time: D(s), action: '登记收款', detail: onTime ? '按时履约 · 积分 +5' : '超时发货 · 积分 -5' },
        ...(invoiced ? [{ time: D(s), action: '登记开票（全部）', detail: '收款 + 开票完成 → 已办结' }] : []),
        ...(manuallyClosed ? [{ time: D(s), action: '手工办结', detail: '已收款未开票，手工办结 → 已办结' }] : []),
      ],
      extra: {
        path: 'distribute', distributeMode: 'assign',
        partnerId: p.id, partnerName: p.name,
        transferSource: src, transferTime: D(s),
        partnerStatus: 'confirmed', settleOnTime: onTime,
        settled: true, settlementStarted: true,
        ...(invoiced ? { invoiceStatus: (i === 1 ? 'partial' : 'invoiced') as 'partial' | 'invoiced' } : {}),
        ...(manuallyClosed ? { closed: true } : {}),
      },
    }));
  }

  /* ── 已取消 ×2（订单进度＝已取消；分发 / 履约状态不再展示已取消） ── */
  for (let i = 0; i < 2; i++) {
    const s = next();
    const hist = i === 0
      ? [{ time: D(s), action: '手工录入订单', detail: '演示数据' },
         { time: D(s), action: '取消订单', detail: '客户取消采购计划 → 订单进度＝已取消' }]
      : [{ time: D(s), action: '手工录入订单', detail: '演示数据' },
         { time: D(s), action: '指定转派', detail: '→ 厦门茶叶进出口有限公司' },
         { time: D(s), action: '合作商接单', detail: '合作商终端接单' },
         { time: D(s), action: '合作商发货', detail: '1 个包裹发出' },
         { time: D(s), action: '取消订单', detail: '收货地址错误且无法送达 → 订单进度＝已取消' }];
    orders.push(buildOne(s, {
      items: pickItems(s),
      processStatus: 'cancelled',
      history: hist,
      extra: i === 0 ? {} : {
        path: 'distribute', distributeMode: 'assign',
        partnerId: '6', partnerName: '厦门茶叶进出口有限公司',
        transferSource: 'assign', transferTime: D(s),
      },
    }));
  }

  return orders;
}

/** 演示种子补履约时间线：按新枚举（分发 7 态 + 履约 6 态 + 发货单包裹）推导（真实流转由 orderFlowStore 写入） */
const withSeedFulfillment = (o: ExternalOrder): ExternalOrder => {
  if (o.fulfillment || o.processStatus === 'cancelled') return o;
  const st = o.processStatus;
  const d = o.entryTime;
  const mk = (stage: FulfillmentStage): ExternalOrder['fulfillment'] => ({
    stage,
    arriveTime: `${d} 09:12`,
    ...(stage !== 'pending_accept' ? { acceptTime: `${d} 10:26` } : {}),
    ...(['shipping', 'transit', 'confirmed'].includes(stage) ? { shipTime: `${d} 14:08` } : {}),
    ...(['transit', 'confirmed'].includes(stage) ? { deliverTime: `${d} 18:40` } : {}),
    ...(stage === 'confirmed' ? { confirmTime: `${d} 20:15` } : {}),
  });
  /* 已分发到履约主体 → 履约状态待接单（转派待接单；自营已接单见下方 processed 分支） */
  if (st === 'distribute_pending' || st === 'self_pending') return { ...o, fulfillment: mk('pending_accept') };
  /* 合作商链：partnerStatus 与履约状态同枚举镜像 */
  if (o.partnerStatus && o.partnerStatus !== 'rejected') return { ...o, fulfillment: mk(o.partnerStatus === 'pending' ? 'pending_accept' : o.partnerStatus) };
  /* 自营链：按发货包裹推导（已接单[采购在途/到货待发] → 运输中 → 妥投） */
  if (st === 'processed' && o.path === 'self') {
    const pk = o.selfShipments ?? [];
    const stage: FulfillmentStage = pk.some((x) => x.status === 'confirmed') ? 'confirmed'
      : pk.length > 0 && pk.every((x) => x.status === 'delivered') ? 'transit'
        : pk.length > 0 ? 'shipping' : 'accepted';
    return { ...o, fulfillment: mk(stage) };
  }
  return o;
};

export const externalOrderSeeds: ExternalOrder[] = [...baseSeeds, ...selfStageSeeds, ...buildDemoOrders()].map(withSeedFulfillment);

/* 已拆单的母销售单只作聚合：清空分发 / 履约身份，避免与子履约单同号并存（母单号 + -LYnn 同时作为履约单出现） */
const splitMotherCodes = new Set(externalOrderSeeds.filter((o) => o.parentCode).map((o) => o.parentCode!));
for (const o of externalOrderSeeds) {
  if (!splitMotherCodes.has(o.code)) continue;
  o.partnerId = undefined;
  o.partnerName = undefined;
  o.partnerStatus = undefined;
  o.transferSource = undefined;
  o.transferTime = undefined;
  o.path = undefined;
  o.distributeMode = undefined;
  o.fulfillment = undefined;
  o.selfShipments = undefined;
  o.selfPo = undefined;
  o.reportMatches = undefined;
}

/* ── 客户档案关联（2026-11-28 起：销售单按客户编号关联客户） ──
 * 按客户名回填 customerId / customerCode；客户名不在档案中的演示客户保持未关联（名称兜底匹配仍可用）。 */
for (const o of externalOrderSeeds) {
  const c = customerItems.find((x) => x.name === o.customerName);
  if (c) {
    o.customerId = c.id;
    o.customerCode = c.customerCode;
  }
}

export const EXTERNAL_PLATFORM_LABELS: Record<ExternalPlatform, string> = {
  tmall: '天猫',
  jd: '京东',
  douyin: '抖音',
  pdd: '拼多多',
  other: '其他平台',
};

export const EXTERNAL_CHANNEL_LABELS: Record<string, string> = {
  manual: '手工录入',
  push: '直连推送',
};

export const EXTERNAL_STATUS_LABELS: Record<string, string> = {
  unprocessed: '未分发',
  pending: '待分发',
  self_pending: '自营待接单',
  comparing: '转派比单中',
  distribute_pending: '转派待接单',
  processed: '分发已完成',
  cancelled: '已取消',
};

/** 来源附加标签（拆单后未成交商品子订单 / 退回 / 待接单取回） */
export const SOURCE_TAG_LABELS: Record<string, { label: string; bg: string; color: string }> = {
  compare_failed: { label: '比单未成', bg: '#FBF3E2', color: '#9A7A1C' },
  self_returned: { label: '自营退回', bg: '#F3E5F5', color: '#7B1FA2' },
  self_takeback: { label: '自营取回', bg: '#E3F2FD', color: '#0F64B5' },
  assign_takeback: { label: '指定取回', bg: '#E0F7FA', color: '#00838F' },
  report_takeback: { label: '报备取回', bg: '#F3E5F5', color: '#7B1FA2' },
  compare_takeback: { label: '比单取回', bg: '#FFF3E0', color: '#B26A00' },
};

export const EXTERNAL_STATUS_COLORS: Record<string, { bg: string; color: string }> = {
  unprocessed: { bg: '#F5F5F5', color: '#9E9E9E' },
  pending: { bg: '#FFF3E0', color: '#E65100' },
  self_pending: { bg: '#E3F2FD', color: '#0F64B5' },
  comparing: { bg: '#F3E5F5', color: '#7B1FA2' },
  distribute_pending: { bg: '#E0F2F1', color: '#00695C' },
  processed: { bg: '#E8F5E9', color: '#01795D' },
  cancelled: { bg: '#FFEBEE', color: '#C62828' },
};

/** 分发路径标签（转派待接单/已处理展示） */
export const TRANSFER_SOURCE_LABELS: Record<string, string> = {
  report: '转派-报备',
  assign: '转派-指定',
  compare: '转派-比单',
};

/** 来源平台标签(直接销售无平台时兜底「直接销售」) */
export function platformLabelOf(o: { platform?: ExternalPlatform; salesPath?: 'direct' | 'via_platform'; platformCustomerName?: string }): string {
  if (o.platformCustomerName) return o.platformCustomerName;
  if (o.platform) return EXTERNAL_PLATFORM_LABELS[o.platform] ?? '其他平台';
  return o.salesPath === 'via_platform' ? '经平台销售' : '直接销售';
}

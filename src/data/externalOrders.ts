/**
 * 订单分发（销售订单入口）Mock 数据源
 * 来源渠道：手工录入（manual）/ 平台直连推送（push）
 * 基础种子覆盖全部状态 + 程序化生成的 53 条随机状态演示订单（buildDemoOrders）
 */
import type { ExternalOrder, ExternalOrderItem, ExternalPlatform, FulfillmentStage } from '../types';
import { customerItems } from './customers';
import { registerShipmentNo, soDigitsOf } from '../utils/orderCodes';

const minutesLater = (m: number) => Date.now() + m * 60 * 1000;

/** 销售履约单编号：`XSLY-` + 销售单 10 位数字 + 2 位序号（01 起） */
const lyCode = (soCode: string, seq: number): string => `XSLY-${soDigitsOf(soCode)}${String(seq).padStart(2, '0')}`;

const baseSeeds: ExternalOrder[] = [
  /* ── 待处理（手工录入） ── */
  {
    id: 'eo1', code: 'XS-2612140004', platform: 'tmall', externalOrderNo: 'TM-88213907-1',
    salesPath: 'via_platform', platformCustomerId: 'p2', platformCustomerName: '史泰博',
    customerName: '清心茶坊', customerType: '直营客户', customerRegion: '浙江宁波',
    items: [{ productId: '7', productName: '金骏眉·特级', spec: '50g/罐', quantity: 12, price: 1024 }],
    totalAmount: 12288,
    deliveryMode: 'warehouse',
    warehouseReceiver: '宁波云仓收货组', warehousePhone: '0574-8822****',
    warehouseRegion: '浙江宁波', warehouseAddress: '宁波市鄞州区云仓物流园 3 号库',
    receiver: '清心茶坊收发部', receiverPhone: '139****2210', receiverAddress: '浙江宁波市鄞州区中山东路2001号',
    remark: '双十一预售尾款订单',
    entryTime: '2026-12-14', operator: '运营小周', sourceChannel: 'manual',
    processStatus: 'unprocessed', dispatchState: 'unprocessed',
    history: [{ time: '2026-12-14', action: '手工录入订单', detail: '天猫平台 · 进入销售单处理' }],
  },

  /* ── 未分发（平台直连推送 · 等待销售单处理） ── */
  {
    id: 'eo_u2', code: 'XS-2612140009', platform: 'jd', externalOrderNo: 'JD-20261122-7781',
    customerName: '杭州云栖茶空间', customerType: '直营客户', customerRegion: '浙江杭州',
    items: [
      { productId: '2', productName: '碧螺春·一级', spec: '100g/袋', quantity: 8, price: 328 },
      { productId: '10', productName: '大红袍·特级', spec: '150g/盒', quantity: 6, price: 494 },
    ],
    totalAmount: 5588,
    receiver: '云栖茶空间前台', receiverPhone: '0571-8899****', receiverAddress: '浙江杭州市西湖区龙井路18号',
    remark: '京东慧采直连推送，待运营处理',
    entryTime: '2026-12-14 09:20:00', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'unprocessed', dispatchState: 'unprocessed',
    history: [{ time: '2026-12-14 09:20:00', action: '直连推送订单', detail: '京东慧采 API 自动同步 · 进入销售单处理' }],
  },

  /* ── 待处理（平台直连推送 · 已拆单：LY01 已指定转派 / LY02 待分发） ── */
  {
    id: 'eo8', code: 'XS-2612140005', platform: 'douyin', externalOrderNo: 'DY-99012218',
    customerName: '茶颜悦色文创店', customerType: '渠道客户', customerRegion: '湖南长沙',
    items: [
      { productId: '2', productName: '碧螺春·一级', spec: '100g/袋', quantity: 25, price: 328 },
      { productId: '15', productName: '寿眉·2019年陈', spec: '350g/饼', quantity: 30, price: 158 },
    ],
    totalAmount: 12940,
    receiver: '文创店仓储部', receiverPhone: '0731-8866****', receiverAddress: '湖南长沙市天心区太平老街58号',
    remark: '抖音商城直连推送，自动建单',
    entryTime: '2026-12-14', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'pending',
    history: [
      { time: '2026-12-14', action: '直连推送订单', detail: '抖音商城 API 自动同步' },
      { time: '2026-12-14', action: '拆单', detail: '拆出子履约单 XSLY-261214000501、XSLY-261214000502，均挂本母销售单下' },
    ],
  },

  /* ── XS-2612140005 子履约单 LY01（碧螺春 · 已指定转派服务商云茶，待接单） ── */
  {
    id: 'eo8_ly1', code: 'XSLY-261214000501', parentCode: 'XS-2612140005',
    platform: 'douyin', externalOrderNo: 'DY-99012218',
    customerName: '茶颜悦色文创店', customerType: '渠道客户', customerRegion: '湖南长沙',
    items: [{ productId: '2', productName: '碧螺春·一级', spec: '100g/袋', quantity: 25, price: 328 }],
    totalAmount: 8200,
    receiver: '文创店仓储部', receiverPhone: '0731-8866****', receiverAddress: '湖南长沙市天心区太平老街58号',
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
    id: 'eo8_ly2', code: 'XSLY-261214000502', parentCode: 'XS-2612140005',
    platform: 'douyin', externalOrderNo: 'DY-99012218',
    customerName: '茶颜悦色文创店', customerType: '渠道客户', customerRegion: '湖南长沙',
    items: [{ productId: '15', productName: '寿眉·2019年陈', spec: '350g/饼', quantity: 30, price: 158 }],
    totalAmount: 4740,
    receiver: '文创店仓储部', receiverPhone: '0731-8866****', receiverAddress: '湖南长沙市天心区太平老街58号',
    remark: '抖音商城直连推送，自动建单',
    entryTime: '2026-12-14', operator: '系统直连', sourceChannel: 'push',
    processStatus: 'pending',
    history: [{ time: '2026-12-14', action: '拆单生成子订单', detail: '从 XS-2612140005 拆出（剩余部分） · 寿眉·2019年陈×30' }],
  },

  /* ── 自营待安排（等管理后台在销售订单-分发订单接单） ── */
  {
    id: 'eo9', code: 'XS-2612140001', platform: 'tmall', externalOrderNo: 'TM-88012554-3',
    salesPath: 'via_platform', platformCustomerId: 'p1', platformCustomerName: '京东慧采',
    customerName: '浦发银行', customerType: '直营客户', customerRegion: '上海浦东',
    items: [{ productId: '13', productName: '白毫银针·特级', spec: '50g/罐', quantity: 15, price: 768 }],
    totalAmount: 11520,
    deliveryMode: 'warehouse',
    warehouseReceiver: '上海前置仓收货组', warehousePhone: '021-5888****',
    warehouseRegion: '上海浦东', warehouseAddress: '上海市浦东新区张江物流园 B2 库',
    receiver: '浦发银行采购中心', receiverPhone: '021-5888****', receiverAddress: '上海市浦东新区浦东南路500号',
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
    customerName: '茗香阁直播', customerType: '渠道客户', customerRegion: '广东广州',
    items: [{ productId: '12', productName: '凤凰单丛·蜜兰香', spec: '100g/袋', quantity: 50, price: 374 }],
    totalAmount: 18700,
    receiver: '茗香阁仓储', receiverPhone: '137****0912', receiverAddress: '广东广州市白云区黄石东路288号',
    remark: '直播间爆单，今晚 8 点前须发出',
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
    salesPath: 'via_platform', platformCustomerId: 'p3', platformCustomerName: '易积通',
    customerName: '天福茗茶', customerType: '直营客户', customerRegion: '福建厦门',
    items: [
      { productId: '11', productName: '铁观音·清香一级', spec: '250g/罐', quantity: 40, price: 208 },
      { productId: '10', productName: '大红袍·特级', spec: '150g/盒', quantity: 22, price: 494 },
    ],
    totalAmount: 19148,
    receiver: '天福物流部', receiverPhone: '0571-566****', receiverAddress: '福建厦门市思明区莲前西路209号',
    entryTime: '2026-12-14', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'comparing',
    path: 'distribute', distributeMode: 'compare',
    compare: {
      deadline: minutesLater(40),
      floorRule: { type: 'discount', value: 88 },
      floorNote: '报名报价不得低于订单金额的 88 折（¥16,850）',
      weights: { quote: 70, score: 30 },
      quotes: [
        { supplierId: '6', supplierName: '厦门茶叶进出口有限公司', amount: 17400, quoteTime: '2026-12-14 10:12' },
        { supplierId: '11', supplierName: '杭州云茶供应链管理有限公司', amount: 17800, quoteTime: '2026-12-14 10:40' },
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
    customerName: '无锡梅园茶舍', customerType: '直营客户', customerRegion: '江苏无锡',
    items: [{ productId: '37', productName: '武夷岩茶·水金龟', spec: '50g/罐', quantity: 16, price: 420 }],
    totalAmount: 6720,
    receiver: '梅园茶舍采购部', receiverPhone: '0510-8230****', receiverAddress: '江苏无锡市滨湖区梁溪路88号',
    remark: '拼多多百亿补贴订单',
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
    customerName: '苏州吴门茶事', customerType: '个人客户', customerRegion: '江苏苏州',
    items: [{ productId: '37', productName: '武夷岩茶·水金龟', spec: '50g/罐', quantity: 20, price: 420 }],
    totalAmount: 8400,
    receiver: '吴门茶事主理人', receiverPhone: '137****8899', receiverAddress: '江苏苏州市姑苏区平江路历史街区46号',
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
    customerName: '华茗堂茶庄', customerType: '直营客户', customerRegion: '江苏南京',
    items: [{ productId: '1', productName: '西湖龙井·明前特级', spec: '50g/罐', quantity: 18, price: 452 }],
    totalAmount: 8136,
    receiver: '林掌柜', receiverPhone: '138****6677', receiverAddress: '江苏南京市秦淮区夫子庙街道贡院街12号',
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
    customerName: '南京翠竹茶行', customerType: '渠道客户', customerRegion: '江苏南京',
    items: [{ productId: '36', productName: '雨花茶·特级', spec: '100g/罐', quantity: 30, price: 268 }],
    totalAmount: 8040,
    receiver: '翠竹茶行采购部', receiverPhone: '025-8463****', receiverAddress: '江苏南京市玄武区中山东路198号',
    entryTime: '2026-12-12', operator: '运营老陈', sourceChannel: 'push',
    processStatus: 'processed',
    reportMatches: [{ reportCode: 'BB20261013004', reportType: 'region', partnerId: '11', partnerName: '杭州云茶供应链管理有限公司' }],
    path: 'distribute',
    partnerId: '11', partnerName: '杭州云茶供应链管理有限公司',
    transferSource: 'report', transferTime: '2026-12-12',
    partnerStatus: 'shipping',
    fulfillment: { stage: 'shipping', arriveTime: '2026-12-13 09:30', acceptTime: '2026-12-13 10:05', shipTime: '2026-12-13 16:40' },
    selfShipments: [{
      id: 'ss_eo3_pt', packageNo: 'XSLY-261212000101-FH01',
      source: 'partner',
      warehouseId: 'partner', warehouseName: '杭州云茶供应链管理有限公司发货仓',
      logisticsCompany: '顺丰速运', trackingNo: 'SF139088231109',
      items: [{ productId: '36', productName: '雨花茶·特级', qty: 30 }],
      status: 'shipped', shippedAt: '2026-12-13 16:40',
    }],
    history: [
      { time: '2026-12-12', action: '直连推送订单', detail: '抖音平台 API 同步' },
      { time: '2026-12-12', action: '报备命中自动转出', detail: '命中客户报备 BB20261013004（南京翠竹茶行）→ 云茶供应链 · 等待合作商接单' },
      { time: '2026-12-13', action: '合作商接单', detail: '云茶供应链已接单备货 → 已处理' },
      { time: '2026-12-13', action: '合作商发货', detail: '发货单 XSLY-261212000101-FH01 · 顺丰速运 SF139088231109 · 雨花茶·特级×30 → 履约运输中' },
    ],
  },

  /* ── 已处理（自营：管理后台已接单，采购中） ── */
  {
    id: 'eo11', code: 'XS-2612130001', platform: 'jd', externalOrderNo: 'JD-20775210',
    salesPath: 'via_platform', platformCustomerId: 'p1', platformCustomerName: '京东慧采',
    customerName: '交通银行', customerType: '直营客户', customerRegion: '上海黄浦',
    items: [{ productId: '3', productName: '竹叶青·品味级', spec: '50g/罐', quantity: 40, price: 356 }],
    totalAmount: 14240,
    receiver: '交行采购中心', receiverPhone: '021-3138****', receiverAddress: '上海市黄浦区中山南路99号',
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
    salesPath: 'via_platform', platformCustomerId: 'p1', platformCustomerName: '京东慧采',
    customerName: '浦发银行', customerType: '直营客户', customerRegion: '上海浦东',
    items: [{ productId: '13', productName: '白毫银针·特级', spec: '50g/罐', quantity: 10, price: 768 }],
    totalAmount: 7680,
    receiver: '浦发银行采购中心', receiverPhone: '021-5888****', receiverAddress: '上海市浦东新区浦东南路500号',
    remark: '走京东慧采平台，需提供随货同行单',
    entryTime: '2026-12-10', operator: '运营老陈', sourceChannel: 'manual',
    processStatus: 'processed',
    invoiceStatus: 'invoiced',
    path: 'self',
    selfShipments: [{
      id: 'ss_eo4_1', packageNo: 'XSLY-261210000101-FH01',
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
    customerName: '华茗堂茶庄', customerType: '直营客户', customerRegion: '江苏南京',
    items: [{ productId: '1', productName: '西湖龙井·明前特级', spec: '50g/罐', quantity: 20, price: 452 }],
    totalAmount: 9040,
    receiver: '林掌柜', receiverPhone: '138****6677', receiverAddress: '江苏南京市秦淮区夫子庙街道贡院街12号',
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

/* ── 标签与配色 ── */

/* ═══════════════════════════════════════════════════════════════
 * 演示数据生成器：53 条随机状态订单（确定性索引驱动，覆盖状态机全貌）
 * 含拆单家族（母/子订单、比单未成标签）、按商品比单中间态
 * ═══════════════════════════════════════════════════════════════ */

/** 客户池：名称 / 类型 / 省 / 市(简称) / 市(全称) / 区 / 街道 */
const DEMO_CUSTOMERS: { name: string; type: string; prov: string; cityShort: string; city: string; dist: string; street: string }[] = [
  { name: '姑苏茗铺', type: '渠道客户', prov: '江苏', cityShort: '苏州', city: '苏州市', dist: '姑苏区', street: '人民路1024号' },
  { name: '金陵茶礼中心', type: '直营客户', prov: '江苏', cityShort: '南京', city: '南京市', dist: '玄武区', street: '中山东路88号' },
  { name: '湖畔茶叙', type: '个人客户', prov: '浙江', cityShort: '杭州', city: '杭州市', dist: '西湖区', street: '文三路500号' },
  { name: '甬上茶庄', type: '直营客户', prov: '浙江', cityShort: '宁波', city: '宁波市', dist: '海曙区', street: '和义大道66号' },
  { name: '鹭岛茶事', type: '渠道客户', prov: '福建', cityShort: '厦门', city: '厦门市', dist: '思明区', street: '厦禾路218号' },
  { name: '蓉城茶集', type: '直营客户', prov: '四川', cityShort: '成都', city: '成都市', dist: '锦江区', street: '春熙路8号' },
  { name: '羊城茶行', type: '渠道客户', prov: '广东', cityShort: '广州', city: '广州市', dist: '天河区', street: '体育西路120号' },
  { name: '星城茶座', type: '个人客户', prov: '湖南', cityShort: '长沙', city: '长沙市', dist: '芙蓉区', street: '五一大道199号' },
  { name: '庐阳茶苑', type: '直营客户', prov: '安徽', cityShort: '合肥', city: '合肥市', dist: '蜀山区', street: '长江西路299号' },
  { name: '春城茶铺', type: '渠道客户', prov: '云南', cityShort: '昆明', city: '昆明市', dist: '五华区', street: '东风西路77号' },
  { name: '泉城茗茶', type: '直营客户', prov: '山东', cityShort: '济南', city: '济南市', dist: '历下区', street: '泺源大街56号' },
  { name: '洪都茶舍', type: '个人客户', prov: '江西', cityShort: '南昌', city: '南昌市', dist: '东湖区', street: '八一大道35号' },
];

/** 商品池（productId 联动价格档案） */
const DEMO_PRODUCTS: { productId: string; name: string; spec: string; price: number }[] = [
  { productId: '1', name: '西湖龙井·明前特级', spec: '50g/罐', price: 452 },
  { productId: '2', name: '碧螺春·一级', spec: '100g/袋', price: 328 },
  { productId: '7', name: '金骏眉·特级', spec: '50g/罐', price: 1024 },
  { productId: '37', name: '武夷岩茶·水金龟', spec: '50g/罐', price: 420 },
  { productId: '13', name: '白毫银针·特级', spec: '50g/罐', price: 768 },
  { productId: '15', name: '寿眉·2019年陈', spec: '350g/饼', price: 158 },
  { productId: '12', name: '凤凰单丛·蜜兰香', spec: '100g/袋', price: 296 },
  { productId: '11', name: '铁观音·清香一级', spec: '250g/罐', price: 208 },
];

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

/** 平台客户池（经平台销售的中间平台） */
const DEMO_PLATFORM_CUSTOMERS = [
  { id: 'p1', name: '京东慧采' },
  { id: 'p2', name: '史泰博' },
  { id: 'p3', name: '易积通' },
];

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
  /** 约每 3 条订单生成 1 条经平台销售 */
  const isViaPlatform = seq % 3 === 0;
  const platformCust = isViaPlatform ? DEMO_PLATFORM_CUSTOMERS[(seq / 3) % DEMO_PLATFORM_CUSTOMERS.length] : undefined;
  /* 调用方预分配编号时直接沿用（保证包裹号等派生编号同源，且不跳号） */
  const presetCode = (statusPlan.extra as { code?: string } | undefined)?.code;
  return {
    id: `demo_${seq}`,
    code: presetCode ?? nextSOCodeOf(`2612${String(day).padStart(2, '0')}`),
    platform,
    externalOrderNo: `${platform === 'tmall' ? 'TM' : platform === 'jd' ? 'JD' : platform === 'douyin' ? 'DY' : platform === 'pdd' ? 'PDD' : 'WX'}-DEMO-${1000 + seq}`,
    ...(isViaPlatform ? { salesPath: 'via_platform' as const, platformCustomerId: platformCust!.id, platformCustomerName: platformCust!.name } : {}),
    customerName: cust.name,
    customerType: cust.type,
    customerRegion: `${cust.prov}${cust.cityShort}`,
    items,
    totalAmount: items.reduce((s, it) => s + it.price * it.quantity, 0),
    receiver: `${cust.name}收货部`,
    receiverPhone: '1' + String(300000000 + seq * 1379173).slice(0, 3) + '****' + String(1000 + seq * 37).slice(0, 4),
    receiverAddress: `${cust.prov}${cust.city}${cust.dist}${cust.street}`,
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
    const cust = DEMO_CUSTOMERS[(s * 3) % DEMO_CUSTOMERS.length];
    const prod = useJs ? DEMO_REPORT_PRODUCTS.jsRock : DEMO_REPORT_PRODUCTS.national;
    const order = buildOne(s, {
      items: [{ productId: prod.productId, productName: prod.name, spec: prod.spec, quantity: 10 + i * 6, price: prod.price }],
      processStatus: 'pending',
      history: [{ time: D(s), action: '送去分发', detail: '进入履约单分发 · 待选择分发路径（报备匹配需人工处理）' }],
    });
    order.customerName = useJs ? cust.name : order.customerName;
    order.customerRegion = useJs ? `江苏${['苏州', '南京', '无锡', '常州'][i]}` : order.customerRegion;
    if (useJs) {
      const c = DEMO_CUSTOMERS[(i * 3) % 4];
      order.receiverAddress = `江苏${['苏州市', '南京市', '无锡市', '常州市'][i]}${c.dist}${c.street}`;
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
    const g1 = [
      { productId: '1', productName: '西湖龙井·明前特级', spec: '50g/罐', quantity: 20, price: 452 },
      { productId: '2', productName: '碧螺春·一级', spec: '100g/袋', quantity: 15, price: 328 },
    ];
    const g2 = [
      { productId: '7', productName: '金骏眉·特级', spec: '50g/罐', quantity: 8, price: 1024 },
      { productId: '13', productName: '白毫银针·特级', spec: '50g/罐', quantity: 10, price: 768 },
    ];
    const g3 = [
      { productId: '15', productName: '寿眉·2019年陈', spec: '350g/饼', quantity: 30, price: 158 },
      { productId: '12', productName: '凤凰单丛·蜜兰香', spec: '100g/袋', quantity: 12, price: 296 },
    ];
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
    c2.partnerId = '11'; c2.partnerName = '杭州云茶供应链管理有限公司';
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
    const iA = [
      { productId: '7', productName: '金骏眉·特级', spec: '50g/罐', quantity: 6, price: 1024 },
      { productId: '13', productName: '白毫银针·特级', spec: '50g/罐', quantity: 4, price: 768 },
    ];
    const iB = [
      { productId: '15', productName: '寿眉·2019年陈', spec: '350g/饼', quantity: 20, price: 158 },
      { productId: '11', productName: '铁观音·清香一级', spec: '250g/罐', quantity: 10, price: 208 },
    ];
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
    const i1 = [{ productId: '1', productName: '西湖龙井·明前特级', spec: '50g/罐', quantity: 12, price: 452 }];
    const i2 = [{ productId: '7', productName: '金骏眉·特级', spec: '50g/罐', quantity: 6, price: 1024 }];
    const i3 = [{ productId: '15', productName: '寿眉·2019年陈', spec: '350g/饼', quantity: 36, price: 158 }];
    const i4 = [{ productId: '11', productName: '铁观音·清香一级', spec: '250g/罐', quantity: 18, price: 208 }];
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
    c2.partnerId = '11'; c2.partnerName = '杭州云茶供应链管理有限公司';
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
      // 分仓直发：两仓两包裹（各自快递单号），第二包少发 1 件 → 演示「部分发货」（已发 N-1/M，剩余仍为已接单）
      extra.processStatus = 'processed';
      extra.fulfillment = { stage: 'shipping', arriveTime: `${D(s)} 09:12`, acceptTime: `${D(s)} 10:26`, shipTime: `${D(s)} 14:08` };
      const half = Math.floor(items[0].quantity / 2) || 1;
      const remainFirst = Math.max(1, items[0].quantity - half - 1);
      extra.selfShipments = [
        {
          id: `ss_${s}_1`, packageNo: `${lyCode(code, 1)}-FH01`,
          warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
          logisticsCompany: '顺丰速运', trackingNo: `SF${7000000000 + s * 13579}`,
          items: [{ productId: items[0].productId, productName: items[0].productName, qty: half }],
          status: 'shipped', shippedAt: `${D(s)} 10:12`,
        },
        {
          id: `ss_${s}_2`, packageNo: `${lyCode(code, 1)}-FH02`,
          warehouseId: 'wh-ind-03', warehouseName: '苏州分仓',
          logisticsCompany: '德邦物流', trackingNo: `DB${7000000000 + s * 24681}`,
          items: [
            { productId: items[0].productId, productName: items[0].productName, qty: remainFirst },
            ...items.slice(1).map((it) => ({ productId: it.productId, productName: it.productName, qty: it.quantity })),
          ],
          status: 'delivered', shippedAt: `${D(s)} 10:40`, deliveredAt: `${D(s)} 18:20`,
        },
      ];
      hist.push({ time: D(s), action: '采购&发货（分仓直发）', detail: `杭州总仓 顺丰 SF${7000000000 + s * 13579} + 苏州分仓 德邦 DB${7000000000 + s * 24681} → 部分发货（尚有 1 件未发）` });
      hist.push({ time: D(s), action: '物流妥投', detail: `DB${7000000000 + s * 24681} 已投递（部分包裹在途）` });
    } else {
      // 以销定采（直发客户）：供应商直发包裹已妥投，履约妥投待确认收货
      extra.processStatus = 'processed';
      extra.fulfillment = { stage: 'transit', arriveTime: `${D(s)} 09:12`, acceptTime: `${D(s)} 10:26`, shipTime: `${D(s)} 14:08`, deliverTime: `${D(s)} 18:40` };
      extra.selfPo = { supplierId: sup.id, supplierName: sup.name, mode: 'direct', purchaseDate: D(s) };
      extra.selfShipments = [{
        id: `ss_${s}_3`, packageNo: `${lyCode(code, 1)}-FH01`,
        warehouseId: 'wh-ind-01', warehouseName: '杭州总仓',
        logisticsCompany: '中通快递', trackingNo: `ZT${7000000000 + s * 35791}`,
        items: items.map((it) => ({ productId: it.productId, productName: it.productName, qty: it.quantity })),
        status: 'delivered', shippedAt: `${D(s)} 14:08`, deliveredAt: `${D(s)} 18:40`,
      }];
      hist.push({ time: D(s), action: '以销定采（直发客户）', detail: `直发采购单（${sup.name}）· 供应商直发客户` });
      hist.push({ time: D(s), action: '物流妥投', detail: '供应商直发包裹已全部投递 → 妥投' });
    }
    /* code 一并回传：包裹号（`${code}-FH0x`）以该编号为前缀，避免 buildOne 二次分配编号导致前缀错位 */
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

export const externalOrderSeeds: ExternalOrder[] = [...baseSeeds, ...buildDemoOrders()].map(withSeedFulfillment);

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

/* 种子里的既有发货单号登记到全局序号表：后续真实发货（自营出库 / 采购直发 / 合作商发货）在同一履约单内续号不重复 */
for (const o of externalOrderSeeds) {
  (o.selfShipments ?? []).forEach((p) => registerShipmentNo(p.packageNo));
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

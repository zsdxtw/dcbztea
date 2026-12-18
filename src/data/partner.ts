/**
 * 合作商终端（合作商后台）Mock 数据源
 * 包含：合作商自身信息（字段与合作商管理一致）、分发的订单、报备记录、合作客户、结算单、子账号
 */
import type {
  PartnerOrder,
  PartnerReport,
  PartnerCustomer,
  PartnerSettlement,
  PartnerAccount,
  PlatformOrder,
} from '../types';
import { DELIVERY_MODE_LABELS } from '../types';

/* ── 合作商自身信息（字段与采购 > 合作商管理的合作商档案一致） ── */
export const partnerProfile = {
  name: '杭州云茶供应链管理有限公司',
  unifiedCreditCode: '91330106MA2P8KQ3X7',
  legalRepresentative: '陈建国',
  establishmentDate: '2016-09-20',
  registeredCapital: '1000万元',
  companyType: '有限责任公司',
  registeredProvince: '浙江',
  registeredCity: '杭州市',
  registeredDistrict: '滨江区',
  registeredAddress: '滨盛路1870号创新大厦18层',
  businessScope: '茶叶及茶制品供应链服务；仓储配送服务；供应链管理咨询',
  contactPerson: '陈建国',
  contactPosition: '总经理',
  contactProvince: '浙江',
  contactCity: '杭州市',
  contactDistrict: '滨江区',
  contactAddress: '滨盛路1870号创新大厦18层',
  contactPhone: '0571-8899****',
  contactEmail: 'chenjg@yuntea.com',
  warehouses: [
    { id: 'pw1', name: '云茶滨江中心仓', province: '浙江', city: '杭州市', district: '滨江区', address: '滨盛路1870号B2层', contactPerson: '周仓管', contactPhone: '0571-8898****', isDefault: true },
    { id: 'pw2', name: '云茶宁波分仓', province: '浙江', city: '宁波市', district: '鄞州区', address: '首南街道泰康中路456号', contactPerson: '吴仓管', contactPhone: '0574-5512****', isDefault: false },
  ],
  taxType: 'general' as const,
  invoiceInfo: {
    title: '杭州云茶供应链管理有限公司',
    taxNo: '91330106MA2P8KQ3X7',
    taxRate: 13,
    address: '浙江省杭州市滨江区滨盛路1870号创新大厦18层',
    phone: '0571-8899****',
    bankName: '招商银行杭州滨江支行',
    bankAccount: '5719****2233',
  },
  bankAccount: {
    accountName: '杭州云茶供应链管理有限公司',
    accountNo: '5719****8866',
    bankName: '招商银行杭州滨江支行',
    bankNo: '308331000013',
    remark: '结算款按月汇总支付，发票随款开具',
  },
  settlementMethod: 'monthly' as const,
  cooperationDate: '2025-03-01',
  introduction: '淡茶半盏授权合作商，负责华东区域订单履约、本地客户营销与售后。供应商模式 + 服务商模式双模式运营。',
  qualificationFiles: ['营业执照.pdf', '食品经营许可证.pdf', '仓储服务资质.pdf'],
  channelSource: 'terminal' as const,
  qualificationStatus: 'qualified' as const,
};

/* ── 分发的订单（来源于淡茶半盏后台） ── */
export const partnerOrders: PartnerOrder[] = [
  {
    id: 'po1', code: 'XS-2612170003', customerName: '华茗堂茶庄', customerType: '直营客户',
    items: [
      { productName: '西湖龙井·明前特级', spec: '50g/罐', quantity: 20, price: 452 },
      { productName: '碧螺春·一级', spec: '100g/袋', quantity: 15, price: 328 },
    ],
    totalAmount: 13940, deliveryMode: 'direct', coopMode: 'supplier',
    status: 'pending', orderDate: '2026-12-17', expectedShipDate: '2026-12-18',
    receiver: '林掌柜', receiverPhone: '138****6677', receiverAddress: '江苏南京市秦淮区夫子庙街道贡院街12号',
    remark: '客户周年庆活动，请优先安排发货',
  },
  {
    id: 'po2', code: 'XS-2612170002', customerName: '清心茶坊', customerType: '直营客户',
    items: [
      { productName: '正山小种·特级', spec: '100g/罐', quantity: 30, price: 384 },
    ],
    totalAmount: 11520, deliveryMode: 'warehouse', coopMode: 'supplier',
    status: 'accepted', orderDate: '2026-12-17', expectedShipDate: '2026-12-18',
    receiver: '清心茶坊收发部', receiverPhone: '139****2210', receiverAddress: '浙江宁波市鄞州区中山东路2001号',
  },
  {
    id: 'po3', code: 'XS-2612170001', customerName: '浦发银行', customerType: '平台客户',
    items: [
      { productName: '金骏眉·特级', spec: '50g/罐', quantity: 12, price: 1024 },
      { productName: '白毫银针·特级', spec: '50g/罐', quantity: 8, price: 768 },
    ],
    totalAmount: 18432, deliveryMode: 'direct', coopMode: 'service',
    status: 'shipping', orderDate: '2026-12-17', expectedShipDate: '2026-12-17',
    receiver: '浦发银行采购中心', receiverPhone: '021-5888****', receiverAddress: '上海市浦东新区浦东南路500号',
    remark: '走京东慧采平台，需提供随货同行单',
  },
  {
    id: 'po4', code: 'XS-2612160003', customerName: '天福茗茶', customerType: '渠道客户',
    items: [
      { productName: '铁观音·清香一级', spec: '250g/罐', quantity: 40, price: 208 },
    ],
    totalAmount: 8320, deliveryMode: 'warehouse', coopMode: 'service',
    status: 'transit', orderDate: '2026-12-16', expectedShipDate: '2026-12-17',
    receiver: '天福物流部', receiverPhone: '0592-566****', receiverAddress: '福建厦门市思明区莲前西路209号',
  },
  {
    id: 'po5', code: 'XS-2612160002', customerName: '交通银行', customerType: '平台客户',
    items: [
      { productName: '滇红·金芽特级', spec: '100g/罐', quantity: 25, price: 224 },
      { productName: '祁门红茶·特级', spec: '100g/罐', quantity: 18, price: 368 },
    ],
    totalAmount: 12224, deliveryMode: 'direct', coopMode: 'supplier',
    status: 'confirmed', settled: true, orderDate: '2026-12-16', expectedShipDate: '2026-12-16',
    receiver: '交通银行总务处', receiverPhone: '021-3138****', receiverAddress: '上海市浦东新区银城中路188号',
  },
  {
    id: 'po6', code: 'XS-2612160001', customerName: '茗香阁直播', customerType: '渠道客户',
    items: [
      { productName: '凤凰单丛·蜜兰香', spec: '100g/袋', quantity: 50, price: 374 },
    ],
    totalAmount: 18700, deliveryMode: 'direct', coopMode: 'service',
    status: 'confirmed', settled: true, orderDate: '2026-12-16', expectedShipDate: '2026-12-16',
    receiver: '茗香阁仓储', receiverPhone: '137****0912', receiverAddress: '广东广州市白云区黄石东路288号',
  },
  {
    id: 'po7', code: 'XS-2612150001', customerName: '八马茶业', customerType: '渠道客户',
    items: [
      { productName: '大红袍·特级', spec: '150g/盒', quantity: 22, price: 494 },
    ],
    totalAmount: 10868, deliveryMode: 'warehouse', coopMode: 'supplier',
    status: 'rejected', orderDate: '2026-12-15', expectedShipDate: '2026-12-17',
    receiver: '八马供应链', receiverPhone: '0595-266****', receiverAddress: '福建泉州市安溪县凤城镇工业路1号',
    remark: '库存不足驳回，已与平台沟通改期',
  },
  {
    id: 'po8', code: 'XS-2612150002', customerName: '品茗轩', customerType: '直营客户',
    items: [
      { productName: '太平猴魁·特级', spec: '100g/盒', quantity: 16, price: 530 },
    ],
    totalAmount: 8480, deliveryMode: 'direct', coopMode: 'supplier',
    status: 'confirmed', settled: true, orderDate: '2026-12-15', expectedShipDate: '2026-12-16',
    receiver: '品茗轩前厅', receiverPhone: '136****3345', receiverAddress: '安徽合肥市蜀山区长江西路888号',
  },
];

/* ── 报备记录（合作商主动报备订单 / 商品 / 客户，提交至管理台审批） ── */
export const partnerReports: PartnerReport[] = [
  {
    id: 'pr1', code: 'BB20261217001', type: 'order', orderKind: 'self',
    title: '华茗堂茶庄中秋团购订单报备（有货源）',
    customerName: '华茗堂茶庄',
    expectOrderDate: '2026-12-15', regions: ['江苏/南京市'], validUntil: '2026-12-31',
    contactName: '林掌柜', contactPhone: '138****6677',
    productNames: ['西湖龙井·明前特级'],
    summary: '华茗堂茶庄中秋福利团购西湖龙井·明前特级约 60 罐，由我方供货履约，申请有货源订单报备',
    amount: 27120, status: 'pending', submitTime: '2026-12-17 10:30',
    partnerName: '杭州云茶供应链管理有限公司',
  },
  {
    id: 'pr2', code: 'BB20261216002', type: 'order', orderKind: 'no_supply',
    title: '清心茶坊金骏眉订单报备（无货源）',
    customerName: '清心茶坊',
    expectOrderDate: '2026-12-16', regions: ['浙江/杭州市'], validUntil: '2026-12-31',
    contactName: '李雅芳', contactPhone: '0571-8612****',
    productNames: ['金骏眉·特级'], internalOrderNo: 'QX-2026-1105',
    summary: '清心茶坊金骏眉采购需求由本合作商推介达成，我方无该货源，申请无货源报备（平台自营或转派服务商：可指定/比单）',
    amount: 10240, status: 'pending', submitTime: '2026-12-16 16:20',
    partnerName: '杭州云茶供应链管理有限公司',
  },
  {
    id: 'pr3', code: 'BB20261215003', type: 'product',
    title: '武夷岩茶·水金龟商品报备（江苏 · 全部客户）',
    customerName: '全部客户',
    productNames: ['武夷岩茶·水金龟'],
    regions: ['江苏'], validUntil: '2027-06-30',
    summary: '武夷山产区水金龟岩茶，轻火慢焙，我方已在江苏区域重点推广，申请该区域该商品订单自动匹配转给我方履约',
    status: 'approved', submitTime: '2026-12-15 09:15',
    reviewNote: '商品资质齐全，同意江苏区域报备', reviewTime: '2026-12-16 14:20',
    partnerName: '杭州云茶供应链管理有限公司',
  },
  {
    id: 'pr4', code: 'BB20261217004', type: 'region',
    title: '南京翠竹茶行地区报备（江苏·南京市）',
    customerName: '南京翠竹茶行',
    regions: ['江苏/南京市'], validUntil: '2027-03-31',
    summary: '该客户在南京地区的全部订单申请报备匹配转给我方（含我方未经营品牌，未经营品牌可协同其他供货商履约）',
    status: 'pending', submitTime: '2026-12-17 11:40',
    partnerName: '杭州云茶供应链管理有限公司',
  },
  {
    id: 'pr5', code: 'BB20261214005', type: 'region',
    title: '苏州吴门茶事地区报备（江苏·苏州市）',
    customerName: '苏州吴门茶事',
    regions: ['江苏/苏州市'], validUntil: '2026-12-31',
    summary: '个人工作室客户，主打苏州本地茶客社群，申请该客户苏州地区订单转给我方',
    status: 'rejected', submitTime: '2026-12-14 11:40',
    reviewNote: '客户整体转交与现有渠道客户重合，建议并入天福茗茶渠道', reviewTime: '2026-12-15 09:30',
    partnerName: '杭州云茶供应链管理有限公司',
  },
];

/* ── 平台待分发订单池（管理台创建的新订单，可被审批通过的报备规则匹配转入合作商名下） ── */
export const platformOrders: PlatformOrder[] = [
  {
    id: 'pto1', code: 'XS-2612170006', customerName: '华茗堂茶庄', customerType: '直营客户', customerRegion: '江苏南京',
    items: [{ productName: '西湖龙井·明前特级', spec: '50g/罐', quantity: 60, price: 452 }],
    totalAmount: 27120, deliveryMode: 'direct', coopMode: 'supplier',
    orderDate: '2026-12-17', expectedShipDate: '2026-12-18',
    receiver: '林掌柜', receiverPhone: '138****6677', receiverAddress: '江苏南京市秦淮区夫子庙街道贡院街12号',
    remark: '中秋团购订单，匹配自营订单报备后转合作商履约',
  },
  {
    id: 'pto2', code: 'XS-2612170007', customerName: '南京翠竹茶行', customerType: '渠道客户', customerRegion: '江苏南京',
    items: [{ productName: '雨花茶·特级', spec: '100g/罐', quantity: 30, price: 268 }],
    totalAmount: 8040, deliveryMode: 'warehouse', coopMode: 'supplier',
    orderDate: '2026-12-17', expectedShipDate: '2026-12-18',
    receiver: '翠竹茶行采购部', receiverPhone: '025-8463****', receiverAddress: '江苏南京市玄武区中山东路198号',
  },
  {
    id: 'pto3', code: 'XS-2612170005', customerName: '苏州吴门茶事', customerType: '个人客户', customerRegion: '江苏苏州',
    items: [{ productName: '武夷岩茶·水金龟', spec: '50g/罐', quantity: 20, price: 420 }],
    totalAmount: 8400, deliveryMode: 'direct', coopMode: 'service',
    orderDate: '2026-12-17', expectedShipDate: '2026-12-18',
    receiver: '吴门茶事主理人', receiverPhone: '137****8899', receiverAddress: '江苏苏州市姑苏区平江路历史街区46号',
    remark: '水金龟岩茶订单，命中商品报备（江苏区域）自动转入',
  },
  {
    id: 'pto4', code: 'XS-2612170004', customerName: '清心茶坊', customerType: '直营客户', customerRegion: '浙江宁波',
    items: [{ productName: '金骏眉·特级', spec: '50g/罐', quantity: 10, price: 1024 }],
    totalAmount: 10240, deliveryMode: 'warehouse', coopMode: 'service',
    orderDate: '2026-12-17', expectedShipDate: '2026-12-18',
    receiver: '清心茶坊收发部', receiverPhone: '139****2210', receiverAddress: '浙江宁波市鄞州区中山东路2001号',
    remark: '商机报备订单，由平台进货发货',
  },
];

/* ── 报备表单选项 ── */
/** 商品报备可选商品（含平台订单池中的商品，便于规则命中演示） */
export const REPORT_PRODUCT_OPTIONS: { name: string; spec: string }[] = [
  { name: '西湖龙井·明前特级', spec: '50g/罐' },
  { name: '碧螺春·一级', spec: '100g/袋' },
  { name: '正山小种·特级', spec: '100g/罐' },
  { name: '金骏眉·特级', spec: '50g/罐' },
  { name: '白毫银针·特级', spec: '50g/罐' },
  { name: '雨花茶·特级', spec: '100g/罐' },
  { name: '武夷岩茶·水金龟', spec: '50g/罐' },
  { name: '凤凰单丛·蜜兰香', spec: '100g/袋' },
  { name: '冷泡茶便携装', spec: '3g/袋' },
];

/** 商品报备可选区域 */
export const REPORT_REGION_OPTIONS = ['全部地区', '江苏', '浙江', '上海', '福建', '广东'];

/** 商品报备可选客户范围 */
export const REPORT_CUSTOMER_OPTIONS = ['全部客户', '华茗堂茶庄', '清心茶坊', '浦发银行', '天福茗茶', '南京翠竹茶行', '苏州吴门茶事'];

/** 客户报备可选客户 */
export const CUSTOMER_REPORT_OPTIONS = ['南京翠竹茶行', '苏州吴门茶事', '华茗堂茶庄', '清心茶坊', '浦发银行', '天福茗茶', '茗香阁直播'];

/* ── 合作客户（含可下单商品） ── */
export const partnerCustomers: PartnerCustomer[] = [
  {
    id: 'pc1', name: '华茗堂茶庄', type: '直营客户', region: '江苏南京',
    contactPerson: '林掌柜', contactPhone: '138****6677',
    products: [
      { productId: '1', productName: '西湖龙井·明前特级', spec: '50g/罐', supplyPrice: 452, marketPrice: 580 },
      { productId: '2', productName: '碧螺春·一级', spec: '100g/袋', supplyPrice: 328, marketPrice: 420 },
      { productId: '4', productName: '黄山毛峰·特级', spec: '50g/罐', supplyPrice: 359, marketPrice: 460 },
    ],
    cooperationDate: '2025-04-15', status: 'cooperating', totalOrders: 28, totalAmount: 326800,
  },
  {
    id: 'pc2', name: '清心茶坊', type: '直营客户', region: '浙江宁波',
    contactPerson: '王坊主', contactPhone: '139****2210',
    products: [
      { productId: '6', productName: '正山小种·特级', spec: '100g/罐', supplyPrice: 384, marketPrice: 480 },
      { productId: '7', productName: '金骏眉·特级', spec: '50g/罐', supplyPrice: 1024, marketPrice: 1280 },
    ],
    cooperationDate: '2025-06-01', status: 'cooperating', totalOrders: 16, totalAmount: 158400,
  },
  {
    id: 'pc3', name: '浦发银行', type: '平台客户', region: '上海浦东',
    contactPerson: '浦发采购中心', contactPhone: '021-5888****',
    products: [
      { productId: '7', productName: '金骏眉·特级', spec: '50g/罐', supplyPrice: 1024, marketPrice: 1280 },
      { productId: '13', productName: '白毫银针·特级', spec: '50g/罐', supplyPrice: 768, marketPrice: 960 },
      { productId: '8', productName: '滇红·金芽特级', spec: '100g/罐', supplyPrice: 224, marketPrice: 320 },
    ],
    cooperationDate: '2025-05-20', status: 'cooperating', totalOrders: 12, totalAmount: 268000,
  },
  {
    id: 'pc4', name: '天福茗茶', type: '渠道客户', region: '福建厦门',
    contactPerson: '天福采购部', contactPhone: '0592-566****',
    products: [
      { productId: '11', productName: '铁观音·清香一级', spec: '250g/罐', supplyPrice: 208, marketPrice: 320 },
      { productId: '10', productName: '大红袍·特级', spec: '150g/盒', supplyPrice: 494, marketPrice: 720 },
    ],
    cooperationDate: '2025-07-10', status: 'cooperating', totalOrders: 9, totalAmount: 96200,
  },
  {
    id: 'pc5', name: '茗香阁直播', type: '渠道客户', region: '广东广州',
    contactPerson: '阁主', contactPhone: '137****0912',
    products: [
      { productId: '12', productName: '凤凰单丛·蜜兰香', spec: '100g/袋', supplyPrice: 374, marketPrice: 560 },
      { productId: '15', productName: '寿眉·2019年陈', spec: '350g/饼', supplyPrice: 158, marketPrice: 220 },
    ],
    cooperationDate: '2026-01-08', status: 'paused', totalOrders: 5, totalAmount: 74300,
  },
];

/* ── 结算单（合作商发货订单的结算） ── */
export const partnerSettlements: PartnerSettlement[] = [
  {
    id: 'ps1', code: 'JS2026120001', period: '2026-12', orderCount: 3,
    orderAmount: 43896, deduction: 2194.8, settleAmount: 41701.2,
    method: '对公转账', status: 'unsettled', createTime: '2026-12-17',
    orders: ['XS-2612170003', 'XS-2612170002', 'XS-2612170001'],
  },
  {
    id: 'ps2', code: 'JS2026120002', period: '2026-12', orderCount: 2,
    orderAmount: 32168, deduction: 1608.4, settleAmount: 30559.6,
    method: '对公转账', status: 'pending', createTime: '2026-12-16',
    orders: ['XS-2612150001', 'XS-2612150002'],
  },
  {
    id: 'ps3', code: 'JS2026120003', period: '2026-12', orderCount: 2,
    orderAmount: 30924, deduction: 1546.2, settleAmount: 29377.8,
    method: '对公转账', status: 'settled', createTime: '2026-12-16', settleTime: '2026-12-17',
    orders: ['XS-2612150003', 'XS-2612150004'],
  },
];

/* ── 子账号 ── */
export const partnerAccounts: PartnerAccount[] = [
  { id: 'pa1', username: 'admin', name: '陈建国', role: 'admin', phone: '139****0001', status: 'active', createTime: '2025-03-01', lastLogin: '2026-12-17 08:50' },
  { id: 'pa2', username: 'sales01', name: '李慧敏', role: 'business', phone: '139****0002', status: 'active', createTime: '2025-06-15', lastLogin: '2026-12-16 18:30' },
  { id: 'pa3', username: 'wh01', name: '周仓管', role: 'warehouse', phone: '139****0003', status: 'disabled', createTime: '2025-08-01' },
];

/* ── 标签配置 ── */
export const PARTNER_DELIVERY_LABELS: Record<string, string> = DELIVERY_MODE_LABELS;
export const PARTNER_COOP_LABELS: Record<string, string> = { supplier: '差价模式', service: '扣点模式' };
export const PARTNER_ORDER_STATUS_LABELS: Record<string, string> = {
  pending: '待接单', accepted: '已接单', shipping: '运输中', transit: '妥投', confirmed: '已确收', rejected: '已驳回', cancelled: '已取消',
};
export const PARTNER_ORDER_STATUS_COLORS: Record<string, { bg: string; color: string }> = {
  pending: { bg: '#FFF3E0', color: '#E65100' },
  accepted: { bg: '#E3F2FD', color: '#0F64B5' },
  shipping: { bg: '#E8EAF6', color: '#3949AB' },
  transit: { bg: '#E0F2F1', color: '#00695C' },
  confirmed: { bg: '#E8F5E9', color: '#01795D' },
  rejected: { bg: '#FFEBEE', color: '#C62828' },
  cancelled: { bg: '#FFEBEE', color: '#C62828' },
};
export const PARTNER_REPORT_TYPE_LABELS: Record<string, string> = { order: '订单报备', product: '商品报备', region: '地区报备' };
export const PARTNER_REPORT_STATUS_LABELS: Record<string, string> = { pending: '待审核', approved: '已通过', rejected: '已驳回' };
/** 订单报备模式：self=合作商自营履约 / opportunity=平台进货发货 */
export const PARTNER_ORDER_KIND_LABELS: Record<string, string> = { self: '有货源', no_supply: '无货源', opportunity: '无货源' };
/** 报备转入类型标签（合作商订单列表展示） */
export const PARTNER_TRANSFER_KIND_LABELS: Record<string, string> = {
  'order-self': '报备转入（有货源）',
  'order-opportunity': '报备转入（无货源）',
  product: '商品报备转入',
  customer: '客户报备转入',
  assign: '指定转派',
  compare: '比单中单',
};
export const PARTNER_ACCOUNT_ROLE_LABELS: Record<string, string> = { admin: '管理员', business: '业务员', warehouse: '仓管员' };

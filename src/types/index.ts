/** 模块标识 */
export enum ModuleKey {
  DASHBOARD = 'dashboard',
  PURCHASE = 'purchase',
  INVENTORY = 'inventory',
  PARTNER = 'partner',
  /** 客户（客户档案 / 扣点 / 报品报价） */
  CUSTOMER = 'customer',
  SALES = 'sales',
  PRODUCT = 'product',
  FINANCE = 'finance',
  STATISTICS = 'statistics',
  SETTINGS = 'settings',
  PERSONNEL = 'personnel',
}

/** 六大茶类 */
export enum TeaCategory {
  GREEN = 'green',
  WHITE = 'white',
  YELLOW = 'yellow',
  OOLONG = 'oolong',
  RED = 'red',
  DARK = 'dark',
  FLOWER = 'flower',
}

/** 订单状态 */
export enum OrderStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  SHIPPING = 'shipping',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

/** 库存状态 */
export enum StockStatus {
  SUFFICIENT = 'sufficient',
  LOW = 'low',
  INSUFFICIENT = 'insufficient',
}

/** 侧边栏菜单项 */
export interface MenuItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  children?: MenuItem[];
}

/** 模块配置 */
export interface ModuleConfig {
  key: ModuleKey;
  label: string;
  menus: MenuItem[];
}

/** 趋势数据 */
export interface TrendData {
  direction: 'up' | 'down';
  value: string;
  label?: string;
}

/** 统计卡片数据 */
export interface StatCardData {
  label: string;
  value: string;
  unit?: string;
  trend?: TrendData;
  icon: React.ReactNode;
}

/** 订单项 */
export interface OrderItem {
  id: string;
  code: string;
  partner: string;
  product: string;
  teaCategory: TeaCategory;
  quantity: string;
  amount: string;
  status: OrderStatus;
}

/** 商品项 */
export interface ProductItem {
  id: string;
  name: string;
  spec: string;
  teaCategory: TeaCategory;
  price: number;
  unit: string;
}

/** 库存项 */
export interface StockItem {
  id: string;
  productName: string;
  teaCategory: TeaCategory;
  warehouse: string;
  quantity: string;
  status: StockStatus;
}

/** 预警项 */
export interface AlertItemData {
  name: string;
  stock: string;
  level: 'danger' | 'warning';
}

/** 待办项 */
export interface TodoItemData {
  text: string;
  time: string;
  done: boolean;
}

/** 按钮变体 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'default' | 'sm';

/** 状态标签变体 */
export type StatusVariant = 'success' | 'warning' | 'error' | 'info' | 'default';

/** 通知类型 */
export enum NotificationType {
  SYSTEM = 'system',
  ORDER = 'order',
  QUALITY = 'quality',
  INVENTORY = 'inventory',
}

/** 质检结果 */
export enum QualityResult {
  PENDING = 'pending',
  QUALIFIED = 'qualified',
  UNQUALIFIED = 'unqualified',
}

/** 报价状态 */
export enum QuotationStatus {
  PENDING_REPLY = 'pending_reply',
  QUOTED = 'quoted',
  EXPIRED = 'expired',
  CONVERTED = 'converted',
}

/** 通知项 */
export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  content: string;
  time: string;
  read: boolean;
}

/** 质检项 */
export interface QualityItem {
  id: string;
  batchCode: string;
  productName: string;
  teaCategory: TeaCategory;
  grade: string;
  moisture: number;
  ash: number;
  pesticideResidue: number;
  sensory: string;
  result: QualityResult;
}

/** 报价项 */
export interface QuotationItem {
  id: string;
  quotationCode: string;
  customer: string;
  teaCategory: TeaCategory;
  grade: string;
  unitPrice: number;
  quantity: number;
  amount: number;
  validUntil: string;
  status: QuotationStatus;
}

/** 溯源步骤 */
export interface TraceStep {
  stage: string;
  location: string;
  date: string;
  operator: string;
}

/** 溯源项 */
export interface TraceabilityItem {
  id: string;
  batchCode: string;
  productName: string;
  teaCategory: TeaCategory;
  grade: string;
  source: string;
  inboundDate: string;
  status: StockStatus;
  traceSteps: TraceStep[];
}

/** 品级项 */
export interface GradeItem {
  id: string;
  name: string;
  applicableCategories: TeaCategory[];
  pricingFactor: number;
  sensoryStandard: string;
  productCount: number;
  active: boolean;
}

/** 茶类详情 */
export interface TeaCategoryDetail {
  category: TeaCategory;
  introduction: string;
  process: string;
  storage: string;
  flavor: string;
  representativeTeas: string[];
  productCount: number;
}

/** 退货状态 */
export enum ReturnStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  COMPLETED = 'completed',
  REJECTED = 'rejected',
}

/** 退货项 */
export interface ReturnItem {
  id: string;
  code: string;
  originalOrder: string;
  partner: string;
  product: string;
  quantity: string;
  amount: string;
  reason: string;
  status: ReturnStatus;
}

/** 预警类型 */
export enum AlertType {
  STOCK_LOW = 'stock_low',
  SHELF_LIFE = 'shelf_life',
  SLOW_MOVING = 'slow_moving',
  STOCK_HIGH = 'stock_high',
  ENVIRONMENT = 'environment',
  PRICE = 'price',
  SUPPLY = 'supply',
}

/** 预警规则项 */
export interface AlertRuleItem {
  id: string;
  name: string;
  type: AlertType;
  condition: string;
  productCount: number;
  enabled: boolean;
  triggered: boolean;
}

/** 收款/付款状态 */
export enum PaymentStatus {
  PAID = 'paid',
  PENDING = 'pending',
  OVERDUE = 'overdue',
  RECEIVED = 'received',
}

/** 发票状态 */
export enum InvoiceStatus {
  ISSUED = 'issued',
  RECEIVED = 'received',
  PENDING = 'pending',
  VOID = 'void',
}

/** 发票类型 */
export enum InvoiceType {
  OUTPUT = 'output',
  INPUT = 'input',
}

/** 库位状态 */
export enum LocationStatus {
  OCCUPIED = 'occupied',
  EMPTY = 'empty',
  MAINTENANCE = 'maintenance',
}

/** 用户状态 */
export enum UserStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

/** 备份状态 */
export enum BackupStatus {
  SUCCESS = 'success',
  FAILED = 'failed',
}

/** 品牌等级 */
export enum BrandLevel {
  S = 'S',
  A = 'A',
  B = 'B',
  C = 'C',
}

/** 品牌状态 */
export enum BrandStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

/** 品牌项 */
export interface BrandItem {
  id: string;
  code: string;
  name: string;
  logo: string;
  owner: string;
  introduction: string;
  requirements: string;
  policy: string;
  series: string[];
  trademarkCert: string[];
  jdStoreUrl: string;
  tmallStoreUrl: string;
  contactPerson: string;
  contactPhone: string;
  /** 省份 */
  province?: string;
  /** 城市 */
  city?: string;
  /** 区县 */
  district?: string;
  address: string;
  mainCategories: string[];
  /** 品牌所属一级分类（商品 > 分类管理）：tea=茶叶 / teaware=茶具 / tea-peripheral=茶周边 / other=其他 */
  categoryType?: 'tea' | 'teaware' | 'tea-peripheral' | 'other';
  productCount: number;
  supplierCount: number;
  website: string;
  cooperationDate: string;
}

/** 茶叶商品 */
export interface TeaProduct {
  id: string;
  code: string;
  name: string;
  category: string;
  categories: string[];
  brand: string;
  series: string;
  packageUnit: string;
  barcode69: string;
  model: string;
  spec: string;
  /** 每份规格 */
  perUnitSpec: {
    netWeight: number;       // 净重
    netWeightUnit: string;   // 净重单位
    grossWeight: number;     // 毛重
    grossWeightUnit: string; // 毛重单位
    length: number;          // 长
    width: number;           // 宽
    height: number;          // 高
    dimensionUnit: string;   // 尺寸单位
  };
  /** 每箱规格（箱规） */
  perBoxSpec: {
    quantity: number;        // 每箱数量
    netWeight: number;       // 净重 = 每份净重 × 数量
    netWeightUnit: string;   // 净重单位
    grossWeight: number;     // 毛重 = 每份毛重 × 数量
    grossWeightUnit: string; // 毛重单位
    length: number;          // 长
    width: number;           // 宽
    height: number;          // 高
    dimensionUnit: string;   // 尺寸单位
  };
  weight: number;
  volume: { length: number; width: number; height: number };
  quantityPerUnit: number;
  grade: string;
  origin: string;
  shelfLife: number;
  taxRate: number;
  packageList: string;
  marketPrice: number;
  tmallPrice: number;
  tmallUrl: string;
  jdPrice: number;
  jdUrl: string;
  /** 销售价：当前系统内各商品标准的对外销售价 */
  salesPrice: number;
  shelfStatus: 'on' | 'off';
  purchaseStatus: 'available' | 'stopped';
  productionStatus: 'producing' | 'stopped';
  mainImages: string[];
  detailImages: string[];
  displayImageIndex: number;
  stockAlert: number;
  stock: number;
  reservedStock: number;
  totalSales: number;
  features: string;
  includesTeaware: boolean;
  remark: string;
}

/** 茶人类型 */
export type TeaProfessionalType = 'tea_artist' | 'tea_evaluator' | 'tea_maker' | 'tea_sommelier';

/** 茶人证书 */
export interface TeaCertificate {
  name: string;
  level: string;
  issuer: string;
  issueDate: string;
  certNo: string;
}

/** 茶人获奖记录 */
export interface TeaAward {
  name: string;
  level: string;
  awardDate: string;
  organization: string;
}

/** 茶人服务报价 */
export interface TeaServiceQuote {
  serviceType: string;
  duration: string;
  price: number;
  unit: string;
  remark: string;
}

/** 茶人 */
export interface TeaProfessional {
  id: string;
  name: string;
  type: TeaProfessionalType[];
  gender: 'male' | 'female';
  photo: string;
  region: string;
  /** 省份 */
  province?: string;
  /** 城市 */
  city?: string;
  /** 区县 */
  district?: string;
  height: number;
  weight: number;
  birthDate: string;
  phone: string;
  email: string;
  idCard: string;
  address: string;
  certificates: TeaCertificate[];
  specialties: string[];
  awards: TeaAward[];
  serviceQuotes: TeaServiceQuote[];
  introduction: string;
  status: 'active' | 'inactive';
  /** 结算信息（户名、卡号、开户银行、开户行号） */
  settlement?: EmployeeSettlement;
}

/**
 * 合作商类型
 * - brand：品牌商，品牌拥有方，淡茶半盏直接合作（与供应商互斥，可与服务商同时选择）
 * - supplier：供应商，供货为主，淡茶半盏按照价格采购、背对背销售
 * - service：服务商，营销为主，组织客户营销并获得商品差价，淡茶半盏只收取少部份服务费
 */
export type SupplierType = 'brand' | 'supplier' | 'service';

/** 供应商评价等级 */
export type SupplierGrade = 'S' | 'A' | 'B' | 'C' | 'D';

/** 税务类型 */
export type TaxType = 'small' | 'general';

/** 结算方式 */
export type SettlementMethod = 'period' | 'prepaid' | 'invoice' | 'monthly' | 'quarterly';

/** 快递费结算方式 */
export type ShippingSettlement = 'free' | 'not_free_fixed' | 'not_free_ratio' | 'not_free_bear';

/** 仓库信息 */
export interface SupplierWarehouse {
  id: string;
  name: string;
  /** 仓库编号（合作仓 CK-HZ0001 起，分配后固化、删除不回收） */
  code?: string;
  province?: string;
  city?: string;
  district?: string;
  address: string;
  contactPerson: string;
  contactPhone: string;
  isDefault: boolean;
  /** 是否接受寄存（默认接受） */
  acceptsConsignment?: boolean;
  /** 启用状态（默认启用） */
  enabled?: boolean;
}

/** 品牌授权资质文件（按品牌维度维护：键=品牌名称） */
export type BrandAuthFiles = Record<string, string[]>;

/** 供应商门店 */
export interface SupplierStore {
  id: string;
  /** 门店名称 */
  name: string;
  /** 省份 */
  province?: string;
  /** 城市 */
  city?: string;
  /** 区县 */
  district?: string;
  /** 详细地址 */
  address: string;
  /** 门店面积（㎡） */
  area: number;
  /** 负责人 */
  manager?: string;
  /** 联系电话 */
  phone?: string;
  /** 主营品牌 */
  mainBrands: string[];
  /** 门店照片（最多 5 张） */
  photos?: string[];
  /** 营业状态 */
  status: 'active' | 'inactive';
  /** 门店地址是否同时作为仓库地址 */
  asWarehouse?: boolean;
  /** 作为仓库时是否接受寄存 */
  acceptsConsignment?: boolean;
  /** 同步生成的仓库 ID（门店仓库与门店关联） */
  warehouseId?: string;
}

/** 终端账号（管理员 / 操作员） */
export interface SupplierTerminalAccount {
  id: string;
  /** admin=管理员（每个终端唯一，不可删除）/ operator=操作员 */
  role: 'admin' | 'operator';
  /** 登录账号 */
  username: string;
  /** 登录密码 */
  password: string;
  /** 姓名 */
  name: string;
  /** 手机号码 */
  phone: string;
  /** 账号状态 */
  status: 'active' | 'inactive';
  /** 创建时间 */
  createTime?: string;
  /** 最近登录 */
  lastLogin?: string;
}

/** 供应商终端账号 */
export interface SupplierTerminal {
  /** 是否开通终端 */
  enabled: boolean;
  /** 终端登录账号（= 管理员账号名，登录匹配用） */
  username: string;
  /** 初始密码 */
  password?: string;
  /** 账号状态 */
  status: 'active' | 'inactive';
  /** 开通时间 */
  openTime?: string;
  /** 最近登录 */
  lastLogin?: string;
  /** 备注 */
  remark?: string;
  /** 终端账号列表（管理员 + 操作员）；未初始化时由 username/password 派生管理员账号 */
  accounts?: SupplierTerminalAccount[];
}

/** 仓库归属类型：独立仓库（自有的纯仓库）/ 门店仓库（自有的在茶叶门店的仓库）/ 合作仓库（供应商、平台客户的合作仓库）/ 外部仓库（无供应链关系的纯仓库服务公司） */
export type WarehouseCategory = 'independent' | 'store' | 'partner' | 'external';

/** 仓库细分类：独立仓 / 门店仓 / 品牌商仓 / 供应商仓 / 服务商仓 */
export type WarehouseKind = 'independent' | 'store' | 'brand' | 'supplier' | 'service';

/** 仓库信息（仓库档案统一结构） */
export interface Warehouse {
  id: string;
  name: string;
  code: string;
  address: string;
  /** 省份 */
  province?: string;
  /** 城市 */
  city?: string;
  /** 区县 */
  district?: string;
  manager: string;
  phone: string;
  category: WarehouseCategory;
  enabled: boolean;
  isDefault: boolean;
  /** 合作仓库关联的供应商 ID（独立/门店仓库、平台客户仓库、外部仓库为空） */
  supplierId?: string;
  /** 合作仓库关联的供应商名称（独立/门店仓库为空；外部仓库存手动填写的所属公司） */
  supplierName?: string;
  /** 平台客户仓库关联的平台客户 ID（仅平台客户的合作仓） */
  platformId?: string;
  /** 仓库细分类 */
  kind?: WarehouseKind;
  /** 所属（自有仓=淡茶半盏；合作仓=所属合作商/平台客户简称；外部仓=手动填写的简称） */
  ownership?: string;
  /** 是否接受寄存（自有仓固定接受；合作仓、外部仓可选） */
  acceptsConsignment?: boolean;
}

/** 开票信息 */
export interface InvoiceInfo {
  title: string;
  taxNo: string;
  taxRate: number;
  address?: string;
  phone?: string;
  bankName?: string;
  bankAccount?: string;
}

/** 结算银行账号 */
export interface BankAccount {
  accountName: string;
  accountNo: string;
  bankName: string;
  bankNo: string;
  remark?: string;
}

/** 客户类型 */
export type CustomerType = 'direct' | 'channel' | 'personal' | 'platform';

/** 客户采购端（客户采买平台）终端：开通后客户可登录采购端按报品报（调）价选品下单 */
export interface CustomerTerminal {
  /** 是否开通 */
  enabled: boolean;
  /** 管理员登录账号 */
  username: string;
  /** 登录密码（演示环境明文） */
  password?: string;
  /** 账号状态 */
  status: 'active' | 'inactive';
  /** 开通时间 */
  openTime?: string;
  /** 最近登录 */
  lastLogin?: string;
  /** 备注 */
  remark?: string;
}

/** 客户分组 */
export type CustomerGroup = 'enterprise' | 'personal';

/** 下单人（直营客户下的联系人） */
export interface OrderContact {
  /** 下单人 ID */
  id: string;
  /** 姓名 */
  name: string;
  /** 部门 */
  department?: string;
  /** 手机号码 */
  phone?: string;
  /** 地址 */
  address?: string;
  /** 备注 */
  remark?: string;
  /** 是否由订单自动创建（销售订单收件人不在下单人内时自动添加） */
  autoCreated?: boolean;
}

/** 平台结算账户 */
export interface PlatformBankAccount {
  accountName: string;
  accountNo: string;
  bankName: string;
  bankNo: string;
}

/** 平台发票信息 */
export interface PlatformInvoiceInfo {
  invoiceEntity: string;
  taxNo: string;
  taxRate: string;
}

/** 客户结算账户（与平台结算账户结构一致） */
export type CustomerBankAccount = PlatformBankAccount;

/** 客户发票信息（与平台发票信息结构一致） */
export type CustomerInvoiceInfo = PlatformInvoiceInfo;

/** 人员角色类型：员工 / 茶人 */
export type PersonRoleType = 'employee' | 'tea_professional';

/** 直营客户分子机构 */
export interface CustomerSubOrganization {
  id: string;
  /** 机构名称 */
  name: string;
  /** 联系人 */
  contactPerson: string;
  /** 联系方式 */
  contactPhone: string;
  /** 省份 */
  province?: string;
  /** 城市 */
  city?: string;
  /** 区县 */
  district?: string;
  /** 详细地址 */
  address: string;
  /** 备注 */
  remark?: string;
}

/** 平台 */
export interface PlatformItem {
  id: string;
  name: string;
  shortName: string;
  /** 平台编号（规则：KHPT-0001） */
  code: string;
  contactPerson: string;
  contactPosition: string;
  contactPhone: string;
  contactAddress: string;
  /** 省份 */
  province?: string;
  /** 城市 */
  city?: string;
  /** 区县 */
  district?: string;
  cooperationDate: string;
  /** 支付保证金（单位：元，平台客户交纳的保证金，联动记入财务-其他应收款-暂付款项） */
  deposit?: number;
  /** 保证金应收日期 */
  depositDueDate?: string;
  bankAccounts: PlatformBankAccount[];
  invoiceInfos: PlatformInvoiceInfo[];
  status: 'active' | 'inactive';
  /** 客户采买平台终端（开通后可登录采买平台选品下单） */
  terminal?: CustomerTerminal;
  /** 平台扣点设置：键=平台ID；平台客户作为客户时经其他平台销售的开关与扣点 */
  platformDeductions?: Record<string, PlatformDeductionSetting>;
  /** 淡茶扣点默认值（%，0 为有效值） */
  dachaRate?: number | null;
  /** 按服务商覆盖的淡茶扣点（键=服务商ID） */
  dachaRates?: Record<string, number>;
  remark?: string;
}

/** 客户 */
/** 客户入池配置（管理台维护，合作商终端「客户池」读取） */
export interface CustomerPoolConfig {
  /** 入池状态：true=入池（合作商按地区可见） */
  enabled: boolean;
  /** 全国（勾选后全部地区可见，优先于省市县） */
  nationwide: boolean;
  /** 全省范围（省份名） */
  provinces: string[];
  /** 全市范围（'省/市' 路径） */
  cities: string[];
  /** 区县范围（'省/市/县' 路径） */
  districts: string[];
  /** 合作规则（整段文本，可含「1.基础要求：2.订单流程…」分段；管理后台入合作池管理维护，展示于合作商终端客户池） */
  coopRuleText?: string;
  /** 分子机构独立入合作池范围（键 = 分子机构 id；未配置时沿用主客户范围） */
  subOrgScopes?: Record<string, {
    nationwide: boolean;
    provinces: string[];
    cities: string[];
    districts: string[];
  }>;
}

/* ════════════════════════════════════════
 * 客户推介（合作商向平台推介客户参加茶培训 / 茶活动）
 * ════════════════════════════════════════ */

/** 推介业务类型：茶培训 / 茶活动 / 入驻淡茶（推介新合作商注册入驻） */
export type ReferralBizType = 'training' | 'activity' | 'join';

/** 茶培训项目子类 */
export type ReferralTrainingKind = '审评师初级' | '审评师中级' | '审评师高级' | '茶艺师' | '兴趣爱好班';

/** 推介单状态：待确认 → 跟进中 → 客户确认 → 推介成功 / 推介失败 */
export type ReferralStatus = 'pending' | 'contacting' | 'confirmed' | 'succeeded' | 'failed';

/** 推介奖励规则（管理后台按推介业务设置，展示于合作商发起推介弹窗） */
export interface ReferralRewardRule {
  /** 积分奖励（推介成功自动入账） */
  score: number;
  /** 分润类型：fixed 固定金额 / percent 成交金额百分比（二选一） */
  profitType: 'fixed' | 'percent';
  /** 分润值：fixed 时为元，percent 时为百分比数值（如 5 表示成交金额的 5%） */
  profitValue: number;
  /** 其他奖励说明（如新商扶持资源、礼品等） */
  otherReward: string;
}

/** 平台跟进记录 */
export interface ReferralFollowUp {
  time: string;
  operator: string;
  note: string;
}

/** 客户推介单（合作商发起，平台跟进，成功后结算收益并落实客户福利） */
export interface CustomerReferral {
  id: string;
  /** 推介编号（TJ-0001 顺序生成） */
  code: string;
  /** 推介合作商 */
  supplierId: string;
  supplierName: string;
  /** 业务类型：training 茶培训 / activity 茶活动 / join 入驻淡茶 */
  bizType: ReferralBizType;
  /** 培训项目子类（bizType=training 时有值） */
  trainingKind?: ReferralTrainingKind;
  /** 推介项目名称（培训自动拼接，活动手填，入驻自动生成） */
  title: string;
  /** 被推介客户名称（客户池选择或手填） */
  customerName: string;
  /** 客户联系方式 */
  customerPhone: string;
  /** 被推介客户联系人（bizType=join 时填写） */
  contactPerson?: string;
  /** 是否允许平台直接电话联系客户 */
  allowDirectCall: boolean;
  /** 推介成功收益（合作商所得，元） */
  rewardAmount: number;
  /** 客户福利（客户通过推介获得的权益说明） */
  customerBenefit: string;
  remark?: string;
  status: ReferralStatus;
  submitTime: string;
  /** 推介成功时间 */
  successTime?: string;
  /** 平台跟进记录（时间线） */
  followUps: ReferralFollowUp[];
}

/** 入池范围匹配：入池开 + (全国 或 选中省/市/县 命中任一范围) 才对合作商展示 */
export function matchPoolScope(
  cfg: CustomerPoolConfig | undefined,
  prov?: string,
  city?: string,
  district?: string,
): boolean {
  if (!cfg?.enabled) return false;
  if (cfg.nationwide) return true;
  if (prov && cfg.provinces.includes(prov)) return true;
  if (prov && city && cfg.cities.includes(`${prov}/${city}`)) return true;
  if (prov && city && district && cfg.districts.includes(`${prov}/${city}/${district}`)) return true;
  return false;
}

/** 客户×平台扣点设置：enabled=是否启用经该平台销售；rate=平台扣点%（null/undefined=未设置，0 为有效值） */
export interface PlatformDeductionSetting {
  enabled: boolean;
  rate?: number | null;
}

export interface CustomerItem {
  id: string;
  name: string;
  /** 客户简称 */
  shortName?: string;
  /** 客户编号（直营KHZY/渠道KHQD-XXXXX） */
  customerCode?: string;
  type: CustomerType;
  region: string;
  /** 省份 */
  province?: string;
  /** 城市 */
  city?: string;
  /** 区县 */
  district?: string;
  contactPerson: string;
  contactPhone: string;
  contactEmail?: string;
  contactAddress?: string;
  level: string;
  orders: number;
  totalAmount: number;
  /** 平台扣点设置：键=平台ID；enabled=该客户是否启用经该平台销售；rate=平台扣点%（null/undefined=未设置，0 为有效值） */
  platformDeductions?: Record<string, PlatformDeductionSetting>;
  cooperationDate: string;
  status: 'active' | 'inactive';
  settlementMethod?: string;
  /** 账期天数（如 30 天，参考用，不参与下单拦截） */
  paymentTermDays?: number;
  /** 授信额度（元，参考用） */
  creditLimit?: number;
  taxNo?: string;
  /** 淡茶扣点默认值（%，0 为有效值；null/undefined=未设置） */
  dachaRate?: number | null;
  /** 按服务商覆盖的淡茶扣点（键=服务商ID；未配置则回退 dachaRate） */
  dachaRates?: Record<string, number>;
  /** 客户来源 */
  source?: string;
  /** 结算账户列表 */
  bankAccounts?: CustomerBankAccount[];
  /** 发票信息列表 */
  invoiceInfos?: CustomerInvoiceInfo[];
  /** 备注 */
  remark?: string;
  /** 下单人列表（仅 type='direct' 时有效） */
  orderContacts?: OrderContact[];
  /** 分子机构列表（仅 type='direct' 时有效） */
  subOrganizations?: CustomerSubOrganization[];
  /** 客户采购端终端（开通后客户可登录采购端选品下单） */
  terminal?: CustomerTerminal;
}

/** 门店（线下茶叶店） */
export interface StoreItem {
  id: string;
  /** 门店编号（MD-XXXX） */
  code: string;
  /** 门店名称 */
  name: string;
  /** 省份 */
  province: string;
  /** 城市 */
  city: string;
  /** 区县 */
  district: string;
  /** 详细地址 */
  address: string;
  /** 店长/负责人 */
  manager: string;
  /** 联系电话 */
  phone: string;
  /** 营业时间 */
  businessHours: string;
  /** 开业日期 */
  openingDate: string;
  /** 门店面积（㎡） */
  area: number;
  /** 营业状态 */
  status: 'active' | 'inactive';
  /** 备注 */
  remark?: string;
  /** 门店地址是否同时作为仓库地址（默认是；在仓库档案删除仓库后置为否） */
  asWarehouse?: boolean;
  /** 作为仓库时是否接受寄存（自有门店仓固定接受） */
  acceptsConsignment?: boolean;
}

/** 供应商 */
export type SupplierChannelSource = 'manual' | 'terminal';

export interface SupplierItem {
  id: string;
  /** 合作商编号（HZS-001 顺序号，档案创建时生成） */
  code?: string;
  /** 合作商类型（可多选：品牌商与供应商互斥；服务商可与品牌商或供应商同时选择） */
  types: SupplierType[];
  name: string;
  /** 合作商简称（2-5 字，用于生成管理员登录账号、仓库所属展示） */
  shortName?: string;
  unifiedCreditCode: string;
  cooperationAgreements: string[];
  brandAuthAgreements: string[];
  businessLicense: string;
  /** 资质文件（最多 5 个：营业执照、生产许可、食品经营许可等） */
  qualificationFiles: string[];
  /** 渠道来源：manual=手动创建 / terminal=终端注册 */
  channelSource: SupplierChannelSource;
  /** 注册地址-省份 */
  registeredProvince?: string;
  /** 注册地址-城市 */
  registeredCity?: string;
  /** 注册地址-区县 */
  registeredDistrict?: string;
  registeredAddress: string;
  legalRepresentative: string;
  establishmentDate: string;
  registeredCapital: string;
  companyType: string;
  businessScope: string;
  contactPerson: string;
  contactPosition: string;
  /** 联系地址-省份 */
  contactProvince?: string;
  /** 联系地址-城市 */
  contactCity?: string;
  /** 联系地址-区县 */
  contactDistrict?: string;
  contactAddress: string;
  contactPhone: string;
  contactEmail: string;
  /** 短信通知手机号（接收订单/审批等通知短信，最多 2 个） */
  smsNotifyPhones?: string[];
  warehouses: SupplierWarehouse[];
  /** 主营品牌（品牌名称，来源于商品-品牌管理，支持多选） */
  mainBrands?: string[];
  /** 品牌授权资质文件（键=品牌名称；选择主营品牌后需上传对应品牌的授权资质） */
  brandAuthFiles?: BrandAuthFiles;
  /** 供应商门店 */
  stores: SupplierStore[];
  /** 供应商终端账号 */
  terminal: SupplierTerminal;
  taxType: TaxType;
  invoiceInfo: InvoiceInfo;
  cooperationDate: string;
  grade: SupplierGrade;
  mainCategories: string[];
  introduction: string;
  settlementMethod: SettlementMethod;
  bankAccount: BankAccount;
  shippingSettlement: ShippingSettlement;
  shippingFee?: number;
  shippingRemark?: string;
  supportDropship: boolean;
  /** 是否允许拆箱（不允许时整箱采购只能整箱入自有仓） */
  allowSplit?: boolean;
  qualificationStatus: 'qualified' | 'pending' | 'expired';
  paymentTerms: string;
  deliveryCycle: string;
  minOrderAmount: number;
  returnPolicy: string;
  qualityGuarantee: string;
  remark: string;
  status: 'active' | 'inactive';
}

/** 供应商注册/信息修改审批单（合作商终端 → 管理端注册审批） */
export interface SupplierApproval {
  id: string;
  /** 审批编号 */
  code: string;
  /** 类型：register=注册申请 / modify=信息修改申请 */
  type: 'register' | 'modify';
  /** 申请人（合作商终端账号名 / 注册时填写的登录账号） */
  applicant: string;
  /** 申请说明 */
  applyNote?: string;
  /** 合作商完整档案（注册=草稿档案；修改=修改后的档案） */
  payload: SupplierItem;
  /** 关联供应商 ID（modify 时必填） */
  supplierId?: string;
  status: 'pending' | 'approved' | 'rejected';
  submitTime: string;
  reviewTime?: string;
  reviewer?: string;
  reviewNote?: string;
}

/* ─────────────────────────── 新品提醒 / 合作商报价 ─────────────────────────── */

/* ─────────────────────────── 合作商退货管理 ─────────────────────────── */

/** 退货单状态：pending=待受理 / accepted=已受理(待客户寄回) / rejected=已拒绝 / shipped=客户已寄回(待收货) / received=已收货(待处理) / completed=已完成(退款/换货) */
export type PartnerReturnStatus = 'pending' | 'accepted' | 'rejected' | 'shipped' | 'received' | 'completed';

/** 处理方案：refund=退款 / exchange=换货 */
export type PartnerReturnSolution = 'refund' | 'exchange';

/** 客户退货单（管理后台发起，按履约主体分派至合作商工作台或自营工作台处理） */
export interface PartnerReturn {
  id: string;
  /** 退货编号（原单号+TH+2位序号） */
  code: string;
  /** 执行方类型：partner=合作商工作台 / self=自营工作台 */
  handlerType: 'partner' | 'self';
  /** 处理合作商（自营时为 'self' / '淡茶半盏（自营）'） */
  supplierId: string;
  supplierName: string;
  /** 关联履约单 id（可选，便于精确关联） */
  sourceOrderId?: string;
  /** 关联销售单/履约单号 */
  sourceOrderCode: string;
  /** 客户名称 */
  customerName: string;
  /** 客户联系人与电话（默认取原单收件人，供工作台联系客户） */
  customerContact?: { name: string; phone: string };
  /** 退货商品（quantity 为本次退货数量；orderQty 为原单该商品数量） */
  items: { productId?: string; productName: string; spec: string; price: number; quantity: number; orderQty?: number }[];
  /** 退货原因 */
  reason: string;
  /** 处理方案：退款 / 换货 */
  solution: PartnerReturnSolution;
  /** 退款金额（换货时为商品金额） */
  refundAmount: number;
  /** 状态 */
  status: PartnerReturnStatus;
  /** 客户寄回物流（客户寄回时登记） */
  returnLogistics?: { company: string; trackingNo: string };
  /** 换货补发物流（换货完成时登记） */
  exchangeLogistics?: { company: string; trackingNo: string };
  /** 发起时间 */
  applyTime: string;
  /** 受理时间 */
  acceptTime?: string;
  /** 完成时间 */
  finishTime?: string;
  /** 处理轨迹 */
  history: { time: string; action: string; detail?: string }[];
  /** 退货完成的采购联动（退款完成时按关联采购单自动定位生成；合作商单、以销定采的自营单均可定位） */
  purchaseLinkage?: {
    poCode: string;
    supplierName: string;
    amount: number;
    date: string;
  };
}

/* ─────────────────────────── 合作商通知公告 ─────────────────────────── */

/** 公告级别：normal=普通 / important=重要 */
export type NoticeLevel = 'normal' | 'important';
/** 公告状态：draft=草稿 / published=已发布 / withdrawn=已撤回 */
export type NoticeStatus = 'draft' | 'published' | 'withdrawn';

/** 合作商通知公告（管理后台发布，合作商工作台展示） */
export interface PartnerNotice {
  id: string;
  /** 公告编号（TZGG-0001 顺序号） */
  code: string;
  /** 公告标题 */
  title: string;
  /** 公告正文（多行文本） */
  content: string;
  /** 级别：普通 / 重要 */
  level: NoticeLevel;
  /** 是否置顶（仅已发布可置顶，工作台置顶优先展示） */
  pinned: boolean;
  /** 状态：草稿 / 已发布 / 已撤回 */
  status: NoticeStatus;
  /** 发布时间（首次发布时固化） */
  publishTime?: string;
  /** 发布人（管理后台操作员） */
  publisher: string;
  /** 创建时间 */
  createTime: string;
}

/** 新品提醒处理状态：pending=待处理 / listed=已上架 / dismissed=已忽略 */
export type NewArrivalStatus = 'pending' | 'listed' | 'dismissed';

/** 新品提醒：合作商提报品牌商已上市、平台未上架的商品 */
export interface NewArrivalReminder {
  id: string;
  /** 提醒编号（XPTX-0001） */
  code: string;
  /** 提报合作商（供应商）ID */
  supplierId: string;
  /** 提报合作商名称 */
  supplierName: string;
  /** 品牌（来源于商品-品牌管理） */
  brand: string;
  /** 商品名称（品牌商已上市商品） */
  productName: string;
  /** 商品电商平台链接 */
  productUrl: string;
  /** 提报人（合作商终端账号名） */
  submitter: string;
  /** 提报时间 */
  submitTime: string;
  status: NewArrivalStatus;
  /** 处理备注（上架/忽略说明） */
  handleNote?: string;
  /** 处理时间 */
  handleTime?: string;
}

/** 合作商单品报价覆盖方式 */
export interface PartnerQuoteOverride {
  /** discount=单独折扣（百分比）/ price=单独价格（元） */
  type: 'discount' | 'price';
  /** type=discount 时为折扣百分比（如 85 表示市场价的 85%）；type=price 时为报价（元） */
  value: number;
}

/** 合作商报价设置（按合作商维度：品牌整体折扣 + 单品覆盖 + 是否供货） */
export interface PartnerQuoteSetting {
  /** 合作商（供应商）ID */
  supplierId: string;
  /** 品牌整体报价折扣（百分比，基于市场价；键=品牌名称） */
  brandDiscounts: Record<string, number>;
  /** 单品报价覆盖（键=商品 ID；优先于品牌整体折扣） */
  productOverrides: Record<string, PartnerQuoteOverride>;
  /** 是否供货（键=商品 ID；true=该合作商向淡茶半盏供应该商品；缺省=不供货） */
  supplyProducts?: Record<string, boolean>;
  /** 最近更新时间 */
  updateTime?: string;
}

/* ─────────────────────────── 价格体系类型 ─────────────────────────── */

/** 采购价规则：按「商品 + 供应商」维度维护 */
export interface PurchasePriceRule {
  id: string;
  /** 商品 ID */
  productId: string;
  productName: string;
  brand: string;
  category: string;
  /** 供应商 ID */
  supplierId: string;
  supplierName: string;
  /** 市场价（冗余，便于展示对比） */
  marketPrice: number;
  /** 采购价：与供应商商定的进货价格 */
  purchasePrice: number;
  /** 采购折扣率（百分比，如 55 表示 55%） */
  discountRate: number;
  /** 生效日期 */
  validFrom: string;
  /** 失效日期 */
  validTo: string;
  /** 状态 */
  status: 'active' | 'inactive';
  /** 最近调价记录 */
  lastAdjustDate?: string;
  lastAdjustNote?: string;
}

/** VIP 销售价规则：按「商品 + 客户」维度维护 */
export interface VipPriceRule {
  id: string;
  /** 商品 ID */
  productId: string;
  productName: string;
  brand: string;
  category: string;
  /** 客户 ID */
  customerId: string;
  customerName: string;
  /** 客户类型 */
  customerType: string;
  /** 市场价（冗余） */
  marketPrice: number;
  /** 标准销售价（冗余） */
  salesPrice: number;
  /** VIP 销售价 */
  vipPrice: number;
  /** VIP 折扣率（百分比，如 85 表示 85%） */
  discountRate: number;
  /** 生效日期 */
  validFrom: string;
  /** 失效日期 */
  validTo: string;
  /** 状态 */
  status: 'active' | 'inactive';
  /** 备注 */
  remark?: string;
}

/** 采购订单明细项（含采购实价） */
export interface PurchaseOrderItem {
  productId: string;
  name: string;
  spec: string;
  quantity: string;
  /** 市场价（参考） */
  marketPrice: number;
  /** 采购价（系统带出的默认价） */
  purchasePrice: number;
  /** 采购实价：本订单实际成交价格（可调整） */
  actualPurchasePrice: number;
  /** 金额 = 数量 × 采购实价 */
  amount: string;
}

/** 销售订单明细项（含销售实价） */
export interface SalesOrderItem {
  productId: string;
  name: string;
  teaCategory: TeaCategory;
  quantity: string;
  /** 市场价（参考） */
  marketPrice: number;
  /** 默认销售价（VIP价或销售价，系统带出） */
  defaultPrice: number;
  /** 销售实价：本订单实际成交价格（可调整） */
  actualSalesPrice: number;
  /** 价格来源：vip / sales / market */
  priceSource: 'vip' | 'sales' | 'market';
  /** 金额 = 数量 × 销售实价 */
  amount: string;
}

/* ════════════════════════════════════════
 * 组织架构 & 员工管理
 * ════════════════════════════════════════ */

/** 组织节点类型：公司 / 部门 / 团队 */
export type OrgNodeType = 'company' | 'department' | 'team';

/** 组织架构节点 */
export interface OrgNode {
  id: string;
  /** 节点类型 */
  type: OrgNodeType;
  /** 名称 */
  name: string;
  /** 父节点 ID（公司层为空） */
  parentId: string | null;
  /** 负责人姓名 */
  leader?: string;
  /** 排序号 */
  sort: number;
  /** 状态 */
  status: 'active' | 'inactive';
  /** 备注 */
  remark?: string;
}

/** 员工状态 */
export type EmployeeStatus = 'active' | 'inactive' | 'probation';

/** 学习经历阶段 */
export type EducationStage = 'high_school' | 'college' | 'university';

/** 学习经历条目 */
export interface EducationRecord {
  /** 阶段：高中 / 大专 / 大学 */
  stage: EducationStage;
  /** 学校 */
  school: string;
  /** 学院 */
  college: string;
  /** 专业 */
  major: string;
}

/** 员工结算信息 */
export interface EmployeeSettlement {
  /** 卡号 */
  accountNo: string;
  /** 户名 */
  accountName: string;
  /** 开户银行 */
  bankName: string;
  /** 开户行号 */
  bankNo: string;
}

/** 合同文件 */
export interface ContractFile {
  /** 文件名 */
  name: string;
  /** 文件 URL（ObjectURL 或外链） */
  url: string;
  /** 上传时间 */
  uploadedAt: string;
}

/** 员工 */
export interface Employee {
  id: string;
  /** 工号 */
  empNo: string;
  /** 姓名 */
  name: string;
  /** 性别 */
  gender: 'male' | 'female';
  /** 手机号 */
  phone: string;
  /** 邮箱 */
  email?: string;
  /** 部门 ID */
  departmentId: string;
  /** 团队 ID（可选） */
  teamId?: string;
  /** 职位 */
  position: string;
  /** 入职日期 */
  joinDate: string;
  /** 状态 */
  status: EmployeeStatus;
  /** 备注 */
  remark?: string;

  /* ── 身份证信息 ── */
  /** 身份证号 */
  idCardNo?: string;
  /** 身份证图片（正面/反面，ObjectURL 或外链） */
  idCardImages?: string[];
  /** 身份证住址 */
  idCardAddress?: string;
  /** 民族 */
  ethnicity?: string;
  /** 籍贯 */
  nativePlace?: string;
  /** 出生日期 */
  birthDate?: string;

  /* ── 个人信息 ── */
  /** 兴趣爱好 */
  hobbies?: string;
  /** 身高（cm） */
  height?: number;
  /** 体重（kg） */
  weight?: number;
  /** 本地住址 */
  localAddress?: string;

  /* ── 学历信息 ── */
  /** 学历 */
  education?: string;
  /** 学位 */
  degree?: string;
  /** 学习经历（高中/大专/大学可多选） */
  educationRecords?: EducationRecord[];

  /* ── 结算信息 ── */
  /** 结算信息 */
  settlement?: EmployeeSettlement;

  /* ── 合同文件 ── */
  /** 合同文件列表（PDF，最多5个） */
  contracts?: ContractFile[];

  /* ── 紧急联系人 ── */
  /** 紧急联系人姓名 */
  emergencyContactName?: string;
  /** 紧急联系人电话 */
  emergencyContactPhone?: string;
}

/** 订单销售场景（6种情况） */

/** 员工绩效统计（绩效金额 + 绩效利润） */

/* ─────────────────────────── 合作商终端（合作商后台） ─────────────────────────── */

/** 合作商订单配送方式：direct=直送订单 / warehouse=入库订单 */
export type PartnerDeliveryMode = 'direct' | 'warehouse';

/** 配送方式标签（销售单 / 履约单全局统一口径） */
export const DELIVERY_MODE_LABELS: Record<PartnerDeliveryMode, string> = { direct: '直送客户', warehouse: '入仓配送' };

/** 合作商合作模式：supplier=供应商模式 / service=服务商模式 */
export type PartnerCoopMode = 'supplier' | 'service';

/** 合作商订单状态 */
export type PartnerOrderStatus = 'pending' | 'accepted' | 'shipping' | 'transit' | 'confirmed' | 'rejected' | 'cancelled';

/** 销售单开票状态（销售单/履约单维度：未开票 / 部分开票 / 已开票；与财务发票枚举 InvoiceStatus 区分） */
export type SalesInvoiceStatus = 'uninvoiced' | 'partial' | 'invoiced';

/** 合作商订单 */
export interface PartnerOrder {
  id: string;
  /** 订单编号 */
  code: string;
  /** 销售路径:direct=直接销售 / via_platform=经平台销售 */
  salesPath?: 'direct' | 'via_platform';
  /** 经平台销售时的中间平台简称 */
  platformCustomerName?: string;
  customerName: string;
  customerType: string;
  /** 收件地区（省+市，如"江苏南京"） */
  customerRegion?: string;
  items: {
    productId?: string; productName: string; spec: string; quantity: number; price: number;
    /** 结算价：淡茶向该合作商采购的价格 */
    settlementPrice?: number;
    /** 比单报价：参加比单时的单价（仅比单订单） */
    quotePrice?: number;
  }[];
  /** 订单总金额 */
  totalAmount: number;
  /** 配送方式：直送 / 入库 */
  deliveryMode: PartnerDeliveryMode;
  /** 入仓配送：入仓收货人 / 电话 / 地区 / 详细地址（随销售单携带） */
  warehouseReceiver?: string;
  warehousePhone?: string;
  warehouseRegion?: string;
  warehouseAddress?: string;
  /** 合作模式：供应商模式 / 服务商模式 */
  coopMode: PartnerCoopMode;
  status: PartnerOrderStatus;
  /** 结算状态派生标记（底层履约单发货单全部已结算时为 true；终端「已结算」TAB 过滤用） */
  settled?: boolean;
  orderDate: string;
  expectedShipDate: string;
  receiver: string;
  receiverPhone: string;
  receiverAddress: string;
  remark?: string;
  /** 报备转入来源（报备编号），由平台报备规则自动转入的订单才有 */
  sourceReport?: string;
  /** 报备转入类型：order-self=自营订单报备 / order-opportunity=商机订单报备（平台履约）/ product=商品报备 / customer=客户报备 / assign=指定分发 / compare=比单中单 */
  transferKind?: 'order-self' | 'order-opportunity' | 'product' | 'region' | 'assign' | 'compare';
  /** 比单订单：我是否已报名（待接单展示「待接单-比单中」） */
  compareSigned?: boolean;
  /** 比单报名截止时间戳（毫秒，仅进行中比单） */
  compareDeadline?: number;
  /** 比单报价规则说明（含最低报价与最高报价） */
  compareFloorNote?: string;
  /** 比单当前报名家数 */
  compareQuoteCount?: number;
  /** 比单我的报价（已报名时） */
  compareMyQuote?: number;
}

/** 合作商报备类型：order=订单报备 / product=商品报备 / customer=客户报备 */
export type PartnerReportType = 'order' | 'product' | 'region';

/**
 * 订单报备货源：self=有货源（合作商自己供货，订单转合作商履约）/
 * no_supply=无货源（淡茶半盏自营或转派服务商：可指定、可比单，订单回平台分发）
 */
export type PartnerOrderReportKind = 'self' | 'no_supply';

/** 合作商报备状态 */
export type PartnerReportStatus = 'pending' | 'approved' | 'rejected';

/** 合作商报备记录 */
export interface PartnerReport {
  id: string;
  code: string;
  type: PartnerReportType;
  title: string;
  summary: string;
  /** 预计金额（订单报备） */
  amount?: number;
  status: PartnerReportStatus;
  submitTime: string;
  reviewNote?: string;
  /** 发起报备的合作商名称 */
  partnerName: string;
  /** 审批时间（管理台审批后） */
  reviewTime?: string;
  /** 报备客户（三类报备均先选客户；"全部客户" 表示不限） */
  customerName?: string;
  /** 订单报备货源：self=有货源 / no_supply=无货源 */
  orderKind?: PartnerOrderReportKind;
  /** 订单报备：预计下单日期 */
  expectOrderDate?: string;
  /** 订单报备：下单\收件人 */
  contactName?: string;
  /** 订单报备：下单\收件电话（匹配订单收件电话） */
  contactPhone?: string;
  /** 报备商品（多选）：订单报备非必输（辅助匹配）；商品报备必选（限合作商经营品牌） */
  productNames?: string[];
  /** 订单报备：内部 SKU（非必输） */
  sku?: string;
  /** 订单报备：内部下单编号（非必输） */
  internalOrderNo?: string;
  /**
   * 报备地区（路径数组）：'全国' | '省' | '省/市' | '省/市/县'；
   * 订单报备为单地区（数组仅一条），商品/地区报备支持复选多条
   */
  regions?: string[];
  /** 有效日期（含当日；超过该日期的报备失效，不再参与匹配） */
  validUntil?: string;
}

/** 平台待分发订单（管理台创建，可被报备规则匹配后自动转入合作商名下） */
export interface PlatformOrder {
  id: string;
  code: string;
  customerName: string;
  customerType: string;
  /** 客户所在区域（如"江苏南京"） */
  customerRegion: string;
  items: { productName: string; spec: string; quantity: number; price: number }[];
  totalAmount: number;
  deliveryMode: PartnerDeliveryMode;
  coopMode: PartnerCoopMode;
  orderDate: string;
  expectedShipDate: string;
  receiver: string;
  receiverPhone: string;
  receiverAddress: string;
  remark?: string;
}

/** 合作商合作客户 */
export interface PartnerCustomer {
  id: string;
  name: string;
  type: string;
  region: string;
  contactPerson: string;
  contactPhone: string;
  /** 可下单商品（合作商据此营销） */
  products: { productId: string; productName: string; spec: string; supplyPrice: number; marketPrice: number }[];
  cooperationDate: string;
  status: 'cooperating' | 'paused';
  totalOrders: number;
  totalAmount: number;
}

/** 合作商结算单（发货订单结算） */
export interface PartnerSettlement {
  id: string;
  code: string;
  /** 结算周期 */
  period: string;
  orderCount: number;
  orderAmount: number;
  /** 扣除费用（平台服务费/佣金） */
  deduction: number;
  /** 应结金额 */
  settleAmount: number;
  method: string;
  status: 'unsettled' | 'pending' | 'settled';
  createTime: string;
  settleTime?: string;
  /** 关联订单编号 */
  orders: string[];
}

/** 合作商后台子账号 */
export interface PartnerAccount {
  id: string;
  username: string;
  name: string;
  role: 'admin' | 'business' | 'warehouse';
  phone: string;
  status: 'active' | 'disabled';
  createTime: string;
  lastLogin?: string;
}

/* ═══════════════════════════════════════════════════════════════
 * 客户终端（直营客户下单终端）
 * ═══════════════════════════════════════════════════════════════ */

/** 客户终端订单状态 */
export type CustomerOrderStatus =
  | 'pending'    // 待确认（客户刚下单）
  | 'confirmed'  // 已确认（管理台已确认）
  | 'shipping'   // 配送中
  | 'delivered'  // 已送达（待客户确认收货）
  | 'completed'  // 已完成（客户已确认收货）
  | 'cancelled'; // 已取消

/** 客户终端下单账号（管理台开通，客户终端登录使用，关联直营客户） */
export interface CustomerAccount {
  id: string;
  /** 登录账号 */
  username: string;
  /** 登录密码（演示环境明文存储） */
  password: string;
  /** 账号名称 */
  name: string;
  /** 关联直营客户名称 */
  customerName: string;
  /** 关联客户编号 */
  customerCode: string;
  /** 联系手机 */
  phone: string;
  status: 'active' | 'disabled';
  /** 开通时间 */
  createTime: string;
  /** 最近登录 */
  lastLogin?: string;
  /** 开通备注 */
  remark?: string;
}

/** 客户终端订单商品明细 */
export interface CustomerOrderItem {
  productId: string;
  productName: string;
  spec: string;
  quantity: number;
  /** 成交单价（下单时的销售价） */
  price: number;
}

/** 客户终端订单（客户在终端自助下单产生） */
export interface CustomerOrder {
  id: string;
  /** 订单编号（KHD + 日期 + 3 位序号） */
  code: string;
  /** 下单客户名称 */
  customerName: string;
  items: CustomerOrderItem[];
  /** 订单总金额 */
  totalAmount: number;
  status: CustomerOrderStatus;
  /** 下单日期 */
  orderDate: string;
  receiver: string;
  receiverPhone: string;
  receiverAddress: string;
  /** 买家备注 */
  remark?: string;
  /** 卖家回复（管理台确认/驳回时的说明） */
  sellerNote?: string;
}

/** 购物车条目（客户终端，会话内共享） */
export interface CartItem {
  productId: string;
  productName: string;
  spec: string;
  price: number;
  quantity: number;
}

/* ════════════════════════════════════════
 * 外部平台订单分流（订单流转中心）
 * ════════════════════════════════════════ */

/** 外部订单来源平台 */
export type ExternalPlatform = 'tmall' | 'jd' | 'douyin' | 'pdd' | 'other';

/** 分发方式：指定 / 比单（综合评分） */
export type DistributeMode = 'assign' | 'compare';

/**
 * 分发状态（状态机 · 只表达分发过程，不含物流/结算）
 * unprocessed 未分发（销售单已录入/推送，尚未送分发，未生成履约单）
 * pending 待分发（已送分发，手工录入/直连推送生成的履约单，流转弹窗选路径）
 *   ├ 自营：self_pending 自营待安排（可退回 pending，来源标注自营退回）
 *   ├ 比单：comparing 转派比单中 → 定标后 distribute_pending
 *   └ 分发：指定 / 报备（人工匹配后直接转出）→ distribute_pending 转派待接单
 * 报备匹配为纯人工动作：管理员手动选择报备记录确认后直接转出报备服务商，无中间待确认状态。
 * 履约状态进入已接单及后续 → 本状态自动置 processed 分发已完成；cancelled 已取消贯穿（分发/履约状态均变为已取消）。
 */
export type ExternalProcessStatus =
  | 'unprocessed'
  | 'pending'
  | 'self_pending'
  | 'comparing'
  | 'distribute_pending'
  | 'processed'
  | 'cancelled';

/** 外部订单来源渠道：手工录入 / 平台直连推送 */
export type ExternalChannel = 'manual' | 'push';

/**
 * 履约状态（分发进入具体履约主体[自营/合作商]后的状态，自营与合作商统一口径）
 * 待接单 → 已接单 → 运输中 / 妥投（已发货档，依物流信息）→ 已确收（客户确认收货，管理后台手工/联机操作）
 * cancelled 已取消贯穿：订单取消后履约状态同步变为已取消。
 */
export type FulfillmentStage =
  | 'pending_accept'
  | 'accepted'
  | 'shipping'
  | 'transit'
  | 'confirmed'
  | 'cancelled';

/** 销售履约时间线（销售履约单五节点时间） */
export interface FulfillmentTimeline {
  /** 当前履约状态 */
  stage: FulfillmentStage;
  /** 来单时间（分发到自营 / 合作商的时间） */
  arriveTime?: string;
  /** 接单时间 */
  acceptTime?: string;
  /** 发货时间 */
  shipTime?: string;
  /** 妥投时间 */
  deliverTime?: string;
  /** 确收时间 */
  confirmTime?: string;
}

/** 转出来源：报备命中 / 指定 / 比单 */
export type TransferSource = 'report' | DistributeMode;

/** 报备命中信息（录入时自动匹配审批通过的报备） */
export interface ReportMatchInfo {
  reportCode: string;
  reportType: PartnerReportType;
  partnerId?: string;
  partnerName: string;
}

/** 外部订单商品行 */
export interface ExternalOrderItem {
  productId: string;
  productName: string;
  spec: string;
  quantity: number;
  price: number;
}

/** 自营发货包裹商品行 */
export interface SelfShipmentItem {
  productId: string;
  productName: string;
  qty: number;
}

/**
 * 自营发货包裹（采购&发货 / 到货出库生成）
 * 一个仓库一次发运一个包裹、一个快递单号；状态由系统跟踪物流推进（shipped 运输中 → delivered 妥投 → confirmed 已确收）。
 */
export interface SelfShipment {
  id: string;
  /** 内部发货记录 ID：同一履约单一次发货只生成 1 条发货记录，多包裹共享同一 shipmentId */
  shipmentId?: string;
  /** 内部包裹标识（仅内部关联用，不对外展示为业务单号） */
  packageNo: string;
  /** 发货方：warehouse=自营仓出库 / partner=合作商自行配送（缺省按仓库出库） */
  source?: 'warehouse' | 'partner';
  /** 发货仓库（分仓发货；到货出库时为入库仓） */
  warehouseId: string;
  warehouseName: string;
  logisticsCompany: string;
  trackingNo: string;
  items: SelfShipmentItem[];
  status: 'shipped' | 'delivered' | 'confirmed';
  shippedAt: string;
  deliveredAt?: string;
  confirmedAt?: string;
  /** 结算标记（按履约单结算，同一履约单下全部包裹一并核销） */
  settled?: boolean;
}

/** 自营以销定采信息（采购&发货时固化；seedDocs 由此派生采购单） */
export interface SelfPurchase {
  supplierId: string;
  supplierName: string;
  /** direct 直发客户（供应商直发）/ warehouse 入库制（到货入库后再出库） */
  mode: 'direct' | 'warehouse';
  purchaseDate: string;
}

/** 比单报名（合作商在规定时间内报名，报价默认带出系统报价） */
export interface CompareQuote {
  supplierId: string;
  supplierName: string;
  /** 报名总金额 = Σ 报名单价 × 数量 */
  amount: number;
  quoteTime: string;
  /** 按商品报名：本次报价覆盖的商品名称（缺省视为整单） */
  items?: string[];
  /** 分商品报名单价：商品 ID → 报名单价（元，数量按订单数量固定） */
  unitPrices?: Record<string, number>;
  /** 合作商已取消报名（保留记录供比单管理展示，不参与评分定标且不可再次报名） */
  cancelled?: boolean;
}

/** 比单评分明细（报价分 + 积分分，10 分制；按商品分别计分，展示值为所报商品金额加权） */
export interface CompareScoreBreakdown {
  /** 报价得分（0–10，所报商品按金额加权的展示值；报价越低得分越高） */
  quoteScore: number;
  /** 积分得分（0–10，本人累计积分 ÷ 报名者最高累计积分 × 10） */
  scoreScore: number;
  /** 综合总分（0–10，1 位小数；按权重加权的展示值） */
  total: number;
  /** 各商品总分：商品名 → 总分（按商品分别定标） */
  itemTotals?: Record<string, number>;
  /** 各商品排名：商品名 → 在该商品报名者中的名次（1 起，同分按报价/积分/报名时间） */
  itemRanks?: Record<string, number>;
  /** 定标时使用的本人累计积分快照（审计用，后续积分增长不改已定标结果） */
  creditSnapshot?: number;
}

/**
 * 比单最低报价规则（按商品单价设定）：
 * - discount：各商品最低报价单价 = 该商品售价 × value%（统一折扣，须 < 100），界面同步展示具体最低价；
 * - unitPrice：逐商品设定最低单价（商品 ID → 元，须大于 0 且不高于该商品最高报价），界面同步展示对应折扣。
 * 最低报价不得高于最高报价 =（1 − 平台扣点 − 淡茶扣点）× 售价（直接销售平台扣点按 0 计）。
 */
export interface CompareFloorRule {
  type: 'discount' | 'unitPrice';
  /** type=discount 时为折扣百分比（如 85 = 各商品售价 85 折）；type=unitPrice 时忽略 */
  value: number;
  /** type=unitPrice 时：商品 ID → 最低单价（元） */
  unitPrices?: Record<string, number>;
}

/**
 * 比单会话（公开报名制：全部合作商可在期限内报名，报价须在最低报价 ~ 最高报价之间，
 * 截止后按「报价 + 积分」评分排名定标，也支持管理台直接选定合作商）
 */
export interface CompareSession {
  deadline: number;
  /** 最低报价规则（发起时设定） */
  floorRule: CompareFloorRule;
  /** 报价规则说明（弹窗/列表展示） */
  floorNote: string;
  /** 最高报价单价快照：商品 ID → 最高报价单价（元）=（1 − 平台扣点 − 淡茶扣点）× 售价 */
  maxQuotes?: Record<string, number>;
  /** 评分权重快照（发起比单时设定并固化）：报价 / 积分，百分比，合计 100 */
  weights: { quote: number; score: number };
  quotes: CompareQuote[];
  scored: boolean;
  scores?: Record<string, CompareScoreBreakdown>;
  winnerId?: string;
  /** 定标结果：商品名称 → 中单合作商名称（按商品维度按积分排序定标） */
  itemAwards?: Record<string, string>;
  /** 报名合作商地区范围（可选，限定省市县内合作商可见可报名） */
  region?: RegionScope;
  /** 参与比单的合作商类型（仅服务商；转派不允许品牌商 / 供应商参与） */
  partnerTypes?: SupplierType[];
  /** 参与比单的合作模式（差价 / 扣点；缺省=不限） */
  coopMode?: PartnerCoopMode;
}

/** 地区范围（省/市/县三级，均可选；用于比单限定合作商地区） */
export interface RegionScope {
  province?: string;
  city?: string;
  district?: string;
}

/** 判断合作商是否落在地区范围内（注册地优先，联系地兜底；未设置范围或合作商缺失则全部通过） */
export function partnerInRegion(
  supplier: { registeredProvince?: string; registeredCity?: string; registeredDistrict?: string; contactProvince?: string; contactCity?: string; contactDistrict?: string } | undefined,
  scope?: RegionScope,
): boolean {
  if (!scope || (!scope.province && !scope.city && !scope.district)) return true;
  if (!supplier) return false;
  return (
    (!scope.province || supplier.registeredProvince === scope.province || supplier.contactProvince === scope.province) &&
    (!scope.city || supplier.registeredCity === scope.city || supplier.contactCity === scope.city) &&
    (!scope.district || supplier.registeredDistrict === scope.district || supplier.contactDistrict === scope.district)
  );
}

/** 外部订单（运营手工录入，分流处理） */
export interface ExternalOrder {
  id: string;
  /** 订单编号（WB + 日期 + 3 位序号） */
  code: string;
  /** 销售路径:direct=直接销售(路径1-4:直营/渠道/平台/个人客户) / via_platform=经平台销售(路径5:淡茶→平台客户→直营客户) */
  salesPath?: 'direct' | 'via_platform';
  /** 来源平台(经平台销售时必选;直接销售一般为空,直连推送订单为其所属平台渠道) */
  platform?: ExternalPlatform;
  /** 客户下单时间(客户在平台/渠道侧下单的时间) */
  customerOrderTime?: string;
  /** 客户侧订单号(客户在自己下单渠道的订单号,非必输) */
  customerOrderNo?: string;
  /** 平台客户(经平台销售时的采购买方,即路径5的中间平台) */
  platformCustomerId?: string;
  platformCustomerName?: string;
  /** 平台扣点快照%（下单时点客户在该平台的扣点；销平台报价/销平台实价 = 对应价 ×（1−快照/100）。下单即固化，后续客户档案扣点调整不回写已创建订单（订单价格快照规则）；缺省回退客户档案现值——旧数据兜底 */
  platformRateSnapshot?: number;
  /** 淡茶扣点快照%（转派定案时按承接服务商的生效扣点固化；后续调整不回写在途单据） */
  dachaRateSnapshot?: number;
  /** 平台母销售单号 */
  externalOrderNo?: string;
  /** 关联客户档案 ID（下单/推送时按客户名匹配档案回填；手工输入未匹配档案客户时为空） */
  customerId?: string;
  /** 关联客户编号（同上；客户相关匹配一律按编号优先、名称兜底） */
  customerCode?: string;
  customerName: string;
  customerType: string;
  customerRegion: string;
  items: ExternalOrderItem[];
  totalAmount: number;
  /**
   * 配送方式（下单选择，随销售单 / 拆单生成的履约单全局携带）：
   * direct = 直送客户（默认，收货信息即客户收货信息）/ warehouse = 入仓配送（先入仓，另记入仓收货信息）
   */
  deliveryMode?: PartnerDeliveryMode;
  /** 入仓配送：入仓收货人（direct 时为空） */
  warehouseReceiver?: string;
  /** 入仓配送：入仓收货电话 */
  warehousePhone?: string;
  /** 入仓配送：入仓所在地区（省+市+区县） */
  warehouseRegion?: string;
  /** 入仓配送：入仓详细地址 */
  warehouseAddress?: string;
  receiver: string;
  receiverPhone: string;
  receiverAddress: string;
  remark?: string;
  entryTime: string;
  operator: string;
  /** 来源渠道：manual=手工录入 / push=平台直连推送 */
  sourceChannel: ExternalChannel;
  processStatus: ExternalProcessStatus;
  /**
   * 处理阶段（销售单维度）：
   * unprocessed = 尚未送分发，未生成履约单（销售单处理页）；
   * dispatched = 已送去分发，已生成履约单（母销售单保留）；
   * 旧数据无此字段，按「未拆分的母销售单即履约单」兼容。
   */
  dispatchState?: 'unprocessed' | 'dispatched';
  /** 本单与合作商的合作模式（订单维度选择，非合作商档案属性；差价模式 / 扣点模式） */
  coopMode?: PartnerCoopMode;
  /** 转派时手工输入的采购价（商品 ID → 单价；仅服务商差价模式使用，随单固化） */
  purchasePrices?: Record<string, number>;
  /** 来源附加标签：比单未成（分拆后未成交商品形成的子订单）/ 自营退回 / 待接单取回（按原分发来源） */
  sourceTag?:
    | 'compare_failed'
    | 'self_returned'
    | 'self_takeback'
    | 'assign_takeback'
    | 'report_takeback'
    | 'compare_takeback';
  /** 母销售单编号（拆单生成的子订单指向母销售单；详情页按母子 Tab 展示） */
  parentCode?: string;
  /** 报备命中列表（命中即自动转出，列表用于展示「报备分发」来源） */
  reportMatches?: ReportMatchInfo[];
  path?: 'self' | 'distribute';
  distributeMode?: DistributeMode;
  partnerId?: string;
  partnerName?: string;
  transferSource?: TransferSource;
  transferTime?: string;
  /** 转出后履约状态（合作商订单链） */
  partnerStatus?: PartnerOrderStatus;
  /** 结算是否按时（超时扣积分；纯质量标记，不承担"是否已结算"语义） */
  settleOnTime?: boolean;
  /** 订单级结算标记（P6：全部已妥投发货单结算 / 无发货单订单级结算后置位）——兼作「已收款」标记 */
  settled?: boolean;
  /** 已发起对账结算（已确收履约单 → 结算中） */
  settlementStarted?: boolean;
  /** 手工办结（已收款但未开票时，可手工将订单进度置为已办结） */
  closed?: boolean;
  /** 开票状态：未开票（缺省）/ 部分开票 / 已开票（前置条件：已确收） */
  invoiceStatus?: SalesInvoiceStatus;
  /** 自营以销定采信息（采购&发货时固化，缺口的采购去向） */
  selfPo?: SelfPurchase;
  /** 自营发货包裹（分仓发货 / 到货出库生成，按物流单号跟踪妥投） */
  selfShipments?: SelfShipment[];
  /** 销售履约时间线（分发后建立，记录五节点时间：来单/接单/发货/妥投/确收） */
  fulfillment?: FulfillmentTimeline;
  compare?: CompareSession;
  /** 处理轨迹 */
  history: { time: string; action: string; detail?: string }[];
}

/* ════════════════════════════════════════
 * 结算中心（客户对账单 / 客户钱包 / 合作商对账单）
 * 设计见 docs/销售单结算流程设计建议.md：
 * - 客户对账单＝应收一级单据（结算对象 + 账期，手工生成），支持部分开票、部分收款；
 *   履约单的收款 / 开票状态由对账单按明细行核销回写。
 * - 合作商对账单＝应付一级单据（合作商 + 账期），确认 → 收票 → 付款核销；
 *   付款核销完成才置采购单已结算，与客户回款互不依赖（购销背对背）。
 * ════════════════════════════════════════ */

/** 收款方式（钱包余额＝预付客户钱包核销） */
export type ReceiptMethod = 'bank' | 'wallet' | 'cash' | 'acceptance' | 'alipay' | 'wechat';

export const RECEIPT_METHOD_LABELS: Record<ReceiptMethod, string> = {
  bank: '银行转账', wallet: '钱包余额', cash: '现金', acceptance: '承兑汇票', alipay: '支付宝', wechat: '微信支付',
};

/** 客户对账单明细行：勾选的已确收履约单（经平台销售按销平台实价计入） */
export interface StatementLine {
  orderId: string;
  orderCode: string;
  amount: number;
}

/** 对账单发票记录（部分开票：多张发票累计覆盖对账金额） */
/** 收付款账户信息（户名 / 账号 / 开户行；银行转账收付款登记用，支持选择档案账户或新增回写档案） */
export interface BankAccountInfo {
  accountName: string;
  accountNo: string;
  bankName: string;
}

/** 发票文件（上传保存待查验；dataUrl 内存保存供查看 / 下载） */
export interface InvoiceFile {
  fileName: string;
  fileType: string;
  fileData: string;
  /** 是否自动识别预填（演示识别） */
  recognized?: boolean;
}

/** 淡茶半盏收付款银行账户（财务 · 余额管理维护；收付款登记下拉选择，新增回写本列表） */
export interface CompanyBankAccount {
  id: string;
  /** 账户名（如 工商银行基本户） */
  name: string;
  /** 账户类型（银行存款 / 现金 / 其他） */
  type: string;
  bankName: string;
  accountNo: string;
  balance?: number;
  status?: 'active' | 'frozen';
  recentTransactions?: { date: string; description: string; amount: number; type: 'in' | 'out' }[];
}

export interface StatementInvoice {
  id: string;
  invoiceNo: string;
  amount: number;
  date: string;
  remark?: string;
  /** 发票文件（上传自动识别并保存待查验） */
  file?: InvoiceFile;
}

/** 对账单收款记录（部分收款：多笔到账逐步核销；银行转账记录收付款双方账户） */
export interface StatementReceipt {
  id: string;
  amount: number;
  date: string;
  method: ReceiptMethod;
  remark?: string;
  /** 付款账户（客户，银行转账时登记；手填新增回写客户档案结算账户） */
  payerAccount?: BankAccountInfo;
  /** 收款账户（淡茶半盏，来自余额管理账户；手填新增回写余额管理） */
  receiverAccount?: BankAccountInfo;
}

/** 对账单退货冲减记录（未开票直接冲减；已开票开红字发票后在此登记） */
export interface StatementAdjustment {
  id: string;
  amount: number;
  date: string;
  reason: string;
  refCode?: string;
}

/* ═══════════════════════════════════════════════════════════
 * 结算中心（采销分离 · 两单制）：销售结算单（应收）与采购结算单（应付）
 * 对账与结算是同一张结算单的两个阶段；设计见 docs/销售单结算流程设计建议.md
 * ═══════════════════════════════════════════════════════════ */

/** 结算单状态：待确认 → 已确认 →（部分开票 / 部分收付）→ 已办结；有异议为分支状态 */
export type StatementStatus = 'pending' | 'confirmed' | 'disputed' | 'closed';

/** 销售结算单来源：淡茶发起对账 / 客户发起对账（客户提供对账单） */
export type StatementSource = 'dacha' | 'customer';

/** 销售结算单（应收结算一级单据，明细行 = 履约单） */
export interface SalesStatement {
  id: string;
  /** 结算单号 JSXSYYMMDDXXXX（如 JSXS-2611230001） */
  code: string;
  /** 来源：dacha=淡茶发起对账（先发结算单给客户）/ customer=客户发起对账（客户提供对账单） */
  source: StatementSource;
  /** 结算对象（直接销售＝客户本人；经平台销售＝平台客户） */
  settleTarget: string;
  /** 结算对象客户编号（优先按编号匹配，名称兜底） */
  customerCode?: string;
  customerType: string;
  /** 账期说明（默认账期仅作参考，手工生成时填写） */
  period: string;
  lines: StatementLine[];
  /** 结算金额（淡茶侧计入金额合计；净额 = Σ 明细行金额 − 退货冲减） */
  amount: number;
  /** 客户发起对账：客户对账单号（来源=customer 时填写） */
  customerStatementNo?: string;
  /** 客户发起对账：客户侧对账金额（来源=customer 时填写，与 amount 的差额即差异） */
  customerAmount?: number;
  adjustments: StatementAdjustment[];
  invoices: StatementInvoice[];
  receipts: StatementReceipt[];
  status: StatementStatus;
  /** 确认对账信息（确认人 / 时间） */
  confirmedBy?: string;
  confirmedAt?: string;
  disputeReason?: string;
  createdAt: string;
  createdBy?: string;
  closedAt?: string;
  /** 办结后退货提醒：已办结结算单发生退货时的待处理标记 */
  closedReturnNotice?: string;
  /** 操作记录（阶段显性化） */
  ops: { time: string; operator: string; action: string; detail?: string }[];
}

/** 客户预存余额流水 */
export interface WalletTxn {
  id: string;
  time: string;
  type: 'recharge' | 'consume' | 'refund';
  amount: number;
  balanceAfter: number;
  refCode?: string;
  note?: string;
}

/** 客户预存余额（客户维度预付账户：预付收款登记为余额，对账收款可选余额支付） */
export interface CustomerWallet {
  customerId: string;
  /** 关联客户编号（优先按编号匹配，名称兜底） */
  customerCode?: string;
  customerName: string;
  balance: number;
  txns: WalletTxn[];
}

/** 采购结算单明细行：纳入的采购单（amount = 已确认应付，已预付部分包含在内） */
export interface PurchaseStatementLine {
  poId: string;
  poCode: string;
  orderCode: string;
  amount: number;
}

/** 采购结算单调整行（退货冲减、异议修正；冲减为负数） */
export interface PurchaseStatementAdjustment {
  id: string;
  amount: number;
  reason: string;
  refCode?: string;
  date: string;
}

/** 采购结算单办结后退货：供货方退款待处理 / 已登记 */
export interface PurchaseRefundRecord {
  id: string;
  amount: number;
  refCode: string;
  /** 未登记供货方退款前为空 */
  receivedAt?: string;
}

/** 采购结算单进项发票记录（收票登记） */
export interface PurchaseIncomingInvoice {
  id: string;
  invoiceNo: string;
  amount: number;
  date: string;
  /** 发票文件（上传自动识别并保存待查验） */
  file?: InvoiceFile;
}

/** 采购结算单付款记录（付款核销；银行转账记录付收款双方账户） */
export interface PurchasePayment {
  id: string;
  amount: number;
  date: string;
  account?: string;
  remark?: string;
  /** 付款账户（淡茶半盏，来自余额管理账户；手填新增回写余额管理） */
  payerAccount?: BankAccountInfo;
  /** 收款账户（合作商，来自合作商档案结算账户；手填新增回写合作商档案） */
  payeeAccount?: BankAccountInfo;
  /** 付款方式：银行转账 / 承兑 / 现金 / 其他 */
  method?: string;
  /** 凭证附件名称（演示：记录上传文件名） */
  voucher?: string;
}

/** 采购预付款（直接挂采购单，不经结算单；到货确认应付时自动冲抵） */
export interface PurchasePrepayment {
  id: string;
  amount: number;
  date: string;
  method?: string;
  voucher?: string;
  operator?: string;
  remark?: string;
}

/** 付款方式：先款后货 / 货到付款 / 账期结算 */
export type PurchasePayMethod = 'prepay' | 'on_delivery' | 'credit';

/** 付款条件三要素（默认取合作商档案的结算方式，采购单上可改） */
export interface PurchasePaymentTerms {
  method: PurchasePayMethod;
  /** 预付比例（%），先款后货时有效 */
  prepaidRatio?: number;
  /** 账期天数，货到付款 / 账期结算时有效 */
  creditDays?: number;
  /** 次月几日前付款（月结、季结类），与账期天数二选一 */
  creditDayOfMonth?: number;
}

export const PURCHASE_PAY_METHOD_LABELS: Record<PurchasePayMethod, string> = {
  prepay: '先款后货',
  on_delivery: '货到付款',
  credit: '账期结算',
};

/** 采购结算单付款节点：prepaid=发货前（先款后货）/ after_receipt=签收后（月结等） */
export type PurchasePaymentStage = 'prepaid' | 'after_receipt';

/** 采购结算单（应付结算一级单据，明细行 = 采购单；按合作商 + 账期汇总） */
export interface PurchaseStatement {
  id: string;
  /** 结算单号 CGJS-YYMMDDXXXX（如 CGJS-2611250001） */
  code: string;
  supplierId: string;
  supplierName: string;
  /** 是否有合作商终端（false=品牌商等，对账确认一律由管理后台代确认） */
  hasTerminal: boolean;
  period: string;
  lines: PurchaseStatementLine[];
  /** 应付金额（= Σ 明细行采购金额） */
  amount: number;
  /** 付款节点：prepaid=发货前（先款后货）/ after_receipt=签收后 */
  paymentStage: PurchasePaymentStage;
  /** 旧字段：发货前应付金额（预付款已改为直接挂采购单，新结算单不再使用） */
  prepaidAmount?: number;
  invoices: PurchaseIncomingInvoice[];
  payments: PurchasePayment[];
  /** 调整行（退货冲减 / 异议修正，冲减为负数） */
  adjustments: PurchaseStatementAdjustment[];
  /** 已预付：纳入结算单的采购单在到货前已付的预付款，生成时自动带入 */
  carriedPrepaid: number;
  /** 付款到期日 = 确认日 + 账期 */
  dueDate?: string;
  /** 无票办结：已付款但未收票，勾选后办结并留痕 */
  noInvoiceClose?: { reason: string; operator: string; time: string };
  /** 办结后发生退货：供货方退款待处理 */
  refunds: PurchaseRefundRecord[];
  /** 办结后退货提醒 */
  closedReturnNotice?: string;
  status: 'pending' | 'confirmed' | 'disputed' | 'closed';
  /** 确认对账信息（确认人 / 时间；后台代确认时 operator 标注） */
  confirmedBy?: string;
  confirmedAt?: string;
  disputeReason?: string;
  createdAt: string;
  createdBy?: string;
  closedAt?: string;
  /** 操作记录（阶段显性化） */
  ops: { time: string; operator: string; action: string; detail?: string }[];
}

/** 结算净额 = 结算金额 + 调整行（冲减为负） */
export const purchaseNetOf = (s: PurchaseStatement): number => s.adjustments.reduce((acc, a) => acc + a.amount, s.amount);
export const purchaseInvoicedOf = (s: PurchaseStatement): number => s.invoices.reduce((acc, i) => acc + i.amount, 0);
export const purchasePaidOf = (s: PurchaseStatement): number => s.payments.reduce((acc, p) => acc + p.amount, 0);
/** 待付款 = 结算净额 − 已预付 − 本次结算已付 */
export const purchaseUnpaidOf = (s: PurchaseStatement): number => Math.max(0, purchaseNetOf(s) - s.carriedPrepaid - purchasePaidOf(s));

/** 订单流转设置 */
export interface FlowSettings {
  /** 比单报名时长（分钟） */
  compareMinutes: number;
  /** 比单评分权重（报价 / 积分） */
  compareWeights: { quote: number; score: number };
}

/* ════════════════════════════════════════
 * 合作商积分体系
 * ════════════════════════════════════════ */

/** 积分维度：基础(派生) / 经营(派生+台账) / 报备(派生+台账) / 推介(派生) / 营销(台账申报) / 处罚(台账) */
export type ScoreDimension = 'basic' | 'operation' | 'report' | 'referral' | 'marketing' | 'penalty';

/** 积分台账流水 */
export interface PartnerScoreEntry {
  id: string;
  supplierId: string;
  supplierName: string;
  dimension: ScoreDimension;
  /** 加分为正、扣分为负 */
  delta: number;
  reason: string;
  time: string;
  /** 关联订单 / 报备 / 推介编号 */
  refCode?: string;
  operator?: string;
}

/** 积分档位（期初分 + 履约率，比单评分用） */
export interface PartnerScoreBase {
  /** 期初分（历史累计快照） */
  base: number;
  /** 履约率（0-100，按期发货占比） */
  ontimeRate: number;
}

/** 积分汇总（六维明细 + 总分） */
export interface PartnerScoreSummary {
  supplierId: string;
  supplierName: string;
  /** 基础积分（注册/门店/主营品牌/报价商品，派生） */
  basic: number;
  /** 经营积分（结算单量 + 结算金额，派生） */
  operation: number;
  /** 报备积分（订单报备/转单接单/报备经营金额，派生） */
  report: number;
  /** 推介积分（茶培训 +0.1 / 茶活动 +0.5，派生） */
  referral: number;
  /** 申报积分（合作商主动申报评估给分，台账） */
  marketing: number;
  /** 处罚扣分（人工台账 + 发货延迟自动扣分，负值） */
  penalty: number;
  total: number;
  ontimeRate: number;
  /** 其中：发货延迟自动扣分（接单后第 4 天起每延迟 1 天扣 0.1，含于 penalty） */
  lateShipDeduction?: number;
}

/** 积分申报类型：客户拜访 / 活动组织 / 其他（入驻推介积分由「业务推介」入驻淡茶推介成功自动计入，不在申报类型中） */
export type MarketingClaimType = 'visit' | 'event' | 'other';

/** 积分申报（合作商主动发起，如客户线下拜访等活动，平台评估给分） */
export interface MarketingClaim {
  id: string;
  /** 申报编号（SB-0001 顺序生成） */
  code: string;
  supplierId: string;
  supplierName: string;
  /** 申报类型 */
  claimType: MarketingClaimType;
  /** 事项标题（如 客户线下拜访） */
  title: string;
  /** 事项描述 */
  description: string;
  /** 凭证图片（data URL，最多 5 张，非必输） */
  images?: string[];
  status: 'pending' | 'approved' | 'rejected';
  /** 评估给分（通过时） */
  score?: number;
  submitTime: string;
  reviewTime?: string;
  reviewer?: string;
  reviewNote?: string;
}

/* ═══════════════════════════════════════════════════════════
 * 采购订单实体（三单分离：XS 子单 → PO → 包裹）
 * 转派子单 1:1 自动生成直送 PO（Drop-Shipping，合作商直发客户）；
 * 自营子单经供应方案生成 0..N 张入库制 PO。
 * 包裹为物流信息唯一挂载点，三键关联 PO + 子单 + 母单。
 * ═══════════════════════════════════════════════════════════ */

/** PO 来源：转派自动 / 自营自动 / 手工 */
export type PurchaseDocSource = 'distribute' | 'self' | 'manual';

/** 采购类型：备货采购 / 以销定采 / 转派履约（《采购及仓储模块需求设计说明书》2.4） */
export type PurchaseDocType = 'stock' | 'sales' | 'transfer';

export const PURCHASE_DOC_TYPE_LABELS: Record<PurchaseDocType, string> = {
  stock: '备货采购',
  sales: '以销定采',
  transfer: '转派履约',
};

/**
 * 第三版采购业务类型（按货的去向）：
 * - inbound 入库采购：备货、以及以销定采中先入仓的部分
 * - direct 直发采购：以销定采中由供货方直发客户的部分
 * - transfer 转派采购：转派服务商履约
 */
export type PurchaseBusinessType = 'inbound' | 'direct' | 'transfer';

export const PURCHASE_BUSINESS_TYPE_LABELS: Record<PurchaseBusinessType, string> = {
  inbound: '入库采购',
  direct: '直发采购',
  transfer: '转派采购',
};

export const purchaseBusinessTypeOf = (doc: { type: PurchaseDocType; deliveryMode?: 'warehouse' | 'direct' }): PurchaseBusinessType =>
  doc.type === 'transfer' ? 'transfer' : doc.deliveryMode === 'direct' ? 'direct' : 'inbound';

/** 采购取价方式：报价 / 扣点 / 比单 / 手工输入 */
export type PurchasePriceMode = 'quote' | 'commission' | 'compare' | 'manual';

/** 配送方式：direct=直送客户（免入库）/ warehouse=入库制（到货入库再出库） */
export type PurchaseDeliveryMode = 'direct' | 'warehouse';

/** PO 状态：待确认（合作商接单）→ 已确认 → 部分发货 → 全部发货 → 已签收 → 已结算 */
export type PurchaseDocStatus = 'pending' | 'confirmed' | 'partial_shipped' | 'fully_shipped' | 'received' | 'delivered' | 'settled' | 'cancelled' | 'rejected';

/** PO 商品行（行级已发数量支持同一商品分 N 批发货） */
export interface PurchaseDocItem {
  productId: string;
  productName: string;
  spec: string;
  quantity: number;
  /** 累计已发数量（发货登记累加，包裹作废回退） */
  shippedQty: number;
  /** 采购口径单价（采购实价） */
  price: number;
  /** 取价方式：报价 / 扣点 / 比单 / 手工输入（随单固化） */
  priceMode?: PurchasePriceMode;
  /** 取价时的淡茶扣点快照（%）：扣点 / 比单方式有效 */
  dachaRate?: number;
  /** 采购报价（取价时的报价快照） */
  quotePrice?: number;
  /** 平台扣点快照（%） */
  platformRate?: number;
  /** 累计到货 / 实收数量 */
  arrivalQty?: number;
  /** 累计合格数量（入自有仓） */
  qualifiedQty?: number;
  /** 累计签收 / 寄存入库数量 */
  signedQty?: number;
  /** 累计已退数量 */
  returnedQty?: number;
  /** 申请采购数量（以销定采：实际采购数量可能因整箱进货大于该值） */
  requestedQty?: number;
  /** 箱规（下单时快照，如 10 盒/箱） */
  caseQty?: number;
  /** 尾货数量 = 实际采购数量 − 申请数量 */
  surplusQty?: number;
  /** 尾货去向（行级，第三版） */
  surplusDestination?: 'own_warehouse' | 'consign';
  surplusWarehouseId?: string;
  surplusWarehouseName?: string;
  /** 计划去向（下单时按行设置，发货登记可沿用） */
  destination?: PurchaseShipmentDestination;
  /** 计划收货仓（入自有仓 / 寄存合作仓） */
  warehouseId?: string;
  warehouseName?: string;
  /** 整箱采购：采购数量按箱规取整 */
  fullCase?: boolean;
  /** 计划分配（去向行）：合计 = 采购数量；计入需求合计不超过需求数量 */
  allocations?: PurchaseAllocation[];
}

/** 包裹 / 发货单（每次发货登记生成一条；物流信息唯一挂载点） */
export interface ShipmentPackage {
  id: string;
  packageNo: string;
  logisticsCompany: string;
  trackingNo: string;
  shippedAt: string;
  /** 本包裹发货商品与数量 */
  items: { productId: string; productName: string; qty: number }[];
  /** shipped=运输中 / delivered=妥投 / confirmed=已确收 / void=已作废（回退已发数量） */
  status: 'shipped' | 'delivered' | 'confirmed' | 'void';
  /** 结算标记（按发货单结算：部分发货单已结算 → 履约单部分结算） */
  settled?: boolean;
  operator?: string;
}

/** 自营子单供应方案行（ATP 净需求：库存直发 or 采购，行级多源供应商） */
export interface SupplyPlanLine {
  productId: string;
  productName: string;
  spec: string;
  orderQty: number;
  /** 可用库存（现存量） */
  stockQty: number;
  /** 净需求 = 订单数量 − 库存直发数量 */
  netQty: number;
  /** 库存直发数量（0 ~ min(orderQty, stockQty)） */
  stockUseQty: number;
  /** 采购数量 = orderQty − stockUseQty */
  purchaseQty: number;
  supplierId?: string;
  supplierName?: string;
}

/** 采购履约单（采购单按供货方拆出的履约单据） */
export interface PurchaseDoc {
  id: string;
  code: string;
  /** 所属采购单号（CG-YYMMDD####；履约单号 = 采购单号-LYnn） */
  parentCode?: string;
  source: PurchaseDocSource;
  /** 采购类型：备货采购 / 以销定采 / 转派履约 */
  type: PurchaseDocType;  /** 兼容字段：单据级默认交货方式（新逻辑以采购发货单去向为准） */
  deliveryMode: PurchaseDeliveryMode;
  /** 关联子销售订单 */
  childOrderId: string;
  childOrderCode: string;
  /** 关联母销售订单 */
  motherCode: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseDocItem[];
  /** 采购口径金额 */
  amount: number;
  /** 兼容字段：汇总状态（由三块状态派生） */
  status: PurchaseDocStatus;
  createTime: string;
  /** 兼容字段：包裹镜像（由采购发货单派生） */
  packages: ShipmentPackage[];
  remark?: string;

  /* ── 重塑新增 ── */
  confirmStatus?: PurchaseConfirmStatus;
  execStatus?: PurchaseExecStatus;
  settleStatus?: PurchaseSettleStatus;
  /** 采购发货单 */
  shipments?: PurchaseShipment[];
  /** 关联销售履约单 ID（转派履约 / 以销定采） */
  orderId?: string;
  /** 关联采购申请 ID */
  applicationId?: string;
  /** 付款节点：先款后货 / 入库或签收后付款 */
  paymentStage?: 'prepay' | 'after_receipt';
  /** 以销定采：多余数量去向（自有仓 / 寄存合作仓） */
  surplusDestination?: 'own_warehouse' | 'consign';
  /** 以销定采：多余数量收货仓 */
  surplusWarehouseId?: string;
  surplusWarehouseName?: string;
  /** 以销定采：申请数量合计（实际采购量超出部分即多余数量） */
  requestedAmount?: number;
  /** 已确认应付金额（扣除退货冲减） */
  payableAmount?: number;
  /** 付款条件三要素（采购单上可改） */
  paymentTerms?: PurchasePaymentTerms;
  /** 业务类型组合（由行去向派生）：同时含直发、入库、寄存 */
  businessTypes?: PurchaseBusinessType[];
  /** 预付款（直接挂采购单） */
  prepayments?: PurchasePrepayment[];
  /** 退款方案的采购退货累计冲减金额 */
  returnDeduction?: number;
  /** 已冲减过应付的退货单 */
  deductedReturns?: string[];
  /** 结算单调整后仍有的待处理退款（结算单已办结时挂在结算单上） */
  refundPending?: { amount: number; refCode: string }[];
  /** 处理记录 */
  history?: { time: string; action: string; detail?: string }[];
}

export const PURCHASE_DOC_STATUS_LABELS: Record<PurchaseDocStatus, string> = {
  pending: '待确认',
  confirmed: '已确认',
  partial_shipped: '部分发货',
  fully_shipped: '全部发货',
  received: '已入库',
  delivered: '已签收',
  settled: '已结算',
  cancelled: '已取消',
  rejected: '已拒绝',
};

export const PURCHASE_DOC_STATUS_TONES: Record<PurchaseDocStatus, { bg: string; color: string }> = {
  pending: { bg: '#FBF3E2', color: '#9A7A1C' },
  confirmed: { bg: '#EDF3FB', color: '#1D64B0' },
  partial_shipped: { bg: '#F3EFFA', color: '#7A5BA6' },
  fully_shipped: { bg: '#E0F2F1', color: '#00695C' },
  received: { bg: '#E8EAF6', color: '#3949AB' },
  delivered: { bg: '#E9F4EF', color: '#01795D' },
  settled: { bg: '#F0F2F0', color: '#67716B' },
  cancelled: { bg: '#F5F5F5', color: '#9E9E9E' },
  rejected: { bg: '#FDECEA', color: '#C62828' },
};

/* ═══════════════ 采购重塑：状态块 / 采购发货单 / 采购申请 / 采购退货 ═══════════════ */

/** 采购确认状态：待确认 → 已确认；分支：已拒绝 / 已取消（转派履约显示为待接单/已接单） */
export type PurchaseConfirmStatus = 'pending' | 'confirmed' | 'rejected' | 'cancelled';

/** 采购执行状态（由采购发货单汇总） */
export type PurchaseExecStatus = 'pending_ship' | 'partial_ship' | 'fully_ship' | 'completed';

/** 采购结算状态 */
export type PurchaseSettleStatus = 'none' | 'pending_prepay' | 'prepaid' | 'pending_reconcile' | 'reconciling' | 'settling' | 'settled';

/** 采购发货单去向：直发客户 / 入自有仓 / 入外部仓 / 寄存合作仓 */
export type PurchaseShipmentDestination = 'customer' | 'own_warehouse' | 'external_warehouse' | 'consign';

/** 采购单行的计划分配（采购单记计划，发货单记实际） */
export interface PurchaseAllocation {
  id: string;
  destination: PurchaseShipmentDestination;
  /** 入自有仓 / 入外部仓 / 寄存合作仓的收货仓 */
  warehouseId?: string;
  warehouseName?: string;
  qty: number;
  /** 入仓后发货数量（入自有仓 / 入外部仓 / 寄存合作仓）；直发客户的行发货数量即采购数量 */
  shipQty?: number;
  /** 是否计入需求（尾货不计入履约单的采购中） */
  counted: boolean;
  /** 寄存并代发：寄存入库确认后自动为履约单预留并生成出库单 */
  consignDropship?: boolean;
}

/** 采购发货单状态（按去向不同链路） */
export type PurchaseShipmentStatus =
  | 'in_transit'            // 入自有仓：在途
  | 'pending_consign'       // 寄存：待入库确认
  | 'pending_accept'        // 直发/寄存：待确收（交付确认）
  | 'accepted'              // 已确收（应付可确认）
  | 'void';                 // 已作废

export interface PurchaseShipmentItem {
  productId: string;
  productName: string;
  spec?: string;
  qty: number;
  batchNo?: string;
  productionDate?: string;
  /** 到货 / 实收数量 */
  arrivalQty?: number;
  qualifiedQty?: number;
  unqualifiedQty?: number;
  signedQty?: number;
  /** 对应的采购单计划分配行 */
  allocationId?: string;
  /** 是否计入需求（尾货为 false） */
  counted?: boolean;
  /** 不合格数量的处理方案 */
  rejectScheme?: 'replace' | 'refund';
}

/** 采购发货单：采购单下的一张发货单据，一次发货登记一条，去向可各不相同 */
export interface PurchaseShipment {
  id: string;
  code: string;
  docId: string;
  docCode: string;
  destination: PurchaseShipmentDestination;
  /** 入自有仓 / 寄存合作仓的收货仓 */
  warehouseId?: string;
  warehouseName?: string;
  /** 直发客户的收货信息 */
  receiverName?: string;
  receiverAddress?: string;
  items: PurchaseShipmentItem[];
  logisticsCompany?: string;
  trackingNo?: string;
  expectedArrival?: string;
  status: PurchaseShipmentStatus;
  /** 应付是否已确认，及确认金额 */
  payableConfirmed: boolean;
  payableAmount: number;
  /** 差异数量 / 说明 */
  diffQty?: number;
  diffNote?: string;
  /** 关联的销售履约单号（对外业务键统一为履约单号，不再生成销售发货单号） */
  salesFulfillmentCode?: string;
  /** 入库单号 */
  inboundCode?: string;
  createTime: string;
  operator?: string;
  /** 寄存并代发：入库确认后已自动生成出库单 */
  autoOutboundCode?: string;
  /** 差异待处理：收货不合格（换货 / 退款方案）尚未处理完 */
  rejectPendingQty?: number;
  rejectScheme?: 'replace' | 'refund';
}

/** 采购申请来源 */
export type PurchaseApplicationSource = 'manual' | 'warning' | 'shortage' | 'selfop';

/** 采购申请状态：待下单 / 部分转单 / 已转采购单 / 已取消 */
export type PurchaseApplicationStatus = 'pending' | 'partial' | 'ordered' | 'cancelled';

export interface PurchaseApplicationItem {
  productId: string;
  productName: string;
  spec?: string;
  qty: number;
  destination: PurchaseShipmentDestination;
  warehouseId?: string;
  warehouseName?: string;
}

/** 采购申请（暂不审批，采购员直接生成采购单） */
export interface PurchaseApplication {
  id: string;
  code: string;
  source: PurchaseApplicationSource;
  /** 采购场景：采购备货（stock）/ 以销定采（sales）；与采购类型（入库 / 直发 / 转派）正交 */
  kind: 'stock' | 'sales';
  /** 采购业务类型（入库采购 / 直发采购）：以销定采申请由自营给「是否允许直发」约束，最终类型在生成采购单时按商品确定 */
  purchaseType?: 'inbound' | 'direct';
  /** 自营以销定采：是否允许供货方直发客户（false = 只能入库采购）；备货申请无此约束 */
  allowDirect?: boolean;
  /** 预选供货方（以销定采不再指定供货方，由采购在生成采购单时决定；仅历史数据保留） */
  supplierId?: string;
  supplierName?: string;
  /** 以销定采关联的销售履约单 */
  orderId?: string;
  orderCode?: string;
  /** 当前待采购商品（分发后扣减剩余；全部分发后为空数组） */
  items: PurchaseApplicationItem[];
  /** 原始需求商品（分发后仍保留，用于采购单列表/详情展示商品明细与数量合计） */
  originalItems?: PurchaseApplicationItem[];
  expectedDate?: string;
  applicant: string;
  createTime: string;
  status: PurchaseApplicationStatus;
  remark?: string;
  /** 已生成的采购单号 */
  docCode?: string;
  /** 采购单被拒绝或取消后回到待下单，并标记「需重下」 */
  needRedo?: boolean;
}

/** 采购退货来源 */
export type PurchaseReturnSource = 'receive_reject' | 'manual' | 'sales_return';

/** 采购退货状态 */
export type PurchaseReturnStatus = 'pending' | 'confirmed' | 'pending_outbound' | 'returning' | 'pending_supplier' | 'done' | 'cancelled';

export interface PurchaseReturnItem {
  productId: string;
  productName: string;
  spec?: string;
  qty: number;
  price: number;
  amount: number;
}

/** 采购退货单（冲减应付） */
export interface PurchaseReturnDoc {
  id: string;
  code: string;
  source: PurchaseReturnSource;
  docId?: string;
  docCode?: string;
  shipmentId?: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseReturnItem[];
  amount: number;
  reason: string;
  scheme: 'refund' | 'replace';
  /** 寄存库存退货：货已在合作仓，不需要出库 */
  consign: boolean;
  status: PurchaseReturnStatus;
  createTime: string;
  remark?: string;
}

export const PURCHASE_CONFIRM_LABELS: Record<PurchaseConfirmStatus, string> = {
  pending: '待确认',
  confirmed: '已确认',
  rejected: '已拒绝',
  cancelled: '已取消',
};

export const PURCHASE_EXEC_LABELS: Record<PurchaseExecStatus, string> = {
  pending_ship: '待发货',
  partial_ship: '部分发货',
  fully_ship: '全部发货',
  completed: '已完成',
};

export const PURCHASE_SETTLE_LABELS: Record<PurchaseSettleStatus, string> = {
  none: '未结算',
  pending_prepay: '待预付',
  prepaid: '已预付',
  pending_reconcile: '待对账',
  reconciling: '对账中',
  settling: '结算中',
  settled: '已结算',
};

export const PURCHASE_SHIPMENT_STATUS_LABELS: Record<PurchaseShipmentStatus, string> = {
  in_transit: '在途',
  pending_consign: '待入库确认',
  pending_accept: '待确收',
  accepted: '已确收',
  void: '已作废',
};

export const PURCHASE_DESTINATION_LABELS: Record<PurchaseShipmentDestination, string> = {
  customer: '直发客户',
  own_warehouse: '入自有仓',
  external_warehouse: '入外部仓',
  consign: '寄存合作仓',
};

/* ═══════════════ 仓储：批次台账 / 出入库单据 / 预留 / 调拨 / 盘点 ═══════════════ */

/** 库存批次（商品 × 仓库 × 批次，记五个数） */
export interface StockBatch {
  id: string;
  productId: string;
  productName: string;
  spec?: string;
  warehouseId: string;
  warehouseName: string;
  batchNo: string;
  productionDate?: string;
  /** 入库时间（先进先出依据） */
  inboundTime: string;
  /** 实物数量 */
  qty: number;
  /** 预留数量 */
  reserved: number;
  /** 不可用数量 */
  unavailable: number;
  /** 在途数量 */
  inTransit: number;
  /** 批次成本（入库时采购实价） */
  cost: number;
  location?: string;
}

/** 库存流水业务类型 */
export type StockBizType =
  | '采购入库' | '寄存入库' | '退货入库' | '其他入库'
  | '销售出库' | '采购退货出库' | '其他出库' | '调拨出库' | '调拨入库' | '盘盈' | '盘亏';

/** 库存流水：每一笔变动和来源单据 */
export interface StockMovement {
  id: string;
  time: string;
  bizType: StockBizType;
  docCode: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productName: string;
  batchNo?: string;
  changeQty: number;
  afterQty: number;
  operator: string;
  remark?: string;
}

/** 预留记录（占用可用量） */
export interface ReservationRecord {
  id: string;
  orderId: string;
  orderCode: string;
  customerName?: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productName: string;
  qty: number;
  outboundId?: string;
  /** 预留锁定的批次（按先进先出锁定，仓管按批次拣货，也可改选） */
  batchId?: string;
  batchNo?: string;
  /** short = 本次短拣未发出的预留（随即释放） */
  status: 'active' | 'released' | 'done' | 'short';
  createTime: string;
}

/** 入库单（采购入库 / 寄存入库 / 退货入库 / 其他入库） */
export interface InboundDoc {
  id: string;
  code: string;
  type: 'purchase' | 'consign' | 'return' | 'other';
  sourceCode: string;
  warehouseId: string;
  warehouseName: string;
  items: {
    productId: string;
    productName: string;
    qty: number;
    qualifiedQty: number;
    unqualifiedQty: number;
    batchNo: string;
    productionDate?: string;
    cost: number;
    location?: string;
  }[];
  createTime: string;
  operator: string;
  remark?: string;
}

/** 出库单（销售出库 / 采购退货出库 / 其他出库） */
export interface OutboundDoc {
  id: string;
  code: string;
  type: 'sales' | 'purchase_return' | 'other';
  sourceCode: string;
  orderId?: string;
  orderCode?: string;
  customerName?: string;
  warehouseId: string;
  warehouseName: string;
  /** 合作仓寄存出库 */
  consign?: boolean;
  items: {
    productId: string;
    productName: string;
    qty: number;
    batchNo?: string;
    cost?: number;
    reason?: string;
  }[];
  logisticsCompany?: string;
  trackingNo?: string;
  status: 'pending' | 'done' | 'void';
  createTime: string;
  operator: string;
  /** 到货自动生成（待自营确认出库）：确认前仓库不能出库 */
  auto?: boolean;
  /** 短拣原因（实拣小于应拣时必填） */
  shortReason?: string;
  /** 作废原因 */
  voidReason?: string;
}

/** 调拨单 */
export interface TransferDoc {
  id: string;
  code: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  items: { productId: string; productName: string; qty: number; receivedQty?: number }[];
  status: 'pending' | 'in_transit' | 'done';
  createTime: string;
  receiveTime?: string;
}

/** 盘点单 */
export interface StocktakeDoc {
  id: string;
  code: string;
  warehouseId: string;
  warehouseName: string;
  items: { productId: string; productName: string; batchNo: string; bookQty: number; actualQty: number }[];
  status: 'counting' | 'pending_review' | 'done';
  createTime: string;
  operator?: string;
}

/** 其他出入库单 */
export interface OtherIoDoc {
  id: string;
  code: string;
  direction: 'in' | 'out';
  type: string;
  warehouseId: string;
  warehouseName: string;
  items: { productId: string; productName: string; qty: number; batchNo?: string; productionDate?: string; cost?: number }[];
  reason: string;
  status: 'pending' | 'done';
  createTime: string;
  operator?: string;
}

/** 销售发货单（直发 / 出库共用的发货物流记录） */
export interface SalesShipmentRecord {
  id: string;
  code: string;
  orderCode: string;
  purchaseShipmentCode?: string;
  outboundCode?: string;
  logisticsCompany: string;
  trackingNo: string;
  items: { productId: string; productName: string; qty: number }[];
  time: string;
  status: 'shipped' | 'delivered' | 'void';
}

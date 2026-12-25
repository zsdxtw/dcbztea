import { ModuleKey } from '../types';

/** 管理后台账号（「系统 → 用户管理」与登录校验共用同一份账号数据） */
export interface AdminAccount {
  username: string;
  name: string;
  role: string;
  department: string;
  phone: string;
  status: 'active' | 'inactive';
  /** 最近登录（登录成功后由 authApi 写入本地记录，列表展示时优先取本地记录） */
  lastLogin: string;
  /** 口令校验：加盐 SHA-256 摘要，不保存明文（演示账号口令均为 123456） */
  salt: string;
  passwordHash: string;
}

const ALL_MODULES: ModuleKey[] = Object.values(ModuleKey);

/** 角色 → 可访问模块；登录成功后写入会话，供后续权限判断使用（未列出的角色仅有工作台） */
const ROLE_MODULES: Record<string, ModuleKey[]> = {
  超级管理员: ALL_MODULES,
  部门经理: [ModuleKey.DASHBOARD, ModuleKey.SALES, ModuleKey.PURCHASE, ModuleKey.INVENTORY, ModuleKey.STATISTICS],
  仓库管理员: [ModuleKey.DASHBOARD, ModuleKey.INVENTORY],
  财务人员: [ModuleKey.DASHBOARD, ModuleKey.FINANCE],
  销售人员: [ModuleKey.DASHBOARD, ModuleKey.SALES, ModuleKey.CUSTOMER, ModuleKey.PARTNER],
  操作员: [ModuleKey.DASHBOARD, ModuleKey.PURCHASE, ModuleKey.INVENTORY, ModuleKey.SALES],
  质检人员: [ModuleKey.DASHBOARD, ModuleKey.PRODUCT, ModuleKey.INVENTORY],
};

export const modulesOfRole = (role: string): ModuleKey[] => ROLE_MODULES[role] ?? [ModuleKey.DASHBOARD];

export const ADMIN_ACCOUNTS: AdminAccount[] = [
  { username: 'admin', name: '系统管理员', role: '超级管理员', department: '信息部', phone: '138****8001', lastLogin: '2025-07-15 14:30', status: 'active', salt: 'dacha:admin', passwordHash: '01862484a32cbb71e96f2feee509bdc34755d151960191b878eb74f0e2c7913c' },
  { username: 'chenmgr', name: '陈经理', role: '部门经理', department: '管理层', phone: '139****5622', lastLogin: '2025-07-15 14:32', status: 'active', salt: 'dacha:chenmgr', passwordHash: 'bcb1d998ade31f25d243b3fdf1f608b3793e37bf4770432f0e2126b3013198cd' },
  { username: 'licg', name: '李仓管', role: '仓库管理员', department: '仓储部', phone: '136****3305', lastLogin: '2025-07-15 10:30', status: 'active', salt: 'dacha:licg', passwordHash: 'c796e1317f2bcf92e8e0f11592c94c285aba2eae0188e2b755239bee1a623738' },
  { username: 'zhangkj', name: '张会计', role: '财务人员', department: '财务部', phone: '137****4456', lastLogin: '2025-07-14 17:45', status: 'active', salt: 'dacha:zhangkj', passwordHash: '7a3d004ef205524d6563c83a41653ac5f3aa46cd20482d9cacf2fc34e9f0913f' },
  { username: 'wangxs', name: '王销售', role: '销售人员', department: '销售部', phone: '135****7789', lastLogin: '2025-07-14 16:20', status: 'active', salt: 'dacha:wangxs', passwordHash: 'b8de3d30f4e08ac0ef3a94fae7ac9fc038548a9183e198c608a87028eaadcf76' },
  { username: 'zhaocg', name: '赵仓管', role: '仓库管理员', department: '仓储部', phone: '133****8812', lastLogin: '2025-07-14 15:08', status: 'active', salt: 'dacha:zhaocg', passwordHash: '80f9243c2dd41d772ecf28fca0d31d7701e95313c00fd17537a30cbdc1834442' },
  { username: 'liuxs', name: '刘销售', role: '销售人员', department: '销售部', phone: '158****2256', lastLogin: '2025-07-14 13:15', status: 'active', salt: 'dacha:liuxs', passwordHash: '3ff1e3a1fd7fdcd1a0e903dfd42bb8ef2465af5412df3b4052d72d46a6d9d8a6' },
  { username: 'liug', name: '刘操作员', role: '操作员', department: '采购部', phone: '159****6634', lastLogin: '2025-07-14 14:55', status: 'active', salt: 'dacha:liug', passwordHash: '90777b69ddf2140baead07de5dd3e1601136487afc247bf986f32084f6ac8e14' },
  { username: 'lig', name: '李工', role: '质检人员', department: '品控部', phone: '186****9901', lastLogin: '2025-07-13 16:40', status: 'active', salt: 'dacha:lig', passwordHash: '9f4bd51afae2ce80ad91e5177a14bbaa03e9dd77be509d1a6f88c4847d485ba6' },
  { username: 'wangcg', name: '王仓管', role: '仓库管理员', department: '仓储部', phone: '187****1128', lastLogin: '2025-07-12 11:22', status: 'active', salt: 'dacha:wangcg', passwordHash: '1deb13320895701edb67db9dbbb29a6e6e3acd6ef067d610319e14d4876b1bb5' },
  { username: 'zhaoxs', name: '赵销售', role: '销售人员', department: '销售部', phone: '188****3356', lastLogin: '2025-07-11 09:30', status: 'inactive', salt: 'dacha:zhaoxs', passwordHash: 'e7327fc799cbcf9ab98e11f84b55642d61b912d4b32105fcab90ad6fe4d05d1e' },
  { username: 'liukj', name: '刘会计', role: '财务人员', department: '财务部', phone: '189****5578', lastLogin: '2025-07-10 15:20', status: 'active', salt: 'dacha:liukj', passwordHash: '0a2cea155196e7adcbd03964d093d940bd5e29ca876a84196cc5e9b0789f9789' },
];

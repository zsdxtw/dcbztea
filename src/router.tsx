import { createBrowserRouter, Navigate } from 'react-router-dom';
import { RequireAdmin } from './components/layout/ContentArea';

/* ── 页面组件 ── */
import DashboardOverview from './pages/dashboard/DashboardOverview';
import DashboardTodo from './pages/dashboard/DashboardTodo';
import DashboardShortcuts from './pages/dashboard/DashboardShortcuts';
import DashboardNotifications from './pages/dashboard/DashboardNotifications';
import DashboardOperationLog from './pages/dashboard/DashboardOperationLog';

import PurchaseOverview from './pages/purchase/PurchaseOverview';
import PurchaseOrders from './pages/purchase/PurchaseOrders';
import PurchasePricing from './pages/purchase/PurchasePricing';
import PurchaseDemand from './pages/purchase/PurchaseDemand';
import PurchaseOrderList from './pages/purchase/PurchaseOrderList';
import DirectDeliveryConfirm from './pages/purchase/DirectDeliveryConfirm';
import CooperationOverview from './pages/cooperation/CooperationOverview';
import CooperationPartners from './pages/cooperation/CooperationPartners';
import CooperationApprovals from './pages/cooperation/CooperationApprovals';
import PurchaseStoreOverview from './pages/purchase/PurchaseStoreOverview';
import CooperationStores from './pages/cooperation/CooperationStores';
import CooperationScores from './pages/cooperation/CooperationScores';
import CooperationNotices from './pages/cooperation/CooperationNotices';
import CooperationNewArrivals from './pages/cooperation/CooperationNewArrivals';
import ReferralManage from './pages/referral/ReferralManage';
import PurchaseReturn from './pages/purchase/PurchaseReturn';

import SalesOverview from './pages/sales/SalesOverview';
import SalesOrders from './pages/sales/SalesOrders';
import SalesOrderDetail from './pages/sales/SalesOrderDetail';
import OrderEntry from './pages/sales/OrderEntry';
import SalesOrderProcessing from './pages/sales/SalesOrderProcessing';
import SalesFulfillments from './pages/sales/SalesFulfillments';
import SalesSettlement from './pages/sales/SalesSettlement';
import SalesPricing from './pages/sales/SalesPricing';
import SalesDeductions from './pages/sales/SalesDeductions';
import SalesReconciliation from './pages/sales/SalesReconciliation';
import PurchaseReconciliation from './pages/purchase/PurchaseReconciliation';
import SalesCustomers from './pages/sales/SalesCustomers';
import SalesStores from './pages/sales/SalesStores';
import SalesReturn from './pages/sales/SalesReturn';
import SalesReports from './pages/sales/SalesReports';

import InventoryPurchaseInbound from './pages/inventory/InventoryPurchaseInbound';
import InventorySalesOutbound from './pages/inventory/InventorySalesOutbound';
import InventoryPurchaseReturnOutbound from './pages/inventory/InventoryPurchaseReturnOutbound';
import InventoryReturnInbound from './pages/inventory/InventoryReturnInbound';
import InventoryOtherIO from './pages/inventory/InventoryOtherIO';
import InventoryTransfer from './pages/inventory/InventoryTransfer';
import InventoryCheck from './pages/inventory/InventoryCheck';
import InventoryIORecord from './pages/inventory/InventoryIORecord';
import InventoryDetail from './pages/inventory/InventoryDetail';
import InventoryConsignStock from './pages/inventory/InventoryConsignStock';
import InventoryAlert from './pages/inventory/InventoryAlert';
import InventoryReservation from './pages/inventory/InventoryReservation';
import InventoryAlertSettings from './pages/inventory/InventoryAlertSettings';
import InventorySettings from './pages/inventory/InventorySettings';
import InventoryOverview from './pages/inventory/InventoryOverview';

import ProductOverview from './pages/product/ProductOverview';
import ProductTeaCategory from './pages/product/ProductTeaCategory';
import ProductTeaList from './pages/product/ProductTeaList';
import ProductManageTea from './pages/product/ProductManageTea';
import ProductManageTeaware from './pages/product/ProductManageTeaware';
import ProductManagePeripheral from './pages/product/ProductManagePeripheral';
import ProductManageOther from './pages/product/ProductManageOther';
import ProductTeaDetail from './pages/product/ProductTeaDetail';
import ProductCategory from './pages/product/ProductCategory';
import ProductBrand from './pages/product/ProductBrand';
import ProductBrandDetail from './pages/product/ProductBrandDetail';
import ProductPrice from './pages/product/ProductPrice';

import FinanceOverview from './pages/finance/FinanceOverview';
import FinancePurchasePayment from './pages/finance/FinancePurchasePayment';
import FinanceSalesCollection from './pages/finance/FinanceSalesCollection';
import FinanceOtherReceivable from './pages/finance/FinanceOtherReceivable';
import FinanceOtherPayable from './pages/finance/FinanceOtherPayable';
import FinanceInvoice from './pages/finance/FinanceInvoice';
import FinanceCost from './pages/finance/FinanceCost';
import FinanceExpense from './pages/finance/FinanceExpense';
import FinanceBalance from './pages/finance/FinanceBalance';
import FinanceReceivables from './pages/finance/FinanceReceivables';
import FinancePayables from './pages/finance/FinancePayables';
import FinanceProfit from './pages/finance/FinanceProfit';

import StatisticsSales from './pages/statistics/StatisticsSales';
import StatisticsBrandAnalysis from './pages/statistics/StatisticsBrandAnalysis';
import StatisticsPurchase from './pages/statistics/StatisticsPurchase';
import StatisticsInventory from './pages/statistics/StatisticsInventory';
import StatisticsFinance from './pages/statistics/StatisticsFinance';
import StatisticsTeaCategory from './pages/statistics/StatisticsTeaCategory';
import StatisticsYearOnYear from './pages/statistics/StatisticsYearOnYear';

import SettingsSystem from './pages/settings/SettingsSystem';
import SettingsRoles from './pages/settings/SettingsRoles';
import SettingsLogs from './pages/settings/SettingsLogs';
import SettingsAbout from './pages/settings/SettingsAbout';
import SettingsUserManagement from './pages/settings/SettingsUserManagement';
import SettingsDataBackup from './pages/settings/SettingsDataBackup';
import SettingsUnit from './pages/settings/SettingsUnit';

import PersonnelOrganization from './pages/personnel/PersonnelOrganization';
import PersonnelTeaProfessional from './pages/personnel/PersonnelTeaProfessional';
import PersonnelEmployee from './pages/personnel/PersonnelEmployee';

/* ── 管理后台登录页 ── */
import AdminLogin from './pages/login/AdminLogin';

/* ── 合作商终端（独立后台） ── */
import PartnerLogin from './pages/partner/PartnerLogin';
import PartnerRegister from './pages/partner/PartnerRegister';
import PartnerLayout from './pages/partner/PartnerLayout';
import PartnerDashboard from './pages/partner/PartnerDashboard';
import PartnerOrders from './pages/partner/PartnerOrders';
import PartnerSupplyOrders from './pages/partner/PartnerSupplyOrders';
import PartnerConsignInOut from './pages/partner/PartnerConsignInOut';
import PartnerReturns from './pages/partner/PartnerReturns';
import PartnerQuotes from './pages/partner/PartnerQuotes';
import PartnerReports from './pages/partner/PartnerReports';
import PartnerCustomers from './pages/partner/PartnerCustomers';
import PartnerReferrals from './pages/partner/PartnerReferrals';
import PartnerScores from './pages/partner/PartnerScores';
import PartnerSettlement from './pages/partner/PartnerSettlement';
import PartnerAccountPage from './pages/partner/PartnerAccountPage';
import PartnerProfile from './pages/partner/PartnerProfile';

/* ── 自营工作台（独立终端：沿用管理后台登录态） ── */
import SelfopLayout from './pages/selfop/SelfopLayout';
import SelfopLogin from './pages/selfop/SelfopLogin';
import SelfopDashboard from './pages/selfop/SelfopDashboard';
import SelfopOrders from './pages/selfop/SelfopOrders';
import SelfopReturns from './pages/selfop/SelfopReturns';
import SelfopLogistics from './pages/selfop/SelfopLogistics';
import SelfopPurchase from './pages/selfop/SelfopPurchase';
import SelfopStock from './pages/selfop/SelfopStock';
import SelfopAccount from './pages/selfop/SelfopAccount';

/* ── 客户终端（独立后台） ── */
import CustomerLogin from './pages/customer/CustomerLogin';
import CustomerLayout from './pages/customer/CustomerLayout';
import CustomerDashboard from './pages/customer/CustomerDashboard';
import CustomerProducts from './pages/customer/CustomerProducts';
import CustomerCart from './pages/customer/CustomerCart';
import CustomerOrders from './pages/customer/CustomerOrders';
import CustomerAccountPage from './pages/customer/CustomerAccountPage';

export const router = createBrowserRouter([
  { path: '/login', element: <AdminLogin /> },
  {
    path: '/',
    element: <RequireAdmin />,
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      /* ── 工作台 ── */
      { path: 'dashboard', element: <DashboardOverview /> },
      { path: 'dashboard/overview', element: <DashboardOverview /> },
      { path: 'dashboard/todo', element: <DashboardTodo /> },
      { path: 'dashboard/shortcuts', element: <DashboardShortcuts /> },
      { path: 'dashboard/dashboard-notifications', element: <DashboardNotifications /> },
      { path: 'dashboard/dashboard-operation-log', element: <DashboardOperationLog /> },
      /* ── 采购 ── */
      { path: 'purchase', element: <PurchaseOverview /> },
      { path: 'purchase/purchase-overview', element: <PurchaseOverview /> },
      { path: 'purchase/purchase-orders', element: <PurchaseOrders /> },
      { path: 'purchase/selfop-purchase', element: <Navigate to="/selfop/purchase" replace /> },
      { path: 'purchase/purchase-pricing', element: <Navigate to="/cooperation/cooperation-quotes" replace /> },
      { path: 'purchase/purchase-demand', element: <PurchaseDemand /> },
      { path: 'purchase/purchase-order-list', element: <PurchaseOrderList /> },
      { path: 'purchase/purchase-inbound', element: <Navigate to="/inventory/inventory-purchase-receipt" replace /> },
      { path: 'purchase/purchase-suppliers', element: <Navigate to="/cooperation/cooperation-partners" replace /> },
      { path: 'purchase/purchase-supplier-approvals', element: <Navigate to="/cooperation/cooperation-approvals" replace /> },
      { path: 'purchase/purchase-supplier-list', element: <Navigate to="/cooperation/cooperation-partners" replace /> },
      { path: 'purchase/purchase-partner-stores', element: <Navigate to="/cooperation/cooperation-stores" replace /> },
      { path: 'purchase/purchase-partner-scores', element: <Navigate to="/cooperation/cooperation-scores" replace /> },
      { path: 'purchase/partner-reports', element: <Navigate to="/cooperation/cooperation-reports" replace /> },
      /* ── 合作商一级菜单(cooperation 前缀路由) ── */
      { path: 'cooperation/cooperation-overview', element: <CooperationOverview /> },
      { path: 'cooperation/cooperation-partners', element: <CooperationPartners /> },
      { path: 'cooperation/cooperation-approvals', element: <CooperationApprovals /> },
      { path: 'cooperation/cooperation-stores', element: <CooperationStores /> },
      { path: 'cooperation/cooperation-scores', element: <CooperationScores /> },
      { path: 'cooperation/cooperation-quotes', element: <PurchasePricing /> },
      { path: 'cooperation/cooperation-reports', element: <SalesReports /> },
      { path: 'cooperation/cooperation-new-arrivals', element: <CooperationNewArrivals /> },
      { path: 'cooperation/cooperation-notices', element: <CooperationNotices /> },
      { path: 'cooperation/referral-manage', element: <ReferralManage /> },
      { path: 'cooperation', element: <Navigate to="/cooperation/cooperation-overview" replace /> },
      { path: 'purchase/purchase-store-overview', element: <PurchaseStoreOverview /> },
      { path: 'purchase/purchase-reconciliation', element: <Navigate to="/purchase/purchase-statements" replace /> },
      { path: 'purchase/direct-delivery-confirm', element: <DirectDeliveryConfirm /> },
      { path: 'purchase/purchase-return', element: <PurchaseReturn /> },
      { path: 'purchase/purchase-order-settlement', element: <Navigate to="/purchase/purchase-statements?view=po" replace /> },
      { path: 'purchase/purchase-statements', element: <PurchaseReconciliation /> },
      /* ── 销售 ── */
      { path: 'sales', element: <SalesOverview /> },
      { path: 'sales/sales-overview', element: <SalesOverview /> },
      { path: 'sales/sales-order-create', element: <Navigate to="/sales/order-entry" replace /> },
      { path: 'sales/order-entry', element: <OrderEntry /> },
      { path: 'sales/sales-order-processing', element: <SalesOrderProcessing /> },
      { path: 'sales/order-processing', element: <SalesOrderProcessing /> },
      /* 自营履约已移到独立的「自营工作台」：以下为旧地址跳转 */
      { path: 'sales/selfop-orders', element: <Navigate to="/selfop/orders" replace /> },
      { path: 'sales/selfop-purchase', element: <Navigate to="/selfop/purchase" replace /> },
      { path: 'sales/selfop-logistics', element: <Navigate to="/selfop/logistics" replace /> },
      { path: 'sales/selfop-returns', element: <Navigate to="/selfop/returns" replace /> },
      /* 销售履约单：原「履约单分发 / 履约单履约 / 履约单结算」三菜单合并为一页，旧地址统一跳转 */
      { path: 'sales/sales-fulfillment', element: <SalesFulfillments /> },
      { path: 'sales/order-distribute', element: <Navigate to="/sales/sales-fulfillment" replace /> },
      { path: 'sales/compare-manage', element: <Navigate to="/sales/sales-fulfillment?tab=比单中" replace /> },
      { path: 'sales/order-shipping', element: <Navigate to="/selfop/orders" replace /> },
      { path: 'sales/sales-settlement', element: <Navigate to="/sales/sales-fulfillment?tab=结算中" replace /> },
      { path: 'sales/sales-settlement-confirm', element: <SalesReconciliation /> },
      { path: 'sales/fulfillment-orders', element: <Navigate to="/sales/sales-fulfillment" replace /> },
      { path: 'sales/order-settlement', element: <Navigate to="/purchase/purchase-statements" replace /> },
      { path: 'sales/sales-orders', element: <SalesOrders /> },
      { path: 'sales/sales-orders/:rootCode', element: <SalesOrderDetail /> },
      { path: 'sales/sales-reports', element: <Navigate to="/cooperation/cooperation-reports" replace /> },
      { path: 'sales/sales-pricing', element: <Navigate to="/customers/customer-pricing" replace /> },
      { path: 'sales/sales-deductions', element: <Navigate to="/customers/customer-deductions" replace /> },
      { path: 'sales/sales-customers', element: <Navigate to="/customers/customer-list" replace /> },
      { path: 'sales/sales-customer-accounts', element: <Navigate to="/customers/customer-list" replace /> },
      { path: 'sales/sales-platforms', element: <Navigate to="/customers/customer-list" replace /> },
      /* ── 客户 ── */
      { path: 'customers', element: <SalesCustomers /> },
      { path: 'customers/customer-list', element: <SalesCustomers /> },
      { path: 'customers/customer-deductions', element: <SalesDeductions /> },
      { path: 'customers/customer-pricing', element: <SalesPricing /> },
      { path: 'sales/sales-reconciliation', element: <Navigate to="/sales/sales-settlement-confirm" replace /> },
      { path: 'sales/sales-return', element: <SalesReturn /> },
      /* ── 仓储 ── */
      { path: 'inventory', element: <InventoryOverview /> },
      { path: 'inventory/inventory-overview', element: <InventoryOverview /> },
      { path: 'inventory/inventory-detail', element: <InventoryDetail /> },
      { path: 'inventory/inventory-consign-stock', element: <InventoryConsignStock /> },
      { path: 'inventory/inventory-alert', element: <InventoryAlert /> },
      { path: 'inventory/inventory-reservation', element: <InventoryReservation /> },
      { path: 'inventory/inventory-purchase-receipt', element: <InventoryPurchaseInbound /> },
      { path: 'inventory/inventory-purchase-inbound', element: <Navigate to="/inventory/inventory-purchase-receipt" replace /> },
      { path: 'inventory/inventory-sales-outbound', element: <InventorySalesOutbound /> },
      { path: 'inventory/inventory-purchase-return-outbound', element: <InventoryPurchaseReturnOutbound /> },
      { path: 'inventory/inventory-return-inbound', element: <InventoryReturnInbound /> },
      { path: 'inventory/inventory-other-io', element: <InventoryOtherIO /> },
      { path: 'inventory/inventory-transfer', element: <InventoryTransfer /> },
      { path: 'inventory/inventory-check', element: <InventoryCheck /> },
      { path: 'inventory/inventory-io-record', element: <InventoryIORecord /> },
      { path: 'inventory/inventory-warehouse-settings', element: <InventorySettings /> },
      { path: 'inventory/inventory-alert-settings', element: <InventoryAlertSettings /> },
      /* ── 商品 ── */
      { path: 'product', element: <ProductOverview /> },
      { path: 'product/product-overview', element: <ProductOverview /> },
      { path: 'product/product-manage', element: <Navigate to="product-manage-tea" replace /> },
      { path: 'product/product-category', element: <ProductCategory /> },
      { path: 'product/product-manage-tea', element: <ProductManageTea /> },
      { path: 'product/product-manage-teaware', element: <ProductManageTeaware /> },
      { path: 'product/product-manage-peripheral', element: <ProductManagePeripheral /> },
      { path: 'product/product-manage-other', element: <ProductManageOther /> },
      { path: 'product/product-tea-detail/:id', element: <ProductTeaDetail /> },
      { path: 'product/product-tea-category', element: <ProductTeaCategory /> },
      { path: 'product/product-tea-seven', element: <ProductTeaCategory /> },
      { path: 'product/product-tea-list', element: <ProductTeaList /> },
      { path: 'product/product-brand', element: <ProductBrand /> },
      { path: 'product/product-brand/:id', element: <ProductBrandDetail /> },
      { path: 'product/product-price', element: <ProductPrice /> },
      { path: 'product/product-new-arrivals', element: <Navigate to="/cooperation/cooperation-new-arrivals" replace /> },
      /* ── 财务 ── */
      { path: 'finance', element: <FinanceOverview /> },
      { path: 'finance/finance-overview', element: <FinanceOverview /> },
      { path: 'finance/finance-ar', element: <FinanceReceivables /> },
      { path: 'finance/finance-ap', element: <FinancePayables /> },
      { path: 'finance/finance-purchase-payment', element: <FinancePurchasePayment /> },
      { path: 'finance/finance-sales-collection', element: <FinanceSalesCollection /> },
      { path: 'finance/finance-partner-settlement', element: <Navigate to="/purchase/purchase-statements" replace /> },
      { path: 'finance/finance-customer-reconciliation', element: <Navigate to="/sales/sales-settlement-confirm" replace /> },
      { path: 'finance/finance-supplier-reconciliation', element: <Navigate to="/purchase/purchase-statements" replace /> },
      { path: 'finance/finance-profit', element: <FinanceProfit /> },
      { path: 'finance/finance-other-receivable', element: <FinanceOtherReceivable /> },
      { path: 'finance/finance-other-payable', element: <FinanceOtherPayable /> },
      { path: 'finance/finance-invoice', element: <FinanceInvoice /> },
      { path: 'finance/finance-cost', element: <FinanceCost /> },
      { path: 'finance/finance-expense', element: <FinanceExpense /> },
      { path: 'finance/finance-balance', element: <FinanceBalance /> },
      /* ── 统计 ── */
      { path: 'statistics', element: <StatisticsSales /> },
      { path: 'statistics/statistics-sales', element: <StatisticsSales /> },
      { path: 'statistics/statistics-brand', element: <StatisticsBrandAnalysis /> },
      { path: 'statistics/statistics-purchase', element: <StatisticsPurchase /> },
      { path: 'statistics/statistics-inventory', element: <StatisticsInventory /> },
      { path: 'statistics/statistics-finance', element: <StatisticsFinance /> },
      { path: 'statistics/statistics-tea-category', element: <StatisticsTeaCategory /> },
      { path: 'statistics/statistics-year-on-year', element: <StatisticsYearOnYear /> },
      /* ── 系统 ── */
      { path: 'settings', element: <SettingsSystem /> },
      { path: 'settings/settings-system', element: <SettingsSystem /> },
      { path: 'settings/settings-roles', element: <SettingsRoles /> },
      { path: 'settings/settings-logs', element: <SettingsLogs /> },
      { path: 'settings/settings-about', element: <SettingsAbout /> },
      { path: 'settings/settings-user-management', element: <SettingsUserManagement /> },
      { path: 'settings/settings-data-backup', element: <SettingsDataBackup /> },
      { path: 'settings/settings-unit', element: <SettingsUnit /> },
      /* ── 人员 ── */
      { path: 'personnel', element: <PersonnelOrganization /> },
      { path: 'personnel/personnel-organization', element: <PersonnelOrganization /> },
      { path: 'personnel/personnel-employee', element: <PersonnelEmployee /> },
      { path: 'personnel/personnel-tea-professional', element: <PersonnelTeaProfessional /> },
      { path: 'personnel/personnel-streamer', element: <Navigate to="/personnel/personnel-tea-professional" replace /> },
      { path: 'personnel/personnel-stores', element: <SalesStores /> },
    ],
  },
  /* ── 合作商终端（独立布局：登录页 + 注册页 + 5 个一级菜单） ── */
  { path: '/partner/login', element: <PartnerLogin /> },
  { path: '/partner/register', element: <PartnerRegister /> },
  {
    path: '/partner',
    element: <PartnerLayout />,
    children: [
      { index: true, element: <Navigate to="/partner/dashboard" replace /> },
      { path: 'dashboard', element: <PartnerDashboard /> },
      { path: 'orders', element: <PartnerOrders /> },
      { path: 'supply-orders', element: <PartnerSupplyOrders /> },
      { path: 'consign', element: <PartnerConsignInOut /> },
      { path: 'returns', element: <PartnerReturns /> },
      { path: 'quotes', element: <PartnerQuotes /> },
      { path: 'reports', element: <PartnerReports /> },
      { path: 'customers', element: <PartnerCustomers /> },
      { path: 'referrals', element: <PartnerReferrals /> },
      { path: 'scores', element: <PartnerScores /> },
      { path: 'settlement', element: <PartnerSettlement /> },
      { path: 'account', element: <PartnerAccountPage /> },
      /* 设置菜单：合作商信息分区子页（仓库信息免审批直接保存）；门店信息为一级菜单 */
      { path: 'profile', element: <Navigate to="/partner/profile/basic" replace /> },
      { path: 'profile/basic', element: <PartnerProfile section="basic" /> },
      /* 联系信息已并入基本信息 */
      { path: 'profile/contact', element: <PartnerProfile section="contact" /> },
      { path: 'profile/warehouse', element: <PartnerProfile section="warehouse" /> },
      { path: 'profile/store', element: <PartnerProfile section="store" /> },
      { path: 'profile/qualification', element: <PartnerProfile section="qualification" /> },
      { path: 'profile/finance', element: <PartnerProfile section="finance" /> },
    ],
  },
  /* ── 自营工作台（独立终端：独立登录页直接登录，也可从管理后台右上角「工作台入口」单点进入） ── */
  { path: '/selfop/login', element: <SelfopLogin /> },
  {
    path: '/selfop',
    element: <SelfopLayout />,
    children: [
      { index: true, element: <Navigate to="/selfop/dashboard" replace /> },
      { path: 'dashboard', element: <SelfopDashboard /> },
      /* 订单处理 */
      { path: 'orders', element: <SelfopOrders /> },
      { path: 'logistics', element: <SelfopLogistics /> },
      /* 采购：进度 + 以销定采申请（可转采购单）+ 自营采购单执行全链路（只展示自营订单相关单据） */
      { path: 'purchase', element: <SelfopPurchase /> },
      /* 嵌入的后台列表页统一加工作台页面留白，列表以圆角卡片内嵌展示（与合作商工作台一致） */
      { path: 'demand', element: <div className="pk-page"><PurchaseDemand embedded salesOnly /></div> },
      { path: 'purchase-orders', element: <div className="pk-page"><PurchaseOrders embedded selfOnly /></div> },
      { path: 'purchase-inbound', element: <div className="pk-page"><InventoryPurchaseInbound embedded selfOnly /></div> },
      { path: 'direct-confirm', element: <div className="pk-page"><DirectDeliveryConfirm embedded selfOnly /></div> },
      { path: 'purchase-returns', element: <div className="pk-page"><PurchaseReturn embedded selfOnly /></div> },
      { path: 'purchase-return-outbound', element: <div className="pk-page"><InventoryPurchaseReturnOutbound embedded selfOnly /></div> },
      { path: 'purchase-settlement', element: <div className="pk-page"><PurchaseReconciliation embedded selfOnly /></div> },
      { path: 'purchase-payment', element: <div className="pk-page"><FinancePurchasePayment embedded selfOnly /></div> },
      { path: 'purchase-invoice', element: <div className="pk-page"><FinanceInvoice embedded selfOnly /></div> },
      /* 自营单的销售出库作业 */
      { path: 'outbound', element: <div className="pk-page"><InventorySalesOutbound embedded selfOnly /></div> },
      { path: 'returns', element: <SelfopReturns /> },
      /* 结算进度（只读） */
      { path: 'settlement', element: <div className="pk-page"><SalesSettlement embedded selfOnly /></div> },
      /* 库存查询（只读） */
      { path: 'stock', element: <SelfopStock /> },
      /* 设置 */
      { path: 'account', element: <SelfopAccount /> },
      { path: '*', element: <Navigate to="/selfop/dashboard" replace /> },
    ],
  },
  /* ── 客户终端（独立布局：登录页 + 工作台/商品/购物车/订单/账号） ── */
  { path: '/customer/login', element: <CustomerLogin /> },
  {
    path: '/customer',
    element: <CustomerLayout />,
    children: [
      { index: true, element: <Navigate to="/customer/dashboard" replace /> },
      { path: 'dashboard', element: <CustomerDashboard /> },
      { path: 'products', element: <CustomerProducts /> },
      { path: 'cart', element: <CustomerCart /> },
      { path: 'orders', element: <CustomerOrders /> },
      { path: 'account', element: <CustomerAccountPage /> },
    ],
  },
]);

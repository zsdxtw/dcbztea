import { ModuleKey, MenuItem, ModuleConfig } from '../types';

/* ── 顶栏 Tab 图标 ── */

export const DashboardTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><rect x="2" y="2" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="10" y="2" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="2" y="10" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="10" y="10" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/></svg>
);
export const PurchaseTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><path d="M3 5h12l-1.2 8H4.2L3 5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M7 5V3.5a2 2 0 014 0V5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
export const SalesTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><path d="M3 14l3-4 3 2 3-5 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
export const InventoryTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><rect x="3" y="5" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M3 9h12M7 5V3h4v2" stroke="currentColor" strokeWidth="1.3"/></svg>
);

export const CustomerTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><circle cx="7" cy="7" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M2 15a5 5 0 0110 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><path d="M12 5.5h4M12 8h3M12 10.5h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
export const PartnerTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><circle cx="6" cy="9" r="3.2" stroke="currentColor" strokeWidth="1.3"/><circle cx="12" cy="9" r="3.2" stroke="currentColor" strokeWidth="1.3"/><path d="M8 12.5l1-1 1 1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
export const ProductTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><path d="M9 2L3 5v8l6 3 6-3V5L9 2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M9 8l6-3M9 8v10M9 8L3 5" stroke="currentColor" strokeWidth="1.3"/></svg>
);
export const FinanceTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><rect x="2" y="4" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M5 8h2M5 11h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
export const StatisticsTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><rect x="3" y="9" width="3" height="6" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="7.5" y="5" width="3" height="10" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="12" y="3" width="3" height="12" rx="0.5" stroke="currentColor" strokeWidth="1.3"/></svg>
);
export const SettingsTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M9 1.5v2M9 14.5v2M1.5 9h2M14.5 9h2M3.7 3.7l1.4 1.4M12.9 12.9l1.4 1.4M3.7 14.3l1.4-1.4M12.9 5.1l1.4-1.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);

/* ── 侧边栏菜单图标 ── */

const OverviewIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M10 7v3l2 2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const TodoIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 7h6M7 10h6M7 13h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const ShortcutsIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="14" cy="14" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M4 4l5 5M9 4L4 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const OrdersIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="2" width="12" height="16" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 6h6M7 9h6M7 12h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const InboundIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="6" width="14" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 3v5M7 6l3-3 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const SuppliersIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="7" cy="7" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M2 16a5 5 0 0110 0M14 10h4M16 8v4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const SupplierApprovalIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="2.5" width="12" height="15" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7.5 9l1.8 1.8L13 7.5M7.5 13.5h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const SupplierListIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3.5" width="14" height="13" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M6.5 7.5h7M6.5 10.5h7M6.5 13.5h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const ReportMgmtIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="2" width="12" height="16" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 6h6M7 9h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><circle cx="13.2" cy="13.2" r="2.7" stroke="currentColor" strokeWidth="1.1"/><path d="M12.1 13.2l0.8 0.8 1.5-1.6" stroke="currentColor" strokeWidth="1.0" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const NewArrivalIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 3a5 5 0 015 5v3l1.6 2.4H3.4L5 11V8a5 5 0 015-5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M8 15a2 2 0 004 0" stroke="currentColor" strokeWidth="1.3"/><path d="M15.5 2.5v3M14 4h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);

const OutboundIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="6" width="14" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 13V8M7 10l3 3 3-3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const CustomersIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="7" cy="7" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M2 16a5 5 0 0110 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="15" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.2"/></svg>
);
const StoreIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M3 8l1.5-4h11L17 8M3 8v9h14V8M3 8h14" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M8 17v-5h4v5" stroke="currentColor" strokeWidth="1.3"/></svg>
);
const PlatformIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="6" width="14" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M7 6V4a1.5 1.5 0 011.5-1.5h3A1.5 1.5 0 0113 4v2" stroke="currentColor" strokeWidth="1.2"/><path d="M10 9.5v2M9 10.5h2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const StockIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="5" width="14" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M3 9h14M7 5V3h6v2" stroke="currentColor" strokeWidth="1.3"/></svg>
);
const CheckIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M7 10l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const WarehouseSettingsIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const ProductListIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="4" width="12" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M4 8h12M8 4v12" stroke="currentColor" strokeWidth="1.2"/></svg>
);
const CategoryIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M3 5h8M3 10h5M3 15h8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="14" cy="5" r="2.5" stroke="currentColor" strokeWidth="1.3"/><circle cx="11" cy="15" r="2.5" stroke="currentColor" strokeWidth="1.3"/></svg>
);
const NotificationIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 3a5 5 0 015 5v3l2 2H3l2-2V8a5 5 0 015-5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M8 15a2 2 0 004 0" stroke="currentColor" strokeWidth="1.3"/></svg>
);
const QualityIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 2L3 6v8l7 4 7-4V6L10 2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M7 10l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const QuotationIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="2" width="12" height="16" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 6h6M7 9h6M7 12h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><path d="M8 15l1 1 2-2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const TraceabilityIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M3 10h3M14 10h3M10 3v3M10 14v3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="10" cy="10" r="3" stroke="currentColor" strokeWidth="1.3"/><circle cx="3" cy="10" r="1.5" fill="currentColor"/><circle cx="17" cy="10" r="1.5" fill="currentColor"/></svg>
);
const GradeIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 2l2.5 5 5.5.8-4 3.9.9 5.5L10 14.7 5.1 17.2l.9-5.5-4-3.9L7.5 7z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/></svg>
);
const TeaCategoryAnalysisIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M10 3v7h7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="10" cy="10" r="3" stroke="currentColor" strokeWidth="1.0" strokeDasharray="2 2"/></svg>
);
const SpecsIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.3"/><rect x="11" y="3" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.3"/><rect x="3" y="11" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.3"/><rect x="11" y="11" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.3"/></svg>
);
const PriceIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 3v14M6 7h8M6 13h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="14" cy="13" r="3" stroke="currentColor" strokeWidth="1.3"/></svg>
);
const ReceivableIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M4 7l6-4 6 4v6l-6 4-6-4V7z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/></svg>
);
const RecordsIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 7h6M7 10h4M7 13h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const ReconciliationIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M5 7l2 2 3-3M5 13h6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const SalesAnalysisIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M3 15l4-5 3 2 4-6 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const BrandAnalysisIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 3l6 3.5v7L10 17l-6-3.5v-7L10 3z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.0"/></svg>
);
const PurchaseAnalysisIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="10" width="4" height="7" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="8" y="6" width="4" height="11" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="13" y="3" width="4" height="14" rx="0.5" stroke="currentColor" strokeWidth="1.3"/></svg>
);
const InventoryAnalysisIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M10 3v7h7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const FinanceReportIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 14V9M10 14V6M13 14V11" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const SystemSettingsIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const RolesIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="7" cy="7" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M2 16a5 5 0 0110 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><rect x="12" y="5" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.2"/></svg>
);
const LogsIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="2" width="12" height="16" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 6h6M7 9h6M7 12h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const AboutIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.3"/><path d="M10 7v1M10 10v4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const DashboardOverviewIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="11" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="3" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><rect x="11" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.3"/></svg>
);

/* ── 新增侧边栏菜单图标 ── */

const OperationLogIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 7h6M7 10h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><circle cx="14" cy="14" r="2.5" stroke="currentColor" strokeWidth="1.2"/><path d="M12.5 14l1 1 2-2" stroke="currentColor" strokeWidth="1.0" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const ReturnIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M4 8h9a3 3 0 010 6H9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><path d="M7 5L4 8l3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const PriceTrendIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M3 15l4-5 3 2 4-6 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><path d="M14 4h3v3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const PerformanceIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 2l2.5 5 5.5.8-4 3.9.9 5.5L10 14.7 5.1 17.2l.9-5.5-4-3.9L7.5 7z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M10 8v4M10 14v1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const LocationIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="5" width="14" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M3 9h14" stroke="currentColor" strokeWidth="1.3"/><rect x="5" y="11" width="3" height="3" rx="0.5" stroke="currentColor" strokeWidth="1.0"/><rect x="10" y="11" width="3" height="3" rx="0.5" stroke="currentColor" strokeWidth="1.0"/></svg>
);
const InboundRecordIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="6" width="14" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 3v5M7 6l3-3 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><circle cx="7" cy="13" r="1" fill="currentColor"/><circle cx="10" cy="13" r="1" fill="currentColor"/><circle cx="13" cy="13" r="1" fill="currentColor"/></svg>
);
const OutboundRecordIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="6" width="14" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 13V8M7 10l3-3 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><circle cx="7" cy="13" r="1" fill="currentColor"/><circle cx="13" cy="13" r="1" fill="currentColor"/></svg>
);
const AlertSettingsIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 3a5 5 0 015 5v3l2 2H3l2-2V8a5 5 0 015-5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M8 15a2 2 0 004 0" stroke="currentColor" strokeWidth="1.3"/><circle cx="10" cy="2" r="1" fill="currentColor"/></svg>
);
const ProductCategoryIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3"/><rect x="12" y="3" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3"/><rect x="3" y="12" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3"/><rect x="12" y="12" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3"/><path d="M8 5.5h4M8 14.5h4M5.5 8v4M14.5 8v4" stroke="currentColor" strokeWidth="1.0"/></svg>
);
const BrandIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M10 2L3 5v5c0 5 3.5 7.5 7 9 3.5-1.5 7-4 7-9V5L10 2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M7 10l2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const UnitIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="4" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M4 8h12" stroke="currentColor" strokeWidth="1.2"/><path d="M8 4v4" stroke="currentColor" strokeWidth="1.2"/><circle cx="12" cy="12" r="2" stroke="currentColor" strokeWidth="1.0"/></svg>
);
const CollectionIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 8h6M7 11h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><path d="M14 13l2 2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const PaymentIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 8h6M7 11h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><path d="M4 13l2 2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const ExpenseIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 7h6M7 10h4M7 13h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><path d="M13 12l2 2M15 12l-2 2" stroke="currentColor" strokeWidth="1.0" strokeLinecap="round"/></svg>
);
const InvoiceIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="4" y="2" width="12" height="16" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 6h6M7 9h6M7 12h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><path d="M8 15l1 1 2-2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const AccountIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="2" y="5" width="16" height="10" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M5 9h2M5 12h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><circle cx="14" cy="10" r="2" stroke="currentColor" strokeWidth="1.2"/></svg>
);
const YearOnYearIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><path d="M3 14l4-4 3 2 4-6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><path d="M3 16l4-4 3 2 4-6" stroke="currentColor" strokeWidth="1.0" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2 2"/><path d="M14 4h3v3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const UserManagementIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="7" cy="7" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M2 16a5 5 0 0110 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="15" cy="7" r="2.5" stroke="currentColor" strokeWidth="1.2"/><path d="M13 15a4 4 0 015 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const DataBackupIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.3"/><path d="M7 7h6M7 10h6M7 13h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><path d="M10 1v2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
);
const PersonnelTabIcon = () => (
  <svg viewBox="0 0 18 18" fill="none"><circle cx="6" cy="6" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M1 15a5 5 0 0110 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="14" cy="5" r="2.5" stroke="currentColor" strokeWidth="1.2"/><path d="M12 14a4 4 0 015 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const TeaProfessionalIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="7" r="4" stroke="currentColor" strokeWidth="1.3"/><path d="M3 18a7 7 0 0114 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><path d="M14 4l2-2M16 4l-2-2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
const OrgChartIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><rect x="8" y="2" width="4" height="4" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="2" y="13" width="4" height="4" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="8" y="13" width="4" height="4" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><rect x="14" y="13" width="4" height="4" rx="0.5" stroke="currentColor" strokeWidth="1.3"/><path d="M10 6v3M10 9H4v4M10 9h6v4" stroke="currentColor" strokeWidth="1.2"/></svg>
);
const EmployeeIcon = () => (
  <svg viewBox="0 0 20 20" fill="none"><circle cx="7" cy="6" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M1 17a6 6 0 0112 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><circle cx="15" cy="7" r="2.5" stroke="currentColor" strokeWidth="1.2"/><path d="M13 16a4 4 0 015 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
);
/* ── 模块配置 ── */

export const MODULE_CONFIGS: Record<ModuleKey, ModuleConfig> = {
  [ModuleKey.DASHBOARD]: {
    key: ModuleKey.DASHBOARD,
    label: '工作台',
    menus: [
      { key: 'overview', label: '首页概览', icon: <DashboardOverviewIcon /> },
      { key: 'todo', label: '待办事项', icon: <TodoIcon /> },
      { key: 'shortcuts', label: '快捷入口', icon: <ShortcutsIcon /> },
      { key: 'dashboard-notifications', label: '消息通知', icon: <NotificationIcon /> },
      { key: 'dashboard-operation-log', label: '操作日志', icon: <OperationLogIcon /> },
    ],
  },
  [ModuleKey.PURCHASE]: {
    key: ModuleKey.PURCHASE,
    label: '采购',
    menus: [
      { key: 'purchase-overview', label: '概览', icon: <OverviewIcon /> },
      { key: 'purchase-manage', label: '采购管理', icon: <OrdersIcon />, children: [
        { key: 'purchase-demand', label: '采购申请', icon: <PriceIcon /> },
        { key: 'purchase-orders', label: '采购订单', icon: <OrdersIcon /> },
        { key: 'purchase-return', label: '采购退货', icon: <ReturnIcon /> },
        { key: 'purchase-order-settlement', label: '采购单结算', icon: <ReconciliationIcon /> },
        { key: 'direct-delivery-confirm', label: '直发确认', icon: <OutboundIcon /> },
      ] },
      { key: 'purchase-statements', label: '采购结算', icon: <ReconciliationIcon /> },
    ],
  },
  [ModuleKey.INVENTORY]: {
    key: ModuleKey.INVENTORY,
    label: '仓储',
    menus: [
      { key: 'inventory-overview', label: '库存总览', icon: <StockIcon /> },
      { key: 'warehouse-io', label: '出入库作业', icon: <InboundIcon />, children: [
        { key: 'inventory-purchase-receipt', label: '采购收货', icon: <InboundIcon /> },
        { key: 'inventory-sales-outbound', label: '销售出库', icon: <OutboundIcon /> },
        { key: 'inventory-purchase-return-outbound', label: '采购退货出库', icon: <OutboundIcon /> },
        { key: 'inventory-return-inbound', label: '退货入库', icon: <InboundIcon /> },
        { key: 'inventory-other-io', label: '其他出入库', icon: <InboundRecordIcon /> },
      ] },
      { key: 'warehouse-inner', label: '库内作业', icon: <TraceabilityIcon />, children: [
        { key: 'inventory-transfer', label: '库存调拨', icon: <TraceabilityIcon /> },
        { key: 'inventory-check', label: '库存盘点', icon: <CheckIcon /> },
      ] },
      { key: 'warehouse-stock', label: '库存管理', icon: <StockIcon />, children: [
        { key: 'inventory-detail', label: '库存明细', icon: <StockIcon /> },
        { key: 'inventory-alert', label: '库存预警', icon: <NotificationIcon /> },
        { key: 'inventory-reservation', label: '库存预留', icon: <CheckIcon /> },
        { key: 'inventory-io-record', label: '库存流水', icon: <InboundRecordIcon /> },
      ] },
      { key: 'warehouse-settings', label: '仓储设置', icon: <WarehouseSettingsIcon />, children: [
        { key: 'inventory-warehouse-settings', label: '仓库档案', icon: <WarehouseSettingsIcon /> },
        { key: 'inventory-alert-settings', label: '库存规则', icon: <AlertSettingsIcon /> },
      ] },
    ],
  },
  [ModuleKey.PARTNER]: {
    key: ModuleKey.PARTNER,
    label: '合作商',
    menus: [
      { key: 'cooperation-overview', label: '合作商概览', icon: <OverviewIcon /> },
      { key: 'cooperation-partners', label: '合作商列表', icon: <SupplierListIcon /> },
      { key: 'cooperation-approvals', label: '注册审批', icon: <SupplierApprovalIcon /> },
      { key: 'cooperation-stores', label: '合作商门店', icon: <StoreIcon /> },
      { key: 'cooperation-scores', label: '合作商积分', icon: <SupplierApprovalIcon /> },
      { key: 'cooperation-quotes', label: '供货报价', icon: <PriceIcon /> },
      { key: 'cooperation-reports', label: '报备管理', icon: <ReportMgmtIcon /> },
      { key: 'cooperation-new-arrivals', label: '新品提醒', icon: <NewArrivalIcon /> },
      { key: 'referral-manage', label: '推介管理', icon: <ReportMgmtIcon /> },
      { key: 'cooperation-notices', label: '通知公告', icon: <NotificationIcon /> },
    ],
  },
  [ModuleKey.CUSTOMER]: {
    key: ModuleKey.CUSTOMER,
    label: '客户',
    menus: [
      { key: 'customer-list', label: '客户列表', icon: <CustomersIcon /> },
      { key: 'customer-deductions', label: '扣点设置', icon: <QuotationIcon /> },
      { key: 'customer-pricing', label: '报品报（调）价', icon: <QuotationIcon /> },
    ],
  },
  [ModuleKey.SALES]: {
    key: ModuleKey.SALES,
    label: '销售',
    menus: [
      { key: 'sales-overview', label: '销售概览', icon: <OverviewIcon /> },
      { key: 'sales-order-manage', label: '销售管理', icon: <OrdersIcon />, children: [
        { key: 'sales-order-processing', label: '销售单处理', icon: <TodoIcon /> },
        { key: 'sales-orders', label: '销售单列表', icon: <OrdersIcon /> },
        { key: 'order-distribute', label: '履约单分发', icon: <OrdersIcon /> },
        { key: 'sales-fulfillment', label: '履约单履约', icon: <InboundIcon /> },
        { key: 'sales-settlement', label: '履约单结算', icon: <ReconciliationIcon /> },
      ] },
      { key: 'selfop', label: '自营履约', icon: <InboundIcon />, children: [
        { key: 'selfop-orders', label: '自营订单', icon: <OrdersIcon /> },
        { key: 'selfop-purchase', label: '自营采购进度', icon: <OrdersIcon /> },
        { key: 'selfop-logistics', label: '自营物流', icon: <TraceabilityIcon /> },
        { key: 'selfop-returns', label: '自营退货', icon: <ReturnIcon /> },
      ] },
      { key: 'sales-settlement-confirm', label: '销售结算', icon: <ReconciliationIcon /> },
      { key: 'sales-return', label: '销售退货', icon: <ReturnIcon /> },
    ],
  },
  [ModuleKey.PRODUCT]: {
    key: ModuleKey.PRODUCT,
    label: '商品',
    menus: [
      { key: 'product-overview', label: '商品概览', icon: <OverviewIcon /> },
      { key: 'product-manage', label: '商品管理', icon: <ProductListIcon />, children: [
        { key: 'product-manage-tea', label: '茶叶', icon: <ProductListIcon /> },
        { key: 'product-manage-teaware', label: '茶具', icon: <ProductListIcon /> },
        { key: 'product-manage-peripheral', label: '茶周边', icon: <ProductListIcon /> },
        { key: 'product-manage-other', label: '其他', icon: <ProductListIcon /> },
      ] },
      { key: 'product-category', label: '分类管理', icon: <ProductCategoryIcon /> },
      { key: 'product-brand', label: '品牌管理', icon: <BrandIcon /> },
      { key: 'product-price', label: '价格管理', icon: <PriceIcon /> },
      { key: 'product-tea-category', label: '茶叶档案', icon: <CategoryIcon />, children: [
        { key: 'product-tea-seven', label: '六大茶类', icon: <CategoryIcon /> },
        { key: 'product-tea-list', label: '茶种大全', icon: <CategoryIcon /> },
      ] },
    ],
  },
  [ModuleKey.FINANCE]: {
    key: ModuleKey.FINANCE,
    label: '财务',
    menus: [
      { key: 'finance-overview', label: '财务概览', icon: <OverviewIcon /> },
      { key: 'finance-receivables', label: '应收应付', icon: <CollectionIcon />, children: [
        { key: 'finance-ar', label: '应收管理', icon: <ReceivableIcon /> },
        { key: 'finance-ap', label: '应付管理', icon: <PaymentIcon /> },
        { key: 'finance-other-receivable', label: '其他应收', icon: <ReceivableIcon /> },
        { key: 'finance-other-payable', label: '其他应付', icon: <ExpenseIcon /> },
      ] },
      { key: 'finance-reconciliation', label: '对账结算', icon: <ReconciliationIcon />, children: [
        { key: 'finance-sales-collection', label: '收款管理', icon: <CollectionIcon /> },
        { key: 'finance-purchase-payment', label: '付款管理', icon: <PaymentIcon /> },
        { key: 'finance-invoice', label: '发票管理', icon: <InvoiceIcon /> },
      ] },
      { key: 'finance-profit', label: '经营利润', icon: <FinanceReportIcon /> },
      { key: 'finance-other', label: '核算与其他', icon: <InvoiceIcon />, children: [
        { key: 'finance-cost', label: '成本核算', icon: <FinanceReportIcon /> },
        { key: 'finance-expense', label: '费用管理', icon: <ExpenseIcon /> },
        { key: 'finance-balance', label: '余额管理', icon: <AccountIcon /> },
      ] },
    ],
  },
  [ModuleKey.STATISTICS]: {
    key: ModuleKey.STATISTICS,
    label: '统计',
    menus: [
      { key: 'statistics-sales', label: '销售分析', icon: <SalesAnalysisIcon /> },
      { key: 'statistics-brand', label: '品牌分析', icon: <BrandAnalysisIcon /> },
      { key: 'statistics-purchase', label: '采购分析', icon: <PurchaseAnalysisIcon /> },
      { key: 'statistics-inventory', label: '库存分析', icon: <InventoryAnalysisIcon /> },
      { key: 'statistics-finance', label: '财务报表', icon: <FinanceReportIcon /> },
      { key: 'statistics-tea-category', label: '茶类分析', icon: <TeaCategoryAnalysisIcon /> },
      { key: 'statistics-year-on-year', label: '同比环比', icon: <YearOnYearIcon /> },
    ],
  },
  [ModuleKey.SETTINGS]: {
    key: ModuleKey.SETTINGS,
    label: '系统',
    menus: [
      { key: 'settings-system', label: '系统设置', icon: <SystemSettingsIcon /> },
      { key: 'settings-roles', label: '角色权限', icon: <RolesIcon /> },
      { key: 'settings-logs', label: '操作日志', icon: <LogsIcon /> },
      { key: 'settings-about', label: '关于', icon: <AboutIcon /> },
      { key: 'settings-user-management', label: '用户管理', icon: <UserManagementIcon /> },
      { key: 'settings-data-backup', label: '数据备份', icon: <DataBackupIcon /> },
      { key: 'settings-unit', label: '单位设置', icon: <UnitIcon /> },
    ],
  },
  [ModuleKey.PERSONNEL]: {
    key: ModuleKey.PERSONNEL,
    label: '人员',
    menus: [
      { key: 'personnel-organization', label: '组织架构', icon: <OrgChartIcon /> },
      { key: 'personnel-employee', label: '员工管理', icon: <EmployeeIcon /> },
      { key: 'personnel-tea-professional', label: '茶人管理', icon: <TeaProfessionalIcon /> },
      { key: 'personnel-stores', label: '门店管理', icon: <StoreIcon /> },
    ],
  },
};

/** 获取指定模块的菜单列表 */
export function getModuleMenus(key: ModuleKey): MenuItem[] {
  return MODULE_CONFIGS[key]?.menus ?? [];
}

/** 顶栏模块 Tab 列表（含图标组件）：工作台、采购、销售、合作商、财务、仓储、商品、人员、统计、系统 */
export const TOPNAV_TABS: Array<{ key: ModuleKey; label: string; icon: React.ReactNode }> = [
  { key: ModuleKey.DASHBOARD, label: '工作台', icon: <DashboardTabIcon /> },
  { key: ModuleKey.PURCHASE, label: '采购', icon: <PurchaseTabIcon /> },
  { key: ModuleKey.SALES, label: '销售', icon: <SalesTabIcon /> },
  { key: ModuleKey.PARTNER, label: '合作商', icon: <PartnerTabIcon /> },
  { key: ModuleKey.CUSTOMER, label: '客户', icon: <CustomerTabIcon /> },
  { key: ModuleKey.INVENTORY, label: '仓储', icon: <InventoryTabIcon /> },
  { key: ModuleKey.PRODUCT, label: '商品', icon: <ProductTabIcon /> },
  { key: ModuleKey.FINANCE, label: '财务', icon: <FinanceTabIcon /> },
  { key: ModuleKey.PERSONNEL, label: '人员', icon: <PersonnelTabIcon /> },
  { key: ModuleKey.STATISTICS, label: '统计', icon: <StatisticsTabIcon /> },
  { key: ModuleKey.SETTINGS, label: '系统', icon: <SettingsTabIcon /> },
];

/**
 * 模块路径解析:合作商一级菜单页面路由仍在 /purchase/* 下(避免与合作商终端 /partner 冲突),
 * 其余模块路径前缀 = /{moduleKey}。
 */
export const moduleBasePath = (module: ModuleKey): string =>
  module === ModuleKey.PARTNER ? '/cooperation'
    : module === ModuleKey.CUSTOMER ? '/customers'
      : `/${module}`;

/**
 * 菜单 key 前缀 → 路由前缀重写:
 * 仓储已成为独立一级菜单（ModuleKey.INVENTORY，基础路径 /inventory），
 * 保留 inventory-* 前缀重写以兼容站内旧链接。
 */
const MENU_PATH_PREFIX_OVERRIDES: Record<string, string> = {
  'inventory-': '/inventory',
};

/** 菜单项完整路径 */
export const moduleMenuPath = (module: ModuleKey, menuKey: string): string => {
  const override = Object.keys(MENU_PATH_PREFIX_OVERRIDES).find((prefix) => menuKey.startsWith(prefix));
  return override ? `${MENU_PATH_PREFIX_OVERRIDES[override]}/${menuKey}` : `${moduleBasePath(module)}/${menuKey}`;
};

/** 一级菜单落地页(首个菜单;分组菜单取其第一个子项) */
/** 按路由路径反查模块与子菜单（精确匹配菜单路径；参数路由/未知路径返回 null 不变更选中态） */
export function resolveMenuByPath(path: string): { module: ModuleKey; subMenu: string } | null {
  const clean = path.replace(/\/+$/, '') || '/';
  for (const m of Object.values(MODULE_CONFIGS)) {
    for (const menu of m.menus) {
      if (menu.children && menu.children.length > 0) {
        for (const child of menu.children) {
          if (moduleMenuPath(m.key, child.key) === clean) return { module: m.key, subMenu: child.key };
        }
      } else if (moduleMenuPath(m.key, menu.key) === clean) {
        return { module: m.key, subMenu: menu.key };
      }
    }
  }
  return null;
}

export const MODULE_HOME_PATH: Record<ModuleKey, string> = {
  [ModuleKey.DASHBOARD]: '/dashboard/overview',
  [ModuleKey.PURCHASE]: '/purchase/purchase-overview',
  [ModuleKey.INVENTORY]: '/inventory/inventory-overview',
  [ModuleKey.PARTNER]: '/cooperation/cooperation-overview',
  [ModuleKey.CUSTOMER]: '/customers/customer-list',
  [ModuleKey.SALES]: '/sales/sales-overview',
  [ModuleKey.PRODUCT]: '/product/product-overview',
  [ModuleKey.FINANCE]: '/finance/finance-overview',
  [ModuleKey.STATISTICS]: '/statistics/statistics-sales',
  [ModuleKey.PERSONNEL]: '/personnel/personnel-organization',
  [ModuleKey.SETTINGS]: '/settings/settings-system',
};


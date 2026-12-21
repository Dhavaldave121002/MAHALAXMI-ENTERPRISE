export type RecordValue = string | number | boolean | null | undefined;
export type ErpRecord = Record<string, RecordValue>;

export type ConnectionItem = {
  status: string;
  detail: string;
};

export type ConnectionStatus = Record<string, ConnectionItem>;

export type Bootstrap = {
  user: string;
  role: string;
  modules: string[];
  writableModules: string[];
  creatableModules: string[];
  updatableModules: string[];
  approvableModules: string[];
  uploadableModules: string[];
  schemas: Record<string, string[]>;
  requiredFields: Record<string, string[]>;
  connection: ConnectionStatus;
};

export type ProductCard = {
  id: string;
  name: string;
  sku: string;
  price: string | number;
  stock: string | number | null;
  status: string;
  imageFileId: string;
};

export type PlatformCount = {
  name: string;
  orders: number;
  pending: number;
  ready: number;
  dispatched: number;
  returns: number;
};

export type LowStockItem = {
  id: string;
  code: string;
  name: string;
  available: number;
  reorderLevel: number;
  unit: string;
};

export type MachineAlert = {
  id: string;
  code: string;
  name: string;
  reason: string;
  dueDate: string;
};

export type BusinessAlerts = {
  lowStockCount: number | null;
  lowStockItems: LowStockItem[];
  pendingOrdersCount: number | null;
  pendingDispatchCount: number | null;
  pendingProductionCount: number | null;
  activeBundlesCount: number | null;
  machineAlertsCount: number | null;
  machineAlerts: MachineAlert[];
  estimatedStockValue: number | null;
};

export type GstSummary = {
  month: string;
  taxableSales: number;
  outputGst: number;
  inputGst: number;
  netGstPayable: number;
  purchaseTotal: number;
  pendingPayables: number;
};

export type WorkerEarningsRow = {
  operatorName: string;
  pieces: number;
  entries: number;
  earned: number;
  unratedEntries: number;
  lastWorkDate: string;
};

export type WorkerEarningsReport = {
  startDate: string;
  endDate: string;
  entryCount: number;
  totalPieces: number;
  totalEarned: number;
  unratedEntries: number;
  pieceRatesConfigured: boolean;
  workers: WorkerEarningsRow[];
};

export type BundleLookupResult = {
  bundle: ErpRecord;
  productName: string;
  productSku: string;
  machineName: string;
  workerName: string;
};

export type DashboardSnapshot = {
  today: string;
  kpis: {
    totalOrders: number | null;
    totalProducts: number | null;
    todayProduction: number | null;
    totalInventory: number | null;
    settledReceipts: number | null;
    totalTeam: number | null;
    overdueTasks: number | null;
  };
  counts: Record<string, number | null>;
  products: ProductCard[] | null;
  platforms: PlatformCount[] | null;
  production: ProductionSummary | null;
  salesTargets?: SalesTargetSummary | null;
  alerts?: BusinessAlerts | null;
};

export type SalesTargetSummary = {
  month: string;
  configured: boolean;
  rows: SalesTargetRow[];
};

export type SalesTargetRow = {
  email: string;
  name: string;
  target: number;
  actual: number;
  achievement: number;
};

export type MonthlyAccountingRecord = {
  module: 'Finance' | 'Expenses';
  date: string;
  record: ErpRecord;
};

export type MonthlyAccountingPage = {
  records: MonthlyAccountingRecord[];
  total: number;
  offset: number;
  limit: number;
};

export type MonthlyProfitAndLoss = {
  month: string;
  recognizedOrders: number;
  itemizedOrders: number;
  unitemizedOrders: number;
  linesMissingCost: number;
  invalidLines: number;
  invalidExpenses: number;
  grossSales: number;
  discounts: number;
  refunds: number;
  taxesExcluded: number;
  netSales: number;
  costOfGoodsSold: number;
  grossProfit: number | null;
  platformFees: number;
  courierFees: number;
  otherExpenses: number;
  netProfit: number | null;
  isComplete: boolean;
};

export type ProductionSummaryItem = {
  id: string;
  name: string;
  target: number;
  actual: number;
  passed: number;
  rejected: number;
  gap: number;
  achievement: number;
};

export type ProductionSummary = {
  target: number;
  actual: number;
  passed: number;
  rejected: number;
  gap: number;
  achievement: number;
  machines: ProductionSummaryItem[];
  products: ProductionSummaryItem[];
  operators: ProductionSummaryItem[];
};

export type RecordPage = {
  records: ErpRecord[];
  offset: number;
  limit: number;
  total: number;
};

export type ReferenceOption = {
  id: string;
  label: string;
  secondary?: string;
  status?: string;
};

export type ModuleReferenceOptions = {
  fields: Record<string, ReferenceOption[]>;
  ordersByModule: Record<string, ReferenceOption[]>;
  itemsByType: Record<string, ReferenceOption[]>;
};

export type CuttingReport = {
  startDate: string;
  endDate: string;
  entryCount: number;
  productCount: number;
  totalsByUnit: Array<{ unit: string; quantity: number }>;
  products: Array<{
    productId: string;
    productSku: string;
    productName: string;
    imageFileId: string;
    unit: string;
    quantity: number;
    entries: number;
    lastCutDate: string;
  }>;
};

export type FileMetadata = {
  ID: string;
  Record_Module: string;
  Record_ID: string;
  File_ID: string;
  File_Name: string;
  MIME_Type: string;
  Media_Type: string;
  Drive_URL: string;
  Preview_URL: string;
  Purpose: string;
  Version_Number: string | number;
};

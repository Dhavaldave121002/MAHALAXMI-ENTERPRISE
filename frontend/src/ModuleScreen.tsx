import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarPlus,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileImage,
  FilePlus2,
  FileText,
  Filter,
  LoaderCircle,
  Mail,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Upload,
  Video,
  X,
  Trash2,
} from 'lucide-react';
import { callErp, fileToBase64, newIdempotencyKey, prepareFileForUpload } from './api';
import AuthorizedImagePreview from './AuthorizedImagePreview';
import { DELIVERY_PARTNERS } from './deliveryPartners';
import HelpGuide from './HelpGuide';
import { guideSteps, translate, type UiLanguage } from './i18n';
import type { Bootstrap, BundleLookupResult, CuttingReport, ErpRecord, FileMetadata, ModuleReferenceOptions, RecordPage, ReferenceOption, WorkerEarningsReport } from './types';

const ShopifyLivePanel = lazy(() => import('./AdminIntegrationsPanel').then((mod) => ({ default: mod.ShopifyLivePanel })));
const B2bLivePanel = lazy(() => import('./B2bLivePanel'));

const PAGE_SIZE = 25;
const MACHINE_OPERATION_OPTIONS = ['Production Machine', 'Stitching'];
const LEAD_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'NEW', label: 'New' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'NEXT_FOLLOWUP', label: 'Next Follow-up' },
  { value: 'QUALIFIED', label: 'Qualified' },
  { value: 'QUOTATION_SENT', label: 'Quotation Sent' },
  { value: 'NEGOTIATION', label: 'Negotiation' },
  { value: 'WON', label: 'Won' },
  { value: 'LOST', label: 'Lost' },
];
const CUSTOMER_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'NEXT_FOLLOWUP', label: 'Next Follow-up' },
  { value: 'REPEAT', label: 'Repeat Buyer' },
  { value: 'INACTIVE', label: 'Inactive' },
];
const EMAIL_SUPPORTED_MODULES = new Set([
  'Leads', 'Customers', 'Quotations', 'Sales_Orders', 'B2B_Orders',
  'D2C_Orders', 'Marketplace_Orders', 'Dispatch', 'Purchase_Orders',
]);
const MEETING_SUPPORTED_MODULES = new Set([
  'Leads', 'Customers', 'Quotations', 'Sales_Orders', 'B2B_Orders',
  'D2C_Orders', 'Marketplace_Orders', 'Purchase_Orders', 'Dispatch', 'Suppliers',
]);
const ORDER_MODULE_OPTIONS = ['D2C_Orders', 'Marketplace_Orders', 'B2B_Orders', 'Sales_Orders'];
const INVENTORY_ITEM_TYPES: InventoryItemType[] = ['PRODUCT', 'RAW_MATERIAL'];
const PRODUCT_PICKER_MODULES = new Set([
  'Product_Variants', 'Production_Entries', 'Cutting_Entries', 'Product_Listings',
  'Production_Bundles', 'Production_Batches', 'Production_Plans', 'Piece_Rates', 'QC_Inspections',
]);
const REFERENCE_ID_FIELDS = new Set([
  'Role_ID', 'Category_ID', 'Parent_Category_ID', 'Supplier_ID', 'PO_ID',
  'Production_Plan_ID', 'QC_Inspection_ID', 'Batch_ID', 'Bundle_ID',
  'Raw_Material_ID', 'Lead_ID', 'Employee_Record_ID', 'Operator_Employee_ID',
  'Worker_ID', 'Rework_Batch_ID', 'Machine_ID', 'Customer_ID',
  'Assigned_Employee_ID', 'Submitted_Employee_ID', 'Approver_Employee_ID',
  'Inspector_Employee_ID',
]);
const MARKETPLACE_PLATFORM_OPTIONS = [
  'Amazon', 'Flipkart', 'Meesho', 'Myntra', 'JioMart',
  'IndiaMART', 'Snapdeal', 'Shopsy', 'Walmart', 'Shopify',
];
type InventoryItemType = 'PRODUCT' | 'RAW_MATERIAL';
type InventoryItemOption = { id: string; code: string; name: string; imageFileId?: string };
type ProductCategoryOption = { id: string; name: string; status: string; imageFileId: string };
type ProductOption = { id: string; name: string; sku: string; status: string; imageFileId: string };
type FileMetadataPage = { records: FileMetadata[]; offset: number; limit: number; total: number };
type SalesOrderItemOptions = {
  orderModules: string[];
  orders: Array<{ id: string; module: string; number: string; date: string; status: string }>;
  products: Array<{ id: string; sku: string; name: string; imageFileId?: string }>;
};
const SERVER_FIELDS = new Set([
  'ID', 'Created_At', 'Updated_At', 'Employee_ID', 'File_ID', 'Folder_ID', 'File_Metadata_ID',
  'Drive_URL', 'Preview_URL', 'Size_Bytes', 'MIME_Type', 'Media_Type', 'Folder_Name',
  'Version_Number', 'Supersedes_Metadata_ID', 'Last_Transaction_ID', 'Unit_Cost_Price',
]);

type Props = {
  moduleName: string;
  initialSearch?: string;
  accessToken: string;
  bootstrap: Bootstrap;
  language: UiLanguage;
  onBack: () => void;
};

type SaveInput = {
  record: ErpRecord;
  files: File[];
  purpose: string;
  keepOpen?: boolean;
};

export default function ModuleScreen({ moduleName, initialSearch = '', accessToken, bootstrap, language, onBack }: Props) {
  const cacheScope = `${bootstrap.user}:${bootstrap.role}`;
  const [page, setPage] = useState(0);
  const [searchText, setSearchText] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(() => initialSearch.trim());
  const [categoryFilter, setCategoryFilter] = useState('');
  const [editing, setEditing] = useState<ErpRecord | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [showUserProvisionEditor, setShowUserProvisionEditor] = useState(false);
  const [showMovement, setShowMovement] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [filesFor, setFilesFor] = useState<ErpRecord | null>(null);
  const [emailFor, setEmailFor] = useState<ErpRecord | null>(null);
  const [meetingFor, setMeetingFor] = useState<ErpRecord | null>(null);
  const [viewing, setViewing] = useState<ErpRecord | null>(null);
  const [reportStartDate, setReportStartDate] = useState(getCurrentMonthStart);
  const [reportEndDate, setReportEndDate] = useState(getLocalDateString);
  const [exportingAll, setExportingAll] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const queryClient = useQueryClient();

  const schema = bootstrap.schemas[moduleName] || [];
  const required = (bootstrap.requiredFields[moduleName] || [])
    .filter((field) => !(moduleName === 'Products' && ['Cost_Price', 'SKU'].includes(field))
      && !(moduleName === 'Production_Bundles' && ['Bundle_Code', 'Idempotency_Key'].includes(field)));
  const isCuttingModule = moduleName === 'Cutting_Entries';
  const isProductionEntriesModule = moduleName === 'Production_Entries';
  const isBundlesModule = moduleName === 'Production_Bundles';
  const showShopifyPlatformPanel = bootstrap.role === 'ADMIN' && (
    (moduleName === 'Marketplace_Orders' && debouncedSearch.toLowerCase().includes('shopify'))
    || (moduleName === 'Product_Listings' && (!debouncedSearch || debouncedSearch.toLowerCase().includes('shopify')))
  );
  const showB2bPlatformPanel = bootstrap.role === 'ADMIN' && moduleName === 'B2B_Orders';
  const canWrite = bootstrap.writableModules.includes(moduleName);
  const canCreate = bootstrap.creatableModules.includes(moduleName);
  const canUpdate = bootstrap.updatableModules.includes(moduleName);
  const canUpload = bootstrap.uploadableModules.includes(moduleName);
  const canMoveStock = bootstrap.writableModules.includes('Inventory_Transactions');
  const isLedger = moduleName === 'Inventory_Transactions';
  const isBalance = moduleName === 'Inventory';
  const isReadOnly = isLedger || moduleName === 'Audit_Logs';
  const offset = page * PAGE_SIZE;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchText.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    setSearchText(initialSearch);
    setDebouncedSearch(initialSearch.trim());
  }, [moduleName, initialSearch]);

  useEffect(() => {
    setCategoryFilter('');
  }, [moduleName]);

  useEffect(() => {
    setPage(0);
  }, [moduleName, debouncedSearch, categoryFilter]);

  useEffect(() => {
    if (!notice || notice.type === 'error') return;
    const timer = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const categoryOptionsQuery = useQuery({
    queryKey: ['product-category-options', `${bootstrap.user}:${bootstrap.role}`],
    queryFn: ({ signal }) => loadProductCategoryOptions(accessToken, signal),
    enabled: moduleName === 'Products',
    retry: false,
  });
  const categoryOptions = categoryOptionsQuery.data || [];
  const categoryNamesById = useMemo(() => new Map(categoryOptions.map((category) => [category.id, category.name])), [categoryOptions]);
  const cuttingReportQuery = useQuery({
    queryKey: ['cutting-report', `${bootstrap.user}:${bootstrap.role}`, reportStartDate, reportEndDate],
    queryFn: ({ signal }) => callErp<CuttingReport>(accessToken, 'getCuttingReport', [reportStartDate, reportEndDate], signal),
    enabled: isCuttingModule && Boolean(reportStartDate && reportEndDate && reportStartDate <= reportEndDate),
    retry: false,
  });
  const workerEarningsQuery = useQuery({
    queryKey: ['worker-earnings-report', cacheScope, reportStartDate, reportEndDate],
    queryFn: ({ signal }) => callErp<WorkerEarningsReport>(accessToken, 'getWorkerEarningsReport', [reportStartDate, reportEndDate], signal),
    enabled: isProductionEntriesModule && Boolean(reportStartDate && reportEndDate && reportStartDate <= reportEndDate),
    retry: false,
  });
  const productFilters = moduleName === 'Products' && categoryFilter ? { Category_ID: categoryFilter } : undefined;
  const hasLocalCategorySearch = moduleName === 'Products' && Boolean(categoryFilter && debouncedSearch);
  const categoryProductsQuery = useQuery({
    queryKey: ['products-by-category', `${bootstrap.user}:${bootstrap.role}`, categoryFilter],
    queryFn: ({ signal }) => loadProductRecordsForCategory(accessToken, categoryFilter, signal),
    enabled: hasLocalCategorySearch,
    staleTime: 30_000,
    retry: false,
  });
  const filteredCategoryProducts = useMemo(() => {
    const search = debouncedSearch.toLowerCase();
    return (categoryProductsQuery.data || []).filter((product) =>
      [product.Product_Name, product.SKU, product.Description]
        .some((value) => String(value ?? '').toLowerCase().includes(search)),
    );
  }, [categoryProductsQuery.data, debouncedSearch]);
  const recordsQuery = useQuery({
    queryKey: ['records', moduleName, debouncedSearch, categoryFilter, page],
    queryFn: ({ signal }) => {
      const options = { offset, limit: PAGE_SIZE, ...(productFilters ? { filters: productFilters } : {}) };
      return debouncedSearch
        ? callErp<RecordPage>(accessToken, 'searchRecords', [moduleName, debouncedSearch, options], signal)
        : callErp<RecordPage>(accessToken, 'listRecords', [moduleName, options], signal);
    },
    enabled: !hasLocalCategorySearch,
    placeholderData: (previous) => previous,
  });

  // Prefetch next page in background so clicking Next is instant
  useEffect(() => {
    if (hasLocalCategorySearch || !recordsQuery.data) return;
    const nextOffset = (page + 1) * PAGE_SIZE;
    if (nextOffset >= recordsQuery.data.total) return;
    const nextOptions = { offset: nextOffset, limit: PAGE_SIZE, ...(productFilters ? { filters: productFilters } : {}) };
    void queryClient.prefetchQuery({
      queryKey: ['records', moduleName, debouncedSearch, categoryFilter, page + 1],
      queryFn: ({ signal }) => debouncedSearch
        ? callErp<RecordPage>(accessToken, 'searchRecords', [moduleName, debouncedSearch, nextOptions], signal)
        : callErp<RecordPage>(accessToken, 'listRecords', [moduleName, nextOptions], signal),
      staleTime: 45_000,
    });
  }, [accessToken, categoryFilter, debouncedSearch, hasLocalCategorySearch, moduleName, page, productFilters, queryClient, recordsQuery.data]);
  const categoryImagesQuery = useQuery({
    queryKey: ['product-category-images', cacheScope],
    queryFn: ({ signal }) => loadCategoryImages(accessToken, signal),
    enabled: moduleName === 'Product_Categories',
    retry: false,
  });
  const categoryImagesById = useMemo(() => new Map<string, string>(
    (categoryImagesQuery.data || [])
      .filter((file) => String(file.Purpose || '').toLowerCase() === 'category' && file.Media_Type === 'IMAGE')
      .map((file) => [file.Record_ID, file.File_ID] as const)
      .filter(([, fileId]) => Boolean(fileId)),
  ), [categoryImagesQuery.data]);
  const records = hasLocalCategorySearch
    ? filteredCategoryProducts.slice(offset, offset + PAGE_SIZE)
    : recordsQuery.data?.records || [];
  const total = hasLocalCategorySearch ? filteredCategoryProducts.length : recordsQuery.data?.total || 0;
  const recordsPending = hasLocalCategorySearch ? categoryProductsQuery.isPending : recordsQuery.isPending;
  const recordsFetching = hasLocalCategorySearch ? categoryProductsQuery.isFetching : recordsQuery.isFetching;
  const recordsError = hasLocalCategorySearch ? categoryProductsQuery.error : recordsQuery.error;
  const recordsHasError = hasLocalCategorySearch ? categoryProductsQuery.isError : recordsQuery.isError;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const visibleStart = total ? offset + 1 : 0;
  const visibleEnd = Math.min(offset + records.length, total);
  const hasProductFilters = moduleName === 'Products' && Boolean(searchText.trim() || categoryFilter);

  const [editorResetKey, setEditorResetKey] = useState(0);
  const [stickyDefaults, setStickyDefaults] = useState<Record<string, string>>({});

  const saveMutation = useMutation({
    mutationFn: async (input: SaveInput) => {
      const files: File[] = [];
      for (const file of input.files) files.push(await prepareFileForUpload(file));
      const saved = await callErp<{ id: string; record: ErpRecord; action?: string }>(accessToken, 'saveRecord', [{
        sheetName: moduleName,
        record: input.record,
        ...(editing?.Updated_At ? { expectedUpdatedAt: String(editing.Updated_At) } : {}),
      }]);
      let uploaded = 0;
      let uploadFailure: string | undefined;
      for (const file of files) {
        try {
          const base64Data = await fileToBase64(file);
          await callErp(accessToken, 'uploadFile', [{
            recordModule: moduleName,
            recordId: saved.id,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            base64Data,
            purpose: input.purpose,
            idempotencyKey: newIdempotencyKey(),
          }]);
          uploaded += 1;
        } catch (error) {
          uploadFailure = `${file.name}: ${error instanceof Error ? error.message : 'Upload failed.'}`;
          break;
        }
      }
      return { ...saved, uploaded, uploadFailure, keepOpen: Boolean(input.keepOpen), submitted: input.record };
    },
    onSuccess: (result) => {
      // Update cached table pages immediately after server confirmation (0ms visual update)
      if (result.record && result.id) {
        const isUpdate = result.action === 'UPDATE' || Boolean(editing?.ID);
        queryClient.setQueriesData<RecordPage>({ queryKey: ['records', moduleName] }, (current) => {
          if (!current) return current;
          if (isUpdate) {
            return {
              ...current,
              records: current.records.map((row) => String(row.ID) === String(result.id) ? result.record : row),
            };
          }
          const alreadyPresent = current.records.some((row) => String(row.ID) === String(result.id));
          if (alreadyPresent) return current;
          return {
            ...current,
            total: current.total + 1,
            records: current.offset === 0
              ? [result.record, ...current.records].slice(0, current.limit)
              : current.records,
          };
        });
      }

      if (result.keepOpen && !editing?.ID) {
        const nextSticky: Record<string, string> = {};
        ['Entry_Date', 'Operator_Name', 'Department', 'Shift', 'Product_ID', 'Unit', 'Order_Module', 'Order_Date', 'Platform', 'Machine_ID', 'Batch_ID', 'Status']
          .forEach((field) => {
            const value = result.submitted[field];
            if (value !== undefined && value !== null && String(value) !== '') {
              nextSticky[field] = String(value);
            }
          });
        setStickyDefaults(nextSticky);
        setEditorResetKey((value) => value + 1);
      } else {
        setShowEditor(false);
        setEditing(null);
        setStickyDefaults({});
      }

      setNotice(result.uploadFailure
        ? { type: 'error', text: `${moduleName.replace(/_/g, ' ')} record saved, but an attachment failed to upload (${result.uploadFailure}). Edit the record to retry.` }
        : { type: 'success', text: `${moduleName.replace(/_/g, ' ')} record saved${result.uploaded ? `; ${result.uploaded} file(s) uploaded` : ''}${result.keepOpen && !editing?.ID ? ' — ready for next entry.' : '.'}` });

      // Refresh dependent queries in the background without blocking UI
      void invalidateModuleQueries(queryClient, moduleName);
      if (moduleName === 'Products') {
        void queryClient.invalidateQueries({ queryKey: ['products-by-category'] });
        void queryClient.invalidateQueries({ queryKey: ['production-product-options'] });
        void queryClient.invalidateQueries({ queryKey: ['inventory-item-options'] });
        void queryClient.invalidateQueries({ queryKey: ['sales-order-item-options'] });
        void queryClient.invalidateQueries({ queryKey: ['cutting-report'] });
      }
      if (moduleName === 'Product_Categories') {
        void queryClient.invalidateQueries({ queryKey: ['product-category-images'] });
        void queryClient.invalidateQueries({ queryKey: ['product-category-options'] });
      }
      if (moduleName === 'Cutting_Entries') {
        void queryClient.invalidateQueries({ queryKey: ['cutting-report'] });
      }
      if (moduleName === 'Production_Entries' || moduleName === 'Piece_Rates') {
        void queryClient.invalidateQueries({ queryKey: ['worker-earnings-report'] });
      }
      if (['Sales_Order_Items', 'D2C_Orders', 'Marketplace_Orders', 'B2B_Orders', 'Expenses', 'Purchase_Orders'].includes(moduleName)) {
        void queryClient.invalidateQueries({ queryKey: ['monthly-profit-and-loss'] });
        void queryClient.invalidateQueries({ queryKey: ['monthly-gst-summary'] });
      }
      if (moduleName === 'Finance' || moduleName === 'Expenses') {
        void queryClient.invalidateQueries({ queryKey: ['monthly-accounting'] });
      }
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : 'Record could not be saved.';
      const isOldProductCostValidation = moduleName === 'Products' && message === 'Cost_Price must be greater than zero.';
      setNotice({
        type: 'error',
        text: isOldProductCostValidation
          ? 'The Apps Script backend still requires product cost. Deploy the updated Apps Script, then retry.'
          : message,
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (record: ErpRecord) => callErp<{ id: string }>(accessToken, 'deleteRecord', [{
      sheetName: moduleName,
      recordId: String(record.ID),
    }]),
    onSuccess: (result) => {
      // Remove row from cached table immediately after server confirms deletion
      queryClient.setQueriesData<RecordPage>({ queryKey: ['records', moduleName] }, (current) => {
        if (!current) return current;
        const nextRecords = current.records.filter((row) => String(row.ID) !== String(result.id));
        if (nextRecords.length === current.records.length) return current;
        return { ...current, total: Math.max(0, current.total - 1), records: nextRecords };
      });
      setNotice({ type: 'success', text: 'Record deleted successfully.' });
      void invalidateModuleQueries(queryClient, moduleName);
      if (moduleName === 'Products') {
        void queryClient.invalidateQueries({ queryKey: ['products-by-category'] });
        void queryClient.invalidateQueries({ queryKey: ['production-product-options'] });
        void queryClient.invalidateQueries({ queryKey: ['inventory-item-options'] });
        void queryClient.invalidateQueries({ queryKey: ['sales-order-item-options'] });
      }
      if (moduleName === 'Product_Categories') {
        void queryClient.invalidateQueries({ queryKey: ['product-category-images'] });
        void queryClient.invalidateQueries({ queryKey: ['product-category-options'] });
      }
      if (moduleName === 'Cutting_Entries') {
        void queryClient.invalidateQueries({ queryKey: ['cutting-report'] });
      }
      if (moduleName === 'Production_Entries' || moduleName === 'Piece_Rates') {
        void queryClient.invalidateQueries({ queryKey: ['worker-earnings-report'] });
      }
      if (['Sales_Order_Items', 'D2C_Orders', 'Marketplace_Orders', 'B2B_Orders', 'Expenses', 'Purchase_Orders'].includes(moduleName)) {
        void queryClient.invalidateQueries({ queryKey: ['monthly-profit-and-loss'] });
        void queryClient.invalidateQueries({ queryKey: ['monthly-gst-summary'] });
      }
      if (moduleName === 'Finance' || moduleName === 'Expenses') {
        void queryClient.invalidateQueries({ queryKey: ['monthly-accounting'] });
      }
    },
    onError: (error) => setNotice({
      type: 'error',
      text: error instanceof Error ? error.message : 'Record could not be deleted.',
    }),
  });

  const createUserMutation = useMutation({
    mutationFn: (user: { email: string; roleId: string; employeeRecordId: string; password: string }) =>
      callErp(accessToken, 'createErpUser', [user.email, user.roleId, user.employeeRecordId, user.password]),
    onSuccess: async () => {
      setShowUserProvisionEditor(false);
      setNotice({ type: 'success', text: 'ERP user created. Share the temporary password privately.' });
      await invalidateModuleQueries(queryClient, moduleName);
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'ERP user could not be created.' }),
  });

  const movementMutation = useMutation({
    mutationFn: (movement: Record<string, string | number>) => callErp(accessToken, 'postInventoryMovement', [movement]),
    onSuccess: async () => {
      setShowMovement(false);
      setNotice({ type: 'success', text: 'Inventory movement posted to the central ledger.' });
      await Promise.all([
        invalidateModuleQueries(queryClient, moduleName),
        queryClient.invalidateQueries({ queryKey: ['records', 'Inventory'] }),
        queryClient.invalidateQueries({ queryKey: ['records', 'Inventory_Transactions'] }),
      ]);
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Inventory movement was rejected.' }),
  });

  const transferMutation = useMutation({
    mutationFn: async (transfer: {
      transferNumber: string;
      itemType: 'PRODUCT' | 'RAW_MATERIAL';
      itemId: string;
      fromLocation: string;
      toLocation: string;
      quantity: number;
    }) => {
      const idempotencyKey = newIdempotencyKey();
      const saved = await callErp<{ id: string }>(accessToken, 'saveRecord', [{
        sheetName: 'Stock_Transfers',
        record: {
          Transfer_Number: transfer.transferNumber,
          From_Location: transfer.fromLocation,
          To_Location: transfer.toLocation,
          Item_Type: transfer.itemType,
          Item_ID: transfer.itemId,
          Quantity: transfer.quantity,
          Status: 'PENDING',
          Idempotency_Key: idempotencyKey,
        },
      }]);
      try {
        await callErp(accessToken, 'postInventoryMovement', [{
          itemType: transfer.itemType,
          itemId: transfer.itemId,
          location: transfer.fromLocation,
          transactionType: 'TRANSFER_OUT',
          quantity: transfer.quantity,
          sourceModule: 'Stock_Transfers',
          sourceId: saved.id,
          idempotencyKey: newIdempotencyKey(),
        }]);
        await callErp(accessToken, 'postInventoryMovement', [{
          itemType: transfer.itemType,
          itemId: transfer.itemId,
          location: transfer.toLocation,
          transactionType: 'TRANSFER_IN',
          quantity: transfer.quantity,
          sourceModule: 'Stock_Transfers',
          sourceId: saved.id,
          idempotencyKey: newIdempotencyKey(),
        }]);
        await callErp(accessToken, 'saveRecord', [{
          sheetName: 'Stock_Transfers',
          record: { ID: saved.id, Status: 'COMPLETED' },
        }]);
        return saved.id;
      } catch (error) {
        await callErp(accessToken, 'saveRecord', [{
          sheetName: 'Stock_Transfers',
          record: { ID: saved.id, Status: 'FAILED' },
        }]).catch(() => undefined);
        throw error;
      }
    },
    onSuccess: async (transferId) => {
      setShowTransfer(false);
      setNotice({ type: 'success', text: `Stock transfer ${transferId} completed through the inventory ledger.` });
      await Promise.all([
        invalidateModuleQueries(queryClient, moduleName),
        queryClient.invalidateQueries({ queryKey: ['records', 'Inventory'] }),
        queryClient.invalidateQueries({ queryKey: ['records', 'Inventory_Transactions'] }),
      ]);
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Stock transfer was rejected.' }),
  });

  const releaseMutation = useMutation({
    mutationFn: (id: string) => callErp(accessToken, 'releaseQcStock', [id, 'RAW_PRODUCTION', newIdempotencyKey()]),
    onSuccess: async () => {
      setNotice({ type: 'success', text: 'QC-passed quantity was released to approved inventory.' });
      await Promise.all([
        invalidateModuleQueries(queryClient, moduleName),
        queryClient.invalidateQueries({ queryKey: ['records', 'Inventory'] }),
        queryClient.invalidateQueries({ queryKey: ['records', 'Inventory_Transactions'] }),
      ]);
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'QC stock release was rejected.' }),
  });

  const convertLeadMutation = useMutation({
    mutationFn: (leadId: string) => callErp<{ alreadyConverted: boolean; customerName: string; customerCode?: string }>(
      accessToken,
      'convertLeadToCustomer',
      [leadId],
    ),
    onSuccess: async (result) => {
      setNotice({
        type: 'success',
        text: result.alreadyConverted
          ? `${result.customerName} is already in Customers. Manage follow-ups from Customers.`
          : `Converted to Customer: ${result.customerName}${result.customerCode ? ` (${result.customerCode})` : ''}. Future follow-ups now live in Customers.`,
      });
      await Promise.all([
        invalidateModuleQueries(queryClient, 'Leads'),
        queryClient.invalidateQueries({ queryKey: ['records', 'Customers'] }),
        queryClient.invalidateQueries({ queryKey: ['lead-followup-reminders'] }),
      ]);
    },
    onError: (error) => setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Lead conversion failed.' }),
  });

  const canConvertLead = moduleName === 'Leads' && canUpdate && bootstrap.creatableModules.includes('Customers');

  const columns = useMemo(() => {
    const preferred = schema.filter((field) => !['Attributes_JSON', 'Old_Value_JSON', 'New_Value_JSON'].includes(field));
    return ['ID', ...preferred.slice(0, 5)];
  }, [schema]);

  function saveRecord(record: ErpRecord, files: File[], purpose: string, keepOpen = false) {
    saveMutation.mutate({ record, files, purpose, keepOpen });
  }

  function downloadCsv(exportRecords: ErpRecord[], filename: string) {
    const exportColumns = ['ID', ...schema.filter((field) => field !== 'ID')];
    const csvRows = [exportColumns, ...exportRecords.map((record) => exportColumns.map((field) => record[field] ?? ''))];
    const csv = csvRows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCurrentPage() {
    downloadCsv(records, `${moduleName.toLowerCase()}-page-${page + 1}.csv`);
  }

  async function exportAllRecords() {
    setExportingAll(true);
    try {
      const collected: ErpRecord[] = [];
      const limit = 200;
      const maxRows = 1000;
      if (hasLocalCategorySearch) {
        collected.push(...filteredCategoryProducts.slice(0, maxRows));
      } else {
        for (let currentOffset = 0; currentOffset < maxRows; currentOffset += limit) {
          const options = { offset: currentOffset, limit, ...(productFilters ? { filters: productFilters } : {}) };
          const pageResult = debouncedSearch
            ? await callErp<RecordPage>(accessToken, 'searchRecords', [moduleName, debouncedSearch, options])
            : await callErp<RecordPage>(accessToken, 'listRecords', [moduleName, options]);
          collected.push(...pageResult.records);
          if (collected.length >= pageResult.total || pageResult.records.length < limit) break;
        }
      }
      downloadCsv(collected, `${moduleName.toLowerCase()}-export-${getLocalDateString()}.csv`);
      setNotice({
        type: 'success',
        text: `Exported ${collected.length} record(s) to CSV${total > maxRows ? ` (capped at ${maxRows})` : ''}.`,
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error instanceof Error ? error.message : 'Export failed.',
      });
    } finally {
      setExportingAll(false);
    }
  }

  const showCreate = canCreate && !isReadOnly && !isBalance;
  const showMovementAction = (isBalance || isLedger) && canMoveStock;
  const showTransferAction = moduleName === 'Stock_Transfers' && canCreate && canMoveStock;
  const canDeleteRecord = canUpdate && !isReadOnly && !isBalance
    && !['Users', 'Roles', 'Permissions', 'Audit_Logs', 'Approvals', 'Inventory', 'Inventory_Transactions', 'Product_Images', 'File_Metadata'].includes(moduleName);
  const pageTitle = translate(language, moduleName.replace(/_/g, ' '));
  const searchPlaceholder = moduleName === 'Products'
    ? translate(language, 'Search products by name, SKU or description')
    : `${translate(language, 'Search')} ${pageTitle.toLowerCase()}…`;
  const paginationSummary = moduleName === 'Products'
    ? `${translate(language, 'Showing')} ${formatCount(visibleStart)}-${formatCount(visibleEnd)} ${translate(language, 'of')} ${formatCount(total)} ${translate(language, total === 1 ? 'product' : 'products')} · ${translate(language, 'Page')} ${Math.min(page + 1, pageCount)} ${translate(language, 'of')} ${pageCount}`
    : `${translate(language, 'Page')} ${Math.min(page + 1, pageCount)} ${translate(language, 'of')} ${pageCount} · ${PAGE_SIZE} ${translate(language, 'per page')}`;

  return (
    <section className="module-screen">
      <header className="page-heading">
        <div><p className="eyebrow">{translate(language, 'ERP RECORDS')}</p><h1>{pageTitle}</h1><p>{translate(language, 'Use search to find a record. Only allowed actions are available.')}</p></div>
        <div className="heading-actions">
          <button className="button secondary" onClick={onBack}><ArrowLeft size={14} /> {translate(language, 'Back')}</button>
          <button className="button secondary" onClick={exportCurrentPage} disabled={!records.length}><Download size={15} /> {translate(language, 'Export page')}</button>
          {total > records.length && <button className="button secondary" onClick={exportAllRecords} disabled={exportingAll || !total}><Download size={15} /> {translate(language, exportingAll ? 'Exporting…' : 'Export all')}</button>}
          {showMovementAction && <button className="button secondary" onClick={() => setShowMovement(true)}><BoxesIcon /> {translate(language, 'Post stock movement')}</button>}
          {showTransferAction && <button className="button secondary" onClick={() => setShowTransfer(true)}>{translate(language, 'Transfer stock')}</button>}
          {showCreate && <button className="button primary" onClick={() => {
            setEditing(null);
            if (moduleName === 'Users') setShowUserProvisionEditor(true);
            else setShowEditor(true);
          }}><Plus size={16} />{translate(language, moduleName === 'Users' ? 'Create user' : 'New record')}</button>}
        </div>
      </header>
      <HelpGuide language={language} steps={guideSteps(language, 'module')} />

      {isCuttingModule && (
        <section className="cutting-report" aria-label={translate(language, 'Cutting report')}>
          <div className="cutting-report-head">
            <div>
              <p className="eyebrow">{translate(language, 'CUTTING SUMMARY')}</p>
              <h2>{translate(language, 'Product-wise cutting report')}</h2>
            </div>
            <div className="cutting-report-controls">
              <label>
                <span>{translate(language, 'From')}</span>
                <input type="date" value={reportStartDate} max={reportEndDate || getLocalDateString()} onChange={(event) => setReportStartDate(event.target.value)} />
              </label>
              <label>
                <span>{translate(language, 'To')}</span>
                <input type="date" value={reportEndDate} min={reportStartDate || undefined} max={getLocalDateString()} onChange={(event) => setReportEndDate(event.target.value)} />
              </label>
              <button type="button" className="button secondary compact" onClick={() => { setReportStartDate(getLocalDateString()); setReportEndDate(getLocalDateString()); }}>
                {translate(language, 'Today')}
              </button>
            </div>
          </div>
          {cuttingReportQuery.isPending ? (
            <div className="table-state"><LoaderCircle className="spin-icon" size={18} /> {translate(language, 'Loading cutting report…')}</div>
          ) : cuttingReportQuery.isError ? (
            <div className="table-error compact-error"><span>{cuttingReportQuery.error instanceof Error ? translate(language, cuttingReportQuery.error.message) : translate(language, 'Cutting report could not be loaded.')}</span></div>
          ) : cuttingReportQuery.data ? (
            <>
              <div className="cutting-kpis">
                <article><b>{formatCount(cuttingReportQuery.data.entryCount)}</b><span>{translate(language, 'Cutting entries')}</span></article>
                <article><b>{formatCount(cuttingReportQuery.data.productCount)}</b><span>{translate(language, 'Products cut')}</span></article>
                {cuttingReportQuery.data.totalsByUnit.map((total) => (
                  <article key={total.unit}><b>{formatCount(total.quantity)} {total.unit}</b><span>{translate(language, 'Total cut')}</span></article>
                ))}
              </div>
              {cuttingReportQuery.data.products.length ? (
                <div className="cutting-product-table">
                  <table>
                    <thead><tr>
                      <th>{translate(language, 'Product')}</th>
                      <th>{translate(language, 'ERP SKU')}</th>
                      <th>{translate(language, 'Cut quantity')}</th>
                      <th>{translate(language, 'Entries')}</th>
                      <th>{translate(language, 'Last cut date')}</th>
                    </tr></thead>
                    <tbody>
                      {cuttingReportQuery.data.products.map((item) => (
                        <tr key={`${item.productId}-${item.unit}`}>
                          <td data-label={translate(language, 'Product')} className="cutting-product-cell">
                            <AuthorizedImagePreview
                              accessToken={accessToken}
                              cacheScope={cacheScope}
                              fileId={item.imageFileId}
                              alt={item.productName}
                              className="cutting-product-thumb"
                              fallback={<b>{item.productName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'P'}</b>}
                              language={language}
                            />
                            <b>{item.productName}</b>
                          </td>
                          <td data-label={translate(language, 'ERP SKU')}>{item.productSku || '—'}</td>
                          <td data-label={translate(language, 'Cut quantity')}><b>{formatCount(item.quantity)} {item.unit}</b></td>
                          <td data-label={translate(language, 'Entries')}>{formatCount(item.entries)}</td>
                          <td data-label={translate(language, 'Last cut date')}>{item.lastCutDate || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="cutting-empty">{translate(language, 'No cutting entries found for this date range.')}</div>
              )}
            </>
          ) : null}
        </section>
      )}

      {isBundlesModule && (
        <BundleScannerPanel
          accessToken={accessToken}
          language={language}
          onSelectBundle={(bundle) => setViewing(bundle)}
        />
      )}

      {showShopifyPlatformPanel && (
        <Suspense fallback={<div className="table-state">{translate(language, 'Loading live Shopify store…')}</div>}>
          <ShopifyLivePanel
            accessToken={accessToken}
            language={language}
            defaultTab={moduleName === 'Product_Listings' ? 'products' : 'orders'}
            canSyncOrders={bootstrap.creatableModules.includes('Marketplace_Orders')}
          />
        </Suspense>
      )}

      {showB2bPlatformPanel && (
        <Suspense fallback={<div className="table-state">{translate(language, 'Loading live Mahalaxmi B2B store…')}</div>}>
          <B2bLivePanel
            accessToken={accessToken}
            language={language}
            defaultTab="orders"
            canSyncOrders={bootstrap.creatableModules.includes('B2B_Orders')}
          />
        </Suspense>
      )}

      {isProductionEntriesModule && (
        <section className="cutting-report" aria-label={translate(language, 'Worker earnings report')}>
          <div className="cutting-report-head">
            <div>
              <p className="eyebrow">{translate(language, 'PIECE-RATE EARNINGS')}</p>
              <h2>{translate(language, 'Worker-wise production & earnings')}</h2>
            </div>
            <div className="cutting-report-controls">
              <label>
                <span>{translate(language, 'From')}</span>
                <input type="date" value={reportStartDate} max={reportEndDate || getLocalDateString()} onChange={(event) => setReportStartDate(event.target.value)} />
              </label>
              <label>
                <span>{translate(language, 'To')}</span>
                <input type="date" value={reportEndDate} min={reportStartDate || undefined} max={getLocalDateString()} onChange={(event) => setReportEndDate(event.target.value)} />
              </label>
              <button type="button" className="button secondary compact" onClick={() => { setReportStartDate(getLocalDateString()); setReportEndDate(getLocalDateString()); }}>
                {translate(language, 'Today')}
              </button>
            </div>
          </div>
          {workerEarningsQuery.isPending ? (
            <div className="table-state"><LoaderCircle className="spin-icon" size={18} /> {translate(language, 'Loading worker earnings…')}</div>
          ) : workerEarningsQuery.isError ? (
            <div className="table-error compact-error"><span>{workerEarningsQuery.error instanceof Error ? workerEarningsQuery.error.message : translate(language, 'Worker earnings report could not be loaded.')}</span></div>
          ) : workerEarningsQuery.data ? (
            <>
              <div className="cutting-kpis">
                <article><b>{formatCount(workerEarningsQuery.data.entryCount)}</b><span>{translate(language, 'Entries')}</span></article>
                <article><b>{formatCount(workerEarningsQuery.data.totalPieces)}</b><span>{translate(language, 'Total pieces')}</span></article>
                <article><b>₹{formatCount(workerEarningsQuery.data.totalEarned)}</b><span>{translate(language, 'Calculated earnings')}</span></article>
                <article><b>{formatCount(workerEarningsQuery.data.unratedEntries)}</b><span>{translate(language, 'Unrated entries')}</span></article>
              </div>
              {workerEarningsQuery.data.workers.length ? (
                <div className="cutting-product-table">
                  <table>
                    <thead><tr>
                      <th>{translate(language, 'Worker / Operator')}</th>
                      <th>{translate(language, 'Entries')}</th>
                      <th>{translate(language, 'Pieces')}</th>
                      <th>{translate(language, 'Earned (₹)')}</th>
                      <th>{translate(language, 'Unrated')}</th>
                      <th>{translate(language, 'Last work date')}</th>
                    </tr></thead>
                    <tbody>
                      {workerEarningsQuery.data.workers.map((worker) => (
                        <tr key={worker.operatorName}>
                          <td data-label="Worker / Operator"><b>{worker.operatorName}</b></td>
                          <td data-label="Entries">{formatCount(worker.entries)}</td>
                          <td data-label="Pieces">{formatCount(worker.pieces)}</td>
                          <td data-label="Earned (₹)"><b>₹{formatCount(worker.earned)}</b></td>
                          <td data-label="Unrated">{formatCount(worker.unratedEntries)}</td>
                          <td data-label="Last work date">{worker.lastWorkDate || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="cutting-empty">{translate(language, 'No production entries found for this date range.')}</div>
              )}
              {!workerEarningsQuery.data.pieceRatesConfigured && (
                <div className="workflow-banner" style={{ margin: '10px 12px' }}>
                  <span>{translate(language, 'Configure rates in the Piece Rates module and run setupDatabaseSheets() to automatically calculate karigar earnings.')}</span>
                </div>
              )}
            </>
          ) : null}
        </section>
      )}

      {notice && <div className={`inline-notice ${notice.type}`}><span>{translate(language, notice.text)}</span><button aria-label={translate(language, 'Dismiss')} onClick={() => setNotice(null)}><X size={14} /></button></div>}

      {(isBalance || isLedger) && (
        <div className="workflow-banner">
          <Check size={16} />
          <span>{translate(language, 'All stock changes use the central ledger. Sales reservations reduce available stock; dispatch consumes that order\'s reservation. Products must pass QC before release.')}</span>
        </div>
      )}

      <section className="table-panel">
        <div className={`table-toolbar${moduleName === 'Products' ? ' products-toolbar' : ''}`}>
          <label className="search-box"><Search size={16} /><input value={searchText} onChange={(event) => {
            setSearchText(event.target.value);
            setPage(0);
          }} placeholder={searchPlaceholder} aria-label={`${translate(language, 'Search')} ${pageTitle}`} /></label>
          {moduleName === 'Products' && <label className="product-category-filter">
            <Filter size={15} aria-hidden="true" />
            <select
              value={categoryFilter}
              onChange={(event) => {
                setCategoryFilter(event.target.value);
                setPage(0);
              }}
              aria-label={translate(language, 'Filter by category')}
              disabled={categoryOptionsQuery.isPending || categoryOptionsQuery.isError}
            >
              <option value="">{translate(language, categoryOptionsQuery.isPending ? 'Loading categories…' : categoryOptionsQuery.isError ? 'Categories unavailable' : 'All categories')}</option>
              {categoryOptions.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>}
          {hasProductFilters && <button className="button secondary compact clear-product-filters" onClick={() => {
            setSearchText('');
            setCategoryFilter('');
            setPage(0);
          }}>{translate(language, 'Clear filters')}</button>}
          <span className="table-meta">{recordsFetching
            ? translate(language, 'Refreshing…')
            : `${formatCount(total)} ${translate(language, moduleName === 'Products' ? total === 1 ? 'product' : 'products' : total === 1 ? 'record' : 'records')}`}</span>
        </div>
        {moduleName === 'Products' && categoryOptionsQuery.isError && <div className="table-error compact-error">
          <span>{translate(language, 'Categories could not be loaded.')}</span>
          <button className="button secondary compact" onClick={() => categoryOptionsQuery.refetch()}>{translate(language, 'Retry')}</button>
        </div>}
        {moduleName === 'Product_Categories' && categoryImagesQuery.isError && <div className="table-error compact-error">{translate(language, 'Category images could not be loaded.')}</div>}
        {recordsPending ? (
          moduleName === 'Products'
            ? <ProductTableSkeleton columns={columns} language={language} />
            : <div className="table-state"><LoaderCircle className="spin-icon" size={20} /> {translate(language, 'Loading authorized records…')}</div>
        ) : recordsHasError ? (
          <div className="table-error"><b>{translate(language, 'Records could not be loaded.')}</b><span>{recordsError instanceof Error ? translate(language, recordsError.message) : translate(language, 'Try again.')}</span><button className="button secondary" onClick={() => {
            if (hasLocalCategorySearch) void categoryProductsQuery.refetch();
            else void recordsQuery.refetch();
          }}>{translate(language, 'Retry')}</button></div>
        ) : records.length === 0 ? (
          <div className="table-empty"><FileText size={23} /><b>{translate(language, debouncedSearch || (moduleName === 'Products' && categoryFilter) ? 'No matching records.' : 'No records yet.')}</b><span>{translate(language, debouncedSearch || (moduleName === 'Products' && categoryFilter)
            ? categoryFilter && !debouncedSearch ? 'Try another category or clear filters.' : 'Try a different search term.'
            : moduleName === 'Users' && showCreate ? 'Create the first login-enabled ERP user.' : showCreate ? 'Create the first record for this module.' : 'No records are available for this module.')}</span></div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr>{columns.map((field) => <th key={field}>{translate(language, moduleName === 'Products' && field === 'Category_ID' ? 'Product category' : field.replace(/_/g, ' '))}</th>)}<th className="actions-heading">{translate(language, 'Actions')}</th></tr></thead>
              <tbody>
                {records.map((record) => <tr key={String(record.ID)}>
                  {columns.map((field) => <td key={field} data-label={translate(language, moduleName === 'Products' && field === 'Category_ID' ? 'Product category' : field.replace(/_/g, ' '))} className={field === 'ID' ? 'record-id' : ''}>
                    {moduleName === 'Product_Categories' && field === 'Category_Name' ? (
                      <span className="category-name-cell">
                        <AuthorizedImagePreview
                          accessToken={accessToken}
                          cacheScope={cacheScope}
                          fileId={categoryImagesById.get(String(record.ID)) || ''}
                          alt={`${String(record.Category_Name || 'Category')} category`}
                          className="category-image-thumb"
                          fallback={<FileImage size={16} aria-hidden="true" />}
                          language={language}
                        />
                        {formatCell(record[field])}
                      </span>
                    ) : moduleName === 'Products' && field === 'Category_ID'
                      ? categoryNamesById.get(String(record[field] || '')) || formatCell(record[field])
                      : formatCell(record[field])}
                  </td>)}
                  <td data-label={translate(language, 'Actions')} className="actions-cell">
                    <div className="row-actions">
                      <button className="table-action" onClick={() => setViewing(record)} title={translate(language, 'View record')}><Eye size={13} /><span>{translate(language, 'View')}</span></button>
                      {canUpdate && !isReadOnly && !isBalance && moduleName !== 'Approvals' && <button className="table-action" onClick={() => { setEditing(record); setShowEditor(true); }} title={translate(language, 'Edit record')}><Pencil size={13} /><span>{translate(language, 'Edit')}</span></button>}
                      {canDeleteRecord && <button
                        className="table-action danger"
                        onClick={() => {
                          if (window.confirm(translate(language, 'Delete this record? This cannot be undone.'))) {
                            deleteMutation.mutate(record);
                          }
                        }}
                        disabled={deleteMutation.isPending}
                        title={translate(language, 'Delete record')}
                      ><Trash2 size={13} /><span>{translate(language, 'Delete')}</span></button>}
                      {canUpload && !isReadOnly && record.ID && <button className="table-action" onClick={() => setFilesFor(record)} title={translate(language, 'Files')}><Paperclip size={13} /><span>{translate(language, 'Files')}</span></button>}
                      {moduleName === 'QC_Inspections' && canWrite && canMoveStock && isQcPassed(record) && <button className="table-action good" onClick={() => releaseMutation.mutate(String(record.ID))} disabled={releaseMutation.isPending} title={translate(language, 'Release passed stock')}><Check size={13} /><span>{translate(language, 'Release stock')}</span></button>}
                      {canConvertLead && String(record.Status || '').toUpperCase() !== 'WON' && Boolean(record.ID) && <button
                        className="table-action good"
                        onClick={() => {
                          if (window.confirm(translate(language, `Convert "${String(record.Lead_Name || 'this lead')}" to a Customer? Future calls & follow-ups will move to Customers.`))) {
                            convertLeadMutation.mutate(String(record.ID));
                          }
                        }}
                        disabled={convertLeadMutation.isPending}
                        title={translate(language, 'Convert lead to customer')}
                      ><Check size={13} /><span>{translate(language, 'To Customer')}</span></button>}
                      {EMAIL_SUPPORTED_MODULES.has(moduleName) && Boolean(record.ID) && <button
                        className="table-action"
                        onClick={() => setEmailFor(record)}
                        title={translate(language, 'Send email update')}
                      ><Mail size={13} /><span>{translate(language, 'Email')}</span></button>}
                      {MEETING_SUPPORTED_MODULES.has(moduleName) && Boolean(record.ID) && <button
                        className="table-action"
                        onClick={() => setMeetingFor(record)}
                        title={translate(language, 'Book Google Meet & Calendar invite')}
                      ><Video size={13} /><span>{translate(language, 'Meet')}</span></button>}
                      {isBundlesModule && Boolean(record.Bundle_Code) && <button className="table-action" onClick={() => { void printBundleTicket(record); }} title={translate(language, 'Download bundle ticket PDF')}><Download size={13} /><span>{translate(language, 'Ticket')}</span></button>}
                    </div>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
        <footer className="pagination">
          <span>{paginationSummary}</span>
          <div><button className="button secondary compact" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0 || recordsFetching}><ChevronLeft size={14} /> {translate(language, 'Previous')}</button><button className="button secondary compact" onClick={() => setPage((value) => value + 1)} disabled={page + 1 >= pageCount || recordsFetching}>{translate(language, 'Next')} <ChevronRight size={14} /></button></div>
        </footer>
      </section>

      {showEditor && <RecordEditor
        key={`${moduleName}-${String(editing?.ID || 'new')}-${editorResetKey}`}
        accessToken={accessToken}
        cacheScope={`${bootstrap.user}:${bootstrap.role}`}
        moduleName={moduleName}
        language={language}
        schema={schema}
        required={required}
        record={editing}
        initialDefaults={editing ? undefined : stickyDefaults}
        allowUploads={canUpload}
        busy={saveMutation.isPending}
        onClose={() => { if (!saveMutation.isPending) { setShowEditor(false); setEditing(null); setStickyDefaults({}); } }}
        onSave={saveRecord}
      />}
      {showUserProvisionEditor && <UserProvisionEditor
        accessToken={accessToken}
        language={language}
        busy={createUserMutation.isPending}
        onClose={() => { if (!createUserMutation.isPending) setShowUserProvisionEditor(false); }}
        onCreate={(user) => createUserMutation.mutate(user)}
      />}
      {showMovement && <MovementEditor accessToken={accessToken} cacheScope={cacheScope} language={language} role={bootstrap.role} busy={movementMutation.isPending} onClose={() => { if (!movementMutation.isPending) setShowMovement(false); }} onSave={(payload) => movementMutation.mutate(payload)} />}
      {showTransfer && <TransferEditor accessToken={accessToken} cacheScope={cacheScope} language={language} role={bootstrap.role} busy={transferMutation.isPending} onClose={() => { if (!transferMutation.isPending) setShowTransfer(false); }} onSave={(payload) => transferMutation.mutate(payload)} />}
      {viewing && <RecordView
        language={language}
        accessToken={accessToken}
        cacheScope={cacheScope}
        record={viewing}
        categoryImageFileId={moduleName === 'Product_Categories' && categoryImagesQuery.isSuccess
          ? categoryImagesById.get(String(viewing.ID)) || ''
          : undefined}
        onClose={() => setViewing(null)}
      />}
      {filesFor && <FilesDialog language={language} moduleName={moduleName} record={filesFor} accessToken={accessToken} cacheScope={cacheScope} onClose={() => setFilesFor(null)} />}
      {emailFor && (
        <EmailComposeModal
          language={language}
          moduleName={moduleName}
          record={emailFor}
          accessToken={accessToken}
          onClose={() => setEmailFor(null)}
          onSent={(message) => {
            setEmailFor(null);
            setNotice({ type: 'success', text: message });
          }}
        />
      )}
      {meetingFor && (
        <MeetingScheduleModal
          language={language}
          moduleName={moduleName}
          record={meetingFor}
          accessToken={accessToken}
          onClose={() => setMeetingFor(null)}
          onBooked={async (message, updatedFollowup) => {
            setNotice({ type: 'success', text: message });
            if (updatedFollowup) {
              await invalidateModuleQueries(queryClient, moduleName);
            }
          }}
        />
      )}
    </section>
  );
}

function UserProvisionEditor({ accessToken, language, busy, onClose, onCreate }: {
  accessToken: string;
  language: UiLanguage;
  busy: boolean;
  onClose: () => void;
  onCreate: (user: { email: string; roleId: string; employeeRecordId: string; password: string }) => void;
}) {
  const [email, setEmail] = useState('');
  const [employeeRecordId, setEmployeeRecordId] = useState('');
  const [roleId, setRoleId] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [validationError, setValidationError] = useState('');
  const rolesQuery = useQuery({
    queryKey: ['active-erp-roles'],
    queryFn: ({ signal }) => callErp<RecordPage>(accessToken, 'listRecords', ['Roles', { offset: 0, limit: 200 }], signal),
  });
  const activeRoles = (rolesQuery.data?.records || []).filter(
    (role) => String(role.Status || '').toUpperCase() === 'ACTIVE',
  );
  const selectedRole = activeRoles.find((role) => String(role.ID) === roleId);
  const isBackOfficeRole = String(selectedRole?.Role_Name || '').trim().toUpperCase().replace(/[\s-]+/g, '_') === 'BACK_OFFICE';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== passwordConfirmation) {
      setValidationError('Passwords do not match.');
      return;
    }
    setValidationError('');
    onCreate({
      email: email.trim(),
      roleId,
      employeeRecordId: employeeRecordId.trim(),
      password,
    });
  }

  return <Modal language={language} title={translate(language, 'Create ERP user')} onClose={onClose}>
    {rolesQuery.isPending ? (
      <div className="dialog-state"><LoaderCircle className="spin-icon" size={18} /> {translate(language, 'Loading active roles…')}</div>
    ) : rolesQuery.isError ? (
      <div className="dialog-error">{rolesQuery.error instanceof Error ? rolesQuery.error.message : 'Active roles could not be loaded.'}</div>
    ) : activeRoles.length === 0 ? (
      <div className="dialog-error">{translate(language, 'Create an active role and permissions before provisioning a staff user.')}</div>
    ) : <form onSubmit={submit}>
      <div className="form-grid">
        <div className="field full">
          <label className="required" htmlFor="new-user-email">{translate(language, 'Company email')}</label>
          <input id="new-user-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" required />
        </div>
        <div className="field">
          <label className="required" htmlFor="new-user-role">{translate(language, 'Active role')}</label>
          <select id="new-user-role" value={roleId} onChange={(event) => setRoleId(event.target.value)} required>
            <option value="">{translate(language, 'Select a role')}</option>
            {activeRoles.map((role) => <option key={String(role.ID)} value={String(role.ID)}>{String(role.Role_Name || 'Unnamed role')}</option>)}
          </select>
          {isBackOfficeRole && <small>{translate(language, 'Back Office shows only Production & QC, Inventory & Warehouse, and Purchase & Suppliers.')}</small>}
        </div>
        <Field language={language} label="Employee record ID (optional)" value={employeeRecordId} onChange={setEmployeeRecordId} placeholder="Leave blank if not linked yet" />
        <div className="field">
          <label className="required" htmlFor="new-user-password">{translate(language, 'Temporary password')}</label>
          <input id="new-user-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={256} required />
          <small>{translate(language, 'Use at least 12 characters. The password is stored as a hash, never shown again.')}</small>
        </div>
        <div className="field">
          <label className="required" htmlFor="new-user-password-confirm">{translate(language, 'Confirm temporary password')}</label>
          <input id="new-user-password-confirm" type="password" autoComplete="new-password" value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} minLength={12} maxLength={256} required />
        </div>
        {validationError && <p className="dialog-error full">{validationError}</p>}
      </div>
      <p className="form-help">{translate(language, 'The company email is the login ID. Admin sets the temporary password; share it privately.')}</p>
      <footer className="modal-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>{translate(language, 'Cancel')}</button><button type="submit" className="button primary" disabled={busy || !roleId}><Check size={14} />{translate(language, busy ? 'Creating…' : 'Create user')}</button></footer>
    </form>}
  </Modal>;
}

function ProductPicker({ id, value, options, required, disabled, language, accessToken, cacheScope, onChange, placeholder }: {
  id: string;
  value: string;
  options: ProductOption[];
  required: boolean;
  disabled: boolean;
  language: UiLanguage;
  accessToken: string;
  cacheScope: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = options.find((option) => option.id === value);
  const filtered = options.filter((option) =>
    `${option.name} ${option.sku}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const initials = String(selected?.name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  return (
    <div className="product-picker">
      <button
        id={id}
        type="button"
        className={`product-picker-trigger${open ? ' open' : ''}`}
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required}
        aria-invalid={required && !value}
      >
        {selected ? (
          <>
            <AuthorizedImagePreview accessToken={accessToken} cacheScope={cacheScope} fileId={selected.imageFileId} alt={selected.name} className="product-picker-thumb" fallback={<b>{initials || 'P'}</b>} language={language} />
            <span className="product-picker-copy"><b>{selected.name}</b><small>{selected.sku || translate(language, 'ERP product')}</small></span>
          </>
        ) : <span className="product-picker-placeholder">{translate(language, placeholder)}</span>}
        <span className="product-picker-chevron" aria-hidden="true">⌄</span>
      </button>
      {open && (
        <div className="product-picker-menu" role="listbox">
          <div className="product-picker-search">
            <Search size={15} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={translate(language, 'Search product name or SKU')}
              autoFocus
            />
          </div>
          <div className="product-picker-options">
            {filtered.map((option) => (
              <button
                type="button"
                role="option"
                aria-selected={option.id === value}
                className={`product-picker-option${option.id === value ? ' selected' : ''}`}
                key={option.id}
                onClick={() => {
                  onChange(option.id);
                  setOpen(false);
                  setSearch('');
                }}
              >
                <AuthorizedImagePreview
                  accessToken={accessToken}
                  cacheScope={cacheScope}
                  fileId={option.imageFileId}
                  alt={option.name}
                  className="product-picker-thumb"
                  fallback={<b>{option.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'P'}</b>}
                  language={language}
                />
                <span className="product-picker-copy"><b>{option.name}</b><small>{option.sku || translate(language, 'ERP product')}</small></span>
                {option.id === value && <Check size={15} className="product-picker-check" />}
              </button>
            ))}
            {!filtered.length && <div className="product-picker-empty">{translate(language, 'No matching products.')}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function RecordEditor({ accessToken, cacheScope, moduleName, language, schema, required, record, initialDefaults, allowUploads, busy, onClose, onSave }: {
  accessToken: string;
  cacheScope: string;
  moduleName: string;
  language: UiLanguage;
  schema: string[];
  required: string[];
  record: ErpRecord | null;
  initialDefaults?: Record<string, string>;
  allowUploads: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (record: ErpRecord, files: File[], purpose: string, keepOpen?: boolean) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const result: Record<string, string> = {};
    schema.forEach((field) => {
      if (!SERVER_FIELDS.has(field) && !isLedgerStockField(moduleName, field)) {
        const value = record?.[field];
        result[field] = value == null ? (initialDefaults?.[field] || '') : String(value);
      }
    });
    if (!record && moduleName === 'Sales_Order_Items') {
      ['Discount_Amount', 'Tax_Amount', 'Platform_Fee', 'Courier_Fee', 'Refund_Amount']
        .forEach((field) => { result[field] = '0'; });
    }
    if (!record && moduleName === 'Cutting_Entries') {
      if (!result.Unit) result.Unit = 'pcs';
      if (!result.Entry_Date) result.Entry_Date = getLocalDateString();
    }
    if (!record && moduleName === 'Leads' && !result.Status) result.Status = 'NEW';
    if (!record && moduleName === 'Customers' && !result.Customer_Status) result.Customer_Status = 'ACTIVE';
    if (!record && schema.includes('Status') && !result.Status) result.Status = 'ACTIVE';
    if (!record && schema.includes('Idempotency_Key')) result.Idempotency_Key = newIdempotencyKey();
    return result;
  });
  const [keepOpenOnSubmit, setKeepOpenOnSubmit] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [validationError, setValidationError] = useState('');
  const [purpose, setPurpose] = useState(moduleName === 'Product_Categories' ? 'category' : 'product');
  useEffect(() => {
    setPurpose(moduleName === 'Product_Categories' ? 'category' : 'product');
  }, [moduleName]);
  const salesOrderItemOptionsQuery = useQuery({
    queryKey: ['sales-order-item-options', cacheScope, moduleName],
    queryFn: ({ signal }) => callErp<SalesOrderItemOptions>(accessToken, 'getSalesOrderItemOptions', [], signal),
    enabled: moduleName === 'Sales_Order_Items',
    staleTime: 2 * 60_000,
    retry: false,
  });
  const categoryOptionsQuery = useQuery({
    queryKey: ['product-category-options', cacheScope],
    queryFn: ({ signal }) => loadProductCategoryOptions(accessToken, signal),
    enabled: moduleName === 'Products',
    staleTime: 2 * 60_000,
    retry: false,
  });
  const productionProductOptionsQuery = useQuery({
    queryKey: ['production-product-options', cacheScope],
    queryFn: ({ signal }) => loadProductionProductOptions(accessToken, signal),
    enabled: PRODUCT_PICKER_MODULES.has(moduleName),
    staleTime: 2 * 60_000,
    retry: false,
  });
  const needsReferenceOptions = schema.some((field) => {
    if (field === 'Product_ID' || field === 'File_Metadata_ID') return false;
    if (moduleName === 'Products' && field === 'Category_ID') return false;
    if (moduleName === 'Sales_Order_Items' && field === 'Order_ID') return false;
    if (REFERENCE_ID_FIELDS.has(field)) return true;
    if ((moduleName === 'Dispatch' || moduleName === 'Returns') && field === 'Order_ID') return true;
    if ((moduleName === 'Inventory' || moduleName === 'Stock_Transfers') && field === 'Item_ID') return true;
    return false;
  });
  const referenceOptionsQuery = useQuery({
    queryKey: ['module-ref-options', cacheScope, moduleName],
    queryFn: ({ signal }) => callErp<ModuleReferenceOptions>(accessToken, 'getModuleReferenceOptions', [moduleName], signal),
    enabled: needsReferenceOptions,
    staleTime: 2 * 60_000,
    retry: false,
  });
  const categoryOptions = (categoryOptionsQuery.data || []).filter(
    (category) => category.status === 'ACTIVE' || category.id === String(record?.Category_ID || ''),
  );
  const productionProductOptions = (productionProductOptionsQuery.data || []).filter(
    (product) => product.status === 'ACTIVE' || product.id === String(values.Product_ID || ''),
  );
  const salesOrderProductOptions = (salesOrderItemOptionsQuery.data?.products || []).map((product) => ({
    ...product,
    status: 'ACTIVE',
    imageFileId: product.imageFileId || '',
  }));
  const listingPlatformOptions = values.Platform && !MARKETPLACE_PLATFORM_OPTIONS.includes(values.Platform)
    ? [values.Platform, ...MARKETPLACE_PLATFORM_OPTIONS]
    : MARKETPLACE_PLATFORM_OPTIONS;
  const selectedCategory = categoryOptions.find((category) => category.id === values.Category_ID);
  const isSalesRole = cacheScope.split(':').slice(1).join(':').toUpperCase().replace(/[\s-]+/g, '_').startsWith('SALES');
  const isNextFollowupLead = moduleName === 'Leads' && String(values.Status || '').toUpperCase() === 'NEXT_FOLLOWUP';
  const isNextFollowupCustomer = moduleName === 'Customers' && String(values.Customer_Status || '').toUpperCase() === 'NEXT_FOLLOWUP';
  const isNextFollowup = isNextFollowupLead || isNextFollowupCustomer;
  const fields = schema.filter((field) => !SERVER_FIELDS.has(field)
    && !isLedgerStockField(moduleName, field)
    && !(isSalesRole && moduleName === 'Leads' && field === 'Assigned_Employee_ID')
    && !(moduleName === 'Customers' && field === 'Lead_ID' && !values.Lead_ID)
    && !((moduleName === 'Leads' || moduleName === 'Customers') && ['Next_Followup_At', 'Followup_Notes'].includes(field) && !isNextFollowup && !String(values.Next_Followup_At || '').trim())
    && !(moduleName === 'Products' && field === 'SKU')
    && !(moduleName === 'Production_Entries' && field === 'Idempotency_Key')
    && !(moduleName === 'Cutting_Entries' && field === 'Idempotency_Key')
    && !(moduleName === 'Production_Bundles' && ['Idempotency_Key', 'QR_Payload', 'Pending_Qty'].includes(field))
    && !(moduleName === 'Sales_Order_Items' && field === 'Idempotency_Key'));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isNextFollowup && !String(values.Next_Followup_At || '').trim()) {
      setValidationError(translate(language, 'Next Follow-up date and time is required.'));
      document.getElementById('field-Next_Followup_At')?.focus();
      return;
    }
    const missingField = required
      .find((field) => !String(values[field] || '').trim());
    if (missingField) {
      const fieldLabel = missingField === 'Product_ID'
        ? 'Product'
        : moduleName === 'Cutting_Entries' && missingField === 'Quantity'
          ? 'Cut Quantity'
          : missingField.replace(/_/g, ' ');
      setValidationError(`${translate(language, fieldLabel)} ${translate(language, 'is required.')}`);
      document.getElementById(`field-${missingField}`)?.focus();
      return;
    }
    setValidationError('');
    const clean: ErpRecord = {};
    fields.forEach((field) => {
      const value = values[field] ?? '';
      if (value === '') return;
      if (isBooleanField(field)) clean[field] = value === 'true';
      else if (isNumericField(field)) {
        const numeric = Number(value);
        if (Number.isFinite(numeric)) clean[field] = numeric;
      } else clean[field] = value;
    });
    if (moduleName === 'Sales_Order_Items' && !record) clean.Idempotency_Key = values.Idempotency_Key || newIdempotencyKey();
    if (moduleName === 'Production_Entries' && !record) clean.Idempotency_Key = values.Idempotency_Key || newIdempotencyKey();
    if (moduleName === 'Cutting_Entries' && !record) clean.Idempotency_Key = values.Idempotency_Key || newIdempotencyKey();
    if (moduleName === 'Production_Bundles' && !record) clean.Idempotency_Key = values.Idempotency_Key || newIdempotencyKey();
    if (record?.ID) clean.ID = record.ID;
    onSave(clean, files, purpose, !record && keepOpenOnSubmit);
  }

  return <Modal language={language} title={`${translate(language, record ? 'Edit record' : 'New record')} · ${translate(language, moduleName.replace(/_/g, ' '))}`} onClose={onClose} wide>
    <form onSubmit={submit}>
      <div className="form-grid">
        {moduleName === 'Products' && <div className="field full"><span className="helper-text">
          {record?.SKU
            ? `${translate(language, 'ERP product code')}: ${record.SKU}. ${translate(language, 'Platform SKUs are managed separately in Product Listings.')}`
            : translate(language, 'ERP product code is generated automatically when you save. Platform SKUs are managed separately in Product Listings.')}
          {' '}{translate(language, 'Product cost is optional when adding a catalog item. Add it before recording a sales item for accurate profit reports; set each platform price in Product Listings.')}
        </span></div>}
        {moduleName === 'Sales_Order_Items' && <div className="field full">
          <span className="helper-text">{translate(language, 'Enter a tax-inclusive unit price. Enter GST, discount, refund and fee amounts as line totals; change the zero defaults when applicable. Refunds exclude GST. Add one row per product; split order-level fees across rows. Product cost is saved automatically.')}</span>
          {salesOrderItemOptionsQuery.isError && <span className="dialog-error">{salesOrderItemOptionsQuery.error instanceof Error ? translate(language, salesOrderItemOptionsQuery.error.message) : translate(language, 'Order and product options could not be loaded.')}</span>}
          {salesOrderItemOptionsQuery.isSuccess && (!salesOrderItemOptionsQuery.data.orders.length || !salesOrderItemOptionsQuery.data.products.length) && <span className="helper-text">{translate(language, 'Add an order and a product with a positive cost price before recording order items.')}</span>}
        </div>}
        {moduleName === 'Production_Entries' && <div className="field full">
          <span className="helper-text">{translate(language, 'Select the exact product, then record the operator, time range, quantity, and work details.')}</span>
          {productionProductOptionsQuery.isError && <span className="dialog-error">{productionProductOptionsQuery.error instanceof Error ? productionProductOptionsQuery.error.message : translate(language, 'Products could not be loaded.')}</span>}
          {productionProductOptionsQuery.isSuccess && productionProductOptions.length === 0 && <span className="helper-text">{translate(language, 'No products found. Add the product first.')}</span>}
        </div>}
        {moduleName === 'Cutting_Entries' && <div className="field full">
          <span className="helper-text">{translate(language, 'Select the exact product, then enter today or the selected date, operator name, cut quantity and unit.')}</span>
          {productionProductOptionsQuery.isError && <span className="dialog-error">{productionProductOptionsQuery.error instanceof Error ? productionProductOptionsQuery.error.message : translate(language, 'Products could not be loaded.')}</span>}
          {productionProductOptionsQuery.isSuccess && productionProductOptions.length === 0 && <span className="helper-text">{translate(language, 'No products found. Add the product first.')}</span>}
        </div>}
        {moduleName === 'Production_Bundles' && <div className="field full"><span className="helper-text">{translate(language, 'Leave Bundle Code blank to auto-generate a unique bundle code and QR payload. Pending quantity is calculated automatically.')}</span></div>}
        {moduleName === 'Product_Listings' && <div className="field full">
          <span className="helper-text">{translate(language, 'Choose an existing ERP product to link this marketplace listing. This does not create a duplicate product or move stock.')}</span>
          {productionProductOptionsQuery.isError && <span className="dialog-error">{productionProductOptionsQuery.error instanceof Error ? productionProductOptionsQuery.error.message : translate(language, 'Products could not be loaded.')}</span>}
          {productionProductOptionsQuery.isSuccess && productionProductOptions.length === 0 && <span className="helper-text">{translate(language, 'No products found. Add the product first.')}</span>}
        </div>}
        {fields.map((field) => <div className={`field ${isLongField(field) ? 'full' : ''}`} key={field}>
          <label className={required.includes(field) ? 'required' : ''} htmlFor={`field-${field}`}>
            {moduleName === 'Machines' && field === 'Machine_Name'
              ? translate(language, 'Machine Name (Work Performed)')
              : moduleName === 'Production_Entries' && field === 'Product_ID'
              ? translate(language, 'Product')
              : moduleName === 'Cutting_Entries' && field === 'Product_ID'
              ? translate(language, 'Product')
              : moduleName === 'Product_Listings' && field === 'Product_ID'
              ? translate(language, 'Product')
              : moduleName === 'Product_Listings' && field === 'Listing_Title'
              ? translate(language, 'Listing Title')
              : moduleName === 'Production_Entries' && field === 'Operator_Name'
              ? translate(language, 'Operator Name')
              : moduleName === 'Production_Entries' && field === 'Start_Time'
              ? translate(language, 'Start Time')
              : moduleName === 'Production_Entries' && field === 'End_Time'
              ? translate(language, 'End Time')
              : moduleName === 'Production_Entries' && field === 'Work_Details'
              ? translate(language, 'Work Details')
              : moduleName === 'Cutting_Entries' && field === 'Operator_Name'
              ? translate(language, 'Operator Name')
              : moduleName === 'Cutting_Entries' && field === 'Quantity'
              ? translate(language, 'Cut Quantity')
              : moduleName === 'Cutting_Entries' && field === 'Unit'
              ? translate(language, 'Quantity Unit')
              : moduleName === 'Cutting_Entries' && field === 'Entry_Date'
              ? translate(language, 'Cutting Date')
              : moduleName === 'Cutting_Entries' && field === 'Work_Details'
              ? translate(language, 'Cutting Notes')
              : moduleName === 'Sales_Order_Items' && field === 'Order_Module'
              ? translate(language, 'Order source')
              : moduleName === 'Sales_Order_Items' && field === 'Order_ID'
              ? translate(language, 'Order')
              : moduleName === 'Sales_Order_Items' && field === 'Product_ID'
              ? translate(language, 'Product')
              : moduleName === 'Sales_Order_Items' && field === 'Unit_Sale_Price'
              ? translate(language, 'Tax-inclusive item price')
              : moduleName === 'Sales_Order_Items' && field === 'Discount_Amount'
              ? translate(language, 'Line discount total')
              : moduleName === 'Sales_Order_Items' && field === 'Tax_Amount'
              ? translate(language, 'Line GST total')
              : moduleName === 'Sales_Order_Items' && field === 'Platform_Fee'
              ? translate(language, 'Line platform fee share')
              : moduleName === 'Sales_Order_Items' && field === 'Courier_Fee'
              ? translate(language, 'Line courier fee share')
              : moduleName === 'Sales_Order_Items' && field === 'Refund_Amount'
              ? translate(language, 'Line refund excluding GST')
              : moduleName === 'Products' && field === 'Category_ID'
              ? translate(language, 'Product category')
              : moduleName === 'Sales_Targets' && field === 'Target_Email'
              ? translate(language, 'Sales / E-commerce User Email')
              : moduleName === 'Sales_Targets' && field === 'Target_Order_Count'
              ? translate(language, 'Monthly Order Target')
              : field === 'Order_ID' && (moduleName === 'Dispatch' || moduleName === 'Returns')
              ? translate(language, 'Order')
              : field === 'Item_ID' && (moduleName === 'Inventory' || moduleName === 'Stock_Transfers')
              ? translate(language, 'Item')
              : REFERENCE_ID_FIELDS.has(field)
              ? translate(language, formatReferenceLabel(field))
              : translate(language, field.replace(/_/g, ' '))}
          </label>
          {isBooleanField(field) ? (
            <select id={`field-${field}`} value={values[field] || 'false'} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))}>
              <option value="false">{translate(language, 'No')}</option><option value="true">{translate(language, 'Yes')}</option>
            </select>
          ) : moduleName === 'Leads' && field === 'Status' ? (
            <select
              id={`field-${field}`}
              value={values[field] || 'NEW'}
              onChange={(event) => {
                const nextStatus = event.target.value;
                setValues((current) => ({
                  ...current,
                  Status: nextStatus,
                  ...(nextStatus === 'WON' || nextStatus === 'LOST' ? { Next_Followup_At: '' } : {}),
                }));
              }}
              required={required.includes(field)}
            >
              {values[field] && !LEAD_STATUS_OPTIONS.some((opt) => opt.value === values[field]) && (
                <option value={values[field]}>{values[field]}</option>
              )}
              {LEAD_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{translate(language, opt.label)}</option>
              ))}
            </select>
          ) : moduleName === 'Customers' && field === 'Customer_Status' ? (
            <select
              id={`field-${field}`}
              value={values[field] || 'ACTIVE'}
              onChange={(event) => {
                const nextStatus = event.target.value;
                setValues((current) => ({
                  ...current,
                  Customer_Status: nextStatus,
                  ...(nextStatus === 'INACTIVE' ? { Next_Followup_At: '' } : {}),
                }));
              }}
              required={required.includes(field)}
            >
              {values[field] && !CUSTOMER_STATUS_OPTIONS.some((opt) => opt.value === values[field]) && (
                <option value={values[field]}>{values[field]}</option>
              )}
              {CUSTOMER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{translate(language, opt.label)}</option>
              ))}
            </select>
          ) : (moduleName === 'Leads' || moduleName === 'Customers') && field === 'Next_Followup_At' ? (
            <input
              id={`field-${field}`}
              type="datetime-local"
              value={toDateTimeLocalInput(values[field] || '')}
              onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))}
              required={isNextFollowup}
            />
          ) : moduleName === 'Machines' && field === 'Machine_Operation' ? (
            <select id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required={required.includes(field)}>
              <option value="">{translate(language, 'Select machine work')}</option>
              {MACHINE_OPERATION_OPTIONS.map((operation) => <option key={operation} value={operation}>{operation}</option>)}
            </select>
          ) : moduleName === 'Products' && field === 'Category_ID' ? (
            <>
              <select id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} disabled={categoryOptionsQuery.isPending || categoryOptionsQuery.isError}>
                <option value="">{translate(language, categoryOptionsQuery.isPending ? 'Loading categories…' : 'Select a category')}</option>
                {categoryOptions.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
              {selectedCategory && <div className="selected-category-preview">
                <AuthorizedImagePreview accessToken={accessToken} cacheScope={cacheScope} fileId={selectedCategory.imageFileId} alt={`${selectedCategory.name} category`} className="category-image-thumb" fallback={<FileImage size={16} aria-hidden="true" />} language={language} />
                <span>{selectedCategory.name}</span>
              </div>}
              {categoryOptionsQuery.isError
                ? <small className="dialog-error">{categoryOptionsQuery.error instanceof Error ? translate(language, categoryOptionsQuery.error.message) : translate(language, 'Categories could not be loaded.')}</small>
                : categoryOptionsQuery.isSuccess && categoryOptions.length === 0
                  ? <small>{translate(language, 'No categories yet. Add one in Product Categories first.')}</small>
                  : null}
            </>
          ) : moduleName === 'Sales_Order_Items' && field === 'Order_Module' ? (
            <select id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, Order_Module: event.target.value, Order_ID: '' }))} required disabled={Boolean(record) || salesOrderItemOptionsQuery.isPending || salesOrderItemOptionsQuery.isError}>
              <option value="">{translate(language, 'Select order source')}</option>
              {salesOrderItemOptionsQuery.data?.orderModules.map((module) => <option key={module} value={module}>{translate(language, module.replace(/_/g, ' '))}</option>)}
            </select>
          ) : moduleName === 'Sales_Order_Items' && field === 'Order_ID' ? (
            <select id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required disabled={Boolean(record) || salesOrderItemOptionsQuery.isPending || salesOrderItemOptionsQuery.isError || !values.Order_Module}>
              <option value="">{translate(language, 'Select order')}</option>
              {salesOrderItemOptionsQuery.data?.orders.filter((order) => order.module === values.Order_Module).map((order) => <option key={order.id} value={order.id}>{order.number}{order.date ? ` · ${order.date}` : ''}{order.status ? ` · ${order.status}` : ''}</option>)}
            </select>
          ) : moduleName === 'Sales_Order_Items' && field === 'Product_ID' ? (
            <ProductPicker
              id={`field-${field}`}
              value={values[field] || ''}
              options={salesOrderProductOptions}
              required={true}
              disabled={Boolean(record) || salesOrderItemOptionsQuery.isPending || salesOrderItemOptionsQuery.isError || salesOrderProductOptions.length === 0}
              language={language}
              accessToken={accessToken}
              cacheScope={cacheScope}
              placeholder="Select product"
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          ) : moduleName === 'Production_Entries' && field === 'Product_ID' ? (
            <ProductPicker
              id={`field-${field}`} value={values[field] || ''} options={productionProductOptions}
              required={required.includes(field)} disabled={productionProductOptionsQuery.isPending || productionProductOptionsQuery.isError || productionProductOptions.length === 0}
              language={language} accessToken={accessToken} cacheScope={cacheScope} placeholder={productionProductOptionsQuery.isPending ? 'Loading products…' : 'Select product by SKU and name'}
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          ) : moduleName === 'Cutting_Entries' && field === 'Product_ID' ? (
            <ProductPicker
              id={`field-${field}`} value={values[field] || ''} options={productionProductOptions}
              required={required.includes(field)} disabled={productionProductOptionsQuery.isPending || productionProductOptionsQuery.isError || productionProductOptions.length === 0}
              language={language} accessToken={accessToken} cacheScope={cacheScope} placeholder={productionProductOptionsQuery.isPending ? 'Loading products…' : 'Select product by SKU and name'}
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          ) : moduleName === 'Cutting_Entries' && field === 'Unit' ? (
            <select id={`field-${field}`} value={values[field] || 'pcs'} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required={required.includes(field)}>
              <option value="pcs">pcs</option>
              <option value="sets">sets</option>
              <option value="m">m</option>
              <option value="yd">yd</option>
              <option value="kg">kg</option>
            </select>
          ) : PRODUCT_PICKER_MODULES.has(moduleName) && field === 'Product_ID' ? (
            <ProductPicker
              id={`field-${field}`} value={values[field] || ''} options={productionProductOptions}
              required={required.includes(field)} disabled={productionProductOptionsQuery.isPending || productionProductOptionsQuery.isError || productionProductOptions.length === 0}
              language={language} accessToken={accessToken} cacheScope={cacheScope} placeholder={productionProductOptionsQuery.isPending ? 'Loading products…' : 'Select product by SKU and name'}
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          ) : (moduleName === 'Dispatch' || moduleName === 'Returns') && field === 'Order_Module' ? (
            <select id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, Order_Module: event.target.value, Order_ID: '' }))} required={required.includes(field)}>
              <option value="">{translate(language, 'Select order source')}</option>
              {ORDER_MODULE_OPTIONS.map((mod) => <option key={mod} value={mod}>{translate(language, mod.replace(/_/g, ' '))}</option>)}
            </select>
          ) : (moduleName === 'Dispatch' || moduleName === 'Returns') && field === 'Order_ID' && referenceOptionsQuery.data?.ordersByModule ? (
            <ReferenceSelect
              id={`field-${field}`}
              value={values[field] || ''}
              options={values.Order_Module ? (referenceOptionsQuery.data.ordersByModule[values.Order_Module] || []) : []}
              placeholder={values.Order_Module ? 'Select order' : 'Select order source first'}
              required={required.includes(field)}
              disabled={!values.Order_Module || referenceOptionsQuery.isPending}
              language={language}
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          ) : (moduleName === 'Inventory' || moduleName === 'Stock_Transfers') && field === 'Item_Type' ? (
            <select id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, Item_Type: event.target.value, Item_ID: '' }))} required={required.includes(field)}>
              <option value="">{translate(language, 'Select item type')}</option>
              {INVENTORY_ITEM_TYPES.map((itemType) => <option key={itemType} value={itemType}>{itemType === 'PRODUCT' ? translate(language, 'Product') : translate(language, 'Raw Material')}</option>)}
            </select>
          ) : (moduleName === 'Inventory' || moduleName === 'Stock_Transfers') && field === 'Item_ID' && referenceOptionsQuery.data?.itemsByType ? (
            <ReferenceSelect
              id={`field-${field}`}
              value={values[field] || ''}
              options={values.Item_Type ? (referenceOptionsQuery.data.itemsByType[values.Item_Type] || []) : []}
              placeholder={values.Item_Type ? 'Select item' : 'Select item type first'}
              required={required.includes(field)}
              disabled={!values.Item_Type || referenceOptionsQuery.isPending}
              language={language}
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          ) : REFERENCE_ID_FIELDS.has(field) && (referenceOptionsQuery.isPending || Boolean(referenceOptionsQuery.data?.fields?.[field])) ? (
            <ReferenceSelect
              id={`field-${field}`}
              value={values[field] || ''}
              options={referenceOptionsQuery.data?.fields?.[field] || []}
              placeholder={referenceOptionsQuery.isPending ? 'Loading…' : `Select ${formatReferenceLabel(field).toLowerCase()}`}
              required={required.includes(field)}
              disabled={referenceOptionsQuery.isPending && !values[field]}
              language={language}
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          ) : moduleName === 'Product_Listings' && field === 'Platform' ? (
            <select id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required={required.includes(field)}>
              <option value="">{translate(language, 'Select a platform')}</option>
              {listingPlatformOptions.map((platform) => <option key={platform} value={platform}>{platform}</option>)}
            </select>
          ) : isLongField(field) ? (
            <textarea id={`field-${field}`} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required={required.includes(field)} maxLength={50000} placeholder={moduleName === 'Production_Entries' && field === 'Work_Details' ? translate(language, 'Describe what was done on this product') : undefined} />
          ) : (
            <input id={`field-${field}`} type={inputType(field)} list={moduleName === 'Dispatch' && field === 'Carrier' ? 'delivery-partner-options' : undefined} value={values[field] || ''} onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))} required={required.includes(field)} min={(moduleName === 'Production_Entries' || moduleName === 'Cutting_Entries') && field === 'Quantity' ? 1 : moduleName === 'Production_Entries' && field === 'End_Time' ? values.Start_Time || undefined : field === 'Target_Order_Count' ? 1 : undefined} step={field === 'Target_Order_Count' ? 1 : isNumericField(field) ? 'any' : undefined} placeholder={moduleName === 'Machines' && field === 'Machine_Name' ? translate(language, 'e.g. Stitching Machine') : (moduleName === 'Production_Entries' || moduleName === 'Cutting_Entries') && field === 'Operator_Name' ? translate(language, 'e.g. Kajal') : moduleName === 'Sales_Targets' && field === 'Target_Email' ? 'sales.user@company.com' : moduleName === 'Dispatch' && field === 'Carrier' ? translate(language, 'Choose or type a courier') : undefined} />
          )}
          {moduleName === 'Dispatch' && field === 'Carrier' && <datalist id="delivery-partner-options">{DELIVERY_PARTNERS.map((partner) => <option key={partner.name} value={partner.name} />)}</datalist>}
        </div>)}
        {validationError && <p className="dialog-error full" role="alert">{validationError}</p>}
        {allowUploads && (record?.ID || moduleName === 'Products' || moduleName === 'Product_Categories') && <div className="field full upload-field">
          <label htmlFor="record-files">{translate(language, moduleName === 'Products' ? 'Product image(s) for catalog cards' : moduleName === 'Product_Categories' ? 'Category image' : 'Attach files')}</label>
          <input id="record-files" type="file" accept={moduleName === 'Products' || moduleName === 'Product_Categories' ? 'image/*' : undefined} multiple={moduleName === 'Products'} onChange={(event) => setFiles(Array.from(event.target.files || []).slice(0, moduleName === 'Product_Categories' ? 1 : undefined))} />
          <small>{translate(language, moduleName === 'Products' ? 'Any-size product images are optimized before upload and appear on catalog cards.' : moduleName === 'Product_Categories' ? 'Upload one image for this category. It will show in the category list and product selector. Large images are resized automatically.' : 'Images, videos and supported documents; maximum 2.5 MB per file through Vercel.')}</small>
          {moduleName === 'Products' && <>
            <label htmlFor="product-image-purpose">{translate(language, 'Image purpose')}</label>
            <select id="product-image-purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)}>
              <option value="product">{translate(language, 'Product image')}</option>
              <option value="listing">{translate(language, 'Product listing image')}</option>
            </select>
          </>}
        </div>}
        {isLedgerStockField(moduleName, 'Stock_Qty') && <div className="field full"><span className="helper-text">{translate(language, 'Stock is written only through the centralized inventory ledger.')}</span></div>}
        {moduleName === 'Design_Tasks' && <div className="field full"><span className="helper-text">{translate(language, 'Each design upload is versioned and linked to this task. Approval actions remain in the Approvals module.')}</span></div>}
      </div>
      <footer className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>{translate(language, 'Cancel')}</button>
        {!record && <button type="submit" className="button secondary" disabled={busy} onClick={() => setKeepOpenOnSubmit(true)}>{translate(language, busy && keepOpenOnSubmit ? 'Saving…' : 'Save & add another')}</button>}
        <button type="submit" className="button primary" disabled={busy} onClick={() => setKeepOpenOnSubmit(false)}><Check size={14} />{translate(language, busy && !keepOpenOnSubmit ? 'Saving…' : 'Save record')}</button>
      </footer>
    </form>
  </Modal>;
}

function MovementEditor({ accessToken, cacheScope, language, role, busy, onClose, onSave }: {
  accessToken: string;
  cacheScope: string;
  language: UiLanguage;
  role: string;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, string | number>) => void;
}) {
  const [itemType, setItemType] = useState<InventoryItemType>('PRODUCT');
  const [values, setValues] = useState({
    itemId: '', location: 'RAW_PRODUCTION', transactionType: 'RECEIPT',
    quantity: '', sourceModule: '', sourceId: '', batchId: '',
  });
  const [validationError, setValidationError] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!values.itemId.trim()) {
      setValidationError(translate(language, 'Select a product or raw material before saving.'));
      document.getElementById('inventory-item-picker')?.focus();
      return;
    }
    setValidationError('');
    onSave({
      ...values,
      location: role === 'SUPERVISOR' ? 'RAW_PRODUCTION' : values.location,
      itemType,
      quantity: Number(values.quantity),
      idempotencyKey: newIdempotencyKey(),
    });
  }
  const options = itemType === 'RAW_MATERIAL'
    ? ['RECEIPT', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT']
    : ['QC_PASS', 'SALE_RESERVATION', 'DISPATCH', 'RETURN_RESALE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'];
  return <Modal language={language} title={translate(language, 'Post inventory movement')} onClose={onClose}>
    <form onSubmit={submit}>
      <div className="form-grid">
        <div className="field"><label htmlFor="move-type">{translate(language, 'Item type')}</label><select id="move-type" value={itemType} onChange={(event) => { const nextType = event.target.value as InventoryItemType; setValidationError(''); setItemType(nextType); setValues((current) => ({ ...current, itemId: '', transactionType: nextType === 'RAW_MATERIAL' ? 'RECEIPT' : 'QC_PASS' })); }}><option value="PRODUCT">{translate(language, 'Product')}</option><option value="RAW_MATERIAL">{translate(language, 'Raw material')}</option></select></div>
        <InventoryItemPicker accessToken={accessToken} cacheScope={cacheScope} language={language} itemType={itemType} value={values.itemId} onChange={(value) => { setValidationError(''); setValues((current) => ({ ...current, itemId: value })); }} />
        {role === 'SUPERVISOR'
          ? <div className="field"><label>{translate(language, 'Stock location')}</label><input value="RAW_PRODUCTION" readOnly /></div>
          : <Field language={language} label="Stock location" required value={values.location} onChange={(value) => setValues((current) => ({ ...current, location: value }))} />}
        <div className="field"><label htmlFor="move-kind">{translate(language, 'Movement type')}</label><select id="move-kind" value={values.transactionType} onChange={(event) => setValues((current) => ({ ...current, transactionType: event.target.value }))}>{options.map((option) => <option key={option} value={option}>{translate(language, option.replace(/_/g, ' '))}</option>)}</select></div>
        <Field language={language} label="Quantity" required type="number" value={values.quantity} onChange={(value) => setValues((current) => ({ ...current, quantity: value }))} />
        <Field language={language} label="Source module" value={values.sourceModule} onChange={(value) => setValues((current) => ({ ...current, sourceModule: value }))} placeholder="e.g. GRN, QC_Inspections" />
        <Field language={language} label="Source record ID" value={values.sourceId} onChange={(value) => setValues((current) => ({ ...current, sourceId: value }))} />
        <Field language={language} label="Production batch ID (if applicable)" value={values.batchId} onChange={(value) => setValues((current) => ({ ...current, batchId: value }))} />
        {validationError && <p className="dialog-error full" role="alert">{validationError}</p>}
      </div>
      <p className="form-help">{translate(language, 'The backend checks available stock, linked records, QC status and duplicate idempotency keys before posting.')}</p>
      <footer className="modal-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>{translate(language, 'Cancel')}</button><button type="submit" className="button primary" disabled={busy}><Check size={14} />{translate(language, busy ? 'Posting…' : 'Post movement')}</button></footer>
    </form>
  </Modal>;
}

function TransferEditor({ accessToken, cacheScope, language, role, busy, onClose, onSave }: {
  accessToken: string;
  cacheScope: string;
  language: UiLanguage;
  role: string;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: {
    transferNumber: string;
    itemType: 'PRODUCT' | 'RAW_MATERIAL';
    itemId: string;
    fromLocation: string;
    toLocation: string;
    quantity: number;
  }) => void;
}) {
  const [transferNumber, setTransferNumber] = useState('');
  const [itemType, setItemType] = useState<InventoryItemType>('PRODUCT');
  const [itemId, setItemId] = useState('');
  const [fromLocation, setFromLocation] = useState('RAW_PRODUCTION');
  const [toLocation, setToLocation] = useState('FINISHED_GOODS');
  const [quantity, setQuantity] = useState('');
  const [validationError, setValidationError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!itemId.trim()) {
      setValidationError(translate(language, 'Select a product or raw material before saving.'));
      document.getElementById('inventory-item-picker')?.focus();
      return;
    }
    if (fromLocation.trim() === toLocation.trim()) {
      setValidationError('Source and destination locations must be different.');
      return;
    }
    setValidationError('');
    onSave({
      transferNumber: transferNumber.trim(),
      itemType,
      itemId: itemId.trim(),
      fromLocation: role === 'SUPERVISOR' ? 'RAW_PRODUCTION' : fromLocation.trim(),
      toLocation: role === 'SUPERVISOR' ? 'FINISHED_GOODS' : toLocation.trim(),
      quantity: Number(quantity),
    });
  }

  return <Modal language={language} title={translate(language, 'Transfer stock')} onClose={onClose}>
    <form onSubmit={submit}>
      <div className="form-grid">
        <Field language={language} label="Transfer number (optional)" value={transferNumber} onChange={setTransferNumber} placeholder="e.g. TRF-2026-001" />
        <div className="field">
          <label className="required" htmlFor="transfer-item-type">{translate(language, 'Item type')}</label>
          <select id="transfer-item-type" value={itemType} onChange={(event) => { setItemType(event.target.value as InventoryItemType); setItemId(''); }}>
            <option value="PRODUCT">{translate(language, 'Product')}</option>
            <option value="RAW_MATERIAL">{translate(language, 'Raw material')}</option>
          </select>
        </div>
        <InventoryItemPicker accessToken={accessToken} cacheScope={cacheScope} language={language} itemType={itemType} value={itemId} onChange={(value) => { setValidationError(''); setItemId(value); }} />
        {role === 'SUPERVISOR'
          ? <>
            <div className="field"><label>{translate(language, 'From location')}</label><input value="RAW_PRODUCTION" readOnly /></div>
            <div className="field"><label>{translate(language, 'To location')}</label><input value="FINISHED_GOODS" readOnly /></div>
          </>
          : <>
            <Field language={language} label="From location" required value={fromLocation} onChange={setFromLocation} />
            <Field language={language} label="To location" required value={toLocation} onChange={setToLocation} />
          </>}
        <Field language={language} label="Quantity" required type="number" value={quantity} onChange={setQuantity} />
        {validationError && <p className="dialog-error full">{validationError}</p>}
      </div>
      <p className="form-help">{translate(language, 'This creates the transfer and posts transfer-out and transfer-in entries to the central stock ledger.')}</p>
      <footer className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>{translate(language, 'Cancel')}</button>
        <button type="submit" className="button primary" disabled={busy}><Check size={14} />{translate(language, busy ? 'Transferring…' : 'Complete transfer')}</button>
      </footer>
    </form>
  </Modal>;
}

function InventoryItemPicker({ accessToken, cacheScope, language, itemType, value, onChange }: {
  accessToken: string;
  cacheScope: string;
  language: UiLanguage;
  itemType: InventoryItemType;
  value: string;
  onChange: (value: string) => void;
}) {
  const products = itemType === 'PRODUCT';
  const query = useQuery({
    queryKey: ['inventory-item-options', accessToken, itemType],
    queryFn: ({ signal }) => callErp<InventoryItemOption[]>(accessToken, 'getInventoryItemOptions', [itemType], signal),
    staleTime: 2 * 60_000,
  });
  const label = products ? 'Select product by SKU and name' : 'Select raw material by code and name';
  const placeholder = products ? 'Choose a product' : 'Choose a raw material';
  const loading = products ? 'Loading products…' : 'Loading raw materials…';
  const loadError = products ? 'Products could not be loaded.' : 'Raw materials could not be loaded.';
  const empty = products ? 'No products found. Add the product first.' : 'No raw materials found. Add raw material first.';

  const productOptions = (query.data || []).map((item) => ({
    id: item.id,
    name: item.name,
    sku: item.code,
    status: 'ACTIVE',
    imageFileId: item.imageFileId || '',
  }));

  return <div className="field">
    <label className="required" htmlFor="inventory-item-picker">{translate(language, label)}</label>
    {products
      ? <ProductPicker
        id="inventory-item-picker"
        value={value}
        options={productOptions}
        required
        disabled={query.isPending || query.isError || !productOptions.length}
        language={language}
        accessToken={accessToken}
        cacheScope={cacheScope}
        placeholder={query.isPending ? loading : placeholder}
        onChange={onChange}
      />
      : <select id="inventory-item-picker" value={value} onChange={(event) => onChange(event.target.value)} required disabled={query.isPending || query.isError || !query.data?.length}>
        <option value="">{translate(language, query.isPending ? loading : placeholder)}</option>
        {query.data?.map((item) => <option key={item.id} value={item.id}>{item.code ? `${item.code} · ` : ''}{item.name || item.id}</option>)}
      </select>}
    {query.isError && <small className="dialog-error">{query.error instanceof Error ? translate(language, query.error.message) : translate(language, loadError)}</small>}
    {query.isSuccess && !query.data.length && <small>{translate(language, empty)}</small>}
    {products && <small>{translate(language, 'Inventory will use the selected product automatically.')}</small>}
  </div>;
}

function FilesDialog({ language, moduleName, record, accessToken, cacheScope, onClose }: {
  language: UiLanguage;
  moduleName: string;
  record: ErpRecord;
  accessToken: string;
  cacheScope: string;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['files', moduleName, record.ID],
    queryFn: ({ signal }) => callErp<{ records: FileMetadata[] }>(accessToken, 'searchFiles', [{ recordModule: moduleName, recordId: record.ID, limit: 50 }], signal),
  });
  return <Modal language={language} title={`${translate(language, 'Files')} · ${String(record.ID || '')}`} onClose={onClose} wide>
    {query.isPending ? <div className="dialog-state"><LoaderCircle className="spin-icon" size={18} />{translate(language, 'Loading authorized file metadata…')}</div>
      : query.isError ? <div className="dialog-error">{query.error instanceof Error ? translate(language, query.error.message) : translate(language, 'File metadata could not be loaded.')}</div>
        : !query.data?.records.length ? <div className="table-empty compact-empty"><Paperclip size={22} /><b>{translate(language, 'No files attached')}</b><span>{translate(language, 'Files uploaded for this record will appear here.')}</span></div>
          : <div className="file-grid">{query.data.records.map((file) => <FileCard key={file.ID} accessToken={accessToken} cacheScope={cacheScope} language={language} file={file} />)}</div>}
  </Modal>;
}

function FileCard({ file, language, accessToken, cacheScope }: {
  file: FileMetadata;
  language: UiLanguage;
  accessToken: string;
  cacheScope: string;
}) {
  return <article className="file-card">
    <div className="file-preview">
      {file.Media_Type === 'IMAGE' && file.File_ID
        ? <AuthorizedImagePreview accessToken={accessToken} cacheScope={cacheScope} fileId={file.File_ID} alt={file.File_Name} className="category-image-thumb" fallback={<FileImage size={26} aria-hidden="true" />} language={language} />
        : file.Media_Type === 'VIDEO' && file.Preview_URL
          ? <iframe src={file.Preview_URL} title={file.File_Name} loading="lazy" allow="autoplay" />
          : <span>{file.Media_Type === 'DOCUMENT' ? <FileText size={26} /> : <FileImage size={26} />}</span>}
    </div>
    <div className="file-info"><b title={file.File_Name}>{file.File_Name}</b><small>{file.MIME_Type} · {file.Purpose || translate(language, 'Attachment')}{file.Version_Number ? ` · v${file.Version_Number}` : ''}</small>
      <a href={file.Drive_URL} target="_blank" rel="noreferrer">{translate(language, 'Open in Drive')} <Download size={13} /></a>
    </div>
  </article>;
}

function RecordView({ language, accessToken, cacheScope, record, categoryImageFileId, onClose }: {
  language: UiLanguage;
  accessToken: string;
  cacheScope: string;
  record: ErpRecord;
  categoryImageFileId?: string;
  onClose: () => void;
}) {
  return <Modal language={language} title={translate(language, 'Record details')} onClose={onClose} wide>
    {categoryImageFileId !== undefined && <div className="record-category-image">
      <AuthorizedImagePreview accessToken={accessToken} cacheScope={cacheScope} fileId={categoryImageFileId} alt={`${String(record.Category_Name || 'Category')} category`} className="category-image-thumb" large fallback={<FileImage size={28} aria-hidden="true" />} language={language} />
      <div>
        <b>{translate(language, 'Category image')}</b>
        {!categoryImageFileId && <small>{translate(language, 'No category image attached yet. Edit the category to add one.')}</small>}
      </div>
    </div>}
    <dl className="record-details">{Object.entries(record).map(([field, value]) => <div key={field}><dt>{translate(language, field.replace(/_/g, ' '))}</dt><dd>{formatCell(value)}</dd></div>)}</dl>
  </Modal>;
}

function Modal({ title, children, onClose, wide = false, language = 'en' }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; language?: UiLanguage }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="modal-head"><div><h2>{title}</h2><p>{translate(language, 'Server validation and role permissions apply to this operation.')}</p></div><button className="icon-button" onClick={onClose} aria-label={translate(language, 'Close dialog')}><X size={16} /></button></header>
      <div className="modal-body">{children}</div>
    </section>
  </div>;
}

function Field({ label, value, onChange, required = false, type = 'text', placeholder, language = 'en' }: {
  label: string; value: string; onChange: (value: string) => void; required?: boolean; type?: string; placeholder?: string; language?: UiLanguage;
}) {
  return <div className="field"><label className={required ? 'required' : ''}>{translate(language, label)}</label><input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} placeholder={placeholder ? translate(language, placeholder) : undefined} min={type === 'number' ? 0.01 : undefined} step={type === 'number' ? 'any' : undefined} /></div>;
}

function isBooleanField(field: string) {
  return /^Can_/.test(field) || ['Is_Active', 'Enabled'].includes(field);
}

function isLedgerStockField(moduleName: string, field: string) {
  return field === 'Stock_Qty' && ['Products', 'Product_Variants', 'Raw_Materials'].includes(moduleName);
}

function isNumericField(field: string) {
  if (/(email|month|date|code|name|status|number|notes|details|id|url|phone|gstin|hsn|payload|terms|reason|operation|type|location|shift|department)/i.test(field)) {
    return false;
  }
  return /(qty|quantity|price|amount|total|count|level|size|version|stock|adjustment|rate|percent|minutes|cost|gst|fee|discount|refund)/i.test(field);
}

function inputType(field: string) {
  if (field === 'Target_Month') return 'month';
  if (/email$/i.test(field)) return 'email';
  if (/phone$/i.test(field)) return 'tel';
  if (/url$/i.test(field)) return 'url';
  if (/(date)$/i.test(field) || /_Date$/i.test(field) || /_From$/i.test(field)) return 'date';
  if (/(check_in|check_out|time)$/i.test(field)) return 'time';
  return isNumericField(field) ? 'number' : 'text';
}

function isLongField(field: string) {
  return /(description|summary|comment|address|caption|json|message|reason|notes|details)/i.test(field);
}

function isQcPassed(record: ErpRecord) {
  const result = String(record.Result || '').toUpperCase();
  return (result === 'PASS' || result === 'PARTIAL_PASS') && Number(record.Pass_Qty) > 0;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function formatCount(value: number) {
  return Number(value || 0).toLocaleString('en-IN');
}

function getLocalDateString(): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toDateTimeLocalInput(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) return raw.slice(0, 16);
  const parsed = new Date(raw);
  if (isNaN(parsed.getTime())) return '';
  const offset = parsed.getTimezoneOffset() * 60_000;
  return new Date(parsed.getTime() - offset).toISOString().slice(0, 16);
}

function getCurrentMonthStart(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
}

async function loadCategoryImages(accessToken: string, signal: AbortSignal) {
  const firstPage = await callErp<FileMetadataPage>(
    accessToken,
    'searchFiles',
    [{ recordModule: 'Product_Categories', limit: 100 }],
    signal,
  );
  const pageCount = Math.ceil(firstPage.total / firstPage.limit);
  const remainingPages = await Promise.all(Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) =>
    callErp<FileMetadataPage>(
      accessToken,
      'searchFiles',
      [{ recordModule: 'Product_Categories', offset: (index + 1) * firstPage.limit, limit: firstPage.limit }],
      signal,
    ),
  ));
  return [...firstPage.records, ...remainingPages.flatMap((page) => page.records)] as FileMetadata[];
}

async function loadProductCategoryOptions(accessToken: string, signal: AbortSignal): Promise<ProductCategoryOption[]> {
  const [firstCategoryPage, files] = await Promise.all([
    callErp<RecordPage>(accessToken, 'listRecords', ['Product_Categories', { offset: 0, limit: 200 }], signal),
    loadCategoryImages(accessToken, signal),
  ]);
  const categoryPageCount = Math.ceil(firstCategoryPage.total / firstCategoryPage.limit);
  const remainingCategoryPages = await Promise.all(Array.from({ length: Math.max(0, categoryPageCount - 1) }, (_, index) =>
    callErp<RecordPage>(
      accessToken,
      'listRecords',
      ['Product_Categories', { offset: (index + 1) * firstCategoryPage.limit, limit: firstCategoryPage.limit }],
      signal,
    ),
  ));
  const categories = [...firstCategoryPage.records, ...remainingCategoryPages.flatMap((page) => page.records)];
  const imageByCategory = new Map<string, string>();
  files.forEach((file) => {
    if (String(file.Purpose || '').toLowerCase() === 'category' && file.Media_Type === 'IMAGE') {
      if (file.File_ID) imageByCategory.set(file.Record_ID, file.File_ID);
    }
  });
  return categories.map((category) => ({
    id: String(category.ID || ''),
    name: String(category.Category_Name || category.ID || 'Unnamed category'),
    status: String(category.Status || 'ACTIVE').toUpperCase(),
    imageFileId: imageByCategory.get(String(category.ID || '')) || '',
  }));
}

async function loadProductionProductOptions(accessToken: string, signal: AbortSignal): Promise<ProductOption[]> {
  return callErp<ProductOption[]>(accessToken, 'getProductionProductOptions', [], signal);
}

async function loadProductRecordsForCategory(accessToken: string, categoryId: string, signal: AbortSignal): Promise<ErpRecord[]> {
  const firstPage = await callErp<RecordPage>(accessToken, 'listRecords', [
    'Products',
    { offset: 0, limit: 200, filters: { Category_ID: categoryId } },
  ], signal);
  const pageCount = Math.ceil(firstPage.total / firstPage.limit);
  const remainingPages = await Promise.all(Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) =>
    callErp<RecordPage>(accessToken, 'listRecords', [
      'Products',
      { offset: (index + 1) * firstPage.limit, limit: firstPage.limit, filters: { Category_ID: categoryId } },
    ], signal),
  ));
  return [...firstPage.records, ...remainingPages.flatMap((page) => page.records)];
}

function ProductTableSkeleton({ columns, language }: { columns: string[]; language: UiLanguage }) {
  return <div
    className="table-wrap product-table-skeleton"
    role="status"
    aria-busy="true"
    aria-label={translate(language, 'Loading authorized records…')}
  >
    <table aria-hidden="true">
      <thead><tr>{columns.map((field) => <th key={field}>{translate(language, field === 'Category_ID' ? 'Product category' : field.replace(/_/g, ' '))}</th>)}<th>{translate(language, 'Actions')}</th></tr></thead>
      <tbody>{Array.from({ length: 6 }, (_, row) => <tr key={row} aria-hidden="true">
        {columns.map((field, index) => <td key={field} data-label={translate(language, field === 'Category_ID' ? 'Product category' : field.replace(/_/g, ' '))}>
          <span className={`product-skeleton-line skeleton-shimmer ${index === 2 || field === 'Description' ? 'product-skeleton-wide' : 'product-skeleton-short'}`} />
        </td>)}
        <td className="actions-cell" data-label={translate(language, 'Actions')}>
          <span className="product-skeleton-actions"><i className="skeleton-shimmer" /><i className="skeleton-shimmer" /></span>
        </td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function csvEscape(value: unknown) {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^-?\d+(\.\d+)?$/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function printBundleTicket(record: ErpRecord) {
  const bundleCode = String(record.Bundle_Code || '').trim();
  if (!bundleCode) return;
  const qrPayload = String(record.QR_Payload || `MLX-BUNDLE:${bundleCode}`);
  const [{ jsPDF }, { default: JsBarcode }] = await Promise.all([
    import('jspdf'),
    import('jsbarcode'),
  ]);
  const canvas = document.createElement('canvas');
  JsBarcode(canvas, bundleCode, {
    format: 'CODE128',
    displayValue: true,
    margin: 2,
    width: 2,
    height: 54,
    fontSize: 13,
  });
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a6' });
  const w = pdf.internal.pageSize.getWidth();
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text('MAHALAXMI ENTERPRISE', w / 2, 13, { align: 'center' });
  pdf.setFontSize(11);
  pdf.text('PRODUCTION BUNDLE TICKET', w / 2, 20, { align: 'center' });
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 9, 26, w - 18, 28);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  const lines = [
    `Bundle Code: ${bundleCode}`,
    `QR Payload: ${qrPayload}`,
    `Lot: ${String(record.Lot_Number || '—')}`,
    `Department: ${String(record.Department || '—')}`,
    `Operation: ${String(record.Operation || '—')}`,
    `Quantity: ${String(record.Quantity ?? '—')}  |  Pending: ${String(record.Pending_Qty ?? '—')}`,
    `Status: ${String(record.Status || '—')}`,
  ];
  let y = 64;
  lines.forEach((line) => {
    pdf.text(line, 10, y, { maxWidth: w - 20 });
    y += 7;
  });
  pdf.save(`${bundleCode.replace(/[^a-z0-9_-]/gi, '-')}-ticket.pdf`);
}

function BundleScannerPanel({ accessToken, language, onSelectBundle }: {
  accessToken: string;
  language: UiLanguage;
  onSelectBundle: (bundle: ErpRecord) => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BundleLookupResult | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  async function runLookup(rawCode: string) {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const found = await callErp<BundleLookupResult | null>(accessToken, 'lookupBundleByCode', [trimmed]);
      if (!found) setError('No bundle found for that code or QR payload.');
      else setResult(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bundle lookup failed.');
    } finally {
      setBusy(false);
    }
  }

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runLookup(code);
  }

  function handleCameraScan(scannedValue: string) {
    setCameraOpen(false);
    setCode(scannedValue);
    void runLookup(scannedValue);
  }

  return (
    <section className="cutting-report" aria-label="Bundle QR lookup">
      <div className="cutting-report-head">
        <div>
          <p className="eyebrow">{translate(language, 'BUNDLE & QR TRACKING')}</p>
          <h2>{translate(language, 'Scan or lookup bundle ticket')}</h2>
        </div>
        <form className="bundle-scan-form" onSubmit={lookup}>
          <input
            type="search"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={translate(language, 'Scan QR or enter BND-…')}
            aria-label={translate(language, 'Bundle code or QR payload')}
          />
          <button type="button" className="button secondary compact" onClick={() => setCameraOpen(true)} title={translate(language, 'Scan QR or barcode using camera')}>
            <Camera size={13} /> {translate(language, 'Camera')}
          </button>
          <button type="submit" className="button primary compact" disabled={busy || !code.trim()}>
            <Search size={13} /> {busy ? translate(language, 'Searching…') : translate(language, 'Find bundle')}
          </button>
        </form>
      </div>
      {cameraOpen && (
        <CameraScanModal
          language={language}
          onDetected={handleCameraScan}
          onClose={() => setCameraOpen(false)}
        />
      )}
      {error && <div className="table-error compact-error"><span>{error}</span></div>}
      {result && (
        <div className="bundle-lookup-result">
          <div>
            <b>{String(result.bundle.Bundle_Code || '—')}</b>
            <small>{result.productName || String(result.bundle.Product_ID || '—')}{result.productSku ? ` · ${result.productSku}` : ''}</small>
          </div>
          <span>Qty: <b>{formatCount(Number(result.bundle.Quantity) || 0)}</b></span>
          <span>Done: <b>{formatCount(Number(result.bundle.Completed_Qty) || 0)}</b></span>
          <span>Pending: <b>{formatCount(Number(result.bundle.Pending_Qty) || 0)}</b></span>
          <span>Machine: <b>{result.machineName || '—'}</b></span>
          <span>Worker: <b>{result.workerName || '—'}</b></span>
          <div className="bundle-lookup-actions">
            <button type="button" className="button secondary compact" onClick={() => onSelectBundle(result.bundle)}>{translate(language, 'View details')}</button>
            <button type="button" className="button secondary compact" onClick={() => { void printBundleTicket(result.bundle); }}><Download size={13} /> {translate(language, 'Ticket PDF')}</button>
          </div>
        </div>
      )}
    </section>
  );
}

function CameraScanModal({ language, onDetected, onClose }: {
  language: UiLanguage;
  onDetected: (value: string) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState('Starting camera…');
  const [supported, setSupported] = useState(true);
  const videoId = 'bundle-camera-preview';

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frameTimer: number | undefined;
    let stopped = false;

    const stopStream = () => {
      if (frameTimer !== undefined) window.clearInterval(frameTimer);
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
    };

    const Detector = (window as unknown as {
      BarcodeDetector?: new (opts?: { formats?: string[] }) => {
        detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
      };
    }).BarcodeDetector;

    if (!navigator.mediaDevices?.getUserMedia || !Detector) {
      setSupported(false);
      setStatus('Camera QR scanning is not supported in this browser. Use a USB scanner or enter the bundle code manually.');
      return () => stopStream();
    }

    const detector = new Detector({ formats: ['qr_code', 'code_128', 'ean_13', 'ean_8'] });

    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(async (mediaStream) => {
        if (stopped) {
          mediaStream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = mediaStream;
        const video = document.getElementById(videoId) as HTMLVideoElement | null;
        if (video) {
          video.srcObject = mediaStream;
          await video.play();
        }
        setStatus('Point camera at the bundle QR or barcode…');
        frameTimer = window.setInterval(async () => {
          if (stopped || !video || video.readyState < 2) return;
          try {
            const barcodes = await detector.detect(video);
            const rawValue = String(barcodes?.[0]?.rawValue || '').trim();
            if (rawValue) {
              stopped = true;
              stopStream();
              onDetected(rawValue);
            }
          } catch {
            // Keep scanning quietly on single frame decode errors.
          }
        }, 350);
      })
      .catch(() => {
        if (!stopped) {
          setSupported(false);
          setStatus('Camera access was denied or unavailable. Please allow camera permission or enter the bundle code manually.');
        }
      });

    return () => {
      stopped = true;
      stopStream();
    };
  }, [onDetected]);

  return (
    <Modal language={language} title={translate(language, 'Scan bundle QR / barcode')} onClose={onClose}>
      <div className="camera-scan-box">
        {supported && <video id={videoId} className="camera-scan-video" playsInline muted autoPlay />}
        <p className="camera-scan-status">{translate(language, status)}</p>
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>{translate(language, 'Close')}</button>
        </div>
      </div>
    </Modal>
  );
}

function formatReferenceLabel(field: string): string {
  const custom: Record<string, string> = {
    PO_ID: 'Purchase Order',
    QC_Inspection_ID: 'QC Inspection',
    Employee_Record_ID: 'Employee',
    Operator_Employee_ID: 'Operator',
    Assigned_Employee_ID: 'Assigned Employee',
    Submitted_Employee_ID: 'Submitted By',
    Approver_Employee_ID: 'Approver',
    Inspector_Employee_ID: 'Inspector',
    Rework_Batch_ID: 'Rework Batch',
    Parent_Category_ID: 'Parent Category',
  };
  return custom[field] || field.replace(/_ID$/, '').replace(/_/g, ' ');
}

function ReferenceSelect({ id, value, options, placeholder, required, disabled, language, onChange }: {
  id: string;
  value: string;
  options: ReferenceOption[];
  placeholder: string;
  required: boolean;
  disabled: boolean;
  language: UiLanguage;
  onChange: (value: string) => void;
}) {
  const hasCurrent = Boolean(value) && options.some((option) => option.id === value);
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      required={required}
      disabled={disabled}
    >
      <option value="">{translate(language, placeholder)}</option>
      {Boolean(value) && !hasCurrent && (
        <option value={value}>{value}</option>
      )}
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}{option.secondary ? ` · ${option.secondary}` : ''}{option.status === 'INACTIVE' ? ' (Inactive)' : ''}
        </option>
      ))}
    </select>
  );
}

async function invalidateModuleQueries(queryClient: ReturnType<typeof useQueryClient>, moduleName: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['records', moduleName] }),
    queryClient.invalidateQueries({ queryKey: ['files', moduleName] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] }),
    queryClient.invalidateQueries({ queryKey: ['module-ref-options'] }),
    ...(moduleName === 'Leads' || moduleName === 'Customers' ? [queryClient.invalidateQueries({ queryKey: ['lead-followup-reminders'] })] : []),
  ]);
}

function buildEmailTemplate(moduleName: string, record: ErpRecord): { subject: string; message: string } {
  const name = String(record.Customer_Name || record.Lead_Name || 'Sir/Madam');
  if (moduleName === 'Dispatch') {
    const courier = String(record.Carrier || 'Courier');
    const tracking = String(record.Tracking_Number || '');
    const status = String(record.Status || 'DISPATCHED');
    return {
      subject: `Mahalaxmi Enterprise — Order Dispatched${tracking ? ` (${tracking})` : ''}`,
      message: `Hello,\n\nYour order has been updated to: ${status}.\nCourier: ${courier}${tracking ? `\nTracking Number: ${tracking}` : ''}\n\nThank you for your business!\nMahalaxmi Enterprise`,
    };
  }
  if (moduleName === 'Quotations') {
    const quoteNo = String(record.Quotation_Number || '');
    const total = record.Total_Amount !== undefined && record.Total_Amount !== '' ? `₹${record.Total_Amount}` : '';
    return {
      subject: `Mahalaxmi Enterprise — Quotation ${quoteNo}`.trim(),
      message: `Hello ${name},\n\nPlease find your quotation update${quoteNo ? ` (${quoteNo})` : ''}${total ? ` for total amount ${total}` : ''}.\nReply to this email to confirm your order.\n\nRegards,\nMahalaxmi Enterprise`,
    };
  }
  if (moduleName === 'Leads' || moduleName === 'Customers') {
    const followup = String(record.Next_Followup_At || '').trim();
    return {
      subject: `Mahalaxmi Enterprise — Follow-up Update`,
      message: `Hello ${name},\n\nThank you for connecting with Mahalaxmi Enterprise.${followup ? `\nOur next scheduled follow-up is: ${followup}.` : ''}\nPlease let us know how we can assist you with your order.\n\nRegards,\nMahalaxmi Enterprise`,
    };
  }
  const orderNo = String(record.Order_Number || record.PO_Number || record.ID || '');
  const status = String(record.Status || '');
  const total = record.Total_Amount !== undefined && record.Total_Amount !== '' ? `₹${record.Total_Amount}` : '';
  return {
    subject: `Mahalaxmi Enterprise — Order Update ${orderNo}`.trim(),
    message: `Hello,\n\nYour order ${orderNo} status is now: ${status || 'UPDATED'}.${total ? `\nOrder Total: ${total}` : ''}\n\nThank you,\nMahalaxmi Enterprise`,
  };
}

function EmailComposeModal({ language, moduleName, record, accessToken, onClose, onSent }: {
  language: UiLanguage;
  moduleName: string;
  record: ErpRecord;
  accessToken: string;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const defaults = useMemo(() => buildEmailTemplate(moduleName, record), [moduleName, record]);
  const [to, setTo] = useState(String(record.Email || ''));
  const [subject, setSubject] = useState(defaults.subject);
  const [message, setMessage] = useState(defaults.message);
  const [error, setError] = useState('');

  const sendMutation = useMutation({
    mutationFn: () => callErp<{ sent: boolean; to: string; remainingDailyQuota?: number }>(accessToken, 'sendErpEmail', [{
      moduleName,
      recordId: String(record.ID || ''),
      to: to.trim(),
      subject: subject.trim(),
      message: message.trim(),
    }]),
    onSuccess: (result) => {
      onSent(`Email sent to ${result.to}.${result.remainingDailyQuota !== undefined ? ` Daily quota left: ${result.remainingDailyQuota}.` : ''}`);
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Email could not be sent.'),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!to.trim()) {
      setError('Enter a valid recipient email address.');
      return;
    }
    setError('');
    sendMutation.mutate();
  }

  return (
    <Modal language={language} title={`${translate(language, 'Send Email')} · ${translate(language, moduleName.replace(/_/g, ' '))}`} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="field full">
            <label className="required" htmlFor="erp-email-to">{translate(language, 'Recipient Email')}</label>
            <input id="erp-email-to" type="email" value={to} onChange={(e) => setTo(e.target.value)} required placeholder="customer@example.com" />
          </div>
          <div className="field full">
            <label className="required" htmlFor="erp-email-subject">{translate(language, 'Subject')}</label>
            <input id="erp-email-subject" type="text" value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={160} />
          </div>
          <div className="field full">
            <label className="required" htmlFor="erp-email-message">{translate(language, 'Message')}</label>
            <textarea id="erp-email-message" value={message} onChange={(e) => setMessage(e.target.value)} required maxLength={5000} rows={6} />
          </div>
          {error && <p className="dialog-error full" role="alert">{error}</p>}
        </div>
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={sendMutation.isPending}>{translate(language, 'Cancel')}</button>
          <button type="submit" className="button primary" disabled={sendMutation.isPending}>
            <Mail size={14} /> {sendMutation.isPending ? translate(language, 'Sending…') : translate(language, 'Send Email')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function BoxesIcon() {
  return <FilePlus2 size={15} />;
}

type ScheduleMeetingResult = {
  booked: boolean;
  eventId: string;
  title: string;
  startAt: string;
  whenLabel: string;
  durationMinutes: number;
  attendees: string[];
  meetLink: string;
  calendarLink: string;
  emailSent: boolean;
  remainingDailyQuota: number | null;
  mode: string;
  meetNote: string;
  followupUpdated: boolean;
};

function defaultNextMeetingSlot(): string {
  const date = new Date(Date.now() + 60 * 60_000);
  const minutes = date.getMinutes();
  const rounded = minutes <= 30 ? 30 : 60;
  date.setMinutes(rounded === 60 ? 0 : 30, 0, 0);
  if (rounded === 60) date.setHours(date.getHours() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function MeetingScheduleModal({ language, moduleName, record, accessToken, onClose, onBooked }: {
  language: UiLanguage;
  moduleName: string;
  record: ErpRecord;
  accessToken: string;
  onClose: () => void;
  onBooked: (message: string, updatedFollowup: boolean) => void;
}) {
  const partyName = String(
    record.Customer_Name || record.Lead_Name || record.Supplier_Name || record.Order_Number || record.Quotation_Number || record.PO_Number || '',
  ).trim();
  const isFollowupModule = moduleName === 'Leads' || moduleName === 'Customers';
  const [title, setTitle] = useState(
    partyName ? `Business Meeting — ${partyName}` : `Mahalaxmi Enterprise Meeting (${moduleName.replace(/_/g, ' ')})`,
  );
  const [attendees, setAttendees] = useState(String(record.Email || ''));
  const [startAt, setStartAt] = useState(defaultNextMeetingSlot);
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [description, setDescription] = useState(
    partyName ? `Discussion with ${partyName} regarding ${moduleName.replace(/_/g, ' ').toLowerCase()}.` : '',
  );
  const [createMeetLink, setCreateMeetLink] = useState(true);
  const [sendConfirmationEmail, setSendConfirmationEmail] = useState(true);
  const [updateFollowup, setUpdateFollowup] = useState(isFollowupModule);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [bookedResult, setBookedResult] = useState<ScheduleMeetingResult | null>(null);

  const bookMutation = useMutation({
    mutationFn: () => callErp<ScheduleMeetingResult>(accessToken, 'scheduleErpMeeting', [{
      moduleName,
      recordId: String(record.ID || ''),
      title: title.trim(),
      attendees: attendees.trim(),
      startAt,
      durationMinutes: Number(durationMinutes) || 30,
      description: description.trim(),
      createMeetLink,
      sendConfirmationEmail,
      updateFollowup: isFollowupModule && updateFollowup,
    }]),
    onSuccess: (result) => {
      setBookedResult(result);
      onBooked(
        `Meeting booked for ${result.whenLabel}${result.meetLink ? ' with Google Meet link' : ''}${result.emailSent ? ' & confirmation email sent' : ''}.`,
        result.followupUpdated,
      );
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Meeting could not be scheduled.'),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!attendees.trim()) {
      setError('Enter at least one valid customer or attendee email address.');
      return;
    }
    if (!startAt) {
      setError('Choose a valid meeting date and time.');
      return;
    }
    setError('');
    bookMutation.mutate();
  }

  async function copyMeetLink() {
    if (!bookedResult?.meetLink) return;
    try {
      await navigator.clipboard.writeText(bookedResult.meetLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore clipboard errors */ }
  }

  if (bookedResult) {
    return (
      <Modal language={language} title={translate(language, 'Meeting Confirmed')} onClose={onClose} wide>
        <div className="meeting-confirmed-card">
          <div className="meeting-confirmed-head">
            <Check size={18} />
            <div>
              <b>{bookedResult.title}</b>
              <small>{bookedResult.whenLabel} · {bookedResult.durationMinutes} min</small>
            </div>
          </div>
          <div className="meeting-confirmed-meta">
            <span><b>{translate(language, 'Guests')}:</b> {bookedResult.attendees.join(', ')}</span>
            <span>
              <b>{translate(language, 'Email Invite')}:</b>{' '}
              {bookedResult.emailSent
                ? translate(language, 'Branded confirmation email & Calendar invite sent')
                : translate(language, 'Google Calendar invite sent')}
            </span>
            {bookedResult.followupUpdated && (
              <span><b>{translate(language, 'Follow-up')}:</b> {translate(language, 'Automatically updated on this record')}</span>
            )}
          </div>
          {bookedResult.meetLink && (
            <div className="meeting-link-box">
              <Video size={15} />
              <a href={bookedResult.meetLink} target="_blank" rel="noopener noreferrer">{bookedResult.meetLink}</a>
              <button type="button" className="button secondary small" onClick={() => { void copyMeetLink(); }}>
                <Copy size={13} /> {copied ? translate(language, 'Copied') : translate(language, 'Copy')}
              </button>
            </div>
          )}
          {bookedResult.meetNote && (
            <p className="meeting-note">{bookedResult.meetNote}</p>
          )}
          <div className="modal-actions">
            {bookedResult.calendarLink && (
              <a href={bookedResult.calendarLink} target="_blank" rel="noopener noreferrer" className="button secondary">
                <CalendarPlus size={14} /> {translate(language, 'Open Calendar')}
              </a>
            )}
            {bookedResult.meetLink && (
              <a href={bookedResult.meetLink} target="_blank" rel="noopener noreferrer" className="button primary">
                <ExternalLink size={14} /> {translate(language, 'Join Google Meet')}
              </a>
            )}
            <button type="button" className="button secondary" onClick={onClose}>{translate(language, 'Done')}</button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal language={language} title={`${translate(language, 'Book Google Meet')} · ${translate(language, moduleName.replace(/_/g, ' '))}`} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="field full">
            <label className="required" htmlFor="erp-meet-title">{translate(language, 'Meeting Title')}</label>
            <input id="erp-meet-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160} />
          </div>
          <div className="field full">
            <label className="required" htmlFor="erp-meet-attendees">{translate(language, 'Guest Email(s)')}</label>
            <input id="erp-meet-attendees" type="text" value={attendees} onChange={(e) => setAttendees(e.target.value)} required placeholder="customer@example.com, team@example.com" />
          </div>
          <div className="field">
            <label className="required" htmlFor="erp-meet-start">{translate(language, 'Date & Time')}</label>
            <input id="erp-meet-start" type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="erp-meet-duration">{translate(language, 'Duration')}</label>
            <select id="erp-meet-duration" value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)}>
              <option value="15">15 min</option>
              <option value="30">30 min</option>
              <option value="45">45 min</option>
              <option value="60">60 min</option>
              <option value="90">90 min</option>
            </select>
          </div>
          <div className="field full">
            <label htmlFor="erp-meet-desc">{translate(language, 'Agenda / Notes')}</label>
            <textarea id="erp-meet-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} placeholder="Topics to discuss, product codes, pricing..." />
          </div>
          <div className="field full meeting-options">
            <label className="meeting-checkbox">
              <input type="checkbox" checked={createMeetLink} onChange={(e) => setCreateMeetLink(e.target.checked)} />
              <span>{translate(language, 'Generate Google Meet video link automatically')}</span>
            </label>
            <label className="meeting-checkbox">
              <input type="checkbox" checked={sendConfirmationEmail} onChange={(e) => setSendConfirmationEmail(e.target.checked)} />
              <span>{translate(language, 'Send professional confirmation email to customer')}</span>
            </label>
            {isFollowupModule && (
              <label className="meeting-checkbox">
                <input type="checkbox" checked={updateFollowup} onChange={(e) => setUpdateFollowup(e.target.checked)} />
                <span>{translate(language, 'Also update Next Follow-up reminder on this record')}</span>
              </label>
            )}
          </div>
          {error && <p className="dialog-error full" role="alert">{error}</p>}
        </div>
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={bookMutation.isPending}>{translate(language, 'Cancel')}</button>
          <button type="submit" className="button primary" disabled={bookMutation.isPending}>
            <CalendarPlus size={14} /> {bookMutation.isPending ? translate(language, 'Booking…') : translate(language, 'Book Meet & Send Invite')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

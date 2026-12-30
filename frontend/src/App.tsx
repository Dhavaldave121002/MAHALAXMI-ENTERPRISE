import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowRight,
  BadgeCheck,
  Boxes,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  CheckCircle2,
  CircleAlert,
  ClipboardCheck,
  Clock3,
  Factory,
  FileText,
  Headset,
  Handshake,
  Image,
  LayoutDashboard,
  ListTodo,
  LockKeyhole,
  LogOut,
  PackageCheck,
  PackageSearch,
  RefreshCw,
  Search,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Users,
  UsersRound,
  Wallet,
  Eye,
  EyeOff,
  type LucideIcon,
} from 'lucide-react';
import { callErp } from './api';
import AuthorizedImagePreview from './AuthorizedImagePreview';
import { getAuthBootstrap, refreshErpSession, signInWithEmail, signOutFromErp } from './auth';
import { DELIVERY_PARTNERS } from './deliveryPartners';
import ErpAssistantPanel from './ErpAssistantPanel';
import SimpleRoleHome from './SimpleRoleHome';
import SimpleOrderWizard from './SimpleOrderWizard';
import HelpGuide from './HelpGuide';
import LeadFollowupNotifier from './LeadFollowupNotifier';
import LanguagePicker from './LanguagePicker';
import { guideSteps, savedLanguage, translate, type UiLanguage } from './i18n';
import type { Bootstrap, ConnectionItem, DashboardSnapshot, GstSummary, MonthlyAccountingPage, MonthlyProfitAndLoss, ProductionSummary, ProductCard as ProductRecord, RecordPage } from './types';

const ModuleScreen = lazy(() => import('./ModuleScreen'));
const ProductLabelsPanel = lazy(() => import('./ProductLabelsPanel'));
const AdminIntegrationsPanel = lazy(() => import('./AdminIntegrationsPanel'));
const QuickMeetPanel = lazy(() => import('./QuickMeetPanel'));
const InterviewHubPanel = lazy(() => import('./InterviewHubPanel'));
const DailyTasksPanel = lazy(() => import('./DailyTasksPanel'));
const CandidateAssessmentPage = lazy(() => import('./CandidateAssessmentPage'));
const MeetingLobbyPage = lazy(() => import('./MeetingLobbyPage'));

const WORKFLOW = [
  { title: 'Purchase · Raw Material', note: 'Supplier · PO · GRN', icon: ShoppingBag, color: 'blue' },
  { title: 'Receive & Store', note: 'Inspection · Inventory', icon: Boxes, color: 'teal' },
  { title: 'Production', note: 'Cut · Stitch · Finish', icon: Factory, color: 'orange' },
  { title: 'Quality Check', note: 'Pass · Partial · Rework', icon: ClipboardCheck, color: 'green' },
  { title: 'Pack & Label', note: 'Barcode · Invoice', icon: PackageCheck, color: 'violet' },
  { title: 'List & Sell', note: 'D2C · B2B · Marketplace', icon: ShoppingBag, color: 'blue' },
  { title: 'Dispatch', note: 'Courier · Tracking', icon: Truck, color: 'teal' },
  { title: 'Returns & Service', note: 'Inspect · Replace · Refund', icon: Headset, color: 'orange' },
  { title: 'Accounts', note: 'Receipts · Settlement', icon: Wallet, color: 'green' },
  { title: 'Reports & Growth', note: 'Performance · Planning', icon: ChartNoAxesCombined, color: 'violet' },
];

const DEPARTMENTS = [
  {
    name: 'Sales & CRM',
    description: '1 · Leads, customers, quotes and B2B orders',
    icon: Handshake,
    color: 'violet',
    modules: ['Leads', 'Customers', 'Quotations', 'Sales_Orders', 'B2B_Orders', 'Sales_Targets'],
    metrics: ['Leads', 'Customers'],
  },
  {
    name: 'E-commerce & Orders',
    description: '2 · D2C, marketplace orders and listings',
    icon: ShoppingBag,
    color: 'blue',
    modules: ['D2C_Orders', 'Marketplace_Orders', 'Sales_Order_Items', 'Product_Listings'],
    metrics: ['D2C_Orders', 'Marketplace_Orders'],
  },
  {
    name: 'Purchase & Suppliers',
    description: '3 · Suppliers, purchase orders and GRN',
    icon: PackageSearch,
    color: 'orange',
    modules: ['Suppliers', 'Purchase_Orders', 'GRN', 'Purchase_Returns'],
    metrics: ['Purchase_Orders', 'GRN'],
  },
  {
    name: 'Inventory & Store',
    description: '4 · Raw materials, stock balance and transfers',
    icon: Boxes,
    color: 'teal',
    modules: ['Inventory', 'Inventory_Transactions', 'Stock_Transfers', 'Raw_Materials'],
    metrics: ['Inventory', 'Stock_Transfers'],
  },
  {
    name: 'Production & QC',
    description: '5 · Plans, bundles, machines and quality',
    icon: Factory,
    color: 'orange',
    modules: ['Production_Plans', 'Production_Batches', 'Production_Bundles', 'Production_Entries', 'Cutting_Entries', 'Machines', 'Machine_Maintenance', 'Piece_Rates', 'QC_Inspections', 'QC_Rejections'],
    metrics: ['Production_Plans', 'QC_Inspections'],
  },
  {
    name: 'Dispatch & Returns',
    description: '6 · Packing, courier dispatch and returns',
    icon: Truck,
    color: 'blue',
    modules: ['Dispatch', 'Returns'],
    metrics: ['Dispatch', 'Returns'],
  },
  {
    name: 'Accounts & Finance',
    description: '7 · Payments, expenses and settlements',
    icon: Wallet,
    color: 'green',
    modules: ['Finance', 'Expenses', 'Settlements'],
    metrics: ['Finance', 'Expenses'],
  },
  {
    name: 'Catalog & Admin',
    description: '8 · Products, users, roles and permissions',
    icon: BriefcaseBusiness,
    color: 'blue',
    modules: ['Products', 'Product_Categories', 'Product_Variants', 'Platform_Assets', 'Users', 'Roles', 'Permissions', 'Approvals', 'Audit_Logs'],
    metrics: ['Products', 'Users'],
  },
  {
    name: 'Team & Reports',
    description: '9 · Employees, tasks, daily reports and alerts',
    icon: UsersRound,
    color: 'teal',
    modules: ['Employees', 'Attendance', 'Tasks', 'Daily_Reports', 'Reports', 'Notifications'],
    metrics: ['Employees', 'Tasks'],
  },
  {
    name: 'Design & Social',
    description: '10 · Creative tasks and social media plans',
    icon: Image,
    color: 'violet',
    modules: ['Design_Tasks', 'Social_Media_Plans'],
    metrics: ['Design_Tasks', 'Social_Media_Plans'],
  },
];

const PLATFORMS = [
  { name: 'Amazon', logo: '/platform-logos/amazon.png' },
  { name: 'Flipkart', logo: '/platform-logos/flipkart.png' },
  { name: 'Meesho', logo: '/platform-logos/meesho.png' },
  { name: 'Myntra', logo: '/platform-logos/myntra.png' },
  { name: 'JioMart', logo: '/platform-logos/jiomart.png' },
  { name: 'IndiaMART', logo: '/platform-logos/indiamart.jpg' },
  { name: 'Snapdeal', logo: '' },
  { name: 'Shopsy', logo: '/platform-logos/shopsy.jpg' },
  { name: 'Walmart', logo: '/platform-logos/walmart.png' },
  { name: 'Shopify', logo: '/platform-logos/shopify.png' },
];
const SALES_ONLY_PLATFORMS = new Set(['IndiaMART']);

function isSalesTeamRole(role: string) {
  return role.toUpperCase().replace(/[\s-]+/g, '_').startsWith('SALES');
}
const STATUS_TITLES: Record<string, string> = {
  CONNECTED: 'Connected',
  TESTED_SUCCESSFULLY: 'Tested successfully',
  PENDING_CONFIGURATION: 'Pending configuration',
  AUTHENTICATION_REQUIRED: 'Authentication required',
  FAILED: 'Failed',
};

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('en-IN');
}

function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function statusClass(status: string): string {
  return status.toLowerCase().replace(/_/g, '-');
}

function connectionPill(status?: string): { label: string; className: string } {
  if (status === 'CONNECTED' || status === 'TESTED_SUCCESSFULLY') return { label: 'Live connection', className: 'is-live' };
  if (status === 'FAILED') return { label: 'Connection failed', className: 'is-failed' };
  return { label: 'Setup required', className: 'is-pending' };
}

function isSalesDashboardRole(role: string): boolean {
  return ['ECOMMERCE_EXECUTIVE', 'E_COMMERCE_EXECUTIVE'].includes(role) || role.startsWith('SALES');
}

export default function App() {
  const assessmentToken = useMemo(() => {
    try {
      const pathMatch = /^\/t\/([A-Za-z0-9_-]{8,128})\/?$/.exec(window.location.pathname);
      if (pathMatch) return pathMatch[1];
      return new URLSearchParams(window.location.search).get('assessment')?.trim() || '';
    } catch {
      return '';
    }
  }, []);
  const meetingToken = useMemo(() => {
    try {
      const pathMatch = /^\/m\/([A-Za-z0-9_-]{8,128})\/?$/.exec(window.location.pathname);
      if (pathMatch) return pathMatch[1];
      return new URLSearchParams(window.location.search).get('meeting')?.trim() || '';
    } catch {
      return '';
    }
  }, []);
  const [language, setLanguage] = useState<UiLanguage>(savedLanguage);
  const [accessToken, setAccessToken] = useState('');
  const [authReady, setAuthReady] = useState(false);
  const [authConfigured, setAuthConfigured] = useState(true);
  const [authError, setAuthError] = useState('');
  const [page, setPage] = useState<'overview' | 'department' | 'module'>('overview');
  const [simpleMode, setSimpleMode] = useState(true);
  const [showOrderWizard, setShowOrderWizard] = useState(false);
  const [department, setDepartment] = useState('');
  const [moduleName, setModuleName] = useState('');
  const [moduleSearch, setModuleSearch] = useState('');
  const queryClient = useQueryClient();

  useEffect(() => {
    window.localStorage.setItem('mahalaxmi-erp-language', language);
  }, [language]);

  useEffect(() => {
    if (assessmentToken || meetingToken) return;
    let active = true;
    getAuthBootstrap().then((result) => {
      if (!active) return;
      setAuthConfigured(result.configured);
      setAccessToken(result.session?.accessToken || '');
      setAuthReady(true);
    }).catch((error: unknown) => {
      if (!active) return;
      setAuthError(error instanceof Error ? error.message : 'Login service is unavailable.');
      setAuthReady(true);
    });
    return () => { active = false; };
  }, [assessmentToken, meetingToken]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    let retryTimer: number | undefined;
    const attemptRefresh = (allowRetry: boolean) => {
      refreshErpSession().then((session) => {
        if (!active) return;
        if (session) {
          setAccessToken(session.accessToken);
          return;
        }
        setAuthError('Your ERP session expired. Please sign in again.');
        setAccessToken('');
        queryClient.clear();
      }).catch((error: unknown) => {
        if (!active) return;
        if (allowRetry) {
          retryTimer = window.setTimeout(() => attemptRefresh(false), 5000);
          return;
        }
        setAuthError(error instanceof Error ? error.message : 'Your ERP session could not be refreshed. Please sign in again.');
        setAccessToken('');
        queryClient.clear();
      });
    };
    const timer = window.setTimeout(() => attemptRefresh(true), 10 * 60 * 1000);
    return () => {
      active = false;
      window.clearTimeout(timer);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [accessToken, queryClient]);

  const bootstrapQuery = useQuery({
    queryKey: ['bootstrap', accessToken ? 'authenticated' : 'anonymous'],
    queryFn: ({ signal }) => callErp<Bootstrap>(accessToken, 'getErpBootstrap', [], signal),
    enabled: Boolean(accessToken),
    retry: false,
  });
  const bootstrap = bootstrapQuery.data;
  const snapshotQuery = useQuery({
    queryKey: ['dashboard-snapshot', accessToken ? 'authenticated' : 'anonymous'],
    queryFn: ({ signal }) => callErp<DashboardSnapshot>(accessToken, 'getDashboardSnapshot', [], signal),
    enabled: Boolean(accessToken),
    retry: false,
  });
  const snapshot = snapshotQuery.data;

  const accessibleDepartments = useMemo(() => DEPARTMENTS.map((item) => ({
    ...item,
    visibleModules: item.modules.filter((name) => bootstrap?.modules.includes(name)),
  })).filter((item) => item.visibleModules.length > 0
    && (bootstrap?.role !== 'SUPERVISOR'
      || ['Production & QC', 'Inventory & Store', 'Dispatch & Returns'].includes(item.name))
    && (!bootstrap || !isSalesTeamRole(bootstrap.role)
      || ['Sales & CRM', 'Team & Reports'].includes(item.name))), [bootstrap]);

  const refreshMutation = useMutation({
    mutationFn: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] }),
        queryClient.invalidateQueries({ queryKey: ['records'] }),
      ]);
    },
  });

  const [recentModules, setRecentModules] = useState<string[]>([]);
  const recentStorageKey = bootstrap ? `mahalaxmi_recent_modules:${bootstrap.user}:${bootstrap.role}` : '';

  useEffect(() => {
    if (!recentStorageKey || !bootstrap) {
      setRecentModules([]);
      return;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(recentStorageKey) || '[]');
      if (Array.isArray(saved)) {
        setRecentModules(saved.filter((item): item is string => typeof item === 'string' && bootstrap.modules.includes(item)).slice(0, 5));
      }
    } catch {
      setRecentModules([]);
    }
  }, [bootstrap, recentStorageKey]);

  function showModule(name: string, initialSearch = '') {
    if (!bootstrap?.modules.includes(name)) return;
    if (page !== 'department') {
      const ownerDepartment = accessibleDepartments.find((item) => item.visibleModules.includes(name));
      if (ownerDepartment) setDepartment(ownerDepartment.name);
    }
    if (recentStorageKey) {
      setRecentModules((current) => {
        const next = [name, ...current.filter((item) => item !== name)].slice(0, 5);
        try { localStorage.setItem(recentStorageKey, JSON.stringify(next)); } catch { /* ignore storage quota */ }
        return next;
      });
    }
    setModuleName(name);
    setModuleSearch(initialSearch);
    setPage('module');
  }

  function prefetchModule(name: string) {
    if (!accessToken || !bootstrap?.modules.includes(name)) return;
    void import('./ModuleScreen');
    void queryClient.prefetchQuery({
      queryKey: ['records', name, '', '', 0],
      queryFn: ({ signal }) => callErp<RecordPage>(accessToken, 'listRecords', [name, { offset: 0, limit: 25 }], signal),
      staleTime: 45_000,
    });
  }

  async function onSignIn(email: string, password: string) {
    const session = await signInWithEmail(email, password);
    setAccessToken(session.accessToken);
    setAuthError('');
    setPage('overview');
    setDepartment('');
    setModuleName('');
    setModuleSearch('');
    queryClient.clear();
  }

  function signOut() {
    if (recentStorageKey) {
      try { localStorage.removeItem(recentStorageKey); } catch { /* ignore */ }
    }
    setRecentModules([]);
    setAccessToken('');
    setPage('overview');
    setModuleName('');
    setModuleSearch('');
    queryClient.clear();
    signOutFromErp().catch((error: unknown) => {
      setAuthError(error instanceof Error ? error.message : 'The login session could not be cleared.');
    });
  }

  const connection = bootstrap?.connection.spreadsheet;
  const pill = connectionPill(connection?.status);
  const isPendingConfig = Boolean(
    bootstrap && (bootstrap.connection.spreadsheet?.status !== 'CONNECTED' || bootstrap.connection.drive?.status !== 'CONNECTED'),
  );
  const bootError = bootstrapQuery.error instanceof Error ? bootstrapQuery.error.message : '';

  if (assessmentToken) {
    return (
      <Suspense fallback={<main className="loading-screen"><div className="loading-card">Loading assessment…</div></main>}>
        <CandidateAssessmentPage token={assessmentToken} />
      </Suspense>
    );
  }

  if (meetingToken) {
    return (
      <Suspense fallback={<main className="loading-screen"><div className="loading-card">Opening Mahalaxmi meeting room…</div></main>}>
        <MeetingLobbyPage token={meetingToken} />
      </Suspense>
    );
  }

  if (!authReady) {
    return <main className="auth-page"><div className="auth-loading"><span className="spinner" /><span>Checking your secure ERP session…</span></div></main>;
  }

  if (!accessToken) {
    return (
      <SignInScreen
        onSignIn={onSignIn}
        configurationMissing={!authConfigured}
        serviceError={authError}
        language={language}
        onLanguageChange={setLanguage}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setPage('overview')} aria-label="Mahalaxmi ERP overview">
          <span className="brand-mark"><img src="/mahalaxmi-logo.jpeg" alt="" /></span>
          <span className="brand-copy"><b>MAHALAXMI</b><small>ENTERPRISE · ERP</small></span>
        </button>
        <div className="top-title"><b>MAHALAXMI ERP</b><span>From raw material to customer delivery</span></div>
        <div className="top-actions">
          <span className={`connection-pill ${pill.className}`}><i />{translate(language, pill.label)}</span>
          <LanguagePicker language={language} onChange={setLanguage} />
          <div className="user-chip"><span className="user-avatar">{(bootstrap?.user || 'ME').slice(0, 2).toUpperCase()}</span><span><b>{bootstrap?.user || translate(language, 'Signed in')}</b><small>{translate(language, bootstrap?.role?.replace(/_/g, ' ') || 'Verifying role…')}</small></span></div>
          <button className="icon-button" onClick={() => refreshMutation.mutate()} title={translate(language, 'Refresh data')} aria-label={translate(language, 'Refresh data')} disabled={refreshMutation.isPending}><RefreshCw size={17} className={refreshMutation.isPending ? 'spin-icon' : ''} /></button>
          <button className="icon-button signout-button" onClick={signOut} title={translate(language, 'Sign out')} aria-label={translate(language, 'Sign out')}><LogOut size={16} /></button>
        </div>
      </header>

      <main className="page-shell">
        {bootstrapQuery.isPending && <LoadingState message={translate(language, 'Verifying your role and loading ERP access…')} />}
        {bootstrapQuery.isError && <ErrorState message={bootError || 'ERP access could not be verified.'} onRetry={() => bootstrapQuery.refetch()} />}
        {bootstrap && isPendingConfig && (
          <div className="setup-notice">
            <CircleAlert size={18} />
            <span><b>{translate(language, 'Backend setup is not complete.')}</b> {translate(language, 'Live business data will appear only after Apps Script, Sheets and Drive are configured and tested.')}</span>
          </div>
        )}
        {bootstrap && (
          <>
            <div className="nav-strip">
              <nav className="breadcrumbs" aria-label="Breadcrumb">
                <button onClick={() => setPage('overview')}>{translate(language, 'Overview')}</button>
                {page !== 'overview' && <><ArrowRight size={13} /><button onClick={() => setPage('department')}>{page === 'module' ? department || 'Dashboard' : department}</button></>}
                {page === 'module' && <><ArrowRight size={13} /><span>{translate(language, moduleName.replace(/_/g, ' '))}</span></>}
              </nav>
              <QuickJump
                modules={bootstrap.modules}
                language={language}
                onSelectModule={(name) => showModule(name)}
              />
            </div>

            {(bootstrap.modules.includes('Leads') || bootstrap.modules.includes('Customers')) && (
              <LeadFollowupNotifier
                accessToken={accessToken}
                cacheScope={`${bootstrap.user}:${bootstrap.role}`}
                language={language}
                canCheckLeads={bootstrap.modules.includes('Leads')}
                canCheckCustomers={bootstrap.modules.includes('Customers')}
                onOpenModule={(mod, searchText) => showModule(mod, searchText || '')}
              />
            )}

            {page === 'overview' && simpleMode && showOrderWizard && (
              <SimpleOrderWizard
                accessToken={accessToken}
                language={language}
                onClose={() => setShowOrderWizard(false)}
              />
            )}

            {page === 'overview' && simpleMode && !showOrderWizard && (
              <SimpleRoleHome
                bootstrap={bootstrap}
                snapshot={snapshot}
                language={language}
                onOpenModule={(mod) => {
                  if (mod === 'Sales_Orders' && bootstrap.role.toUpperCase().includes('SALES')) {
                    setShowOrderWizard(true);
                    return;
                  }
                  showModule(mod);
                }}
                onSwitchAdvanced={bootstrap.role === 'ADMIN' ? () => setSimpleMode(false) : undefined}
              />
            )}

            {page === 'overview' && !simpleMode && <>
              {snapshotQuery.isError && <div className="setup-notice" role="alert">
                <CircleAlert size={18} />
                <span><b>{translate(language, 'Live metrics are unavailable.')}</b> {snapshotQuery.error instanceof Error ? snapshotQuery.error.message : translate(language, 'Finish the Apps Script and Sheets setup to load business data.')}</span>
                <button className="button secondary compact" onClick={() => snapshotQuery.refetch()}>{translate(language, 'Retry')}</button>
              </div>}
              <Overview
                bootstrap={bootstrap}
                snapshot={snapshot}
                snapshotLoading={snapshotQuery.isPending}
                snapshotError={snapshotQuery.isError}
                accessToken={accessToken}
                language={language}
                departments={accessibleDepartments}
                recentModules={recentModules}
                onOpenDepartment={(name) => { setDepartment(name); setPage('department'); }}
                onOpenModule={showModule}
                onPrefetchModule={prefetchModule}
              />
            </>}

            {page === 'department' && (
              <DepartmentView
                name={department}
                department={accessibleDepartments.find((item) => item.name === department)}
                bootstrap={bootstrap}
                snapshot={snapshot}
                language={language}
                onOpenModule={showModule}
                onPrefetchModule={prefetchModule}
              />
            )}

            {page === 'module' && (
              <Suspense fallback={<LoadingState message={`Opening ${moduleName.replace(/_/g, ' ')}…`} />}>
                <ModuleScreen
                  moduleName={moduleName}
                  initialSearch={moduleSearch}
                  accessToken={accessToken}
                  bootstrap={bootstrap}
                  language={language}
                  onBack={() => setPage('department')}
                />
              </Suspense>
            )}
          </>
        )}

        {bootstrap && (
          <ErpAssistantPanel
            accessToken={accessToken}
            bootstrap={bootstrap}
            snapshot={snapshot}
            language={language}
            onOpenModule={showModule}
            floating
          />
        )}

        {bootstrap && snapshotQuery.isError && page !== 'overview' && (
          <div className="inline-error">{translate(language, 'Dashboard summary is unavailable; module records remain independently accessible.')}</div>
        )}
      </main>
      <footer className="app-footer"><span>MAHALAXMI ENTERPRISE</span><span>{translate(language, 'Private · Role controlled · Data backed')}</span></footer>
    </div>
  );
}

function SignInScreen({ onSignIn, configurationMissing, serviceError, language, onLanguageChange }: {
  onSignIn: (email: string, password: string) => Promise<void>;
  configurationMissing: boolean;
  serviceError: string;
  language: UiLanguage;
  onLanguageChange: (language: UiLanguage) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState(serviceError);
  const [statusMessage, setStatusMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setLoginError('');
    setStatusMessage('');
    try {
      await onSignIn(email, password);
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Login could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-language"><LanguagePicker language={language} onChange={onLanguageChange} /></div>
        <div className="auth-emblem"><img src="/mahalaxmi-logo.jpeg" alt="Mahalaxmi Enterprise logo" /></div>
        <p className="eyebrow">{translate(language, 'MAHALAXMI ENTERPRISE')}</p>
        <h1>{translate(language, 'One business. One connected ERP.')}</h1>
        <p className="auth-description">{translate(language, 'Sign in with your company email and password. Your Admin, Supervisor or Staff dashboard is selected from your ERP role.')}</p>
        {configurationMissing ? (
          <div className="auth-warning"><CircleAlert size={18} /><span>{translate(language, 'Company login is not configured. Ask your ERP administrator for help.')}</span></div>
        ) : (
          <form className="login-form" onSubmit={submit}>
            <label className="login-field"><span>{translate(language, 'Company email')}</span><input type="email" name="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" required maxLength={254} disabled={busy} /></label>
            <label className="login-field"><span>{translate(language, 'Password')}</span><span className="password-input"><input type={showPassword ? 'text' : 'password'} name="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={256} disabled={busy} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={translate(language, showPassword ? 'Hide password' : 'Show password')}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></span></label>
            {loginError && <p className="login-error" role="alert">{translate(language, loginError)}</p>}
            {statusMessage && <p className="login-success" role="status">{translate(language, statusMessage)}</p>}
            <button type="submit" className="button primary login-submit" disabled={busy || configurationMissing}>
              {busy ? translate(language, 'Please wait…') : translate(language, 'Sign in securely')}
            </button>
            <button type="button" className="login-link" onClick={() => { setLoginError(''); setStatusMessage('Contact your ERP administrator to reset your password.'); }}>{translate(language, 'Forgot password?')}</button>
          </form>
        )}
        <div className="auth-foot"><LockKeyhole size={14} /> {translate(language, 'Passwords are hashed by Apps Script and never stored in plaintext.')}</div>
        <div className="auth-admin-note">{translate(language, 'Accounts are created by an ERP administrator. Public registration is disabled.')}</div>
      </section>
    </main>
  );
}

function Overview({ bootstrap, snapshot, snapshotLoading, snapshotError, accessToken, language, departments, recentModules, onOpenDepartment, onOpenModule, onPrefetchModule }: {
  bootstrap: Bootstrap;
  snapshot?: DashboardSnapshot;
  snapshotLoading: boolean;
  snapshotError: boolean;
  accessToken: string;
  language: UiLanguage;
  departments: Array<(typeof DEPARTMENTS)[number] & { visibleModules: string[] }>;
  recentModules: string[];
  onOpenDepartment: (name: string) => void;
  onOpenModule: (name: string, initialSearch?: string) => void;
  onPrefetchModule: (name: string) => void;
}) {
  const [accountingMonth, setAccountingMonth] = useState(getCurrentMonth);
  const [accountingPage, setAccountingPage] = useState(0);
  const [adminTab, setAdminTab] = useState<'overview' | 'finance' | 'catalog'>('overview');
  const hasAccountingAccess = bootstrap.role === 'ADMIN'
    && (bootstrap.modules.includes('Finance') || bootstrap.modules.includes('Expenses'));
  const canViewSalesTargets = bootstrap.role === 'ADMIN' || isSalesDashboardRole(bootstrap.role);
  const canManageSalesTargets = bootstrap.role === 'ADMIN' && bootstrap.modules.includes('Sales_Targets');
  const canViewProductCatalog = bootstrap.modules.includes('Products') || isSalesDashboardRole(bootstrap.role);
  const canViewProductLabels = bootstrap.role === 'SUPERVISOR' || bootstrap.modules.includes('Product_Listings');
  const accountingQuery = useQuery({
    queryKey: ['monthly-accounting', accountingMonth, accountingPage],
    queryFn: ({ signal }) => callErp<MonthlyAccountingPage>(
      accessToken,
      'getMonthlyAccountingRecords',
      [accountingMonth, accountingPage * 50, 50],
      signal,
    ),
    enabled: hasAccountingAccess && Boolean(accountingMonth) && !snapshotLoading,
    retry: false,
  });
  const profitAndLossQuery = useQuery({
    queryKey: ['monthly-profit-and-loss', accountingMonth],
    queryFn: ({ signal }) => callErp<MonthlyProfitAndLoss>(
      accessToken,
      'getMonthlyProfitAndLoss',
      [accountingMonth],
      signal,
    ),
    enabled: bootstrap.role === 'ADMIN' && Boolean(accountingMonth),
    retry: false,
  });
  const gstQuery = useQuery({
    queryKey: ['monthly-gst-summary', accountingMonth],
    queryFn: ({ signal }) => callErp<GstSummary>(
      accessToken,
      'getGstSummary',
      [accountingMonth],
      signal,
    ),
    enabled: bootstrap.role === 'ADMIN' && Boolean(accountingMonth) && !snapshotLoading,
    retry: false,
  });
  const kpis = snapshot?.kpis;
  const stats = useMemo(() => {
    const hasAnyOrderModule = ['D2C_Orders', 'Marketplace_Orders', 'B2B_Orders'].some((m) => bootstrap.modules.includes(m));
    const hasAnyTaskModule = bootstrap.modules.includes('Tasks') || bootstrap.modules.includes('Design_Tasks');
    return [
      { visible: hasAnyOrderModule, title: 'Total orders', value: formatNumber(kpis?.totalOrders), note: 'D2C · Marketplace · B2B', icon: ShoppingBag, color: 'blue' },
      { visible: bootstrap.modules.includes('Products'), title: 'Products', value: formatNumber(kpis?.totalProducts), note: 'Master catalog', icon: PackageSearch, color: 'teal' },
      { visible: bootstrap.modules.includes('Production_Entries'), title: "Today's production", value: formatNumber(kpis?.todayProduction), note: snapshot?.today || 'From production entries', icon: Factory, color: 'orange' },
      { visible: bootstrap.modules.includes('Inventory'), title: 'Inventory units', value: formatNumber(kpis?.totalInventory), note: 'Current balance snapshots', icon: Boxes, color: 'violet' },
      { visible: bootstrap.modules.includes('Finance'), title: 'Recorded receipts', value: kpis?.settledReceipts == null ? '—' : `₹${formatNumber(kpis.settledReceipts)}`, note: 'Finance receipt transactions', icon: Wallet, color: 'green' },
      { visible: bootstrap.modules.includes('Employees'), title: 'Team members', value: formatNumber(kpis?.totalTeam), note: 'Employee records', icon: Users, color: 'blue' },
      { visible: hasAnyTaskModule, title: 'Overdue tasks', value: formatNumber(kpis?.overdueTasks), note: 'Open tasks past due date', icon: Clock3, color: 'red' },
    ].filter((item) => item.visible);
  }, [bootstrap.modules, kpis, snapshot?.today]);
  const supervisorProcessCards = useMemo(() => [
    { module: 'Production_Plans', description: 'View production targets and schedules.' },
    { module: 'Production_Batches', description: 'Review active production batches.' },
    { module: 'Production_Entries', description: 'Record actual production output.' },
    { module: 'Machines', description: 'View registered production machines.' },
    { module: 'Inventory', description: 'Check current stock balances.' },
    { module: 'Inventory_Transactions', description: 'Receive, issue, or adjust stock.' },
    { module: 'Stock_Transfers', description: 'Move stock between locations.' },
    { module: 'Raw_Materials', description: 'Review and update raw materials.' },
    { module: 'Cutting_Entries', description: 'Record product cutting and view product-wise totals.' },
    { module: 'QC_Inspections', description: 'Record product quality inspections.' },
    { module: 'QC_Rejections', description: 'Review rejected and rework quantities.' },
    { module: 'Dispatch', description: 'Process outgoing orders.' },
    { module: 'Returns', description: 'Process returned orders.' },
    { module: 'Daily_Reports', description: 'Submit and review daily shift reports.' },
  ].filter((item) => bootstrap.modules.includes(item.module)), [bootstrap.modules]);
  const productLabelsPanel = !snapshotLoading && canViewProductLabels && (
    <DeferredProductLabelsPanel
      accessToken={accessToken}
      cacheScope={`${bootstrap.user}:${bootstrap.role}`}
      language={language}
      canUpload={bootstrap.uploadableModules.includes('Product_Listings')}
    />
  );

  return (
    <>
      <section className="overview-hero">
        <div><p className="eyebrow">{translate(language, 'CONNECTED OPERATIONS')}</p><h1>{translate(language, 'Business overview')}</h1><p>{translate(language, 'Live numbers are read from your authorized ERP records—not demo data.')}</p></div>
        <div className="hero-date">
          <span>{translate(language, 'Today')}</span><b>{snapshot?.today || '—'}</b>
          {bootstrap.role === 'ADMIN' && <>
            <label htmlFor="accounting-month">{translate(language, 'Accounting month')}</label>
            <input id="accounting-month" type="month" required value={accountingMonth} onChange={(event) => {
              setAccountingMonth(event.target.value);
              setAccountingPage(0);
            }} />
          </>}
        </div>
      </section>
      <HelpGuide language={language} steps={guideSteps(language, 'overview')} />

      {bootstrap.role === 'ADMIN' && (
        <div className="admin-view-tabs" role="tablist" aria-label="Admin dashboard sections">
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'overview'}
            className={`assistant-chip ${adminTab === 'overview' ? 'is-active' : ''}`}
            onClick={() => setAdminTab('overview')}
          >
            Overview & Tools
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'finance'}
            className={`assistant-chip ${adminTab === 'finance' ? 'is-active' : ''}`}
            onClick={() => setAdminTab('finance')}
          >
            Finance, P&L & Targets
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'catalog'}
            className={`assistant-chip ${adminTab === 'catalog' ? 'is-active' : ''}`}
            onClick={() => setAdminTab('catalog')}
          >
            Products, Channels & Shipping
          </button>
        </div>
      )}

      {(bootstrap.role !== 'ADMIN' || adminTab === 'overview') && (
        <>
          <QuickActionsBar
            role={bootstrap.role}
            modules={bootstrap.modules}
            recentModules={recentModules}
            language={language}
            onOpenModule={onOpenModule}
            onPrefetchModule={onPrefetchModule}
          />

          <section className="stats-grid" aria-label="ERP overview statistics" aria-busy={snapshotLoading}>
            {stats.map((item) => <StatCard key={item.title} title={translate(language, item.title)} value={item.value} note={translate(language, item.note)} icon={item.icon} color={item.color} />)}
          </section>

          {snapshot?.alerts && (
            <BusinessAlertsStrip
              alerts={snapshot.alerts}
              modules={bootstrap.modules}
              onOpenModule={onOpenModule}
            />
          )}

          <div className="dashboard-tools-section">
            <SectionHeading
              icon={LayoutDashboard}
              title={translate(language, 'Smart tools')}
              description={translate(language, 'Tap any card to open — clean, fast, one workspace.')}
            />
            <div className="dashboard-tools-grid" aria-label="Smart ERP tools">
              <ErpAssistantPanel
                accessToken={accessToken}
                bootstrap={bootstrap}
                snapshot={snapshot}
                gst={gstQuery.data}
                pnl={profitAndLossQuery.data}
                language={language}
                onOpenModule={(mod) => onOpenModule(mod)}
              />

              <Suspense fallback={null}>
                <QuickMeetPanel accessToken={accessToken} language={language} role={bootstrap.role} />
              </Suspense>

              {bootstrap.modules.includes('Tasks') && (
                <Suspense fallback={null}>
                  <DailyTasksPanel
                    accessToken={accessToken}
                    language={language}
                    canUpdate={bootstrap.updatableModules.includes('Tasks')}
                    isAdmin={bootstrap.role === 'ADMIN'}
                    onOpenTasks={() => onOpenModule('Tasks')}
                  />
                </Suspense>
              )}

              {bootstrap.role === 'ADMIN' && (
                <Suspense fallback={null}>
                  <InterviewHubPanel accessToken={accessToken} language={language} />
                </Suspense>
              )}

              {bootstrap.role === 'ADMIN' && (
                <Suspense fallback={null}>
                  <AdminIntegrationsPanel accessToken={accessToken} language={language} />
                </Suspense>
              )}
            </div>
          </div>
        </>
      )}

      {bootstrap.role === 'ADMIN' && adminTab === 'finance' && <section className="accounting-panel">
        <SectionHeading icon={ChartNoAxesCombined} title={`${translate(language, 'Monthly profit & loss')} · ${accountingMonth}`} description={translate(language, 'Delivered orders only. Enter items and fees manually until marketplace APIs are connected. Excludes GST and settlements; subtracts product cost, marketplace/courier fees and recorded expenses.')} />
        {profitAndLossQuery.isPending ? <div className="table-state">{translate(language, 'Loading profit and loss…')}</div>
          : profitAndLossQuery.isError ? <div className="table-error"><b>{translate(language, 'Profit and loss could not be loaded.')}</b><span>{profitAndLossQuery.error instanceof Error ? profitAndLossQuery.error.message : translate(language, 'Try again.')}</span><button className="button secondary" onClick={() => profitAndLossQuery.refetch()}>{translate(language, 'Retry')}</button></div>
            : profitAndLossQuery.data && <>
              <div className="stats-grid accounting-stats">
                <StatCard title={translate(language, 'Net sales')} value={`₹${formatNumber(profitAndLossQuery.data.netSales)}`} note={`${formatNumber(profitAndLossQuery.data.recognizedOrders)} ${translate(language, 'delivered orders')} · ${translate(language, 'after discounts, refunds and GST')}`} icon={ShoppingBag} color="blue" />
                <StatCard title={translate(language, 'Product cost')} value={`₹${formatNumber(profitAndLossQuery.data.costOfGoodsSold)}`} note={translate(language, 'Saved cost snapshot at order entry')} icon={PackageSearch} color="orange" />
                <StatCard title={translate(language, 'Platform & courier fees')} value={`₹${formatNumber(profitAndLossQuery.data.platformFees + profitAndLossQuery.data.courierFees)}`} note={`${translate(language, 'Platform')}: ₹${formatNumber(profitAndLossQuery.data.platformFees)} · ${translate(language, 'Courier')}: ₹${formatNumber(profitAndLossQuery.data.courierFees)}`} icon={Truck} color="violet" />
                <StatCard title={translate(language, 'Recorded expenses')} value={`₹${formatNumber(profitAndLossQuery.data.otherExpenses)}`} note={translate(language, 'From Expenses for the selected month')} icon={Wallet} color="red" />
                <StatCard title={translate(language, 'Net profit')} value={profitAndLossQuery.data.isComplete ? `₹${formatNumber(profitAndLossQuery.data.netProfit || 0)}` : translate(language, 'Incomplete')} note={translate(language, 'Net sales − product cost − fees − expenses')} icon={ChartNoAxesCombined} color={profitAndLossQuery.data.isComplete ? 'green' : 'red'} />
              </div>
              {!profitAndLossQuery.data.isComplete && <div className="workflow-banner">
                <CircleAlert size={16} />
                <span>{translate(language, 'Profit is hidden when order item or expense data is incomplete or invalid.')} {profitAndLossQuery.data.unitemizedOrders > 0 && `${profitAndLossQuery.data.unitemizedOrders} ${translate(language, 'delivered orders need item details')}.`} {profitAndLossQuery.data.linesMissingCost > 0 && `${profitAndLossQuery.data.linesMissingCost} ${translate(language, 'order items need cost data')}.`} {profitAndLossQuery.data.invalidLines > 0 && `${profitAndLossQuery.data.invalidLines} ${translate(language, 'order item rows have invalid amounts')}.`} {profitAndLossQuery.data.invalidExpenses > 0 && `${profitAndLossQuery.data.invalidExpenses} ${translate(language, 'expense rows have invalid amounts')}.`}</span>
                {bootstrap.modules.includes('Sales_Order_Items') && <button className="button secondary compact" onClick={() => onOpenModule('Sales_Order_Items')}>{translate(language, 'Add order items')}</button>}
              </div>}
              {gstQuery.data && (
                <div className="gst-summary-strip" aria-label="GST and payables summary">
                  <article><span>Output GST ({accountingMonth})</span><b>₹{formatNumber(gstQuery.data.outputGst)}</b><small>Taxable sales: ₹{formatNumber(gstQuery.data.taxableSales)}</small></article>
                  <article><span>Input GST ({accountingMonth})</span><b>₹{formatNumber(gstQuery.data.inputGst)}</b><small>Purchases: ₹{formatNumber(gstQuery.data.purchaseTotal)}</small></article>
                  <article className={gstQuery.data.netGstPayable > 0 ? 'warn' : 'ok'}><span>Net GST payable</span><b>₹{formatNumber(gstQuery.data.netGstPayable)}</b><small>Output GST − Input GST</small></article>
                  <article className={gstQuery.data.pendingPayables > 0 ? 'warn' : 'ok'}><span>Pending supplier payables</span><b>₹{formatNumber(gstQuery.data.pendingPayables)}</b><small>Unpaid purchase orders</small></article>
                </div>
              )}
            </>}
      </section>}

      {canViewSalesTargets && <section className="sales-target-panel">
        <div className="sales-target-heading">
          <SectionHeading icon={ChartNoAxesCombined} title={`${translate(language, 'Monthly sales target')} · ${snapshot?.salesTargets?.month || getCurrentMonth()}`} description={translate(language, 'Order-count target compared with orders entered this month.')} />
          {canManageSalesTargets && <button className="button secondary" onClick={() => onOpenModule('Sales_Targets')}>{translate(language, 'Manage targets')}</button>}
        </div>
        {snapshotLoading ? (
          <div className="table-state">{translate(language, 'Loading monthly sales targets…')}</div>
        ) : snapshotError ? (
          <div className="table-state">{translate(language, 'Monthly sales targets are unavailable.')}</div>
        ) : !snapshot?.salesTargets?.configured ? (
          <div className="table-state">Sales target sheet is not set up yet. Run setupDatabaseSheets() in Apps Script.</div>
        ) : snapshot.salesTargets.rows.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Sales user</th><th>Monthly target</th><th>Orders entered</th><th>Achievement</th></tr></thead>
              <tbody>{snapshot.salesTargets.rows.map((row) => <tr key={row.email}>
                <td data-label="Sales user">{row.name}</td>
                <td data-label="Monthly target">{formatNumber(row.target)}</td>
                <td data-label="Orders entered">{formatNumber(row.actual)}</td>
                <td data-label="Achievement">{formatNumber(row.achievement)}%</td>
              </tr>)}</tbody>
            </table>
          </div>
        ) : (
          <div className="table-empty"><b>{bootstrap.role === 'ADMIN' ? 'No targets assigned for this month.' : 'No monthly target is assigned to you yet.'}</b>
            {bootstrap.role !== 'ADMIN' && <span>Ask an administrator to set your target.</span>}
          </div>
        )}
      </section>}

      {hasAccountingAccess && <section className="accounting-panel">
        <SectionHeading icon={Wallet} title={`${translate(language, 'Accounting records')} · ${accountingMonth}`} description={translate(language, 'Finance transactions and expenses for the selected month.')} />
        {accountingQuery.isPending ? <div className="table-state">Loading monthly accounting records…</div>
          : accountingQuery.isError ? <div className="table-error"><b>Accounting records could not be loaded.</b><span>{accountingQuery.error instanceof Error ? accountingQuery.error.message : 'Try again.'}</span><button className="button secondary" onClick={() => accountingQuery.refetch()}>Retry</button></div>
            : !accountingQuery.data?.records.length ? <div className="table-empty"><b>No accounting records for this month.</b></div>
              : <>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Date</th><th>Module</th><th>Type</th><th>Reference / Description</th><th>Amount</th></tr></thead>
                    <tbody>{accountingQuery.data.records.map((entry) => <tr key={`${entry.module}-${String(entry.record.ID)}`}>
                      <td>{entry.date}</td>
                      <td>{entry.module.replace(/_/g, ' ')}</td>
                      <td>{String(entry.record.Transaction_Type || entry.record.Expense_Type || '—')}</td>
                      <td>{String(entry.record.Reference_ID || entry.record.Description || '—')}</td>
                      <td>₹{formatNumber(Number(entry.record.Amount) || 0)}</td>
                    </tr>)}</tbody>
                  </table>
                </div>
                <footer className="pagination">
                  <span>{accountingQuery.data.total} record{accountingQuery.data.total === 1 ? '' : 's'} · Page {accountingPage + 1} of {Math.max(1, Math.ceil(accountingQuery.data.total / 50))}</span>
                  <div>
                    <button className="button secondary compact" onClick={() => setAccountingPage((page) => Math.max(0, page - 1))} disabled={accountingPage === 0 || accountingQuery.isFetching}>Previous</button>
                    <button className="button secondary compact" onClick={() => setAccountingPage((page) => page + 1)} disabled={(accountingPage + 1) * 50 >= accountingQuery.data.total || accountingQuery.isFetching}>Next</button>
                  </div>
                </footer>
              </>}
      </section>}

      {snapshot?.production && bootstrap.role === 'SUPERVISOR' && (
        <ProductionPerformance production={snapshot.production} today={snapshot.today} />
      )}

      {bootstrap.role === 'SUPERVISOR' ? <>
        <SectionHeading icon={Factory} title={translate(language, 'Supervisor process cards')} description={translate(language, 'Open a process directly; production plans, batches, and machines are view-only.')} />
        <section className="module-grid" aria-label="Supervisor operational processes">
          {supervisorProcessCards.map((item) => {
            const canCreate = bootstrap.creatableModules.includes(item.module);
            const canUpdate = bootstrap.updatableModules.includes(item.module);
            const accessLabel = item.module === 'Inventory_Transactions'
              ? 'Create only'
              : canCreate && canUpdate ? 'Create / update' : canCreate ? 'Create only' : canUpdate ? 'Update only' : 'View only';
            return <button className="module-card" key={item.module} onMouseEnter={() => onPrefetchModule(item.module)} onFocus={() => onPrefetchModule(item.module)} onClick={() => onOpenModule(item.module)}>
              <span className="module-icon"><ModuleIcon name={item.module} /></span>
              <span><b>{item.module.replace(/_/g, ' ')}</b><small>{item.description} {accessLabel}</small></span>
              <span className="module-count">{formatNumber(snapshot?.counts[item.module])}</span>
            </button>;
          })}
        </section>
        {productLabelsPanel}
      </> : <>
        {canViewProductCatalog && <>
          <SectionHeading icon={PackageCheck} title={translate(language, 'Product catalog')} description={translate(language, bootstrap.modules.includes('Products')
            ? 'Actual product records and uploaded Drive images.'
            : 'Read-only product images, names, SKUs, and selling prices.')}
            action={bootstrap.modules.includes('Products') && <button className="button secondary compact" onClick={() => onOpenModule('Products')}>
              <ArrowRight size={14} />{translate(language, 'View all products')}
            </button>} />
          {snapshotLoading
            ? <ProductCatalogSkeleton language={language} />
            : snapshotError
              ? <div className="table-state">{translate(language, 'Product catalog is unavailable.')}</div>
              : <section className="product-grid">
                {snapshot?.products?.length
                  ? snapshot.products.map((product) => <ProductCard
                    key={product.id}
                    product={product}
                    accessToken={accessToken}
                    cacheScope={`${bootstrap.user}:${bootstrap.role}`}
                    canOpen={bootstrap.modules.includes('Products')}
                    showStock={bootstrap.modules.includes('Inventory')}
                    onOpen={() => onOpenModule('Products')}
                  />)
                  : <EmptyCard message={translate(language, 'Product catalog is empty.')} />}
              </section>}
        </>}
        {productLabelsPanel}

        <SectionHeading icon={LayoutDashboard} title={translate(language, 'Department dashboards')} description={translate(language, 'Select a square card to open its dashboard. You’ll only see modules your role can access.')} />
        <section className="department-grid">
          {departments.length > 0 ? departments.map((item) => (
            <DepartmentCard
              key={item.name}
              department={item}
              language={language}
              onOpen={() => onOpenDepartment(item.name)}
            />
          )) : (
            <div className="setup-notice" style={{ gridColumn: '1 / -1' }} role="alert">
              <CircleAlert size={18} />
              <span>
                <b>No modules are assigned to role {bootstrap.role.replace(/_/g, ' ')}.</b>{' '}
                Deploy the latest <code>Security.gs</code> (New version) in Apps Script or grant module access in the <code>Permissions</code> sheet.
              </span>
            </div>
          )}
        </section>
      </>}

      {(bootstrap.modules.includes('Marketplace_Orders') || (isSalesTeamRole(bootstrap.role) && bootstrap.modules.includes('B2B_Orders'))) && <>
        <SectionHeading
          icon={ShoppingBag}
          title={translate(language, isSalesTeamRole(bootstrap.role) ? 'B2B & IndiaMART channels' : 'Marketplace channels')}
          description={translate(language, isSalesTeamRole(bootstrap.role) ? 'Authorized sales channels: B2B Website and IndiaMART.' : 'Marketplace order activity by platform.')}
        />
        <section className="platform-grid">
          {isSalesTeamRole(bootstrap.role) && bootstrap.modules.includes('B2B_Orders') && (
            <button className="platform-card" aria-label="B2B Website orders" title="B2B Website" onClick={() => onOpenModule('B2B_Orders')}>
              <span className="platform-mark platform-mark-fallback">
                <BriefcaseBusiness size={26} aria-hidden="true" />
              </span>
              <span style={{ display: 'block', marginTop: 6, fontSize: 11, fontWeight: 700 }}>B2B Website</span>
            </button>
          )}
          {bootstrap.modules.includes('Marketplace_Orders') && (isSalesTeamRole(bootstrap.role)
            ? PLATFORMS.filter((platform) => SALES_ONLY_PLATFORMS.has(platform.name))
            : PLATFORMS
          ).map((platform) => {
            return <button className="platform-card" key={platform.name} aria-label={`${platform.name} marketplace orders`} title={platform.name} onClick={() => onOpenModule('Marketplace_Orders', platform.name)}>
              <span className={`platform-mark${platform.logo ? '' : ' platform-mark-fallback'}`}>
                {platform.logo
                  ? <img src={platform.logo} alt={`${platform.name} logo`} loading="lazy" />
                  : <ShoppingBag size={30} aria-hidden="true" />}
              </span>
            </button>;
          })}
        </section>
      </>}

      {bootstrap.modules.includes('Dispatch') && <>
        <SectionHeading icon={Truck} title={translate(language, 'Delivery partners')} description={translate(language, 'Choose a delivery partner to view its dispatch records.')} />
        <section className="delivery-grid">
          {DELIVERY_PARTNERS.map((partner) => (
            <button
              className="delivery-card"
              key={partner.name}
              aria-label={`${partner.name} dispatches`}
              onClick={() => onOpenModule('Dispatch', partner.name)}
            >
              <span className={`delivery-mark${partner.logo ? '' : ' delivery-mark-fallback'}`}>
                {partner.logo
                  ? <img src={partner.logo} alt="" loading="lazy" />
                  : partner.mark}
              </span>
              <span className="delivery-name">{partner.name}</span>
            </button>
          ))}
        </section>
      </>}

      <SectionHeading
        icon={ShieldCheck}
        title={bootstrap.role === 'ADMIN' ? 'System alerts' : 'Connection & access status'}
        description={bootstrap.role === 'ADMIN' ? 'Only items that need attention are shown.' : 'Live status, with setup gaps called out explicitly.'}
      />
      <ConnectionGrid connection={bootstrap.connection} warningsOnly={bootstrap.role === 'ADMIN'} />

      {bootstrap.role !== 'SUPERVISOR' && <>
        <SectionHeading
          icon={ArrowDownRight}
          title="End-to-end business flow"
          description="Every stage is linked through shared records and the inventory ledger."
        />
        <section className="workflow-grid" aria-label="Business process flow">
          {WORKFLOW.map((step, index) => {
            const Icon = step.icon;
            return <div className="workflow-card" key={step.title}>
              <span className={`flow-icon ${step.color}`}><Icon size={18} /></span>
              <span className="flow-copy"><b>{step.title}</b><small>{step.note}</small></span>
              <span className="flow-number">{String(index + 1).padStart(2, '0')}</span>
            </div>;
          })}
        </section>
      </>}
    </>
  );
}

function ProductionPerformance({ production, today }: { production: ProductionSummary; today: string }) {
  const cards = [
    { title: 'Target', value: formatNumber(production.target), note: 'Today · active batches', color: 'blue' },
    { title: 'Actual', value: formatNumber(production.actual), note: 'Today · production entries', color: 'orange' },
    { title: 'Gap', value: formatNumber(production.gap), note: production.gap > 0 ? 'Quantity remaining' : 'Target achieved', color: production.gap > 0 ? 'red' : 'green' },
    { title: 'Passed', value: formatNumber(production.passed), note: 'Batch QC passed', color: 'green' },
    { title: 'Rejected', value: formatNumber(production.rejected), note: 'Batch QC rejected', color: 'red' },
    { title: 'Achievement', value: `${formatNumber(production.achievement)}%`, note: 'Actual / target', color: 'violet' },
  ];

  const sections = [
    { title: 'Machine-wise production', icon: Factory, rows: production.machines },
    { title: 'Product-wise production', icon: PackageCheck, rows: production.products },
    { title: 'Operator-wise production', icon: Users, rows: production.operators },
  ];

  return (
    <>
      <SectionHeading icon={ChartNoAxesCombined} title="Supervisor production target" description={`Daily performance for ${today}.`} />
      <section className="production-kpis" aria-label="Production target summary">
        {cards.map((card) => (
          <article className={`production-kpi ${card.color}`} key={card.title}>
            <small>{card.title}</small><b>{card.value}</b><span>{card.note}</span>
          </article>
        ))}
      </section>
      <section className="production-breakdown-grid">
        {sections.map(({ title, icon: Icon, rows }) => (
          <article className="production-breakdown" key={title}>
            <header><Icon size={16} /><b>{title}</b></header>
            {rows.length ? (
              <div className="production-table">
                {rows.map((row) => (
                  <div className="production-table-row" key={`${title}-${row.id}`}>
                    <b>{row.name}</b>
                    <span>Target <strong>{formatNumber(row.target)}</strong></span>
                    <span>Actual <strong>{formatNumber(row.actual)}</strong></span>
                    <span>Passed <strong>{formatNumber(row.passed)}</strong></span>
                    <span>Rejected <strong>{formatNumber(row.rejected)}</strong></span>
                    <span className={row.gap > 0 ? 'gap-negative' : 'gap-positive'}>
                      Gap <strong>{formatNumber(row.gap)}</strong>
                    </span>
                    <span>Achieved <strong>{formatNumber(row.achievement)}%</strong></span>
                  </div>
                ))}
              </div>
            ) : <div className="production-empty">No production data for today.</div>}
          </article>
        ))}
      </section>
    </>
  );
}

function DeferredProductLabelsPanel({ accessToken, cacheScope, language, canUpload }: {
  accessToken: string;
  cacheScope: string;
  language: UiLanguage;
  canUpload: boolean;
}) {
  const [shouldLoad, setShouldLoad] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (shouldLoad || !container) return;
    if (!('IntersectionObserver' in window)) {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setShouldLoad(true);
        observer.disconnect();
      }
    }, { rootMargin: '250px' });
    observer.observe(container);
    return () => observer.disconnect();
  }, [shouldLoad]);

  return (
    <div ref={containerRef}>
      {shouldLoad && (
        <Suspense fallback={<LoadingState message="Loading product label tools..." />}>
          <ProductLabelsPanel
            accessToken={accessToken}
            cacheScope={cacheScope}
            language={language}
            canUpload={canUpload}
          />
        </Suspense>
      )}
    </div>
  );
}

function DepartmentView({ name, department, bootstrap, snapshot, language, onOpenModule, onPrefetchModule }: {
  name: string;
  department?: (typeof DEPARTMENTS)[number] & { visibleModules: string[] };
  bootstrap: Bootstrap;
  snapshot?: DashboardSnapshot;
  language: UiLanguage;
  onOpenModule: (name: string, initialSearch?: string) => void;
  onPrefetchModule: (name: string) => void;
}) {
  if (!department) return <ErrorState message="This dashboard is not available for your role." />;
  const metrics = department.metrics.map((module) => ({
    title: translate(language, module.replace(/_/g, ' ')),
    value: formatNumber(snapshot?.counts[module]),
  }));
  return (
    <section className="department-view">
      <div className="page-heading">
        <div><p className="eyebrow">{translate(language, 'DEPARTMENT DASHBOARD')}</p><h1>{translate(language, name)}</h1><p>{translate(language, department.description)}</p></div>
        <span className="role-badge"><ShieldCheck size={14} /> {bootstrap.role.replace(/_/g, ' ')}</span>
      </div>
      <div className="department-metrics">
        {metrics.map((metric) => <div className="detail-kpi" key={metric.title}><b>{metric.value}</b><small>{metric.title}</small></div>)}
        <div className="detail-kpi"><b>{department.visibleModules.length}</b><small>Accessible modules</small></div>
      </div>
      <HelpGuide language={language} steps={guideSteps(language, 'department')} />
      <SectionHeading icon={LayoutDashboard} title={translate(language, 'Modules')} description={translate(language, 'Open a record list to search, create, update or review authorized records.')} />
      <div className="module-grid department-module-grid">
        {department.visibleModules.map((module) => (
          <button className="module-card department-module-card" key={module} onMouseEnter={() => onPrefetchModule(module)} onFocus={() => onPrefetchModule(module)} onClick={() => onOpenModule(module)}>
            <span className="department-module-top">
              <span className="module-icon"><ModuleIcon name={module} /></span>
              <span className="module-count"><b>{formatNumber(snapshot?.counts[module])}</b><small>{translate(language, 'records')}</small></span>
            </span>
            <span className="department-module-copy"><b>{translate(language, module.replace(/_/g, ' '))}</b><small>{translate(language, bootstrap.writableModules.includes(module) ? 'Read & update' : 'Read only')}</small></span>
            <ArrowRight className="department-module-arrow" size={17} aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  );
}

const StatCard = memo(function StatCard({ title, value, note, icon: Icon, color }: {
  title: string; value: string; note: string; icon: LucideIcon; color: string;
}) {
  return <article className={`stat-card ${color}`}>
    <div className="stat-top"><span className="stat-icon"><Icon size={16} /></span><span>{title}</span></div>
    <b className="stat-value">{value}</b>
    <small>{note}</small>
  </article>;
});

function SectionHeading({ icon: Icon, title, description, action }: { icon: LucideIcon; title: string; description: string; action?: ReactNode }) {
  return <div className="section-heading">
    <div className="section-heading-title"><span className="section-icon"><Icon size={16} /></span><div><h2>{title}</h2><p>{description}</p></div></div>
    {action && <div className="section-heading-action">{action}</div>}
  </div>;
}

const DepartmentCard = memo(function DepartmentCard({ department, language, onOpen }: {
  department: (typeof DEPARTMENTS)[number] & { visibleModules: string[] };
  language: UiLanguage;
  onOpen: () => void;
}) {
  const Icon = department.icon;
  return <button type="button" className={`department-card ${department.color}`} onClick={onOpen} aria-label={`${translate(language, 'Open')} ${translate(language, department.name)} ${translate(language, 'dashboard')}`}>
    <span className="department-card-top">
      <span className="department-icon" aria-hidden="true"><Icon size={28} strokeWidth={2} /></span>
      <span className="department-card-action" aria-hidden="true"><ArrowRight className="department-card-arrow" size={15} /></span>
    </span>
    <span className="department-card-copy"><b>{translate(language, department.name)}</b><small>{translate(language, department.description)}</small></span>
    <span className="department-card-count"><b>{department.visibleModules.length}</b><small>{translate(language, 'modules available')}</small></span>
  </button>;
});

const ProductCard = memo(function ProductCard({ product, accessToken, cacheScope, canOpen, showStock, onOpen }: {
  product: ProductRecord;
  accessToken: string;
  cacheScope: string;
  canOpen: boolean;
  showStock: boolean;
  onOpen: () => void;
}) {
  const imageUrl = String((product as unknown as { imageUrl?: string; Image_URL?: string }).imageUrl || (product as unknown as { Image_URL?: string }).Image_URL || '').trim();
  const card = <>
    {!product.imageFileId && imageUrl ? (
      <img src={imageUrl} alt={product.name} className="product-image" />
    ) : (
      <AuthorizedImagePreview
        accessToken={accessToken}
        cacheScope={cacheScope}
        fileId={product.imageFileId}
        alt={product.name}
        className="product-image"
        fallback={<span className="image-placeholder"><Image size={24} /><small>Product image not uploaded</small></span>}
      />
    )}
    <div className="product-details"><b>{product.name || 'Unnamed product'}</b>
      <div className="product-meta"><span>SKU · {product.sku || '—'}</span><strong>{product.price === '' ? '—' : `₹${formatNumber(Number(product.price))}`}</strong></div>
      <div className="product-meta">{showStock && <span>Stock · {product.stock === null ? 'Restricted' : formatNumber(Number(product.stock))}</span>}<span className="product-status">{product.status || '—'}</span></div>
    </div>
  </>;
  return canOpen
    ? <button className="product-card" onClick={onOpen}>{card}</button>
    : <article className="product-card">{card}</article>;
});

function QuickJump({ modules, language, onSelectModule }: {
  modules: string[];
  language: UiLanguage;
  onSelectModule: (moduleName: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return modules.slice(0, 8);
    return modules.filter((name) => {
      const label = name.replace(/_/g, ' ').toLowerCase();
      const translated = translate(language, name.replace(/_/g, ' ')).toLowerCase();
      return label.includes(q) || translated.includes(q);
    }).slice(0, 8);
  }, [modules, query, language]);

  return (
    <div className="quick-jump">
      <Search size={14} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 160)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        placeholder={translate(language, 'Quick open module (Ctrl+K)')}
        aria-label={translate(language, 'Quick open module')}
      />
      {open && matches.length > 0 && (
        <div className="quick-jump-menu" role="listbox">
          {matches.map((name) => (
            <button
              key={name}
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(event) => {
                event.preventDefault();
                onSelectModule(name);
                setQuery('');
                setOpen(false);
              }}
            >
              <ModuleIcon name={name} />
              <span>{translate(language, name.replace(/_/g, ' '))}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BusinessAlertsStrip({ alerts, modules, onOpenModule }: {
  alerts: NonNullable<DashboardSnapshot['alerts']>;
  modules: string[];
  onOpenModule: (moduleName: string) => void;
}) {
  const chips: Array<{ key: string; label: string; value: string; tone: 'warn' | 'info' | 'ok'; target: string }> = [];
  if (alerts.lowStockCount !== null && modules.includes('Raw_Materials')) {
    chips.push({ key: 'low-stock', label: 'Low raw material', value: formatNumber(alerts.lowStockCount), tone: alerts.lowStockCount > 0 ? 'warn' : 'ok', target: 'Raw_Materials' });
  }
  const firstOrderModule = ['Marketplace_Orders', 'D2C_Orders', 'B2B_Orders', 'Sales_Orders'].find((m) => modules.includes(m));
  if (alerts.pendingOrdersCount !== null && firstOrderModule) {
    chips.push({ key: 'pending-orders', label: 'Pending orders', value: formatNumber(alerts.pendingOrdersCount), tone: alerts.pendingOrdersCount > 0 ? 'info' : 'ok', target: firstOrderModule });
  }
  if (alerts.pendingDispatchCount !== null && modules.includes('Dispatch')) {
    chips.push({ key: 'pending-dispatch', label: 'Pending dispatch', value: formatNumber(alerts.pendingDispatchCount), tone: alerts.pendingDispatchCount > 0 ? 'warn' : 'ok', target: 'Dispatch' });
  }
  if (alerts.pendingProductionCount !== null && modules.includes('Production_Batches')) {
    chips.push({ key: 'pending-production', label: 'Pending batches', value: formatNumber(alerts.pendingProductionCount), tone: alerts.pendingProductionCount > 0 ? 'info' : 'ok', target: 'Production_Batches' });
  }
  if (alerts.activeBundlesCount !== null && modules.includes('Production_Bundles')) {
    chips.push({ key: 'active-bundles', label: 'Active bundles', value: formatNumber(alerts.activeBundlesCount), tone: alerts.activeBundlesCount > 0 ? 'info' : 'ok', target: 'Production_Bundles' });
  }
  if (alerts.machineAlertsCount !== null && modules.includes('Machines')) {
    chips.push({ key: 'machine-alerts', label: 'Machine alerts', value: formatNumber(alerts.machineAlertsCount), tone: alerts.machineAlertsCount > 0 ? 'warn' : 'ok', target: 'Machines' });
  }
  if (alerts.estimatedStockValue !== null && modules.includes('Inventory')) {
    chips.push({ key: 'stock-value', label: 'Est. stock value', value: `₹${formatNumber(alerts.estimatedStockValue)}`, tone: 'info', target: 'Inventory' });
  }
  if (!chips.length) return null;

  return (
    <section className="alerts-strip" aria-label="Operational alerts and stock summary">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          className={`alert-chip ${chip.tone}`}
          onClick={() => {
            if (modules.includes(chip.target)) onOpenModule(chip.target);
          }}
        >
          <span>{chip.label}</span>
          <b>{chip.value}</b>
        </button>
      ))}
    </section>
  );
}

function ProductCatalogSkeleton({ language }: { language: UiLanguage }) {
  return <section
    className="product-grid product-grid-skeleton"
    role="status"
    aria-busy="true"
    aria-label={translate(language, 'Loading product catalog…')}
  >
    {Array.from({ length: 4 }, (_, index) => <div className="product-card-skeleton" aria-hidden="true" key={index}>
      <span className="product-skeleton-image skeleton-shimmer" />
      <div className="product-skeleton-details">
        <span className="product-skeleton-line product-skeleton-title skeleton-shimmer" />
        <div className="product-skeleton-meta">
          <span className="product-skeleton-line product-skeleton-sku skeleton-shimmer" />
          <span className="product-skeleton-line product-skeleton-price skeleton-shimmer" />
        </div>
        <div className="product-skeleton-meta">
          <span className="product-skeleton-line product-skeleton-stock skeleton-shimmer" />
          <span className="product-skeleton-line product-skeleton-status skeleton-shimmer" />
        </div>
      </div>
    </div>)}
  </section>;
}

function ConnectionGrid({ connection, warningsOnly = false }: {
  connection: Bootstrap['connection'];
  warningsOnly?: boolean;
}) {
  const labels: Record<string, string> = {
    frontend: 'Vercel React frontend',
    authentication: 'Google authentication',
    spreadsheet: 'Google Sheets database',
    drive: 'Google Drive storage',
    marketplace: 'Marketplace APIs',
    platformLogos: 'Platform logo assets',
  };
  const checks = Object.entries(connection).map(([key, item]) => ({
    key,
    label: labels[key] || key,
    item,
  }));
  checks.push({
    key: 'apiProxy',
    label: 'Vercel API proxy',
    item: { status: 'CONNECTED', detail: 'Authenticated requests are routed through the same-origin serverless endpoint.' },
  });
  const visibleChecks = warningsOnly
    ? checks.filter(({ item }) => item.status !== 'CONNECTED' && item.status !== 'TESTED_SUCCESSFULLY')
    : checks;

  if (warningsOnly && checks.length > 0 && visibleChecks.length === 0) {
    return <div className="system-status-okay"><span className="status-dot" />All systems operational</div>;
  }
  if (warningsOnly && checks.length === 0) {
    return <div className="system-status-unavailable">Connection checks are unavailable.</div>;
  }
  return <div className="status-grid">
    {visibleChecks.map(({ key, label, item }) => <StatusCard key={key} label={label} item={item} />)}
  </div>;
}

function StatusCard({ label, item }: { label: string; item: ConnectionItem }) {
  return <article className={`status-card ${statusClass(item.status)}`}>
    <span className="status-dot" />
    <div><b>{label}</b><small>{item.detail}</small><em>{STATUS_TITLES[item.status] || item.status.replace(/_/g, ' ')}</em></div>
  </article>;
}

function EmptyCard({ message }: { message: string }) {
  return <div className="empty-card"><PackageSearch size={22} /><span>{message}</span></div>;
}

function ModuleIcon({ name }: { name: string }) {
  if (name.includes('Cutting')) return <Scissors size={18} />;
  if (name.includes('Order') || name.includes('Sales')) return <ShoppingBag size={18} />;
  if (name.includes('Inventory') || name.includes('Material') || name.includes('Product')) return <Boxes size={18} />;
  if (name.includes('Production') || name.includes('Machine')) return <Factory size={18} />;
  if (name.includes('Finance') || name.includes('Expense') || name.includes('Settlement')) return <Wallet size={18} />;
  if (name.includes('Dispatch') || name.includes('Return')) return <Truck size={18} />;
  if (name.includes('Employee') || name.includes('Customer') || name.includes('Lead')) return <Users size={18} />;
  if (name.includes('QC') || name.includes('Approval')) return <BadgeCheck size={18} />;
  if (name.includes('Task')) return <ListTodo size={18} />;
  return <FileText size={18} />;
}

function LoadingState({ message }: { message: string }) {
  return <div className="loading-state"><span className="spinner" /><span>{message}</span></div>;
}

function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className="error-state"><CircleAlert size={21} /><div><b>Unable to load this view</b><p>{message}</p>{onRetry && <button className="button secondary" onClick={onRetry}><RefreshCw size={14} /> Try again</button>}</div></div>;
}

const ROLE_QUICK_ACTIONS: Record<string, Array<{ module: string; label: string }>> = {
  ADMIN: [
    { module: 'Production_Bundles', label: 'Bundles & QR' },
    { module: 'Sales_Orders', label: 'Sales Orders' },
    { module: 'Approvals', label: 'Approvals' },
    { module: 'Purchase_Orders', label: 'Purchase Orders' },
    { module: 'Dispatch', label: 'Dispatch' },
    { module: 'Finance', label: 'Finance' },
  ],
  SUPERVISOR: [
    { module: 'Production_Bundles', label: 'Scan / Bundles' },
    { module: 'Production_Entries', label: 'Daily Production' },
    { module: 'Cutting_Entries', label: 'Cutting Entry' },
    { module: 'QC_Inspections', label: 'Quality Check' },
    { module: 'Machines', label: 'Machines' },
    { module: 'Dispatch', label: 'Dispatch' },
  ],
  WORKER: [
    { module: 'Production_Bundles', label: 'Scan Bundle QR' },
    { module: 'Production_Entries', label: 'Enter Work Qty' },
    { module: 'Cutting_Entries', label: 'Cutting Entry' },
    { module: 'Tasks', label: 'My Tasks' },
    { module: 'Machine_Maintenance', label: 'Report Machine Issue' },
  ],
  ACCOUNTANT: [
    { module: 'Finance', label: 'Record Payment' },
    { module: 'Expenses', label: 'Expenses' },
    { module: 'Purchase_Orders', label: 'Purchase Bills' },
    { module: 'Settlements', label: 'Settlements' },
    { module: 'Customers', label: 'Customers' },
    { module: 'Suppliers', label: 'Suppliers' },
  ],
  SALES: [
    { module: 'Leads', label: 'Add Lead' },
    { module: 'Quotations', label: 'Quotations' },
    { module: 'Customers', label: 'Customers' },
    { module: 'B2B_Orders', label: 'B2B Website' },
    { module: 'Marketplace_Orders', label: 'IndiaMART' },
    { module: 'Daily_Reports', label: 'Daily Reports' },
  ],
  SALES_TEAM: [
    { module: 'Leads', label: 'Add Lead' },
    { module: 'Quotations', label: 'Quotations' },
    { module: 'Customers', label: 'Customers' },
    { module: 'B2B_Orders', label: 'B2B Website' },
    { module: 'Marketplace_Orders', label: 'IndiaMART' },
    { module: 'Daily_Reports', label: 'Daily Reports' },
  ],
  STORE_MANAGER: [
    { module: 'Inventory', label: 'Check Stock' },
    { module: 'Inventory_Transactions', label: 'Stock In / Out' },
    { module: 'GRN', label: 'Receive Material (GRN)' },
    { module: 'Stock_Transfers', label: 'Stock Transfer' },
    { module: 'Raw_Materials', label: 'Raw Materials' },
    { module: 'Dispatch', label: 'Dispatch' },
  ],
  INVENTORY_MANAGER: [
    { module: 'Inventory', label: 'Check Stock' },
    { module: 'Inventory_Transactions', label: 'Stock In / Out' },
    { module: 'GRN', label: 'Receive Material (GRN)' },
    { module: 'Stock_Transfers', label: 'Stock Transfer' },
    { module: 'Raw_Materials', label: 'Raw Materials' },
    { module: 'Dispatch', label: 'Dispatch' },
  ],
};

function QuickActionsBar({
  role,
  modules,
  recentModules,
  language,
  onOpenModule,
  onPrefetchModule,
}: {
  role: string;
  modules: string[];
  recentModules: string[];
  language: UiLanguage;
  onOpenModule: (name: string, initialSearch?: string) => void;
  onPrefetchModule: (name: string) => void;
}) {
  const normalizedRole = role.toUpperCase().replace(/[\s-]+/g, '_');
  const preferred = ROLE_QUICK_ACTIONS[normalizedRole]
    || (normalizedRole.startsWith('SALES') || normalizedRole.includes('ECOMMERCE') || normalizedRole.includes('E_COMMERCE')
      ? ROLE_QUICK_ACTIONS.SALES
      : normalizedRole.startsWith('STORE') || normalizedRole.startsWith('INVENTORY') || normalizedRole.startsWith('WAREHOUSE')
        ? ROLE_QUICK_ACTIONS.STORE_MANAGER
        : normalizedRole.startsWith('ACCOUNT')
          ? ROLE_QUICK_ACTIONS.ACCOUNTANT
          : normalizedRole.startsWith('WORKER') || normalizedRole.startsWith('OPERATOR') || normalizedRole.startsWith('KARIGAR')
            ? ROLE_QUICK_ACTIONS.WORKER
            : []);
  const actions = preferred.filter((item) => modules.includes(item.module));
  const fallback = actions.length
    ? actions
    : modules.slice(0, 6).map((mod) => ({ module: mod, label: mod.replace(/_/g, ' ') }));
  if (!fallback.length && !recentModules.length) return null;

  return (
    <section className="quick-actions-panel" aria-label="Role quick actions">
      <div className="quick-actions-head">
        <b>{translate(language, 'Quick actions')}</b>
        <small>{translate(language, `${normalizedRole.replace(/_/g, ' ')} · 1-click daily workflow`)}</small>
      </div>
      <div className="quick-actions-grid">
        {fallback.map((item) => (
          <button
            key={item.module}
            type="button"
            className="quick-action-btn"
            onMouseEnter={() => onPrefetchModule(item.module)}
            onFocus={() => onPrefetchModule(item.module)}
            onClick={() => onOpenModule(item.module, isSalesTeamRole(role) && item.module === 'Marketplace_Orders' ? 'IndiaMART' : '')}
          >
            <ModuleIcon name={item.module} />
            <span>{translate(language, item.label)}</span>
          </button>
        ))}
      </div>
      {recentModules.length > 0 && (
        <div className="recent-modules-row" aria-label="Recently used modules">
          <span>{translate(language, 'Recent')}</span>
          {recentModules.map((mod) => (
            <button
              key={mod}
              type="button"
              className="recent-chip"
              onMouseEnter={() => onPrefetchModule(mod)}
              onClick={() => onOpenModule(mod)}
            >
              {translate(language, mod.replace(/_/g, ' '))}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

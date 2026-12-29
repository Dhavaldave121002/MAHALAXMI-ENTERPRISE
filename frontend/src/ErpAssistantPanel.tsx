import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Mic, MicOff, Sparkles } from 'lucide-react';
import { callErp, newIdempotencyKey } from './api';
import { translate, type UiLanguage } from './i18n';
import type { Bootstrap, DashboardSnapshot, GstSummary, MonthlyProfitAndLoss } from './types';

type Answer = {
  question: string;
  headline: string;
  details: string[];
  actionLabel?: string;
  actionModule?: string;
  tone?: 'ok' | 'warn' | 'info';
};

type PresetKey =
  | 'pending'
  | 'stock'
  | 'orders'
  | 'machines'
  | 'bundles'
  | 'gst'
  | 'profit'
  | 'book_order'
  | 'add_lead'
  | 'add_expense'
  | 'daily_report'
  | 'create_task'
  | 'add_employee'
  | 'owner_brief'
  | 'ecom_summary'
  | 'analytics';

function formatNum(value: number) {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value);
}

function buildAnswer(
  key: PresetKey,
  bootstrap: Bootstrap,
  snapshot: DashboardSnapshot | undefined,
  gst: GstSummary | undefined,
  pnl: MonthlyProfitAndLoss | undefined,
  language: UiLanguage,
): Answer {
  const canOpen = (mod: string) => bootstrap.modules.includes(mod);

  if (key === 'book_order') {
    const mod = canOpen('Sales_Orders') ? 'Sales_Orders' : canOpen('D2C_Orders') ? 'D2C_Orders' : undefined;
    return {
      question: translate(language, 'Book a new order'),
      headline: mod
        ? translate(language, 'Ready to book a new order.')
        : translate(language, 'Order booking is not enabled for your role.'),
      details: mod
        ? [translate(language, 'Click below to open the Order Booking form directly.')]
        : [],
      actionLabel: mod ? translate(language, mod === 'Sales_Orders' ? 'Open Sales Orders' : 'Open D2C Orders') : undefined,
      actionModule: mod,
      tone: mod ? 'ok' : 'warn',
    };
  }
  if (key === 'add_lead') {
    const mod = canOpen('Leads') ? 'Leads' : undefined;
    return {
      question: translate(language, 'Add a new lead'),
      headline: mod ? translate(language, 'Open Leads to add a new customer inquiry.') : translate(language, 'Leads module is not enabled for your role.'),
      details: [],
      actionLabel: mod ? translate(language, 'Open Leads') : undefined,
      actionModule: mod,
      tone: mod ? 'ok' : 'warn',
    };
  }
  if (key === 'add_expense') {
    const mod = canOpen('Expenses') ? 'Expenses' : undefined;
    return {
      question: translate(language, 'Record an expense'),
      headline: mod ? translate(language, 'Open Expenses to record a new expense.') : translate(language, 'Expenses module is not enabled for your role.'),
      details: [],
      actionLabel: mod ? translate(language, 'Open Expenses') : undefined,
      actionModule: mod,
      tone: mod ? 'ok' : 'warn',
    };
  }
  if (key === 'daily_report') {
    const mod = canOpen('Daily_Reports') ? 'Daily_Reports' : undefined;
    return {
      question: translate(language, 'Submit daily report'),
      headline: mod ? translate(language, 'Open Daily Reports to submit today’s work.') : translate(language, 'Daily Reports module is not enabled for your role.'),
      details: [],
      actionLabel: mod ? translate(language, 'Open Daily Reports') : undefined,
      actionModule: mod,
      tone: mod ? 'ok' : 'warn',
    };
  }
  if (key === 'create_task') {
    const mod = canOpen('Tasks') ? 'Tasks' : undefined;
    return {
      question: translate(language, 'Create or assign a task'),
      headline: mod ? translate(language, 'Open Tasks to create or update a task.') : translate(language, 'Tasks module is not enabled for your role.'),
      details: [],
      actionLabel: mod ? translate(language, 'Open Tasks') : undefined,
      actionModule: mod,
      tone: mod ? 'ok' : 'warn',
    };
  }
  if (key === 'add_employee') {
    const mod = canOpen('Employees') ? 'Employees' : undefined;
    return {
      question: translate(language, 'Add a new employee'),
      headline: mod ? translate(language, 'Fill details below to add an employee directly.') : translate(language, 'Employees module is not enabled for your role.'),
      details: [],
      actionLabel: mod ? translate(language, 'Open Employees') : undefined,
      actionModule: mod,
      tone: mod ? 'ok' : 'warn',
    };
  }
  const alerts = snapshot?.alerts;
  const kpis = snapshot?.kpis;

  if (key === 'owner_brief') {
    const details: string[] = [];
    if (kpis?.totalOrders != null) details.push(`Total orders: ${formatNum(kpis.totalOrders)}`);
    if (kpis?.todayProduction != null) details.push(`Today's production: ${formatNum(kpis.todayProduction)}`);
    if (alerts?.pendingDispatchCount != null) details.push(`Pending dispatch: ${formatNum(alerts.pendingDispatchCount)}`);
    if (kpis?.overdueTasks != null) details.push(`Overdue tasks: ${formatNum(kpis.overdueTasks)}`);
    if (alerts?.lowStockCount != null) details.push(`Low stock alerts: ${formatNum(alerts.lowStockCount)}`);
    if (pnl) {
      details.push(`Net sales: ₹${formatNum(pnl.netSales)}`);
      details.push(pnl.isComplete ? `Net profit: ₹${formatNum(pnl.netProfit || 0)}` : 'Net profit: Pending cost/expense completion');
    }
    return {
      question: translate(language, 'CEO / Owner Daily Brief'),
      headline: translate(language, 'Live executive summary across operations & finance:'),
      details,
      actionLabel: canOpen('Daily_Reports') ? translate(language, 'Open Daily Reports') : undefined,
      actionModule: canOpen('Daily_Reports') ? 'Daily_Reports' : undefined,
      tone: (kpis?.overdueTasks || 0) > 0 || (alerts?.lowStockCount || 0) > 0 ? 'warn' : 'ok',
    };
  }
  if (key === 'analytics') {
    const totalOrders = kpis?.totalOrders || 0;
    const pendingDispatch = alerts?.pendingDispatchCount || 0;
    const dispatchRate = totalOrders > 0 ? `${(((totalOrders - pendingDispatch) / totalOrders) * 100).toFixed(1)}%` : 'N/A';
    const margin = pnl?.isComplete && pnl.netSales > 0 ? `${(((pnl.netProfit || 0) / pnl.netSales) * 100).toFixed(1)}%` : 'Pending cost data';
    const details = [
      `Dispatch completion rate: ${dispatchRate}`,
      `Net profit margin: ${margin}`,
      `Today's production: ${formatNum(kpis?.todayProduction || 0)}`,
      `Overdue tasks: ${formatNum(kpis?.overdueTasks || 0)}`,
    ];
    return {
      question: translate(language, 'Custom Analytics & KPIs'),
      headline: translate(language, 'Live executive performance metrics:'),
      details,
      actionLabel: canOpen('Sales_Orders') ? translate(language, 'Open Sales Orders') : undefined,
      actionModule: canOpen('Sales_Orders') ? 'Sales_Orders' : undefined,
      tone: 'ok',
    };
  }
  if (key === 'ecom_summary') {
    const mod = canOpen('D2C_Orders') ? 'D2C_Orders' : canOpen('Marketplace_Listings') ? 'Marketplace_Listings' : undefined;
    const details: string[] = [];
    if (alerts?.pendingOrdersCount != null) details.push(`Pending orders: ${formatNum(alerts.pendingOrdersCount)}`);
    if (alerts?.pendingDispatchCount != null) details.push(`Pending dispatch: ${formatNum(alerts.pendingDispatchCount)}`);
    return {
      question: translate(language, 'E-commerce & Marketplace'),
      headline: translate(language, 'Live e-commerce orders & dispatch status:'),
      details,
      actionLabel: mod ? translate(language, mod === 'D2C_Orders' ? 'Open D2C Orders' : 'Open Marketplace Listings') : undefined,
      actionModule: mod,
      tone: 'info',
    };
  }
  if (key === 'pending') {
    const details: string[] = [];
    if (kpis?.overdueTasks != null) details.push(`${translate(language, 'Overdue tasks')}: ${formatNum(kpis.overdueTasks)}`);
    if (alerts?.pendingProductionCount != null) details.push(`Pending production: ${formatNum(alerts.pendingProductionCount)}`);
    if (alerts?.pendingOrdersCount != null) details.push(`Pending orders: ${formatNum(alerts.pendingOrdersCount)}`);
    if (alerts?.pendingDispatchCount != null) details.push(`Pending dispatch: ${formatNum(alerts.pendingDispatchCount)}`);
    const targetModule = canOpen('Tasks') ? 'Tasks' : canOpen('Production_Entries') ? 'Production_Entries' : canOpen('Production_Bundles') ? 'Production_Bundles' : undefined;
    return {
      question: translate(language, 'What work is pending today?'),
      headline: details.length
        ? translate(language, 'Live authorized pending workload summary:')
        : translate(language, 'No pending task summary is available for your role yet.'),
      details,
      actionLabel: targetModule ? translate(language, `Open ${targetModule.replace(/_/g, ' ')}`) : undefined,
      actionModule: targetModule,
      tone: (kpis?.overdueTasks || alerts?.pendingProductionCount || alerts?.pendingDispatchCount) ? 'warn' : 'ok',
    };
  }

  if (key === 'stock') {
    if (!alerts || alerts.lowStockCount == null) {
      return {
        question: translate(language, 'Which materials have low stock?'),
        headline: translate(language, 'Low-stock data is not permitted or unavailable for your role.'),
        details: [],
        tone: 'info',
      };
    }
    const details = alerts.lowStockItems.slice(0, 6).map(
      (item) => `${item.name}${item.code ? ` (${item.code})` : ''} — ${formatNum(item.available)} / ${formatNum(item.reorderLevel)} ${item.unit || ''}`.trim(),
    );
    if (alerts.estimatedStockValue != null) {
      details.push(`Estimated stock value: ₹${formatNum(alerts.estimatedStockValue)}`);
    }
    return {
      question: translate(language, 'Which materials have low stock?'),
      headline: alerts.lowStockCount > 0
        ? `${formatNum(alerts.lowStockCount)} low-stock item${alerts.lowStockCount === 1 ? '' : 's'} need attention.`
        : translate(language, 'All tracked materials are above reorder level.'),
      details,
      actionLabel: canOpen('Raw_Materials') ? translate(language, 'Open Raw Materials') : canOpen('Inventory') ? translate(language, 'Open Inventory') : undefined,
      actionModule: canOpen('Raw_Materials') ? 'Raw_Materials' : canOpen('Inventory') ? 'Inventory' : undefined,
      tone: alerts.lowStockCount > 0 ? 'warn' : 'ok',
    };
  }

  if (key === 'orders') {
    const details: string[] = [];
    if (kpis?.totalOrders != null) details.push(`${translate(language, 'Total orders')}: ${formatNum(kpis.totalOrders)}`);
    if (alerts?.pendingOrdersCount != null) details.push(`Pending orders: ${formatNum(alerts.pendingOrdersCount)}`);
    if (alerts?.pendingDispatchCount != null) details.push(`Pending dispatch: ${formatNum(alerts.pendingDispatchCount)}`);
    const targetModule = canOpen('Dispatch') ? 'Dispatch' : canOpen('Marketplace_Orders') ? 'Marketplace_Orders' : canOpen('Sales_Orders') ? 'Sales_Orders' : undefined;
    return {
      question: translate(language, 'Orders & dispatch status?'),
      headline: details.length
        ? translate(language, 'Current authorized order & dispatch snapshot:')
        : translate(language, 'Order status is not available for your role.'),
      details,
      actionLabel: targetModule ? translate(language, `Open ${targetModule.replace(/_/g, ' ')}`) : undefined,
      actionModule: targetModule,
      tone: (alerts?.pendingOrdersCount || alerts?.pendingDispatchCount) ? 'warn' : 'ok',
    };
  }

  if (key === 'machines') {
    if (!alerts || alerts.machineAlertsCount == null) {
      return {
        question: translate(language, 'Any machine alerts?'),
        headline: translate(language, 'Machine alert data is not available for your role.'),
        details: [],
        tone: 'info',
      };
    }
    const details = alerts.machineAlerts.slice(0, 6).map(
      (item) => `${item.name}${item.code ? ` (${item.code})` : ''} — ${item.reason}${item.dueDate ? ` (${item.dueDate})` : ''}`,
    );
    return {
      question: translate(language, 'Any machine alerts?'),
      headline: alerts.machineAlertsCount > 0
        ? `${formatNum(alerts.machineAlertsCount)} machine alert${alerts.machineAlertsCount === 1 ? '' : 's'} active.`
        : translate(language, 'No machine breakdowns or overdue maintenance.'),
      details,
      actionLabel: canOpen('Machines') ? translate(language, 'Open Machines') : undefined,
      actionModule: canOpen('Machines') ? 'Machines' : undefined,
      tone: alerts.machineAlertsCount > 0 ? 'warn' : 'ok',
    };
  }

  if (key === 'bundles') {
    if (!alerts || alerts.activeBundlesCount == null) {
      return {
        question: translate(language, 'Active production bundles?'),
        headline: translate(language, 'Bundle tracking is not available for your role.'),
        details: [],
        tone: 'info',
      };
    }
    return {
      question: translate(language, 'Active production bundles?'),
      headline: `${formatNum(alerts.activeBundlesCount)} active bundle${alerts.activeBundlesCount === 1 ? '' : 's'} in production.`,
      details: alerts.pendingProductionCount != null ? [`Pending production records: ${formatNum(alerts.pendingProductionCount)}`] : [],
      actionLabel: canOpen('Production_Bundles') ? translate(language, 'Open Production Bundles') : undefined,
      actionModule: canOpen('Production_Bundles') ? 'Production_Bundles' : undefined,
      tone: 'info',
    };
  }

  if (key === 'gst') {
    if (!gst) {
      return {
        question: translate(language, 'GST & supplier payables?'),
        headline: translate(language, 'GST summary is available to authorized Admin accounting view only.'),
        details: [],
        tone: 'info',
      };
    }
    return {
      question: translate(language, 'GST & supplier payables?'),
      headline: `GST summary for ${gst.month}:`,
      details: [
        `Output GST: ₹${formatNum(gst.outputGst)} (Taxable sales: ₹${formatNum(gst.taxableSales)})`,
        `Input GST: ₹${formatNum(gst.inputGst)} (Purchases: ₹${formatNum(gst.purchaseTotal)})`,
        `Net GST payable: ₹${formatNum(gst.netGstPayable)}`,
        `Pending supplier payables: ₹${formatNum(gst.pendingPayables)}`,
      ],
      actionLabel: canOpen('Purchase_Orders') ? translate(language, 'Open Purchase Orders') : undefined,
      actionModule: canOpen('Purchase_Orders') ? 'Purchase_Orders' : undefined,
      tone: gst.netGstPayable > 0 || gst.pendingPayables > 0 ? 'warn' : 'ok',
    };
  }

  if (!pnl) {
    return {
      question: translate(language, 'Monthly profit summary?'),
      headline: translate(language, 'Profit & loss is restricted to authorized Admin users.'),
      details: [],
      tone: 'info',
    };
  }
  return {
    question: translate(language, 'Monthly profit summary?'),
    headline: pnl.isComplete
      ? `Net profit: ₹${formatNum(pnl.netProfit || 0)} (${formatNum(pnl.recognizedOrders)} delivered orders).`
      : 'Profit is withheld until missing order items, costs, or expenses are completed.',
    details: [
      `Net sales: ₹${formatNum(pnl.netSales)}`,
      `Product cost: ₹${formatNum(pnl.costOfGoodsSold)}`,
      `Platform + courier fees: ₹${formatNum(pnl.platformFees + pnl.courierFees)}`,
      `Other expenses: ₹${formatNum(pnl.otherExpenses)}`,
    ],
    actionLabel: canOpen('Sales_Order_Items') ? translate(language, 'Open Sales Order Items') : undefined,
    actionModule: canOpen('Sales_Order_Items') ? 'Sales_Order_Items' : undefined,
    tone: pnl.isComplete ? 'ok' : 'warn',
  };
}

function detectIntent(query: string): PresetKey | null {
  const q = query.toLowerCase();
  if (/(book|new|create|add).*(order)|order.*(book|new|create)/.test(q)) return 'book_order';
  if (/(add|new|create).*(lead)|lead.*(add|new)/.test(q)) return 'add_lead';
  if (/(add|new|record).*(expense)|kharch|ખર્ચ|खर्च/.test(q)) return 'add_expense';
  if (/(daily.*report|submit.*report|report)/.test(q)) return 'daily_report';
  if (/(create|add|assign|new).*(task)/.test(q)) return 'create_task';
  if (/(add|new|create).*(employee|staff|worker)|employee/.test(q)) return 'add_employee';
  if (/(analytics|kpi|margin|rate|performance|metric)/.test(q)) return 'analytics';
  if (/(ecom|ecommerce|marketplace|amazon|flipkart|meesho|d2c|listing)/.test(q)) return 'ecom_summary';
  if (/(owner|ceo|brief|summary|overview|health)/.test(q)) return 'owner_brief';
  if (/(low|stock|material|fabric|reorder|સ્ટોક|स्टॉक|મટીરીયલ)/.test(q)) return 'stock';
  if (/(machine|breakdown|maint|downtime|મશીન|मशीन)/.test(q)) return 'machines';
  if (/(bundle|qr|lot|બંડલ|बंडल)/.test(q)) return 'bundles';
  if (/(gst|tax|payable|supplier|bill|જીએસટી|जीएसटी)/.test(q)) return 'gst';
  if (/(profit|loss|p&l|margin|earn|નફો|मुनाफा|लाभ)/.test(q)) return 'profit';
  if (/(order|dispatch|deliver|ship|ઓર્ડર|ऑर्डर|ડિસ્પેચ)/.test(q)) return 'orders';
  if (/(pending|work|task|overdue|today|કામ|पेन्डिंग|पेंडिंग)/.test(q)) return 'pending';
  return null;
}

export default function ErpAssistantPanel({
  accessToken,
  bootstrap,
  snapshot,
  gst,
  pnl,
  language,
  onOpenModule,
  floating = false,
}: {
  accessToken?: string;
  bootstrap: Bootstrap;
  snapshot?: DashboardSnapshot;
  gst?: GstSummary;
  pnl?: MonthlyProfitAndLoss;
  language: UiLanguage;
  onOpenModule: (moduleName: string) => void;
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [activeKey, setActiveKey] = useState<PresetKey | null>(null);
  const [matchedModule, setMatchedModule] = useState<string | null>(null);
  const [unmatched, setUnmatched] = useState(false);
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [qCustomer, setQCustomer] = useState('');
  const [qPhone, setQPhone] = useState('');
  const [qTitle, setQTitle] = useState('');
  const [qQty, setQQty] = useState('1');
  const [qAmount, setQAmount] = useState('');
  const [qNotes, setQNotes] = useState('');
  const [qChannel, setQChannel] = useState('B2B');
  const [cart, setCart] = useState<Array<{ name: string; qty: number; amount: number }>>([]);
  const [productsList, setProductsList] = useState<Array<{ name: string; price: number; imageUrl: string }>>([]);
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [savingAction, setSavingAction] = useState(false);

  useEffect(() => {
    if (!open || activeKey !== 'book_order' || !accessToken || productsList.length > 0) return;
    let cancelled = false;
    callErp<{ rows?: Array<Record<string, unknown>>; records?: Array<Record<string, unknown>> }>(
      accessToken,
      'listRecords',
      ['Products', { pageSize: 100 }],
    )
      .then((res) => {
        const list = res?.rows || res?.records || [];
        if (cancelled) return;
        const mapped = list
          .map((r) => ({
            name: String(r.product_name || r.Product_Name || r.name || r.Name || r.title || r.sku || r.SKU || '').trim(),
            price: Number(r.selling_price || r.b2b_price || r.price || r.rate || r.MRP || 0) || 0,
            imageUrl: String(r.image_url || r.Image_URL || r.image || r.photo_url || r.thumbnail || '').trim(),
          }))
          .filter((p) => p.name);
        setProductsList(mapped);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [accessToken, activeKey, open, productsList.length]);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const isActionKey =
    activeKey === 'book_order' ||
    activeKey === 'add_lead' ||
    activeKey === 'add_expense' ||
    activeKey === 'daily_report' ||
    activeKey === 'create_task' ||
    activeKey === 'add_employee';

  async function handleQuickSave(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !activeKey || !answer?.actionModule) return;
    setSavingAction(true);
    setSaveFeedback(null);
    try {
      const data: Record<string, string | number> = {};
      if (activeKey === 'book_order') {
        const items = cart.length > 0
          ? cart
          : [{ name: qTitle.trim() || 'Standard Order', qty: Number(qQty) || 1, amount: Number(qAmount) || 0 }];
        const totalQty = items.reduce((s, it) => s + it.qty, 0);
        const totalAmt = items.reduce((s, it) => s + it.amount, 0);
        data.customer_name = qCustomer.trim() || 'Walk-in Customer';
        if (qPhone.trim()) data.phone = qPhone.trim();
        data.channel = qChannel;
        data.product_name = items.map((it) => `${it.name} x${it.qty}`).join(', ');
        data.quantity = totalQty;
        data.total_amount = totalAmt;
        if (qNotes.trim()) data.notes = qNotes.trim();
      } else if (activeKey === 'add_lead') {
        data.name = qCustomer.trim() || 'New Lead';
        if (qPhone.trim()) data.phone = qPhone.trim();
        if (qNotes.trim()) data.notes = qNotes.trim();
        data.status = 'New';
      } else if (activeKey === 'add_expense') {
        data.title = qTitle.trim() || 'General Expense';
        data.amount = Number(qAmount) || 0;
        if (qNotes.trim()) data.notes = qNotes.trim();
      } else if (activeKey === 'daily_report') {
        data.summary = qTitle.trim() || qNotes.trim() || 'Daily work completed';
        if (qNotes.trim()) data.notes = qNotes.trim();
      } else if (activeKey === 'create_task') {
        data.title = qTitle.trim() || 'New Task';
        if (qNotes.trim()) data.description = qNotes.trim();
        data.status = 'Pending';
      } else if (activeKey === 'add_employee') {
        data.name = qCustomer.trim() || 'New Employee';
        if (qPhone.trim()) data.phone = qPhone.trim();
        if (qTitle.trim()) data.department = qTitle.trim();
        if (qNotes.trim()) data.notes = qNotes.trim();
        data.status = 'ACTIVE';
      }
      await callErp(accessToken, 'saveRecord', [{
        sheetName: answer.actionModule,
        data,
        idempotencyKey: newIdempotencyKey(),
      }]);
      setSaveFeedback({ ok: true, text: translate(language, 'Saved directly to ERP!') });
      setQCustomer('');
      setQPhone('');
      setQTitle('');
      setQQty('1');
      setQAmount('');
      setQNotes('');
      setCart([]);
    } catch (err) {
      setSaveFeedback({
        ok: false,
        text: err instanceof Error ? err.message : translate(language, 'Could not save record.'),
      });
    } finally {
      setSavingAction(false);
    }
  }

  const presets = useMemo(() => {
    const canOpen = (mod: string) => bootstrap.modules.includes(mod);
    const items: Array<{ key: PresetKey; label: string; visible: boolean }> = [
      { key: 'owner_brief', label: translate(language, 'Owner Brief'), visible: bootstrap.role === 'ADMIN' || Boolean(pnl) },
      { key: 'analytics', label: translate(language, 'Analytics'), visible: bootstrap.role === 'ADMIN' || Boolean(pnl) },
      { key: 'ecom_summary', label: translate(language, 'E-commerce'), visible: canOpen('D2C_Orders') || canOpen('Marketplace_Listings') },
      { key: 'book_order', label: translate(language, 'Book Order'), visible: canOpen('Sales_Orders') || canOpen('D2C_Orders') },
      { key: 'add_lead', label: translate(language, 'Add Lead'), visible: canOpen('Leads') },
      { key: 'add_expense', label: translate(language, 'Add Expense'), visible: canOpen('Expenses') },
      { key: 'daily_report', label: translate(language, 'Daily Report'), visible: canOpen('Daily_Reports') },
      { key: 'create_task', label: translate(language, 'Create Task'), visible: canOpen('Tasks') },
      { key: 'add_employee', label: translate(language, 'Add Employee'), visible: canOpen('Employees') },
      { key: 'pending', label: translate(language, 'Pending work today'), visible: true },
      { key: 'stock', label: translate(language, 'Low stock materials'), visible: snapshot?.alerts?.lowStockCount != null },
      { key: 'orders', label: translate(language, 'Orders & dispatch'), visible: snapshot?.kpis?.totalOrders != null || snapshot?.alerts?.pendingDispatchCount != null },
      { key: 'machines', label: translate(language, 'Machine alerts'), visible: snapshot?.alerts?.machineAlertsCount != null },
      { key: 'bundles', label: translate(language, 'Active bundles'), visible: snapshot?.alerts?.activeBundlesCount != null },
      { key: 'gst', label: translate(language, 'GST & payables'), visible: Boolean(gst) },
      { key: 'profit', label: translate(language, 'Profit & loss'), visible: Boolean(pnl) },
    ];
    return items.filter((item) => item.visible);
  }, [bootstrap.modules, gst, language, pnl, snapshot]);

  const answer = useMemo(() => {
    if (!activeKey) return null;
    return buildAnswer(activeKey, bootstrap, snapshot, gst, pnl, language);
  }, [activeKey, bootstrap, gst, language, pnl, snapshot]);

  function runQuery(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (/^(hi|hy|hii|hello|hey|namaste|kem cho|help)$/i.test(trimmed)) {
      setMatchedModule(null);
      setActiveKey(null);
      setUnmatched(false);
      setAiReply('Namaste! Main aapka Mahalaxmi ERP Bot hoon. Aap upar ke buttons (Owner Brief, Book Order, Add Lead, Add Expense, Create Task, Add Employee) ya Mic (🎙️) se kuch bhi kar sakte hain!');
      return;
    }
    const intent = detectIntent(trimmed);
    if (intent) {
      setMatchedModule(null);
      setUnmatched(false);
      setActiveKey(intent);
      return;
    }
    const q = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const foundMod = bootstrap.modules.find((m) =>
      m.toLowerCase().replace(/_/g, ' ').includes(q) || q.split(' ').some((w) => w.length >= 3 && m.toLowerCase().includes(w)),
    );
    if (foundMod) {
      setActiveKey(null);
      setUnmatched(false);
      setMatchedModule(foundMod);
      return;
    }
    setMatchedModule(null);
    setActiveKey(null);
    setAiReply(null);
    setUnmatched(true);
    setAiLoading(true);
    fetch('/api/ai-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: trimmed,
        context: { role: bootstrap.role, kpis: snapshot?.kpis, alerts: snapshot?.alerts },
      }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (res?.configured && res?.reply) {
          setUnmatched(false);
          setAiReply(res.reply);
        }
      })
      .catch(() => {})
      .finally(() => setAiLoading(false));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    runQuery(input);
  }

  function startVoiceCommand() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec || listening) return;
    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
    };
    rec.lang = language === 'gu' ? 'gu-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(transcript);
        runQuery(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }

  if (floating && !open) {
    return (
      <div className="assistant-floating-wrap">
        <button
          type="button"
          className="assistant-fab"
          onClick={() => setOpen(true)}
          aria-label={translate(language, 'Open ERP Bot')}
        >
          <span className="assistant-fab-dot" aria-hidden="true" />
          <Sparkles size={16} aria-hidden="true" />
          <span>{translate(language, 'ERP Bot')}</span>
        </button>
      </div>
    );
  }

  return (
    <section
      className={floating ? 'assistant-panel assistant-floating-drawer' : 'assistant-panel'}
      aria-label="Read-only ERP smart assistant"
    >
      <button
        type="button"
        className="assistant-toggle"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
      >
        <span className="assistant-title">
          <Sparkles size={15} aria-hidden="true" />
          <b>{translate(language, 'Smart ERP Assistant')}</b>
          <small>{translate(language, 'Read-only · Live authorized ERP data only')}</small>
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {open && (
        <div className="assistant-body">
          <div className="assistant-chips">
            {presets.map((preset) => (
              <button
                key={preset.key}
                type="button"
                className={`assistant-chip${activeKey === preset.key ? ' is-active' : ''}`}
                onClick={() => {
                  setUnmatched(false);
                  setMatchedModule(null);
                  setSaveFeedback(null);
                  setActiveKey(preset.key);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <form className="assistant-form" onSubmit={onSubmit}>
            <input
              type="search"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={
                listening
                  ? translate(language, 'Listening… speak now')
                  : translate(language, 'Ask or speak: book order, low stock, pending…')
              }
              aria-label={translate(language, 'Ask ERP assistant')}
            />
            <button
              type="button"
              className={`button secondary compact${listening ? ' is-active' : ''}`}
              onClick={startVoiceCommand}
              title={translate(language, 'Voice command')}
              aria-label={translate(language, 'Voice command')}
            >
              {listening ? <MicOff size={14} /> : <Mic size={14} />}
            </button>
            <button type="submit" className="button primary compact" disabled={!input.trim()}>
              {translate(language, 'Check')}
            </button>
          </form>
          {bootstrap.modules.length > 0 && (
            <div className="assistant-quick-form" style={{ marginTop: 8 }}>
              <select
                value=""
                onChange={(e) => {
                  const mod = e.target.value;
                  if (!mod) return;
                  onOpenModule(mod);
                  if (floating) setOpen(false);
                }}
                aria-label="Quick open any module"
              >
                <option value="">{translate(language, 'Quick open any module...')}</option>
                {bootstrap.modules.map((mod) => (
                  <option key={mod} value={mod}>
                    {mod.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
          )}
          {matchedModule && (
            <div className="assistant-answer ok">
              <b>{translate(language, 'Found matching module:')} {matchedModule.replace(/_/g, ' ')}</b>
              <button
                type="button"
                className="button primary compact"
                style={{ marginTop: 8 }}
                onClick={() => {
                  onOpenModule(matchedModule);
                  if (floating) setOpen(false);
                }}
              >
                {translate(language, 'Open')} {matchedModule.replace(/_/g, ' ')} <ArrowRight size={13} />
              </button>
            </div>
          )}
          {aiLoading && (
            <div className="assistant-answer info">
              <p>{translate(language, 'Thinking…')}</p>
            </div>
          )}
          {aiReply && (
            <div className="assistant-answer ok">
              <b>{translate(language, 'ERP AI')}</b>
              <p style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{aiReply}</p>
            </div>
          )}
          {unmatched && !aiLoading && (
            <div className="assistant-answer info">
              <p>{translate(language, 'Try one of the quick questions above (stock, pending work, orders, machines, bundles, GST, or profit). This assistant only reads real authorized ERP data and never guesses or modifies records.')}</p>
            </div>
          )}
          {answer && (
            <div className={`assistant-answer ${answer.tone || 'info'}`}>
              <b>{answer.headline}</b>
              {answer.details.length > 0 && (
                <ul>
                  {answer.details.map((line) => <li key={line}>{line}</li>)}
                </ul>
              )}
              {answer.actionModule && answer.actionLabel && (
                <button
                  type="button"
                  className="button secondary compact"
                  onClick={() => {
                    onOpenModule(answer.actionModule!);
                    if (floating) setOpen(false);
                  }}
                >
                  {answer.actionLabel} <ArrowRight size={13} />
                </button>
              )}
              {isActionKey && answer.actionModule && accessToken && (
                <form className="assistant-quick-form" onSubmit={handleQuickSave}>
                  {(activeKey === 'book_order' || activeKey === 'add_lead' || activeKey === 'add_employee') && (
                    <div className="assistant-quick-row">
                      <input
                        type="text"
                        value={qCustomer}
                        onChange={(e) => setQCustomer(e.target.value)}
                        placeholder={
                          activeKey === 'add_employee'
                            ? translate(language, 'Employee full name')
                            : translate(language, 'Customer / Party name')
                        }
                        required
                      />
                      <input
                        type="text"
                        value={qPhone}
                        onChange={(e) => setQPhone(e.target.value)}
                        placeholder={translate(language, 'Phone number')}
                      />
                    </div>
                  )}
                  {activeKey === 'book_order' && (
                    <select value={qChannel} onChange={(e) => setQChannel(e.target.value)} aria-label="Order Channel">
                      <option value="B2B">B2B Order</option>
                      <option value="D2C">D2C / Website</option>
                      <option value="Amazon">Amazon</option>
                      <option value="Flipkart">Flipkart</option>
                      <option value="Meesho">Meesho</option>
                    </select>
                  )}
                  {activeKey === 'book_order' && (
                    <>
                      <input
                        type="text"
                        value={qTitle}
                        onFocus={() => setShowProductDropdown(true)}
                        onChange={(e) => {
                          setQTitle(e.target.value);
                          setShowProductDropdown(true);
                        }}
                        placeholder={
                          productsList.length > 0
                            ? translate(language, 'Search & select product...')
                            : translate(language, 'Loading products...')
                        }
                        required={cart.length === 0}
                      />
                      {showProductDropdown && productsList.length > 0 && (
                        <div className="assistant-product-results">
                          {productsList
                            .filter((p) => !qTitle.trim() || p.name.toLowerCase().includes(qTitle.trim().toLowerCase()))
                            .slice(0, 12)
                            .map((p) => (
                              <button
                                key={p.name}
                                type="button"
                                className={`assistant-product-item${qTitle === p.name ? ' is-selected' : ''}`}
                                onClick={() => {
                                  setQTitle(p.name);
                                  if (p.price > 0) setQAmount(String(p.price * (Number(qQty) || 1)));
                                  setShowProductDropdown(false);
                                }}
                              >
                                {p.imageUrl ? (
                                  <img src={p.imageUrl} alt={p.name} className="assistant-product-thumb" />
                                ) : (
                                  <span className="assistant-product-thumb" aria-hidden="true" />
                                )}
                                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {p.name}
                                </span>
                                {p.price > 0 && <b style={{ fontSize: 11 }}>₹{p.price}</b>}
                              </button>
                            ))}
                        </div>
                      )}
                    </>
                  )}
                  {(activeKey === 'add_expense' || activeKey === 'daily_report' || activeKey === 'create_task' || activeKey === 'add_employee') && (
                    <input
                      type="text"
                      value={qTitle}
                      onChange={(e) => setQTitle(e.target.value)}
                      placeholder={
                        activeKey === 'daily_report'
                          ? translate(language, 'Today work summary')
                          : activeKey === 'add_employee'
                            ? translate(language, 'Department / Role (e.g. Sales, Production)')
                            : translate(language, 'Title / Description')
                      }
                      required={activeKey !== 'add_employee'}
                    />
                  )}
                  {activeKey === 'book_order' && (
                    <>
                      <div className="assistant-quick-row">
                        <input type="number" min={1} value={qQty} onChange={(e) => setQQty(e.target.value)} placeholder="Qty" />
                        <input type="number" min={0} value={qAmount} onChange={(e) => setQAmount(e.target.value)} placeholder="Amount ₹" />
                      </div>
                      <button
                        type="button"
                        className="button secondary compact"
                        onClick={() => {
                          if (!qTitle.trim()) return;
                          setCart((prev) => [...prev, { name: qTitle.trim(), qty: Number(qQty) || 1, amount: Number(qAmount) || 0 }]);
                          setQTitle('');
                          setQQty('1');
                          setQAmount('');
                        }}
                      >
                        + {translate(language, 'Add to Cart')}
                      </button>
                      {cart.length > 0 && (
                        <div className="assistant-cart-list">
                          {cart.map((item, idx) => (
                            <div key={`${item.name}-${idx}`} className="assistant-cart-item">
                              <span>{item.name} × {item.qty} (₹{item.amount})</span>
                              <button
                                type="button"
                                className="assistant-cart-remove"
                                onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                                aria-label="Remove item"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                  {activeKey === 'add_expense' && (
                    <input type="number" min={0} value={qAmount} onChange={(e) => setQAmount(e.target.value)} placeholder="Amount ₹" required />
                  )}
                  <input
                    type="text"
                    value={qNotes}
                    onChange={(e) => setQNotes(e.target.value)}
                    placeholder={translate(language, 'Notes (optional)')}
                  />
                  <button type="submit" className="button primary compact" disabled={savingAction}>
                    {savingAction ? translate(language, 'Saving...') : translate(language, 'Save Now')}
                  </button>
                  {saveFeedback && (
                    <div style={{ fontSize: 12, fontWeight: 600, color: saveFeedback.ok ? '#15803d' : '#b91c1c' }}>
                      {saveFeedback.text}
                    </div>
                  )}
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

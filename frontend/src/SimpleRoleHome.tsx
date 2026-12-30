import { AlertTriangle, CheckCircle2, ClipboardList, Clock, IndianRupee, Package, Play, PlusCircle, QrCode, ShieldCheck, ShoppingBag, Truck, Users } from 'lucide-react';
import type { UiLanguage } from './i18n';
import type { Bootstrap, DashboardSnapshot } from './types';

type RoleKind = 'worker' | 'packing' | 'sales' | 'admin';

function detectRoleKind(role: string): RoleKind {
  const r = String(role || '').toUpperCase();
  if (r === 'ADMIN') return 'admin';
  if (r.includes('PACK') || r === 'SUPERVISOR') return 'packing';
  if (r.includes('SALES')) return 'sales';
  return 'worker';
}

const LABELS = {
  gu: {
    workerTitle: 'મારું આજનું કામ',
    packingTitle: 'પેકિંગ અને ડિસ્પેચ',
    salesTitle: 'સેલ્સ અને ઓર્ડર',
    adminTitle: 'માલિક ડેશબોર્ડ',
    myWork: 'મારું કામ',
    startWork: 'શરૂ કરો',
    finishWork: 'પૂરું થયું',
    reportProblem: 'સમસ્યા જણાવો',
    ordersToPack: 'પેક કરવાના ઓર્ડર',
    qrScan: 'QR સ્કેન',
    packed: 'પેક થઈ ગયું',
    dispatched: 'રવાના થયું',
    newOrder: 'નવો ઓર્ડર',
    customers: 'ગ્રાહક',
    orderStatus: 'ઓર્ડર સ્ટેટસ',
    todayOrders: 'આજના ઓર્ડર',
    lateWork: 'મોડું કામ',
    lowStock: 'ઓછો સ્ટોક',
    pendingPayments: 'બાકી પેમેન્ટ',
    approvals: 'મંજૂરી',
    advancedView: 'એડવાન્સ વ્યૂ (બધું જુઓ)',
    done: 'પૂરું',
    running: 'ચાલુ',
    late: 'મોડું / ઓછું',
  },
  hi: {
    workerTitle: 'मेरा आज का काम',
    packingTitle: 'पैकिंग और डिस्पैच',
    salesTitle: 'सेल्स और ऑर्डर',
    adminTitle: 'मालिक डैशबोर्ड',
    myWork: 'मेरा काम',
    startWork: 'शुरू करें',
    finishWork: 'पूरा हुआ',
    reportProblem: 'समस्या बताएं',
    ordersToPack: 'पैक करने के ऑर्डर',
    qrScan: 'QR स्कैन',
    packed: 'पैक हो गया',
    dispatched: 'रवाना हुआ',
    newOrder: 'नया ऑर्डर',
    customers: 'ग्राहक',
    orderStatus: 'ऑर्डर स्टेटस',
    todayOrders: 'आज के ऑर्डर',
    lateWork: 'देर से काम',
    lowStock: 'कम स्टॉक',
    pendingPayments: 'बाकी पेमेंट',
    approvals: 'मंजूरी',
    advancedView: 'एडवांस व्यू (सब देखें)',
    done: 'पूरा',
    running: 'चालू',
    late: 'देर / कम',
  },
  en: {
    workerTitle: 'My Work Today',
    packingTitle: 'Packing & Dispatch',
    salesTitle: 'Sales & Orders',
    adminTitle: 'Owner Home',
    myWork: 'My Work',
    startWork: 'Start',
    finishWork: 'Finish',
    reportProblem: 'Report Problem',
    ordersToPack: 'Orders to Pack',
    qrScan: 'QR Scan',
    packed: 'Packed',
    dispatched: 'Dispatched',
    newOrder: 'New Order',
    customers: 'Customers',
    orderStatus: 'Order Status',
    todayOrders: "Today's Orders",
    lateWork: 'Late Work',
    lowStock: 'Low Stock',
    pendingPayments: 'Pending Payments',
    approvals: 'Approvals',
    advancedView: 'Advanced view',
    done: 'Done',
    running: 'Running',
    late: 'Late / Low',
  },
};

export default function SimpleRoleHome({
  bootstrap,
  snapshot,
  language,
  onOpenModule,
  onSwitchAdvanced,
}: {
  bootstrap: Bootstrap;
  snapshot?: DashboardSnapshot;
  language: UiLanguage;
  onOpenModule: (moduleName: string) => void;
  onSwitchAdvanced?: () => void;
}) {
  const t = LABELS[language] || LABELS.gu;
  const kind = detectRoleKind(bootstrap.role);
  const pickMod = (candidates: string[]) => candidates.find((m) => bootstrap.modules.includes(m)) || candidates[0];

  const kpis = snapshot?.kpis;
  const alerts = snapshot?.alerts;

  const title =
    kind === 'admin'
      ? t.adminTitle
      : kind === 'packing'
        ? t.packingTitle
        : kind === 'sales'
          ? t.salesTitle
          : t.workerTitle;

  const buttons =
    kind === 'worker'
      ? [
          { label: t.myWork, icon: <ClipboardList size={24} />, mod: pickMod(['Tasks', 'Production_Entries']), tone: 'blue' },
          { label: t.startWork, icon: <Play size={24} />, mod: pickMod(['Production_Entries', 'Tasks']), tone: 'warn' },
          { label: t.finishWork, icon: <CheckCircle2 size={24} />, mod: pickMod(['Daily_Reports', 'Production_Entries']), tone: 'ok' },
          { label: t.reportProblem, icon: <AlertTriangle size={24} />, mod: pickMod(['Machines', 'Quality_Checks', 'Tasks']), tone: 'danger' },
        ]
      : kind === 'packing'
        ? [
            { label: t.ordersToPack, icon: <Package size={24} />, mod: pickMod(['Sales_Orders', 'D2C_Orders', 'Dispatch']), tone: 'blue' },
            { label: t.qrScan, icon: <QrCode size={24} />, mod: pickMod(['Production_Bundles', 'Dispatch']), tone: 'warn' },
            { label: t.packed, icon: <CheckCircle2 size={24} />, mod: pickMod(['Dispatch', 'Sales_Orders']), tone: 'ok' },
            { label: t.dispatched, icon: <Truck size={24} />, mod: pickMod(['Dispatch', 'D2C_Orders']), tone: 'ok' },
          ]
        : kind === 'sales'
          ? [
              { label: t.newOrder, icon: <PlusCircle size={24} />, mod: pickMod(['Sales_Orders', 'D2C_Orders']), tone: 'ok' },
              { label: t.customers, icon: <Users size={24} />, mod: pickMod(['Customers', 'Leads']), tone: 'blue' },
              { label: t.orderStatus, icon: <ShoppingBag size={24} />, mod: pickMod(['Sales_Orders', 'D2C_Orders', 'Dispatch']), tone: 'warn' },
            ]
          : [
              { label: `${t.todayOrders} (${kpis?.totalOrders ?? 0})`, icon: <ShoppingBag size={24} />, mod: pickMod(['Sales_Orders', 'D2C_Orders']), tone: 'blue' },
              { label: `${t.lateWork} (${kpis?.overdueTasks ?? 0})`, icon: <Clock size={24} />, mod: pickMod(['Tasks']), tone: (kpis?.overdueTasks || 0) > 0 ? 'danger' : 'ok' },
              { label: `${t.lowStock} (${alerts?.lowStockCount ?? 0})`, icon: <AlertTriangle size={24} />, mod: pickMod(['Raw_Materials']), tone: (alerts?.lowStockCount || 0) > 0 ? 'danger' : 'ok' },
              { label: t.pendingPayments, icon: <IndianRupee size={24} />, mod: pickMod(['Payments', 'Expenses']), tone: 'warn' },
              { label: t.approvals, icon: <ShieldCheck size={24} />, mod: pickMod(['Purchase_Orders', 'Sales_Orders']), tone: 'blue' },
            ];

  return (
    <section className="simple-home" aria-label={title}>
      <div className="simple-home-head">
        <h2>{title}</h2>
        <div className="simple-status-row">
          <span className="simple-status-pill is-ok"><CheckCircle2 size={15} /> {t.done}</span>
          <span className="simple-status-pill is-warn"><Clock size={15} /> {t.running}</span>
          <span className="simple-status-pill is-danger"><AlertTriangle size={15} /> {t.late}</span>
        </div>
      </div>

      <div className="simple-home-grid">
        {buttons.map((btn) => (
          <button
            key={btn.label}
            type="button"
            className={`simple-home-btn tone-${btn.tone}`}
            onClick={() => onOpenModule(btn.mod)}
          >
            {btn.icon}
            <span>{btn.label}</span>
          </button>
        ))}
      </div>

      {bootstrap.role === 'ADMIN' && onSwitchAdvanced && (
        <div style={{ marginTop: 16 }}>
          <button type="button" className="button secondary" onClick={onSwitchAdvanced}>
            {t.advancedView}
          </button>
        </div>
      )}
    </section>
  );
}

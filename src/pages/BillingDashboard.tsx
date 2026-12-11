import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Banknote,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  Download,
  FilePlus2,
  Inbox,
  Printer,
  Receipt,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardLayout, type SidebarNavItem } from '../components/DashboardLayout';
import {
  PrintableDocumentModal,
  type PrintableDocument,
} from '../components/print/PrintableDocumentModal';
import { EmptyState, LoadingSkeleton } from '../components/ui/EmptyState';
import { StatCard } from '../components/ui/StatCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import {
  formatClinicMoney,
  formatClinicMoneyCompact,
  useClinicSettings,
} from '../lib/clinicBranding';
import type {
  Appointment,
  BillingSummary,
  HmoClaimsReport,
  InvoiceItemCategory,
  InvoiceRecord,
  InvoiceStatus,
  PatientRecord,
  PaymentMethod,
  PendingBillingCharge,
  ServiceTariff,
  ShiftClosingReport,
} from '../types/hospital';

interface DraftInvoiceItem {
  category: InvoiceItemCategory;
  description: string;
  quantity: number;
  unit_price: number;
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash',
  'POS / Card',
  'Bank Transfer',
  'HMO Claim',
];

const ITEM_CATEGORIES: InvoiceItemCategory[] = [
  'Consultation',
  'Laboratory',
  'Pharmacy',
  'Procedure',
  'Ward / Bed',
  'Other',
];

function formatNaira(amount: number): string {
  return formatClinicMoney(amount);
}

function formatNairaCompact(amount: number): string {
  return formatClinicMoneyCompact(amount);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function BillingDashboard() {
  const { showToast } = useToast();
  const clinicSettings = useClinicSettings();
  const currencySymbol = clinicSettings.currency_symbol || '₦';
  const currencyCode = clinicSettings.currency_code || 'NGN';

  const [activeTab, setActiveTab] = useState('invoices');
  const [loading, setLoading] = useState(true);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [summary, setSummary] = useState<BillingSummary>({
    todays_collections: 0,
    total_collected: 0,
    outstanding_balance: 0,
    hmo_receivables: 0,
    paid_count: 0,
    unpaid_count: 0,
    partial_count: 0,
    by_method: [],
  });
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [tariffs, setTariffs] = useState<ServiceTariff[]>([]);
  const [pendingCharges, setPendingCharges] = useState<PendingBillingCharge[]>([]);
  const [convertingPatientId, setConvertingPatientId] = useState<string | null>(null);
  const [waivingChargeId, setWaivingChargeId] = useState<string | null>(null);

  // Shift Closing Report state
  const [shiftDate, setShiftDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [shiftReport, setShiftReport] = useState<ShiftClosingReport | null>(null);
  const [loadingShift, setLoadingShift] = useState(false);

  // HMO & Corporate Claims state
  const [hmoReport, setHmoReport] = useState<HmoClaimsReport | null>(null);
  const [loadingHmo, setLoadingHmo] = useState(false);
  const [hmoProviderFilter, setHmoProviderFilter] = useState('');
  const [hmoFromDate, setHmoFromDate] = useState('');
  const [hmoToDate, setHmoToDate] = useState('');
  const [hmoStatusFilter, setHmoStatusFilter] = useState<'all' | 'unpaid' | 'settled'>('all');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');

  // Create Invoice State
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [selectedAppointmentId, setSelectedAppointmentId] = useState('');
  const [billingType, setBillingType] = useState<'Self-Pay' | 'Corporate / HMO'>('Self-Pay');
  const [hmoProvider, setHmoProvider] = useState('');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [draftItems, setDraftItems] = useState<DraftInvoiceItem[]>([
    {
      category: 'Consultation',
      description: 'General Outpatient Consultation',
      quantity: 1,
      unit_price: 5000,
    },
  ]);
  const [creatingInvoice, setCreatingInvoice] = useState(false);

  // Payment Collection Modal
  const [payingInvoice, setPayingInvoice] = useState<InvoiceRecord | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: 0,
    payment_method: 'POS / Card' as PaymentMethod,
    reference_code: '',
    notes: '',
  });
  const [submittingPayment, setSubmittingPayment] = useState(false);

  // Void Invoice Modal
  const [voidingInvoice, setVoidingInvoice] = useState<InvoiceRecord | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [submittingVoid, setSubmittingVoid] = useState(false);

  // Printable Document Modal
  const [printDoc, setPrintDoc] = useState<PrintableDocument | null>(null);

  const loadShiftReport = useCallback(
    async (dateStr: string) => {
      setLoadingShift(true);
      try {
        const res = await api.billing.shiftReport(dateStr);
        setShiftReport(res.report);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load shift closing report', 'error');
      } finally {
        setLoadingShift(false);
      }
    },
    [showToast]
  );

  const loadBillingData = useCallback(async () => {
    setLoading(true);
    try {
      const [billRes, patRes, apptRes, tariffRes, queueRes] = await Promise.all([
        api.billing.listInvoices(),
        api.patients.list(),
        api.appointments.list(),
        api.billing.listTariffs(),
        api.billing.listPendingCharges(),
      ]);
      setInvoices(billRes.invoices);
      setSummary(billRes.summary);
      setPatients(patRes.patients);
      setAppointments(apptRes.appointments);
      setTariffs(tariffRes.tariffs);
      setPendingCharges(queueRes.charges);
      setSelectedPatientId((prev) => prev || patRes.patients[0]?.id || '');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load billing workspace', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const loadHmoClaims = useCallback(
    async (opts?: { provider?: string; from?: string; to?: string }) => {
      setLoadingHmo(true);
      try {
        const res = await api.billing.hmoClaims({
          provider: (opts?.provider ?? hmoProviderFilter) || undefined,
          from: (opts?.from ?? hmoFromDate) || undefined,
          to: (opts?.to ?? hmoToDate) || undefined,
        });
        setHmoReport(res.report);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load HMO claims report', 'error');
      } finally {
        setLoadingHmo(false);
      }
    },
    [hmoProviderFilter, hmoFromDate, hmoToDate, showToast]
  );

  useEffect(() => {
    void loadBillingData();
  }, [loadBillingData]);

  useEffect(() => {
    void loadShiftReport(shiftDate);
  }, [shiftDate, loadShiftReport]);

  useEffect(() => {
    void loadHmoClaims();
  }, [loadHmoClaims]);

  const openUnpaidCount = useMemo(
    () => invoices.filter((inv) => inv.status === 'Unpaid' || inv.status === 'Partially Paid').length,
    [invoices]
  );

  const unpaidHmoCount = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          inv.billing_type === 'Corporate / HMO' &&
          (inv.status === 'Unpaid' || inv.status === 'Partially Paid')
      ).length,
    [invoices]
  );

  const availableHmoProviders = useMemo(() => {
    const names = new Set<string>();
    for (const inv of invoices) {
      if (inv.billing_type === 'Corporate / HMO' && inv.status !== 'Voided') {
        names.add(inv.hmo_provider?.trim() || 'Unspecified Corporate / HMO');
      }
    }
    if (hmoReport) {
      for (const p of hmoReport.providers) {
        names.add(p.provider_name);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [invoices, hmoReport]);

  const filteredHmoInvoices = useMemo(() => {
    if (!hmoReport) return [];
    return hmoReport.invoices.filter((inv) => {
      if (hmoStatusFilter === 'unpaid') {
        return inv.status === 'Unpaid' || inv.status === 'Partially Paid';
      }
      if (hmoStatusFilter === 'settled') {
        return inv.status === 'Paid';
      }
      return true;
    });
  }, [hmoReport, hmoStatusFilter]);

  const printableHmoReport = useMemo<HmoClaimsReport | null>(() => {
    if (!hmoReport) return null;
    if (hmoStatusFilter === 'all') return hmoReport;
    const totalBilled = filteredHmoInvoices.reduce((sum, inv) => sum + inv.total_amount, 0);
    const totalSettled = filteredHmoInvoices.reduce((sum, inv) => sum + inv.amount_paid, 0);
    const outstanding = filteredHmoInvoices.reduce((sum, inv) => sum + inv.balance_due, 0);
    return {
      ...hmoReport,
      invoice_count: filteredHmoInvoices.length,
      total_billed: totalBilled,
      total_settled: totalSettled,
      outstanding_balance: outstanding,
      invoices: filteredHmoInvoices,
    };
  }, [hmoReport, hmoStatusFilter, filteredHmoInvoices]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoice_number.toLowerCase().includes(q) ||
        (inv.patient_name || '').toLowerCase().includes(q) ||
        (inv.patient_hospital_number || '').toLowerCase().includes(q) ||
        (inv.hmo_provider || '').toLowerCase().includes(q)
      );
    });
  }, [invoices, searchQuery, statusFilter]);

  const allReceipts = useMemo(() => {
    const rows: Array<{
      receipt_number: string;
      invoice: InvoiceRecord;
      amount: number;
      payment_method: PaymentMethod;
      reference_code: string | null;
      received_by_name: string;
      paid_at: string;
      id: string;
    }> = [];
    for (const inv of invoices) {
      for (const pmt of inv.payments) {
        rows.push({
          id: pmt.id,
          receipt_number: pmt.receipt_number,
          invoice: inv,
          amount: pmt.amount,
          payment_method: pmt.payment_method,
          reference_code: pmt.reference_code,
          received_by_name: pmt.received_by_name || 'Billing Officer',
          paid_at: pmt.paid_at,
        });
      }
    }
    return rows.sort((a, b) => new Date(b.paid_at).getTime() - new Date(a.paid_at).getTime());
  }, [invoices]);

  const patientAppointments = useMemo(
    () => appointments.filter((a) => a.patient_id === selectedPatientId),
    [appointments, selectedPatientId]
  );

  const draftSubtotal = useMemo(
    () => draftItems.reduce((sum, item) => sum + item.quantity * item.unit_price, 0),
    [draftItems]
  );

  const draftTotal = useMemo(
    () => Math.max(0, draftSubtotal - Math.max(0, discountAmount)),
    [draftSubtotal, discountAmount]
  );

  const handlePatientChange = (patientId: string) => {
    setSelectedPatientId(patientId);
    setSelectedAppointmentId('');
    const patient = patients.find((p) => p.id === patientId);
    if (patient?.patient_category === 'Corporate / HMO') {
      setBillingType('Corporate / HMO');
      setHmoProvider(patient.clinic_unit || '');
    } else {
      setBillingType('Self-Pay');
      setHmoProvider('');
    }
  };

  const activeTariffs = useMemo(() => tariffs.filter((t) => t.is_active), [tariffs]);

  const groupedPendingCharges = useMemo(() => {
    const map = new Map<
      string,
      {
        patient_id: string;
        patient_name: string;
        patient_hospital_number: string;
        patient_category: string;
        charges: PendingBillingCharge[];
        total: number;
      }
    >();
    for (const ch of pendingCharges) {
      if (ch.status !== 'Pending') continue;
      const existing = map.get(ch.patient_id);
      if (existing) {
        existing.charges.push(ch);
        existing.total += ch.line_total;
      } else {
        map.set(ch.patient_id, {
          patient_id: ch.patient_id,
          patient_name: ch.patient_name || 'Clinic Patient',
          patient_hospital_number: ch.patient_hospital_number || '',
          patient_category: ch.patient_category || 'Outpatient',
          charges: [ch],
          total: ch.line_total,
        });
      }
    }
    return Array.from(map.values());
  }, [pendingCharges]);

  const handleAddTariffPreset = (tariff: ServiceTariff) => {
    setDraftItems((prev) => [
      ...prev,
      {
        category: tariff.category,
        description: tariff.name,
        quantity: 1,
        unit_price: tariff.unit_price,
      },
    ]);
  };

  const handleConvertPatientCharges = async (
    patientId: string,
    patientCategory: string,
    chargeIds: string[]
  ) => {
    setConvertingPatientId(patientId);
    try {
      const res = await api.billing.convertPendingCharges({
        patient_id: patientId,
        charge_ids: chargeIds,
        billing_type: patientCategory === 'Corporate / HMO' ? 'Corporate / HMO' : 'Self-Pay',
      });
      showToast(
        `Invoice ${res.invoice.invoice_number} created from auto-bills`,
        'success',
        `Total payable: ${formatNaira(res.invoice.total_amount)}`
      );
      await Promise.all([loadBillingData(), loadHmoClaims()]);
      setActiveTab('invoices');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to convert pending charges', 'error');
    } finally {
      setConvertingPatientId(null);
    }
  };

  const handleWaiveCharge = async (chargeId: string) => {
    setWaivingChargeId(chargeId);
    try {
      await api.billing.waivePendingCharge(chargeId);
      showToast('Pending charge waived.', 'info');
      await loadBillingData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to waive charge', 'error');
    } finally {
      setWaivingChargeId(null);
    }
  };

  const handleAddCustomRow = () => {
    setDraftItems((prev) => [
      ...prev,
      {
        category: 'Other',
        description: '',
        quantity: 1,
        unit_price: 0,
      },
    ]);
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) {
      showToast('Select a clinic patient before creating an invoice.', 'error');
      return;
    }
    const cleanItems = draftItems.filter(
      (item) => item.description.trim().length > 0 && item.quantity > 0 && item.unit_price >= 0
    );
    if (cleanItems.length === 0) {
      showToast('Add at least one valid clinic service item.', 'error');
      return;
    }

    setCreatingInvoice(true);
    try {
      const res = await api.billing.createInvoice({
        patient_id: selectedPatientId,
        appointment_id: selectedAppointmentId || null,
        billing_type: billingType,
        hmo_provider: billingType === 'Corporate / HMO' ? hmoProvider.trim() : undefined,
        discount_amount: Math.max(0, Number(discountAmount) || 0),
        notes: invoiceNotes.trim() || undefined,
        items: cleanItems,
      });
      showToast(
        `Invoice ${res.invoice.invoice_number} created`,
        'success',
        `Total payable: ${formatNaira(res.invoice.total_amount)}`
      );
      setDiscountAmount(0);
      setInvoiceNotes('');
      setSelectedAppointmentId('');
      setDraftItems([
        {
          category: 'Consultation',
          description: 'General Outpatient Consultation',
          quantity: 1,
          unit_price: 15000,
        },
      ]);
      await Promise.all([loadBillingData(), loadHmoClaims()]);
      setActiveTab('invoices');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create invoice', 'error');
    } finally {
      setCreatingInvoice(false);
    }
  };

  const openPaymentModal = (invoice: InvoiceRecord) => {
    setPayingInvoice(invoice);
    setPaymentForm({
      amount: invoice.balance_due,
      payment_method: invoice.billing_type === 'Corporate / HMO' ? 'HMO Claim' : 'POS / Card',
      reference_code: '',
      notes: '',
    });
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    if (paymentForm.amount <= 0) {
      showToast('Payment amount must be greater than zero.', 'error');
      return;
    }
    setSubmittingPayment(true);
    try {
      const res = await api.billing.recordPayment(payingInvoice.id, {
        amount: Number(paymentForm.amount),
        payment_method: paymentForm.payment_method,
        reference_code: paymentForm.reference_code.trim() || undefined,
        notes: paymentForm.notes.trim() || undefined,
      });
      showToast(
        `Receipt ${res.payment.receipt_number} issued`,
        'success',
        `${formatNaira(res.payment.amount)} received via ${res.payment.payment_method}.`
      );
      setPayingInvoice(null);
      await Promise.all([loadBillingData(), loadHmoClaims()]);
      setPrintDoc({ type: 'invoice', invoice: res.invoice });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to record payment', 'error');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleVoidInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidingInvoice) return;
    setSubmittingVoid(true);
    try {
      await api.billing.voidInvoice(voidingInvoice.id, voidReason.trim() || 'Voided by billing desk');
      showToast(`Invoice ${voidingInvoice.invoice_number} voided`, 'info');
      setVoidingInvoice(null);
      setVoidReason('');
      await Promise.all([loadBillingData(), loadHmoClaims()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to void invoice', 'error');
    } finally {
      setSubmittingVoid(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Invoice Number',
      'Date',
      'Patient Name',
      'Hospital No',
      'Billing Type',
      'HMO Provider',
      'Subtotal (NGN)',
      'Discount (NGN)',
      'Total (NGN)',
      'Paid (NGN)',
      'Balance Due (NGN)',
      'Status',
    ];
    const rows = invoices.map((inv) => [
      inv.invoice_number,
      inv.created_at.slice(0, 10),
      inv.patient_name || '',
      inv.patient_hospital_number || '',
      inv.billing_type,
      inv.hmo_provider || '',
      inv.subtotal.toFixed(2),
      inv.discount_amount.toFixed(2),
      inv.total_amount.toFixed(2),
      inv.amount_paid.toFixed(2),
      inv.balance_due.toFixed(2),
      inv.status,
    ]);
    const csvContent =
      '\uFEFF' +
      [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `medcore-clinic-billing-${new Date().toISOString().slice(0, 10)}.csv`;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Billing report exported to CSV', 'success');
  };

  const handleExportHmoCsv = () => {
    if (!filteredHmoInvoices.length) {
      showToast('No HMO claims available to export for this filter.', 'info');
      return;
    }
    const headers = [
      'Invoice Number',
      'Date',
      'HMO / Corporate Provider',
      'Patient Name',
      'Hospital No',
      'Services Summary',
      `Total Billed (${currencyCode})`,
      `Settled (${currencyCode})`,
      `Balance Due (${currencyCode})`,
      'Status',
    ];
    const rows = filteredHmoInvoices.map((inv) => [
      inv.invoice_number,
      inv.created_at.slice(0, 10),
      inv.hmo_provider || 'Unspecified Corporate / HMO',
      inv.patient_name || '',
      inv.patient_hospital_number || '',
      inv.items && inv.items.length > 0
        ? inv.items.map((it) => it.description).join('; ')
        : inv.notes || '',
      inv.total_amount.toFixed(2),
      inv.amount_paid.toFixed(2),
      inv.balance_due.toFixed(2),
      inv.status,
    ]);
    const csvContent =
      '\uFEFF' +
      [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    const slug = (hmoProviderFilter || 'all-hmo').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.href = url;
    link.download = `medcore-hmo-claims-${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('HMO claim schedule exported to CSV', 'success');
  };

  const navItems: SidebarNavItem[] = [
    {
      id: 'invoices',
      label: 'Invoices & Cashier',
      icon: <Receipt className="w-4 h-4" />,
      badgeCount: openUnpaidCount,
    },
    {
      id: 'pending',
      label: 'Pending Auto-Bills',
      icon: <Inbox className="w-4 h-4" />,
      badgeCount: pendingCharges.length,
    },
    {
      id: 'hmo_claims',
      label: 'HMO & Corporate Claims',
      icon: <Building2 className="w-4 h-4" />,
      badgeCount: unpaidHmoCount,
    },
    { id: 'create', label: 'New Invoice', icon: <FilePlus2 className="w-4 h-4" /> },
    { id: 'receipts', label: 'Payment Receipts', icon: <Banknote className="w-4 h-4" /> },
    { id: 'reports', label: 'Revenue & Shift Close', icon: <BarChart3 className="w-4 h-4" /> },
  ];

  const breadcrumbMap: Record<string, string> = {
    invoices: 'Invoices & Cashier Desk',
    pending: 'Pending Department Auto-Bills',
    hmo_claims: 'HMO & Corporate Claims Statements',
    create: 'Create Patient Invoice',
    receipts: 'Official Payment Receipts Log',
    reports: 'Revenue Reports & End-of-Day Shift Closing',
  };

  return (
    <DashboardLayout
      portalTitle="Billing & Cashier"
      breadcrumb={breadcrumbMap[activeTab] || 'Billing & Cashier'}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      headerAction={
        <button
          type="button"
          onClick={() => setActiveTab('create')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#4262FF] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] whitespace-nowrap transition-colors"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          <span>New Invoice</span>
        </button>
      }
    >
      {loading ? (
        <LoadingSkeleton />
      ) : (
        <div className="space-y-6">
          {/* KPI Summary Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Today's Collections"
              value={formatNairaCompact(summary.todays_collections)}
              hint={`${allReceipts.length} receipts issued`}
              icon={<Banknote className="w-5 h-5" />}
              accent="emerald"
            />
            <StatCard
              label="Total Revenue Collected"
              value={formatNairaCompact(summary.total_collected)}
              hint={`${summary.paid_count} fully settled invoices`}
              icon={<Wallet className="w-5 h-5" />}
              accent="blue"
            />
            <StatCard
              label="Outstanding Balances"
              value={formatNairaCompact(summary.outstanding_balance)}
              hint={`${summary.unpaid_count} unpaid · ${summary.partial_count} partial`}
              icon={<CreditCard className="w-5 h-5" />}
              accent="amber"
            />
            <StatCard
              label="HMO / Corporate Claims"
              value={formatNairaCompact(summary.hmo_receivables)}
              hint="Pending insurer settlement"
              icon={<Building2 className="w-5 h-5" />}
              accent="teal"
            />
          </div>

          {/* TAB 1: INVOICES & CASHIER DESK */}
          {activeTab === 'invoices' && (
            <div className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#050038]/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search invoice #, patient name, hospital no, or HMO..."
                    className="w-full rounded-xl border-[1.5px] border-[#050038]/12 bg-white pl-10 pr-4 py-2.5 text-sm text-[#050038] placeholder:text-[#050038]/40 focus:border-[#4262FF] focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl border border-[#050038]/10 bg-white w-fit">
                  {(['all', 'Unpaid', 'Partially Paid', 'Paid', 'Voided'] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setStatusFilter(status)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        statusFilter === status
                          ? 'bg-[#4262FF] text-white'
                          : 'text-[#050038]/70 hover:text-[#050038]'
                      }`}
                    >
                      {status === 'all' ? 'All' : status}
                    </button>
                  ))}
                </div>
              </div>

              {filteredInvoices.length === 0 ? (
                <EmptyState
                  icon={<Receipt className="w-5 h-5" />}
                  title="No invoices match your filter"
                  description="Create a new patient invoice or adjust your search criteria."
                  action={
                    <button
                      type="button"
                      onClick={() => setActiveTab('create')}
                      className="rounded-xl bg-[#4262FF] px-4 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0]"
                    >
                      Create Invoice
                    </button>
                  }
                />
              ) : (
                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Invoice #</th>
                        <th className="py-3 px-4">Patient</th>
                        <th className="py-3 px-4">Account Type</th>
                        <th className="py-3 px-4 text-right">Total</th>
                        <th className="py-3 px-4 text-right">Paid</th>
                        <th className="py-3 px-4 text-right">Balance</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Cashier Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredInvoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <p className="font-mono text-xs font-bold text-[#050038]">
                              {inv.invoice_number}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {inv.created_at.slice(0, 10)} · {inv.items.length} item
                              {inv.items.length === 1 ? '' : 's'}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#050038]">{inv.patient_name}</p>
                            <p className="text-xs font-mono text-slate-500">
                              {inv.patient_hospital_number}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <p className="font-medium text-[#050038]">{inv.billing_type}</p>
                            {inv.hmo_provider && (
                              <p className="text-slate-500 truncate max-w-[160px]">
                                {inv.hmo_provider}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-[#050038]">
                            {formatNaira(inv.total_amount)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-emerald-700 font-semibold">
                            {formatNaira(inv.amount_paid)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-bold text-[#050038]">
                            {formatNaira(inv.balance_due)}
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge status={inv.status} />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {(inv.status === 'Unpaid' || inv.status === 'Partially Paid') && (
                                <button
                                  type="button"
                                  onClick={() => openPaymentModal(inv)}
                                  className="rounded-lg bg-[#059669] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                                >
                                  Collect
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setPrintDoc({ type: 'invoice', invoice: inv })}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#050038]/15 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] transition-colors"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>{inv.amount_paid > 0 ? 'Receipt' : 'Print'}</span>
                              </button>
                              {inv.status === 'Unpaid' && inv.amount_paid === 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVoidingInvoice(inv);
                                    setVoidReason('');
                                  }}
                                  className="rounded-lg border border-red-200 px-2 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors"
                                  title="Void unpaid invoice"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 1B: PENDING DEPARTMENT AUTO-BILLS */}
          {activeTab === 'pending' && (
            <div className="space-y-4">
              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-extrabold text-[#050038]">
                    Automated Department Charge Queue
                  </h2>
                  <p className="text-xs text-[#050038]/60 mt-0.5">
                    Charges automatically queued when Doctors order Lab tests, Pharmacy dispenses
                    medications, or Wards discharge inpatients. Convert into a single patient
                    invoice in one click.
                  </p>
                </div>
                <span className="font-mono text-xs font-bold px-3 py-1.5 rounded-lg bg-[#FFF5C2] text-[#050038]">
                  {pendingCharges.length} pending item{pendingCharges.length === 1 ? '' : 's'}
                </span>
              </div>

              {groupedPendingCharges.length === 0 ? (
                <EmptyState
                  icon={<Inbox className="w-5 h-5" />}
                  title="No pending auto-bills"
                  description="All laboratory, pharmacy, and inpatient ward charges have been converted to invoices."
                />
              ) : (
                <div className="space-y-4">
                  {groupedPendingCharges.map((group) => (
                    <div
                      key={group.patient_id}
                      className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-hidden"
                    >
                      <div className="px-5 py-4 border-b border-[#050038]/10 bg-[#FAFAFC] flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-display text-sm font-extrabold text-[#050038]">
                              {group.patient_name}
                            </h3>
                            <span className="font-mono text-[11px] font-semibold text-[#050038]/60">
                              {group.patient_hospital_number}
                            </span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#E8F1FF] text-[#4262FF]">
                              {group.patient_category}
                            </span>
                          </div>
                          <p className="text-xs text-[#050038]/60 mt-0.5">
                            {group.charges.length} unbilled clinical charge
                            {group.charges.length === 1 ? '' : 's'} totaling{' '}
                            <span className="font-mono font-bold text-[#050038]">
                              {formatNaira(group.total)}
                            </span>
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={convertingPatientId === group.patient_id}
                          onClick={() =>
                            void handleConvertPatientCharges(
                              group.patient_id,
                              group.patient_category,
                              group.charges.map((c) => c.id)
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#4262FF] px-4 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] disabled:opacity-50 transition-colors"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>
                            {convertingPatientId === group.patient_id
                              ? 'Converting...'
                              : `Convert All (${formatNairaCompact(group.total)}) to Invoice`}
                          </span>
                        </button>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-[#050038]/10 text-[11px] font-mono uppercase text-[#050038]/55">
                              <th className="py-2.5 px-4">Source Dept</th>
                              <th className="py-2.5 px-4">Charge Description</th>
                              <th className="py-2.5 px-4 text-right">Qty</th>
                              <th className="py-2.5 px-4 text-right">Unit Price</th>
                              <th className="py-2.5 px-4 text-right">Line Total</th>
                              <th className="py-2.5 px-4 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#050038]/10 text-xs">
                            {group.charges.map((ch) => (
                              <tr key={ch.id} className="hover:bg-[#FAFAFC]/70">
                                <td className="py-3 px-4">
                                  <span className="font-semibold text-[#4262FF] bg-[#E8F1FF] px-2 py-0.5 rounded">
                                    {ch.source_type}
                                  </span>
                                </td>
                                <td className="py-3 px-4">
                                  <p className="font-semibold text-[#050038]">{ch.description}</p>
                                  <p className="text-[11px] text-[#050038]/50">
                                    Queued {new Date(ch.created_at).toLocaleString()} by{' '}
                                    {ch.created_by_name || 'Clinic Staff'}
                                  </p>
                                </td>
                                <td className="py-3 px-4 text-right font-mono">{ch.quantity}</td>
                                <td className="py-3 px-4 text-right font-mono">
                                  {formatNaira(ch.unit_price)}
                                </td>
                                <td className="py-3 px-4 text-right font-mono font-bold text-[#050038]">
                                  {formatNaira(ch.line_total)}
                                </td>
                                <td className="py-3 px-4 text-right">
                                  <button
                                    type="button"
                                    disabled={waivingChargeId === ch.id}
                                    onClick={() => void handleWaiveCharge(ch.id)}
                                    className="px-2.5 py-1 rounded-lg border border-[#050038]/15 text-[11px] font-semibold text-[#050038]/70 hover:border-red-300 hover:text-red-700 disabled:opacity-50"
                                  >
                                    {waivingChargeId === ch.id ? '...' : 'Waive'}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CREATE NEW INVOICE */}
          {activeTab === 'create' && (
            <form onSubmit={handleCreateInvoice} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-5">
                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-4">
                  <div className="border-b border-slate-100 pb-3">
                    <h2 className="text-sm font-bold text-[#050038]">
                      Patient &amp; Account Details
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Select an active clinic patient and link an optional consultation visit
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Patient *
                      </label>
                      <select
                        required
                        value={selectedPatientId}
                        onChange={(e) => handlePatientChange(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#050038] focus:border-[#4262FF] focus:outline-none"
                      >
                        <option value="">Select patient...</option>
                        {patients.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.full_name} ({p.hospital_number})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Linked Visit (Optional)
                      </label>
                      <select
                        value={selectedAppointmentId}
                        onChange={(e) => setSelectedAppointmentId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#050038] focus:border-[#4262FF] focus:outline-none"
                      >
                        <option value="">Standalone clinic bill</option>
                        {patientAppointments.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.appointment_code} · {a.appointment_date} ({a.consultation_category})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Billing Account Type *
                      </label>
                      <select
                        value={billingType}
                        onChange={(e) =>
                          setBillingType(e.target.value as 'Self-Pay' | 'Corporate / HMO')
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#050038] focus:border-[#4262FF] focus:outline-none"
                      >
                        <option value="Self-Pay">Self-Pay (Out-of-Pocket)</option>
                        <option value="Corporate / HMO">Corporate / HMO Retainer</option>
                      </select>
                    </div>

                    {billingType === 'Corporate / HMO' ? (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          HMO / Corporate Provider *
                        </label>
                        <input
                          type="text"
                          required
                          value={hmoProvider}
                          onChange={(e) => setHmoProvider(e.target.value)}
                          placeholder="e.g., AXA Mansard HMO, Hygeia HMO"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-[#4262FF] focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Billing Notes (Optional)
                        </label>
                        <input
                          type="text"
                          value={invoiceNotes}
                          onChange={(e) => setInvoiceNotes(e.target.value)}
                          placeholder="Receipt note or follow-up instruction"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-[#4262FF] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Quick Service Presets from Live Clinic Price Catalog */}
                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#050038]">
                      Live Clinic Price Catalog ({activeTariffs.length} active tariffs)
                    </h3>
                    <span className="text-xs text-slate-500">Click any service to add to bill</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeTariffs.map((tariff) => (
                      <button
                        key={tariff.id}
                        type="button"
                        onClick={() => handleAddTariffPreset(tariff)}
                        className="rounded-xl border border-[#050038]/12 bg-[#FAFAFC] px-3 py-2 text-left text-xs hover:border-[#4262FF] hover:bg-[#E8F1FF]/50 transition-colors"
                      >
                        <span className="font-mono text-[10px] font-bold text-[#050038]/45 block">
                          {tariff.code} · {tariff.category}
                        </span>
                        <span className="font-semibold text-[#050038] block">{tariff.name}</span>
                        <span className="font-mono text-[11px] text-[#4262FF] font-bold">
                          {formatNairaCompact(tariff.unit_price)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="text-sm font-bold text-[#050038]">Invoice Line Items</h3>
                    <button
                      type="button"
                      onClick={handleAddCustomRow}
                      className="rounded-lg border border-[#050038]/15 px-3 py-1.5 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                    >
                      + Add Custom Line
                    </button>
                  </div>

                  <div className="space-y-3">
                    {draftItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end rounded-xl border border-slate-200 p-3 bg-[#FAFAFC]"
                      >
                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Category
                          </label>
                          <select
                            value={item.category}
                            onChange={(e) =>
                              setDraftItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? { ...row, category: e.target.value as InvoiceItemCategory }
                                    : row
                                )
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            {ITEM_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Service / Item Description *
                          </label>
                          <input
                            type="text"
                            required
                            value={item.description}
                            onChange={(e) =>
                              setDraftItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, description: e.target.value } : row
                                )
                              )
                            }
                            placeholder="Enter clinical service or drug"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Qty
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) =>
                              setDraftItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                    : row
                                )
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Unit Price ({currencySymbol})
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={50}
                            value={item.unit_price}
                            onChange={(e) =>
                              setDraftItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        unit_price: Math.max(0, Number(e.target.value) || 0),
                                      }
                                    : row
                                )
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                          />
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            disabled={draftItems.length === 1}
                            onClick={() =>
                              setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-30"
                            aria-label="Remove line item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Column: Live Invoice Totals Summary */}
              <div>
                <div className="rounded-2xl border-[1.5px] border-[#4262FF]/35 bg-white shadow-[0_8px_24px_rgba(66,98,255,0.08)] p-5 space-y-4 sticky top-24">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="text-sm font-bold text-[#050038]">Invoice Summary</h3>
                    <span className="font-mono text-xs font-bold text-[#4262FF]">
                      {currencyCode} ({currencySymbol})
                    </span>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Items ({draftItems.length})</span>
                      <span className="font-mono tabular-nums font-semibold text-[#050038]">
                        {formatNaira(draftSubtotal)}
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Discount Allowance ({currencySymbol})
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={draftSubtotal}
                        step={100}
                        value={discountAmount}
                        onChange={(e) => setDiscountAmount(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
                      />
                    </div>

                    {billingType === 'Corporate / HMO' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Authorization / Billing Notes
                        </label>
                        <input
                          type="text"
                          value={invoiceNotes}
                          onChange={(e) => setInvoiceNotes(e.target.value)}
                          placeholder="HMO authorization code or claim note"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#4262FF] focus:outline-none"
                        />
                      </div>
                    )}

                    <div className="border-t border-slate-200 pt-3 flex items-baseline justify-between">
                      <span className="text-sm font-bold text-[#050038]">Net Payable</span>
                      <span className="font-display text-xl font-extrabold font-mono tabular-nums text-[#4262FF]">
                        {formatNaira(draftTotal)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={creatingInvoice}
                    className="w-full rounded-xl bg-[#4262FF] px-4 py-3 text-xs font-bold text-white shadow-[0_6px_18px_rgba(66,98,255,0.28)] hover:bg-[#2D4BE0] disabled:opacity-60 transition-colors"
                  >
                    {creatingInvoice ? 'Creating Invoice...' : 'Create Clinic Invoice'}
                  </button>
                  <p className="text-[11px] text-slate-500 text-center">
                    Totals are recalculated and verified server-side before saving.
                  </p>
                </div>
              </div>
            </form>
          )}

          {/* TAB 3: PAYMENT RECEIPTS LOG */}
          {activeTab === 'receipts' && (
            <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[#050038]">Official Payment Receipts</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Chronological audit trail of all clinic payments collected
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-[#4262FF]">
                  {allReceipts.length} receipts
                </span>
              </div>
              {allReceipts.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<Banknote className="w-5 h-5" />}
                    title="No payment receipts recorded yet"
                    description="Collected payments will generate numbered receipts here automatically."
                  />
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Receipt #</th>
                      <th className="py-3 px-4">Invoice #</th>
                      <th className="py-3 px-4">Patient</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Cashier</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4 text-right">Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {allReceipts.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-xs font-bold text-[#050038]">
                          {r.receipt_number}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-[#4262FF]">
                          {r.invoice.invoice_number}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#050038]">{r.invoice.patient_name}</p>
                          <p className="text-xs font-mono text-slate-500">
                            {new Date(r.paid_at).toLocaleString()}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700">
                          {r.payment_method}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600">
                          {r.reference_code || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">{r.received_by_name}</td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-bold tabular-nums text-emerald-700">
                          {formatNaira(r.amount)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setPrintDoc({ type: 'invoice', invoice: r.invoice })}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#050038]/15 px-2.5 py-1.5 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* TAB 4: REVENUE REPORTS & SHIFT CLOSING */}
          {activeTab === 'reports' && (
            <div className="space-y-6">
              {/* End-of-Day Shift Closing & Cashier Reconciliation */}
              <div className="rounded-2xl border-[1.5px] border-[#4262FF]/30 bg-white shadow-[0_8px_24px_rgba(66,98,255,0.06)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#050038]/10 pb-4">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#050038]">
                      End-of-Day Shift Closing &amp; Cashier Reconciliation
                    </h2>
                    <p className="text-xs text-[#050038]/60 mt-0.5">
                      Verify daily Cash, POS, Bank Transfer, and HMO collections per cashier and
                      print a signed A4 handover sheet.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex items-center gap-2 rounded-xl border border-[#050038]/15 bg-[#FAFAFC] px-3 py-2 text-xs font-semibold text-[#050038]">
                      <Calendar className="w-3.5 h-3.5 text-[#4262FF]" />
                      <input
                        type="date"
                        value={shiftDate}
                        onChange={(e) => setShiftDate(e.target.value)}
                        className="bg-transparent font-mono text-xs font-bold focus:outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!shiftReport || loadingShift}
                      onClick={() =>
                        shiftReport && setPrintDoc({ type: 'shift_report', report: shiftReport })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#4262FF] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#2D4BE0] disabled:opacity-50 transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Shift Closing Report</span>
                    </button>
                  </div>
                </div>

                {loadingShift || !shiftReport ? (
                  <p className="text-xs text-[#050038]/55 py-6 text-center">
                    Calculating shift totals for {shiftDate}...
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3">
                        <p className="text-[11px] font-semibold text-[#050038]/60">Cash Drawer</p>
                        <p className="font-mono text-sm font-extrabold text-[#050038] mt-1">
                          {formatNaira(shiftReport.cash_total)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3">
                        <p className="text-[11px] font-semibold text-[#050038]/60">POS / Card</p>
                        <p className="font-mono text-sm font-extrabold text-[#050038] mt-1">
                          {formatNaira(shiftReport.pos_total)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3">
                        <p className="text-[11px] font-semibold text-[#050038]/60">Bank Transfer</p>
                        <p className="font-mono text-sm font-extrabold text-[#050038] mt-1">
                          {formatNaira(shiftReport.transfer_total)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3">
                        <p className="text-[11px] font-semibold text-[#050038]/60">HMO Claims</p>
                        <p className="font-mono text-sm font-extrabold text-[#050038] mt-1">
                          {formatNaira(shiftReport.hmo_total)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#059669]/30 bg-[#E6FAF2]/70 p-3">
                        <p className="text-[11px] font-bold text-[#047857]">Shift Total</p>
                        <p className="font-mono text-sm font-extrabold text-[#047857] mt-1">
                          {formatNaira(shiftReport.grand_total)}
                        </p>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-[#050038]/10">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#FAFAFC] border-b border-[#050038]/10 font-mono text-[11px] uppercase text-[#050038]/55">
                            <th className="py-2.5 px-3.5">Cashier</th>
                            <th className="py-2.5 px-3.5 text-right">Receipts</th>
                            <th className="py-2.5 px-3.5 text-right">Cash</th>
                            <th className="py-2.5 px-3.5 text-right">POS / Card</th>
                            <th className="py-2.5 px-3.5 text-right">Transfer</th>
                            <th className="py-2.5 px-3.5 text-right">HMO</th>
                            <th className="py-2.5 px-3.5 text-right">Total Collected</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#050038]/10">
                          {shiftReport.cashiers.length === 0 ? (
                            <tr>
                              <td
                                colSpan={7}
                                className="py-6 text-center text-[#050038]/55"
                              >
                                No payments were recorded on {shiftReport.report_date}.
                              </td>
                            </tr>
                          ) : (
                            shiftReport.cashiers.map((c) => (
                              <tr key={c.cashier_id}>
                                <td className="py-2.5 px-3.5 font-bold text-[#050038]">
                                  {c.cashier_name}
                                </td>
                                <td className="py-2.5 px-3.5 text-right font-mono">
                                  {c.receipt_count}
                                </td>
                                <td className="py-2.5 px-3.5 text-right font-mono">
                                  {formatNaira(c.cash_total)}
                                </td>
                                <td className="py-2.5 px-3.5 text-right font-mono">
                                  {formatNaira(c.pos_total)}
                                </td>
                                <td className="py-2.5 px-3.5 text-right font-mono">
                                  {formatNaira(c.transfer_total)}
                                </td>
                                <td className="py-2.5 px-3.5 text-right font-mono">
                                  {formatNaira(c.hmo_total)}
                                </td>
                                <td className="py-2.5 px-3.5 text-right font-mono font-bold text-[#050038]">
                                  {formatNaira(c.grand_total)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-5">
                <div>
                  <h2 className="text-sm font-bold text-[#050038]">
                    Clinic Financial Reconciliation &amp; Export
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Revenue grouped by payment channel across all active clinic invoices
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#050038] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#4262FF] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Billing CSV</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5">
                  <h3 className="text-sm font-bold text-[#050038]">
                    Collected Revenue by Payment Channel (NGN)
                  </h3>
                  <div className="h-72 mt-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={summary.by_method}
                        margin={{ top: 8, right: 16, left: 4, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="method" tick={{ fontSize: 11, fill: '#475569' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                        <Tooltip formatter={(value) => formatNaira(Number(value ?? 0))} />
                        <Bar dataKey="total" name="Collected" fill="#4262FF" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-4">
                  <h3 className="text-sm font-bold text-[#050038]">Payment Channel Breakdown</h3>
                  <div className="divide-y divide-slate-100 text-xs">
                    {summary.by_method.map((row) => {
                      const share =
                        summary.total_collected > 0
                          ? Math.round((row.total / summary.total_collected) * 100)
                          : 0;
                      return (
                        <div key={row.method} className="py-3 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#050038]">{row.method}</p>
                            <p className="text-slate-500">
                              {row.count} transaction{row.count === 1 ? '' : 's'} · {share}%
                            </p>
                          </div>
                          <span className="font-mono font-bold tabular-nums text-[#050038]">
                            {formatNaira(row.total)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="rounded-xl bg-[#FAFAFC] border border-slate-200 p-3.5 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Paid Invoices</span>
                      <span className="font-mono font-bold text-emerald-700">
                        {summary.paid_count}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Partially Paid</span>
                      <span className="font-mono font-bold text-amber-700">
                        {summary.partial_count}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Unpaid Invoices</span>
                      <span className="font-mono font-bold text-red-700">
                        {summary.unpaid_count}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: HMO & CORPORATE CLAIMS */}
          {activeTab === 'hmo_claims' && (
            <div className="space-y-6">
              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#4262FF]">
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Corporate &amp; HMO Receivables</span>
                    </div>
                    <h2 className="font-display text-lg font-bold text-[#050038] mt-1">
                      HMO Claim Schedules &amp; Monthly Billing Statements
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Group corporate and HMO invoices by provider, settle remitted claims, export CSV schedules, or print official A4 statements.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportHmoCsv}
                      disabled={filteredHmoInvoices.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#050038]/15 bg-white px-3.5 py-2 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export Claim CSV</span>
                    </button>
                    <button
                      type="button"
                      disabled={!printableHmoReport}
                      onClick={() => {
                        if (printableHmoReport) {
                          setPrintDoc({ type: 'hmo_statement', report: printableHmoReport });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#050038] px-4 py-2 text-xs font-bold text-white hover:bg-[#4262FF] transition-colors disabled:opacity-50"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print HMO Statement (A4)</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      HMO / Corporate Provider
                    </label>
                    <select
                      value={hmoProviderFilter}
                      onChange={(e) => setHmoProviderFilter(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#050038] focus:border-[#4262FF] focus:outline-none"
                    >
                      <option value="">All HMO &amp; Corporate Providers</option>
                      {availableHmoProviders.map((prov) => (
                        <option key={prov} value={prov}>
                          {prov}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      From Date
                    </label>
                    <input
                      type="date"
                      value={hmoFromDate}
                      onChange={(e) => setHmoFromDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-[#050038] focus:border-[#4262FF] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      To Date
                    </label>
                    <input
                      type="date"
                      value={hmoToDate}
                      onChange={(e) => setHmoToDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-[#050038] focus:border-[#4262FF] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Settlement Status
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        value={hmoStatusFilter}
                        onChange={(e) =>
                          setHmoStatusFilter(e.target.value as 'all' | 'unpaid' | 'settled')
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-[#050038] focus:border-[#4262FF] focus:outline-none"
                      >
                        <option value="all">All Claims</option>
                        <option value="unpaid">Open / Unpaid</option>
                        <option value="settled">Settled</option>
                      </select>
                      {(hmoProviderFilter || hmoFromDate || hmoToDate || hmoStatusFilter !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setHmoProviderFilter('');
                            setHmoFromDate('');
                            setHmoToDate('');
                            setHmoStatusFilter('all');
                          }}
                          className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-600 hover:text-[#050038] whitespace-nowrap"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {loadingHmo && !hmoReport ? (
                <LoadingSkeleton />
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <StatCard
                      label="Total HMO Claims Billed"
                      value={formatNaira(printableHmoReport?.total_billed ?? 0)}
                      icon={<Receipt className="w-5 h-5" />}
                      accent="blue"
                    />
                    <StatCard
                      label="Settled by HMOs"
                      value={formatNaira(printableHmoReport?.total_settled ?? 0)}
                      icon={<CheckCircle2 className="w-5 h-5" />}
                      accent="emerald"
                    />
                    <StatCard
                      label="Outstanding HMO Receivables"
                      value={formatNaira(printableHmoReport?.outstanding_balance ?? 0)}
                      icon={<Building2 className="w-5 h-5" />}
                      accent="amber"
                    />
                  </div>

                  {hmoReport && hmoReport.providers.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                          HMO / Corporate Account Breakdown ({hmoReport.providers.length})
                        </h3>
                        {hmoProviderFilter && (
                          <button
                            type="button"
                            onClick={() => setHmoProviderFilter('')}
                            className="text-xs font-semibold text-[#4262FF] hover:underline"
                          >
                            Show All Providers
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {hmoReport.providers.map((prov) => {
                          const isSelected = hmoProviderFilter === prov.provider_name;
                          return (
                            <button
                              key={prov.provider_name}
                              type="button"
                              onClick={() =>
                                setHmoProviderFilter(isSelected ? '' : prov.provider_name)
                              }
                              className={`text-left rounded-2xl border-[1.5px] p-4 transition-all ${
                                isSelected
                                  ? 'border-[#4262FF] bg-[#4262FF]/5 shadow-[0_8px_24px_rgba(66,98,255,0.12)]'
                                  : 'border-[#050038]/10 bg-white hover:border-[#4262FF]/50 shadow-[0_4px_14px_rgba(5,0,56,0.03)]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-sm font-bold text-[#050038]">
                                    {prov.provider_name}
                                  </p>
                                  <p className="text-xs text-slate-500 mt-0.5">
                                    {prov.invoice_count} claim{prov.invoice_count === 1 ? '' : 's'} ·{' '}
                                    {prov.unpaid_count} open
                                  </p>
                                </div>
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                    prov.outstanding_balance > 0
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {prov.outstanding_balance > 0 ? 'Balance Due' : 'Cleared'}
                                </span>
                              </div>
                              <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
                                <div>
                                  <p className="text-[10px] uppercase text-slate-400 font-semibold">
                                    Billed
                                  </p>
                                  <p className="font-mono font-bold text-[#050038] tabular-nums">
                                    {formatNairaCompact(prov.total_billed)}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] uppercase text-slate-400 font-semibold">
                                    Settled
                                  </p>
                                  <p className="font-mono font-bold text-emerald-700 tabular-nums">
                                    {formatNairaCompact(prov.total_settled)}
                                  </p>
                                </div>
                                <div className="text-right">
                                  <p className="text-[10px] uppercase text-slate-400 font-semibold">
                                    Due
                                  </p>
                                  <p className="font-mono font-bold text-[#4262FF] tabular-nums">
                                    {formatNairaCompact(prov.outstanding_balance)}
                                  </p>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {filteredHmoInvoices.length === 0 ? (
                    <EmptyState
                      icon={<Building2 className="w-5 h-5" />}
                      title="No Corporate or HMO claims found"
                      description="Create an invoice billed under Corporate / HMO or adjust the date and provider filters."
                    />
                  ) : (
                    <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                      <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                        <h3 className="text-sm font-bold text-[#050038]">
                          HMO Claim Invoices ({filteredHmoInvoices.length})
                        </h3>
                        <span className="text-xs font-mono text-slate-500">
                          {hmoProviderFilter || 'All Providers'}
                        </span>
                      </div>
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                            <th className="py-3 px-4">Invoice #</th>
                            <th className="py-3 px-4">Date</th>
                            <th className="py-3 px-4">Patient / Enrollee</th>
                            <th className="py-3 px-4">HMO Provider</th>
                            <th className="py-3 px-4 text-right">Total</th>
                            <th className="py-3 px-4 text-right">Settled</th>
                            <th className="py-3 px-4 text-right">Balance</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-sm">
                          {filteredHmoInvoices.map((inv) => (
                            <tr key={inv.id} className="hover:bg-slate-50/70">
                              <td className="py-3 px-4 font-mono text-xs font-bold text-[#050038] whitespace-nowrap">
                                {inv.invoice_number}
                              </td>
                              <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                                {inv.created_at.slice(0, 10)}
                              </td>
                              <td className="py-3 px-4">
                                <p className="font-semibold text-[#050038]">{inv.patient_name}</p>
                                <p className="text-xs font-mono text-slate-500">
                                  {inv.patient_hospital_number}
                                </p>
                              </td>
                              <td className="py-3 px-4 text-xs font-semibold text-slate-700">
                                {inv.hmo_provider || 'Unspecified Corporate / HMO'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                                {formatNaira(inv.total_amount)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-emerald-700 font-semibold">
                                {formatNaira(inv.amount_paid)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-bold text-[#050038]">
                                {formatNaira(inv.balance_due)}
                              </td>
                              <td className="py-3 px-4">
                                <StatusBadge status={inv.status} />
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setPrintDoc({ type: 'invoice', invoice: inv })}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#050038]/15 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                    <span>Invoice</span>
                                  </button>
                                  {inv.balance_due > 0 && inv.status !== 'Voided' && (
                                    <button
                                      type="button"
                                      onClick={() => openPaymentModal(inv)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-[#059669] px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                                    >
                                      <CreditCard className="w-3.5 h-3.5" />
                                      <span>Settle Claim</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* COLLECT PAYMENT MODAL */}
      {payingInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/50 p-4"
          onClick={() => setPayingInvoice(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleRecordPayment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border-[1.5px] border-[#050038]/15 bg-white p-6 shadow-[0_20px_50px_rgba(5,0,56,0.22)] space-y-4"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <p className="font-mono text-xs font-bold text-[#059669]">
                  Collect Payment · {payingInvoice.invoice_number}
                </p>
                <h3 className="font-display text-base font-bold text-[#050038] mt-0.5">
                  {payingInvoice.patient_name}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  Balance Due: {formatNaira(payingInvoice.balance_due)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="p-1 text-slate-400 hover:text-[#050038]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Amount Received ({currencySymbol}) *
              </label>
              <input
                type="number"
                required
                min={1}
                max={payingInvoice.balance_due}
                step="0.01"
                value={paymentForm.amount}
                onChange={(e) =>
                  setPaymentForm((p) => ({ ...p, amount: Number(e.target.value) }))
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono font-bold text-[#050038] focus:border-[#4262FF] focus:outline-none"
              />
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setPaymentForm((p) => ({ ...p, amount: payingInvoice.balance_due }))
                  }
                  className="text-[11px] font-semibold text-[#4262FF] hover:underline"
                >
                  Full Balance ({formatNaira(payingInvoice.balance_due)})
                </button>
                {payingInvoice.balance_due >= 2000 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentForm((p) => ({
                        ...p,
                        amount: Math.round(payingInvoice.balance_due / 2),
                      }))
                    }
                    className="text-[11px] font-semibold text-slate-600 hover:underline"
                  >
                    50% Part Payment
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Payment Method *
              </label>
              <select
                value={paymentForm.payment_method}
                onChange={(e) =>
                  setPaymentForm((p) => ({
                    ...p,
                    payment_method: e.target.value as PaymentMethod,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:outline-none"
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                POS / Transfer / HMO Reference Code
              </label>
              <input
                type="text"
                value={paymentForm.reference_code}
                onChange={(e) =>
                  setPaymentForm((p) => ({ ...p, reference_code: e.target.value }))
                }
                placeholder="e.g., POS-772811 or NIP-889201"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Cashier Remarks (Optional)
              </label>
              <input
                type="text"
                value={paymentForm.notes}
                onChange={(e) => setPaymentForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Optional receipt note"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPayment}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{submittingPayment ? 'Recording...' : 'Record & Print Receipt'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VOID INVOICE MODAL */}
      {voidingInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/50 p-4"
          onClick={() => setVoidingInvoice(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleVoidInvoice}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border-[1.5px] border-[#050038]/15 bg-white p-6 shadow-[0_20px_50px_rgba(5,0,56,0.22)] space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-bold text-[#050038]">
                Void Invoice {voidingInvoice.invoice_number}?
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Voiding marks this unpaid invoice inactive in the audit log without deleting clinic
                records.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reason for Voiding
              </label>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g., Duplicate bill created in error"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidingInvoice(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingVoid}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {submittingVoid ? 'Voiding...' : 'Confirm Void'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PRINTABLE RECEIPT / INVOICE MODAL */}
      <PrintableDocumentModal document={printDoc} onClose={() => setPrintDoc(null)} />
    </DashboardLayout>
  );
}

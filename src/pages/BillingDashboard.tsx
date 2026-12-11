import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Banknote,
  BarChart3,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  FilePlus2,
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
import type {
  Appointment,
  BillingSummary,
  InvoiceItemCategory,
  InvoiceRecord,
  InvoiceStatus,
  PatientRecord,
  PaymentMethod,
} from '../types/hospital';

interface DraftInvoiceItem {
  category: InvoiceItemCategory;
  description: string;
  quantity: number;
  unit_price: number;
}

const SERVICE_PRESETS: Array<{
  label: string;
  category: InvoiceItemCategory;
  description: string;
  unit_price: number;
}> = [
  {
    label: 'General Consultation',
    category: 'Consultation',
    description: 'General Outpatient Consultation',
    unit_price: 15000,
  },
  {
    label: 'Specialist Review',
    category: 'Consultation',
    description: 'Consultant Specialist Review',
    unit_price: 25000,
  },
  {
    label: 'Malaria & PCV Panel',
    category: 'Laboratory',
    description: 'Malaria Parasite Microscopy & PCV',
    unit_price: 6500,
  },
  {
    label: 'Full Blood Count',
    category: 'Laboratory',
    description: 'Automated Full Blood Count (FBC)',
    unit_price: 9000,
  },
  {
    label: 'Glucose & Lipid Profile',
    category: 'Laboratory',
    description: 'Fasting Blood Glucose & Lipid Profile',
    unit_price: 18000,
  },
  {
    label: 'Nursing Triage / Dressing',
    category: 'Procedure',
    description: 'Nursing Triage & Wound Dressing',
    unit_price: 5000,
  },
  {
    label: 'Pharmacy Medication Pack',
    category: 'Pharmacy',
    description: 'Dispensed Clinic Prescription Pack',
    unit_price: 4500,
  },
];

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
  return `₦${Number(amount || 0).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatNairaCompact(amount: number): string {
  return `₦${Math.round(Number(amount || 0)).toLocaleString('en-NG')}`;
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
      unit_price: 15000,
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

  const loadBillingData = useCallback(async () => {
    setLoading(true);
    try {
      const [billRes, patRes, apptRes] = await Promise.all([
        api.billing.listInvoices(),
        api.patients.list(),
        api.appointments.list(),
      ]);
      setInvoices(billRes.invoices);
      setSummary(billRes.summary);
      setPatients(patRes.patients);
      setAppointments(apptRes.appointments);
      setSelectedPatientId((prev) => prev || patRes.patients[0]?.id || '');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load billing workspace', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadBillingData();
  }, [loadBillingData]);

  const openUnpaidCount = useMemo(
    () => invoices.filter((inv) => inv.status === 'Unpaid' || inv.status === 'Partially Paid').length,
    [invoices]
  );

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

  const handleAddPreset = (preset: (typeof SERVICE_PRESETS)[number]) => {
    setDraftItems((prev) => [
      ...prev,
      {
        category: preset.category,
        description: preset.description,
        quantity: 1,
        unit_price: preset.unit_price,
      },
    ]);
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
      await loadBillingData();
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
      await loadBillingData();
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
      await loadBillingData();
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

  const navItems: SidebarNavItem[] = [
    {
      id: 'invoices',
      label: 'Invoices & Cashier',
      icon: <Receipt className="w-4 h-4" />,
      badgeCount: openUnpaidCount,
    },
    { id: 'create', label: 'New Invoice', icon: <FilePlus2 className="w-4 h-4" /> },
    { id: 'receipts', label: 'Payment Receipts', icon: <Banknote className="w-4 h-4" /> },
    { id: 'reports', label: 'Revenue Reports', icon: <BarChart3 className="w-4 h-4" /> },
  ];

  const breadcrumbMap: Record<string, string> = {
    invoices: 'Invoices & Cashier Desk',
    create: 'Create Patient Invoice',
    receipts: 'Official Payment Receipts Log',
    reports: 'Clinic Revenue & Payment Reports',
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

                {/* Quick Service Presets */}
                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#050038]">
                      Quick Clinic Tariff Presets
                    </h3>
                    <span className="text-xs text-slate-500">Click to add to bill</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {SERVICE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleAddPreset(preset)}
                        className="rounded-xl border border-[#050038]/12 bg-[#FAFAFC] px-3 py-2 text-left text-xs hover:border-[#4262FF] hover:bg-[#E8F1FF]/50 transition-colors"
                      >
                        <span className="font-semibold text-[#050038] block">{preset.label}</span>
                        <span className="font-mono text-[11px] text-[#4262FF] font-semibold">
                          {formatNairaCompact(preset.unit_price)}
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
                            Unit Price (₦)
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
                    <span className="font-mono text-xs font-bold text-[#4262FF]">NGN (₦)</span>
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
                        Discount Allowance (₦)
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

          {/* TAB 4: REVENUE REPORTS */}
          {activeTab === 'reports' && (
            <div className="space-y-6">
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
                Amount Received (₦) *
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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  History,
  Package,
  Pill,
  Plus,
  Printer,
  SlidersHorizontal,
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
  Medication,
  PharmacyStockAdjustment,
  Prescription,
  PrescriptionStatus,
  StockAdjustmentType,
} from '../types/hospital';

type ExpiryCategory = 'expired' | 'expiring_soon' | 'valid' | 'none';
type InventoryFilter = 'all' | 'low_stock' | 'expiring' | 'expired';

const ADJUSTMENT_TYPES: StockAdjustmentType[] = [
  'Restock',
  'Expired Disposal',
  'Damaged',
  'Audit Correction',
];

function getExpiryInfo(expiryDate: string | null): {
  category: ExpiryCategory;
  daysLeft: number | null;
  label: string;
} {
  if (!expiryDate) {
    return { category: 'none', daysLeft: null, label: 'No expiry set' };
  }
  const match = expiryDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const parsed = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(expiryDate);
  if (Number.isNaN(parsed.getTime())) {
    return { category: 'none', daysLeft: null, label: expiryDate };
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysLeft = Math.round((parsed.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (daysLeft <= 0) {
    return {
      category: 'expired',
      daysLeft,
      label: daysLeft === 0 ? 'Expires today' : `Expired ${Math.abs(daysLeft)}d ago`,
    };
  }
  if (daysLeft <= 60) {
    return {
      category: 'expiring_soon',
      daysLeft,
      label: `Expires in ${daysLeft}d`,
    };
  }
  return {
    category: 'valid',
    daysLeft,
    label: 'Valid',
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatAuditDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PharmacyDashboard() {
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState('prescriptions');
  const [loading, setLoading] = useState(true);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [adjustments, setAdjustments] = useState<PharmacyStockAdjustment[]>([]);
  const [rxFilter, setRxFilter] = useState<'all' | PrescriptionStatus>('all');
  const [invFilter, setInvFilter] = useState<InventoryFilter>('all');
  const [auditFilter, setAuditFilter] = useState<'all' | StockAdjustmentType>('all');
  const [selectedRx, setSelectedRx] = useState<Prescription | null>(null);
  const [dispenseNotes, setDispenseNotes] = useState('');
  const [dispensing, setDispensing] = useState(false);
  const [printDoc, setPrintDoc] = useState<PrintableDocument | null>(null);

  // Add Medication Form
  const [showAddMed, setShowAddMed] = useState(false);
  const [newMed, setNewMed] = useState({
    name: '',
    generic_name: '',
    category: 'Antibiotic',
    dosage_form: 'Tablet',
    strength: '',
    stock_quantity: 100,
    reorder_level: 25,
    unit_label: 'Packs',
    expiry_date: '2028-01-30',
  });
  const [savingMed, setSavingMed] = useState(false);

  // Stock Adjustment Modal
  const [adjustingMed, setAdjustingMed] = useState<Medication | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    adjustment_type: 'Restock' as StockAdjustmentType,
    direction: 'add' as 'add' | 'deduct',
    quantity: 25,
    batch_number: '',
    expiry_date: '',
    reason: '',
  });
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

  const loadPharmacy = useCallback(async () => {
    setLoading(true);
    try {
      const [rxRes, medRes, adjRes] = await Promise.all([
        api.pharmacy.prescriptions(),
        api.pharmacy.medications(),
        api.pharmacy.adjustments(),
      ]);
      setPrescriptions(rxRes.prescriptions);
      setMedications(medRes.medications);
      setAdjustments(adjRes.adjustments);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load pharmacy records', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadPharmacy();
  }, [loadPharmacy]);

  const pendingRxCount = useMemo(
    () => prescriptions.filter((p) => p.status === 'Pending' || p.status === 'Available').length,
    [prescriptions]
  );
  const dispensedRxCount = useMemo(
    () => prescriptions.filter((p) => p.status === 'Dispensed').length,
    [prescriptions]
  );
  const lowStockMeds = useMemo(
    () => medications.filter((m) => m.stock_quantity <= m.reorder_level),
    [medications]
  );
  const expiredMeds = useMemo(
    () => medications.filter((m) => getExpiryInfo(m.expiry_date).category === 'expired'),
    [medications]
  );
  const expiringSoonMeds = useMemo(
    () => medications.filter((m) => getExpiryInfo(m.expiry_date).category === 'expiring_soon'),
    [medications]
  );
  const expiryAlertCount = expiredMeds.length + expiringSoonMeds.length;

  const inventoryAlertCount = useMemo(() => {
    const ids = new Set<string>();
    for (const m of lowStockMeds) ids.add(m.id);
    for (const m of expiredMeds) ids.add(m.id);
    for (const m of expiringSoonMeds) ids.add(m.id);
    return ids.size;
  }, [lowStockMeds, expiredMeds, expiringSoonMeds]);

  const filteredRx = useMemo(() => {
    if (rxFilter === 'all') return prescriptions;
    return prescriptions.filter((p) => p.status === rxFilter);
  }, [prescriptions, rxFilter]);

  const filteredMeds = useMemo(() => {
    return medications.filter((m) => {
      if (invFilter === 'low_stock') return m.stock_quantity <= m.reorder_level;
      if (invFilter === 'expiring') return getExpiryInfo(m.expiry_date).category === 'expiring_soon';
      if (invFilter === 'expired') return getExpiryInfo(m.expiry_date).category === 'expired';
      return true;
    });
  }, [medications, invFilter]);

  const filteredAdjustments = useMemo(() => {
    if (auditFilter === 'all') return adjustments;
    return adjustments.filter((a) => a.adjustment_type === auditFilter);
  }, [adjustments, auditFilter]);

  const stockChartData = useMemo(
    () =>
      medications.slice(0, 8).map((m) => ({
        name: m.name.split(' ')[0],
        stock: m.stock_quantity,
        reorder: m.reorder_level,
      })),
    [medications]
  );

  const openAdjustModal = (med: Medication, presetType: StockAdjustmentType = 'Restock') => {
    setAdjustingMed(med);
    setAdjustForm({
      adjustment_type: presetType,
      direction: presetType === 'Restock' ? 'add' : 'deduct',
      quantity: presetType === 'Restock' ? 25 : Math.min(5, Math.max(1, med.stock_quantity)),
      batch_number: '',
      expiry_date: med.expiry_date || '',
      reason: '',
    });
  };

  const projectedDelta = useMemo(() => {
    const qty = Math.max(0, Math.floor(Number(adjustForm.quantity) || 0));
    if (adjustForm.adjustment_type === 'Restock') return qty;
    if (
      adjustForm.adjustment_type === 'Expired Disposal' ||
      adjustForm.adjustment_type === 'Damaged'
    ) {
      return -qty;
    }
    return adjustForm.direction === 'add' ? qty : -qty;
  }, [adjustForm.adjustment_type, adjustForm.direction, adjustForm.quantity]);

  const projectedStock = adjustingMed ? adjustingMed.stock_quantity + projectedDelta : 0;

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingMed) return;
    const qty = Math.floor(Number(adjustForm.quantity) || 0);
    if (qty <= 0) {
      showToast('Quantity must be a positive whole number.', 'error');
      return;
    }
    if (projectedStock < 0) {
      showToast(
        `Cannot deduct ${qty} ${adjustingMed.unit_label}; only ${adjustingMed.stock_quantity} currently in stock.`,
        'error'
      );
      return;
    }
    if (!adjustForm.reason.trim()) {
      showToast('Please provide an audit reason for this stock adjustment.', 'error');
      return;
    }

    setSubmittingAdjust(true);
    try {
      const res = await api.pharmacy.adjustStock(adjustingMed.id, {
        adjustment_type: adjustForm.adjustment_type,
        quantity: qty,
        direction:
          adjustForm.adjustment_type === 'Audit Correction'
            ? adjustForm.direction === 'add'
              ? 'in'
              : 'out'
            : undefined,
        batch_number: adjustForm.batch_number.trim() || undefined,
        expiry_date: adjustForm.expiry_date.trim() || undefined,
        reason: adjustForm.reason.trim(),
      });
      const signed =
        res.adjustment.quantity_delta >= 0
          ? `+${res.adjustment.quantity_delta}`
          : String(res.adjustment.quantity_delta);
      showToast(
        `${adjustingMed.name} stock adjusted (${signed})`,
        'success',
        `New stock: ${res.medication.stock_quantity} ${res.medication.unit_label}`
      );
      setAdjustingMed(null);
      await loadPharmacy();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to adjust stock', 'error');
    } finally {
      setSubmittingAdjust(false);
    }
  };

  const handleUpdateRxStatus = async (rx: Prescription, status: PrescriptionStatus, notes?: string) => {
    setDispensing(true);
    try {
      await api.pharmacy.updatePrescription(rx.id, {
        status,
        pharmacist_notes: notes ?? dispenseNotes,
      });
      showToast(`Prescription ${rx.prescription_code} updated to ${status}`, 'success');
      setSelectedRx(null);
      setDispenseNotes('');
      await loadPharmacy();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update prescription', 'error');
    } finally {
      setDispensing(false);
    }
  };

  const handleAddMedication = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMed(true);
    try {
      await api.pharmacy.addMedication(newMed);
      showToast(`Added ${newMed.name} to dispensary inventory`, 'success');
      setShowAddMed(false);
      setNewMed({
        name: '',
        generic_name: '',
        category: 'Antibiotic',
        dosage_form: 'Tablet',
        strength: '',
        stock_quantity: 100,
        reorder_level: 25,
        unit_label: 'Packs',
        expiry_date: '2028-01-30',
      });
      await loadPharmacy();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add medication', 'error');
    } finally {
      setSavingMed(false);
    }
  };

  const handleExportAuditCsv = () => {
    if (filteredAdjustments.length === 0) {
      showToast('No stock adjustment records to export.', 'info');
      return;
    }
    const headers = [
      'Timestamp',
      'SKU',
      'Medication',
      'Adjustment Type',
      'Quantity Delta',
      'Previous Stock',
      'New Stock',
      'Batch Number',
      'Expiry Date',
      'Reason',
      'Recorded By',
    ];
    const rows = filteredAdjustments.map((adj) => [
      adj.created_at,
      adj.medication_sku || '',
      adj.medication_name || adj.medication_id,
      adj.adjustment_type,
      adj.quantity_delta >= 0 ? `+${adj.quantity_delta}` : String(adj.quantity_delta),
      adj.previous_stock,
      adj.new_stock,
      adj.batch_number || '',
      adj.expiry_date || '',
      adj.reason,
      adj.recorded_by_name || '',
    ]);
    const csvContent =
      '\uFEFF' +
      [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `medcore-pharmacy-stock-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Pharmacy stock audit log exported to CSV', 'success');
  };

  const navItems: SidebarNavItem[] = [
    {
      id: 'prescriptions',
      label: 'Prescriptions Queue',
      icon: <Pill className="w-4 h-4" />,
      badgeCount: pendingRxCount,
    },
    {
      id: 'inventory',
      label: 'Drug Inventory',
      icon: <Package className="w-4 h-4" />,
      badgeCount: inventoryAlertCount,
    },
    {
      id: 'audit',
      label: 'Stock Audit Log',
      icon: <History className="w-4 h-4" />,
      badgeCount: adjustments.length,
    },
    { id: 'history', label: 'Dispensing Records', icon: <ClipboardList className="w-4 h-4" /> },
  ];

  const breadcrumbMap: Record<string, string> = {
    prescriptions: 'Prescription Fulfillment Queue',
    inventory: 'Medication Inventory & Expiry Control',
    audit: 'Stock Adjustment Audit Trail',
    history: 'Dispensing History Log',
  };

  return (
    <DashboardLayout
      portalTitle="Hospital Pharmacy"
      breadcrumb={breadcrumbMap[activeTab] || 'Hospital Pharmacy'}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      headerAction={
        <button
          type="button"
          onClick={() => {
            setActiveTab('inventory');
            setShowAddMed(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#4262FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2D4BE0] whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Medication</span>
        </button>
      }
    >
      {loading ? (
        <LoadingSkeleton />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Pending Prescriptions"
              value={pendingRxCount}
              icon={<Pill className="w-5 h-5" />}
              accent="amber"
            />
            <StatCard
              label="Dispensed Prescriptions"
              value={dispensedRxCount}
              icon={<CheckCircle2 className="w-5 h-5" />}
              accent="emerald"
            />
            <StatCard
              label="Expiring ≤ 60d / Expired"
              value={expiryAlertCount}
              icon={<Clock className="w-5 h-5" />}
              accent={expiredMeds.length > 0 ? 'red' : 'amber'}
            />
            <StatCard
              label="Low-Stock Alerts"
              value={lowStockMeds.length}
              icon={<AlertTriangle className="w-5 h-5" />}
              accent="red"
            />
          </div>

          {/* EXPIRY ALERT BANNER */}
          {expiryAlertCount > 0 && (
            <div
              className={`rounded-2xl border-[1.5px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                expiredMeds.length > 0
                  ? 'border-red-300 bg-red-50/90 text-red-950'
                  : 'border-amber-300 bg-amber-50/90 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 rounded-xl p-2 ${
                    expiredMeds.length > 0
                      ? 'bg-red-100 text-red-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                </div>
                <div className="text-xs space-y-0.5">
                  <p className="font-bold text-sm">
                    Pharmacy Shelf-Life Alert:{' '}
                    {expiredMeds.length > 0 && (
                      <span>
                        {expiredMeds.length} expired batch{expiredMeds.length === 1 ? '' : 'es'}
                      </span>
                    )}
                    {expiredMeds.length > 0 && expiringSoonMeds.length > 0 && ' · '}
                    {expiringSoonMeds.length > 0 && (
                      <span>
                        {expiringSoonMeds.length} expiring within 60 days
                      </span>
                    )}
                  </p>
                  <p className="opacity-85">
                    Affected items:{' '}
                    {[...expiredMeds, ...expiringSoonMeds]
                      .slice(0, 4)
                      .map((m) => `${m.name} (${getExpiryInfo(m.expiry_date).label})`)
                      .join(', ')}
                    {expiryAlertCount > 4 ? ` +${expiryAlertCount - 4} more` : ''}. Log expired disposals or fresh batch restocks to maintain a clean audit trail.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {expiredMeds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('inventory');
                      setInvFilter('expired');
                    }}
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                  >
                    Review Expired ({expiredMeds.length})
                  </button>
                )}
                {expiringSoonMeds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('inventory');
                      setInvFilter('expiring');
                    }}
                    className="rounded-lg bg-[#050038] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#4262FF]"
                  >
                    Review Expiring ≤ 60d ({expiringSoonMeds.length})
                  </button>
                )}
              </div>
            </div>
          )}

          {selectedRx && (
            <div className="rounded-xl border border-sky-300 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <p className="text-xs font-mono font-semibold text-[#4262FF]">
                    Dispense Prescription · {selectedRx.prescription_code}
                  </p>
                  <h2 className="text-base font-bold text-[#050038] mt-0.5">
                    {selectedRx.patient_name} ({selectedRx.patient_hospital_number}) · Prescribed by {selectedRx.doctor_name}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintDoc({ type: 'prescription', prescription: selectedRx })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#050038]/15 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Rx</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRx(null)}
                    className="text-xs font-semibold text-slate-500 hover:text-[#050038]"
                  >
                    Close
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {selectedRx.items.map((item) => {
                  const inv = medications.find((m) => m.id === item.medication_id);
                  const exp = inv ? getExpiryInfo(inv.expiry_date) : null;
                  return (
                    <div key={item.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-sm text-[#050038]">{item.medication_name}</p>
                        <p className="text-slate-600">
                          {item.dosage} · {item.frequency} · {item.duration} (Qty: {item.quantity_prescribed})
                        </p>
                      </div>
                      <div className="font-mono text-slate-700 flex items-center gap-2">
                        <span>
                          {inv ? `Stock: ${inv.stock_quantity} ${inv.unit_label}` : 'External / Custom'}
                        </span>
                        {exp && (exp.category === 'expired' || exp.category === 'expiring_soon') && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              exp.category === 'expired'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {exp.label}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pharmacist Counseling / Dispensing Notes
                </label>
                <input
                  type="text"
                  value={dispenseNotes}
                  onChange={(e) => setDispenseNotes(e.target.value)}
                  placeholder="Counseling instructions given to patient or availability note..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={dispensing}
                  onClick={() => handleUpdateRxStatus(selectedRx, 'Unavailable')}
                  className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  Mark Unavailable
                </button>
                <button
                  type="button"
                  disabled={dispensing}
                  onClick={() => handleUpdateRxStatus(selectedRx, 'Available')}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-[#4262FF]"
                >
                  Mark Available
                </button>
                <button
                  type="button"
                  disabled={dispensing}
                  onClick={() => handleUpdateRxStatus(selectedRx, 'Partially Dispensed')}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800"
                >
                  Partially Dispensed
                </button>
                <button
                  type="button"
                  disabled={dispensing}
                  onClick={() => handleUpdateRxStatus(selectedRx, 'Dispensed')}
                  className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  {dispensing ? 'Processing...' : 'Dispense Full Prescription'}
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: PRESCRIPTIONS QUEUE */}
          {activeTab === 'prescriptions' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {(['all', 'Pending', 'Available', 'Partially Dispensed', 'Dispensed', 'Unavailable'] as const).map(
                  (status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setRxFilter(status)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                        rxFilter === status ? 'bg-white text-[#050038] shadow-sm' : 'text-slate-600 hover:text-[#050038]'
                      }`}
                    >
                      {status === 'all' ? 'All' : status}
                    </button>
                  )
                )}
              </div>

              {filteredRx.length === 0 ? (
                <EmptyState
                  icon={<Pill className="w-5 h-5" />}
                  title="No prescriptions in this view"
                  description="Prescriptions sent by consultant doctors will appear here."
                />
              ) : (
                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Rx Code</th>
                        <th className="py-3 px-4">Patient</th>
                        <th className="py-3 px-4">Doctor</th>
                        <th className="py-3 px-4">Medications</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredRx.map((rx) => (
                        <tr key={rx.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono text-xs font-semibold">{rx.prescription_code}</td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#050038]">{rx.patient_name}</p>
                            <p className="text-xs font-mono text-slate-500">{rx.patient_hospital_number}</p>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">{rx.doctor_name}</td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            {rx.items.map((i) => `${i.medication_name} (${i.dosage})`).join(', ')}
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge status={rx.status} />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPrintDoc({ type: 'prescription', prescription: rx })}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#050038]/15 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Print Rx</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRx(rx);
                                  setDispenseNotes(rx.pharmacist_notes || '');
                                }}
                                className="rounded-lg bg-[#4262FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2D4BE0] whitespace-nowrap"
                              >
                                {rx.status === 'Dispensed' ? 'View' : 'Verify & Dispense'}
                              </button>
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

          {/* TAB 2: DRUG INVENTORY & EXPIRY CONTROL */}
          {activeTab === 'inventory' && (
            <div className="space-y-6">
              {showAddMed && (
                <form onSubmit={handleAddMedication} className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#050038]">Add Medication to Inventory</h3>
                    <button
                      type="button"
                      onClick={() => setShowAddMed(false)}
                      className="text-xs text-slate-500 hover:text-[#050038]"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      placeholder="Brand / Product Name *"
                      value={newMed.name}
                      onChange={(e) => setNewMed((p) => ({ ...p, name: e.target.value }))}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Generic Name *"
                      value={newMed.generic_name}
                      onChange={(e) => setNewMed((p) => ({ ...p, generic_name: e.target.value }))}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Strength (e.g., 500mg) *"
                      value={newMed.strength}
                      onChange={(e) => setNewMed((p) => ({ ...p, strength: e.target.value }))}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Category (e.g., Antibiotic)"
                      value={newMed.category}
                      onChange={(e) => setNewMed((p) => ({ ...p, category: e.target.value }))}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Initial Stock"
                      value={newMed.stock_quantity}
                      onChange={(e) => setNewMed((p) => ({ ...p, stock_quantity: Number(e.target.value) }))}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Reorder Threshold"
                      value={newMed.reorder_level}
                      onChange={(e) => setNewMed((p) => ({ ...p, reorder_level: Number(e.target.value) }))}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Batch Expiry Date
                      </label>
                      <input
                        type="date"
                        value={newMed.expiry_date}
                        onChange={(e) => setNewMed((p) => ({ ...p, expiry_date: e.target.value }))}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingMed}
                      className="rounded-lg bg-[#4262FF] px-4 py-2 text-xs font-semibold text-white"
                    >
                      {savingMed ? 'Saving...' : 'Save Medication'}
                    </button>
                  </div>
                </form>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                  {(
                    [
                      { id: 'all', label: `All (${medications.length})` },
                      { id: 'low_stock', label: `Low Stock (${lowStockMeds.length})` },
                      { id: 'expiring', label: `Expiring ≤ 60d (${expiringSoonMeds.length})` },
                      { id: 'expired', label: `Expired (${expiredMeds.length})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setInvFilter(item.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                        invFilter === item.id
                          ? 'bg-white text-[#050038] shadow-sm'
                          : 'text-slate-600 hover:text-[#050038]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('audit')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#050038]/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>View Stock Audit Log ({adjustments.length})</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                  {filteredMeds.length === 0 ? (
                    <div className="p-6">
                      <EmptyState
                        icon={<Package className="w-5 h-5" />}
                        title="No medications match this filter"
                        description="Switch back to All inventory to view every dispensary SKU."
                      />
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <th className="py-3 px-4">SKU</th>
                          <th className="py-3 px-4">Medication</th>
                          <th className="py-3 px-4">Stock</th>
                          <th className="py-3 px-4">Expiry Status</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Stock Control</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredMeds.map((m) => {
                          const isLow = m.stock_quantity <= m.reorder_level;
                          const exp = getExpiryInfo(m.expiry_date);
                          return (
                            <tr
                              key={m.id}
                              className={
                                exp.category === 'expired'
                                  ? 'bg-red-50/40 hover:bg-red-50/70'
                                  : exp.category === 'expiring_soon'
                                  ? 'bg-amber-50/35 hover:bg-amber-50/70'
                                  : 'hover:bg-slate-50/70'
                              }
                            >
                              <td className="py-3 px-4 font-mono text-xs">{m.sku}</td>
                              <td className="py-3 px-4">
                                <p className="font-semibold text-[#050038]">{m.name}</p>
                                <p className="text-xs text-slate-500">
                                  {m.generic_name} · {m.dosage_form} {m.strength}
                                </p>
                              </td>
                              <td className="py-3 px-4 font-mono text-xs tabular-nums font-bold text-[#050038] whitespace-nowrap">
                                {m.stock_quantity} {m.unit_label}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <p className="font-mono text-xs text-slate-700">
                                  {m.expiry_date || '—'}
                                </p>
                                <span
                                  className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    exp.category === 'expired'
                                      ? 'bg-red-100 text-red-700'
                                      : exp.category === 'expiring_soon'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {exp.label}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                <StatusBadge status={isLow ? 'Low Stock' : 'Available'} />
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAdjustModal(
                                      m,
                                      exp.category === 'expired' ? 'Expired Disposal' : 'Restock'
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#050038]/15 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5" />
                                  <span>Adjust Stock</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5">
                  <h3 className="text-sm font-bold text-[#050038]">Dispensary Stock vs. Reorder Level</h3>
                  <div className="h-64 mt-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stockChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#475569' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                        <Tooltip />
                        <Bar dataKey="stock" name="In Stock" fill="#4262FF" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="reorder" name="Reorder Level" fill="#D97706" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: STOCK AUDIT LOG */}
          {activeTab === 'audit' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                  {(['all', ...ADJUSTMENT_TYPES] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setAuditFilter(type)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                        auditFilter === type
                          ? 'bg-white text-[#050038] shadow-sm'
                          : 'text-slate-600 hover:text-[#050038]'
                      }`}
                    >
                      {type === 'all' ? 'All Movements' : type}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  disabled={filteredAdjustments.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#050038] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#4262FF] transition-colors disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Audit CSV</span>
                </button>
              </div>

              {filteredAdjustments.length === 0 ? (
                <EmptyState
                  icon={<History className="w-5 h-5" />}
                  title="No stock adjustments logged"
                  description="Use Adjust Stock on any medication to log restocks, expired disposals, damaged units, or audit corrections."
                />
              ) : (
                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-[#050038]">
                        Pharmacy Stock Adjustment Audit Trail
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Immutable ledger of batch restocks, expired disposals, damages, and physical stock counts.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-slate-500">
                      {filteredAdjustments.length} record{filteredAdjustments.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Date &amp; Time</th>
                        <th className="py-3 px-4">Medication</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4 text-right">Delta</th>
                        <th className="py-3 px-4">Stock Change</th>
                        <th className="py-3 px-4">Batch / Expiry</th>
                        <th className="py-3 px-4">Audit Reason</th>
                        <th className="py-3 px-4">Recorded By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredAdjustments.map((adj) => {
                        const isPositive = adj.quantity_delta >= 0;
                        const badgeClass =
                          adj.adjustment_type === 'Restock'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : adj.adjustment_type === 'Expired Disposal'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : adj.adjustment_type === 'Damaged'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-sky-50 text-[#4262FF] border-sky-200';
                        return (
                          <tr key={adj.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                              {formatAuditDate(adj.created_at)}
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-semibold text-[#050038] text-sm">
                                {adj.medication_name || adj.medication_id}
                              </p>
                              <p className="font-mono text-[11px] text-slate-500">
                                {adj.medication_sku || '—'}
                              </p>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold ${badgeClass}`}
                              >
                                {adj.adjustment_type}
                              </span>
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                isPositive ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {isPositive ? `+${adj.quantity_delta}` : adj.quantity_delta}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {adj.previous_stock} → <strong className="text-[#050038]">{adj.new_stock}</strong>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                              <div>{adj.batch_number || '—'}</div>
                              {adj.expiry_date && (
                                <div className="text-[10px] text-slate-400">
                                  Exp: {adj.expiry_date}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-700 max-w-[240px]">
                              {adj.reason}
                            </td>
                            <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                              {adj.recorded_by_name || 'Pharmacy Staff'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: DISPENSING HISTORY */}
          {activeTab === 'history' && (
            <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-sm font-bold text-[#050038]">Pharmacy Dispensing Audit Records</h2>
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Rx Code</th>
                    <th className="py-3 px-4">Patient</th>
                    <th className="py-3 px-4">Dispensed By</th>
                    <th className="py-3 px-4">Notes</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Document</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {prescriptions
                    .filter((p) => p.status === 'Dispensed' || p.status === 'Partially Dispensed')
                    .map((rx) => (
                      <tr key={rx.id}>
                        <td className="py-3 px-4 font-mono text-xs font-semibold">{rx.prescription_code}</td>
                        <td className="py-3 px-4 font-medium text-[#050038]">{rx.patient_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {rx.dispensing_records?.[0]?.dispensed_by_name || 'Pharmacy Staff'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{rx.pharmacist_notes || '—'}</td>
                        <td className="py-3 px-4">
                          <StatusBadge status={rx.status} />
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setPrintDoc({ type: 'prescription', prescription: rx })}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#050038]/15 bg-white px-2.5 py-1 text-xs font-semibold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print Rx</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* STOCK ADJUSTMENT MODAL */}
      {adjustingMed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/55 p-4"
          onClick={() => setAdjustingMed(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Adjust Stock · ${adjustingMed.name}`}
        >
          <form
            onSubmit={handleSubmitAdjustment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border-[1.5px] border-[#050038]/15 bg-white p-6 shadow-[0_24px_60px_rgba(5,0,56,0.24)] space-y-4"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <p className="font-mono text-xs font-bold text-[#4262FF]">
                  Stock Adjustment · {adjustingMed.sku}
                </p>
                <h3 className="font-display text-base font-bold text-[#050038] mt-0.5">
                  {adjustingMed.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Current Stock:{' '}
                  <strong className="font-mono text-[#050038]">
                    {adjustingMed.stock_quantity} {adjustingMed.unit_label}
                  </strong>{' '}
                  · Current Expiry: <span className="font-mono">{adjustingMed.expiry_date || '—'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustingMed(null)}
                className="p-1 text-slate-400 hover:text-[#050038]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Adjustment Type *
                </label>
                <select
                  value={adjustForm.adjustment_type}
                  onChange={(e) => {
                    const nextType = e.target.value as StockAdjustmentType;
                    setAdjustForm((prev) => ({
                      ...prev,
                      adjustment_type: nextType,
                      direction: nextType === 'Restock' ? 'add' : 'deduct',
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-[#050038] focus:border-[#4262FF] focus:outline-none"
                >
                  {ADJUSTMENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Quantity ({adjustingMed.unit_label}) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step={1}
                  value={adjustForm.quantity}
                  onChange={(e) =>
                    setAdjustForm((prev) => ({ ...prev, quantity: Number(e.target.value) }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-[#050038] focus:border-[#4262FF] focus:outline-none"
                />
              </div>
            </div>

            {adjustForm.adjustment_type === 'Audit Correction' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Correction Direction
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustForm((p) => ({ ...p, direction: 'add' }))}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                      adjustForm.direction === 'add'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    + Add Surplus Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustForm((p) => ({ ...p, direction: 'deduct' }))}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                      adjustForm.direction === 'deduct'
                        ? 'border-red-500 bg-red-50 text-red-800'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    − Deduct Shortage
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Batch / Lot Number
                </label>
                <input
                  type="text"
                  placeholder="e.g., BTH-2026-44B"
                  value={adjustForm.batch_number}
                  onChange={(e) =>
                    setAdjustForm((prev) => ({ ...prev, batch_number: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {adjustForm.adjustment_type === 'Restock'
                    ? 'Updated Batch Expiry Date'
                    : 'Batch Expiry Date'}
                </label>
                <input
                  type="date"
                  value={adjustForm.expiry_date}
                  onChange={(e) =>
                    setAdjustForm((prev) => ({ ...prev, expiry_date: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mandatory Audit Reason *
              </label>
              <textarea
                rows={2}
                required
                placeholder="e.g., Supplier invoice #SUP-884 received, or Expired lot quarantined & destroyed..."
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm((prev) => ({ ...prev, reason: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
              />
            </div>

            <div
              className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between text-xs ${
                projectedStock < 0
                  ? 'border-red-300 bg-red-50 text-red-800'
                  : 'border-slate-200 bg-[#FAFAFC] text-slate-700'
              }`}
            >
              <span>Projected Stock After Adjustment</span>
              <span className="font-mono font-bold tabular-nums text-sm">
                {adjustingMed.stock_quantity} →{' '}
                <span className={projectedStock < 0 ? 'text-red-700' : 'text-[#050038]'}>
                  {projectedStock} {adjustingMed.unit_label}
                </span>
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustingMed(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingAdjust || projectedStock < 0}
                className="rounded-xl bg-[#4262FF] px-4 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] disabled:opacity-50"
              >
                {submittingAdjust ? 'Saving Audit...' : 'Confirm Stock Adjustment'}
              </button>
            </div>
          </form>
        </div>
      )}

      <PrintableDocumentModal document={printDoc} onClose={() => setPrintDoc(null)} />
    </DashboardLayout>
  );
}

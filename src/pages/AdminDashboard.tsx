import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Archive,
  BedDouble,
  Building2,
  Calendar,
  DatabaseBackup,
  FileText,
  ImagePlus,
  KeyRound,
  LayoutDashboard,
  Receipt,
  Settings,
  ShieldCheck,
  Tags,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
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
import { LoadingSkeleton } from '../components/ui/EmptyState';
import { StatCard } from '../components/ui/StatCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import {
  CLINIC_CURRENCIES,
  formatClinicMoneyCompact,
  isSafeClinicLogoUrl,
  notifyClinicSettingsChanged,
  useClinicSettings,
} from '../lib/clinicBranding';
import type {
  ActivityLog,
  AdminOverviewStats,
  Appointment,
  Department,
  InvoiceItemCategory,
  PatientRecord,
  ServiceTariff,
  StaffAccountSummary,
  SystemSettings,
  UserRole,
} from '../types/hospital';

const VALID_ADMIN_TABS = new Set([
  'overview',
  'staff',
  'tariffs',
  'departments',
  'operations',
  'logs',
  'settings',
]);

const TARIFF_CATEGORIES: InvoiceItemCategory[] = [
  'Consultation',
  'Laboratory',
  'Pharmacy',
  'Procedure',
  'Ward / Bed',
  'Other',
];

export function AdminDashboard() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const clinicSettings = useClinicSettings();
  const currencySymbol = clinicSettings.currency_symbol || '₦';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isSuperAdmin = user?.role === 'super_admin';

  const initialTabParam = searchParams.get('tab') || 'overview';
  const [activeTab, setActiveTab] = useState(
    VALID_ADMIN_TABS.has(initialTabParam) ? initialTabParam : 'overview'
  );
  const [logFilter, setLogFilter] = useState<'all' | 'super_admin'>('all');
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<AdminOverviewStats>({
    total_patients: 0,
    active_patients: 0,
    archived_patients: 0,
    hmo_patients: 0,
    total_staff: 0,
    total_appointments: 0,
    todays_appointments: 0,
    pending_labs: 0,
    pending_prescriptions: 0,
    low_stock_medications: 0,
  });
  const [staff, setStaff] = useState<StaffAccountSummary[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [tariffs, setTariffs] = useState<ServiceTariff[]>([]);
  const [tariffPriceDrafts, setTariffPriceDrafts] = useState<Record<string, string>>({});
  const [newTariff, setNewTariff] = useState({
    code: '',
    name: '',
    category: 'Consultation' as InvoiceItemCategory,
    unit_price: '',
  });
  const [creatingTariff, setCreatingTariff] = useState(false);

  // Admin Reset Staff Password modal
  const [resetTarget, setResetTarget] = useState<StaffAccountSummary | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resettingPw, setResettingPw] = useState(false);

  // Backup export state
  const [exportingBackup, setExportingBackup] = useState(false);

  // Create Staff Form
  const [staffForm, setStaffForm] = useState({
    full_name: '',
    email: '',
    password: '',
    phone: '',
    role: 'nurse' as UserRole,
    department_id: '',
    specialization: '',
    consultation_room: '',
  });
  const [creatingStaff, setCreatingStaff] = useState(false);

  // Create Department Form
  const [deptForm, setDeptForm] = useState({
    name: '',
    code: '',
    location: '',
    description: '',
  });
  const [creatingDept, setCreatingDept] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, patRes, apptRes, tariffRes] = await Promise.all([
        api.admin.overview(),
        api.patients.list(),
        api.appointments.list(),
        api.billing.listTariffs(),
      ]);
      setStats(ovRes.stats);
      setStaff(ovRes.staff);
      setDepartments(ovRes.departments);
      setActivityLogs(ovRes.activity_logs);
      setSettings(ovRes.settings);
      setPatients(patRes.patients);
      setAppointments(apptRes.appointments);
      setTariffs(tariffRes.tariffs);
      const drafts: Record<string, string> = {};
      tariffRes.tariffs.forEach((t) => {
        drafts[t.id] = String(t.unit_price);
      });
      setTariffPriceDrafts(drafts);
      setStaffForm((prev) => ({
        ...prev,
        department_id: prev.department_id || ovRes.departments[0]?.id || '',
      }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load admin overview', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    const paramTab = searchParams.get('tab') || 'overview';
    if (VALID_ADMIN_TABS.has(paramTab) && paramTab !== activeTab) {
      setActiveTab(paramTab);
    }
  }, [searchParams, activeTab]);

  const apptStatusChart = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of appointments) {
      counts[a.status] = (counts[a.status] || 0) + 1;
    }
    return Object.entries(counts).map(([status, count]) => ({ status, count }));
  }, [appointments]);

  const visibleLogs = useMemo(() => {
    if (logFilter === 'super_admin') {
      return activityLogs.filter(
        (log) => log.actor_role === 'super_admin' || log.action.startsWith('SUPER_ADMIN')
      );
    }
    return activityLogs;
  }, [activityLogs, logFilter]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingStaff(true);
    try {
      await api.admin.createStaff(staffForm);
      showToast(`Staff account provisioned for ${staffForm.full_name}`, 'success');
      setStaffForm((prev) => ({
        ...prev,
        full_name: '',
        email: '',
        password: '',
        phone: '',
        specialization: '',
        consultation_room: '',
      }));
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create staff account', 'error');
    } finally {
      setCreatingStaff(false);
    }
  };

  const handleToggleStaffActive = async (member: StaffAccountSummary) => {
    try {
      await api.admin.updateStaff(member.id, { is_active: !member.is_active });
      showToast(`${member.full_name} ${member.is_active ? 'deactivated' : 'activated'}`, 'info');
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleChangeStaffRole = async (member: StaffAccountSummary, role: UserRole) => {
    try {
      await api.admin.updateStaff(member.id, { role });
      showToast(`Role updated for ${member.full_name}`, 'success');
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Role update failed', 'error');
    }
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingDept(true);
    try {
      await api.admin.createDepartment(deptForm);
      showToast(`Department ${deptForm.name} created`, 'success');
      setDeptForm({ name: '', code: '', location: '', description: '' });
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create department', 'error');
    } finally {
      setCreatingDept(false);
    }
  };

  const handleToggleDepartment = async (dept: Department) => {
    try {
      await api.admin.updateDepartment(dept.id, { is_active: !dept.is_active });
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleLogoFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showToast('Please upload a PNG, JPEG, or WEBP logo image (SVG is not allowed).', 'error');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showToast('Image file is too large. Please pick an image under 4 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) return;
      const img = new Image();
      img.onload = () => {
        const maxSide = 260;
        let width = img.naturalWidth || maxSide;
        let height = img.naturalHeight || maxSide;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = window.document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/png');
        if (!isSafeClinicLogoUrl(compressed)) {
          showToast('Logo is still too large after optimization. Please choose a simpler image.', 'error');
          return;
        }
        setSettings((prev) => (prev ? { ...prev, logo_data_url: compressed } : prev));
        showToast('Clinic logo ready — click Save Settings to apply everywhere.', 'info');
      };
      img.onerror = () => {
        showToast('Unable to decode selected image file.', 'error');
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      const res = await api.admin.updateSettings(settings);
      notifyClinicSettingsChanged(res.settings || settings);
      showToast('Clinic branding & system configuration saved', 'success');
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(newTariff.unit_price);
    if (!newTariff.code.trim() || !newTariff.name.trim() || Number.isNaN(price) || price < 0) {
      showToast('Enter a valid tariff code, name, and price.', 'error');
      return;
    }
    setCreatingTariff(true);
    try {
      await api.billing.createTariff({
        code: newTariff.code.trim().toUpperCase(),
        name: newTariff.name.trim(),
        category: newTariff.category,
        unit_price: price,
      });
      showToast(`Added clinic tariff ${newTariff.code.toUpperCase()}`, 'success');
      setNewTariff({ code: '', name: '', category: 'Consultation', unit_price: '' });
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add tariff', 'error');
    } finally {
      setCreatingTariff(false);
    }
  };

  const handleSaveTariffPrice = async (tariff: ServiceTariff) => {
    const nextPrice = Number(tariffPriceDrafts[tariff.id]);
    if (Number.isNaN(nextPrice) || nextPrice < 0) {
      showToast('Enter a valid non-negative price.', 'error');
      return;
    }
    try {
      await api.billing.updateTariff(tariff.id, { unit_price: nextPrice });
      showToast(
        `Updated ${tariff.name} price to ${formatClinicMoneyCompact(nextPrice, currencySymbol)}`,
        'success'
      );
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update tariff price', 'error');
    }
  };

  const handleToggleTariff = async (tariff: ServiceTariff) => {
    try {
      await api.billing.updateTariff(tariff.id, { is_active: !tariff.is_active });
      showToast(`${tariff.name} ${tariff.is_active ? 'disabled' : 'activated'}`, 'info');
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to toggle tariff', 'error');
    }
  };

  const handleResetStaffPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPasswordValue.length < 8) {
      showToast('Temporary password must be at least 8 characters.', 'error');
      return;
    }
    setResettingPw(true);
    try {
      await api.admin.resetStaffPassword(resetTarget.id, resetPasswordValue);
      showToast(
        `Password reset for ${resetTarget.full_name}`,
        'success',
        'Previous sessions for this staff account were revoked.'
      );
      setResetTarget(null);
      setResetPasswordValue('');
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to reset staff password', 'error');
    } finally {
      setResettingPw(false);
    }
  };

  const handleDownloadBackup = async () => {
    setExportingBackup(true);
    try {
      const backup = await api.admin.downloadBackup();
      const json = JSON.stringify(backup, null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = `medcore-clinic-backup-${new Date().toISOString().slice(0, 10)}.json`;
      window.document.body.appendChild(link);
      link.click();
      window.document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast('Full clinic backup snapshot downloaded (.json)', 'success');
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to export clinic backup', 'error');
    } finally {
      setExportingBackup(false);
    }
  };

  const handleTabChange = (nextTab: string) => {
    if (nextTab === 'patients') {
      navigate('/clinic/admin/patients');
      return;
    }
    setActiveTab(nextTab);
    if (nextTab === 'overview') {
      setSearchParams({});
    } else {
      setSearchParams({ tab: nextTab });
    }
  };

  const navItems: SidebarNavItem[] = [
    { id: 'overview', label: 'Clinic Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'patients', label: 'Patient Directory', icon: <Users className="w-4 h-4" /> },
    { id: 'staff', label: 'Staff & Roles', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'tariffs', label: 'Price Catalog', icon: <Tags className="w-4 h-4" />, badgeCount: tariffs.length },
    { id: 'departments', label: 'Clinic Units', icon: <Building2 className="w-4 h-4" /> },
    { id: 'operations', label: 'Queue & Visits', icon: <Calendar className="w-4 h-4" /> },
    { id: 'logs', label: 'Audit Logs', icon: <FileText className="w-4 h-4" /> },
    { id: 'settings', label: 'Clinic Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const breadcrumbMap: Record<string, string> = {
    overview: 'Clinic Admin Overview',
    staff: 'Clinic Staff & Role Management',
    tariffs: 'Editable Clinic Price Catalog & Tariffs',
    departments: 'Clinic Departments & Units',
    operations: 'Patients & Visits Monitor',
    logs: 'Clinic Activity Audit Logs',
    settings: 'Clinic Policy, Settings & Data Backup',
  };

  return (
    <DashboardLayout
      portalTitle={isSuperAdmin ? 'Clinic Super Admin' : 'Clinic Administrator'}
      breadcrumb={breadcrumbMap[activeTab] || 'Clinic Administration'}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={handleTabChange}
      headerAction={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/clinic/admin/patients')}
            className="inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[#050038]/15 bg-white px-3 py-2 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] whitespace-nowrap shrink-0 transition-colors"
          >
            <Users className="w-3.5 h-3.5 text-[#4262FF]" />
            <span>Patient Directory</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('staff')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#4262FF] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] whitespace-nowrap shrink-0 transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add Clinic Staff</span>
          </button>
        </div>
      }
    >
      {loading ? (
        <LoadingSkeleton />
      ) : (
        <div className="space-y-6">
          {isSuperAdmin && (
            <div className="rounded-2xl border-[1.5px] border-[#050038] bg-[#050038] px-5 py-3.5 text-xs text-white/90 flex flex-wrap items-center justify-between gap-2 shadow-[0_8px_24px_rgba(5,0,56,0.12)]">
              <div className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#FFD02F] text-[#050038] shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </span>
                <span>
                  <strong className="font-bold text-white">Clinic Administrator Control:</strong>{' '}
                  Manage all clinic staff, patient records, departments, and switch to any clinical desk directly from the left rail.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLogFilter('super_admin');
                  setActiveTab('logs');
                }}
                className="font-bold text-[#FFD02F] hover:underline whitespace-nowrap"
              >
                View Super Admin Audit
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Registered Patients"
              value={stats.total_patients}
              icon={<Users className="w-5 h-5" />}
              accent="blue"
            />
            <StatCard
              label="Hospital Staff Accounts"
              value={stats.total_staff}
              icon={<ShieldCheck className="w-5 h-5" />}
              accent="teal"
            />
            <StatCard
              label="Total Appointments"
              value={stats.total_appointments}
              hint={`${stats.todays_appointments} scheduled today`}
              icon={<Calendar className="w-5 h-5" />}
              accent="emerald"
            />
            <StatCard
              label="Pending Labs / Rx"
              value={`${stats.pending_labs} / ${stats.pending_prescriptions}`}
              hint={`${stats.low_stock_medications} low-stock drugs`}
              icon={<Activity className="w-5 h-5" />}
              accent="amber"
            />
          </div>

          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#050038]">
                      Clinic Patient Registry Metrics
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Live summary of active patient files, HMO / corporate enrollees, and archived records
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/clinic/admin/patients')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#4262FF] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Open Patient Directory</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <StatCard
                    label="Active Patient Files"
                    value={stats.active_patients}
                    hint="Available for clinic scheduling & triage"
                    icon={<UserCheck className="w-5 h-5" />}
                    accent="emerald"
                  />
                  <StatCard
                    label="HMO / Corporate Patients"
                    value={stats.hmo_patients}
                    hint="Insured & corporate clinic accounts"
                    icon={<ShieldCheck className="w-5 h-5" />}
                    accent="blue"
                  />
                  <StatCard
                    label="Archived Files"
                    value={stats.archived_patients}
                    hint="Inactive records with history preserved"
                    icon={<Archive className="w-5 h-5" />}
                    accent="amber"
                  />
                </div>
              </div>

              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#050038]">
                      Clinic Billing, Auto-Bills &amp; Inpatient Snapshot
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Live collected clinic revenue, queued department auto-bills, and ward bed occupancy
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('/clinic/wards')}
                      className="inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[#050038]/15 bg-white px-3.5 py-2 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] whitespace-nowrap"
                    >
                      <BedDouble className="w-3.5 h-3.5 text-[#4262FF]" />
                      <span>Open Wards &amp; Beds</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/clinic/billing')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>Open Billing &amp; Cashier Desk</span>
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <StatCard
                    label="Total Revenue Collected"
                    value={formatClinicMoneyCompact(stats.total_revenue || 0, currencySymbol)}
                    hint="All settled cash, POS, transfer & HMO receipts"
                    icon={<Wallet className="w-5 h-5" />}
                    accent="emerald"
                  />
                  <StatCard
                    label="Outstanding Receivables"
                    value={formatClinicMoneyCompact(stats.outstanding_balance || 0, currencySymbol)}
                    hint={`${stats.pending_auto_bills ?? 0} pending department auto-bills`}
                    icon={<Receipt className="w-5 h-5" />}
                    accent="amber"
                  />
                  <StatCard
                    label="Inpatient Admissions"
                    value={stats.active_admissions ?? 0}
                    hint={`${stats.available_beds ?? 0} ward beds currently available`}
                    icon={<BedDouble className="w-5 h-5" />}
                    accent="blue"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5">
                  <h2 className="text-sm font-bold text-[#050038]">Appointments by Workflow Status</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Live distribution across hospital queues</p>
                  <div className="h-72 mt-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={apptStatusChart} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#475569' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#4262FF" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <h2 className="text-sm font-bold text-[#050038]">Recent Audit Events</h2>
                    <button
                      type="button"
                      onClick={() => handleTabChange('logs')}
                      className="text-xs font-semibold text-[#2D4BE0] hover:underline"
                    >
                      Full log
                    </button>
                  </div>
                  <div className="mt-3 space-y-3">
                    {activityLogs.slice(0, 6).map((log) => (
                      <div key={log.id} className="pb-2.5 border-b border-slate-100 last:border-0 text-xs">
                        <p className="font-semibold text-[#050038]">{log.action}</p>
                        <p className="text-slate-600 mt-0.5">{log.details}</p>
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {log.actor_name} ({log.actor_role}) · {new Date(log.created_at).toLocaleTimeString()}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'staff' && (
            <div className="space-y-6">
              <form onSubmit={handleCreateStaff} className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#050038]">Create Staff Account &amp; Assign Role</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isSuperAdmin
                      ? 'Privileged roles (Nurse, Lab Scientist, Pharmacist, Doctor, Admin) are strictly provisioned here.'
                      : 'Clinical roles (Nurse, Lab Scientist, Pharmacist, Doctor) are provisioned here. Administrator provisioning requires Super Admin.'}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <input
                    type="text"
                    required
                    placeholder="Full Name *"
                    value={staffForm.full_name}
                    onChange={(e) => setStaffForm((p) => ({ ...p, full_name: e.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Official Email *"
                    value={staffForm.email}
                    onChange={(e) => setStaffForm((p) => ({ ...p, email: e.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Temporary Password *"
                    value={staffForm.password}
                    onChange={(e) => setStaffForm((p) => ({ ...p, password: e.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="tel"
                    placeholder="Phone Number"
                    value={staffForm.phone}
                    onChange={(e) => setStaffForm((p) => ({ ...p, phone: e.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    value={staffForm.role}
                    onChange={(e) => setStaffForm((p) => ({ ...p, role: e.target.value as UserRole }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="nurse">Nursing Station</option>
                    <option value="doctor">Consultant / Doctor</option>
                    <option value="lab">Medical Laboratory</option>
                    <option value="pharmacy">Hospital Pharmacy</option>
                    <option value="billing">Billing &amp; Cashier</option>
                    {isSuperAdmin && <option value="admin">System Administrator</option>}
                  </select>
                  {staffForm.role === 'doctor' && (
                    <>
                      <select
                        value={staffForm.department_id}
                        onChange={(e) => setStaffForm((p) => ({ ...p, department_id: e.target.value }))}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                      >
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="Specialization (e.g., Family Medicine)"
                        value={staffForm.specialization}
                        onChange={(e) => setStaffForm((p) => ({ ...p, specialization: e.target.value }))}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        placeholder="Consultation Room (e.g., Room 3)"
                        value={staffForm.consultation_room}
                        onChange={(e) => setStaffForm((p) => ({ ...p, consultation_room: e.target.value }))}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </>
                  )}
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingStaff}
                    className="rounded-lg bg-[#4262FF] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2D4BE0] disabled:opacity-60"
                  >
                    {creatingStaff ? 'Provisioning...' : 'Create Staff Account'}
                  </button>
                </div>
              </form>

              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Staff Name</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">Assigned Role</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {staff.map((member) => {
                      const isRowSuperAdmin = member.role === 'super_admin';
                      const isAdminLocked = member.role === 'admin' && !isSuperAdmin;
                      return (
                        <tr key={member.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#050038]">{member.full_name}</p>
                            {member.login_username && (
                              <p className="text-xs font-mono text-slate-600">
                                Privileged ID: {member.login_username}
                              </p>
                            )}
                            {member.specialization && (
                              <p className="text-xs text-slate-500">
                                {member.specialization} · {member.consultation_room}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">{member.email}</td>
                          <td className="py-3 px-4">
                            {isRowSuperAdmin ? (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white">
                                Super Admin · Protected
                              </span>
                            ) : isAdminLocked ? (
                              <span className="inline-flex items-center rounded bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                                Admin · Locked
                              </span>
                            ) : (
                              <select
                                value={member.role}
                                onChange={(e) => handleChangeStaffRole(member, e.target.value as UserRole)}
                                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium"
                              >
                                <option value="nurse">Nurse</option>
                                <option value="doctor">Doctor</option>
                                <option value="lab">Lab Scientist</option>
                                <option value="pharmacy">Pharmacist</option>
                                <option value="billing">Billing &amp; Cashier</option>
                                {isSuperAdmin && <option value="admin">Admin</option>}
                              </select>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge status={member.is_active ? 'Active' : 'Inactive'} />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {isRowSuperAdmin ? (
                              <span className="text-xs font-medium text-slate-400">Immutable</span>
                            ) : isAdminLocked ? (
                              <span className="text-xs font-medium text-slate-400">Super Admin Only</span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetTarget(member);
                                    setResetPasswordValue('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-[#4262FF]/30 bg-[#E8F1FF]/60 px-2.5 py-1 text-xs font-semibold text-[#4262FF] hover:bg-[#E8F1FF]"
                                >
                                  <KeyRound className="w-3 h-3" />
                                  <span>Reset Password</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStaffActive(member)}
                                  className="rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  {member.is_active ? 'Deactivate' : 'Activate'}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'tariffs' && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateTariff}
                className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-6 space-y-4"
              >
                <div>
                  <h2 className="text-base font-bold text-[#050038]">
                    Add Service Tariff to Clinic Price Catalog
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Prices configured here appear automatically in Billing invoice presets and
                    drive Laboratory auto-billing rates.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
                  <input
                    type="text"
                    required
                    placeholder="Code (e.g., LAB-ECG) *"
                    value={newTariff.code}
                    onChange={(e) => setNewTariff((p) => ({ ...p, code: e.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Service / Test Name *"
                    value={newTariff.name}
                    onChange={(e) => setNewTariff((p) => ({ ...p, name: e.target.value }))}
                    className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    value={newTariff.category}
                    onChange={(e) =>
                      setNewTariff((p) => ({ ...p, category: e.target.value as InvoiceItemCategory }))
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {TARIFF_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-slate-700">
                      Unit Price ({currencySymbol}):
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      step={50}
                      placeholder="5000"
                      value={newTariff.unit_price}
                      onChange={(e) => setNewTariff((p) => ({ ...p, unit_price: e.target.value }))}
                      className="w-40 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={creatingTariff}
                    className="rounded-lg bg-[#4262FF] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2D4BE0] disabled:opacity-60"
                  >
                    {creatingTariff ? 'Adding Tariff...' : 'Add Clinic Tariff'}
                  </button>
                </div>
              </form>

              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Code</th>
                      <th className="py-3 px-4">Service Name</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Unit Price ({currencySymbol})</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {tariffs.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-xs font-bold text-[#4262FF]">
                          {t.code}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#050038]">{t.name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{t.category}</td>
                        <td className="py-3 px-4">
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              step={50}
                              value={tariffPriceDrafts[t.id] ?? String(t.unit_price)}
                              onChange={(e) =>
                                setTariffPriceDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                              }
                              className="w-28 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-mono font-bold text-[#050038]"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveTariffPrice(t)}
                              className="rounded-lg bg-[#050038] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#4262FF]"
                            >
                              Save
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge status={t.is_active ? 'Active' : 'Inactive'} />
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => void handleToggleTariff(t)}
                            className="rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {t.is_active ? 'Disable' : 'Enable'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'departments' && (
            <div className="space-y-6">
              <form onSubmit={handleCreateDepartment} className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-6 space-y-4">
                <h2 className="text-base font-bold text-[#050038]">Add Clinical Department</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <input
                    type="text"
                    required
                    placeholder="Department Name *"
                    value={deptForm.name}
                    onChange={(e) => setDeptForm((p) => ({ ...p, name: e.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Code (e.g., DENT) *"
                    value={deptForm.code}
                    onChange={(e) => setDeptForm((p) => ({ ...p, code: e.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                  />
                  <input
                    type="text"
                    placeholder="Building / Wing Location"
                    value={deptForm.location}
                    onChange={(e) => setDeptForm((p) => ({ ...p, location: e.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Department Description"
                    value={deptForm.description}
                    onChange={(e) => setDeptForm((p) => ({ ...p, description: e.target.value }))}
                    className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingDept}
                    className="rounded-lg bg-[#4262FF] px-4 py-2 text-xs font-semibold text-white"
                  >
                    {creatingDept ? 'Adding...' : 'Add Department'}
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {departments.map((d) => (
                  <div key={d.id} className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-5 flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-mono font-semibold text-[#4262FF]">
                        {d.code} · {d.location || 'Main Complex'}
                      </p>
                      <h3 className="text-sm font-bold text-[#050038] mt-1">{d.name}</h3>
                      <p className="text-xs text-slate-600 mt-1">{d.description}</p>
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <StatusBadge status={d.is_active ? 'Active' : 'Inactive'} />
                      <button
                        type="button"
                        onClick={() => handleToggleDepartment(d)}
                        className="text-xs font-semibold text-[#2D4BE0] hover:underline"
                      >
                        {d.is_active ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'operations' && (
            <div className="space-y-6">
              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-bold text-[#050038]">Hospital Appointments Monitor</h2>
                </div>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Code</th>
                      <th className="py-3 px-4">Patient</th>
                      <th className="py-3 px-4">Department</th>
                      <th className="py-3 px-4">Doctor</th>
                      <th className="py-3 px-4">Schedule</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {appointments.map((a) => (
                      <tr key={a.id}>
                        <td className="py-3 px-4 font-mono text-xs font-semibold">{a.appointment_code}</td>
                        <td className="py-3 px-4 font-medium text-[#050038]">{a.patient_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{a.department_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-700">{a.doctor_name || 'Unassigned'}</td>
                        <td className="py-3 px-4 font-mono text-xs">{a.appointment_date} {a.appointment_time}</td>
                        <td className="py-3 px-4"><StatusBadge status={a.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-bold text-[#050038]">Patient Directory ({patients.length})</h2>
                </div>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Hospital No</th>
                      <th className="py-3 px-4">Name</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Phone</th>
                      <th className="py-3 px-4">Blood / Genotype</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {patients.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-[#4262FF]">{p.hospital_number}</td>
                        <td className="py-3 px-4 font-medium text-[#050038]">{p.full_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{p.patient_category}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600">{p.phone || '—'}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700">{p.blood_group} / {p.genotype}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'logs' && (
            <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-[#050038]">System Activity &amp; Audit Logs</h2>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setLogFilter('all')}
                    className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                      logFilter === 'all' ? 'bg-white text-[#050038] shadow-xs' : 'text-slate-600 hover:text-[#050038]'
                    }`}
                  >
                    All Audit Logs ({activityLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogFilter('super_admin')}
                    className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                      logFilter === 'super_admin'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-[#050038]'
                    }`}
                  >
                    Super Admin Audit
                  </button>
                </div>
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Entity</th>
                    <th className="py-3 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {visibleLogs.map((log) => {
                    const isSuperEvent = log.actor_role === 'super_admin' || log.action.startsWith('SUPER_ADMIN');
                    return (
                      <tr key={log.id} className={isSuperEvent ? 'bg-slate-50/90 hover:bg-slate-100/70' : 'hover:bg-slate-50/70'}>
                        <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-medium text-[#050038]">
                          {log.actor_name}{' '}
                          <span
                            className={
                              log.actor_role === 'super_admin'
                                ? 'inline-block rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-white'
                                : 'text-slate-400'
                            }
                          >
                            ({log.actor_role})
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-[#4262FF]">{log.action}</td>
                        <td className="py-3 px-4 font-mono text-slate-600">
                          {log.entity_type} {log.entity_id ? `· ${log.entity_id}` : ''}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{log.details}</td>
                      </tr>
                    );
                  })}
                  {visibleLogs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        No audit events recorded for this filter yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'settings' && settings && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <form onSubmit={handleSaveSettings} className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#050038]">
                    Clinic Branding, Letterhead &amp; Currency Settings
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Customizes your login screen, navigation bar, billing currency, and every A4
                    printed receipt, lab report, prescription, and discharge summary.
                  </p>
                </div>

                {/* Clinic Logo Uploader */}
                <div className="rounded-xl border border-slate-200 bg-[#FAFAFC] p-4">
                  <label className="block text-xs font-semibold text-[#050038] mb-2">
                    Clinic Logo (PNG, JPEG, or WEBP)
                  </label>
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="h-16 w-16 rounded-xl border border-[#050038]/15 bg-white flex items-center justify-center overflow-hidden p-1.5 shrink-0">
                      {isSafeClinicLogoUrl(settings.logo_data_url) ? (
                        <img
                          src={settings.logo_data_url!}
                          alt="Clinic logo preview"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="font-mono text-[10px] text-slate-400 text-center leading-tight">
                          No Logo
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#050038] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#4262FF] transition-colors">
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>Upload Clinic Logo</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleLogoFileSelected}
                          className="sr-only"
                        />
                      </label>
                      {settings.logo_data_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setSettings((s) => (s ? { ...s, logo_data_url: null } : s))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Clinic / Hospital Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={settings.hospital_name}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, hospital_name: e.target.value } : s))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Clinic Street Address (Shown on A4 Letterheads)
                  </label>
                  <input
                    type="text"
                    value={settings.clinic_address || ''}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, clinic_address: e.target.value } : s))
                    }
                    placeholder="14 Unity Crescent, Victoria Island, Lagos"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      License / Registration No. (RC / HEFAMAA)
                    </label>
                    <input
                      type="text"
                      value={settings.registration_number || ''}
                      onChange={(e) =>
                        setSettings((s) =>
                          s ? { ...s, registration_number: e.target.value } : s
                        )
                      }
                      placeholder="RC-482910 · HEFAMAA-0912"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Billing &amp; Receipt Currency
                    </label>
                    <select
                      value={settings.currency_code || 'NGN'}
                      onChange={(e) => {
                        const selected = CLINIC_CURRENCIES.find((c) => c.code === e.target.value);
                        setSettings((s) =>
                          s
                            ? {
                                ...s,
                                currency_code: selected?.code || 'NGN',
                                currency_symbol: selected?.symbol || '₦',
                              }
                            : s
                        );
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
                    >
                      {CLINIC_CURRENCIES.map((cur) => (
                        <option key={cur.code} value={cur.code}>
                          {cur.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Reception &amp; Emergency Phone (Shown on Printed Receipts &amp; Reports)
                  </label>
                  <input
                    type="text"
                    value={settings.emergency_phone || ''}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, emergency_phone: e.target.value } : s))
                    }
                    placeholder="+234 800 555 0199"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Clinic Operating Hours
                  </label>
                  <input
                    type="text"
                    value={settings.clinic_hours}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, clinic_hours: e.target.value } : s))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Max Daily Visits
                    </label>
                    <input
                      type="number"
                      min={10}
                      value={settings.max_daily_appointments}
                      onChange={(e) =>
                        setSettings((s) =>
                          s ? { ...s, max_daily_appointments: Number(e.target.value) } : s
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Slot Interval (Minutes)
                    </label>
                    <input
                      type="number"
                      min={10}
                      value={settings.appointment_slot_minutes}
                      onChange={(e) =>
                        setSettings((s) =>
                          s ? { ...s, appointment_slot_minutes: Number(e.target.value) } : s
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={settings.allow_patient_cancellations}
                    onChange={(e) =>
                      setSettings((s) =>
                        s ? { ...s, allow_patient_cancellations: e.target.checked } : s
                      )
                    }
                    className="rounded border-slate-300"
                  />
                  <span>Allow front-desk staff to cancel un-checked-in visits</span>
                </label>
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="rounded-lg bg-[#4262FF] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2D4BE0]"
                  >
                    {savingSettings ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </form>

              {isSuperAdmin && (
                <div className="rounded-2xl border-[1.5px] border-[#050038]/12 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#FFF5C2] text-[#050038] flex items-center justify-center shrink-0">
                      <DatabaseBackup className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#050038]">
                        Clinic Data Backup &amp; Export
                      </h2>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        Download a complete point-in-time JSON snapshot of patients, visits,
                        consultations, lab reports, pharmacy stock, invoices, payments, wards, and
                        tariffs. Staff password hashes and session secrets are automatically
                        stripped before download.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={exportingBackup}
                    onClick={() => void handleDownloadBackup()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#050038] px-4 py-3 text-xs font-bold text-white hover:bg-[#4262FF] disabled:opacity-50 transition-colors"
                  >
                    <DatabaseBackup className="w-4 h-4" />
                    <span>
                      {exportingBackup
                        ? 'Preparing Clinic Backup...'
                        : 'Download Full Clinic Backup (.json)'}
                    </span>
                  </button>
                  <div className="rounded-xl bg-[#FAFAFC] border border-[#050038]/10 p-3.5 text-[11px] text-[#050038]/70 space-y-1">
                    <p className="font-bold text-[#050038]">Self-Hosted PHP + MySQL Tip:</p>
                    <p>
                      For automated nightly database backups on your clinic server, schedule{' '}
                      <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#050038]/10">
                        mysqldump medcore_hms &gt; backup.sql
                      </code>{' '}
                      alongside periodic JSON exports here.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Admin Reset Staff Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/40 p-4"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border-[1.5px] border-[#050038]/12 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#050038]/10 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-extrabold text-[#050038]">
                  Reset Staff Password
                </h3>
                <p className="text-xs text-[#050038]/60">
                  {resetTarget.full_name} ({resetTarget.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1.5 rounded-lg text-[#050038]/50 hover:bg-[#FAFAFC]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetStaffPassword} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Assign a temporary password (minimum 8 characters). Any existing sessions for this
                staff member will be revoked immediately.
              </p>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  New Temporary Password *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetPasswordValue}
                  onChange={(e) => setResetPasswordValue(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resettingPw}
                  className="rounded-xl bg-[#4262FF] px-5 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] disabled:opacity-50"
                >
                  {resettingPw ? 'Resetting...' : 'Reset Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}

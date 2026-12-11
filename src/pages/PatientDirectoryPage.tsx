import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  Building2,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Pencil,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { DashboardLayout, type SidebarNavItem } from '../components/DashboardLayout';
import { BulkPatientImportPanel } from '../components/admin/BulkPatientImportPanel';
import { PatientDetailsModal } from '../components/admin/PatientDetailsModal';
import { PatientEditModal } from '../components/admin/PatientEditModal';
import { PatientFolderDrawer } from '../components/clinical/PatientFolderDrawer';
import { EmptyState, LoadingSkeleton } from '../components/ui/EmptyState';
import { StatCard } from '../components/ui/StatCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import type {
  CreatePatientPayload,
  ManagedPatientSummary,
  PatientCategory,
  PatientDetailRecord,
  UpdatePatientPayload,
} from '../types/hospital';

const DEFAULT_CLINIC_UNITS = [
  'General Outpatient (OPD)',
  'Internal Medicine',
  'Maternal & Child Health',
  'Pediatrics',
  'Emergency & Trauma',
  'Surgery & Procedures',
  'Cardiology',
  'Dental & Optical',
];

const PATIENT_CATEGORIES: PatientCategory[] = [
  'Outpatient',
  'Corporate / HMO',
  'Inpatient',
  'Private / Family',
  'Walk-in',
];

export function PatientDirectoryPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [subTab, setSubTab] = useState<'directory' | 'register' | 'bulk'>('directory');
  const [loading, setLoading] = useState(true);
  const [patients, setPatients] = useState<ManagedPatientSummary[]>([]);
  const [stats, setStats] = useState({
    total_patients: 0,
    active_patients: 0,
    archived_patients: 0,
    hmo_patients: 0,
  });

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');

  // Detail & Edit Modals
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<PatientDetailRecord | null>(null);
  const [editingPatient, setEditingPatient] = useState<ManagedPatientSummary | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [folderPatientId, setFolderPatientId] = useState<string | null>(null);

  // Register Form
  const [createForm, setCreateForm] = useState<CreatePatientPayload>({
    full_name: '',
    phone: '',
    email: '',
    patient_category: 'Outpatient',
    member_id: '',
    clinic_unit: DEFAULT_CLINIC_UNITS[0],
    gender: 'Female',
    date_of_birth: '',
    address: '',
    blood_group: 'Unknown',
    genotype: 'Unknown',
    allergies: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
  });
  const [creating, setCreating] = useState(false);

  const loadPatients = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.admin.listPatients();
      setPatients(res.patients);
      setStats(res.stats);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load patient directory', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  const clinicUnits = useMemo(() => {
    const unitSet = new Set<string>(DEFAULT_CLINIC_UNITS);
    for (const p of patients) {
      if (p.clinic_unit) unitSet.add(p.clinic_unit);
    }
    return Array.from(unitSet);
  }, [patients]);

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (statusFilter === 'ACTIVE' && !p.is_active) return false;
      if (statusFilter === 'ARCHIVED' && p.is_active) return false;
      if (categoryFilter !== 'ALL' && p.patient_category !== categoryFilter) return false;
      if (unitFilter !== 'ALL' && (p.clinic_unit || '') !== unitFilter) return false;
      if (!q) return true;
      return (
        p.full_name.toLowerCase().includes(q) ||
        p.hospital_number.toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q) ||
        (p.email || '').toLowerCase().includes(q) ||
        (p.member_id || '').toLowerCase().includes(q)
      );
    });
  }, [patients, search, categoryFilter, unitFilter, statusFilter]);

  const handleOpenDetail = async (patientId: string) => {
    setDetailLoading(true);
    setSelectedDetail(null);
    try {
      const res = await api.admin.getPatientDetail(patientId);
      setSelectedDetail(res.patient);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load patient file', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleToggleStatus = async (patient: ManagedPatientSummary) => {
    const nextActive = !patient.is_active;
    try {
      await api.admin.updatePatientStatus(patient.patient_id, nextActive);
      showToast(
        `${patient.full_name} ${nextActive ? 'restored to active files' : 'archived safely'}`,
        'success'
      );
      if (selectedDetail && selectedDetail.patient_id === patient.patient_id) {
        setSelectedDetail({ ...selectedDetail, is_active: nextActive });
      }
      await loadPatients();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update patient status', 'error');
    }
  };

  const handleSaveEdit = async (payload: UpdatePatientPayload) => {
    setSavingEdit(true);
    try {
      await api.admin.updatePatient(payload);
      showToast(`Updated clinical file for ${payload.full_name}`, 'success');
      setEditingPatient(null);
      if (selectedDetail && selectedDetail.patient_id === payload.patient_id) {
        void handleOpenDetail(payload.patient_id);
      }
      await loadPatients();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update patient file', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await api.admin.createPatient(createForm);
      showToast(
        `Registered ${res.patient.full_name} (${res.patient.hospital_number})`,
        'success'
      );
      setCreateForm({
        full_name: '',
        phone: '',
        email: '',
        patient_category: 'Outpatient',
        member_id: '',
        clinic_unit: DEFAULT_CLINIC_UNITS[0],
        gender: 'Female',
        date_of_birth: '',
        address: '',
        blood_group: 'Unknown',
        genotype: 'Unknown',
        allergies: '',
        emergency_contact_name: '',
        emergency_contact_phone: '',
      });
      await loadPatients();
      setSubTab('directory');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to register patient', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleSidebarNav = (id: string) => {
    if (id === 'patients') return;
    if (id === 'overview') {
      navigate('/clinic/admin');
    } else {
      navigate(`/clinic/admin?tab=${id}`);
    }
  };

  const navItems: SidebarNavItem[] = [
    { id: 'overview', label: 'Clinic Overview', icon: <ArrowLeft className="w-4 h-4" /> },
    {
      id: 'patients',
      label: 'Patient Directory',
      icon: <Users className="w-4 h-4" />,
      badgeCount: stats.total_patients,
    },
    { id: 'staff', label: 'Staff & Roles', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'departments', label: 'Clinic Units', icon: <Building2 className="w-4 h-4" /> },
    { id: 'logs', label: 'Audit Logs', icon: <FileText className="w-4 h-4" /> },
    { id: 'settings', label: 'Clinic Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <DashboardLayout
      portalTitle={user?.role === 'super_admin' ? 'Clinic Super Admin' : 'Clinic Administrator'}
      breadcrumb="Patient Directory & Records"
      navItems={navItems}
      activeTab="patients"
      onTabChange={handleSidebarNav}
      headerAction={
        <button
          type="button"
          onClick={() => setSubTab('register')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#4262FF] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] whitespace-nowrap"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>New Patient File</span>
        </button>
      }
    >
      <div className="space-y-6">
        {/* Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Total Patient Files"
            value={stats.total_patients}
            hint="All clinic medical records"
            icon={<Users className="w-5 h-5" />}
            accent="blue"
          />
          <StatCard
            label="Active Files"
            value={stats.active_patients}
            hint="Available for clinic scheduling"
            icon={<UserCheck className="w-5 h-5" />}
            accent="emerald"
          />
          <StatCard
            label="HMO / Corporate"
            value={stats.hmo_patients}
            hint="Insured & corporate accounts"
            icon={<ShieldCheck className="w-5 h-5" />}
            accent="teal"
          />
          <StatCard
            label="Archived Files"
            value={stats.archived_patients}
            hint="History retained safely"
            icon={<Archive className="w-5 h-5" />}
            accent="amber"
          />
        </div>

        {/* Workspace Mode Switcher */}
        <div className="inline-flex flex-wrap rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-1.5 shadow-[0_4px_14px_rgba(5,0,56,0.04)] gap-1">
          <button
            type="button"
            onClick={() => setSubTab('directory')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
              subTab === 'directory'
                ? 'bg-[#4262FF] text-white shadow-[0_4px_12px_rgba(66,98,255,0.25)]'
                : 'text-[#050038]/70 hover:bg-[#FAFAFC] hover:text-[#050038]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Patient Directory ({patients.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('register')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
              subTab === 'register'
                ? 'bg-[#4262FF] text-white shadow-[0_4px_12px_rgba(66,98,255,0.25)]'
                : 'text-[#050038]/70 hover:bg-[#FAFAFC] hover:text-[#050038]'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Register New Patient</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('bulk')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
              subTab === 'bulk'
                ? 'bg-[#4262FF] text-white shadow-[0_4px_12px_rgba(66,98,255,0.25)]'
                : 'text-[#050038]/70 hover:bg-[#FAFAFC] hover:text-[#050038]'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Bulk CSV / Excel Import</span>
          </button>
        </div>

        {/* DIRECTORY TAB */}
        {subTab === 'directory' && (
          <div className="space-y-4">
            {/* Filter Toolbar */}
            <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-4 shadow-[0_6px_20px_rgba(5,0,56,0.04)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="relative lg:col-span-2">
                <Search className="h-4 w-4 text-[#050038]/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, file no., phone, email, or HMO ID..."
                  className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs font-medium text-[#050038] focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#050038] focus:border-[#4262FF] focus:outline-none"
              >
                <option value="ALL">All Categories</option>
                {PATIENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <select
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#050038] focus:border-[#4262FF] focus:outline-none"
              >
                <option value="ALL">All Clinic Units</option>
                {clinicUnits.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'ARCHIVED')}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#050038] focus:border-[#4262FF] focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active Files Only</option>
                <option value="ARCHIVED">Archived Files Only</option>
              </select>
            </div>

            {loading ? (
              <LoadingSkeleton />
            ) : filteredPatients.length === 0 ? (
              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-8">
                <EmptyState
                  icon={<Users className="h-5 w-5" />}
                  title="No matching patient files"
                  description="Adjust your search filters or register a new private clinic patient record."
                />
              </div>
            ) : (
              <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#050038]/10 bg-[#FAFAFC] text-xs font-bold text-[#050038]/65">
                      <th className="py-3.5 px-4">File Number</th>
                      <th className="py-3.5 px-4">Patient Name</th>
                      <th className="py-3.5 px-4">Category &amp; HMO ID</th>
                      <th className="py-3.5 px-4">Primary Unit</th>
                      <th className="py-3.5 px-4">Phone / Contact</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#050038]/10 text-sm">
                    {filteredPatients.map((p) => (
                      <tr key={p.patient_id} className="hover:bg-[#FAFAFC]/80 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-xs font-bold text-[#4262FF] whitespace-nowrap">
                          {p.hospital_number}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-[#050038]">{p.full_name}</p>
                          <p className="text-xs text-[#050038]/55">
                            {p.gender || 'Unspecified'} · Blood: {p.blood_group || 'Unknown'} /{' '}
                            {p.genotype || 'Unknown'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="text-xs font-semibold text-[#050038]">{p.patient_category}</p>
                          <p className="text-[11px] font-mono text-[#050038]/55">
                            {p.member_id || 'Self-Pay'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#050038]/75">
                          {p.clinic_unit || 'General Outpatient (OPD)'}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-mono text-xs text-[#050038]">{p.phone || '—'}</p>
                          {p.email && (
                            <p className="text-[11px] text-[#050038]/55 truncate max-w-[180px]">
                              {p.email}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusBadge status={p.is_active ? 'Active' : 'Inactive'} />
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setFolderPatientId(p.patient_id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#050038] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#4262FF] transition-colors"
                              title="Open unified medical folder & print summary"
                            >
                              <FolderOpen className="h-3.5 w-3.5" />
                              <span>Folder</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenDetail(p.patient_id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#050038]/15 bg-white px-2.5 py-1.5 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                              title="View quick demographics & summary"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPatient(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#050038]/15 bg-white px-2.5 py-1.5 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                              title="Edit patient details"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(p)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                                p.is_active
                                  ? 'border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                              title={p.is_active ? 'Archive file' : 'Restore active file'}
                            >
                              {p.is_active ? (
                                <>
                                  <Archive className="h-3.5 w-3.5" />
                                  <span>Archive</span>
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  <span>Restore</span>
                                </>
                              )}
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

        {/* REGISTER PATIENT TAB */}
        {subTab === 'register' && (
          <form
            onSubmit={handleCreatePatient}
            className="max-w-3xl rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-6 shadow-[0_6px_20px_rgba(5,0,56,0.04)] space-y-5"
          >
            <div>
              <h2 className="font-display text-base font-extrabold text-[#050038]">
                Register Private Clinic Patient File
              </h2>
              <p className="text-xs text-[#050038]/60 mt-0.5">
                Creates a permanent hospital file number for scheduling, triage, consultations, lab
                diagnostics, and pharmacy dispensing.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={createForm.full_name}
                  onChange={(e) => setCreateForm((p) => ({ ...p, full_name: e.target.value }))}
                  placeholder="e.g., Amaka Nwosu"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">Phone Number *</label>
                <input
                  type="tel"
                  required
                  value={createForm.phone}
                  onChange={(e) => setCreateForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+234 803 000 0000"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">Email (Optional)</label>
                <input
                  type="email"
                  value={createForm.email || ''}
                  onChange={(e) => setCreateForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="patient@example.com"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  Patient Category *
                </label>
                <select
                  value={createForm.patient_category}
                  onChange={(e) =>
                    setCreateForm((p) => ({
                      ...p,
                      patient_category: e.target.value as PatientCategory,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                >
                  {PATIENT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  HMO / Insurance Member ID (Optional)
                </label>
                <input
                  type="text"
                  value={createForm.member_id || ''}
                  onChange={(e) => setCreateForm((p) => ({ ...p, member_id: e.target.value }))}
                  placeholder="Leave blank for Self-Pay"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  Primary Clinic Unit *
                </label>
                <select
                  value={createForm.clinic_unit}
                  onChange={(e) => setCreateForm((p) => ({ ...p, clinic_unit: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                >
                  {clinicUnits.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">Gender</label>
                <select
                  value={createForm.gender || ''}
                  onChange={(e) =>
                    setCreateForm((p) => ({
                      ...p,
                      gender: e.target.value as '' | 'Male' | 'Female' | 'Other',
                    }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">Date of Birth</label>
                <input
                  type="date"
                  value={createForm.date_of_birth || ''}
                  onChange={(e) => setCreateForm((p) => ({ ...p, date_of_birth: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">Blood Group</label>
                <select
                  value={createForm.blood_group || 'Unknown'}
                  onChange={(e) => setCreateForm((p) => ({ ...p, blood_group: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                >
                  {['Unknown', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">Genotype</label>
                <select
                  value={createForm.genotype || 'Unknown'}
                  onChange={(e) => setCreateForm((p) => ({ ...p, genotype: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                >
                  {['Unknown', 'AA', 'AS', 'AC', 'SS', 'SC'].map((gt) => (
                    <option key={gt} value={gt}>
                      {gt}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#050038] mb-1">Known Allergies</label>
                <input
                  type="text"
                  value={createForm.allergies || ''}
                  onChange={(e) => setCreateForm((p) => ({ ...p, allergies: e.target.value }))}
                  placeholder="e.g., Penicillin, Latex, or None known"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  Emergency Contact Name
                </label>
                <input
                  type="text"
                  value={createForm.emergency_contact_name || ''}
                  onChange={(e) =>
                    setCreateForm((p) => ({ ...p, emergency_contact_name: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  Emergency Contact Phone
                </label>
                <input
                  type="tel"
                  value={createForm.emergency_contact_phone || ''}
                  onChange={(e) =>
                    setCreateForm((p) => ({ ...p, emergency_contact_phone: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  Residential Address
                </label>
                <input
                  type="text"
                  value={createForm.address || ''}
                  onChange={(e) => setCreateForm((p) => ({ ...p, address: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-[#050038]/10">
              <button
                type="button"
                onClick={() => setSubTab('directory')}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-[#050038] hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-[#4262FF] px-5 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] disabled:opacity-60"
              >
                {creating ? 'Creating File...' : 'Register Patient File'}
              </button>
            </div>
          </form>
        )}

        {/* BULK IMPORT TAB */}
        {subTab === 'bulk' && <BulkPatientImportPanel onImportComplete={loadPatients} />}
      </div>

      {/* Patient Clinical Details Modal */}
      <PatientDetailsModal
        patient={selectedDetail}
        loading={detailLoading}
        onClose={() => {
          setSelectedDetail(null);
          setDetailLoading(false);
        }}
        onEdit={(pat) => {
          setSelectedDetail(null);
          setEditingPatient(pat);
        }}
        onToggleStatus={handleToggleStatus}
      />

      {/* Patient Edit Modal */}
      <PatientEditModal
        patient={editingPatient}
        clinicUnits={clinicUnits}
        saving={savingEdit}
        onClose={() => setEditingPatient(null)}
        onSave={handleSaveEdit}
      />

      {/* Unified Patient Medical Folder Drawer */}
      <PatientFolderDrawer
        patientId={folderPatientId}
        onClose={() => setFolderPatientId(null)}
      />
    </DashboardLayout>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  CheckCircle2,
  ClipboardList,
  FolderOpen,
  LogOut as DischargeIcon,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Stethoscope,
  Wrench,
  X,
} from 'lucide-react';
import { DashboardLayout, type SidebarNavItem } from '../components/DashboardLayout';
import { PatientFolderDrawer } from '../components/clinical/PatientFolderDrawer';
import {
  PrintableDocumentModal,
  type PrintableDocument,
} from '../components/print/PrintableDocumentModal';
import { StatCard } from '../components/ui/StatCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { formatClinicMoney, useClinicSettings } from '../lib/clinicBranding';
import type {
  DoctorRecord,
  PatientRecord,
  WardAdmission,
  WardBed,
  WardRecord,
  WardRoundNoteType,
  WardsOverviewResponse,
} from '../types/hospital';

const formatNaira = (amount?: number) => formatClinicMoney(amount);

const ROUND_TYPES: WardRoundNoteType[] = [
  'Nursing Round',
  'Doctor Round',
  'Medication Given',
  'Vitals Check',
];

export function WardsDashboard() {
  const { showToast } = useToast();
  useClinicSettings();
  const [activeTab, setActiveTab] = useState<'board' | 'history'>('board');
  const [overview, setOverview] = useState<WardsOverviewResponse | null>(null);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [printDoc, setPrintDoc] = useState<PrintableDocument | null>(null);
  const [folderPatientId, setFolderPatientId] = useState<string | null>(null);

  // Admit modal state
  const [admitModalOpen, setAdmitModalOpen] = useState(false);
  const [admitPatientId, setAdmitPatientId] = useState('');
  const [admitBedId, setAdmitBedId] = useState('');
  const [admitDoctorId, setAdmitDoctorId] = useState('');
  const [admitDiagnosis, setAdmitDiagnosis] = useState('');
  const [submittingAdmit, setSubmittingAdmit] = useState(false);

  // Selected admission care drawer
  const [selectedAdmissionId, setSelectedAdmissionId] = useState<string | null>(null);
  const [roundNoteType, setRoundNoteType] = useState<WardRoundNoteType>('Nursing Round');
  const [roundNoteText, setRoundNoteText] = useState('');
  const [submittingRound, setSubmittingRound] = useState(false);
  const [dischargeSummary, setDischargeSummary] = useState('');
  const [submittingDischarge, setSubmittingDischarge] = useState(false);

  // History filter
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState<'all' | 'Admitted' | 'Discharged'>('all');

  const loadData = useCallback(async () => {
    try {
      const [wardRes, patRes, docRes] = await Promise.all([
        api.wards.overview(),
        api.patients.list(),
        api.reference.doctors(),
      ]);
      setOverview(wardRes);
      setPatients(patRes.patients.filter((p) => p.is_active !== false));
      setDoctors(docRes.doctors);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load ward occupancy board', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const availableBeds = useMemo(() => {
    if (!overview) return [];
    const list: Array<{ bed: WardBed; ward: WardRecord }> = [];
    for (const ward of overview.wards) {
      for (const bed of ward.beds) {
        if (bed.status === 'Available') {
          list.push({ bed, ward });
        }
      }
    }
    return list;
  }, [overview]);

  const activePatientIds = useMemo(() => {
    const set = new Set<string>();
    overview?.admissions.forEach((a) => {
      if (a.status === 'Admitted') set.add(a.patient_id);
    });
    return set;
  }, [overview]);

  const selectedAdmission: WardAdmission | null = useMemo(() => {
    if (!selectedAdmissionId || !overview) return null;
    return overview.admissions.find((a) => a.id === selectedAdmissionId) ?? null;
  }, [selectedAdmissionId, overview]);

  const filteredAdmissions = useMemo(() => {
    if (!overview) return [];
    const q = historySearch.trim().toLowerCase();
    return overview.admissions.filter((a) => {
      if (historyStatus !== 'all' && a.status !== historyStatus) return false;
      if (!q) return true;
      return (
        (a.patient_name || '').toLowerCase().includes(q) ||
        (a.patient_hospital_number || '').toLowerCase().includes(q) ||
        (a.ward_name || '').toLowerCase().includes(q) ||
        (a.bed_number || '').toLowerCase().includes(q) ||
        a.admitting_diagnosis.toLowerCase().includes(q)
      );
    });
  }, [overview, historySearch, historyStatus]);

  const openAdmitModal = (presetBedId?: string) => {
    setAdmitBedId(presetBedId || availableBeds[0]?.bed.id || '');
    setAdmitPatientId('');
    setAdmitDoctorId(doctors[0]?.id || '');
    setAdmitDiagnosis('');
    setAdmitModalOpen(true);
  };

  const handleAdmitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admitPatientId || !admitBedId || !admitDiagnosis.trim()) {
      showToast('Select a patient, bed, and enter the admitting diagnosis or reason.', 'error');
      return;
    }
    setSubmittingAdmit(true);
    try {
      const res = await api.wards.admitPatient({
        patient_id: admitPatientId,
        bed_id: admitBedId,
        admitting_doctor_id: admitDoctorId || null,
        admitting_diagnosis: admitDiagnosis.trim(),
      });
      showToast(
        `Admitted ${res.admission.patient_name || 'patient'} to ${res.admission.bed_number || 'bed'}.`,
        'success'
      );
      setAdmitModalOpen(false);
      await loadData();
      setSelectedAdmissionId(res.admission.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to admit patient', 'error');
    } finally {
      setSubmittingAdmit(false);
    }
  };

  const handleAddRound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdmission || !roundNoteText.trim()) return;
    setSubmittingRound(true);
    try {
      await api.wards.addRoundNote(selectedAdmission.id, {
        note_type: roundNoteType,
        clinical_note: roundNoteText.trim(),
      });
      setRoundNoteText('');
      showToast('Ward round note recorded.', 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save round note', 'error');
    } finally {
      setSubmittingRound(false);
    }
  };

  const handleDischarge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdmission || !dischargeSummary.trim()) {
      showToast('Please enter a brief discharge summary.', 'error');
      return;
    }
    setSubmittingDischarge(true);
    try {
      const res = await api.wards.dischargePatient(selectedAdmission.id, {
        discharge_summary: dischargeSummary.trim(),
      });
      const queuedAmount = res.pending_charge?.line_total ?? res.admission.estimated_bed_charge ?? 0;
      showToast(
        `${res.admission.patient_name || 'Patient'} discharged. ${formatNaira(queuedAmount)} ward stay queued to Billing.`,
        'success'
      );
      setDischargeSummary('');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to discharge patient', 'error');
    } finally {
      setSubmittingDischarge(false);
    }
  };

  const handleToggleBedMaintenance = async (bed: WardBed, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextStatus = bed.status === 'Maintenance' ? 'Available' : 'Maintenance';
    try {
      await api.wards.updateBedStatus(bed.id, nextStatus);
      showToast(`Bed ${bed.bed_number} marked ${nextStatus}.`, 'info');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update bed status', 'error');
    }
  };

  const wardStats = overview?.stats ?? {
    total_beds: 0,
    occupied_beds: 0,
    available_beds: 0,
    maintenance_beds: 0,
    active_admissions: 0,
  };

  const navItems: SidebarNavItem[] = [
    {
      id: 'board',
      label: 'Ward & Bed Board',
      icon: <BedDouble className="w-4 h-4" />,
      badgeCount: wardStats.active_admissions,
    },
    {
      id: 'history',
      label: 'Admissions Log',
      icon: <ClipboardList className="w-4 h-4" />,
      badgeCount: overview?.admissions.length ?? 0,
    },
  ];

  const selectedRounds = selectedAdmission?.rounds ?? [];
  const selectedDays = selectedAdmission?.days_admitted ?? 1;

  return (
    <DashboardLayout
      portalTitle="Inpatient Wards & Beds"
      breadcrumb={activeTab === 'board' ? 'Ward & Bed Occupancy Board' : 'Inpatient Admissions Log'}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as 'board' | 'history')}
      headerAction={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border-[1.5px] border-[#050038]/12 bg-white text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => openAdmitModal()}
            disabled={availableBeds.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4262FF] text-white text-xs font-bold shadow-[0_6px_16px_rgba(66,98,255,0.28)] hover:bg-[#314EE6] disabled:opacity-50 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Admit Patient</span>
          </button>
        </div>
      }
    >
      {/* Top KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          label="Total Clinic Beds"
          value={wardStats.total_beds}
          hint={`${overview?.wards.length ?? 0} active wards`}
          accent="teal"
          icon={<BedDouble className="w-5 h-5" />}
        />
        <StatCard
          label="Occupied Beds"
          value={wardStats.occupied_beds}
          hint={`${wardStats.total_beds > 0 ? Math.round((wardStats.occupied_beds / wardStats.total_beds) * 100) : 0}% bed occupancy`}
          accent="blue"
          icon={<Stethoscope className="w-5 h-5" />}
        />
        <StatCard
          label="Available Beds"
          value={wardStats.available_beds}
          hint="Ready for admission"
          accent="emerald"
          icon={<CheckCircle2 className="w-5 h-5" />}
        />
        <StatCard
          label="Under Maintenance"
          value={wardStats.maintenance_beds}
          hint="Cleaning / servicing"
          accent="amber"
          icon={<Wrench className="w-5 h-5" />}
        />
      </div>

      {loading ? (
        <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-12 text-center text-sm font-medium text-[#050038]/60">
          Loading clinic wards and bed occupancy...
        </div>
      ) : activeTab === 'board' ? (
        <div className="space-y-5">
          {/* Legend strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[1.5px] border-[#050038]/10 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[#050038]/75">
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-[#E6FAF2] border border-[#059669]/40" />
                Available (Click to Admit)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-[#E8F1FF] border border-[#4262FF]/45" />
                Occupied (Click for Care &amp; Discharge)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-[#FFF5C2] border border-[#D97706]/40" />
                Maintenance
              </span>
            </div>
            <p className="text-xs text-[#050038]/55">
              Discharging a patient frees the bed and auto-queues bed-day charges to Billing.
            </p>
          </div>

          {overview?.wards.map((ward) => {
            const occupiedCount = ward.beds.filter((b) => b.status === 'Occupied').length;
            const freeCount = ward.beds.filter((b) => b.status === 'Available').length;
            return (
              <section
                key={ward.id}
                className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-5 shadow-[0_8px_24px_rgba(5,0,56,0.04)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[#050038]/10">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-[#FAFAFC] border border-[#050038]/12 text-[#050038]">
                        {ward.code}
                      </span>
                      <h2 className="font-display text-base font-extrabold text-[#050038]">
                        {ward.name}
                      </h2>
                      <span className="text-xs font-semibold text-[#4262FF] bg-[#E8F1FF] px-2 py-0.5 rounded-md">
                        {ward.ward_type}
                      </span>
                    </div>
                    <p className="text-xs text-[#050038]/60 mt-1">
                      Daily Bed Tariff:{' '}
                      <span className="font-mono font-bold text-[#050038]">
                        {formatNaira(ward.daily_rate)} / day
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono font-bold">
                    <span className="text-[#4262FF]">{occupiedCount} Occupied</span>
                    <span className="text-[#050038]/25">|</span>
                    <span className="text-[#059669]">{freeCount} Free</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {ward.beds.map((bed) => {
                    const activeAdm =
                      bed.current_admission ||
                      (bed.current_admission_id
                        ? overview.admissions.find((a) => a.id === bed.current_admission_id)
                        : null);

                    if (bed.status === 'Occupied' && activeAdm) {
                      return (
                        <button
                          key={bed.id}
                          type="button"
                          onClick={() => setSelectedAdmissionId(activeAdm.id)}
                          className="text-left rounded-xl border-[1.5px] border-[#4262FF]/45 bg-[#E8F1FF]/70 hover:bg-[#E8F1FF] p-3.5 transition-all shadow-[0_4px_14px_rgba(66,98,255,0.08)]"
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="font-mono text-xs font-extrabold text-[#4262FF]">
                              {bed.bed_number}
                            </span>
                            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white text-[#050038] border border-[#050038]/10">
                              Day {activeAdm.days_admitted ?? 1}
                            </span>
                          </div>
                          <p className="font-display text-sm font-bold text-[#050038] truncate">
                            {activeAdm.patient_name || 'Admitted Patient'}
                          </p>
                          <p className="font-mono text-[11px] text-[#050038]/60">
                            {activeAdm.patient_hospital_number || ''}
                          </p>
                          <p className="text-xs text-[#050038]/75 mt-2 line-clamp-2">
                            {activeAdm.admitting_diagnosis}
                          </p>
                          <div className="mt-2.5 pt-2 border-t border-[#4262FF]/15 flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-[#4262FF]">Open Care Sheet</span>
                            <span className="font-mono font-bold text-[#050038]">
                              {formatNaira(activeAdm.estimated_bed_charge)}
                            </span>
                          </div>
                        </button>
                      );
                    }

                    if (bed.status === 'Maintenance') {
                      return (
                        <div
                          key={bed.id}
                          className="rounded-xl border-[1.5px] border-[#D97706]/40 bg-[#FFF5C2]/75 p-3.5 flex flex-col justify-between min-h-[136px]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-extrabold text-[#92400E]">
                              {bed.bed_number}
                            </span>
                            <StatusBadge status="Maintenance" />
                          </div>
                          <p className="text-xs text-[#92400E]/85 my-2">
                            Sanitization or equipment servicing in progress.
                          </p>
                          <button
                            type="button"
                            onClick={(e) => void handleToggleBedMaintenance(bed, e)}
                            className="w-full py-1.5 rounded-lg border border-[#92400E]/25 bg-white text-xs font-bold text-[#050038] hover:border-[#059669] hover:text-[#059669] transition-colors"
                          >
                            Mark Available
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={bed.id}
                        onClick={() => openAdmitModal(bed.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') openAdmitModal(bed.id);
                        }}
                        className="cursor-pointer rounded-xl border-[1.5px] border-[#059669]/35 bg-[#E6FAF2]/65 hover:bg-[#E6FAF2] p-3.5 flex flex-col justify-between min-h-[136px] transition-all"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-extrabold text-[#047857]">
                            {bed.bed_number}
                          </span>
                          <button
                            type="button"
                            title="Mark bed under maintenance"
                            onClick={(e) => void handleToggleBedMaintenance(bed, e)}
                            className="p-1 rounded-md text-[#050038]/45 hover:bg-white hover:text-[#92400E] transition-colors"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="my-2">
                          <p className="text-sm font-bold text-[#047857]">Available Bed</p>
                          <p className="text-xs text-[#050038]/60">Click to admit patient</p>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#047857]">
                          <Plus className="w-3.5 h-3.5" /> Assign Patient
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        /* Admissions History Log */
        <section className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white overflow-hidden">
          <div className="p-4 border-b border-[#050038]/10 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-[#050038]/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search patient, hospital no, ward, or bed..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#050038]/15 text-sm focus:outline-none focus:border-[#4262FF]"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['all', 'Admitted', 'Discharged'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setHistoryStatus(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                    historyStatus === st
                      ? 'bg-[#050038] text-white border-[#050038]'
                      : 'bg-white text-[#050038]/70 border-[#050038]/15 hover:border-[#4262FF]'
                  }`}
                >
                  {st === 'all' ? 'All Stays' : st}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#050038]/10 bg-[#FAFAFC] text-[11px] font-mono uppercase text-[#050038]/60">
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Ward &amp; Bed</th>
                  <th className="py-3 px-4">Admitted</th>
                  <th className="py-3 px-4">Stay &amp; Charge</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#050038]/10 text-sm">
                {filteredAdmissions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#050038]/55">
                      No inpatient admission records match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredAdmissions.map((adm) => {
                    const days = adm.days_admitted ?? 1;
                    return (
                      <tr key={adm.id} className="hover:bg-[#FAFAFC]/80">
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-[#050038]">{adm.patient_name || 'Patient'}</p>
                          <p className="font-mono text-xs text-[#050038]/55">
                            {adm.patient_hospital_number || ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-[#050038]">{adm.ward_name || ''}</p>
                          <p className="font-mono text-xs text-[#4262FF]">{adm.bed_number || ''}</p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#050038]/70">
                          <p>{new Date(adm.admitted_at).toLocaleString()}</p>
                          {adm.discharged_at && (
                            <p className="text-[#050038]/50 mt-0.5">
                              Out: {new Date(adm.discharged_at).toLocaleString()}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs">
                          <p className="font-bold text-[#050038]">
                            {formatNaira(adm.estimated_bed_charge)}
                          </p>
                          <p className="text-[#050038]/55">
                            {days} day{days > 1 ? 's' : ''} @ {formatNaira(adm.daily_rate)}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusBadge status={adm.status} />
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPrintDoc({
                                  type: 'discharge_summary',
                                  admission: adm,
                                  patient: patients.find((p) => p.id === adm.patient_id) || null,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#050038] text-xs font-bold text-white hover:bg-[#4262FF] transition-colors"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print Summary</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedAdmissionId(adm.id)}
                              className="px-3 py-1.5 rounded-lg border border-[#050038]/15 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                            >
                              Care Sheet
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Admit Patient Modal */}
      {admitModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/40 p-4">
          <div className="w-full max-w-lg rounded-2xl border-[1.5px] border-[#050038]/12 bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#050038]/10 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-extrabold text-[#050038]">
                  Admit Patient to Inpatient Ward
                </h3>
                <p className="text-xs text-[#050038]/60">
                  Locks selected bed immediately and begins daily stay tracking.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdmitModalOpen(false)}
                className="p-1.5 rounded-lg text-[#050038]/50 hover:bg-[#FAFAFC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAdmitSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1.5">
                  Patient *
                </label>
                <select
                  required
                  value={admitPatientId}
                  onChange={(e) => setAdmitPatientId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#050038]/15 text-sm bg-white focus:outline-none focus:border-[#4262FF]"
                >
                  <option value="">Select patient...</option>
                  {patients.map((p) => {
                    const alreadyIn = activePatientIds.has(p.id);
                    return (
                      <option key={p.id} value={p.id} disabled={alreadyIn}>
                        {p.full_name} ({p.hospital_number}){alreadyIn ? ' — Already Admitted' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#050038] mb-1.5">
                    Available Bed *
                  </label>
                  <select
                    required
                    value={admitBedId}
                    onChange={(e) => setAdmitBedId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#050038]/15 text-sm bg-white focus:outline-none focus:border-[#4262FF]"
                  >
                    <option value="">Select bed...</option>
                    {availableBeds.map(({ bed, ward }) => (
                      <option key={bed.id} value={bed.id}>
                        {bed.bed_number} — {ward.name} ({formatNaira(ward.daily_rate)}/day)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#050038] mb-1.5">
                    Admitting Doctor
                  </label>
                  <select
                    value={admitDoctorId}
                    onChange={(e) => setAdmitDoctorId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#050038]/15 text-sm bg-white focus:outline-none focus:border-[#4262FF]"
                  >
                    <option value="">Unassigned / On-call</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name} ({d.specialization})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1.5">
                  Admitting Diagnosis &amp; Clinical Reason *
                </label>
                <textarea
                  required
                  rows={3}
                  value={admitDiagnosis}
                  onChange={(e) => setAdmitDiagnosis(e.target.value)}
                  placeholder="e.g., Severe P. falciparum malaria with dehydration requiring IV fluids and 24hr monitoring..."
                  className="w-full px-3 py-2.5 rounded-xl border border-[#050038]/15 text-sm focus:outline-none focus:border-[#4262FF]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setAdmitModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#050038]/15 text-xs font-bold text-[#050038]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAdmit}
                  className="px-5 py-2 rounded-xl bg-[#4262FF] text-white text-xs font-bold hover:bg-[#314EE6] disabled:opacity-50"
                >
                  {submittingAdmit ? 'Admitting...' : 'Confirm Admission'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inpatient Care & Discharge Drawer */}
      {selectedAdmission && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#050038]/40"
          onClick={() => setSelectedAdmissionId(null)}
        >
          <div
            className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#050038]/10 flex items-start justify-between gap-3 bg-[#FAFAFC]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-extrabold text-[#4262FF] bg-[#E8F1FF] px-2 py-0.5 rounded">
                    {selectedAdmission.bed_number}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[#050038]/55">
                    {selectedAdmission.admission_code}
                  </span>
                  <StatusBadge status={selectedAdmission.status} />
                </div>
                <h3 className="font-display text-lg font-extrabold text-[#050038] mt-1.5">
                  {selectedAdmission.patient_name}
                </h3>
                <p className="font-mono text-xs text-[#050038]/60">
                  {selectedAdmission.patient_hospital_number} · {selectedAdmission.ward_name}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setFolderPatientId(selectedAdmission.patient_id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#050038]/15 bg-white text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Folder</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPrintDoc({
                      type: 'discharge_summary',
                      admission: selectedAdmission,
                      patient:
                        patients.find((p) => p.id === selectedAdmission.patient_id) || null,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#050038] text-xs font-bold text-white hover:bg-[#4262FF]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Summary</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedAdmissionId(null)}
                  className="p-1.5 rounded-lg text-[#050038]/55 hover:bg-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Summary Strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3">
                  <p className="text-[11px] text-[#050038]/55">Stay Duration</p>
                  <p className="font-mono text-base font-extrabold text-[#050038] mt-0.5">
                    {selectedDays} Day{selectedDays > 1 ? 's' : ''}
                  </p>
                </div>
                <div className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3">
                  <p className="text-[11px] text-[#050038]/55">Daily Bed Rate</p>
                  <p className="font-mono text-base font-extrabold text-[#050038] mt-0.5">
                    {formatNaira(selectedAdmission.daily_rate)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#4262FF]/25 bg-[#E8F1FF]/60 p-3">
                  <p className="text-[11px] text-[#4262FF]">Accrued Bed Bill</p>
                  <p className="font-mono text-base font-extrabold text-[#4262FF] mt-0.5">
                    {formatNaira(selectedAdmission.estimated_bed_charge)}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[#050038]/10 p-3.5 space-y-1.5 text-xs">
                <p>
                  <span className="font-bold text-[#050038]">Admitted:</span>{' '}
                  {new Date(selectedAdmission.admitted_at).toLocaleString()} by{' '}
                  {selectedAdmission.admitted_by_name || 'Clinic Staff'}
                </p>
                {selectedAdmission.admitting_doctor_name && (
                  <p>
                    <span className="font-bold text-[#050038]">Attending Doctor:</span>{' '}
                    {selectedAdmission.admitting_doctor_name}
                  </p>
                )}
                <p>
                  <span className="font-bold text-[#050038]">Admitting Diagnosis:</span>{' '}
                  {selectedAdmission.admitting_diagnosis}
                </p>
                {selectedAdmission.discharge_summary && (
                  <p className="pt-1.5 border-t border-[#050038]/10 text-[#047857]">
                    <span className="font-bold">Discharge Summary:</span>{' '}
                    {selectedAdmission.discharge_summary}
                  </p>
                )}
              </div>

              {/* Add Ward Round Note (only while Admitted) */}
              {selectedAdmission.status === 'Admitted' && (
                <form
                  onSubmit={handleAddRound}
                  className="rounded-xl border-[1.5px] border-[#050038]/10 bg-[#FAFAFC] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-xs font-extrabold uppercase tracking-wide text-[#050038]">
                      Log Ward Round Note
                    </h4>
                    <select
                      value={roundNoteType}
                      onChange={(e) => setRoundNoteType(e.target.value as WardRoundNoteType)}
                      className="px-2.5 py-1 rounded-lg border border-[#050038]/15 bg-white text-xs font-semibold text-[#050038]"
                    >
                      {ROUND_TYPES.map((rt) => (
                        <option key={rt} value={rt}>
                          {rt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    required
                    value={roundNoteText}
                    onChange={(e) => setRoundNoteText(e.target.value)}
                    placeholder="Record nursing round, doctor review, vitals observation, or medication administered..."
                    className="w-full px-3 py-2 rounded-xl border border-[#050038]/15 bg-white text-sm focus:outline-none focus:border-[#4262FF]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submittingRound}
                      className="px-4 py-1.5 rounded-lg bg-[#050038] text-white text-xs font-bold hover:bg-[#4262FF] disabled:opacity-50 transition-colors"
                    >
                      {submittingRound ? 'Saving...' : 'Save Round Note'}
                    </button>
                  </div>
                </form>
              )}

              {/* Chronological Ward Rounds Feed */}
              <div>
                <h4 className="font-display text-xs font-extrabold uppercase tracking-wide text-[#050038]/60 mb-2.5">
                  Ward Care Timeline ({selectedRounds.length})
                </h4>
                {selectedRounds.length === 0 ? (
                  <p className="text-xs text-[#050038]/50">No ward round notes recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedRounds.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-xl border border-[#050038]/10 bg-white p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-bold text-[#4262FF]">{r.note_type}</span>
                          <span className="font-mono text-[11px] text-[#050038]/50">
                            {new Date(r.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-[#050038]/85 leading-relaxed">{r.clinical_note}</p>
                        <p className="text-[11px] text-[#050038]/50 mt-1.5">
                          Recorded by {r.recorded_by_name}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Discharge & Queue Auto-Bill */}
              {selectedAdmission.status === 'Admitted' && (
                <form
                  onSubmit={handleDischarge}
                  className="rounded-xl border-[1.5px] border-[#059669]/35 bg-[#E6FAF2]/60 p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-[#047857]">
                    <DischargeIcon className="w-4 h-4" />
                    <h4 className="font-display text-sm font-extrabold">
                      Discharge Patient &amp; Auto-Queue Bed Bill
                    </h4>
                  </div>
                  <p className="text-xs text-[#050038]/70">
                    Releasing this patient frees bed <strong>{selectedAdmission.bed_number}</strong>{' '}
                    and automatically queues{' '}
                    <strong className="font-mono">
                      {formatNaira(selectedAdmission.estimated_bed_charge)}
                    </strong>{' '}
                    ({selectedDays} day{selectedDays > 1 ? 's' : ''}) to the Billing desk.
                  </p>
                  <textarea
                    rows={2}
                    required
                    value={dischargeSummary}
                    onChange={(e) => setDischargeSummary(e.target.value)}
                    placeholder="Enter clinical discharge summary & home care instructions..."
                    className="w-full px-3 py-2 rounded-xl border border-[#059669]/30 bg-white text-sm focus:outline-none focus:border-[#059669]"
                  />
                  <button
                    type="submit"
                    disabled={submittingDischarge}
                    className="w-full py-2.5 rounded-xl bg-[#059669] text-white text-xs font-bold hover:bg-[#047857] disabled:opacity-50 transition-colors"
                  >
                    {submittingDischarge ? 'Processing Discharge...' : 'Discharge Patient & Queue Bed Bill'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
      <PrintableDocumentModal document={printDoc} onClose={() => setPrintDoc(null)} />
      <PatientFolderDrawer
        patientId={folderPatientId}
        onClose={() => setFolderPatientId(null)}
      />
    </DashboardLayout>
  );
}

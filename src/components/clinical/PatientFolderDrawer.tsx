import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BedDouble,
  Calendar,
  FileText,
  FlaskConical,
  FolderOpen,
  Pill,
  Printer,
  Receipt,
  Stethoscope,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatClinicMoney, useClinicSettings } from '../../lib/clinicBranding';
import { StatusBadge } from '../ui/StatusBadge';
import {
  PrintableDocumentModal,
  type PrintableDocument,
} from '../print/PrintableDocumentModal';
import type { PatientMedicalFolder } from '../../types/hospital';

interface PatientFolderDrawerProps {
  patientId: string | null;
  onClose: () => void;
}

type FolderTab = 'timeline' | 'consultations' | 'labs_rx' | 'admissions' | 'billing';

interface TimelineEvent {
  id: string;
  timestamp: string;
  kind: 'visit' | 'vitals' | 'consultation' | 'lab' | 'rx' | 'admission' | 'invoice';
  title: string;
  subtitle: string;
  status?: string;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PatientFolderDrawer({ patientId, onClose }: PatientFolderDrawerProps) {
  const clinicSettings = useClinicSettings();
  const currencySymbol = clinicSettings.currency_symbol || '₦';
  const [folder, setFolder] = useState<PatientMedicalFolder | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<FolderTab>('timeline');
  const [printDoc, setPrintDoc] = useState<PrintableDocument | null>(null);

  useEffect(() => {
    if (!patientId) {
      setFolder(null);
      setError('');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setActiveTab('timeline');
    api.patients
      .folder(patientId)
      .then((res) => {
        if (active) setFolder(res.folder);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load patient medical folder.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [patientId]);

  useEffect(() => {
    if (!patientId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !printDoc) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [patientId, printDoc, onClose]);

  const timeline = useMemo<TimelineEvent[]>(() => {
    if (!folder) return [];
    const events: TimelineEvent[] = [];

    folder.appointments.forEach((a) => {
      events.push({
        id: `appt-${a.id}`,
        timestamp: `${a.appointment_date}T${a.appointment_time || '09:00'}:00`,
        kind: 'visit',
        title: `Visit · ${a.department_name || a.consultation_category}`,
        subtitle: `${a.appointment_code} — ${a.reason}${a.doctor_name ? ` (${a.doctor_name})` : ''}`,
        status: a.status,
      });
    });

    folder.vitals.forEach((v) => {
      const parts = [
        v.blood_pressure ? `BP ${v.blood_pressure}` : null,
        v.temperature_c != null ? `Temp ${v.temperature_c}°C` : null,
        v.pulse_bpm != null ? `Pulse ${v.pulse_bpm} bpm` : null,
        v.spo2_percent != null ? `SpO2 ${v.spo2_percent}%` : null,
      ].filter(Boolean);
      events.push({
        id: `vit-${v.id}`,
        timestamp: v.created_at,
        kind: 'vitals',
        title: `Nursing Triage Vitals (${v.priority})`,
        subtitle: parts.join(' · ') || v.triage_notes || 'Vitals recorded',
      });
    });

    folder.consultations.forEach((c) => {
      events.push({
        id: `cons-${c.id}`,
        timestamp: c.created_at,
        kind: 'consultation',
        title: `Diagnosis: ${c.diagnosis}`,
        subtitle: `${c.doctor_name || 'Physician'} — ${c.chief_complaint}`,
        status: c.status,
      });
    });

    folder.lab_requests.forEach((lr) => {
      events.push({
        id: `lab-${lr.id}`,
        timestamp: lr.created_at,
        kind: 'lab',
        title: `Lab Test: ${lr.test_name}`,
        subtitle: lr.result
          ? `${lr.result.numeric_value ? `${lr.result.numeric_value} · ` : ''}${lr.result.findings} (${lr.result.interpretation})`
          : `${lr.request_code} · ${lr.test_category} (${lr.urgency})`,
        status: lr.status,
      });
    });

    folder.prescriptions.forEach((rx) => {
      const meds = rx.items.map((it) => `${it.medication_name} ${it.dosage}`).join(', ');
      events.push({
        id: `rx-${rx.id}`,
        timestamp: rx.created_at,
        kind: 'rx',
        title: `Prescription ${rx.prescription_code}`,
        subtitle: meds || 'Medications ordered',
        status: rx.status,
      });
    });

    folder.admissions.forEach((adm) => {
      events.push({
        id: `adm-${adm.id}`,
        timestamp: adm.admitted_at,
        kind: 'admission',
        title: `Ward Admission · ${adm.ward_name || 'Ward'} (${adm.bed_number || 'Bed'})`,
        subtitle: `${adm.admission_code} — ${adm.admitting_diagnosis}`,
        status: adm.status,
      });
    });

    folder.invoices.forEach((inv) => {
      events.push({
        id: `inv-${inv.id}`,
        timestamp: inv.created_at,
        kind: 'invoice',
        title: `Invoice ${inv.invoice_number} (${formatClinicMoney(inv.total_amount, currencySymbol)})`,
        subtitle: `${inv.billing_type} · Paid ${formatClinicMoney(inv.amount_paid, currencySymbol)} · Balance ${formatClinicMoney(inv.balance_due, currencySymbol)}`,
        status: inv.status,
      });
    });

    return events.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [folder, currencySymbol]);

  if (!patientId) return null;

  const hasAllergyAlert =
    folder?.patient.allergies &&
    folder.patient.allergies.trim() !== '' &&
    folder.patient.allergies.toLowerCase() !== 'none' &&
    folder.patient.allergies.toLowerCase() !== 'none reported';

  const eventMeta = (kind: TimelineEvent['kind']) => {
    switch (kind) {
      case 'vitals':
        return { icon: <Activity className="w-3.5 h-3.5" />, bg: 'bg-[#E8F1FF] text-[#4262FF]' };
      case 'consultation':
        return { icon: <Stethoscope className="w-3.5 h-3.5" />, bg: 'bg-[#050038] text-[#FFD02F]' };
      case 'lab':
        return { icon: <FlaskConical className="w-3.5 h-3.5" />, bg: 'bg-[#F3EEFF] text-[#6D28D9]' };
      case 'rx':
        return { icon: <Pill className="w-3.5 h-3.5" />, bg: 'bg-[#E6FAF2] text-[#059669]' };
      case 'admission':
        return { icon: <BedDouble className="w-3.5 h-3.5" />, bg: 'bg-[#FFF5C2] text-[#050038]' };
      case 'invoice':
        return { icon: <Receipt className="w-3.5 h-3.5" />, bg: 'bg-[#FFF0F3] text-[#E11D48]' };
      default:
        return { icon: <Calendar className="w-3.5 h-3.5" />, bg: 'bg-slate-100 text-slate-700' };
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-[#050038]/45"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label="Patient Medical Folder"
      >
        <aside
          className="relative flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl border-l-[1.5px] border-[#050038]/12"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Drawer Header */}
          <div className="flex items-center justify-between gap-3 border-b border-[#050038]/10 bg-[#FAFAFC] px-6 py-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#FFD02F] text-[#050038] flex items-center justify-center shrink-0">
                <FolderOpen className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#4262FF]">
                  Unified Electronic Medical Folder
                </p>
                <h2 className="font-display text-base font-extrabold text-[#050038] truncate">
                  {folder ? folder.patient.full_name : 'Loading patient chart...'}
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {folder && (
                <button
                  type="button"
                  onClick={() => setPrintDoc({ type: 'patient_folder', folder })}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#050038] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#4262FF] transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Medical Summary</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[#050038]/15 bg-white p-2 text-[#050038]/70 hover:text-[#050038]"
                aria-label="Close medical folder"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {loading && (
              <div className="space-y-3 py-8">
                <div className="h-24 rounded-2xl bg-slate-100 animate-pulse" />
                <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-44 rounded-2xl bg-slate-100 animate-pulse" />
              </div>
            )}

            {!loading && error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                {error}
              </div>
            )}

            {!loading && folder && (
              <>
                {/* Patient Identity Banner */}
                <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-[#FAFAFC] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#4262FF] bg-[#E8F1FF] px-2 py-0.5 rounded-md">
                          {folder.patient.hospital_number}
                        </span>
                        <span className="text-xs font-semibold text-[#050038]/70">
                          {folder.patient.patient_category}
                        </span>
                        {folder.patient.member_id && (
                          <span className="font-mono text-xs text-slate-600">
                            · ID: {folder.patient.member_id}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-1.5">
                        {folder.patient.gender || '—'} · DOB: {folder.patient.date_of_birth || '—'}{' '}
                        · Phone: {folder.patient.phone || '—'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs font-mono">
                      <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-bold text-[#050038]">
                        Blood: {folder.patient.blood_group || 'Unknown'}
                      </span>
                      <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-bold text-[#050038]">
                        Genotype: {folder.patient.genotype || 'Unknown'}
                      </span>
                    </div>
                  </div>

                  {hasAllergyAlert && (
                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                      <span>Allergy Alert: {folder.patient.allergies}</span>
                    </div>
                  )}
                </div>

                {/* Folder Section Tabs */}
                <div className="flex flex-wrap gap-1.5 border-b border-[#050038]/10 pb-3">
                  {(
                    [
                      { id: 'timeline', label: `Timeline (${timeline.length})` },
                      { id: 'consultations', label: `Consultations (${folder.consultations.length})` },
                      {
                        id: 'labs_rx',
                        label: `Labs & Rx (${folder.lab_requests.length + folder.prescriptions.length})`,
                      },
                      { id: 'admissions', label: `Admissions (${folder.admissions.length})` },
                      { id: 'billing', label: `Billing (${folder.invoices.length})` },
                    ] as Array<{ id: FolderTab; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                        activeTab === tab.id
                          ? 'bg-[#4262FF] text-white'
                          : 'bg-slate-100 text-[#050038]/75 hover:bg-slate-200/70'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* TAB 1: CHRONOLOGICAL TIMELINE */}
                {activeTab === 'timeline' && (
                  <div className="space-y-2.5">
                    {timeline.length === 0 ? (
                      <p className="text-sm text-slate-500 py-8 text-center">
                        No clinical activity recorded for this patient yet.
                      </p>
                    ) : (
                      timeline.map((ev) => {
                        const meta = eventMeta(ev.kind);
                        return (
                          <div
                            key={ev.id}
                            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 hover:border-[#4262FF]/40 transition-colors"
                          >
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta.bg}`}
                            >
                              {meta.icon}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-bold text-[#050038]">{ev.title}</p>
                                <span className="font-mono text-[11px] text-slate-500">
                                  {formatDateTime(ev.timestamp)}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                {ev.subtitle}
                              </p>
                              {ev.status && (
                                <div className="mt-1.5">
                                  <StatusBadge status={ev.status} />
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* TAB 2: CONSULTATIONS & VITALS */}
                {activeTab === 'consultations' && (
                  <div className="space-y-4">
                    {folder.vitals.length > 0 && (
                      <div>
                        <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                          Recent Nursing Vitals
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {folder.vitals.slice(0, 4).map((v) => (
                            <div
                              key={v.id}
                              className="rounded-xl border border-slate-200 bg-[#FAFAFC] p-3 text-xs space-y-1"
                            >
                              <div className="flex justify-between">
                                <span className="font-bold text-[#050038]">{v.priority}</span>
                                <span className="font-mono text-slate-500">
                                  {formatDateTime(v.created_at)}
                                </span>
                              </div>
                              <p className="font-mono text-slate-700">
                                BP: {v.blood_pressure || '—'} · Temp:{' '}
                                {v.temperature_c != null ? `${v.temperature_c}°C` : '—'} · Pulse:{' '}
                                {v.pulse_bpm ?? '—'} · SpO2:{' '}
                                {v.spo2_percent != null ? `${v.spo2_percent}%` : '—'}
                              </p>
                              {v.triage_notes && (
                                <p className="text-slate-600">{v.triage_notes}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                        Doctor Consultations
                      </h3>
                      {folder.consultations.length === 0 ? (
                        <p className="text-sm text-slate-500">No doctor consultations recorded.</p>
                      ) : (
                        <div className="space-y-3">
                          {folder.consultations.map((c) => (
                            <div
                              key={c.id}
                              className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm font-bold text-[#050038]">
                                  {c.diagnosis}
                                </span>
                                <StatusBadge status={c.status} />
                              </div>
                              <p className="font-mono text-[11px] text-slate-500">
                                {c.doctor_name || 'Clinic Physician'} · {formatDateTime(c.created_at)}
                              </p>
                              <p className="text-slate-700">
                                <strong className="text-[#050038]">Chief Complaint:</strong>{' '}
                                {c.chief_complaint}
                              </p>
                              {c.clinical_observations && (
                                <p className="text-slate-700">
                                  <strong className="text-[#050038]">Observations:</strong>{' '}
                                  {c.clinical_observations}
                                </p>
                              )}
                              {c.treatment_plan && (
                                <p className="text-slate-700">
                                  <strong className="text-[#050038]">Treatment Plan:</strong>{' '}
                                  {c.treatment_plan}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 3: LABS & PRESCRIPTIONS */}
                {activeTab === 'labs_rx' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                        Laboratory Investigations ({folder.lab_requests.length})
                      </h3>
                      {folder.lab_requests.length === 0 ? (
                        <p className="text-xs text-slate-500">No laboratory orders recorded.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {folder.lab_requests.map((lr) => (
                            <div
                              key={lr.id}
                              className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-[#050038]">
                                  {lr.test_name}{' '}
                                  <span className="font-mono text-slate-500 font-normal">
                                    ({lr.request_code})
                                  </span>
                                </span>
                                <div className="flex items-center gap-2">
                                  <StatusBadge status={lr.status} />
                                  <button
                                    type="button"
                                    onClick={() => setPrintDoc({ type: 'lab', request: lr })}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#050038] hover:border-[#4262FF]"
                                  >
                                    <Printer className="w-3 h-3" />
                                    <span>Print</span>
                                  </button>
                                </div>
                              </div>
                              {lr.result ? (
                                <p className="text-slate-700">
                                  <strong>{lr.result.interpretation}:</strong>{' '}
                                  {lr.result.numeric_value ? `${lr.result.numeric_value} — ` : ''}
                                  {lr.result.findings}
                                </p>
                              ) : (
                                <p className="text-slate-500">Awaiting laboratory result.</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                        Prescriptions ({folder.prescriptions.length})
                      </h3>
                      {folder.prescriptions.length === 0 ? (
                        <p className="text-xs text-slate-500">No prescriptions recorded.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {folder.prescriptions.map((rx) => (
                            <div
                              key={rx.id}
                              className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono font-bold text-[#050038]">
                                  {rx.prescription_code} · {rx.doctor_name || 'Physician'}
                                </span>
                                <div className="flex items-center gap-2">
                                  <StatusBadge status={rx.status} />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPrintDoc({ type: 'prescription', prescription: rx })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#050038] hover:border-[#4262FF]"
                                  >
                                    <Printer className="w-3 h-3" />
                                    <span>Print Rx</span>
                                  </button>
                                </div>
                              </div>
                              <ul className="space-y-1 text-slate-700">
                                {rx.items.map((it) => (
                                  <li key={it.id}>
                                    <span className="font-semibold text-[#050038]">
                                      {it.medication_name}
                                    </span>{' '}
                                    — {it.dosage}, {it.frequency} × {it.duration} (Qty:{' '}
                                    {it.quantity_prescribed})
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 4: INPATIENT ADMISSIONS */}
                {activeTab === 'admissions' && (
                  <div className="space-y-3">
                    {folder.admissions.length === 0 ? (
                      <p className="text-sm text-slate-500 py-6 text-center">
                        No inpatient ward admissions on record.
                      </p>
                    ) : (
                      folder.admissions.map((adm) => (
                        <div
                          key={adm.id}
                          className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-[#4262FF]">
                                {adm.admission_code}
                              </span>
                              <span className="ml-2 font-bold text-[#050038]">
                                {adm.ward_name} · Bed {adm.bed_number}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusBadge status={adm.status} />
                              <button
                                type="button"
                                onClick={() =>
                                  setPrintDoc({
                                    type: 'discharge_summary',
                                    admission: adm,
                                    patient: folder.patient,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-[#050038] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#4262FF]"
                              >
                                <FileText className="w-3 h-3" />
                                <span>Print Summary</span>
                              </button>
                            </div>
                          </div>
                          <p className="text-slate-700">
                            <strong className="text-[#050038]">Diagnosis:</strong>{' '}
                            {adm.admitting_diagnosis}
                          </p>
                          <p className="font-mono text-slate-500">
                            Admitted: {formatDateTime(adm.admitted_at)}
                            {adm.discharged_at
                              ? ` · Discharged: ${formatDateTime(adm.discharged_at)}`
                              : ' · Currently Admitted'}
                          </p>
                          {adm.discharge_summary && (
                            <p className="rounded-lg bg-slate-50 p-2.5 text-slate-700">
                              <strong className="text-[#050038]">Discharge Note:</strong>{' '}
                              {adm.discharge_summary}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* TAB 5: BILLING & RECEIPTS */}
                {activeTab === 'billing' && (
                  <div className="space-y-3">
                    {folder.invoices.length === 0 ? (
                      <p className="text-sm text-slate-500 py-6 text-center">
                        No billing invoices found for this patient.
                      </p>
                    ) : (
                      folder.invoices.map((inv) => (
                        <div
                          key={inv.id}
                          className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-[#050038]">
                                {inv.invoice_number}
                              </span>
                              <span className="ml-2 text-slate-500">{inv.billing_type}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusBadge status={inv.status} />
                              <button
                                type="button"
                                onClick={() => setPrintDoc({ type: 'invoice', invoice: inv })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#050038] hover:border-[#4262FF]"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Print Receipt</span>
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-2 font-mono">
                            <div>
                              <span className="text-slate-500 block">Total</span>
                              <span className="font-bold text-[#050038]">
                                {formatClinicMoney(inv.total_amount, currencySymbol)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Paid</span>
                              <span className="font-bold text-emerald-700">
                                {formatClinicMoney(inv.amount_paid, currencySymbol)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Balance</span>
                              <span className="font-bold text-rose-700">
                                {formatClinicMoney(inv.balance_due, currencySymbol)}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </div>

      <PrintableDocumentModal document={printDoc} onClose={() => setPrintDoc(null)} />
    </>
  );
}

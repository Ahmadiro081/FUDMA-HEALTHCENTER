import {
  Activity,
  Calendar,
  FileText,
  FlaskConical,
  HeartPulse,
  Phone,
  Pill,
  ShieldAlert,
  User,
  X,
} from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import type { PatientDetailRecord } from '../../types/hospital';

interface PatientDetailsModalProps {
  patient: PatientDetailRecord | null;
  loading: boolean;
  onClose: () => void;
  onEdit: (patient: PatientDetailRecord) => void;
  onToggleStatus: (patient: PatientDetailRecord) => void;
}

export function PatientDetailsModal({
  patient,
  loading,
  onClose,
  onEdit,
  onToggleStatus,
}: PatientDetailsModalProps) {
  if (!loading && !patient) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/40 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border-[1.5px] border-[#050038]/15 bg-white shadow-[0_24px_60px_rgba(5,0,56,0.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-[#050038]/10 bg-white px-6 py-4">
          <div className="min-w-0">
            <p className="font-mono text-xs font-bold text-[#4262FF]">
              {patient ? patient.hospital_number : 'Loading clinical file...'}
            </p>
            <h2 className="font-display text-lg font-extrabold text-[#050038] truncate">
              {patient ? patient.full_name : 'Patient File Overview'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {patient && (
              <>
                <StatusBadge status={patient.is_active ? 'Active' : 'Inactive'} />
                <button
                  type="button"
                  onClick={() => onEdit(patient)}
                  className="rounded-xl border-[1.5px] border-[#050038]/15 bg-white px-3 py-1.5 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]"
                >
                  Edit File
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-[#050038]/50 hover:bg-[#FAFAFC] hover:text-[#050038]"
              aria-label="Close patient details"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {loading || !patient ? (
          <div className="p-8 space-y-4">
            <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
            <div className="h-36 rounded-xl bg-slate-100 animate-pulse" />
          </div>
        ) : (
          <div className="p-6 space-y-6">
            {/* Demographics & Insurance Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#050038]">
                  <User className="h-4 w-4 text-[#4262FF]" />
                  <span>Patient Profile &amp; Coverage</span>
                </div>
                <dl className="grid grid-cols-2 gap-y-2 text-xs">
                  <dt className="text-[#050038]/55">Category</dt>
                  <dd className="font-semibold text-[#050038]">{patient.patient_category}</dd>
                  <dt className="text-[#050038]/55">HMO / Member ID</dt>
                  <dd className="font-mono font-semibold text-[#050038]">
                    {patient.member_id || 'Self-Pay'}
                  </dd>
                  <dt className="text-[#050038]/55">Primary Clinic Unit</dt>
                  <dd className="font-semibold text-[#050038]">
                    {patient.clinic_unit || 'General Outpatient (OPD)'}
                  </dd>
                  <dt className="text-[#050038]/55">Gender / DOB</dt>
                  <dd className="font-medium text-[#050038]">
                    {patient.gender || 'Unspecified'}
                    {patient.date_of_birth ? ` · ${patient.date_of_birth}` : ''}
                  </dd>
                </dl>
              </div>

              <div className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#050038]">
                  <Phone className="h-4 w-4 text-[#4262FF]" />
                  <span>Contact &amp; Emergency Info</span>
                </div>
                <dl className="grid grid-cols-2 gap-y-2 text-xs">
                  <dt className="text-[#050038]/55">Phone</dt>
                  <dd className="font-mono font-semibold text-[#050038]">{patient.phone || '—'}</dd>
                  <dt className="text-[#050038]/55">Email</dt>
                  <dd className="font-mono text-[#050038] truncate">{patient.email || '—'}</dd>
                  <dt className="text-[#050038]/55">Emergency Contact</dt>
                  <dd className="font-semibold text-[#050038]">
                    {patient.emergency_contact_name || '—'}
                  </dd>
                  <dt className="text-[#050038]/55">Emergency Phone</dt>
                  <dd className="font-mono text-[#050038]">
                    {patient.emergency_contact_phone || '—'}
                  </dd>
                </dl>
                {patient.address && (
                  <p className="text-xs text-[#050038]/70 pt-1 border-t border-[#050038]/10">
                    Address: {patient.address}
                  </p>
                )}
              </div>
            </div>

            {/* Clinical Baseline */}
            <div className="rounded-xl border border-[#050038]/10 bg-[#FFF5C2]/45 p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFD02F] text-[#050038]">
                  <HeartPulse className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#050038]">Medical Alerts &amp; Baseline</p>
                  <p className="text-xs text-[#050038]/75 mt-0.5">
                    Blood Group: <strong className="font-mono">{patient.blood_group || 'Unknown'}</strong> ·
                    Genotype: <strong className="font-mono">{patient.genotype || 'Unknown'}</strong>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
                <span className="font-semibold text-[#050038]">
                  Allergies: {patient.allergies || 'None recorded'}
                </span>
              </div>
            </div>

            {/* Clinical Activity Counters */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { label: 'Visits', value: patient.clinical_summary.appointments_count, icon: Calendar },
                { label: 'Vitals', value: patient.clinical_summary.vitals_count, icon: Activity },
                { label: 'Consults', value: patient.clinical_summary.consultations_count, icon: FileText },
                { label: 'Lab Orders', value: patient.clinical_summary.lab_requests_count, icon: FlaskConical },
                { label: 'Rx Orders', value: patient.clinical_summary.prescriptions_count, icon: Pill },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-[#050038]/10 bg-white p-3 text-center"
                  >
                    <Icon className="h-4 w-4 text-[#4262FF] mx-auto mb-1" />
                    <p className="font-mono text-lg font-extrabold text-[#050038] tabular-nums">
                      {stat.value}
                    </p>
                    <p className="text-[11px] font-semibold text-[#050038]/55">{stat.label}</p>
                  </div>
                );
              })}
            </div>

            {/* Recent Appointments & Consultations */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#050038]/10 p-4">
                <h3 className="text-xs font-bold text-[#050038] mb-3">Recent Clinic Visits</h3>
                {patient.recent_appointments.length === 0 ? (
                  <p className="text-xs text-[#050038]/50">No visits recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {patient.recent_appointments.map((appt) => (
                      <div
                        key={appt.id}
                        className="flex items-center justify-between gap-2 text-xs pb-2 border-b border-slate-100 last:border-0 last:pb-0"
                      >
                        <div>
                          <p className="font-mono font-semibold text-[#050038]">
                            {appt.appointment_code}
                          </p>
                          <p className="text-[#050038]/60">
                            {appt.appointment_date} {appt.appointment_time} · {appt.consultation_category}
                          </p>
                        </div>
                        <StatusBadge status={appt.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#050038]/10 p-4">
                <h3 className="text-xs font-bold text-[#050038] mb-3">Recent Diagnoses</h3>
                {patient.recent_consultations.length === 0 ? (
                  <p className="text-xs text-[#050038]/50">No consultations recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {patient.recent_consultations.map((c) => (
                      <div
                        key={c.id}
                        className="text-xs pb-2 border-b border-slate-100 last:border-0 last:pb-0"
                      >
                        <p className="font-semibold text-[#050038]">{c.diagnosis}</p>
                        <p className="text-[#050038]/55 font-mono text-[11px] mt-0.5">
                          {new Date(c.created_at).toLocaleDateString()} · {c.status}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#050038]/10">
              <p className="text-xs text-[#050038]/55">
                Archiving hides a file from active intake queues while preserving full clinical history.
              </p>
              <button
                type="button"
                onClick={() => onToggleStatus(patient)}
                className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                  patient.is_active
                    ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    : 'bg-emerald-600 text-white hover:bg-emerald-700'
                }`}
              >
                {patient.is_active ? 'Archive Patient File' : 'Restore Active File'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

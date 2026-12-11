import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  ManagedPatientSummary,
  PatientCategory,
  UpdatePatientPayload,
} from '../../types/hospital';

interface PatientEditModalProps {
  patient: ManagedPatientSummary | null;
  clinicUnits: string[];
  saving: boolean;
  onClose: () => void;
  onSave: (payload: UpdatePatientPayload) => Promise<void>;
}

const PATIENT_CATEGORIES: PatientCategory[] = [
  'Outpatient',
  'Corporate / HMO',
  'Inpatient',
  'Private / Family',
  'Walk-in',
];

export function PatientEditModal({
  patient,
  clinicUnits,
  saving,
  onClose,
  onSave,
}: PatientEditModalProps) {
  const [form, setForm] = useState<UpdatePatientPayload | null>(null);

  useEffect(() => {
    if (!patient) {
      setForm(null);
      return;
    }
    setForm({
      patient_id: patient.patient_id,
      full_name: patient.full_name,
      phone: patient.phone || '',
      email: patient.email || '',
      patient_category: patient.patient_category,
      member_id: patient.member_id || '',
      clinic_unit: patient.clinic_unit || clinicUnits[0] || 'General Outpatient (OPD)',
      gender: patient.gender || '',
      date_of_birth: patient.date_of_birth || '',
      address: patient.address || '',
      blood_group: patient.blood_group || 'Unknown',
      genotype: patient.genotype || 'Unknown',
      allergies: patient.allergies || '',
      emergency_contact_name: patient.emergency_contact_name || '',
      emergency_contact_phone: patient.emergency_contact_phone || '',
    });
  }, [patient, clinicUnits]);

  if (!patient || !form) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(form);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/40 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border-[1.5px] border-[#050038]/15 bg-white shadow-[0_24px_60px_rgba(5,0,56,0.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#050038]/10 bg-white px-6 py-4">
          <div>
            <p className="font-mono text-xs font-bold text-[#4262FF]">{patient.hospital_number}</p>
            <h2 className="font-display text-lg font-extrabold text-[#050038]">
              Edit Patient Record
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#050038]/50 hover:bg-[#FAFAFC] hover:text-[#050038]"
            aria-label="Close edit patient modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#050038] mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm((p) => (p ? { ...p, full_name: e.target.value } : p))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#050038] mb-1">Phone Number *</label>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm((p) => (p ? { ...p, phone: e.target.value } : p))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#050038] mb-1">Email (Optional)</label>
              <input
                type="email"
                value={form.email || ''}
                onChange={(e) => setForm((p) => (p ? { ...p, email: e.target.value } : p))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#050038] mb-1">Patient Category *</label>
              <select
                value={form.patient_category}
                onChange={(e) =>
                  setForm((p) =>
                    p ? { ...p, patient_category: e.target.value as PatientCategory } : p
                  )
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
                HMO / Insurance Member ID
              </label>
              <input
                type="text"
                value={form.member_id || ''}
                onChange={(e) => setForm((p) => (p ? { ...p, member_id: e.target.value } : p))}
                placeholder="e.g., AXA-88241 or leave blank"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#050038] mb-1">Primary Clinic Unit</label>
              <select
                value={form.clinic_unit}
                onChange={(e) => setForm((p) => (p ? { ...p, clinic_unit: e.target.value } : p))}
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
                value={form.gender || ''}
                onChange={(e) =>
                  setForm((p) =>
                    p
                      ? {
                          ...p,
                          gender: (e.target.value || '') as '' | 'Male' | 'Female' | 'Other',
                        }
                      : p
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
              >
                <option value="">Unspecified</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#050038] mb-1">Date of Birth</label>
              <input
                type="date"
                value={form.date_of_birth || ''}
                onChange={(e) => setForm((p) => (p ? { ...p, date_of_birth: e.target.value } : p))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#050038] mb-1">Blood Group</label>
              <select
                value={form.blood_group || 'Unknown'}
                onChange={(e) => setForm((p) => (p ? { ...p, blood_group: e.target.value } : p))}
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
                value={form.genotype || 'Unknown'}
                onChange={(e) => setForm((p) => (p ? { ...p, genotype: e.target.value } : p))}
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
                value={form.allergies || ''}
                onChange={(e) => setForm((p) => (p ? { ...p, allergies: e.target.value } : p))}
                placeholder="e.g., Penicillin, Sulfa drugs, None known"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#050038] mb-1">
                Emergency Contact Name
              </label>
              <input
                type="text"
                value={form.emergency_contact_name || ''}
                onChange={(e) =>
                  setForm((p) => (p ? { ...p, emergency_contact_name: e.target.value } : p))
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
                value={form.emergency_contact_phone || ''}
                onChange={(e) =>
                  setForm((p) => (p ? { ...p, emergency_contact_phone: e.target.value } : p))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#4262FF] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[#050038] mb-1">Residential Address</label>
              <input
                type="text"
                value={form.address || ''}
                onChange={(e) => setForm((p) => (p ? { ...p, address: e.target.value } : p))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#4262FF] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#050038]/10">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-[#050038] hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#4262FF] px-5 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Patient Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

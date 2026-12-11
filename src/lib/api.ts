import type {
  ActivityLog,
  AdminOverviewStats,
  AppNotification,
  Appointment,
  AuthUser,
  BedStatus,
  BillingSummary,
  BulkPatientImportInputRow,
  BulkPatientImportSummary,
  BulkPatientPreviewRow,
  ClinicBackupSnapshot,
  Consultation,
  CreatePatientPayload,
  Department,
  DoctorRecord,
  HmoClaimsReport,
  InvoiceItemCategory,
  InvoiceRecord,
  LaboratoryRequest,
  ManagedPatientSummary,
  Medication,
  PatientDetailRecord,
  PatientMedicalFolder,
  PatientRecord,
  PatientVital,
  PaymentMethod,
  PaymentRecord,
  PendingBillingCharge,
  PharmacyStockAdjustment,
  Prescription,
  ServiceTariff,
  SetupStatusResponse,
  ShiftClosingReport,
  StaffAccountSummary,
  StockAdjustmentType,
  SystemSettings,
  UpdatePatientPayload,
  UserRole,
  WardAdmission,
  WardRoundNote,
  WardRoundNoteType,
  WardsOverviewResponse,
} from '../types/hospital';

const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

// Keep authentication Bearer token strictly in JavaScript memory (never localStorage or sessionStorage).
let inMemoryAuthToken: string | null = null;

export function getStoredToken(): string | null {
  return inMemoryAuthToken;
}

export function setStoredToken(token: string | null): void {
  inMemoryAuthToken = token;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const targetUrl = `${API_BASE_URL}${path}`;
  const res = await fetch(targetUrl, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      } else if (res.ok) {
        throw new Error(`Unexpected response payload from ${path}.`);
      }
    } catch (parseErr) {
      if (res.ok) {
        throw parseErr instanceof Error
          ? parseErr
          : new Error(`Unexpected non-JSON response from ${path} (${contentType || 'unknown'}).`);
      }
    }
  } else if (res.ok) {
    throw new Error(`Empty response received from ${path}.`);
  }

  if (!res.ok) {
    throw new Error(
      (typeof data.error === 'string' && data.error) || `Request failed with status ${res.status}`
    );
  }
  return data as T;
}

export const api = {
  auth: {
    login: (identifier: string, password: string, adminOnly = false) =>
      request<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          email: identifier,
          password,
          ...(adminOnly ? { admin_only: true } : {}),
        }),
      }),
    logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    me: () => request<{ user: AuthUser }>('/api/auth/me'),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: boolean; token: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      }),
  },
  setup: {
    status: () => request<SetupStatusResponse>('/api/setup/status'),
    initialize: (payload: {
      hospital_name: string;
      emergency_phone?: string;
      clinic_hours?: string;
      full_name: string;
      email: string;
      username?: string;
      phone?: string;
      password: string;
    }) =>
      request<{ token: string; user: AuthUser; settings: SystemSettings }>('/api/setup/initialize', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  reference: {
    departments: () => request<{ departments: Department[] }>('/api/departments'),
    doctors: () => request<{ doctors: DoctorRecord[] }>('/api/doctors'),
    publicSettings: () => request<{ settings: SystemSettings }>('/api/settings/public'),
  },
  billing: {
    listInvoices: () =>
      request<{ invoices: InvoiceRecord[]; summary: BillingSummary }>('/api/billing/invoices'),
    createInvoice: (payload: {
      patient_id: string;
      appointment_id?: string | null;
      billing_type: 'Self-Pay' | 'Corporate / HMO';
      hmo_provider?: string;
      discount_amount?: number;
      notes?: string;
      items: Array<{
        category: InvoiceItemCategory;
        description: string;
        quantity: number;
        unit_price: number;
      }>;
    }) =>
      request<{ invoice: InvoiceRecord }>('/api/billing/invoices', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    recordPayment: (
      invoiceId: string,
      payload: {
        amount: number;
        payment_method: PaymentMethod;
        reference_code?: string;
        notes?: string;
      }
    ) =>
      request<{ invoice: InvoiceRecord; payment: PaymentRecord }>(
        `/api/billing/invoices/${invoiceId}/payments`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    voidInvoice: (invoiceId: string, reason?: string) =>
      request<{ invoice: InvoiceRecord }>(`/api/billing/invoices/${invoiceId}/void`, {
        method: 'PATCH',
        body: JSON.stringify({ reason }),
      }),
    listTariffs: () => request<{ tariffs: ServiceTariff[] }>('/api/billing/tariffs'),
    createTariff: (payload: {
      code: string;
      name: string;
      category: InvoiceItemCategory;
      unit_price: number;
    }) =>
      request<{ tariff: ServiceTariff }>('/api/billing/tariffs', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateTariff: (
      id: string,
      payload: Partial<{
        name: string;
        category: InvoiceItemCategory;
        unit_price: number;
        is_active: boolean;
      }>
    ) =>
      request<{ tariff: ServiceTariff }>(`/api/billing/tariffs/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    listPendingCharges: () =>
      request<{ charges: PendingBillingCharge[] }>('/api/billing/pending-charges'),
    convertPendingCharges: (payload: {
      patient_id: string;
      charge_ids: string[];
      billing_type: 'Self-Pay' | 'Corporate / HMO';
      hmo_provider?: string;
      discount_amount?: number;
      notes?: string;
    }) =>
      request<{ invoice: InvoiceRecord }>('/api/billing/pending-charges/convert', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    waivePendingCharge: (id: string, reason?: string) =>
      request<{ ok: boolean }>(`/api/billing/pending-charges/${id}/waive`, {
        method: 'PATCH',
        body: JSON.stringify({ reason }),
      }),
    shiftReport: (date?: string) =>
      request<{ report: ShiftClosingReport }>(
        `/api/billing/shift-report${date ? `?date=${encodeURIComponent(date)}` : ''}`
      ),
    hmoClaims: (params?: { provider?: string; from?: string; to?: string }) => {
      const qs = new URLSearchParams();
      if (params?.provider) qs.set('provider', params.provider);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const q = qs.toString();
      return request<{ report: HmoClaimsReport }>(`/api/billing/hmo-claims${q ? `?${q}` : ''}`);
    },
  },
  wards: {
    overview: () => request<WardsOverviewResponse>('/api/wards'),
    admitPatient: (payload: {
      patient_id: string;
      bed_id: string;
      admitting_doctor_id?: string | null;
      admitting_diagnosis: string;
    }) =>
      request<{ admission: WardAdmission }>('/api/wards/admissions', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    addRoundNote: (
      admissionId: string,
      payload: { note_type: WardRoundNoteType; clinical_note: string }
    ) =>
      request<{ note: WardRoundNote }>(`/api/wards/admissions/${admissionId}/rounds`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    dischargePatient: (admissionId: string, payload: { discharge_summary: string }) =>
      request<{ admission: WardAdmission; pending_charge: PendingBillingCharge }>(
        `/api/wards/admissions/${admissionId}/discharge`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    updateBedStatus: (bedId: string, status: Extract<BedStatus, 'Available' | 'Maintenance'>) =>
      request<{ ok: boolean }>(`/api/wards/beds/${bedId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
  },
  patients: {
    list: (q?: string) =>
      request<{ patients: PatientRecord[] }>(
        `/api/patients${q ? `?q=${encodeURIComponent(q)}` : ''}`
      ),
    createWalkIn: (payload: Record<string, unknown>) =>
      request<{ patient: PatientRecord }>('/api/patients/walk-in', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: Record<string, unknown>) =>
      request<{ patient: PatientRecord }>(`/api/patients/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    folder: (id: string) =>
      request<{ folder: PatientMedicalFolder }>(`/api/patients/${encodeURIComponent(id)}/folder`),
  },
  appointments: {
    list: () => request<{ appointments: Appointment[] }>('/api/appointments'),
    create: (payload: Record<string, unknown>) =>
      request<{ appointment: Appointment }>('/api/appointments', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: Record<string, unknown>) =>
      request<{ appointment: Appointment }>(`/api/appointments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
  },
  vitals: {
    list: (patientId?: string) =>
      request<{ vitals: PatientVital[] }>(
        `/api/vitals${patientId ? `?patient_id=${encodeURIComponent(patientId)}` : ''}`
      ),
    create: (payload: Record<string, unknown>) =>
      request<{ vital: PatientVital; appointment: Appointment }>('/api/vitals', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  consultations: {
    list: () => request<{ consultations: Consultation[] }>('/api/consultations'),
    save: (payload: Record<string, unknown>) =>
      request<{ consultation: Consultation }>('/api/consultations', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  laboratory: {
    list: () => request<{ requests: LaboratoryRequest[] }>('/api/laboratory/requests'),
    create: (payload: Record<string, unknown>) =>
      request<{ request: LaboratoryRequest }>('/api/laboratory/requests', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: Record<string, unknown>) =>
      request<{ request: LaboratoryRequest }>(`/api/laboratory/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
  },
  pharmacy: {
    medications: () => request<{ medications: Medication[] }>('/api/pharmacy/medications'),
    addMedication: (payload: Record<string, unknown>) =>
      request<{ medication: Medication }>('/api/pharmacy/medications', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateMedication: (id: string, payload: Record<string, unknown>) =>
      request<{ medication: Medication }>(`/api/pharmacy/medications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    prescriptions: () => request<{ prescriptions: Prescription[] }>('/api/pharmacy/prescriptions'),
    createPrescription: (payload: Record<string, unknown>) =>
      request<{ prescription: Prescription }>('/api/pharmacy/prescriptions', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updatePrescription: (id: string, payload: Record<string, unknown>) =>
      request<{ prescription: Prescription }>(`/api/pharmacy/prescriptions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    adjustments: () =>
      request<{ adjustments: PharmacyStockAdjustment[] }>('/api/pharmacy/adjustments'),
    adjustStock: (
      medicationId: string,
      payload: {
        adjustment_type: StockAdjustmentType;
        quantity: number;
        direction?: 'in' | 'out';
        batch_number?: string;
        expiry_date?: string;
        reason: string;
      }
    ) =>
      request<{ medication: Medication; adjustment: PharmacyStockAdjustment }>(
        `/api/pharmacy/medications/${encodeURIComponent(medicationId)}/adjust`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
  },
  notifications: {
    list: () => request<{ notifications: AppNotification[] }>('/api/notifications'),
    markRead: (id: string) =>
      request<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: 'PATCH' }),
    markAllRead: () =>
      request<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),
  },
  admin: {
    overview: () =>
      request<{
        stats: AdminOverviewStats;
        staff: StaffAccountSummary[];
        patients: ManagedPatientSummary[];
        departments: Department[];
        activity_logs: ActivityLog[];
        settings: SystemSettings;
      }>('/api/admin/overview'),
    createStaff: (payload: Record<string, unknown>) =>
      request<{ ok: boolean }>('/api/admin/staff', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    listPatients: () =>
      request<{
        patients: ManagedPatientSummary[];
        stats: {
          total_patients: number;
          active_patients: number;
          archived_patients: number;
          hmo_patients: number;
        };
      }>('/api/admin/patients'),
    getPatientDetail: (patientId: string) =>
      request<{ patient: PatientDetailRecord }>(
        `/api/admin/patients?patient_id=${encodeURIComponent(patientId)}`
      ),
    createPatient: (payload: CreatePatientPayload) =>
      request<{ ok: boolean; patient: ManagedPatientSummary }>('/api/admin/patients', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updatePatient: (payload: UpdatePatientPayload) =>
      request<{ ok: boolean; patient: ManagedPatientSummary }>('/api/admin/patients', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    updatePatientStatus: (patientId: string, isActive: boolean) =>
      request<{ ok: boolean }>('/api/admin/patients', {
        method: 'PATCH',
        body: JSON.stringify({ patient_id: patientId, is_active: isActive }),
      }),
    bulkPreviewPatients: (rows: BulkPatientImportInputRow[]) =>
      request<{ rows: BulkPatientPreviewRow[] }>('/api/admin/patients', {
        method: 'POST',
        body: JSON.stringify({ action: 'bulk_preview', rows }),
      }),
    bulkImportPatients: (rows: BulkPatientImportInputRow[]) =>
      request<{ summary: BulkPatientImportSummary }>('/api/admin/patients', {
        method: 'POST',
        body: JSON.stringify({ action: 'bulk_import', rows }),
      }),
    updateStaff: (id: string, payload: { role?: UserRole; is_active?: boolean }) =>
      request<{ ok: boolean }>(`/api/admin/staff/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    resetStaffPassword: (id: string, newPassword: string) =>
      request<{ ok: boolean }>(`/api/admin/staff/${id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newPassword }),
      }),
    downloadBackup: () => request<ClinicBackupSnapshot>('/api/admin/backup'),
    createDepartment: (payload: Record<string, unknown>) =>
      request<{ department: Department }>('/api/admin/departments', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateDepartment: (id: string, payload: Record<string, unknown>) =>
      request<{ department: Department }>(`/api/admin/departments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    updateSettings: (payload: Partial<SystemSettings>) =>
      request<{ settings: SystemSettings }>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
  },
};

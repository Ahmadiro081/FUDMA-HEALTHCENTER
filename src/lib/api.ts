import type {
  ActivityLog,
  AdminOverviewStats,
  AppNotification,
  Appointment,
  AuthUser,
  BulkStudentImportInputRow,
  BulkStudentImportSummary,
  BulkStudentPreviewRow,
  Consultation,
  Department,
  DoctorRecord,
  LaboratoryRequest,
  Medication,
  PatientRecord,
  PatientVital,
  Prescription,
  StaffAccountSummary,
  StudentAccountSummary,
  StudentDetailRecord,
  SystemSettings,
  UpdateStudentPayload,
  UserRole,
} from '../types/hospital';

const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

// Keep authentication Bearer token strictly in JavaScript memory (never localStorage or sessionStorage).
let inMemoryAuthToken: string | null = null;

export function getStoredToken(): string | null {
  return inMemoryAuthToken;
}

export function setStoredToken(token: string | null): void {
  inMemoryAuthToken = token;
  // Clean up any legacy storage entries from previous builds
  try {
    sessionStorage.removeItem('fudma_hc_token');
    localStorage.removeItem('fudma_hc_token');
  } catch {
    // Ignore restricted storage contexts
  }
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
  },
  reference: {
    departments: () => request<{ departments: Department[] }>('/api/departments'),
    doctors: () => request<{ doctors: DoctorRecord[] }>('/api/doctors'),
    publicSettings: () => request<{ settings: SystemSettings }>('/api/settings/public'),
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
        students: StudentAccountSummary[];
        departments: Department[];
        activity_logs: ActivityLog[];
        settings: SystemSettings;
      }>('/api/admin/overview'),
    createStaff: (payload: Record<string, unknown>) =>
      request<{ ok: boolean }>('/api/admin/staff', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    listStudents: () =>
      request<{
        students: StudentAccountSummary[];
        stats: { total_students: number; active_students: number; inactive_students: number };
      }>('/api/admin/students'),
    getStudentDetail: (patientId: string) =>
      request<{ student: StudentDetailRecord }>(
        `/api/admin/students?patient_id=${encodeURIComponent(patientId)}`
      ),
    createStudent: (payload: Record<string, unknown>) =>
      request<{ ok: boolean; student: StudentAccountSummary }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateStudent: (payload: UpdateStudentPayload) =>
      request<{ ok: boolean; student: StudentAccountSummary }>('/api/admin/students', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    updateStudentStatus: (userId: string, isActive: boolean) =>
      request<{ ok: boolean }>('/api/admin/students', {
        method: 'PATCH',
        body: JSON.stringify({ user_id: userId, is_active: isActive }),
      }),
    bulkPreviewStudents: (rows: BulkStudentImportInputRow[]) =>
      request<{ rows: BulkStudentPreviewRow[] }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({ action: 'bulk_preview', rows }),
      }),
    bulkImportStudents: (rows: BulkStudentImportInputRow[]) =>
      request<{ summary: BulkStudentImportSummary }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({ action: 'bulk_import', rows }),
      }),
    updateStaff: (id: string, payload: { role?: UserRole; is_active?: boolean }) =>
      request<{ ok: boolean }>(`/api/admin/staff/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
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

export type UserRole = 'nurse' | 'lab' | 'pharmacy' | 'doctor' | 'billing' | 'admin' | 'super_admin';

export type PatientCategory =
  | 'Outpatient'
  | 'Corporate / HMO'
  | 'Inpatient'
  | 'Private / Family'
  | 'Walk-in';

export type AppointmentStatus =
  | 'Booked'
  | 'Approved'
  | 'Checked In'
  | 'Waiting'
  | 'In Consultation'
  | 'Completed'
  | 'Cancelled'
  | 'Rescheduled';

export type LabStatus =
  | 'Pending'
  | 'Sample Collected'
  | 'Processing'
  | 'Completed'
  | 'Reviewed';

export type PrescriptionStatus =
  | 'Pending'
  | 'Available'
  | 'Partially Dispensed'
  | 'Dispensed'
  | 'Unavailable';

export type PriorityLevel = 'Normal' | 'Urgent' | 'Emergency';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  gender: 'Male' | 'Female' | 'Other' | null;
  date_of_birth: string | null;
  address: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description: string | null;
  location: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PatientRecord {
  id: string;
  profile_id: string | null;
  hospital_number: string;
  member_id: string | null;
  patient_category: PatientCategory;
  clinic_unit: string | null;
  blood_group: string | null;
  genotype: string | null;
  allergies: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  is_walk_in: boolean;
  is_active: boolean;
  full_name: string;
  email: string | null;
  phone: string | null;
  gender: 'Male' | 'Female' | 'Other' | null;
  date_of_birth: string | null;
  address: string | null;
  created_at: string;
  updated_at: string;
}

export interface DoctorRecord {
  id: string;
  profile_id: string;
  department_id: string;
  department_name?: string;
  staff_code: string;
  specialization: string;
  license_number: string | null;
  consultation_room: string | null;
  is_available: boolean;
  full_name: string;
  email: string;
  phone: string | null;
  created_at: string;
  updated_at: string;
}

export interface Appointment {
  id: string;
  appointment_code: string;
  patient_id: string;
  patient_name?: string;
  patient_hospital_number?: string;
  patient_category?: string;
  department_id: string;
  department_name?: string;
  doctor_id: string | null;
  doctor_name?: string | null;
  consultation_category: string;
  appointment_date: string;
  appointment_time: string;
  reason: string;
  status: AppointmentStatus;
  queue_number: number | null;
  checked_in_at: string | null;
  checked_in_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PatientVital {
  id: string;
  appointment_id: string;
  patient_id: string;
  patient_name?: string;
  recorded_by: string;
  recorded_by_name?: string;
  temperature_c: number | null;
  blood_pressure: string | null;
  pulse_bpm: number | null;
  respiratory_rate: number | null;
  spo2_percent: number | null;
  weight_kg: number | null;
  height_cm: number | null;
  triage_notes: string | null;
  priority: PriorityLevel;
  created_at: string;
  updated_at: string;
}

export interface Consultation {
  id: string;
  appointment_id: string;
  appointment_code?: string;
  patient_id: string;
  patient_name?: string;
  patient_hospital_number?: string;
  doctor_id: string;
  doctor_name?: string;
  chief_complaint: string;
  clinical_observations: string;
  diagnosis: string;
  treatment_plan: string | null;
  follow_up_date: string | null;
  follow_up_notes: string | null;
  status: 'In Progress' | 'Awaiting Lab' | 'Completed';
  created_at: string;
  updated_at: string;
}

export interface LaboratoryResult {
  id: string;
  lab_request_id: string;
  recorded_by: string;
  recorded_by_name?: string;
  findings: string;
  numeric_value: string | null;
  reference_range: string | null;
  interpretation: 'Normal' | 'Abnormal' | 'Critical';
  scientist_remarks: string | null;
  reviewed_by_doctor: boolean;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LaboratoryRequest {
  id: string;
  request_code: string;
  consultation_id: string;
  patient_id: string;
  patient_name?: string;
  patient_hospital_number?: string;
  doctor_id: string;
  doctor_name?: string;
  test_name: string;
  test_category: string;
  clinical_notes: string | null;
  urgency: 'Routine' | 'Urgent' | 'Stat';
  status: LabStatus;
  assigned_lab_staff: string | null;
  result?: LaboratoryResult | null;
  created_at: string;
  updated_at: string;
}

export interface Medication {
  id: string;
  sku: string;
  name: string;
  generic_name: string;
  category: string;
  dosage_form: string;
  strength: string;
  stock_quantity: number;
  reorder_level: number;
  unit_label: string;
  expiry_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface PrescriptionItem {
  id: string;
  prescription_id: string;
  medication_id: string | null;
  medication_name: string;
  dosage: string;
  frequency: string;
  duration: string;
  quantity_prescribed: number;
  quantity_dispensed: number;
  availability_status: 'Pending' | 'Available' | 'Dispensed' | 'Unavailable';
  instructions: string | null;
  created_at: string;
  updated_at: string;
}

export interface PharmacyDispensing {
  id: string;
  prescription_id: string;
  dispensed_by: string;
  dispensed_by_name?: string;
  dispensed_notes: string | null;
  dispensed_at: string;
  created_at: string;
}

export interface Prescription {
  id: string;
  prescription_code: string;
  consultation_id: string;
  patient_id: string;
  patient_name?: string;
  patient_hospital_number?: string;
  doctor_id: string;
  doctor_name?: string;
  status: PrescriptionStatus;
  pharmacist_notes: string | null;
  items: PrescriptionItem[];
  dispensing_records?: PharmacyDispensing[];
  created_at: string;
  updated_at: string;
}

export interface AppNotification {
  id: string;
  recipient_user_id: string | null;
  recipient_role: UserRole | null;
  title: string;
  message: string;
  category: string;
  reference_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ActivityLog {
  id: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: string | null;
  created_at: string;
}

export interface SystemSettings {
  id: string;
  hospital_name: string;
  institution_name: string;
  clinic_address?: string;
  registration_number?: string;
  currency_symbol?: string;
  currency_code?: string;
  logo_data_url?: string | null;
  emergency_phone?: string;
  clinic_hours: string;
  announcement?: string;
  max_daily_appointments: number;
  allow_patient_cancellations: boolean;
  appointment_slot_minutes: number;
  updated_at: string;
}

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  gender: 'Male' | 'Female' | 'Other' | null;
  date_of_birth: string | null;
  address: string | null;
  role: UserRole;
  is_active: boolean;
  doctor?: DoctorRecord | null;
}

export interface StaffAccountSummary {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  login_username?: string | null;
  department_id?: string | null;
  department_name?: string | null;
  specialization?: string | null;
  staff_code?: string | null;
  consultation_room?: string | null;
  created_at: string;
}

export interface ManagedPatientSummary {
  patient_id: string;
  hospital_number: string;
  member_id: string | null;
  patient_category: PatientCategory;
  clinic_unit: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  gender?: 'Male' | 'Female' | 'Other' | null;
  date_of_birth?: string | null;
  address?: string | null;
  blood_group: string | null;
  genotype: string | null;
  allergies?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  is_active: boolean;
  is_walk_in: boolean;
  created_at: string;
  updated_at?: string;
}

export interface PatientDetailRecord extends ManagedPatientSummary {
  clinical_summary: {
    appointments_count: number;
    vitals_count: number;
    consultations_count: number;
    lab_requests_count: number;
    prescriptions_count: number;
  };
  recent_appointments: Array<{
    id: string;
    appointment_code: string;
    consultation_category: string;
    appointment_date: string;
    appointment_time: string;
    status: AppointmentStatus;
  }>;
  recent_consultations: Array<{
    id: string;
    diagnosis: string;
    status: string;
    created_at: string;
  }>;
  recent_prescriptions: Array<{
    id: string;
    prescription_code: string;
    status: PrescriptionStatus;
    created_at: string;
  }>;
}

export interface CreatePatientPayload {
  full_name: string;
  phone: string;
  email?: string;
  patient_category: PatientCategory;
  member_id?: string;
  clinic_unit: string;
  gender?: 'Male' | 'Female' | 'Other' | '';
  date_of_birth?: string;
  address?: string;
  blood_group?: string;
  genotype?: string;
  allergies?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
}

export interface UpdatePatientPayload {
  patient_id: string;
  full_name: string;
  phone: string;
  email?: string | null;
  patient_category: PatientCategory;
  member_id?: string | null;
  clinic_unit: string;
  gender?: 'Male' | 'Female' | 'Other' | '' | null;
  date_of_birth?: string | null;
  address?: string | null;
  blood_group?: string | null;
  genotype?: string | null;
  allergies?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
}

export interface BulkPatientImportInputRow {
  row_number: number;
  full_name: string;
  phone: string;
  email?: string;
  patient_category?: string;
  member_id?: string;
  clinic_unit?: string;
  gender?: string;
  date_of_birth?: string;
  address?: string;
  blood_group?: string;
  genotype?: string;
  allergies?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
}

export interface BulkPatientPreviewRow {
  row_number: number;
  status: 'valid' | 'duplicate' | 'invalid';
  errors: string[];
  normalized: {
    full_name: string;
    phone: string;
    email: string | null;
    patient_category: PatientCategory;
    member_id: string | null;
    clinic_unit: string;
    gender: 'Male' | 'Female' | 'Other' | null;
    date_of_birth: string | null;
    address: string | null;
    blood_group: string;
    genotype: string;
    allergies: string;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
  };
}

export interface BulkPatientImportRowResult {
  row_number: number;
  full_name: string;
  phone: string;
  member_id: string | null;
  clinic_unit: string;
  status: 'created' | 'skipped_duplicate' | 'failed';
  message: string;
  hospital_number?: string;
}

export interface BulkPatientImportSummary {
  total: number;
  created: number;
  skipped_duplicate: number;
  failed: number;
  results: BulkPatientImportRowResult[];
}

export interface AdminOverviewStats {
  total_patients: number;
  active_patients: number;
  archived_patients: number;
  hmo_patients: number;
  total_staff: number;
  total_appointments: number;
  todays_appointments: number;
  pending_labs: number;
  pending_prescriptions: number;
  low_stock_medications: number;
  total_revenue?: number;
  outstanding_balance?: number;
  active_admissions?: number;
  available_beds?: number;
  pending_auto_bills?: number;
}

export type InvoiceStatus = 'Unpaid' | 'Partially Paid' | 'Paid' | 'Voided';

export type InvoiceItemCategory =
  | 'Consultation'
  | 'Laboratory'
  | 'Pharmacy'
  | 'Procedure'
  | 'Ward / Bed'
  | 'Other';

export type PaymentMethod = 'Cash' | 'POS / Card' | 'Bank Transfer' | 'HMO Claim';

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  category: InvoiceItemCategory;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface PaymentRecord {
  id: string;
  receipt_number: string;
  invoice_id: string;
  invoice_number?: string;
  patient_id: string;
  patient_name?: string;
  patient_hospital_number?: string;
  amount: number;
  payment_method: PaymentMethod;
  reference_code: string | null;
  notes: string | null;
  received_by: string;
  received_by_name?: string;
  paid_at: string;
}

export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  patient_id: string;
  patient_name?: string;
  patient_hospital_number?: string;
  patient_category?: PatientCategory;
  patient_member_id?: string | null;
  appointment_id: string | null;
  billing_type: 'Self-Pay' | 'Corporate / HMO';
  hmo_provider: string | null;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  status: InvoiceStatus;
  notes: string | null;
  created_by: string;
  created_by_name?: string;
  items: InvoiceItem[];
  payments: PaymentRecord[];
  created_at: string;
  updated_at: string;
}

export interface BillingSummary {
  todays_collections: number;
  total_collected: number;
  outstanding_balance: number;
  hmo_receivables: number;
  paid_count: number;
  unpaid_count: number;
  partial_count: number;
  by_method: Array<{ method: PaymentMethod; total: number; count: number }>;
}

export interface SetupStatusResponse {
  needs_setup: boolean;
  database_connected: boolean;
  engine: string;
  hospital_name: string;
  super_admin_configured: boolean;
  departments_count: number;
}

export interface ServiceTariff {
  id: string;
  code: string;
  name: string;
  category: InvoiceItemCategory;
  unit_price: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type PendingChargeSource = 'Laboratory' | 'Pharmacy' | 'Ward / Bed' | 'Consultation' | 'Manual';
export type PendingChargeStatus = 'Pending' | 'Billed' | 'Waived';

export interface PendingBillingCharge {
  id: string;
  patient_id: string;
  patient_name?: string;
  patient_hospital_number?: string;
  patient_category?: PatientCategory;
  appointment_id: string | null;
  source_type: PendingChargeSource;
  source_reference_id: string | null;
  tariff_id: string | null;
  category: InvoiceItemCategory;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  status: PendingChargeStatus;
  invoice_id: string | null;
  created_by: string | null;
  created_by_name?: string | null;
  created_at: string;
}

export type WardType = 'General' | 'Maternity' | 'Private' | 'Pediatric' | 'Observation';
export type BedStatus = 'Available' | 'Occupied' | 'Maintenance';
export type AdmissionStatus = 'Admitted' | 'Discharged';
export type WardRoundNoteType = 'Nursing Round' | 'Doctor Round' | 'Medication Given' | 'Vitals Check';

export interface WardBed {
  id: string;
  ward_id: string;
  bed_number: string;
  status: BedStatus;
  current_admission_id: string | null;
  updated_at: string;
  current_admission?: WardAdmission | null;
}

export interface WardRecord {
  id: string;
  name: string;
  code: string;
  ward_type: WardType;
  daily_rate: number;
  is_active: boolean;
  beds: WardBed[];
  created_at: string;
  updated_at: string;
}

export interface WardRoundNote {
  id: string;
  admission_id: string;
  recorded_by: string;
  recorded_by_name: string;
  note_type: WardRoundNoteType;
  clinical_note: string;
  created_at: string;
}

export interface WardAdmission {
  id: string;
  admission_code: string;
  patient_id: string;
  patient_name?: string;
  patient_hospital_number?: string;
  patient_category?: PatientCategory;
  ward_id: string;
  ward_name?: string;
  bed_id: string;
  bed_number?: string;
  admitting_doctor_id: string | null;
  admitting_doctor_name?: string | null;
  admitting_diagnosis: string;
  daily_rate: number;
  status: AdmissionStatus;
  admitted_at: string;
  discharged_at: string | null;
  discharge_summary: string | null;
  admitted_by: string;
  admitted_by_name?: string;
  discharged_by: string | null;
  days_admitted?: number;
  estimated_bed_charge?: number;
  rounds?: WardRoundNote[];
  created_at: string;
  updated_at: string;
}

export interface WardsOverviewResponse {
  wards: WardRecord[];
  admissions: WardAdmission[];
  stats: {
    total_beds: number;
    occupied_beds: number;
    available_beds: number;
    maintenance_beds: number;
    active_admissions: number;
  };
}

export interface CashierShiftRow {
  cashier_id: string;
  cashier_name: string;
  receipt_count: number;
  cash_total: number;
  pos_total: number;
  transfer_total: number;
  hmo_total: number;
  grand_total: number;
}

export interface ShiftClosingReport {
  report_date: string;
  total_receipts: number;
  cash_total: number;
  pos_total: number;
  transfer_total: number;
  hmo_total: number;
  grand_total: number;
  cashiers: CashierShiftRow[];
  receipts: PaymentRecord[];
}

export interface ClinicBackupSnapshot {
  exported_at: string;
  schema_version: string;
  hospital_name: string;
  exported_by: string;
  counts: Record<string, number>;
  data: Record<string, unknown>;
}

export interface PatientMedicalFolder {
  patient: PatientRecord;
  appointments: Appointment[];
  vitals: PatientVital[];
  consultations: Consultation[];
  lab_requests: LaboratoryRequest[];
  prescriptions: Prescription[];
  admissions: WardAdmission[];
  invoices: InvoiceRecord[];
}

export interface HmoProviderSummary {
  provider_name: string;
  invoice_count: number;
  unpaid_count: number;
  settled_count: number;
  total_billed: number;
  total_settled: number;
  outstanding_balance: number;
}

export interface HmoClaimsReport {
  from_date: string | null;
  to_date: string | null;
  provider_filter: string | null;
  total_billed: number;
  total_settled: number;
  outstanding_balance: number;
  invoice_count: number;
  providers: HmoProviderSummary[];
  invoices: InvoiceRecord[];
}

export type StockAdjustmentType =
  | 'Restock'
  | 'Expired Disposal'
  | 'Damaged'
  | 'Audit Correction';

export interface PharmacyStockAdjustment {
  id: string;
  medication_id: string;
  medication_name?: string;
  medication_sku?: string;
  adjustment_type: StockAdjustmentType;
  quantity_delta: number;
  previous_stock: number;
  new_stock: number;
  batch_number: string | null;
  expiry_date: string | null;
  reason: string;
  recorded_by: string;
  recorded_by_name?: string;
  created_at: string;
}


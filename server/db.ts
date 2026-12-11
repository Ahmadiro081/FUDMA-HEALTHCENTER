import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActivityLog,
  AppNotification,
  Appointment,
  Consultation,
  Department,
  DoctorRecord,
  InvoiceItem,
  InvoiceStatus,
  LaboratoryRequest,
  LaboratoryResult,
  Medication,
  PatientCategory,
  PatientRecord,
  PatientVital,
  PaymentRecord,
  PendingBillingCharge,
  PharmacyDispensing,
  PharmacyStockAdjustment,
  Prescription,
  PrescriptionItem,
  Profile,
  ServiceTariff,
  SystemSettings,
  UserRole,
  WardAdmission,
  WardBed,
  WardRecord,
  WardRoundNote,
} from '../src/types/hospital.ts';

export interface StoredUser extends Profile {
  password_hash: string;
  role: UserRole;
  token_version?: number;
}

export interface StoredDoctor {
  id: string;
  profile_id: string;
  department_id: string;
  staff_code: string;
  specialization: string;
  license_number: string | null;
  consultation_room: string | null;
  is_available: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoredPatient {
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

export interface StoredPrescription {
  id: string;
  prescription_code: string;
  consultation_id: string;
  patient_id: string;
  doctor_id: string;
  status: Prescription['status'];
  pharmacist_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PrivilegedAccountEntry {
  id: string;
  user_id: string;
  login_username: string;
  role: 'super_admin';
  account_type: string;
  is_immutable: boolean;
  created_at: string;
}

export interface StoredInvoice {
  id: string;
  invoice_number: string;
  patient_id: string;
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
  created_at: string;
  updated_at: string;
}

export interface StoredWard extends Omit<WardRecord, 'beds'> {}

export interface StoredWardBed extends Omit<WardBed, 'current_admission'> {}

export interface StoredWardAdmission
  extends Omit<
    WardAdmission,
    | 'patient_name'
    | 'patient_hospital_number'
    | 'patient_category'
    | 'ward_name'
    | 'bed_number'
    | 'admitting_doctor_name'
    | 'admitted_by_name'
    | 'days_admitted'
    | 'estimated_bed_charge'
    | 'rounds'
  > {}

export interface DatabaseState {
  users: StoredUser[];
  departments: Department[];
  patients: StoredPatient[];
  doctors: StoredDoctor[];
  appointments: Appointment[];
  vitals: PatientVital[];
  consultations: Consultation[];
  laboratory_requests: LaboratoryRequest[];
  laboratory_results: LaboratoryResult[];
  medications: Medication[];
  prescriptions: StoredPrescription[];
  prescription_items: PrescriptionItem[];
  pharmacy_dispensing: PharmacyDispensing[];
  pharmacy_stock_adjustments: PharmacyStockAdjustment[];
  invoices: StoredInvoice[];
  invoice_items: InvoiceItem[];
  payments: PaymentRecord[];
  service_tariffs: ServiceTariff[];
  billing_charge_queue: PendingBillingCharge[];
  wards: StoredWard[];
  beds: StoredWardBed[];
  admissions: StoredWardAdmission[];
  ward_rounds: WardRoundNote[];
  notifications: AppNotification[];
  activity_logs: ActivityLog[];
  system_settings: SystemSettings;
  privileged_accounts: PrivilegedAccountEntry[];
}

export function normalizeCode(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'medcore_clinic.json');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

function isoNow(): string {
  return new Date().toISOString();
}

function todayDateStr(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function createInitialSeed(): DatabaseState {
  const now = isoNow();
  const isProd = process.env.NODE_ENV === 'production';
  const today = todayDateStr(0);
  const tomorrow = todayDateStr(1);
  const yesterday = todayDateStr(-1);

  const deptOpdId = 'd1000000-0000-4000-8000-000000000001';
  const deptNursId = 'd1000000-0000-4000-8000-000000000002';
  const deptLabsId = 'd1000000-0000-4000-8000-000000000003';
  const deptPharId = 'd1000000-0000-4000-8000-000000000004';
  const deptMedId = 'd1000000-0000-4000-8000-000000000005';
  const deptMchId = 'd1000000-0000-4000-8000-000000000006';

  const departments: Department[] = [
    {
      id: deptOpdId,
      name: 'General Outpatient (OPD)',
      code: 'OPD',
      description: 'Primary private clinic consultations, acute care visits, and family medicine reviews.',
      location: 'Ground Floor, Wing A',
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: deptNursId,
      name: 'Nursing & Reception Triage',
      code: 'NURS',
      description: 'Front-desk check-in, vital signs assessment, and clinical doctor queue allocation.',
      location: 'Main Reception Hall',
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: deptLabsId,
      name: 'Medical Diagnostics Lab',
      code: 'LAB',
      description: 'Hematology, clinical chemistry, malaria parasitology, and microbiology testing.',
      location: 'First Floor, Diagnostic Wing',
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: deptPharId,
      name: 'Clinic Pharmacy & Dispensary',
      code: 'PHARM',
      description: 'Prescription verification, controlled dispensing, and live medication stock control.',
      location: 'Ground Floor, Wing C',
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: deptMedId,
      name: 'Internal Medicine',
      code: 'MED',
      description: 'Chronic care management for hypertension, diabetes, cardiology, and preventive wellness.',
      location: 'First Floor, Wing B',
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: deptMchId,
      name: 'Maternal & Child Health',
      code: 'MCH',
      description: 'Antenatal care, pediatric consultations, immunization, and postnatal reviews.',
      location: 'Second Floor, East Wing',
      is_active: true,
      created_at: now,
      updated_at: now,
    },
  ];

  const system_settings: SystemSettings = {
    id: 'set10000-0000-4000-8000-000000000001',
    hospital_name: 'MedCore Private Clinic',
    institution_name: 'MedCore Clinic Management Suite',
    clinic_address: '14 Unity Crescent, Victoria Island, Lagos',
    registration_number: 'RC-482910 · HEFAMAA-0912',
    currency_symbol: '₦',
    currency_code: 'NGN',
    logo_data_url: null,
    emergency_phone: '+234 800 555 0199',
    clinic_hours: '08:00 - 20:00 (24/7 Urgent Care & Triage)',
    announcement: 'Digital outpatient triage, laboratory reporting, pharmacy stock control, and cashier billing are active.',
    max_daily_appointments: 150,
    allow_patient_cancellations: true,
    appointment_slot_minutes: 30,
    updated_at: now,
  };

  if (isProd) {
    const prodUsers: StoredUser[] = [];
    const initAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
    const initAdminPassword = process.env.INITIAL_ADMIN_PASSWORD;
    if (initAdminEmail && initAdminPassword && initAdminPassword.length >= 12) {
      prodUsers.push({
        id: crypto.randomUUID(),
        full_name: process.env.INITIAL_ADMIN_NAME?.trim() || 'Clinic Administrator',
        email: initAdminEmail,
        phone: null,
        gender: null,
        date_of_birth: null,
        address: 'Clinic Administration Suite',
        is_active: true,
        role: 'super_admin',
        password_hash: hashPassword(initAdminPassword),
        created_at: now,
        updated_at: now,
      });
    }
    return {
      users: prodUsers,
      departments,
      patients: [],
      doctors: [],
      appointments: [],
      vitals: [],
      consultations: [],
      laboratory_requests: [],
      laboratory_results: [],
      medications: [],
      prescriptions: [],
      prescription_items: [],
      pharmacy_dispensing: [],
      pharmacy_stock_adjustments: [],
      invoices: [],
      invoice_items: [],
      payments: [],
      service_tariffs: [],
      billing_charge_queue: [],
      wards: [],
      beds: [],
      admissions: [],
      ward_rounds: [],
      notifications: [],
      activity_logs: [],
      system_settings,
      privileged_accounts: [],
    };
  }

  const defaultPassHash = hashPassword('MedCore@2026');

  const uAdminId = 'u1000000-0000-4000-8000-000000000001';
  const uDoc1Id = 'u1000000-0000-4000-8000-000000000002';
  const uDoc2Id = 'u1000000-0000-4000-8000-000000000003';
  const uNurseId = 'u1000000-0000-4000-8000-000000000004';
  const uLabId = 'u1000000-0000-4000-8000-000000000005';
  const uPharmId = 'u1000000-0000-4000-8000-000000000006';
  const uBillingId = 'u1000000-0000-4000-8000-000000000007';

  const users: StoredUser[] = [
    {
      id: uAdminId,
      full_name: 'Dr. Ibrahim Dikko',
      email: 'admin@medcorehms.com',
      phone: '+234 803 410 1100',
      gender: 'Male',
      date_of_birth: '1978-04-12',
      address: 'Admin Wing, MedCore Private Clinic',
      is_active: true,
      role: 'super_admin',
      password_hash: defaultPassHash,
      created_at: now,
      updated_at: now,
    },
    {
      id: uDoc1Id,
      full_name: 'Dr. Amina Bello-Sani',
      email: 'doctor@medcorehms.com',
      phone: '+234 806 221 4401',
      gender: 'Female',
      date_of_birth: '1984-09-18',
      address: 'Consulting Suite 1, MedCore Private Clinic',
      is_active: true,
      role: 'doctor',
      password_hash: defaultPassHash,
      created_at: now,
      updated_at: now,
    },
    {
      id: uDoc2Id,
      full_name: 'Dr. Musa Abdullahi',
      email: 'dr.musa@medcorehms.com',
      phone: '+234 805 712 8890',
      gender: 'Male',
      date_of_birth: '1981-02-07',
      address: 'Consulting Suite 2, MedCore Private Clinic',
      is_active: true,
      role: 'doctor',
      password_hash: defaultPassHash,
      created_at: now,
      updated_at: now,
    },
    {
      id: uNurseId,
      full_name: 'Nurse Zainab Lawal',
      email: 'nurse@medcorehms.com',
      phone: '+234 803 998 3104',
      gender: 'Female',
      date_of_birth: '1989-11-23',
      address: 'Triage Station, Main Outpatient Hall',
      is_active: true,
      role: 'nurse',
      password_hash: defaultPassHash,
      created_at: now,
      updated_at: now,
    },
    {
      id: uLabId,
      full_name: 'MLS Yusuf Garba',
      email: 'lab@medcorehms.com',
      phone: '+234 802 554 7721',
      gender: 'Male',
      date_of_birth: '1987-06-15',
      address: 'Diagnostics Wing, First Floor',
      is_active: true,
      role: 'lab',
      password_hash: defaultPassHash,
      created_at: now,
      updated_at: now,
    },
    {
      id: uPharmId,
      full_name: 'Pharm. Fatima Kabir',
      email: 'pharmacy@medcorehms.com',
      phone: '+234 809 332 6180',
      gender: 'Female',
      date_of_birth: '1990-01-30',
      address: 'Dispensary Wing, Ground Floor',
      is_active: true,
      role: 'pharmacy',
      password_hash: defaultPassHash,
      created_at: now,
      updated_at: now,
    },
    {
      id: uBillingId,
      full_name: 'Aisha Suleiman',
      email: 'billing@medcorehms.com',
      phone: '+234 807 411 2290',
      gender: 'Female',
      date_of_birth: '1991-07-14',
      address: 'Billing & Cashier Desk, Main Reception',
      is_active: true,
      role: 'billing',
      password_hash: defaultPassHash,
      created_at: now,
      updated_at: now,
    },
  ];

  const doc1Id = 'doc10000-0000-4000-8000-000000000001';
  const doc2Id = 'doc10000-0000-4000-8000-000000000002';

  const doctors: StoredDoctor[] = [
    {
      id: doc1Id,
      profile_id: uDoc1Id,
      department_id: deptOpdId,
      staff_code: 'MC-MD-001',
      specialization: 'Family & General Medicine',
      license_number: 'MDCN/R/44812',
      consultation_room: 'Consult Suite 1',
      is_available: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: doc2Id,
      profile_id: uDoc2Id,
      department_id: deptMedId,
      staff_code: 'MC-MD-002',
      specialization: 'Internal Medicine & Cardiology',
      license_number: 'MDCN/R/39105',
      consultation_room: 'Consult Suite 2',
      is_available: true,
      created_at: now,
      updated_at: now,
    },
  ];

  const pat1Id = 'pat10000-0000-4000-8000-000000000001';
  const pat2Id = 'pat10000-0000-4000-8000-000000000002';
  const pat3Id = 'pat10000-0000-4000-8000-000000000003';
  const pat4Id = 'pat10000-0000-4000-8000-000000000004';

  const patients: StoredPatient[] = [
    {
      id: pat1Id,
      profile_id: null,
      hospital_number: 'MC-2026-0101',
      member_id: 'AXA-44812',
      patient_category: 'Corporate / HMO',
      clinic_unit: 'General Outpatient (OPD)',
      blood_group: 'O+',
      genotype: 'AA',
      allergies: 'None known',
      emergency_contact_name: 'Umar Farouk',
      emergency_contact_phone: '+234 803 111 2244',
      is_walk_in: false,
      is_active: true,
      full_name: 'Abubakar Sadiq Umar',
      email: 'abubakar.umar@example.com',
      phone: '+234 814 602 9912',
      gender: 'Male',
      date_of_birth: '1994-05-14',
      address: '14 Ahmadu Bello Way, Victoria District',
      created_at: now,
      updated_at: now,
    },
    {
      id: pat2Id,
      profile_id: null,
      hospital_number: 'MC-2026-0102',
      member_id: 'HYGEIA-90214',
      patient_category: 'Corporate / HMO',
      clinic_unit: 'Maternal & Child Health',
      blood_group: 'A+',
      genotype: 'AS',
      allergies: 'Sulfonamides',
      emergency_contact_name: 'Aliyu Danjuma',
      emergency_contact_phone: '+234 802 445 8871',
      is_walk_in: false,
      is_active: true,
      full_name: 'Hauwa Aliyu Danjuma',
      email: 'hauwa.danjuma@example.com',
      phone: '+234 816 204 5109',
      gender: 'Female',
      date_of_birth: '1992-08-21',
      address: '8 Unity Crescent, GRA',
      created_at: now,
      updated_at: now,
    },
    {
      id: pat3Id,
      profile_id: null,
      hospital_number: 'MC-2026-0103',
      member_id: null,
      patient_category: 'Private / Family',
      clinic_unit: 'Internal Medicine',
      blood_group: 'B+',
      genotype: 'AA',
      allergies: 'Penicillin mild rash',
      emergency_contact_name: 'Maryam Sani',
      emergency_contact_phone: '+234 805 667 9031',
      is_walk_in: true,
      is_active: true,
      full_name: 'Sani Mohammed Kankia',
      email: 'sani.kankia@example.com',
      phone: '+234 803 771 4208',
      gender: 'Male',
      date_of_birth: '1979-12-03',
      address: '27 Parkview Estate, Central District',
      created_at: now,
      updated_at: now,
    },
    {
      id: pat4Id,
      profile_id: null,
      hospital_number: 'MC-2026-0104',
      member_id: 'RELIANCE-33108',
      patient_category: 'Outpatient',
      clinic_unit: 'General Outpatient (OPD)',
      blood_group: 'O-',
      genotype: 'AA',
      allergies: 'None known',
      emergency_contact_name: 'Chidi Okafor',
      emergency_contact_phone: '+234 809 124 8810',
      is_walk_in: false,
      is_active: true,
      full_name: 'Ngozi Chidinma Okafor',
      email: 'ngozi.okafor@example.com',
      phone: '+234 809 124 8809',
      gender: 'Female',
      date_of_birth: '1988-03-19',
      address: '5 Palm Grove Close, Ikeja',
      created_at: now,
      updated_at: now,
    },
  ];

  const appt1Id = 'app10000-0000-4000-8000-000000000001';
  const appt2Id = 'app10000-0000-4000-8000-000000000002';
  const appt3Id = 'app10000-0000-4000-8000-000000000003';
  const appt4Id = 'app10000-0000-4000-8000-000000000004';

  const appointments: Appointment[] = [
    {
      id: appt1Id,
      appointment_code: 'APT-2026-1001',
      patient_id: pat1Id,
      department_id: deptOpdId,
      doctor_id: doc1Id,
      consultation_category: 'General Consultation',
      appointment_date: yesterday,
      appointment_time: '09:30',
      reason: 'Persistent fever, headache, and generalized body weakness for 2 days.',
      status: 'Completed',
      queue_number: 1,
      checked_in_at: now,
      checked_in_by: uNurseId,
      notes: 'Seen and discharged with prescription.',
      created_at: now,
      updated_at: now,
    },
    {
      id: appt2Id,
      appointment_code: 'APT-2026-1002',
      patient_id: pat2Id,
      department_id: deptOpdId,
      doctor_id: doc1Id,
      consultation_category: 'General Consultation',
      appointment_date: today,
      appointment_time: '10:00',
      reason: 'Sore throat, dry cough, and mild evening chills.',
      status: 'Waiting',
      queue_number: 2,
      checked_in_at: now,
      checked_in_by: uNurseId,
      notes: 'Vitals logged at Nursing Station; queued for Consult Suite 1.',
      created_at: now,
      updated_at: now,
    },
    {
      id: appt3Id,
      appointment_code: 'APT-2026-1003',
      patient_id: pat3Id,
      department_id: deptMedId,
      doctor_id: doc2Id,
      consultation_category: 'Hypertension & Chronic Review',
      appointment_date: today,
      appointment_time: '11:00',
      reason: 'Monthly blood pressure monitoring and medication refill review.',
      status: 'In Consultation',
      queue_number: 3,
      checked_in_at: now,
      checked_in_by: uNurseId,
      notes: 'Patient currently in Consult Suite 2.',
      created_at: now,
      updated_at: now,
    },
    {
      id: appt4Id,
      appointment_code: 'APT-2026-1004',
      patient_id: pat4Id,
      department_id: deptMedId,
      doctor_id: null,
      consultation_category: 'Executive Wellness Screening',
      appointment_date: tomorrow,
      appointment_time: '09:00',
      reason: 'Annual HMO preventive health check and laboratory screening.',
      status: 'Booked',
      queue_number: null,
      checked_in_at: null,
      checked_in_by: null,
      notes: null,
      created_at: now,
      updated_at: now,
    },
  ];

  const vitals: PatientVital[] = [
    {
      id: 'vit10000-0000-4000-8000-000000000001',
      appointment_id: appt1Id,
      patient_id: pat1Id,
      recorded_by: uNurseId,
      temperature_c: 38.4,
      blood_pressure: '118/76',
      pulse_bpm: 94,
      respiratory_rate: 20,
      spo2_percent: 98,
      weight_kg: 71.5,
      height_cm: 176,
      triage_notes: 'Febrile on arrival; hydrated orally.',
      priority: 'Urgent',
      created_at: now,
      updated_at: now,
    },
    {
      id: 'vit10000-0000-4000-8000-000000000002',
      appointment_id: appt2Id,
      patient_id: pat2Id,
      recorded_by: uNurseId,
      temperature_c: 37.5,
      blood_pressure: '112/72',
      pulse_bpm: 86,
      respiratory_rate: 18,
      spo2_percent: 99,
      weight_kg: 62.0,
      height_cm: 165,
      triage_notes: 'Alert and oriented; mild pharyngeal discomfort noted.',
      priority: 'Normal',
      created_at: now,
      updated_at: now,
    },
    {
      id: 'vit10000-0000-4000-8000-000000000003',
      appointment_id: appt3Id,
      patient_id: pat3Id,
      recorded_by: uNurseId,
      temperature_c: 36.7,
      blood_pressure: '138/88',
      pulse_bpm: 78,
      respiratory_rate: 16,
      spo2_percent: 98,
      weight_kg: 79.0,
      height_cm: 176,
      triage_notes: 'Routine BP check prior to physician review.',
      priority: 'Normal',
      created_at: now,
      updated_at: now,
    },
  ];

  const con1Id = 'con10000-0000-4000-8000-000000000001';
  const con2Id = 'con10000-0000-4000-8000-000000000002';

  const consultations: Consultation[] = [
    {
      id: con1Id,
      appointment_id: appt1Id,
      patient_id: pat1Id,
      doctor_id: doc1Id,
      chief_complaint: '2-day history of intermittent fever and frontal headache.',
      clinical_observations: 'Mildly febrile (38.4°C), anicteric, chest clear bilaterally, soft abdomen.',
      diagnosis: 'Uncomplicated Malaria (Confirmed)',
      treatment_plan: 'Complete 3-day Artemether/Lumefantrine course, oral hydration, antipyretic PRN.',
      follow_up_date: tomorrow,
      follow_up_notes: 'Return to Outpatient Clinic if fever persists beyond 48 hours.',
      status: 'Completed',
      created_at: now,
      updated_at: now,
    },
    {
      id: con2Id,
      appointment_id: appt3Id,
      patient_id: pat3Id,
      doctor_id: doc2Id,
      chief_complaint: 'Scheduled hypertension review and fasting lipid screening.',
      clinical_observations: 'BP 138/88 mmHg, regular heart sounds S1/S2, no pedal edema.',
      diagnosis: 'Essential Hypertension (Controlled)',
      treatment_plan: 'Continue Amlodipine 5mg OD; await fasting blood sugar & lipid panel.',
      follow_up_date: todayDateStr(30),
      follow_up_notes: 'Review lab results once submitted by Medical Diagnostics Lab.',
      status: 'Awaiting Lab',
      created_at: now,
      updated_at: now,
    },
  ];

  const labReq1Id = 'lab10000-0000-4000-8000-000000000001';
  const labReq2Id = 'lab10000-0000-4000-8000-000000000002';

  const laboratory_requests: LaboratoryRequest[] = [
    {
      id: labReq1Id,
      request_code: 'LAB-2026-0401',
      consultation_id: con1Id,
      patient_id: pat1Id,
      doctor_id: doc1Id,
      test_name: 'Malaria Parasite (MP) & PCV',
      test_category: 'Hematology / Parasitology',
      clinical_notes: 'Rule out Plasmodium falciparum parasitemia.',
      urgency: 'Urgent',
      status: 'Reviewed',
      assigned_lab_staff: uLabId,
      created_at: now,
      updated_at: now,
    },
    {
      id: labReq2Id,
      request_code: 'LAB-2026-0402',
      consultation_id: con2Id,
      patient_id: pat3Id,
      doctor_id: doc2Id,
      test_name: 'Fasting Blood Glucose & Lipid Profile',
      test_category: 'Clinical Chemistry',
      clinical_notes: 'Routine quarterly metabolic check for hypertensive outpatient.',
      urgency: 'Routine',
      status: 'Pending',
      assigned_lab_staff: null,
      created_at: now,
      updated_at: now,
    },
  ];

  const laboratory_results: LaboratoryResult[] = [
    {
      id: 'res10000-0000-4000-8000-000000000001',
      lab_request_id: labReq1Id,
      recorded_by: uLabId,
      findings: 'Malaria Parasite: Positive (++) Plasmodium falciparum. PCV: 41%.',
      numeric_value: 'PCV 41% / MP ++',
      reference_range: 'PCV 38–50% / MP Negative',
      interpretation: 'Abnormal',
      scientist_remarks: 'Thick and thin blood film examined under 100x oil immersion.',
      reviewed_by_doctor: true,
      reviewed_at: now,
      created_at: now,
      updated_at: now,
    },
  ];

  const med1Id = 'med10000-0000-4000-8000-000000000001';
  const med2Id = 'med10000-0000-4000-8000-000000000002';
  const med3Id = 'med10000-0000-4000-8000-000000000003';
  const med4Id = 'med10000-0000-4000-8000-000000000004';
  const med5Id = 'med10000-0000-4000-8000-000000000005';
  const med6Id = 'med10000-0000-4000-8000-000000000006';
  const med7Id = 'med10000-0000-4000-8000-000000000007';
  const med8Id = 'med10000-0000-4000-8000-000000000008';

  const medications: Medication[] = [
    {
      id: med1Id,
      sku: 'MED-001',
      name: 'Coartem 80/480mg',
      generic_name: 'Artemether / Lumefantrine',
      category: 'Antimalarial',
      dosage_form: 'Tablet',
      strength: '80mg / 480mg',
      stock_quantity: 145,
      reorder_level: 30,
      unit_label: 'Courses',
      expiry_date: '2027-08-30',
      created_at: now,
      updated_at: now,
    },
    {
      id: med2Id,
      sku: 'MED-002',
      name: 'Amoxil 500mg',
      generic_name: 'Amoxicillin',
      category: 'Antibiotic',
      dosage_form: 'Capsule',
      strength: '500mg',
      stock_quantity: 210,
      reorder_level: 40,
      unit_label: 'Packs',
      expiry_date: '2027-11-15',
      created_at: now,
      updated_at: now,
    },
    {
      id: med3Id,
      sku: 'MED-003',
      name: 'Paracetamol 500mg',
      generic_name: 'Acetaminophen',
      category: 'Analgesic',
      dosage_form: 'Tablet',
      strength: '500mg',
      stock_quantity: 480,
      reorder_level: 80,
      unit_label: 'Blister Packs',
      expiry_date: '2028-02-20',
      created_at: now,
      updated_at: now,
    },
    {
      id: med4Id,
      sku: 'MED-004',
      name: 'Augmentin 625mg',
      generic_name: 'Amoxicillin / Clavulanate',
      category: 'Antibiotic',
      dosage_form: 'Tablet',
      strength: '625mg',
      stock_quantity: 12,
      reorder_level: 25,
      unit_label: 'Packs',
      expiry_date: '2027-06-10',
      created_at: now,
      updated_at: now,
    },
    {
      id: med5Id,
      sku: 'MED-005',
      name: 'Amlodipine 5mg',
      generic_name: 'Amlodipine Besylate',
      category: 'Antihypertensive',
      dosage_form: 'Tablet',
      strength: '5mg',
      stock_quantity: 88,
      reorder_level: 25,
      unit_label: 'Packs',
      expiry_date: '2027-10-14',
      created_at: now,
      updated_at: now,
    },
    {
      id: med6Id,
      sku: 'MED-006',
      name: 'Omeprazole 20mg',
      generic_name: 'Omeprazole',
      category: 'Gastrointestinal',
      dosage_form: 'Capsule',
      strength: '20mg',
      stock_quantity: 120,
      reorder_level: 30,
      unit_label: 'Packs',
      expiry_date: '2027-12-01',
      created_at: now,
      updated_at: now,
    },
    {
      id: med7Id,
      sku: 'MED-007',
      name: 'Loratadine 10mg',
      generic_name: 'Loratadine',
      category: 'Antihistamine',
      dosage_form: 'Tablet',
      strength: '10mg',
      stock_quantity: 14,
      reorder_level: 20,
      unit_label: 'Packs',
      expiry_date: new Date(Date.now() + 28 * 86400000).toISOString().slice(0, 10),
      created_at: now,
      updated_at: now,
    },
    {
      id: med8Id,
      sku: 'MED-008',
      name: 'Oral Rehydration Salts (ORS)',
      generic_name: 'Glucose / Electrolytes',
      category: 'Rehydration',
      dosage_form: 'Sachet',
      strength: '20.5g',
      stock_quantity: 310,
      reorder_level: 60,
      unit_label: 'Sachets',
      expiry_date: new Date(Date.now() + 52 * 86400000).toISOString().slice(0, 10),
      created_at: now,
      updated_at: now,
    },
  ];

  const pharmacy_stock_adjustments: PharmacyStockAdjustment[] = [
    {
      id: 'adj10000-0000-4000-8000-000000000001',
      medication_id: med1Id,
      medication_name: 'Coartem 80/480mg',
      medication_sku: 'MED-001',
      adjustment_type: 'Restock',
      quantity_delta: 60,
      previous_stock: 85,
      new_stock: 145,
      batch_number: 'BN-2026-CT88',
      expiry_date: '2027-08-30',
      reason: 'Monthly distributor replenishment (Invoice #SUP-4412)',
      recorded_by: uPharmId,
      recorded_by_name: 'Pharm. Chinedu Okafor',
      created_at: now,
    },
    {
      id: 'adj10000-0000-4000-8000-000000000002',
      medication_id: med4Id,
      medication_name: 'Augmentin 625mg',
      medication_sku: 'MED-004',
      adjustment_type: 'Expired Disposal',
      quantity_delta: -6,
      previous_stock: 18,
      new_stock: 12,
      batch_number: 'BN-2024-AG19',
      expiry_date: '2026-04-30',
      reason: 'Quarantined & disposed expired blister packs during shelf audit',
      recorded_by: uPharmId,
      recorded_by_name: 'Pharm. Chinedu Okafor',
      created_at: now,
    },
  ];

  const rx1Id = 'rx100000-0000-4000-8000-000000000001';
  const rx2Id = 'rx100000-0000-4000-8000-000000000002';

  const prescriptions: StoredPrescription[] = [
    {
      id: rx1Id,
      prescription_code: 'RX-2026-0801',
      consultation_id: con1Id,
      patient_id: pat1Id,
      doctor_id: doc1Id,
      status: 'Dispensed',
      pharmacist_notes: 'Counseled patient on taking Coartem with a light meal.',
      created_at: now,
      updated_at: now,
    },
    {
      id: rx2Id,
      prescription_code: 'RX-2026-0802',
      consultation_id: con2Id,
      patient_id: pat3Id,
      doctor_id: doc2Id,
      status: 'Pending',
      pharmacist_notes: null,
      created_at: now,
      updated_at: now,
    },
  ];

  const prescription_items: PrescriptionItem[] = [
    {
      id: 'rxi10000-0000-4000-8000-000000000001',
      prescription_id: rx1Id,
      medication_id: med1Id,
      medication_name: 'Coartem 80/480mg',
      dosage: '1 tablet',
      frequency: 'Twice daily (BD)',
      duration: '3 days',
      quantity_prescribed: 1,
      quantity_dispensed: 1,
      availability_status: 'Dispensed',
      instructions: 'Take after meals.',
      created_at: now,
      updated_at: now,
    },
    {
      id: 'rxi10000-0000-4000-8000-000000000002',
      prescription_id: rx1Id,
      medication_id: med3Id,
      medication_name: 'Paracetamol 500mg',
      dosage: '1000mg (2 tabs)',
      frequency: 'Every 8 hours PRN',
      duration: '3 days',
      quantity_prescribed: 2,
      quantity_dispensed: 2,
      availability_status: 'Dispensed',
      instructions: 'For fever or headache.',
      created_at: now,
      updated_at: now,
    },
    {
      id: 'rxi10000-0000-4000-8000-000000000003',
      prescription_id: rx2Id,
      medication_id: med5Id,
      medication_name: 'Amlodipine 5mg',
      dosage: '5mg (1 tab)',
      frequency: 'Once daily (OD)',
      duration: '30 days',
      quantity_prescribed: 3,
      quantity_dispensed: 0,
      availability_status: 'Pending',
      instructions: 'Take every morning.',
      created_at: now,
      updated_at: now,
    },
  ];

  const pharmacy_dispensing: PharmacyDispensing[] = [
    {
      id: 'dsp10000-0000-4000-8000-000000000001',
      prescription_id: rx1Id,
      dispensed_by: uPharmId,
      dispensed_by_name: 'Pharm. Fatima Kabir',
      dispensed_notes: 'Full 3-day antimalarial course and paracetamol dispensed.',
      dispensed_at: now,
      created_at: now,
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'not10000-0000-4000-8000-000000000001',
      recipient_user_id: null,
      recipient_role: 'doctor',
      title: 'Patient Ready in Waiting Queue',
      message: 'Hauwa Aliyu Danjuma (APT-2026-1002, Queue #2) completed nursing triage.',
      category: 'queue',
      reference_id: appt2Id,
      is_read: false,
      created_at: now,
    },
    {
      id: 'not10000-0000-4000-8000-000000000002',
      recipient_user_id: null,
      recipient_role: 'lab',
      title: 'New Laboratory Request',
      message: 'Fasting Blood Glucose & Lipid Profile requested for Sani Mohammed Kankia (LAB-2026-0402).',
      category: 'laboratory',
      reference_id: labReq2Id,
      is_read: false,
      created_at: now,
    },
    {
      id: 'not10000-0000-4000-8000-000000000003',
      recipient_user_id: null,
      recipient_role: 'pharmacy',
      title: 'Pending Prescription Queue',
      message: 'Prescription RX-2026-0802 for Sani Mohammed Kankia is awaiting verification and dispensing.',
      category: 'pharmacy',
      reference_id: rx2Id,
      is_read: false,
      created_at: now,
    },
  ];

  const activity_logs: ActivityLog[] = [
    {
      id: 'log10000-0000-4000-8000-000000000001',
      actor_id: uNurseId,
      actor_name: 'Nurse Zainab Lawal',
      actor_role: 'nurse',
      action: 'PATIENT_CHECK_IN',
      entity_type: 'appointment',
      entity_id: 'APT-2026-1002',
      details: 'Checked in Hauwa Aliyu Danjuma and recorded triage vitals.',
      created_at: now,
    },
    {
      id: 'log10000-0000-4000-8000-000000000002',
      actor_id: uLabId,
      actor_name: 'MLS Yusuf Garba',
      actor_role: 'lab',
      action: 'LAB_RESULT_SUBMITTED',
      entity_type: 'laboratory_request',
      entity_id: 'LAB-2026-0401',
      details: 'Submitted Malaria Parasite & PCV results for Abubakar Sadiq Umar.',
      created_at: now,
    },
    {
      id: 'log10000-0000-4000-8000-000000000003',
      actor_id: uPharmId,
      actor_name: 'Pharm. Fatima Kabir',
      actor_role: 'pharmacy',
      action: 'PRESCRIPTION_DISPENSED',
      entity_type: 'prescription',
      entity_id: 'RX-2026-0801',
      details: 'Dispensed Coartem 80/480mg and Paracetamol 500mg.',
      created_at: now,
    },
  ];

  const inv1Id = 'inv10000-0000-4000-8000-000000000001';
  const inv2Id = 'inv10000-0000-4000-8000-000000000002';
  const inv3Id = 'inv10000-0000-4000-8000-000000000003';

  const invoices: StoredInvoice[] = [
    {
      id: inv1Id,
      invoice_number: 'INV-2026-1001',
      patient_id: pat1Id,
      appointment_id: appt1Id,
      billing_type: 'Self-Pay',
      hmo_provider: null,
      subtotal: 27000,
      discount_amount: 0,
      total_amount: 27000,
      amount_paid: 27000,
      balance_due: 0,
      status: 'Paid',
      notes: 'Outpatient fever visit, malaria panel, and antimalarial course settled in full.',
      created_by: uBillingId,
      created_at: now,
      updated_at: now,
    },
    {
      id: inv2Id,
      invoice_number: 'INV-2026-1002',
      patient_id: pat2Id,
      appointment_id: appt2Id,
      billing_type: 'Self-Pay',
      hmo_provider: null,
      subtotal: 21500,
      discount_amount: 1500,
      total_amount: 20000,
      amount_paid: 12000,
      balance_due: 8000,
      status: 'Partially Paid',
      notes: 'Consultation deposit paid via Bank Transfer; balance payable after lab review.',
      created_by: uBillingId,
      created_at: now,
      updated_at: now,
    },
    {
      id: inv3Id,
      invoice_number: 'INV-2026-1003',
      patient_id: pat3Id,
      appointment_id: appt3Id,
      billing_type: 'Corporate / HMO',
      hmo_provider: 'Hygeia / Corporate Retainer',
      subtotal: 43000,
      discount_amount: 0,
      total_amount: 43000,
      amount_paid: 0,
      balance_due: 43000,
      status: 'Unpaid',
      notes: 'Hypertension specialist review + fasting lipid & glucose laboratory panel.',
      created_by: uBillingId,
      created_at: now,
      updated_at: now,
    },
  ];

  const invoice_items: InvoiceItem[] = [
    {
      id: 'invi1000-0000-4000-8000-000000000001',
      invoice_id: inv1Id,
      category: 'Consultation',
      description: 'General Outpatient Physician Consultation',
      quantity: 1,
      unit_price: 15000,
      line_total: 15000,
    },
    {
      id: 'invi1000-0000-4000-8000-000000000002',
      invoice_id: inv1Id,
      category: 'Laboratory',
      description: 'Malaria Parasite (MP) & PCV Test',
      quantity: 1,
      unit_price: 6500,
      line_total: 6500,
    },
    {
      id: 'invi1000-0000-4000-8000-000000000003',
      invoice_id: inv1Id,
      category: 'Pharmacy',
      description: 'Coartem 80/480mg Course + Paracetamol 500mg',
      quantity: 1,
      unit_price: 5500,
      line_total: 5500,
    },
    {
      id: 'invi1000-0000-4000-8000-000000000004',
      invoice_id: inv2Id,
      category: 'Consultation',
      description: 'General Outpatient Physician Consultation',
      quantity: 1,
      unit_price: 15000,
      line_total: 15000,
    },
    {
      id: 'invi1000-0000-4000-8000-000000000005',
      invoice_id: inv2Id,
      category: 'Procedure',
      description: 'Nursing Triage & Nebulization Care',
      quantity: 1,
      unit_price: 6500,
      line_total: 6500,
    },
    {
      id: 'invi1000-0000-4000-8000-000000000006',
      invoice_id: inv3Id,
      category: 'Consultation',
      description: 'Internal Medicine Specialist Consultation',
      quantity: 1,
      unit_price: 25000,
      line_total: 25000,
    },
    {
      id: 'invi1000-0000-4000-8000-000000000007',
      invoice_id: inv3Id,
      category: 'Laboratory',
      description: 'Fasting Blood Glucose & Lipid Profile',
      quantity: 1,
      unit_price: 18000,
      line_total: 18000,
    },
  ];

  const payments: PaymentRecord[] = [
    {
      id: 'pay10000-0000-4000-8000-000000000001',
      receipt_number: 'RCT-2026-1001',
      invoice_id: inv1Id,
      patient_id: pat1Id,
      amount: 27000,
      payment_method: 'POS / Card',
      reference_code: 'POS-882410',
      notes: 'Paid in full at main reception POS terminal.',
      received_by: uBillingId,
      received_by_name: 'Aisha Suleiman',
      paid_at: now,
    },
    {
      id: 'pay10000-0000-4000-8000-000000000002',
      receipt_number: 'RCT-2026-1002',
      invoice_id: inv2Id,
      patient_id: pat2Id,
      amount: 12000,
      payment_method: 'Bank Transfer',
      reference_code: 'TRF-449012',
      notes: 'Initial deposit confirmed.',
      received_by: uBillingId,
      received_by_name: 'Aisha Suleiman',
      paid_at: now,
    },
  ];

  const service_tariffs: ServiceTariff[] = [
    {
      id: 'trf10000-0000-4000-8000-000000000001',
      code: 'CONS-GEN',
      name: 'General Outpatient Consultation',
      category: 'Consultation',
      unit_price: 15000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'trf10000-0000-4000-8000-000000000002',
      code: 'CONS-SPEC',
      name: 'Consultant Specialist Review',
      category: 'Consultation',
      unit_price: 25000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'trf10000-0000-4000-8000-000000000003',
      code: 'LAB-MP',
      name: 'Malaria Parasite (MP) & PCV',
      category: 'Laboratory',
      unit_price: 6500,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'trf10000-0000-4000-8000-000000000004',
      code: 'LAB-FBC',
      name: 'Automated Full Blood Count (FBC)',
      category: 'Laboratory',
      unit_price: 9000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'trf10000-0000-4000-8000-000000000005',
      code: 'LAB-LIPID',
      name: 'Fasting Blood Glucose & Lipid Profile',
      category: 'Laboratory',
      unit_price: 18000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'trf10000-0000-4000-8000-000000000006',
      code: 'LAB-URINE',
      name: 'Urinalysis & Microscopy',
      category: 'Laboratory',
      unit_price: 4500,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'trf10000-0000-4000-8000-000000000007',
      code: 'PROC-DRESS',
      name: 'Nursing Triage, Nebulization & Wound Dressing',
      category: 'Procedure',
      unit_price: 5000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'trf10000-0000-4000-8000-000000000008',
      code: 'PHARM-STD',
      name: 'Standard Clinic Medication Pack',
      category: 'Pharmacy',
      unit_price: 3500,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'trf10000-0000-4000-8000-000000000009',
      code: 'WARD-GEN',
      name: 'General Inpatient Bed Charge (Per Day)',
      category: 'Ward / Bed',
      unit_price: 18000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
  ];

  const billing_charge_queue: PendingBillingCharge[] = [
    {
      id: 'chg10000-0000-4000-8000-000000000001',
      patient_id: pat3Id,
      appointment_id: appt3Id,
      source_type: 'Laboratory',
      source_reference_id: labReq2Id,
      tariff_id: 'trf10000-0000-4000-8000-000000000005',
      category: 'Laboratory',
      description: 'Lab Order LAB-2026-0402: Fasting Blood Glucose & Lipid Profile',
      quantity: 1,
      unit_price: 18000,
      line_total: 18000,
      status: 'Pending',
      invoice_id: null,
      created_by: uDoc2Id,
      created_at: now,
    },
    {
      id: 'chg10000-0000-4000-8000-000000000002',
      patient_id: pat2Id,
      appointment_id: appt2Id,
      source_type: 'Consultation',
      source_reference_id: appt2Id,
      tariff_id: 'trf10000-0000-4000-8000-000000000007',
      category: 'Procedure',
      description: 'Nursing Triage, Nebulization & Wound Dressing',
      quantity: 1,
      unit_price: 5000,
      line_total: 5000,
      status: 'Pending',
      invoice_id: null,
      created_by: uNurseId,
      created_at: now,
    },
  ];

  const wardMaleId = 'wrd10000-0000-4000-8000-000000000001';
  const wardMatId = 'wrd10000-0000-4000-8000-000000000002';
  const wardExecId = 'wrd10000-0000-4000-8000-000000000003';
  const wardObsId = 'wrd10000-0000-4000-8000-000000000004';

  const wards: StoredWard[] = [
    {
      id: wardMaleId,
      name: 'General Male Ward',
      code: 'GMW',
      ward_type: 'General',
      daily_rate: 18000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: wardMatId,
      name: 'Female & Maternity Ward',
      code: 'FMW',
      ward_type: 'Maternity',
      daily_rate: 22000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: wardExecId,
      name: 'Private Executive Suite',
      code: 'EXEC',
      ward_type: 'Private',
      daily_rate: 45000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: wardObsId,
      name: 'Emergency Observation Bay',
      code: 'OBS',
      ward_type: 'Observation',
      daily_rate: 12000,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
  ];

  const adm1Id = 'adm10000-0000-4000-8000-000000000001';
  const adm2Id = 'adm10000-0000-4000-8000-000000000002';
  const bedGmw1Id = 'bed10000-0000-4000-8000-000000000001';
  const bedFmw1Id = 'bed10000-0000-4000-8000-000000000005';

  const beds: StoredWardBed[] = [
    { id: bedGmw1Id, ward_id: wardMaleId, bed_number: 'GMW-01', status: 'Occupied', current_admission_id: adm1Id, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000002', ward_id: wardMaleId, bed_number: 'GMW-02', status: 'Available', current_admission_id: null, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000003', ward_id: wardMaleId, bed_number: 'GMW-03', status: 'Available', current_admission_id: null, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000004', ward_id: wardMaleId, bed_number: 'GMW-04', status: 'Maintenance', current_admission_id: null, updated_at: now },
    { id: bedFmw1Id, ward_id: wardMatId, bed_number: 'FMW-01', status: 'Occupied', current_admission_id: adm2Id, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000006', ward_id: wardMatId, bed_number: 'FMW-02', status: 'Available', current_admission_id: null, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000007', ward_id: wardMatId, bed_number: 'FMW-03', status: 'Available', current_admission_id: null, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000008', ward_id: wardExecId, bed_number: 'EXEC-01', status: 'Available', current_admission_id: null, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000009', ward_id: wardExecId, bed_number: 'EXEC-02', status: 'Available', current_admission_id: null, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000010', ward_id: wardObsId, bed_number: 'OBS-01', status: 'Available', current_admission_id: null, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000011', ward_id: wardObsId, bed_number: 'OBS-02', status: 'Available', current_admission_id: null, updated_at: now },
    { id: 'bed10000-0000-4000-8000-000000000012', ward_id: wardObsId, bed_number: 'OBS-03', status: 'Available', current_admission_id: null, updated_at: now },
  ];

  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();

  const admissions: StoredWardAdmission[] = [
    {
      id: adm1Id,
      admission_code: 'ADM-2026-1001',
      patient_id: pat1Id,
      ward_id: wardMaleId,
      bed_id: bedGmw1Id,
      admitting_doctor_id: doc1Id,
      admitting_diagnosis: 'Severe Febrile Malaria — IV Hydration & Monitoring',
      daily_rate: 18000,
      status: 'Admitted',
      admitted_at: twoDaysAgo,
      discharged_at: null,
      discharge_summary: null,
      admitted_by: uNurseId,
      discharged_by: null,
      created_at: twoDaysAgo,
      updated_at: now,
    },
    {
      id: adm2Id,
      admission_code: 'ADM-2026-1002',
      patient_id: pat4Id,
      ward_id: wardMatId,
      bed_id: bedFmw1Id,
      admitting_doctor_id: doc2Id,
      admitting_diagnosis: 'Antenatal Blood Pressure Observation (32 Weeks)',
      daily_rate: 22000,
      status: 'Admitted',
      admitted_at: oneDayAgo,
      discharged_at: null,
      discharge_summary: null,
      admitted_by: uNurseId,
      discharged_by: null,
      created_at: oneDayAgo,
      updated_at: now,
    },
  ];

  const ward_rounds: WardRoundNote[] = [
    {
      id: 'rnd10000-0000-4000-8000-000000000001',
      admission_id: adm1Id,
      recorded_by: uNurseId,
      recorded_by_name: 'Nurse Zainab Lawal',
      note_type: 'Vitals Check',
      clinical_note: 'Morning vitals stable: Temp 36.9°C, BP 118/74 mmHg, SpO2 99%. IV drip running smoothly.',
      created_at: now,
    },
    {
      id: 'rnd10000-0000-4000-8000-000000000002',
      admission_id: adm1Id,
      recorded_by: uDoc1Id,
      recorded_by_name: 'Dr. Amina Bello-Sani',
      note_type: 'Doctor Round',
      clinical_note: 'Afebrile for 18 hours, tolerating oral fluids well. Plan for discharge review tomorrow morning.',
      created_at: now,
    },
    {
      id: 'rnd10000-0000-4000-8000-000000000003',
      admission_id: adm2Id,
      recorded_by: uNurseId,
      recorded_by_name: 'Nurse Zainab Lawal',
      note_type: 'Nursing Round',
      clinical_note: 'Fetal heart rate 144 bpm regular, maternal BP 126/80 mmHg. Resting comfortably.',
      created_at: now,
    },
  ];

  return {
    users,
    departments,
    patients,
    doctors,
    appointments,
    vitals,
    consultations,
    laboratory_requests,
    laboratory_results,
    medications,
    prescriptions,
    prescription_items,
    pharmacy_dispensing,
    pharmacy_stock_adjustments,
    invoices,
    invoice_items,
    payments,
    service_tariffs,
    billing_charge_queue,
    wards,
    beds,
    admissions,
    ward_rounds,
    notifications,
    activity_logs,
    system_settings,
    privileged_accounts: [
      {
        id: 'priv-0001',
        user_id: uAdminId,
        login_username: 'HMS-ADMIN-01',
        role: 'super_admin',
        account_type: 'clinic_super_admin',
        is_immutable: true,
        created_at: now,
      },
    ],
  };
}

let cachedState: DatabaseState | null = null;

export function loadDb(): DatabaseState {
  if (cachedState) return cachedState;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    cachedState = createInitialSeed();
    saveDb(cachedState);
    return cachedState;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as DatabaseState;
    if (!Array.isArray(parsed.privileged_accounts)) parsed.privileged_accounts = [];
    if (!Array.isArray(parsed.invoices)) parsed.invoices = [];
    if (!Array.isArray(parsed.invoice_items)) parsed.invoice_items = [];
    if (!Array.isArray(parsed.payments)) parsed.payments = [];
    if (!Array.isArray(parsed.service_tariffs)) parsed.service_tariffs = [];
    if (!Array.isArray(parsed.billing_charge_queue)) parsed.billing_charge_queue = [];
    if (!Array.isArray(parsed.wards)) parsed.wards = [];
    if (!Array.isArray(parsed.beds)) parsed.beds = [];
    if (!Array.isArray(parsed.admissions)) parsed.admissions = [];
    if (!Array.isArray(parsed.ward_rounds)) parsed.ward_rounds = [];
    if (!Array.isArray(parsed.pharmacy_stock_adjustments)) parsed.pharmacy_stock_adjustments = [];
    cachedState = parsed;
    return cachedState;
  } catch {
    cachedState = createInitialSeed();
    saveDb(cachedState);
    return cachedState;
  }
}

export function saveDb(state: DatabaseState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
  cachedState = state;
}

export function enrichDoctor(db: DatabaseState, doc: StoredDoctor): DoctorRecord {
  const user = db.users.find((u) => u.id === doc.profile_id);
  const dept = db.departments.find((d) => d.id === doc.department_id);
  return {
    id: doc.id,
    profile_id: doc.profile_id,
    department_id: doc.department_id,
    department_name: dept?.name || 'General Outpatient (OPD)',
    staff_code: doc.staff_code,
    specialization: doc.specialization,
    license_number: doc.license_number,
    consultation_room: doc.consultation_room,
    is_available: doc.is_available,
    full_name: user?.full_name || 'Medical Officer',
    email: user?.email || '',
    phone: user?.phone || null,
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}

export function enrichPatient(_db: DatabaseState, pat: StoredPatient): PatientRecord {
  return {
    ...pat,
    is_active: pat.is_active !== false,
  };
}

export function addNotification(
  db: DatabaseState,
  input: {
    recipient_user_id?: string | null;
    recipient_role?: UserRole | null;
    title: string;
    message: string;
    category: string;
    reference_id?: string | null;
  }
): AppNotification {
  const notif: AppNotification = {
    id: crypto.randomUUID(),
    recipient_user_id: input.recipient_user_id ?? null,
    recipient_role: input.recipient_role ?? null,
    title: input.title,
    message: input.message,
    category: input.category,
    reference_id: input.reference_id ?? null,
    is_read: false,
    created_at: isoNow(),
  };
  db.notifications.unshift(notif);
  return notif;
}

export function addActivityLog(
  db: DatabaseState,
  input: {
    actor_id: string | null;
    actor_name: string;
    actor_role: string;
    action: string;
    entity_type: string;
    entity_id?: string | null;
    details?: string | null;
  }
): ActivityLog {
  const log: ActivityLog = {
    id: crypto.randomUUID(),
    actor_id: input.actor_id,
    actor_name: input.actor_name,
    actor_role: input.actor_role,
    action: input.action,
    entity_type: input.entity_type,
    entity_id: input.entity_id ?? null,
    details: input.details ?? null,
    created_at: isoNow(),
  };
  db.activity_logs.unshift(log);
  return log;
}

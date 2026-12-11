import crypto from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';
import {
  addActivityLog,
  addNotification,
  enrichDoctor,
  enrichPatient,
  hashPassword,
  loadDb,
  normalizeCode,
  saveDb,
  verifyPassword,
  type StoredPatient,
  type StoredUser,
} from './server/db.ts';
import type {
  AppointmentStatus,
  AuthUser,
  BillingSummary,
  HmoClaimsReport,
  InvoiceItem,
  InvoiceItemCategory,
  InvoiceRecord,
  LabStatus,
  PatientCategory,
  PaymentMethod,
  PaymentRecord,
  PendingBillingCharge,
  PharmacyStockAdjustment,
  PrescriptionStatus,
  ServiceTariff,
  ShiftClosingReport,
  StockAdjustmentType,
  UserRole,
  WardAdmission,
  WardRoundNote,
  WardRoundNoteType,
} from './src/types/hospital.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const SUPER_ADMIN_USERNAME = 'HMS-ADMIN-01';

const PLACEHOLDER_SECRETS = new Set([
  'change-this-to-a-long-random-string-in-production',
  'secret',
  'dev-secret',
]);

function resolveSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && !PLACEHOLDER_SECRETS.has(configured) && configured.length >= 16) {
    return configured;
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface TokenPayload {
  sub: string;
  role: UserRole;
  ver: number;
  iat: number;
  exp: number;
}

function signToken(user: StoredUser): string {
  const now = Date.now();
  const payload: TokenPayload = {
    sub: user.id,
    role: user.role,
    ver: user.token_version ?? 1,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as TokenPayload;
    if (!payload.sub || !payload.role || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function getTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

interface AuthedRequest extends Request {
  currentUser?: StoredUser;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = getTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  const db = loadDb();
  const user = db.users.find((u) => u.id === payload.sub);
  if (!user || !user.is_active) {
    res.status(403).json({ error: 'Account is inactive or unavailable.' });
    return;
  }
  if (user.role !== payload.role || (user.token_version ?? 1) !== (payload.ver ?? 1)) {
    res.status(401).json({ error: 'Session expired after security update. Please sign in again.' });
    return;
  }
  req.currentUser = user;
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.currentUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.currentUser.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

function buildAuthUser(user: StoredUser): AuthUser {
  const db = loadDb();
  const doc = db.doctors.find((d) => d.profile_id === user.id);
  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    gender: user.gender,
    date_of_birth: user.date_of_birth,
    address: user.address,
    role: user.role,
    is_active: user.is_active,
    doctor: doc ? enrichDoctor(db, doc) : null,
  };
}

function nextCode(prefix: string, existingCodes: string[]): string {
  const year = new Date().getFullYear();
  let maxNum = 1000;
  for (const code of existingCodes) {
    const parts = code.split('-');
    const tail = Number(parts[parts.length - 1]);
    if (!Number.isNaN(tail) && tail >= maxNum) {
      maxNum = tail;
    }
  }
  return `${prefix}-${year}-${maxNum + 1}`;
}

function nextHospitalNumber(patients: StoredPatient[]): string {
  const year = new Date().getFullYear();
  let maxNum = 100;
  for (const pat of patients) {
    const parts = pat.hospital_number.split('-');
    const tail = Number(parts[parts.length - 1]);
    if (!Number.isNaN(tail) && tail > maxNum) {
      maxNum = tail;
    }
  }
  return `MC-${year}-${String(maxNum + 1).padStart(4, '0')}`;
}

function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  keyFn: (req: Request) => string;
  message: string;
}) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    if (hits.size > 5000) {
      for (const [k, timestamps] of hits.entries()) {
        const recent = timestamps.filter((t) => t > cutoff);
        if (recent.length === 0) hits.delete(k);
        else hits.set(k, recent);
      }
    }
    const key = opts.keyFn(req);
    const recent = (hits.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= opts.max) {
      const retrySec = Math.max(1, Math.ceil((recent[0] + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({ error: opts.message });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const ALLOWED_GENDERS = new Set(['Male', 'Female', 'Other']);
const ALLOWED_CATEGORIES = new Set<PatientCategory>([
  'Outpatient',
  'Corporate / HMO',
  'Inpatient',
  'Private / Family',
  'Walk-in',
]);
const ALLOWED_BLOOD_GROUPS = new Set(['Unknown', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);
const ALLOWED_GENOTYPES = new Set(['Unknown', 'AA', 'AS', 'SS', 'AC', 'SC']);
const ALLOWED_PRIORITIES = new Set(['Normal', 'Urgent', 'Emergency']);
const ALLOWED_URGENCIES = new Set(['Routine', 'Urgent', 'Stat']);
const ALLOWED_INTERPRETATIONS = new Set(['Normal', 'Abnormal', 'Critical']);
const ALLOWED_INVOICE_CATEGORIES = new Set<InvoiceItemCategory>([
  'Consultation',
  'Laboratory',
  'Pharmacy',
  'Procedure',
  'Ward / Bed',
  'Other',
]);
const ALLOWED_PAYMENT_METHODS = new Set<PaymentMethod>([
  'Cash',
  'POS / Card',
  'Bank Transfer',
  'HMO Claim',
]);

const ALLOWED_APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  Booked: ['Approved', 'Checked In', 'Waiting', 'Cancelled', 'Rescheduled'],
  Approved: ['Checked In', 'Waiting', 'Cancelled', 'Rescheduled'],
  Rescheduled: ['Approved', 'Checked In', 'Waiting', 'Cancelled', 'Rescheduled'],
  'Checked In': ['Waiting', 'In Consultation', 'Cancelled'],
  Waiting: ['In Consultation', 'Checked In', 'Cancelled'],
  'In Consultation': ['Completed', 'Waiting'],
  Completed: [],
  Cancelled: [],
};

const ALLOWED_LAB_TRANSITIONS: Record<LabStatus, LabStatus[]> = {
  Pending: ['Sample Collected', 'Processing', 'Completed'],
  'Sample Collected': ['Processing', 'Completed'],
  Processing: ['Completed'],
  Completed: ['Completed', 'Reviewed'],
  Reviewed: [],
};

const ALLOWED_PRESCRIPTION_TRANSITIONS: Record<PrescriptionStatus, PrescriptionStatus[]> = {
  Pending: ['Available', 'Partially Dispensed', 'Dispensed', 'Unavailable'],
  Available: ['Partially Dispensed', 'Dispensed', 'Unavailable'],
  'Partially Dispensed': ['Available', 'Partially Dispensed', 'Dispensed', 'Unavailable'],
  Unavailable: ['Available', 'Partially Dispensed', 'Dispensed'],
  Dispensed: [],
};

function isValidCalendarDate(dateStr: string): boolean {
  if (!VALID_DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function normalizePatientCategory(raw: unknown): PatientCategory {
  const val = String(raw || '').trim();
  if (ALLOWED_CATEGORIES.has(val as PatientCategory)) {
    return val as PatientCategory;
  }
  const lower = val.toLowerCase();
  if (lower.includes('hmo') || lower.includes('corp') || lower.includes('insur')) {
    return 'Corporate / HMO';
  }
  if (lower.includes('inpatient') || lower.includes('admit')) {
    return 'Inpatient';
  }
  if (lower.includes('family') || lower.includes('private')) {
    return 'Private / Family';
  }
  if (lower.includes('walk')) {
    return 'Walk-in';
  }
  return 'Outpatient';
}

function mapManagedPatient(p: StoredPatient) {
  return {
    patient_id: p.id,
    hospital_number: p.hospital_number,
    member_id: p.member_id,
    patient_category: p.patient_category,
    clinic_unit: p.clinic_unit || 'General Outpatient (OPD)',
    full_name: p.full_name,
    email: p.email,
    phone: p.phone,
    gender: p.gender,
    date_of_birth: p.date_of_birth,
    address: p.address,
    blood_group: p.blood_group || 'Unknown',
    genotype: p.genotype || 'Unknown',
    allergies: p.allergies,
    emergency_contact_name: p.emergency_contact_name,
    emergency_contact_phone: p.emergency_contact_phone,
    is_active: p.is_active !== false,
    is_walk_in: p.is_walk_in,
    created_at: p.created_at,
    updated_at: p.updated_at || p.created_at,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-XSS-Protection', '0');
    if (IS_PRODUCTION) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
      );
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    keyFn: (req) =>
      `${getClientIp(req)}:${String(req.body?.identifier || req.body?.email || '').trim().toLowerCase()}`,
    message: 'Too many sign-in attempts for this account. Please wait 15 minutes and try again.',
  });

  const loginIpLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    keyFn: (req) => `ip:${getClientIp(req)}`,
    message: 'Too many sign-in attempts from this network address. Please try again later.',
  });

  const setupLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyFn: (req) => `setup:${getClientIp(req)}`,
    message: 'Too many setup attempts from this address. Please try again later.',
  });

  // =========================================================================
  // FIRST-TIME CLINIC SETUP WIZARD (AUTO-LOCKED ONCE SUPER ADMIN EXISTS)
  // =========================================================================

  app.get('/api/setup/status', (_req: Request, res: Response) => {
    const db = loadDb();
    const hasSuperAdmin = db.users.some((u) => u.role === 'super_admin' && u.is_active);
    res.json({
      needs_setup: !hasSuperAdmin,
      database_connected: true,
      engine: 'Node Preview Server (mirrors Plain PHP PDO + MySQL)',
      hospital_name: db.system_settings.hospital_name,
      super_admin_configured: hasSuperAdmin,
      departments_count: db.departments.length,
    });
  });

  app.post('/api/setup/initialize', setupLimiter, (req: Request, res: Response) => {
    const db = loadDb();
    if (db.users.some((u) => u.role === 'super_admin')) {
      res.status(409).json({
        error: 'Initial clinic setup is already completed and permanently locked.',
      });
      return;
    }

    const {
      hospital_name,
      emergency_phone,
      clinic_hours,
      full_name,
      email,
      username,
      phone,
      password,
    } = req.body ?? {};

    const cleanClinicName = String(hospital_name || '').trim();
    const cleanFullName = String(full_name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const cleanUsername = normalizeCode(username || SUPER_ADMIN_USERNAME) || SUPER_ADMIN_USERNAME;

    if (!cleanClinicName || !cleanFullName || !VALID_EMAIL_REGEX.test(cleanEmail) || cleanPassword.length < 10) {
      res.status(400).json({
        error: 'Clinic name, Super Admin full name, valid email, and a password of at least 10 characters are required.',
      });
      return;
    }

    const now = new Date().toISOString();
    const adminId = crypto.randomUUID();
    const newAdmin: StoredUser = {
      id: adminId,
      full_name: cleanFullName,
      email: cleanEmail,
      phone: phone ? String(phone).trim() : null,
      gender: null,
      date_of_birth: null,
      address: `${cleanClinicName} Administration`,
      is_active: true,
      role: 'super_admin',
      password_hash: hashPassword(cleanPassword),
      created_at: now,
      updated_at: now,
    };

    db.users.unshift(newAdmin);
    db.privileged_accounts.push({
      id: crypto.randomUUID(),
      user_id: adminId,
      login_username: cleanUsername,
      role: 'super_admin',
      account_type: 'clinic_super_admin',
      is_immutable: true,
      created_at: now,
    });

    db.system_settings.hospital_name = cleanClinicName;
    if (emergency_phone) db.system_settings.emergency_phone = String(emergency_phone).trim();
    if (clinic_hours) db.system_settings.clinic_hours = String(clinic_hours).trim();
    db.system_settings.updated_at = now;

    addActivityLog(db, {
      actor_id: adminId,
      actor_name: cleanFullName,
      actor_role: 'super_admin',
      action: 'SUPER_ADMIN_INITIALIZED',
      entity_type: 'system_settings',
      entity_id: cleanUsername,
      details: `Completed first-time clinic installation for ${cleanClinicName}.`,
    });
    saveDb(db);

    const token = signToken(newAdmin);
    res.status(201).json({
      token,
      user: buildAuthUser(newAdmin),
      settings: db.system_settings,
    });
  });

  // =========================================================================
  // AUTHENTICATION (SINGLE-CLINIC STAFF & ADMIN ONLY)
  // =========================================================================

  app.post('/api/auth/login', loginIpLimiter, loginLimiter, (req: Request, res: Response) => {
    const rawIdentifier = String(req.body?.identifier ?? req.body?.email ?? '').trim();
    const password = String(req.body?.password ?? '');
    const adminOnly = req.body?.admin_only === true;

    if (!rawIdentifier || !password) {
      res.status(400).json({ error: 'Staff email (or username) and password are required.' });
      return;
    }

    const db = loadDb();
    const isEmail = rawIdentifier.includes('@');
    let user: StoredUser | undefined;
    let matchedPrivilegedUsername: string | null = null;

    if (isEmail) {
      user = db.users.find((u) => u.email.toLowerCase() === rawIdentifier.toLowerCase());
      if (user?.role === 'super_admin') {
        const priv = db.privileged_accounts.find((p) => p.user_id === user?.id);
        matchedPrivilegedUsername = priv?.login_username || user.email;
      }
    } else {
      const normCode = normalizeCode(rawIdentifier);
      const priv = db.privileged_accounts.find(
        (entry) => normalizeCode(entry.login_username) === normCode
      );
      if (priv) {
        user = db.users.find((u) => u.id === priv.user_id);
        matchedPrivilegedUsername = priv.login_username;
      }
    }

    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid staff email/username or password.' });
      return;
    }
    if (!user.is_active) {
      res.status(403).json({ error: 'This staff account has been deactivated by the Clinic Administrator.' });
      return;
    }
    if (adminOnly && user.role !== 'admin' && user.role !== 'super_admin') {
      res.status(403).json({
        error: 'Access denied. Only authorized Clinic Administrator accounts may sign in here.',
      });
      return;
    }

    if (user.role === 'super_admin' || user.role === 'admin') {
      addActivityLog(db, {
        actor_id: user.id,
        actor_name: user.full_name,
        actor_role: user.role,
        action: user.role === 'super_admin' ? 'SUPER_ADMIN_LOGIN' : 'ADMIN_LOGIN',
        entity_type: 'user',
        entity_id: matchedPrivilegedUsername || user.email,
        details: `Clinic Administrator authenticated via ${isEmail ? 'email' : matchedPrivilegedUsername || SUPER_ADMIN_USERNAME}.`,
      });
      saveDb(db);
    }

    const token = signToken(user);
    res.json({ token, user: buildAuthUser(user) });
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ user: buildAuthUser(req.currentUser!) });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const current = db.users.find((u) => u.id === req.currentUser!.id);
    if (!current) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const { current_password, new_password } = req.body ?? {};
    if (!current_password || !new_password) {
      res.status(400).json({ error: 'Current password and new password are required.' });
      return;
    }
    if (!verifyPassword(String(current_password), current.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    const nextPass = String(new_password);
    if (nextPass.length < 10) {
      res.status(400).json({ error: 'New password must be at least 10 characters long.' });
      return;
    }
    current.password_hash = hashPassword(nextPass);
    current.token_version = (current.token_version ?? 1) + 1;
    current.updated_at = new Date().toISOString();

    addActivityLog(db, {
      actor_id: current.id,
      actor_name: current.full_name,
      actor_role: current.role,
      action: 'PASSWORD_CHANGED',
      entity_type: 'user',
      entity_id: current.email,
      details: 'Staff member updated their password and revoked older sessions.',
    });
    saveDb(db);
    res.json({ ok: true, token: signToken(current) });
  });

  // =========================================================================
  // REFERENCE DATA: DEPARTMENTS, DOCTORS, PUBLIC SETTINGS
  // =========================================================================

  app.get('/api/departments', (_req: Request, res: Response) => {
    const db = loadDb();
    res.json({ departments: db.departments });
  });

  app.get('/api/doctors', requireAuth, (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    res.json({ doctors: db.doctors.map((d) => enrichDoctor(db, d)) });
  });

  app.get('/api/settings/public', (_req: Request, res: Response) => {
    const db = loadDb();
    res.json({ settings: db.system_settings });
  });

  // =========================================================================
  // PATIENTS (SEARCH, WALK-IN REGISTRATION, DEMOGRAPHIC UPDATE)
  // =========================================================================

  app.get('/api/patients', requireAuth, requireRole('nurse', 'doctor', 'lab', 'pharmacy', 'billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    let list = db.patients
      .filter((p) => p.is_active !== false)
      .map((p) => enrichPatient(db, p));
    if (q) {
      list = list.filter(
        (p) =>
          p.full_name.toLowerCase().includes(q) ||
          p.hospital_number.toLowerCase().includes(q) ||
          (p.member_id || '').toLowerCase().includes(q) ||
          (p.phone || '').toLowerCase().includes(q)
      );
    }
    res.json({ patients: list });
  });

  app.post('/api/patients/walk-in', requireAuth, requireRole('nurse', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const {
      full_name,
      phone,
      email,
      gender,
      date_of_birth,
      address,
      member_id,
      patient_category,
      clinic_unit,
      blood_group,
      genotype,
      allergies,
      emergency_contact_name,
      emergency_contact_phone,
    } = req.body ?? {};

    if (!full_name || !phone) {
      res.status(400).json({ error: 'Patient full name and phone number are required.' });
      return;
    }
    const db = loadDb();
    const now = new Date().toISOString();
    const hospNum = nextHospitalNumber(db.patients);

    const newPat: StoredPatient = {
      id: crypto.randomUUID(),
      profile_id: null,
      hospital_number: hospNum,
      member_id: member_id ? String(member_id).trim().toUpperCase() : null,
      patient_category: normalizePatientCategory(patient_category || 'Walk-in'),
      clinic_unit: clinic_unit ? String(clinic_unit).trim() : 'General Outpatient (OPD)',
      blood_group: blood_group && ALLOWED_BLOOD_GROUPS.has(String(blood_group)) ? String(blood_group) : 'Unknown',
      genotype: genotype && ALLOWED_GENOTYPES.has(String(genotype)) ? String(genotype) : 'Unknown',
      allergies: allergies ? String(allergies).trim() : 'None reported',
      emergency_contact_name: emergency_contact_name ? String(emergency_contact_name).trim() : null,
      emergency_contact_phone: emergency_contact_phone ? String(emergency_contact_phone).trim() : null,
      is_walk_in: true,
      is_active: true,
      full_name: String(full_name).trim(),
      email: email ? String(email).trim().toLowerCase() : null,
      phone: String(phone).trim(),
      gender: gender && ALLOWED_GENDERS.has(String(gender)) ? (String(gender) as 'Male' | 'Female' | 'Other') : null,
      date_of_birth: date_of_birth && isValidCalendarDate(String(date_of_birth)) ? String(date_of_birth) : null,
      address: address ? String(address).trim() : null,
      created_at: now,
      updated_at: now,
    };

    db.patients.unshift(newPat);
    addActivityLog(db, {
      actor_id: req.currentUser!.id,
      actor_name: req.currentUser!.full_name,
      actor_role: req.currentUser!.role,
      action: 'WALK_IN_REGISTERED',
      entity_type: 'patient',
      entity_id: hospNum,
      details: `Registered walk-in patient ${newPat.full_name}.`,
    });
    saveDb(db);
    res.status(201).json({ patient: enrichPatient(db, newPat) });
  });

  app.patch('/api/patients/:id', requireAuth, requireRole('nurse', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const pat = db.patients.find((p) => p.id === req.params.id);
    if (!pat) {
      res.status(404).json({ error: 'Patient record not found.' });
      return;
    }

    const user = req.currentUser!;
    const {
      full_name,
      phone,
      email,
      gender,
      date_of_birth,
      address,
      member_id,
      patient_category,
      clinic_unit,
      blood_group,
      genotype,
      allergies,
      emergency_contact_name,
      emergency_contact_phone,
    } = req.body ?? {};

    if (gender !== undefined && gender !== null && gender !== '' && !ALLOWED_GENDERS.has(String(gender))) {
      res.status(400).json({ error: 'Invalid gender value.' });
      return;
    }
    if (blood_group !== undefined && !ALLOWED_BLOOD_GROUPS.has(String(blood_group))) {
      res.status(400).json({ error: 'Invalid blood group value.' });
      return;
    }
    if (genotype !== undefined && !ALLOWED_GENOTYPES.has(String(genotype))) {
      res.status(400).json({ error: 'Invalid genotype value.' });
      return;
    }
    if (date_of_birth !== undefined && date_of_birth !== null && date_of_birth !== '' && !isValidCalendarDate(String(date_of_birth))) {
      res.status(400).json({ error: 'Invalid date of birth format (YYYY-MM-DD).' });
      return;
    }

    const now = new Date().toISOString();
    if (full_name) pat.full_name = String(full_name).trim();
    if (phone !== undefined) pat.phone = phone ? String(phone).trim() : null;
    if (email !== undefined) pat.email = email ? String(email).trim().toLowerCase() : null;
    if (gender !== undefined) pat.gender = gender || null;
    if (date_of_birth !== undefined) pat.date_of_birth = date_of_birth || null;
    if (address !== undefined) pat.address = address ? String(address).trim() : null;
    if (member_id !== undefined) pat.member_id = member_id ? String(member_id).trim().toUpperCase() : null;
    if (patient_category) pat.patient_category = normalizePatientCategory(patient_category);
    if (clinic_unit !== undefined) pat.clinic_unit = clinic_unit ? String(clinic_unit).trim() : null;
    if (blood_group) pat.blood_group = blood_group;
    if (genotype) pat.genotype = genotype;
    if (allergies !== undefined) pat.allergies = allergies ? String(allergies).trim() : null;
    if (emergency_contact_name !== undefined) pat.emergency_contact_name = emergency_contact_name ? String(emergency_contact_name).trim() : null;
    if (emergency_contact_phone !== undefined) pat.emergency_contact_phone = emergency_contact_phone ? String(emergency_contact_phone).trim() : null;
    pat.updated_at = now;

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'PATIENT_UPDATED',
      entity_type: 'patient',
      entity_id: pat.hospital_number,
      details: `Updated demographics for ${pat.full_name}.`,
    });
    saveDb(db);
    res.json({ patient: enrichPatient(db, pat) });
  });

  app.get('/api/patients/:id/folder', requireAuth, requireRole('nurse', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const pat = db.patients.find((p) => p.id === req.params.id);
    if (!pat) {
      res.status(404).json({ error: 'Patient record not found.' });
      return;
    }

    const enrichedPatient = enrichPatient(db, pat);
    const appointments = db.appointments
      .filter((a) => a.patient_id === pat.id)
      .map((a) => {
        const dept = db.departments.find((d) => d.id === a.department_id);
        const doc = a.doctor_id ? db.doctors.find((d) => d.id === a.doctor_id) : null;
        const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
        return {
          ...a,
          patient_name: enrichedPatient.full_name,
          patient_hospital_number: enrichedPatient.hospital_number,
          patient_category: enrichedPatient.patient_category,
          department_name: dept?.name || a.department_name || 'Clinic Unit',
          doctor_name: docUser?.full_name || a.doctor_name || null,
        };
      })
      .sort((a, b) => `${b.appointment_date}T${b.appointment_time}`.localeCompare(`${a.appointment_date}T${a.appointment_time}`));

    const vitals = db.vitals
      .filter((v) => v.patient_id === pat.id)
      .map((v) => {
        const nurse = db.users.find((u) => u.id === v.recorded_by);
        return {
          ...v,
          patient_name: enrichedPatient.full_name,
          recorded_by_name: nurse?.full_name || v.recorded_by_name || 'Nursing Staff',
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const consultations = db.consultations
      .filter((c) => c.patient_id === pat.id)
      .map((c) => {
        const doc = db.doctors.find((d) => d.id === c.doctor_id);
        const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
        const appt = db.appointments.find((a) => a.id === c.appointment_id);
        return {
          ...c,
          appointment_code: appt?.appointment_code || c.appointment_code,
          patient_name: enrichedPatient.full_name,
          patient_hospital_number: enrichedPatient.hospital_number,
          doctor_name: docUser?.full_name || c.doctor_name || 'Clinic Physician',
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const lab_requests = db.laboratory_requests
      .filter((r) => r.patient_id === pat.id)
      .map((r) => {
        const doc = db.doctors.find((d) => d.id === r.doctor_id);
        const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
        const result = db.laboratory_results.find((resItem) => resItem.lab_request_id === r.id) || null;
        const labUser = result ? db.users.find((u) => u.id === result.recorded_by) : null;
        return {
          ...r,
          patient_name: enrichedPatient.full_name,
          patient_hospital_number: enrichedPatient.hospital_number,
          doctor_name: docUser?.full_name || r.doctor_name || 'Clinic Physician',
          result: result
            ? { ...result, recorded_by_name: labUser?.full_name || result.recorded_by_name || 'Lab Scientist' }
            : null,
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const prescriptions = db.prescriptions
      .filter((p) => p.patient_id === pat.id)
      .map((p) => {
        const doc = db.doctors.find((d) => d.id === p.doctor_id);
        const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
        const items = db.prescription_items.filter((i) => i.prescription_id === p.id);
        const dispensing_records = db.pharmacy_dispensing
          .filter((d) => d.prescription_id === p.id)
          .map((d) => {
            const pharm = db.users.find((u) => u.id === d.dispensed_by);
            return { ...d, dispensed_by_name: pharm?.full_name || d.dispensed_by_name || 'Pharmacist' };
          });
        return {
          ...p,
          patient_name: enrichedPatient.full_name,
          patient_hospital_number: enrichedPatient.hospital_number,
          doctor_name: docUser?.full_name || 'Clinic Physician',
          items,
          dispensing_records,
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const admissions = db.admissions
      .filter((a) => a.patient_id === pat.id)
      .map((a) => enrichAdmission(db, a))
      .sort((a, b) => b.admitted_at.localeCompare(a.admitted_at));

    const invoices = db.invoices
      .filter((i) => i.patient_id === pat.id)
      .map((i) => buildInvoiceRecord(db, i))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    res.json({
      folder: {
        patient: enrichedPatient,
        appointments,
        vitals,
        consultations,
        lab_requests,
        prescriptions,
        admissions,
        invoices,
      },
    });
  });

  // =========================================================================
  // APPOINTMENTS & NURSING CHECK-IN / QUEUE ALLOCATION
  // =========================================================================

  app.get('/api/appointments', requireAuth, requireRole('nurse', 'doctor', 'billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    let list = db.appointments;

    if (user.role === 'doctor') {
      const doc = db.doctors.find((d) => d.profile_id === user.id);
      list = doc
        ? list.filter(
            (a) => a.doctor_id === doc.id || (!a.doctor_id && (a.status === 'Waiting' || a.status === 'Checked In'))
          )
        : [];
    }

    const enriched = list
      .map((a) => {
        const pat = db.patients.find((p) => p.id === a.patient_id);
        const dept = db.departments.find((d) => d.id === a.department_id);
        const doc = a.doctor_id ? db.doctors.find((d) => d.id === a.doctor_id) : null;
        const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
        return {
          ...a,
          patient_name: pat ? pat.full_name : 'Unknown Patient',
          patient_hospital_number: pat?.hospital_number || '',
          patient_category: pat?.patient_category || 'Outpatient',
          department_name: dept?.name || 'General Outpatient (OPD)',
          doctor_name: docUser?.full_name || null,
        };
      })
      .sort((a, b) => (b.appointment_date + b.appointment_time).localeCompare(a.appointment_date + a.appointment_time));

    res.json({ appointments: enriched });
  });

  app.post('/api/appointments', requireAuth, requireRole('nurse', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const {
      patient_id,
      department_id,
      doctor_id,
      consultation_category,
      appointment_date,
      appointment_time,
      reason,
      auto_check_in,
    } = req.body ?? {};

    const pat = db.patients.find((p) => p.id === patient_id);
    if (!pat) {
      res.status(404).json({ error: 'Selected patient not found.' });
      return;
    }
    if (!department_id || !consultation_category || !appointment_date || !appointment_time || !reason) {
      res.status(400).json({ error: 'Department, category, date, time, and reason are required.' });
      return;
    }

    const dept = db.departments.find((d) => d.id === department_id);
    if (!dept || !dept.is_active) {
      res.status(400).json({ error: 'Selected clinical department is invalid or inactive.' });
      return;
    }
    if (doctor_id) {
      const doc = db.doctors.find((d) => d.id === doctor_id);
      if (!doc || !doc.is_available) {
        res.status(400).json({ error: 'Selected doctor is invalid or unavailable.' });
        return;
      }
    }

    const dateStr = String(appointment_date).trim();
    const timeStr = String(appointment_time).trim();
    if (!isValidCalendarDate(dateStr)) {
      res.status(400).json({ error: 'Invalid appointment date format (YYYY-MM-DD).' });
      return;
    }
    if (!VALID_TIME_REGEX.test(timeStr)) {
      res.status(400).json({ error: 'Invalid appointment time format (HH:MM).' });
      return;
    }

    const sameDayCount = db.appointments.filter(
      (a) => a.appointment_date === dateStr && a.status !== 'Cancelled'
    ).length;
    if (sameDayCount >= db.system_settings.max_daily_appointments) {
      res.status(409).json({ error: 'Selected date has reached maximum daily clinic capacity.' });
      return;
    }

    const now = new Date().toISOString();
    const code = nextCode('APT', db.appointments.map((a) => a.appointment_code));
    const isWalkInCheckIn = Boolean(auto_check_in);
    const dayQueueMax = db.appointments
      .filter((a) => a.appointment_date === dateStr && a.queue_number)
      .reduce((acc, item) => Math.max(acc, item.queue_number || 0), 0);

    const appt = {
      id: crypto.randomUUID(),
      appointment_code: code,
      patient_id: pat.id,
      department_id: dept.id,
      doctor_id: doctor_id || null,
      consultation_category: String(consultation_category).trim(),
      appointment_date: dateStr,
      appointment_time: timeStr,
      reason: String(reason).trim(),
      status: isWalkInCheckIn ? ('Checked In' as const) : ('Booked' as const),
      queue_number: isWalkInCheckIn ? dayQueueMax + 1 : null,
      checked_in_at: isWalkInCheckIn ? now : null,
      checked_in_by: isWalkInCheckIn ? user.id : null,
      notes: null,
      created_at: now,
      updated_at: now,
    };

    db.appointments.unshift(appt);
    addNotification(db, {
      recipient_role: 'nurse',
      title: 'New Visit Scheduled',
      message: `${pat.full_name} (${pat.hospital_number}) scheduled ${code} for ${appt.appointment_date} at ${appt.appointment_time}.`,
      category: 'appointment',
      reference_id: appt.id,
    });
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'APPOINTMENT_BOOKED',
      entity_type: 'appointment',
      entity_id: code,
      details: `Booked ${appt.consultation_category} for ${pat.full_name} on ${appt.appointment_date} at ${appt.appointment_time}.`,
    });
    saveDb(db);
    res.status(201).json({ appointment: appt });
  });

  app.patch('/api/appointments/:id', requireAuth, requireRole('nurse', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const appt = db.appointments.find((a) => a.id === req.params.id);
    if (!appt) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    const pat = db.patients.find((p) => p.id === appt.patient_id);
    const { status, doctor_id, appointment_date, appointment_time, notes } = req.body ?? {};

    if (status !== undefined) {
      const nextStatus = String(status) as AppointmentStatus;
      if (!(nextStatus in ALLOWED_APPOINTMENT_TRANSITIONS)) {
        res.status(400).json({ error: 'Invalid appointment status value.' });
        return;
      }
      if (nextStatus !== appt.status && !ALLOWED_APPOINTMENT_TRANSITIONS[appt.status].includes(nextStatus)) {
        res.status(400).json({
          error: `Invalid appointment status transition from ${appt.status} to ${nextStatus}.`,
        });
        return;
      }
      if (user.role === 'doctor') {
        const doc = db.doctors.find((d) => d.profile_id === user.id);
        if (!doc || (appt.doctor_id && appt.doctor_id !== doc.id)) {
          res.status(403).json({ error: 'Doctors can only update appointments assigned to them.' });
          return;
        }
      }
    }

    if (doctor_id !== undefined && doctor_id !== null && doctor_id !== '') {
      if (!['nurse', 'admin', 'super_admin'].includes(user.role)) {
        res.status(403).json({ error: 'Only nursing staff or administrators can assign consultant doctors.' });
        return;
      }
      const doc = db.doctors.find((d) => d.id === doctor_id);
      if (!doc) {
        res.status(404).json({ error: 'Assigned consultant doctor not found.' });
        return;
      }
    }

    if (appointment_date !== undefined) {
      const dateStr = String(appointment_date).trim();
      if (!isValidCalendarDate(dateStr)) {
        res.status(400).json({ error: 'Invalid appointment date format (YYYY-MM-DD).' });
        return;
      }
    }
    if (appointment_time !== undefined && !VALID_TIME_REGEX.test(String(appointment_time).trim())) {
      res.status(400).json({ error: 'Invalid appointment time format (HH:MM).' });
      return;
    }

    const now = new Date().toISOString();
    const prevStatus = appt.status;
    if (status) appt.status = status;
    if (doctor_id !== undefined) appt.doctor_id = doctor_id || null;
    if (appointment_date) appt.appointment_date = String(appointment_date).trim();
    if (appointment_time) appt.appointment_time = String(appointment_time).trim();
    if (notes !== undefined) appt.notes = notes ? String(notes).trim() : null;

    if ((status === 'Checked In' || status === 'Waiting') && !appt.queue_number) {
      const dayMax = db.appointments
        .filter((a) => a.appointment_date === appt.appointment_date && a.queue_number)
        .reduce((acc, item) => Math.max(acc, item.queue_number || 0), 0);
      appt.queue_number = dayMax + 1;
      appt.checked_in_at = now;
      appt.checked_in_by = user.id;
    }
    appt.updated_at = now;

    if (status === 'Waiting' && appt.doctor_id) {
      const doc = db.doctors.find((d) => d.id === appt.doctor_id);
      if (doc) {
        addNotification(db, {
          recipient_user_id: doc.profile_id,
          title: 'Patient Ready in Waiting Queue',
          message: `${pat?.full_name || 'Patient'} (${appt.appointment_code}, Queue #${appt.queue_number}) has completed nursing triage.`,
          category: 'queue',
          reference_id: appt.id,
        });
      }
    }

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'APPOINTMENT_UPDATED',
      entity_type: 'appointment',
      entity_id: appt.appointment_code,
      details: `Updated status: ${prevStatus} -> ${appt.status}${doctor_id ? ' (Doctor assigned)' : ''}.`,
    });
    saveDb(db);
    res.json({ appointment: appt });
  });

  // =========================================================================
  // PATIENT VITALS (NURSING & DOCTOR)
  // =========================================================================

  app.get('/api/vitals', requireAuth, requireRole('nurse', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    let list = db.vitals;
    if (req.query.patient_id) {
      list = list.filter((v) => v.patient_id === req.query.patient_id);
    }

    const enriched = list.map((v) => {
      const pat = db.patients.find((p) => p.id === v.patient_id);
      const rec = db.users.find((u) => u.id === v.recorded_by);
      return {
        ...v,
        patient_name: pat?.full_name || 'Unknown',
        recorded_by_name: rec?.full_name || 'Nursing Staff',
      };
    });
    res.json({ vitals: enriched });
  });

  app.post('/api/vitals', requireAuth, requireRole('nurse', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const {
      appointment_id,
      temperature_c,
      blood_pressure,
      pulse_bpm,
      respiratory_rate,
      spo2_percent,
      weight_kg,
      height_cm,
      triage_notes,
      priority,
      doctor_id,
    } = req.body ?? {};

    const appt = db.appointments.find((a) => a.id === appointment_id);
    if (!appt) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }
    if (appt.status === 'Cancelled' || appt.status === 'Completed') {
      res.status(400).json({ error: `Cannot record triage vitals for a ${appt.status} appointment.` });
      return;
    }
    if (priority && !ALLOWED_PRIORITIES.has(String(priority))) {
      res.status(400).json({ error: 'Invalid triage priority level.' });
      return;
    }
    if (doctor_id) {
      const doc = db.doctors.find((d) => d.id === doctor_id);
      if (!doc) {
        res.status(404).json({ error: 'Allocated consultant doctor not found.' });
        return;
      }
    }

    const parseOptNum = (val: unknown, min: number, max: number): number | null | 'INVALID' => {
      if (val === undefined || val === null || val === '') return null;
      const n = Number(val);
      if (!Number.isFinite(n) || n < min || n > max) return 'INVALID';
      return n;
    };

    const tempVal = parseOptNum(temperature_c, 30, 45);
    const pulseVal = parseOptNum(pulse_bpm, 20, 250);
    const respVal = parseOptNum(respiratory_rate, 5, 80);
    const spo2Val = parseOptNum(spo2_percent, 40, 100);
    const weightVal = parseOptNum(weight_kg, 1, 350);
    const heightVal = parseOptNum(height_cm, 30, 250);
    if (
      tempVal === 'INVALID' ||
      pulseVal === 'INVALID' ||
      respVal === 'INVALID' ||
      spo2Val === 'INVALID' ||
      weightVal === 'INVALID' ||
      heightVal === 'INVALID'
    ) {
      res.status(400).json({ error: 'One or more vital sign measurements are outside valid clinical ranges.' });
      return;
    }

    const now = new Date().toISOString();
    const vital = {
      id: crypto.randomUUID(),
      appointment_id: appt.id,
      patient_id: appt.patient_id,
      recorded_by: user.id,
      temperature_c: tempVal,
      blood_pressure: blood_pressure ? String(blood_pressure).trim() : null,
      pulse_bpm: pulseVal,
      respiratory_rate: respVal,
      spo2_percent: spo2Val,
      weight_kg: weightVal,
      height_cm: heightVal,
      triage_notes: triage_notes ? String(triage_notes).trim() : null,
      priority: (priority || 'Normal') as 'Normal' | 'Urgent' | 'Emergency',
      created_at: now,
      updated_at: now,
    };

    db.vitals.unshift(vital);

    if (['Booked', 'Approved', 'Checked In'].includes(appt.status)) {
      appt.status = 'Waiting';
      if (!appt.queue_number) {
        const dayMax = db.appointments
          .filter((a) => a.appointment_date === appt.appointment_date && a.queue_number)
          .reduce((acc, item) => Math.max(acc, item.queue_number || 0), 0);
        appt.queue_number = dayMax + 1;
        appt.checked_in_at = appt.checked_in_at || now;
        appt.checked_in_by = appt.checked_in_by || user.id;
      }
    }
    if (doctor_id) {
      appt.doctor_id = doctor_id;
    }
    appt.updated_at = now;

    const pat = db.patients.find((p) => p.id === appt.patient_id);
    if (appt.doctor_id) {
      const doc = db.doctors.find((d) => d.id === appt.doctor_id);
      if (doc) {
        addNotification(db, {
          recipient_user_id: doc.profile_id,
          title: 'Patient Triage Completed',
          message: `${pat?.full_name || 'Patient'} (${appt.appointment_code}) vitals recorded (${vital.priority}) and queued.`,
          category: 'queue',
          reference_id: appt.id,
        });
      }
    }

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'VITALS_RECORDED',
      entity_type: 'patient_vitals',
      entity_id: appt.appointment_code,
      details: `Recorded vital signs (BP: ${vital.blood_pressure || 'N/A'}, Temp: ${vital.temperature_c ?? 'N/A'}°C, Priority: ${vital.priority}).`,
    });
    saveDb(db);
    res.status(201).json({ vital, appointment: appt });
  });

  // =========================================================================
  // CONSULTATIONS (DOCTOR)
  // =========================================================================

  app.get('/api/consultations', requireAuth, requireRole('doctor', 'nurse', 'admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const enriched = db.consultations.map((c) => {
      const pat = db.patients.find((p) => p.id === c.patient_id);
      const doc = db.doctors.find((d) => d.id === c.doctor_id);
      const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
      const appt = db.appointments.find((a) => a.id === c.appointment_id);
      return {
        ...c,
        appointment_code: appt?.appointment_code || '',
        patient_name: pat?.full_name || 'Unknown',
        patient_hospital_number: pat?.hospital_number || '',
        doctor_name: docUser?.full_name || 'Medical Officer',
      };
    });
    res.json({ consultations: enriched });
  });

  app.post('/api/consultations', requireAuth, requireRole('doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const {
      appointment_id,
      chief_complaint,
      clinical_observations,
      diagnosis,
      treatment_plan,
      follow_up_date,
      follow_up_notes,
      status,
    } = req.body ?? {};

    const appt = db.appointments.find((a) => a.id === appointment_id);
    if (!appt) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }
    if (!['Checked In', 'Waiting', 'In Consultation', 'Completed'].includes(appt.status)) {
      res.status(400).json({ error: `Cannot consult on an appointment in "${appt.status}" status.` });
      return;
    }
    if (!chief_complaint || !clinical_observations || !diagnosis) {
      res.status(400).json({ error: 'Chief complaint, clinical observations, and diagnosis are required.' });
      return;
    }
    if (status && !['In Progress', 'Awaiting Lab', 'Completed'].includes(String(status))) {
      res.status(400).json({ error: 'Invalid consultation status.' });
      return;
    }
    if (follow_up_date && !isValidCalendarDate(String(follow_up_date))) {
      res.status(400).json({ error: 'Invalid follow-up date format (YYYY-MM-DD).' });
      return;
    }

    const docRecord =
      user.role === 'doctor'
        ? db.doctors.find((d) => d.profile_id === user.id)
        : db.doctors.find((d) => d.id === appt.doctor_id) || db.doctors[0];

    if (!docRecord) {
      res.status(403).json({ error: 'Consultant doctor profile is not linked.' });
      return;
    }
    if (user.role === 'doctor' && appt.doctor_id && appt.doctor_id !== docRecord.id) {
      res.status(403).json({ error: 'This appointment is assigned to another consultant doctor.' });
      return;
    }

    const now = new Date().toISOString();
    let consultation = db.consultations.find((c) => c.appointment_id === appt.id);
    if (consultation) {
      if (user.role === 'doctor' && consultation.doctor_id !== docRecord.id) {
        res.status(403).json({ error: 'Only the attending consultant doctor may update this consultation.' });
        return;
      }
      consultation.chief_complaint = String(chief_complaint).trim();
      consultation.clinical_observations = String(clinical_observations).trim();
      consultation.diagnosis = String(diagnosis).trim();
      consultation.treatment_plan = treatment_plan ? String(treatment_plan).trim() : null;
      consultation.follow_up_date = follow_up_date || null;
      consultation.follow_up_notes = follow_up_notes ? String(follow_up_notes).trim() : null;
      consultation.status = status || consultation.status;
      consultation.updated_at = now;
    } else {
      consultation = {
        id: crypto.randomUUID(),
        appointment_id: appt.id,
        patient_id: appt.patient_id,
        doctor_id: docRecord.id,
        chief_complaint: String(chief_complaint).trim(),
        clinical_observations: String(clinical_observations).trim(),
        diagnosis: String(diagnosis).trim(),
        treatment_plan: treatment_plan ? String(treatment_plan).trim() : null,
        follow_up_date: follow_up_date || null,
        follow_up_notes: follow_up_notes ? String(follow_up_notes).trim() : null,
        status: status || 'In Progress',
        created_at: now,
        updated_at: now,
      };
      db.consultations.unshift(consultation);
    }

    appt.doctor_id = docRecord.id;
    appt.status = consultation.status === 'Completed' ? 'Completed' : 'In Consultation';
    appt.updated_at = now;

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'CONSULTATION_SAVED',
      entity_type: 'consultation',
      entity_id: appt.appointment_code,
      details: `Saved consultation (${consultation.status}) — Diagnosis: ${consultation.diagnosis}.`,
    });
    saveDb(db);
    res.status(201).json({ consultation });
  });

  // =========================================================================
  // LABORATORY REQUESTS & RESULTS
  // =========================================================================

  app.get('/api/laboratory/requests', requireAuth, requireRole('lab', 'doctor', 'admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const enriched = db.laboratory_requests.map((r) => {
      const pat = db.patients.find((p) => p.id === r.patient_id);
      const doc = db.doctors.find((d) => d.id === r.doctor_id);
      const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
      const result = db.laboratory_results.find((resItem) => resItem.lab_request_id === r.id) || null;
      const recUser = result ? db.users.find((u) => u.id === result.recorded_by) : null;
      return {
        ...r,
        patient_name: pat?.full_name || 'Unknown',
        patient_hospital_number: pat?.hospital_number || '',
        doctor_name: docUser?.full_name || 'Medical Officer',
        result: result ? { ...result, recorded_by_name: recUser?.full_name || 'Lab Scientist' } : null,
      };
    });

    res.json({ requests: enriched });
  });

  app.post('/api/laboratory/requests', requireAuth, requireRole('doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const { consultation_id, test_name, test_category, clinical_notes, urgency } = req.body ?? {};

    const con = db.consultations.find((c) => c.id === consultation_id);
    if (!con) {
      res.status(404).json({ error: 'Consultation record not found.' });
      return;
    }
    if (user.role === 'doctor') {
      const docRecord = db.doctors.find((d) => d.profile_id === user.id);
      if (!docRecord || con.doctor_id !== docRecord.id) {
        res.status(403).json({ error: 'Only the attending consultant doctor may order labs for this consultation.' });
        return;
      }
    }
    if (!test_name || !test_category) {
      res.status(400).json({ error: 'Test name and category are required.' });
      return;
    }
    if (urgency && !ALLOWED_URGENCIES.has(String(urgency))) {
      res.status(400).json({ error: 'Invalid urgency level.' });
      return;
    }

    const now = new Date().toISOString();
    const code = nextCode('LAB', db.laboratory_requests.map((r) => r.request_code));
    const labReq = {
      id: crypto.randomUUID(),
      request_code: code,
      consultation_id: con.id,
      patient_id: con.patient_id,
      doctor_id: con.doctor_id,
      test_name: String(test_name).trim(),
      test_category: String(test_category).trim(),
      clinical_notes: clinical_notes ? String(clinical_notes).trim() : null,
      urgency: (urgency || 'Routine') as 'Routine' | 'Urgent' | 'Stat',
      status: 'Pending' as const,
      assigned_lab_staff: null,
      created_at: now,
      updated_at: now,
    };

    db.laboratory_requests.unshift(labReq);
    con.status = 'Awaiting Lab';
    con.updated_at = now;

    // Auto-billing handoff: match lab tariff by name or fallback to standard lab fee
    const activeLabTariffs = db.service_tariffs.filter((t) => t.is_active && t.category === 'Laboratory');
    const lowerTest = labReq.test_name.toLowerCase();
    const matchedLabTariff =
      activeLabTariffs.find(
        (t) =>
          lowerTest.includes(t.name.toLowerCase()) ||
          t.name.toLowerCase().includes(lowerTest) ||
          (lowerTest.includes('malaria') && t.code === 'LAB-MP') ||
          (lowerTest.includes('blood count') && t.code === 'LAB-FBC') ||
          (lowerTest.includes('lipid') && t.code === 'LAB-LIPID') ||
          (lowerTest.includes('urine') && t.code === 'LAB-URINE')
      ) || activeLabTariffs[0];
    const labUnitPrice = matchedLabTariff ? matchedLabTariff.unit_price : 6500;
    db.billing_charge_queue.unshift({
      id: crypto.randomUUID(),
      patient_id: con.patient_id,
      appointment_id: con.appointment_id,
      source_type: 'Laboratory',
      source_reference_id: labReq.id,
      tariff_id: matchedLabTariff?.id || null,
      category: 'Laboratory',
      description: `Lab Order ${code}: ${labReq.test_name}`,
      quantity: 1,
      unit_price: labUnitPrice,
      line_total: labUnitPrice,
      status: 'Pending',
      invoice_id: null,
      created_by: user.id,
      created_at: now,
    });

    const pat = db.patients.find((p) => p.id === con.patient_id);
    addNotification(db, {
      recipient_role: 'lab',
      title: 'New Laboratory Investigation Request',
      message: `${labReq.test_name} (${labReq.urgency}) ordered for ${pat?.full_name || 'Patient'} (${code}).`,
      category: 'laboratory',
      reference_id: labReq.id,
    });
    addNotification(db, {
      recipient_role: 'billing',
      title: 'Auto-Bill Queued (Laboratory)',
      message: `${labReq.test_name} for ${pat?.full_name || 'Patient'} queued for invoicing.`,
      category: 'billing',
      reference_id: labReq.id,
    });
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'LAB_REQUESTED',
      entity_type: 'laboratory_request',
      entity_id: code,
      details: `Ordered ${labReq.test_name} (${labReq.test_category}) for ${pat?.full_name || ''}.`,
    });
    saveDb(db);
    res.status(201).json({ request: labReq });
  });

  app.patch('/api/laboratory/requests/:id', requireAuth, requireRole('lab', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const labReq = db.laboratory_requests.find((r) => r.id === req.params.id);
    if (!labReq) {
      res.status(404).json({ error: 'Laboratory request not found.' });
      return;
    }

    const { status, findings, numeric_value, reference_range, interpretation, scientist_remarks } = req.body ?? {};
    const now = new Date().toISOString();
    const pat = db.patients.find((p) => p.id === labReq.patient_id);
    const doc = db.doctors.find((d) => d.id === labReq.doctor_id);

    if (status !== undefined) {
      const nextStatus = String(status) as LabStatus;
      if (!(nextStatus in ALLOWED_LAB_TRANSITIONS)) {
        res.status(400).json({ error: 'Invalid laboratory request status.' });
        return;
      }
      if (nextStatus !== labReq.status && !ALLOWED_LAB_TRANSITIONS[labReq.status].includes(nextStatus)) {
        res.status(400).json({
          error: `Invalid laboratory status transition from ${labReq.status} to ${nextStatus}.`,
        });
        return;
      }
    }

    if (interpretation && !ALLOWED_INTERPRETATIONS.has(String(interpretation))) {
      res.status(400).json({ error: 'Invalid laboratory result interpretation.' });
      return;
    }

    if (user.role === 'doctor') {
      const docRecord = db.doctors.find((d) => d.profile_id === user.id);
      if (!docRecord || labReq.doctor_id !== docRecord.id) {
        res.status(403).json({ error: 'Only the ordering consultant doctor may review this lab result.' });
        return;
      }
      if (status !== 'Reviewed' || findings !== undefined) {
        res.status(403).json({ error: 'Doctors may only mark completed lab results as Reviewed.' });
        return;
      }
    }

    if (user.role === 'lab' && status === 'Reviewed') {
      res.status(403).json({ error: 'Only a consultant doctor or administrator may mark lab results as Reviewed.' });
      return;
    }

    if (['lab', 'admin', 'super_admin'].includes(user.role) && status !== 'Reviewed') {
      if (labReq.status === 'Reviewed') {
        res.status(400).json({ error: 'Reviewed laboratory reports are locked and cannot be modified.' });
        return;
      }
      if (status === 'Completed' && (!findings || !String(findings).trim())) {
        res.status(400).json({ error: 'Diagnostic findings are required to complete a laboratory request.' });
        return;
      }
      if (status) {
        labReq.status = status;
        labReq.assigned_lab_staff = user.id;
      }
      if (findings && String(findings).trim()) {
        let result = db.laboratory_results.find((r) => r.lab_request_id === labReq.id);
        if (result) {
          result.findings = String(findings).trim();
          result.numeric_value = numeric_value ? String(numeric_value).trim() : null;
          result.reference_range = reference_range ? String(reference_range).trim() : null;
          result.interpretation = (interpretation || 'Normal') as 'Normal' | 'Abnormal' | 'Critical';
          result.scientist_remarks = scientist_remarks ? String(scientist_remarks).trim() : null;
          result.updated_at = now;
        } else {
          result = {
            id: crypto.randomUUID(),
            lab_request_id: labReq.id,
            recorded_by: user.id,
            findings: String(findings).trim(),
            numeric_value: numeric_value ? String(numeric_value).trim() : null,
            reference_range: reference_range ? String(reference_range).trim() : null,
            interpretation: (interpretation || 'Normal') as 'Normal' | 'Abnormal' | 'Critical',
            scientist_remarks: scientist_remarks ? String(scientist_remarks).trim() : null,
            reviewed_by_doctor: false,
            reviewed_at: null,
            created_at: now,
            updated_at: now,
          };
          db.laboratory_results.unshift(result);
        }
        labReq.status = 'Completed';
        labReq.assigned_lab_staff = user.id;

        if (doc) {
          addNotification(db, {
            recipient_user_id: doc.profile_id,
            title: 'Laboratory Results Ready for Review',
            message: `${labReq.test_name} results (${labReq.request_code}) for ${pat?.full_name || 'Patient'} are completed.`,
            category: 'laboratory',
            reference_id: labReq.id,
          });
        }
      }
    }

    if (['doctor', 'admin', 'super_admin'].includes(user.role) && status === 'Reviewed') {
      const result = db.laboratory_results.find((r) => r.lab_request_id === labReq.id);
      if (!result || labReq.status !== 'Completed') {
        res.status(400).json({ error: 'Only completed laboratory reports with recorded findings can be reviewed.' });
        return;
      }
      labReq.status = 'Reviewed';
      result.reviewed_by_doctor = true;
      result.reviewed_at = now;
      result.updated_at = now;
    }

    labReq.updated_at = now;
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'LAB_UPDATED',
      entity_type: 'laboratory_request',
      entity_id: labReq.request_code,
      details: `Laboratory request status updated to ${labReq.status}.`,
    });
    saveDb(db);
    res.json({ request: labReq });
  });

  // =========================================================================
  // PHARMACY: MEDICATIONS, PRESCRIPTIONS & DISPENSING
  // =========================================================================

  app.get('/api/pharmacy/medications', requireAuth, requireRole('pharmacy', 'doctor', 'nurse', 'admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    res.json({ medications: db.medications });
  });

  app.post('/api/pharmacy/medications', requireAuth, requireRole('pharmacy', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const { name, generic_name, category, dosage_form, strength, stock_quantity, reorder_level, unit_label, expiry_date } = req.body ?? {};
    if (!name || !generic_name || !category || !dosage_form || !strength) {
      res.status(400).json({ error: 'All medication specification fields are required.' });
      return;
    }
    const now = new Date().toISOString();
    const sku = `MED-${String(db.medications.length + 1).padStart(3, '0')}`;
    const med = {
      id: crypto.randomUUID(),
      sku,
      name: String(name).trim(),
      generic_name: String(generic_name).trim(),
      category: String(category).trim(),
      dosage_form: String(dosage_form).trim(),
      strength: String(strength).trim(),
      stock_quantity: Math.max(0, Number(stock_quantity || 0)),
      reorder_level: Math.max(0, Number(reorder_level || 20)),
      unit_label: unit_label ? String(unit_label).trim() : 'Packs',
      expiry_date: expiry_date || null,
      created_at: now,
      updated_at: now,
    };
    db.medications.unshift(med);
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'MEDICATION_ADDED',
      entity_type: 'medication',
      entity_id: sku,
      details: `Added ${med.name} (${med.stock_quantity} ${med.unit_label}) to inventory.`,
    });
    saveDb(db);
    res.status(201).json({ medication: med });
  });

  app.patch('/api/pharmacy/medications/:id', requireAuth, requireRole('pharmacy', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const med = db.medications.find((m) => m.id === req.params.id);
    if (!med) {
      res.status(404).json({ error: 'Medication not found.' });
      return;
    }
    const { stock_quantity, reorder_level, expiry_date } = req.body ?? {};
    if (stock_quantity !== undefined) med.stock_quantity = Math.max(0, Number(stock_quantity));
    if (reorder_level !== undefined) med.reorder_level = Math.max(0, Number(reorder_level));
    if (expiry_date !== undefined) med.expiry_date = expiry_date || null;
    med.updated_at = new Date().toISOString();

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'STOCK_UPDATED',
      entity_type: 'medication',
      entity_id: med.sku,
      details: `Updated ${med.name} stock to ${med.stock_quantity} ${med.unit_label}.`,
    });
    saveDb(db);
    res.json({ medication: med });
  });

  app.get('/api/pharmacy/adjustments', requireAuth, requireRole('pharmacy', 'admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const list = (db.pharmacy_stock_adjustments || [])
      .map((adj) => {
        const med = db.medications.find((m) => m.id === adj.medication_id);
        const actor = db.users.find((u) => u.id === adj.recorded_by);
        return {
          ...adj,
          medication_name: adj.medication_name || med?.name || 'Medication',
          medication_sku: adj.medication_sku || med?.sku || '',
          recorded_by_name: adj.recorded_by_name || actor?.full_name || 'Pharmacist',
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ adjustments: list });
  });

  app.post('/api/pharmacy/medications/:id/adjust', requireAuth, requireRole('pharmacy', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const med = db.medications.find((m) => m.id === req.params.id);
    if (!med) {
      res.status(404).json({ error: 'Medication not found.' });
      return;
    }

    const { adjustment_type, quantity, direction, batch_number, expiry_date, reason } = req.body ?? {};
    const ALLOWED_TYPES: StockAdjustmentType[] = [
      'Restock',
      'Expired Disposal',
      'Damaged',
      'Audit Correction',
    ];
    if (!ALLOWED_TYPES.includes(adjustment_type)) {
      res.status(400).json({ error: 'Invalid stock adjustment type.' });
      return;
    }
    const qty = Math.floor(Number(quantity));
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100000) {
      res.status(400).json({ error: 'Adjustment quantity must be a positive whole number.' });
      return;
    }
    const cleanReason = String(reason || '').trim().slice(0, 500);
    if (cleanReason.length < 3) {
      res.status(400).json({ error: 'Please enter a brief audit reason for this stock adjustment.' });
      return;
    }

    let delta = qty;
    if (adjustment_type === 'Expired Disposal' || adjustment_type === 'Damaged') {
      delta = -qty;
    } else if (adjustment_type === 'Audit Correction') {
      delta = direction === 'out' ? -qty : qty;
    }

    const prevStock = med.stock_quantity;
    const nextStock = prevStock + delta;
    if (nextStock < 0) {
      res.status(400).json({
        error: `Cannot deduct ${qty} ${med.unit_label} — only ${prevStock} currently in stock.`,
      });
      return;
    }

    const cleanBatch = batch_number ? String(batch_number).trim().slice(0, 80) : null;
    const cleanExpiry =
      expiry_date && isValidCalendarDate(String(expiry_date).trim())
        ? String(expiry_date).trim()
        : null;

    const now = new Date().toISOString();
    med.stock_quantity = nextStock;
    if (cleanExpiry && adjustment_type === 'Restock') {
      med.expiry_date = cleanExpiry;
    }
    med.updated_at = now;

    const adjustment: PharmacyStockAdjustment = {
      id: crypto.randomUUID(),
      medication_id: med.id,
      medication_name: med.name,
      medication_sku: med.sku,
      adjustment_type,
      quantity_delta: delta,
      previous_stock: prevStock,
      new_stock: nextStock,
      batch_number: cleanBatch,
      expiry_date: cleanExpiry || med.expiry_date || null,
      reason: cleanReason,
      recorded_by: user.id,
      recorded_by_name: user.full_name,
      created_at: now,
    };

    if (!Array.isArray(db.pharmacy_stock_adjustments)) db.pharmacy_stock_adjustments = [];
    db.pharmacy_stock_adjustments.unshift(adjustment);

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'STOCK_ADJUSTED',
      entity_type: 'medication',
      entity_id: med.sku,
      details: `${adjustment_type}: ${delta > 0 ? `+${delta}` : delta} ${med.unit_label} (${prevStock} -> ${nextStock}). ${cleanReason}`,
    });
    saveDb(db);
    res.status(201).json({ medication: med, adjustment });
  });

  app.get('/api/pharmacy/prescriptions', requireAuth, requireRole('pharmacy', 'doctor', 'admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const enriched = db.prescriptions.map((rx) => {
      const pat = db.patients.find((p) => p.id === rx.patient_id);
      const doc = db.doctors.find((d) => d.id === rx.doctor_id);
      const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
      const items = db.prescription_items.filter((it) => it.prescription_id === rx.id);
      const dispensing_records = db.pharmacy_dispensing.filter((d) => d.prescription_id === rx.id);
      return {
        ...rx,
        patient_name: pat?.full_name || 'Unknown',
        patient_hospital_number: pat?.hospital_number || '',
        doctor_name: docUser?.full_name || 'Medical Officer',
        items,
        dispensing_records,
      };
    });
    res.json({ prescriptions: enriched });
  });

  app.post('/api/pharmacy/prescriptions', requireAuth, requireRole('doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const { consultation_id, items } = req.body ?? {};
    const con = db.consultations.find((c) => c.id === consultation_id);
    if (!con) {
      res.status(404).json({ error: 'Consultation not found.' });
      return;
    }
    if (user.role === 'doctor') {
      const docRecord = db.doctors.find((d) => d.profile_id === user.id);
      if (!docRecord || con.doctor_id !== docRecord.id) {
        res.status(403).json({ error: 'Only the attending consultant doctor may issue prescriptions for this consultation.' });
        return;
      }
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'At least one prescribed medication item is required.' });
      return;
    }

    const validatedItems: Array<{
      medication_id: string | null;
      medication_name: string;
      dosage: string;
      frequency: string;
      duration: string;
      quantity_prescribed: number;
      instructions: string | null;
    }> = [];

    for (const item of items) {
      const qty = Number(item.quantity_prescribed);
      if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
        res.status(400).json({ error: 'Prescribed quantity must be a whole number between 1 and 1000.' });
        return;
      }
      let med = null;
      if (item.medication_id) {
        med = db.medications.find((m) => m.id === item.medication_id) || null;
        if (!med) {
          res.status(400).json({ error: 'Referenced formulary medication does not exist.' });
          return;
        }
      }
      validatedItems.push({
        medication_id: med ? med.id : null,
        medication_name: med ? med.name : String(item.medication_name || 'Prescribed Drug').trim(),
        dosage: String(item.dosage || 'As directed').trim(),
        frequency: String(item.frequency || 'Twice daily').trim(),
        duration: String(item.duration || '5 days').trim(),
        quantity_prescribed: qty,
        instructions: item.instructions ? String(item.instructions).trim() : null,
      });
    }

    const now = new Date().toISOString();
    const code = nextCode('RX', db.prescriptions.map((p) => p.prescription_code));
    const rx = {
      id: crypto.randomUUID(),
      prescription_code: code,
      consultation_id: con.id,
      patient_id: con.patient_id,
      doctor_id: con.doctor_id,
      status: 'Pending' as const,
      pharmacist_notes: null,
      created_at: now,
      updated_at: now,
    };
    db.prescriptions.unshift(rx);

    for (const vItem of validatedItems) {
      db.prescription_items.push({
        id: crypto.randomUUID(),
        prescription_id: rx.id,
        medication_id: vItem.medication_id,
        medication_name: vItem.medication_name,
        dosage: vItem.dosage,
        frequency: vItem.frequency,
        duration: vItem.duration,
        quantity_prescribed: vItem.quantity_prescribed,
        quantity_dispensed: 0,
        availability_status: 'Pending',
        instructions: vItem.instructions,
        created_at: now,
        updated_at: now,
      });
    }

    const pat = db.patients.find((p) => p.id === con.patient_id);
    addNotification(db, {
      recipient_role: 'pharmacy',
      title: 'New Prescription Issued',
      message: `Prescription ${code} issued for ${pat?.full_name || 'Patient'} (${validatedItems.length} medication item(s)).`,
      category: 'pharmacy',
      reference_id: rx.id,
    });
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'PRESCRIPTION_ISSUED',
      entity_type: 'prescription',
      entity_id: code,
      details: `Issued ${validatedItems.length} item(s) for ${pat?.full_name || 'Patient'}.`,
    });
    saveDb(db);
    res.status(201).json({ prescription: rx });
  });

  app.patch('/api/pharmacy/prescriptions/:id', requireAuth, requireRole('pharmacy', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const rx = db.prescriptions.find((p) => p.id === req.params.id);
    if (!rx) {
      res.status(404).json({ error: 'Prescription not found.' });
      return;
    }
    if (rx.status === 'Dispensed') {
      res.status(400).json({ error: 'Prescription has already been fully dispensed and cannot be altered.' });
      return;
    }

    const { status, pharmacist_notes, item_updates } = req.body ?? {};
    if (status !== undefined) {
      const nextStatus = String(status) as PrescriptionStatus;
      if (!(nextStatus in ALLOWED_PRESCRIPTION_TRANSITIONS)) {
        res.status(400).json({ error: 'Invalid prescription status.' });
        return;
      }
      if (nextStatus !== rx.status && !ALLOWED_PRESCRIPTION_TRANSITIONS[rx.status].includes(nextStatus)) {
        res.status(400).json({
          error: `Invalid prescription status transition from ${rx.status} to ${nextStatus}.`,
        });
        return;
      }
    }

    const now = new Date().toISOString();
    const rxItems = db.prescription_items.filter((it) => it.prescription_id === rx.id);
    const plannedUpdates: Array<{
      item: (typeof rxItems)[number];
      newDispensed: number;
      delta: number;
      availability_status: (typeof rxItems)[number]['availability_status'];
    }> = [];

    if (Array.isArray(item_updates)) {
      for (const upd of item_updates) {
        const item = rxItems.find((it) => it.id === upd.id);
        if (!item) {
          res.status(404).json({ error: 'Prescription item not found on this prescription.' });
          return;
        }
        const prevDispensed = item.quantity_dispensed;
        let newDispensed = prevDispensed;
        if (upd.quantity_dispensed !== undefined) {
          const parsed = Number(upd.quantity_dispensed);
          if (!Number.isInteger(parsed) || parsed < 0 || parsed > item.quantity_prescribed || parsed < prevDispensed) {
            res.status(400).json({ error: `Invalid dispensed quantity for ${item.medication_name}.` });
            return;
          }
          newDispensed = parsed;
        }
        const nextAvail =
          upd.availability_status ||
          (newDispensed >= item.quantity_prescribed ? 'Dispensed' : item.availability_status);
        plannedUpdates.push({
          item,
          newDispensed,
          delta: newDispensed - prevDispensed,
          availability_status: nextAvail,
        });
      }
    } else if (status === 'Dispensed') {
      for (const item of rxItems) {
        const remaining = Math.max(0, item.quantity_prescribed - item.quantity_dispensed);
        plannedUpdates.push({
          item,
          newDispensed: item.quantity_prescribed,
          delta: remaining,
          availability_status: 'Dispensed',
        });
      }
    } else if (status === 'Partially Dispensed') {
      for (const item of rxItems) {
        const remaining = Math.max(0, item.quantity_prescribed - item.quantity_dispensed);
        let delta = 0;
        if (remaining > 0) {
          if (item.medication_id) {
            const med = db.medications.find((m) => m.id === item.medication_id);
            delta = med ? Math.min(remaining, med.stock_quantity) : remaining;
          } else {
            delta = remaining;
          }
        }
        const newDispensed = item.quantity_dispensed + delta;
        plannedUpdates.push({
          item,
          newDispensed,
          delta,
          availability_status:
            newDispensed >= item.quantity_prescribed
              ? 'Dispensed'
              : newDispensed > 0
                ? 'Available'
                : 'Unavailable',
        });
      }
    }

    const stockNeededByMed = new Map<string, number>();
    for (const plan of plannedUpdates) {
      if (plan.delta > 0 && plan.item.medication_id) {
        stockNeededByMed.set(
          plan.item.medication_id,
          (stockNeededByMed.get(plan.item.medication_id) || 0) + plan.delta
        );
      }
    }
    for (const [medId, totalNeeded] of stockNeededByMed.entries()) {
      const med = db.medications.find((m) => m.id === medId);
      if (med && med.stock_quantity < totalNeeded) {
        res.status(400).json({ error: `Insufficient stock for ${med.name} (${med.stock_quantity} available, ${totalNeeded} required).` });
        return;
      }
    }

    let totalNewlyDispensed = 0;
    for (const plan of plannedUpdates) {
      if (plan.delta > 0 && plan.item.medication_id) {
        const med = db.medications.find((m) => m.id === plan.item.medication_id);
        if (med) {
          med.stock_quantity -= plan.delta;
          med.updated_at = now;
        }
      }
      totalNewlyDispensed += plan.delta;
      plan.item.quantity_dispensed = plan.newDispensed;
      plan.item.availability_status = plan.availability_status;
      plan.item.updated_at = now;
    }

    const allItemsFull = rxItems.length > 0 && rxItems.every((it) => it.quantity_dispensed >= it.quantity_prescribed);
    const anyItemDispensed = rxItems.some((it) => it.quantity_dispensed > 0);
    if (status) {
      rx.status = Array.isArray(item_updates) && status === 'Partially Dispensed' && allItemsFull ? 'Dispensed' : status;
    } else if (Array.isArray(item_updates)) {
      if (allItemsFull) rx.status = 'Dispensed';
      else if (anyItemDispensed) rx.status = 'Partially Dispensed';
    }

    if (pharmacist_notes !== undefined) rx.pharmacist_notes = pharmacist_notes ? String(pharmacist_notes).trim() : null;
    rx.updated_at = now;

    if (totalNewlyDispensed > 0 && (rx.status === 'Dispensed' || rx.status === 'Partially Dispensed')) {
      db.pharmacy_dispensing.unshift({
        id: crypto.randomUUID(),
        prescription_id: rx.id,
        dispensed_by: user.id,
        dispensed_by_name: user.full_name,
        dispensed_notes: rx.pharmacist_notes || `Dispensed ${totalNewlyDispensed} unit(s) (${rx.status})`,
        dispensed_at: now,
        created_at: now,
      });

      // Auto-billing handoff: queue dispensed prescription items for Billing & Cashier
      const pharmTariff = db.service_tariffs.find((t) => t.is_active && t.category === 'Pharmacy');
      const unitRate = pharmTariff ? pharmTariff.unit_price : 3500;
      const conForRx = db.consultations.find((c) => c.id === rx.consultation_id);
      for (const plan of plannedUpdates) {
        if (plan.delta > 0) {
          const lineTotal = Math.round(plan.delta * unitRate * 100) / 100;
          db.billing_charge_queue.unshift({
            id: crypto.randomUUID(),
            patient_id: rx.patient_id,
            appointment_id: conForRx?.appointment_id || null,
            source_type: 'Pharmacy',
            source_reference_id: rx.id,
            tariff_id: pharmTariff?.id || null,
            category: 'Pharmacy',
            description: `Dispensed (${rx.prescription_code}): ${plan.item.medication_name}`,
            quantity: plan.delta,
            unit_price: unitRate,
            line_total: lineTotal,
            status: 'Pending',
            invoice_id: null,
            created_by: user.id,
            created_at: now,
          });
        }
      }
      addNotification(db, {
        recipient_role: 'billing',
        title: 'Auto-Bill Queued (Pharmacy)',
        message: `Dispensed prescription ${rx.prescription_code} (${totalNewlyDispensed} unit(s)) queued for invoicing.`,
        category: 'billing',
        reference_id: rx.id,
      });
    }

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'PRESCRIPTION_UPDATED',
      entity_type: 'prescription',
      entity_id: rx.prescription_code,
      details: `Updated prescription status to ${rx.status} at Clinic Pharmacy.`,
    });
    saveDb(db);
    res.json({ prescription: rx });
  });

  // =========================================================================
  // BILLING, INVOICING & CASHIER PAYMENTS
  // =========================================================================

  function buildInvoiceRecord(db: ReturnType<typeof loadDb>, inv: ReturnType<typeof loadDb>['invoices'][number]): InvoiceRecord {
    const pat = db.patients.find((p) => p.id === inv.patient_id);
    const creator = db.users.find((u) => u.id === inv.created_by);
    const items = db.invoice_items.filter((i) => i.invoice_id === inv.id);
    const invPayments = db.payments
      .filter((p) => p.invoice_id === inv.id)
      .map((p) => ({
        ...p,
        invoice_number: inv.invoice_number,
        patient_name: pat?.full_name || 'Unknown Patient',
        patient_hospital_number: pat?.hospital_number || '',
      }))
      .sort((a, b) => b.paid_at.localeCompare(a.paid_at));
    return {
      ...inv,
      patient_name: pat?.full_name || 'Unknown Patient',
      patient_hospital_number: pat?.hospital_number || '',
      patient_category: pat?.patient_category || 'Outpatient',
      patient_member_id: pat?.member_id || null,
      created_by_name: creator?.full_name || 'Clinic Cashier',
      items,
      payments: invPayments,
    };
  }

  app.get('/api/billing/invoices', requireAuth, requireRole('billing', 'admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const today = new Date().toISOString().slice(0, 10);
    const enriched = db.invoices
      .map((inv) => buildInvoiceRecord(db, inv))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const validInvoices = db.invoices.filter((i) => i.status !== 'Voided');
    const validInvoiceIds = new Set(validInvoices.map((i) => i.id));
    const validPayments = db.payments.filter((p) => validInvoiceIds.has(p.invoice_id));

    const methodOrder: PaymentMethod[] = ['Cash', 'POS / Card', 'Bank Transfer', 'HMO Claim'];
    const by_method = methodOrder.map((method) => {
      const matching = validPayments.filter((p) => p.payment_method === method);
      return {
        method,
        total: matching.reduce((sum, p) => sum + p.amount, 0),
        count: matching.length,
      };
    });

    const summary: BillingSummary = {
      todays_collections: validPayments
        .filter((p) => p.paid_at.slice(0, 10) === today)
        .reduce((sum, p) => sum + p.amount, 0),
      total_collected: validPayments.reduce((sum, p) => sum + p.amount, 0),
      outstanding_balance: validInvoices.reduce((sum, i) => sum + i.balance_due, 0),
      hmo_receivables: validInvoices
        .filter((i) => i.billing_type === 'Corporate / HMO')
        .reduce((sum, i) => sum + i.balance_due, 0),
      paid_count: validInvoices.filter((i) => i.status === 'Paid').length,
      unpaid_count: validInvoices.filter((i) => i.status === 'Unpaid').length,
      partial_count: validInvoices.filter((i) => i.status === 'Partially Paid').length,
      by_method,
    };

    res.json({ invoices: enriched, summary });
  });

  app.post('/api/billing/invoices', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const { patient_id, appointment_id, billing_type, hmo_provider, discount_amount, notes, items } = req.body ?? {};

    const pat = db.patients.find((p) => p.id === patient_id);
    if (!pat) {
      res.status(404).json({ error: 'Selected patient was not found.' });
      return;
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'At least one billable service or medication line item is required.' });
      return;
    }

    const invId = crypto.randomUUID();
    const validatedItems: InvoiceItem[] = [];
    let subtotal = 0;

    for (const raw of items) {
      const desc = String(raw?.description || '').trim();
      const qty = Math.floor(Number(raw?.quantity));
      const unitPrice = Math.round(Number(raw?.unit_price) * 100) / 100;
      const cat = ALLOWED_INVOICE_CATEGORIES.has(raw?.category)
        ? (raw.category as InvoiceItemCategory)
        : 'Other';

      if (!desc || !Number.isFinite(qty) || qty < 1 || qty > 1000 || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 50_000_000) {
        res.status(400).json({ error: 'Every line item must include a description, valid quantity (>= 1), and non-negative unit price.' });
        return;
      }

      const lineTotal = Math.round(qty * unitPrice * 100) / 100;
      subtotal = Math.round((subtotal + lineTotal) * 100) / 100;
      validatedItems.push({
        id: crypto.randomUUID(),
        invoice_id: invId,
        category: cat,
        description: desc.slice(0, 200),
        quantity: qty,
        unit_price: unitPrice,
        line_total: lineTotal,
      });
    }

    const discount = Math.max(0, Math.round((Number(discount_amount) || 0) * 100) / 100);
    if (discount > subtotal) {
      res.status(400).json({ error: 'Discount cannot exceed the invoice subtotal.' });
      return;
    }

    const totalAmount = Math.round((subtotal - discount) * 100) / 100;
    const now = new Date().toISOString();
    const invoiceNumber = nextCode('INV', db.invoices.map((i) => i.invoice_number));

    const newInvoice = {
      id: invId,
      invoice_number: invoiceNumber,
      patient_id: pat.id,
      appointment_id: appointment_id ? String(appointment_id) : null,
      billing_type: billing_type === 'Corporate / HMO' ? ('Corporate / HMO' as const) : ('Self-Pay' as const),
      hmo_provider: hmo_provider ? String(hmo_provider).trim().slice(0, 140) : null,
      subtotal,
      discount_amount: discount,
      total_amount: totalAmount,
      amount_paid: 0,
      balance_due: totalAmount,
      status: totalAmount === 0 ? ('Paid' as const) : ('Unpaid' as const),
      notes: notes ? String(notes).trim().slice(0, 500) : null,
      created_by: user.id,
      created_at: now,
      updated_at: now,
    };

    db.invoices.unshift(newInvoice);
    db.invoice_items.push(...validatedItems);
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'INVOICE_CREATED',
      entity_type: 'invoice',
      entity_id: invoiceNumber,
      details: `Issued invoice ${invoiceNumber} for ${pat.full_name} totaling ${totalAmount}.`,
    });
    saveDb(db);
    res.status(201).json({ invoice: buildInvoiceRecord(db, newInvoice) });
  });

  app.post('/api/billing/invoices/:id/payments', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const inv = db.invoices.find((i) => i.id === req.params.id);
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    if (inv.status === 'Voided') {
      res.status(400).json({ error: 'Cannot record payment on a voided invoice.' });
      return;
    }
    if (inv.balance_due <= 0 || inv.status === 'Paid') {
      res.status(400).json({ error: 'This invoice has already been paid in full.' });
      return;
    }

    const { amount, payment_method, reference_code, notes } = req.body ?? {};
    const payAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      res.status(400).json({ error: 'Payment amount must be greater than zero.' });
      return;
    }
    if (payAmount > inv.balance_due + 0.01) {
      res.status(400).json({ error: `Payment amount exceeds remaining balance (${inv.balance_due}).` });
      return;
    }
    if (!ALLOWED_PAYMENT_METHODS.has(payment_method)) {
      res.status(400).json({ error: 'Invalid payment method selected.' });
      return;
    }

    const now = new Date().toISOString();
    const receiptNumber = nextCode('RCT', db.payments.map((p) => p.receipt_number));
    const payment: PaymentRecord = {
      id: crypto.randomUUID(),
      receipt_number: receiptNumber,
      invoice_id: inv.id,
      patient_id: inv.patient_id,
      amount: payAmount,
      payment_method,
      reference_code: reference_code ? String(reference_code).trim().slice(0, 100) : null,
      notes: notes ? String(notes).trim().slice(0, 400) : null,
      received_by: user.id,
      received_by_name: user.full_name,
      paid_at: now,
    };

    db.payments.unshift(payment);
    inv.amount_paid = Math.round((inv.amount_paid + payAmount) * 100) / 100;
    inv.balance_due = Math.max(0, Math.round((inv.total_amount - inv.amount_paid) * 100) / 100);
    inv.status = inv.balance_due === 0 ? 'Paid' : 'Partially Paid';
    inv.updated_at = now;

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'PAYMENT_RECORDED',
      entity_type: 'payment',
      entity_id: receiptNumber,
      details: `Recorded ${payment_method} payment of ${payAmount} against ${inv.invoice_number} (Status: ${inv.status}).`,
    });
    saveDb(db);
    res.status(201).json({ invoice: buildInvoiceRecord(db, inv), payment });
  });

  app.patch('/api/billing/invoices/:id/void', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const inv = db.invoices.find((i) => i.id === req.params.id);
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    if (inv.status === 'Voided') {
      res.status(400).json({ error: 'Invoice is already voided.' });
      return;
    }
    if (inv.amount_paid > 0 && user.role === 'billing') {
      res.status(403).json({ error: 'Only a Clinic Administrator can void an invoice with recorded payments.' });
      return;
    }

    const reason = String(req.body?.reason || '').trim();
    inv.status = 'Voided';
    inv.balance_due = 0;
    inv.notes = reason ? `${inv.notes ? `${inv.notes} · ` : ''}Voided: ${reason}` : inv.notes;
    inv.updated_at = new Date().toISOString();

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'INVOICE_VOIDED',
      entity_type: 'invoice',
      entity_id: inv.invoice_number,
      details: reason ? `Voided ${inv.invoice_number}: ${reason}` : `Voided ${inv.invoice_number}.`,
    });
    saveDb(db);
    res.json({ invoice: buildInvoiceRecord(db, inv) });
  });

  // =========================================================================
  // SERVICE TARIFFS (CLINIC PRICE CATALOG), AUTO-BILLING QUEUE & SHIFT REPORT
  // =========================================================================

  app.get('/api/billing/tariffs', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const isAdminOrBilling = ['billing', 'admin', 'super_admin'].includes(req.currentUser!.role);
    const list = isAdminOrBilling
      ? db.service_tariffs
      : db.service_tariffs.filter((t) => t.is_active);
    res.json({ tariffs: list });
  });

  app.post('/api/billing/tariffs', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const { code, name, category, unit_price } = req.body ?? {};
    const cleanCode = String(code || '').trim().toUpperCase().slice(0, 32);
    const cleanName = String(name || '').trim().slice(0, 160);
    const price = Math.round(Number(unit_price) * 100) / 100;
    if (!cleanCode || !cleanName || !Number.isFinite(price) || price < 0 || price > 50_000_000) {
      res.status(400).json({ error: 'Valid tariff code, service name, and non-negative unit price are required.' });
      return;
    }
    if (db.service_tariffs.some((t) => t.code === cleanCode)) {
      res.status(409).json({ error: `Tariff code ${cleanCode} already exists.` });
      return;
    }
    const cat: InvoiceItemCategory = ALLOWED_INVOICE_CATEGORIES.has(category) ? category : 'Other';
    const now = new Date().toISOString();
    const tariff: ServiceTariff = {
      id: crypto.randomUUID(),
      code: cleanCode,
      name: cleanName,
      category: cat,
      unit_price: price,
      is_active: true,
      created_at: now,
      updated_at: now,
    };
    db.service_tariffs.push(tariff);
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'TARIFF_CREATED',
      entity_type: 'service_tariff',
      entity_id: cleanCode,
      details: `Added tariff ${cleanName} (${cat}) at ₦${price}.`,
    });
    saveDb(db);
    res.status(201).json({ tariff });
  });

  app.patch('/api/billing/tariffs/:id', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const tariff = db.service_tariffs.find((t) => t.id === req.params.id);
    if (!tariff) {
      res.status(404).json({ error: 'Service tariff not found.' });
      return;
    }
    const { name, category, unit_price, is_active } = req.body ?? {};
    if (name !== undefined && String(name).trim()) {
      tariff.name = String(name).trim().slice(0, 160);
    }
    if (category !== undefined && ALLOWED_INVOICE_CATEGORIES.has(category)) {
      tariff.category = category;
    }
    if (unit_price !== undefined) {
      const price = Math.round(Number(unit_price) * 100) / 100;
      if (!Number.isFinite(price) || price < 0 || price > 50_000_000) {
        res.status(400).json({ error: 'Unit price must be a valid non-negative amount.' });
        return;
      }
      tariff.unit_price = price;
    }
    if (typeof is_active === 'boolean') {
      tariff.is_active = is_active;
    }
    tariff.updated_at = new Date().toISOString();
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'TARIFF_UPDATED',
      entity_type: 'service_tariff',
      entity_id: tariff.code,
      details: `Updated tariff ${tariff.name} (₦${tariff.unit_price}, active: ${tariff.is_active}).`,
    });
    saveDb(db);
    res.json({ tariff });
  });

  app.get('/api/billing/pending-charges', requireAuth, requireRole('billing', 'admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const enriched: PendingBillingCharge[] = db.billing_charge_queue
      .map((chg) => {
        const pat = db.patients.find((p) => p.id === chg.patient_id);
        const creator = chg.created_by ? db.users.find((u) => u.id === chg.created_by) : null;
        return {
          ...chg,
          patient_name: pat?.full_name || 'Unknown Patient',
          patient_hospital_number: pat?.hospital_number || '',
          patient_category: pat?.patient_category || 'Outpatient',
          created_by_name: creator?.full_name || 'Clinical Staff',
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ charges: enriched });
  });

  app.post('/api/billing/pending-charges/convert', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const { patient_id, charge_ids, billing_type, hmo_provider, discount_amount, notes } = req.body ?? {};
    const pat = db.patients.find((p) => p.id === patient_id);
    if (!pat) {
      res.status(404).json({ error: 'Selected patient was not found.' });
      return;
    }
    if (!Array.isArray(charge_ids) || charge_ids.length === 0) {
      res.status(400).json({ error: 'Select at least one pending charge to convert.' });
      return;
    }

    const idSet = new Set(charge_ids.map(String));
    const selectedCharges = db.billing_charge_queue.filter(
      (c) => idSet.has(c.id) && c.patient_id === pat.id && c.status === 'Pending'
    );
    if (selectedCharges.length === 0) {
      res.status(400).json({ error: 'No eligible pending charges were found for this patient.' });
      return;
    }

    const invId = crypto.randomUUID();
    const now = new Date().toISOString();
    let subtotal = 0;
    const invItems: InvoiceItem[] = selectedCharges.map((chg) => {
      const lineTotal = Math.round(chg.quantity * chg.unit_price * 100) / 100;
      subtotal = Math.round((subtotal + lineTotal) * 100) / 100;
      return {
        id: crypto.randomUUID(),
        invoice_id: invId,
        category: chg.category,
        description: chg.description,
        quantity: chg.quantity,
        unit_price: chg.unit_price,
        line_total: lineTotal,
      };
    });

    const discount = Math.max(0, Math.round((Number(discount_amount) || 0) * 100) / 100);
    if (discount > subtotal) {
      res.status(400).json({ error: 'Discount cannot exceed the total charge amount.' });
      return;
    }

    const totalAmount = Math.round((subtotal - discount) * 100) / 100;
    const invoiceNumber = nextCode('INV', db.invoices.map((i) => i.invoice_number));

    const newInvoice = {
      id: invId,
      invoice_number: invoiceNumber,
      patient_id: pat.id,
      appointment_id: selectedCharges.find((c) => c.appointment_id)?.appointment_id || null,
      billing_type: billing_type === 'Corporate / HMO' ? ('Corporate / HMO' as const) : ('Self-Pay' as const),
      hmo_provider: hmo_provider ? String(hmo_provider).trim().slice(0, 140) : null,
      subtotal,
      discount_amount: discount,
      total_amount: totalAmount,
      amount_paid: 0,
      balance_due: totalAmount,
      status: totalAmount === 0 ? ('Paid' as const) : ('Unpaid' as const),
      notes: notes ? String(notes).trim().slice(0, 500) : 'Converted from automated clinical charge queue.',
      created_by: user.id,
      created_at: now,
      updated_at: now,
    };

    db.invoices.unshift(newInvoice);
    db.invoice_items.push(...invItems);
    for (const chg of selectedCharges) {
      chg.status = 'Billed';
      chg.invoice_id = invId;
    }

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'AUTO_BILL_CONVERTED',
      entity_type: 'invoice',
      entity_id: invoiceNumber,
      details: `Converted ${selectedCharges.length} pending clinical charge(s) into ${invoiceNumber} (₦${totalAmount}).`,
    });
    saveDb(db);
    res.status(201).json({ invoice: buildInvoiceRecord(db, newInvoice) });
  });

  app.patch('/api/billing/pending-charges/:id/waive', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const chg = db.billing_charge_queue.find((c) => c.id === req.params.id);
    if (!chg) {
      res.status(404).json({ error: 'Pending charge not found.' });
      return;
    }
    if (chg.status !== 'Pending') {
      res.status(400).json({ error: 'Only pending charges can be waived.' });
      return;
    }
    chg.status = 'Waived';
    const reason = String(req.body?.reason || '').trim();
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'PENDING_CHARGE_WAIVED',
      entity_type: 'billing_charge',
      entity_id: chg.id,
      details: `Waived pending charge "${chg.description}" (₦${chg.line_total})${reason ? `: ${reason}` : ''}.`,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  app.get('/api/billing/shift-report', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const rawDate = String(req.query.date || '').trim();
    const reportDate = VALID_DATE_REGEX.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);

    const validInvoiceIds = new Set(db.invoices.filter((i) => i.status !== 'Voided').map((i) => i.id));
    const matchingPayments = db.payments
      .filter((p) => validInvoiceIds.has(p.invoice_id) && p.paid_at.slice(0, 10) === reportDate)
      .map((p) => {
        const inv = db.invoices.find((i) => i.id === p.invoice_id);
        const pat = db.patients.find((pt) => pt.id === p.patient_id);
        return {
          ...p,
          invoice_number: inv?.invoice_number || '',
          patient_name: pat?.full_name || 'Clinic Patient',
          patient_hospital_number: pat?.hospital_number || '',
        };
      })
      .sort((a, b) => b.paid_at.localeCompare(a.paid_at));

    const cashierMap = new Map<
      string,
      {
        cashier_id: string;
        cashier_name: string;
        receipt_count: number;
        cash_total: number;
        pos_total: number;
        transfer_total: number;
        hmo_total: number;
        grand_total: number;
      }
    >();

    let cashTotal = 0;
    let posTotal = 0;
    let transferTotal = 0;
    let hmoTotal = 0;

    for (const p of matchingPayments) {
      const cid = p.received_by || 'unknown';
      const cname = p.received_by_name || 'Billing Officer';
      const row = cashierMap.get(cid) || {
        cashier_id: cid,
        cashier_name: cname,
        receipt_count: 0,
        cash_total: 0,
        pos_total: 0,
        transfer_total: 0,
        hmo_total: 0,
        grand_total: 0,
      };
      row.receipt_count += 1;
      row.grand_total = Math.round((row.grand_total + p.amount) * 100) / 100;
      if (p.payment_method === 'Cash') {
        row.cash_total += p.amount;
        cashTotal += p.amount;
      } else if (p.payment_method === 'POS / Card') {
        row.pos_total += p.amount;
        posTotal += p.amount;
      } else if (p.payment_method === 'Bank Transfer') {
        row.transfer_total += p.amount;
        transferTotal += p.amount;
      } else {
        row.hmo_total += p.amount;
        hmoTotal += p.amount;
      }
      cashierMap.set(cid, row);
    }

    const report: ShiftClosingReport = {
      report_date: reportDate,
      total_receipts: matchingPayments.length,
      cash_total: Math.round(cashTotal * 100) / 100,
      pos_total: Math.round(posTotal * 100) / 100,
      transfer_total: Math.round(transferTotal * 100) / 100,
      hmo_total: Math.round(hmoTotal * 100) / 100,
      grand_total: Math.round((cashTotal + posTotal + transferTotal + hmoTotal) * 100) / 100,
      cashiers: Array.from(cashierMap.values()).sort((a, b) => b.grand_total - a.grand_total),
      receipts: matchingPayments,
    };

    res.json({ report });
  });

  app.get('/api/billing/hmo-claims', requireAuth, requireRole('billing', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const providerFilter = String(req.query.provider || '').trim();
    const rawFrom = String(req.query.from || '').trim();
    const rawTo = String(req.query.to || '').trim();
    const fromDate = VALID_DATE_REGEX.test(rawFrom) ? rawFrom : null;
    const toDate = VALID_DATE_REGEX.test(rawTo) ? rawTo : null;

    const allHmoInvoices = db.invoices
      .filter((inv) => inv.status !== 'Voided' && inv.billing_type === 'Corporate / HMO')
      .filter((inv) => {
        const d = inv.created_at.slice(0, 10);
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        return true;
      })
      .map((inv) => buildInvoiceRecord(db, inv))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const providerMap = new Map<
      string,
      {
        provider_name: string;
        invoice_count: number;
        unpaid_count: number;
        settled_count: number;
        total_billed: number;
        total_settled: number;
        outstanding_balance: number;
      }
    >();

    for (const inv of allHmoInvoices) {
      const pname = (inv.hmo_provider || '').trim() || 'Unspecified HMO / Corporate';
      const entry = providerMap.get(pname) || {
        provider_name: pname,
        invoice_count: 0,
        unpaid_count: 0,
        settled_count: 0,
        total_billed: 0,
        total_settled: 0,
        outstanding_balance: 0,
      };
      entry.invoice_count += 1;
      if (inv.status === 'Paid') entry.settled_count += 1;
      else entry.unpaid_count += 1;
      entry.total_billed = Math.round((entry.total_billed + inv.total_amount) * 100) / 100;
      entry.total_settled = Math.round((entry.total_settled + inv.amount_paid) * 100) / 100;
      entry.outstanding_balance = Math.round((entry.outstanding_balance + inv.balance_due) * 100) / 100;
      providerMap.set(pname, entry);
    }

    const filteredInvoices = providerFilter
      ? allHmoInvoices.filter(
          (inv) =>
            ((inv.hmo_provider || '').trim() || 'Unspecified HMO / Corporate').toLowerCase() ===
            providerFilter.toLowerCase()
        )
      : allHmoInvoices;

    const total_billed = Math.round(
      filteredInvoices.reduce((acc, i) => acc + i.total_amount, 0) * 100
    ) / 100;
    const total_settled = Math.round(
      filteredInvoices.reduce((acc, i) => acc + i.amount_paid, 0) * 100
    ) / 100;
    const outstanding_balance = Math.round(
      filteredInvoices.reduce((acc, i) => acc + i.balance_due, 0) * 100
    ) / 100;

    const report: HmoClaimsReport = {
      from_date: fromDate,
      to_date: toDate,
      provider_filter: providerFilter || null,
      total_billed,
      total_settled,
      outstanding_balance,
      invoice_count: filteredInvoices.length,
      providers: Array.from(providerMap.values()).sort(
        (a, b) => b.outstanding_balance - a.outstanding_balance
      ),
      invoices: filteredInvoices,
    };

    res.json({ report });
  });

  // =========================================================================
  // INPATIENT WARDS, BED BOARD & ADMISSIONS
  // =========================================================================

  function computeStayDays(admittedAt: string, endIso?: string | null): number {
    const startMs = new Date(admittedAt).getTime();
    const endMs = endIso ? new Date(endIso).getTime() : Date.now();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 1;
    return Math.max(1, Math.ceil((endMs - startMs) / (1000 * 60 * 60 * 24)));
  }

  function enrichAdmission(db: ReturnType<typeof loadDb>, adm: ReturnType<typeof loadDb>['admissions'][number]): WardAdmission {
    const pat = db.patients.find((p) => p.id === adm.patient_id);
    const ward = db.wards.find((w) => w.id === adm.ward_id);
    const bed = db.beds.find((b) => b.id === adm.bed_id);
    const doc = adm.admitting_doctor_id ? db.doctors.find((d) => d.id === adm.admitting_doctor_id) : null;
    const docUser = doc ? db.users.find((u) => u.id === doc.profile_id) : null;
    const admittedBy = db.users.find((u) => u.id === adm.admitted_by);
    const days = computeStayDays(adm.admitted_at, adm.discharged_at);
    const rounds = db.ward_rounds
      .filter((r) => r.admission_id === adm.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    return {
      ...adm,
      patient_name: pat?.full_name || 'Unknown Patient',
      patient_hospital_number: pat?.hospital_number || '',
      patient_category: pat?.patient_category || 'Inpatient',
      ward_name: ward?.name || 'Clinic Ward',
      bed_number: bed?.bed_number || '',
      admitting_doctor_name: docUser?.full_name || null,
      admitted_by_name: admittedBy?.full_name || 'Clinic Staff',
      days_admitted: days,
      estimated_bed_charge: Math.round(days * adm.daily_rate * 100) / 100,
      rounds,
    };
  }

  app.get('/api/wards', requireAuth, requireRole('nurse', 'doctor', 'billing', 'admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const enrichedAdmissions = db.admissions
      .map((a) => enrichAdmission(db, a))
      .sort((a, b) => b.admitted_at.localeCompare(a.admitted_at));
    const admissionById = new Map(enrichedAdmissions.map((a) => [a.id, a]));

    const wards = db.wards.map((ward) => ({
      ...ward,
      beds: db.beds
        .filter((b) => b.ward_id === ward.id)
        .map((b) => ({
          ...b,
          current_admission: b.current_admission_id ? admissionById.get(b.current_admission_id) || null : null,
        })),
    }));

    const stats = {
      total_beds: db.beds.length,
      occupied_beds: db.beds.filter((b) => b.status === 'Occupied').length,
      available_beds: db.beds.filter((b) => b.status === 'Available').length,
      maintenance_beds: db.beds.filter((b) => b.status === 'Maintenance').length,
      active_admissions: db.admissions.filter((a) => a.status === 'Admitted').length,
    };

    res.json({ wards, admissions: enrichedAdmissions, stats });
  });

  app.post('/api/wards/admissions', requireAuth, requireRole('nurse', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const { patient_id, bed_id, admitting_doctor_id, admitting_diagnosis } = req.body ?? {};
    const pat = db.patients.find((p) => p.id === patient_id);
    if (!pat || pat.is_active === false) {
      res.status(404).json({ error: 'Selected active patient was not found.' });
      return;
    }
    if (db.admissions.some((a) => a.patient_id === pat.id && a.status === 'Admitted')) {
      res.status(409).json({ error: `${pat.full_name} is already admitted to a clinic bed.` });
      return;
    }
    const bed = db.beds.find((b) => b.id === bed_id);
    if (!bed) {
      res.status(404).json({ error: 'Selected bed was not found.' });
      return;
    }
    if (bed.status !== 'Available') {
      res.status(409).json({ error: `Bed ${bed.bed_number} is currently ${bed.status}. Select an available bed.` });
      return;
    }
    const ward = db.wards.find((w) => w.id === bed.ward_id);
    if (!ward) {
      res.status(404).json({ error: 'Associated ward was not found.' });
      return;
    }
    const diagnosis = String(admitting_diagnosis || '').trim();
    if (!diagnosis) {
      res.status(400).json({ error: 'Admitting diagnosis or clinical indication is required.' });
      return;
    }

    const now = new Date().toISOString();
    const code = nextCode('ADM', db.admissions.map((a) => a.admission_code));
    const adm = {
      id: crypto.randomUUID(),
      admission_code: code,
      patient_id: pat.id,
      ward_id: ward.id,
      bed_id: bed.id,
      admitting_doctor_id: admitting_doctor_id ? String(admitting_doctor_id) : null,
      admitting_diagnosis: diagnosis.slice(0, 300),
      daily_rate: ward.daily_rate,
      status: 'Admitted' as const,
      admitted_at: now,
      discharged_at: null,
      discharge_summary: null,
      admitted_by: user.id,
      discharged_by: null,
      created_at: now,
      updated_at: now,
    };

    db.admissions.unshift(adm);
    bed.status = 'Occupied';
    bed.current_admission_id = adm.id;
    bed.updated_at = now;

    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'PATIENT_ADMITTED',
      entity_type: 'admission',
      entity_id: code,
      details: `Admitted ${pat.full_name} to ${ward.name} (${bed.bed_number}) — ${diagnosis}.`,
    });
    saveDb(db);
    res.status(201).json({ admission: enrichAdmission(db, adm) });
  });

  app.post('/api/wards/admissions/:id/rounds', requireAuth, requireRole('nurse', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const adm = db.admissions.find((a) => a.id === req.params.id);
    if (!adm) {
      res.status(404).json({ error: 'Admission record not found.' });
      return;
    }
    if (adm.status !== 'Admitted') {
      res.status(400).json({ error: 'Cannot add ward round notes to a discharged admission.' });
      return;
    }
    const { note_type, clinical_note } = req.body ?? {};
    const noteText = String(clinical_note || '').trim();
    if (!noteText) {
      res.status(400).json({ error: 'Clinical round note text is required.' });
      return;
    }
    const allowedTypes = new Set<WardRoundNoteType>(['Nursing Round', 'Doctor Round', 'Medication Given', 'Vitals Check']);
    const safeType: WardRoundNoteType = allowedTypes.has(note_type) ? note_type : 'Nursing Round';

    const note: WardRoundNote = {
      id: crypto.randomUUID(),
      admission_id: adm.id,
      recorded_by: user.id,
      recorded_by_name: user.full_name,
      note_type: safeType,
      clinical_note: noteText.slice(0, 1000),
      created_at: new Date().toISOString(),
    };
    db.ward_rounds.unshift(note);
    adm.updated_at = note.created_at;
    saveDb(db);
    res.status(201).json({ note });
  });

  app.post('/api/wards/admissions/:id/discharge', requireAuth, requireRole('nurse', 'doctor', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const adm = db.admissions.find((a) => a.id === req.params.id);
    if (!adm) {
      res.status(404).json({ error: 'Admission record not found.' });
      return;
    }
    if (adm.status !== 'Admitted') {
      res.status(400).json({ error: 'Patient has already been discharged.' });
      return;
    }
    const summary = String(req.body?.discharge_summary || '').trim();
    if (!summary) {
      res.status(400).json({ error: 'Discharge summary is required.' });
      return;
    }

    const now = new Date().toISOString();
    adm.status = 'Discharged';
    adm.discharged_at = now;
    adm.discharge_summary = summary.slice(0, 1000);
    adm.discharged_by = user.id;
    adm.updated_at = now;

    const bed = db.beds.find((b) => b.id === adm.bed_id);
    if (bed) {
      bed.status = 'Available';
      bed.current_admission_id = null;
      bed.updated_at = now;
    }

    const ward = db.wards.find((w) => w.id === adm.ward_id);
    const pat = db.patients.find((p) => p.id === adm.patient_id);
    const days = computeStayDays(adm.admitted_at, now);
    const bedTotal = Math.round(days * adm.daily_rate * 100) / 100;

    const pendingCharge: PendingBillingCharge = {
      id: crypto.randomUUID(),
      patient_id: adm.patient_id,
      appointment_id: null,
      source_type: 'Ward / Bed',
      source_reference_id: adm.id,
      tariff_id: null,
      category: 'Ward / Bed',
      description: `Inpatient Stay (${adm.admission_code}): ${ward?.name || 'Ward'} Bed ${bed?.bed_number || ''} (${days} day${days === 1 ? '' : 's'})`,
      quantity: days,
      unit_price: adm.daily_rate,
      line_total: bedTotal,
      status: 'Pending',
      invoice_id: null,
      created_by: user.id,
      created_at: now,
    };
    db.billing_charge_queue.unshift(pendingCharge);

    addNotification(db, {
      recipient_role: 'billing',
      title: 'Inpatient Discharge Auto-Bill Queued',
      message: `${pat?.full_name || 'Patient'} discharged from ${ward?.name || 'Ward'} (${days} day(s) · ₦${bedTotal.toLocaleString()}).`,
      category: 'billing',
      reference_id: adm.id,
    });
    addActivityLog(db, {
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      action: 'PATIENT_DISCHARGED',
      entity_type: 'admission',
      entity_id: adm.admission_code,
      details: `Discharged ${pat?.full_name || 'Patient'} after ${days} day(s); queued ₦${bedTotal} ward charge.`,
    });
    saveDb(db);
    res.json({ admission: enrichAdmission(db, adm), pending_charge: pendingCharge });
  });

  app.patch('/api/wards/beds/:id', requireAuth, requireRole('nurse', 'admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const bed = db.beds.find((b) => b.id === req.params.id);
    if (!bed) {
      res.status(404).json({ error: 'Bed not found.' });
      return;
    }
    if (bed.status === 'Occupied') {
      res.status(409).json({ error: 'Cannot change status of an occupied bed. Discharge the patient first.' });
      return;
    }
    const nextStatus = req.body?.status;
    if (nextStatus !== 'Available' && nextStatus !== 'Maintenance') {
      res.status(400).json({ error: 'Bed status must be Available or Maintenance.' });
      return;
    }
    bed.status = nextStatus;
    bed.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ ok: true });
  });

  // =========================================================================
  // NOTIFICATIONS
  // =========================================================================

  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const list = db.notifications.filter(
      (n) => n.recipient_user_id === user.id || (n.recipient_role && n.recipient_role === user.role)
    );
    res.json({ notifications: list });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    const notif = db.notifications.find((n) => n.id === req.params.id);
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const isOwner = notif.recipient_user_id === user.id;
    const isAuthorizedRole =
      notif.recipient_user_id === null && notif.recipient_role !== null && notif.recipient_role === user.role;
    if (!isOwner && !isAuthorizedRole) {
      res.status(403).json({ error: 'You do not have permission to update this notification.' });
      return;
    }
    notif.is_read = true;
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const user = req.currentUser!;
    for (const n of db.notifications) {
      if (n.recipient_user_id === user.id || (n.recipient_user_id === null && n.recipient_role === user.role)) {
        n.is_read = true;
      }
    }
    saveDb(db);
    res.json({ ok: true });
  });

  // =========================================================================
  // ADMINISTRATOR & SUPER ADMIN ROUTES
  // =========================================================================

  app.get('/api/admin/overview', requireAuth, requireRole('admin', 'super_admin'), (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const today = new Date().toISOString().slice(0, 10);
    const staff = db.users.map((u) => {
      const doc = db.doctors.find((d) => d.profile_id === u.id);
      const dept = doc ? db.departments.find((d) => d.id === doc.department_id) : null;
      const priv = db.privileged_accounts.find((p) => p.user_id === u.id);
      return {
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        phone: u.phone,
        role: u.role,
        is_active: u.is_active,
        login_username: priv?.login_username || null,
        department_id: doc?.department_id || null,
        department_name: dept?.name || null,
        specialization: doc?.specialization || null,
        staff_code: doc?.staff_code || null,
        consultation_room: doc?.consultation_room || null,
        created_at: u.created_at,
      };
    });

    const managedPatients = db.patients
      .map(mapManagedPatient)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const activePatientsCount = managedPatients.filter((p) => p.is_active).length;
    const hmoPatientsCount = managedPatients.filter(
      (p) => p.patient_category === 'Corporate / HMO' || Boolean(p.member_id)
    ).length;

    const validInvoices = db.invoices.filter((i) => i.status !== 'Voided');
    const validInvoiceIds = new Set(validInvoices.map((i) => i.id));
    const totalRevenue = db.payments
      .filter((p) => validInvoiceIds.has(p.invoice_id))
      .reduce((sum, p) => sum + p.amount, 0);
    const outstandingBalance = validInvoices.reduce((sum, i) => sum + i.balance_due, 0);

    res.json({
      stats: {
        total_patients: managedPatients.length,
        active_patients: activePatientsCount,
        archived_patients: managedPatients.length - activePatientsCount,
        hmo_patients: hmoPatientsCount,
        total_staff: staff.length,
        total_appointments: db.appointments.length,
        todays_appointments: db.appointments.filter((a) => a.appointment_date === today).length,
        pending_labs: db.laboratory_requests.filter((l) => l.status !== 'Completed' && l.status !== 'Reviewed').length,
        pending_prescriptions: db.prescriptions.filter((p) => p.status === 'Pending').length,
        low_stock_medications: db.medications.filter((m) => m.stock_quantity <= m.reorder_level).length,
        total_revenue: totalRevenue,
        outstanding_balance: outstandingBalance,
        active_admissions: db.admissions.filter((a) => a.status === 'Admitted').length,
        available_beds: db.beds.filter((b) => b.status === 'Available').length,
        pending_auto_bills: db.billing_charge_queue.filter((c) => c.status === 'Pending').length,
      },
      staff,
      patients: managedPatients,
      departments: db.departments,
      activity_logs: db.activity_logs.slice(0, 100),
      settings: db.system_settings,
    });
  });

  app.all('/api/admin/patients', (req: AuthedRequest, res: Response) => {
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (!['GET', 'POST', 'PUT', 'PATCH'].includes(req.method)) {
      res.status(405).json({ error: 'Method not allowed. Use GET, POST, PUT, or PATCH.' });
      return;
    }

    requireAuth(req, res, () => {
      requireRole('admin', 'super_admin')(req, res, () => {
        const db = loadDb();
        const admin = req.currentUser!;

        if (req.method === 'GET') {
          const detailPatientId = String(req.query.patient_id || '').trim();
          if (detailPatientId) {
            const pat = db.patients.find((p) => p.id === detailPatientId);
            if (!pat) {
              res.status(404).json({ error: 'Patient file not found.' });
              return;
            }
            const appts = db.appointments.filter((a) => a.patient_id === pat.id);
            const vitals = db.vitals.filter((v) => v.patient_id === pat.id);
            const cons = db.consultations.filter((c) => c.patient_id === pat.id);
            const labs = db.laboratory_requests.filter((l) => l.patient_id === pat.id);
            const rxs = db.prescriptions.filter((r) => r.patient_id === pat.id);

            res.json({
              patient: {
                ...mapManagedPatient(pat),
                clinical_summary: {
                  appointments_count: appts.length,
                  vitals_count: vitals.length,
                  consultations_count: cons.length,
                  lab_requests_count: labs.length,
                  prescriptions_count: rxs.length,
                },
                recent_appointments: appts.slice(0, 5).map((a) => ({
                  id: a.id,
                  appointment_code: a.appointment_code,
                  consultation_category: a.consultation_category,
                  appointment_date: a.appointment_date,
                  appointment_time: a.appointment_time,
                  status: a.status,
                })),
                recent_consultations: cons.slice(0, 5).map((c) => ({
                  id: c.id,
                  diagnosis: c.diagnosis,
                  status: c.status,
                  created_at: c.created_at,
                })),
                recent_prescriptions: rxs.slice(0, 5).map((r) => ({
                  id: r.id,
                  prescription_code: r.prescription_code,
                  status: r.status,
                  created_at: r.created_at,
                })),
              },
            });
            return;
          }

          const patients = db.patients
            .map(mapManagedPatient)
            .sort((a, b) => b.created_at.localeCompare(a.created_at));
          const activeCount = patients.filter((p) => p.is_active).length;
          const hmoCount = patients.filter(
            (p) => p.patient_category === 'Corporate / HMO' || Boolean(p.member_id)
          ).length;

          res.json({
            patients,
            stats: {
              total_patients: patients.length,
              active_patients: activeCount,
              archived_patients: patients.length - activeCount,
              hmo_patients: hmoCount,
            },
          });
          return;
        }

        if (req.method === 'PATCH') {
          const { patient_id, is_active } = req.body ?? {};
          const targetId = String(patient_id || '').trim();
          if (!targetId || typeof is_active !== 'boolean') {
            res.status(400).json({ error: 'patient_id and boolean is_active are required.' });
            return;
          }
          const target = db.patients.find((p) => p.id === targetId);
          if (!target) {
            res.status(404).json({ error: 'Patient file not found.' });
            return;
          }
          target.is_active = is_active;
          target.updated_at = new Date().toISOString();
          addActivityLog(db, {
            actor_id: admin.id,
            actor_name: admin.full_name,
            actor_role: admin.role,
            action: is_active ? 'PATIENT_FILE_RESTORED' : 'PATIENT_FILE_ARCHIVED',
            entity_type: 'patient',
            entity_id: target.hospital_number,
            details: `${is_active ? 'Restored' : 'Archived'} clinical file for ${target.full_name}.`,
          });
          saveDb(db);
          res.json({ ok: true, patient_id: target.id, is_active: target.is_active });
          return;
        }

        if (req.method === 'PUT') {
          const {
            patient_id,
            full_name,
            phone,
            email,
            patient_category,
            member_id,
            clinic_unit,
            gender,
            date_of_birth,
            address,
            blood_group,
            genotype,
            allergies,
            emergency_contact_name,
            emergency_contact_phone,
          } = req.body ?? {};

          const pat = db.patients.find((p) => p.id === String(patient_id || '').trim());
          if (!pat) {
            res.status(404).json({ error: 'Patient record not found.' });
            return;
          }

          const cleanName = String(full_name || '').trim();
          const cleanPhone = String(phone || '').trim();
          const cleanEmail = email ? String(email).trim().toLowerCase() : null;
          const cleanMemberId = member_id ? normalizeCode(member_id) : null;

          if (!cleanName || cleanName.length < 2 || cleanName.length > 120) {
            res.status(400).json({ error: 'Patient full name must be between 2 and 120 characters.' });
            return;
          }
          if (!cleanPhone) {
            res.status(400).json({ error: 'Patient phone number is required.' });
            return;
          }
          if (cleanEmail && !VALID_EMAIL_REGEX.test(cleanEmail)) {
            res.status(400).json({ error: 'Please enter a valid email address or leave it blank.' });
            return;
          }
          if (cleanMemberId && db.patients.some((p) => p.id !== pat.id && normalizeCode(p.member_id) === cleanMemberId)) {
            res.status(409).json({ error: `HMO / Member ID ${cleanMemberId} belongs to another patient file.` });
            return;
          }

          const now = new Date().toISOString();
          pat.full_name = cleanName;
          pat.phone = cleanPhone;
          pat.email = cleanEmail;
          pat.patient_category = normalizePatientCategory(patient_category || pat.patient_category);
          pat.member_id = cleanMemberId;
          pat.clinic_unit = clinic_unit ? String(clinic_unit).trim() : pat.clinic_unit;
          pat.gender = gender && ALLOWED_GENDERS.has(String(gender)) ? (String(gender) as 'Male' | 'Female' | 'Other') : null;
          pat.date_of_birth = date_of_birth && isValidCalendarDate(String(date_of_birth)) ? String(date_of_birth) : null;
          pat.address = address ? String(address).trim() : null;
          pat.blood_group = blood_group && ALLOWED_BLOOD_GROUPS.has(String(blood_group)) ? String(blood_group) : 'Unknown';
          pat.genotype = genotype && ALLOWED_GENOTYPES.has(String(genotype)) ? String(genotype) : 'Unknown';
          pat.allergies = allergies ? String(allergies).trim() : 'None reported';
          pat.emergency_contact_name = emergency_contact_name ? String(emergency_contact_name).trim() : null;
          pat.emergency_contact_phone = emergency_contact_phone ? String(emergency_contact_phone).trim() : null;
          pat.updated_at = now;

          addActivityLog(db, {
            actor_id: admin.id,
            actor_name: admin.full_name,
            actor_role: admin.role,
            action: 'ADMIN_PATIENT_UPDATED',
            entity_type: 'patient',
            entity_id: pat.hospital_number,
            details: `Updated clinical file for ${cleanName} (${pat.hospital_number}).`,
          });
          saveDb(db);
          res.json({ ok: true, patient: mapManagedPatient(pat) });
          return;
        }

        // POST: single patient registration OR bulk preview/import
        const action = String(req.body?.action || 'create').trim();
        if (action === 'bulk_preview' || action === 'bulk_import') {
          const rawRows = Array.isArray(req.body?.rows) ? (req.body.rows as Record<string, unknown>[]) : [];
          if (rawRows.length === 0) {
            res.status(400).json({ error: 'Upload at least one patient row before running bulk import.' });
            return;
          }

          const seenPhones = new Set<string>();
          const seenMemberIds = new Set<string>();

          const evaluated = rawRows.map((row, idx) => {
            const rowNum = Number(row.row_number) || idx + 2;
            const cleanName = String(row.full_name || '').trim();
            const cleanPhone = String(row.phone || '').trim();
            const normPhone = cleanPhone.replace(/\s+/g, '');
            const cleanEmail = row.email ? String(row.email).trim().toLowerCase() : null;
            const cleanMemberId = row.member_id ? normalizeCode(row.member_id) : null;
            const cleanCategory = normalizePatientCategory(row.patient_category || 'Outpatient');
            const cleanUnit = String(row.clinic_unit || 'General Outpatient (OPD)').trim() || 'General Outpatient (OPD)';
            const errors: string[] = [];
            let isDup = false;

            if (!cleanName || cleanName.length < 2 || cleanName.length > 120) {
              errors.push('Full name must be between 2 and 120 characters.');
            }
            if (!cleanPhone || cleanPhone.length < 7) {
              errors.push('Valid phone number is required.');
            } else if (
              db.patients.some(
                (p) =>
                  p.full_name.toLowerCase() === cleanName.toLowerCase() &&
                  (p.phone || '').replace(/\s+/g, '') === normPhone
              )
            ) {
              isDup = true;
              errors.push(`Patient ${cleanName} (${cleanPhone}) already exists in clinic database.`);
            } else if (seenPhones.has(`${cleanName.toLowerCase()}:${normPhone}`)) {
              isDup = true;
              errors.push(`Duplicate patient row (${cleanName} / ${cleanPhone}) in spreadsheet.`);
            }
            if (cleanName && normPhone) seenPhones.add(`${cleanName.toLowerCase()}:${normPhone}`);

            if (cleanEmail && !VALID_EMAIL_REGEX.test(cleanEmail)) {
              errors.push('Invalid email address format.');
            }
            if (cleanMemberId) {
              if (db.patients.some((p) => normalizeCode(p.member_id) === cleanMemberId)) {
                isDup = true;
                errors.push(`HMO / Member ID ${cleanMemberId} already exists in clinic database.`);
              } else if (seenMemberIds.has(cleanMemberId)) {
                isDup = true;
                errors.push(`Duplicate HMO / Member ID ${cleanMemberId} within spreadsheet.`);
              }
              seenMemberIds.add(cleanMemberId);
            }

            const cleanDob =
              row.date_of_birth && isValidCalendarDate(String(row.date_of_birth).trim())
                ? String(row.date_of_birth).trim()
                : null;
            const cleanGender =
              row.gender && ALLOWED_GENDERS.has(String(row.gender).trim())
                ? (String(row.gender).trim() as 'Male' | 'Female' | 'Other')
                : null;

            const status = errors.length === 0 ? 'valid' : isDup ? 'duplicate' : 'invalid';

            return {
              row_number: rowNum,
              status,
              errors,
              normalized: {
                full_name: cleanName,
                phone: cleanPhone,
                email: cleanEmail,
                patient_category: cleanCategory,
                member_id: cleanMemberId,
                clinic_unit: cleanUnit,
                gender: cleanGender,
                date_of_birth: cleanDob,
                address: row.address ? String(row.address).trim() : null,
                blood_group:
                  row.blood_group && ALLOWED_BLOOD_GROUPS.has(String(row.blood_group))
                    ? String(row.blood_group)
                    : 'Unknown',
                genotype:
                  row.genotype && ALLOWED_GENOTYPES.has(String(row.genotype))
                    ? String(row.genotype)
                    : 'Unknown',
                allergies: row.allergies ? String(row.allergies).trim() : 'None reported',
                emergency_contact_name: row.emergency_contact_name
                  ? String(row.emergency_contact_name).trim()
                  : null,
                emergency_contact_phone: row.emergency_contact_phone
                  ? String(row.emergency_contact_phone).trim()
                  : null,
              },
            };
          });

          if (action === 'bulk_preview') {
            res.json({ ok: true, rows: evaluated });
            return;
          }

          let createdCount = 0;
          let skippedDupCount = 0;
          let failedCount = 0;
          const results: Array<Record<string, unknown>> = [];

          for (const item of evaluated) {
            if (item.status === 'duplicate') {
              skippedDupCount += 1;
              results.push({
                row_number: item.row_number,
                full_name: item.normalized.full_name,
                phone: item.normalized.phone,
                member_id: item.normalized.member_id,
                clinic_unit: item.normalized.clinic_unit,
                status: 'skipped_duplicate',
                message: item.errors.join(' '),
              });
              continue;
            }
            if (item.status === 'invalid') {
              failedCount += 1;
              results.push({
                row_number: item.row_number,
                full_name: item.normalized.full_name,
                phone: item.normalized.phone,
                member_id: item.normalized.member_id,
                clinic_unit: item.normalized.clinic_unit,
                status: 'failed',
                message: item.errors.join(' '),
              });
              continue;
            }

            const now = new Date().toISOString();
            const hospNum = nextHospitalNumber(db.patients);
            db.patients.unshift({
              id: crypto.randomUUID(),
              profile_id: null,
              hospital_number: hospNum,
              member_id: item.normalized.member_id,
              patient_category: item.normalized.patient_category,
              clinic_unit: item.normalized.clinic_unit,
              blood_group: item.normalized.blood_group,
              genotype: item.normalized.genotype,
              allergies: item.normalized.allergies,
              emergency_contact_name: item.normalized.emergency_contact_name,
              emergency_contact_phone: item.normalized.emergency_contact_phone,
              is_walk_in: false,
              is_active: true,
              full_name: item.normalized.full_name,
              email: item.normalized.email,
              phone: item.normalized.phone,
              gender: item.normalized.gender,
              date_of_birth: item.normalized.date_of_birth,
              address: item.normalized.address,
              created_at: now,
              updated_at: now,
            });

            createdCount += 1;
            results.push({
              row_number: item.row_number,
              full_name: item.normalized.full_name,
              phone: item.normalized.phone,
              member_id: item.normalized.member_id,
              clinic_unit: item.normalized.clinic_unit,
              status: 'created',
              message: 'Patient clinical file created.',
              hospital_number: hospNum,
            });
          }

          addActivityLog(db, {
            actor_id: admin.id,
            actor_name: admin.full_name,
            actor_role: admin.role,
            action: 'ADMIN_PATIENTS_BULK_IMPORTED',
            entity_type: 'patient',
            entity_id: `BATCH-${rawRows.length}`,
            details: `Bulk patient import: ${createdCount} created, ${skippedDupCount} duplicates skipped, ${failedCount} failed.`,
          });
          saveDb(db);
          res.json({
            ok: true,
            summary: {
              total: rawRows.length,
              created: createdCount,
              skipped_duplicate: skippedDupCount,
              failed: failedCount,
              results,
            },
          });
          return;
        }

        // Single patient registration
        const {
          full_name,
          phone,
          email,
          patient_category,
          member_id,
          clinic_unit,
          gender,
          date_of_birth,
          address,
          blood_group,
          genotype,
          allergies,
          emergency_contact_name,
          emergency_contact_phone,
        } = req.body ?? {};

        const cleanName = String(full_name || '').trim();
        const cleanPhone = String(phone || '').trim();
        const cleanEmail = email ? String(email).trim().toLowerCase() : null;
        const cleanMemberId = member_id ? normalizeCode(member_id) : null;

        if (!cleanName || cleanName.length < 2 || cleanName.length > 120) {
          res.status(400).json({ error: 'Patient full name must be between 2 and 120 characters.' });
          return;
        }
        if (!cleanPhone) {
          res.status(400).json({ error: 'Patient phone number is required.' });
          return;
        }
        if (cleanEmail && !VALID_EMAIL_REGEX.test(cleanEmail)) {
          res.status(400).json({ error: 'Please enter a valid email address or leave it blank.' });
          return;
        }
        if (cleanMemberId && db.patients.some((p) => normalizeCode(p.member_id) === cleanMemberId)) {
          res.status(409).json({ error: `HMO / Member ID ${cleanMemberId} is already registered.` });
          return;
        }

        const now = new Date().toISOString();
        const hospNum = nextHospitalNumber(db.patients);
        const newPatient: StoredPatient = {
          id: crypto.randomUUID(),
          profile_id: null,
          hospital_number: hospNum,
          member_id: cleanMemberId,
          patient_category: normalizePatientCategory(patient_category || 'Outpatient'),
          clinic_unit: clinic_unit ? String(clinic_unit).trim() : 'General Outpatient (OPD)',
          blood_group: blood_group && ALLOWED_BLOOD_GROUPS.has(String(blood_group)) ? String(blood_group) : 'Unknown',
          genotype: genotype && ALLOWED_GENOTYPES.has(String(genotype)) ? String(genotype) : 'Unknown',
          allergies: allergies ? String(allergies).trim() : 'None reported',
          emergency_contact_name: emergency_contact_name ? String(emergency_contact_name).trim() : null,
          emergency_contact_phone: emergency_contact_phone ? String(emergency_contact_phone).trim() : null,
          is_walk_in: false,
          is_active: true,
          full_name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          gender: gender && ALLOWED_GENDERS.has(String(gender)) ? (String(gender) as 'Male' | 'Female' | 'Other') : null,
          date_of_birth: date_of_birth && isValidCalendarDate(String(date_of_birth)) ? String(date_of_birth) : null,
          address: address ? String(address).trim() : null,
          created_at: now,
          updated_at: now,
        };

        db.patients.unshift(newPatient);
        addActivityLog(db, {
          actor_id: admin.id,
          actor_name: admin.full_name,
          actor_role: admin.role,
          action: 'ADMIN_PATIENT_CREATED',
          entity_type: 'patient',
          entity_id: hospNum,
          details: `Registered clinic patient file for ${cleanName} (${hospNum}).`,
        });
        saveDb(db);

        res.status(201).json({
          ok: true,
          patient: mapManagedPatient(newPatient),
        });
      });
    });
  });

  app.all('/api/admin/staff', (req: AuthedRequest, res: Response) => {
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed. Use POST.' });
      return;
    }

    requireAuth(req, res, () => {
      requireRole('admin', 'super_admin')(req, res, () => {
        const db = loadDb();
        const admin = req.currentUser!;
        const {
          full_name,
          email,
          password,
          phone,
          role,
          department_id,
          specialization,
          consultation_room,
        } = req.body ?? {};

        if (!full_name || !email || !password || !role) {
          res.status(400).json({ error: 'Full name, email, temporary password, and role are required.' });
          return;
        }
        if (role === 'super_admin') {
          res.status(403).json({
            error: 'Super Admin accounts cannot be created via general staff provisioning.',
          });
          return;
        }
        const validRoles: UserRole[] = ['nurse', 'lab', 'pharmacy', 'doctor', 'billing', 'admin'];
        if (!validRoles.includes(role)) {
          res.status(400).json({ error: 'Invalid staff role selected.' });
          return;
        }
        if (role === 'admin' && admin.role !== 'super_admin') {
          res.status(403).json({
            error: 'Only the Super Administrator may provision System Administrator accounts.',
          });
          return;
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        if (db.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
          res.status(409).json({ error: 'An account with this email already exists.' });
          return;
        }

        const now = new Date().toISOString();
        const userId = crypto.randomUUID();
        const newStaff: StoredUser = {
          id: userId,
          full_name: String(full_name).trim(),
          email: normalizedEmail,
          phone: phone ? String(phone).trim() : null,
          gender: null,
          date_of_birth: null,
          address: 'MedCore Clinic Staff',
          is_active: true,
          role,
          password_hash: hashPassword(String(password)),
          created_at: now,
          updated_at: now,
        };
        db.users.unshift(newStaff);

        if (role === 'doctor') {
          const deptId = department_id || db.departments[0]?.id;
          db.doctors.push({
            id: crypto.randomUUID(),
            profile_id: userId,
            department_id: deptId,
            staff_code: `MC-MD-${String(db.doctors.length + 1).padStart(3, '0')}`,
            specialization: specialization ? String(specialization).trim() : 'General Medical Officer',
            license_number: null,
            consultation_room: consultation_room
              ? String(consultation_room).trim()
              : `Consult Suite ${db.doctors.length + 1}`,
            is_available: true,
            created_at: now,
            updated_at: now,
          });
        }

        addActivityLog(db, {
          actor_id: admin.id,
          actor_name: admin.full_name,
          actor_role: admin.role,
          action: 'STAFF_CREATED',
          entity_type: 'profile',
          entity_id: normalizedEmail,
          details: `Provisioned ${role} account for ${newStaff.full_name}.`,
        });
        saveDb(db);
        res.status(201).json({ ok: true });
      });
    });
  });

  app.patch('/api/admin/staff/:id', requireAuth, requireRole('admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const admin = req.currentUser!;
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Staff account not found.' });
      return;
    }

    const isProtectedSuperAdmin =
      target.role === 'super_admin' || db.privileged_accounts.some((p) => p.user_id === target.id);
    if (isProtectedSuperAdmin) {
      res.status(403).json({
        error: 'The Super Admin account is protected and cannot be modified, suspended, demoted, or deleted.',
      });
      return;
    }

    const { role, is_active } = req.body ?? {};
    if (role === 'super_admin') {
      res.status(403).json({
        error: 'Super Admin privileges cannot be assigned through staff management.',
      });
      return;
    }
    if ((target.role === 'admin' || role === 'admin') && admin.role !== 'super_admin') {
      res.status(403).json({
        error: 'Only the Super Administrator may assign, modify, or suspend administrator accounts.',
      });
      return;
    }
    if (target.id === admin.id && (is_active === false || (role && role !== admin.role))) {
      res.status(400).json({ error: 'Administrators cannot deactivate or demote their own active account.' });
      return;
    }
    if (role !== undefined) {
      const validStaffRoles: UserRole[] = ['nurse', 'lab', 'pharmacy', 'doctor', 'billing', 'admin'];
      if (!validStaffRoles.includes(role)) {
        res.status(400).json({ error: 'Invalid staff role selected.' });
        return;
      }
      target.role = role;
      if (role === 'doctor' && !db.doctors.some((d) => d.profile_id === target.id)) {
        const now = new Date().toISOString();
        db.doctors.push({
          id: crypto.randomUUID(),
          profile_id: target.id,
          department_id: db.departments[0]?.id || 'd1000000-0000-4000-8000-000000000001',
          staff_code: `MC-MD-${String(db.doctors.length + 1).padStart(3, '0')}`,
          specialization: 'General Medical Officer',
          license_number: null,
          consultation_room: `Consult Suite ${db.doctors.length + 1}`,
          is_available: true,
          created_at: now,
          updated_at: now,
        });
      }
    }
    if (typeof is_active === 'boolean') {
      target.is_active = is_active;
    }
    target.updated_at = new Date().toISOString();

    addActivityLog(db, {
      actor_id: admin.id,
      actor_name: admin.full_name,
      actor_role: admin.role,
      action: 'STAFF_UPDATED',
      entity_type: 'profile',
      entity_id: target.email,
      details: `Updated ${target.full_name} (role: ${target.role}, active: ${target.is_active}).`,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/staff/:id/reset-password', requireAuth, requireRole('admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const admin = req.currentUser!;
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Staff account not found.' });
      return;
    }
    if (target.role === 'super_admin') {
      res.status(403).json({ error: 'Super Administrator passwords must be changed by the account owner.' });
      return;
    }
    if (target.role === 'admin' && admin.role !== 'super_admin') {
      res.status(403).json({ error: 'Only a Super Administrator can reset an Administrator password.' });
      return;
    }
    const newPassword = String(req.body?.new_password || '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Temporary password must be at least 8 characters long.' });
      return;
    }

    target.password_hash = hashPassword(newPassword);
    target.token_version = (target.token_version ?? 1) + 1;
    target.updated_at = new Date().toISOString();

    addActivityLog(db, {
      actor_id: admin.id,
      actor_name: admin.full_name,
      actor_role: admin.role,
      action: 'STAFF_PASSWORD_RESET',
      entity_type: 'user',
      entity_id: target.email,
      details: `Reset password and invalidated active sessions for ${target.full_name}.`,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  app.get('/api/admin/backup', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const admin = req.currentUser!;
    const safeUsers = db.users.map(({ password_hash: _ph, token_version: _tv, ...rest }) => rest);

    addActivityLog(db, {
      actor_id: admin.id,
      actor_name: admin.full_name,
      actor_role: admin.role,
      action: 'SUPER_ADMIN_EXPORT_BACKUP',
      entity_type: 'system_backup',
      entity_id: db.system_settings.hospital_name,
      details: 'Exported full sanitized clinic database backup snapshot.',
    });
    saveDb(db);

    res.json({
      exported_at: new Date().toISOString(),
      schema_version: '2.0',
      hospital_name: db.system_settings.hospital_name,
      exported_by: admin.full_name,
      counts: {
        staff: safeUsers.length,
        patients: db.patients.length,
        appointments: db.appointments.length,
        consultations: db.consultations.length,
        laboratory_requests: db.laboratory_requests.length,
        prescriptions: db.prescriptions.length,
        invoices: db.invoices.length,
        payments: db.payments.length,
        admissions: db.admissions.length,
        tariffs: db.service_tariffs.length,
      },
      data: {
        system_settings: db.system_settings,
        departments: db.departments,
        staff: safeUsers,
        doctors: db.doctors,
        patients: db.patients,
        appointments: db.appointments,
        vitals: db.vitals,
        consultations: db.consultations,
        laboratory_requests: db.laboratory_requests,
        laboratory_results: db.laboratory_results,
        medications: db.medications,
        prescriptions: db.prescriptions,
        prescription_items: db.prescription_items,
        pharmacy_dispensing: db.pharmacy_dispensing,
        pharmacy_stock_adjustments: db.pharmacy_stock_adjustments || [],
        service_tariffs: db.service_tariffs,
        billing_charge_queue: db.billing_charge_queue,
        invoices: db.invoices,
        invoice_items: db.invoice_items,
        payments: db.payments,
        wards: db.wards,
        beds: db.beds,
        admissions: db.admissions,
        ward_rounds: db.ward_rounds,
      },
    });
  });

  app.post('/api/admin/departments', requireAuth, requireRole('admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const admin = req.currentUser!;
    const { name, code, description, location } = req.body ?? {};
    if (!name || !code) {
      res.status(400).json({ error: 'Department name and code are required.' });
      return;
    }
    const upperCode = String(code).trim().toUpperCase();
    if (db.departments.some((d) => d.code === upperCode)) {
      res.status(409).json({ error: 'Department code already exists.' });
      return;
    }
    const now = new Date().toISOString();
    const dept = {
      id: crypto.randomUUID(),
      name: String(name).trim(),
      code: upperCode,
      description: description ? String(description).trim() : null,
      location: location ? String(location).trim() : null,
      is_active: true,
      created_at: now,
      updated_at: now,
    };
    db.departments.push(dept);
    addActivityLog(db, {
      actor_id: admin.id,
      actor_name: admin.full_name,
      actor_role: admin.role,
      action: 'DEPARTMENT_CREATED',
      entity_type: 'department',
      entity_id: upperCode,
      details: `Added department ${dept.name}.`,
    });
    saveDb(db);
    res.status(201).json({ department: dept });
  });

  app.patch('/api/admin/departments/:id', requireAuth, requireRole('admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const dept = db.departments.find((d) => d.id === req.params.id);
    if (!dept) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }
    const { is_active, location, description } = req.body ?? {};
    if (typeof is_active === 'boolean') dept.is_active = is_active;
    if (location !== undefined) dept.location = location || null;
    if (description !== undefined) dept.description = description || null;
    dept.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ department: dept });
  });

  app.patch('/api/admin/settings', requireAuth, requireRole('admin', 'super_admin'), (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const admin = req.currentUser!;
    const {
      hospital_name,
      clinic_address,
      registration_number,
      currency_symbol,
      currency_code,
      logo_data_url,
      emergency_phone,
      clinic_hours,
      announcement,
      max_daily_appointments,
      allow_patient_cancellations,
      appointment_slot_minutes,
    } = req.body ?? {};

    if (logo_data_url !== undefined && logo_data_url !== null && logo_data_url !== '') {
      const rawLogo = String(logo_data_url).trim();
      const safeLogoPattern = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
      if (!safeLogoPattern.test(rawLogo) || rawLogo.length > 500_000) {
        res.status(400).json({
          error: 'Clinic logo must be a valid PNG, JPEG, or WEBP image under 350 KB (SVG/HTML is not permitted).',
        });
        return;
      }
      db.system_settings.logo_data_url = rawLogo;
    } else if (logo_data_url === null || logo_data_url === '') {
      db.system_settings.logo_data_url = null;
    }

    if (hospital_name && String(hospital_name).trim()) {
      db.system_settings.hospital_name = String(hospital_name).trim().slice(0, 180);
    }
    if (clinic_address !== undefined) {
      db.system_settings.clinic_address = String(clinic_address).trim().slice(0, 255);
    }
    if (registration_number !== undefined) {
      db.system_settings.registration_number = String(registration_number).trim().slice(0, 80);
    }
    if (currency_symbol !== undefined && String(currency_symbol).trim()) {
      db.system_settings.currency_symbol = String(currency_symbol).trim().slice(0, 12);
    }
    if (currency_code !== undefined && String(currency_code).trim()) {
      db.system_settings.currency_code = String(currency_code).trim().toUpperCase().slice(0, 8);
    }
    if (emergency_phone !== undefined) {
      db.system_settings.emergency_phone = String(emergency_phone).trim().slice(0, 40);
    }
    if (clinic_hours) db.system_settings.clinic_hours = String(clinic_hours).trim().slice(0, 160);
    if (announcement !== undefined) {
      db.system_settings.announcement = String(announcement).trim().slice(0, 1000);
    }
    if (max_daily_appointments !== undefined) {
      db.system_settings.max_daily_appointments = Math.max(10, Number(max_daily_appointments));
    }
    if (typeof allow_patient_cancellations === 'boolean') {
      db.system_settings.allow_patient_cancellations = allow_patient_cancellations;
    }
    if (appointment_slot_minutes !== undefined) {
      db.system_settings.appointment_slot_minutes = Math.max(10, Number(appointment_slot_minutes));
    }
    db.system_settings.updated_at = new Date().toISOString();

    addActivityLog(db, {
      actor_id: admin.id,
      actor_name: admin.full_name,
      actor_role: admin.role,
      action: 'SETTINGS_UPDATED',
      entity_type: 'system_settings',
      entity_id: db.system_settings.id,
      details: 'Updated clinic branding, currency, and scheduling settings.',
    });
    saveDb(db);
    res.json({ settings: db.system_settings });
  });

  // =========================================================================
  // GLOBAL API ERROR HANDLER (SANITIZED)
  // =========================================================================

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    console.error('[SERVER ERROR]', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  // =========================================================================
  // VITE / STATIC SERVING
  // =========================================================================

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedCore Clinic server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MedCore Clinic server:', err);
  process.exit(1);
});

import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  FlaskConical,
  HeartPulse,
  Lock,
  Pill,
  Receipt,
  ShieldCheck,
  Stethoscope,
  Syringe,
  Wrench,
} from 'lucide-react';
import { getRoleDashboardPath, useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { isSafeClinicLogoUrl, useClinicSettings } from '../lib/clinicBranding';

interface ClinicStation {
  id: 'admin' | 'nurse' | 'doctor' | 'lab' | 'pharmacy' | 'billing';
  step: string;
  title: string;
  roleLabel: string;
  email: string;
  summary: string;
  cardBg: string;
  iconBg: string;
  icon: React.ReactNode;
}

const CLINIC_STATIONS: ClinicStation[] = [
  {
    id: 'admin',
    step: '01',
    title: 'Clinic Admin',
    roleLabel: 'Administrator',
    email: 'admin@medcorehms.com',
    summary: 'Staff accounts, patient directory, departments, audit logs & clinic settings.',
    cardBg: 'bg-[#FFF5C2] border-[#EAB308]/40',
    iconBg: 'bg-[#FFD02F] text-[#050038]',
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    id: 'nurse',
    step: '02',
    title: 'Nursing & Reception',
    roleLabel: 'Triage Nurse',
    email: 'nurse@medcorehms.com',
    summary: 'Walk-in patient registration, vitals recording & consultation queue.',
    cardBg: 'bg-[#E8F1FF] border-[#4262FF]/25',
    iconBg: 'bg-[#4262FF] text-white',
    icon: <Syringe className="h-4 w-4" />,
  },
  {
    id: 'doctor',
    step: '03',
    title: 'Doctor Consultation',
    roleLabel: 'Physician',
    email: 'doctor@medcorehms.com',
    summary: 'Patient EMR history, diagnosis, clinical notes, lab orders & prescriptions.',
    cardBg: 'bg-white border-[#4262FF]',
    iconBg: 'bg-[#050038] text-[#FFD02F]',
    icon: <Stethoscope className="h-4 w-4" />,
  },
  {
    id: 'lab',
    step: '04',
    title: 'Medical Laboratory',
    roleLabel: 'Lab Scientist',
    email: 'lab@medcorehms.com',
    summary: 'Specimen collection tracking and verified diagnostic test reporting.',
    cardBg: 'bg-[#F3EEFF] border-[#7C3AED]/25',
    iconBg: 'bg-[#6D28D9] text-white',
    icon: <FlaskConical className="h-4 w-4" />,
  },
  {
    id: 'pharmacy',
    step: '05',
    title: 'Clinic Pharmacy',
    roleLabel: 'Pharmacist',
    email: 'pharmacy@medcorehms.com',
    summary: 'Prescription dispensing, counseling notes & live MySQL stock control.',
    cardBg: 'bg-[#E6FAF2] border-[#059669]/25',
    iconBg: 'bg-[#059669] text-white',
    icon: <Pill className="h-4 w-4" />,
  },
  {
    id: 'billing',
    step: '06',
    title: 'Billing & Cashier',
    roleLabel: 'Cashier',
    email: 'billing@medcorehms.com',
    summary: 'Patient invoicing, cash/POS/transfer/HMO payments & printable receipts.',
    cardBg: 'bg-[#FFF0F3] border-[#E11D48]/25',
    iconBg: 'bg-[#E11D48] text-white',
    icon: <Receipt className="h-4 w-4" />,
  },
];

export function ClinicLoginPage() {
  const { user, login } = useAuth();
  const { showToast } = useToast();
  const clinicSettings = useClinicSettings();
  const navigate = useNavigate();

  const [selectedStation, setSelectedStation] = useState<ClinicStation['id']>('admin');
  const [identifier, setIdentifier] = useState('admin@medcorehms.com');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user) {
      navigate(getRoleDashboardPath(user.role), { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    let active = true;
    api.setup
      .status()
      .then((res) => {
        if (active && res.needs_setup) {
          navigate('/setup', { replace: true });
        }
      })
      .catch(() => {
        // Non-blocking on login page
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  const handleSelectStation = (station: ClinicStation) => {
    setSelectedStation(station.id);
    setIdentifier(station.email);
    setPassword('MedCore@2026');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const authed = await login(identifier, password);
      showToast(`Signed in to ${authed.full_name}`, 'success');
      navigate(getRoleDashboardPath(authed.role), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen miro-canvas text-[#050038] flex flex-col">
      {/* Crisp Miro-style floating top bar */}
      <header className="px-4 pt-4 sm:px-8">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between rounded-2xl border-[1.5px] border-[#050038]/10 bg-white px-5 shadow-[0_6px_24px_rgba(5,0,56,0.05)]">
          <div className="flex items-center gap-3">
            {isSafeClinicLogoUrl(clinicSettings.logo_data_url) ? (
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#050038]/15 bg-white p-1 overflow-hidden">
                <img
                  src={clinicSettings.logo_data_url!}
                  alt={clinicSettings.hospital_name || 'Clinic logo'}
                  className="h-full w-full object-contain"
                />
              </span>
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFD02F] text-[#050038] border border-[#050038]/10">
                <HeartPulse className="h-5 w-5" />
              </span>
            )}
            <span className="font-display text-lg font-extrabold tracking-tight text-[#050038]">
              {clinicSettings.hospital_name || 'MedCore Clinic'}
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs font-semibold text-[#050038]/70">
            <span className="hidden md:inline">Single-Clinic Staff Software</span>
            <span className="hidden md:inline h-4 w-px bg-[#050038]/15" aria-hidden="true" />
            <span className="hidden sm:inline font-mono text-[#4262FF]">PHP (PDO) · MySQL</span>
            <Link
              to="/setup"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#050038]/15 bg-[#FAFAFC] px-2.5 py-1.5 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] transition-colors"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>Setup Check</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Miro-Inspired Spatial Split */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 items-center px-4 py-8 sm:px-8 lg:py-10">
        <div className="grid w-full grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          {/* Left 7 Columns: Interactive Miro-style Geometric Workflow Board */}
          <section className="lg:col-span-7">
            <div className="max-w-xl">
              <div className="inline-flex items-center gap-2 rounded-lg bg-[#FFD02F] px-3 py-1 text-xs font-bold text-[#050038]">
                <span>One Clinic · Unified Staff Workspace</span>
              </div>
              <h1
                className="mt-4 font-display font-extrabold tracking-tight text-[#050038]"
                style={{ fontSize: 'clamp(2rem, 3.6vw, 3.15rem)', lineHeight: 1.08 }}
              >
                Every clinic desk connected on one clean board.
              </h1>
              <p className="mt-3 text-base leading-relaxed text-[#050038]/70">
                Built strictly for your clinic administrator and staff — reception, nursing,
                physicians, laboratory, pharmacy, and billing operating together on your own PHP and
                MySQL server.
              </p>
            </div>

            {/* Miro Selection Frame around the 6 interactive station nodes */}
            <div className="relative mt-7 rounded-2xl border-2 border-[#4262FF] bg-white/75 p-4 sm:p-5 backdrop-blur-[2px]">
              {/* Miro 4 Selection Corner Handles */}
              <span className="pointer-events-none absolute -top-1.5 -left-1.5 h-3 w-3 rounded-[3px] border-2 border-[#4262FF] bg-white" />
              <span className="pointer-events-none absolute -top-1.5 -right-1.5 h-3 w-3 rounded-[3px] border-2 border-[#4262FF] bg-white" />
              <span className="pointer-events-none absolute -bottom-1.5 -left-1.5 h-3 w-3 rounded-[3px] border-2 border-[#4262FF] bg-white" />
              <span className="pointer-events-none absolute -bottom-1.5 -right-1.5 h-3 w-3 rounded-[3px] border-2 border-[#4262FF] bg-white" />

              <div className="mb-3.5 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#4262FF]">
                  Clinic Desk Flow · Click any desk to pre-fill staff login
                </span>
                <span className="font-mono text-[11px] text-[#050038]/50">6 Active Desks</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {CLINIC_STATIONS.map((station) => {
                  const isSelected = selectedStation === station.id;
                  return (
                    <button
                      key={station.id}
                      type="button"
                      onClick={() => handleSelectStation(station)}
                      className={`group relative flex flex-col justify-between rounded-xl border-[1.5px] p-4 text-left transition-all ${
                        station.cardBg
                      } ${
                        isSelected
                          ? 'ring-2 ring-[#4262FF] ring-offset-2 shadow-[0_8px_22px_rgba(66,98,255,0.16)] -translate-y-0.5'
                          : 'hover:-translate-y-0.5 hover:shadow-[0_6px_18px_rgba(5,0,56,0.08)]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`flex h-8 w-8 items-center justify-center rounded-lg ${station.iconBg}`}
                          >
                            {station.icon}
                          </span>
                          <span className="font-mono text-xs font-bold text-[#050038]/45">
                            {station.step}
                          </span>
                        </div>
                        <h2 className="mt-3 font-display text-sm font-bold text-[#050038]">
                          {station.title}
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-[#050038]/70">
                          {station.summary}
                        </p>
                      </div>
                      <p className="mt-3 pt-2 border-t border-[#050038]/10 font-mono text-[11px] font-medium text-[#4262FF] truncate">
                        {station.email}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Right 5 Columns: Crisp Floating Miro Staff & Admin Sign-In Card */}
          <section className="lg:col-span-5">
            <div className="miro-card p-6 sm:p-8">
              <div className="flex items-start justify-between gap-4 border-b border-[#050038]/10 pb-5">
                <div>
                  <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#4262FF]">
                    Clinic Staff &amp; Admin Access
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-extrabold text-[#050038]">
                    Sign in to your desk
                  </h2>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#050038] text-[#FFD02F] shrink-0">
                  <Lock className="h-4 w-4" />
                </span>
              </div>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="staff_email"
                    className="block text-xs font-bold uppercase tracking-wide text-[#050038]/75"
                  >
                    Staff Email or Admin Username
                  </label>
                  <input
                    id="staff_email"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="admin@medcorehms.com or HMS-ADMIN-01"
                    className="mt-1.5 w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-4 py-3 text-sm text-[#050038] placeholder:text-[#050038]/40 focus:border-[#4262FF] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="staff_password"
                    className="block text-xs font-bold uppercase tracking-wide text-[#050038]/75"
                  >
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="staff_password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter staff password"
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-4 py-3 pr-11 text-sm text-[#050038] placeholder:text-[#050038]/40 focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#050038]/45 hover:text-[#050038]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4262FF] px-5 py-3.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(66,98,255,0.28)] hover:bg-[#2D4BE0] disabled:opacity-60 transition-all"
                >
                  <span>{submitting ? 'Opening Workspace...' : 'Enter Clinic Workspace'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              {/* Quick 1-click staff role switcher */}
              <div className="mt-6 border-t border-[#050038]/10 pt-5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#050038]/60">
                  Quick Fill Demo Staff Desk
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {CLINIC_STATIONS.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleSelectStation(st)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        selectedStation === st.id
                          ? 'border-[#4262FF] bg-[#4262FF] text-white'
                          : 'border-[#050038]/15 bg-[#FAFAFC] text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF]'
                      }`}
                    >
                      {st.roleLabel}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-xs text-[#050038]/55">
                  Need a staff account or password reset? Contact your Clinic Administrator.
                </p>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

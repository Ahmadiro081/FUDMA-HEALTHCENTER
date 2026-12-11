import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  HeartPulse,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, setStoredToken } from '../lib/api';
import type { SetupStatusResponse } from '../types/hospital';

export function SetupWizardPage() {
  const { refreshUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [checking, setChecking] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [setupStatus, setSetupStatus] = useState<SetupStatusResponse | null>(null);

  // First-time clinic initialization form
  const [form, setForm] = useState({
    hospital_name: '',
    emergency_phone: '+234 800 000 0000',
    clinic_hours: 'Mon – Sun: 24/7 Clinical & Emergency Operations',
    full_name: '',
    email: '',
    username: 'CLINIC-ADMIN-01',
    phone: '',
    password: '',
    confirm_password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const checkStatus = useCallback(async () => {
    setChecking(true);
    setStatusError('');
    try {
      const res = await api.setup.status();
      setSetupStatus(res);
      setForm((prev) => ({
        ...prev,
        hospital_name: prev.hospital_name || res.hospital_name || 'Private Medical Clinic',
      }));
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the backend setup API. Verify your PHP/MySQL server configuration.'
      );
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  const handleInitialize = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (form.password.length < 10) {
      setSubmitError('Super Administrator password must be at least 10 characters long.');
      return;
    }
    if (form.password !== form.confirm_password) {
      setSubmitError('Password and Confirm Password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.setup.initialize({
        hospital_name: form.hospital_name.trim(),
        emergency_phone: form.emergency_phone.trim(),
        clinic_hours: form.clinic_hours.trim(),
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        username: form.username.trim() || undefined,
        phone: form.phone.trim() || undefined,
        password: form.password,
      });

      setStoredToken(res.token);
      await refreshUser();
      showToast(
        `${res.settings.hospital_name} initialized`,
        'success',
        'Setup wizard is now permanently locked. Signed in as Super Administrator.'
      );
      navigate('/clinic/admin', { replace: true });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to complete clinic initialization.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen miro-canvas text-[#050038] flex flex-col">
      {/* Top Bar */}
      <header className="px-4 pt-4 sm:px-8">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between rounded-2xl border-[1.5px] border-[#050038]/10 bg-white px-5 shadow-[0_6px_24px_rgba(5,0,56,0.05)]">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFD02F] text-[#050038] border border-[#050038]/10">
              <HeartPulse className="h-5 w-5" />
            </span>
            <div>
              <span className="font-display text-base font-extrabold tracking-tight text-[#050038] block leading-tight">
                MedCore Clinic
              </span>
              <span className="font-mono text-[11px] font-semibold text-[#4262FF]">
                Installation &amp; Setup Wizard
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void checkStatus()}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#050038]/15 bg-white px-3 py-2 text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>Recheck</span>
            </button>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#050038] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#4262FF] transition-colors"
            >
              <span>Staff Sign In</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8">
        {/* Live Environment & Database Check Grid */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="miro-card-subtle p-4 flex items-start gap-3">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
                setupStatus?.database_connected
                  ? 'bg-[#E6FAF2] text-[#059669]'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              <Database className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Database
              </p>
              <p className="text-sm font-bold text-[#050038] mt-0.5">
                {checking
                  ? 'Checking...'
                  : setupStatus?.database_connected
                  ? 'Connected'
                  : 'Not Connected'}
              </p>
            </div>
          </div>

          <div className="miro-card-subtle p-4 flex items-start gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F1FF] text-[#4262FF] shrink-0">
              <Server className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Backend Runtime
              </p>
              <p className="text-sm font-bold text-[#050038] mt-0.5 truncate">
                {checking ? 'Detecting...' : setupStatus?.engine || 'Unavailable'}
              </p>
            </div>
          </div>

          <div className="miro-card-subtle p-4 flex items-start gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF5C2] text-[#050038] shrink-0">
              <Building2 className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Clinic Units
              </p>
              <p className="text-sm font-bold text-[#050038] mt-0.5 font-mono tabular-nums">
                {checking ? '—' : `${setupStatus?.departments_count ?? 0} Configured`}
              </p>
            </div>
          </div>

          <div className="miro-card-subtle p-4 flex items-start gap-3">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
                setupStatus?.super_admin_configured
                  ? 'bg-[#050038] text-[#FFD02F]'
                  : 'bg-[#F3EEFF] text-[#6D28D9]'
              }`}
            >
              <Lock className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Installer Lock
              </p>
              <p className="text-sm font-bold text-[#050038] mt-0.5">
                {checking
                  ? 'Checking...'
                  : setupStatus?.super_admin_configured
                  ? 'Locked & Active'
                  : 'Ready to Initialize'}
              </p>
            </div>
          </div>
        </section>

        {statusError && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Backend Setup Check Failed</p>
              <p className="mt-0.5 text-xs">{statusError}</p>
            </div>
          </div>
        )}

        {/* CASE A: FRESH DATABASE — NEEDS FIRST-TIME INITIALIZATION */}
        {!checking && setupStatus?.needs_setup && (
          <section className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="miro-card p-6 space-y-3">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFD02F] px-3 py-1 text-xs font-bold text-[#050038]">
                  First-Time Clinic Setup
                </span>
                <h1 className="font-display text-2xl font-extrabold text-[#050038]">
                  Configure your clinic &amp; Super Administrator
                </h1>
                <p className="text-sm text-[#050038]/70 leading-relaxed">
                  Your database is connected and empty. Complete this one-time setup to brand your
                  clinic receipts and create the protected Super Administrator account.
                </p>
                <div className="pt-2 space-y-2 text-xs text-[#050038]/75">
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0" />
                    <span>Automatically seeds default clinic units &amp; settings</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0" />
                    <span>Hashes credentials using strong password hashing</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0" />
                    <span>Permanently locks this setup endpoint immediately after completion</span>
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleInitialize} className="lg:col-span-7 miro-card p-6 sm:p-7 space-y-5">
              {submitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="space-y-3">
                <h2 className="font-display text-sm font-extrabold uppercase tracking-wide text-[#4262FF]">
                  1. Clinic Branding &amp; Contact
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Clinic / Hospital Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.hospital_name}
                      onChange={(e) => setForm((p) => ({ ...p, hospital_name: e.target.value }))}
                      placeholder="e.g., St. Grace Private Clinic & Diagnostics"
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Reception / Emergency Phone
                    </label>
                    <input
                      type="text"
                      value={form.emergency_phone}
                      onChange={(e) => setForm((p) => ({ ...p, emergency_phone: e.target.value }))}
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 text-sm font-mono focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Operating Hours
                    </label>
                    <input
                      type="text"
                      value={form.clinic_hours}
                      onChange={(e) => setForm((p) => ({ ...p, clinic_hours: e.target.value }))}
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 border-t border-[#050038]/10 pt-4">
                <h2 className="font-display text-sm font-extrabold uppercase tracking-wide text-[#4262FF]">
                  2. Super Administrator Account
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.full_name}
                      onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
                      placeholder="e.g., Dr. Chinedu Okafor"
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Official Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="admin@yourclinic.com"
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Admin Login ID (Optional)
                    </label>
                    <input
                      type="text"
                      value={form.username}
                      onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 text-sm font-mono uppercase focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="+234 803 000 0000"
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Password (Min 10 characters) *
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={10}
                        value={form.password}
                        onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                        placeholder="Strong admin password"
                        className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 pr-10 text-sm focus:border-[#4262FF] focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#050038]/45 hover:text-[#050038]"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#050038]/80 mb-1">
                      Confirm Password *
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={10}
                      value={form.confirm_password}
                      onChange={(e) => setForm((p) => ({ ...p, confirm_password: e.target.value }))}
                      placeholder="Re-enter admin password"
                      className="w-full rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FAFAFC] px-3.5 py-2.5 text-sm focus:border-[#4262FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4262FF] px-5 py-3 text-sm font-bold text-white shadow-[0_6px_18px_rgba(66,98,255,0.28)] hover:bg-[#2D4BE0] disabled:opacity-60 transition-colors"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{submitting ? 'Initializing Clinic...' : 'Complete Clinic Setup & Sign In'}</span>
              </button>
            </form>
          </section>
        )}

        {/* CASE B: ALREADY CONFIGURED & LOCKED */}
        {!checking && setupStatus && !setupStatus.needs_setup && (
          <section className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 miro-card p-6 sm:p-7 space-y-4">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E6FAF2] text-[#059669]">
                  <CheckCircle2 className="h-6 w-6" />
                </span>
                <div>
                  <p className="font-mono text-xs font-bold uppercase tracking-wider text-[#059669]">
                    Installation Verified &amp; Locked
                  </p>
                  <h1 className="font-display text-xl font-extrabold text-[#050038]">
                    {setupStatus.hospital_name} is ready
                  </h1>
                </div>
              </div>

              <p className="text-sm text-[#050038]/75 leading-relaxed">
                A Super Administrator account is already active on this server. To protect clinic
                data, the first-time installer is automatically locked and refuses any further
                initialization requests.
              </p>

              <div className="pt-2 flex flex-wrap gap-3">
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#4262FF] px-5 py-3 text-xs font-bold text-white shadow-[0_6px_18px_rgba(66,98,255,0.25)] hover:bg-[#2D4BE0]"
                >
                  <span>Open Staff &amp; Admin Sign In</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6 miro-card p-6 sm:p-7 space-y-4">
              <div>
                <p className="font-mono text-xs font-bold uppercase tracking-wider text-[#4262FF]">
                  Local PHP + MySQL Deployment Checklist
                </p>
                <h2 className="font-display text-lg font-extrabold text-[#050038] mt-1">
                  Installing for a new clinic on XAMPP, Laragon, or cPanel
                </h2>
              </div>

              <ol className="space-y-3 text-xs text-[#050038]/80">
                <li className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3.5">
                  <p className="font-bold text-[#050038]">
                    1. Import MySQL Schema Only (Fresh Install)
                  </p>
                  <p className="mt-1">
                    Create a MySQL 8+ database and run{' '}
                    <code className="font-mono text-[#4262FF]">php-backend/database/schema.sql</code>.
                    Skip <code className="font-mono">seed.sql</code> if you want this Setup Wizard to
                    create a custom Super Admin account interactively.
                  </p>
                </li>
                <li className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3.5">
                  <p className="font-bold text-[#050038]">2. Configure PHP Environment (.env)</p>
                  <p className="mt-1">
                    Copy <code className="font-mono text-[#4262FF]">php-backend/.env.example</code>{' '}
                    to <code className="font-mono">.env</code> and set{' '}
                    <code className="font-mono">DB_HOST</code>, <code className="font-mono">DB_NAME</code>,{' '}
                    <code className="font-mono">DB_USER</code>, <code className="font-mono">DB_PASS</code>,
                    and a random 64-character <code className="font-mono">APP_SECRET</code>.
                  </p>
                </li>
                <li className="rounded-xl border border-[#050038]/10 bg-[#FAFAFC] p-3.5">
                  <p className="font-bold text-[#050038]">3. Build Frontend &amp; Open /setup</p>
                  <p className="mt-1">
                    Point your PHP host to <code className="font-mono text-[#4262FF]">php-backend/public</code>,
                    set <code className="font-mono">VITE_API_BASE_URL</code>, run{' '}
                    <code className="font-mono">npm run build</code>, and open{' '}
                    <code className="font-mono">/setup</code> to launch the clinic.
                  </p>
                </li>
              </ol>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

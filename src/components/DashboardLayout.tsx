import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BedDouble,
  Bell,
  CheckCheck,
  FlaskConical,
  HeartPulse,
  KeyRound,
  LogOut,
  Menu,
  Pill,
  Receipt,
  ShieldCheck,
  Stethoscope,
  Syringe,
  X,
} from 'lucide-react';
import { getRoleLabel, useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, setStoredToken } from '../lib/api';
import { isSafeClinicLogoUrl, useClinicSettings } from '../lib/clinicBranding';
import type { AppNotification } from '../types/hospital';

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badgeCount?: number;
}

interface DashboardLayoutProps {
  portalTitle: string;
  breadcrumb: string;
  navItems: SidebarNavItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}

const ADMIN_DESK_SWITCHER = [
  { path: '/clinic/admin', label: 'Admin', icon: ShieldCheck },
  { path: '/clinic/nursing', label: 'Nursing', icon: Syringe },
  { path: '/clinic/doctor', label: 'Doctor', icon: Stethoscope },
  { path: '/clinic/wards', label: 'Wards', icon: BedDouble },
  { path: '/clinic/laboratory', label: 'Lab', icon: FlaskConical },
  { path: '/clinic/pharmacy', label: 'Pharmacy', icon: Pill },
  { path: '/clinic/billing', label: 'Billing', icon: Receipt },
];

export function DashboardLayout({
  portalTitle,
  breadcrumb,
  navItems,
  activeTab,
  onTabChange,
  headerAction,
  children,
}: DashboardLayoutProps) {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const clinicSettings = useClinicSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Self-service Change Password modal state
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const isAdminUser = user?.role === 'admin' || user?.role === 'super_admin';
  const canAccessWards = user?.role === 'nurse' || user?.role === 'doctor';

  const loadNotifications = useCallback(async () => {
    try {
      const res = await api.notifications.list();
      setNotifications(res.notifications);
    } catch {
      // Silent ignore during polling
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    const timer = window.setInterval(() => {
      void loadNotifications();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleMarkRead = async (id: string) => {
    await api.notifications.markRead(id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const handleMarkAllRead = async () => {
    await api.notifications.markAllRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      showToast('New password must be at least 8 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('New password and confirmation do not match.', 'error');
      return;
    }
    setSavingPw(true);
    try {
      const res = await api.auth.changePassword(currentPassword, newPassword);
      if (res.token) {
        setStoredToken(res.token);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwModalOpen(false);
      showToast('Password updated and other sessions revoked.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update password', 'error');
    } finally {
      setSavingPw(false);
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_10px_28px_rgba(5,0,56,0.06)] overflow-hidden">
      {/* Brand Block */}
      <div className="px-4 py-4 border-b border-[#050038]/10">
        <div className="flex items-center gap-3">
          {isSafeClinicLogoUrl(clinicSettings.logo_data_url) ? (
            <div className="w-9 h-9 rounded-xl border border-[#050038]/15 bg-white p-1 flex items-center justify-center shrink-0 overflow-hidden">
              <img
                src={clinicSettings.logo_data_url!}
                alt={clinicSettings.hospital_name || 'Clinic logo'}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-xl bg-[#FFD02F] text-[#050038] border border-[#050038]/10 flex items-center justify-center shrink-0">
              <HeartPulse className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <span className="block font-display text-sm font-extrabold tracking-tight text-[#050038] truncate">
              {clinicSettings.hospital_name || 'MedCore Clinic'}
            </span>
            <span className="block text-xs font-medium text-[#4262FF] truncate">
              {portalTitle}
            </span>
          </div>
        </div>
      </div>

      {/* Primary Desk Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Clinic navigation">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onTabChange(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-[#4262FF] text-white shadow-[0_6px_16px_rgba(66,98,255,0.25)]'
                  : 'text-[#050038]/75 hover:bg-[#FAFAFC] hover:text-[#050038]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                <span
                  className={`font-mono tabular-nums text-xs px-2 py-0.5 rounded-md font-bold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FFF5C2] text-[#050038]'
                  }`}
                >
                  {item.badgeCount}
                </span>
              )}
            </button>
          );
        })}

        {/* Admin Quick Desk Switcher across the single clinic */}
        {isAdminUser && (
          <div className="pt-4 mt-4 border-t border-[#050038]/10">
            <p className="px-3 pb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-[#050038]/45">
              Switch Clinic Desk
            </p>
            <div className="grid grid-cols-2 gap-1.5 px-1">
              {ADMIN_DESK_SWITCHER.map((desk) => {
                const Icon = desk.icon;
                const activeDesk = location.pathname.startsWith(desk.path);
                return (
                  <Link
                    key={desk.path}
                    to={desk.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      activeDesk
                        ? 'border-[#4262FF] bg-[#E8F1FF] text-[#4262FF]'
                        : 'border-[#050038]/10 bg-[#FAFAFC] text-[#050038]/75 hover:border-[#4262FF]/40 hover:text-[#050038]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{desk.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
        {/* Clinical Staff Quick Link to Inpatient Wards & Primary Desk */}
        {!isAdminUser && canAccessWards && (
          <div className="pt-4 mt-4 border-t border-[#050038]/10">
            <p className="px-3 pb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-[#050038]/45">
              Clinical Workspaces
            </p>
            <div className="space-y-1.5 px-1">
              <Link
                to={user?.role === 'doctor' ? '/clinic/doctor' : '/clinic/nursing'}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  location.pathname === '/clinic/doctor' || location.pathname === '/clinic/nursing'
                    ? 'border-[#4262FF] bg-[#E8F1FF] text-[#4262FF]'
                    : 'border-[#050038]/10 bg-[#FAFAFC] text-[#050038]/75 hover:border-[#4262FF]/40'
                }`}
              >
                {user?.role === 'doctor' ? (
                  <Stethoscope className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Syringe className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{user?.role === 'doctor' ? 'Doctor Console' : 'Nursing Triage'}</span>
              </Link>
              <Link
                to="/clinic/wards"
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  location.pathname.startsWith('/clinic/wards')
                    ? 'border-[#4262FF] bg-[#E8F1FF] text-[#4262FF]'
                    : 'border-[#050038]/10 bg-[#FAFAFC] text-[#050038]/75 hover:border-[#4262FF]/40'
                }`}
              >
                <BedDouble className="h-3.5 w-3.5 shrink-0" />
                <span>Inpatient Wards & Beds</span>
              </Link>
            </div>
          </div>
        )}
      </nav>

      {/* Staff Identity, Password & Sign Out */}
      <div className="p-3.5 border-t border-[#050038]/10 bg-[#FAFAFC]">
        <div className="mb-2.5 rounded-xl border border-[#050038]/10 bg-white px-3 py-2.5">
          <p className="text-xs font-bold text-[#050038] truncate">{user?.full_name}</p>
          <p className="text-[11px] text-[#050038]/60 truncate">
            {user ? getRoleLabel(user.role) : ''}
          </p>
        </div>
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setPwModalOpen(true);
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-[#050038]/12 bg-white text-xs font-semibold text-[#050038]/80 hover:border-[#4262FF] hover:text-[#4262FF] transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Change Password</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border-[1.5px] border-[#050038]/15 bg-white text-xs font-bold text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen miro-canvas flex">
      {/* Floating Miro-style Left Sidebar Rail */}
      <aside className="hidden lg:block w-68 shrink-0 sticky top-0 h-screen p-3.5 pr-0">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#050038]/35 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[86vw] h-full p-3 z-10">
            {sidebarContent}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-6 right-6 p-1.5 rounded-lg text-[#050038]/60 hover:bg-[#FAFAFC]"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 px-4 pt-3.5 sm:px-6">
          <div className="h-14 rounded-2xl border-[1.5px] border-[#050038]/10 bg-white/95 backdrop-blur-sm px-4 sm:px-5 flex items-center justify-between gap-4 shadow-[0_6px_20px_rgba(5,0,56,0.05)]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-1.5 rounded-xl text-[#050038]/70 hover:bg-[#FAFAFC]"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-mono text-xs font-semibold text-[#4262FF] hidden sm:inline">
                  MedCore Clinic
                </span>
                <span className="text-[#050038]/25 hidden sm:inline">/</span>
                <span className="font-display font-bold text-[#050038] truncate">
                  {breadcrumb}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {headerAction}
              <button
                type="button"
                onClick={() => {
                  setNotifDrawerOpen((v) => !v);
                  void loadNotifications();
                }}
                className="relative p-2.5 rounded-xl border-[1.5px] border-[#050038]/10 bg-white text-[#050038] hover:border-[#4262FF] hover:text-[#4262FF] transition-colors"
                aria-label="Toggle notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-md bg-[#FFD02F] text-[#050038] border border-[#050038]/15 text-[10px] font-mono font-extrabold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Notifications Slide-down Panel */}
        {notifDrawerOpen && (
          <div className="fixed inset-0 z-40" onClick={() => setNotifDrawerOpen(false)}>
            <div
              className="absolute right-4 sm:right-6 top-20 w-full max-w-md rounded-2xl border-[1.5px] border-[#050038]/12 bg-white shadow-[0_16px_40px_rgba(5,0,56,0.12)] overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3.5 border-b border-[#050038]/10 flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#050038]">
                  Clinic Alerts ({unreadCount} unread)
                </h3>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#4262FF] hover:underline"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      Mark all read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifDrawerOpen(false)}
                    className="p-1 text-[#050038]/45 hover:text-[#050038]"
                    aria-label="Close notifications"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="max-h-96 overflow-y-auto divide-y divide-[#050038]/10">
                {notifications.length === 0 ? (
                  <p className="p-6 text-sm text-[#050038]/55 text-center">No clinic alerts yet.</p>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => !n.is_read && handleMarkRead(n.id)}
                      className={`p-3.5 cursor-pointer transition-colors ${
                        n.is_read ? 'bg-white' : 'bg-[#E8F1FF]/55 hover:bg-[#E8F1FF]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-[#050038]">{n.title}</p>
                        <span className="text-[11px] font-mono text-[#050038]/45 shrink-0">
                          {new Date(n.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-xs text-[#050038]/70 mt-1 leading-relaxed">{n.message}</p>
                      {!n.is_read && (
                        <span className="inline-block mt-1.5 text-[11px] font-semibold text-[#4262FF]">
                          Click to mark read
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>

      {/* Self-service Change Password Modal */}
      {pwModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/40 p-4"
          onClick={() => setPwModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border-[1.5px] border-[#050038]/12 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#050038]/10 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-extrabold text-[#050038]">
                  Change My Password
                </h3>
                <p className="text-xs text-[#050038]/60">
                  Revokes older sessions across other devices immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPwModalOpen(false)}
                className="p-1.5 rounded-lg text-[#050038]/50 hover:bg-[#FAFAFC]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#050038]/15 text-sm focus:outline-none focus:border-[#4262FF]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  New Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#050038]/15 text-sm focus:outline-none focus:border-[#4262FF]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#050038] mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#050038]/15 text-sm focus:outline-none focus:border-[#4262FF]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPwModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#050038]/15 text-xs font-bold text-[#050038]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPw}
                  className="px-5 py-2 rounded-xl bg-[#4262FF] text-white text-xs font-bold hover:bg-[#314EE6] disabled:opacity-50"
                >
                  {savingPw ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

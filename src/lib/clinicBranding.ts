import { useEffect, useState } from 'react';
import { api } from './api';
import type { SystemSettings } from '../types/hospital';

export interface ClinicCurrencyOption {
  code: string;
  symbol: string;
  label: string;
}

export const CLINIC_CURRENCIES: ClinicCurrencyOption[] = [
  { code: 'NGN', symbol: '₦', label: 'Nigerian Naira (₦ · NGN)' },
  { code: 'USD', symbol: '$', label: 'US Dollar ($ · USD)' },
  { code: 'GHS', symbol: '₵', label: 'Ghanaian Cedi (₵ · GHS)' },
  { code: 'KES', symbol: 'KSh', label: 'Kenyan Shilling (KSh · KES)' },
  { code: 'GBP', symbol: '£', label: 'British Pound (£ · GBP)' },
  { code: 'EUR', symbol: '€', label: 'Euro (€ · EUR)' },
];

export const DEFAULT_CLINIC_SETTINGS: SystemSettings = {
  id: 'default',
  hospital_name: 'MedCore Private Clinic',
  institution_name: 'MedCore Clinic Management Suite',
  clinic_address: '14 Unity Crescent, Victoria Island, Lagos',
  registration_number: 'RC-482910 · HEFAMAA-0912',
  currency_symbol: '₦',
  currency_code: 'NGN',
  logo_data_url: null,
  emergency_phone: '+234 800 555 0199',
  clinic_hours: '08:00 - 20:00 (24/7 Urgent Care & Triage)',
  announcement: '',
  max_daily_appointments: 150,
  allow_patient_cancellations: true,
  appointment_slot_minutes: 30,
  updated_at: '',
};

let cachedSettings: SystemSettings | null = null;
let inflightPromise: Promise<SystemSettings> | null = null;
const listeners = new Set<(settings: SystemSettings) => void>();

export function isSafeClinicLogoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(url) && url.length <= 500_000;
}

export function getCachedClinicSettings(): SystemSettings {
  return cachedSettings || DEFAULT_CLINIC_SETTINGS;
}

export function notifyClinicSettingsChanged(updated?: SystemSettings): void {
  if (updated) {
    cachedSettings = { ...DEFAULT_CLINIC_SETTINGS, ...updated };
    listeners.forEach((fn) => fn(cachedSettings!));
    return;
  }
  cachedSettings = null;
  void loadClinicSettings(true);
}

export async function loadClinicSettings(force = false): Promise<SystemSettings> {
  if (cachedSettings && !force) return cachedSettings;
  if (inflightPromise && !force) return inflightPromise;

  inflightPromise = api.reference
    .publicSettings()
    .then((res) => {
      const merged: SystemSettings = {
        ...DEFAULT_CLINIC_SETTINGS,
        ...(res.settings || {}),
      };
      cachedSettings = merged;
      listeners.forEach((fn) => fn(merged));
      return merged;
    })
    .catch(() => cachedSettings || DEFAULT_CLINIC_SETTINGS)
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

export function useClinicSettings(): SystemSettings {
  const [settings, setSettings] = useState<SystemSettings>(() => getCachedClinicSettings());

  useEffect(() => {
    listeners.add(setSettings);
    void loadClinicSettings(false).then((next) => setSettings(next));
    return () => {
      listeners.delete(setSettings);
    };
  }, []);

  return settings;
}

export function formatClinicMoney(amount: number | null | undefined, symbol?: string): string {
  const sym = (symbol || getCachedClinicSettings().currency_symbol || '₦').trim();
  const safeVal = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const formatted = safeVal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return sym.length > 1 ? `${sym} ${formatted}` : `${sym}${formatted}`;
}

export function formatClinicMoneyCompact(amount: number | null | undefined, symbol?: string): string {
  const sym = (symbol || getCachedClinicSettings().currency_symbol || '₦').trim();
  const safeVal = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const formatted = safeVal.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  return sym.length > 1 ? `${sym} ${formatted}` : `${sym}${formatted}`;
}

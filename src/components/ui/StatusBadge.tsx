import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  FlaskConical,
  Pill,
  Stethoscope,
  XCircle,
} from 'lucide-react';

export function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();

  let colorClass = 'bg-[#FAFAFC] text-[#050038]/75 border-[#050038]/15';
  let Icon = Clock;

  if (
    normalized === 'completed' ||
    normalized === 'dispensed' ||
    normalized === 'reviewed' ||
    normalized === 'available' ||
    normalized === 'approved' ||
    normalized === 'normal' ||
    normalized === 'active' ||
    normalized === 'paid' ||
    normalized === 'billed' ||
    normalized === 'discharged'
  ) {
    colorClass = 'bg-[#E6FAF2] text-[#047857] border-[#059669]/25';
    Icon = CheckCircle2;
  } else if (
    normalized === 'in consultation' ||
    normalized === 'in progress' ||
    normalized === 'processing' ||
    normalized === 'checked in' ||
    normalized === 'sample collected' ||
    normalized === 'admitted' ||
    normalized === 'occupied'
  ) {
    colorClass = 'bg-[#E8F1FF] text-[#2D4BE0] border-[#4262FF]/25';
    Icon =
      normalized.includes('sample') || normalized === 'processing' ? FlaskConical : Stethoscope;
  } else if (
    normalized === 'booked' ||
    normalized === 'waiting' ||
    normalized === 'pending' ||
    normalized === 'awaiting lab' ||
    normalized === 'partially dispensed' ||
    normalized === 'partially paid' ||
    normalized === 'rescheduled' ||
    normalized === 'urgent' ||
    normalized === 'abnormal' ||
    normalized === 'maintenance'
  ) {
    colorClass = 'bg-[#FFF5C2] text-[#050038] border-[#EAB308]/40';
    Icon = normalized === 'partially dispensed' ? Pill : Clock;
  } else if (
    normalized === 'cancelled' ||
    normalized === 'unavailable' ||
    normalized === 'emergency' ||
    normalized === 'critical' ||
    normalized === 'stat' ||
    normalized === 'inactive' ||
    normalized === 'unpaid' ||
    normalized === 'voided' ||
    normalized === 'waived'
  ) {
    colorClass = 'bg-[#FFE4E6] text-[#BE123C] border-[#E11D48]/25';
    Icon =
      normalized === 'cancelled' ||
      normalized === 'unavailable' ||
      normalized === 'voided' ||
      normalized === 'waived'
        ? XCircle
        : AlertTriangle;
  } else {
    Icon = FileCheck2;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 ${colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{status}</span>
    </span>
  );
}

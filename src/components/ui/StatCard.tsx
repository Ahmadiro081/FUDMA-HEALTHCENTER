import React from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon: React.ReactNode;
  accent?: 'blue' | 'teal' | 'amber' | 'emerald' | 'red';
}

export function StatCard({ label, value, hint, icon, accent = 'blue' }: StatCardProps) {
  const iconBg =
    accent === 'teal'
      ? 'bg-[#E6FAF2] text-[#059669] border-[#059669]/20'
      : accent === 'amber'
        ? 'bg-[#FFF5C2] text-[#050038] border-[#EAB308]/35'
        : accent === 'emerald'
          ? 'bg-[#D1FAE5] text-[#047857] border-[#059669]/25'
          : accent === 'red'
            ? 'bg-[#FFE4E6] text-[#BE123C] border-[#E11D48]/25'
            : 'bg-[#E8F1FF] text-[#4262FF] border-[#4262FF]/20';

  return (
    <div className="miro-card-subtle p-5 flex items-start justify-between gap-4 transition-shadow hover:shadow-[0_8px_24px_rgba(5,0,56,0.07)]">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#050038]/55 truncate">
          {label}
        </p>
        <p className="mt-2 text-2xl font-extrabold text-[#050038] font-mono tabular-nums tracking-tight">
          {value}
        </p>
        {hint && <p className="mt-1 text-xs text-[#050038]/60 truncate">{hint}</p>}
      </div>
      <div
        className={`w-11 h-11 rounded-xl border-[1.5px] flex items-center justify-center shrink-0 ${iconBg}`}
      >
        {icon}
      </div>
    </div>
  );
}

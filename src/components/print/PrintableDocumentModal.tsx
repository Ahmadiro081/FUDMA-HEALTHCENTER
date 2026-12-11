import React, { useEffect } from 'react';
import { HeartPulse, Printer, X } from 'lucide-react';
import {
  formatClinicMoney,
  isSafeClinicLogoUrl,
  useClinicSettings,
} from '../../lib/clinicBranding';
import type {
  HmoClaimsReport,
  InvoiceRecord,
  LaboratoryRequest,
  PatientMedicalFolder,
  PatientRecord,
  Prescription,
  ShiftClosingReport,
  WardAdmission,
} from '../../types/hospital';

export type PrintableDocument =
  | { type: 'invoice'; invoice: InvoiceRecord }
  | { type: 'lab'; request: LaboratoryRequest }
  | { type: 'prescription'; prescription: Prescription }
  | { type: 'shift_report'; report: ShiftClosingReport }
  | { type: 'discharge_summary'; admission: WardAdmission; patient?: PatientRecord | null }
  | { type: 'patient_folder'; folder: PatientMedicalFolder }
  | { type: 'hmo_statement'; report: HmoClaimsReport };

interface PrintableDocumentModalProps {
  document: PrintableDocument | null;
  onClose: () => void;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function PrintableDocumentModal({ document, onClose }: PrintableDocumentModalProps) {
  const settings = useClinicSettings();

  useEffect(() => {
    if (!document) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [document, onClose]);

  if (!document) return null;

  const clinicName = settings.hospital_name || 'MedCore Private Clinic';
  const clinicAddress = settings.clinic_address || '';
  const registrationNumber = settings.registration_number || '';
  const clinicHours = settings.clinic_hours || 'Mon – Sun: 24/7 Clinical & Emergency Operations';
  const emergencyPhone = settings.emergency_phone || '+234 800 555 0199';
  const currencySymbol = settings.currency_symbol || '₦';
  const currencyCode = settings.currency_code || 'NGN';
  const safeLogo = isSafeClinicLogoUrl(settings.logo_data_url) ? settings.logo_data_url! : null;

  const fmtMoney = (amount: number | null | undefined) => formatClinicMoney(amount, currencySymbol);

  const printedAt = new Date().toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  const modalTitle =
    document.type === 'invoice'
      ? document.invoice.amount_paid > 0
        ? `Payment Receipt · ${document.invoice.invoice_number}`
        : `Clinic Invoice · ${document.invoice.invoice_number}`
      : document.type === 'lab'
      ? `Laboratory Report · ${document.request.request_code}`
      : document.type === 'prescription'
      ? `Clinic Prescription · ${document.prescription.prescription_code}`
      : document.type === 'shift_report'
      ? `End-of-Day Shift Closing Report · ${document.report.report_date}`
      : document.type === 'discharge_summary'
      ? `Inpatient Discharge Summary · ${document.admission.admission_code}`
      : document.type === 'hmo_statement'
      ? `HMO Statement of Account · ${document.report.provider_filter || 'All HMO Providers'}`
      : `Patient Medical Summary · ${document.folder.patient.hospital_number}`;

  const docHeading =
    document.type === 'invoice'
      ? document.invoice.amount_paid > 0
        ? 'Official Payment Receipt'
        : 'Clinic Billing Invoice'
      : document.type === 'lab'
      ? 'Verified Laboratory Report'
      : document.type === 'prescription'
      ? 'Official Clinic Prescription (Rx)'
      : document.type === 'shift_report'
      ? 'End-of-Day Shift Closing Report'
      : document.type === 'discharge_summary'
      ? 'Inpatient Discharge Summary'
      : document.type === 'hmo_statement'
      ? 'Corporate / HMO Statement of Account'
      : 'Comprehensive Medical Summary';

  const docRefCode =
    document.type === 'invoice'
      ? document.invoice.invoice_number
      : document.type === 'lab'
      ? document.request.request_code
      : document.type === 'prescription'
      ? document.prescription.prescription_code
      : document.type === 'shift_report'
      ? `${document.report.report_date} (${currencyCode})`
      : document.type === 'discharge_summary'
      ? document.admission.admission_code
      : document.type === 'hmo_statement'
      ? `${document.report.provider_filter || 'ALL-HMO'} (${currencyCode})`
      : document.folder.patient.hospital_number;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050038]/55 p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
    >
      <div
        className="relative w-full max-w-4xl rounded-2xl border-[1.5px] border-[#050038]/15 bg-white shadow-[0_24px_64px_rgba(5,0,56,0.28)] overflow-hidden my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Non-printing Toolbar */}
        <div className="no-print flex items-center justify-between gap-3 border-b border-[#050038]/10 bg-[#FAFAFC] px-5 py-3.5 shrink-0">
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#4262FF]">
              Print Preview · A4 Ready ({currencyCode})
            </p>
            <h2 className="font-display text-sm font-bold text-[#050038] truncate">
              {modalTitle}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#4262FF] px-4 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] transition-colors"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#050038]/15 bg-white p-2 text-[#050038]/70 hover:text-[#050038] transition-colors"
              aria-label="Close print preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Sheet */}
        <div className="overflow-y-auto p-5 sm:p-8 bg-slate-100/60 flex-1">
          <article className="print-sheet-root mx-auto max-w-[780px] rounded-xl border border-slate-200 bg-white p-6 sm:p-10 text-[#050038] shadow-sm">
            {/* Shared Clinic Letterhead */}
            <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#050038] pb-5">
              <div className="flex items-start gap-3.5">
                {safeLogo ? (
                  <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-[#050038]/15 bg-white p-1.5 shrink-0 overflow-hidden">
                    <img
                      src={safeLogo}
                      alt={`${clinicName} logo`}
                      className="h-full w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#FFD02F] text-[#050038] border border-[#050038]/20 shrink-0">
                    <HeartPulse className="h-6 w-6" />
                  </div>
                )}
                <div>
                  <h1 className="font-display text-xl font-extrabold tracking-tight text-[#050038]">
                    {clinicName}
                  </h1>
                  {clinicAddress && (
                    <p className="text-xs text-slate-700 font-medium mt-0.5">{clinicAddress}</p>
                  )}
                  <p className="text-[11px] text-slate-600 mt-0.5">{clinicHours}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-[11px] font-mono text-slate-600">
                    <span>Tel: {emergencyPhone}</span>
                    {registrationNumber && <span>Reg / License: {registrationNumber}</span>}
                  </div>
                </div>
              </div>
              <div className="text-left sm:text-right">
                <p className="font-mono text-xs font-extrabold uppercase tracking-wider text-[#4262FF]">
                  {docHeading}
                </p>
                <p className="font-mono text-sm font-bold text-[#050038] mt-1">{docRefCode}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Printed: {printedAt}
                </p>
              </div>
            </header>

            {/* 1. INVOICE / PAYMENT RECEIPT BODY */}
            {document.type === 'invoice' && (
              <div className="mt-6 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="space-y-1">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Billed Patient
                    </p>
                    <p className="text-sm font-bold text-[#050038]">
                      {document.invoice.patient_name || 'Clinic Patient'}
                    </p>
                    <p className="font-mono text-slate-600">
                      Hospital No: {document.invoice.patient_hospital_number || '—'}
                    </p>
                    {document.invoice.patient_category && (
                      <p className="text-slate-600">
                        Category: {document.invoice.patient_category}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1 sm:text-right">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Billing &amp; Settlement Details
                    </p>
                    <p className="font-semibold text-[#050038]">
                      Account Type: {document.invoice.billing_type}
                    </p>
                    {document.invoice.hmo_provider && (
                      <p className="text-slate-600">
                        HMO / Corporate: {document.invoice.hmo_provider}
                        {document.invoice.patient_member_id
                          ? ` (${document.invoice.patient_member_id})`
                          : ''}
                      </p>
                    )}
                    <p className="font-mono text-slate-600">
                      Status: <strong className="text-[#050038]">{document.invoice.status}</strong>
                    </p>
                    <p className="font-mono text-slate-500">
                      Issued: {formatDateTime(document.invoice.created_at)}
                    </p>
                  </div>
                </div>

                {/* Line Items Table */}
                <div>
                  <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Itemized Clinic Services ({currencyCode})
                  </h3>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                        <th className="py-2.5 px-3 text-left font-semibold">#</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Category</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Description</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Qty</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Unit Price</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {document.invoice.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                          <td className="py-2.5 px-3 font-medium text-slate-700">
                            {item.category}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-[#050038]">
                            {item.description}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {item.quantity}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {fmtMoney(item.unit_price)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                            {fmtMoney(item.line_total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Totals Block */}
                <div className="flex justify-end">
                  <div className="w-full max-w-xs space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Subtotal</span>
                      <span className="font-mono tabular-nums font-medium">
                        {fmtMoney(document.invoice.subtotal)}
                      </span>
                    </div>
                    {document.invoice.discount_amount > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount</span>
                        <span className="font-mono tabular-nums font-medium">
                          -{fmtMoney(document.invoice.discount_amount)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-[#050038]">
                      <span>Total Payable</span>
                      <span className="font-mono tabular-nums">
                        {fmtMoney(document.invoice.total_amount)}
                      </span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Amount Paid</span>
                      <span className="font-mono tabular-nums">
                        {fmtMoney(document.invoice.amount_paid)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-[#050038]">
                      <span>Balance Due</span>
                      <span className="font-mono tabular-nums">
                        {fmtMoney(document.invoice.balance_due)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Payment Receipts History */}
                {document.invoice.payments.length > 0 && (
                  <div>
                    <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Payments Received
                    </h3>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                          <th className="py-2 px-3 text-left font-semibold">Receipt #</th>
                          <th className="py-2 px-3 text-left font-semibold">Date &amp; Time</th>
                          <th className="py-2 px-3 text-left font-semibold">Method</th>
                          <th className="py-2 px-3 text-left font-semibold">Reference</th>
                          <th className="py-2 px-3 text-left font-semibold">Cashier</th>
                          <th className="py-2 px-3 text-right font-semibold">Paid</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {document.invoice.payments.map((pmt) => (
                          <tr key={pmt.id}>
                            <td className="py-2 px-3 font-mono font-semibold text-[#050038]">
                              {pmt.receipt_number}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-600">
                              {formatDateTime(pmt.paid_at)}
                            </td>
                            <td className="py-2 px-3 font-medium">{pmt.payment_method}</td>
                            <td className="py-2 px-3 font-mono text-slate-600">
                              {pmt.reference_code || '—'}
                            </td>
                            <td className="py-2 px-3 text-slate-700">
                              {pmt.received_by_name || 'Billing Officer'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold tabular-nums text-emerald-700">
                              {fmtMoney(pmt.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {document.invoice.notes && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                    <span className="font-semibold text-[#050038]">Billing Notes: </span>
                    {document.invoice.notes}
                  </div>
                )}

                <footer className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
                  <div>
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Cashier / Billing Officer
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Issued by: {document.invoice.created_by_name || 'Clinic Billing Desk'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Patient / Representative Acknowledgement
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Official computer-generated clinic receipt
                    </p>
                  </div>
                </footer>
              </div>
            )}

            {/* 2. LABORATORY DIAGNOSTIC REPORT BODY */}
            {document.type === 'lab' && (
              <div className="mt-6 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="space-y-1">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Patient Information
                    </p>
                    <p className="text-sm font-bold text-[#050038]">
                      {document.request.patient_name || 'Clinic Patient'}
                    </p>
                    <p className="font-mono text-slate-600">
                      Hospital No: {document.request.patient_hospital_number || '—'}
                    </p>
                    <p className="text-slate-600">
                      Referring Doctor: {document.request.doctor_name || 'Clinic Physician'}
                    </p>
                  </div>
                  <div className="space-y-1 sm:text-right">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Investigation Details
                    </p>
                    <p className="font-bold text-[#050038]">{document.request.test_name}</p>
                    <p className="text-slate-600">
                      Category: {document.request.test_category} · Urgency:{' '}
                      {document.request.urgency}
                    </p>
                    <p className="font-mono text-slate-600">
                      Status: <strong className="text-[#050038]">{document.request.status}</strong>
                    </p>
                    <p className="font-mono text-slate-500">
                      Reported:{' '}
                      {formatDateTime(
                        document.request.result?.created_at || document.request.updated_at
                      )}
                    </p>
                  </div>
                </div>

                {document.request.clinical_notes && (
                  <div className="rounded-lg border border-slate-200 px-4 py-3 text-xs">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Clinical Indication
                    </p>
                    <p className="mt-1 text-slate-700">{document.request.clinical_notes}</p>
                  </div>
                )}

                {document.request.result ? (
                  <div className="space-y-4">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                          <th className="py-2.5 px-3 text-left font-semibold">Investigation</th>
                          <th className="py-2.5 px-3 text-left font-semibold">Measured Value</th>
                          <th className="py-2.5 px-3 text-left font-semibold">Reference Range</th>
                          <th className="py-2.5 px-3 text-left font-semibold">Interpretation</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-slate-200">
                          <td className="py-3 px-3 font-semibold text-[#050038]">
                            {document.request.test_name}
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-[#050038]">
                            {document.request.result.numeric_value || 'See findings'}
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-600">
                            {document.request.result.reference_range || '—'}
                          </td>
                          <td className="py-3 px-3 font-bold text-[#050038]">
                            {document.request.result.interpretation}
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Diagnostic Findings
                      </p>
                      <p className="text-sm leading-relaxed text-[#050038]">
                        {document.request.result.findings}
                      </p>
                      {document.request.result.scientist_remarks && (
                        <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
                          <span className="font-semibold text-[#050038]">Scientist Remarks: </span>
                          {document.request.result.scientist_remarks}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                    Diagnostic results have not yet been recorded for this investigation.
                  </div>
                )}

                <footer className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
                  <div>
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Medical Laboratory Scientist
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Verified by: {document.request.result?.recorded_by_name || 'Laboratory Unit'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Reviewing Consultant Physician
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {document.request.doctor_name || 'Attending Doctor'}
                    </p>
                  </div>
                </footer>
              </div>
            )}

            {/* 3. OFFICIAL CLINIC PRESCRIPTION (Rx) BODY */}
            {document.type === 'prescription' && (
              <div className="mt-6 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="space-y-1">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Patient Details
                    </p>
                    <p className="text-sm font-bold text-[#050038]">
                      {document.prescription.patient_name || 'Clinic Patient'}
                    </p>
                    <p className="font-mono text-slate-600">
                      Hospital No: {document.prescription.patient_hospital_number || '—'}
                    </p>
                  </div>
                  <div className="space-y-1 sm:text-right">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Prescription Metadata
                    </p>
                    <p className="font-semibold text-[#050038]">
                      Prescribing Doctor: {document.prescription.doctor_name || 'Clinic Physician'}
                    </p>
                    <p className="font-mono text-slate-600">
                      Dispensary Status:{' '}
                      <strong className="text-[#050038]">{document.prescription.status}</strong>
                    </p>
                    <p className="font-mono text-slate-500">
                      Issued: {formatDateTime(document.prescription.created_at)}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="font-display text-lg font-extrabold text-[#4262FF]">Rx</span>
                    <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Prescribed Medications &amp; Dosage Regimen
                    </h3>
                  </div>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                        <th className="py-2.5 px-3 text-left font-semibold">#</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Medication</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Dosage</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Frequency</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Duration</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Qty</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Instructions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {document.prescription.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                          <td className="py-2.5 px-3 font-semibold text-[#050038]">
                            {item.medication_name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">{item.dosage}</td>
                          <td className="py-2.5 px-3 text-slate-700">{item.frequency}</td>
                          <td className="py-2.5 px-3 text-slate-700">{item.duration}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                            {item.quantity_prescribed}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {item.instructions || 'Take as directed'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {document.prescription.pharmacist_notes && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
                    <span className="font-semibold text-[#050038]">
                      Pharmacist Counseling Notes:{' '}
                    </span>
                    {document.prescription.pharmacist_notes}
                  </div>
                )}

                <footer className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
                  <div>
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Prescribing Physician Signature
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {document.prescription.doctor_name || 'Attending Doctor'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Dispensing Pharmacist Signature
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {document.prescription.dispensing_records?.[0]?.dispensed_by_name ||
                        'Clinic Pharmacy Unit'}
                    </p>
                  </div>
                </footer>
              </div>
            )}

            {/* 4. END-OF-DAY SHIFT CLOSING REPORT BODY */}
            {document.type === 'shift_report' && (
              <div className="mt-6 space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-slate-500">Cash</p>
                    <p className="font-mono font-bold text-[#050038] mt-1 tabular-nums">
                      {fmtMoney(document.report.cash_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-slate-500">POS / Card</p>
                    <p className="font-mono font-bold text-[#050038] mt-1 tabular-nums">
                      {fmtMoney(document.report.pos_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-slate-500">Transfer</p>
                    <p className="font-mono font-bold text-[#050038] mt-1 tabular-nums">
                      {fmtMoney(document.report.transfer_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-slate-500">HMO Claim</p>
                    <p className="font-mono font-bold text-[#050038] mt-1 tabular-nums">
                      {fmtMoney(document.report.hmo_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-[#4262FF]">Grand Total</p>
                    <p className="font-mono font-extrabold text-[#4262FF] mt-1 tabular-nums">
                      {fmtMoney(document.report.grand_total)}
                    </p>
                  </div>
                </div>

                <div>
                  <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Cashier Shift Breakdown ({document.report.total_receipts} receipts)
                  </h3>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                        <th className="py-2.5 px-3 text-left font-semibold">Cashier</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Receipts</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Cash</th>
                        <th className="py-2.5 px-3 text-right font-semibold">POS</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Transfer</th>
                        <th className="py-2.5 px-3 text-right font-semibold">HMO</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {document.report.cashiers.map((row) => (
                        <tr key={row.cashier_id}>
                          <td className="py-2.5 px-3 font-semibold text-[#050038]">
                            {row.cashier_name}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {row.receipt_count}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {fmtMoney(row.cash_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {fmtMoney(row.pos_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {fmtMoney(row.transfer_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {fmtMoney(row.hmo_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#050038]">
                            {fmtMoney(row.grand_total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <footer className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
                  <div>
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Prepared By (Billing / Cashier Lead)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Shift Date: {document.report.report_date}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Verified By (Clinic Administrator / Owner)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Cash &amp; bank settlement reconciliation sign-off
                    </p>
                  </div>
                </footer>
              </div>
            )}

            {/* 5. INPATIENT DISCHARGE SUMMARY & MEDICAL CERTIFICATE */}
            {document.type === 'discharge_summary' && (
              <div className="mt-6 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="space-y-1">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Patient Particulars
                    </p>
                    <p className="text-sm font-bold text-[#050038]">
                      {document.admission.patient_name || document.patient?.full_name || 'Inpatient'}
                    </p>
                    <p className="font-mono text-slate-600">
                      Hospital No:{' '}
                      {document.admission.patient_hospital_number ||
                        document.patient?.hospital_number ||
                        '—'}
                    </p>
                    {document.patient?.gender && (
                      <p className="text-slate-600">
                        Gender: {document.patient.gender}
                        {document.patient.date_of_birth
                          ? ` · DOB: ${formatDateOnly(document.patient.date_of_birth)}`
                          : ''}
                      </p>
                    )}
                    {document.patient?.blood_group && (
                      <p className="text-slate-600">
                        Blood Group: {document.patient.blood_group}
                        {document.patient.genotype ? ` · Genotype: ${document.patient.genotype}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1 sm:text-right">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Inpatient Episode
                    </p>
                    <p className="font-bold text-[#050038]">
                      {document.admission.ward_name || 'Clinic Ward'} · Bed{' '}
                      {document.admission.bed_number || '—'}
                    </p>
                    <p className="font-mono text-slate-600">
                      Admitted: {formatDateTime(document.admission.admitted_at)}
                    </p>
                    <p className="font-mono text-slate-600">
                      Discharged:{' '}
                      {document.admission.discharged_at
                        ? formatDateTime(document.admission.discharged_at)
                        : 'Active Inpatient'}
                    </p>
                    <p className="font-mono text-slate-600">
                      Length of Stay:{' '}
                      <strong className="text-[#050038]">
                        {document.admission.days_admitted || 1} day(s)
                      </strong>{' '}
                      · Est. Bed Fee:{' '}
                      <strong className="text-[#050038]">
                        {fmtMoney(
                          document.admission.estimated_bed_charge ??
                            (document.admission.days_admitted || 1) * document.admission.daily_rate
                        )}
                      </strong>
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Admitting Diagnosis &amp; Clinical Indication
                  </p>
                  <p className="text-sm font-semibold text-[#050038]">
                    {document.admission.admitting_diagnosis}
                  </p>
                  <p className="text-xs text-slate-600">
                    Attending Physician:{' '}
                    <span className="font-semibold text-[#050038]">
                      {document.admission.admitting_doctor_name || 'Clinic Duty Physician'}
                    </span>{' '}
                    · Admission Status:{' '}
                    <span className="font-mono font-semibold text-[#050038]">
                      {document.admission.status}
                    </span>
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Discharge Summary, Condition &amp; Home-Care Instructions
                  </p>
                  <p className="text-sm leading-relaxed text-[#050038] whitespace-pre-line">
                    {document.admission.discharge_summary ||
                      'Patient remained clinically stable during admission. Continue prescribed oral regimen, maintain hydration, and attend scheduled outpatient review or return immediately if danger signs develop.'}
                  </p>
                </div>

                {document.admission.rounds && document.admission.rounds.length > 0 && (
                  <div>
                    <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Inpatient Nursing &amp; Ward Round Progress Notes
                    </h3>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                          <th className="py-2 px-3 text-left font-semibold">Date &amp; Time</th>
                          <th className="py-2 px-3 text-left font-semibold">Round Type</th>
                          <th className="py-2 px-3 text-left font-semibold">Clinical Observation</th>
                          <th className="py-2 px-3 text-left font-semibold">Recorded By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {document.admission.rounds.slice(0, 12).map((note) => (
                          <tr key={note.id}>
                            <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">
                              {formatDateTime(note.created_at)}
                            </td>
                            <td className="py-2 px-3 font-semibold text-[#050038] whitespace-nowrap">
                              {note.note_type}
                            </td>
                            <td className="py-2 px-3 text-slate-700">{note.clinical_note}</td>
                            <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                              {note.recorded_by_name}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <footer className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
                  <div>
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Discharging Physician Signature &amp; Stamp
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {document.admission.admitting_doctor_name || 'Attending Medical Officer'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Ward Nursing Officer / Patient Acknowledgement
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Admitted by: {document.admission.admitted_by_name || 'Nursing Station'}
                    </p>
                  </div>
                </footer>
              </div>
            )}

            {/* 6. COMPREHENSIVE PATIENT MEDICAL SUMMARY (FOLDER) */}
            {document.type === 'patient_folder' && (
              <div className="mt-6 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="space-y-1">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Patient Demographics
                    </p>
                    <p className="text-base font-bold text-[#050038]">
                      {document.folder.patient.full_name}
                    </p>
                    <p className="font-mono text-slate-600">
                      Hospital No: {document.folder.patient.hospital_number}
                      {document.folder.patient.member_id
                        ? ` · Member ID: ${document.folder.patient.member_id}`
                        : ''}
                    </p>
                    <p className="text-slate-600">
                      Gender: {document.folder.patient.gender || '—'} · DOB:{' '}
                      {formatDateOnly(document.folder.patient.date_of_birth)} · Phone:{' '}
                      {document.folder.patient.phone || '—'}
                    </p>
                  </div>
                  <div className="space-y-1 sm:text-right">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Clinical Bio-Profile
                    </p>
                    <p className="font-semibold text-[#050038]">
                      Category: {document.folder.patient.patient_category}
                    </p>
                    <p className="font-mono text-slate-700">
                      Blood Group: <strong>{document.folder.patient.blood_group || 'Unknown'}</strong>{' '}
                      · Genotype: <strong>{document.folder.patient.genotype || 'Unknown'}</strong>
                    </p>
                    <p className="text-rose-700 font-semibold">
                      Allergies: {document.folder.patient.allergies || 'None reported'}
                    </p>
                  </div>
                </div>

                {/* Summary Strip */}
                <div className="grid grid-cols-5 gap-2 text-center text-xs">
                  {[
                    { label: 'Visits', value: document.folder.appointments.length },
                    { label: 'Consults', value: document.folder.consultations.length },
                    { label: 'Lab Tests', value: document.folder.lab_requests.length },
                    { label: 'Rx Orders', value: document.folder.prescriptions.length },
                    { label: 'Admissions', value: document.folder.admissions.length },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 py-2 px-1"
                    >
                      <p className="font-mono text-[10px] uppercase text-slate-500">{s.label}</p>
                      <p className="font-mono text-sm font-bold text-[#050038]">{s.value}</p>
                    </div>
                  ))}
                </div>

                {/* Latest Vitals */}
                {document.folder.vitals.length > 0 && (
                  <div>
                    <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Recent Nursing Vitals
                    </h3>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                          <th className="py-2 px-2.5 text-left font-semibold">Date</th>
                          <th className="py-2 px-2.5 text-left font-semibold">BP</th>
                          <th className="py-2 px-2.5 text-left font-semibold">Temp</th>
                          <th className="py-2 px-2.5 text-left font-semibold">Pulse</th>
                          <th className="py-2 px-2.5 text-left font-semibold">SpO2</th>
                          <th className="py-2 px-2.5 text-left font-semibold">Weight</th>
                          <th className="py-2 px-2.5 text-left font-semibold">Priority</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {document.folder.vitals.slice(0, 5).map((v) => (
                          <tr key={v.id}>
                            <td className="py-2 px-2.5 font-mono text-slate-600">
                              {formatDateOnly(v.created_at)}
                            </td>
                            <td className="py-2 px-2.5 font-mono font-semibold">
                              {v.blood_pressure || '—'}
                            </td>
                            <td className="py-2 px-2.5 font-mono">
                              {v.temperature_c != null ? `${v.temperature_c}°C` : '—'}
                            </td>
                            <td className="py-2 px-2.5 font-mono">
                              {v.pulse_bpm != null ? `${v.pulse_bpm} bpm` : '—'}
                            </td>
                            <td className="py-2 px-2.5 font-mono">
                              {v.spo2_percent != null ? `${v.spo2_percent}%` : '—'}
                            </td>
                            <td className="py-2 px-2.5 font-mono">
                              {v.weight_kg != null ? `${v.weight_kg} kg` : '—'}
                            </td>
                            <td className="py-2 px-2.5 font-semibold">{v.priority}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Consultations */}
                <div>
                  <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Clinical Consultations &amp; Diagnoses
                  </h3>
                  {document.folder.consultations.length === 0 ? (
                    <p className="text-xs text-slate-500">No recorded doctor consultations yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {document.folder.consultations.slice(0, 6).map((c) => (
                        <div key={c.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                          <div className="flex justify-between gap-2">
                            <span className="font-bold text-[#050038]">{c.diagnosis}</span>
                            <span className="font-mono text-slate-500">
                              {formatDateOnly(c.created_at)} · {c.doctor_name || 'Physician'}
                            </span>
                          </div>
                          <p className="text-slate-700 mt-1">
                            <span className="font-semibold">Complaint:</span> {c.chief_complaint}
                          </p>
                          {c.treatment_plan && (
                            <p className="text-slate-600 mt-0.5">
                              <span className="font-semibold">Plan:</span> {c.treatment_plan}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Laboratory & Prescriptions */}
                {(document.folder.lab_requests.length > 0 ||
                  document.folder.prescriptions.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                        Laboratory Investigations
                      </h3>
                      <div className="space-y-2">
                        {document.folder.lab_requests.slice(0, 6).map((lab) => (
                          <div key={lab.id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                            <p className="font-bold text-[#050038]">
                              {lab.test_name}{' '}
                              <span className="font-mono text-[10px] text-slate-500">
                                ({lab.status})
                              </span>
                            </p>
                            {lab.result ? (
                              <p className="text-slate-700 mt-0.5">
                                {lab.result.numeric_value ? `${lab.result.numeric_value} — ` : ''}
                                {lab.result.findings} ({lab.result.interpretation})
                              </p>
                            ) : (
                              <p className="text-slate-500 mt-0.5">Result pending</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                        Prescriptions History
                      </h3>
                      <div className="space-y-2">
                        {document.folder.prescriptions.slice(0, 6).map((rx) => (
                          <div key={rx.id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                            <div className="flex justify-between">
                              <span className="font-mono font-bold text-[#050038]">
                                {rx.prescription_code}
                              </span>
                              <span className="text-slate-500">{rx.status}</span>
                            </div>
                            <p className="text-slate-700 mt-1">
                              {rx.items
                                .map((it) => `${it.medication_name} (${it.dosage}, ${it.duration})`)
                                .join(' · ')}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Billing Summary */}
                {document.folder.invoices.length > 0 && (
                  <div>
                    <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Billing Account Summary
                    </h3>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                          <th className="py-2 px-3 text-left font-semibold">Invoice #</th>
                          <th className="py-2 px-3 text-left font-semibold">Date</th>
                          <th className="py-2 px-3 text-left font-semibold">Status</th>
                          <th className="py-2 px-3 text-right font-semibold">Total</th>
                          <th className="py-2 px-3 text-right font-semibold">Paid</th>
                          <th className="py-2 px-3 text-right font-semibold">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {document.folder.invoices.slice(0, 6).map((inv) => (
                          <tr key={inv.id}>
                            <td className="py-2 px-3 font-mono font-semibold text-[#050038]">
                              {inv.invoice_number}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-600">
                              {formatDateOnly(inv.created_at)}
                            </td>
                            <td className="py-2 px-3 font-medium">{inv.status}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {fmtMoney(inv.total_amount)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                              {fmtMoney(inv.amount_paid)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">
                              {fmtMoney(inv.balance_due)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <footer className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
                  <div>
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Medical Records / Clinic Physician Sign-Off
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Confidential patient medical summary · {clinicName}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Clinic Official Stamp &amp; Date
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {registrationNumber || 'Authorized Electronic Health Record Extract'}
                    </p>
                  </div>
                </footer>
              </div>
            )}

            {/* 7. HMO / CORPORATE STATEMENT OF ACCOUNT */}
            {document.type === 'hmo_statement' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-[#FAFAFC] p-4 text-xs">
                  <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Statement Addressed To
                    </p>
                    <p className="text-sm font-bold text-[#050038]">
                      {document.report.provider_filter || 'All Corporate & HMO Providers'}
                    </p>
                    <p className="text-slate-600">
                      Billing Account: Corporate / HMO Claims Schedule
                    </p>
                    <p className="text-slate-600">
                      Total Claim Invoices:{' '}
                      <span className="font-mono font-semibold text-[#050038]">
                        {document.report.invoice_count}
                      </span>
                    </p>
                  </div>
                  <div className="space-y-1 sm:text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Statement Period
                    </p>
                    <p className="font-mono font-bold text-[#050038]">
                      {document.report.from_date || document.report.to_date
                        ? `${document.report.from_date || 'Start'} to ${document.report.to_date || 'Present'}`
                        : 'All Active Claim Dates'}
                    </p>
                    <p className="text-slate-600">
                      Settlement Currency:{' '}
                      <span className="font-mono font-semibold text-[#050038]">
                        {currencyCode} ({currencySymbol})
                      </span>
                    </p>
                    <p className="text-slate-600">Generated: {printedAt}</p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Total Claims Billed
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#050038]">
                      {fmtMoney(document.report.total_billed)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      Total Settled / Remitted
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-emerald-700">
                      {fmtMoney(document.report.total_settled)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#4262FF]/30 bg-[#4262FF]/5 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#4262FF]">
                      Net Outstanding Payable
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#050038]">
                      {fmtMoney(document.report.outstanding_balance)}
                    </p>
                  </div>
                </div>

                {!document.report.provider_filter && document.report.providers.length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Summary by HMO / Corporate Provider
                    </h3>
                    <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2 px-3 font-bold">Provider / Corporate</th>
                          <th className="py-2 px-3 text-center font-bold">Claims</th>
                          <th className="py-2 px-3 text-center font-bold">Unpaid</th>
                          <th className="py-2 px-3 text-right font-bold">Total Billed</th>
                          <th className="py-2 px-3 text-right font-bold">Settled</th>
                          <th className="py-2 px-3 text-right font-bold">Balance Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {document.report.providers.map((prov) => (
                          <tr key={prov.provider_name}>
                            <td className="py-2 px-3 font-semibold text-[#050038]">
                              {prov.provider_name}
                            </td>
                            <td className="py-2 px-3 text-center font-mono tabular-nums">
                              {prov.invoice_count}
                            </td>
                            <td className="py-2 px-3 text-center font-mono tabular-nums text-amber-700">
                              {prov.unpaid_count}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {fmtMoney(prov.total_billed)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                              {fmtMoney(prov.total_settled)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold tabular-nums text-[#050038]">
                              {fmtMoney(prov.outstanding_balance)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Itemized Claim Schedule
                  </h3>
                  {document.report.invoices.length === 0 ? (
                    <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                      No Corporate / HMO invoices matched the selected statement period.
                    </p>
                  ) : (
                    <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2 px-3 font-bold">Invoice #</th>
                          <th className="py-2 px-3 font-bold">Date</th>
                          <th className="py-2 px-3 font-bold">Enrollee / Patient</th>
                          <th className="py-2 px-3 font-bold">Services Rendered</th>
                          <th className="py-2 px-3 text-right font-bold">Total</th>
                          <th className="py-2 px-3 text-right font-bold">Settled</th>
                          <th className="py-2 px-3 text-right font-bold">Balance</th>
                          <th className="py-2 px-3 font-bold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {document.report.invoices.map((inv) => {
                          const servicesText =
                            inv.items && inv.items.length > 0
                              ? inv.items.map((it) => it.description).join(', ')
                              : inv.notes || 'Clinical Services';
                          return (
                            <tr key={inv.id}>
                              <td className="py-2 px-3 font-mono font-semibold text-[#050038] whitespace-nowrap">
                                {inv.invoice_number}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">
                                {formatDateOnly(inv.created_at)}
                              </td>
                              <td className="py-2 px-3">
                                <p className="font-semibold text-[#050038]">
                                  {inv.patient_name || 'Patient'}
                                </p>
                                <p className="font-mono text-[10px] text-slate-500">
                                  {inv.patient_hospital_number || '—'}
                                  {!document.report.provider_filter && inv.hmo_provider
                                    ? ` · ${inv.hmo_provider}`
                                    : ''}
                                </p>
                              </td>
                              <td className="py-2 px-3 text-slate-700 max-w-[200px]">
                                {servicesText}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                {fmtMoney(inv.total_amount)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                                {fmtMoney(inv.amount_paid)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold tabular-nums text-[#050038]">
                                {fmtMoney(inv.balance_due)}
                              </td>
                              <td className="py-2 px-3 font-semibold whitespace-nowrap">
                                {inv.status}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 border-t-2 border-slate-300 font-bold text-[#050038]">
                          <td colSpan={4} className="py-2.5 px-3 text-right uppercase text-[11px]">
                            Statement Totals
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {fmtMoney(document.report.total_billed)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                            {fmtMoney(document.report.total_settled)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#4262FF]">
                            {fmtMoney(document.report.outstanding_balance)}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </div>

                <footer className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
                  <div>
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      Clinic Billing / Accounts Manager
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Prepared by {clinicName} · {emergencyPhone}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="h-10 border-b border-dashed border-slate-400" />
                    <p className="mt-1.5 font-semibold text-[#050038]">
                      HMO Claims Verifier / Corporate Approval
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Remittance &amp; Authorization Sign-Off
                    </p>
                  </div>
                </footer>
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}

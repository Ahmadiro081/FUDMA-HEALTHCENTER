import React, { useEffect, useState } from 'react';
import { HeartPulse, Printer, X } from 'lucide-react';
import { api } from '../../lib/api';
import type {
  InvoiceRecord,
  LaboratoryRequest,
  Prescription,
  ShiftClosingReport,
  SystemSettings,
} from '../../types/hospital';

export type PrintableDocument =
  | { type: 'invoice'; invoice: InvoiceRecord }
  | { type: 'lab'; request: LaboratoryRequest }
  | { type: 'prescription'; prescription: Prescription }
  | { type: 'shift_report'; report: ShiftClosingReport };

interface PrintableDocumentModalProps {
  document: PrintableDocument | null;
  onClose: () => void;
}

function formatNaira(amount: number): string {
  return `₦${Number(amount || 0).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-NG', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PrintableDocumentModal({ document, onClose }: PrintableDocumentModalProps) {
  const [settings, setSettings] = useState<SystemSettings | null>(null);

  useEffect(() => {
    let active = true;
    api.reference
      .publicSettings()
      .then((res) => {
        if (active) setSettings(res.settings);
      })
      .catch(() => {
        // Fallback header defaults remain safe if public settings fail
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!document) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [document, onClose]);

  if (!document) return null;

  const clinicName = settings?.hospital_name || 'MedCore Private Clinic';
  const clinicHours = settings?.clinic_hours || 'Mon – Sun: 24/7 Clinical & Emergency Operations';
  const emergencyPhone = settings?.emergency_phone || '+234 800 633 2673';
  const printedAt = new Date().toLocaleString('en-NG', {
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
      : `End-of-Day Shift Closing Report · ${document.report.report_date}`;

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
              Print Preview · A4 Ready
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
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FFD02F] text-[#050038] border border-[#050038]/20 shrink-0">
                  <HeartPulse className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="font-display text-xl font-extrabold tracking-tight text-[#050038]">
                    {clinicName}
                  </h1>
                  <p className="text-xs text-slate-600 mt-0.5">{clinicHours}</p>
                  <p className="text-xs font-mono text-slate-600 mt-0.5">
                    Reception &amp; Emergency: {emergencyPhone}
                  </p>
                </div>
              </div>
              <div className="text-left sm:text-right">
                <p className="font-mono text-xs font-extrabold uppercase tracking-wider text-[#4262FF]">
                  {document.type === 'invoice'
                    ? document.invoice.amount_paid > 0
                      ? 'Official Payment Receipt'
                      : 'Clinic Billing Invoice'
                    : document.type === 'lab'
                    ? 'Verified Laboratory Report'
                    : document.type === 'prescription'
                    ? 'Official Clinic Prescription (Rx)'
                    : 'End-of-Day Shift Closing Report'}
                </p>
                <p className="font-mono text-sm font-bold text-[#050038] mt-1">
                  {document.type === 'invoice'
                    ? document.invoice.invoice_number
                    : document.type === 'lab'
                    ? document.request.request_code
                    : document.type === 'prescription'
                    ? document.prescription.prescription_code
                    : document.report.report_date}
                </p>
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
                    Itemized Clinic Services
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
                            {formatNaira(item.unit_price)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                            {formatNaira(item.line_total)}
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
                        {formatNaira(document.invoice.subtotal)}
                      </span>
                    </div>
                    {document.invoice.discount_amount > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount</span>
                        <span className="font-mono tabular-nums font-medium">
                          -{formatNaira(document.invoice.discount_amount)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-[#050038]">
                      <span>Total Payable</span>
                      <span className="font-mono tabular-nums">
                        {formatNaira(document.invoice.total_amount)}
                      </span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Amount Paid</span>
                      <span className="font-mono tabular-nums">
                        {formatNaira(document.invoice.amount_paid)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-[#050038]">
                      <span>Balance Due</span>
                      <span className="font-mono tabular-nums">
                        {formatNaira(document.invoice.balance_due)}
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
                              {formatNaira(pmt.amount)}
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
                      {formatNaira(document.report.cash_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-slate-500">POS / Card</p>
                    <p className="font-mono font-bold text-[#050038] mt-1 tabular-nums">
                      {formatNaira(document.report.pos_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-slate-500">Transfer</p>
                    <p className="font-mono font-bold text-[#050038] mt-1 tabular-nums">
                      {formatNaira(document.report.transfer_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-slate-500">HMO Claim</p>
                    <p className="font-mono font-bold text-[#050038] mt-1 tabular-nums">
                      {formatNaira(document.report.hmo_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-[#4262FF]">Grand Total</p>
                    <p className="font-mono font-extrabold text-[#4262FF] mt-1 tabular-nums">
                      {formatNaira(document.report.grand_total)}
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
                            {formatNaira(row.cash_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatNaira(row.pos_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatNaira(row.transfer_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatNaira(row.hmo_total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#050038]">
                            {formatNaira(row.grand_total)}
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
          </article>
        </div>
      </div>
    </div>
  );
}

import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import type {
  BulkPatientImportInputRow,
  BulkPatientImportSummary,
  BulkPatientPreviewRow,
} from '../../types/hospital';

interface BulkPatientImportPanelProps {
  onImportComplete: () => Promise<void>;
}

const TEMPLATE_HEADERS = [
  'full_name',
  'phone',
  'email',
  'patient_category',
  'member_id',
  'clinic_unit',
  'gender',
  'date_of_birth',
  'blood_group',
  'genotype',
  'allergies',
  'emergency_contact_name',
  'emergency_contact_phone',
  'address',
];

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s\-/]+/g, '_');
}

function pickColumn(record: Record<string, string>, keys: string[]): string {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== '') {
      return record[key];
    }
  }
  return '';
}

export function BulkPatientImportPanel({ onImportComplete }: BulkPatientImportPanelProps) {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<BulkPatientImportInputRow[]>([]);
  const [previewRows, setPreviewRows] = useState<BulkPatientPreviewRow[]>([]);
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState<BulkPatientImportSummary | null>(null);

  const previewStats = useMemo(() => {
    let valid = 0;
    let duplicate = 0;
    let invalid = 0;
    for (const row of previewRows) {
      if (row.status === 'valid') valid += 1;
      else if (row.status === 'duplicate') duplicate += 1;
      else invalid += 1;
    }
    return { valid, duplicate, invalid, total: previewRows.length };
  }, [previewRows]);

  const handleDownloadTemplate = () => {
    const sampleRows = [
      TEMPLATE_HEADERS,
      [
        'Grace Adeyemi',
        '+2348035550191',
        'grace.adeyemi@example.com',
        'Corporate / HMO',
        'AXA-44910',
        'General Outpatient (OPD)',
        'Female',
        '1991-06-18',
        'O+',
        'AA',
        'None known',
        'Tunde Adeyemi',
        '+2348035550192',
        '14 Victoria Crescent, Lagos',
      ],
      [
        'Ibrahim Bello',
        '+2348094412203',
        '',
        'Outpatient',
        '',
        'Internal Medicine',
        'Male',
        '1984-11-04',
        'A+',
        'AS',
        'Penicillin',
        'Hauwa Bello',
        '+2348094412204',
        '22 Oakwood Avenue, Abuja',
      ],
    ];
    const ws = XLSX.utils.aoa_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PatientsTemplate');
    XLSX.writeFile(wb, 'medcore_clinic_patients_template.xlsx');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSummary(null);
    setFileName(file.name);
    setValidating(true);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: '',
        raw: false,
      });

      if (rawJson.length === 0) {
        showToast('The selected spreadsheet contains no data rows.', 'error');
        setParsedRows([]);
        setPreviewRows([]);
        return;
      }

      if (rawJson.length > 500) {
        showToast('Please import at most 500 patient records per upload.', 'error');
        return;
      }

      const mapped: BulkPatientImportInputRow[] = rawJson.map((rawObj, index) => {
        const normalizedObj: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawObj)) {
          normalizedObj[normalizeHeaderKey(k)] = String(v ?? '').trim();
        }
        return {
          row_number: index + 2,
          full_name: pickColumn(normalizedObj, ['full_name', 'name', 'patient_name']),
          phone: pickColumn(normalizedObj, ['phone', 'phone_number', 'mobile', 'telephone']),
          email: pickColumn(normalizedObj, ['email', 'email_address']),
          patient_category:
            pickColumn(normalizedObj, ['patient_category', 'category', 'plan_type']) || 'Outpatient',
          member_id: pickColumn(normalizedObj, ['member_id', 'hmo_id', 'insurance_id', 'policy_number']),
          clinic_unit:
            pickColumn(normalizedObj, ['clinic_unit', 'department', 'unit']) ||
            'General Outpatient (OPD)',
          gender: pickColumn(normalizedObj, ['gender', 'sex']),
          date_of_birth: pickColumn(normalizedObj, ['date_of_birth', 'dob', 'birth_date']),
          blood_group: pickColumn(normalizedObj, ['blood_group', 'blood_type']),
          genotype: pickColumn(normalizedObj, ['genotype']),
          allergies: pickColumn(normalizedObj, ['allergies', 'known_allergies']),
          emergency_contact_name: pickColumn(normalizedObj, [
            'emergency_contact_name',
            'next_of_kin',
          ]),
          emergency_contact_phone: pickColumn(normalizedObj, [
            'emergency_contact_phone',
            'next_of_kin_phone',
          ]),
          address: pickColumn(normalizedObj, ['address', 'residential_address']),
        };
      });

      setParsedRows(mapped);
      const previewRes = await api.admin.bulkPreviewPatients(mapped);
      setPreviewRows(previewRes.rows);
      showToast(`Validated ${mapped.length} patient rows from ${file.name}.`, 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to parse and validate spreadsheet.',
        'error'
      );
      setParsedRows([]);
      setPreviewRows([]);
    } finally {
      setValidating(false);
    }
  };

  const handleConfirmImport = async () => {
    if (parsedRows.length === 0 || previewStats.valid === 0) return;
    setImporting(true);
    try {
      const res = await api.admin.bulkImportPatients(parsedRows);
      setSummary(res.summary);
      showToast(
        `Imported ${res.summary.created} patient files (${res.summary.skipped_duplicate} duplicates skipped).`,
        'success'
      );
      await onImportComplete();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk patient import failed.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleReset = () => {
    setFileName('');
    setParsedRows([]);
    setPreviewRows([]);
    setSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white p-6 shadow-[0_6px_20px_rgba(5,0,56,0.04)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#050038]">
              Bulk Patient Migration (CSV / Excel)
            </h2>
            <p className="text-xs text-[#050038]/65 mt-1 max-w-2xl">
              Import existing clinic patient records or HMO enrollee rosters in one step. Every row is
              validated for missing required fields and existing phone/HMO duplicates before saving.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[#050038]/15 bg-[#FFF5C2] px-3.5 py-2 text-xs font-bold text-[#050038] hover:bg-[#FFD02F] transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download Excel Template</span>
          </button>
        </div>

        <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#4262FF]/35 bg-[#E8F1FF]/35 px-6 py-8 text-center cursor-pointer hover:border-[#4262FF] hover:bg-[#E8F1FF]/55 transition-colors">
          <FileSpreadsheet className="h-9 w-9 text-[#4262FF] mb-2" />
          <span className="text-sm font-bold text-[#050038]">
            {fileName ? `Selected: ${fileName}` : 'Click to upload .xlsx, .xls, or .csv patient file'}
          </span>
          <span className="text-xs text-[#050038]/60 mt-1">
            Required columns: <span className="font-mono">full_name</span>,{' '}
            <span className="font-mono">phone</span>. Optional: HMO member ID, category, blood group, allergies.
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        {validating && (
          <div className="flex items-center gap-2 text-xs font-semibold text-[#4262FF]">
            <RefreshCw className="h-4 w-4 animate-spin" />
            <span>Validating rows and checking for duplicate clinic records...</span>
          </div>
        )}
      </div>

      {/* Preview Table */}
      {previewRows.length > 0 && !summary && (
        <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#050038]/10 px-6 py-4">
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
              <span className="text-[#050038]">Preview ({previewStats.total} rows)</span>
              <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-emerald-700">
                {previewStats.valid} Ready
              </span>
              <span className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-amber-800">
                {previewStats.duplicate} Duplicate
              </span>
              <span className="rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1 text-rose-700">
                {previewStats.invalid} Invalid
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-[#050038] hover:bg-slate-50"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={importing || previewStats.valid === 0}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#4262FF] px-4 py-2 text-xs font-bold text-white hover:bg-[#2D4BE0] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {importing
                    ? 'Importing Records...'
                    : `Import ${previewStats.valid} Valid Patient${previewStats.valid === 1 ? '' : 's'}`}
                </span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">Row</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Full Name</th>
                  <th className="py-2.5 px-4">Phone</th>
                  <th className="py-2.5 px-4">Category / HMO ID</th>
                  <th className="py-2.5 px-4">Clinic Unit</th>
                  <th className="py-2.5 px-4">Validation Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewRows.map((row) => (
                  <tr key={row.row_number} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-500">#{row.row_number}</td>
                    <td className="py-2.5 px-4">
                      {row.status === 'valid' && (
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                        </span>
                      )}
                      {row.status === 'duplicate' && (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                          <AlertTriangle className="h-3.5 w-3.5" /> Duplicate
                        </span>
                      )}
                      {row.status === 'invalid' && (
                        <span className="inline-flex items-center gap-1 font-bold text-rose-700">
                          <XCircle className="h-3.5 w-3.5" /> Invalid
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-[#050038]">
                      {row.normalized.full_name || '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700">
                      {row.normalized.phone || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">
                      {row.normalized.patient_category}
                      {row.normalized.member_id ? ` · ${row.normalized.member_id}` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{row.normalized.clinic_unit}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {row.errors.length > 0 ? row.errors.join('; ') : 'Valid clinic patient record'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Import Result Report */}
      {summary && (
        <div className="rounded-2xl border-[1.5px] border-[#050038]/10 bg-white shadow-[0_6px_20px_rgba(5,0,56,0.04)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#050038]/10 px-6 py-4 bg-[#E6FAF2]/60">
            <div>
              <h3 className="font-display text-sm font-extrabold text-[#050038]">
                Import Complete — {summary.created} Created · {summary.skipped_duplicate} Skipped ·{' '}
                {summary.failed} Failed
              </h3>
              <p className="text-xs text-[#050038]/65 mt-0.5">
                Existing clinic files were preserved and never overwritten.
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="rounded-xl bg-[#050038] px-4 py-2 text-xs font-bold text-white hover:bg-[#4262FF]"
            >
              Import Another File
            </button>
          </div>
          <div className="overflow-x-auto max-h-[360px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">Row</th>
                  <th className="py-2.5 px-4">Patient</th>
                  <th className="py-2.5 px-4">Hospital File No.</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.results.map((r) => (
                  <tr key={r.row_number}>
                    <td className="py-2.5 px-4 font-mono text-slate-500">#{r.row_number}</td>
                    <td className="py-2.5 px-4 font-semibold text-[#050038]">{r.full_name}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-[#4262FF]">
                      {r.hospital_number || '—'}
                    </td>
                    <td className="py-2.5 px-4 font-bold">
                      {r.status === 'created' && <span className="text-emerald-700">Created</span>}
                      {r.status === 'skipped_duplicate' && (
                        <span className="text-amber-700">Skipped Duplicate</span>
                      )}
                      {r.status === 'failed' && <span className="text-rose-700">Failed</span>}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

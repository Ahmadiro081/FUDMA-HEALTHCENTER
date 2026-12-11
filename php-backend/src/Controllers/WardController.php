<?php
declare(strict_types=1);

/**
 * Inpatient Wards, Bed Occupancy Board, Admissions & Ward Rounds Controller (Plain PHP PDO + MySQL).
 * Matches the exact hospital.ts / WardsOverviewResponse JSON contract and uses SELECT ... FOR UPDATE locks.
 */
final class WardController
{
    private const ROUND_TYPES = ['Nursing Round', 'Doctor Round', 'Medication Given', 'Vitals Check'];

    private static function computeStayDays(string $admittedAt, ?string $dischargedAt = null): int
    {
        $start = strtotime($admittedAt) ?: time();
        $end = $dischargedAt ? (strtotime($dischargedAt) ?: time()) : time();
        $diff = max(0, $end - $start);
        return max(1, (int) ceil($diff / 86400));
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateAdmission(PDO $pdo, array $row): array
    {
        $rStmt = $pdo->prepare(
            'SELECT wr.id, wr.admission_id, wr.recorded_by, u.full_name AS recorded_by_name,
                    wr.note_type, wr.note AS clinical_note, wr.recorded_at AS created_at
             FROM ward_rounds wr
             INNER JOIN users u ON u.id = wr.recorded_by
             WHERE wr.admission_id = ?
             ORDER BY wr.recorded_at DESC'
        );
        $rStmt->execute([$row['id']]);
        $rounds = $rStmt->fetchAll();

        $days = self::computeStayDays((string) $row['admitted_at'], $row['discharged_at'] ? (string) $row['discharged_at'] : null);
        $rate = (float) $row['daily_rate'];
        $shortCode = 'ADM-' . strtoupper(substr(str_replace('-', '', (string) $row['id']), 0, 6));

        return [
            'id'                      => $row['id'],
            'admission_code'          => $shortCode,
            'patient_id'              => $row['patient_id'],
            'patient_name'            => $row['patient_name'] ?? 'Unknown Patient',
            'patient_hospital_number' => $row['patient_hospital_number'] ?? '',
            'patient_category'        => $row['patient_category'] ?? 'Inpatient',
            'ward_id'                 => $row['ward_id'],
            'ward_name'               => $row['ward_name'] ?? '',
            'bed_id'                  => $row['bed_id'],
            'bed_number'              => $row['bed_number'] ?? '',
            'admitting_doctor_id'     => $row['admitting_doctor_id'],
            'admitting_doctor_name'   => $row['admitting_doctor_name'] ?? null,
            'admitting_diagnosis'     => $row['diagnosis'] ?: $row['admission_reason'],
            'daily_rate'              => $rate,
            'status'                  => $row['status'],
            'admitted_at'             => $row['admitted_at'],
            'discharged_at'           => $row['discharged_at'],
            'discharge_summary'       => $row['discharge_summary'],
            'admitted_by'             => $row['admitted_by'],
            'admitted_by_name'        => $row['admitted_by_name'] ?? 'Clinic Staff',
            'discharged_by'           => $row['discharged_by'],
            'days_admitted'           => $days,
            'estimated_bed_charge'    => round($days * $rate, 2),
            'rounds'                  => $rounds,
            'created_at'              => $row['admitted_at'],
            'updated_at'              => $row['discharged_at'] ?: $row['admitted_at'],
        ];
    }

    public static function overview(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $admRows = $pdo->query(
            'SELECT a.*, p.full_name AS patient_name, p.hospital_number AS patient_hospital_number,
                    p.patient_category, w.name AS ward_name, b.bed_number,
                    du.full_name AS admitting_doctor_name,
                    au.full_name AS admitted_by_name
             FROM admissions a
             INNER JOIN patients p ON p.id = a.patient_id
             INNER JOIN wards w ON w.id = a.ward_id
             INNER JOIN beds b ON b.id = a.bed_id
             LEFT JOIN doctors doc ON doc.id = a.admitting_doctor_id
             LEFT JOIN users du ON du.id = doc.user_id
             INNER JOIN users au ON au.id = a.admitted_by
             ORDER BY a.admitted_at DESC
             LIMIT 250'
        )->fetchAll();

        $admissions = [];
        $activeByBed = [];
        foreach ($admRows as $ar) {
            $hydrated = self::hydrateAdmission($pdo, $ar);
            $admissions[] = $hydrated;
            if ($hydrated['status'] === 'Admitted') {
                $activeByBed[$hydrated['bed_id']] = $hydrated;
            }
        }

        $wards = $pdo->query('SELECT * FROM wards WHERE is_active = 1 ORDER BY name ASC')->fetchAll();
        $bedRows = $pdo->query('SELECT * FROM beds ORDER BY bed_number ASC')->fetchAll();

        $bedsByWard = [];
        $totalBeds = count($bedRows);
        $occupiedBeds = 0;
        $availableBeds = 0;
        $maintenanceBeds = 0;

        foreach ($bedRows as $b) {
            if ($b['status'] === 'Occupied') {
                $occupiedBeds++;
            } elseif ($b['status'] === 'Maintenance') {
                $maintenanceBeds++;
            } else {
                $availableBeds++;
            }
            $act = $activeByBed[$b['id']] ?? null;
            $bedsByWard[$b['ward_id']][] = [
                'id'                   => $b['id'],
                'ward_id'              => $b['ward_id'],
                'bed_number'           => $b['bed_number'],
                'status'               => $b['status'],
                'current_admission_id' => $act['id'] ?? null,
                'updated_at'           => $b['updated_at'],
                'current_admission'    => $act,
            ];
        }

        $wardPayload = [];
        foreach ($wards as $w) {
            $wardPayload[] = [
                'id'         => $w['id'],
                'name'       => $w['name'],
                'code'       => $w['code'],
                'ward_type'  => $w['ward_type'],
                'daily_rate' => (float) $w['daily_rate'],
                'is_active'  => (bool) $w['is_active'],
                'beds'       => $bedsByWard[$w['id']] ?? [],
                'created_at' => $w['created_at'],
                'updated_at' => $w['created_at'],
            ];
        }

        Http::json(200, [
            'wards'      => $wardPayload,
            'admissions' => $admissions,
            'stats'      => [
                'total_beds'        => $totalBeds,
                'occupied_beds'     => $occupiedBeds,
                'available_beds'    => $availableBeds,
                'maintenance_beds'  => $maintenanceBeds,
                'active_admissions' => count($activeByBed),
            ],
        ]);
    }

    public static function admitPatient(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
        $bedId = Http::cleanString($body['bed_id'] ?? '', 36);
        $diagnosis = Http::cleanString($body['admitting_diagnosis'] ?? $body['admission_reason'] ?? '', 1000);
        if ($patientId === '' || $bedId === '' || $diagnosis === '') {
            Http::error(400, 'Patient, bed selection, and admitting diagnosis are required.');
        }

        $admissionId = Http::uuid();
        $pdo->beginTransaction();
        try {
            $pStmt = $pdo->prepare('SELECT id, full_name FROM patients WHERE id = ? LIMIT 1');
            $pStmt->execute([$patientId]);
            $patient = $pStmt->fetch();
            if (!$patient) {
                $pdo->rollBack();
                Http::error(404, 'Patient not found.');
            }

            $activeCheck = $pdo->prepare("SELECT 1 FROM admissions WHERE patient_id = ? AND status = 'Admitted' LIMIT 1");
            $activeCheck->execute([$patientId]);
            if ($activeCheck->fetchColumn()) {
                $pdo->rollBack();
                Http::error(409, 'This patient already has an active inpatient admission.');
            }

            $bStmt = $pdo->prepare('SELECT b.*, w.daily_rate, w.name AS ward_name FROM beds b INNER JOIN wards w ON w.id = b.ward_id WHERE b.id = ? FOR UPDATE');
            $bStmt->execute([$bedId]);
            $bed = $bStmt->fetch();
            if (!$bed) {
                $pdo->rollBack();
                Http::error(404, 'Selected bed not found.');
            }
            if ($bed['status'] !== 'Available') {
                $pdo->rollBack();
                Http::error(409, "Bed {$bed['bed_number']} is currently {$bed['status']}.");
            }

            $ins = $pdo->prepare(
                'INSERT INTO admissions (id, patient_id, ward_id, bed_id, admitting_doctor_id, admission_reason, diagnosis, daily_rate, status, admitted_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $ins->execute([
                $admissionId,
                $patientId,
                $bed['ward_id'],
                $bedId,
                Http::cleanString($body['admitting_doctor_id'] ?? '', 36) ?: null,
                $diagnosis,
                $diagnosis,
                (float) $bed['daily_rate'],
                'Admitted',
                $user['id'],
            ]);

            $pdo->prepare("UPDATE beds SET status = 'Occupied' WHERE id = ?")->execute([$bedId]);
            $pdo->prepare("UPDATE patients SET patient_category = 'Inpatient' WHERE id = ?")->execute([$patientId]);

            $pdo->prepare(
                'INSERT INTO ward_rounds (id, admission_id, patient_id, note_type, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?)'
            )->execute([
                Http::uuid(),
                $admissionId,
                $patientId,
                'Nursing Round',
                "Admitted to {$bed['ward_name']} ({$bed['bed_number']}). Diagnosis: {$diagnosis}",
                $user['id'],
            ]);

            Auth::logActivity($pdo, $user, 'PATIENT_ADMITTED', 'admission', $admissionId, "Admitted {$patient['full_name']} to {$bed['bed_number']}");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Unable to admit patient.');
        }

        $fetch = $pdo->prepare(
            'SELECT a.*, p.full_name AS patient_name, p.hospital_number AS patient_hospital_number,
                    p.patient_category, w.name AS ward_name, b.bed_number,
                    du.full_name AS admitting_doctor_name, au.full_name AS admitted_by_name
             FROM admissions a
             INNER JOIN patients p ON p.id = a.patient_id
             INNER JOIN wards w ON w.id = a.ward_id
             INNER JOIN beds b ON b.id = a.bed_id
             LEFT JOIN doctors doc ON doc.id = a.admitting_doctor_id
             LEFT JOIN users du ON du.id = doc.user_id
             INNER JOIN users au ON au.id = a.admitted_by
             WHERE a.id = ? LIMIT 1'
        );
        $fetch->execute([$admissionId]);
        Http::json(201, ['admission' => self::hydrateAdmission($pdo, $fetch->fetch())]);
    }

    public static function addRoundNote(PDO $pdo, string $admissionId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT * FROM admissions WHERE id = ? LIMIT 1');
        $stmt->execute([$admissionId]);
        $adm = $stmt->fetch();
        if (!$adm) {
            Http::error(404, 'Admission record not found.');
        }
        if ($adm['status'] !== 'Admitted') {
            Http::error(400, 'Cannot add ward round notes to a discharged admission.');
        }

        $body = Http::jsonBody();
        $note = Http::cleanString($body['clinical_note'] ?? $body['note'] ?? '', 2000);
        if ($note === '') {
            Http::error(400, 'Ward round note text is required.');
        }
        $noteType = Http::cleanString($body['note_type'] ?? 'Nursing Round', 40);
        if (!in_array($noteType, self::ROUND_TYPES, true)) {
            $noteType = 'Nursing Round';
        }

        $id = Http::uuid();
        $ins = $pdo->prepare(
            'INSERT INTO ward_rounds (id, admission_id, patient_id, note_type, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?)'
        );
        $ins->execute([$id, $admissionId, $adm['patient_id'], $noteType, $note, $user['id']]);

        Auth::logActivity($pdo, $user, 'WARD_ROUND_RECORDED', 'admission', $admissionId, "Added {$noteType} note");
        Http::json(201, [
            'note' => [
                'id'               => $id,
                'admission_id'     => $admissionId,
                'recorded_by'      => $user['id'],
                'recorded_by_name' => $user['full_name'],
                'note_type'        => $noteType,
                'clinical_note'    => $note,
                'created_at'       => gmdate('c'),
            ],
        ]);
    }

    public static function dischargePatient(PDO $pdo, string $admissionId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $summary = Http::cleanString($body['discharge_summary'] ?? '', 2000);
        if ($summary === '') {
            Http::error(400, 'Discharge summary is required before releasing a patient.');
        }

        $chargeId = Http::uuid();
        $chargeRow = [];
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'SELECT a.*, w.name AS ward_name, b.bed_number
                 FROM admissions a
                 INNER JOIN wards w ON w.id = a.ward_id
                 INNER JOIN beds b ON b.id = a.bed_id
                 WHERE a.id = ? FOR UPDATE'
            );
            $stmt->execute([$admissionId]);
            $adm = $stmt->fetch();
            if (!$adm) {
                $pdo->rollBack();
                Http::error(404, 'Admission record not found.');
            }
            if ($adm['status'] === 'Discharged') {
                $pdo->rollBack();
                Http::error(400, 'Patient is already discharged.');
            }

            $nowSql = date('Y-m-d H:i:s');
            $days = self::computeStayDays((string) $adm['admitted_at'], $nowSql);
            $rate = (float) $adm['daily_rate'];
            $lineTotal = round($days * $rate, 2);
            $desc = "Inpatient Stay: {$adm['ward_name']} ({$adm['bed_number']}) — {$days} day" . ($days > 1 ? 's' : '');

            $pdo->prepare(
                "UPDATE admissions SET status = 'Discharged', discharged_at = ?, discharge_summary = ?, discharged_by = ? WHERE id = ?"
            )->execute([$nowSql, $summary, $user['id'], $admissionId]);

            $pdo->prepare("UPDATE beds SET status = 'Available' WHERE id = ?")->execute([$adm['bed_id']]);

            $pdo->prepare(
                'INSERT INTO billing_charge_queue (id, patient_id, source, source_id, category, description, quantity, unit_price, line_total, status, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $chargeId,
                $adm['patient_id'],
                'Ward / Bed',
                $admissionId,
                'Ward / Bed',
                $desc,
                $days,
                $rate,
                $lineTotal,
                'Pending',
                $user['id'],
            ]);

            $chargeRow = [
                'id'                  => $chargeId,
                'patient_id'          => $adm['patient_id'],
                'appointment_id'      => null,
                'source_type'         => 'Ward / Bed',
                'source_reference_id' => $admissionId,
                'tariff_id'           => null,
                'category'            => 'Ward / Bed',
                'description'         => $desc,
                'quantity'            => $days,
                'unit_price'          => $rate,
                'line_total'          => $lineTotal,
                'status'              => 'Pending',
                'invoice_id'          => null,
                'created_by'          => $user['id'],
                'created_by_name'     => $user['full_name'],
                'created_at'          => gmdate('c'),
            ];

            Auth::logActivity($pdo, $user, 'PATIENT_DISCHARGED', 'admission', $admissionId, "Discharged from {$adm['bed_number']} ({$days}d -> {$lineTotal} queued for billing)");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Failed to discharge patient.');
        }

        $fetch = $pdo->prepare(
            'SELECT a.*, p.full_name AS patient_name, p.hospital_number AS patient_hospital_number,
                    p.patient_category, w.name AS ward_name, b.bed_number,
                    du.full_name AS admitting_doctor_name, au.full_name AS admitted_by_name
             FROM admissions a
             INNER JOIN patients p ON p.id = a.patient_id
             INNER JOIN wards w ON w.id = a.ward_id
             INNER JOIN beds b ON b.id = a.bed_id
             LEFT JOIN doctors doc ON doc.id = a.admitting_doctor_id
             LEFT JOIN users du ON du.id = doc.user_id
             INNER JOIN users au ON au.id = a.admitted_by
             WHERE a.id = ? LIMIT 1'
        );
        $fetch->execute([$admissionId]);
        Http::json(200, [
            'admission'      => self::hydrateAdmission($pdo, $fetch->fetch()),
            'pending_charge' => $chargeRow,
        ]);
    }

    public static function updateBedStatus(PDO $pdo, string $bedId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT * FROM beds WHERE id = ? LIMIT 1');
        $stmt->execute([$bedId]);
        $bed = $stmt->fetch();
        if (!$bed) {
            Http::error(404, 'Bed not found.');
        }
        if ($bed['status'] === 'Occupied') {
            Http::error(400, 'Cannot change status of an occupied bed. Discharge the patient first.');
        }

        $body = Http::jsonBody();
        $nextStatus = ($body['status'] ?? '') === 'Maintenance' ? 'Maintenance' : 'Available';
        $pdo->prepare('UPDATE beds SET status = ? WHERE id = ?')->execute([$nextStatus, $bedId]);

        Auth::logActivity($pdo, $user, 'BED_STATUS_UPDATED', 'bed', $bedId, "Bed {$bed['bed_number']} -> {$nextStatus}");
        Http::json(200, ['ok' => true]);
    }
}

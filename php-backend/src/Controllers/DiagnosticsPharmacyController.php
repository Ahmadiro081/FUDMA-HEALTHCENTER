<?php
declare(strict_types=1);

/**
 * Laboratory diagnostics & Pharmacy inventory / prescription dispensing workflows.
 * Uses transactional row locking (SELECT ... FOR UPDATE) when deducting medication stock.
 */
final class DiagnosticsPharmacyController
{
    public static function listLabRequests(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $sql = 'SELECT lr.*, p.full_name AS patient_name, p.hospital_number, u.full_name AS requested_by_name,
                       res.id AS result_id, res.result_summary, res.reference_range, res.remarks, res.completed_at,
                       vu.full_name AS verified_by_name
                FROM laboratory_requests lr
                INNER JOIN patients p ON p.id = lr.patient_id
                INNER JOIN users u ON u.id = lr.requested_by
                LEFT JOIN laboratory_results res ON res.lab_request_id = lr.id
                LEFT JOIN users vu ON vu.id = res.verified_by';
        $params = [];
        if ($user['role'] === 'patient') {
            $sql .= ' WHERE p.user_id = ?';
            $params[] = $user['id'];
        }
        $sql .= ' ORDER BY lr.created_at DESC LIMIT 200';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $requests = array_map(static function (array $r): array {
            $result = null;
            if (!empty($r['result_id'])) {
                $result = [
                    'id'               => $r['result_id'],
                    'lab_request_id'   => $r['id'],
                    'patient_id'       => $r['patient_id'],
                    'result_summary'   => $r['result_summary'],
                    'reference_range'  => $r['reference_range'],
                    'remarks'          => $r['remarks'],
                    'verified_by_name' => $r['verified_by_name'],
                    'completed_at'     => $r['completed_at'],
                ];
            }
            unset($r['result_id'], $r['result_summary'], $r['reference_range'], $r['remarks'], $r['completed_at'], $r['verified_by_name']);
            $r['result'] = $result;
            return $r;
        }, $rows);

        Http::json(200, ['requests' => $requests]);
    }

    public static function createLabRequest(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['doctor', 'nurse', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
        $testName = Http::cleanString($body['test_name'] ?? '', 160);
        if ($patientId === '' || $testName === '') {
            Http::error(400, 'Patient ID and test name are required.');
        }

        $id = Http::uuid();
        $stmt = $pdo->prepare(
            'INSERT INTO laboratory_requests (id, consultation_id, appointment_id, patient_id, requested_by, test_name, sample_type, urgency, clinical_notes, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $id,
            Http::cleanString($body['consultation_id'] ?? '', 36) ?: null,
            Http::cleanString($body['appointment_id'] ?? '', 36) ?: null,
            $patientId,
            $user['id'],
            $testName,
            Http::cleanString($body['sample_type'] ?? 'Blood', 80),
            in_array($body['urgency'] ?? 'Routine', ['Routine', 'Urgent', 'Emergency'], true) ? $body['urgency'] : 'Routine',
            Http::cleanString($body['clinical_notes'] ?? '', 1000) ?: null,
            'Pending',
        ]);

        Auth::logActivity($pdo, $user, 'LAB_REQUEST_CREATED', 'laboratory_request', $id, "Ordered {$testName}");
        Http::json(201, ['request' => ['id' => $id, 'status' => 'Pending']]);
    }

    public static function updateLabRequest(PDO $pdo, string $requestId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['lab', 'doctor', 'admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT lr.*, p.user_id AS patient_user_id FROM laboratory_requests lr INNER JOIN patients p ON p.id = lr.patient_id WHERE lr.id = ? LIMIT 1');
        $stmt->execute([$requestId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Http::error(404, 'Laboratory request not found.');
        }

        $body = Http::jsonBody();
        $status = Http::cleanString($body['status'] ?? $existing['status'], 32);
        $resultSummary = Http::cleanString($body['result_summary'] ?? '', 2000);

        $pdo->beginTransaction();
        try {
            $upd = $pdo->prepare('UPDATE laboratory_requests SET status = ? WHERE id = ?');
            $upd->execute([$status, $requestId]);

            if ($resultSummary !== '') {
                $rCheck = $pdo->prepare('SELECT id FROM laboratory_results WHERE lab_request_id = ? LIMIT 1');
                $rCheck->execute([$requestId]);
                $resId = $rCheck->fetchColumn();
                if ($resId) {
                    $rUpd = $pdo->prepare(
                        'UPDATE laboratory_results SET result_summary = ?, reference_range = ?, remarks = ?, verified_by = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?'
                    );
                    $rUpd->execute([
                        $resultSummary,
                        Http::cleanString($body['reference_range'] ?? '', 160) ?: null,
                        Http::cleanString($body['remarks'] ?? '', 1000) ?: null,
                        $user['id'],
                        $resId,
                    ]);
                } else {
                    $rIns = $pdo->prepare(
                        'INSERT INTO laboratory_results (id, lab_request_id, patient_id, result_summary, reference_range, remarks, verified_by)
                         VALUES (?, ?, ?, ?, ?, ?, ?)'
                    );
                    $rIns->execute([
                        Http::uuid(),
                        $requestId,
                        $existing['patient_id'],
                        $resultSummary,
                        Http::cleanString($body['reference_range'] ?? '', 160) ?: null,
                        Http::cleanString($body['remarks'] ?? '', 1000) ?: null,
                        $user['id'],
                    ]);
                }

                if (!empty($existing['patient_user_id'])) {
                    Auth::pushNotification(
                        $pdo,
                        (string) $existing['patient_user_id'],
                        'Laboratory Result Available',
                        "Your {$existing['test_name']} diagnostic report has been verified.",
                        'success'
                    );
                }
            }

            Auth::logActivity($pdo, $user, 'LAB_REQUEST_UPDATED', 'laboratory_request', $requestId, "Lab status -> {$status}");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Unable to update laboratory record.');
        }

        Http::json(200, ['ok' => true, 'status' => $status]);
    }

    public static function listMedications(PDO $pdo): void
    {
        Auth::requireAuth($pdo);
        $rows = $pdo->query('SELECT * FROM medications ORDER BY name ASC')->fetchAll();
        Http::json(200, ['medications' => $rows]);
    }

    public static function createMedication(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['pharmacy', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $name = Http::cleanString($body['name'] ?? '', 160);
        if ($name === '') {
            Http::error(400, 'Medication name is required.');
        }

        $id = Http::uuid();
        $stmt = $pdo->prepare(
            'INSERT INTO medications (id, name, generic_name, category, dosage_form, strength, stock_quantity, reorder_level, expiry_date, unit_price)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $id,
            $name,
            Http::cleanString($body['generic_name'] ?? '', 160),
            Http::cleanString($body['category'] ?? 'General', 80),
            Http::cleanString($body['dosage_form'] ?? 'Tablet', 60),
            Http::cleanString($body['strength'] ?? '', 60),
            max(0, (int) ($body['stock_quantity'] ?? 0)),
            max(0, (int) ($body['reorder_level'] ?? 20)),
            Http::cleanString($body['expiry_date'] ?? '', 20) ?: null,
            max(0.0, (float) ($body['unit_price'] ?? 0)),
        ]);

        Auth::logActivity($pdo, $user, 'MEDICATION_CREATED', 'medication', $id, "Added {$name}");
        Http::json(201, ['medication' => ['id' => $id, 'name' => $name]]);
    }

    public static function updateMedication(PDO $pdo, string $medId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['pharmacy', 'admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT * FROM medications WHERE id = ? LIMIT 1');
        $stmt->execute([$medId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Http::error(404, 'Medication not found.');
        }

        $body = Http::jsonBody();
        $upd = $pdo->prepare(
            'UPDATE medications SET name = ?, stock_quantity = ?, reorder_level = ?, expiry_date = ?, unit_price = ? WHERE id = ?'
        );
        $upd->execute([
            Http::cleanString($body['name'] ?? $existing['name'], 160),
            max(0, (int) ($body['stock_quantity'] ?? $existing['stock_quantity'])),
            max(0, (int) ($body['reorder_level'] ?? $existing['reorder_level'])),
            Http::cleanString($body['expiry_date'] ?? ($existing['expiry_date'] ?? ''), 20) ?: null,
            max(0.0, (float) ($body['unit_price'] ?? $existing['unit_price'])),
            $medId,
        ]);

        Auth::logActivity($pdo, $user, 'MEDICATION_UPDATED', 'medication', $medId, 'Updated stock/metadata');
        Http::json(200, ['ok' => true]);
    }

    public static function listPrescriptions(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $sql = 'SELECT rx.*, p.full_name AS patient_name, p.hospital_number, u.full_name AS prescribed_by_name
                FROM prescriptions rx
                INNER JOIN patients p ON p.id = rx.patient_id
                INNER JOIN users u ON u.id = rx.prescribed_by';
        $params = [];
        if ($user['role'] === 'patient') {
            $sql .= ' WHERE p.user_id = ?';
            $params[] = $user['id'];
        }
        $sql .= ' ORDER BY rx.created_at DESC LIMIT 200';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $itemStmt = $pdo->prepare('SELECT * FROM prescription_items WHERE prescription_id = ?');
        $dispStmt = $pdo->prepare(
            'SELECT d.*, u.full_name AS dispensed_by_name FROM pharmacy_dispensing d INNER JOIN users u ON u.id = d.dispensed_by WHERE d.prescription_id = ? ORDER BY d.dispensed_at DESC LIMIT 1'
        );

        foreach ($rows as &$rx) {
            $itemStmt->execute([$rx['id']]);
            $rx['items'] = $itemStmt->fetchAll();
            $dispStmt->execute([$rx['id']]);
            $rx['dispensing'] = $dispStmt->fetch() ?: null;
        }

        Http::json(200, ['prescriptions' => $rows]);
    }

    public static function createPrescription(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['doctor', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
        $items = is_array($body['items'] ?? null) ? $body['items'] : [];
        if ($patientId === '' || count($items) === 0) {
            Http::error(400, 'Patient ID and at least one medication item are required.');
        }

        $rxId = Http::uuid();
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO prescriptions (id, consultation_id, appointment_id, patient_id, prescribed_by, notes, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $rxId,
                Http::cleanString($body['consultation_id'] ?? '', 36) ?: null,
                Http::cleanString($body['appointment_id'] ?? '', 36) ?: null,
                $patientId,
                $user['id'],
                Http::cleanString($body['notes'] ?? '', 1000) ?: null,
                'Pending',
            ]);

            $iStmt = $pdo->prepare(
                'INSERT INTO prescription_items (id, prescription_id, medication_id, medication_name, dosage, frequency, duration, quantity, instructions)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($items as $item) {
                if (!is_array($item)) {
                    continue;
                }
                $iStmt->execute([
                    Http::uuid(),
                    $rxId,
                    Http::cleanString($item['medication_id'] ?? '', 36) ?: null,
                    Http::cleanString($item['medication_name'] ?? 'Medication', 160),
                    Http::cleanString($item['dosage'] ?? '', 100),
                    Http::cleanString($item['frequency'] ?? '', 100),
                    Http::cleanString($item['duration'] ?? '', 100),
                    max(1, (int) ($item['quantity'] ?? 1)),
                    Http::cleanString($item['instructions'] ?? '', 500) ?: null,
                ]);
            }

            Auth::logActivity($pdo, $user, 'PRESCRIPTION_CREATED', 'prescription', $rxId, 'Issued prescription');
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Failed to issue prescription.');
        }

        Http::json(201, ['prescription' => ['id' => $rxId, 'status' => 'Pending']]);
    }

    public static function dispensePrescription(PDO $pdo, string $rxId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['pharmacy', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $nextStatus = Http::cleanString($body['status'] ?? 'Dispensed', 32);
        if (!in_array($nextStatus, ['Dispensed', 'Partially Dispensed', 'Out of Stock'], true)) {
            $nextStatus = 'Dispensed';
        }

        $pdo->beginTransaction();
        try {
            $rxStmt = $pdo->prepare('SELECT rx.*, p.user_id AS patient_user_id FROM prescriptions rx INNER JOIN patients p ON p.id = rx.patient_id WHERE rx.id = ? FOR UPDATE');
            $rxStmt->execute([$rxId]);
            $rx = $rxStmt->fetch();
            if (!$rx) {
                $pdo->rollBack();
                Http::error(404, 'Prescription not found.');
            }

            if ($nextStatus === 'Dispensed' && $rx['status'] !== 'Dispensed') {
                $iStmt = $pdo->prepare('SELECT medication_id, quantity FROM prescription_items WHERE prescription_id = ?');
                $iStmt->execute([$rxId]);
                $items = $iStmt->fetchAll();

                $lockMed = $pdo->prepare('SELECT id, stock_quantity FROM medications WHERE id = ? FOR UPDATE');
                $deductMed = $pdo->prepare('UPDATE medications SET stock_quantity = ? WHERE id = ?');

                foreach ($items as $it) {
                    if (empty($it['medication_id'])) {
                        continue;
                    }
                    $lockMed->execute([$it['medication_id']]);
                    $med = $lockMed->fetch();
                    if ($med) {
                        $newQty = max(0, (int) $med['stock_quantity'] - (int) $it['quantity']);
                        $deductMed->execute([$newQty, $med['id']]);
                    }
                }
            }

            $uStmt = $pdo->prepare('UPDATE prescriptions SET status = ? WHERE id = ?');
            $uStmt->execute([$nextStatus, $rxId]);

            $dStmt = $pdo->prepare(
                'INSERT INTO pharmacy_dispensing (id, prescription_id, patient_id, dispensed_by, status, counseling_notes)
                 VALUES (?, ?, ?, ?, ?, ?)'
            );
            $dStmt->execute([
                Http::uuid(),
                $rxId,
                $rx['patient_id'],
                $user['id'],
                $nextStatus,
                Http::cleanString($body['counseling_notes'] ?? '', 1000) ?: null,
            ]);

            if (!empty($rx['patient_user_id'])) {
                Auth::pushNotification(
                    $pdo,
                    (string) $rx['patient_user_id'],
                    'Pharmacy Update',
                    "Your prescription status is now: {$nextStatus}.",
                    'success'
                );
            }

            Auth::logActivity($pdo, $user, 'PRESCRIPTION_DISPENSED', 'prescription', $rxId, "Status -> {$nextStatus}");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Unable to process dispensing record.');
        }

        Http::json(200, ['ok' => true, 'status' => $nextStatus]);
    }
}

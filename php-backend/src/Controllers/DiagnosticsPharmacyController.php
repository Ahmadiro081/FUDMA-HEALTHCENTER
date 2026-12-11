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
        Auth::requireAuth($pdo);
        $sql = 'SELECT lr.*, p.full_name AS patient_name, p.hospital_number, u.full_name AS requested_by_name,
                       res.id AS result_id, res.result_summary, res.reference_range, res.remarks, res.completed_at,
                       vu.full_name AS verified_by_name
                FROM laboratory_requests lr
                INNER JOIN patients p ON p.id = lr.patient_id
                INNER JOIN users u ON u.id = lr.requested_by
                LEFT JOIN laboratory_results res ON res.lab_request_id = lr.id
                LEFT JOIN users vu ON vu.id = res.verified_by
                ORDER BY lr.created_at DESC LIMIT 200';
        $rows = $pdo->query($sql)->fetchAll();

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

        // Auto-queue billable laboratory charge for Billing & Cashier desk
        $tariffStmt = $pdo->query("SELECT name, unit_price FROM service_tariffs WHERE category = 'Laboratory' AND is_active = 1");
        $labTariffs = $tariffStmt->fetchAll();
        $unitPrice = 3500.00;
        $lowerTest = strtolower($testName);
        foreach ($labTariffs as $t) {
            $tName = strtolower((string) $t['name']);
            if ($tName !== '' && (str_contains($tName, $lowerTest) || str_contains($lowerTest, explode(' ', $tName)[0]))) {
                $unitPrice = (float) $t['unit_price'];
                break;
            }
        }
        $qStmt = $pdo->prepare(
            'INSERT INTO billing_charge_queue (id, patient_id, source, source_id, category, description, quantity, unit_price, line_total, status, created_by)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)'
        );
        $qStmt->execute([
            Http::uuid(),
            $patientId,
            'Laboratory',
            $id,
            'Laboratory',
            "Lab Test: {$testName}",
            $unitPrice,
            $unitPrice,
            'Pending',
            $user['id'],
        ]);

        Auth::logActivity($pdo, $user, 'LAB_REQUEST_CREATED', 'laboratory_request', $id, "Ordered {$testName}");
        Http::json(201, ['request' => ['id' => $id, 'status' => 'Pending']]);
    }

    public static function updateLabRequest(PDO $pdo, string $requestId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['lab', 'doctor', 'admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT * FROM laboratory_requests WHERE id = ? LIMIT 1');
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

    public static function listStockAdjustments(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['pharmacy', 'admin', 'super_admin']);

        $stmt = $pdo->query(
            'SELECT a.*, m.name AS medication_name, u.full_name AS recorded_by_name
             FROM pharmacy_stock_adjustments a
             INNER JOIN medications m ON m.id = a.medication_id
             INNER JOIN users u ON u.id = a.recorded_by
             ORDER BY a.created_at DESC
             LIMIT 250'
        );
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['quantity_delta'] = (int) $r['quantity_delta'];
            $r['previous_stock'] = (int) $r['previous_stock'];
            $r['new_stock'] = (int) $r['new_stock'];
        }
        unset($r);
        Http::json(200, ['adjustments' => $rows]);
    }

    public static function adjustMedicationStock(PDO $pdo, string $medId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['pharmacy', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $allowedTypes = ['Restock', 'Expired Disposal', 'Damaged', 'Audit Correction'];
        $type = Http::cleanString($body['adjustment_type'] ?? '', 40);
        if (!in_array($type, $allowedTypes, true)) {
            Http::error(400, 'Invalid stock adjustment type.');
        }

        $qty = (int) ($body['quantity'] ?? 0);
        if ($qty <= 0 || $qty > 100000) {
            Http::error(400, 'Adjustment quantity must be a positive whole number.');
        }

        $reason = Http::cleanString($body['reason'] ?? '', 500);
        if (strlen($reason) < 3) {
            Http::error(400, 'Please enter a brief audit reason for this stock adjustment.');
        }

        $direction = Http::cleanString($body['direction'] ?? 'in', 10);
        $delta = $qty;
        if ($type === 'Expired Disposal' || $type === 'Damaged') {
            $delta = -$qty;
        } elseif ($type === 'Audit Correction') {
            $delta = $direction === 'out' ? -$qty : $qty;
        }

        $batchNumber = Http::cleanString($body['batch_number'] ?? '', 80) ?: null;
        $expiryRaw = Http::cleanString($body['expiry_date'] ?? '', 20);
        $expiryDate = preg_match('/^\d{4}-\d{2}-\d{2}$/', $expiryRaw) ? $expiryRaw : null;

        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('SELECT * FROM medications WHERE id = ? FOR UPDATE');
            $stmt->execute([$medId]);
            $med = $stmt->fetch();
            if (!$med) {
                $pdo->rollBack();
                Http::error(404, 'Medication not found.');
            }

            $prevStock = (int) $med['stock_quantity'];
            $nextStock = $prevStock + $delta;
            if ($nextStock < 0) {
                $pdo->rollBack();
                Http::error(400, "Cannot deduct {$qty} units — only {$prevStock} currently in stock.");
            }

            $newExpiry = ($expiryDate !== null && $type === 'Restock') ? $expiryDate : ($med['expiry_date'] ?? null);
            $upd = $pdo->prepare('UPDATE medications SET stock_quantity = ?, expiry_date = ? WHERE id = ?');
            $upd->execute([$nextStock, $newExpiry, $medId]);

            $adjId = Http::uuid();
            $ins = $pdo->prepare(
                'INSERT INTO pharmacy_stock_adjustments
                 (id, medication_id, adjustment_type, quantity_delta, previous_stock, new_stock, batch_number, expiry_date, reason, recorded_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $ins->execute([
                $adjId,
                $medId,
                $type,
                $delta,
                $prevStock,
                $nextStock,
                $batchNumber,
                $expiryDate ?: ($med['expiry_date'] ?? null),
                $reason,
                $user['id'],
            ]);

            $sign = $delta > 0 ? "+{$delta}" : (string) $delta;
            Auth::logActivity($pdo, $user, 'STOCK_ADJUSTED', 'medication', $medId, "{$type}: {$sign} ({$prevStock} -> {$nextStock}). {$reason}");
            $pdo->commit();

            $med['stock_quantity'] = $nextStock;
            $med['expiry_date'] = $newExpiry;
            Http::json(201, [
                'medication' => $med,
                'adjustment' => [
                    'id'               => $adjId,
                    'medication_id'    => $medId,
                    'medication_name'  => $med['name'],
                    'adjustment_type'  => $type,
                    'quantity_delta'   => $delta,
                    'previous_stock'   => $prevStock,
                    'new_stock'        => $nextStock,
                    'batch_number'     => $batchNumber,
                    'expiry_date'      => $expiryDate ?: ($med['expiry_date'] ?? null),
                    'reason'           => $reason,
                    'recorded_by'      => $user['id'],
                    'recorded_by_name' => $user['full_name'],
                    'created_at'       => date('Y-m-d H:i:s'),
                ],
            ]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Unable to record stock adjustment.');
        }
    }

    public static function listPrescriptions(PDO $pdo): void
    {
        Auth::requireAuth($pdo);
        $sql = 'SELECT rx.*, p.full_name AS patient_name, p.hospital_number, u.full_name AS prescribed_by_name
                FROM prescriptions rx
                INNER JOIN patients p ON p.id = rx.patient_id
                INNER JOIN users u ON u.id = rx.prescribed_by
                ORDER BY rx.created_at DESC LIMIT 200';
        $rows = $pdo->query($sql)->fetchAll();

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
            $rxStmt = $pdo->prepare('SELECT * FROM prescriptions WHERE id = ? FOR UPDATE');
            $rxStmt->execute([$rxId]);
            $rx = $rxStmt->fetch();
            if (!$rx) {
                $pdo->rollBack();
                Http::error(404, 'Prescription not found.');
            }

            if ($nextStatus === 'Dispensed' && $rx['status'] !== 'Dispensed') {
                $iStmt = $pdo->prepare('SELECT medication_id, medication_name, quantity FROM prescription_items WHERE prescription_id = ?');
                $iStmt->execute([$rxId]);
                $items = $iStmt->fetchAll();

                $lockMed = $pdo->prepare('SELECT id, stock_quantity, unit_price FROM medications WHERE id = ? FOR UPDATE');
                $deductMed = $pdo->prepare('UPDATE medications SET stock_quantity = ? WHERE id = ?');
                $queueIns = $pdo->prepare(
                    'INSERT INTO billing_charge_queue (id, patient_id, source, source_id, category, description, quantity, unit_price, line_total, status, created_by)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                );

                foreach ($items as $it) {
                    $qty = max(1, (int) $it['quantity']);
                    $unitPrice = 1000.00;
                    if (!empty($it['medication_id'])) {
                        $lockMed->execute([$it['medication_id']]);
                        $med = $lockMed->fetch();
                        if ($med) {
                            $newQty = max(0, (int) $med['stock_quantity'] - $qty);
                            $deductMed->execute([$newQty, $med['id']]);
                            $unitPrice = (float) $med['unit_price'];
                        }
                    }
                    $lineTotal = round($unitPrice * $qty, 2);
                    $medName = (string) ($it['medication_name'] ?? 'Medication');
                    $queueIns->execute([
                        Http::uuid(),
                        $rx['patient_id'],
                        'Pharmacy',
                        $rxId,
                        'Pharmacy',
                        "Dispensed: {$medName}",
                        $qty,
                        $unitPrice,
                        $lineTotal,
                        'Pending',
                        $user['id'],
                    ]);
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

<?php
declare(strict_types=1);

/**
 * Core clinical workflows: reference lists, patients, appointments/triage queue,
 * nursing vitals, and physician consultations.
 */
final class ClinicalController
{
    public static function listDepartments(PDO $pdo): void
    {
        $rows = $pdo->query('SELECT * FROM departments ORDER BY name ASC')->fetchAll();
        foreach ($rows as &$r) {
            $r['is_active'] = (bool) $r['is_active'];
        }
        Http::json(200, ['departments' => $rows]);
    }

    public static function listDoctors(PDO $pdo): void
    {
        $stmt = $pdo->query(
            'SELECT d.*, u.full_name, u.email, u.phone, dept.name AS department_name
             FROM doctors d
             INNER JOIN users u ON u.id = d.user_id
             INNER JOIN departments dept ON dept.id = d.department_id
             WHERE u.is_active = 1
             ORDER BY u.full_name ASC'
        );
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['is_available'] = (bool) $r['is_available'];
        }
        Http::json(200, ['doctors' => $rows]);
    }

    public static function publicSettings(PDO $pdo): void
    {
        $row = $pdo->query('SELECT * FROM system_settings WHERE id = 1 LIMIT 1')->fetch();
        Http::json(200, [
            'settings' => $row ?: [
                'hospital_name'   => 'MedCore General Hospital',
                'emergency_phone' => '+234 800 555 0199',
                'clinic_hours'    => 'Mon - Sun: 24/7 Emergency | 08:00 - 18:00 Outpatient',
                'announcement'    => '',
            ],
        ]);
    }

    public static function listPatients(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $search = trim((string) ($_GET['search'] ?? ''));

        if ($user['role'] === 'patient') {
            $stmt = $pdo->prepare('SELECT * FROM patients WHERE user_id = ? LIMIT 1');
            $stmt->execute([$user['id']]);
            $rows = $stmt->fetchAll();
        } elseif ($search !== '') {
            $like = '%' . $search . '%';
            $stmt = $pdo->prepare(
                'SELECT * FROM patients
                 WHERE full_name LIKE ? OR hospital_number LIKE ? OR email LIKE ? OR phone LIKE ? OR identifier_code LIKE ?
                 ORDER BY created_at DESC LIMIT 200'
            );
            $stmt->execute([$like, $like, $like, $like, $like]);
            $rows = $stmt->fetchAll();
        } else {
            $rows = $pdo->query('SELECT * FROM patients ORDER BY created_at DESC LIMIT 250')->fetchAll();
        }

        $patients = array_map([Auth::class, 'formatPatient'], $rows);
        Http::json(200, ['patients' => $patients]);
    }

    public static function createWalkInPatient(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $fullName = Http::cleanString($body['full_name'] ?? '', 160);
        if ($fullName === '') {
            Http::error(400, 'Patient full name is required.');
        }

        $patientId = Http::uuid();
        $hospitalNumber = Http::generateHospitalNumber($pdo);
        $stmt = $pdo->prepare(
            'INSERT INTO patients (
                id, user_id, hospital_number, full_name, email, phone, patient_category,
                identifier_code, department_or_unit, gender, date_of_birth,
                blood_group, genotype, allergies, emergency_contact_name, emergency_contact_phone, address
             ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $patientId,
            $hospitalNumber,
            $fullName,
            Http::cleanString($body['email'] ?? '', 190) ?: null,
            Http::cleanString($body['phone'] ?? '', 40),
            Http::cleanString($body['patient_type'] ?? 'Walk-in', 40),
            Http::cleanString($body['matric_or_staff_id'] ?? '', 80) ?: null,
            Http::cleanString($body['department_or_faculty'] ?? '', 140) ?: null,
            Http::cleanString($body['gender'] ?? '', 24) ?: null,
            Http::cleanString($body['date_of_birth'] ?? '', 20) ?: null,
            Http::cleanString($body['blood_group'] ?? 'Unknown', 12),
            Http::cleanString($body['genotype'] ?? 'Unknown', 12),
            Http::cleanString($body['allergies'] ?? '', 500) ?: null,
            Http::cleanString($body['emergency_contact_name'] ?? '', 140) ?: null,
            Http::cleanString($body['emergency_contact_phone'] ?? '', 40) ?: null,
            Http::cleanString($body['address'] ?? '', 255) ?: null,
        ]);

        Auth::logActivity($pdo, $user, 'WALKIN_PATIENT_CREATED', 'patient', $patientId, "Registered walk-in {$fullName} ({$hospitalNumber})");
        $row = $pdo->prepare('SELECT * FROM patients WHERE id = ?');
        $row->execute([$patientId]);
        Http::json(201, ['patient' => Auth::formatPatient($row->fetch())]);
    }

    public static function updatePatient(PDO $pdo, string $patientId): void
    {
        $user = Auth::requireAuth($pdo);
        $stmt = $pdo->prepare('SELECT * FROM patients WHERE id = ? LIMIT 1');
        $stmt->execute([$patientId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Http::error(404, 'Patient record not found.');
        }

        $isOwner = $user['role'] === 'patient' && $existing['user_id'] === $user['id'];
        $isStaff = in_array($user['role'], ['nurse', 'doctor', 'admin', 'super_admin'], true);
        if (!$isOwner && !$isStaff) {
            Http::error(403, 'Not authorized to update this patient record.');
        }

        $body = Http::jsonBody();
        $upd = $pdo->prepare(
            'UPDATE patients SET
                full_name = ?, phone = ?, address = ?, blood_group = ?, genotype = ?,
                allergies = ?, emergency_contact_name = ?, emergency_contact_phone = ?
             WHERE id = ?'
        );
        $upd->execute([
            Http::cleanString($body['full_name'] ?? $existing['full_name'], 160),
            Http::cleanString($body['phone'] ?? $existing['phone'], 40),
            Http::cleanString($body['address'] ?? ($existing['address'] ?? ''), 255) ?: null,
            Http::cleanString($body['blood_group'] ?? $existing['blood_group'], 12),
            Http::cleanString($body['genotype'] ?? $existing['genotype'], 12),
            Http::cleanString($body['allergies'] ?? ($existing['allergies'] ?? ''), 500) ?: null,
            Http::cleanString($body['emergency_contact_name'] ?? ($existing['emergency_contact_name'] ?? ''), 140) ?: null,
            Http::cleanString($body['emergency_contact_phone'] ?? ($existing['emergency_contact_phone'] ?? ''), 40) ?: null,
            $patientId,
        ]);

        if (!empty($existing['user_id'])) {
            $uUpd = $pdo->prepare('UPDATE users SET full_name = ?, phone = ?, address = ? WHERE id = ?');
            $uUpd->execute([
                Http::cleanString($body['full_name'] ?? $existing['full_name'], 160),
                Http::cleanString($body['phone'] ?? $existing['phone'], 40),
                Http::cleanString($body['address'] ?? ($existing['address'] ?? ''), 255) ?: null,
                $existing['user_id'],
            ]);
        }

        $refetch = $pdo->prepare('SELECT * FROM patients WHERE id = ?');
        $refetch->execute([$patientId]);
        Http::json(200, ['patient' => Auth::formatPatient($refetch->fetch())]);
    }

    public static function listAppointments(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $sql = 'SELECT a.*, p.full_name AS patient_name, p.hospital_number, p.patient_category AS patient_type,
                       d.name AS department_name, du.full_name AS doctor_name
                FROM appointments a
                INNER JOIN patients p ON p.id = a.patient_id
                INNER JOIN departments d ON d.id = a.department_id
                LEFT JOIN doctors doc ON doc.id = a.doctor_id
                LEFT JOIN users du ON du.id = doc.user_id';
        $params = [];

        if ($user['role'] === 'patient') {
            $sql .= ' WHERE p.user_id = ?';
            $params[] = $user['id'];
        }
        $sql .= ' ORDER BY a.appointment_date DESC, a.created_at DESC LIMIT 250';

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        Http::json(200, ['appointments' => $stmt->fetchAll()]);
    }

    public static function createAppointment(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $body = Http::jsonBody();

        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
        if ($user['role'] === 'patient') {
            $pStmt = $pdo->prepare('SELECT id FROM patients WHERE user_id = ? LIMIT 1');
            $pStmt->execute([$user['id']]);
            $patientId = (string) ($pStmt->fetchColumn() ?: '');
        }
        if ($patientId === '') {
            Http::error(400, 'Patient record is required.');
        }

        $departmentId = Http::cleanString($body['department_id'] ?? '', 36);
        $date = Http::cleanString($body['appointment_date'] ?? '', 20);
        $time = Http::cleanString($body['appointment_time'] ?? '', 24);
        $reason = Http::cleanString($body['reason_for_visit'] ?? '', 500);
        if ($departmentId === '' || $date === '' || $time === '' || $reason === '') {
            Http::error(400, 'Department, appointment date, time, and reason for visit are required.');
        }

        $priority = Http::cleanString($body['priority_level'] ?? 'Normal', 20);
        if (!in_array($priority, ['Normal', 'Urgent', 'Emergency'], true)) {
            $priority = 'Normal';
        }

        $id = Http::uuid();
        $stmt = $pdo->prepare(
            'INSERT INTO appointments (id, patient_id, department_id, doctor_id, appointment_date, appointment_time, reason_for_visit, status, priority_level, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $id,
            $patientId,
            $departmentId,
            Http::cleanString($body['doctor_id'] ?? '', 36) ?: null,
            $date,
            $time,
            $reason,
            'Booked',
            $priority,
            $user['id'],
        ]);

        Auth::logActivity($pdo, $user, 'APPOINTMENT_CREATED', 'appointment', $id, "Scheduled for {$date} {$time}");
        Http::json(201, ['appointment' => ['id' => $id, 'status' => 'Booked']]);
    }

    public static function updateAppointment(PDO $pdo, string $appointmentId): void
    {
        $user = Auth::requireAuth($pdo);
        $stmt = $pdo->prepare('SELECT a.*, p.user_id AS patient_user_id FROM appointments a INNER JOIN patients p ON p.id = a.patient_id WHERE a.id = ? LIMIT 1');
        $stmt->execute([$appointmentId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Http::error(404, 'Appointment not found.');
        }

        $body = Http::jsonBody();
        $nextStatus = Http::cleanString($body['status'] ?? $existing['status'], 32);

        if ($user['role'] === 'patient') {
            if ($existing['patient_user_id'] !== $user['id']) {
                Http::error(403, 'Not authorized to modify this appointment.');
            }
            if (!in_array($nextStatus, ['Cancelled', 'Rescheduled'], true)) {
                Http::error(403, 'Patients can only cancel or reschedule appointments.');
            }
        }

        $queueNumber = $existing['queue_number'];
        if (in_array($nextStatus, ['Checked In', 'Waiting'], true) && $queueNumber === null) {
            $qStmt = $pdo->prepare('SELECT COALESCE(MAX(queue_number), 0) + 1 FROM appointments WHERE appointment_date = ?');
            $qStmt->execute([$existing['appointment_date']]);
            $queueNumber = (int) $qStmt->fetchColumn();
        }

        $upd = $pdo->prepare(
            'UPDATE appointments SET
                status = ?, doctor_id = ?, appointment_date = ?, appointment_time = ?,
                priority_level = ?, triage_notes = ?, queue_number = ?
             WHERE id = ?'
        );
        $upd->execute([
            $nextStatus,
            array_key_exists('doctor_id', $body) ? (Http::cleanString($body['doctor_id'], 36) ?: null) : $existing['doctor_id'],
            Http::cleanString($body['appointment_date'] ?? $existing['appointment_date'], 20),
            Http::cleanString($body['appointment_time'] ?? $existing['appointment_time'], 24),
            Http::cleanString($body['priority_level'] ?? $existing['priority_level'], 20),
            array_key_exists('triage_notes', $body) ? Http::cleanString($body['triage_notes'], 500) : $existing['triage_notes'],
            $queueNumber,
            $appointmentId,
        ]);

        if (!empty($existing['patient_user_id']) && $nextStatus !== $existing['status']) {
            Auth::pushNotification(
                $pdo,
                (string) $existing['patient_user_id'],
                'Appointment Status Updated',
                "Your appointment status is now: {$nextStatus}.",
                'clinical'
            );
        }

        Auth::logActivity($pdo, $user, 'APPOINTMENT_UPDATED', 'appointment', $appointmentId, "Status -> {$nextStatus}");
        Http::json(200, ['ok' => true, 'status' => $nextStatus, 'queue_number' => $queueNumber]);
    }

    public static function listVitals(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $sql = 'SELECT v.*, p.full_name AS patient_name, p.hospital_number, u.full_name AS recorded_by_name
                FROM patient_vitals v
                INNER JOIN patients p ON p.id = v.patient_id
                INNER JOIN users u ON u.id = v.recorded_by';
        $params = [];
        if ($user['role'] === 'patient') {
            $sql .= ' WHERE p.user_id = ?';
            $params[] = $user['id'];
        }
        $sql .= ' ORDER BY v.recorded_at DESC LIMIT 200';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        Http::json(200, ['vitals' => $stmt->fetchAll()]);
    }

    public static function recordVitals(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
        $appointmentId = Http::cleanString($body['appointment_id'] ?? '', 36) ?: null;
        if ($patientId === '') {
            Http::error(400, 'Patient ID is required.');
        }

        $id = Http::uuid();
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO patient_vitals (
                    id, patient_id, appointment_id, recorded_by, temperature_c, blood_pressure,
                    pulse_rate, respiratory_rate, weight_kg, height_cm, spo2, triage_notes
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $id,
                $patientId,
                $appointmentId,
                $user['id'],
                (float) ($body['temperature_c'] ?? 36.8),
                Http::cleanString($body['blood_pressure'] ?? '120/80', 24),
                (int) ($body['pulse_rate'] ?? 76),
                (int) ($body['respiratory_rate'] ?? 16),
                (float) ($body['weight_kg'] ?? 68),
                isset($body['height_cm']) && $body['height_cm'] !== '' ? (float) $body['height_cm'] : null,
                (int) ($body['spo2'] ?? 98),
                Http::cleanString($body['triage_notes'] ?? '', 500) ?: null,
            ]);

            if ($appointmentId !== null) {
                $aStmt = $pdo->prepare('SELECT appointment_date, queue_number FROM appointments WHERE id = ? FOR UPDATE');
                $aStmt->execute([$appointmentId]);
                $appt = $aStmt->fetch();
                if ($appt) {
                    $queueNum = $appt['queue_number'];
                    if ($queueNum === null) {
                        $qStmt = $pdo->prepare('SELECT COALESCE(MAX(queue_number), 0) + 1 FROM appointments WHERE appointment_date = ?');
                        $qStmt->execute([$appt['appointment_date']]);
                        $queueNum = (int) $qStmt->fetchColumn();
                    }
                    $upd = $pdo->prepare(
                        'UPDATE appointments SET status = ?, queue_number = ?, priority_level = COALESCE(?, priority_level), triage_notes = ? WHERE id = ?'
                    );
                    $upd->execute([
                        'Waiting',
                        $queueNum,
                        Http::cleanString($body['priority_level'] ?? '', 20) ?: null,
                        Http::cleanString($body['triage_notes'] ?? '', 500) ?: null,
                        $appointmentId,
                    ]);
                }
            }

            Auth::logActivity($pdo, $user, 'VITALS_RECORDED', 'patient_vitals', $id, 'Recorded nursing triage vitals');
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Failed to save patient vitals.');
        }

        Http::json(201, ['vital' => ['id' => $id]]);
    }

    public static function listConsultations(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $sql = 'SELECT c.*, p.full_name AS patient_name, p.hospital_number, du.full_name AS doctor_name
                FROM consultations c
                INNER JOIN patients p ON p.id = c.patient_id
                INNER JOIN doctors doc ON doc.id = c.doctor_id
                INNER JOIN users du ON du.id = doc.user_id';
        $params = [];
        if ($user['role'] === 'patient') {
            $sql .= ' WHERE p.user_id = ?';
            $params[] = $user['id'];
        }
        $sql .= ' ORDER BY c.updated_at DESC LIMIT 200';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        Http::json(200, ['consultations' => $stmt->fetchAll()]);
    }

    public static function saveConsultation(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['doctor', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $appointmentId = Http::cleanString($body['appointment_id'] ?? '', 36);
        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
        if ($appointmentId === '' || $patientId === '') {
            Http::error(400, 'Appointment ID and Patient ID are required.');
        }

        $docStmt = $pdo->prepare('SELECT id FROM doctors WHERE user_id = ? LIMIT 1');
        $docStmt->execute([$user['id']]);
        $doctorId = (string) ($docStmt->fetchColumn() ?: Http::cleanString($body['doctor_id'] ?? '', 36));
        if ($doctorId === '') {
            $fallback = $pdo->query('SELECT id FROM doctors LIMIT 1')->fetchColumn();
            $doctorId = (string) ($fallback ?: '');
        }
        if ($doctorId === '') {
            Http::error(400, 'No physician profile found to bind this consultation.');
        }

        $status = ($body['status'] ?? 'In Progress') === 'Completed' ? 'Completed' : 'In Progress';

        $pdo->beginTransaction();
        try {
            $check = $pdo->prepare('SELECT id FROM consultations WHERE appointment_id = ? LIMIT 1');
            $check->execute([$appointmentId]);
            $existingId = $check->fetchColumn();

            if ($existingId) {
                $upd = $pdo->prepare(
                    'UPDATE consultations SET chief_complaint = ?, clinical_notes = ?, diagnosis = ?, treatment_plan = ?, follow_up_date = ?, status = ? WHERE id = ?'
                );
                $upd->execute([
                    Http::cleanString($body['chief_complaint'] ?? '', 500),
                    Http::cleanString($body['clinical_notes'] ?? '', 4000),
                    Http::cleanString($body['diagnosis'] ?? '', 1000),
                    Http::cleanString($body['treatment_plan'] ?? '', 2000),
                    Http::cleanString($body['follow_up_date'] ?? '', 20) ?: null,
                    $status,
                    $existingId,
                ]);
                $consultationId = (string) $existingId;
            } else {
                $consultationId = Http::uuid();
                $ins = $pdo->prepare(
                    'INSERT INTO consultations (id, appointment_id, patient_id, doctor_id, chief_complaint, clinical_notes, diagnosis, treatment_plan, follow_up_date, status)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                );
                $ins->execute([
                    $consultationId,
                    $appointmentId,
                    $patientId,
                    $doctorId,
                    Http::cleanString($body['chief_complaint'] ?? '', 500),
                    Http::cleanString($body['clinical_notes'] ?? '', 4000),
                    Http::cleanString($body['diagnosis'] ?? '', 1000),
                    Http::cleanString($body['treatment_plan'] ?? '', 2000),
                    Http::cleanString($body['follow_up_date'] ?? '', 20) ?: null,
                    $status,
                ]);
            }

            $apptStatus = $status === 'Completed' ? 'Completed' : 'In Consultation';
            $aUpd = $pdo->prepare('UPDATE appointments SET status = ?, doctor_id = ? WHERE id = ?');
            $aUpd->execute([$apptStatus, $doctorId, $appointmentId]);

            Auth::logActivity($pdo, $user, 'CONSULTATION_SAVED', 'consultation', $consultationId, "Consultation {$status}");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Unable to save consultation record.');
        }

        Http::json(200, ['consultation' => ['id' => $consultationId, 'status' => $status]]);
    }
}

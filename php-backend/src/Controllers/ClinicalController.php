<?php
declare(strict_types=1);

/**
 * Core clinical workflows: reference lists, patients, appointments/triage queue,
 * nursing vitals, and physician consultations (single-clinic staff-only architecture).
 */
final class ClinicalController
{
    private const PATIENT_CATEGORIES = [
        'Outpatient',
        'Corporate / HMO',
        'Inpatient',
        'Private / Family',
        'Walk-in',
    ];

    public static function normalizeCategory(mixed $value): string
    {
        $clean = Http::cleanString($value ?? 'Outpatient', 40);
        return in_array($clean, self::PATIENT_CATEGORIES, true) ? $clean : 'Outpatient';
    }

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
                'hospital_name'       => 'MedCore Private Clinic',
                'clinic_address'      => '14 Unity Crescent, Victoria Island, Lagos',
                'registration_number' => 'RC-482910 · HEFAMAA-0912',
                'currency_symbol'     => '₦',
                'currency_code'       => 'NGN',
                'logo_data_url'       => null,
                'emergency_phone'     => '+234 800 555 0199',
                'clinic_hours'        => 'Mon - Sun: 24/7 Emergency | 08:00 - 18:00 Outpatient',
                'announcement'        => '',
            ],
        ]);
    }

    public static function listPatients(PDO $pdo): void
    {
        Auth::requireAuth($pdo);
        $search = trim((string) ($_GET['search'] ?? ''));

        if ($search !== '') {
            $like = '%' . $search . '%';
            $stmt = $pdo->prepare(
                'SELECT * FROM patients
                 WHERE is_active = 1
                   AND (full_name LIKE ? OR hospital_number LIKE ? OR email LIKE ? OR phone LIKE ? OR member_id LIKE ?)
                 ORDER BY created_at DESC LIMIT 200'
            );
            $stmt->execute([$like, $like, $like, $like, $like]);
            $rows = $stmt->fetchAll();
        } else {
            $rows = $pdo->query('SELECT * FROM patients WHERE is_active = 1 ORDER BY created_at DESC LIMIT 250')->fetchAll();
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

        $memberId = Http::cleanString($body['member_id'] ?? '', 80) ?: null;
        if ($memberId !== null) {
            $dup = $pdo->prepare('SELECT 1 FROM patients WHERE UPPER(member_id) = UPPER(?) LIMIT 1');
            $dup->execute([$memberId]);
            if ($dup->fetchColumn()) {
                Http::error(409, 'A patient with this HMO / Member ID already exists.');
            }
        }

        $patientId = Http::uuid();
        $hospitalNumber = Http::generateHospitalNumber($pdo);
        $category = self::normalizeCategory($body['patient_category'] ?? 'Outpatient');

        $stmt = $pdo->prepare(
            'INSERT INTO patients (
                id, hospital_number, full_name, email, phone, patient_category,
                member_id, clinic_unit, gender, date_of_birth,
                blood_group, genotype, allergies, emergency_contact_name, emergency_contact_phone, address, is_active
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
        );
        $stmt->execute([
            $patientId,
            $hospitalNumber,
            $fullName,
            strtolower(Http::cleanString($body['email'] ?? '', 190)) ?: null,
            Http::cleanString($body['phone'] ?? '', 40),
            $category,
            $memberId,
            Http::cleanString($body['clinic_unit'] ?? '', 140) ?: null,
            Http::cleanString($body['gender'] ?? '', 24) ?: null,
            Http::cleanString($body['date_of_birth'] ?? '', 20) ?: null,
            Http::cleanString($body['blood_group'] ?? 'Unknown', 12),
            Http::cleanString($body['genotype'] ?? 'Unknown', 12),
            Http::cleanString($body['allergies'] ?? '', 500) ?: null,
            Http::cleanString($body['emergency_contact_name'] ?? '', 140) ?: null,
            Http::cleanString($body['emergency_contact_phone'] ?? '', 40) ?: null,
            Http::cleanString($body['address'] ?? '', 255) ?: null,
        ]);

        Auth::logActivity($pdo, $user, 'PATIENT_REGISTERED', 'patient', $patientId, "Registered {$fullName} ({$hospitalNumber})");
        $row = $pdo->prepare('SELECT * FROM patients WHERE id = ?');
        $row->execute([$patientId]);
        Http::json(201, ['patient' => Auth::formatPatient($row->fetch())]);
    }

    public static function updatePatient(PDO $pdo, string $patientId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT * FROM patients WHERE id = ? LIMIT 1');
        $stmt->execute([$patientId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Http::error(404, 'Patient record not found.');
        }

        $body = Http::jsonBody();
        $category = array_key_exists('patient_category', $body)
            ? self::normalizeCategory($body['patient_category'])
            : (string) $existing['patient_category'];

        $upd = $pdo->prepare(
            'UPDATE patients SET
                full_name = ?, email = ?, phone = ?, patient_category = ?, member_id = ?, clinic_unit = ?,
                gender = ?, date_of_birth = ?, address = ?, blood_group = ?, genotype = ?,
                allergies = ?, emergency_contact_name = ?, emergency_contact_phone = ?
             WHERE id = ?'
        );
        $upd->execute([
            Http::cleanString($body['full_name'] ?? $existing['full_name'], 160),
            array_key_exists('email', $body) ? (strtolower(Http::cleanString($body['email'], 190)) ?: null) : $existing['email'],
            Http::cleanString($body['phone'] ?? $existing['phone'], 40),
            $category,
            array_key_exists('member_id', $body) ? (Http::cleanString($body['member_id'], 80) ?: null) : $existing['member_id'],
            array_key_exists('clinic_unit', $body) ? (Http::cleanString($body['clinic_unit'], 140) ?: null) : $existing['clinic_unit'],
            array_key_exists('gender', $body) ? (Http::cleanString($body['gender'], 24) ?: null) : $existing['gender'],
            array_key_exists('date_of_birth', $body) ? (Http::cleanString($body['date_of_birth'], 20) ?: null) : $existing['date_of_birth'],
            Http::cleanString($body['address'] ?? ($existing['address'] ?? ''), 255) ?: null,
            Http::cleanString($body['blood_group'] ?? $existing['blood_group'], 12),
            Http::cleanString($body['genotype'] ?? $existing['genotype'], 12),
            Http::cleanString($body['allergies'] ?? ($existing['allergies'] ?? ''), 500) ?: null,
            Http::cleanString($body['emergency_contact_name'] ?? ($existing['emergency_contact_name'] ?? ''), 140) ?: null,
            Http::cleanString($body['emergency_contact_phone'] ?? ($existing['emergency_contact_phone'] ?? ''), 40) ?: null,
            $patientId,
        ]);

        Auth::logActivity($pdo, $user, 'PATIENT_UPDATED', 'patient', $patientId, 'Updated patient clinical profile');
        $refetch = $pdo->prepare('SELECT * FROM patients WHERE id = ?');
        $refetch->execute([$patientId]);
        Http::json(200, ['patient' => Auth::formatPatient($refetch->fetch())]);
    }

    public static function listAppointments(PDO $pdo): void
    {
        Auth::requireAuth($pdo);
        $sql = 'SELECT a.*, p.full_name AS patient_name, p.hospital_number, p.patient_category,
                       d.name AS department_name, du.full_name AS doctor_name
                FROM appointments a
                INNER JOIN patients p ON p.id = a.patient_id
                INNER JOIN departments d ON d.id = a.department_id
                LEFT JOIN doctors doc ON doc.id = a.doctor_id
                LEFT JOIN users du ON du.id = doc.user_id
                ORDER BY a.appointment_date DESC, a.created_at DESC
                LIMIT 250';

        $rows = $pdo->query($sql)->fetchAll();
        Http::json(200, ['appointments' => $rows]);
    }

    public static function createAppointment(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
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
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT * FROM appointments WHERE id = ? LIMIT 1');
        $stmt->execute([$appointmentId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Http::error(404, 'Appointment not found.');
        }

        $body = Http::jsonBody();
        $nextStatus = Http::cleanString($body['status'] ?? $existing['status'], 32);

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

        Auth::logActivity($pdo, $user, 'APPOINTMENT_UPDATED', 'appointment', $appointmentId, "Status -> {$nextStatus}");
        Http::json(200, ['ok' => true, 'status' => $nextStatus, 'queue_number' => $queueNumber]);
    }

    public static function listVitals(PDO $pdo): void
    {
        Auth::requireAuth($pdo);
        $sql = 'SELECT v.*, p.full_name AS patient_name, p.hospital_number, u.full_name AS recorded_by_name
                FROM patient_vitals v
                INNER JOIN patients p ON p.id = v.patient_id
                INNER JOIN users u ON u.id = v.recorded_by
                ORDER BY v.recorded_at DESC
                LIMIT 200';
        $rows = $pdo->query($sql)->fetchAll();
        Http::json(200, ['vitals' => $rows]);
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
        Auth::requireAuth($pdo);
        $sql = 'SELECT c.*, p.full_name AS patient_name, p.hospital_number, du.full_name AS doctor_name
                FROM consultations c
                INNER JOIN patients p ON p.id = c.patient_id
                INNER JOIN doctors doc ON doc.id = c.doctor_id
                INNER JOIN users du ON du.id = doc.user_id
                ORDER BY c.updated_at DESC
                LIMIT 200';
        $rows = $pdo->query($sql)->fetchAll();
        Http::json(200, ['consultations' => $rows]);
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

    public static function patientFolder(PDO $pdo, string $patientId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['nurse', 'doctor', 'admin', 'super_admin']);

        $pStmt = $pdo->prepare('SELECT * FROM patients WHERE id = ? LIMIT 1');
        $pStmt->execute([$patientId]);
        $pRow = $pStmt->fetch();
        if (!$pRow) {
            Http::error(404, 'Patient record not found.');
        }
        $patient = Auth::formatPatient($pRow);

        $aStmt = $pdo->prepare(
            'SELECT a.*, d.name AS department_name, du.full_name AS doctor_name
             FROM appointments a
             LEFT JOIN departments d ON d.id = a.department_id
             LEFT JOIN doctors doc ON doc.id = a.doctor_id
             LEFT JOIN users du ON du.id = doc.user_id
             WHERE a.patient_id = ?
             ORDER BY a.appointment_date DESC, a.appointment_time DESC'
        );
        $aStmt->execute([$patientId]);
        $appointments = $aStmt->fetchAll();

        $vStmt = $pdo->prepare(
            'SELECT v.*, u.full_name AS recorded_by_name
             FROM patient_vitals v
             LEFT JOIN users u ON u.id = v.recorded_by
             WHERE v.patient_id = ?
             ORDER BY v.recorded_at DESC'
        );
        $vStmt->execute([$patientId]);
        $vitals = $vStmt->fetchAll();

        $cStmt = $pdo->prepare(
            'SELECT c.*, c.clinical_notes AS clinical_observations, du.full_name AS doctor_name, a.appointment_code
             FROM consultations c
             LEFT JOIN doctors doc ON doc.id = c.doctor_id
             LEFT JOIN users du ON du.id = doc.user_id
             LEFT JOIN appointments a ON a.id = c.appointment_id
             WHERE c.patient_id = ?
             ORDER BY c.created_at DESC'
        );
        $cStmt->execute([$patientId]);
        $consultations = $cStmt->fetchAll();

        $lStmt = $pdo->prepare(
            'SELECT lr.*, du.full_name AS doctor_name
             FROM laboratory_requests lr
             LEFT JOIN doctors doc ON doc.id = lr.doctor_id
             LEFT JOIN users du ON du.id = doc.user_id
             WHERE lr.patient_id = ?
             ORDER BY lr.created_at DESC'
        );
        $lStmt->execute([$patientId]);
        $labRequests = $lStmt->fetchAll();
        $resStmt = $pdo->prepare(
            'SELECT res.*, u.full_name AS recorded_by_name
             FROM laboratory_results res
             LEFT JOIN users u ON u.id = res.recorded_by
             WHERE res.lab_request_id = ?
             LIMIT 1'
        );
        foreach ($labRequests as &$lr) {
            $resStmt->execute([$lr['id']]);
            $resRow = $resStmt->fetch();
            if ($resRow) {
                $resRow['reviewed_by_doctor'] = (bool) ($resRow['reviewed_by_doctor'] ?? false);
            }
            $lr['result'] = $resRow ?: null;
        }
        unset($lr);

        $rxStmt = $pdo->prepare(
            'SELECT pr.*, du.full_name AS doctor_name
             FROM prescriptions pr
             LEFT JOIN doctors doc ON doc.id = pr.doctor_id
             LEFT JOIN users du ON du.id = doc.user_id
             WHERE pr.patient_id = ?
             ORDER BY pr.created_at DESC'
        );
        $rxStmt->execute([$patientId]);
        $prescriptions = $rxStmt->fetchAll();
        $rxItemStmt = $pdo->prepare('SELECT * FROM prescription_items WHERE prescription_id = ?');
        foreach ($prescriptions as &$rx) {
            $rxItemStmt->execute([$rx['id']]);
            $rx['items'] = $rxItemStmt->fetchAll();
        }
        unset($rx);

        $admStmt = $pdo->prepare(
            'SELECT adm.*, w.name AS ward_name, b.bed_number, du.full_name AS admitting_doctor_name, au.full_name AS admitted_by_name
             FROM admissions adm
             LEFT JOIN wards w ON w.id = adm.ward_id
             LEFT JOIN beds b ON b.id = adm.bed_id
             LEFT JOIN doctors doc ON doc.id = adm.admitting_doctor_id
             LEFT JOIN users du ON du.id = doc.user_id
             LEFT JOIN users au ON au.id = adm.admitted_by
             WHERE adm.patient_id = ?
             ORDER BY adm.admitted_at DESC'
        );
        $admStmt->execute([$patientId]);
        $admissions = $admStmt->fetchAll();
        $roundStmt = $pdo->prepare(
            'SELECT r.*, u.full_name AS recorded_by_name
             FROM ward_rounds r
             LEFT JOIN users u ON u.id = r.recorded_by
             WHERE r.admission_id = ?
             ORDER BY r.created_at DESC'
        );
        foreach ($admissions as &$adm) {
            $adm['daily_rate'] = (float) $adm['daily_rate'];
            $startTs = strtotime((string) $adm['admitted_at']) ?: time();
            $endTs = !empty($adm['discharged_at']) ? (strtotime((string) $adm['discharged_at']) ?: time()) : time();
            $days = max(1, (int) ceil(($endTs - $startTs) / 86400));
            $adm['days_admitted'] = $days;
            $adm['estimated_bed_charge'] = round($days * (float) $adm['daily_rate'], 2);
            $roundStmt->execute([$adm['id']]);
            $adm['rounds'] = $roundStmt->fetchAll();
        }
        unset($adm);

        $invStmt = $pdo->prepare(
            'SELECT i.*, u.full_name AS created_by_name
             FROM invoices i
             LEFT JOIN users u ON u.id = i.created_by
             WHERE i.patient_id = ?
             ORDER BY i.created_at DESC'
        );
        $invStmt->execute([$patientId]);
        $invoices = $invStmt->fetchAll();
        $invItemStmt = $pdo->prepare('SELECT * FROM invoice_items WHERE invoice_id = ?');
        $invPayStmt = $pdo->prepare(
            'SELECT p.*, u.full_name AS received_by_name
             FROM payments p
             LEFT JOIN users u ON u.id = p.received_by
             WHERE p.invoice_id = ?
             ORDER BY p.paid_at DESC'
        );
        foreach ($invoices as &$inv) {
            $inv['subtotal'] = (float) $inv['subtotal'];
            $inv['discount_amount'] = (float) $inv['discount_amount'];
            $inv['total_amount'] = (float) $inv['total_amount'];
            $inv['amount_paid'] = (float) $inv['amount_paid'];
            $inv['balance_due'] = (float) $inv['balance_due'];
            $invItemStmt->execute([$inv['id']]);
            $inv['items'] = $invItemStmt->fetchAll();
            $invPayStmt->execute([$inv['id']]);
            $inv['payments'] = $invPayStmt->fetchAll();
        }
        unset($inv);

        Http::json(200, [
            'folder' => [
                'patient'       => $patient,
                'appointments'  => $appointments,
                'vitals'        => $vitals,
                'consultations' => $consultations,
                'lab_requests'  => $labRequests,
                'prescriptions' => $prescriptions,
                'admissions'    => $admissions,
                'invoices'      => $invoices,
            ],
        ]);
    }
}

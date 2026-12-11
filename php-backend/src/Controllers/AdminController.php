<?php
declare(strict_types=1);

/**
 * Notifications, Administration overview, Staff/Department/Settings management,
 * and Private Clinic Patient Directory management (single registration, bulk CSV/Excel import,
 * clinical detail inspection, editing, and archive/restore).
 */
final class AdminController
{
    public static function listNotifications(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $stmt = $pdo->prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 80');
        $stmt->execute([$user['id']]);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['is_read'] = (bool) $r['is_read'];
        }
        Http::json(200, ['notifications' => $rows]);
    }

    public static function markNotificationRead(PDO $pdo, string $id): void
    {
        $user = Auth::requireAuth($pdo);
        $stmt = $pdo->prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?');
        $stmt->execute([$id, $user['id']]);
        Http::json(200, ['ok' => true]);
    }

    public static function overview(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $today = date('Y-m-d');
        $todayStmt = $pdo->prepare('SELECT COUNT(*) FROM appointments WHERE appointment_date = ?');
        $todayStmt->execute([$today]);

        $stats = [
            'total_patients'        => (int) $pdo->query('SELECT COUNT(*) FROM patients')->fetchColumn(),
            'active_patients'       => (int) $pdo->query('SELECT COUNT(*) FROM patients WHERE is_active = 1')->fetchColumn(),
            'archived_patients'     => (int) $pdo->query('SELECT COUNT(*) FROM patients WHERE is_active = 0')->fetchColumn(),
            'hmo_patients'          => (int) $pdo->query("SELECT COUNT(*) FROM patients WHERE patient_category = 'Corporate / HMO' OR (member_id IS NOT NULL AND member_id <> '')")->fetchColumn(),
            'total_staff'           => (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(),
            'total_appointments'    => (int) $pdo->query('SELECT COUNT(*) FROM appointments')->fetchColumn(),
            'todays_appointments'   => (int) $todayStmt->fetchColumn(),
            'pending_labs'          => (int) $pdo->query("SELECT COUNT(*) FROM laboratory_requests WHERE status <> 'Completed'")->fetchColumn(),
            'pending_prescriptions' => (int) $pdo->query("SELECT COUNT(*) FROM prescriptions WHERE status IN ('Pending', 'Partially Dispensed')")->fetchColumn(),
            'low_stock_medications' => (int) $pdo->query('SELECT COUNT(*) FROM medications WHERE stock_quantity <= reorder_level')->fetchColumn(),
            'total_revenue'         => (float) $pdo->query("SELECT COALESCE(SUM(p.amount), 0) FROM payments p INNER JOIN invoices i ON i.id = p.invoice_id WHERE i.status <> 'Voided'")->fetchColumn(),
            'outstanding_balance'   => (float) $pdo->query("SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE status <> 'Voided'")->fetchColumn(),
            'active_admissions'     => (int) $pdo->query("SELECT COUNT(*) FROM admissions WHERE status = 'Admitted'")->fetchColumn(),
            'available_beds'        => (int) $pdo->query("SELECT COUNT(*) FROM beds WHERE status = 'Available'")->fetchColumn(),
            'pending_auto_bills'    => (int) $pdo->query("SELECT COUNT(*) FROM billing_charge_queue WHERE status = 'Pending'")->fetchColumn(),
        ];

        $staffRows = $pdo->query(
            'SELECT u.id, u.full_name, u.email, u.phone, u.role, u.department_id, d.name AS department_name, u.is_active, u.created_at
             FROM users u
             LEFT JOIN departments d ON d.id = u.department_id
             ORDER BY u.created_at DESC'
        )->fetchAll();
        foreach ($staffRows as &$s) {
            $s['is_active'] = (bool) $s['is_active'];
        }

        $departments = $pdo->query('SELECT * FROM departments ORDER BY name ASC')->fetchAll();
        foreach ($departments as &$d) {
            $d['is_active'] = (bool) $d['is_active'];
        }

        $logs = $pdo->query('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 120')->fetchAll();
        $settings = $pdo->query('SELECT * FROM system_settings WHERE id = 1 LIMIT 1')->fetch();

        Http::json(200, [
            'stats'         => $stats,
            'staff'         => $staffRows,
            'departments'   => $departments,
            'activity_logs' => $logs,
            'settings'      => $settings,
        ]);
    }

    public static function createStaff(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $body = Http::jsonBody();
        $fullName = Http::cleanString($body['full_name'] ?? '', 160);
        $email = strtolower(Http::cleanString($body['email'] ?? '', 190));
        $password = (string) ($body['password'] ?? '');
        $role = Http::cleanString($body['role'] ?? 'nurse', 24);

        $allowedRoles = $user['role'] === 'super_admin'
            ? ['admin', 'doctor', 'nurse', 'lab', 'pharmacy', 'billing']
            : ['doctor', 'nurse', 'lab', 'pharmacy', 'billing'];

        if ($fullName === '' || !Http::isValidEmail($email) || strlen($password) < 8 || !in_array($role, $allowedRoles, true)) {
            Http::error(400, 'Valid full name, email, password (8+ chars), and permitted role are required.');
        }

        $check = $pdo->prepare('SELECT 1 FROM users WHERE email = ? LIMIT 1');
        $check->execute([$email]);
        if ($check->fetchColumn()) {
            Http::error(409, 'A staff member with this email already exists.');
        }

        $staffId = Http::uuid();
        $deptId = Http::cleanString($body['department_id'] ?? '', 36) ?: null;

        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO users (id, full_name, email, password_hash, phone, role, department_id, is_active, token_version)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)'
            );
            $stmt->execute([
                $staffId,
                $fullName,
                $email,
                password_hash($password, PASSWORD_DEFAULT),
                Http::cleanString($body['phone'] ?? '', 40),
                $role,
                $deptId,
            ]);

            if ($role === 'doctor') {
                $targetDept = $deptId ?: (string) $pdo->query('SELECT id FROM departments LIMIT 1')->fetchColumn();
                $dStmt = $pdo->prepare(
                    'INSERT INTO doctors (id, user_id, department_id, specialization, consultation_room, is_available)
                     VALUES (?, ?, ?, ?, ?, 1)'
                );
                $dStmt->execute([
                    Http::uuid(),
                    $staffId,
                    $targetDept,
                    Http::cleanString($body['specialization'] ?? 'General Medicine', 140),
                    Http::cleanString($body['consultation_room'] ?? 'Room 1', 60),
                ]);
            }

            Auth::logActivity($pdo, $user, 'STAFF_CREATED', 'user', $staffId, "Created {$role} account for {$fullName}");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Unable to create staff account.');
        }

        Http::json(201, ['staff' => ['id' => $staffId, 'full_name' => $fullName, 'role' => $role]]);
    }

    public static function updateStaff(PDO $pdo, string $staffId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$staffId]);
        $target = $stmt->fetch();
        if (!$target) {
            Http::error(404, 'Staff member not found.');
        }
        if ($target['role'] === 'super_admin' && $user['role'] !== 'super_admin') {
            Http::error(403, 'Cannot modify a Super Administrator account.');
        }

        $body = Http::jsonBody();
        $nextActive = array_key_exists('is_active', $body) ? ((bool) $body['is_active'] ? 1 : 0) : (int) $target['is_active'];
        $nextRole = Http::cleanString($body['role'] ?? $target['role'], 24);
        $validRoles = $user['role'] === 'super_admin'
            ? ['admin', 'doctor', 'nurse', 'lab', 'pharmacy', 'billing']
            : ['doctor', 'nurse', 'lab', 'pharmacy', 'billing'];
        if (!in_array($nextRole, $validRoles, true)) {
            Http::error(400, 'Invalid or unauthorized staff role selected.');
        }
        $bumpVersion = ($nextActive === 0) ? 1 : 0;

        $upd = $pdo->prepare('UPDATE users SET role = ?, is_active = ?, token_version = token_version + ? WHERE id = ?');
        $upd->execute([$nextRole, $nextActive, $bumpVersion, $staffId]);

        Auth::logActivity($pdo, $user, 'STAFF_UPDATED', 'user', $staffId, "Updated role={$nextRole}, active={$nextActive}");
        Http::json(200, ['ok' => true]);
    }

    public static function resetStaffPassword(PDO $pdo, string $staffId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT id, full_name, role FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$staffId]);
        $target = $stmt->fetch();
        if (!$target) {
            Http::error(404, 'Staff member not found.');
        }
        if ($target['role'] === 'super_admin' && $user['role'] !== 'super_admin') {
            Http::error(403, 'Only a Super Administrator can reset a Super Administrator password.');
        }
        if ($target['role'] === 'admin' && $user['role'] !== 'super_admin' && $target['id'] !== $user['id']) {
            Http::error(403, 'Only a Super Administrator can reset another Administrator password.');
        }

        $body = Http::jsonBody();
        $newPassword = (string) ($body['new_password'] ?? '');
        if (strlen($newPassword) < 8) {
            Http::error(400, 'New password must be at least 8 characters long.');
        }

        $upd = $pdo->prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?');
        $upd->execute([password_hash($newPassword, PASSWORD_DEFAULT), $staffId]);

        Auth::logActivity($pdo, $user, 'STAFF_PASSWORD_RESET', 'user', $staffId, "Reset password and revoked sessions for {$target['full_name']}");
        Http::json(200, ['ok' => true]);
    }

    public static function downloadBackup(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['super_admin']);

        $settings = $pdo->query('SELECT * FROM system_settings WHERE id = 1 LIMIT 1')->fetch() ?: [];
        $staff = $pdo->query(
            'SELECT id, full_name, email, username, phone, role, department_id, gender, date_of_birth, address, is_active, created_at FROM users ORDER BY created_at DESC'
        )->fetchAll();

        $tables = [
            'departments'          => $pdo->query('SELECT * FROM departments')->fetchAll(),
            'staff'                => $staff,
            'doctors'              => $pdo->query('SELECT * FROM doctors')->fetchAll(),
            'patients'             => $pdo->query('SELECT * FROM patients')->fetchAll(),
            'appointments'         => $pdo->query('SELECT * FROM appointments')->fetchAll(),
            'vitals'               => $pdo->query('SELECT * FROM patient_vitals')->fetchAll(),
            'consultations'        => $pdo->query('SELECT * FROM consultations')->fetchAll(),
            'lab_requests'         => $pdo->query('SELECT * FROM laboratory_requests')->fetchAll(),
            'lab_results'          => $pdo->query('SELECT * FROM laboratory_results')->fetchAll(),
            'medications'          => $pdo->query('SELECT * FROM medications')->fetchAll(),
            'prescriptions'        => $pdo->query('SELECT * FROM prescriptions')->fetchAll(),
            'prescription_items'   => $pdo->query('SELECT * FROM prescription_items')->fetchAll(),
            'pharmacy_dispensing'  => $pdo->query('SELECT * FROM pharmacy_dispensing')->fetchAll(),
            'service_tariffs'      => $pdo->query('SELECT * FROM service_tariffs')->fetchAll(),
            'billing_charge_queue' => $pdo->query('SELECT * FROM billing_charge_queue')->fetchAll(),
            'invoices'             => $pdo->query('SELECT * FROM invoices')->fetchAll(),
            'invoice_items'        => $pdo->query('SELECT * FROM invoice_items')->fetchAll(),
            'payments'             => $pdo->query('SELECT * FROM payments')->fetchAll(),
            'wards'                => $pdo->query('SELECT * FROM wards')->fetchAll(),
            'beds'                 => $pdo->query('SELECT * FROM beds')->fetchAll(),
            'admissions'           => $pdo->query('SELECT * FROM admissions')->fetchAll(),
            'ward_rounds'          => $pdo->query('SELECT * FROM ward_rounds')->fetchAll(),
            'activity_logs'        => $pdo->query('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 1000')->fetchAll(),
        ];

        $counts = [];
        foreach ($tables as $key => $rows) {
            $counts[$key] = count($rows);
        }

        Auth::logActivity($pdo, $user, 'CLINIC_BACKUP_EXPORTED', 'system', 'backup', 'Exported full clinic JSON backup snapshot');
        Http::json(200, [
            'exported_at'    => gmdate('c'),
            'schema_version' => 'medcore-hms-v2',
            'hospital_name'  => $settings['hospital_name'] ?? 'MedCore Private Clinic',
            'exported_by'    => $user['full_name'],
            'counts'         => $counts,
            'data'           => array_merge(['settings' => $settings], $tables),
        ]);
    }

    public static function createDepartment(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $body = Http::jsonBody();
        $name = Http::cleanString($body['name'] ?? '', 120);
        $code = strtoupper(Http::cleanString($body['code'] ?? '', 24));
        if ($name === '' || $code === '') {
            Http::error(400, 'Department name and code are required.');
        }

        $id = Http::uuid();
        $stmt = $pdo->prepare('INSERT INTO departments (id, name, code, location, description, is_active) VALUES (?, ?, ?, ?, ?, 1)');
        $stmt->execute([
            $id,
            $name,
            $code,
            Http::cleanString($body['location'] ?? '', 160),
            Http::cleanString($body['description'] ?? '', 500),
        ]);

        Auth::logActivity($pdo, $user, 'DEPARTMENT_CREATED', 'department', $id, "Added department {$name}");
        Http::json(201, ['department' => ['id' => $id, 'name' => $name, 'code' => $code]]);
    }

    public static function updateDepartment(PDO $pdo, string $deptId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $body = Http::jsonBody();
        $isActive = !empty($body['is_active']) ? 1 : 0;
        $stmt = $pdo->prepare('UPDATE departments SET is_active = ? WHERE id = ?');
        $stmt->execute([$isActive, $deptId]);
        Http::json(200, ['ok' => true]);
    }

    public static function updateSettings(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $body = Http::jsonBody();
        $existing = $pdo->query('SELECT * FROM system_settings WHERE id = 1 LIMIT 1')->fetch() ?: [];

        $logoDataUrl = array_key_exists('logo_data_url', $body)
            ? $body['logo_data_url']
            : ($existing['logo_data_url'] ?? null);

        if ($logoDataUrl !== null && $logoDataUrl !== '') {
            $rawLogo = trim((string) $logoDataUrl);
            if (!preg_match('/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+\/=]+$/', $rawLogo) || strlen($rawLogo) > 500000) {
                Http::error(400, 'Clinic logo must be a valid PNG, JPEG, or WEBP image under 350 KB (SVG/HTML is not permitted).');
            }
            $logoDataUrl = $rawLogo;
        } else {
            $logoDataUrl = null;
        }

        $hospitalName = Http::cleanString($body['hospital_name'] ?? ($existing['hospital_name'] ?? 'MedCore Private Clinic'), 180) ?: 'MedCore Private Clinic';
        $clinicAddress = array_key_exists('clinic_address', $body)
            ? Http::cleanString($body['clinic_address'] ?? '', 255)
            : (string) ($existing['clinic_address'] ?? '');
        $regNumber = array_key_exists('registration_number', $body)
            ? Http::cleanString($body['registration_number'] ?? '', 80)
            : (string) ($existing['registration_number'] ?? '');
        $currencySymbol = Http::cleanString($body['currency_symbol'] ?? ($existing['currency_symbol'] ?? '₦'), 12) ?: '₦';
        $currencyCode = strtoupper(Http::cleanString($body['currency_code'] ?? ($existing['currency_code'] ?? 'NGN'), 8) ?: 'NGN');
        $emergencyPhone = array_key_exists('emergency_phone', $body)
            ? Http::cleanString($body['emergency_phone'] ?? '', 40)
            : (string) ($existing['emergency_phone'] ?? '');
        $clinicHours = array_key_exists('clinic_hours', $body)
            ? Http::cleanString($body['clinic_hours'] ?? '', 160)
            : (string) ($existing['clinic_hours'] ?? '');
        $announcement = array_key_exists('announcement', $body)
            ? Http::cleanString($body['announcement'] ?? '', 1000)
            : (string) ($existing['announcement'] ?? '');

        $stmt = $pdo->prepare(
            'INSERT INTO system_settings (id, hospital_name, clinic_address, registration_number, currency_symbol, currency_code, logo_data_url, emergency_phone, clinic_hours, announcement)
             VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               hospital_name = VALUES(hospital_name),
               clinic_address = VALUES(clinic_address),
               registration_number = VALUES(registration_number),
               currency_symbol = VALUES(currency_symbol),
               currency_code = VALUES(currency_code),
               logo_data_url = VALUES(logo_data_url),
               emergency_phone = VALUES(emergency_phone),
               clinic_hours = VALUES(clinic_hours),
               announcement = VALUES(announcement)'
        );
        $stmt->execute([
            $hospitalName,
            $clinicAddress,
            $regNumber,
            $currencySymbol,
            $currencyCode,
            $logoDataUrl,
            $emergencyPhone,
            $clinicHours,
            $announcement,
        ]);

        $updated = $pdo->query('SELECT * FROM system_settings WHERE id = 1 LIMIT 1')->fetch();
        Auth::logActivity($pdo, $user, 'SETTINGS_UPDATED', 'system_settings', '1', 'Updated clinic branding, currency, and operational settings');
        Http::json(200, ['ok' => true, 'settings' => $updated]);
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function formatManagedPatient(array $row): array
    {
        return [
            'patient_id'              => $row['id'],
            'hospital_number'         => $row['hospital_number'],
            'full_name'               => $row['full_name'],
            'email'                   => $row['email'],
            'phone'                   => $row['phone'],
            'patient_category'        => $row['patient_category'],
            'member_id'               => $row['member_id'] ?? null,
            'clinic_unit'             => $row['clinic_unit'] ?? null,
            'is_active'               => (bool) ($row['is_active'] ?? 1),
            'gender'                  => $row['gender'],
            'date_of_birth'           => $row['date_of_birth'],
            'address'                 => $row['address'],
            'blood_group'             => $row['blood_group'],
            'genotype'                => $row['genotype'],
            'allergies'               => $row['allergies'],
            'emergency_contact_name'  => $row['emergency_contact_name'],
            'emergency_contact_phone' => $row['emergency_contact_phone'],
            'created_at'              => $row['created_at'],
        ];
    }

    public static function listOrGetPatient(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $patientId = Http::cleanString($_GET['patient_id'] ?? '', 36);
        if ($patientId !== '') {
            $stmt = $pdo->prepare('SELECT * FROM patients WHERE id = ? LIMIT 1');
            $stmt->execute([$patientId]);
            $row = $stmt->fetch();
            if (!$row) {
                Http::error(404, 'Patient file not found.');
            }

            $apptStmt = $pdo->prepare(
                'SELECT a.*, d.name AS department_name, du.full_name AS doctor_name
                 FROM appointments a
                 INNER JOIN departments d ON d.id = a.department_id
                 LEFT JOIN doctors doc ON doc.id = a.doctor_id
                 LEFT JOIN users du ON du.id = doc.user_id
                 WHERE a.patient_id = ?
                 ORDER BY a.appointment_date DESC, a.created_at DESC'
            );
            $apptStmt->execute([$patientId]);

            $vitalStmt = $pdo->prepare(
                'SELECT v.*, u.full_name AS recorded_by_name
                 FROM patient_vitals v
                 INNER JOIN users u ON u.id = v.recorded_by
                 WHERE v.patient_id = ?
                 ORDER BY v.recorded_at DESC'
            );
            $vitalStmt->execute([$patientId]);

            $consStmt = $pdo->prepare(
                'SELECT c.*, du.full_name AS doctor_name
                 FROM consultations c
                 INNER JOIN doctors doc ON doc.id = c.doctor_id
                 INNER JOIN users du ON du.id = doc.user_id
                 WHERE c.patient_id = ?
                 ORDER BY c.created_at DESC'
            );
            $consStmt->execute([$patientId]);

            $labStmt = $pdo->prepare(
                'SELECT lr.*, u.full_name AS requested_by_name,
                        res.id AS result_id, res.result_summary, res.reference_range, res.remarks, res.completed_at,
                        vu.full_name AS verified_by_name
                 FROM laboratory_requests lr
                 INNER JOIN users u ON u.id = lr.requested_by
                 LEFT JOIN laboratory_results res ON res.lab_request_id = lr.id
                 LEFT JOIN users vu ON vu.id = res.verified_by
                 WHERE lr.patient_id = ?
                 ORDER BY lr.created_at DESC'
            );
            $labStmt->execute([$patientId]);
            $labRows = array_map(static function (array $r): array {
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
            }, $labStmt->fetchAll());

            $rxStmt = $pdo->prepare(
                'SELECT rx.*, u.full_name AS prescribed_by_name
                 FROM prescriptions rx
                 INNER JOIN users u ON u.id = rx.prescribed_by
                 WHERE rx.patient_id = ?
                 ORDER BY rx.created_at DESC'
            );
            $rxStmt->execute([$patientId]);
            $rxRows = $rxStmt->fetchAll();
            $itemStmt = $pdo->prepare('SELECT * FROM prescription_items WHERE prescription_id = ?');
            foreach ($rxRows as &$rx) {
                $itemStmt->execute([$rx['id']]);
                $rx['items'] = $itemStmt->fetchAll();
            }

            Http::json(200, [
                'detail' => [
                    'patient'       => self::formatManagedPatient($row),
                    'appointments'  => $apptStmt->fetchAll(),
                    'vitals'        => $vitalStmt->fetchAll(),
                    'consultations' => $consStmt->fetchAll(),
                    'lab_requests'  => $labRows,
                    'prescriptions' => $rxRows,
                ],
            ]);
        }

        $search = strtolower(trim((string) ($_GET['search'] ?? '')));
        $category = trim((string) ($_GET['category'] ?? ''));
        $unit = trim((string) ($_GET['clinic_unit'] ?? ''));
        $status = strtolower(trim((string) ($_GET['status'] ?? 'all')));

        $allRows = $pdo->query('SELECT * FROM patients ORDER BY created_at DESC')->fetchAll();
        $activeCount = 0;
        $archivedCount = 0;
        $hmoCount = 0;
        $unitsMap = [];

        foreach ($allRows as $r) {
            if ((int) ($r['is_active'] ?? 1) === 1) {
                $activeCount++;
            } else {
                $archivedCount++;
            }
            if ($r['patient_category'] === 'Corporate / HMO' || !empty($r['member_id'])) {
                $hmoCount++;
            }
            if (!empty($r['clinic_unit'])) {
                $unitsMap[(string) $r['clinic_unit']] = true;
            }
        }

        $filtered = [];
        foreach ($allRows as $r) {
            $isActive = (int) ($r['is_active'] ?? 1) === 1;
            if ($status === 'active' && !$isActive) {
                continue;
            }
            if ($status === 'inactive' && $isActive) {
                continue;
            }
            if ($category !== '' && $category !== 'all' && $r['patient_category'] !== $category) {
                continue;
            }
            if ($unit !== '' && $unit !== 'all' && ($r['clinic_unit'] ?? '') !== $unit) {
                continue;
            }
            if ($search !== '') {
                $hay = strtolower(
                    ($r['full_name'] ?? '') . ' ' .
                    ($r['hospital_number'] ?? '') . ' ' .
                    ($r['email'] ?? '') . ' ' .
                    ($r['phone'] ?? '') . ' ' .
                    ($r['member_id'] ?? '') . ' ' .
                    ($r['clinic_unit'] ?? '')
                );
                if (!str_contains($hay, $search)) {
                    continue;
                }
            }
            $filtered[] = self::formatManagedPatient($r);
        }

        $clinicUnits = array_keys($unitsMap);
        sort($clinicUnits);

        Http::json(200, [
            'patients'     => $filtered,
            'categories'   => ['Outpatient', 'Corporate / HMO', 'Inpatient', 'Private / Family', 'Walk-in'],
            'clinic_units' => $clinicUnits,
            'stats'        => [
                'total_patients'    => count($allRows),
                'active_patients'   => $activeCount,
                'archived_patients' => $archivedCount,
                'hmo_patients'      => $hmoCount,
            ],
        ]);
    }

    public static function createOrBulkImportPatients(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $body = Http::jsonBody();
        $action = Http::cleanString($body['action'] ?? '', 32);

        if ($action === 'bulk_preview' || $action === 'bulk_import') {
            $rawRows = is_array($body['rows'] ?? null) ? $body['rows'] : [];
            if (count($rawRows) === 0) {
                Http::error(400, 'At least one patient row is required for bulk import.');
            }
            if (count($rawRows) > 500) {
                Http::error(400, 'Bulk import is limited to 500 rows per batch.');
            }

            $existingMembers = [];
            foreach ($pdo->query('SELECT member_id FROM patients WHERE member_id IS NOT NULL')->fetchAll() as $em) {
                $existingMembers[strtoupper((string) $em['member_id'])] = true;
            }
            $existingEmails = [];
            foreach ($pdo->query('SELECT email FROM patients WHERE email IS NOT NULL')->fetchAll() as $ee) {
                $existingEmails[strtolower((string) $ee['email'])] = true;
            }

            $seenMembers = [];
            $seenEmails = [];
            $preview = [];

            foreach ($rawRows as $idx => $row) {
                if (!is_array($row)) {
                    continue;
                }
                $rowNum = (int) ($row['row_number'] ?? ($idx + 2));
                $fullName = Http::cleanString($row['full_name'] ?? '', 160);
                $email = strtolower(Http::cleanString($row['email'] ?? '', 190));
                $phone = Http::cleanString($row['phone'] ?? '', 40);
                $category = ClinicalController::normalizeCategory($row['patient_category'] ?? 'Outpatient');
                $memberId = strtoupper(Http::cleanString($row['member_id'] ?? '', 80));
                $clinicUnit = Http::cleanString($row['clinic_unit'] ?? '', 140);
                $errors = [];

                if ($fullName === '') {
                    $errors[] = 'Full name is required';
                }
                if ($email !== '' && !Http::isValidEmail($email)) {
                    $errors[] = 'Invalid email format';
                }
                if ($memberId !== '') {
                    if (isset($existingMembers[$memberId])) {
                        $errors[] = 'HMO / Member ID already exists in clinic directory';
                    } elseif (isset($seenMembers[$memberId])) {
                        $errors[] = 'Duplicate HMO / Member ID inside file';
                    } else {
                        $seenMembers[$memberId] = true;
                    }
                }
                if ($email !== '') {
                    if (isset($existingEmails[$email])) {
                        $errors[] = 'Email already exists in clinic directory';
                    } elseif (isset($seenEmails[$email])) {
                        $errors[] = 'Duplicate email inside file';
                    } else {
                        $seenEmails[$email] = true;
                    }
                }

                $preview[] = [
                    'row_number'       => $rowNum,
                    'full_name'        => $fullName,
                    'email'            => $email,
                    'phone'            => $phone,
                    'patient_category' => $category,
                    'member_id'        => $memberId,
                    'clinic_unit'      => $clinicUnit,
                    'gender'           => Http::cleanString($row['gender'] ?? '', 24),
                    'date_of_birth'    => Http::cleanString($row['date_of_birth'] ?? '', 20),
                    'address'          => Http::cleanString($row['address'] ?? '', 255),
                    'blood_group'      => Http::cleanString($row['blood_group'] ?? 'Unknown', 12),
                    'genotype'         => Http::cleanString($row['genotype'] ?? 'Unknown', 12),
                    'allergies'        => Http::cleanString($row['allergies'] ?? '', 500),
                    'valid'            => count($errors) === 0,
                    'errors'           => $errors,
                ];
            }

            if ($action === 'bulk_preview') {
                $validCount = count(array_filter($preview, static fn (array $r): bool => $r['valid']));
                Http::json(200, [
                    'preview' => $preview,
                    'summary' => [
                        'total'   => count($preview),
                        'valid'   => $validCount,
                        'invalid' => count($preview) - $validCount,
                    ],
                ]);
            }

            $results = [];
            $imported = 0;
            $failed = 0;
            $insStmt = $pdo->prepare(
                'INSERT INTO patients (
                    id, hospital_number, full_name, email, phone, patient_category,
                    member_id, clinic_unit, gender, date_of_birth,
                    blood_group, genotype, allergies, address, is_active
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
            );

            foreach ($preview as $row) {
                if (!$row['valid']) {
                    $failed++;
                    $results[] = [
                        'row_number' => $row['row_number'],
                        'full_name'  => $row['full_name'],
                        'member_id'  => $row['member_id'],
                        'email'      => $row['email'],
                        'status'     => 'failed',
                        'message'    => implode('; ', $row['errors']),
                    ];
                    continue;
                }

                try {
                    $pid = Http::uuid();
                    $hno = Http::generateHospitalNumber($pdo);
                    $insStmt->execute([
                        $pid,
                        $hno,
                        $row['full_name'],
                        $row['email'] !== '' ? $row['email'] : null,
                        $row['phone'],
                        $row['patient_category'],
                        $row['member_id'] !== '' ? $row['member_id'] : null,
                        $row['clinic_unit'] !== '' ? $row['clinic_unit'] : null,
                        $row['gender'] !== '' ? $row['gender'] : null,
                        $row['date_of_birth'] !== '' ? $row['date_of_birth'] : null,
                        $row['blood_group'] ?: 'Unknown',
                        $row['genotype'] ?: 'Unknown',
                        $row['allergies'] !== '' ? $row['allergies'] : null,
                        $row['address'] !== '' ? $row['address'] : null,
                    ]);
                    $imported++;
                    $results[] = [
                        'row_number'      => $row['row_number'],
                        'full_name'       => $row['full_name'],
                        'member_id'       => $row['member_id'],
                        'email'           => $row['email'],
                        'status'          => 'success',
                        'hospital_number' => $hno,
                        'message'         => 'Imported successfully',
                    ];
                } catch (Throwable $e) {
                    $failed++;
                    $results[] = [
                        'row_number' => $row['row_number'],
                        'full_name'  => $row['full_name'],
                        'member_id'  => $row['member_id'],
                        'email'      => $row['email'],
                        'status'     => 'failed',
                        'message'    => 'Database constraint error while saving patient row.',
                    ];
                }
            }

            Auth::logActivity($pdo, $user, 'PATIENT_BULK_IMPORT', 'patient', null, "Imported {$imported} patients ({$failed} failed)");
            Http::json(200, [
                'results' => $results,
                'summary' => [
                    'total'    => count($preview),
                    'imported' => $imported,
                    'failed'   => $failed,
                ],
            ]);
        }

        // Single patient registration
        $fullName = Http::cleanString($body['full_name'] ?? '', 160);
        if ($fullName === '') {
            Http::error(400, 'Patient full name is required.');
        }
        $email = strtolower(Http::cleanString($body['email'] ?? '', 190));
        if ($email !== '' && !Http::isValidEmail($email)) {
            Http::error(400, 'Please enter a valid email address.');
        }
        $memberId = strtoupper(Http::cleanString($body['member_id'] ?? '', 80));

        if ($memberId !== '') {
            $dupM = $pdo->prepare('SELECT 1 FROM patients WHERE UPPER(member_id) = ? LIMIT 1');
            $dupM->execute([$memberId]);
            if ($dupM->fetchColumn()) {
                Http::error(409, 'A patient with this HMO / Member ID already exists.');
            }
        }
        if ($email !== '') {
            $dupE = $pdo->prepare('SELECT 1 FROM patients WHERE LOWER(email) = ? LIMIT 1');
            $dupE->execute([$email]);
            if ($dupE->fetchColumn()) {
                Http::error(409, 'A patient with this email address already exists.');
            }
        }

        $patientId = Http::uuid();
        $hospitalNumber = Http::generateHospitalNumber($pdo);
        $category = ClinicalController::normalizeCategory($body['patient_category'] ?? 'Outpatient');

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
            $email !== '' ? $email : null,
            Http::cleanString($body['phone'] ?? '', 40),
            $category,
            $memberId !== '' ? $memberId : null,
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
        $rowStmt = $pdo->prepare('SELECT * FROM patients WHERE id = ? LIMIT 1');
        $rowStmt->execute([$patientId]);
        Http::json(201, ['patient' => self::formatManagedPatient($rowStmt->fetch())]);
    }

    public static function updateManagedPatient(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $body = Http::jsonBody();
        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
        if ($patientId === '') {
            Http::error(400, 'patient_id is required.');
        }

        $stmt = $pdo->prepare('SELECT * FROM patients WHERE id = ? LIMIT 1');
        $stmt->execute([$patientId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Http::error(404, 'Patient file not found.');
        }

        $email = array_key_exists('email', $body) ? strtolower(Http::cleanString($body['email'], 190)) : (string) ($existing['email'] ?? '');
        if ($email !== '' && !Http::isValidEmail($email)) {
            Http::error(400, 'Please enter a valid email address.');
        }
        $memberId = array_key_exists('member_id', $body) ? strtoupper(Http::cleanString($body['member_id'], 80)) : (string) ($existing['member_id'] ?? '');

        if ($memberId !== '') {
            $dupM = $pdo->prepare('SELECT 1 FROM patients WHERE UPPER(member_id) = ? AND id <> ? LIMIT 1');
            $dupM->execute([$memberId, $patientId]);
            if ($dupM->fetchColumn()) {
                Http::error(409, 'Another patient already uses this HMO / Member ID.');
            }
        }
        if ($email !== '') {
            $dupE = $pdo->prepare('SELECT 1 FROM patients WHERE LOWER(email) = ? AND id <> ? LIMIT 1');
            $dupE->execute([$email, $patientId]);
            if ($dupE->fetchColumn()) {
                Http::error(409, 'Another patient already uses this email address.');
            }
        }

        $category = array_key_exists('patient_category', $body)
            ? ClinicalController::normalizeCategory($body['patient_category'])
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
            $email !== '' ? $email : null,
            Http::cleanString($body['phone'] ?? $existing['phone'], 40),
            $category,
            $memberId !== '' ? $memberId : null,
            array_key_exists('clinic_unit', $body) ? (Http::cleanString($body['clinic_unit'], 140) ?: null) : $existing['clinic_unit'],
            array_key_exists('gender', $body) ? (Http::cleanString($body['gender'], 24) ?: null) : $existing['gender'],
            array_key_exists('date_of_birth', $body) ? (Http::cleanString($body['date_of_birth'], 20) ?: null) : $existing['date_of_birth'],
            array_key_exists('address', $body) ? (Http::cleanString($body['address'], 255) ?: null) : $existing['address'],
            Http::cleanString($body['blood_group'] ?? $existing['blood_group'], 12),
            Http::cleanString($body['genotype'] ?? $existing['genotype'], 12),
            array_key_exists('allergies', $body) ? (Http::cleanString($body['allergies'], 500) ?: null) : $existing['allergies'],
            array_key_exists('emergency_contact_name', $body) ? (Http::cleanString($body['emergency_contact_name'], 140) ?: null) : $existing['emergency_contact_name'],
            array_key_exists('emergency_contact_phone', $body) ? (Http::cleanString($body['emergency_contact_phone'], 40) ?: null) : $existing['emergency_contact_phone'],
            $patientId,
        ]);

        Auth::logActivity($pdo, $user, 'PATIENT_UPDATED', 'patient', $patientId, 'Updated patient directory record');
        $refetch = $pdo->prepare('SELECT * FROM patients WHERE id = ? LIMIT 1');
        $refetch->execute([$patientId]);
        Http::json(200, ['patient' => self::formatManagedPatient($refetch->fetch())]);
    }

    public static function updateManagedPatientStatus(PDO $pdo, ?string $routePatientId = null): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['super_admin', 'admin']);

        $body = Http::jsonBody();
        $patientId = $routePatientId ?: Http::cleanString($body['patient_id'] ?? '', 36);
        if ($patientId === '') {
            Http::error(400, 'patient_id is required.');
        }

        $isActive = !empty($body['is_active']) ? 1 : 0;
        $stmt = $pdo->prepare('UPDATE patients SET is_active = ? WHERE id = ?');
        $stmt->execute([$isActive, $patientId]);
        if ($stmt->rowCount() === 0) {
            $exists = $pdo->prepare('SELECT 1 FROM patients WHERE id = ? LIMIT 1');
            $exists->execute([$patientId]);
            if (!$exists->fetchColumn()) {
                Http::error(404, 'Patient file not found.');
            }
        }

        Auth::logActivity($pdo, $user, $isActive ? 'PATIENT_RESTORED' : 'PATIENT_ARCHIVED', 'patient', $patientId, "Set active={$isActive}");
        Http::json(200, ['ok' => true, 'patient_id' => $patientId, 'is_active' => (bool) $isActive]);
    }
}

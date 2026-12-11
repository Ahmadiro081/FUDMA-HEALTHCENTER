<?php
declare(strict_types=1);

/**
 * Notifications, Administration overview, Staff/Department/Settings management,
 * Patient Account Directory management, and Commercial Demo Request lead capture.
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
        $stats = [
            'total_patients'        => (int) $pdo->query('SELECT COUNT(*) FROM patients')->fetchColumn(),
            'total_students'        => (int) $pdo->query('SELECT COUNT(*) FROM patients')->fetchColumn(),
            'active_students'       => (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'patient' AND is_active = 1")->fetchColumn(),
            'inactive_students'     => (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'patient' AND is_active = 0")->fetchColumn(),
            'total_staff'           => (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role <> 'patient'")->fetchColumn(),
            'total_appointments'    => (int) $pdo->query('SELECT COUNT(*) FROM appointments')->fetchColumn(),
            'todays_appointments'   => (int) $pdo->query("SELECT COUNT(*) FROM appointments WHERE appointment_date = '{$today}'")->fetchColumn(),
            'pending_labs'          => (int) $pdo->query("SELECT COUNT(*) FROM laboratory_requests WHERE status <> 'Completed'")->fetchColumn(),
            'pending_prescriptions' => (int) $pdo->query("SELECT COUNT(*) FROM prescriptions WHERE status IN ('Pending', 'Partially Dispensed')")->fetchColumn(),
            'low_stock_medications' => (int) $pdo->query('SELECT COUNT(*) FROM medications WHERE stock_quantity <= reorder_level')->fetchColumn(),
        ];

        $staffRows = $pdo->query(
            "SELECT u.id, u.full_name, u.email, u.phone, u.role, u.department_id, d.name AS department_name, u.is_active, u.created_at
             FROM users u
             LEFT JOIN departments d ON d.id = u.department_id
             WHERE u.role <> 'patient'
             ORDER BY u.created_at DESC"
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
            ? ['admin', 'doctor', 'nurse', 'lab', 'pharmacy']
            : ['doctor', 'nurse', 'lab', 'pharmacy'];

        if ($fullName === '' || !Http::isValidEmail($email) || strlen($password) < 8 || !in_array($role, $allowedRoles, true)) {
            Http::error(400, 'Valid full name, email, password (8+ chars), and permitted role are required.');
        }

        $check = $pdo->prepare('SELECT 1 FROM users WHERE email = ? LIMIT 1');
        $check->execute([$email]);
        if ($check->fetchColumn()) {
            Http::error(409, 'A user with this email already exists.');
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
        $bumpVersion = ($nextActive === 0) ? 1 : 0;

        $upd = $pdo->prepare('UPDATE users SET role = ?, is_active = ?, token_version = token_version + ? WHERE id = ?');
        $upd->execute([$nextRole, $nextActive, $bumpVersion, $staffId]);

        Auth::logActivity($pdo, $user, 'STAFF_UPDATED', 'user', $staffId, "Updated role={$nextRole}, active={$nextActive}");
        Http::json(200, ['ok' => true]);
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
        $stmt = $pdo->prepare(
            'INSERT INTO system_settings (id, hospital_name, emergency_phone, clinic_hours, announcement)
             VALUES (1, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               hospital_name = VALUES(hospital_name),
               emergency_phone = VALUES(emergency_phone),
               clinic_hours = VALUES(clinic_hours),
               announcement = VALUES(announcement)'
        );
        $stmt->execute([
            Http::cleanString($body['hospital_name'] ?? 'MedCore General Hospital', 180),
            Http::cleanString($body['emergency_phone'] ?? '', 40),
            Http::cleanString($body['clinic_hours'] ?? '', 160),
            Http::cleanString($body['announcement'] ?? '', 1000),
        ]);

        Auth::logActivity($pdo, $user, 'SETTINGS_UPDATED', 'system_settings', '1', 'Updated hospital settings');
        Http::json(200, ['ok' => true]);
    }

    public static function listManagedPatients(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['admin', 'super_admin']);

        $rows = $pdo->query(
            'SELECT p.*, u.is_active AS user_is_active
             FROM patients p
             LEFT JOIN users u ON u.id = p.user_id
             ORDER BY p.created_at DESC'
        )->fetchAll();

        $students = [];
        $activeCount = 0;
        $inactiveCount = 0;

        foreach ($rows as $r) {
            $isActive = $r['user_id'] ? ((int) $r['user_is_active'] === 1) : true;
            if ($isActive) {
                $activeCount++;
            } else {
                $inactiveCount++;
            }
            $students[] = [
                'patient_id'              => $r['id'],
                'user_id'                 => $r['user_id'],
                'full_name'               => $r['full_name'],
                'matric_number'           => $r['identifier_code'] ?? $r['hospital_number'],
                'email'                   => $r['email'],
                'phone'                   => $r['phone'],
                'department'              => $r['department_or_unit'] ?? $r['patient_category'],
                'hospital_number'         => $r['hospital_number'],
                'is_active'               => $isActive,
                'has_auth_account'        => !empty($r['user_id']),
                'gender'                  => $r['gender'],
                'date_of_birth'           => $r['date_of_birth'],
                'address'                 => $r['address'],
                'blood_group'             => $r['blood_group'],
                'genotype'                => $r['genotype'],
                'allergies'               => $r['allergies'],
                'emergency_contact_name'  => $r['emergency_contact_name'],
                'emergency_contact_phone' => $r['emergency_contact_phone'],
                'created_at'              => $r['created_at'],
            ];
        }

        Http::json(200, [
            'students' => $students,
            'stats'    => [
                'total_students'    => count($students),
                'active_students'   => $activeCount,
                'inactive_students' => $inactiveCount,
            ],
        ]);
    }

    public static function updateManagedPatientStatus(PDO $pdo, string $userId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['super_admin', 'admin']);

        $body = Http::jsonBody();
        $isActive = !empty($body['is_active']) ? 1 : 0;
        $bump = $isActive === 0 ? 1 : 0;

        $stmt = $pdo->prepare("UPDATE users SET is_active = ?, token_version = token_version + ? WHERE id = ? AND role = 'patient'");
        $stmt->execute([$isActive, $bump, $userId]);

        Auth::logActivity($pdo, $user, $isActive ? 'PATIENT_ACTIVATED' : 'PATIENT_DEACTIVATED', 'user', $userId, "Set active={$isActive}");
        Http::json(200, ['ok' => true, 'is_active' => (bool) $isActive]);
    }

    /**
     * Public commercial landing page demo/quote request capture.
     */
    public static function submitDemoRequest(PDO $pdo): void
    {
        $body = Http::jsonBody();
        $facility = Http::cleanString($body['facility_name'] ?? '', 180);
        $contact = Http::cleanString($body['contact_name'] ?? '', 140);
        $email = strtolower(Http::cleanString($body['email'] ?? '', 190));
        $phone = Http::cleanString($body['phone'] ?? '', 40);

        if ($facility === '' || $contact === '' || !Http::isValidEmail($email) || $phone === '') {
            Http::error(400, 'Facility name, contact name, valid email, and phone number are required.');
        }

        $id = Http::uuid();
        $stmt = $pdo->prepare(
            'INSERT INTO demo_requests (id, facility_name, contact_name, email, phone, plan_tier, deployment_mode, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $id,
            $facility,
            $contact,
            $email,
            $phone,
            Http::cleanString($body['plan_tier'] ?? 'General Hospital', 60),
            Http::cleanString($body['deployment_mode'] ?? 'On-Premise LAN (PHP + MySQL)', 60),
            Http::cleanString($body['notes'] ?? '', 1500) ?: null,
        ]);

        Http::json(201, [
            'ok'         => true,
            'request_id' => $id,
            'message'    => 'Your deployment consultation request has been logged. Our hospital implementation team will contact you shortly.',
        ]);
    }
}

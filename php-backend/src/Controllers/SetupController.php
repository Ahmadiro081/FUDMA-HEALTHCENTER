<?php
declare(strict_types=1);

/**
 * Browser-Based First-Time Clinic Setup Wizard Controller (Plain PHP PDO + MySQL).
 * Automatically locks itself permanently once a Clinic Super Administrator exists.
 */
final class SetupController
{
    public static function status(PDO $pdo): void
    {
        $superCount = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'super_admin' AND is_active = 1")->fetchColumn();
        $deptCount = (int) $pdo->query('SELECT COUNT(*) FROM departments')->fetchColumn();
        $settings = $pdo->query('SELECT hospital_name FROM system_settings WHERE id = 1 LIMIT 1')->fetch();

        Http::json(200, [
            'needs_setup'            => $superCount === 0,
            'database_connected'     => true,
            'engine'                 => 'Plain PHP ' . PHP_VERSION . ' (PDO) + MySQL',
            'hospital_name'          => $settings['hospital_name'] ?? 'MedCore Private Clinic',
            'super_admin_configured' => $superCount > 0,
            'departments_count'      => $deptCount,
        ]);
    }

    public static function initialize(PDO $pdo): void
    {
        $body = Http::jsonBody();
        $hospitalName = Http::cleanString($body['hospital_name'] ?? '', 180);
        $emergencyPhone = Http::cleanString($body['emergency_phone'] ?? '+234 800 555 0199', 40);
        $clinicHours = Http::cleanString($body['clinic_hours'] ?? 'Mon - Sun: 08:00 - 20:00 (24/7 Urgent Care)', 160);
        $fullName = Http::cleanString($body['full_name'] ?? '', 160);
        $email = strtolower(Http::cleanString($body['email'] ?? '', 190));
        $username = strtoupper(Http::cleanString($body['username'] ?? 'HMS-ADMIN-01', 80));
        $phone = Http::cleanString($body['phone'] ?? '', 40);
        $password = (string) ($body['password'] ?? '');

        if ($hospitalName === '' || $fullName === '' || !Http::isValidEmail($email) || strlen($password) < 10) {
            Http::error(400, 'Clinic name, Super Admin full name, valid email, and password (minimum 10 characters) are required.');
        }

        $pdo->beginTransaction();
        try {
            $exists = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'super_admin' FOR UPDATE")->fetchColumn();
            if ($exists > 0) {
                $pdo->rollBack();
                Http::error(409, 'Initial clinic setup is already completed and permanently locked.');
            }

            $userId = Http::uuid();
            $uStmt = $pdo->prepare(
                'INSERT INTO users (id, full_name, email, username, password_hash, phone, role, is_active, token_version)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)'
            );
            $uStmt->execute([
                $userId,
                $fullName,
                $email,
                $username,
                password_hash($password, PASSWORD_DEFAULT),
                $phone,
                'super_admin',
            ]);

            $sStmt = $pdo->prepare(
                'INSERT INTO system_settings (id, hospital_name, emergency_phone, clinic_hours, announcement)
                 VALUES (1, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   hospital_name = VALUES(hospital_name),
                   emergency_phone = VALUES(emergency_phone),
                   clinic_hours = VALUES(clinic_hours)'
            );
            $sStmt->execute([
                $hospitalName,
                $emergencyPhone,
                $clinicHours,
                'Clinic installation initialized successfully.',
            ]);

            $uFetch = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
            $uFetch->execute([$userId]);
            $user = $uFetch->fetch();

            $settingsRow = $pdo->query('SELECT * FROM system_settings WHERE id = 1 LIMIT 1')->fetch();

            Auth::logActivity($pdo, $user, 'SUPER_ADMIN_INITIALIZED', 'system_settings', '1', "Completed first-time setup for {$hospitalName}");
            $pdo->commit();

            Http::json(201, [
                'token'    => Auth::issueToken($userId, 1),
                'user'     => Auth::buildUserPayload($pdo, $user),
                'settings' => $settingsRow,
            ]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Unable to complete initial clinic setup.');
        }
    }
}

<?php
declare(strict_types=1);

/**
 * Single-Clinic Staff & Administrator Authentication Controller.
 * Public patient portal signup is intentionally disabled: patients are
 * clinical records managed internally by clinic staff and administration.
 */
final class AuthController
{
    private const STAFF_ROLES = ['super_admin', 'admin', 'doctor', 'nurse', 'lab', 'pharmacy', 'billing'];

    public static function login(PDO $pdo, bool $adminOnly = false): void
    {
        $body = Http::jsonBody();
        $identifier = trim((string) ($body['email'] ?? $body['identifier'] ?? $body['username'] ?? ''));
        $password = (string) ($body['password'] ?? '');

        if ($identifier === '' || $password === '') {
            Http::error(400, 'Staff email (or username) and password are required.');
        }

        $stmt = $pdo->prepare(
            'SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR UPPER(username) = UPPER(?) LIMIT 1'
        );
        $stmt->execute([$identifier, $identifier]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($password, (string) $user['password_hash'])) {
            Http::error(401, 'Invalid staff credentials.');
        }

        if ((int) $user['is_active'] !== 1) {
            Http::error(403, 'This staff account has been deactivated by the Clinic Administrator.');
        }

        if (!in_array((string) $user['role'], self::STAFF_ROLES, true)) {
            Http::error(403, 'Access is restricted to clinic administrators and staff.');
        }

        if ($adminOnly && !in_array((string) $user['role'], ['admin', 'super_admin'], true)) {
            Http::error(403, 'Clinic Administrator privileges are required.');
        }

        $token = Auth::issueToken((string) $user['id'], (int) $user['token_version']);
        Auth::logActivity(
            $pdo,
            $user,
            $adminOnly ? 'ADMIN_LOGIN' : 'STAFF_LOGIN',
            'user',
            (string) $user['id'],
            'Authenticated via Plain PHP PDO API'
        );

        Http::json(200, [
            'token' => $token,
            'user'  => Auth::buildUserPayload($pdo, $user),
        ]);
    }

    public static function me(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        if (!in_array((string) $user['role'], self::STAFF_ROLES, true)) {
            Http::error(403, 'Access is restricted to clinic administrators and staff.');
        }
        Http::json(200, ['user' => Auth::buildUserPayload($pdo, $user)]);
    }

    public static function logout(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $stmt = $pdo->prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?');
        $stmt->execute([$user['id']]);
        Http::json(200, ['ok' => true]);
    }

    public static function changePassword(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        $body = Http::jsonBody();
        $currentPassword = (string) ($body['current_password'] ?? '');
        $newPassword = (string) ($body['new_password'] ?? '');

        if ($currentPassword === '' || $newPassword === '') {
            Http::error(400, 'Current password and new password are required.');
        }
        if (strlen($newPassword) < 8) {
            Http::error(400, 'New password must be at least 8 characters long.');
        }
        if ($newPassword === $currentPassword) {
            Http::error(400, 'New password must differ from your current password.');
        }

        $fetch = $pdo->prepare('SELECT password_hash, token_version FROM users WHERE id = ? LIMIT 1');
        $fetch->execute([$user['id']]);
        $row = $fetch->fetch();
        if (!$row || !password_verify($currentPassword, (string) $row['password_hash'])) {
            Http::error(401, 'Current password is incorrect.');
        }

        $nextVersion = ((int) ($row['token_version'] ?? 1)) + 1;
        $upd = $pdo->prepare('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?');
        $upd->execute([password_hash($newPassword, PASSWORD_DEFAULT), $nextVersion, $user['id']]);

        Auth::logActivity($pdo, $user, 'PASSWORD_CHANGED', 'user', (string) $user['id'], 'Updated own account password and rotated session token');
        Http::json(200, [
            'ok'    => true,
            'token' => Auth::issueToken((string) $user['id'], $nextVersion),
        ]);
    }

    /**
     * One-time Clinic Super Administrator setup when zero super_admin accounts exist.
     */
    public static function bootstrapAdmin(PDO $pdo): void
    {
        $exists = $pdo->query("SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin'")->fetch();
        if ((int) ($exists['cnt'] ?? 0) > 0) {
            Http::error(409, 'A Clinic Super Administrator account is already configured.');
        }

        $body = Http::jsonBody();
        $fullName = Http::cleanString($body['full_name'] ?? '', 160);
        $email = strtolower(Http::cleanString($body['email'] ?? '', 190));
        $username = strtoupper(Http::cleanString($body['username'] ?? 'ADMIN-001', 80));
        $password = (string) ($body['password'] ?? '');

        if ($fullName === '' || !Http::isValidEmail($email) || strlen($password) < 10) {
            Http::error(400, 'Full name, valid email, and password (minimum 10 characters) are required.');
        }

        $userId = Http::uuid();
        $stmt = $pdo->prepare(
            'INSERT INTO users (id, full_name, email, username, password_hash, phone, role, is_active, token_version)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)'
        );
        $stmt->execute([
            $userId,
            $fullName,
            $email,
            $username,
            password_hash($password, PASSWORD_DEFAULT),
            Http::cleanString($body['phone'] ?? '', 40),
            'super_admin',
        ]);

        $fetch = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $fetch->execute([$userId]);
        $user = $fetch->fetch();

        Auth::logActivity($pdo, $user, 'SUPER_ADMIN_BOOTSTRAP', 'user', $userId, 'Initial Clinic Super Admin created');
        Http::json(201, [
            'token' => Auth::issueToken($userId, 1),
            'user'  => Auth::buildUserPayload($pdo, $user),
        ]);
    }
}

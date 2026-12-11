<?php
declare(strict_types=1);

/**
 * Stateless HMAC-SHA256 Bearer token authentication with live MySQL account verification.
 * Every protected request validates signature, expiration, token_version, and is_active.
 */
final class Auth
{
    private static function secret(): string
    {
        $secret = Env::get('APP_SECRET');
        if ($secret === null || strlen($secret) < 32) {
            Http::error(500, 'Server APP_SECRET is not configured (minimum 32 characters required).');
        }
        return $secret;
    }

    private static function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $data): string
    {
        $remainder = strlen($data) % 4;
        if ($remainder > 0) {
            $data .= str_repeat('=', 4 - $remainder);
        }
        $decoded = base64_decode(strtr($data, '-_', '+/'), true);
        return $decoded === false ? '' : $decoded;
    }

    public static function issueToken(string $userId, int $tokenVersion): string
    {
        $ttl = max(900, (int) (Env::get('AUTH_TOKEN_TTL', '43200')));
        $payload = json_encode([
            'sub' => $userId,
            'ver' => $tokenVersion,
            'iat' => time(),
            'exp' => time() + $ttl,
        ], JSON_UNESCAPED_SLASHES);

        $encoded = self::base64UrlEncode((string) $payload);
        $sig = hash_hmac('sha256', $encoded, self::secret(), true);
        return $encoded . '.' . self::base64UrlEncode($sig);
    }

    private static function extractBearerToken(): ?string
    {
        $header = $_SERVER['HTTP_AUTHORIZATION']
            ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
            ?? '';

        if ($header === '' && function_exists('apache_request_headers')) {
            $headers = apache_request_headers();
            $header = $headers['Authorization'] ?? $headers['authorization'] ?? '';
        }

        if (preg_match('/^Bearer\s+(.+)$/i', trim((string) $header), $matches)) {
            return trim($matches[1]);
        }

        return null;
    }

    /**
     * @return array<string, mixed>
     */
    public static function requireAuth(PDO $pdo): array
    {
        $token = self::extractBearerToken();
        if ($token === null || !str_contains($token, '.')) {
            Http::error(401, 'Authentication required.');
        }

        [$encoded, $signatureB64] = explode('.', $token, 2);
        $expectedSig = self::base64UrlEncode(hash_hmac('sha256', $encoded, self::secret(), true));
        if (!hash_equals($expectedSig, $signatureB64)) {
            Http::error(401, 'Invalid authentication token.');
        }

        $payload = json_decode(self::base64UrlDecode($encoded), true);
        if (!is_array($payload) || empty($payload['sub']) || empty($payload['exp'])) {
            Http::error(401, 'Malformed authentication token.');
        }

        if ((int) $payload['exp'] < time()) {
            Http::error(401, 'Session expired. Please sign in again.');
        }

        $stmt = $pdo->prepare(
            'SELECT id, full_name, email, username, phone, role, department_id, gender, date_of_birth, address, is_active, token_version, created_at
             FROM users
             WHERE id = ?
             LIMIT 1'
        );
        $stmt->execute([(string) $payload['sub']]);
        $user = $stmt->fetch();

        if (!$user) {
            Http::error(401, 'Account no longer exists.');
        }

        if ((int) $user['is_active'] !== 1) {
            Http::error(403, 'Your account has been deactivated. Contact hospital administration.');
        }

        if ((int) $user['token_version'] !== (int) ($payload['ver'] ?? 0)) {
            Http::error(401, 'Session has been revoked. Please sign in again.');
        }

        return $user;
    }

    /**
     * @param array<string, mixed> $user
     * @param list<string> $allowedRoles
     */
    public static function requireRole(array $user, array $allowedRoles): void
    {
        if (!in_array((string) $user['role'], $allowedRoles, true)) {
            Http::error(403, 'You do not have permission to perform this action.');
        }
    }

    /**
     * @param array<string, mixed> $user
     * @return array<string, mixed>
     */
    public static function buildUserPayload(PDO $pdo, array $user): array
    {
        $patient = null;
        if ($user['role'] === 'patient') {
            $stmt = $pdo->prepare('SELECT * FROM patients WHERE user_id = ? LIMIT 1');
            $stmt->execute([$user['id']]);
            $row = $stmt->fetch();
            if ($row) {
                $patient = self::formatPatient($row);
            }
        }

        $doctor = null;
        if ($user['role'] === 'doctor') {
            $stmt = $pdo->prepare('SELECT * FROM doctors WHERE user_id = ? LIMIT 1');
            $stmt->execute([$user['id']]);
            $doc = $stmt->fetch();
            if ($doc) {
                $doc['is_available'] = (bool) $doc['is_available'];
                $doctor = $doc;
            }
        }

        $deptName = null;
        if (!empty($user['department_id'])) {
            $dStmt = $pdo->prepare('SELECT name FROM departments WHERE id = ? LIMIT 1');
            $dStmt->execute([$user['department_id']]);
            $deptName = $dStmt->fetchColumn() ?: null;
        }

        return [
            'id'              => $user['id'],
            'full_name'       => $user['full_name'],
            'email'           => $user['email'],
            'username'        => $user['username'] ?? null,
            'phone'           => $user['phone'],
            'role'            => $user['role'],
            'department_id'   => $user['department_id'],
            'department_name' => $deptName,
            'gender'          => $user['gender'],
            'date_of_birth'   => $user['date_of_birth'],
            'address'         => $user['address'],
            'is_active'       => (bool) $user['is_active'],
            'created_at'      => $user['created_at'],
            'patient'         => $patient,
            'doctor'          => $doctor,
        ];
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public static function formatPatient(array $row): array
    {
        return [
            'id'                      => $row['id'],
            'user_id'                 => $row['user_id'],
            'hospital_number'         => $row['hospital_number'],
            'full_name'               => $row['full_name'],
            'email'                   => $row['email'],
            'phone'                   => $row['phone'],
            'patient_type'            => $row['patient_category'],
            'matric_or_staff_id'      => $row['identifier_code'],
            'department_or_faculty'   => $row['department_or_unit'],
            'gender'                  => $row['gender'],
            'date_of_birth'           => $row['date_of_birth'],
            'blood_group'             => $row['blood_group'],
            'genotype'                => $row['genotype'],
            'allergies'               => $row['allergies'],
            'emergency_contact_name'  => $row['emergency_contact_name'],
            'emergency_contact_phone' => $row['emergency_contact_phone'],
            'address'                 => $row['address'],
            'created_at'              => $row['created_at'],
        ];
    }

    public static function logActivity(
        PDO $pdo,
        ?array $actor,
        string $action,
        string $entityType,
        ?string $entityId,
        string $details
    ): void {
        $stmt = $pdo->prepare(
            'INSERT INTO activity_logs (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            Http::uuid(),
            $actor['id'] ?? null,
            $actor['full_name'] ?? 'System',
            $actor['role'] ?? 'system',
            $action,
            $entityType,
            $entityId,
            $details,
        ]);
    }

    public static function pushNotification(
        PDO $pdo,
        string $userId,
        string $title,
        string $message,
        string $type = 'info'
    ): void {
        $stmt = $pdo->prepare(
            'INSERT INTO notifications (id, user_id, title, message, type) VALUES (?, ?, ?, ?, ?)'
        );
        $stmt->execute([Http::uuid(), $userId, $title, $message, $type]);
    }
}

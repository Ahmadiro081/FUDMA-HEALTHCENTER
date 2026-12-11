<?php
declare(strict_types=1);

/**
 * HTTP request/response utilities, CORS allowlist enforcement, and UUID generation.
 */
final class Http
{
    public static function applySecurityAndCorsHeaders(): void
    {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header('Cache-Control: no-store');

        $allowedOrigin = Env::get('CORS_ALLOWED_ORIGIN');
        $requestOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';

        if ($allowedOrigin !== null && $requestOrigin !== '') {
            $allowedList = array_map('trim', explode(',', $allowedOrigin));
            if (in_array($requestOrigin, $allowedList, true)) {
                header('Access-Control-Allow-Origin: ' . $requestOrigin);
                header('Vary: Origin');
                header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
                header('Access-Control-Allow-Headers: Content-Type, Authorization');
                header('Access-Control-Max-Age: 86400');
            }
        }

        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }

    /**
     * @return array<string, mixed>
     */
    public static function jsonBody(): array
    {
        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            self::error(400, 'Invalid JSON request payload.');
        }
        return $decoded;
    }

    /**
     * @param array<string, mixed> $payload
     */
    public static function json(int $status, array $payload): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function error(int $status, string $message): never
    {
        self::json($status, ['error' => $message]);
    }

    public static function uuid(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }

    public static function cleanString(mixed $value, int $maxLength = 255): string
    {
        $str = trim((string) ($value ?? ''));
        if (mb_strlen($str) > $maxLength) {
            $str = mb_substr($str, 0, $maxLength);
        }
        return $str;
    }

    public static function isValidEmail(string $email): bool
    {
        return $email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
    }

    public static function generateHospitalNumber(PDO $pdo): string
    {
        $year = date('Y');
        $stmt = $pdo->query('SELECT COUNT(*) AS cnt FROM patients');
        $count = (int) ($stmt->fetch()['cnt'] ?? 0);
        for ($offset = 1; $offset <= 50; $offset++) {
            $candidate = sprintf('HMS-%s-%04d', $year, $count + $offset);
            $check = $pdo->prepare('SELECT 1 FROM patients WHERE hospital_number = ? LIMIT 1');
            $check->execute([$candidate]);
            if (!$check->fetchColumn()) {
                return $candidate;
            }
        }
        return sprintf('HMS-%s-%s', $year, strtoupper(bin2hex(random_bytes(3))));
    }
}

#!/usr/bin/env php
<?php
declare(strict_types=1);

/**
 * MedCore Clinic HMS — Installation & Environment Verification CLI
 *
 * Usage:
 *   php php-backend/bin/verify-install.php
 *
 * Verifies PHP version, required extensions, .env configuration, APP_SECRET
 * strength, live MySQL (PDO) connectivity, all 25 InnoDB schema tables, and
 * whether the initial Super Admin clinic setup has been completed.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("This verification script must be executed from the command line (CLI).\n");
}

$rootDir = dirname(__DIR__);
$checks = [];
$hasFailures = false;

$record = static function (string $label, bool $ok, string $detail, bool $warnOnly = false) use (&$checks, &$hasFailures): void {
    $status = $ok ? 'PASS' : ($warnOnly ? 'WARN' : 'FAIL');
    if (!$ok && !$warnOnly) {
        $hasFailures = true;
    }
    $checks[] = ['status' => $status, 'label' => $label, 'detail' => $detail];
};

// 1. PHP Version Check
$phpOk = version_compare(PHP_VERSION, '8.1.0', '>=');
$record('PHP Version (>= 8.1)', $phpOk, 'Detected PHP ' . PHP_VERSION);

// 2. Required PHP Extensions
foreach (['pdo', 'pdo_mysql', 'json', 'mbstring', 'openssl'] as $ext) {
    $loaded = extension_loaded($ext);
    $record("PHP Extension: {$ext}", $loaded, $loaded ? 'Loaded' : "Missing extension '{$ext}'");
}

// 3. .env File & APP_SECRET Strength
$envPath = $rootDir . '/.env';
$envExists = is_file($envPath);
$record('Configuration file (.env)', $envExists, $envExists ? $envPath : 'Missing — copy php-backend/.env.example to php-backend/.env');

require_once $rootDir . '/config/env.php';
if ($envExists) {
    Env::load($envPath);
}

$appSecret = (string) Env::get('APP_SECRET', '');
$weakSecrets = ['', 'change-this-to-a-64-char-random-hex-secret-before-deploying', 'secret', 'changeme'];
$secretOk = strlen($appSecret) >= 32 && !in_array(strtolower($appSecret), $weakSecrets, true);
$record(
    'APP_SECRET strength (>= 32 chars)',
    $secretOk,
    $secretOk ? 'Configured (' . strlen($appSecret) . ' chars)' : 'Set a strong random 64-character hex string in .env'
);

// 4. Live MySQL PDO Connection
require_once $rootDir . '/config/database.php';
$pdo = null;
try {
    $pdo = Database::connection();
    $version = (string) $pdo->query('SELECT VERSION()')->fetchColumn();
    $record('MySQL PDO Connection', true, 'Connected to MySQL ' . $version);
} catch (Throwable $e) {
    $record('MySQL PDO Connection', false, $e->getMessage());
}

// 5. Required InnoDB Schema Tables (All 25 MedCore Tables)
$requiredTables = [
    'departments',
    'users',
    'patients',
    'doctors',
    'appointments',
    'patient_vitals',
    'consultations',
    'laboratory_requests',
    'laboratory_results',
    'medications',
    'prescriptions',
    'prescription_items',
    'pharmacy_dispensing',
    'notifications',
    'activity_logs',
    'system_settings',
    'invoices',
    'invoice_items',
    'payments',
    'service_tariffs',
    'billing_charge_queue',
    'wards',
    'beds',
    'admissions',
    'ward_rounds',
    'pharmacy_stock_adjustments',
];

if ($pdo instanceof PDO) {
    $existingTables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
    $missingTables = array_values(array_diff($requiredTables, $existingTables));
    $record(
        'Database Schema Tables (26 required)',
        count($missingTables) === 0,
        count($missingTables) === 0
            ? 'All 26 tables present'
            : 'Missing tables: ' . implode(', ', $missingTables) . ' — import database/schema.sql'
    );

    if (!in_array('system_settings', $missingTables, true)) {
        $cols = $pdo->query('SHOW COLUMNS FROM system_settings')->fetchAll(PDO::FETCH_COLUMN);
        $brandingCols = ['clinic_address', 'registration_number', 'currency_symbol', 'currency_code', 'logo_data_url'];
        $missingCols = array_values(array_diff($brandingCols, $cols));
        $record(
            'Branding & Currency Columns (system_settings)',
            count($missingCols) === 0,
            count($missingCols) === 0
                ? 'Logo, address, license & currency columns ready'
                : 'Missing columns: ' . implode(', ', $missingCols)
        );
    }

    if (!in_array('departments', $missingTables, true)) {
        $deptCount = (int) $pdo->query('SELECT COUNT(*) FROM departments')->fetchColumn();
        $record(
            'Reference Seed Data (departments)',
            $deptCount > 0,
            $deptCount > 0 ? "{$deptCount} clinical departments seeded" : 'No departments found — import database/seed.sql',
            true
        );
    }

    if (!in_array('users', $missingTables, true)) {
        $superAdmins = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'super_admin'")->fetchColumn();
        $record(
            'Clinic Super Admin Setup Status',
            $superAdmins > 0,
            $superAdmins > 0
                ? "{$superAdmins} Super Admin account(s) active"
                : 'Ready for first-time browser setup — open /setup to create your Clinic Owner account',
            true
        );
    }
}

// Print Formatted Diagnostic Summary
echo "\n";
echo "========================================================================\n";
echo " MedCore Clinic HMS — PHP (PDO) + MySQL Installation Verification\n";
echo "========================================================================\n";
foreach ($checks as $c) {
    $badge = str_pad('[' . $c['status'] . ']', 7);
    $label = str_pad($c['label'], 46);
    echo "{$badge} {$label} {$c['detail']}\n";
}
echo "========================================================================\n";

if ($hasFailures) {
    echo "RESULT: FAILED — Resolve the [FAIL] items above before launching.\n\n";
    exit(1);
}

echo "RESULT: READY — Your MedCore Clinic PHP + MySQL server is properly configured.\n\n";
exit(0);

<?php
declare(strict_types=1);

/**
 * MedCore HMS — Plain PHP (PDO) + MySQL Front Controller
 * Single entry point routing /api/* endpoints identically to the React SPA contract.
 */

require_once __DIR__ . '/../config/env.php';
Env::load(__DIR__ . '/../.env');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../src/Http.php';
require_once __DIR__ . '/../src/Auth.php';
require_once __DIR__ . '/../src/Controllers/AuthController.php';
require_once __DIR__ . '/../src/Controllers/ClinicalController.php';
require_once __DIR__ . '/../src/Controllers/DiagnosticsPharmacyController.php';
require_once __DIR__ . '/../src/Controllers/BillingController.php';
require_once __DIR__ . '/../src/Controllers/WardController.php';
require_once __DIR__ . '/../src/Controllers/SetupController.php';
require_once __DIR__ . '/../src/Controllers/AdminController.php';

Http::applySecurityAndCorsHeaders();

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$rawUri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$path = rtrim($rawUri, '/') ?: '/';

// Strip optional base prefix if hosted inside a subdirectory (e.g. /php-backend/public/api/...)
if (($apiPos = strpos($path, '/api/')) !== false) {
    $path = substr($path, $apiPos);
}

try {
    if ($method === 'GET' && $path === '/api/health') {
        $pdo = Database::connection();
        $pdo->query('SELECT 1');
        Http::json(200, [
            'status'   => 'ok',
            'engine'   => 'Plain PHP PDO + MySQL',
            'php'      => PHP_VERSION,
        ]);
    }

    $pdo = Database::connection();

    // --- First-Time Clinic Setup Wizard ---
    if ($method === 'GET' && $path === '/api/setup/status') {
        SetupController::status($pdo);
    }
    if ($method === 'POST' && $path === '/api/setup/initialize') {
        SetupController::initialize($pdo);
    }

    // --- Single-Clinic Staff & Admin Auth ---
    if ($method === 'POST' && $path === '/api/auth/login') {
        AuthController::login($pdo, false);
    }
    if ($method === 'POST' && $path === '/api/auth/admin-login') {
        AuthController::login($pdo, true);
    }
    if ($method === 'POST' && $path === '/api/auth/bootstrap-admin') {
        AuthController::bootstrapAdmin($pdo);
    }
    if ($method === 'GET' && $path === '/api/auth/me') {
        AuthController::me($pdo);
    }
    if ($method === 'POST' && $path === '/api/auth/logout') {
        AuthController::logout($pdo);
    }
    if ($method === 'POST' && $path === '/api/auth/change-password') {
        AuthController::changePassword($pdo);
    }

    // --- Reference Data ---
    if ($method === 'GET' && $path === '/api/departments') {
        ClinicalController::listDepartments($pdo);
    }
    if ($method === 'GET' && $path === '/api/doctors') {
        ClinicalController::listDoctors($pdo);
    }
    if ($method === 'GET' && $path === '/api/settings/public') {
        ClinicalController::publicSettings($pdo);
    }

    // --- Patients ---
    if ($method === 'GET' && $path === '/api/patients') {
        ClinicalController::listPatients($pdo);
    }
    if ($method === 'POST' && $path === '/api/patients/walk-in') {
        ClinicalController::createWalkInPatient($pdo);
    }
    if ($method === 'GET' && preg_match('#^/api/patients/([^/]+)/folder$#', $path, $m)) {
        ClinicalController::patientFolder($pdo, $m[1]);
    }
    if ($method === 'PATCH' && preg_match('#^/api/patients/([^/]+)$#', $path, $m)) {
        ClinicalController::updatePatient($pdo, $m[1]);
    }

    // --- Appointments & Queue ---
    if ($method === 'GET' && $path === '/api/appointments') {
        ClinicalController::listAppointments($pdo);
    }
    if ($method === 'POST' && $path === '/api/appointments') {
        ClinicalController::createAppointment($pdo);
    }
    if ($method === 'PATCH' && preg_match('#^/api/appointments/([^/]+)$#', $path, $m)) {
        ClinicalController::updateAppointment($pdo, $m[1]);
    }

    // --- Nursing Vitals & Doctor Consultations ---
    if ($method === 'GET' && $path === '/api/vitals') {
        ClinicalController::listVitals($pdo);
    }
    if ($method === 'POST' && $path === '/api/vitals') {
        ClinicalController::recordVitals($pdo);
    }
    if ($method === 'GET' && $path === '/api/consultations') {
        ClinicalController::listConsultations($pdo);
    }
    if ($method === 'POST' && $path === '/api/consultations') {
        ClinicalController::saveConsultation($pdo);
    }

    // --- Laboratory ---
    if ($method === 'GET' && ($path === '/api/lab-requests' || $path === '/api/laboratory/requests')) {
        DiagnosticsPharmacyController::listLabRequests($pdo);
    }
    if ($method === 'POST' && ($path === '/api/lab-requests' || $path === '/api/laboratory/requests')) {
        DiagnosticsPharmacyController::createLabRequest($pdo);
    }
    if ($method === 'PATCH' && preg_match('#^/api/(?:lab-requests|laboratory/requests)/([^/]+)$#', $path, $m)) {
        DiagnosticsPharmacyController::updateLabRequest($pdo, $m[1]);
    }

    // --- Pharmacy ---
    if ($method === 'GET' && ($path === '/api/medications' || $path === '/api/pharmacy/medications')) {
        DiagnosticsPharmacyController::listMedications($pdo);
    }
    if ($method === 'POST' && ($path === '/api/medications' || $path === '/api/pharmacy/medications')) {
        DiagnosticsPharmacyController::createMedication($pdo);
    }
    if ($method === 'PATCH' && preg_match('#^/api/(?:medications|pharmacy/medications)/([^/]+)$#', $path, $m)) {
        DiagnosticsPharmacyController::updateMedication($pdo, $m[1]);
    }
    if ($method === 'POST' && preg_match('#^/api/(?:medications|pharmacy/medications)/([^/]+)/adjust$#', $path, $m)) {
        DiagnosticsPharmacyController::adjustMedicationStock($pdo, $m[1]);
    }
    if ($method === 'GET' && $path === '/api/pharmacy/adjustments') {
        DiagnosticsPharmacyController::listStockAdjustments($pdo);
    }
    if ($method === 'GET' && ($path === '/api/prescriptions' || $path === '/api/pharmacy/prescriptions')) {
        DiagnosticsPharmacyController::listPrescriptions($pdo);
    }
    if ($method === 'POST' && ($path === '/api/prescriptions' || $path === '/api/pharmacy/prescriptions')) {
        DiagnosticsPharmacyController::createPrescription($pdo);
    }
    if ($method === 'POST' && preg_match('#^/api/(?:prescriptions|pharmacy/prescriptions)/([^/]+)/dispense$#', $path, $m)) {
        DiagnosticsPharmacyController::dispensePrescription($pdo, $m[1]);
    }
    if ($method === 'PATCH' && preg_match('#^/api/(?:prescriptions|pharmacy/prescriptions)/([^/]+)$#', $path, $m)) {
        DiagnosticsPharmacyController::dispensePrescription($pdo, $m[1]);
    }

    // --- Billing, Invoicing & Cashier Payments ---
    if ($method === 'GET' && $path === '/api/billing/invoices') {
        BillingController::listInvoices($pdo);
    }
    if ($method === 'POST' && $path === '/api/billing/invoices') {
        BillingController::createInvoice($pdo);
    }
    if ($method === 'POST' && preg_match('#^/api/billing/invoices/([^/]+)/payments$#', $path, $m)) {
        BillingController::recordPayment($pdo, $m[1]);
    }
    if ($method === 'PATCH' && preg_match('#^/api/billing/invoices/([^/]+)/void$#', $path, $m)) {
        BillingController::voidInvoice($pdo, $m[1]);
    }
    if ($method === 'GET' && $path === '/api/billing/tariffs') {
        BillingController::listTariffs($pdo);
    }
    if ($method === 'POST' && $path === '/api/billing/tariffs') {
        BillingController::createTariff($pdo);
    }
    if ($method === 'PATCH' && preg_match('#^/api/billing/tariffs/([^/]+)$#', $path, $m)) {
        BillingController::updateTariff($pdo, $m[1]);
    }
    if ($method === 'GET' && $path === '/api/billing/pending-charges') {
        BillingController::listPendingCharges($pdo);
    }
    if ($method === 'POST' && $path === '/api/billing/pending-charges/convert') {
        BillingController::convertPendingCharges($pdo);
    }
    if ($method === 'PATCH' && preg_match('#^/api/billing/pending-charges/([^/]+)/waive$#', $path, $m)) {
        BillingController::waivePendingCharge($pdo, $m[1]);
    }
    if ($method === 'GET' && $path === '/api/billing/shift-report') {
        BillingController::shiftReport($pdo);
    }
    if ($method === 'GET' && $path === '/api/billing/hmo-claims') {
        BillingController::hmoClaims($pdo);
    }

    // --- Inpatient Wards, Beds & Admissions ---
    if ($method === 'GET' && $path === '/api/wards') {
        WardController::overview($pdo);
    }
    if ($method === 'POST' && $path === '/api/wards/admissions') {
        WardController::admitPatient($pdo);
    }
    if ($method === 'POST' && preg_match('#^/api/wards/admissions/([^/]+)/rounds$#', $path, $m)) {
        WardController::addRoundNote($pdo, $m[1]);
    }
    if ($method === 'POST' && preg_match('#^/api/wards/admissions/([^/]+)/discharge$#', $path, $m)) {
        WardController::dischargePatient($pdo, $m[1]);
    }
    if ($method === 'PATCH' && preg_match('#^/api/wards/beds/([^/]+)$#', $path, $m)) {
        WardController::updateBedStatus($pdo, $m[1]);
    }

    // --- Notifications ---
    if ($method === 'GET' && $path === '/api/notifications') {
        AdminController::listNotifications($pdo);
    }
    if ($method === 'POST' && $path === '/api/notifications/read-all') {
        $u = Auth::requireAuth($pdo);
        $pdo->prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?')->execute([$u['id']]);
        Http::json(200, ['ok' => true]);
    }
    if ($method === 'PATCH' && preg_match('#^/api/notifications/([^/]+)/read$#', $path, $m)) {
        AdminController::markNotificationRead($pdo, $m[1]);
    }

    // --- Administration ---
    if ($method === 'GET' && $path === '/api/admin/overview') {
        AdminController::overview($pdo);
    }
    if ($method === 'POST' && $path === '/api/admin/staff') {
        AdminController::createStaff($pdo);
    }
    if ($method === 'PATCH' && preg_match('#^/api/admin/staff/([^/]+)$#', $path, $m)) {
        AdminController::updateStaff($pdo, $m[1]);
    }
    if ($method === 'POST' && preg_match('#^/api/admin/staff/([^/]+)/reset-password$#', $path, $m)) {
        AdminController::resetStaffPassword($pdo, $m[1]);
    }
    if ($method === 'GET' && $path === '/api/admin/backup') {
        AdminController::downloadBackup($pdo);
    }
    if ($method === 'POST' && $path === '/api/admin/departments') {
        AdminController::createDepartment($pdo);
    }
    if ($method === 'PATCH' && preg_match('#^/api/admin/departments/([^/]+)$#', $path, $m)) {
        AdminController::updateDepartment($pdo, $m[1]);
    }
    if ($method === 'PATCH' && $path === '/api/admin/settings') {
        AdminController::updateSettings($pdo);
    }
    if ($method === 'GET' && $path === '/api/admin/patients') {
        AdminController::listOrGetPatient($pdo);
    }
    if ($method === 'POST' && $path === '/api/admin/patients') {
        AdminController::createOrBulkImportPatients($pdo);
    }
    if ($method === 'PUT' && $path === '/api/admin/patients') {
        AdminController::updateManagedPatient($pdo);
    }
    if ($method === 'PATCH' && $path === '/api/admin/patients') {
        AdminController::updateManagedPatientStatus($pdo);
    }
    if ($method === 'PATCH' && preg_match('#^/api/admin/patients/([^/]+)/status$#', $path, $m)) {
        AdminController::updateManagedPatientStatus($pdo, $m[1]);
    }

    Http::error(404, 'API endpoint not found.');
} catch (PDOException $e) {
    error_log('[MedCore PHP PDO Error] ' . $e->getMessage());
    Http::error(500, 'A database error occurred while processing the request.');
} catch (Throwable $e) {
    error_log('[MedCore PHP Error] ' . $e->getMessage());
    Http::error(500, 'Unexpected server error.');
}

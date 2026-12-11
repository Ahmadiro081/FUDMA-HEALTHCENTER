<?php
declare(strict_types=1);

/**
 * Private Clinic Billing, Invoicing & Cashier Payments Controller (Plain PHP PDO + MySQL).
 * All monetary totals are calculated strictly server-side inside transactions.
 */
final class BillingController
{
    private const ITEM_CATEGORIES = ['Consultation', 'Laboratory', 'Pharmacy', 'Procedure', 'Ward / Bed', 'Other'];
    private const PAYMENT_METHODS = ['Cash', 'POS / Card', 'Bank Transfer', 'HMO Claim'];

    private static function nextNumber(PDO $pdo, string $table, string $column, string $prefix): string
    {
        $year = date('Y');
        $stmt = $pdo->prepare("SELECT {$column} FROM {$table} WHERE {$column} LIKE ? ORDER BY {$column} DESC LIMIT 1");
        $stmt->execute(["{$prefix}-{$year}-%"]);
        $last = (string) ($stmt->fetchColumn() ?: '');
        $nextSeq = 1001;
        if ($last !== '') {
            $parts = explode('-', $last);
            $tail = (int) end($parts);
            if ($tail >= 1000) {
                $nextSeq = $tail + 1;
            }
        }
        return sprintf('%s-%s-%d', $prefix, $year, $nextSeq);
    }

    /**
     * @param array<string, mixed> $inv
     * @return array<string, mixed>
     */
    private static function hydrateInvoice(PDO $pdo, array $inv): array
    {
        $itemStmt = $pdo->prepare('SELECT * FROM invoice_items WHERE invoice_id = ?');
        $itemStmt->execute([$inv['id']]);
        $items = array_map(static function (array $it): array {
            $it['quantity'] = (int) $it['quantity'];
            $it['unit_price'] = (float) $it['unit_price'];
            $it['line_total'] = (float) $it['line_total'];
            return $it;
        }, $itemStmt->fetchAll());

        $payStmt = $pdo->prepare(
            'SELECT p.*, u.full_name AS received_by_name
             FROM payments p
             INNER JOIN users u ON u.id = p.received_by
             WHERE p.invoice_id = ?
             ORDER BY p.paid_at DESC'
        );
        $payStmt->execute([$inv['id']]);
        $payments = array_map(static function (array $p) use ($inv): array {
            $p['amount'] = (float) $p['amount'];
            $p['invoice_number'] = $inv['invoice_number'];
            $p['patient_name'] = $inv['patient_name'] ?? '';
            $p['patient_hospital_number'] = $inv['patient_hospital_number'] ?? '';
            return $p;
        }, $payStmt->fetchAll());

        return [
            'id'                      => $inv['id'],
            'invoice_number'          => $inv['invoice_number'],
            'patient_id'              => $inv['patient_id'],
            'patient_name'            => $inv['patient_name'] ?? 'Unknown Patient',
            'patient_hospital_number' => $inv['patient_hospital_number'] ?? '',
            'patient_category'        => $inv['patient_category'] ?? 'Outpatient',
            'patient_member_id'       => $inv['patient_member_id'] ?? null,
            'appointment_id'          => $inv['appointment_id'],
            'billing_type'            => $inv['billing_type'],
            'hmo_provider'            => $inv['hmo_provider'],
            'subtotal'                => (float) $inv['subtotal'],
            'discount_amount'         => (float) $inv['discount_amount'],
            'total_amount'            => (float) $inv['total_amount'],
            'amount_paid'             => (float) $inv['amount_paid'],
            'balance_due'             => (float) $inv['balance_due'],
            'status'                  => $inv['status'],
            'notes'                   => $inv['notes'],
            'created_by'              => $inv['created_by'],
            'created_by_name'         => $inv['created_by_name'] ?? 'Clinic Cashier',
            'items'                   => $items,
            'payments'                => $payments,
            'created_at'              => $inv['created_at'],
            'updated_at'              => $inv['updated_at'],
        ];
    }

    public static function listInvoices(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['billing', 'admin', 'super_admin']);

        $rows = $pdo->query(
            'SELECT i.*, p.full_name AS patient_name, p.hospital_number AS patient_hospital_number,
                    p.patient_category, p.member_id AS patient_member_id, u.full_name AS created_by_name
             FROM invoices i
             INNER JOIN patients p ON p.id = i.patient_id
             INNER JOIN users u ON u.id = i.created_by
             ORDER BY i.created_at DESC
             LIMIT 300'
        )->fetchAll();

        $invoices = [];
        foreach ($rows as $row) {
            $invoices[] = self::hydrateInvoice($pdo, $row);
        }

        $today = date('Y-m-d');
        $todayStmt = $pdo->prepare(
            "SELECT COALESCE(SUM(p.amount), 0)
             FROM payments p
             INNER JOIN invoices i ON i.id = p.invoice_id
             WHERE i.status <> 'Voided' AND DATE(p.paid_at) = ?"
        );
        $todayStmt->execute([$today]);

        $methodRows = $pdo->query(
            "SELECT p.payment_method, COALESCE(SUM(p.amount), 0) AS total, COUNT(*) AS cnt
             FROM payments p
             INNER JOIN invoices i ON i.id = p.invoice_id
             WHERE i.status <> 'Voided'
             GROUP BY p.payment_method"
        )->fetchAll();
        $methodMap = [];
        foreach ($methodRows as $mr) {
            $methodMap[(string) $mr['payment_method']] = [
                'total' => (float) $mr['total'],
                'count' => (int) $mr['cnt'],
            ];
        }
        $byMethod = [];
        foreach (self::PAYMENT_METHODS as $m) {
            $byMethod[] = [
                'method' => $m,
                'total'  => $methodMap[$m]['total'] ?? 0.0,
                'count'  => $methodMap[$m]['count'] ?? 0,
            ];
        }

        $summary = [
            'todays_collections'  => (float) $todayStmt->fetchColumn(),
            'total_collected'     => (float) $pdo->query("SELECT COALESCE(SUM(p.amount), 0) FROM payments p INNER JOIN invoices i ON i.id = p.invoice_id WHERE i.status <> 'Voided'")->fetchColumn(),
            'outstanding_balance' => (float) $pdo->query("SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE status <> 'Voided'")->fetchColumn(),
            'hmo_receivables'     => (float) $pdo->query("SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE status <> 'Voided' AND billing_type = 'Corporate / HMO'")->fetchColumn(),
            'paid_count'          => (int) $pdo->query("SELECT COUNT(*) FROM invoices WHERE status = 'Paid'")->fetchColumn(),
            'unpaid_count'        => (int) $pdo->query("SELECT COUNT(*) FROM invoices WHERE status = 'Unpaid'")->fetchColumn(),
            'partial_count'       => (int) $pdo->query("SELECT COUNT(*) FROM invoices WHERE status = 'Partially Paid'")->fetchColumn(),
            'by_method'           => $byMethod,
        ];

        Http::json(200, ['invoices' => $invoices, 'summary' => $summary]);
    }

    public static function createInvoice(PDO $pdo): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['billing', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $patientId = Http::cleanString($body['patient_id'] ?? '', 36);
        $rawItems = is_array($body['items'] ?? null) ? $body['items'] : [];
        if ($patientId === '' || count($rawItems) === 0) {
            Http::error(400, 'Patient and at least one billable line item are required.');
        }

        $pStmt = $pdo->prepare('SELECT id, full_name FROM patients WHERE id = ? LIMIT 1');
        $pStmt->execute([$patientId]);
        $patient = $pStmt->fetch();
        if (!$patient) {
            Http::error(404, 'Selected patient record not found.');
        }

        $validatedItems = [];
        $subtotal = 0.0;
        foreach ($rawItems as $raw) {
            if (!is_array($raw)) {
                continue;
            }
            $desc = Http::cleanString($raw['description'] ?? '', 200);
            $qty = (int) ($raw['quantity'] ?? 0);
            $unitPrice = round((float) ($raw['unit_price'] ?? -1), 2);
            $cat = Http::cleanString($raw['category'] ?? 'Other', 40);
            if (!in_array($cat, self::ITEM_CATEGORIES, true)) {
                $cat = 'Other';
            }
            if ($desc === '' || $qty < 1 || $qty > 1000 || $unitPrice < 0 || $unitPrice > 50000000) {
                Http::error(400, 'Every line item must have a valid description, quantity (>= 1), and unit price.');
            }
            $lineTotal = round($qty * $unitPrice, 2);
            $subtotal = round($subtotal + $lineTotal, 2);
            $validatedItems[] = [
                'id'          => Http::uuid(),
                'category'    => $cat,
                'description' => $desc,
                'quantity'    => $qty,
                'unit_price'  => $unitPrice,
                'line_total'  => $lineTotal,
            ];
        }

        $discount = max(0.0, round((float) ($body['discount_amount'] ?? 0), 2));
        if ($discount > $subtotal) {
            Http::error(400, 'Discount cannot exceed invoice subtotal.');
        }

        $totalAmount = round($subtotal - $discount, 2);
        $status = $totalAmount === 0.0 ? 'Paid' : 'Unpaid';
        $billingType = ($body['billing_type'] ?? 'Self-Pay') === 'Corporate / HMO' ? 'Corporate / HMO' : 'Self-Pay';

        $invoiceId = Http::uuid();
        $pdo->beginTransaction();
        try {
            $invoiceNumber = self::nextNumber($pdo, 'invoices', 'invoice_number', 'INV');
            $stmt = $pdo->prepare(
                'INSERT INTO invoices (
                    id, invoice_number, patient_id, appointment_id, billing_type, hmo_provider,
                    subtotal, discount_amount, total_amount, amount_paid, balance_due, status, notes, created_by
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $invoiceId,
                $invoiceNumber,
                $patientId,
                Http::cleanString($body['appointment_id'] ?? '', 36) ?: null,
                $billingType,
                Http::cleanString($body['hmo_provider'] ?? '', 140) ?: null,
                $subtotal,
                $discount,
                $totalAmount,
                $totalAmount,
                $status,
                Http::cleanString($body['notes'] ?? '', 500) ?: null,
                $user['id'],
            ]);

            $iStmt = $pdo->prepare(
                'INSERT INTO invoice_items (id, invoice_id, category, description, quantity, unit_price, line_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($validatedItems as $it) {
                $iStmt->execute([
                    $it['id'],
                    $invoiceId,
                    $it['category'],
                    $it['description'],
                    $it['quantity'],
                    $it['unit_price'],
                    $it['line_total'],
                ]);
            }

            Auth::logActivity($pdo, $user, 'INVOICE_CREATED', 'invoice', $invoiceNumber, "Issued invoice for {$patient['full_name']} totaling {$totalAmount}");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Unable to create invoice.');
        }

        $fetch = $pdo->prepare(
            'SELECT i.*, p.full_name AS patient_name, p.hospital_number AS patient_hospital_number,
                    p.patient_category, p.member_id AS patient_member_id, u.full_name AS created_by_name
             FROM invoices i
             INNER JOIN patients p ON p.id = i.patient_id
             INNER JOIN users u ON u.id = i.created_by
             WHERE i.id = ? LIMIT 1'
        );
        $fetch->execute([$invoiceId]);
        Http::json(201, ['invoice' => self::hydrateInvoice($pdo, $fetch->fetch())]);
    }

    public static function recordPayment(PDO $pdo, string $invoiceId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['billing', 'admin', 'super_admin']);

        $body = Http::jsonBody();
        $amount = round((float) ($body['amount'] ?? 0), 2);
        $method = Http::cleanString($body['payment_method'] ?? 'Cash', 40);
        if ($amount <= 0) {
            Http::error(400, 'Payment amount must be greater than zero.');
        }
        if (!in_array($method, self::PAYMENT_METHODS, true)) {
            Http::error(400, 'Invalid payment method selected.');
        }

        $paymentId = Http::uuid();
        $receiptNumber = '';
        $pdo->beginTransaction();
        try {
            $lockStmt = $pdo->prepare('SELECT * FROM invoices WHERE id = ? FOR UPDATE');
            $lockStmt->execute([$invoiceId]);
            $inv = $lockStmt->fetch();
            if (!$inv) {
                $pdo->rollBack();
                Http::error(404, 'Invoice not found.');
            }
            if ($inv['status'] === 'Voided') {
                $pdo->rollBack();
                Http::error(400, 'Cannot record payment on a voided invoice.');
            }
            $remaining = (float) $inv['balance_due'];
            if ($remaining <= 0.0 || $inv['status'] === 'Paid') {
                $pdo->rollBack();
                Http::error(400, 'This invoice is already paid in full.');
            }
            if ($amount > $remaining + 0.01) {
                $pdo->rollBack();
                Http::error(400, "Payment exceeds remaining balance ({$remaining}).");
            }

            $receiptNumber = self::nextNumber($pdo, 'payments', 'receipt_number', 'RCT');
            $pIns = $pdo->prepare(
                'INSERT INTO payments (id, receipt_number, invoice_id, patient_id, amount, payment_method, reference_code, notes, received_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $pIns->execute([
                $paymentId,
                $receiptNumber,
                $invoiceId,
                $inv['patient_id'],
                $amount,
                $method,
                Http::cleanString($body['reference_code'] ?? '', 100) ?: null,
                Http::cleanString($body['notes'] ?? '', 400) ?: null,
                $user['id'],
            ]);

            $newPaid = round((float) $inv['amount_paid'] + $amount, 2);
            $newBalance = max(0.0, round((float) $inv['total_amount'] - $newPaid, 2));
            $nextStatus = $newBalance === 0.0 ? 'Paid' : 'Partially Paid';

            $uInv = $pdo->prepare('UPDATE invoices SET amount_paid = ?, balance_due = ?, status = ? WHERE id = ?');
            $uInv->execute([$newPaid, $newBalance, $nextStatus, $invoiceId]);

            Auth::logActivity($pdo, $user, 'PAYMENT_RECORDED', 'payment', $receiptNumber, "Recorded {$method} payment of {$amount} for {$inv['invoice_number']}");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Http::error(500, 'Failed to record payment.');
        }

        $fetch = $pdo->prepare(
            'SELECT i.*, p.full_name AS patient_name, p.hospital_number AS patient_hospital_number,
                    p.patient_category, p.member_id AS patient_member_id, u.full_name AS created_by_name
             FROM invoices i
             INNER JOIN patients p ON p.id = i.patient_id
             INNER JOIN users u ON u.id = i.created_by
             WHERE i.id = ? LIMIT 1'
        );
        $fetch->execute([$invoiceId]);
        $hydrated = self::hydrateInvoice($pdo, $fetch->fetch());

        $payRow = null;
        foreach ($hydrated['payments'] as $p) {
            if ($p['id'] === $paymentId) {
                $payRow = $p;
                break;
            }
        }
        Http::json(201, ['invoice' => $hydrated, 'payment' => $payRow]);
    }

    public static function voidInvoice(PDO $pdo, string $invoiceId): void
    {
        $user = Auth::requireAuth($pdo);
        Auth::requireRole($user, ['billing', 'admin', 'super_admin']);

        $stmt = $pdo->prepare('SELECT * FROM invoices WHERE id = ? LIMIT 1');
        $stmt->execute([$invoiceId]);
        $inv = $stmt->fetch();
        if (!$inv) {
            Http::error(404, 'Invoice not found.');
        }
        if ($inv['status'] === 'Voided') {
            Http::error(400, 'Invoice is already voided.');
        }
        if ((float) $inv['amount_paid'] > 0.0 && $user['role'] === 'billing') {
            Http::error(403, 'Only a Clinic Administrator may void an invoice with recorded payments.');
        }

        $body = Http::jsonBody();
        $reason = Http::cleanString($body['reason'] ?? '', 300);
        $notes = $reason !== ''
            ? trim(((string) ($inv['notes'] ?? '')) . ($inv['notes'] ? ' · ' : '') . "Voided: {$reason}")
            : $inv['notes'];

        $upd = $pdo->prepare("UPDATE invoices SET status = 'Voided', balance_due = 0.00, notes = ? WHERE id = ?");
        $upd->execute([$notes, $invoiceId]);

        Auth::logActivity($pdo, $user, 'INVOICE_VOIDED', 'invoice', (string) $inv['invoice_number'], $reason !== '' ? "Voided: {$reason}" : 'Voided invoice');

        $fetch = $pdo->prepare(
            'SELECT i.*, p.full_name AS patient_name, p.hospital_number AS patient_hospital_number,
                    p.patient_category, p.member_id AS patient_member_id, u.full_name AS created_by_name
             FROM invoices i
             INNER JOIN patients p ON p.id = i.patient_id
             INNER JOIN users u ON u.id = i.created_by
             WHERE i.id = ? LIMIT 1'
        );
        $fetch->execute([$invoiceId]);
        Http::json(200, ['invoice' => self::hydrateInvoice($pdo, $fetch->fetch())]);
    }
}

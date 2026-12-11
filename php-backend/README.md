# MedCore Clinic — Plain PHP (PDO) + MySQL Backend

A clean, single-clinic Hospital & Clinic Management Software backend built with **Plain PHP 8.1+ (PDO)** and **MySQL 8.0+ / MariaDB 10.6+**. Designed strictly for **one clinic's internal administrator and staff** (Admin, Doctors, Nursing/Reception, Laboratory, and Pharmacy) with zero external patient portal and zero third-party cloud lock-in. Runs on local clinic LAN servers (XAMPP / Laragon), cPanel, or Linux VPS.

## 1. Database Setup (MySQL / phpMyAdmin)

Import the schema and initial reference data in order:

```bash
mysql -u root -p < php-backend/database/schema.sql
mysql -u root -p < php-backend/database/seed.sql
```

Or import both files through **phpMyAdmin** inside XAMPP, Laragon, or cPanel.

## 2. Environment Configuration

Copy `.env.example` to `.env` inside `php-backend/`:

```bash
cp php-backend/.env.example php-backend/.env
```

Generate a strong signing secret and update your MySQL credentials:

```bash
php -r "echo bin2hex(random_bytes(32)) . PHP_EOL;"
```

Set `APP_SECRET`, `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`, and `CORS_ALLOWED_ORIGIN` in `php-backend/.env`.

## 3. Running Locally (PHP Built-in Server or XAMPP/Laragon)

```bash
php -S 127.0.0.1:8080 -t php-backend/public
```

Verify the database connection:

```bash
curl http://127.0.0.1:8080/api/health
```

## 4. Provisioning Your First Super Administrator

No default administrator passwords are shipped in SQL seeds. Once the database is running, create your first Super Administrator via a one-time API call (this endpoint automatically locks itself as soon as one `super_admin` exists):

```bash
curl -X POST http://127.0.0.1:8080/api/auth/bootstrap-admin \
  -H "Content-Type: application/json" \
  -d '{
    "full_name": "Hospital Chief Administrator",
    "email": "admin@yourhospital.com",
    "username": "HMS-ADMIN-01",
    "password": "Use-A-Strong-Unique-Password!"
  }'
```

## 5. Connecting the React Frontend

Build the React frontend (`npm run build`) and either:
- **Same-origin hosting (Recommended):** Serve `dist/` from your web root and proxy `/api/*` to `php-backend/public/index.php`.
- **Separate API origin:** Set `VITE_API_BASE_URL=https://api.yourhospital.com` before running `npm run build`, and list your frontend origin in `CORS_ALLOWED_ORIGIN` inside `php-backend/.env`.

## Security Architecture Highlights
- **SQL Injection Prevention:** `PDO::ATTR_EMULATE_PREPARES => false` with parameterized statements across every query.
- **Password Storage:** Standard `password_hash(..., PASSWORD_DEFAULT)` and `password_verify(...)`.
- **Stateless Bearer Auth + Instant Revocation:** HMAC-SHA256 signed tokens validated with `hash_equals()`, plus live MySQL checks against `users.is_active` and `users.token_version`.
- **Atomic Clinical Transactions:** Vitals + triage queueing, consultation completion, and pharmacy dispensing (`SELECT ... FOR UPDATE` stock locking) execute inside InnoDB transactions.

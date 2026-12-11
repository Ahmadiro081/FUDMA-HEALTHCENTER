# MedCore Clinic — Private Clinic & Hospital Management Software

A single-clinic hospital and private clinic management system designed for commercial deployment. Built with a modern React + TypeScript interface and a self-hosted **Plain PHP (PDO) + MySQL 8+** backend with zero third-party BaaS dependencies.

## Core Modules

- **Direct Staff & Admin Sign-In**: Dedicated single-clinic login for Super Administrators, Clinic Administrators, Physicians, Nursing & Triage, Diagnostics Lab, and Pharmacy staff (no public patient portal).
- **Nursing & Triage Desk**: Patient check-in, outpatient/HMO/inpatient/private registration, triage queue priority assignment, and vital signs charting.
- **Physician Consultation Workbench**: Live patient queue, clinical notes, diagnosis, treatment plans, lab test orders, and digital prescriptions.
- **Medical Diagnostics Laboratory**: Sample tracking, test processing workflow, and verified diagnostic report entry.
- **Hospital Pharmacy & Inventory**: Prescription fulfillment, transactional stock deduction, low-stock reorder alerts, and medication catalog management.
- **Clinic Administration & Patient Directory**: Staff account provisioning and role control, department setup, clinic branding/settings, audit trail logs, and a full Patient Directory with single registration, CSV/Excel bulk import, medical history inspection, editing, and archive/restore.

## Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS.
- **Production Backend (`/php-backend`)**: Plain PHP 8.1+ (PDO with prepared statements and `ATTR_EMULATE_PREPARES => false`), MySQL 8.0+ / MariaDB 10.6+, `password_hash` / `password_verify`, and HMAC-SHA256 Bearer token authentication.
- **Local Preview Server (`server.ts`)**: Mirrors the exact `/api/*` REST contract for instant preview during development.

## Production Deployment (Plain PHP + MySQL)

1. Import `/php-backend/database/schema.sql` and `/php-backend/database/seed.sql` into your MySQL database.
2. Copy `/php-backend/.env.example` to `/php-backend/.env` and configure `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`, `APP_SECRET` (32+ random characters), and `CORS_ALLOWED_ORIGIN`.
3. Point your Apache or Nginx web root for the API to `/php-backend/public` (see `/php-backend/README.md` for complete Apache/Nginx rewrite rules).
4. Build the frontend (`npm run build`) with `VITE_API_BASE_URL` pointing to your PHP API URL and serve `dist/`.
5. Provision your initial Super Administrator via `POST /api/auth/bootstrap-admin` (automatically locked once a Super Administrator exists).

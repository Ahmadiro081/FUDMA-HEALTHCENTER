-- ============================================================================
-- MedCore HMS — Commercial Hospital Management System
-- Clean MySQL 8.0+ / MariaDB 10.6+ Relational Schema (InnoDB, utf8mb4)
-- Zero third-party BaaS dependencies. Designed for Plain PHP (PDO).
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `medcore_hms`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `medcore_hms`;

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ----------------------------------------------------------------------------
-- 1. Hospital Departments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `departments` (
  `id` CHAR(36) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `code` VARCHAR(24) NOT NULL,
  `location` VARCHAR(160) NOT NULL DEFAULT '',
  `description` TEXT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_departments_code` (`code`),
  KEY `idx_departments_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Users (Clinic Staff & Administrators)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `users` (
  `id` CHAR(36) NOT NULL,
  `full_name` VARCHAR(160) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `username` VARCHAR(80) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(40) NOT NULL DEFAULT '',
  `role` ENUM('super_admin', 'admin', 'doctor', 'nurse', 'lab', 'pharmacy', 'billing') NOT NULL DEFAULT 'nurse',
  `department_id` CHAR(36) NULL,
  `gender` VARCHAR(24) NULL,
  `date_of_birth` DATE NULL,
  `address` VARCHAR(255) NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `token_version` INT UNSIGNED NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  UNIQUE KEY `uq_users_username` (`username`),
  KEY `idx_users_role_active` (`role`, `is_active`),
  CONSTRAINT `fk_users_department`
    FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Patients (Unified EMR / Medical Record File)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `patients` (
  `id` CHAR(36) NOT NULL,
  `hospital_number` VARCHAR(48) NOT NULL,
  `full_name` VARCHAR(160) NOT NULL,
  `email` VARCHAR(190) NULL,
  `phone` VARCHAR(40) NOT NULL DEFAULT '',
  `patient_category` ENUM('Outpatient', 'Corporate / HMO', 'Inpatient', 'Private / Family', 'Walk-in') NOT NULL DEFAULT 'Outpatient',
  `member_id` VARCHAR(80) NULL,
  `clinic_unit` VARCHAR(140) NULL,
  `gender` VARCHAR(24) NULL,
  `date_of_birth` DATE NULL,
  `blood_group` VARCHAR(12) NOT NULL DEFAULT 'Unknown',
  `genotype` VARCHAR(12) NOT NULL DEFAULT 'Unknown',
  `allergies` TEXT NULL,
  `emergency_contact_name` VARCHAR(140) NULL,
  `emergency_contact_phone` VARCHAR(40) NULL,
  `address` VARCHAR(255) NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_patients_hospital_number` (`hospital_number`),
  UNIQUE KEY `uq_patients_member_id` (`member_id`),
  KEY `idx_patients_full_name` (`full_name`),
  KEY `idx_patients_category` (`patient_category`),
  KEY `idx_patients_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. Doctors Roster
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `doctors` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `department_id` CHAR(36) NOT NULL,
  `specialization` VARCHAR(140) NOT NULL DEFAULT 'General Medicine',
  `consultation_room` VARCHAR(60) NOT NULL DEFAULT 'Room 1',
  `license_number` VARCHAR(80) NOT NULL DEFAULT '',
  `is_available` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_doctors_user` (`user_id`),
  KEY `idx_doctors_department` (`department_id`),
  CONSTRAINT `fk_doctors_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_doctors_department`
    FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Appointments & Triage Queue
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `appointments` (
  `id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `department_id` CHAR(36) NOT NULL,
  `doctor_id` CHAR(36) NULL,
  `appointment_date` DATE NOT NULL,
  `appointment_time` VARCHAR(24) NOT NULL,
  `reason_for_visit` TEXT NOT NULL,
  `status` ENUM(
    'Booked',
    'Approved',
    'Checked In',
    'Waiting',
    'In Consultation',
    'Completed',
    'Cancelled',
    'Rescheduled'
  ) NOT NULL DEFAULT 'Booked',
  `queue_number` INT UNSIGNED NULL,
  `priority_level` ENUM('Normal', 'Urgent', 'Emergency') NOT NULL DEFAULT 'Normal',
  `triage_notes` TEXT NULL,
  `created_by` CHAR(36) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_appointments_patient_date` (`patient_id`, `appointment_date`),
  KEY `idx_appointments_date_status` (`appointment_date`, `status`),
  KEY `idx_appointments_doctor` (`doctor_id`),
  CONSTRAINT `fk_appointments_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_appointments_department`
    FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_appointments_doctor`
    FOREIGN KEY (`doctor_id`) REFERENCES `doctors` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Nursing Vitals
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `patient_vitals` (
  `id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `appointment_id` CHAR(36) NULL,
  `recorded_by` CHAR(36) NOT NULL,
  `temperature_c` DECIMAL(4,1) NOT NULL,
  `blood_pressure` VARCHAR(24) NOT NULL,
  `pulse_rate` SMALLINT UNSIGNED NOT NULL,
  `respiratory_rate` SMALLINT UNSIGNED NOT NULL,
  `weight_kg` DECIMAL(5,1) NOT NULL,
  `height_cm` DECIMAL(5,1) NULL,
  `spo2` TINYINT UNSIGNED NOT NULL,
  `triage_notes` TEXT NULL,
  `recorded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_vitals_patient` (`patient_id`, `recorded_at`),
  KEY `idx_vitals_appointment` (`appointment_id`),
  CONSTRAINT `fk_vitals_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_vitals_appointment`
    FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_vitals_recorded_by`
    FOREIGN KEY (`recorded_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. Doctor Consultations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `consultations` (
  `id` CHAR(36) NOT NULL,
  `appointment_id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `doctor_id` CHAR(36) NOT NULL,
  `chief_complaint` TEXT NOT NULL,
  `clinical_notes` TEXT NOT NULL,
  `diagnosis` TEXT NOT NULL,
  `treatment_plan` TEXT NOT NULL,
  `follow_up_date` DATE NULL,
  `status` ENUM('In Progress', 'Completed') NOT NULL DEFAULT 'In Progress',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_consultations_appointment` (`appointment_id`),
  KEY `idx_consultations_patient` (`patient_id`, `created_at`),
  CONSTRAINT `fk_consultations_appointment`
    FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_consultations_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_consultations_doctor`
    FOREIGN KEY (`doctor_id`) REFERENCES `doctors` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. Laboratory Requests & Results
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `laboratory_requests` (
  `id` CHAR(36) NOT NULL,
  `consultation_id` CHAR(36) NULL,
  `appointment_id` CHAR(36) NULL,
  `patient_id` CHAR(36) NOT NULL,
  `requested_by` CHAR(36) NOT NULL,
  `test_name` VARCHAR(160) NOT NULL,
  `sample_type` VARCHAR(80) NOT NULL DEFAULT 'Blood',
  `urgency` ENUM('Routine', 'Urgent', 'Emergency') NOT NULL DEFAULT 'Routine',
  `clinical_notes` TEXT NULL,
  `status` ENUM('Pending', 'Sample Collected', 'In Progress', 'Completed') NOT NULL DEFAULT 'Pending',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_lab_requests_patient` (`patient_id`, `created_at`),
  KEY `idx_lab_requests_status` (`status`),
  CONSTRAINT `fk_lab_requests_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_lab_requests_requested_by`
    FOREIGN KEY (`requested_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `laboratory_results` (
  `id` CHAR(36) NOT NULL,
  `lab_request_id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `result_summary` TEXT NOT NULL,
  `reference_range` VARCHAR(160) NULL,
  `remarks` TEXT NULL,
  `verified_by` CHAR(36) NOT NULL,
  `completed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_lab_results_request` (`lab_request_id`),
  CONSTRAINT `fk_lab_results_request`
    FOREIGN KEY (`lab_request_id`) REFERENCES `laboratory_requests` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_lab_results_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_lab_results_verified_by`
    FOREIGN KEY (`verified_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. Pharmacy Inventory, Prescriptions & Dispensing
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medications` (
  `id` CHAR(36) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `generic_name` VARCHAR(160) NOT NULL DEFAULT '',
  `category` VARCHAR(80) NOT NULL DEFAULT 'General',
  `dosage_form` VARCHAR(60) NOT NULL DEFAULT 'Tablet',
  `strength` VARCHAR(60) NOT NULL DEFAULT '',
  `stock_quantity` INT UNSIGNED NOT NULL DEFAULT 0,
  `reorder_level` INT UNSIGNED NOT NULL DEFAULT 25,
  `expiry_date` DATE NULL,
  `unit_price` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_medications_name` (`name`),
  KEY `idx_medications_stock` (`stock_quantity`, `reorder_level`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `prescriptions` (
  `id` CHAR(36) NOT NULL,
  `consultation_id` CHAR(36) NULL,
  `appointment_id` CHAR(36) NULL,
  `patient_id` CHAR(36) NOT NULL,
  `prescribed_by` CHAR(36) NOT NULL,
  `notes` TEXT NULL,
  `status` ENUM('Pending', 'Partially Dispensed', 'Dispensed', 'Out of Stock') NOT NULL DEFAULT 'Pending',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_prescriptions_patient` (`patient_id`, `created_at`),
  KEY `idx_prescriptions_status` (`status`),
  CONSTRAINT `fk_prescriptions_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_prescriptions_prescribed_by`
    FOREIGN KEY (`prescribed_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `prescription_items` (
  `id` CHAR(36) NOT NULL,
  `prescription_id` CHAR(36) NOT NULL,
  `medication_id` CHAR(36) NULL,
  `medication_name` VARCHAR(160) NOT NULL,
  `dosage` VARCHAR(100) NOT NULL,
  `frequency` VARCHAR(100) NOT NULL,
  `duration` VARCHAR(100) NOT NULL,
  `quantity` INT UNSIGNED NOT NULL DEFAULT 1,
  `instructions` TEXT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_prescription_items_rx` (`prescription_id`),
  CONSTRAINT `fk_rx_items_prescription`
    FOREIGN KEY (`prescription_id`) REFERENCES `prescriptions` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_rx_items_medication`
    FOREIGN KEY (`medication_id`) REFERENCES `medications` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pharmacy_dispensing` (
  `id` CHAR(36) NOT NULL,
  `prescription_id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `dispensed_by` CHAR(36) NOT NULL,
  `status` ENUM('Pending', 'Partially Dispensed', 'Dispensed', 'Out of Stock') NOT NULL DEFAULT 'Dispensed',
  `counseling_notes` TEXT NULL,
  `dispensed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_dispensing_prescription` (`prescription_id`),
  CONSTRAINT `fk_dispensing_prescription`
    FOREIGN KEY (`prescription_id`) REFERENCES `prescriptions` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_dispensing_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_dispensing_user`
    FOREIGN KEY (`dispensed_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 10. Notifications, Audit Logs & Clinic Settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `message` TEXT NOT NULL,
  `type` ENUM('info', 'success', 'warning', 'clinical') NOT NULL DEFAULT 'info',
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user_read` (`user_id`, `is_read`, `created_at`),
  CONSTRAINT `fk_notifications_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `activity_logs` (
  `id` CHAR(36) NOT NULL,
  `actor_id` CHAR(36) NULL,
  `actor_name` VARCHAR(160) NOT NULL,
  `actor_role` VARCHAR(40) NOT NULL,
  `action` VARCHAR(80) NOT NULL,
  `entity_type` VARCHAR(60) NOT NULL,
  `entity_id` VARCHAR(64) NULL,
  `details` TEXT NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_activity_logs_created` (`created_at`),
  KEY `idx_activity_logs_role` (`actor_role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `system_settings` (
  `id` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `hospital_name` VARCHAR(180) NOT NULL DEFAULT 'MedCore Private Clinic',
  `clinic_address` VARCHAR(255) NOT NULL DEFAULT '',
  `registration_number` VARCHAR(80) NOT NULL DEFAULT '',
  `currency_symbol` VARCHAR(12) NOT NULL DEFAULT '₦',
  `currency_code` VARCHAR(8) NOT NULL DEFAULT 'NGN',
  `logo_data_url` MEDIUMTEXT NULL,
  `emergency_phone` VARCHAR(40) NOT NULL DEFAULT '+234 800 555 0199',
  `clinic_hours` VARCHAR(160) NOT NULL DEFAULT 'Mon - Sun: 24/7 Emergency | 08:00 - 18:00 Outpatient',
  `announcement` TEXT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 11. Billing, Invoicing & Cashier Payments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `invoices` (
  `id` CHAR(36) NOT NULL,
  `invoice_number` VARCHAR(40) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `appointment_id` CHAR(36) NULL,
  `billing_type` ENUM('Self-Pay', 'Corporate / HMO') NOT NULL DEFAULT 'Self-Pay',
  `hmo_provider` VARCHAR(140) NULL,
  `subtotal` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `total_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `amount_paid` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `balance_due` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `status` ENUM('Unpaid', 'Partially Paid', 'Paid', 'Voided') NOT NULL DEFAULT 'Unpaid',
  `notes` TEXT NULL,
  `created_by` CHAR(36) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_invoices_number` (`invoice_number`),
  KEY `idx_invoices_patient` (`patient_id`, `created_at`),
  KEY `idx_invoices_status` (`status`),
  CONSTRAINT `fk_invoices_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_invoices_appointment`
    FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_invoices_created_by`
    FOREIGN KEY (`created_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoice_items` (
  `id` CHAR(36) NOT NULL,
  `invoice_id` CHAR(36) NOT NULL,
  `category` ENUM('Consultation', 'Laboratory', 'Pharmacy', 'Procedure', 'Ward / Bed', 'Other') NOT NULL DEFAULT 'Other',
  `description` VARCHAR(200) NOT NULL,
  `quantity` INT UNSIGNED NOT NULL DEFAULT 1,
  `unit_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `line_total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (`id`),
  KEY `idx_invoice_items_invoice` (`invoice_id`),
  CONSTRAINT `fk_invoice_items_invoice`
    FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payments` (
  `id` CHAR(36) NOT NULL,
  `receipt_number` VARCHAR(40) NOT NULL,
  `invoice_id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `payment_method` ENUM('Cash', 'POS / Card', 'Bank Transfer', 'HMO Claim') NOT NULL DEFAULT 'Cash',
  `reference_code` VARCHAR(100) NULL,
  `notes` TEXT NULL,
  `received_by` CHAR(36) NOT NULL,
  `paid_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_payments_receipt` (`receipt_number`),
  KEY `idx_payments_invoice` (`invoice_id`),
  KEY `idx_payments_paid_at` (`paid_at`),
  CONSTRAINT `fk_payments_invoice`
    FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_payments_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_payments_received_by`
    FOREIGN KEY (`received_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 12. Editable Clinic Price Catalog & Auto-Billing Queue
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `service_tariffs` (
  `id` CHAR(36) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(180) NOT NULL,
  `category` ENUM('Consultation', 'Laboratory', 'Pharmacy', 'Procedure', 'Ward / Bed', 'Other') NOT NULL DEFAULT 'Other',
  `unit_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_service_tariffs_code` (`code`),
  KEY `idx_service_tariffs_category` (`category`, `is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `billing_charge_queue` (
  `id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `source` ENUM('Consultation', 'Laboratory', 'Pharmacy', 'Ward / Bed', 'Procedure') NOT NULL,
  `source_id` VARCHAR(64) NOT NULL,
  `category` ENUM('Consultation', 'Laboratory', 'Pharmacy', 'Procedure', 'Ward / Bed', 'Other') NOT NULL DEFAULT 'Other',
  `description` VARCHAR(220) NOT NULL,
  `quantity` INT UNSIGNED NOT NULL DEFAULT 1,
  `unit_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `line_total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `status` ENUM('Pending', 'Billed', 'Waived') NOT NULL DEFAULT 'Pending',
  `invoice_id` CHAR(36) NULL,
  `created_by` CHAR(36) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_charge_queue_status` (`status`, `patient_id`),
  KEY `idx_charge_queue_created` (`created_at`),
  CONSTRAINT `fk_charge_queue_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_charge_queue_invoice`
    FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_charge_queue_created_by`
    FOREIGN KEY (`created_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 13. Inpatient Wards, Beds, Admissions & Ward Round Notes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wards` (
  `id` CHAR(36) NOT NULL,
  `name` VARCHAR(140) NOT NULL,
  `code` VARCHAR(24) NOT NULL,
  `ward_type` ENUM('General', 'Maternity', 'Private Suite', 'Emergency Bay', 'Pediatrics') NOT NULL DEFAULT 'General',
  `daily_rate` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_wards_code` (`code`),
  KEY `idx_wards_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `beds` (
  `id` CHAR(36) NOT NULL,
  `ward_id` CHAR(36) NOT NULL,
  `bed_number` VARCHAR(32) NOT NULL,
  `status` ENUM('Available', 'Occupied', 'Maintenance') NOT NULL DEFAULT 'Available',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_beds_ward_number` (`ward_id`, `bed_number`),
  KEY `idx_beds_status` (`status`),
  CONSTRAINT `fk_beds_ward`
    FOREIGN KEY (`ward_id`) REFERENCES `wards` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `admissions` (
  `id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `ward_id` CHAR(36) NOT NULL,
  `bed_id` CHAR(36) NOT NULL,
  `admitting_doctor_id` CHAR(36) NULL,
  `admission_reason` TEXT NOT NULL,
  `diagnosis` TEXT NULL,
  `daily_rate` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `status` ENUM('Admitted', 'Discharged') NOT NULL DEFAULT 'Admitted',
  `admitted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `discharged_at` DATETIME NULL,
  `discharge_summary` TEXT NULL,
  `admitted_by` CHAR(36) NOT NULL,
  `discharged_by` CHAR(36) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_admissions_status` (`status`, `admitted_at`),
  KEY `idx_admissions_patient` (`patient_id`, `admitted_at`),
  KEY `idx_admissions_bed` (`bed_id`, `status`),
  CONSTRAINT `fk_admissions_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_admissions_ward`
    FOREIGN KEY (`ward_id`) REFERENCES `wards` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_admissions_bed`
    FOREIGN KEY (`bed_id`) REFERENCES `beds` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_admissions_doctor`
    FOREIGN KEY (`admitting_doctor_id`) REFERENCES `doctors` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_admissions_admitted_by`
    FOREIGN KEY (`admitted_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_admissions_discharged_by`
    FOREIGN KEY (`discharged_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ward_rounds` (
  `id` CHAR(36) NOT NULL,
  `admission_id` CHAR(36) NOT NULL,
  `patient_id` CHAR(36) NOT NULL,
  `note_type` ENUM('Nursing Round', 'Doctor Round', 'Medication Given', 'Vitals Check') NOT NULL DEFAULT 'Nursing Round',
  `note` TEXT NOT NULL,
  `recorded_by` CHAR(36) NOT NULL,
  `recorded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ward_rounds_admission` (`admission_id`, `recorded_at`),
  CONSTRAINT `fk_ward_rounds_admission`
    FOREIGN KEY (`admission_id`) REFERENCES `admissions` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_ward_rounds_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_ward_rounds_recorded_by`
    FOREIGN KEY (`recorded_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 14. Pharmacy Stock Adjustments & Expiry Audit Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `pharmacy_stock_adjustments` (
  `id` CHAR(36) NOT NULL,
  `medication_id` CHAR(36) NOT NULL,
  `adjustment_type` ENUM('Restock', 'Expired Disposal', 'Damaged', 'Audit Correction') NOT NULL,
  `quantity_delta` INT NOT NULL,
  `previous_stock` INT UNSIGNED NOT NULL DEFAULT 0,
  `new_stock` INT UNSIGNED NOT NULL DEFAULT 0,
  `batch_number` VARCHAR(80) NULL,
  `expiry_date` DATE NULL,
  `reason` VARCHAR(500) NOT NULL,
  `recorded_by` CHAR(36) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_stock_adj_med` (`medication_id`, `created_at`),
  KEY `idx_stock_adj_created` (`created_at`),
  CONSTRAINT `fk_stock_adj_med`
    FOREIGN KEY (`medication_id`) REFERENCES `medications` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_stock_adj_user`
    FOREIGN KEY (`recorded_by`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

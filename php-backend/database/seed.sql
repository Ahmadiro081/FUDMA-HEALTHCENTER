-- ============================================================================
-- MedCore HMS — Initial Reference Seed Data
-- Run AFTER schema.sql.
-- Note: No hardcoded admin passwords are included here. Create your first
-- Super Administrator via POST /api/auth/bootstrap-admin or the CLI helper.
-- ============================================================================

USE `medcore_hms`;

INSERT IGNORE INTO `departments` (`id`, `name`, `code`, `location`, `description`, `is_active`) VALUES
  ('dept-opd-0001', 'General Outpatient (OPD)', 'OPD', 'Ground Floor, Wing A', 'Primary outpatient consultations, follow-ups, and preventive care.', 1),
  ('dept-er-0002', 'Emergency & Trauma', 'ER', 'Ground Floor, Ambulance Bay', '24/7 acute stabilization, emergency triage, and rapid response.', 1),
  ('dept-lab-0003', 'Medical Diagnostics Lab', 'LAB', 'First Floor, Diagnostic Wing', 'Hematology, clinical chemistry, parasitology, and microbiology.', 1),
  ('dept-pharm-0004', 'Hospital Pharmacy', 'PHARM', 'Ground Floor, Exit Corridor', 'Controlled prescription dispensing, stock management, and patient counseling.', 1),
  ('dept-mat-0005', 'Maternal & Child Health', 'MCH', 'Second Floor, East Wing', 'Antenatal clinics, pediatrics, immunization, and postnatal care.', 1),
  ('dept-int-0006', 'Internal Medicine', 'MED', 'First Floor, Wing B', 'Chronic care management for hypertension, diabetes, and respiratory illness.', 1);

INSERT IGNORE INTO `medications` (`id`, `name`, `generic_name`, `category`, `dosage_form`, `strength`, `stock_quantity`, `reorder_level`, `expiry_date`, `unit_price`) VALUES
  ('med-0001', 'Artemether / Lumefantrine', 'Artemether-Lumefantrine', 'Antimalarial', 'Tablet', '20mg/120mg', 240, 40, '2027-09-30', 1800.00),
  ('med-0002', 'Amoxicillin / Clavulanate', 'Co-amoxiclav', 'Antibiotic', 'Tablet', '625mg', 180, 35, '2027-06-30', 2500.00),
  ('med-0003', 'Paracetamol', 'Acetaminophen', 'Analgesic', 'Tablet', '500mg', 600, 100, '2028-01-31', 350.00),
  ('med-0004', 'Amlodipine', 'Amlodipine Besylate', 'Antihypertensive', 'Tablet', '5mg', 190, 30, '2027-11-30', 1200.00),
  ('med-0005', 'Metformin', 'Metformin HCl', 'Antidiabetic', 'Tablet', '500mg', 220, 40, '2027-10-31', 950.00),
  ('med-0006', 'Omeprazole', 'Omeprazole', 'Gastrointestinal', 'Capsule', '20mg', 140, 30, '2027-08-31', 1100.00),
  ('med-0007', 'Oral Rehydration Salts', 'ORS Low-Osmolarity', 'Electrolytes', 'Sachet', '20.5g', 320, 60, '2028-04-30', 250.00),
  ('med-0008', 'Cetirizine', 'Cetirizine HCl', 'Antihistamine', 'Tablet', '10mg', 150, 25, '2027-12-31', 600.00);

INSERT IGNORE INTO `system_settings` (`id`, `hospital_name`, `clinic_address`, `registration_number`, `currency_symbol`, `currency_code`, `emergency_phone`, `clinic_hours`, `announcement`) VALUES
  (1, 'MedCore Private Clinic', '14 Unity Crescent, Victoria Island, Lagos', 'RC-482910 · HEFAMAA-0912', '₦', 'NGN', '+234 800 555 0199', 'Mon - Sun: 24/7 Emergency | 08:00 - 18:00 Outpatient', 'Digital outpatient triage, laboratory reporting, and pharmacy inventory tracking are active across all departments.');

INSERT IGNORE INTO `service_tariffs` (`id`, `code`, `name`, `category`, `unit_price`, `is_active`) VALUES
  ('tar-cons-01', 'CONS-GEN', 'General Outpatient Consultation', 'Consultation', 5000.00, 1),
  ('tar-cons-02', 'CONS-SPEC', 'Specialist Doctor Consultation', 'Consultation', 12000.00, 1),
  ('tar-lab-01', 'LAB-MP', 'Malaria Parasite (MP) Film / RDT', 'Laboratory', 2500.00, 1),
  ('tar-lab-02', 'LAB-FBC', 'Full Blood Count (FBC)', 'Laboratory', 4500.00, 1),
  ('tar-lab-03', 'LAB-FBS', 'Fasting Blood Sugar & Urinalysis', 'Laboratory', 3500.00, 1),
  ('tar-lab-04', 'LAB-WIDAL', 'Widal Typhoid Agglutination Test', 'Laboratory', 3000.00, 1),
  ('tar-proc-01', 'PROC-DRESS', 'Wound Dressing & Sterile Nursing Care', 'Procedure', 3500.00, 1),
  ('tar-proc-02', 'PROC-IV', 'IV Cannulation & Fluid Administration', 'Procedure', 4000.00, 1),
  ('tar-ward-01', 'WARD-GEN', 'General Ward Admission (Per Day)', 'Ward / Bed', 15000.00, 1);

INSERT IGNORE INTO `wards` (`id`, `name`, `code`, `ward_type`, `daily_rate`, `is_active`) VALUES
  ('ward-gen-m', 'General Male Ward', 'GMW', 'General', 15000.00, 1),
  ('ward-fem-mat', 'Female & Maternity Ward', 'FMW', 'Maternity', 18000.00, 1),
  ('ward-priv', 'Private Executive Suite', 'PRV', 'Private Suite', 35000.00, 1),
  ('ward-er-obs', 'Emergency Observation Bay', 'EOB', 'Emergency Bay', 12000.00, 1);

INSERT IGNORE INTO `beds` (`id`, `ward_id`, `bed_number`, `status`) VALUES
  ('bed-gmw-1', 'ward-gen-m', 'GMW-01', 'Available'),
  ('bed-gmw-2', 'ward-gen-m', 'GMW-02', 'Available'),
  ('bed-gmw-3', 'ward-gen-m', 'GMW-03', 'Available'),
  ('bed-gmw-4', 'ward-gen-m', 'GMW-04', 'Available'),
  ('bed-fmw-1', 'ward-fem-mat', 'FMW-01', 'Available'),
  ('bed-fmw-2', 'ward-fem-mat', 'FMW-02', 'Available'),
  ('bed-fmw-3', 'ward-fem-mat', 'FMW-03', 'Available'),
  ('bed-prv-1', 'ward-priv', 'PRV-01', 'Available'),
  ('bed-prv-2', 'ward-priv', 'PRV-02', 'Available'),
  ('bed-eob-1', 'ward-er-obs', 'EOB-01', 'Available'),
  ('bed-eob-2', 'ward-er-obs', 'EOB-02', 'Available'),
  ('bed-eob-3', 'ward-er-obs', 'EOB-03', 'Available');

# MedCore Clinic HMS — Self-Hosted PHP + MySQL Installation Guide

This package is a **single-clinic commercial software deployment** built on **React (compiled static files)** + **Plain PHP 8.1+ (PDO)** + **MySQL 8.0+ / MariaDB 10.6+**. No external SaaS database or third-party auth service is required.

---

## System Requirements

- **PHP:** 8.1, 8.2, or 8.3 with extensions: `pdo`, `pdo_mysql`, `json`, `mbstring`, `openssl`
- **Database:** MySQL 8.0+ or MariaDB 10.6+ (InnoDB engine)
- **Web Server:** Apache 2.4 (`mod_rewrite` + `mod_headers`) **or** Nginx + PHP-FPM
- **Node.js (Build machine only):** Node 18+ to run `npm run build` once before uploading `dist/`

---

## Step 1: Build the Frontend Bundle

On your computer (or build server), run:

```bash
npm install
npm run build
```

This creates the production static files inside the `dist/` folder (`dist/index.html` and `dist/assets/*`).

---

## Step 2: Create the MySQL Database & Import Schema

1. Open **phpMyAdmin** (in XAMPP, Laragon, or cPanel) or MySQL CLI.
2. Create a database named `medcore_hms` (UTF-8 `utf8mb4_unicode_ci`).
3. Import the schema and initial reference data in this exact order:
   1. `php-backend/database/schema.sql` (creates all 25 InnoDB tables)
   2. `php-backend/database/seed.sql` (seeds clinical departments, default tariffs, pharmacy items, wards/beds, and default clinic settings)

**Via MySQL CLI:**

```bash
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS medcore_hms CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -u root -p medcore_hms < php-backend/database/schema.sql
mysql -u root -p medcore_hms < php-backend/database/seed.sql
```

---

## Step 3: Configure Environment Variables (`.env`)

1. Copy `php-backend/.env.example` to `php-backend/.env`.
2. Edit `php-backend/.env` with your real MySQL credentials and a strong random 64-character `APP_SECRET`:

```ini
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=medcore_hms
DB_USER=medcore_user
DB_PASS=replace-with-strong-mysql-password

# Generate with: php -r "echo bin2hex(random_bytes(32)) . PHP_EOL;"
APP_SECRET=replace-with-64-char-random-hex-secret

APP_ENV=production
CORS_ALLOWED_ORIGIN=https://clinic.yourdomain.com
```

> **Security Note:** Never expose `php-backend/.env` inside a public web folder. The included `.htaccess` and `nginx.conf.example` explicitly block direct HTTP requests to `.env` and `.sql` files.

---

## Step 4: Choose Your Hosting Setup

### Option A — Local Testing on Windows/Mac (XAMPP or Laragon)

1. Copy the entire project into your local web folder (for example `C:\laragon\www\medcore` or `C:\xampp\htdocs\medcore`).
2. Copy the compiled contents of `dist/` (`index.html` and `assets/`) directly into `php-backend/public/`.
3. Point your Apache VirtualHost `DocumentRoot` to `.../medcore/php-backend/public`.
   - `php-backend/public/.htaccess` is already included and automatically routes `/api/*` to `index.php` and all React routes to `index.html`.
4. Ensure Apache `mod_rewrite` is enabled and `AllowOverride All` is set for the directory.
5. Restart Apache and MySQL.

### Option B — cPanel Shared Hosting

1. Upload `php-backend/` to a folder **outside** `public_html` (e.g. `/home/username/medcore-api`).
2. Upload the contents of `dist/` (`index.html` and `assets/`) plus `php-backend/public/index.php` and `php-backend/public/.htaccess` into `public_html/`.
3. In `public_html/index.php`, adjust the `require_once` base path if `php-backend/` is located outside `public_html`, **or** upload the full `php-backend/` folder and point your addon domain / subdomain document root directly to `php-backend/public/`.
4. In cPanel **MySQL Databases**, create the database + user, grant ALL PRIVILEGES, and import `schema.sql` then `seed.sql` via phpMyAdmin.

### Option C — Ubuntu / Debian Production VPS (Nginx + PHP-FPM)

1. Upload the project to `/var/www/medcore-clinic`.
2. Copy `dist/*` into `/var/www/medcore-clinic/public/`.
3. Copy `php-backend/deploy/nginx.conf.example` to `/etc/nginx/sites-available/medcore-clinic`, update `server_name` and your PHP-FPM socket version (e.g., `php8.2-fpm.sock`), enable the site, and install SSL via Certbot (`sudo certbot --nginx`).

---

## Step 5: Run the Automated Installation Verifier

Before opening the app in a browser, run the included diagnostic script:

```bash
php php-backend/bin/verify-install.php
```

Confirm that every required check reports `[PASS]` and the final line prints `RESULT: READY`.

---

## Step 6: Complete the Browser First-Time Clinic Setup Wizard

1. Open your clinic URL in a browser (e.g. `http://medcore.test` or `https://clinic.yourdomain.com`).
2. Because no Super Admin exists yet, the software automatically launches the **First-Time Clinic Setup Wizard (`/setup`)**.
3. Enter your **Clinic Name**, **Emergency Phone**, **Operating Hours**, and create the **Clinic Owner / Super Admin** account (password >= 10 characters).
4. Once completed, log in to the **Admin Desk** to:
   - Upload your **Clinic Logo**, set your **Street Address**, **License / RC Number**, and **Billing Currency** (`₦`, `$`, `₵`, `KSh`, `£`, `€`) under **Clinic Settings**.
   - Configure your **Service Price Catalog (Tariffs)**.
   - Create individual accounts for your **Nurses, Doctors, Lab Scientists, Pharmacists, and Cashiers**.

---

## Recommended Nightly Backup (Cron Job)

In addition to Super Admin's one-click JSON backup inside **Admin → Clinic Settings**, schedule an automated nightly MySQL dump on your server:

```bash
0 2 * * * mysqldump --single-transaction -u medcore_user -p'YOUR_DB_PASS' medcore_hms | gzip > /var/backups/medcore-$(date +\%F).sql.gz
```

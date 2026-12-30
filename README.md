# CBE USSD Banking Simulator (DEMO)

An Android-style mobile application prototype demonstrating the Commercial Bank of Ethiopia (CBE) `*889#` USSD Mobile Banking experience in an isolated, fictional simulation environment.

> **DEMO ONLY:** This application never connects to live CBE APIs, never processes real transactions, and never requests real banking PINs.

## Current Capabilities

- **Android-Style Customer App (`Phone` at `/`):** Single-field one-time activation screen (`Activation Code` -> `Activate`), signed credential storage on device with offline launch resilience and online revocation sync, dialer (`*889#`) matching the reference interface (dark dialer, contextual `+` icon, static dimmed handset + 4-dot `#252527` bottom USSD loading pill), backend-authoritative USSD engine supporting the full 10-item CBE main menu (`1:My Account`, `2:Transfer to CBE Account` with recipient account, recipient full name entry, amount, reason, PIN, and completion prompts, read-only `3:Beneficiary`, `10:Next`, and `1:Back` notices for reserved options `4..9`), logo-free `CBE` SMS thread/banner/Transaction Receipt view, and customer Settings (account holder name editing, ledger-backed balance configuration, PIN change with 3-attempt lockout, and session-revoking `Lock application` / `Logout` controls).
- **Private Admin Dashboard (`/admin`):** CLI-bootstrapped `ACTIVATION_ADMIN` RBAC portal featuring **Activation Management** (one-click 8-character activation code generation with 24-hour TTL and Copy button, status tracking for Unused/Activated/Expired/Revoked, and code revocation), customer inspection/suspension/deactivation, ledger-backed audited balance adjustments with clear `ADMIN`/`CUSTOMER`/`SYSTEM` actor attribution, immutable transactions with `senderName` snapshots and receipts, message monitoring, and audit logs.

## Tech Stack

- **Frontend / Mobile:** React 18, TypeScript (strict), Vite, Tailwind CSS, Capacitor (Android)
- **Backend:** NestJS 10, TypeScript (strict), Prisma ORM
- **Database:** PostgreSQL 16 (via Docker Compose)

## Prerequisites

- Node.js 22+ and npm 9+
- Docker & Docker Compose (for local PostgreSQL)

## Local Development Setup

1. **Environment files:**
   ```bash
   cp .env.example .env
   cp server/.env.example server/.env
   ```

2. **Start PostgreSQL:**
   ```bash
   docker compose up -d
   ```

3. **Install dependencies:**
   ```bash
   npm install
   cd server && npm install
   ```

4. **Generate Prisma Client & validate schema:**
   ```bash
   cd server
   npx prisma generate
   npx prisma validate
   ```

5. **Apply migrations & seed fictional demo data:**
   ```bash
   cd server
   npx prisma migrate deploy
   npx prisma db seed
   ```

6. **Bootstrap an Administrator account (for `/admin` dashboard):**
   ```bash
   cd server
   npm run admin:bootstrap -- \
     --email "admin@cbedemo.local" \
     --name "CBE Simulator Admin" \
     --phone "0900000001"
   ```
   *(You will be prompted interactively for the password with hidden input; `--password` / `-p` flags are rejected to prevent shell-history or process-list exposure. Password must be at least 12 characters with uppercase, lowercase, and numeric characters. Duplicate email/phone provisioning is rejected.)*

7. **Run unified dev servers (`5173` frontend + `3001` backend):**
   ```bash
   npm run dev:all
   ```
   - Customer Simulator: `http://localhost:5173/`
   - Private Admin Dashboard: `http://localhost:5173/admin`

8. **Run tests, builds, and typechecks:**
   ```bash
   # Frontend
   npm test && npm run typecheck && npm run build

   # Backend
   cd server && npm test && npm run typecheck && npm run build
   ```

## Documentation

- [Project Overview](docs/PROJECT_OVERVIEW.md)
- [Reference Fidelity Spec](REFERENCE_FIDELITY_SPEC.md)
- [System Architecture](docs/SYSTEM_ARCHITECTURE.md)
- [Database Design](docs/DATABASE_DESIGN.md)
- [API Design](docs/API_DESIGN.md)
- [Activation Flow](docs/ACTIVATION_FLOW.md)
- [Authentication Flow](docs/AUTHENTICATION_FLOW.md)
- [USSD Engine](docs/USSD_ENGINE.md)
- [Transaction Engine](docs/TRANSACTION_ENGINE.md)
- [Admin Dashboard](docs/ADMIN_DASHBOARD.md)
- [Development Roadmap](docs/DEVELOPMENT_ROADMAP.md)


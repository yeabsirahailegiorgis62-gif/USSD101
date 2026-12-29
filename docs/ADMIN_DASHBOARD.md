# Private Administration Dashboard (`CBE USSD Simulator`)

## 1. Purpose & Demo Isolation

The `/admin` Private Administration Dashboard provides an isolated operational control plane for managing the **CBE USSD Banking Simulator (DEMO)**:

- Accessible only at the dedicated `/admin` frontend route (separate from the customer dialer and USSD interface).
- Uses fictional simulation records stored in PostgreSQL via Prisma ORM.
- Clearly identifies all customer profiles, balances, transactions, and messages as **SIMULATED / DEMO DATA**.
- Never connects to live Commercial Bank of Ethiopia APIs, never sends real telecom SMS messages, and never exposes customer PINs, PIN hashes, password hashes, or bearer tokens.

---

## 2. Administrator Provisioning (CLI Bootstrap)

Administrator creation is restricted to a backend CLI script — there is no public HTTP admin registration endpoint.

From the `server/` directory (with PostgreSQL running and Prisma migrations applied):

```bash
cd server
npm run admin:bootstrap -- \
  --email "admin@cbedemo.local" \
  --name "CBE Simulator Admin" \
  --phone "0900000001"
```

The CLI rejects `--password` / `-p` arguments to prevent shell-history or process-list credential leakage. It reads the password via an interactive hidden terminal prompt (with confirmation) or, in non-interactive pipelines, from piped stdin or `ADMIN_PASSWORD`. You can also supply `ADMIN_EMAIL`, `ADMIN_FULL_NAME`, and `ADMIN_PHONE`.

### Bootstrap Validation Rules
- **Email:** Must be a valid email address and must not already exist (`409`/exit `1` on duplicate provisioning).
- **Phone Number:** Must match `/^09\d{8}$/` and must not conflict with an existing account.
- **Password Policy:** Minimum `12` characters containing at least one uppercase letter, one lowercase letter, and one digit; hashed with `bcryptjs`.
- **Audit Record:** Atomically creates the `ACTIVATION_ADMIN` user (`activationStatus = ACTIVATED`) and writes an immutable `ADMIN_BOOTSTRAPPED` record in `admin_audit_logs`.
- **Output Safety:** Prints only non-secret identifiers (`id`, `email`, `role`).

---

## 3. Authentication & Authorization

### Authentication Flow (`/api/admin/auth/*`)
1. Administrator submits `email` and `password` to `POST /api/admin/auth/login` (throttled to `5 req/min`).
2. `AdminAuthService` verifies:
   - User exists, `role === UserRole.ACTIVATION_ADMIN`, and `passwordHash` is configured.
   - `activationStatus === ActivationStatus.ACTIVATED`.
   - Account is not temporarily locked (`lockedUntil`).
3. Failed attempts increment `failedPinAttempts`; reaching `ADMIN_MAX_FAILED_ATTEMPTS` (`5`) triggers a temporary lockout (`429 Too Many Requests`), and locked login attempts are logged as `ADMIN_LOGIN` (`FAILURE`, `reason: "Account locked"`).
4. Successful authentication resets failed counters, creates a stateful `sessions` row (`sha256(token)`), signs a JWT containing `{ sub, sid, phoneNumber, role }`, and records an `ADMIN_LOGIN` (`SUCCESS`) audit log entry.
5. `POST /api/admin/auth/logout` immediately revokes the active `sessions` row (`revokedAt = now()`) and logs `ADMIN_LOGOUT`.

### Backend Authorization
- Every `/api/admin/*` resource route enforces class-level `@UseGuards(JwtAuthGuard, RolesGuard)` and `@Roles(UserRole.ACTIVATION_ADMIN)`.
- `JwtAuthGuard` verifies signature, `sessions` table existence, `revokedAt === null`, `expiresAt > now()`, and `user.activationStatus === ActivationStatus.ACTIVATED`.
- Customer (`DEMO_USER`) tokens are always rejected with `403 Forbidden`.
- Legacy `x-admin-key` support on `/api/activation` and `/api/accounts` configuration endpoints remains disabled by default outside explicit local development overrides.

---

## 4. Dashboard Modules (`/admin`)

- **Token Storage Trade-Off:** The `/admin` frontend currently holds its JWT bearer token in `sessionStorage` (`cbe_admin_access_token`), isolated from `localStorage` and cleared when the browser tab closes. Because `sessionStorage` remains readable by same-origin JavaScript if an XSS vulnerability occurred, strict XSS hygiene is mandatory (React escaping, zero raw HTML injection). Migrating to `HttpOnly` + `SameSite` cookies with CSRF token headers remains a candidate hardening step for deployed production builds.

1. **Dashboard Overview (`/admin`):** Displays live database totals for customers, active customers, suspended/inactive customers, accounts, successful `CBE_TRANSFER` count and total ETB value, plus recent transactions, activations, and messages.
2. **Customers (`/admin/customers`):** Paginated list searchable by full name or phone number and filterable by activation status. Customer inspection shows accounts, balances, recent transactions, recent activations, and messages—excluding credentials. Administrators can suspend or reactivate customers with a mandatory reason; suspension immediately revokes customer `sessions` and cancels active `ussd_sessions`.
3. **Activation Codes & Access Requests (`/admin/activations`):** Pending customer email access requests queue (`PENDING` / `APPROVED` / `REJECTED`) with 1-click **Issue Activation Key** (atomically provisions customer, default `SAVING` account, and bound single-use code with `ACCESS_REQUEST_APPROVED` audit log) and **Reject** workflow, paired with paginated activation records, clickable status summary KPIs (`Unused (Available)`, `Activated`, `Expired`, `Revoked`), code generation (`ttlHours` configurable, single-use plaintext box shown once at generation), lazy expiry normalization, and duplicate-guarded revocation. Never exposes stored HMAC hashes.
4. **Accounts & Ledger (`/admin/accounts`):** Paginated account inventory searchable by 13-digit account number or owner, inspecting owner metadata, balance, immutable `ledger_entries`, and `account_adjustments` clearly attributed by `actorRole` (`ADMIN` / `CUSTOMER` / `SYSTEM`) and `actorIdentifier`. Includes audited manual `CREDIT`/`DEBIT` adjustment requiring amount (`Decimal(18, 2)`), reason, and unique `idempotencyKey`.
5. **Transactions (`/admin/transactions`):** Immutable ledger-backed transaction history searchable by reference, `senderName`, recipient, `reason`, or `description` and filterable by status and date range (`from`/`to`), displaying immutable creation-time `senderName` snapshots, directional adjustments (`CUSTOMER_ADJUSTMENT` / `ADMIN_ADJUSTMENT` `CREDIT` vs `DEBIT`), receipt JSON, ledger entries, and linked SMS notifications. No transaction status mutation or deletion endpoints exist.
6. **Messages (`/admin/messages`):** Monitoring view for `CBE` in-app messages, including recipient, read/unread status, content, timestamp, and related transaction reference.
7. **Audit Logs (`/admin/audit-logs`):** Read-only, filterable history of administrative actions (`ADMIN_BOOTSTRAPPED`, `ADMIN_LOGIN`, `ADMIN_LOGOUT`, `CUSTOMER_SUSPENDED`, `CUSTOMER_REACTIVATED`, `ACTIVATION_GENERATED`, `ACTIVATION_REVOKED`, `ACCOUNT_ADJUSTMENT`) with redacted metadata.

---

## 5. Financial Integrity & Audit Logging Controls

- **Audited Balance Adjustments:** Both `POST /api/admin/accounts/:id/adjust` and customer Settings `POST /api/accounts/:id/demo-adjustment` / `PATCH /api/accounts/:id/demo-balance` delegate to `AccountsService.executeAuthoritativeBalanceAdjustment()`. It acquires an explicit row lock (`SELECT ... FROM accounts WHERE id = ... FOR UPDATE`), validates active account status (for customer adjustments) and non-negative resulting balance, updates balance atomically, and records distinct actor attribution (`actorRole: ADMIN` with `adminUserId`, vs `actorRole: CUSTOMER` with `adminUserId = null` and `TransactionType.CUSTOMER_ADJUSTMENT`), immutable `LedgerEntry`, `AccountAdjustment`, and `AdminAuditLog` inside one Prisma `$transaction`.
- **Light Theme Contrast Isolation:** `<AdminApp />` wraps `/admin` in `.admin-light-theme` (`color-scheme: light` and explicit light input/select backgrounds in `src/index.css`) so the customer app's dark dialer `:root { color-scheme: dark }` never darkens admin form controls.
- **Idempotency:** Repeating an adjustment with identical payload and `idempotencyKey` returns the original result cleanly; reusing the key with different target/amount/reason/type returns `409 Conflict`.
- **Secret Redaction:** `AdminAuditService` strips keys including `password`, `passwordHash`, `pin`, `pinHash`, `token`, `accessToken`, `tokenHash`, `activationCode`, `activationCodeHash`, and `secret` before persisting `metadata`.
- **Audit-Log Immutability & PostgreSQL Role Separation:** Neither `/api/admin/transactions` nor `/api/admin/audit-logs` exposes update or delete handlers or service mutation methods (append-only application behavior). In the current Docker Compose local environment, the application connects as PostgreSQL role `cbe_demo` (`usesuper = t`), so database-level `BEFORE UPDATE/DELETE` triggers are omitted to allow clean integration test teardown and would be bypassable by a superuser anyway. For production deployment, create a dedicated non-superuser runtime DB role granted only `SELECT, INSERT` on `admin_audit_logs` alongside an append-only `BEFORE UPDATE OR DELETE` trigger owned by a separate migration role.

---

## 6. Running Locally

1. Start PostgreSQL (`docker compose up -d` inside workspace root or using existing compose setup).
2. Ensure Prisma migrations are up to date:
   ```bash
   cd server
   npx prisma migrate deploy
   ```
3. Bootstrap an administrator using `npm run admin:bootstrap` (see Section 2).
4. Start both frontend (`http://localhost:5173`) and backend (`http://localhost:3001`):
   ```bash
   npm run dev:all
   ```
5. Open `http://localhost:5173/admin` in a browser and sign in with the bootstrapped administrator email and password.





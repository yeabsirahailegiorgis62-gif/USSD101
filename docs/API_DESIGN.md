# API Design (NestJS REST API)

All endpoints are prefixed with `/api`, enforce strict DTO validation (`whitelist: true`, `forbidNonWhitelisted: true`), and return consistent JSON envelopes:

```json
{
  "success": true,
  "message": "Operation description",
  "data": {}
}
```

Errors are formatted by `AllExceptionsFilter`:

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation or domain error message",
  "timestamp": "2026-12-26T19:00:00.000Z"
}
```

---

## 1. Health & Environment

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ status: "ok", mode: "DEMO", service: "cbe-ussd-simulator-api" }`. |

---

## 2. Activation Module (`/api/activation`)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/activation/generate` | `AdminAuthGuard` | Generates a unique 8-character alphanumeric single-use code (24h default TTL), stores HMAC-SHA256 hash, returns plaintext code once. |
| `POST` | `/api/activation/verify` | Public (`10 req/min` throttle) | Validates 8-character code existence, expiration, revocation, and unused state. |
| `POST` | `/api/activation/activate` | Public (`10 req/min` throttle) | Atomically claims an `AVAILABLE` code, provisions/activates demo user & saving account, and issues a signed `activationCredential` (+ session `accessToken`). |
| `POST` | `/api/activation/credential-status` | Public | Verifies the signed `activationCredential` and synchronizes revocation/active status with PostgreSQL. |
| `GET` | `/api/activation/status` | `JwtAuthGuard` | Returns the authenticated user's activation status and history. |
| `GET` | `/api/activation/admin/history` | `AdminAuthGuard` | Lists activation records (optionally filtered by `?userId=`). |
| `POST` | `/api/activation/revoke` | `AdminAuthGuard` | Revokes an activation code (and optionally the user's activation + active sessions). |

---

## 3. Authentication Module (`/api/auth`)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/pin/setup` | Public (Rate-limited) | Sets initial 4-digit PIN (`/^\d{4}$/`) for an activated user without a PIN; stores bcrypt hash. |
| `POST` | `/api/auth/pin/verify` | Public (Rate-limited) | Verifies 4-digit PIN, enforces failed-attempt lockout (`429` after 3 failures), creates DB `Session`, returns `{ accessToken, expiresAt, user }`. |
| `POST` | `/api/auth/pin/change` | `JwtAuthGuard` (`10 req/min` throttle) | Verifies `currentPin` (`400` on mismatch, `429` lockout after 3 failures), rejects identical `newPin`, updates `pinHash` transactionally, and revokes all other active sessions for the user. |
| `POST` | `/api/auth/logout` | `JwtAuthGuard` | Revokes the active `Session` row (`revokedAt = now()`). |

---

## 4. Users Module (`/api/users`)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/users/me` | `JwtAuthGuard` | Returns authenticated user's safe profile and accounts (excludes `pinHash`). |
| `PATCH` | `/api/users/me` | `JwtAuthGuard` | Updates `fullName` / `phoneNumber` for the authenticated user only. |
| `GET` | `/api/users` | `AdminAuthGuard` | Lists activated demo users for the activation administrator. |

---

## 5. Accounts Module (`/api/accounts`)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/accounts` | `JwtAuthGuard` | Lists active/inactive fictional accounts belonging to the authenticated user. |
| `GET` | `/api/accounts/:id` | `JwtAuthGuard` | Retrieves account details only if owned by the authenticated user (`403` otherwise). |
| `POST` | `/api/accounts/:id/demo-adjustment` | `JwtAuthGuard` (`20 req/min` throttle) | Customer demo delta `CREDIT`/`DEBIT` executed via `AccountsService.executeAuthoritativeBalanceAdjustment` (`FOR UPDATE` lock, negative-balance guard, `Transaction`, `LedgerEntry`, `AccountAdjustment`, `AdminAuditLog`, idempotency key). |
| `PATCH` | `/api/accounts/:id/demo-balance` | `JwtAuthGuard` (`20 req/min` throttle) | Customer Settings target-balance calibration (`{ newBalance, reason?, idempotencyKey }`); locks account `FOR UPDATE`, computes signed difference (`CREDIT` or `DEBIT`) via `executeAuthoritativeBalanceAdjustment`, and records transaction, ledger, adjustment, and audit rows without transfer receipts. |
| `PATCH` | `/api/accounts/:id/status` | `AdminAuthGuard` | Activates or deactivates a fictional account (`isActive`). |

> Note: The legacy `PATCH /api/accounts/:id/balance` endpoint remains removed (`404`); all balance edits flow through `POST /api/admin/accounts/:id/adjust`, `POST /api/accounts/:id/demo-adjustment`, or `PATCH /api/accounts/:id/demo-balance`.

---

## 6. USSD Module (`/api/ussd`)

All USSD endpoints require `JwtAuthGuard` (`Authorization: Bearer <accessToken>`). See [USSD_ENGINE.md](USSD_ENGINE.md) for full request/response contracts.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/ussd/session/start` | `JwtAuthGuard` | Validates `*889#`, creates a PostgreSQL-backed `UssdSession` (`isPinVerified = false`), and starts directly at `PIN_INPUT` (`Welcome to CBE Mobile Banking.\nPlease enter your PIN to login:`). |
| `POST` | `/api/ussd/session/input` | `JwtAuthGuard` | Processes menu/PIN input for an owned active `UssdSession`, handles Back navigation, and queries owned accounts/mini-statements/beneficiaries. |
| `POST` | `/api/ussd/session/cancel` | `JwtAuthGuard` | Cancels an owned active `UssdSession` (`status = CANCELLED`). |
| `GET` | `/api/ussd/session/:sessionId` | `JwtAuthGuard` | Retrieves the current screen or terminal status for an owned `UssdSession`. |

---

## 7. Transactions & Messages Modules (`/api/transactions`, `/api/messages`)

All endpoints require `JwtAuthGuard` (`Authorization: Bearer <accessToken>`). See [TRANSACTION_ENGINE.md](TRANSACTION_ENGINE.md) for concurrency, idempotency, and receipt details.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/transactions` | `JwtAuthGuard` | Lists transactions owned by the authenticated user with immutable `senderName` snapshots and signed adjustment directions (`CREDIT` / `DEBIT`). |
| `GET` | `/api/transactions/:id/receipt` | `JwtAuthGuard` | Retrieves the committed receipt for an owned transaction (`403` otherwise). |
| `POST` | `/api/transactions/resolve-recipient` | `JwtAuthGuard` (`10 req/min` throttle) | Validates destination format (`\d{13}` or `0[79]\d{8}`), rejects inactive/self/ambiguous targets, classifies `REGISTERED` vs `EXTERNAL_DEMO`, and accepts optional sender-entered recipient names without identity verification or leaking holder names/IDs. |
| `POST` | `/api/transactions/transfer` | `JwtAuthGuard` | Executes an idempotent atomic transfer after banking PIN verification (`20 req/min` throttle). |
| `GET` | `/api/messages` | `JwtAuthGuard` | Lists simulated `CBE DEMO` SMS notifications for the authenticated user. |
| `GET` | `/api/messages/:id` | `JwtAuthGuard` | Retrieves a single owned message (`403` otherwise). |
| `PATCH` | `/api/messages/:id/read` | `JwtAuthGuard` | Marks an owned message as read. |

---

## 8. Admin Module (`/api/admin`)

See [ADMIN_DASHBOARD.md](ADMIN_DASHBOARD.md) for provisioning, RBAC, and audit logging details. Resource endpoints enforce `JwtAuthGuard` + `RolesGuard` + `@Roles(UserRole.ACTIVATION_ADMIN)`.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/admin/auth/login` | Public (`5 req/min` throttle) | Authenticates an `ACTIVATION_ADMIN` with email + password, enforces failed-attempt lockout, creates `Session`. |
| `GET` | `/api/admin/auth/me` | `ACTIVATION_ADMIN` JWT | Returns authenticated administrator profile. |
| `POST` | `/api/admin/auth/logout` | `ACTIVATION_ADMIN` JWT | Revokes the active administrator `Session` and logs `ADMIN_LOGOUT`. |
| `GET` | `/api/admin/dashboard` | `ACTIVATION_ADMIN` JWT | Returns operational metrics and recent transactions, activations, and messages. |
| `GET` | `/api/admin/customers` | `ACTIVATION_ADMIN` JWT | Paginated customer search (`?search=&status=&page=&limit=`). |
| `GET` | `/api/admin/customers/:id` | `ACTIVATION_ADMIN` JWT | Returns customer profile, accounts, transactions, activations, and messages. |
| `PATCH` | `/api/admin/customers/:id/status` | `ACTIVATION_ADMIN` JWT | Suspends or reactivates a customer with mandatory `reason`; revokes active sessions on suspend. |
| `POST` | `/api/admin/customers/:id/deactivate` | `ACTIVATION_ADMIN` JWT | Deactivates an activated account (`activationStatus = REVOKED`), revokes activation codes, invalidates sessions, cancels USSD sessions, and logs `CUSTOMER_DEACTIVATED`. |
| `GET` | `/api/admin/activations` | `ACTIVATION_ADMIN` JWT | Normalizes expired unused codes to `EXPIRED`, lists activation code records without hashes (`?search=&status=&page=&limit=`), and returns `summary` counts (`available`, `activated`, `expired`, `revoked`). |
| `POST` | `/api/admin/activations/generate` | `ACTIVATION_ADMIN` JWT | Generates a single-use 8-character activation code (default 24h TTL) and records `ACTIVATION_GENERATED` audit log. |
| `POST` | `/api/admin/activations/:id/revoke` | `ACTIVATION_ADMIN` JWT | Revokes an unused or active activation (`400` if already `REVOKED`) and records `ACTIVATION_REVOKED` audit log. |
| `GET` | `/api/admin/accounts` | `ACTIVATION_ADMIN` JWT | Paginated account directory (`?search=&isActive=&page=&limit=`). |
| `GET` | `/api/admin/accounts/:id` | `ACTIVATION_ADMIN` JWT | Returns account details, recent ledger entries, and recent balance adjustments including `actorRole`, `actorIdentifier`, and `actorUser`. |
| `POST` | `/api/admin/accounts/:id/adjust` | `ACTIVATION_ADMIN` JWT | Executes an atomic, idempotent, `FOR UPDATE` row-locked `CREDIT`/`DEBIT` with `LedgerEntry`, `AccountAdjustment` (`actorRole: ADMIN`), and `AdminAuditLog`. |
| `GET` | `/api/admin/transactions` | `ACTIVATION_ADMIN` JWT | Searches/filters immutable transactions by ref, sender (`senderName`), recipient, `reason`, or `description` (`?search=&status=&from=&to=&page=&limit=`). |
| `GET` | `/api/admin/transactions/:id` | `ACTIVATION_ADMIN` JWT | Returns transaction detail, receipt JSON, ledger entries, and messages. |
| `GET` | `/api/admin/messages` | `ACTIVATION_ADMIN` JWT | Monitors simulated `CBE DEMO` messages (`?search=&isRead=&page=&limit=`). |
| `GET` | `/api/admin/audit-logs` | `ACTIVATION_ADMIN` JWT | Reads immutable admin audit logs (`?search=&actionType=&outcome=&page=&limit=`). |

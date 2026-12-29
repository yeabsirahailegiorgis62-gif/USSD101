# Activation Flow

## 1. Activation Code Lifecycle

```text
GENERATED ──► AVAILABLE ──► USED ──► ACTIVATED
                  │
                  ├──► EXPIRED  (past expiresAt)
                  └──► REVOKED  (admin revocation)
```

- **GENERATED:** Created internally by `ActivationService.generateCode()` using `crypto.randomBytes` (`CBE-XXXX-XXXX`). Only the keyed HMAC-SHA256 hash (`activationCodeHash`) is stored.
- **AVAILABLE:** Immediately transitioned on issuance and ready for single-use verification/activation.
- **USED:** Atomically claimed inside `prisma.$transaction` via `updateMany({ where: { id, status: AVAILABLE } })` to prevent concurrent double-use.
- **ACTIVATED:** Bound to one `userId` and optional `installationId`, with `activatedAt` recorded and `User.activationStatus` set to `ACTIVATED`.
- **EXPIRED / REVOKED:** Rejected with `410 Gone`. Reused codes are rejected with `409 Conflict`. Before computing administrator overview statistics or paginated `/api/admin/activations` listings, `ActivationService.expireStaleAvailableCodes()` lazily transitions past-due `GENERATED` / `AVAILABLE` rows to `EXPIRED`.
- **Duplicate Revocation Guard:** Attempting to revoke an already `REVOKED` activation record is rejected cleanly with `400 Bad Request`.

---

## 2. Endpoints & Sequence

1. **Customer Access Request (`POST /api/activation/request`, `GET /api/activation/request-status`):** New users submit their email (and optional full name / 10-digit `09...` mobile number) requesting access from the administrator (`PENDING -> APPROVED | REJECTED`). Status lookup returns non-secret workflow state only (`PENDING`, `APPROVED`, `REJECTED`), never plaintext keys.
2. **Admin Review & Approval (`GET /api/admin/access-requests`, `POST /api/admin/access-requests/:id/approve`, `POST /api/admin/access-requests/:id/reject`):** Protected by `ACTIVATION_ADMIN` JWT RBAC. Approving atomically creates/links the customer (`DEMO_USER`), assigns a unique `09...` mobile number if omitted, opens an active `SAVING` account (`1000...`, default `ETB 25,000.00`), issues a single-use `CBE-XXXX-XXXX` key bound to that user (`AVAILABLE`), and records `ACCESS_REQUEST_APPROVED` in `admin_audit_logs`.
3. **Generate (`POST /api/activation/generate` & `POST /api/admin/activations/generate`)** — Admin-only (`AdminAuthGuard` or `ACTIVATION_ADMIN` JWT). Returns the plaintext code once to the administrator (never retrievable afterward).
4. **Verify (`POST /api/activation/verify`)** — Public (`10 req/min` throttle). Checks validity, expiration, revocation, and prior use without consuming the code.
5. **Activate (`POST /api/activation/activate`)** — Public (`10 req/min` throttle). Atomically claims an `AVAILABLE` code, resolves user by `userId`, `phoneNumber`, `email`, or bound requester `record.userId`, transitions `USED -> ACTIVATED`, and sets `User.activationStatus = ACTIVATED`.
6. **Status (`GET /api/activation/status`, `/api/activation/installation-status`, `/api/admin/activations`)** — Authenticated customer status (`status`), installation routing check (`installation-status`), and admin lifecycle directory with `{ available, activated, expired, revoked }` KPI summary counts.
7. **Revoke (`POST /api/activation/revoke` & `POST /api/admin/activations/:id/revoke`)** — Admin-only. Marks activation `REVOKED` (rejecting already-revoked codes), records revocation timestamp/reason, and optionally revokes the user's `activationStatus` and active `Session` rows.

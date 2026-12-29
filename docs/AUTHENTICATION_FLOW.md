# Authentication Flow

## 1. PIN Security Model

- Fictional 4-digit PINs (`/^\d{4}$/`) are hashed with `bcryptjs` (`BCRYPT_SALT_ROUNDS`, default `10`).
- Plaintext PINs are never persisted, returned, or logged.
- `pinHash` is excluded from all API projections.
- Rate limiting is enforced globally (`180 req/min`) and tightened on `/api/auth/pin/setup` (`5 req/min`), `/api/auth/pin/verify` (`10 req/min`), and `/api/auth/pin/change` (`10 req/min`).

---

## 2. Authentication & Lockout Sequence

1. **PIN Setup (`POST /api/auth/pin/setup`):**
   - Requires `User.activationStatus === ACTIVATED` and `pinHash === null`.
   - Hashes and stores the 4-digit PIN.
2. **PIN Verification (`POST /api/auth/pin/verify`):**
   - Checks `activationStatus === ACTIVATED` and `lockedUntil`.
   - If `lockedUntil > now`, returns `429 Too Many Requests` with remaining seconds.
   - Compares PIN with `bcrypt.compare`.
   - **On failure:** Increments `failedPinAttempts`. At `PIN_MAX_FAILED_ATTEMPTS` (default `3`), sets `lockedUntil = now + PIN_LOCKOUT_MINUTES` (default `5` minutes) and returns `429 Too Many Requests`.
   - **On success:** Resets `failedPinAttempts = 0` and `lockedUntil = null`, creates a `Session` row storing `sha256(token)`, and returns `{ accessToken, expiresAt, user }`.
3. **PIN Change (`POST /api/auth/pin/change`):**
   - JWT-protected (`10 req/min` throttle). Verifies `currentPin` using the same 3-attempt lockout counter (returning `400 Bad Request` on current-PIN mismatch so active caller sessions remain intact until `429` lockout, while revoked or expired caller JWTs return `401 Unauthorized` and immediately clear the stored token to re-authenticate).
   - Rejects identical `newPin === currentPin`, updates `pinHash` inside a database transaction (`FOR UPDATE` user row lock), and atomically revokes all other active `Session` records for the customer while keeping the caller's verified current session active.
4. **Logout & Lock Application (`POST /api/auth/logout`):**
   - JWT-protected. Both `Logout` and the customer 3-dot menu `Lock application` action call `POST /api/auth/logout`, setting `Session.revokedAt = now()`, clearing client tokens/state, requiring PIN re-entry on next unlock, and preserving all simulated demo profile, account balance, and transaction records.


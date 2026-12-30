# Authentication Flow

## 1. Shared App Login & Credential Storage

- **Endpoint:** `POST /api/auth/login` (`10 req/min` rate limit via `@Throttle`).
- **Password Security:** Stored in PostgreSQL `users.passwordHash` using `bcryptjs` (`BCRYPT_SALT_ROUNDS`, default `10`), provisioned persistently via Prisma migration and `prisma db seed`. Plaintext passwords are never stored in frontend source code, never persisted on devices, and never exposed in API responses or logs.
- **Persistent Device Session:** Successful authentication creates a PostgreSQL `Session` row (`expiresIn: '30d'`) and returns `{ accessToken, expiresAt, user }`. The mobile client saves only the token (`accessToken`) and cached user profile via Android `KeyStore` AES-GCM encrypted preferences (`SecureStoragePlugin`) / web `localStorage`.
- **Automatic Restore & Logout:** Reopening the app restores the saved session offline immediately without forcing a login prompt. When online, `GET /api/users/me` confirms session/account validity; explicit `401`/`403` returns to Login, while network/cold-start unavailability keeps the local session intact. `Logout` (`POST /api/auth/logout`) revokes that device's session record in PostgreSQL, clears local device storage, and returns to the Login screen.

---

## 2. Internal USSD & Banking PIN Security Model

- Fictional 4-digit banking PINs (`/^\d{4}$/`) for `*889#` USSD operations and `Settings -> Change PIN` are hashed with `bcryptjs`.
- Rate limiting is enforced globally (`180 req/min`) and tightened on `/api/auth/login` (`10 req/min`), `/api/auth/pin/verify` (`10 req/min`), and `/api/auth/pin/change` (`10 req/min`).
- **Banking PIN Change (`POST /api/auth/pin/change`):** JWT-protected (`10 req/min`). Verifies `currentPin` using the 3-attempt lockout counter, updates `pinHash` inside a database transaction (`FOR UPDATE`), and revokes other active sessions while preserving the caller's verified current session.

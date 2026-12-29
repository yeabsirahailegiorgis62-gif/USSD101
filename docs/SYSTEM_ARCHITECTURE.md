# System Architecture

## 1. High-Level Architecture

The CBE USSD Banking Simulator follows a decoupled **Client–Server Architecture** packaged for web preview and Android via Capacitor:

```text
+-------------------------------------------------------------------+
|               Frontend & Mobile Shell (Capacitor)                 |
|  React + TypeScript (strict) + Vite + Tailwind CSS                |
|                                                                   |
|  [UI Layer]  Dialer | USSD Dialog | SMS Banner | Settings         |
|      |                                                            |
|  [Client State Layer]  useUssdSession | AppContext | AuthContext  |
|      |                                                            |
|  [Service Layer]  REST API Client (/api/*)                        |
+---------------------------------+---------------------------------+
                                  | HTTPS / JSON (REST)
+---------------------------------v---------------------------------+
|                 Backend API Server (NestJS)                       |
|  ValidationPipe | Auth Guards | Domain Modules                    |
|                                                                   |
|  activation | users | authentication | accounts |                 |
|  transactions | beneficiaries | notifications                     |
|                                 |                                 |
|                            Prisma ORM                             |
+---------------------------------+---------------------------------+
                                  |
+---------------------------------v---------------------------------+
|                     PostgreSQL Database                           |
|  users | activations | accounts | transactions |                  |
|  beneficiaries | messages                                         |
+-------------------------------------------------------------------+
```

---

## 2. Architectural Boundaries

### A. UI Layer (`src/components/`, `src/features/*/components`)
- **Responsibilities:** Rendering the black Android dialer, rounded dark-gray USSD dialog (`Cancel` / `Send`), Android-style keyboard/input behavior, top SMS notification banners, and demo settings.
- **Constraint:** Zero banking rules, fee calculations, or PIN verification logic inside React components.

### B. Client State & Interaction Layer (`src/features/ussd/useUssdSession.ts`, `src/store/`, `src/hooks/`)
- **Responsibilities:** Managing client session/auth state, dispatching `/api/ussd/session/*` transitions, enforcing configured 3–5s USSD loading timing with `AbortController` timeouts, and rendering server-supplied screen definitions without duplicating banking logic.

### C. Data & Service Layer (`src/services/`, `src/types/`)
- **Responsibilities:** Typed REST API clients communicating with the NestJS backend, mapping DTOs, and storing active customer/admin bearer tokens in tab-scoped `sessionStorage`.

### D. Backend Layer (`server/src/modules/`)
- **Responsibilities:** Activation code verification, bcrypt PIN hashing & lockout protection, authoritative balance checks, atomic transaction execution (`Prisma.$transaction`), server-side fee/VAT calculation, and simulated SMS message creation.
- **Constraint:** Frontend calculations are never trusted; all monetary mutations are validated and executed server-side using `Decimal(18, 2)`.

---

## 3. Module Structure

### Frontend (`src/`)
- `src/app/` — Root application shell and route split (`/` customer Android shell vs `/admin` private dashboard wrapped in `.admin-light-theme` CSS contrast isolation).
- `src/features/admin/` — Private administration login, sidebar layout, overview metrics, customer, activation, account/ledger, transaction, message, and audit-log pages.
- `src/components/` — Shared UI primitives (including `DemoBanner`).
- `src/features/` — Domain-isolated feature modules:
  - `activation/` — Demo activation screen and state.
  - `dialer/` — Android-style `*889#` dialer keypad, call button, contextual header (`+` Add-to-contact on input, Search, 3-dot menu), and recents/contacts placeholders.
  - `ussd/` — `useUssdSession` controller hook, `USSDDialog` (with `window.visualViewport` keyboard adaptation), `USSDLoading` (bottom `#252527` 4-dot toast), `USSDInput`, `USSDActionButtons`, and `engine/ussdEngine.types.ts`.
  - `authentication/` — Fictional 4-digit PIN entry and session auth.
  - `accounts/` — Account listing and balance inquiry views.
  - `transfers/` — CBE Account, Own Account, and Other Transfers flows.
  - `beneficiaries/` — Saved recipient management.
  - `airtime/` — Simulated airtime top-up flow.
  - `utilities/` — Simulated utility/bill payments (for menu item `10:Next` extensions).
  - `messages/` — Dark reference SMS conversation inbox (`CBE DEMO`), `View all >` full-message scrollable reader, `Copy text`, and receipt inspection.
  - `notifications/` — In-app top-of-screen `CBE DEMO` SMS toast banner (`InAppSmsBanner` with leading-sender deduplication).
  - `settings/` — Customer demo settings: owner-name update (`PATCH /api/users/me`), ledger-backed balance calibration (`PATCH /api/accounts/:id/demo-balance` and `POST /api/accounts/:id/demo-adjustment`), PIN change (`POST /api/auth/pin/change` with `Cancel PIN Edit`), and `Lock application` / `Logout` backend session revocation.
- `src/hooks/`, `src/services/`, `src/store/`, `src/types/`, `src/utils/` — Cross-cutting hooks, API clients, state management, shared TypeScript types, and formatters.

### Backend (`server/src/`)
- `modules/activation/` — Activation code issuance (seeded/admin) and verification.
- `modules/users/` — Fictional user profile management.
- `modules/authentication/` — PIN setup, bcrypt verification, lockout policy, session tokens.
- `modules/accounts/` — Fictional account queries and balance management.
- `modules/transactions/` — Atomic CBE-to-CBE transfers, `PendingTransfer` lifecycle, immutable `LedgerEntry`, `Receipt` generation, and mini statements.
- `modules/beneficiaries/` — Read-only saved beneficiary listing and details scoped by `userId`.
- `modules/ussd/` — Backend-authoritative USSD session engine (`UssdSession` persistence, state transitions, menu rendering, PIN verification gate).
- `modules/notifications/` — Simulated `CBE DEMO` SMS persistence and inbox APIs (`/api/messages`).
- `modules/admin/` — Private `ACTIVATION_ADMIN` authentication (`/api/admin/auth/*`), operational dashboard analytics, customer suspension, activation lifecycle, audited balance adjustments, immutable transaction/message inspection, and audit logging (`/api/admin/*`).
- `common/` — Shared DTOs, decorators, filters, guards, and pipes.
- `config/` — Typed `@nestjs/config` configuration.
- `database/` — Global `DatabaseModule` and `PrismaService`.

---

## 4. Backend-Authoritative USSD Engine

The USSD session state machine executes exclusively on the backend in `server/src/modules/ussd/` (`UssdService`, `UssdSessionService`, `UssdMenuService`):

- **Persistence & State Tracking (`ussd_sessions`):** Tracks `currentStateId`, `history` stack, `draftData` (never stores PINs), `isPinVerified`, `status` (`ACTIVE | COMPLETED | CANCELLED | EXPIRED`), and sliding `120s` TTL (`expiresAt`).
- **Frontend Rendering (`src/features/ussd/`):** Consumes server responses via `/api/ussd/session/*` using `ussdEngine.types.ts` display types only; it never evaluates business rules, recipient identities, fees, or PIN verification locally.
- **Full Workflow Specification:** See [USSD_ENGINE.md](USSD_ENGINE.md).

---

## 5. Security & Demo Isolation Controls

1. **No Live Bank Integration:** Zero network calls to external CBE endpoints.
2. **Credential Hashing:** 4-digit demo PINs are hashed with `bcryptjs`; single-use activation codes are hashed with keyed HMAC-SHA256. Plaintext credentials are never persisted or returned.
3. **Stateful Session Management:** Issued JWTs are backed by a `sessions` table (`sha256(token)`), enabling immediate server-side revocation on logout or admin revocation.
4. **PIN Lockout & Rate Limiting:** Global `ThrottlerGuard` (`180 req/min`), tightened endpoint throttles (`10 req/min` on `/api/activation/verify`, `/api/activation/activate`, and `/api/transactions/resolve-recipient`; `5 req/min` on `/api/admin/auth/login` and `/api/auth/pin/setup`; `10 req/min` on `/api/auth/pin/verify`; `20 req/min` on `/api/transactions/transfer`), plus account lockout (`429 Too Many Requests` for 5 minutes after 3 failed customer PIN attempts or 5 failed admin password attempts).
5. **Role-Based & Ownership Authorization:** `JwtAuthGuard`, `RolesGuard`, `@Roles(UserRole.ACTIVATION_ADMIN)` on `/api/admin/*`, `AdminAuthGuard` (`x-admin-key` disabled by default in production), and strict `userId` ownership checks on `/api/users/me`, `/api/accounts/:id`, `/api/ussd/*`, `/api/transactions/*`, and `/api/messages/*`.
6. **Admin Audit Trail:** `AdminAuditService` records CLI bootstrapping, admin logins/logouts, customer status changes, activation issuance/revocation, and atomic `AccountAdjustment` mutations (`CUSTOMER_DEMO_BALANCE_CONFIG` / `ACCOUNT_ADJUSTMENT`) with secret key redaction.
7. **Server-Side Authority:** Balance checks, authoritative ledger-backed balance adjustments (`AccountsService.executeAuthoritativeBalanceAdjustment`), service charge, VAT, transfer destination classification (`REGISTERED` vs `EXTERNAL_DEMO`), and reference number generation occur exclusively in NestJS + PostgreSQL.
8. **Visible Demo Labeling:** Persistent `DemoBanner` in the UI and `APP_MODE=DEMO` in API health/responses.
9. **Input Validation:** Global NestJS `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`) rejects unexpected fields, and `AllExceptionsFilter` standardizes error responses.
10. **Verification Coverage:** Vitest + Testing Library frontend suite (`npm test`) and NestJS/Prisma/Supertest Jest suite (`cd server && npm test`), verified across 8 portrait viewports (`320×568`–`1366×768`) plus landscape mobile in Chromium.


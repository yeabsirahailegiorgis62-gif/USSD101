# Development Roadmap

## Phase 1: Engineering Foundation (Completed)
- Repository initialization and Git workflow setup.
- Frontend scaffolding (React, TypeScript strict mode, Vite, Tailwind CSS, Capacitor).
- Backend scaffolding (NestJS, TypeScript strict mode, Prisma ORM, PostgreSQL Docker config).
- Modular folder structure (`src/features/*`, `server/src/modules/*`).
- Initial Prisma database schema (`User`, `Activation`, `Account`, `Transaction`, `Beneficiary`, `Message`) with `Decimal(18, 2)` monetary precision.
- Core `UssdStateMachine` engine types, menu config, and state-machine skeleton.
- Architecture, database, API, and roadmap documentation.

---

## Phase 2: Database Migrations, Seed Data & Auth/Activation Backend (Completed)
- PostgreSQL configured via Docker Compose (`cbe_ussd_demo_postgres`).
- Initial Prisma migration (`init`, `audit_pin_setup_token`) and idempotent demo seed (`Abebe Kebede`, `0912345678`, 2 accounts, 3 beneficiaries).
- Implemented `ActivationModule`, `AuthenticationModule`, `UsersModule`, `AccountsModule`, and Phase 02.1 security audit fixes.

---

## Phase 3: Android Dialer, USSD Dialog UI & Auth Integration (Completed)
- Built dark Android-style dialer (`src/features/dialer/`), reusable `USSDDialog` / `USSDLoading` / `USSDInput` / `USSDActionButtons`, bottom navigation, and three-dot menu.
- Wired startup routing (`ACTIVATION` -> `PIN_SETUP` -> `PIN_AUTH` -> `DIALER`) against backend session & installation checks.

---

## Phase 4: Backend-Driven USSD Banking Engine (Completed)
- Added `UssdSession` Prisma model (`add_ussd_sessions` migration) and `UssdModule` (`start`, `input`, `cancel`, `status`).
- Implemented Initial Menu (`1. Login`, `2. Exit`), Mobile Banking PIN verification reusing `AuthenticationService`, 10-item CBE Main Menu, full `1. My Account` (`Balance Inquiry`, `Mini Statement`, `Account Details`), `3. Beneficiary` (`View Beneficiaries`, `Beneficiary Details`), and `10. Next` (`Other Services`).
- Connected frontend `useUssdSession` and `USSDDialog` to `/api/ussd/session/*`.

---

## Phase 5: Secure Transaction Processing Engine (Completed)
- Extended Prisma schema (`Transaction` updates, `LedgerEntry`, `Receipt`, `PendingTransfer`, `Message` links) and seeded fictional recipient accounts (`Hana Mohammed`, `Dawit Tesfaye`, `Meron Bekele`).
- Implemented atomic CBE-to-CBE transfers with deterministic row-level locking (`FOR UPDATE`), `Prisma.Decimal` precision, database-enforced idempotency, receipts, and `CBE DEMO` SMS notifications.
- Integrated option `2. Transfer to CBE Account` into `UssdMenuService` and upgraded the `Messages` tab with SMS listing, read state, and receipt viewing.

---

## Phase 6: Secure Private Admin Dashboard (Completed)
- Extended Prisma schema (`add_admin_audit_and_adjustments` migration) with `SUSPENDED` activation status, `ADMIN_ADJUSTMENT` transaction type, admin credentials (`email`, `passwordHash`), `AccountAdjustment`, and `AdminAuditLog`.
- Added CLI admin bootstrap provisioning (`npm run admin:bootstrap`) with strict password validation and duplicate prevention.
- Built `AdminModule` (`/api/admin/*`) with `ACTIVATION_ADMIN` JWT + RBAC enforcement, dashboard metrics, customer search/suspension, activation generation/revocation, atomic row-locked audited account adjustments, immutable transaction/receipt inspection, message monitoring, and audit logs.
- Implemented the isolated `/admin` React dashboard UI with dark-navy sidebar and role/session separation.

---

## Audit & Reference Stabilization Cycle (Phases 01–06 Completed)
- Aligned `*889#` directly to reference PIN login (`Welcome to CBE Mobile Banking.\nPlease enter your PIN to login:`), `Key:Label` menu formatting, `9:CBEBirr`, reference transfer prompts, and `Completed ETB... Service Charge ... VAT (15%)...` + `1:Back`.
- Enforced mandatory manual recipient full-name entry & exact normalized verification (`TRANSFER_RECIPIENT_NAME_INPUT`) plus unambiguous `09\d{8}` phone/account recipient lookup.
- Replaced status bar Wi-Fi icon with simulated mobile-data indicator (`4G` + data arrows); upgraded `USSDLoading` to reference 2×2 4-dot toast with configurable 3–5s duration and `AbortController` timeout/cancel safety.
- Upgraded `MessagesScreen` to reference dark `CBE DEMO` thread + `View all >` detail view with guaranteed `min-h-0` long-message scrolling + `InAppSmsBanner`.
- Implemented customer Settings owner-name editing and ledger-backed balance adjustments (`POST /api/accounts/:id/demo-adjustment`), hardened `bootstrap-admin` CLI hidden password prompting (rejecting `--password`), added Vitest frontend suite (`npm test`), and verified 9 responsive viewports in Chromium.

---

## Phase 06.1: Security & Documentation Remediation (Completed)
- **P1 Recipient TOCTOU Fix:** Added `RecipientVerificationStatus` + snapshot columns (`recipientUserId`, `verifiedRecipientName`, `recipientVerificationStatus`, `recipientVerifiedAt`) onto `PendingTransfer` via Prisma migration (`20261227190000_bind_recipient_identity_verification`), re-validated live recipient identity and ownership inside `executeTransfer()` `FOR UPDATE` locks, and blocked `MANUAL_UNVERIFIED` / `NAME_MISMATCH`.
- **P1 Balance Consolidation:** Removed unused legacy `PATCH /api/accounts/:id/balance` (`404`), and unified admin + customer balance adjustments into `AccountsService.executeAuthoritativeBalanceAdjustment()`.
- **P2 Disclosure & Throttling:** Restricted `POST /api/transactions/resolve-recipient` to require `{ accountNumber, recipientFullName, sourceAccountId? }`, throttled (`10 req/min`), and return uniform `400` responses without disclosing holder names; added `10 req/min` throttles on `/api/activation/verify` and `/api/activation/activate`.
- **Documentation & Regression Suite:** Synchronized architecture, database, USSD, transaction, API, and admin docs; added regression specs and live verification checks.

---

## Phase 7: Complete CBE Account Transfer (Completed)
- Preserved the exact 10-option Main Menu (`1:My Account` ... `9:CBEBirr`, `10:Next`), `1:My Account` flows, read-only `3:Beneficiary`, and `10:Next` (`Other Services`) without deleting or expanding reserved scopes.
- Standardized unavailable service responses for reserved Options `4..9` (`Own Account Transfer`, `CBE Fast Loan`, `ATM Cash Out`, `Airtime`, `Other Transfers`, `CBEBirr`) and `10 -> 1` (`CBE Birr`) to display a demo-unavailable notice with `1:Back` returning to the previous menu without creating transactions or changing balances.
- Completed Option `2:Transfer to CBE Account` verification & UX: `TRANSFER_PIN_INPUT` supports `0:Back` alongside `Cancel`/`back` for mobile numeric keypads, `TRANSFER_REASON_INPUT` aborts cleanly to `TRANSFER_FAILED` if recipient identity drifts, and `TRANSFER_SUCCESS` includes `Receipt Ref: RCP-XXXXXXXX (Demo Only)`.
- Verified all 20 Option 2 transfer/negative/concurrency/navigation scenarios across backend Jest tests, frontend Vitest tests, live Vite-proxied API runs, and 9 Chromium viewports while preserving seeded demo data.

---

## Phase 8: Transfer System Correction & Account Settings (Completed)
- Added non-destructive Prisma migration (`20261227210000_phase08_unverified_external_transfers`) introducing `TransferDestinationType` (`REGISTERED` | `EXTERNAL_DEMO`), `UserRole.SYSTEM_CLEARING`, `AccountType.EXTERNAL_CLEARING`, nullable legacy verification fields on `PendingTransfer`, and `PendingTransfer.recipientAccountNumber` / `recipientName`.
- Removed mandatory recipient-name verification gating and intermediate confirmation screen from Option 2 so recipient full-name entry advances directly to `Enter Amount`, accepting mismatched and arbitrary entered names cleanly.
- Supported both registered fictional accounts and unregistered external demo recipients (`EXTERNAL_DEMO`) cleared atomically via system-controlled `EXT-CLEARING-ETB` (`AccountType.EXTERNAL_CLEARING`) without crediting unrelated customer accounts.
- Implemented target-balance Settings endpoint (`PATCH /api/accounts/:id/demo-balance`) via `AccountsService.executeAuthoritativeBalanceAdjustment` computing signed `CREDIT`/`DEBIT` deltas under `FOR UPDATE` locks, plus hardened customer holder name validation (`PATCH /api/users/me`) and Settings/AccountInfo/Receipt UI sync.

---

## Phase 08.1: Security, Ledger & Audit Corrections (Completed)
- Added Prisma migration (`20261228183000_phase08_1_audit_snapshots_and_actor_roles`) introducing `AdjustmentActorRole` (`ADMIN`, `CUSTOMER`, `SYSTEM`), `TransactionType.CUSTOMER_ADJUSTMENT`, immutable `Transaction.senderName` snapshot (backfilled strictly from existing `receipts."receiptData"->>'fromOwnerName'`), nullable `AccountAdjustment.adminUserId`, and `actorRole` / `actorUserId` / `actorIdentifier`.
- Corrected positive vs negative balance adjustment directions (`CREDIT` on balance increase, `DEBIT` on balance decrease) across API transaction history, USSD Mini Statement, ledger entries, and Admin dashboard (`C1`).
- Separated adjustment actor attribution (`ADMIN` vs `CUSTOMER` vs `SYSTEM`) so customer UUIDs are never persisted in `adminUserId`, preserved existing admin audit records, and rendered clear actor badges in Admin Accounts & Transactions (`C2`).
- Persisted immutable `senderName` snapshots on transactions so customer profile renames never rewrite historical transaction/receipt sender identities (`C3`), and expanded Admin transaction search to match `reason`, `description`, and `senderName`.

---

## Phase 9: Settings, PIN Management, Activation Admin & Reference Fidelity (Completed)
- Created `REFERENCE_FIDELITY_SPEC.md` from direct frame-by-frame inspection of the supplied CBE reference videos/screenshot and tuned dialer (`#000000`, contextual `+`/caret, `#349e84` call circle), bottom `#252527` 4-dot `USSD code running...` toast, `#252527` `USSDDialog` (`window.visualViewport` keyboard adaptation), 3-dot menu, and `InAppSmsBanner` prefix deduplication.
- Preserved customer Settings owner-name editing & target balance calibration while completing PIN change management (`POST /api/auth/pin/change` `10 req/min` throttle, current-PIN `400` validation with 3-attempt lockout sharing, `401` session revocation/expiry ejection, transactional multi-session revocation, `Cancel PIN Edit`), and backend session revocation on `Lock application` / `Logout` (`D1`–`D4`).
- Completed `/admin/activations` operational management with clickable status KPIs (`available`, `activated`, `expired`, `revoked`), customer dropdown selector, copyable single-use code alert, `expireStaleAvailableCodes()` lazy normalization, duplicate-revoke guards, clear status filters, and `.admin-light-theme` form input contrast isolation (`D5`).

---

## Phase 10: Remaining Menus & Android Capacitor Packaging (Upcoming)
- Implement `4. Own Account Transfer`, `7. Airtime`, `8. Other Transfers`, `5. CBE Fast Loan`, `6. ATM Cash Out`, `9. CBE Birr`, and expanded Beneficiary CRUD.
- Initialize Capacitor Android project (`npx cap add android`) and verify on Android emulator/device.


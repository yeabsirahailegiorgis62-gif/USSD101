# Secure Transaction Processing Engine (`TransactionsModule`)

## 1. Transaction Architecture

The Phase 05 transaction engine implements backend-authoritative, ACID-compliant CBE-to-CBE transfers across:
- `TransactionsService` (`server/src/modules/transactions/transactions.service.ts`)
- `TransactionsController` (`/api/transactions/*`)
- `NotificationsService` & `NotificationsController` (`/api/messages/*`)
- `UssdMenuService` (`TRANSFER_SOURCE_ACCOUNT` -> `TRANSFER_SUCCESS` / `TRANSFER_FAILED`)

All financial validation, fee calculation, balance locking, ledger recording, receipt generation, and simulated SMS creation execute exclusively on the backend inside PostgreSQL.

---

## 2. Transfer Lifecycle

```text
PENDING (Created after Reason entry for REGISTERED or EXTERNAL_DEMO target, expiresAt = +120s)
   │
   ├──► CANCELLED (User cancels session or navigates Back/edits details)
   ├──► EXPIRED   (Past expiresAt before confirmation)
   ├──► FAILED    (Invalid state during submission; zero mutation)
   └──► PROCESSING (Atomically claimed inside prisma.$transaction)
           │
           ├──► CONFIRMED / SUCCESS (Sender Debit, Registered or Clearing Credit, Ledger, Receipt, SMS committed)
           └──► ROLLBACK on error (No balance change, no ledger/receipt/SMS created)
```

---

## 3. Database Transaction Boundaries

Every confirmed transfer runs inside a single `prisma.$transaction`:
1. Atomic `PendingTransfer` claim (`PENDING -> PROCESSING` guarded by `id`, `userId`, `idempotencyKey`).
2. Credit destination selection: registered recipient account (`REGISTERED`) OR system external clearing account `EXT-CLEARING-ETB` (`EXTERNAL_DEMO`, ensured idempotently before locking).
3. Deterministic row-level locking (`SELECT ... FROM accounts WHERE id IN (...) ORDER BY id ASC FOR UPDATE`).
4. Revalidation of source ownership, active statuses on source & target accounts, registered recipient activation status (when `REGISTERED`), and `sourceBalance >= totalDebit`.
5. Conditional atomic source debit (`balance >= totalDebit`, `decrement: totalDebit`) and credit (`increment: amount`) on the registered recipient OR `EXT-CLEARING-ETB` clearing account.
6. `Transaction` creation (`SUCCESS`, unique `referenceNumber: CBE-XXXXXXXX`, unique `idempotencyKey`, immutable `senderName` snapshot captured from `sourceAccount.user.fullName`, `destinationType: REGISTERED | EXTERNAL_DEMO`; `recipientUserId = null` & `recipientAccountId = null` for external transfers).
7. Two balanced immutable `LedgerEntry` records (`DEBIT` on sender, `CREDIT` on registered account or `EXT-CLEARING-ETB`).
8. `Receipt` creation (`RCP-XXXXXXXX`, including `referenceNumber`, `fromOwnerName`, `fromAccountLabel`, `fromAccountNumber`, `toRecipientName`, `toAccountNumber`, `amount`, `serviceCharge`, `vat`, `totalDebit`, `currency`, `reason`, `status`).
9. `Message` creation (`sender: "CBE"`, formatted matching the CBE transfer SMS structure without live external URLs).
10. `PendingTransfer` transition (`CONFIRMED`, `transactionId`).

If any step fails, PostgreSQL rolls back the entire transaction atomically.

---

## 4. Ledger & External Clearing Design

`ledger_entries` (`LedgerEntry`) stores immutable accounting lines (`id`, `transactionId`, `accountId`, `entryType: DEBIT | CREDIT`, `amount Decimal(18,2)`, `currency`, `createdAt`) with `onDelete: Restrict`. Historical ledger rows are never updated or deleted.

For unregistered destinations (`EXTERNAL_DEMO`), a single system-controlled user (`role: SYSTEM_CLEARING`, `phoneNumber: SYSTEM_EXTERNAL_CLEARING`) and clearing account (`accountNumber: EXT-CLEARING-ETB`, `accountType: EXTERNAL_CLEARING`) absorb balancing `CREDIT` entries without crediting any customer account, while `Transaction.recipientAccountId` and `Transaction.recipientUserId` stay `NULL` and manual balance adjustments against `EXTERNAL_CLEARING` are rejected (`400`).

---

## 5. Balance Invariants

- All monetary values use PostgreSQL `DECIMAL(18, 2)` and `Prisma.Decimal` (never JavaScript floating-point arithmetic).
- `Total Debit = Transfer Amount + Service Charge + VAT + Disaster Recovery`
- `Source New Balance = Source Old Balance - Total Debit` (never negative)
- `Recipient New Balance = Recipient Old Balance + Transfer Amount`

---

## 6. Fee Configuration

Default tiered transfer fee schedule (cents added for larger transfers while preserving zero fees on small transfers `<= ETB 50.00` when `TRANSFER_SERVICE_CHARGE="0.00"`):
- `<= ETB 50.00`: `Service Charge = 0.00`, `VAT (15%) = 0.00`, `Disaster Recovery (5%) = 0.00` (`Total Fee = 0.00`)
- `ETB 50.01 – 500.00`: `Service Charge = 0.50`, `VAT (15%) = 0.08`, `Disaster Recovery (5%) = 0.03` (`Total Fee = 0.61`, e.g., `130.00 -> 130.61`)
- `ETB 500.01 – 5,000.00`: `Service Charge = 1.00`, `VAT (15%) = 0.15`, `Disaster Recovery (5%) = 0.05` (`Total Fee = 1.20`)
- `> ETB 5,000.00`: `Service Charge = 2.00`, `VAT (15%) = 0.30`, `Disaster Recovery (5%) = 0.10` (`Total Fee = 2.40`)

Environment overrides in `server/src/config/app.config.ts`:
- `TRANSFER_SERVICE_CHARGE` (default `"0.00"`; when `> 0`, overrides the tiered schedule)
- `TRANSFER_VAT_RATE` (default `"0.00"`, falls back to `"0.15"` for tiered fees)
- `TRANSFER_MAX_AMOUNT` (default `"100000.00"`)
- `PENDING_TRANSFER_TTL_SECONDS` (default `120`)

---

## 7. Idempotency Strategy

- Each transfer review generates a unique `idempotencyKey` (`randomUUID()`) persisted on `pending_transfers` (`@unique`) and propagated onto `transactions` (`@unique`).
- Duplicate/retried confirmation requests with the same `pendingTransferId` and `idempotencyKey` verify PIN & ownership and return the original committed receipt (`idempotentReplay: true`) without debiting again.
- Reusing an `idempotencyKey` with a different `pendingTransferId` is rejected with `409 Conflict`.

---

## 8. Concurrency Protection

- **Deadlock Prevention:** Both source and recipient `accounts` rows are locked via `SELECT ... FOR UPDATE` sorted deterministically by `id ASC`.
- **Double-Spend Prevention:** Even under simultaneous transfers from the same source account, the second request waits on the row lock, sees the updated balance, and fails cleanly with `400 Insufficient balance` when funds are exhausted.

---

## 9. PIN Verification

- Final confirmation delegates to `AuthenticationService.verifyBankingPinForUser(userId, pin)`, reusing bcrypt comparison and the 3-attempt 5-minute lockout (`429`).
- Direct calls to `POST /api/transactions/transfer` also require `pin` in `ExecuteTransferDto`, preventing PIN bypass.

---

## 10. Pending Transfer Expiration

- `PendingTransfer.expiresAt` defaults to 120 seconds from review creation.
- Confirming an expired `PendingTransfer` marks it `EXPIRED` and rejects execution (`410 Gone` / `TRANSFER_FAILED`).

---

## 11. Receipt & SMS Generation

- `Receipt` (`RCP-XXXXXXXX`) records committed backend values (`Transaction status`, `From`, `To`, `Date`, `Reference`, `Reason`, `Service Charge`, `VAT`, `Total`) retrievable via `GET /api/transactions/:id/receipt` (owner-restricted) and `Messages -> View all > -> View Receipt`, while `TRANSFER_SUCCESS` renders the exact concise CBE USSD completion response.
- `Message` (`sender: "CBE"`) records the notification inside the same database transaction using the exact CBE transfer SMS format (`Dear {sender} You have successfully transferred ... from account 1**XXXX to account 1**XXXX ({recipientName}). Service charge of ... and VAT(15%) of ... and Disaster Recovery(5%) of ... with total of ... Your current balance is ... Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-...  for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6`, rendered in-app without external browser navigation), accessible via `GET /api/messages`, `GET /api/messages/:id`, and `PATCH /api/messages/:id/read`.

---

## 12. Error Handling

- Insufficient balance, inactive accounts, invalid recipients, malformed amounts (`<= 0`, `> 2` decimals, `> max`), and invalid reasons return clear `400`/`404` responses without revealing internal stack traces or other customers' accounts.
- Cross-user access to pending transfers, receipts, or messages returns `403 Forbidden`.

---

### Recipient Destination Classification & Privacy Boundary
- `TransactionsService.resolveTransferDestination` accepts 13-digit account numbers and `09`/`07` 10-digit mobile numbers: active activated customer accounts resolve internally as `REGISTERED`, unknown targets route internally to `EXT-CLEARING-ETB` (`EXTERNAL_DEMO`) without exposing internal clearing labels in user-facing UI, and malformed, self-account, inactive/suspended registered accounts, and ambiguous multi-account phones are rejected cleanly.
- `POST /api/transactions/resolve-recipient` classifies transfer eligibility without returning registered holder names directly over the standalone REST probe.

---

## 13. API Endpoints

- `GET /api/transactions` — Lists authenticated user's transactions.
- `GET /api/transactions/:id/receipt` — Retrieves committed receipt for owned transaction.
- `POST /api/transactions/resolve-recipient` — Throttled (`10 req/min`); validates destination format & optional source ownership, classifies `REGISTERED` vs `EXTERNAL_DEMO`, and returns destination metadata without verifying or leaking registered holder names.
- `POST /api/transactions/transfer` — Executes idempotent atomic transfer (`pendingTransferId`, `idempotencyKey`, `pin`) (`20 req/min` throttle).
- `POST /api/accounts/:id/demo-adjustment` & `PATCH /api/accounts/:id/demo-balance` — Customer Settings ledger-backed delta adjustment (`CREDIT`/`DEBIT`) and target-balance calibration (`SET_BALANCE` computing signed diff) delegating to `AccountsService.executeAuthoritativeBalanceAdjustment` (`FOR UPDATE` row lock, `TransactionType.CUSTOMER_ADJUSTMENT` with directional `CREDIT`/`DEBIT`, separated `actorRole: CUSTOMER` & `adminUserId: null`, immutable `senderName` snapshot, `LedgerEntry`, `AccountAdjustment`, `AdminAuditLog`, and idempotency key).
- Historical identity preservation (`Phase 08.1`): `Transaction.senderName` is persisted at creation time (and historical rows backfilled strictly from `receiptData->>'fromOwnerName'`), ensuring profile renames never overwrite historical transaction summaries, USSD Mini Statements, or receipts.
- `GET /api/messages`, `GET /api/messages/:id`, `PATCH /api/messages/:id/read` — Simulated SMS inbox & read receipts.


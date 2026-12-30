# Database Design (PostgreSQL + Prisma)

## 1. Design Principles

- **Precision Financial Storage:** All monetary columns (`balance`, `amount`, `serviceCharge`, `vat`, `totalDebit`, `previousBalance`, `resultingBalance`) use PostgreSQL `DECIMAL(18, 2)` via Prisma `Decimal` (`@db.Decimal(18, 2)`). Floating-point types (`Float`/`DOUBLE PRECISION`) are strictly avoided.
- **Credential Hashing:** `User.pinHash` and `User.passwordHash` store salted `bcryptjs` hashes; `Activation.activationCodeHash` stores a keyed `HMAC-SHA256` digest; `Session.tokenHash` stores a `SHA-256` digest. Plaintext secrets are never persisted.
- **Referential Integrity:** Accounts and transactions enforce foreign-key constraints (`onDelete: Restrict` on `sourceAccount` to preserve audit trails).
- **Fictional Data Only:** All seeded records represent fictional demo customers and accounts.

---

## 2. Entity-Relationship Overview

```text
User (1) ----< (N) Activation
User (1) ----< (N) Session
User (1) ----< (N) UssdSession
User (1) ----< (N) Account
User (1) ----< (N) PendingTransfer [user / sender]
User (1) ----< (N) PendingTransfer [recipientUser, optional]
User (1) ----< (N) Beneficiary
User (1) ----< (N) Message
User (1) ----< (N) AccountAdjustment [adminUser / actorUser, optional]
User (1) ----< (N) AdminAuditLog [adminUser, optional]

Account (1) ----< (N) Transaction [sourceAccount]
Account (1) ----< (N) Transaction [recipientAccount, optional]
Account (1) ----< (N) LedgerEntry
Account (1) ----< (N) AccountAdjustment
Transaction (1) ----< (N) LedgerEntry
Transaction (1) ---- (0..1) Receipt
Transaction (1) ----< (N) Message
Transaction (1) ---- (0..1) PendingTransfer
Transaction (1) ---- (0..1) AccountAdjustment
```

---

## 3. Table Specifications (`server/prisma/schema.prisma`)

### `users` (`User`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `fullName` | `String` | Fictional customer display name |
| `phoneNumber` | `String` | Unique, simulated MSISDN |
| `email` | `String?` | Unique, administrator login identifier |
| `pinHash` | `String?` | Bcrypt hash of 4-digit fictional customer PIN |
| `passwordHash` | `String?` | Bcrypt hash of strong administrator password |
| `role` | `UserRole` | `DEMO_USER` (default), `ACTIVATION_ADMIN`, or `SYSTEM_CLEARING` |
| `activationStatus` | `ActivationStatus` | `PENDING`, `GENERATED`, `AVAILABLE`, `USED`, `ACTIVATED`, `EXPIRED`, `REVOKED`, `SUSPENDED` |
| `failedPinAttempts` | `Int` | Default `0`, used for demo lockout policy |
| `lockedUntil` | `DateTime?` | Temporary lockout timestamp |
| `createdAt` | `DateTime` | Default `now()` |
| `updatedAt` | `DateTime` | Auto-updated |

### `sessions` (`Session`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `userId` | `UUID` | Foreign key -> `users.id` (Cascade) |
| `tokenHash` | `String` | Unique SHA-256 hash of issued JWT |
| `expiresAt` | `DateTime` | Session expiration timestamp |
| `revokedAt` | `DateTime?` | Populated on logout or admin revocation |
| `createdAt` | `DateTime` | Default `now()` |

### `activations` (`Activation`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `activationCodeHash` | `String` | Unique HMAC-SHA256 hash of activation code |
| `phoneNumber` | `String?` | Normalized target phone number (`09...` / `07...`) bound to the code |
| `intendedFullName` | `String?` | Optional customer name recorded at generation |
| `status` | `ActivationStatus` | `GENERATED`, `AVAILABLE`, `USED`, `ACTIVATED`, `EXPIRED`, `REVOKED` |
| `expiresAt` | `DateTime` | Expiration timestamp |
| `usedAt` | `DateTime?` | Timestamp when claimed |
| `activatedAt` | `DateTime?` | Set when successfully activated |
| `revokedAt` | `DateTime?` | Set when revoked by admin |
| `revokedReason` | `String?` | Optional revocation reason |
| `installationId` | `String?` | Bound device/installation identifier |
| `createdByAdminId` | `String?` | Admin identifier that generated the code |
| `createdAt` | `DateTime` | Default `now()` |
| `userId` | `UUID?` | Optional FK -> `users.id` (SetNull) |

### `accounts` (`Account`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `userId` | `UUID` | Foreign key -> `users.id` (Cascade) |
| `accountNumber` | `String` | Unique fictional 13-digit account number |
| `accountType` | `AccountType` | `SAVING`, `CURRENT`, or `EXTERNAL_CLEARING` |
| `balance` | `Decimal(18, 2)` | Default `0.00` |
| `currency` | `String` | Default `"ETB"` |
| `isActive` | `Boolean` | Default `true` |
| `createdAt` | `DateTime` | Default `now()` |
| `updatedAt` | `DateTime` | Auto-updated |

### `transactions` (`Transaction`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `referenceNumber` | `String` | Unique simulated ref (`CBE-XXXXXXXX`) |
| `idempotencyKey` | `String?` | Unique idempotency key for committed transfers/adjustments |
| `senderUserId` | `String?` | Optional FK -> `users.id` (`SetNull`) |
| `senderName` | `String?` | Immutable snapshot of sender's `fullName` captured at transaction creation |
| `recipientUserId` | `String?` | Optional FK -> `users.id` (`SetNull`) |
| `sourceAccountId` | `UUID` | Foreign key -> `accounts.id` (`Restrict`) |
| `recipientAccountId` | `UUID?` | Optional FK -> `accounts.id` (`SetNull`) |
| `recipientAccountNumber` | `String?` | Stored for registered or external demo targets |
| `recipientName` | `String` | Sender-entered or fictional recipient display name |
| `destinationType` | `TransferDestinationType` | `REGISTERED` (default) or `EXTERNAL_DEMO` |
| `amount` | `Decimal(18, 2)` | Transfer/payment principal |
| `serviceCharge` | `Decimal(18, 2)` | Default `0.00` |
| `vat` | `Decimal(18, 2)` | Default `0.00` (configured VAT amount) |
| `totalDebit` | `Decimal(18, 2)` | Default `0.00` (`amount + serviceCharge + vat`) |
| `currency` | `String` | Default `"ETB"` |
| `transactionType` | `TransactionType` | `CBE_TRANSFER`, `OWN_ACCOUNT_TRANSFER`, `OTHER_TRANSFER`, `AIRTIME_TOPUP`, `ATM_CASH_OUT`, `CBE_BIRR_TRANSFER`, `ADMIN_ADJUSTMENT`, `CUSTOMER_ADJUSTMENT` |
| `reason` | `String?` | Optional validated transfer/adjustment reason |
| `description` | `String?` | Optional ledger/summary description |
| `status` | `TransactionStatus` | `PENDING`, `SUCCESS`, `COMPLETED`, `FAILED`, `REVERSED` (default `SUCCESS`) |
| `createdAt` | `DateTime` | Default `now()` |
| `completedAt` | `DateTime?` | Timestamp set when committed |

### `beneficiaries` (`Beneficiary`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `userId` | `UUID` | Foreign key -> `users.id` (Cascade) |
| `fullName` | `String` | Fictional beneficiary name |
| `accountNumber` | `String` | Unique per `userId` (`@@unique([userId, accountNumber])`) |
| `createdAt` | `DateTime` | Default `now()` |

### `messages` (`Message`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `userId` | `UUID` | Foreign key -> `users.id` (Cascade) |
| `transactionId` | `UUID?` | Optional FK -> `transactions.id` (`SetNull`) |
| `sender` | `String` | Default `"CBE DEMO"` |
| `messageBody` | `String` | Simulated SMS notification text |
| `messageType` | `String` | Default `"TRANSFER_NOTIFICATION"` |
| `isRead` | `Boolean` | Default `false` |
| `createdAt` | `DateTime` | Default `now()` |

### `ledger_entries` (`LedgerEntry`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `transactionId` | `UUID` | FK -> `transactions.id` (`Restrict`) |
| `accountId` | `UUID` | FK -> `accounts.id` (`Restrict`) |
| `entryType` | `LedgerEntryType` | `DEBIT` or `CREDIT` (immutable) |
| `amount` | `Decimal(18, 2)` | Exact ledger amount |
| `currency` | `String` | Default `"ETB"` |
| `createdAt` | `DateTime` | Default `now()` |

### `receipts` (`Receipt`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `transactionId` | `UUID` | Unique FK -> `transactions.id` (`Restrict`) |
| `receiptReference` | `String` | Unique (`RCP-XXXXXXXX`) |
| `receiptData` | `Json` | Structured receipt details |
| `createdAt` | `DateTime` | Default `now()` |

### `pending_transfers` (`PendingTransfer`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `userId` | `UUID` | FK -> `users.id` (`Cascade`) |
| `ussdSessionId` | `UUID?` | Optional FK -> `ussd_sessions.id` (`SetNull`) |
| `sourceAccountId` | `UUID` | FK -> `accounts.id` (`Restrict`) |
| `destinationType` | `TransferDestinationType` | `REGISTERED` (default) or `EXTERNAL_DEMO` |
| `recipientUserId` | `UUID?` | Optional FK -> `users.id` (`Restrict`); `NULL` for external demo recipients |
| `recipientAccountId` | `UUID?` | Optional FK -> `accounts.id` (`Restrict`); `NULL` for external demo recipients |
| `recipientAccountNumber` | `String?` | Destination 13-digit account number or mobile number |
| `recipientName` | `String?` | Sender-entered recipient full name (not matched against DB holder identity) |
| `verifiedRecipientName` | `String?` | Nullable legacy snapshot column retained from Phase 06.1 (unused in Phase 08) |
| `recipientVerificationStatus` | `RecipientVerificationStatus?` | Nullable legacy enum retained for historical rows (not required in Phase 08) |
| `recipientVerifiedAt` | `DateTime?` | Nullable legacy timestamp retained for historical rows |
| `amount` | `Decimal(18, 2)` | Principal transfer amount |
| `serviceCharge` | `Decimal(18, 2)` | Configured service charge |
| `vat` | `Decimal(18, 2)` | Configured VAT |
| `totalDebit` | `Decimal(18, 2)` | `amount + serviceCharge + vat` |
| `currency` | `String` | Default `"ETB"` |
| `reason` | `String` | Validated transfer reason |
| `idempotencyKey` | `String` | Unique per pending transfer confirmation |
| `status` | `PendingTransferStatus` | `PENDING`, `PROCESSING`, `CONFIRMED`, `CANCELLED`, `EXPIRED`, `FAILED` |
| `expiresAt` | `DateTime` | Pending confirmation expiration |
| `transactionId` | `UUID?` | Unique FK -> `transactions.id` once confirmed |
| `createdAt` | `DateTime` | Default `now()` |
| `updatedAt` | `DateTime` | Auto-updated |

### `ussd_sessions` (`UssdSession`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `userId` | `UUID` | Foreign key -> `users.id` (Cascade) |
| `ussdCode` | `String` | Dialed USSD code (`*889#`) |
| `currentStateId` | `String` | Active menu/input state identifier |
| `history` | `Json` | Ordered array of previous state IDs for Back navigation |
| `draftData` | `Json` | Transient workflow selections (never stores raw PINs) |
| `isPinVerified` | `Boolean` | Default `false`; must be `true` before banking menus |
| `status` | `UssdSessionStatus` | `ACTIVE`, `COMPLETED`, `CANCELLED`, `EXPIRED` |
| `expiresAt` | `DateTime` | Sliding expiration timestamp (default 120s TTL) |
| `lastActivityAt` | `DateTime` | Updated on every state transition |
| `createdAt` | `DateTime` | Default `now()` |
| `updatedAt` | `DateTime` | Auto-updated |

### `account_adjustments` (`AccountAdjustment`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `accountId` | `UUID` | Foreign key -> `accounts.id` (`Restrict`) |
| `adminUserId` | `UUID?` | Optional FK -> `users.id` (`SetNull`); populated **only** for `ADMIN` adjustments (`NULL` for `CUSTOMER` / `SYSTEM`) |
| `actorRole` | `AdjustmentActorRole` | `ADMIN` (default), `CUSTOMER`, or `SYSTEM` |
| `actorUserId` | `UUID?` | Authenticated initiating actor user ID (`admin.userId` or `customer.userId`) |
| `actorIdentifier` | `String?` | Snapshotted actor email (`ADMIN`) or customer phone (`CUSTOMER`) |
| `transactionId` | `UUID` | Unique FK -> `transactions.id` (`Restrict`) |
| `adjustmentType` | `LedgerEntryType` | `CREDIT` or `DEBIT` |
| `amount` | `Decimal(18, 2)` | Positive adjustment magnitude |
| `previousBalance` | `Decimal(18, 2)` | Account balance prior to adjustment |
| `resultingBalance` | `Decimal(18, 2)` | Account balance after adjustment |
| `reason` | `String` | Mandatory justification (`reason`) |
| `idempotencyKey` | `String` | Unique actor-scoped key preventing duplicate adjustments |
| `createdAt` | `DateTime` | Default `now()` |

### `admin_audit_logs` (`AdminAuditLog`)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `adminUserId` | `UUID?` | Optional FK -> `users.id` (`SetNull`) |
| `adminIdentifier` | `String` | Email or identifier associated with action (admin email or customer phone for `CUSTOMER_DEMO_BALANCE_CONFIG`) |
| `actionType` | `String` | Event code (e.g., `ADMIN_BOOTSTRAPPED`, `ADMIN_LOGIN`, `CUSTOMER_SUSPENDED`, `ACCOUNT_ADJUSTMENT`, `CUSTOMER_DEMO_BALANCE_CONFIG`) |
| `targetType` | `String` | Target domain entity (`USER`, `ACTIVATION`, `ACCOUNT`, `AUTH_SESSION`) |
| `targetId` | `String?` | Optional target record UUID |
| `outcome` | `String` | `SUCCESS` or `FAILURE` (default `SUCCESS`) |
| `metadata` | `Json?` | Secret-redacted structured context |
| `createdAt` | `DateTime` | Default `now()` |


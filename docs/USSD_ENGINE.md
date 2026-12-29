# Backend-Driven USSD Engine (`UssdModule`)

## 1. USSD Architecture

The USSD simulator follows a **backend-authoritative state machine** architecture:

- **Backend (`server/src/modules/ussd/`):**
  - `UssdController` (`/api/ussd/*`, protected by `JwtAuthGuard` and `ThrottlerGuard`).
  - `UssdService` (orchestrates session creation directly into `PIN_INPUT`, input transitions, PIN failure/lockout handling, cancellation, and status retrieval).
  - `UssdSessionService` (persists `UssdSession` state in PostgreSQL via Prisma, enforces `userId` ownership and 120-second inactivity expiration).
  - `UssdMenuService` (renders reference-matched CBE menus/prompts and processes state transitions across `PIN_INPUT`, `MAIN_MENU`, `MY_ACCOUNT`, `BENEFICIARY_MENU`, `TRANSFER_*`, and `OTHER_SERVICES`).
- **Frontend (`src/features/ussd/`):**
  - `useUssdSession` calls `/api/ussd/session/*` via `ussdService`, enforces the configurable 3–5 second loading indicator (`VITE_USSD_LOADING_DURATION_MS=3200`) alongside `AbortController` timeouts (`15s`), prevents stale overwrites/duplicate submits, and renders `USSDDialog` / `USSDInput` / `USSDActionButtons` / `USSDLoading`.
  - The frontend never verifies banking PINs, computes balances, or mutates USSD state locally.

---

## 2. State Machine Design

```text
IDLE (Dial *889#)
  │  (3–5s USSDLoading bottom pill: "USSD code running...")
  ▼
PIN_INPUT ("Welcome to CBE Mobile Banking.\nPlease enter your PIN to login:")
  │  (verified via AuthenticationService)
  ▼
MAIN_MENU (1:My Account ... 9:CBEBirr | 10:Next)
  ├── 1 ─► MY_ACCOUNT ─► ACCOUNT_SELECTION ─► BALANCE_RESULT / MINI_STATEMENT / ACCOUNT_DETAILS
  ├── 2 ─► TRANSFER_SOURCE_ACCOUNT ("Transfer from CBE Account")
  │         ─► TRANSFER_RECIPIENT_INPUT ("Please enter Phone OR account you want to transfer")
  │         ─► TRANSFER_RECIPIENT_NAME_INPUT ("Enter recipient full name:")
  │         ─► TRANSFER_AMOUNT_INPUT ("... Saving Account-XXXX ... Enter Amount")  [shows entered receiver name]
  │         ─► TRANSFER_REASON_INPUT ("... Saving Account XXXX ... Amount:... Enter Reason")
  │         ─► TRANSFER_PIN_INPUT ("... Remark:... \n\nEnter PIN to pay" — Cancel | Send only)
  │         ─► TRANSFER_SUCCESS ("Completed ETB... transfer From ... to ...-XXXX. To ... Service Charge 0.0\nVAT(15%)0.0" + 1:Back) / TRANSFER_FAILED / TRANSFER_CANCELLED
  ├── 3 ─► BENEFICIARY_MENU ─► BENEFICIARY_LIST ─► BENEFICIARY_DETAILS (read-only preserved)
  ├── 10 ► OTHER_SERVICES ─► 1:CBE Birr (unavailable preview, 1:Back) / 2:Help (1:Back) / 3:Back
  └── 4,5,6,7,8,9 ─► SERVICE_PLACEHOLDER ("This service is currently unavailable.", 1:Back)
```

---

## 3. Menu Structure (Reference Format `{key}:{label}`)

- **PIN Prompt (`*889#`):**
  `Welcome to CBE Mobile Banking.\nPlease enter your PIN to login:`
- **Main Banking Menu:**
  1. `1:My Account`
  2. `2:Transfer to CBE Account`
  3. `3:Beneficiary`
  4. `4:Own Account Transfer` *(placeholder)*
  5. `5:CBE Fast Loan` *(placeholder)*
  6. `6:ATM Cash Out` *(placeholder)*
  7. `7:Airtime` *(placeholder)*
  8. `8:Other Transfers` *(placeholder)*
  9. `9:CBEBirr` *(placeholder)*
  10. `10:Next`
- **My Account Menu:** `1:Balance Inquiry`, `2:Mini Statement`, `3:Account Details`, `4:Back`
- **Beneficiary Menu:** `1:View Beneficiaries`, `2:Back`
- **Other Services Menu (`10:Next`):** `1:CBE Birr`, `2:Help`, `3:Back`

---

## 4. API Endpoints

All `/api/ussd/*` endpoints require `Authorization: Bearer <accessToken>` (`JwtAuthGuard`).

- `POST /api/ussd/session/start` — Validates `*889#`, creates a `UssdSession` (`isPinVerified = false`), and opens `PIN_INPUT`.
- `POST /api/ussd/session/input` — Submits user input for an active owned session and returns the next screen.
- `POST /api/ussd/session/cancel` — Cancels an active owned session (`status = CANCELLED`) and any linked `PENDING` transfers.
- `GET /api/ussd/session/:sessionId` — Returns the current state or terminal status (`EXPIRED` / `CANCELLED` / `COMPLETED`) for an owned session.

---

## 5. Transfer Destination Resolution & Reference Sequence

1. After entering a 13-digit account number or `09`/`07` 10-digit mobile number on `TRANSFER_RECIPIENT_INPUT`, `TransactionsService.resolveTransferDestination` rejects malformed targets, self-account transfers, inactive/suspended registered accounts, and ambiguous multi-account phones without revealing registered holder names. Valid registered targets resolve internally as `REGISTERED`, while unknown valid 13-digit or mobile targets route internally through clearing settlement (`EXTERNAL_DEMO`) without exposing internal settlement terminology to customers.
2. Immediately after `TRANSFER_RECIPIENT_INPUT`, the USSD state machine transitions to `TRANSFER_RECIPIENT_NAME_INPUT` ("Enter recipient full name:") where any valid `2..80`-character name is accepted without DB holder verification, and then proceeds directly to `TRANSFER_AMOUNT_INPUT` (`Enter Amount`, `Saving Account-{Last4}`) showing the entered recipient name cleanly matching the reference layout.
3. Advancing to `TRANSFER_REASON_INPUT` (`Enter Reason`) switches to space-separated labels (`Saving Account {Last4}`, `Amount:...`), and submitting a valid reason creates a `PendingTransfer` row and displays `TRANSFER_PIN_INPUT` (`Amount:...`, `Remark:...`, blank line, `Enter PIN to pay` with `Cancel | Send`).
4. Confirming with a valid 4-digit PIN executes atomically: crediting registered customer accounts or crediting the internal clearing ledger account (`EXT-CLEARING-ETB`), returning the reference `TRANSFER_SUCCESS` completion string (`Service Charge 0.0\nVAT(15%)0.0` + `1:Back`), clean `Receipt` record, and `'CBE'` SMS message.

---

## 6. Session Lifecycle, Persistence & Loading

- Stored in PostgreSQL (`ussd_sessions` table via Prisma) rather than client storage; `USSD_SESSION_TTL_SECONDS=120` slides on every active transition.
- Cancelled (`CANCELLED`), completed (`COMPLETED`), or expired (`EXPIRED`) sessions return `410 Gone` if reused.
- On the frontend (`REFERENCE_FIDELITY_SPEC.md`), the dialer matches the `#000000` black reference palette with contextual `+` Add-to-contact icon & caret on number entry; `USSDLoading` renders the bottom `#252527` pill toast with the 4 colored dots and `"USSD code running..."` for `VITE_USSD_LOADING_DURATION_MS` (`3200` ms default, clamped `3000–5000` ms); and `USSDDialog` renders centered `#252527` dialogs with hairline white input underline, `Cancel | Send` divider, and `window.visualViewport` resize adaptation so native soft keyboards never obscure actions. API errors, network failures, `15s` request timeouts, and cancellations are never masked as success.
- **Mini Statement Direction & Snapshots (`Phase 08.1`):** Customer and admin balance adjustments derive `CREDIT` (`+ETB`) vs `DEBIT` (`-ETB`) from `AccountAdjustment.adjustmentType` / `LedgerEntry.entryType`, and transactions preserve immutable creation-time `senderName` snapshots.

---

## 7. PIN Verification Flow

- Having an active app JWT alone does **not** set `UssdSession.isPinVerified = true`.
- `UssdMenuService` delegates both initial USSD login (`PIN_INPUT`) and transfer confirmation (`TRANSFER_PIN_INPUT`) to `AuthenticationService.verifyBankingPinForUser(userId, pin)`, reusing bcrypt comparison against `User.pinHash`, atomic `failedPinAttempts` counting, and 3-attempt 5-minute lockout (`429 Too Many Requests`).
- Raw PINs are never stored in `UssdSession`, `draftData`, logs, or error responses.

---

## 8. Error Handling

| Scenario | Backend Behavior | Frontend Display |
| --- | --- | --- |
| Invalid USSD code | `400 Bad Request` (`Connection problem or invalid MMI code.`) | Terminal `USSDDialog` with `OK` |
| Invalid option / amount | `200 OK`, keeps state, sets `errorMessage` | Retries in-place inside `USSDDialog` |
| Inactive / self recipient | `200 OK`, stays on `TRANSFER_RECIPIENT_INPUT` | Rejects without leaking holder names |
| Incorrect PIN (1–2) | `200 OK`, stays on PIN screen, generic `errorMessage` | Retries PIN in-place (input cleared) |
| 3 failed PIN attempts | `429 Too Many Requests`, terminates USSD session | Terminal lockout message |
| Expired / cancelled session | `410 Gone` | Terminal expiration/ended dialog |
| Timeout / network error | Request aborted at 15s timeout or rejected | Terminal or retryable error prompt; never fakes success |

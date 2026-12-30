# Activation & Installation Lifecycle Flow

Only activated installations can unlock the **Phone** banking simulator (`PIN_SETUP` / `PIN_AUTH`) and dial `*889#` USSD banking. Activation codes are issued exclusively by an authenticated administrator for a specific Ethiopian mobile number (`09XXXXXXXX` / `07XXXXXXXX`).

## Step-by-Step Lifecycle

```
Admin (/admin/activations)                    Customer App (/)
──────────────────────────                    ────────────────
1. Enter phone number (+ optional name, TTL)
2. POST /api/admin/activations/generate
   -> Cryptographically random CBE-XXXX-XXXX
   -> Stored as HMAC-SHA256 hash in activations
   -> Duplicate active / activated phone rejected (409)
3. Admin copies one-time code & shares it ──> 4. Enter Phone Number + Activation Code
                                              5. POST /api/activation/activate
                                                 -> Validates phone match, expiry (24h default),
                                                    single-use status, non-revoked state
                                                 -> Serializable DB tx + advisory lock per phone
                                                 -> Provisions/links DEMO_USER & SAVING account
                                                 -> Returns pinSetupToken (if !hasPin)
                                              6. User sets 4-digit PIN (POST /api/auth/pin/setup)
                                              7. App reopens -> GET /api/activation/installation-status
                                                 -> Verified against backend (isActivated: true)
                                              8. Subsequent logins -> POST /api/auth/pin/verify
```

## Security & Integrity Controls

- **Backend-Only Generation & Hash-Only Storage:** Codes (`CBE-XXXX-XXXX`) are generated with Node `crypto.randomBytes` and stored exclusively as HMAC-SHA256 digests (`activationCodeHash`). Plaintext codes are returned once on creation and never exposed via `GET` endpoints or audit logs.
- **Phone Binding & Normalization:** Phone numbers (`+251...`, `251...`, `09...`, `07...`) normalize to 10-digit `09XXXXXXXX` / `07XXXXXXXX` format. Every activation code validates that the submitted phone matches an active unrevoked record in `activations`.
- **Single-Use & Concurrency Protection:** Activation redemption uses serializable transactions (`pg_advisory_xact_lock` + atomic `AVAILABLE -> USED -> ACTIVATED` transition), preventing concurrent requests from reusing one code.
- **Expiration & Revocation:** Default TTL is `24` hours (`EXPIRED` codes return `410 Gone`; `REVOKED` codes return `410 Gone`; already-used codes return `409 Conflict`).
- **Administrator Deactivation:** `POST /api/admin/customers/:id/deactivate` marks `activationStatus = REVOKED`, revokes non-revoked activation records, invalidates active JWT sessions, cancels active USSD sessions, and prevents `GET /api/activation/installation-status`, `POST /api/auth/pin/verify`, and protected `/api/*` requests from continuing.

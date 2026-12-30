# One-Time Activation & Offline Persistence Lifecycle

Only activated installations can unlock the **Phone** banking simulator (`DIALER`) and access `*889#` USSD banking. Activation codes are single-use 8-character alphanumeric codes generated exclusively by an authenticated administrator.

## Step-by-Step Lifecycle

```
Admin (/admin/activations)                    App (/)
──────────────────────────                    ───────
1. Click Generate Activation Code
2. POST /api/admin/activations/generate
   -> Cryptographically random 8-char code
   -> Stored as HMAC-SHA256 hash in activations
   -> Default 24-hour expiration
3. Admin copies code and shares it ─────────> 4. Enter 8-character code and tap Activate
                                              5. POST /api/activation/activate
                                                 -> Validates hash, 24h expiry, single-use,
                                                    non-revoked state
                                                 -> Serializable lock + atomic AVAILABLE -> USED -> ACTIVATED
                                                 -> Provisions user, saving account & session
                                                 -> Issues signed JWT activationCredential
                                              6. Device saves credential in secure storage
                                                 (Android KeyStore AES-GCM + private prefs / localStorage)
                                              7. App opens Dialer immediately
                                              8. On subsequent offline/cold restarts:
                                                 -> Reads saved credential locally -> opens Dialer offline
                                                 -> Synchronizes POST /api/activation/credential-status
                                                    when online; admin revocations wipe access immediately
```

## Security & Resilience Controls

- **Backend-Only 8-Character Code Generation & Hash-Only Storage:** Codes are generated with Node `crypto.randomBytes` and stored exclusively as keyed HMAC-SHA256 digests (`activationCodeHash`). Plaintext codes are shown once on creation and never exposed via `GET` endpoints or audit logs.
- **Single-Use & Concurrency Protection:** Activation redemption uses PostgreSQL transaction advisory locks (`pg_advisory_xact_lock`) plus atomic conditional update (`AVAILABLE -> USED -> ACTIVATED`), preventing simultaneous requests from reusing a single code.
- **Expiration & Revocation:** Default TTL is `24` hours (`EXPIRED` returns `410 Gone`; `REVOKED` returns `410 Gone`; already-used returns `409 Conflict`).
- **Offline Availability & Reconnect Sync:** Reopening an already-activated device never blocks waiting on Render cold starts; saved signed credentials open the app immediately offline. When internet connectivity is present or restored, `POST /api/activation/credential-status` checks revocation status and immediately revokes local access if an admin revoked the activation.

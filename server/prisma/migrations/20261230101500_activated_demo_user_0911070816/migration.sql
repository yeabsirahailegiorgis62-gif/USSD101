-- Idempotent pre-activated demo customer account (0911070816 / PIN 4767)
INSERT INTO "users" (
  "id",
  "fullName",
  "phoneNumber",
  "pinHash",
  "role",
  "activationStatus",
  "failedPinAttempts",
  "lockedUntil",
  "createdAt",
  "updatedAt"
)
VALUES (
  'd8e2b301-adf9-43c9-aee1-adb40dde7b4d',
  'Demo User',
  '0911070816',
  '$2a$10$y6.xjiqR0fRp.kXnU7JMQ.PdF655LVY9FHPo0nmGM03Sz3mAZ9laa',
  'DEMO_USER'::"UserRole",
  'ACTIVATED'::"ActivationStatus",
  0,
  NULL,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("phoneNumber") DO UPDATE
SET
  "pinHash" = EXCLUDED."pinHash",
  "role" = 'DEMO_USER'::"UserRole",
  "activationStatus" = 'ACTIVATED'::"ActivationStatus",
  "failedPinAttempts" = 0,
  "lockedUntil" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "accounts" (
  "id",
  "userId",
  "accountNumber",
  "accountType",
  "balance",
  "currency",
  "isActive",
  "createdAt",
  "updatedAt"
)
SELECT
  'c2c9d8b7-1107-4816-a001-000000000001',
  u."id",
  '1000911070816',
  'SAVING'::"AccountType",
  25000.00,
  'ETB',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "users" u
WHERE u."phoneNumber" = '0911070816'
  AND NOT EXISTS (
    SELECT 1 FROM "accounts" a WHERE a."accountNumber" = '1000911070816'
  );

INSERT INTO "activations" (
  "id",
  "activationCodeHash",
  "phoneNumber",
  "intendedFullName",
  "status",
  "expiresAt",
  "usedAt",
  "activatedAt",
  "userId",
  "createdAt"
)
SELECT
  'a2c9d8b7-1107-4816-a002-000000000002',
  '7c6c2d4c5fdcda12ee8c294d0eccf2123cbca9dde8b30d959e4f4793c65593ed',
  '0911070816',
  'Demo User',
  'ACTIVATED'::"ActivationStatus",
  CURRENT_TIMESTAMP + INTERVAL '24 hours',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP,
  u."id",
  CURRENT_TIMESTAMP
FROM "users" u
WHERE u."phoneNumber" = '0911070816'
  AND NOT EXISTS (
    SELECT 1
    FROM "activations" a
    WHERE a."userId" = u."id"
      AND a."status" = 'ACTIVATED'::"ActivationStatus"
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "activations" a
    WHERE a."activationCodeHash" = '7c6c2d4c5fdcda12ee8c294d0eccf2123cbca9dde8b30d959e4f4793c65593ed'
  );


-- Drop obsolete activation table and indexes
DROP INDEX IF EXISTS "activations_phoneNumber_status_idx";
DROP INDEX IF EXISTS "activations_userId_idx";
DROP INDEX IF EXISTS "activations_status_idx";
DROP INDEX IF EXISTS "activations_activationCodeHash_key";
ALTER TABLE "activations" DROP CONSTRAINT IF EXISTS "activations_userId_fkey";
DROP TABLE IF EXISTS "activations";

-- Provision persistent shared credential account (professor@gmail.com / USSD123.321)
INSERT INTO "users" (
  "id",
  "fullName",
  "phoneNumber",
  "email",
  "pinHash",
  "passwordHash",
  "role",
  "activationStatus",
  "failedPinAttempts",
  "lockedUntil",
  "createdAt",
  "updatedAt"
)
VALUES (
  'f4b8e9a1-7c3d-4b2e-9a51-202612300999',
  'Demo User',
  '0911000999',
  'professor@gmail.com',
  '$2a$10$pZmJRI3aK11jtlnNbyo/zuYsrBcpHWlhBZDnAq/E7AjgozUIiCV3y',
  '$2a$10$Wby/Fip/IBsJcAMuUo8oeOqiWBUILi6WC66SJIq6e3mULNte3DhEa',
  'DEMO_USER'::"UserRole",
  'ACTIVATED'::"ActivationStatus",
  0,
  NULL,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("email") DO UPDATE
SET
  "passwordHash" = EXCLUDED."passwordHash",
  "pinHash" = COALESCE("users"."pinHash", EXCLUDED."pinHash"),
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
  'a9c7e4b2-1000-4999-a001-202612300999',
  u."id",
  '1000911000999',
  'SAVING'::"AccountType",
  25000.00,
  'ETB',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "users" u
WHERE u."email" = 'professor@gmail.com'
  AND NOT EXISTS (
    SELECT 1 FROM "accounts" a WHERE a."userId" = u."id"
  )
  AND NOT EXISTS (
    SELECT 1 FROM "accounts" a WHERE a."accountNumber" = '1000911000999'
  );


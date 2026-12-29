import { registerAs } from '@nestjs/config';

const DEV_JWT_FALLBACK = 'dev-only-insecure-fallback-change-me';

export default registerAs('app', () => {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const jwtSecret = process.env.JWT_SECRET ?? DEV_JWT_FALLBACK;

  if (
    nodeEnv === 'production' &&
    (!process.env.JWT_SECRET ||
      jwtSecret === DEV_JWT_FALLBACK ||
      jwtSecret.length < 32)
  ) {
    throw new Error(
      'JWT_SECRET must be explicitly set to at least 32 characters in production',
    );
  }

  return {
    nodeEnv,
    mode: process.env.APP_MODE ?? 'DEMO',
    port: Number(process.env.PORT ?? 3001),
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '1h',
    ussdSessionTtlSeconds: Number(process.env.USSD_SESSION_TTL_SECONDS ?? 120),
    bcryptSaltRounds: Number(process.env.BCRYPT_SALT_ROUNDS ?? 10),
    activationCodeTtlHours: Number(process.env.DEMO_ACTIVATION_CODE_TTL_HOURS ?? 24),
    pinMaxFailedAttempts: Number(process.env.PIN_MAX_FAILED_ATTEMPTS ?? 3),
    pinLockoutMinutes: Number(process.env.PIN_LOCKOUT_MINUTES ?? 5),
    transferServiceCharge: process.env.TRANSFER_SERVICE_CHARGE ?? '0.00',
    transferVatRate: process.env.TRANSFER_VAT_RATE ?? '0.00',
    transferMaxAmount: process.env.TRANSFER_MAX_AMOUNT ?? '100000.00',
    pendingTransferTtlSeconds: Number(
      process.env.PENDING_TRANSFER_TTL_SECONDS ?? 120,
    ),
    activationAdminKey: process.env.ACTIVATION_ADMIN_KEY ?? '',
    allowAdminApiKey:
      process.env.ALLOW_ADMIN_API_KEY !== undefined
        ? process.env.ALLOW_ADMIN_API_KEY === 'true'
        : nodeEnv !== 'production',
  };
});

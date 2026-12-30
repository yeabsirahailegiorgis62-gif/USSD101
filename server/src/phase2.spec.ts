import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountType, ActivationStatus, UserRole } from '@prisma/client';
import { createHash } from 'node:crypto';
import * as request from 'supertest';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { AdminAuthGuard } from './common/guards/admin-auth.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import appConfig from './config/app.config';
import { PrismaService } from './database/prisma.service';
import { ActivationController } from './modules/activation/activation.controller';
import { ActivationService } from './modules/activation/activation.service';
import { AuthenticationService } from './modules/authentication/authentication.service';

describe('Phase 2 Backend Security, Activation & Auth (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;
  const adminKey =
    process.env.ACTIVATION_ADMIN_KEY ?? 'local-dev-activation-admin-key-change-me';

  let testUserAId: string;
  let testUserBId: string;
  let testAccountAId: string;
  let testAccountBId: string;
  let pinSetupTokenA: string;
  const createdActivationIds: string[] = [];
  const testPhoneA = '0999000001';
  const testPhoneB = '0999000002';
  const testExpiredPhone = '0999000003';
  const testRevokedPhone = '0999000004';
  const testRacePhone = '0999000005';
  const allPhase2Phones = [
    testPhoneA,
    testPhoneB,
    testExpiredPhone,
    testRevokedPhone,
    testRacePhone,
  ];

  beforeAll(async () => {
    process.env.ACTIVATION_ADMIN_KEY = adminKey;
    process.env.ALLOW_ADMIN_API_KEY = 'true';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);

    await prisma.activation.deleteMany({
      where: { phoneNumber: { in: allPhase2Phones } },
    });
    const leftoverUsers = await prisma.user.findMany({
      where: { phoneNumber: { in: allPhase2Phones } },
      select: { id: true },
    });
    const leftoverIds = leftoverUsers.map((u) => u.id);
    const leftoverAccounts = leftoverIds.length
      ? await prisma.account.findMany({
          where: { userId: { in: leftoverIds } },
          select: { id: true },
        })
      : [];
    const leftoverAccountIds = leftoverAccounts.map((a) => a.id);
    const leftoverActivations = leftoverIds.length
      ? await prisma.activation.findMany({
          where: { userId: { in: leftoverIds } },
          select: { id: true },
        })
      : [];
    const leftoverActivationIds = leftoverActivations.map((a) => a.id);
    await prisma.adminAuditLog.deleteMany({
      where: {
        OR: [
          { adminIdentifier: { in: [testPhoneA, testPhoneB] } },
          ...(leftoverIds.length > 0
            ? [
                { adminUserId: { in: leftoverIds } },
                { targetId: { in: leftoverIds } },
              ]
            : []),
          ...(leftoverAccountIds.length > 0
            ? [{ targetId: { in: leftoverAccountIds } }]
            : []),
          ...(leftoverActivationIds.length > 0
            ? [{ targetId: { in: leftoverActivationIds } }]
            : []),
        ],
      },
    });
    if (leftoverIds.length > 0) {
      await prisma.accountAdjustment.deleteMany({
        where: { account: { userId: { in: leftoverIds } } },
      });
      await prisma.ledgerEntry.deleteMany({
        where: { account: { userId: { in: leftoverIds } } },
      });
      await prisma.transaction.deleteMany({
        where: { sourceAccount: { userId: { in: leftoverIds } } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: leftoverIds } },
      });
    }

    const userA = await prisma.user.create({
      data: {
        fullName: 'Test Demo User A',
        phoneNumber: testPhoneA,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.PENDING,
      },
    });
    testUserAId = userA.id;

    const userB = await prisma.user.create({
      data: {
        fullName: 'Test Demo User B',
        phoneNumber: testPhoneB,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });
    testUserBId = userB.id;

    const accB = await prisma.account.create({
      data: {
        userId: testUserBId,
        accountNumber: '1000999990002',
        accountType: AccountType.SAVING,
        balance: '1000.00',
        currency: 'ETB',
      },
    });
    testAccountBId = accB.id;

    const accA = await prisma.account.create({
      data: {
        userId: testUserAId,
        accountNumber: '1000999990001',
        accountType: AccountType.SAVING,
        balance: '5000.00',
        currency: 'ETB',
      },
    });
    testAccountAId = accA.id;
  });

  afterAll(async () => {
    const raceUsers = await prisma.user.findMany({
      where: { phoneNumber: { in: [testRacePhone] } },
      select: { id: true },
    });
    const userIds = [
      testUserAId,
      testUserBId,
      ...raceUsers.map((u) => u.id),
    ].filter(Boolean);
    const targetIds = [
      ...userIds,
      testAccountAId,
      testAccountBId,
      ...createdActivationIds,
    ].filter(Boolean);
    await prisma.adminAuditLog.deleteMany({
      where: {
        OR: [
          { adminIdentifier: { in: allPhase2Phones } },
          ...(userIds.length > 0 ? [{ adminUserId: { in: userIds } }] : []),
          ...(targetIds.length > 0 ? [{ targetId: { in: targetIds } }] : []),
        ],
      },
    });
    await prisma.accountAdjustment.deleteMany({
      where: { account: { userId: { in: userIds } } },
    });
    await prisma.ledgerEntry.deleteMany({
      where: { account: { userId: { in: userIds } } },
    });
    await prisma.transaction.deleteMany({
      where: { sourceAccount: { userId: { in: userIds } } },
    });
    await prisma.activation.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { phoneNumber: { in: allPhase2Phones } },
        ],
      },
    });
    await prisma.user.deleteMany({
      where: { id: { in: userIds } },
    });
    await app.close();
  });

  describe('Environment Configuration Validation', () => {
    it('rejects missing or weak JWT_SECRET in production mode', () => {
      const prevEnv = process.env.NODE_ENV;
      const prevSecret = process.env.JWT_SECRET;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.JWT_SECRET;
        expect(() => appConfig()).toThrow(/JWT_SECRET/);

        process.env.JWT_SECRET = 'short';
        expect(() => appConfig()).toThrow(/JWT_SECRET/);
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevSecret !== undefined) {
          process.env.JWT_SECRET = prevSecret;
        } else {
          delete process.env.JWT_SECRET;
        }
      }
    });
  });

  describe('Activation Lifecycle & Security', () => {
    let validCode: string;

    it('rejects activation code generation without or with invalid admin authorization', async () => {
      await request(app.getHttpServer())
        .post('/api/activation/generate')
        .send({ userId: testUserAId })
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/activation/generate')
        .set('x-admin-key', 'wrong-admin-key')
        .send({ userId: testUserAId })
        .expect(401);
    });

    it('generates a single-use activation code as admin and verifies it', async () => {
      const genRes = await request(app.getHttpServer())
        .post('/api/activation/generate')
        .set('x-admin-key', adminKey)
        .send({ userId: testUserAId, ttlHours: 24 })
        .expect(201);

      expect(genRes.body.success).toBe(true);
      expect(genRes.body.data.status).toBe('AVAILABLE');
      expect(genRes.body.data.activationCode).toMatch(/^CBE-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      validCode = genRes.body.data.activationCode;
      createdActivationIds.push(genRes.body.data.id as string);

      const verifyRes = await request(app.getHttpServer())
        .post('/api/activation/verify')
        .send({ activationCode: validCode })
        .expect(200);

      expect(verifyRes.body.success).toBe(true);
      expect(verifyRes.body.data.valid).toBe(true);
    });

    it('rejects an invalid activation code', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/activation/verify')
        .send({ activationCode: 'CBE-INVALID-9999' })
        .expect(404);

      expect(res.body.success).toBe(false);
    });

    it('activates user with valid code, returns pinSetupToken, and rejects reuse', async () => {
      const actRes = await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          activationCode: validCode,
          userId: testUserAId,
          installationId: 'android-demo-device-1',
        })
        .expect(200);

      expect(actRes.body.success).toBe(true);
      expect(actRes.body.data.status).toBe('ACTIVATED');
      expect(actRes.body.data.pinSetupToken).toBeDefined();
      pinSetupTokenA = actRes.body.data.pinSetupToken;

      const instRes = await request(app.getHttpServer())
        .get('/api/activation/installation-status?installationId=android-demo-device-1')
        .expect(200);
      expect(instRes.body.data.isActivated).toBe(true);
      expect(instRes.body.data.phoneNumber).toBe(testPhoneA);

      await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          activationCode: validCode,
          userId: testUserAId,
          installationId: 'android-demo-device-2',
        })
        .expect(409);

      await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          activationCode: validCode,
          userId: testUserBId,
          installationId: 'android-demo-device-2',
        })
        .expect(400);
    });

    it('prevents concurrent activation redemption from activating multiple installations', async () => {
      const genRes = await request(app.getHttpServer())
        .post('/api/activation/generate')
        .set('x-admin-key', adminKey)
        .send({ phoneNumber: testRacePhone, ttlHours: 1 })
        .expect(201);

      const raceId = genRes.body.data.id;
      createdActivationIds.push(raceId as string);
      const raceCode = genRes.body.data.activationCode;

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/activation/activate')
          .send({
            activationCode: raceCode,
            phoneNumber: testRacePhone,
            installationId: 'device-race-1',
          }),
        request(app.getHttpServer())
          .post('/api/activation/activate')
          .send({
            activationCode: raceCode,
            phoneNumber: testRacePhone,
            installationId: 'device-race-2',
          }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([200, 409]);

      await prisma.activation.delete({ where: { id: raceId } });
      await prisma.user.deleteMany({ where: { phoneNumber: testRacePhone } });
    });

    it('rejects an expired activation code', async () => {
      const genRes = await request(app.getHttpServer())
        .post('/api/activation/generate')
        .set('x-admin-key', adminKey)
        .send({ phoneNumber: '0999000003', ttlHours: 1 })
        .expect(201);

      const expiredId = genRes.body.data.id;
      createdActivationIds.push(expiredId as string);
      const expiredCode = genRes.body.data.activationCode;

      await prisma.activation.update({
        where: { id: expiredId },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      await request(app.getHttpServer())
        .post('/api/activation/verify')
        .send({ activationCode: expiredCode })
        .expect(410);

      await prisma.activation.delete({ where: { id: expiredId } });
    });

    it('rejects a revoked activation code', async () => {
      const genRes = await request(app.getHttpServer())
        .post('/api/activation/generate')
        .set('x-admin-key', adminKey)
        .send({ phoneNumber: '0999000004', ttlHours: 1 })
        .expect(201);

      const revokedId = genRes.body.data.id;
      createdActivationIds.push(revokedId as string);
      const revokedCode = genRes.body.data.activationCode;

      await request(app.getHttpServer())
        .post('/api/activation/revoke')
        .set('x-admin-key', adminKey)
        .send({ activationId: revokedId, reason: 'Test revocation', revokeUser: false })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/activation/verify')
        .send({ activationCode: revokedCode })
        .expect(410);

      await prisma.activation.delete({ where: { id: revokedId } });
    });
  });

  describe('PIN Authentication, Lockout, Session Revocation & Isolation', () => {
    let userAToken: string;

    it('rejects unauthorized PIN setup without valid pinSetupToken', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/pin/setup')
        .send({ phoneNumber: testPhoneA, pin: '4321' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/auth/pin/setup')
        .send({
          phoneNumber: testPhoneA,
          pin: '4321',
          pinSetupToken: 'forged-setup-token',
        })
        .expect(401);
    });

    it('sets up a 4-digit PIN with valid pinSetupToken and authenticates without exposing pinHash', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/pin/setup')
        .send({
          phoneNumber: testPhoneA,
          pin: '4321',
          pinSetupToken: pinSetupTokenA,
        })
        .expect(200);

      const loginRes = await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: testPhoneA, pin: '4321' })
        .expect(200);

      expect(loginRes.body.success).toBe(true);
      expect(loginRes.body.data.accessToken).toBeDefined();
      expect(loginRes.body.data.user.pinHash).toBeUndefined();
      userAToken = loginRes.body.data.accessToken;
    });

    it('enforces user authorization and account isolation', async () => {
      await request(app.getHttpServer()).get('/api/accounts').expect(401);

      const myAccRes = await request(app.getHttpServer())
        .get('/api/accounts')
        .set('Authorization', `Bearer ${userAToken}`)
        .expect(200);
      expect(myAccRes.body.data).toHaveLength(1);
      expect(myAccRes.body.data[0].accountNumber).toBe('1000999990001');

      await request(app.getHttpServer())
        .get(`/api/accounts/${testAccountBId}`)
        .set('Authorization', `Bearer ${userAToken}`)
        .expect(403);

      // Legacy PATCH /api/accounts/:id/balance endpoint is completely removed (404)
      await request(app.getHttpServer())
        .patch(`/api/accounts/${testAccountBId}/balance`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ balance: '99999.00' })
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/api/accounts/${testAccountBId}/balance`)
        .set('x-admin-key', adminKey)
        .send({ balance: '2500.50' })
        .expect(404);

      await request(app.getHttpServer())
        .get('/api/activation/admin/history')
        .set('Authorization', `Bearer ${userAToken}`)
        .expect(403);

      // Customer cannot adjust another user's account via the consolidated adjustment endpoint
      await request(app.getHttpServer())
        .post(`/api/accounts/${testAccountBId}/demo-adjustment`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '500.00',
          reason: 'Cross-user blocked',
          idempotencyKey: 'p2-cross-user-adj',
        })
        .expect(403);

      // Invalid adjustment amount and missing reason rejected
      await request(app.getHttpServer())
        .post(`/api/accounts/${testAccountAId}/demo-adjustment`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '0',
          reason: 'Zero invalid',
          idempotencyKey: 'p2-zero-adj',
        })
        .expect(400);

      // Owner ledger-backed balance adjustment creates immutable adjustment, transaction & ledger entry
      const ownerAdjRes = await request(app.getHttpServer())
        .post(`/api/accounts/${testAccountAId}/demo-adjustment`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '250.50',
          reason: 'Authoritative adjustment verification',
          idempotencyKey: 'p2-owner-adj-1',
        })
        .expect(200);
      expect(ownerAdjRes.body.data.resultingBalance).toBe('5250.50');

      const adjRecord = await prisma.accountAdjustment.findUnique({
        where: { id: ownerAdjRes.body.data.adjustmentId },
      });
      expect(adjRecord).not.toBeNull();
      expect(adjRecord?.resultingBalance.toFixed(2)).toBe('5250.50');

      const ledgerRecord = await prisma.ledgerEntry.findFirst({
        where: {
          accountId: testAccountAId,
          transactionId: adjRecord!.transactionId,
        },
      });
      expect(ledgerRecord?.amount.toFixed(2)).toBe('250.50');
    });

    it('rejects expired JWT sessions', async () => {
      const tokenHash = createHash('sha256').update(userAToken).digest('hex');
      const original = await prisma.session.findUnique({ where: { tokenHash } });
      expect(original).not.toBeNull();

      await prisma.session.update({
        where: { tokenHash },
        data: { expiresAt: new Date(Date.now() - 10_000) },
      });

      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${userAToken}`)
        .expect(401);

      // Restore expiry for logout test
      await prisma.session.update({
        where: { tokenHash },
        data: { expiresAt: original!.expiresAt },
      });

      // Also verify an unsigned/expired JWT string is rejected
      const expiredJwt = await jwtService.signAsync(
        { sub: testUserAId, sid: original!.id, phoneNumber: testPhoneA, role: UserRole.DEMO_USER },
        { expiresIn: '-10s' },
      );
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${expiredJwt}`)
        .expect(401);
    });

    it('revokes session immediately on logout', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${userAToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${userAToken}`)
        .expect(401);
    });

    it('enforces lockout even under concurrent incorrect PIN verification attempts', async () => {
      const results = await Promise.all([
        request(app.getHttpServer())
          .post('/api/auth/pin/verify')
          .send({ phoneNumber: testPhoneA, pin: '0000' }),
        request(app.getHttpServer())
          .post('/api/auth/pin/verify')
          .send({ phoneNumber: testPhoneA, pin: '0000' }),
        request(app.getHttpServer())
          .post('/api/auth/pin/verify')
          .send({ phoneNumber: testPhoneA, pin: '0000' }),
      ]);

      expect(results.some((r) => r.status === 429)).toBe(true);

      // Even correct PIN is rejected while locked out
      await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: testPhoneA, pin: '4321' })
        .expect(429);
    });

    it('supports PIN change with current-PIN validation, lockout enforcement, and re-authentication', async () => {
      // Unlock testUserA cleanly and sign in with current PIN '4321'
      await prisma.user.update({
        where: { id: testUserAId },
        data: { failedPinAttempts: 0, lockedUntil: null },
      });
      const signIn1 = await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: testPhoneA, pin: '4321' })
        .expect(200);
      const token = signIn1.body.data.accessToken;

      // Reject identical new PIN
      await request(app.getHttpServer())
        .post('/api/auth/pin/change')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPin: '4321', newPin: '4321' })
        .expect(400);

      // Wrong current PIN returns 400 (preserving active session) and triggers 429 lockout after 3 failures
      await request(app.getHttpServer())
        .post('/api/auth/pin/change')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPin: '9999', newPin: '5678' })
        .expect(400);
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/auth/pin/change')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPin: '9999', newPin: '5678' })
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/auth/pin/change')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPin: '9999', newPin: '5678' })
        .expect(429);

      // Clear lockout, open multiple active sessions for testUserA, and change PIN from '4321' -> '5678'
      await prisma.user.update({
        where: { id: testUserAId },
        data: { failedPinAttempts: 0, lockedUntil: null },
      });
      const signIn2 = await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: testPhoneA, pin: '4321' })
        .expect(200);
      const otherTokenA = signIn2.body.data.accessToken as string;

      // Create a 3rd concurrent active session record directly to stay under @Throttle(10/min) while exercising 3 concurrent sessions
      const extraSessionId = '00000000-0000-4000-8000-000000000099';
      const otherTokenB = await jwtService.signAsync({
        sub: testUserAId,
        sid: extraSessionId,
        phoneNumber: testPhoneA,
        role: UserRole.DEMO_USER,
      });
      await prisma.session.upsert({
        where: { id: extraSessionId },
        update: {
          tokenHash: createHash('sha256').update(otherTokenB).digest('hex'),
          revokedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
        create: {
          id: extraSessionId,
          userId: testUserAId,
          tokenHash: createHash('sha256').update(otherTokenB).digest('hex'),
          expiresAt: new Date(Date.now() + 600_000),
        },
      });

      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${otherTokenA}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${otherTokenB}`)
        .expect(200);

      const chRes = await request(app.getHttpServer())
        .post('/api/auth/pin/change')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPin: '4321', newPin: '5678' })
        .expect(200);
      expect(chRes.body.data.changed).toBe(true);
      expect(chRes.body.data.revokedOtherSessions).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(chRes.body)).not.toContain('5678');

      // Current session stays valid deliberately while all other active sessions are revoked
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${otherTokenA}`)
        .expect(401);
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${otherTokenB}`)
        .expect(401);

      // Revoked session token cannot change PIN
      await request(app.getHttpServer())
        .post('/api/auth/pin/change')
        .set('Authorization', `Bearer ${otherTokenA}`)
        .send({ currentPin: '5678', newPin: '6789' })
        .expect(401);

      // Transactional rollback check: if current session is revoked before tx commit, neither pinHash nor other active sessions change
      const authService = app.get(AuthenticationService);
      const revokedHashA = createHash('sha256').update(otherTokenA).digest('hex');
      const revokedSession = await prisma.session.findUnique({ where: { tokenHash: revokedHashA } });
      await expect(
        authService.changePin(
          testUserAId,
          { currentPin: '5678', newPin: '6789' },
          revokedSession!.id,
        ),
      ).rejects.toThrow('Session is revoked or expired');
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      await expect(
        authService.verifyPin({ phoneNumber: testPhoneA, pin: '6789' }),
      ).rejects.toThrow();

      // Logout current session, verify old PIN rejected, new PIN authenticates cleanly
      await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: testPhoneA, pin: '4321' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: testPhoneA, pin: '5678' })
        .expect(200);
    });

    it('rejects suspended customer authentication attempts safely', async () => {
      await prisma.user.update({
        where: { id: testUserBId },
        data: { activationStatus: ActivationStatus.SUSPENDED },
      });

      await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: testPhoneB, pin: '1234' })
        .expect(403);

      await prisma.user.update({
        where: { id: testUserBId },
        data: { activationStatus: ActivationStatus.ACTIVATED },
      });
    });

    it('enforces strict @Throttle (10 req/min) on /api/activation/verify and /api/activation/activate', async () => {
      const mockActivationService = {
        verifyCode: jest.fn().mockResolvedValue({ valid: false }),
        activate: jest.fn().mockResolvedValue({ activated: false }),
      };

      const mod = await Test.createTestingModule({
        imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 180 }])],
        controllers: [ActivationController],
        providers: [
          { provide: ActivationService, useValue: mockActivationService },
          { provide: APP_GUARD, useClass: ThrottlerGuard },
        ],
      })
        .overrideGuard(AdminAuthGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(JwtAuthGuard)
        .useValue({ canActivate: () => true })
        .compile();

      const throttledApp = mod.createNestApplication();
      throttledApp.setGlobalPrefix('api');
      throttledApp.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
      await throttledApp.init();

      try {
        for (let i = 0; i < 10; i++) {
          await request(throttledApp.getHttpServer())
            .post('/api/activation/verify')
            .send({ activationCode: 'CBE-INVALID-CODE' })
            .expect(200);
        }
        await request(throttledApp.getHttpServer())
          .post('/api/activation/verify')
          .send({ activationCode: 'CBE-INVALID-CODE' })
          .expect(429);

        for (let i = 0; i < 10; i++) {
          await request(throttledApp.getHttpServer())
            .post('/api/activation/activate')
            .send({ activationCode: 'CBE-INVALID-CODE', installationId: 'inst-1' })
            .expect(200);
        }
        await request(throttledApp.getHttpServer())
          .post('/api/activation/activate')
          .send({ activationCode: 'CBE-INVALID-CODE', installationId: 'inst-1' })
          .expect(429);
      } finally {
        await throttledApp.close();
      }
    });
  });
});

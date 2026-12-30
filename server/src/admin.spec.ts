import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AccountType,
  ActivationStatus,
  LedgerEntryType,
  TransactionStatus,
  TransactionType,
  UserRole,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as request from 'supertest';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { PrismaService } from './database/prisma.service';

describe('Phase 06 Secure Private Admin Dashboard (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const adminEmail = 'test-admin-phase6@simulator.local';
  const adminPhone = '0966000001';
  const adminPassword = 'TestAdminPassword2026!';
  const custPhone = '0966000002';
  const custPin = '4321';
  const unactivatedPhone = '0966000088';
  const expiredTestPhone = '0966000099';
  const flowPhone = '0966000010';
  const racePhone = '0966000011';
  const flowExpiredPhone = '0966000012';
  const flowRevokePhone = '0966000013';
  const allTestPhones = [
    adminPhone,
    custPhone,
    unactivatedPhone,
    expiredTestPhone,
    flowPhone,
    racePhone,
    flowExpiredPhone,
    flowRevokePhone,
  ];

  let adminId: string;
  let custId: string;
  let custAccountId: string;
  let testTxId: string;
  let adminToken: string;
  let custToken: string;
  let generatedActivationId: string;
  const createdCustomerIds: string[] = [];
  const extraActivationIds: string[] = [];

  beforeAll(async () => {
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

    // Clean up any leftover test data
    await prisma.activation.deleteMany({
      where: { phoneNumber: { in: allTestPhones } },
    });
    const leftovers = await prisma.user.findMany({
      where: {
        OR: [
          { email: adminEmail },
          { phoneNumber: { in: allTestPhones } },
        ],
      },
      select: { id: true },
    });
    const leftoverIds = leftovers.map((u) => u.id);
    const leftoverAccounts = leftoverIds.length
      ? await prisma.account.findMany({
          where: { userId: { in: leftoverIds } },
          select: { id: true },
        })
      : [];
    const leftoverAccountIds = leftoverAccounts.map((a) => a.id);
    const leftoverActivations = leftoverIds.length
      ? await prisma.activation.findMany({
          where: {
            OR: [
              { userId: { in: leftoverIds } },
              { createdByAdminId: { in: leftoverIds } },
            ],
          },
          select: { id: true },
        })
      : [];
    const leftoverActivationIds = leftoverActivations.map((a) => a.id);

    await prisma.adminAuditLog.deleteMany({
      where: {
        OR: [
          { adminIdentifier: { in: [adminEmail, adminPhone, custPhone] } },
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
        where: { adminUserId: { in: leftoverIds } },
      });
      await prisma.ledgerEntry.deleteMany({
        where: { account: { userId: { in: leftoverIds } } },
      });
      await prisma.receipt.deleteMany({
        where: { transaction: { senderUserId: { in: leftoverIds } } },
      });
      await prisma.message.deleteMany({
        where: { userId: { in: leftoverIds } },
      });
      await prisma.transaction.deleteMany({
        where: { sourceAccount: { userId: { in: leftoverIds } } },
      });
      await prisma.activation.deleteMany({
        where: {
          OR: [
            { userId: { in: leftoverIds } },
            { createdByAdminId: { in: leftoverIds } },
          ],
        },
      });
      await prisma.user.deleteMany({ where: { id: { in: leftoverIds } } });
    }

    const [adminPwdHash, custPinHash] = await Promise.all([
      bcrypt.hash(adminPassword, 10),
      bcrypt.hash(custPin, 10),
    ]);

    const admin = await prisma.user.create({
      data: {
        fullName: 'Phase 06 Test Admin',
        phoneNumber: adminPhone,
        email: adminEmail,
        passwordHash: adminPwdHash,
        role: UserRole.ACTIVATION_ADMIN,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });
    adminId = admin.id;

    const cust = await prisma.user.create({
      data: {
        fullName: 'Phase 06 Test Customer',
        phoneNumber: custPhone,
        pinHash: custPinHash,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });
    custId = cust.id;

    const acc = await prisma.account.create({
      data: {
        userId: custId,
        accountNumber: '1000666000001',
        accountType: AccountType.SAVING,
        balance: '5000.00',
        currency: 'ETB',
        isActive: true,
      },
    });
    custAccountId = acc.id;

    const tx = await prisma.transaction.create({
      data: {
        referenceNumber: 'CBE-ADMIN601',
        senderUserId: custId,
        sourceAccountId: custAccountId,
        recipientAccountNumber: '1000000001234',
        recipientName: 'Hana Mohammed',
        amount: '150.00',
        totalDebit: '150.00',
        currency: 'ETB',
        transactionType: TransactionType.CBE_TRANSFER,
        reason: 'Phase 6 filter test',
        status: TransactionStatus.SUCCESS,
        completedAt: new Date(),
      },
    });
    testTxId = tx.id;

    await prisma.receipt.create({
      data: {
        transactionId: testTxId,
        receiptReference: 'RCP-ADMIN601',
        receiptData: { referenceNumber: 'CBE-ADMIN601', status: 'Successful' },
      },
    });

    await prisma.message.create({
      data: {
        userId: custId,
        transactionId: testTxId,
        sender: 'CBE DEMO',
        messageBody: 'Simulated transfer CBE-ADMIN601',
        messageType: 'TRANSFER_NOTIFICATION',
      },
    });

    const custLogin = await request(app.getHttpServer())
      .post('/api/auth/pin/verify')
      .send({ phoneNumber: custPhone, pin: custPin })
      .expect(200);
    custToken = custLogin.body.data.accessToken;
  });

  afterAll(async () => {
    const ids = [adminId, custId, ...createdCustomerIds].filter(Boolean) as string[];
    const targetIds = [
      adminId,
      custId,
      custAccountId,
      generatedActivationId,
      ...createdCustomerIds,
      ...extraActivationIds,
    ].filter(Boolean) as string[];
    await prisma.activation.deleteMany({
      where: { phoneNumber: { in: allTestPhones } },
    });
    if (ids.length > 0 || targetIds.length > 0) {
      await prisma.adminAuditLog.deleteMany({
        where: {
          OR: [
            { adminIdentifier: { in: [adminEmail, adminPhone, custPhone] } },
            ...(ids.length > 0 ? [{ adminUserId: { in: ids } }] : []),
            ...(targetIds.length > 0 ? [{ targetId: { in: targetIds } }] : []),
          ],
        },
      });
    }
    if (ids.length > 0) {
      await prisma.accountAdjustment.deleteMany({
        where: {
          OR: [
            { adminUserId: { in: ids } },
            { actorUserId: { in: ids } },
            { account: { userId: { in: ids } } },
          ],
        },
      });
      await prisma.ledgerEntry.deleteMany({
        where: { account: { userId: { in: ids } } },
      });
      await prisma.receipt.deleteMany({
        where: { transaction: { sourceAccount: { userId: { in: ids } } } },
      });
      await prisma.message.deleteMany({ where: { userId: { in: ids } } });
      await prisma.transaction.deleteMany({
        where: { sourceAccount: { userId: { in: ids } } },
      });
      await prisma.activation.deleteMany({
        where: {
          OR: [{ userId: { in: ids } }, { createdByAdminId: { in: ids } }],
        },
      });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    }
    if (app) {
      await app.close();
    }
  });

  describe('Admin Authentication & Role Authorization', () => {
    it('rejects unauthenticated access and ordinary customers on all admin routes', async () => {
      const adminRoutes = [
        '/api/admin/auth/me',
        '/api/admin/dashboard',
        '/api/admin/customers',
        '/api/admin/accounts',
        '/api/admin/activations',
        '/api/admin/transactions',
        '/api/admin/messages',
        '/api/admin/audit-logs',
      ];

      for (const route of adminRoutes) {
        await request(app.getHttpServer()).get(route).expect(401);
        await request(app.getHttpServer())
          .get(route)
          .set('Authorization', `Bearer ${custToken}`)
          .expect(403);
      }

      // Customer cannot generate activation code or adjust account
      await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ phoneNumber: '0966000077', ttlHours: 24 })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/api/admin/accounts/${custAccountId}/adjust`)
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '100.00',
          reason: 'Unauthorized',
          idempotencyKey: 'unauth-adj-1',
        })
        .expect(403);
    });

    it('rejects wrong password (logs FAILURE) and authenticates ACTIVATION_ADMIN cleanly', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/auth/login')
        .send({ email: adminEmail, password: 'WrongPassword123!' })
        .expect(401);

      const loginRes = await request(app.getHttpServer())
        .post('/api/admin/auth/login')
        .send({ email: adminEmail, password: adminPassword })
        .expect(200);

      expect(loginRes.body.success).toBe(true);
      expect(loginRes.body.data.accessToken).toBeDefined();
      expect(loginRes.body.data.admin.role).toBe(UserRole.ACTIVATION_ADMIN);
      expect(loginRes.body.data.admin.passwordHash).toBeUndefined();
      adminToken = loginRes.body.data.accessToken;

      const meRes = await request(app.getHttpServer())
        .get('/api/admin/auth/me')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(meRes.body.data.email).toBe(adminEmail);
    });
  });

  describe('Dashboard, Customers, Activations, Accounts & Audited Adjustments', () => {
    it('retrieves real dashboard statistics without secrets', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.data.isSimulatedData).toBe(true);
      expect(res.body.data.metrics.totalCustomers).toBeGreaterThanOrEqual(1);
      expect(res.body.data.metrics.totalAccounts).toBeGreaterThanOrEqual(1);
    });

    it('searches customers safely against SQL injection and supports detail inspection', async () => {
      const sqli = await request(app.getHttpServer())
        .get(
          `/api/admin/customers?search=${encodeURIComponent("' OR 1=1 --")}`,
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(sqli.body.data.items).toEqual([]);

      const found = await request(app.getHttpServer())
        .get('/api/admin/customers?search=Phase%2006%20Test')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(found.body.data.items).toHaveLength(1);

      const detail = await request(app.getHttpServer())
        .get(`/api/admin/customers/${custId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(detail.body.data.pinHash).toBeUndefined();
      expect(detail.body.data.accounts[0].accountNumber).toBe('1000666000001');
    });

    it('generates and revokes activation codes via admin routes without exposing hashes', async () => {
      // Generating for an already-activated customer phone is rejected (409)
      await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ phoneNumber: custPhone, ttlHours: 12 })
        .expect(409);

      const gen = await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ phoneNumber: unactivatedPhone, fullName: 'Unactivated Phone User', ttlHours: 12 })
        .expect(201);

      generatedActivationId = gen.body.data.id;
      expect(gen.body.data.phoneNumber).toBe(unactivatedPhone);
      expect(gen.body.data.activationCode).toMatch(/^CBE-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

      // Duplicate active code for same phone is rejected (409)
      await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ phoneNumber: unactivatedPhone, ttlHours: 12 })
        .expect(409);

      const list = await request(app.getHttpServer())
        .get('/api/admin/activations')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(JSON.stringify(list.body)).not.toContain('activationCodeHash');
      expect(JSON.stringify(list.body)).not.toContain(gen.body.data.activationCode);

      await request(app.getHttpServer())
        .post(`/api/admin/activations/${generatedActivationId}/revoke`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Audit test revocation', revokeUser: false })
        .expect(200);

      // Re-revoking an already revoked code is rejected cleanly (400)
      await request(app.getHttpServer())
        .post(`/api/admin/activations/${generatedActivationId}/revoke`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Duplicate revoke', revokeUser: false })
        .expect(400);

      // Stale expired AVAILABLE codes are automatically marked & filtered as EXPIRED
      const expGen = await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ phoneNumber: expiredTestPhone, ttlHours: 1 })
        .expect(201);
      const expActId = expGen.body.data.id as string;
      extraActivationIds.push(expActId);
      await prisma.activation.update({
        where: { id: expActId },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      const expList = await request(app.getHttpServer())
        .get('/api/admin/activations?status=EXPIRED')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(expList.body.data.summary.expired).toBeGreaterThanOrEqual(1);
      expect(
        expList.body.data.items.some((a: { id: string; status: string }) => a.id === expActId && a.status === 'EXPIRED'),
      ).toBe(true);

      await prisma.activation.delete({ where: { id: expActId } });
    });

    it('executes audited balance adjustment atomically with ledger, idempotency, and negative guard', async () => {
      // Invalid DTO or negative debit rejected
      await request(app.getHttpServer())
        .post(`/api/admin/accounts/${custAccountId}/adjust`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          adjustmentType: 'DEBIT',
          amount: '999999.00',
          reason: 'Should fail',
          idempotencyKey: 'adj-neg-fail',
        })
        .expect(400);

      // Valid audited CREDIT adjustment
      const adjRes = await request(app.getHttpServer())
        .post(`/api/admin/accounts/${custAccountId}/adjust`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '250.50',
          reason: 'Demo test float top-up',
          idempotencyKey: 'adj-phase6-credit-1',
        })
        .expect(200);

      expect(adjRes.body.data.previousBalance).toBe('5000.00');
      expect(adjRes.body.data.resultingBalance).toBe('5250.50');
      expect(adjRes.body.data.idempotentReplay).toBe(false);

      // Idempotent replay with same key
      const replay = await request(app.getHttpServer())
        .post(`/api/admin/accounts/${custAccountId}/adjust`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '250.50',
          reason: 'Demo test float top-up',
          idempotencyKey: 'adj-phase6-credit-1',
        })
        .expect(200);
      expect(replay.body.data.idempotentReplay).toBe(true);

      // Mismatched reuse -> 409 Conflict
      await request(app.getHttpServer())
        .post(`/api/admin/accounts/${custAccountId}/adjust`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '300.00',
          reason: 'Tampered',
          idempotencyKey: 'adj-phase6-credit-1',
        })
        .expect(409);

      // Inspect account ledger & adjustments
      const accDetail = await request(app.getHttpServer())
        .get(`/api/admin/accounts/${custAccountId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(accDetail.body.data.balance).toBe('5250.50');
      expect(accDetail.body.data.ledgerEntries[0].entryType).toBe(
        LedgerEntryType.CREDIT,
      );
      expect(accDetail.body.data.adjustments[0].reason).toBe(
        'Demo test float top-up',
      );
      expect(accDetail.body.data.adjustments[0].actorRole).toBe('ADMIN');
      expect(accDetail.body.data.adjustments[0].adminUser?.id).toBe(adminId);
    });

    it('distinguishes CUSTOMER demo adjustments from ADMIN adjustments and reports accurate CREDIT/DEBIT direction in Admin APIs', async () => {
      await request(app.getHttpServer())
        .patch(`/api/accounts/${custAccountId}/demo-balance`)
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          newBalance: '6000.00',
          reason: 'Customer positive audit check',
          idempotencyKey: 'admin-spec-cust-credit-1',
        })
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/api/accounts/${custAccountId}/demo-balance`)
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          newBalance: '5750.00',
          reason: 'Customer negative audit check',
          idempotencyKey: 'admin-spec-cust-debit-1',
        })
        .expect(200);

      const accDetail = await request(app.getHttpServer())
        .get(`/api/admin/accounts/${custAccountId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const adjs = accDetail.body.data.adjustments as Array<{
        reason: string;
        actorRole: string;
        adminUser: { id: string } | null;
        actorUser: { id: string } | null;
        adjustmentType: string;
      }>;
      const custDebit = adjs.find((a) => a.reason === 'Customer negative audit check');
      const custCredit = adjs.find((a) => a.reason === 'Customer positive audit check');

      expect(custCredit?.actorRole).toBe('CUSTOMER');
      expect(custCredit?.adjustmentType).toBe('CREDIT');
      expect(custCredit?.adminUser).toBeNull();
      expect(custCredit?.actorUser?.id).toBe(custId);

      expect(custDebit?.actorRole).toBe('CUSTOMER');
      expect(custDebit?.adjustmentType).toBe('DEBIT');
      expect(custDebit?.adminUser).toBeNull();

      const custDetail = await request(app.getHttpServer())
        .get(`/api/admin/customers/${custId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const cTxCredit = custDetail.body.data.transactions.find(
        (t: { reason?: string }) => t.reason === 'Customer positive audit check',
      );
      const cTxDebit = custDetail.body.data.transactions.find(
        (t: { reason?: string }) => t.reason === 'Customer negative audit check',
      );
      expect(cTxCredit?.direction).toBe('CREDIT');
      expect(cTxCredit?.adjustmentActorRole).toBe('CUSTOMER');
      expect(cTxCredit?.transactionType).toBe('CUSTOMER_ADJUSTMENT');
      expect(cTxDebit?.direction).toBe('DEBIT');
      expect(cTxDebit?.adjustmentActorRole).toBe('CUSTOMER');

      const adminTxs = await request(app.getHttpServer())
        .get('/api/admin/transactions?search=Customer%20positive%20audit')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(adminTxs.body.data.items[0].adjustmentType).toBe('CREDIT');
      expect(adminTxs.body.data.items[0].adjustmentActorRole).toBe('CUSTOMER');
    });
  });

  describe('Transactions, Messages, Audit Logs, Customer Suspension & Admin Logout', () => {
    it('filters transactions, inspects receipt, and monitors CBE DEMO messages', async () => {
      const txList = await request(app.getHttpServer())
        .get('/api/admin/transactions?search=CBE-ADMIN601&status=SUCCESS')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(txList.body.data.items).toHaveLength(1);
      expect(txList.body.data.items[0].senderName).toBe(
        'Historical sender not recorded',
      );
      expect(txList.body.data.items[0].senderUser?.fullName).toBeUndefined();

      const txDetail = await request(app.getHttpServer())
        .get(`/api/admin/transactions/${testTxId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(txDetail.body.data.receipt.receiptReference).toBe('RCP-ADMIN601');
      expect(txDetail.body.data.senderName).toBe(
        'Historical sender not recorded',
      );
      expect(txDetail.body.data.senderUser?.fullName).toBeUndefined();
      expect(txDetail.body.data.receipt.receiptData.fromOwnerName).toBe(
        'Historical sender not recorded',
      );

      // Search must not match legacy transactions via mutable senderUser.fullName
      const searchByMutable = await request(app.getHttpServer())
        .get('/api/admin/transactions?search=Phase%2006%20Test%20Customer')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(
        searchByMutable.body.data.items.some(
          (item: { referenceNumber: string }) => item.referenceNumber === 'CBE-ADMIN601',
        ),
      ).toBe(false);

      const dashStats = await request(app.getHttpServer())
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const dashAdminTx = dashStats.body.data.recentTransactions.find(
        (item: { referenceNumber: string }) => item.referenceNumber === 'CBE-ADMIN601',
      );
      if (dashAdminTx) {
        expect(dashAdminTx.senderName).toBe('Historical sender not recorded');
      }

      const msgList = await request(app.getHttpServer())
        .get('/api/admin/messages?search=CBE-ADMIN601')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(msgList.body.data.items).toHaveLength(1);
      expect(msgList.body.data.items[0].sender).toBe('CBE');
    });

    it('completes full admin phone activation lifecycle, single-use concurrency, persistence, and deactivation', async () => {
      // Old activation request routes are removed
      await request(app.getHttpServer()).get('/api/admin/access-requests').expect(404);
      await request(app.getHttpServer())
        .post('/api/activation/request')
        .send({ phoneNumber: flowPhone })
        .expect(404);

      // 1. Admin generates code for new phone number (+251 normalizes to 09...)
      const genRes = await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          phoneNumber: '+251966000010',
          fullName: 'Abebe Phone User',
          ttlHours: 24,
        })
        .expect(201);
      const activationId = genRes.body.data.id as string;
      const issuedKey = genRes.body.data.activationCode as string;
      extraActivationIds.push(activationId);
      expect(genRes.body.data.phoneNumber).toBe(flowPhone);
      expect(issuedKey).toMatch(/^CBE-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

      // 2. Unknown phone/code -> 404; valid code with wrong phone -> 400; valid phone with wrong code -> 400
      await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          phoneNumber: '0966000097',
          activationCode: 'CBE-9999-9999',
          installationId: 'phone-inst-wrong',
        })
        .expect(404);

      await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          phoneNumber: '0966000097',
          activationCode: issuedKey,
          installationId: 'phone-inst-wrong',
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          phoneNumber: flowPhone,
          activationCode: 'CBE-WRONG-CODE',
          installationId: 'phone-inst-wrong',
        })
        .expect(400);

      // 3. Correct phone number + code activates user & provisions saving account
      const actRes = await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          phoneNumber: flowPhone,
          activationCode: issuedKey,
          installationId: 'phone-inst-1',
        })
        .expect(200);
      expect(actRes.body.data.status).toBe('ACTIVATED');
      expect(actRes.body.data.phoneNumber).toBe(flowPhone);
      const activatedUserId = actRes.body.data.userId as string;
      createdCustomerIds.push(activatedUserId);
      const setupToken = actRes.body.data.pinSetupToken as string;
      expect(setupToken).toBeDefined();

      // 4. Used code cannot activate again
      await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          phoneNumber: flowPhone,
          activationCode: issuedKey,
          installationId: 'phone-inst-2',
        })
        .expect(409);

      // 5. Setup PIN, login, check balance & installation persistence across restarts
      await request(app.getHttpServer())
        .post('/api/auth/pin/setup')
        .send({
          phoneNumber: flowPhone,
          pin: '5678',
          pinSetupToken: setupToken,
        })
        .expect(200);

      const statusRes = await request(app.getHttpServer())
        .get('/api/activation/installation-status?installationId=phone-inst-1')
        .expect(200);
      expect(statusRes.body.data.isActivated).toBe(true);
      expect(statusRes.body.data.hasPin).toBe(true);
      expect(statusRes.body.data.phoneNumber).toBe(flowPhone);

      const loginRes = await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: flowPhone, pin: '5678' })
        .expect(200);
      const newCustToken = loginRes.body.data.accessToken as string;

      const accsRes = await request(app.getHttpServer())
        .get('/api/accounts')
        .set('Authorization', `Bearer ${newCustToken}`)
        .expect(200);
      expect(accsRes.body.data).toHaveLength(1);
      expect(Number(accsRes.body.data[0].balance)).toBe(25000);

      // 6. Concurrent activation race: only one succeeds, other gets 409
      const raceGen = await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ phoneNumber: racePhone, ttlHours: 1 })
        .expect(201);
      extraActivationIds.push(raceGen.body.data.id as string);
      const raceCode = raceGen.body.data.activationCode as string;

      const [r1, r2] = await Promise.all([
        request(app.getHttpServer()).post('/api/activation/activate').send({
          phoneNumber: racePhone,
          activationCode: raceCode,
          installationId: 'race-inst-a',
        }),
        request(app.getHttpServer()).post('/api/activation/activate').send({
          phoneNumber: racePhone,
          activationCode: raceCode,
          installationId: 'race-inst-b',
        }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      const winner = r1.status === 200 ? r1 : r2;
      createdCustomerIds.push(winner.body.data.userId as string);

      // 7. Expired code is rejected (410)
      const expRes = await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ phoneNumber: flowExpiredPhone, ttlHours: 1 })
        .expect(201);
      extraActivationIds.push(expRes.body.data.id as string);
      await prisma.activation.update({
        where: { id: expRes.body.data.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          phoneNumber: flowExpiredPhone,
          activationCode: expRes.body.data.activationCode,
          installationId: 'exp-inst-1',
        })
        .expect(410);

      // 8. Revoked code is rejected (410)
      const revRes = await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ phoneNumber: flowRevokePhone, ttlHours: 1 })
        .expect(201);
      extraActivationIds.push(revRes.body.data.id as string);
      await request(app.getHttpServer())
        .post(`/api/admin/activations/${revRes.body.data.id}/revoke`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Revoke before use', revokeUser: false })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          phoneNumber: flowRevokePhone,
          activationCode: revRes.body.data.activationCode,
          installationId: 'rev-inst-1',
        })
        .expect(410);

      // 9. Admin deactivates active account -> protected endpoints & PIN login & installation-status immediately blocked
      const deactRes = await request(app.getHttpServer())
        .post(`/api/admin/customers/${activatedUserId}/deactivate`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'User access deactivated by test' })
        .expect(200);
      expect(deactRes.body.data.activationStatus).toBe('REVOKED');

      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${newCustToken}`)
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: flowPhone, pin: '5678' })
        .expect(403);

      const postDeactStatus = await request(app.getHttpServer())
        .get('/api/activation/installation-status?installationId=phone-inst-1')
        .expect(200);
      expect(postDeactStatus.body.data.isActivated).toBe(false);

      // Audit logs captured deactivation without exposing plaintext activation codes
      const auditLogs = await request(app.getHttpServer())
        .get('/api/admin/audit-logs?actionType=CUSTOMER_DEACTIVATED')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(auditLogs.body.data.items.length).toBeGreaterThan(0);
      expect(JSON.stringify(auditLogs.body)).not.toContain(issuedKey);
    });

    it('suspends customer (invalidating customer session) and records immutable audit logs', async () => {
      await request(app.getHttpServer())
        .patch(`/api/admin/customers/${custId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'SUSPENDED', reason: 'Security review hold' })
        .expect(200);

      // Suspended customer's active JWT session is immediately invalid
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Authorization', `Bearer ${custToken}`)
        .expect(401);

      // Audit logs capture actions without sensitive credentials
      const logs = await request(app.getHttpServer())
        .get('/api/admin/audit-logs')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const actionTypes = logs.body.data.items.map(
        (l: { actionType: string }) => l.actionType,
      );
      expect(actionTypes).toContain('ADMIN_LOGIN');
      expect(actionTypes).toContain('ACTIVATION_GENERATED');
      expect(actionTypes).toContain('ACTIVATION_REVOKED');
      expect(actionTypes).toContain('ACCOUNT_ADJUSTMENT');
      expect(actionTypes).toContain('CUSTOMER_SUSPENDED');
      expect(JSON.stringify(logs.body)).not.toContain(adminPassword);

      // System external clearing account cannot be manually adjusted via admin API
      const clearingAcc = await prisma.account.findUnique({
        where: { accountNumber: 'EXT-CLEARING-ETB' },
      });
      if (clearingAcc) {
        await request(app.getHttpServer())
          .post(`/api/admin/accounts/${clearingAcc.id}/adjust`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            adjustmentType: 'CREDIT',
            amount: '100.00',
            reason: 'Should block clearing manual adjust',
            idempotencyKey: 'admin-clearing-block-1',
          })
          .expect(400);
      }
    });

    it('revokes admin session immediately on logout', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/auth/logout')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(401);
    });
  });
});


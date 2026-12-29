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
  const reqCustomerEmail = 'req-new-user@simulator.local';
  const rejectRequestEmail = 'req-reject@simulator.local';
  const raceRequestEmail = 'race-user@simulator.local';

  let adminId: string;
  let custId: string;
  let custAccountId: string;
  let testTxId: string;
  let adminToken: string;
  let custToken: string;
  let generatedActivationId: string;
  let createdReqCustomerId: string | undefined;
  let createdReqId: string | undefined;
  let rejectedReqId: string | undefined;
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
    await prisma.accessRequest.deleteMany({
      where: { email: { in: [reqCustomerEmail, rejectRequestEmail, raceRequestEmail] } },
    });
    const leftovers = await prisma.user.findMany({
      where: {
        OR: [
          { email: { in: [adminEmail, reqCustomerEmail, rejectRequestEmail, raceRequestEmail] } },
          { phoneNumber: { in: [adminPhone, custPhone] } },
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
    const ids = [adminId, custId, createdReqCustomerId].filter(Boolean) as string[];
    const targetIds = [
      adminId,
      custId,
      custAccountId,
      generatedActivationId,
      createdReqCustomerId,
      createdReqId,
      rejectedReqId,
      ...extraActivationIds,
    ].filter(Boolean) as string[];
    await prisma.accessRequest.deleteMany({
      where: { email: { in: [reqCustomerEmail, rejectRequestEmail, raceRequestEmail] } },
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
        .send({ ttlHours: 24 })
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
      const gen = await request(app.getHttpServer())
        .post('/api/admin/activations/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ userId: custId, ttlHours: 12 })
        .expect(201);

      generatedActivationId = gen.body.data.id;
      expect(gen.body.data.activationCode).toMatch(/^CBE-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

      const list = await request(app.getHttpServer())
        .get('/api/admin/activations')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(JSON.stringify(list.body)).not.toContain('activationCodeHash');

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
        .send({ ttlHours: 1 })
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

    it('processes customer email access requests -> admin approval & key generation -> activation by key -> PIN setup & email login', async () => {
      // Customer cannot call admin access-request endpoints
      await request(app.getHttpServer())
        .get('/api/admin/access-requests')
        .set('Authorization', `Bearer ${custToken}`)
        .expect(403);

      // New user sends email request
      const reqRes = await request(app.getHttpServer())
        .post('/api/activation/request')
        .send({
          email: reqCustomerEmail,
          installationId: 'req-install-1',
        })
        .expect(201);
      expect(reqRes.body.data.status).toBe('PENDING');
      expect(reqRes.body.data.alreadyRequested).toBe(false);
      createdReqId = reqRes.body.data.id;

      // Duplicate pending request updates idempotently without creating second row
      const dupReqRes = await request(app.getHttpServer())
        .post('/api/activation/request')
        .send({ email: reqCustomerEmail, fullName: 'Requested User' })
        .expect(201);
      expect(dupReqRes.body.data.alreadyRequested).toBe(true);
      expect(dupReqRes.body.data.id).toBe(createdReqId);

      // Admin dashboard exposes live pending access requests count
      const dashPendingRes = await request(app.getHttpServer())
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(dashPendingRes.body.data.metrics.pendingAccessRequests).toBeGreaterThanOrEqual(1);
      expect(
        dashPendingRes.body.data.recentAccessRequests.some(
          (r: { id: string }) => r.id === createdReqId,
        ),
      ).toBe(true);

      // Concurrent duplicate requests with whitespace/mixed-case create exactly one PENDING row
      const [r1, r2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/activation/request')
          .send({ email: `  ${raceRequestEmail.toUpperCase()}  `, installationId: 'race-inst' })
          .expect(201),
        request(app.getHttpServer())
          .post('/api/activation/request')
          .send({ email: raceRequestEmail, fullName: 'Race Tester', installationId: 'race-inst' })
          .expect(201),
      ]);
      expect(r1.body.data.id).toBe(r2.body.data.id);
      const raceRows = await prisma.accessRequest.findMany({
        where: { email: raceRequestEmail, status: 'PENDING' },
      });
      expect(raceRows).toHaveLength(1);

      // Admin sees pending request
      const listRes = await request(app.getHttpServer())
        .get('/api/admin/access-requests?status=PENDING')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(
        listRes.body.data.items.some(
          (item: { id: string; email: string }) =>
            item.id === createdReqId && item.email === reqCustomerEmail,
        ),
      ).toBe(true);

      // Admin approves request & gets single-use key + provisioned user & Saving Account
      const approveRes = await request(app.getHttpServer())
        .post(`/api/admin/access-requests/${createdReqId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ttlHours: 24 })
        .expect(200);
      const issuedKey = approveRes.body.data.activation.activationCode as string;
      const assignedPhone = approveRes.body.data.phoneNumber as string;
      createdReqCustomerId = approveRes.body.data.activation.userId;
      extraActivationIds.push(approveRes.body.data.activation.id);
      expect(issuedKey).toMatch(/^CBE-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect(assignedPhone).toMatch(/^09\d{8}$/);
      expect(approveRes.body.data.accountNumber).toMatch(/^1000\d{9}$/);

      // Admin can search access requests by assigned customer phone number too
      const searchApprovedByPhone = await request(app.getHttpServer())
        .get(`/api/admin/access-requests?status=APPROVED&search=${assignedPhone}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(
        searchApprovedByPhone.body.data.items.some(
          (item: { id: string }) => item.id === createdReqId,
        ),
      ).toBe(true);

      // Re-approving same request returns 409 Conflict
      await request(app.getHttpServer())
        .post(`/api/admin/access-requests/${createdReqId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ttlHours: 24 })
        .expect(409);

      // Re-submitting access request while an approved AVAILABLE key is active returns APPROVED without creating a duplicate PENDING row
      const repeatAfterApprove = await request(app.getHttpServer())
        .post('/api/activation/request')
        .send({ email: reqCustomerEmail, installationId: 'req-install-1' })
        .expect(201);
      expect(repeatAfterApprove.body.data.id).toBe(createdReqId);
      expect(repeatAfterApprove.body.data.status).toBe('APPROVED');
      expect(repeatAfterApprove.body.data.alreadyRequested).toBe(true);
      const dupPendingCheck = await prisma.accessRequest.findMany({
        where: { email: reqCustomerEmail, status: 'PENDING' },
      });
      expect(dupPendingCheck).toHaveLength(0);

      // Public status check reports APPROVED safely WITHOUT exposing plaintext key
      const statusRes = await request(app.getHttpServer())
        .get(
          `/api/activation/request-status?email=${encodeURIComponent(reqCustomerEmail)}`,
        )
        .expect(200);
      expect(statusRes.body.data.found).toBe(true);
      expect(statusRes.body.data.request.status).toBe('APPROVED');
      expect(JSON.stringify(statusRes.body)).not.toContain(issuedKey);

      // Customer activates using ONLY the issued activation key + installationId
      const actRes = await request(app.getHttpServer())
        .post('/api/activation/activate')
        .send({
          activationCode: issuedKey,
          installationId: 'req-install-1',
        })
        .expect(200);
      expect(actRes.body.data.status).toBe('ACTIVATED');
      expect(actRes.body.data.phoneNumber).toBe(assignedPhone);
      const setupToken = actRes.body.data.pinSetupToken as string;

      // Set 4-digit PIN and log in using email + PIN
      await request(app.getHttpServer())
        .post('/api/auth/pin/setup')
        .send({
          phoneNumber: assignedPhone,
          pin: '5678',
          pinSetupToken: setupToken,
        })
        .expect(200);

      const loginByEmail = await request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ email: reqCustomerEmail, pin: '5678' })
        .expect(200);
      const newCustToken = loginByEmail.body.data.accessToken as string;

      // Newly activated customer has an active Saving Account ready for transactions
      const accsRes = await request(app.getHttpServer())
        .get('/api/accounts')
        .set('Authorization', `Bearer ${newCustToken}`)
        .expect(200);
      expect(accsRes.body.data).toHaveLength(1);
      expect(Number(accsRes.body.data[0].balance)).toBe(25000);

      // Also verify reject workflow & audit trail redaction
      const rejReqRes = await request(app.getHttpServer())
        .post('/api/activation/request')
        .send({ email: rejectRequestEmail })
        .expect(201);
      rejectedReqId = rejReqRes.body.data.id;

      const rejectRes = await request(app.getHttpServer())
        .post(`/api/admin/access-requests/${rejectedReqId}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Unrecognized email' })
        .expect(200);
      expect(rejectRes.body.data.status).toBe('REJECTED');
      expect(rejectRes.body.data.rejectionReason).toBe('Unrecognized email');

      // Public request-status reflects REJECTED + reason cleanly
      const rejStatusRes = await request(app.getHttpServer())
        .get(`/api/activation/request-status?email=${encodeURIComponent(rejectRequestEmail)}`)
        .expect(200);
      expect(rejStatusRes.body.data.found).toBe(true);
      expect(rejStatusRes.body.data.request.status).toBe('REJECTED');
      expect(rejStatusRes.body.data.request.rejectionReason).toBe('Unrecognized email');

      // Re-requesting after rejection creates a fresh PENDING request cleanly
      const reReqAfterReject = await request(app.getHttpServer())
        .post('/api/activation/request')
        .send({ email: rejectRequestEmail, fullName: 'Retry Applicant' })
        .expect(201);
      expect(reReqAfterReject.body.data.status).toBe('PENDING');
      expect(reReqAfterReject.body.data.alreadyRequested).toBe(false);
      expect(reReqAfterReject.body.data.id).not.toBe(rejectedReqId);

      // Audit logs captured approval/rejection without leaking activation key
      const reqAuditLogs = await request(app.getHttpServer())
        .get('/api/admin/audit-logs?actionType=ACCESS_REQUEST_APPROVED')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(reqAuditLogs.body.data.items.length).toBeGreaterThan(0);
      expect(JSON.stringify(reqAuditLogs.body)).not.toContain(issuedKey);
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


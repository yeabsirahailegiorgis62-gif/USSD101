import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AccountType,
  ActivationStatus,
  TransactionStatus,
  TransactionType,
  UserRole,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as request from 'supertest';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { PrismaService } from './database/prisma.service';
import { AccountsService } from './modules/accounts/accounts.service';
import { BeneficiariesService } from './modules/beneficiaries/beneficiaries.service';

describe('Phase 04 Backend-Driven USSD Banking Engine (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accountsService: AccountsService;
  let beneficiariesService: BeneficiariesService;

  const phoneA = '0988000001';
  const phoneB = '0988000002';
  const pinA = '2468';
  const pinB = '1357';

  let userAId: string;
  let userBId: string;
  let accountA1Id: string;
  let accountA2Id: string;
  let accountB1Id: string;
  let beneficiaryB1Id: string;
  let tokenA: string;
  let tokenB: string;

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
    accountsService = app.get(AccountsService);
    beneficiariesService = app.get(BeneficiariesService);

    // Clean up any leftover isolated test records (never touch seed user 0912345678)
    await prisma.adminAuditLog.deleteMany({
      where: { adminIdentifier: { in: [phoneA, phoneB] } },
    });
    await prisma.transaction.deleteMany({
      where: { referenceNumber: { startsWith: 'TEST_USSD_' } },
    });
    await prisma.user.deleteMany({
      where: { phoneNumber: { in: [phoneA, phoneB] } },
    });

    const [hashA, hashB] = await Promise.all([
      bcrypt.hash(pinA, 10),
      bcrypt.hash(pinB, 10),
    ]);

    const userA = await prisma.user.create({
      data: {
        fullName: 'USSD Test Customer A',
        phoneNumber: phoneA,
        pinHash: hashA,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });
    userAId = userA.id;

    const userB = await prisma.user.create({
      data: {
        fullName: 'USSD Test Customer B',
        phoneNumber: phoneB,
        pinHash: hashB,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });
    userBId = userB.id;

    const accA1 = await prisma.account.create({
      data: {
        userId: userAId,
        accountNumber: '1000888800001',
        accountType: AccountType.SAVING,
        balance: '7500.25',
        currency: 'ETB',
      },
    });
    accountA1Id = accA1.id;

    const accA2 = await prisma.account.create({
      data: {
        userId: userAId,
        accountNumber: '1000888800002',
        accountType: AccountType.SAVING,
        balance: '1200.00',
        currency: 'ETB',
      },
    });
    accountA2Id = accA2.id;

    const accB1 = await prisma.account.create({
      data: {
        userId: userBId,
        accountNumber: '1000888800003',
        accountType: AccountType.SAVING,
        balance: '99000.00',
        currency: 'ETB',
      },
    });
    accountB1Id = accB1.id;

    await prisma.beneficiary.createMany({
      data: [
        {
          userId: userAId,
          fullName: 'Test Ben Alpha',
          accountNumber: '1000777700001',
        },
        {
          userId: userAId,
          fullName: 'Test Ben Beta',
          accountNumber: '1000777700002',
        },
      ],
    });

    const benB = await prisma.beneficiary.create({
      data: {
        userId: userBId,
        fullName: 'Secret Ben B',
        accountNumber: '1000777700099',
      },
    });
    beneficiaryB1Id = benB.id;

    // Seed 6 isolated transactions for accountA1 (accountA2 stays empty)
    const baseTime = Date.now() - 60_000;
    const txSeeds = [
      { ref: 'TEST_USSD_1', dir: 'OUT', amt: '10.00', offset: 1000 },
      { ref: 'TEST_USSD_2', dir: 'IN', amt: '200.00', offset: 2000 },
      { ref: 'TEST_USSD_3', dir: 'OUT', amt: '50.00', offset: 3000 },
      { ref: 'TEST_USSD_4', dir: 'IN', amt: '300.00', offset: 4000 },
      { ref: 'TEST_USSD_5', dir: 'OUT', amt: '75.50', offset: 5000 },
      { ref: 'TEST_USSD_6', dir: 'IN', amt: '500.00', offset: 6000 },
    ];

    for (const item of txSeeds) {
      await prisma.transaction.create({
        data: {
          referenceNumber: item.ref,
          sourceAccountId: item.dir === 'OUT' ? accountA1Id : accountB1Id,
          recipientAccountId: item.dir === 'IN' ? accountA1Id : accountB1Id,
          recipientAccountNumber:
            item.dir === 'IN' ? '1000888800001' : '1000888800003',
          recipientName: item.dir === 'IN' ? 'Test Customer A' : 'Test Customer B',
          amount: item.amt,
          transactionType: TransactionType.CBE_TRANSFER,
          status: TransactionStatus.COMPLETED,
          createdAt: new Date(baseTime + item.offset),
        },
      });
    }

    const [loginA, loginB] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: phoneA, pin: pinA })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: phoneB, pin: pinB })
        .expect(200),
    ]);

    tokenA = loginA.body.data.accessToken;
    tokenB = loginB.body.data.accessToken;
  });

  afterAll(async () => {
    const ids = [userAId, userBId].filter(Boolean);
    await prisma.adminAuditLog.deleteMany({
      where: {
        OR: [
          { adminIdentifier: { in: [phoneA, phoneB] } },
          ...(ids.length > 0
            ? [{ adminUserId: { in: ids } }, { targetId: { in: ids } }]
            : []),
        ],
      },
    });
    await prisma.transaction.deleteMany({
      where: { referenceNumber: { startsWith: 'TEST_USSD_' } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: ids } },
    });
    await app.close();
  });

  async function startAndAuthenticateUssd(token: string, pin: string): Promise<string> {
    const startRes = await request(app.getHttpServer())
      .post('/api/ussd/session/start')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '*889#' })
      .expect(200);

    const sessionId = startRes.body.data.sessionId;

    await request(app.getHttpServer())
      .post('/api/ussd/session/input')
      .set('Authorization', `Bearer ${token}`)
      .send({ sessionId, input: pin })
      .expect(200);

    return sessionId;
  }

  describe('Session Start, Code Validation, Initial Menu & Authentication', () => {
    it('rejects unauthenticated USSD session start', async () => {
      await request(app.getHttpServer())
        .post('/api/ussd/session/start')
        .send({ code: '*889#' })
        .expect(401);
    });

    it('rejects invalid USSD codes', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/ussd/session/start')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ code: '*123#' })
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('invalid MMI code');
    });

    it('starts a valid *889# session directly at the reference PIN login prompt', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/ussd/session/start')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ code: '*889#' })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('ACTIVE');
      expect(res.body.data.screen.inputType).toBe('PIN');
      expect(res.body.data.screen.maxLength).toBe(4);
      expect(res.body.data.screen.message).toBe(
        'Welcome to CBE Mobile Banking.\nPlease enter your PIN to login:',
      );

      // Cancel terminates the session cleanly
      const cancelRes = await request(app.getHttpServer())
        .post('/api/ussd/session/cancel')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId: res.body.data.sessionId })
        .expect(200);

      expect(cancelRes.body.data.status).toBe('CANCELLED');
    });

    it('requires PIN verification directly, handles incorrect PIN safely, and preserves reference Main Menu labels', async () => {
      const startRes = await request(app.getHttpServer())
        .post('/api/ussd/session/start')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ code: '*889#' })
        .expect(200);
      const sessionId = startRes.body.data.sessionId;
      expect(startRes.body.data.screen.inputType).toBe('PIN');

      // Submit malformed PIN format retries cleanly
      const badFmtRes = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: 'abc' })
        .expect(200);
      expect(badFmtRes.body.data.screen.errorMessage).toBeDefined();

      // Submit incorrect PIN (does not leak PIN)
      const wrongPinRes = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '9999' })
        .expect(200);
      expect(wrongPinRes.body.data.screen.inputType).toBe('PIN');
      expect(wrongPinRes.body.data.screen.errorMessage).toContain('Invalid');
      expect(JSON.stringify(wrongPinRes.body)).not.toContain('9999');

      // Submit valid PIN -> reaches MAIN_MENU with all 10 reference CBE options
      const mainRes = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: pinA })
        .expect(200);

      expect(mainRes.body.data.screen.options).toEqual([
        { key: '1', label: 'My Account' },
        { key: '2', label: 'Transfer to CBE Account' },
        { key: '3', label: 'Beneficiary' },
        { key: '4', label: 'Own Account Transfer' },
        { key: '5', label: 'CBE Fast Loan' },
        { key: '6', label: 'ATM Cash Out' },
        { key: '7', label: 'Airtime' },
        { key: '8', label: 'Other Transfers' },
        { key: '9', label: 'CBEBirr' },
        { key: '10', label: 'Next' },
      ]);
    });

    it('keeps Options 4-9 unavailable in demo mode, returns via 1:Back, and executes zero transactions', async () => {
      const sessionId = await startAndAuthenticateUssd(tokenA, pinA);
      const txBefore = await prisma.transaction.count();
      const accBefore = (await prisma.account.findUnique({
        where: { id: accountA1Id },
      }))!.balance;

      const unavailableKeys: Array<{ key: string; title: string }> = [
        { key: '4', title: 'Own Account Transfer' },
        { key: '5', title: 'CBE Fast Loan' },
        { key: '6', title: 'ATM Cash Out' },
        { key: '7', title: 'Airtime' },
        { key: '8', title: 'Other Transfers' },
        { key: '9', title: 'CBEBirr' },
      ];

      for (const item of unavailableKeys) {
        const res = await request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ sessionId, input: item.key })
          .expect(200);

        expect(res.body.data.screen.title).toBe(item.title);
        expect(res.body.data.screen.message).toContain(
          'This service is currently unavailable.',
        );
        expect(res.body.data.screen.message).not.toMatch(/demo/i);
        expect(res.body.data.screen.options).toEqual([
          { key: '1', label: 'Back' },
        ]);

        // Invalid input stays on placeholder
        const stay = await request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ sessionId, input: '9' })
          .expect(200);
        expect(stay.body.data.screen.errorMessage).toContain('Enter 1 to go Back');

        // Enter 1 -> returns to MAIN_MENU
        const back = await request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ sessionId, input: '1' })
          .expect(200);
        expect(back.body.data.screen.title).toBe('CBE Mobile Banking');
        expect(back.body.data.screen.options).toHaveLength(10);
      }

      // 10. Next -> 1. CBE Birr unavailable preview -> 1. Back -> 3. Back to Main Menu
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '10' })
        .expect(200);
      const birrInfo = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      expect(birrInfo.body.data.screen.message).toContain(
        'This service is currently unavailable.',
      );
      expect(birrInfo.body.data.screen.message).not.toMatch(/demo/i);
      expect(birrInfo.body.data.screen.options).toEqual([
        { key: '1', label: 'Back' },
      ]);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      const backToMain = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '3' })
        .expect(200);
      expect(backToMain.body.data.screen.options).toHaveLength(10);

      const txAfter = await prisma.transaction.count();
      const accAfter = (await prisma.account.findUnique({
        where: { id: accountA1Id },
      }))!.balance;
      expect(txAfter).toBe(txBefore);
      expect(accAfter.toFixed(2)).toBe(accBefore.toFixed(2));
    });
  });

  describe('My Account, Mini Statement, Beneficiaries, Back Navigation & Placeholders', () => {
    it('navigates My Account -> Balance Inquiry, Mini Statement (latest 5 & empty), Account Details, and Back', async () => {
      const sessionId = await startAndAuthenticateUssd(tokenA, pinA);

      // Select 1. My Account
      const myAcc = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      expect(myAcc.body.data.screen.options).toHaveLength(4);

      // Select 1. Balance Inquiry -> Account Selection
      const accSelect = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      expect(accSelect.body.data.screen.options).toEqual([
        { key: '1', label: 'Saving Account-0001' },
        { key: '2', label: 'Saving Account-0002' },
        { key: '3', label: 'Back' },
      ]);

      // Select account 1 -> Balance Result (actual DB balance ETB 7,500.25)
      const balRes = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      expect(balRes.body.data.screen.message).toContain('1000888800001');
      expect(balRes.body.data.screen.message).toContain('ETB 7,500.25');

      // Back (0) -> Account Selection -> Back (3) -> My Account
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '0' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '3' })
        .expect(200);

      // Select 2. Mini Statement -> Select Account 1 (latest 5 of 6, newest first)
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '2' })
        .expect(200);
      const mini1 = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      expect(mini1.body.data.screen.message).toContain('1. Credit ETB 500.00');
      expect(mini1.body.data.screen.message).toContain('2. Debit ETB 75.50');
      expect(mini1.body.data.screen.message).toContain('5. Credit ETB 200.00');
      expect(mini1.body.data.screen.message).not.toContain('ETB 10.00');
      expect(mini1.body.data.screen.message).not.toContain(accountA1Id);

      // Back (0) -> Select Account 2 (empty transaction history)
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '0' })
        .expect(200);
      const miniEmpty = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '2' })
        .expect(200);
      expect(miniEmpty.body.data.screen.message).toContain(
        'No recent transactions found.',
      );

      // Back (0) -> Back (3) -> Select 3. Account Details -> Account 1
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '0' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '3' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '3' })
        .expect(200);
      const detailsRes = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      expect(detailsRes.body.data.screen.message).toContain('USSD Test Customer A');
      expect(detailsRes.body.data.screen.message).toContain('1000888800001');
      expect(detailsRes.body.data.screen.message).toContain('Status: Active');
    });

    it('navigates Beneficiary menu, lists beneficiaries, views details, and checks Other Services', async () => {
      const sessionId = await startAndAuthenticateUssd(tokenA, pinA);

      // 3. Beneficiary -> 1. View Beneficiaries
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '3' })
        .expect(200);
      const listRes = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      expect(listRes.body.data.screen.options).toEqual([
        { key: '1', label: 'Test Ben Alpha' },
        { key: '2', label: 'Test Ben Beta' },
        { key: '3', label: 'Back' },
      ]);
      expect(JSON.stringify(listRes.body)).not.toContain('Secret Ben B');

      // Select Beneficiary 1 -> Details
      const benDetail = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(200);
      expect(benDetail.body.data.screen.message).toContain('Test Ben Alpha');
      expect(benDetail.body.data.screen.message).toContain('1000777700001');

      // Back to Main Menu (0 -> 3 -> 2)
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '0' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '3' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '2' })
        .expect(200);

      // Invalid main menu option -> retries cleanly
      const invalidMain = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '99' })
        .expect(200);
      expect(invalidMain.body.data.screen.errorMessage).toBeDefined();

      // 10. Next -> Other Services -> 3. Back
      const nextMenu = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '10' })
        .expect(200);
      expect(nextMenu.body.data.screen.options).toEqual([
        { key: '1', label: 'CBE Birr' },
        { key: '2', label: 'Help' },
        { key: '3', label: 'Back' },
      ]);
      const backMain = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '3' })
        .expect(200);
      expect(backMain.body.data.screen.title).toBe('CBE Mobile Banking');
    });
  });

  describe('Session Ownership, Cancellation, Expiration, Account/Beneficiary Isolation & Lockout', () => {
    it('prevents another customer from accessing or cancelling a session, and enforces account/beneficiary isolation', async () => {
      const sessionA = await startAndAuthenticateUssd(tokenA, pinA);

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ sessionId: sessionA, input: '1' })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/ussd/session/cancel')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ sessionId: sessionA })
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/ussd/session/${sessionA}`)
        .set('Authorization', `Bearer ${tokenB}`)
        .expect(403);

      await expect(
        accountsService.getAccountForUser(accountB1Id, userAId),
      ).rejects.toThrow();

      await expect(
        beneficiariesService.getForUser(beneficiaryB1Id, userAId),
      ).rejects.toThrow();
    });

    it('cancels a session and prevents reuse', async () => {
      const sessionId = await startAndAuthenticateUssd(tokenA, pinA);

      const cancelRes = await request(app.getHttpServer())
        .post('/api/ussd/session/cancel')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId })
        .expect(200);
      expect(cancelRes.body.data.status).toBe('CANCELLED');

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(410);
    });

    it('rejects expired sessions', async () => {
      const sessionId = await startAndAuthenticateUssd(tokenA, pinA);

      await prisma.ussdSession.update({
        where: { id: sessionId },
        data: { expiresAt: new Date(Date.now() - 5_000) },
      });

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId, input: '1' })
        .expect(410);
    });

    it('enforces 3-attempt PIN lockout during USSD PIN verification', async () => {
      const startRes = await request(app.getHttpServer())
        .post('/api/ussd/session/start')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ code: '*889#' })
        .expect(200);
      const sessionId = startRes.body.data.sessionId;

      // 2 wrong PIN attempts stay on PIN_INPUT
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ sessionId, input: '0000' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ sessionId, input: '0000' })
        .expect(200);

      // 3rd wrong PIN attempt triggers 429 lockout
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ sessionId, input: '0000' })
        .expect(429);

      // New session even with correct PIN is blocked while locked out
      const startLocked = await request(app.getHttpServer())
        .post('/api/ussd/session/start')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ code: '*889#' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ sessionId: startLocked.body.data.sessionId, input: pinB })
        .expect(429);
    });

    it('prompts for recipient full name without leaking DB identity and proceeds directly to Enter Amount for saved beneficiaries', async () => {
      const savedBen = await prisma.beneficiary.create({
        data: {
          userId: userAId,
          fullName: 'Test Customer B',
          accountNumber: '1000888800003',
        },
      });

      const sessionA = await startAndAuthenticateUssd(tokenA, pinA);

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId: sessionA, input: '2' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ sessionId: sessionA, input: '1' })
        .expect(200);

      try {
        const namePrompt = await request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ sessionId: sessionA, input: '1000888800003' })
          .expect(200);
        expect(namePrompt.body.data.screen.title).toBe('Recipient Full Name');
        expect(namePrompt.body.data.screen.message).toContain(
          'Enter recipient full name:',
        );
        expect(JSON.stringify(namePrompt.body)).not.toContain('Test Customer B');

        const amountPrompt = await request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ sessionId: sessionA, input: 'Arbitrary Saved Label' })
          .expect(200);
        expect(amountPrompt.body.data.screen.title).toBe('Enter Amount');
        expect(amountPrompt.body.data.screen.message).toContain('Enter Amount');
        expect(amountPrompt.body.data.screen.message).toContain(
          'Arbitrary Saved Label ETB Saving Account-0003',
        );
        expect(amountPrompt.body.data.screen.errorMessage).toBeUndefined();
      } finally {
        await prisma.beneficiary.delete({ where: { id: savedBen.id } });
      }
    });
  });
});


import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AccountType,
  ActivationStatus,
  LedgerEntryType,
  PendingTransferStatus,
  Prisma,
  TransactionStatus,
  TransactionType,
  TransferDestinationType,
  UserRole,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as request from 'supertest';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { PrismaService } from './database/prisma.service';
import { AccountsService } from './modules/accounts/accounts.service';
import {
  EXTERNAL_CLEARING_ACCOUNT_NUMBER,
  TransactionsService,
} from './modules/transactions/transactions.service';

describe('Phase 05 Secure Transaction Processing Engine (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let transactionsService: TransactionsService;
  let accountsService: AccountsService;

  const phoneSender = '0977000001';
  const phoneRecipient = '0977000002';
  const phoneOther = '0977000003';
  const pinSender = '2468';
  const pinRecipient = '1357';
  const pinOther = '5555';

  let senderId: string;
  let recipientId: string;
  let otherId: string;

  let senderActiveAccId: string;
  let senderInactiveAccId: string;
  let recipientActiveAccId: string;
  let recipientInactiveAccId: string;
  let otherActiveAccId: string;

  let tokenSender: string;
  let tokenRecipient: string;
  let tokenOther: string;

  const senderActiveAcctNo = '1000777000001';
  const senderInactiveAcctNo = '1000777000002';
  const recipientActiveAcctNo = '1000777000003';
  const recipientInactiveAcctNo = '1000777000004';
  const otherActiveAcctNo = '1000777000005';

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
    transactionsService = app.get(TransactionsService);
    accountsService = app.get(AccountsService);

    // Clean up any leftover test data (never touch seeded Abebe Kebede records)
    const existingUsers = await prisma.user.findMany({
      where: { phoneNumber: { in: [phoneSender, phoneRecipient, phoneOther] } },
      select: { id: true },
    });
    const existingUserIds = existingUsers.map((u) => u.id);
    const existingAccs =
      existingUserIds.length > 0
        ? await prisma.account.findMany({
            where: { userId: { in: existingUserIds } },
            select: { id: true },
          })
        : [];
    const existingAccIds = existingAccs.map((a) => a.id);
    await prisma.adminAuditLog.deleteMany({
      where: {
        OR: [
          { adminIdentifier: { in: [phoneSender, phoneRecipient, phoneOther] } },
          ...(existingUserIds.length > 0
            ? [
                { adminUserId: { in: existingUserIds } },
                { targetId: { in: existingUserIds } },
              ]
            : []),
          ...(existingAccIds.length > 0
            ? [{ targetId: { in: existingAccIds } }]
            : []),
        ],
      },
    });
    if (existingUserIds.length > 0) {
      await prisma.accountAdjustment.deleteMany({
        where: { account: { userId: { in: existingUserIds } } },
      });
      await prisma.pendingTransfer.deleteMany({
        where: {
          OR: [
            { userId: { in: existingUserIds } },
            { recipientUserId: { in: existingUserIds } },
          ],
        },
      });
      await prisma.ledgerEntry.deleteMany({
        where: {
          OR: [
            { account: { userId: { in: existingUserIds } } },
            { transaction: { senderUserId: { in: existingUserIds } } },
            { transaction: { sourceAccount: { userId: { in: existingUserIds } } } },
          ],
        },
      });
      await prisma.receipt.deleteMany({
        where: {
          OR: [
            { transaction: { senderUserId: { in: existingUserIds } } },
            { transaction: { sourceAccount: { userId: { in: existingUserIds } } } },
          ],
        },
      });
      await prisma.message.deleteMany({
        where: { userId: { in: existingUserIds } },
      });
      await prisma.transaction.deleteMany({
        where: {
          OR: [
            { senderUserId: { in: existingUserIds } },
            { recipientUserId: { in: existingUserIds } },
            { sourceAccount: { userId: { in: existingUserIds } } },
          ],
        },
      });
      await prisma.user.deleteMany({
        where: { id: { in: existingUserIds } },
      });
      const clearingAccBefore = await prisma.account.findUnique({
        where: { accountNumber: EXTERNAL_CLEARING_ACCOUNT_NUMBER },
        select: { id: true },
      });
      if (clearingAccBefore) {
        const agg = await prisma.ledgerEntry.aggregate({
          where: { accountId: clearingAccBefore.id },
          _sum: { amount: true },
        });
        await prisma.account.update({
          where: { id: clearingAccBefore.id },
          data: { balance: agg._sum.amount ?? '0.00' },
        });
      }
    }

    const [hashS, hashR, hashO] = await Promise.all([
      bcrypt.hash(pinSender, 10),
      bcrypt.hash(pinRecipient, 10),
      bcrypt.hash(pinOther, 10),
    ]);

    const sender = await prisma.user.create({
      data: {
        fullName: 'Tx Test Sender',
        phoneNumber: phoneSender,
        pinHash: hashS,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });
    senderId = sender.id;

    const recipient = await prisma.user.create({
      data: {
        fullName: 'Tx Test Recipient',
        phoneNumber: phoneRecipient,
        pinHash: hashR,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });
    recipientId = recipient.id;

    const other = await prisma.user.create({
      data: {
        fullName: 'Tx Test Other',
        phoneNumber: phoneOther,
        pinHash: hashO,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });
    otherId = other.id;

    const [accS1, accS2, accR1, accR2, accO1] = await Promise.all([
      prisma.account.create({
        data: {
          userId: senderId,
          accountNumber: senderActiveAcctNo,
          accountType: AccountType.SAVING,
          balance: '10000.00',
          isActive: true,
        },
      }),
      prisma.account.create({
        data: {
          userId: senderId,
          accountNumber: senderInactiveAcctNo,
          accountType: AccountType.SAVING,
          balance: '5000.00',
          isActive: false,
        },
      }),
      prisma.account.create({
        data: {
          userId: recipientId,
          accountNumber: recipientActiveAcctNo,
          accountType: AccountType.SAVING,
          balance: '1000.00',
          isActive: true,
        },
      }),
      prisma.account.create({
        data: {
          userId: recipientId,
          accountNumber: recipientInactiveAcctNo,
          accountType: AccountType.SAVING,
          balance: '100.00',
          isActive: false,
        },
      }),
      prisma.account.create({
        data: {
          userId: otherId,
          accountNumber: otherActiveAcctNo,
          accountType: AccountType.SAVING,
          balance: '3000.00',
          isActive: true,
        },
      }),
    ]);

    senderActiveAccId = accS1.id;
    senderInactiveAccId = accS2.id;
    recipientActiveAccId = accR1.id;
    recipientInactiveAccId = accR2.id;
    otherActiveAccId = accO1.id;

    const [lS, lR, lO] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: phoneSender, pin: pinSender })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: phoneRecipient, pin: pinRecipient })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/auth/pin/verify')
        .send({ phoneNumber: phoneOther, pin: pinOther })
        .expect(200),
    ]);

    tokenSender = lS.body.data.accessToken;
    tokenRecipient = lR.body.data.accessToken;
    tokenOther = lO.body.data.accessToken;
  });

  afterAll(async () => {
    const ids = [senderId, recipientId, otherId].filter(Boolean);
    if (ids.length > 0) {
      const testAccs = await prisma.account.findMany({
        where: { userId: { in: ids } },
        select: { id: true },
      });
      const testAccIds = testAccs.map((a) => a.id);
      await prisma.adminAuditLog.deleteMany({
        where: {
          OR: [
            { adminIdentifier: { in: [phoneSender, phoneRecipient, phoneOther] } },
            { adminUserId: { in: ids } },
            { targetId: { in: [...ids, ...testAccIds] } },
          ],
        },
      });
      await prisma.accountAdjustment.deleteMany({
        where: { account: { userId: { in: ids } } },
      });
      await prisma.pendingTransfer.deleteMany({
        where: {
          OR: [
            { userId: { in: ids } },
            { recipientUserId: { in: ids } },
          ],
        },
      });
      await prisma.ledgerEntry.deleteMany({
        where: {
          OR: [
            { account: { userId: { in: ids } } },
            { transaction: { senderUserId: { in: ids } } },
            { transaction: { sourceAccount: { userId: { in: ids } } } },
          ],
        },
      });
      await prisma.receipt.deleteMany({
        where: {
          OR: [
            { transaction: { senderUserId: { in: ids } } },
            { transaction: { sourceAccount: { userId: { in: ids } } } },
          ],
        },
      });
      await prisma.message.deleteMany({ where: { userId: { in: ids } } });
      await prisma.transaction.deleteMany({
        where: {
          OR: [
            { senderUserId: { in: ids } },
            { recipientUserId: { in: ids } },
            { sourceAccount: { userId: { in: ids } } },
          ],
        },
      });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      const clearingAccAfter = await prisma.account.findUnique({
        where: { accountNumber: EXTERNAL_CLEARING_ACCOUNT_NUMBER },
        select: { id: true },
      });
      if (clearingAccAfter) {
        const agg = await prisma.ledgerEntry.aggregate({
          where: { accountId: clearingAccAfter.id },
          _sum: { amount: true },
        });
        await prisma.account.update({
          where: { id: clearingAccAfter.id },
          data: { balance: agg._sum.amount ?? '0.00' },
        });
      }
    }
    await app.close();
  });

  describe('Transfer Validation (Source, Destination, Amount, Fees, Reason)', () => {
    it('resolves registered & unregistered destinations without verifying holder names and rejects inactive/self accounts', async () => {
      // Registered destination by account number and phone number
      const resolved = await transactionsService.resolveTransferDestination(
        recipientActiveAcctNo,
        senderActiveAccId,
      );
      expect(resolved.destinationType).toBe(TransferDestinationType.REGISTERED);
      expect(resolved.isExternal).toBe(false);
      expect(resolved.accountId).toBe(recipientActiveAccId);

      const resolvedByPhone = await transactionsService.resolveTransferDestination(
        phoneRecipient,
        senderActiveAccId,
      );
      expect(resolvedByPhone.accountNumber).toBe(recipientActiveAcctNo);

      // Unregistered arbitrary 13-digit account & mobile phone resolve cleanly as EXTERNAL_DEMO
      const extAcct = await transactionsService.resolveTransferDestination(
        '9999111222333',
        senderActiveAccId,
      );
      expect(extAcct.destinationType).toBe(TransferDestinationType.EXTERNAL_DEMO);
      expect(extAcct.isExternal).toBe(true);
      expect(extAcct.accountId).toBeNull();
      expect(extAcct.userId).toBeNull();

      const extPhone = await transactionsService.resolveTransferDestination(
        '0922334455',
        senderActiveAccId,
      );
      expect(extPhone.destinationType).toBe(TransferDestinationType.EXTERNAL_DEMO);
      expect(extPhone.accountNumber).toBe('0922334455');

      // Syntactic recipient name validation accepts any valid 2..80 char name regardless of holder
      expect(() =>
        transactionsService.validateRecipientNameInput('   '),
      ).toThrow();
      expect(() =>
        transactionsService.validateRecipientNameInput('A'),
      ).toThrow();
      expect(
        transactionsService.validateRecipientNameInput('  Arbitrary   Recipient  '),
      ).toBe('Arbitrary Recipient');

      // Inactive registered recipient must still be rejected
      await expect(
        transactionsService.resolveTransferDestination(recipientInactiveAcctNo),
      ).rejects.toThrow(/not eligible/);

      // Self-account transfer must still be rejected
      await expect(
        transactionsService.resolveTransferDestination(
          senderActiveAcctNo,
          senderActiveAccId,
        ),
      ).rejects.toThrow(/cannot be the same/);

      // Inactive source account
      await expect(
        transactionsService.createPendingTransfer({
          userId: senderId,
          sourceAccountId: senderInactiveAccId,
          recipientAccountNumber: recipientActiveAcctNo,
          enteredRecipientName: 'Arbitrary Name',
          amount: '100.00',
          reason: 'Test',
        }),
      ).rejects.toThrow();

      // Source account owned by another user
      await expect(
        transactionsService.createPendingTransfer({
          userId: senderId,
          sourceAccountId: otherActiveAccId,
          recipientAccountNumber: recipientActiveAcctNo,
          enteredRecipientName: 'Arbitrary Name',
          amount: '100.00',
          reason: 'Test',
        }),
      ).rejects.toThrow();
    });

    it('rejects invalid, zero, negative, excessive-precision, over-max, insufficient amounts and invalid reasons', async () => {
      for (const badAmount of ['abc', '0', '0.00', '-50.00', '10.123', '100000.01']) {
        expect(() =>
          transactionsService.validateAmountAndCalculateFees(badAmount),
        ).toThrow();
      }

      // Insufficient balance
      await expect(
        transactionsService.createPendingTransfer({
          userId: senderId,
          sourceAccountId: senderActiveAccId,
          recipientAccountNumber: recipientActiveAcctNo,
          enteredRecipientName: 'Tx Test Recipient',
          amount: '95000.00',
          reason: 'Too large',
        }),
      ).rejects.toThrow(/Insufficient balance/);

      // Invalid reasons (empty, control chars, >100 chars)
      expect(() => transactionsService.validateReason('   ')).toThrow();
      expect(() => transactionsService.validateReason('Bad\x00Reason')).toThrow();
      expect(() =>
        transactionsService.validateReason('a'.repeat(101)),
      ).toThrow();
    });
  });

  describe('Atomic Execution, Ledger, Receipt, SMS, Fee Calculation & Rollback', () => {
    it('executes transfer atomically with ledger entries, receipt, SMS, and exact balance invariants', async () => {
      const pending = await transactionsService.createPendingTransfer({
        userId: senderId,
        sourceAccountId: senderActiveAccId,
        recipientAccountNumber: recipientActiveAcctNo,
        enteredRecipientName: 'Tx Test Recipient',
        amount: '500.00',
        reason: 'Personal transfer',
      });

      const res = await request(app.getHttpServer())
        .post('/api/transactions/transfer')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          pendingTransferId: pending.id,
          idempotencyKey: pending.idempotencyKey,
          pin: pinSender,
        })
        .expect(200);

      expect(res.body.success).toBe(true);
      const data = res.body.data;
      expect(data.referenceNumber).toMatch(/^CBE-[A-F0-9]{8}$/);
      expect(data.status).toBe(TransactionStatus.SUCCESS);
      expect(data.amount).toBe('500.00');
      expect(data.serviceCharge).toBe('0.50');
      expect(data.vat).toBe('0.08');
      expect(data.disasterRecovery).toBe('0.03');
      expect(data.totalDebit).toBe('500.61');

      const [srcAfter, dstAfter, ledgerRows, receiptRow, msgRow] =
        await Promise.all([
          prisma.account.findUnique({ where: { id: senderActiveAccId } }),
          prisma.account.findUnique({ where: { id: recipientActiveAccId } }),
          prisma.ledgerEntry.findMany({
            where: { transactionId: data.transactionId },
          }),
          prisma.receipt.findUnique({
            where: { transactionId: data.transactionId },
          }),
          prisma.message.findFirst({
            where: { transactionId: data.transactionId },
          }),
        ]);

      expect(srcAfter?.balance.toFixed(2)).toBe('9499.39');
      expect(dstAfter?.balance.toFixed(2)).toBe('1500.00');
      expect(ledgerRows).toHaveLength(2);
      expect(
        ledgerRows.find((l) => l.entryType === LedgerEntryType.DEBIT)?.amount.toFixed(2),
      ).toBe('500.61');
      expect(
        ledgerRows.find((l) => l.entryType === LedgerEntryType.CREDIT)?.amount.toFixed(2),
      ).toBe('500.00');
      expect(receiptRow).not.toBeNull();
      expect(msgRow?.sender).toBe('CBE');
      expect(msgRow?.transactionId).toBe(data.transactionId);
      expect(msgRow?.messageBody).toContain(
        'You have successfully transferred ETB 500.00 from account 1**',
      );
      expect(msgRow?.messageBody).toContain(
        'Service charge of ETB 0.50 and VAT(15%) of ETB 0.08 and Disaster Recovery(5%) of 0.03 with total of ETB 500.61. Your current balance is ETB 9,499.39.',
      );
      expect(msgRow?.messageBody).toContain('Thanks for Banking with CBE.');
      expect(msgRow?.messageBody).toContain('https://mbreciept.cbe.com.et/v2-');
      expect(msgRow?.messageBody).toContain(
        'for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6',
      );
      expect(msgRow?.messageBody).not.toMatch(/CBE DEMO|simulated|External Demo|demo mode/i);
    });

    it('calculates tiered service charge, VAT (15%), and Disaster Recovery (5%) accurately across amount tiers without float errors', () => {
      const small = transactionsService.validateAmountAndCalculateFees('5.00');
      expect(small.serviceCharge.toFixed(2)).toBe('0.00');
      expect(small.vat.toFixed(2)).toBe('0.00');
      expect(small.disasterRecovery.toFixed(2)).toBe('0.00');
      expect(small.totalDebit.toFixed(2)).toBe('5.00');

      const smallBoundary = transactionsService.validateAmountAndCalculateFees('50.00');
      expect(smallBoundary.totalDebit.toFixed(2)).toBe('50.00');

      const medium = transactionsService.validateAmountAndCalculateFees('130.00');
      expect(medium.serviceCharge.toFixed(2)).toBe('0.50');
      expect(medium.vat.toFixed(2)).toBe('0.08');
      expect(medium.disasterRecovery.toFixed(2)).toBe('0.03');
      expect(medium.totalDebit.toFixed(2)).toBe('130.61');

      const upperMedium = transactionsService.validateAmountAndCalculateFees('1000.00');
      expect(upperMedium.serviceCharge.toFixed(2)).toBe('1.00');
      expect(upperMedium.vat.toFixed(2)).toBe('0.15');
      expect(upperMedium.disasterRecovery.toFixed(2)).toBe('0.05');
      expect(upperMedium.totalDebit.toFixed(2)).toBe('1001.20');

      const large = transactionsService.validateAmountAndCalculateFees('6000.00');
      expect(large.serviceCharge.toFixed(2)).toBe('2.00');
      expect(large.vat.toFixed(2)).toBe('0.30');
      expect(large.disasterRecovery.toFixed(2)).toBe('0.10');
      expect(large.totalDebit.toFixed(2)).toBe('6002.40');
    });

    it('rolls back all changes if an error occurs inside the database transaction', async () => {
      const beforeSrc = await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      });
      const beforeDst = await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      });

      const pending = await transactionsService.createPendingTransfer({
        userId: senderId,
        sourceAccountId: senderActiveAccId,
        recipientAccountNumber: recipientActiveAcctNo,
        enteredRecipientName: 'Tx Test Recipient',
        amount: '250.00',
        reason: 'Rollback test',
      });

      // Lower source balance below pending.totalDebit to trigger rollback mid-transaction
      await prisma.account.update({
        where: { id: senderActiveAccId },
        data: { balance: '100.00' },
      });

      await expect(
        transactionsService.executeTransfer({
          userId: senderId,
          pendingTransferId: pending.id,
          idempotencyKey: pending.idempotencyKey,
          pin: pinSender,
        }),
      ).rejects.toThrow(/Insufficient balance/);

      // Restore balance & confirm recipient was NOT credited and no ledger/receipt created
      const dstAfter = await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      });
      const pendingAfter = await prisma.pendingTransfer.findUnique({
        where: { id: pending.id },
      });
      expect(dstAfter?.balance.toFixed(2)).toBe(beforeDst?.balance.toFixed(2));
      expect(pendingAfter?.status).toBe(PendingTransferStatus.PENDING);
      expect(pendingAfter?.transactionId).toBeNull();

      await prisma.account.update({
        where: { id: senderActiveAccId },
        data: { balance: beforeSrc!.balance },
      });
      await transactionsService.cancelPendingTransfer(pending.id, senderId);
    });
  });

  describe('Idempotency, Concurrency & Cross-User Authorization', () => {
    it('returns original transaction on duplicate requests and rejects key reuse with mismatched transfer', async () => {
      const pending1 = await transactionsService.createPendingTransfer({
        userId: senderId,
        sourceAccountId: senderActiveAccId,
        recipientAccountNumber: recipientActiveAcctNo,
        enteredRecipientName: 'Tx Test Recipient',
        amount: '200.00',
        reason: 'Idempotency test',
      });

      const pending2 = await transactionsService.createPendingTransfer({
        userId: senderId,
        sourceAccountId: senderActiveAccId,
        recipientAccountNumber: recipientActiveAcctNo,
        enteredRecipientName: 'Tx Test Recipient',
        amount: '300.00',
        reason: 'Different transfer',
      });

      const srcBefore = await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      });

      // Concurrent duplicate calls with identical key
      const [r1, r2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/transactions/transfer')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({
            pendingTransferId: pending1.id,
            idempotencyKey: pending1.idempotencyKey,
            pin: pinSender,
          }),
        request(app.getHttpServer())
          .post('/api/transactions/transfer')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({
            pendingTransferId: pending1.id,
            idempotencyKey: pending1.idempotencyKey,
            pin: pinSender,
          }),
      ]);

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r1.body.data.referenceNumber).toBe(r2.body.data.referenceNumber);

      // Retry after response interruption
      const r3 = await request(app.getHttpServer())
        .post('/api/transactions/transfer')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          pendingTransferId: pending1.id,
          idempotencyKey: pending1.idempotencyKey,
          pin: pinSender,
        })
        .expect(200);
      expect(r3.body.data.idempotentReplay).toBe(true);
      expect(r3.body.data.referenceNumber).toBe(r1.body.data.referenceNumber);

      // Debited ONLY ONCE (200.61 including tiered fee)
      const srcAfter = await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      });
      expect(srcAfter?.balance.toFixed(2)).toBe(
        srcBefore!.balance.sub('200.61').toFixed(2),
      );

      // Reusing key with different pendingTransferId -> 409 Conflict
      await request(app.getHttpServer())
        .post('/api/transactions/transfer')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          pendingTransferId: pending2.id,
          idempotencyKey: pending1.idempotencyKey,
          pin: pinSender,
        })
        .expect(409);

      await transactionsService.cancelPendingTransfer(pending2.id, senderId);
    });

    it('prevents two concurrent transfers from spending the same balance (never negative)', async () => {
      // Set sender balance to exactly 1000.00 and submit two 700.00 transfers concurrently
      const savedBalance = (await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      }))!.balance;

      await prisma.account.update({
        where: { id: senderActiveAccId },
        data: { balance: '1000.00' },
      });

      const [p1, p2] = await Promise.all([
        transactionsService.createPendingTransfer({
          userId: senderId,
          sourceAccountId: senderActiveAccId,
          recipientAccountNumber: recipientActiveAcctNo,
          enteredRecipientName: 'Tx Test Recipient',
          amount: '700.00',
          reason: 'Race 1',
        }),
        transactionsService.createPendingTransfer({
          userId: senderId,
          sourceAccountId: senderActiveAccId,
          recipientAccountNumber: recipientActiveAcctNo,
          enteredRecipientName: 'Tx Test Recipient',
          amount: '700.00',
          reason: 'Race 2',
        }),
      ]);

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/transactions/transfer')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({
            pendingTransferId: p1.id,
            idempotencyKey: p1.idempotencyKey,
            pin: pinSender,
          }),
        request(app.getHttpServer())
          .post('/api/transactions/transfer')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({
            pendingTransferId: p2.id,
            idempotencyKey: p2.idempotencyKey,
            pin: pinSender,
          }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([200, 400]);

      const afterSrc = await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      });
      expect(afterSrc?.balance.toFixed(2)).toBe('298.80');
      expect(afterSrc!.balance.gte(0)).toBe(true);

      // Restore balance for remaining tests
      await prisma.account.update({
        where: { id: senderActiveAccId },
        data: { balance: savedBalance },
      });
    });

    it('handles concurrent credits to the same recipient without lost updates', async () => {
      const dstBefore = (await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      }))!.balance;

      const [pSender, pOther] = await Promise.all([
        transactionsService.createPendingTransfer({
          userId: senderId,
          sourceAccountId: senderActiveAccId,
          recipientAccountNumber: recipientActiveAcctNo,
          enteredRecipientName: 'Tx Test Recipient',
          amount: '150.00',
          reason: 'Concurrent credit 1',
        }),
        transactionsService.createPendingTransfer({
          userId: otherId,
          sourceAccountId: otherActiveAccId,
          recipientAccountNumber: recipientActiveAcctNo,
          enteredRecipientName: 'Tx Test Recipient',
          amount: '250.00',
          reason: 'Concurrent credit 2',
        }),
      ]);

      await Promise.all([
        request(app.getHttpServer())
          .post('/api/transactions/transfer')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({
            pendingTransferId: pSender.id,
            idempotencyKey: pSender.idempotencyKey,
            pin: pinSender,
          })
          .expect(200),
        request(app.getHttpServer())
          .post('/api/transactions/transfer')
          .set('Authorization', `Bearer ${tokenOther}`)
          .send({
            pendingTransferId: pOther.id,
            idempotencyKey: pOther.idempotencyKey,
            pin: pinOther,
          })
          .expect(200),
      ]);

      const dstAfter = await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      });
      expect(dstAfter?.balance.toFixed(2)).toBe(
        dstBefore.add('400.00').toFixed(2),
      );
    });

    it('enforces authorization on transactions, receipts, messages, and unauthenticated requests', async () => {
      await request(app.getHttpServer()).get('/api/transactions').expect(401);
      await request(app.getHttpServer()).get('/api/messages').expect(401);

      const senderTxs = await request(app.getHttpServer())
        .get('/api/transactions')
        .set('Authorization', `Bearer ${tokenSender}`)
        .expect(200);
      expect(senderTxs.body.data.length).toBeGreaterThan(0);
      const txId = senderTxs.body.data[0].id;

      // Unrelated user (other) cannot inspect sender's receipt
      await request(app.getHttpServer())
        .get(`/api/transactions/${txId}/receipt`)
        .set('Authorization', `Bearer ${tokenOther}`)
        .expect(403);

      // Sender can inspect receipt
      const receiptRes = await request(app.getHttpServer())
        .get(`/api/transactions/${txId}/receipt`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .expect(200);
      expect(receiptRes.body.data.receiptData.status).toBe('Successful');

      // Messages isolation + read receipt
      const senderMsgs = await request(app.getHttpServer())
        .get('/api/messages')
        .set('Authorization', `Bearer ${tokenSender}`)
        .expect(200);
      const msgId = senderMsgs.body.data[0].id;

      await request(app.getHttpServer())
        .get(`/api/messages/${msgId}`)
        .set('Authorization', `Bearer ${tokenOther}`)
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/messages/${msgId}/read`)
        .set('Authorization', `Bearer ${tokenOther}`)
        .expect(403);

      const readRes = await request(app.getHttpServer())
        .patch(`/api/messages/${msgId}/read`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .expect(200);
      expect(readRes.body.data.isRead).toBe(true);
    });
  });

  async function loginUssd(token: string, pin: string): Promise<string> {
    const s = await request(app.getHttpServer())
      .post('/api/ussd/session/start')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '*889#' })
      .expect(200);
    const sid = s.body.data.sessionId;
    await request(app.getHttpServer())
      .post('/api/ussd/session/input')
      .set('Authorization', `Bearer ${token}`)
      .send({ sessionId: sid, input: pin })
      .expect(200);
    return sid;
  }

  describe('USSD Transfer Integration, Back/Cancel, Expiration, Lockout & Mini Statement', () => {

    it('completes USSD transfer to registered account with arbitrary mismatched name directly via Enter Amount (no verification screen)', async () => {
      const sid = await loginUssd(tokenSender, pinSender);
      const srcBefore = (await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      }))!.balance;
      const dstBefore = (await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      }))!.balance;

      // 2:Transfer to CBE Account -> 1:Source Account -> Recipient Account
      const srcScreen = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '2' })
        .expect(200);
      expect(srcScreen.body.data.screen.message).toBe('Transfer from CBE Account');

      const recPrompt = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '1' })
        .expect(200);
      expect(recPrompt.body.data.screen.message).toBe(
        'Please enter Phone OR account you want to transfer',
      );

      // Entering recipient account prompts for recipient full name without leaking DB holder identity
      const namePrompt = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: recipientActiveAcctNo })
        .expect(200);
      expect(namePrompt.body.data.screen.title).toBe('Recipient Full Name');
      expect(namePrompt.body.data.screen.message).toContain(
        'Enter recipient full name:',
      );
      expect(namePrompt.body.data.screen.message).not.toContain('Tx Test Recipient');

      // Blank recipient name rejected syntactically
      const blankName = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '   ' })
        .expect(200);
      expect(blankName.body.data.screen.errorMessage).toContain('required');

      // Any entered recipient full name proceeds DIRECTLY to Enter Amount and stays visible!
      const amountPrompt = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'Custom Mismatched Alias' })
        .expect(200);
      expect(amountPrompt.body.data.screen.title).toBe('Enter Amount');
      expect(amountPrompt.body.data.screen.message).toBe(
        `Tx Test Sender ETB Saving Account-0001 to\nCustom Mismatched Alias ETB Saving Account-0003\nEnter Amount`,
      );

      // Enter Amount -> Enter Reason (switches to space separator) -> Enter PIN to pay
      const reasonPrompt = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '125.50' })
        .expect(200);
      expect(reasonPrompt.body.data.screen.message).toBe(
        `Tx Test Sender ETB Saving Account 0001 to\nCustom Mismatched Alias ETB Saving Account 0003\nAmount:125.50\nEnter Reason`,
      );

      const pinStep = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'USSD E2E transfer' })
        .expect(200);
      expect(pinStep.body.data.screen.inputType).toBe('PIN');
      expect(pinStep.body.data.screen.options).toBeUndefined();
      expect(pinStep.body.data.screen.message).toBe(
        `Tx Test Sender ETB Saving Account 0001 to\nCustom Mismatched Alias ETB Saving Account 0003\nAmount:125.50\nRemark:USSD E2E transfer\n\nEnter PIN to pay`,
      );

      const success = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: pinSender })
        .expect(200);
      expect(success.body.data.screen.title).toBe('Transfer Completed');
      expect(success.body.data.screen.message).toContain(
        'Completed ETB125.50 transfer From Tx Test Sender to Custom Mismatched Alias-0003. To USSD E2E transfer on',
      );
      expect(success.body.data.screen.message).toContain('Service Charge 0.50\nVAT(15%)0.08');
      expect(success.body.data.screen.message).not.toMatch(/Demo|Receipt Ref/i);
      expect(success.body.data.screen.options).toEqual([{ key: '1', label: 'Back' }]);

      const [srcAfter, dstAfter] = await Promise.all([
        prisma.account.findUnique({ where: { id: senderActiveAccId } }),
        prisma.account.findUnique({ where: { id: recipientActiveAccId } }),
      ]);
      expect(srcAfter!.balance.toFixed(2)).toBe(srcBefore.sub('126.11').toFixed(2));
      expect(dstAfter!.balance.toFixed(2)).toBe(dstBefore.add('125.50').toFixed(2));

      // 1:Back returns to MAIN_MENU and does NOT re-execute transfer
      const backMain = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '1' })
        .expect(200);
      expect(backMain.body.data.screen.title).toBe('CBE Mobile Banking');

      // Check sender Mini Statement shows Debit ETB 126.11 (amount + tiered fees)
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '1' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '2' })
        .expect(200);
      const miniSender = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '1' })
        .expect(200);
      expect(miniSender.body.data.screen.message).toContain('Debit ETB 126.11');
      expect(miniSender.body.data.screen.message).toContain('To Custom Mismatched Alias');

      // Check recipient Mini Statement shows Credit ETB 125.50
      const sidRec = await loginUssd(tokenRecipient, pinRecipient);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenRecipient}`)
        .send({ sessionId: sidRec, input: '1' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenRecipient}`)
        .send({ sessionId: sidRec, input: '2' })
        .expect(200);
      const miniRec = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenRecipient}`)
        .send({ sessionId: sidRec, input: '1' })
        .expect(200);
      expect(miniRec.body.data.screen.message).toContain('Credit ETB 125.50');
      expect(miniRec.body.data.screen.message).toContain('From Tx Test Sender');
    });

    it('cancels pending transfer via USSD Cancel and rejects expired pending transfers without debit', async () => {
      const sid = await loginUssd(tokenSender, pinSender);

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '2' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '1' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: recipientActiveAcctNo })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'Tx Test Recipient' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '60.00' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'Cancel via USSD endpoint' })
        .expect(200);

      // Cancel USSD session cancels pendingTransfer cleanly
      await request(app.getHttpServer())
        .post('/api/ussd/session/cancel')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid })
        .expect(200);

      const cancelledRows = await prisma.pendingTransfer.findMany({
        where: { ussdSessionId: sid },
      });
      expect(cancelledRows.every((r) => r.status === PendingTransferStatus.CANCELLED)).toBe(true);

      // Test expired pending transfer at PIN entry
      const sidExp = await loginUssd(tokenSender, pinSender);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidExp, input: '2' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidExp, input: '1' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidExp, input: recipientActiveAcctNo })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidExp, input: 'Tx Test Recipient' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidExp, input: '60.00' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidExp, input: 'Expire test' })
        .expect(200);

      // Expire the pending transfer in DB
      await prisma.pendingTransfer.updateMany({
        where: { ussdSessionId: sidExp, status: PendingTransferStatus.PENDING },
        data: { expiresAt: new Date(Date.now() - 10_000) },
      });

      const expiredPinStep = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidExp, input: pinSender })
        .expect(200);
      expect(expiredPinStep.body.data.screen.message).toContain('expired');
    });

    it('enforces 3-attempt PIN lockout on transfer confirmation and supports customer ledger-backed demo balance adjustment', async () => {
      const sid = await loginUssd(tokenOther, pinOther);

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: '2' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: '1' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: recipientActiveAcctNo })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: 'Tx Test Recipient' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: '25.00' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: 'PIN lockout test' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: '0000' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: '0000' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenOther}`)
        .send({ sessionId: sid, input: '0000' })
        .expect(429);

      // Customer ledger-backed demo adjustment: ownership, negative check, idempotency
      await request(app.getHttpServer())
        .post(`/api/accounts/${recipientActiveAccId}/demo-adjustment`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '100.00',
          reason: 'Unauthorized cross-user attempt',
          idempotencyKey: 'cust-adj-unauth',
        })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/api/accounts/${senderActiveAccId}/demo-adjustment`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          adjustmentType: 'DEBIT',
          amount: '999999.00',
          reason: 'Overdraw attempt',
          idempotencyKey: 'cust-adj-neg',
        })
        .expect(400);

      const adjOk = await request(app.getHttpServer())
        .post(`/api/accounts/${senderActiveAccId}/demo-adjustment`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '50.00',
          reason: 'Demo balance calibration',
          idempotencyKey: 'cust-adj-ok-1',
        })
        .expect(200);
      expect(adjOk.body.data.idempotentReplay).toBe(false);

      const adjReplay = await request(app.getHttpServer())
        .post(`/api/accounts/${senderActiveAccId}/demo-adjustment`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '50.00',
          reason: 'Demo balance calibration',
          idempotencyKey: 'cust-adj-ok-1',
        })
        .expect(200);
      expect(adjReplay.body.data.idempotentReplay).toBe(true);

      await request(app.getHttpServer())
        .post(`/api/accounts/${senderActiveAccId}/demo-adjustment`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          adjustmentType: 'CREDIT',
          amount: '75.00',
          reason: 'Tampered',
          idempotencyKey: 'cust-adj-ok-1',
        })
        .expect(409);

      // Concurrent authoritative balance adjustments serialize cleanly via FOR UPDATE
      const beforeConcurrentAdj = (await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      }))!.balance;

      const [cAdj1, cAdj2] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/accounts/${senderActiveAccId}/demo-adjustment`)
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({
            adjustmentType: 'CREDIT',
            amount: '30.00',
            reason: 'Concurrent calibration 1',
            idempotencyKey: 'cust-adj-conc-1',
          }),
        request(app.getHttpServer())
          .post(`/api/accounts/${senderActiveAccId}/demo-adjustment`)
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({
            adjustmentType: 'CREDIT',
            amount: '45.00',
            reason: 'Concurrent calibration 2',
            idempotencyKey: 'cust-adj-conc-2',
          }),
      ]);
      expect(cAdj1.status).toBe(200);
      expect(cAdj2.status).toBe(200);
      const afterConcurrentAdj = await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      });
      expect(afterConcurrentAdj?.balance.toFixed(2)).toBe(
        beforeConcurrentAdj.add('75.00').toFixed(2),
      );
    });
  });

  describe('Phase 08 Unverified Registered & External Transfers + Settings Integration', () => {
    it('supports resolve-recipient privacy without identity verification gating', async () => {
      // Mismatched / arbitrary recipientFullName succeeds without exposing registered holder name
      const mismatchRes = await request(app.getHttpServer())
        .post('/api/transactions/resolve-recipient')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          accountNumber: recipientActiveAcctNo,
          recipientFullName: 'Completely Different Name',
          sourceAccountId: senderActiveAccId,
        })
        .expect(200);
      expect(mismatchRes.body.data.eligible).toBe(true);
      expect(mismatchRes.body.data.destinationType).toBe(
        TransferDestinationType.REGISTERED,
      );
      expect(JSON.stringify(mismatchRes.body)).not.toContain('Tx Test Recipient');
      expect(mismatchRes.body.data.recipientUserId).toBeUndefined();

      // Unregistered external target succeeds as EXTERNAL_DEMO
      const extRes = await request(app.getHttpServer())
        .post('/api/transactions/resolve-recipient')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          accountNumber: '1000999888777',
          recipientFullName: 'Yonas External Demo',
          sourceAccountId: senderActiveAccId,
        })
        .expect(200);
      expect(extRes.body.data.eligible).toBe(true);
      expect(extRes.body.data.destinationType).toBe(
        TransferDestinationType.EXTERNAL_DEMO,
      );
      expect(extRes.body.data.isExternal).toBe(true);

      // Unowned sourceAccountId still rejected
      await request(app.getHttpServer())
        .post('/api/transactions/resolve-recipient')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          accountNumber: recipientActiveAcctNo,
          recipientFullName: 'Any Name',
          sourceAccountId: otherActiveAccId,
        })
        .expect(403);
    });

    it('permits registered transfer with changed/mismatched recipient identity and zero TOCTOU failure', async () => {
      const pending = await transactionsService.createPendingTransfer({
        userId: senderId,
        sourceAccountId: senderActiveAccId,
        recipientAccountNumber: recipientActiveAcctNo,
        enteredRecipientName: 'Sender Entered Label',
        amount: '80.00',
        reason: 'Phase 08 mismatched/renamed test',
      });
      expect(pending.recipientUserId).toBe(recipientId);
      expect(pending.recipientVerificationStatus).toBeNull();
      expect(pending.verifiedRecipientName).toBeNull();

      const srcBefore = (await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      }))!.balance;
      const dstBefore = (await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      }))!.balance;

      // Change registered recipient's profile name mid-flight — must still succeed without TOCTOU block
      await prisma.user.update({
        where: { id: recipientId },
        data: { fullName: 'Updated Holder Identity' },
      });

      try {
        const result = await transactionsService.executeTransfer({
          userId: senderId,
          pendingTransferId: pending.id,
          idempotencyKey: pending.idempotencyKey,
          pin: pinSender,
        });
        expect(result.status).toBe(TransactionStatus.SUCCESS);
        expect(result.recipientName).toBe('Sender Entered Label');
        expect(result.isExternal).toBe(false);

        const [srcAfter, dstAfter] = await Promise.all([
          prisma.account.findUnique({ where: { id: senderActiveAccId } }),
          prisma.account.findUnique({ where: { id: recipientActiveAccId } }),
        ]);
        expect(srcAfter!.balance.toFixed(2)).toBe(srcBefore.sub('80.61').toFixed(2));
        expect(dstAfter!.balance.toFixed(2)).toBe(dstBefore.add('80.00').toFixed(2));
      } finally {
        await prisma.user.update({
          where: { id: recipientId },
          data: { fullName: 'Tx Test Recipient' },
        });
      }
    });

    it('executes unregistered external account and phone transfers via EXT-CLEARING-ETB without crediting any registered customer', async () => {
      const srcBefore = (await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      }))!.balance;
      const recBefore = (await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      }))!.balance;
      const otherBefore = (await prisma.account.findUnique({
        where: { id: otherActiveAccId },
      }))!.balance;

      // 1) External arbitrary 13-digit account number via USSD
      const sidAcct = await loginUssd(tokenSender, pinSender);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidAcct, input: '2' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidAcct, input: '1' })
        .expect(200);
      // Recipient number -> Recipient Full Name -> Enter Amount cleanly without verification
      const nameStep = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidAcct, input: '9999111222333' })
        .expect(200);
      expect(nameStep.body.data.screen.title).toBe('Recipient Full Name');

      const amtStep = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidAcct, input: 'Mekonnen Admas' })
        .expect(200);
      expect(amtStep.body.data.screen.title).toBe('Enter Amount');
      expect(amtStep.body.data.screen.message).toContain('Mekonnen Admas ETB Account-2333');
      expect(amtStep.body.data.screen.message).not.toMatch(/External Demo|Unregistered|Demo/i);

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidAcct, input: '140.00' })
        .expect(200);
      const pinPrompt = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidAcct, input: 'External account invoice' })
        .expect(200);
      expect(pinPrompt.body.data.screen.title).toBe('Enter PIN to pay');
      expect(pinPrompt.body.data.screen.message).not.toMatch(
        /External Demo|Unregistered|Destination:/i,
      );

      const doneAcct = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidAcct, input: pinSender })
        .expect(200);
      expect(doneAcct.body.data.screen.title).toBe('Transfer Completed');
      expect(doneAcct.body.data.screen.message).toContain('Completed ETB140.00 transfer From Tx Test Sender to Mekonnen Admas-2333.');
      expect(doneAcct.body.data.screen.message).not.toMatch(
        /external demo|Receipt Ref|Demo Only/i,
      );

      // 2) Arbitrary mobile phone number (0922334455) via USSD -> Recipient Full Name -> Enter Amount
      const sidPhone = await loginUssd(tokenSender, pinSender);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidPhone, input: '2' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidPhone, input: '1' })
        .expect(200);
      const phoneNameStep = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidPhone, input: '0922334455' })
        .expect(200);
      expect(phoneNameStep.body.data.screen.title).toBe('Recipient Full Name');
      const phoneAmt = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidPhone, input: 'Selamawit Bekele' })
        .expect(200);
      expect(phoneAmt.body.data.screen.title).toBe('Enter Amount');
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidPhone, input: '60.00' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidPhone, input: 'External phone pay' })
        .expect(200);
      const donePhone = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sidPhone, input: pinSender })
        .expect(200);
      expect(donePhone.body.data.screen.message).toContain('Selamawit Bekele-4455.');
      expect(donePhone.body.data.screen.message).not.toMatch(/External Demo|Unregistered|Demo/i);

      // Verify sender debited 201.22 (140.61 + 60.61), registered customers untouched, clearing credited 200.00
      const [srcAfter, recAfter, otherAfter, clearingAcc] = await Promise.all([
        prisma.account.findUnique({ where: { id: senderActiveAccId } }),
        prisma.account.findUnique({ where: { id: recipientActiveAccId } }),
        prisma.account.findUnique({ where: { id: otherActiveAccId } }),
        prisma.account.findUnique({
          where: { accountNumber: EXTERNAL_CLEARING_ACCOUNT_NUMBER },
        }),
      ]);
      expect(srcAfter!.balance.toFixed(2)).toBe(srcBefore.sub('201.22').toFixed(2));
      expect(recAfter!.balance.toFixed(2)).toBe(recBefore.toFixed(2));
      expect(otherAfter!.balance.toFixed(2)).toBe(otherBefore.toFixed(2));
      expect(clearingAcc).not.toBeNull();
      expect(clearingAcc!.accountType).toBe(AccountType.EXTERNAL_CLEARING);

      // Verify Transaction, balanced LedgerEntries, Receipt, and CBE DEMO Message
      const extTxs = await prisma.transaction.findMany({
        where: {
          senderUserId: senderId,
          destinationType: TransferDestinationType.EXTERNAL_DEMO,
        },
        include: { ledgerEntries: true, receipt: true, messages: true },
        orderBy: { createdAt: 'desc' },
      });
      expect(extTxs.length).toBeGreaterThanOrEqual(2);
      for (const etx of extTxs.slice(0, 2)) {
        expect(etx.recipientUserId).toBeNull();
        expect(etx.recipientAccountId).toBeNull();
        expect(etx.ledgerEntries).toHaveLength(2);
        const debit = etx.ledgerEntries.find((l) => l.entryType === LedgerEntryType.DEBIT);
        const credit = etx.ledgerEntries.find((l) => l.entryType === LedgerEntryType.CREDIT);
        expect(debit?.accountId).toBe(senderActiveAccId);
        expect(credit?.accountId).toBe(clearingAcc!.id);
        expect(debit?.amount.toFixed(2)).toBe(etx.totalDebit.toFixed(2));
        expect(credit?.amount.toFixed(2)).toBe(etx.amount.toFixed(2));
        expect((etx.receipt?.receiptData as Record<string, unknown>)?.isExternalRecipient).toBe(true);
        expect(etx.messages[0]?.sender).toBe('CBE');
        expect(etx.messages[0]?.messageBody).toContain('Thanks for Banking with CBE.');
        expect(etx.messages[0]?.messageBody).not.toMatch(/External Demo|simulated|demo mode/i);
      }

      // Concurrent external transfers serialize safely on sorted [source, clearing] row locks
      const [pExt1, pExt2] = await Promise.all([
        transactionsService.createPendingTransfer({
          userId: senderId,
          sourceAccountId: senderActiveAccId,
          recipientAccountNumber: '0933445566',
          enteredRecipientName: 'Concurrent Ext 1',
          amount: '15.00',
          reason: 'Race ext 1',
        }),
        transactionsService.createPendingTransfer({
          userId: recipientId,
          sourceAccountId: recipientActiveAccId,
          recipientAccountNumber: '9999888877771',
          enteredRecipientName: 'Concurrent Ext 2',
          amount: '25.00',
          reason: 'Race ext 2',
        }),
      ]);
      const clearingBeforeConc = (await prisma.account.findUnique({
        where: { id: clearingAcc!.id },
      }))!.balance;

      await Promise.all([
        transactionsService.executeTransfer({
          userId: senderId,
          pendingTransferId: pExt1.id,
          idempotencyKey: pExt1.idempotencyKey,
          pin: pinSender,
        }),
        transactionsService.executeTransfer({
          userId: recipientId,
          pendingTransferId: pExt2.id,
          idempotencyKey: pExt2.idempotencyKey,
          pin: pinRecipient,
        }),
      ]);

      const clearingAfterConc = await prisma.account.findUnique({
        where: { id: clearingAcc!.id },
      });
      expect(clearingAfterConc!.balance.toFixed(2)).toBe(
        clearingBeforeConc.add('40.00').toFixed(2),
      );
    });

    it('supports Settings holder name edit, target demo balance setting with ledger integrity, ownership isolation & updated receipts', async () => {
      // 1. Name validation rejects whitespace-only / control chars / too short
      await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ fullName: '   ' })
        .expect(400);
      await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ fullName: 'Bad\x00Name' })
        .expect(400);

      // Update sender full name cleanly
      const nameUpdateRes = await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ fullName: '  Tx   Updated   Owner  ' })
        .expect(200);
      expect(nameUpdateRes.body.data.fullName).toBe('Tx Updated Owner');

      // 2. Demo target balance setting (`PATCH /api/accounts/:id/demo-balance`)
      await request(app.getHttpServer())
        .patch(`/api/accounts/${recipientActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '9999.00',
          idempotencyKey: 'set-bal-unauth',
        })
        .expect(403);

      // Reject negative & malformed values
      for (const badBal of ['-10.00', 'abc', '10.123']) {
        await request(app.getHttpServer())
          .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({
            newBalance: badBal,
            idempotencyKey: `set-bal-bad-${badBal}`,
          })
          .expect(400);
      }

      // Compute exact diff CREDIT -> set new balance to 12345.67
      const beforeTarget = (await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      }))!.balance;
      const expectedCreditDiff = new Prisma.Decimal('12345.67').sub(beforeTarget).abs();

      const setHigh = await request(app.getHttpServer())
        .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '12345.67',
          reason: 'Phase 08 target balance credit',
          idempotencyKey: 'set-bal-credit-1',
        })
        .expect(200);
      expect(setHigh.body.data.previousBalance).toBe(beforeTarget.toFixed(2));
      expect(setHigh.body.data.resultingBalance).toBe('12345.67');
      expect(setHigh.body.data.adjustmentType).toBe(LedgerEntryType.CREDIT);
      expect(setHigh.body.data.amount).toBe(expectedCreditDiff.toFixed(2));
      expect(setHigh.body.data.idempotentReplay).toBe(false);

      // Replay with same key returns idempotentReplay: true; tampered fails 409
      const setReplay = await request(app.getHttpServer())
        .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '12345.67',
          reason: 'Phase 08 target balance credit',
          idempotencyKey: 'set-bal-credit-1',
        })
        .expect(200);
      expect(setReplay.body.data.idempotentReplay).toBe(true);

      await request(app.getHttpServer())
        .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '999.00',
          reason: 'Phase 08 target balance credit',
          idempotencyKey: 'set-bal-credit-1',
        })
        .expect(409);

      // Setting identical balance rejects cleanly
      await request(app.getHttpServer())
        .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '12345.67',
          idempotencyKey: 'set-bal-same',
        })
        .expect(400);

      // Compute exact diff DEBIT down to 0.00 (no fake transfer receipt!)
      const adjRow = await prisma.accountAdjustment.findUnique({
        where: { id: setHigh.body.data.adjustmentId },
      });
      const receiptForAdj = await prisma.receipt.findUnique({
        where: { transactionId: adjRow!.transactionId },
      });
      expect(receiptForAdj).toBeNull();

      const setZero = await request(app.getHttpServer())
        .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '0.00',
          idempotencyKey: 'set-bal-zero-1',
        })
        .expect(200);
      expect(setZero.body.data.adjustmentType).toBe(LedgerEntryType.DEBIT);
      expect(setZero.body.data.amount).toBe('12345.67');
      expect(setZero.body.data.resultingBalance).toBe('0.00');

      // Concurrent SET_BALANCE calls serialize cleanly under FOR UPDATE and restore usable balance
      await request(app.getHttpServer())
        .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '5000.00',
          idempotencyKey: 'set-bal-restore-1',
        })
        .expect(200);

      const [concBal1, concBal2] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({ newBalance: '6200.00', idempotencyKey: 'set-bal-conc-1' }),
        request(app.getHttpServer())
          .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({ newBalance: '7100.00', idempotencyKey: 'set-bal-conc-2' }),
      ]);
      expect(concBal1.status).toBe(200);
      expect(concBal2.status).toBe(200);

      const accAfterConc = await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      });
      const finalBal = accAfterConc!.balance.toFixed(2);
      expect(['6200.00', '7100.00']).toContain(finalBal);

      // New transfer receipt carries the updated sender owner name ("Tx Updated Owner")
      const pAfterName = await transactionsService.createPendingTransfer({
        userId: senderId,
        sourceAccountId: senderActiveAccId,
        recipientAccountNumber: recipientActiveAcctNo,
        enteredRecipientName: 'Updated Receipt Test',
        amount: '10.00',
        reason: 'Verify owner name in receipt',
      });
      const execAfterName = await transactionsService.executeTransfer({
        userId: senderId,
        pendingTransferId: pAfterName.id,
        idempotencyKey: pAfterName.idempotencyKey,
        pin: pinSender,
      });
      expect(execAfterName.sourceOwnerName).toBe('Tx Updated Owner');
      const receiptWithUpdatedName = await request(app.getHttpServer())
        .get(`/api/transactions/${execAfterName.transactionId}/receipt`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .expect(200);
      expect(receiptWithUpdatedName.body.data.receiptData.fromOwnerName).toBe(
        'Tx Updated Owner',
      );

      // Restore original test sender name cleanly
      await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ fullName: 'Tx Test Sender' })
        .expect(200);
    });
  });

  describe('Phase 07 Complete Option 2 Interactive USSD Scenarios', () => {
    async function loginOption2(token: string, pin: string): Promise<string> {
      const s = await request(app.getHttpServer())
        .post('/api/ussd/session/start')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: '*889#' })
        .expect(200);
      const sid = s.body.data.sessionId;
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${token}`)
        .send({ sessionId: sid, input: pin })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${token}`)
        .send({ sessionId: sid, input: '2' })
        .expect(200);
      return sid;
    }

    it('rejects invalid source/recipient/amount/PIN format cleanly in USSD, supports full Back navigation & Cancel without mutating balances', async () => {
      const sid = await loginOption2(tokenSender, pinSender);
      const srcBefore = (await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      }))!.balance;
      const dstBefore = (await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      }))!.balance;
      const txBefore = await prisma.transaction.count();

      // Invalid source account selections ('0' and backKey '2' navigate back cleanly)
      for (const badSrc of ['3', '9', 'abc']) {
        const res = await request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({ sessionId: sid, input: badSrc })
          .expect(200);
        expect(res.body.data.screen.errorMessage).toContain('Invalid selection');
      }

      // Select valid source account -> prompt recipient
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '1' })
        .expect(200);

      // Unregistered external 13-digit & 09XXXXXXXX now advance; malformed & inactive & self reject cleanly
      for (const badTarget of [
        '123',
        '0812345678',
        senderActiveAcctNo,
        recipientInactiveAcctNo,
      ]) {
        const res = await request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({ sessionId: sid, input: badTarget })
          .expect(200);
        expect(res.body.data.screen.errorMessage).toBeDefined();
      }

      // Advance via registered phone number -> Recipient Full Name -> Enter Amount
      const phoneNameStep = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: phoneRecipient })
        .expect(200);
      expect(phoneNameStep.body.data.screen.title).toBe('Recipient Full Name');
      const phoneAmountStep = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'Unverified Phone Label' })
        .expect(200);
      expect(phoneAmountStep.body.data.screen.title).toBe('Enter Amount');

      // Invalid / excessive amounts rejected on TRANSFER_AMOUNT_INPUT
      for (const badAmt of ['0', '-5', '12.345', 'abc', '999999.00']) {
        const res = await request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({ sessionId: sid, input: badAmt })
          .expect(200);
        expect(res.body.data.screen.errorMessage).toBeDefined();
      }

      // Enter valid amount & reason -> reaches TRANSFER_PIN_INPUT with PendingTransfer (Cancel | Send only)
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '45.00' })
        .expect(200);
      const pinScreen = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'Back nav test' })
        .expect(200);
      expect(pinScreen.body.data.screen.inputType).toBe('PIN');
      expect(pinScreen.body.data.screen.options).toBeUndefined();

      // Malformed PIN rejected without consuming attempt; wrong 4-digit PIN retries safely
      const shortPin = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '12' })
        .expect(200);
      expect(shortPin.body.data.screen.errorMessage).toContain('4-digit');

      // Back navigation from TRANSFER_PIN_INPUT via '0' cancels pendingTransfer & returns to Reason
      const backToReason = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '0' })
        .expect(200);
      expect(backToReason.body.data.screen.title).toBe('Enter Reason');

      const pendingsAfterBack = await prisma.pendingTransfer.findMany({
        where: { ussdSessionId: sid },
      });
      expect(
        pendingsAfterBack.every(
          (p) => p.status === PendingTransferStatus.CANCELLED,
        ),
      ).toBe(true);

      // Step Back all the way to MAIN_MENU ('back' -> 'back' -> '0' -> '0' -> '0')
      const bAmount = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'back' })
        .expect(200);
      expect(bAmount.body.data.screen.title).toBe('Enter Amount');

      const bName = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'back' })
        .expect(200);
      expect(bName.body.data.screen.title).toBe('Recipient Full Name');

      const bRec = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '0' })
        .expect(200);
      expect(bRec.body.data.screen.title).toBe('Transfer to CBE Account');

      const bSrc = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '0' })
        .expect(200);
      expect(bSrc.body.data.screen.title).toBe('Transfer from CBE Account');

      const bMain = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '0' })
        .expect(200);
      expect(bMain.body.data.screen.title).toBe('CBE Mobile Banking');

      const [srcAfter, dstAfter, txAfter] = await Promise.all([
        prisma.account.findUnique({ where: { id: senderActiveAccId } }),
        prisma.account.findUnique({ where: { id: recipientActiveAccId } }),
        prisma.transaction.count(),
      ]);
      expect(srcAfter!.balance.toFixed(2)).toBe(srcBefore.toFixed(2));
      expect(dstAfter!.balance.toFixed(2)).toBe(dstBefore.toFixed(2));
      expect(txAfter).toBe(txBefore);
    });

    it('completes USSD transfer via phone number with wrong-PIN recovery, receipt ref, and concurrent PIN idempotency', async () => {
      const sid = await loginOption2(tokenSender, pinSender);
      const srcBefore = (await prisma.account.findUnique({
        where: { id: senderActiveAccId },
      }))!.balance;
      const dstBefore = (await prisma.account.findUnique({
        where: { id: recipientActiveAccId },
      }))!.balance;

      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '1' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: phoneRecipient })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'Tx Test Recipient' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '55.00' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: 'Phone USSD Pay' })
        .expect(200);

      // 1st wrong 4-digit PIN keeps transfer unexecuted
      const wrongPin = await request(app.getHttpServer())
        .post('/api/ussd/session/input')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ sessionId: sid, input: '0000' })
        .expect(200);
      expect(wrongPin.body.data.screen.errorMessage).toContain('Invalid Mobile Banking PIN');

      // Concurrent PIN submission race on same session -> single transfer executed!
      const [c1, c2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({ sessionId: sid, input: pinSender }),
        request(app.getHttpServer())
          .post('/api/ussd/session/input')
          .set('Authorization', `Bearer ${tokenSender}`)
          .send({ sessionId: sid, input: pinSender }),
      ]);
      const statuses = [c1.status, c2.status];
      expect(statuses.every((s) => s === 200)).toBe(true);
      const messages = [c1.body.data.screen.message, c2.body.data.screen.message];
      expect(
        messages.some(
          (m) =>
            m.includes('Completed ETB55.00 transfer') &&
            m.includes('Service Charge 0.50') &&
            m.includes('VAT(15%)0.08') &&
            !m.includes('Receipt Ref'),
        ),
      ).toBe(true);

      const [srcAfter, dstAfter] = await Promise.all([
        prisma.account.findUnique({ where: { id: senderActiveAccId } }),
        prisma.account.findUnique({ where: { id: recipientActiveAccId } }),
      ]);
      expect(srcAfter!.balance.toFixed(2)).toBe(
        srcBefore.sub('55.61').toFixed(2),
      );
      expect(dstAfter!.balance.toFixed(2)).toBe(
        dstBefore.add('55.00').toFixed(2),
      );
    });
  });

  describe('Phase 08.1 Corrective Fixes: C1 Direction, C2 Actor Identity & C3 Sender Snapshots', () => {
    it('C1 & C2: classifies positive/negative adjustments accurately in history, Mini Statement & Ledger, and separates CUSTOMER/SYSTEM/ADMIN actor identity', async () => {
      // Seed starting balance 24,500.00 -> 30,000.00 (CREDIT +5,500.00) -> 27,000.00 (DEBIT -3,000.00)
      await prisma.account.update({
        where: { id: senderActiveAccId },
        data: { balance: '24500.00' },
      });

      const posRes = await request(app.getHttpServer())
        .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '30000.00',
          reason: 'C1 Positive 24500 to 30000',
          idempotencyKey: 'c1-pos-24500-30000',
        })
        .expect(200);
      expect(posRes.body.data.adjustmentType).toBe('CREDIT');
      expect(posRes.body.data.amount).toBe('5500.00');
      expect(posRes.body.data.actorRole).toBe('CUSTOMER');

      const negRes = await request(app.getHttpServer())
        .patch(`/api/accounts/${senderActiveAccId}/demo-balance`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({
          newBalance: '27000.00',
          reason: 'C1 Negative 30000 to 27000',
          idempotencyKey: 'c1-neg-30000-27000',
        })
        .expect(200);
      expect(negRes.body.data.adjustmentType).toBe('DEBIT');
      expect(negRes.body.data.amount).toBe('3000.00');
      expect(negRes.body.data.actorRole).toBe('CUSTOMER');

      // C2: Verify customer UUID is NEVER stored in adminUserId, and actorRole === 'CUSTOMER'
      const [posAdj, negAdj] = await Promise.all([
        prisma.accountAdjustment.findUnique({ where: { id: posRes.body.data.adjustmentId } }),
        prisma.accountAdjustment.findUnique({ where: { id: negRes.body.data.adjustmentId } }),
      ]);
      expect(posAdj!.adminUserId).toBeNull();
      expect(posAdj!.actorUserId).toBe(senderId);
      expect(posAdj!.actorRole).toBe('CUSTOMER');
      expect(negAdj!.adminUserId).toBeNull();
      expect(negAdj!.actorUserId).toBe(senderId);
      expect(negAdj!.actorRole).toBe('CUSTOMER');

      // C2: Verify SYSTEM actor identity
      const sysRes = await accountsService.executeAuthoritativeBalanceAdjustment({
        accountId: senderActiveAccId,
        targetBalance: '27500.00',
        reason: 'C2 System Adjustment Check',
        idempotencyKey: 'c2-sys-adj-1',
        actorRole: 'SYSTEM',
        actorUserId: null,
      });
      const sysAdj = await prisma.accountAdjustment.findUnique({
        where: { id: sysRes.adjustmentId },
      });
      expect(sysAdj!.actorRole).toBe('SYSTEM');
      expect(sysAdj!.adminUserId).toBeNull();
      expect(sysAdj!.actorUserId).toBeNull();
      expect(sysAdj!.actorIdentifier).toBe('SYSTEM');

      // C1: API transaction history shows CREDIT for 24,500->30,000 and DEBIT for 30,000->27,000
      const historyRes = await request(app.getHttpServer())
        .get('/api/transactions')
        .set('Authorization', `Bearer ${tokenSender}`)
        .expect(200);
      const posHist = historyRes.body.data.find(
        (t: { referenceNumber: string }) =>
          t.referenceNumber === posRes.body.data.referenceNumber,
      );
      const negHist = historyRes.body.data.find(
        (t: { referenceNumber: string }) =>
          t.referenceNumber === negRes.body.data.referenceNumber,
      );
      expect(posHist.direction).toBe('CREDIT');
      expect(posHist.amount).toBe('5500.00');
      expect(posHist.transactionType).toBe(TransactionType.CUSTOMER_ADJUSTMENT);
      expect(negHist.direction).toBe('DEBIT');
      expect(negHist.amount).toBe('3000.00');
      expect(negHist.transactionType).toBe(TransactionType.CUSTOMER_ADJUSTMENT);

      // C1: USSD Mini Statement shows Credit ETB 5,500.00 and Debit ETB 3,000.00 accurately
      const mini = await transactionsService.getMiniStatementForAccount(
        senderActiveAccId,
        senderId,
        5,
      );
      const posMini = mini.entries.find(
        (e) => e.referenceNumber === posRes.body.data.referenceNumber,
      );
      const negMini = mini.entries.find(
        (e) => e.referenceNumber === negRes.body.data.referenceNumber,
      );
      expect(posMini?.direction).toBe('CREDIT');
      expect(posMini?.amount).toBe('5500.00');
      expect(negMini?.direction).toBe('DEBIT');
      expect(negMini?.amount).toBe('3000.00');
    });

    it('C3: preserves immutable Transaction.senderName snapshot on historical transfers after sender renames profile', async () => {
      await prisma.user.update({
        where: { id: senderId },
        data: { fullName: 'C3 Immutable Sender Before' },
      });

      const pending = await transactionsService.createPendingTransfer({
        userId: senderId,
        sourceAccountId: senderActiveAccId,
        recipientAccountNumber: recipientActiveAcctNo,
        enteredRecipientName: 'Recipient Alias',
        amount: '75.00',
        reason: 'C3 Snapshot Audit',
      });
      const exec = await transactionsService.executeTransfer({
        userId: senderId,
        pendingTransferId: pending.id,
        idempotencyKey: pending.idempotencyKey,
        pin: pinSender,
      });

      // Rename sender via settings endpoint AFTER transfer committed
      await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${tokenSender}`)
        .send({ fullName: 'C3 Renamed Sender After' })
        .expect(200);

      // Historical DB column remains frozen
      const txRow = await prisma.transaction.findUnique({
        where: { id: exec.transactionId },
      });
      expect(txRow?.senderName).toBe('C3 Immutable Sender Before');

      // Recipient transaction history preserves original sender snapshot
      const recHistory = await request(app.getHttpServer())
        .get('/api/transactions')
        .set('Authorization', `Bearer ${tokenRecipient}`)
        .expect(200);
      const recEntry = recHistory.body.data.find(
        (t: { referenceNumber: string }) => t.referenceNumber === exec.referenceNumber,
      );
      expect(recEntry?.direction).toBe('CREDIT');
      expect(recEntry?.counterpartyName).toBe('C3 Immutable Sender Before');

      // Recipient USSD Mini Statement preserves original sender snapshot
      const recMini = await transactionsService.getMiniStatementForAccount(
        recipientActiveAccId,
        recipientId,
        5,
      );
      const recMiniEntry = recMini.entries.find(
        (e) => e.referenceNumber === exec.referenceNumber,
      );
      expect(recMiniEntry?.direction).toBe('CREDIT');
      expect(recMiniEntry?.counterpartyName).toBe('C3 Immutable Sender Before');

      // Receipt and idempotent replay also preserve original sender snapshot
      const recReceipt = await request(app.getHttpServer())
        .get(`/api/transactions/${exec.transactionId}/receipt`)
        .set('Authorization', `Bearer ${tokenSender}`)
        .expect(200);
      expect(recReceipt.body.data.receiptData.fromOwnerName).toBe(
        'C3 Immutable Sender Before',
      );
      const replay = await transactionsService.executeTransfer({
        userId: senderId,
        pendingTransferId: pending.id,
        idempotencyKey: pending.idempotencyKey,
        pin: pinSender,
      });
      expect(replay.sourceOwnerName).toBe('C3 Immutable Sender Before');

      // Restore test sender name cleanly
      await prisma.user.update({
        where: { id: senderId },
        data: { fullName: 'Tx Test Sender' },
      });
    });

    it('uses explicit "Historical sender not recorded" fallback instead of mutable senderUser.fullName when snapshot is absent', async () => {
      const legacyRef = `CBE-LEGACY-${Date.now().toString(36).toUpperCase()}`;
      const legacyReceiptRef = `RCP-LEGACY-${Date.now().toString(36).toUpperCase()}`;
      const legacyTx = await prisma.transaction.create({
        data: {
          referenceNumber: legacyRef,
          senderUserId: senderId,
          senderName: null,
          sourceAccountId: senderActiveAccId,
          recipientUserId: recipientId,
          recipientAccountId: recipientActiveAccId,
          recipientAccountNumber: recipientActiveAcctNo,
          recipientName: 'Tx Test Recipient',
          amount: '25.00',
          serviceCharge: '0.00',
          vat: '0.00',
          totalDebit: '25.00',
          currency: 'ETB',
          transactionType: TransactionType.CBE_TRANSFER,
          reason: 'Legacy null snapshot check',
          status: TransactionStatus.COMPLETED,
          completedAt: new Date(),
        },
      });

      await prisma.receipt.create({
        data: {
          transactionId: legacyTx.id,
          receiptReference: legacyReceiptRef,
          receiptData: {
            referenceNumber: legacyRef,
            receiptReference: legacyReceiptRef,
            amount: '25.00',
            status: 'Successful',
          },
        },
      });

      await prisma.user.update({
        where: { id: senderId },
        data: { fullName: 'Mutable Sender Name Should Not Leak' },
      });

      // Recipient transaction history must NOT use mutable fullName
      const recHistory = await request(app.getHttpServer())
        .get('/api/transactions')
        .set('Authorization', `Bearer ${tokenRecipient}`)
        .expect(200);
      const historyEntry = recHistory.body.data.find(
        (item: { referenceNumber: string }) => item.referenceNumber === legacyRef,
      );
      expect(historyEntry?.counterpartyName).toBe(
        'Historical sender not recorded',
      );
      expect(historyEntry?.senderName).toBe('Historical sender not recorded');

      // Recipient USSD Mini Statement must NOT use mutable fullName
      const recMini = await transactionsService.getMiniStatementForAccount(
        recipientActiveAccId,
        recipientId,
        10,
      );
      const miniEntry = recMini.entries.find(
        (entry) => entry.referenceNumber === legacyRef,
      );
      expect(miniEntry?.counterpartyName).toBe(
        'Historical sender not recorded',
      );

      // Receipt endpoint populates explicit fallback without mutating stored DB receipt
      const receiptRes = await request(app.getHttpServer())
        .get(`/api/transactions/${legacyTx.id}/receipt`)
        .set('Authorization', `Bearer ${tokenRecipient}`)
        .expect(200);
      expect(receiptRes.body.data.receiptData.fromOwnerName).toBe(
        'Historical sender not recorded',
      );

      await prisma.user.update({
        where: { id: senderId },
        data: { fullName: 'Tx Test Sender' },
      });
    });
  });
});


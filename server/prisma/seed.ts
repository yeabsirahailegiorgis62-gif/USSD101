import { AccountType, ActivationStatus, PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS ?? 10);
  const demoPin = process.env.DEMO_SEED_PIN ?? '1234';
  const pinHash = await bcrypt.hash(demoPin, saltRounds);

  // 1. Idempotent fictional demo customer: Abebe Kebede
  const demoUser = await prisma.user.upsert({
    where: { phoneNumber: '0912345678' },
    update: {
      fullName: 'Abebe Kebede',
      pinHash,
      role: UserRole.DEMO_USER,
      activationStatus: ActivationStatus.ACTIVATED,
      failedPinAttempts: 0,
      lockedUntil: null,
    },
    create: {
      fullName: 'Abebe Kebede',
      phoneNumber: '0912345678',
      pinHash,
      role: UserRole.DEMO_USER,
      activationStatus: ActivationStatus.ACTIVATED,
    },
  });

  // 2. Idempotent fictional saving accounts for Abebe Kebede
  await prisma.account.upsert({
    where: { accountNumber: '1000000004798' },
    update: {
      userId: demoUser.id,
      accountType: AccountType.SAVING,
      balance: '25000.00',
      currency: 'ETB',
      isActive: true,
    },
    create: {
      userId: demoUser.id,
      accountNumber: '1000000004798',
      accountType: AccountType.SAVING,
      balance: '25000.00',
      currency: 'ETB',
      isActive: true,
    },
  });

  await prisma.account.upsert({
    where: { accountNumber: '1000000005979' },
    update: {
      userId: demoUser.id,
      accountType: AccountType.SAVING,
      balance: '45000.00',
      currency: 'ETB',
      isActive: true,
    },
    create: {
      userId: demoUser.id,
      accountNumber: '1000000005979',
      accountType: AccountType.SAVING,
      balance: '45000.00',
      currency: 'ETB',
      isActive: true,
    },
  });

  // 3. Idempotent fictional beneficiaries for Abebe Kebede
  const beneficiaries = [
    {
      fullName: 'Hana Mohammed',
      phoneNumber: '0911000001',
      accountNumber: '1000000001234',
      initialBalance: '10000.00',
    },
    {
      fullName: 'Dawit Tesfaye',
      phoneNumber: '0911000002',
      accountNumber: '1000000005678',
      initialBalance: '5000.00',
    },
    {
      fullName: 'Meron Bekele',
      phoneNumber: '0911000003',
      accountNumber: '1000000009876',
      initialBalance: '8000.00',
    },
  ];

  for (const beneficiary of beneficiaries) {
    await prisma.beneficiary.upsert({
      where: {
        userId_accountNumber: {
          userId: demoUser.id,
          accountNumber: beneficiary.accountNumber,
        },
      },
      update: { fullName: beneficiary.fullName },
      create: {
        userId: demoUser.id,
        fullName: beneficiary.fullName,
        accountNumber: beneficiary.accountNumber,
      },
    });

    // Ensure every fictional beneficiary also has a real fictional User & Account record
    // so CBE-to-CBE transfers update two real database balances atomically.
    const recipientUser = await prisma.user.upsert({
      where: { phoneNumber: beneficiary.phoneNumber },
      update: {
        fullName: beneficiary.fullName,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
      create: {
        fullName: beneficiary.fullName,
        phoneNumber: beneficiary.phoneNumber,
        pinHash,
        role: UserRole.DEMO_USER,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });

    await prisma.account.upsert({
      where: { accountNumber: beneficiary.accountNumber },
      update: {
        userId: recipientUser.id,
        accountType: AccountType.SAVING,
        balance: beneficiary.initialBalance,
        currency: 'ETB',
        isActive: true,
      },
      create: {
        userId: recipientUser.id,
        accountNumber: beneficiary.accountNumber,
        accountType: AccountType.SAVING,
        balance: beneficiary.initialBalance,
        currency: 'ETB',
        isActive: true,
      },
    });
  }

  // 4. Idempotent system-controlled External Clearing account (balances EXTERNAL_DEMO ledger credits)
  const clearingUser = await prisma.user.upsert({
    where: { phoneNumber: 'SYSTEM_EXTERNAL_CLEARING' },
    update: {
      fullName: 'External Demo Clearing Settlement',
      role: UserRole.SYSTEM_CLEARING,
      activationStatus: ActivationStatus.ACTIVATED,
    },
    create: {
      fullName: 'External Demo Clearing Settlement',
      phoneNumber: 'SYSTEM_EXTERNAL_CLEARING',
      role: UserRole.SYSTEM_CLEARING,
      activationStatus: ActivationStatus.ACTIVATED,
    },
  });

  await prisma.account.upsert({
    where: { accountNumber: 'EXT-CLEARING-ETB' },
    update: {
      userId: clearingUser.id,
      accountType: AccountType.EXTERNAL_CLEARING,
      currency: 'ETB',
      isActive: true,
    },
    create: {
      userId: clearingUser.id,
      accountNumber: 'EXT-CLEARING-ETB',
      accountType: AccountType.EXTERNAL_CLEARING,
      balance: '0.00',
      currency: 'ETB',
      isActive: true,
    },
  });

  console.log('Seed completed for demo customer:', demoUser.fullName, demoUser.phoneNumber);
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

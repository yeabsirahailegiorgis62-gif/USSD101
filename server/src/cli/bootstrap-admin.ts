import { ActivationStatus, PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

function hasForbiddenPasswordArg(): boolean {
  return process.argv.some(
    (arg) => arg === '--password' || arg.startsWith('--password=') || arg === '-p',
  );
}

let nonTtyLinesPromise: Promise<string[]> | null = null;
let nonTtyLineIndex = 0;

function readNonTtyLines(): Promise<string[]> {
  if (!nonTtyLinesPromise) {
    nonTtyLinesPromise = new Promise((resolve) => {
      let data = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => {
        data += chunk;
      });
      process.stdin.on('end', () => {
        resolve(data.split(/\r?\n/));
      });
      process.stdin.resume();
    });
  }
  return nonTtyLinesPromise;
}

function promptHiddenLine(promptText: string): Promise<string> {
  if (!process.stdin.isTTY) {
    process.stdout.write(promptText);
    return readNonTtyLines().then((lines) => {
      process.stdout.write('\n');
      const line = lines[nonTtyLineIndex] ?? '';
      nonTtyLineIndex += 1;
      return line;
    });
  }

  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(promptText);

    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const cleanup = () => {
      stdin.removeListener('data', onKey);
      stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onKey = (ch: string) => {
      if (ch === '\u0003') {
        cleanup();
        stdout.write('\n');
        reject(new Error('Aborted by operator'));
        return;
      }
      if (ch === '\r' || ch === '\n') {
        cleanup();
        stdout.write('\n');
        resolve(value);
        return;
      }
      if (ch === '\u007f' || ch === '\b') {
        if (value.length > 0) {
          value = value.slice(0, -1);
          stdout.write('\b \b');
        }
        return;
      }
      if (ch >= ' ') {
        value += ch;
        stdout.write('*');
      }
    };

    stdin.on('data', onKey);
  });
}

function validateStrongPassword(password: string): string | null {
  if (password.length < 12) {
    return 'Admin password must be at least 12 characters long.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return 'Admin password must include uppercase, lowercase, and numeric characters.';
  }
  return null;
}

async function main(): Promise<void> {
  if (hasForbiddenPasswordArg()) {
    console.error(
      'Error: Passing passwords via CLI arguments (--password / -p) is disabled for security (shell history / ps exposure). Use the hidden interactive prompt or ADMIN_PASSWORD environment variable.',
    );
    process.exit(1);
  }

  const email = (getArgValue('--email') ?? process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  const fullName = (getArgValue('--name') ?? process.env.ADMIN_FULL_NAME ?? 'CBE Simulator Admin').trim();
  const phoneNumber = (getArgValue('--phone') ?? process.env.ADMIN_PHONE ?? '0900000001').trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Error: Valid --email or ADMIN_EMAIL is required.');
    process.exit(1);
  }

  if (!/^09\d{8}$/.test(phoneNumber)) {
    console.error('Error: Valid 10-digit --phone or ADMIN_PHONE starting with 09 is required.');
    process.exit(1);
  }

  let password = process.env.ADMIN_PASSWORD ?? '';
  if (!password) {
    const first = await promptHiddenLine(
      'Enter administrator password (min 12 chars, upper/lower/digit): ',
    );
    const confirm = await promptHiddenLine('Confirm administrator password: ');
    if (first !== confirm) {
      console.error('Error: Passwords do not match.');
      process.exit(1);
    }
    password = first;
  }

  const pwdError = validateStrongPassword(password);
  if (pwdError) {
    console.error(`Error: ${pwdError}`);
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const existingByEmail = await prisma.user.findUnique({ where: { email } });
    if (existingByEmail) {
      console.error('Refusing duplicate provisioning: an account with this email already exists.');
      process.exit(1);
    }

    const existingByPhone = await prisma.user.findUnique({ where: { phoneNumber } });
    if (existingByPhone) {
      console.error('Refusing unsafe provisioning: an account with this phone number already exists.');
      process.exit(1);
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS ?? 10);
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const admin = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          fullName,
          email,
          phoneNumber,
          passwordHash,
          role: UserRole.ACTIVATION_ADMIN,
          activationStatus: ActivationStatus.ACTIVATED,
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          createdAt: true,
        },
      });

      await tx.adminAuditLog.create({
        data: {
          adminUserId: created.id,
          adminIdentifier: email,
          actionType: 'ADMIN_BOOTSTRAPPED',
          targetType: 'USER',
          targetId: created.id,
          outcome: 'SUCCESS',
          metadata: { role: UserRole.ACTIVATION_ADMIN },
        },
      });

      return created;
    });

    console.log('Administrator provisioned successfully:', {
      id: admin.id,
      email: admin.email,
      role: admin.role,
    });
  } finally {
    await prisma.$disconnect();
  }
}

void main();

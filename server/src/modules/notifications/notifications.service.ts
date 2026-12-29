import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';

function maskAccountOrPhone(value?: string | null): string {
  const raw = (value ?? '').trim();
  if (!raw) {
    return 'Account';
  }
  if (raw.length <= 4) {
    return raw;
  }
  if (raw.length === 13 && /^\d+$/.test(raw)) {
    return `${raw.slice(0, 1)}**${raw.slice(-4)}`;
  }
  return `${raw.slice(0, Math.min(2, raw.length - 4))}**${raw.slice(-4)}`;
}

export function normalizeNotificationSender(sender: string): string {
  return sender.trim() === 'CBE DEMO' ? 'CBE' : sender;
}

export function normalizeNotificationBody(body: string): string {
  return body
    .replace(/^CBE DEMO\s*\n+/i, '')
    .replace(
      /\bYour simulated transfer of\b/g,
      'You have successfully transferred',
    )
    .replace(
      /\s*-\s*External Demo Recipient\)\s*was processed in demo mode\./g,
      ') was completed.',
    )
    .replace(/\s+in demo mode\./g, '.');
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  buildTransferNotificationBody(params: {
    sourceOwnerName?: string;
    sourceAccountNumber?: string;
    amountFormatted: string;
    recipientName: string;
    recipientAccountNumber?: string;
    serviceChargeFormatted?: string;
    vatFormatted?: string;
    disasterRecoveryDecimal?: string;
    totalDebitFormatted?: string;
    currentBalanceFormatted?: string;
    isExternal?: boolean;
    referenceNumber: string;
    receiptReference?: string;
    timestamp: Date;
  }): string {
    const greeting = params.sourceOwnerName
      ? `Dear ${params.sourceOwnerName} `
      : '';
    const fromPart = params.sourceAccountNumber
      ? ` from account ${maskAccountOrPhone(params.sourceAccountNumber)}`
      : '';
    const toPart = params.recipientAccountNumber
      ? ` to account ${maskAccountOrPhone(params.recipientAccountNumber)} (${params.recipientName})`
      : ` to ${params.recipientName}`;
    const serviceCharge = params.serviceChargeFormatted ?? 'ETB 0.00';
    const vat = params.vatFormatted ?? 'ETB 0.00';
    const disasterRecovery = params.disasterRecoveryDecimal ?? '0.00';
    const total = params.totalDebitFormatted ?? params.amountFormatted;
    const balanceClause = params.currentBalanceFormatted
      ? ` Your current balance is ${params.currentBalanceFormatted}.`
      : '';
    const tokenSuffix = randomBytes(15).toString('base64url');
    const receiptLink = `https://mbreciept.cbe.com.et/v2-${tokenSuffix}`;
    const feedbackLink = 'https://forms.gle/kGNGQpG3mQCCk3iD6';

    return `${greeting}You have successfully transferred ${params.amountFormatted}${fromPart}${toPart}. Service charge of ${serviceCharge} and VAT(15%) of ${vat} and Disaster Recovery(5%) of ${disasterRecovery} with total of ${total}.${balanceClause} Thanks for Banking with CBE. ${receiptLink}  for feedback: ${feedbackLink}`;
  }

  async listForUser(userId: string) {
    const messages = await this.prisma.message.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        sender: true,
        messageBody: true,
        messageType: true,
        isRead: true,
        transactionId: true,
        createdAt: true,
        transaction: {
          select: {
            referenceNumber: true,
          },
        },
      },
    });

    return messages.map((msg) => ({
      id: msg.id,
      sender: normalizeNotificationSender(msg.sender),
      messageBody: normalizeNotificationBody(msg.messageBody),
      messageType: msg.messageType,
      isRead: msg.isRead,
      transactionId: msg.transactionId,
      referenceNumber: msg.transaction?.referenceNumber ?? null,
      createdAt: msg.createdAt,
    }));
  }

  async getForUser(messageId: string, userId: string) {
    const msg = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: {
        id: true,
        userId: true,
        sender: true,
        messageBody: true,
        messageType: true,
        isRead: true,
        transactionId: true,
        createdAt: true,
        transaction: {
          select: {
            referenceNumber: true,
          },
        },
      },
    });

    if (!msg) {
      throw new NotFoundException('Message not found');
    }

    if (msg.userId !== userId) {
      throw new ForbiddenException('Access denied to message owned by another user');
    }

    return {
      id: msg.id,
      sender: normalizeNotificationSender(msg.sender),
      messageBody: normalizeNotificationBody(msg.messageBody),
      messageType: msg.messageType,
      isRead: msg.isRead,
      transactionId: msg.transactionId,
      referenceNumber: msg.transaction?.referenceNumber ?? null,
      createdAt: msg.createdAt,
    };
  }

  async markAsRead(messageId: string, userId: string) {
    const existing = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, userId: true },
    });

    if (!existing) {
      throw new NotFoundException('Message not found');
    }

    if (existing.userId !== userId) {
      throw new ForbiddenException('Access denied to message owned by another user');
    }

    const updated = await this.prisma.message.update({
      where: { id: messageId },
      data: { isRead: true },
      select: {
        id: true,
        sender: true,
        messageBody: true,
        messageType: true,
        isRead: true,
        transactionId: true,
        createdAt: true,
      },
    });

    return {
      ...updated,
      sender: normalizeNotificationSender(updated.sender),
      messageBody: normalizeNotificationBody(updated.messageBody),
    };
  }
}


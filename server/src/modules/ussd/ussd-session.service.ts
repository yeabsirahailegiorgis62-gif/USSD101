import {
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PendingTransferStatus,
  UssdSession,
  UssdSessionStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { UssdDraftData, UssdStateId } from './ussd.types';

@Injectable()
export class UssdSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  private getTtlMs(): number {
    const seconds =
      this.configService.get<number>('app.ussdSessionTtlSeconds') ?? 120;
    return seconds * 1000;
  }

  async createSession(
    userId: string,
    ussdCode: string,
    initialStateId: UssdStateId = 'INITIAL_MENU',
  ): Promise<UssdSession> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.getTtlMs());

    return this.prisma.ussdSession.create({
      data: {
        userId,
        ussdCode,
        currentStateId: initialStateId,
        history: [],
        draftData: {},
        isPinVerified: false,
        status: UssdSessionStatus.ACTIVE,
        lastActivityAt: now,
        expiresAt,
      },
    });
  }

  async getOwnedActiveSession(
    sessionId: string,
    userId: string,
  ): Promise<UssdSession> {
    const session = await this.prisma.ussdSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      throw new NotFoundException('USSD session not found');
    }

    if (session.userId !== userId) {
      throw new ForbiddenException('Access denied to USSD session');
    }

    if (session.status === UssdSessionStatus.CANCELLED) {
      throw new GoneException('USSD session has been cancelled');
    }

    if (session.status === UssdSessionStatus.COMPLETED) {
      throw new GoneException('USSD session has already ended');
    }

    const now = new Date();
    if (
      session.status === UssdSessionStatus.EXPIRED ||
      session.expiresAt.getTime() <= now.getTime()
    ) {
      if (session.status !== UssdSessionStatus.EXPIRED) {
        await this.prisma.ussdSession.update({
          where: { id: session.id },
          data: { status: UssdSessionStatus.EXPIRED, lastActivityAt: now },
        });
      }
      throw new GoneException('USSD session expired due to inactivity');
    }

    return session;
  }

  async getSessionStatus(
    sessionId: string,
    userId: string,
  ): Promise<UssdSession> {
    const session = await this.prisma.ussdSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      throw new NotFoundException('USSD session not found');
    }

    if (session.userId !== userId) {
      throw new ForbiddenException('Access denied to USSD session');
    }

    const now = new Date();
    if (
      session.status === UssdSessionStatus.ACTIVE &&
      session.expiresAt.getTime() <= now.getTime()
    ) {
      return this.prisma.ussdSession.update({
        where: { id: session.id },
        data: { status: UssdSessionStatus.EXPIRED, lastActivityAt: now },
      });
    }

    return session;
  }

  async updateSessionState(params: {
    sessionId: string;
    currentStateId: UssdStateId;
    history: UssdStateId[];
    draftData: UssdDraftData;
    isPinVerified: boolean;
    status?: UssdSessionStatus;
  }): Promise<UssdSession> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.getTtlMs());

    return this.prisma.ussdSession.update({
      where: { id: params.sessionId },
      data: {
        currentStateId: params.currentStateId,
        history: params.history,
        draftData: params.draftData as object,
        isPinVerified: params.isPinVerified,
        status: params.status ?? UssdSessionStatus.ACTIVE,
        lastActivityAt: now,
        expiresAt,
      },
    });
  }

  async cancelSession(
    sessionId: string,
    userId: string,
  ): Promise<UssdSession> {
    const session = await this.prisma.ussdSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      throw new NotFoundException('USSD session not found');
    }

    if (session.userId !== userId) {
      throw new ForbiddenException('Access denied to USSD session');
    }

    if (session.status !== UssdSessionStatus.ACTIVE) {
      return session;
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.pendingTransfer.updateMany({
        where: {
          ussdSessionId: session.id,
          userId,
          status: PendingTransferStatus.PENDING,
        },
        data: { status: PendingTransferStatus.CANCELLED },
      });

      return tx.ussdSession.update({
        where: { id: session.id },
        data: {
          status: UssdSessionStatus.CANCELLED,
          lastActivityAt: new Date(),
        },
      });
    });
  }
}


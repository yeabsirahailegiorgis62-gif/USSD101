import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UssdSessionStatus } from '@prisma/client';
import { SUPPORTED_USSD_CODE } from './ussd-menu.config';
import { UssdMenuService } from './ussd-menu.service';
import { UssdSessionService } from './ussd-session.service';
import {
  UssdDraftData,
  UssdResponsePayload,
  UssdStateId,
} from './ussd.types';

@Injectable()
export class UssdService {
  constructor(
    private readonly sessionService: UssdSessionService,
    private readonly menuService: UssdMenuService,
  ) {}

  async startSession(
    userId: string,
    rawCode: string,
  ): Promise<UssdResponsePayload> {
    const code = rawCode.trim();
    if (code !== SUPPORTED_USSD_CODE) {
      throw new BadRequestException('Connection problem or invalid MMI code.');
    }

    const session = await this.sessionService.createSession(
      userId,
      code,
      'PIN_INPUT',
    );
    const screen = await this.menuService.renderScreen(
      'PIN_INPUT',
      userId,
      false,
      {},
    );

    return {
      sessionId: session.id,
      status: session.status,
      screen,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  async submitInput(
    userId: string,
    sessionId: string,
    rawInput: string,
  ): Promise<UssdResponsePayload> {
    const session = await this.sessionService.getOwnedActiveSession(
      sessionId,
      userId,
    );

    try {
      const outcome = await this.menuService.processInput(session, rawInput);
      const updated = await this.sessionService.updateSessionState({
        sessionId: session.id,
        currentStateId: outcome.nextStateId,
        history: outcome.history,
        draftData: outcome.draftData,
        isPinVerified: outcome.isPinVerified,
        status: outcome.status,
      });

      return {
        sessionId: updated.id,
        status: updated.status,
        screen: outcome.screen,
        expiresAt: updated.expiresAt.toISOString(),
      };
    } catch (error) {
      // Handle PIN verification failure cleanly without leaking raw PIN or internals
      if (error instanceof UnauthorizedException) {
        const pinState: UssdStateId =
          session.currentStateId === 'TRANSFER_PIN_INPUT'
            ? 'TRANSFER_PIN_INPUT'
            : 'PIN_INPUT';
        const draftData =
          typeof session.draftData === 'object' && session.draftData !== null
            ? (session.draftData as UssdDraftData)
            : {};
        const screen = await this.menuService.renderScreen(
          pinState,
          userId,
          session.isPinVerified,
          draftData,
          'Invalid Mobile Banking PIN. Please try again.',
        );
        return {
          sessionId: session.id,
          status: session.status,
          screen,
          expiresAt: session.expiresAt.toISOString(),
        };
      }

      if (
        error instanceof HttpException &&
        error.getStatus() === HttpStatus.TOO_MANY_REQUESTS
      ) {
        await this.sessionService.cancelSession(session.id, userId);
        throw error;
      }

      throw error;
    }
  }

  async cancelSession(userId: string, sessionId: string) {
    const cancelled = await this.sessionService.cancelSession(
      sessionId,
      userId,
    );
    return {
      sessionId: cancelled.id,
      status: cancelled.status,
      message: 'Session ended',
    };
  }

  async getSession(
    userId: string,
    sessionId: string,
  ): Promise<UssdResponsePayload> {
    const session = await this.sessionService.getSessionStatus(
      sessionId,
      userId,
    );

    if (session.status !== UssdSessionStatus.ACTIVE) {
      const msg =
        session.status === UssdSessionStatus.EXPIRED
          ? 'USSD session expired due to inactivity.'
          : session.status === UssdSessionStatus.CANCELLED
            ? 'Session cancelled.'
            : 'Session ended.';

      return {
        sessionId: session.id,
        status: session.status,
        screen: {
          type: 'END',
          title: 'CBE Mobile Banking',
          message: msg,
          inputType: 'NONE',
        },
        expiresAt: session.expiresAt.toISOString(),
      };
    }

    const draftData =
      typeof session.draftData === 'object' && session.draftData !== null
        ? (session.draftData as UssdDraftData)
        : {};

    const screen = await this.menuService.renderScreen(
      session.currentStateId as UssdStateId,
      userId,
      session.isPinVerified,
      draftData,
    );

    return {
      sessionId: session.id,
      status: session.status,
      screen,
      expiresAt: session.expiresAt.toISOString(),
    };
  }
}


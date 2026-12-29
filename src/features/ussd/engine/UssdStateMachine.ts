import type {
  UssdScreen,
  UssdSessionContext,
  UssdStateHandler,
} from './ussdEngine.types';
import {
  DEFAULT_SESSION_TTL_MS,
  SUPPORTED_DEMO_USSD_CODE,
} from './ussdMenuConfig';

/**
 * Reusable USSD Session State Machine.
 * Manages state transitions, back navigation history, cancellation,
 * and session expiration independently of React UI components.
 */
export class UssdStateMachine {
  private readonly handlers = new Map<string, UssdStateHandler>();
  private readonly ttlMs: number;

  constructor(ttlMs: number = DEFAULT_SESSION_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  registerHandler(handler: UssdStateHandler): void {
    this.handlers.set(handler.stateId, handler);
  }

  startSession(
    sessionId: string,
    ussdCode: string,
    initialStateId: string,
  ): { context: UssdSessionContext; screen: UssdScreen } {
    const now = Date.now();
    if (ussdCode.trim() !== SUPPORTED_DEMO_USSD_CODE) {
      const errorContext: UssdSessionContext = {
        sessionId,
        ussdCode,
        currentStateId: 'ERROR_INVALID_MMI',
        history: [],
        status: 'ERROR',
        startedAt: now,
        lastActivityAt: now,
        expiresAt: now,
        draftData: {},
      };
      return {
        context: errorContext,
        screen: {
          stateId: 'ERROR_INVALID_MMI',
          prompt: 'Connection problem or invalid MMI code.',
          inputMode: 'none',
          isTerminal: true,
        },
      };
    }

    const handler = this.handlers.get(initialStateId);
    if (!handler) {
      throw new Error(`No USSD handler registered for initial state: ${initialStateId}`);
    }

    const context: UssdSessionContext = {
      sessionId,
      ussdCode,
      currentStateId: initialStateId,
      history: [],
      status: 'ACTIVE',
      startedAt: now,
      lastActivityAt: now,
      expiresAt: now + this.ttlMs,
      draftData: {},
    };

    return {
      context,
      screen: handler.render(context),
    };
  }

  async submitInput(
    context: UssdSessionContext,
    rawInput: string,
  ): Promise<{ context: UssdSessionContext; screen: UssdScreen }> {
    const now = Date.now();
    if (context.status !== 'ACTIVE') {
      return {
        context,
        screen: {
          stateId: context.currentStateId,
          prompt: 'Session is no longer active.',
          inputMode: 'none',
          isTerminal: true,
        },
      };
    }

    if (now > context.expiresAt) {
      const expiredContext: UssdSessionContext = {
        ...context,
        status: 'EXPIRED',
        lastActivityAt: now,
      };
      return {
        context: expiredContext,
        screen: {
          stateId: 'SESSION_EXPIRED',
          prompt: 'USSD session expired due to inactivity.',
          inputMode: 'none',
          isTerminal: true,
        },
      };
    }

    const handler = this.handlers.get(context.currentStateId);
    if (!handler) {
      throw new Error(`No USSD handler registered for state: ${context.currentStateId}`);
    }

    const result = await handler.onInput(rawInput.trim(), context);
    const nextContext: UssdSessionContext = {
      ...context,
      currentStateId: result.nextStateId,
      history:
        result.nextStateId !== context.currentStateId
          ? [...context.history, context.currentStateId]
          : context.history,
      status: result.endSession ? 'COMPLETED' : 'ACTIVE',
      lastActivityAt: now,
      expiresAt: now + this.ttlMs,
      draftData: result.draftPatch
        ? { ...context.draftData, ...result.draftPatch }
        : context.draftData,
    };

    return {
      context: nextContext,
      screen: result.screen,
    };
  }

  goBack(context: UssdSessionContext): { context: UssdSessionContext; screen: UssdScreen } {
    const previousStateId = context.history[context.history.length - 1];
    if (!previousStateId) {
      return this.cancelSession(context);
    }

    const handler = this.handlers.get(previousStateId);
    if (!handler) {
      throw new Error(`No USSD handler registered for previous state: ${previousStateId}`);
    }

    const now = Date.now();
    const nextContext: UssdSessionContext = {
      ...context,
      currentStateId: previousStateId,
      history: context.history.slice(0, -1),
      lastActivityAt: now,
      expiresAt: now + this.ttlMs,
    };

    return {
      context: nextContext,
      screen: handler.render(nextContext),
    };
  }

  cancelSession(context: UssdSessionContext): { context: UssdSessionContext; screen: UssdScreen } {
    const now = Date.now();
    return {
      context: {
        ...context,
        status: 'CANCELLED',
        lastActivityAt: now,
      },
      screen: {
        stateId: 'SESSION_CANCELLED',
        prompt: 'Session cancelled.',
        inputMode: 'none',
        isTerminal: true,
      },
    };
  }
}


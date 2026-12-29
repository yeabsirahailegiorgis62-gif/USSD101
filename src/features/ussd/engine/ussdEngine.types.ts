/**
 * Core types for the reusable USSD Session State Machine.
 * Designed so new banking workflows can be registered as state handlers
 * without modifying the core engine.
 */

export type UssdInputMode = 'numeric' | 'decimal' | 'text' | 'pin' | 'none';

export type UssdSessionStatus =
  | 'IDLE'
  | 'RUNNING_CODE'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'ERROR';

export interface UssdMenuOption {
  key: string;
  label: string;
  nextStateId?: string;
}

export interface UssdScreen {
  stateId: string;
  title?: string;
  prompt: string;
  inputMode: UssdInputMode;
  maxLength?: number;
  options?: UssdMenuOption[];
  isTerminal?: boolean;
  errorMessage?: string;
}

export interface UssdSessionContext {
  sessionId: string;
  ussdCode: string;
  currentStateId: string;
  history: string[];
  status: UssdSessionStatus;
  startedAt: number;
  lastActivityAt: number;
  expiresAt: number;
  draftData: Record<string, string>;
}

export interface UssdTransitionResult {
  nextStateId: string;
  screen: UssdScreen;
  draftPatch?: Record<string, string>;
  endSession?: boolean;
}

export interface UssdStateHandler {
  stateId: string;
  render: (context: UssdSessionContext) => UssdScreen;
  onInput: (
    input: string,
    context: UssdSessionContext,
  ) => Promise<UssdTransitionResult> | UssdTransitionResult;
}


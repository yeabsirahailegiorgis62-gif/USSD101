import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { ussdService } from '@/services/ussdService';
import type {
  BackendUssdInputType,
  BackendUssdResponse,
} from '@/types/api.types';
import type { UssdInputMode, UssdScreen } from './engine/ussdEngine.types';

const DEFAULT_LOADING_MS = 3200;
const MIN_LOADING_MS = 3000;
const MAX_LOADING_MS = 5000;
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

export function resolveConfiguredLoadingMs(): number {
  const raw = import.meta.env.VITE_USSD_LOADING_DURATION_MS;
  if (!raw) {
    return DEFAULT_LOADING_MS;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_LOADING_MS;
  }
  return Math.min(MAX_LOADING_MS, Math.max(MIN_LOADING_MS, parsed));
}

function mapInputType(inputType: BackendUssdInputType): UssdInputMode {
  switch (inputType) {
    case 'PIN':
      return 'pin';
    case 'NUMERIC':
      return 'numeric';
    case 'DECIMAL':
      return 'decimal';
    case 'TEXT':
      return 'text';
    case 'NONE':
    default:
      return 'none';
  }
}

function mapBackendResponseToScreen(res: BackendUssdResponse): UssdScreen {
  const isTerminal =
    res.status !== 'ACTIVE' ||
    res.screen.type === 'END' ||
    res.screen.inputType === 'NONE';

  return {
    stateId: res.screen.type,
    title: res.screen.title,
    prompt: res.screen.message,
    options: res.screen.options,
    inputMode: isTerminal ? 'none' : mapInputType(res.screen.inputType),
    maxLength: res.screen.maxLength,
    isTerminal,
    errorMessage: res.screen.errorMessage,
  };
}

function waitCancellableDelay(
  durationMs: number,
  signal: AbortSignal,
): Promise<void> {
  if (durationMs <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, durationMs);

    function onAbort() {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }

    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : error instanceof Error && error.name === 'AbortError';
}

export interface UseUssdSessionOptions {
  loadingDurationMs?: number;
  requestTimeoutMs?: number;
  onTransferCompleted?: () => void;
}

export function useUssdSession(options: UseUssdSessionOptions = {}) {
  const loadingDurationMs =
    options.loadingDurationMs ?? resolveConfiguredLoadingMs();
  const requestTimeoutMs =
    options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  const [isRunningCode, setIsRunningCode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [screen, setScreen] = useState<UssdScreen | null>(null);
  const [inputValue, setInputValue] = useState('');

  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const onTransferCompletedRef = useRef(options.onTransferCompleted);
  onTransferCompletedRef.current = options.onTransferCompleted;

  const abortInFlight = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  useEffect(() => abortInFlight, [abortInFlight]);

  const executeWithTimeoutAndMinLoading = useCallback(
    async <T,>(
      seq: number,
      task: (signal: AbortSignal) => Promise<T>,
    ): Promise<T> => {
      abortInFlight();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      let timedOut = false;
      const timeoutTimer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, requestTimeoutMs);

      const abortPromise = new Promise<never>((_, reject) => {
        if (controller.signal.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        controller.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });

      try {
        const [apiOutcome] = await Promise.all([
          Promise.race([task(controller.signal), abortPromise]).catch((err) => ({
            __apiError: err,
          })),
          waitCancellableDelay(loadingDurationMs, controller.signal),
        ]);

        if (requestSeqRef.current !== seq || controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        if (
          typeof apiOutcome === 'object' &&
          apiOutcome !== null &&
          '__apiError' in apiOutcome
        ) {
          throw (apiOutcome as { __apiError: unknown }).__apiError;
        }

        return apiOutcome as T;
      } catch (err) {
        if (timedOut) {
          throw new ApiRequestError(
            'Request timed out. Unable to reach USSD service. Please try again.',
            408,
          );
        }
        throw err;
      } finally {
        window.clearTimeout(timeoutTimer);
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [abortInFlight, loadingDurationMs, requestTimeoutMs],
  );

  const dialCode = useCallback(
    async (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed || isRunningCode || isSubmitting) {
        return;
      }

      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      setIsRunningCode(true);
      setScreen(null);
      setSessionId(null);
      setInputValue('');

      try {
        const res = await executeWithTimeoutAndMinLoading(seq, (signal) =>
          ussdService.startSession(trimmed, signal),
        );
        if (requestSeqRef.current !== seq) {
          return;
        }
        setSessionId(res.sessionId);
        setScreen(mapBackendResponseToScreen(res));
      } catch (error) {
        if (requestSeqRef.current !== seq || isAbortError(error)) {
          return;
        }
        const message =
          error instanceof ApiRequestError
            ? error.message
            : 'Network error. Unable to reach USSD service. Please try again.';

        setSessionId(null);
        setScreen({
          stateId: 'USSD_ERROR',
          title: 'USSD Error',
          prompt: message,
          inputMode: 'none',
          isTerminal: true,
        });
      } finally {
        if (requestSeqRef.current === seq) {
          setIsRunningCode(false);
        }
      }
    },
    [executeWithTimeoutAndMinLoading, isRunningCode, isSubmitting],
  );

  const sendInput = useCallback(async () => {
    if (
      !sessionId ||
      !screen ||
      screen.isTerminal ||
      isSubmitting ||
      isRunningCode
    ) {
      return;
    }

    const submitted = inputValue;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setInputValue('');
    setIsSubmitting(true);

    try {
      const res = await executeWithTimeoutAndMinLoading(seq, (signal) =>
        ussdService.submitInput(sessionId, submitted, signal),
      );
      if (requestSeqRef.current !== seq) {
        return;
      }
      setScreen(mapBackendResponseToScreen(res));
      if (res.status !== 'ACTIVE' || res.screen.type === 'END') {
        setSessionId(null);
      }
      if (res.screen.message.startsWith('Completed ')) {
        onTransferCompletedRef.current?.();
      }
    } catch (error) {
      if (requestSeqRef.current !== seq || isAbortError(error)) {
        return;
      }
      if (error instanceof ApiRequestError) {
        if (error.statusCode === 410 || error.statusCode === 429) {
          setSessionId(null);
          setScreen({
            stateId: error.statusCode === 410 ? 'SESSION_EXPIRED' : 'PIN_LOCKED',
            title: 'CBE Mobile Banking',
            prompt: error.message,
            inputMode: 'none',
            isTerminal: true,
          });
          return;
        }

        if (error.statusCode === 401) {
          setSessionId(null);
          setScreen(null);
          return;
        }

        if (error.statusCode === 408) {
          setScreen((prev) =>
            prev
              ? {
                  ...prev,
                  errorMessage: error.message,
                }
              : null,
          );
          return;
        }

        setScreen((prev) =>
          prev
            ? {
                ...prev,
                errorMessage: error.message,
              }
            : null,
        );
      } else {
        setScreen({
          stateId: 'NETWORK_ERROR',
          title: 'Connection Error',
          prompt: 'Unable to reach USSD service. Please try again.',
          inputMode: 'none',
          isTerminal: true,
        });
        setSessionId(null);
      }
    } finally {
      if (requestSeqRef.current === seq) {
        setIsSubmitting(false);
      }
    }
  }, [
    executeWithTimeoutAndMinLoading,
    inputValue,
    isRunningCode,
    isSubmitting,
    screen,
    sessionId,
  ]);

  const cancel = useCallback(() => {
    requestSeqRef.current += 1;
    abortInFlight();
    const activeId = sessionId;
    const shouldCancelServer = Boolean(activeId && screen && !screen.isTerminal);

    setIsRunningCode(false);
    setIsSubmitting(false);
    setSessionId(null);
    setScreen(null);
    setInputValue('');

    if (shouldCancelServer && activeId) {
      void ussdService.cancelSession(activeId).catch(() => {
        // Ignore cancellation errors if session already ended or expired
      });
    }
  }, [abortInFlight, screen, sessionId]);

  return {
    isRunningCode,
    isSubmitting,
    isLoading: isRunningCode || isSubmitting,
    activeScreen: screen,
    inputValue,
    setInputValue,
    dialCode,
    sendInput,
    cancel,
  };
}

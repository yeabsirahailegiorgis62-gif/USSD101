import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { activationService } from '@/services/activationService';
import { useAppStore } from '@/store/useAppStore';
import type { AccessRequestStatusResult } from '@/types/api.types';

type ActivationMode = 'activate' | 'request';

function normalizeEthiopianPhone(raw: string): string {
  const compact = raw.replace(/[\s()-]+/g, '');
  if (/^\+2519\d{8}$/.test(compact)) {
    return `0${compact.slice(4)}`;
  }
  if (/^2519\d{8}$/.test(compact)) {
    return `0${compact.slice(3)}`;
  }
  return compact;
}

function formatRequestTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return iso;
  }
  return dt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ActivationScreen() {
  const {
    installationId,
    phoneNumber: initialPhone,
    sessionNotice,
    handleActivated,
    goToPinAuth,
  } = useAppStore();

  const [mode, setMode] = useState<ActivationMode>('activate');
  const [identifier, setIdentifier] = useState(initialPhone || '');
  const [activationCode, setActivationCode] = useState('');
  const [requestEmail, setRequestEmail] = useState('');
  const [requestFullName, setRequestFullName] = useState('');
  const [requestPhone, setRequestPhone] = useState('');
  const [requestStatusInfo, setRequestStatusInfo] =
    useState<AccessRequestStatusResult['request']>(null);
  const requestStatusRef = useRef<AccessRequestStatusResult['request']>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(sessionNotice);

  const applySyncedRequest = useCallback(
    (
      nextReq: NonNullable<AccessRequestStatusResult['request']>,
      announceTransition: boolean,
    ) => {
      const prev = requestStatusRef.current;
      const statusChanged = Boolean(prev && prev.status !== nextReq.status);
      requestStatusRef.current = nextReq;
      setRequestStatusInfo(nextReq);

      if (announceTransition && statusChanged) {
        if (nextReq.status === 'APPROVED') {
          setError(null);
          setInfo(
            nextReq.userActivationStatus === 'ACTIVATED'
              ? `Account for ${nextReq.email} is already activated. Sign in with your PIN.`
              : `Request approved for ${nextReq.email}. Enter the activation key issued by the administrator under "Input Your Activation Key".`,
          );
        } else if (nextReq.status === 'REJECTED') {
          setInfo(null);
          setError(
            `Request declined: ${nextReq.rejectionReason || 'Contact administrator.'}`,
          );
        }
      }

      if (nextReq.email) {
        setIdentifier((prevId) => prevId || nextReq.email);
        setRequestEmail((prevEmail) => prevEmail || nextReq.email);
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    if (!installationId || typeof activationService.getRequestStatus !== 'function') {
      return undefined;
    }
    activationService
      .getRequestStatus({ installationId })
      .then((res) => {
        if (!active || !res?.found || !res.request) {
          return;
        }
        applySyncedRequest(res.request, false);
      })
      .catch(() => {
        // Ignore background status lookup errors cleanly
      });

    return () => {
      active = false;
    };
  }, [installationId, applySyncedRequest]);

  // Synchronize pending activation request state automatically with the backend
  useEffect(() => {
    if (
      requestStatusInfo?.status !== 'PENDING' ||
      typeof activationService.getRequestStatus !== 'function'
    ) {
      return undefined;
    }

    let active = true;
    const trackedEmail = requestStatusInfo.email;

    const syncNow = () => {
      if (!active) {
        return;
      }
      activationService
        .getRequestStatus({
          email: trackedEmail || undefined,
          installationId,
        })
        .then((res) => {
          if (!active || !res?.found || !res.request) {
            return;
          }
          applySyncedRequest(res.request, true);
        })
        .catch(() => {
          // Non-blocking background sync
        });
    };

    const interval = window.setInterval(syncNow, 5000);
    const handleVisibleOrFocus = () => {
      if (document.visibilityState !== 'hidden') {
        syncNow();
      }
    };
    window.addEventListener('focus', handleVisibleOrFocus);
    document.addEventListener('visibilitychange', handleVisibleOrFocus);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', handleVisibleOrFocus);
      document.removeEventListener('visibilitychange', handleVisibleOrFocus);
    };
  }, [
    requestStatusInfo?.status,
    requestStatusInfo?.email,
    installationId,
    applySyncedRequest,
  ]);

  async function handleActivateSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);

    const trimmedCode = activationCode.trim().toUpperCase();
    const trimmedIdentifier = identifier.trim();

    if (!/^[A-Z0-9-]{6,32}$/i.test(trimmedCode)) {
      setError('Enter a valid activation key (e.g. CBE-XXXX-XXXX).');
      return;
    }

    let phoneToSend: string | undefined;
    let emailToSend: string | undefined;
    if (trimmedIdentifier) {
      if (trimmedIdentifier.includes('@')) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedIdentifier)) {
          setError('Enter a valid email address.');
          return;
        }
        emailToSend = trimmedIdentifier.toLowerCase();
      } else {
        const normalizedPhone = normalizeEthiopianPhone(trimmedIdentifier);
        if (/^09\d{8}$/.test(normalizedPhone)) {
          phoneToSend = normalizedPhone;
        } else {
          setError('Enter a valid email address or 10-digit 09 mobile number.');
          return;
        }
      }
    }

    setIsSubmitting(true);
    try {
      const result = await activationService.activate({
        activationCode: trimmedCode,
        phoneNumber: phoneToSend,
        email: emailToSend,
        installationId,
      });

      const resolvedPhone = result.phoneNumber?.trim() || phoneToSend || '';
      handleActivated({
        phoneNumber: resolvedPhone,
        pinSetupToken: result.pinSetupToken,
      });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to reach activation service.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRequestSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);

    const cleanEmail = requestEmail.trim().toLowerCase();
    const cleanPhone = normalizeEthiopianPhone(requestPhone.trim());
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (cleanPhone && !/^09\d{8}$/.test(cleanPhone)) {
      setError('Mobile number must be 10 digits starting with 09.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await activationService.requestAccess({
        email: cleanEmail,
        fullName: requestFullName.trim() || undefined,
        phoneNumber: cleanPhone || undefined,
        installationId,
      });
      const nextReq: NonNullable<AccessRequestStatusResult['request']> = {
        id: res.id,
        email: res.email,
        fullName: res.fullName,
        phoneNumber: res.phoneNumber,
        userActivationStatus: null,
        status: res.status,
        rejectionReason: null,
        reviewedAt: null,
        createdAt: res.createdAt,
      };
      requestStatusRef.current = nextReq;
      setRequestStatusInfo(nextReq);
      setIdentifier(res.email);
      setRequestEmail(res.email);
      setInfo(
        res.status === 'APPROVED'
          ? `An activation key has already been approved for ${res.email}. Enter your key under "Input Your Activation Key".`
          : res.alreadyRequested
            ? `Request already pending for ${res.email}. Wait for administrator approval and activation key.`
            : `Access request sent to administrator for ${res.email}. Once approved, enter your activation key in "Input Your Activation Key".`,
      );
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to submit access request.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCheckRequestStatus() {
    setError(null);
    setInfo(null);

    const typedRequestEmail = requestEmail.trim().toLowerCase();
    if (typedRequestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedRequestEmail)) {
      setError('Enter a valid email address.');
      return;
    }

    const fallbackIdentifierEmail = identifier.trim().toLowerCase();
    const resolvedEmail =
      typedRequestEmail ||
      (fallbackIdentifierEmail.includes('@') ? fallbackIdentifierEmail : '');

    if (!resolvedEmail && !installationId) {
      setError('Enter your email address first.');
      return;
    }

    setIsCheckingStatus(true);
    try {
      const res = await activationService.getRequestStatus({
        email: resolvedEmail || undefined,
        installationId,
      });
      if (!res.found || !res.request) {
        requestStatusRef.current = null;
        setRequestStatusInfo(null);
        setInfo('No request found for that email yet. Submit a request below.');
        return;
      }

      requestStatusRef.current = res.request;
      setRequestStatusInfo(res.request);
      setRequestEmail(res.request.email);
      setIdentifier(res.request.email);
      if (res.request.status === 'APPROVED') {
        setInfo(
          res.request.userActivationStatus === 'ACTIVATED'
            ? `Account for ${res.request.email} is already activated. Sign in with your PIN.`
            : `Request approved for ${res.request.email}. Enter the activation key issued by the administrator under "Input Your Activation Key".`,
        );
      } else if (res.request.status === 'REJECTED') {
        setError(
          `Request declined: ${res.request.rejectionReason || 'Contact administrator.'}`,
        );
      } else {
        setInfo(
          `Request for ${res.request.email} is still pending administrator review.`,
        );
      }
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to check request status.');
      }
    } finally {
      setIsCheckingStatus(false);
    }
  }

  return (
    <main className="flex-1 flex flex-col justify-between px-6 py-7 overflow-y-auto">
      <div className="space-y-5 my-auto">
        <div className="space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-neutral-900 border border-neutral-800 flex items-center justify-center text-cbe-callGreen">
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Activate Mobile Banking
          </h1>
          <p className="text-sm text-neutral-400 leading-relaxed">
            {mode === 'activate'
              ? 'Input your activation key issued by the administrator to activate your account.'
              : 'Send your email request to the administrator to receive a single-use activation key.'}
          </p>
        </div>

        {/* Mode Toggle */}
        <div
          role="tablist"
          aria-label="Activation options"
          className="grid grid-cols-2 rounded-xl bg-neutral-900 border border-neutral-800 p-1 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'activate'}
            onClick={() => {
              setMode('activate');
              setError(null);
              setInfo(null);
            }}
            className={`rounded-lg py-2 px-2 text-xs font-semibold transition ${
              mode === 'activate'
                ? 'bg-cbe-callGreen text-white'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            Input Your Activation Key
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'request'}
            onClick={() => {
              setMode('request');
              setError(null);
              setInfo(null);
            }}
            className={`rounded-lg py-2 px-2 text-xs font-semibold transition ${
              mode === 'request'
                ? 'bg-cbe-callGreen text-white'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            Request Activation Key
          </button>
        </div>

        {requestStatusInfo && (
          <div
            data-testid="activation-request-status-card"
            className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 ${
              requestStatusInfo.status === 'APPROVED'
                ? 'bg-emerald-950/35 border-emerald-900/60 text-emerald-200'
                : requestStatusInfo.status === 'REJECTED'
                  ? 'bg-red-950/35 border-red-900/60 text-red-200'
                  : 'bg-amber-950/30 border-amber-900/50 text-amber-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">
                {requestStatusInfo.status === 'APPROVED'
                  ? requestStatusInfo.userActivationStatus === 'ACTIVATED'
                    ? `Account activated for ${requestStatusInfo.email}`
                    : `Access approved for ${requestStatusInfo.email}`
                  : requestStatusInfo.status === 'REJECTED'
                    ? `Request declined for ${requestStatusInfo.email}`
                    : `Pending review for ${requestStatusInfo.email}`}
              </p>
              <span className="shrink-0 uppercase tracking-wider text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/40">
                {requestStatusInfo.userActivationStatus === 'ACTIVATED'
                  ? 'ACTIVATED'
                  : requestStatusInfo.status}
              </span>
            </div>
            <p className="text-[11px] opacity-85">
              {requestStatusInfo.fullName}
              {requestStatusInfo.phoneNumber
                ? ` · Mobile: ${requestStatusInfo.phoneNumber}`
                : ''}
              {requestStatusInfo.createdAt
                ? ` · ${formatRequestTime(requestStatusInfo.createdAt)}`
                : ''}
            </p>
            {requestStatusInfo.status === 'REJECTED' &&
              requestStatusInfo.rejectionReason && (
                <p className="text-[11px] text-red-300">
                  Reason: {requestStatusInfo.rejectionReason}
                </p>
              )}
            {requestStatusInfo.status === 'PENDING' && (
              <p className="text-[11px] opacity-80">
                Waiting for administrator approval. Status updates automatically.
              </p>
            )}
            {requestStatusInfo.status === 'APPROVED' &&
              requestStatusInfo.userActivationStatus === 'ACTIVATED' && (
                <button
                  type="button"
                  onClick={() =>
                    goToPinAuth(
                      requestStatusInfo.phoneNumber || requestStatusInfo.email,
                    )
                  }
                  className="inline-flex items-center font-semibold text-white underline underline-offset-4 pt-0.5"
                >
                  Sign in with PIN &rarr;
                </button>
              )}
            {requestStatusInfo.status === 'APPROVED' &&
              requestStatusInfo.userActivationStatus !== 'ACTIVATED' &&
              mode === 'request' && (
                <button
                  type="button"
                  onClick={() => {
                    setIdentifier(requestStatusInfo.email);
                    setMode('activate');
                    setError(null);
                    setInfo(null);
                  }}
                  className="inline-flex items-center font-semibold text-white underline underline-offset-4 pt-0.5"
                >
                  Enter Activation Key &rarr;
                </button>
              )}
          </div>
        )}

        {mode === 'activate' ? (
          <form noValidate onSubmit={handleActivateSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="activation-code"
                className="block text-xs font-medium text-neutral-300"
              >
                Input Your Activation Key
              </label>
              <input
                id="activation-code"
                type="text"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                placeholder="CBE-XXXX-XXXX"
                value={activationCode}
                onChange={(e) => {
                  setActivationCode(e.target.value.toUpperCase());
                  setError(null);
                }}
                className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-3 text-base tracking-wider uppercase text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="activation-phone"
                className="block text-xs font-medium text-neutral-300"
              >
                Email or Mobile Number{' '}
                <span className="text-neutral-500 font-normal">
                  (optional for approved requests)
                </span>
              </label>
              <input
                id="activation-phone"
                type="text"
                inputMode="email"
                autoComplete="email"
                placeholder="you@gmail.com or 0912345678"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  setError(null);
                }}
                className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-3 text-base text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-red-950/50 border border-red-900/70 px-3.5 py-2.5 text-xs text-red-300"
              >
                {error}
              </div>
            )}

            {info && !error && (
              <div className="rounded-xl bg-emerald-950/40 border border-emerald-900/60 px-3.5 py-2.5 text-xs text-emerald-300">
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-cbe-callGreen hover:bg-emerald-600 active:scale-[0.99] disabled:opacity-60 py-3.5 text-sm font-semibold text-white transition"
            >
              {isSubmitting ? 'Activating...' : 'Activate Account'}
            </button>
          </form>
        ) : (
          <form noValidate onSubmit={handleRequestSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="request-email"
                className="block text-xs font-medium text-neutral-300"
              >
                Email Address
              </label>
              <input
                id="request-email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@gmail.com"
                value={requestEmail}
                onChange={(e) => {
                  setRequestEmail(e.target.value);
                  setError(null);
                }}
                className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-3 text-base text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="request-fullname"
                className="block text-xs font-medium text-neutral-300"
              >
                Full Name{' '}
                <span className="text-neutral-500 font-normal">(optional)</span>
              </label>
              <input
                id="request-fullname"
                type="text"
                autoComplete="name"
                placeholder="Abebe Kebede"
                value={requestFullName}
                onChange={(e) => {
                  setRequestFullName(e.target.value);
                  setError(null);
                }}
                className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="request-phone"
                className="block text-xs font-medium text-neutral-300"
              >
                Mobile Number{' '}
                <span className="text-neutral-500 font-normal">
                  (optional — assigned automatically if left blank)
                </span>
              </label>
              <input
                id="request-phone"
                type="tel"
                inputMode="tel"
                placeholder="0912345678"
                value={requestPhone}
                onChange={(e) => {
                  setRequestPhone(e.target.value);
                  setError(null);
                }}
                className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-red-950/50 border border-red-900/70 px-3.5 py-2.5 text-xs text-red-300"
              >
                {error}
              </div>
            )}

            {info && !error && (
              <div className="rounded-xl bg-emerald-950/40 border border-emerald-900/60 px-3.5 py-2.5 text-xs text-emerald-300 space-y-2">
                <p>{info}</p>
                {requestStatusInfo?.status === 'APPROVED' && (
                  <button
                    type="button"
                    onClick={() => {
                      setIdentifier(requestStatusInfo.email);
                      setMode('activate');
                      setError(null);
                      setInfo(null);
                    }}
                    className="inline-flex items-center font-semibold text-white underline underline-offset-4"
                  >
                    Go to Input Your Activation Key &rarr;
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-xl bg-cbe-callGreen hover:bg-emerald-600 active:scale-[0.99] disabled:opacity-60 py-3 text-sm font-semibold text-white transition"
              >
                {isSubmitting ? 'Sending Request...' : 'Send Request to Admin'}
              </button>
              <button
                type="button"
                disabled={isCheckingStatus}
                onClick={() => void handleCheckRequestStatus()}
                className="w-full rounded-xl bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 disabled:opacity-60 py-2.5 text-xs font-medium text-neutral-300 transition"
              >
                {isCheckingStatus
                  ? 'Checking Status...'
                  : 'Check Request Status'}
              </button>
            </div>
          </form>
        )}

        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={() =>
              goToPinAuth(
                identifier.trim() ||
                  requestStatusInfo?.phoneNumber ||
                  requestStatusInfo?.email ||
                  undefined,
              )
            }
            className="text-xs text-neutral-400 hover:text-white underline underline-offset-4 transition-colors"
          >
            Already activated? Sign in with PIN
          </button>
        </div>
      </div>

      <p className="text-[11px] text-center text-neutral-600 pt-4">
        Offline training environment. Never enter real banking credentials.
      </p>
    </main>
  );
}


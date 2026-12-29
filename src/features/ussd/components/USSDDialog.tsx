import { useEffect, useState } from 'react';
import type { UssdScreen } from '../engine/ussdEngine.types';
import { USSDActionButtons } from './USSDActionButtons';
import { USSDInput } from './USSDInput';

interface USSDDialogProps {
  screen: UssdScreen;
  inputValue: string;
  isSubmitting?: boolean;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onCancel: () => void;
}

export function USSDDialog({
  screen,
  inputValue,
  isSubmitting = false,
  onInputChange,
  onSend,
  onCancel,
}: USSDDialogProps) {
  const hasOptions = Boolean(screen.options && screen.options.length > 0);
  const hasPrompt = Boolean(screen.prompt && screen.prompt.trim().length > 0);
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: number | null;
    offsetTop: number;
  }>({ height: null, offsetTop: 0 });

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) {
      return undefined;
    }

    const syncViewport = () => {
      setViewportMetrics({
        height: vv.height,
        offsetTop: vv.offsetTop,
      });
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  const maxCardHeightStyle =
    viewportMetrics.height && viewportMetrics.height > 200
      ? { maxHeight: `${Math.max(220, Math.floor(viewportMetrics.height - 24))}px` }
      : undefined;

  const isErrorNotification = screen.stateId === 'USSD_ERROR';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={screen.title || 'USSD Dialog'}
      style={
        viewportMetrics.height
          ? {
              height: `${viewportMetrics.height}px`,
              top: `${viewportMetrics.offsetTop}px`,
            }
          : undefined
      }
      className={`fixed inset-x-0 top-0 bottom-0 z-50 flex justify-center overflow-y-auto px-3 sm:px-4 ${
        isErrorNotification
          ? 'items-end bg-black/50 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]'
          : 'items-center bg-black/70 py-3'
      }`}
    >
      <div
        data-testid={isErrorNotification ? 'ussd-error-notification' : 'ussd-dialog-card'}
        style={maxCardHeightStyle}
        className={`w-full max-h-[82dvh] flex flex-col bg-[#252527] border border-white/5 text-neutral-100 shadow-2xl ${
          isErrorNotification
            ? 'max-w-[392px] rounded-[26px] px-6 pt-5 pb-3.5 my-0'
            : 'max-w-[372px] rounded-[28px] px-5 sm:px-6 pt-5 pb-3.5 my-auto'
        }`}
      >
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
          {hasPrompt && (
            <div className="text-[15px] leading-relaxed whitespace-pre-line break-words [overflow-wrap:anywhere] text-neutral-100">
              {screen.prompt}
            </div>
          )}

          {hasOptions && (
            <ul
              className={`${hasPrompt ? 'mt-2' : ''} space-y-0.5 text-[15px] leading-snug text-neutral-100`}
            >
              {screen.options?.map((option) => (
                <li
                  key={option.key}
                  className="break-words [overflow-wrap:anywhere]"
                >
                  {option.key}:{option.label}
                </li>
              ))}
            </ul>
          )}

          {screen.errorMessage && (
            <p role="alert" className="mt-2.5 text-xs text-amber-300 break-words">
              {screen.errorMessage}
            </p>
          )}
        </div>

        <USSDInput
          value={inputValue}
          inputMode={screen.inputMode}
          maxLength={screen.maxLength}
          focusKey={`${screen.stateId}:${screen.prompt}`}
          onChange={onInputChange}
          onSubmit={onSend}
          disabled={isSubmitting}
        />

        <USSDActionButtons
          isTerminal={screen.isTerminal}
          isSubmitting={isSubmitting}
          onCancel={onCancel}
          onSend={onSend}
        />
      </div>
    </div>
  );
}

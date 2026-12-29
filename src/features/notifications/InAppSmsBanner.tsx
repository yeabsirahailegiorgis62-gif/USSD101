import type { SimulatedMessage } from '@/types/api.types';
import {
  normalizeMessageDisplay,
  normalizeMessageSenderLabel,
} from '@/utils/messageFormatting';

interface InAppSmsBannerProps {
  message: SimulatedMessage;
  onOpenMessages: () => void;
  onDismiss: () => void;
}

export function InAppSmsBanner({
  message,
  onOpenMessages,
  onDismiss,
}: InAppSmsBannerProps) {
  const senderLabel = normalizeMessageSenderLabel(message.sender);
  const previewText = normalizeMessageDisplay(message.messageBody)
    .replace(/\n+/g, ' ')
    .trim();

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="in-app-sms-banner"
      className="fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] flex justify-center px-3 pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-[400px] rounded-2xl bg-[#222224] border border-white/10 px-3.5 py-2.5 shadow-2xl flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenMessages}
          className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
        >
          <span
            aria-hidden="true"
            data-testid="sms-banner-icon"
            className="w-8 h-8 rounded-full bg-sky-500/20 border border-sky-400/25 flex items-center justify-center text-sky-400 shrink-0"
          >
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">
              {senderLabel}{' '}
              <span className="font-normal text-neutral-300">
                {previewText}
              </span>
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800 shrink-0 text-sm"
        >
          &times;
        </button>
      </div>
    </div>
  );
}


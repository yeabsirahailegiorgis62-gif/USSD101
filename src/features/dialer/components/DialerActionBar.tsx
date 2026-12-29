import { useEffect, useRef } from 'react';

interface DialerActionBarProps {
  hasDigits: boolean;
  isLoading: boolean;
  onCall: () => void;
  onVideoCall?: () => void;
  onDeleteOne: () => void;
  onClearAll: () => void;
}

const LONG_PRESS_MS = 450;

export function DialerActionBar({
  hasDigits,
  isLoading,
  onCall,
  onVideoCall,
  onDeleteOne,
  onClearAll,
}: DialerActionBarProps) {
  const holdTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return clearHoldTimer;
  }, []);

  const handleDeletePointerDown = () => {
    if (!hasDigits || isLoading) {
      return;
    }
    longPressFiredRef.current = false;
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      onClearAll();
    }, LONG_PRESS_MS);
  };

  const handleDeletePointerEnd = () => {
    clearHoldTimer();
  };

  const handleDeleteClick = () => {
    if (!hasDigits || isLoading) {
      return;
    }
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    onDeleteOne();
  };

  return (
    <div className="w-full max-w-[260px] min-[360px]:max-w-[288px] mx-auto grid grid-cols-3 gap-x-3 min-[360px]:gap-x-5 items-center justify-items-center mt-2 min-[360px]:mt-3 mb-2 min-[360px]:mb-4">
      <button
        type="button"
        aria-label="Video call"
        disabled={!hasDigits || isLoading}
        onClick={() => onVideoCall?.()}
        className={`w-12 h-12 min-[360px]:w-14 min-[360px]:h-14 rounded-full flex items-center justify-center active:scale-95 transition duration-100 ${
          hasDigits ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <span
          aria-hidden="true"
          className="w-9 h-9 min-[360px]:w-10 min-[360px]:h-10 rounded-[12px] bg-[#eea60a] flex items-center justify-center text-white shadow-sm"
        >
          <svg
            className="w-5 h-5"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M15 8a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h10zm6.55.89A1 1 0 0 1 22 9.76v4.48a1 1 0 0 1-1.55.83l-2.95-1.96v-2.26l2.95-1.96h.1z" />
          </svg>
        </span>
      </button>

      <button
        type="button"
        aria-label={isLoading ? 'Running USSD code' : 'Call'}
        disabled={isLoading}
        onClick={onCall}
        className="w-[56px] h-[56px] min-[360px]:w-[66px] min-[360px]:h-[66px] [@media(max-height:620px)]:w-[52px] [@media(max-height:620px)]:h-[52px] rounded-full bg-cbe-callGreen hover:brightness-110 active:brightness-95 active:scale-95 disabled:opacity-60 flex items-center justify-center text-white transition duration-100 shadow-sm"
      >
        <svg
          aria-hidden="true"
          className="w-6 h-6 min-[360px]:w-7 min-[360px]:h-7"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2z" />
        </svg>
      </button>

      <button
        type="button"
        aria-label="Delete digit (hold to clear)"
        disabled={!hasDigits || isLoading}
        onPointerDown={handleDeletePointerDown}
        onPointerUp={handleDeletePointerEnd}
        onPointerLeave={handleDeletePointerEnd}
        onPointerCancel={handleDeletePointerEnd}
        onClick={handleDeleteClick}
        className={`w-12 h-12 min-[360px]:w-14 min-[360px]:h-14 rounded-full flex items-center justify-center text-neutral-300 hover:bg-neutral-900 active:bg-neutral-800 active:scale-95 transition duration-100 ${
          hasDigits ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <svg
          className="w-6 h-6"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" />
          <line x1="18" y1="9" x2="12" y2="15" />
          <line x1="12" y1="9" x2="18" y2="15" />
        </svg>
      </button>
    </div>
  );
}


interface USSDLoadingProps {
  message?: string;
}

export function USSDLoading({
  message = 'USSD code running...',
}: USSDLoadingProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="ussd-loading"
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 px-3 sm:px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div className="w-full max-w-[392px] min-h-[76px] rounded-[26px] bg-[#252527] border border-white/5 px-6 py-4 flex items-center gap-4 shadow-2xl">
        {/* 4-dot rotating Android system USSD indicator matching reference PNG */}
        <span
          aria-hidden="true"
          className="relative w-5 h-5 grid grid-cols-2 gap-1 shrink-0 animate-spin"
          style={{ animationDuration: '1.15s' }}
        >
          <span className="w-2 h-2 rounded-full bg-[#4079e9]" />
          <span className="w-2 h-2 rounded-full bg-[#5e97f6]" />
          <span className="w-2 h-2 rounded-full bg-[#14cb92]" />
          <span className="w-2 h-2 rounded-full bg-[#38a8f4]" />
        </span>

        <span className="text-[14.5px] text-neutral-100 font-normal tracking-wide">
          {message}
        </span>
      </div>
    </div>
  );
}

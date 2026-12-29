import { useEffect, useState } from 'react';

function formatClock(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function AndroidStatusBar() {
  const [timeText, setTimeText] = useState<string>(() => formatClock(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTimeText(formatClock(new Date()));
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <header
      aria-label="Status bar"
      className="shrink-0 flex items-center justify-between px-4 sm:px-5 pt-[max(0.45rem,env(safe-area-inset-top))] pb-1 text-[13px] font-medium text-neutral-100 select-none bg-black"
    >
      <span className="tabular-nums tracking-tight">{timeText}</span>

      <div className="flex items-center gap-1.5 text-neutral-100 shrink-0">
        {/* Simulated Mobile Data indicator (4G + up/down activity arrows) */}
        <div
          aria-label="Mobile data connected"
          data-testid="mobile-data-indicator"
          className="flex items-center gap-0.5 text-neutral-100"
        >
          <span className="text-[9px] font-semibold tracking-tighter leading-none">
            4G
          </span>
          <svg
            aria-hidden="true"
            className="w-2.5 h-3"
            viewBox="0 0 10 12"
            fill="currentColor"
          >
            <path d="M3 1L0.8 4h1.4v4h1.6V4h1.4L3 1z" />
            <path d="M7 11l2.2-3H7.8V4H6.2v4H4.8L7 11z" opacity="0.7" />
          </svg>
        </div>

        {/* Cellular signal bars */}
        <svg
          aria-label="Mobile network signal"
          className="w-3.5 h-3.5"
          viewBox="0 0 16 16"
          fill="currentColor"
        >
          <rect x="1.5" y="10.5" width="2" height="3.5" rx="0.5" />
          <rect x="5" y="8" width="2" height="6" rx="0.5" />
          <rect x="8.5" y="5" width="2" height="9" rx="0.5" />
          <rect x="12" y="2" width="2" height="12" rx="0.5" />
        </svg>

        {/* Battery indicator */}
        <div className="flex items-center gap-1" aria-label="Battery 88 percent">
          <span className="text-[11px] tabular-nums text-neutral-200">88%</span>
          <svg className="w-4 h-3.5" viewBox="0 0 24 14" fill="none">
            <rect
              x="1"
              y="2"
              width="19"
              height="10"
              rx="2"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <rect x="3" y="4" width="14" height="6" rx="1" fill="currentColor" />
            <rect x="21" y="5" width="2" height="4" rx="0.8" fill="currentColor" />
          </svg>
        </div>
      </div>
    </header>
  );
}

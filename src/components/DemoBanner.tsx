/**
 * Always-visible DEMO isolation indicator.
 * Ensures evaluators and users clearly understand this is a simulated environment
 * and never connected to live Commercial Bank of Ethiopia systems.
 */
export function DemoBanner() {
  return (
    <div
      role="status"
      aria-label="Demo Simulator Mode"
      className="w-full bg-cbe-purple/90 border-b border-cbe-gold/40 px-3 py-1 text-center text-[11px] font-medium tracking-wide text-amber-100"
    >
      DEMO SIMULATOR — Fictional Accounts &amp; Simulated USSD (*889#) Only
    </div>
  );
}


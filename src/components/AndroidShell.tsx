import type { ReactNode } from 'react';

export function AndroidShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] w-full bg-neutral-950 flex justify-center overflow-x-hidden">
      <div className="relative w-full max-w-[430px] h-[100dvh] bg-black text-white flex flex-col overflow-hidden pt-[env(safe-area-inset-top)] sm:border-x sm:border-neutral-900">
        <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
          {children}
        </div>
      </div>
    </div>
  );
}


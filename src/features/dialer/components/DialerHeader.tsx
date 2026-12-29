import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';

interface DialerHeaderProps {
  hasDigits?: boolean;
  onSelectDialerNotice?: (msg: string) => void;
}

export function DialerHeader({
  hasDigits = false,
  onSelectDialerNotice,
}: DialerHeaderProps) {
  const { setOverlay, lockApplication, logoutApplication } = useAppStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) {
      return undefined;
    }

    function handleOutsideClick(event: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <div className="shrink-0 flex items-center justify-end gap-1 px-4 pt-2 pb-1 relative z-20">
      {hasDigits && (
        <button
          type="button"
          aria-label="Add contact"
          onClick={() =>
            onSelectDialerNotice?.(
              'Adding contacts will be available in a future update.',
            )
          }
          className="w-10 h-10 rounded-full flex items-center justify-center text-neutral-200 hover:bg-neutral-900 active:bg-neutral-800 transition-colors"
        >
          <svg
            className="w-5 h-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
        </button>
      )}
      <button
        type="button"
        aria-label="Search contacts"
        onClick={() =>
          onSelectDialerNotice?.('Contact search will be available in a future update.')
        }
        className="w-10 h-10 rounded-full flex items-center justify-center text-neutral-200 hover:bg-neutral-900 active:bg-neutral-800 transition-colors"
      >
        <svg
          className="w-5 h-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      </button>

      <div ref={menuContainerRef} className="relative">
        <button
          type="button"
          aria-label="More options"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
          className="w-10 h-10 rounded-full flex items-center justify-center text-neutral-200 hover:bg-neutral-900 active:bg-neutral-800 transition-colors"
        >
          <svg
            className="w-5 h-5"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <circle cx="12" cy="5" r="1.75" />
            <circle cx="12" cy="12" r="1.75" />
            <circle cx="12" cy="19" r="1.75" />
          </svg>
        </button>

        {menuOpen && (
          <div
            role="menu"
            aria-label="Dialer options"
            className="absolute right-0 mt-1 w-52 rounded-2xl bg-[#252527] border border-white/10 py-1.5 shadow-2xl z-30"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setOverlay('settings');
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-neutral-100 hover:bg-neutral-800 active:bg-neutral-700 transition-colors"
            >
              Settings
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setOverlay('account_info');
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-neutral-100 hover:bg-neutral-800 active:bg-neutral-700 transition-colors"
            >
              Account information
            </button>
            <div className="my-1 border-t border-neutral-800" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void lockApplication();
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-neutral-100 hover:bg-neutral-800 active:bg-neutral-700 transition-colors"
            >
              Lock application
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void logoutApplication();
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-red-400 hover:bg-neutral-800 active:bg-neutral-700 transition-colors"
            >
              Logout
            </button>
          </div>
        )}
      </div>
    </div>
  );
}


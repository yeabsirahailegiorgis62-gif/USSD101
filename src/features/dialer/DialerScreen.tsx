import { useCallback, useEffect, useState } from 'react';
import { InAppSmsBanner } from '@/features/notifications/InAppSmsBanner';
import { USSDDialog } from '@/features/ussd/components/USSDDialog';
import { USSDLoading } from '@/features/ussd/components/USSDLoading';
import { useUssdSession } from '@/features/ussd/useUssdSession';
import { messagesService } from '@/services/messagesService';
import { useAppStore } from '@/store/useAppStore';
import type { SimulatedMessage } from '@/types/api.types';
import { DialerActionBar } from './components/DialerActionBar';
import { DialerHeader } from './components/DialerHeader';
import { Dialpad } from './components/Dialpad';
import { NumberDisplay } from './components/NumberDisplay';

const MAX_DIAL_LENGTH = 24;

export function DialerScreen() {
  const { setActiveTab } = useAppStore();
  const [dialedNumber, setDialedNumber] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<SimulatedMessage | null>(
    null,
  );

  const handleTransferCompleted = useCallback(() => {
    void messagesService
      .listMessages()
      .then((items) => {
        if (items.length > 0) {
          setBannerMessage(items[0] ?? null);
        }
      })
      .catch(() => {
        // Non-blocking: message remains persisted in Messages tab
      });
  }, []);

  const ussd = useUssdSession({
    onTransferCompleted: handleTransferCompleted,
  });

  useEffect(() => {
    if (!bannerMessage) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setBannerMessage(null);
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [bannerMessage]);

  const appendDigit = useCallback((digit: string) => {
    setHint(null);
    setDialedNumber((prev) =>
      prev.length < MAX_DIAL_LENGTH ? prev + digit : prev,
    );
  }, []);

  const deleteLast = useCallback(() => {
    setHint(null);
    setDialedNumber((prev) => prev.slice(0, -1));
  }, []);

  const clearAll = useCallback(() => {
    setHint(null);
    setDialedNumber('');
  }, []);

  const handleCall = useCallback(() => {
    if (!dialedNumber.trim()) {
      setHint('Enter *889# to start a USSD session');
      return;
    }
    setHint(null);
    void ussd.dialCode(dialedNumber);
  }, [dialedNumber, ussd]);

  // Allow Escape to cancel active USSD request/dialog and keyboard digits on dialer
  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && (ussd.isLoading || ussd.activeScreen)) {
        event.preventDefault();
        ussd.cancel();
        return;
      }

      if (ussd.activeScreen || ussd.isLoading) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (/^[0-9*#]$/.test(event.key)) {
        appendDigit(event.key);
      } else if (event.key === 'Backspace') {
        deleteLast();
      } else if (event.key === 'Enter' && dialedNumber.length > 0) {
        event.preventDefault();
        handleCall();
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    appendDigit,
    deleteLast,
    dialedNumber.length,
    handleCall,
    ussd,
  ]);

  return (
    <div className="relative flex-1 flex flex-col bg-black min-h-0 overflow-hidden">
      <DialerHeader
        hasDigits={dialedNumber.length > 0}
        onSelectDialerNotice={(msg) => setHint(msg)}
      />

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col justify-end pb-1 sm:pb-2">
        <NumberDisplay value={dialedNumber} hint={hint} />

        <Dialpad
          onKeyPress={appendDigit}
          disabled={ussd.isLoading || Boolean(ussd.activeScreen)}
        />

        <DialerActionBar
          hasDigits={dialedNumber.length > 0}
          isLoading={ussd.isLoading}
          onCall={handleCall}
          onVideoCall={() =>
            setHint('Video calling is not available for USSD codes.')
          }
          onDeleteOne={deleteLast}
          onClearAll={clearAll}
        />
      </div>

      {bannerMessage && (
        <InAppSmsBanner
          message={bannerMessage}
          onOpenMessages={() => {
            setBannerMessage(null);
            ussd.cancel();
            setActiveTab('messages');
          }}
          onDismiss={() => setBannerMessage(null)}
        />
      )}

      {ussd.isLoading && <USSDLoading />}

      {ussd.activeScreen && !ussd.isLoading && (
        <USSDDialog
          screen={ussd.activeScreen}
          inputValue={ussd.inputValue}
          isSubmitting={ussd.isSubmitting}
          onInputChange={ussd.setInputValue}
          onSend={() => void ussd.sendInput()}
          onCancel={ussd.cancel}
        />
      )}
    </div>
  );
}

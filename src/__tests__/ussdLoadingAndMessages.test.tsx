import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AndroidShell } from '@/components/AndroidShell';
import { DialerActionBar } from '@/features/dialer/components/DialerActionBar';
import { InAppSmsBanner } from '@/features/notifications/InAppSmsBanner';
import { MessagesScreen } from '@/features/messages/MessagesScreen';
import { USSDDialog } from '@/features/ussd/components/USSDDialog';
import { USSDLoading } from '@/features/ussd/components/USSDLoading';
import { useUssdSession } from '@/features/ussd/useUssdSession';
import { messagesService } from '@/services/messagesService';
import { transactionsService } from '@/services/transactionsService';
import { ussdService } from '@/services/ussdService';

function HookHarness({
  loadingDurationMs = 3200,
  requestTimeoutMs = 15000,
  onTransferCompleted,
}: {
  loadingDurationMs?: number;
  requestTimeoutMs?: number;
  onTransferCompleted?: () => void;
}) {
  const ussd = useUssdSession({
    loadingDurationMs,
    requestTimeoutMs,
    onTransferCompleted,
  });

  return (
    <div>
      <button type="button" onClick={() => void ussd.dialCode('*889#')}>
        dial
      </button>
      <button type="button" onClick={() => void ussd.sendInput()}>
        submit-step
      </button>
      <button type="button" onClick={() => ussd.cancel()}>
        cancel
      </button>
      <div data-testid="loading-state">{String(ussd.isLoading)}</div>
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

describe('Status Bar, USSD Loading, Reference Formatting & Message Scrolling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('omits top system status bar elements (time, battery, network, signal) from AndroidShell', () => {
    vi.useRealTimers();
    render(
      <AndroidShell>
        <div>Shell Content</div>
      </AndroidShell>,
    );

    expect(screen.getByText('Shell Content')).toBeInTheDocument();
    expect(screen.queryByRole('banner', { name: 'Status bar' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Mobile data connected')).not.toBeInTheDocument();
    expect(screen.queryByText('4G')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Mobile network signal')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Battery/i)).not.toBeInTheDocument();
    expect(screen.queryByText('88%')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/wi-fi/i)).not.toBeInTheDocument();
  });

  it('displays 4-dot USSD loading for configured 3.2s duration, prevents duplicate requests, and respects cancel/abort', async () => {
    const startSpy = vi
      .spyOn(ussdService, 'startSession')
      .mockResolvedValue({
        sessionId: 'sess-1',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
        screen: {
          type: 'INPUT',
          title: 'CBE Mobile Banking',
          message: 'Welcome to CBE Mobile Banking.\nPlease enter your PIN to login:',
          inputType: 'PIN',
          maxLength: 4,
        },
      });

    render(<HookHarness loadingDurationMs={3200} />);

    // Tap dial
    await act(async () => {
      fireEvent.click(screen.getByText('dial'));
    });

    // Loading immediately visible before 3200ms finishes
    expect(screen.getByTestId('loading-state')).toHaveTextContent('true');
    expect(screen.getByTestId('ussd-loading')).toHaveTextContent(
      'USSD code running...',
    );

    // Duplicate dial while loading is ignored
    await act(async () => {
      fireEvent.click(screen.getByText('dial'));
    });
    expect(startSpy).toHaveBeenCalledTimes(1);

    // Still loading at 2500ms
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(screen.getByTestId('loading-state')).toHaveTextContent('true');

    // Completes cleanly at 3200ms and shows masked PIN input
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(screen.getByTestId('loading-state')).toHaveTextContent('false');
    expect(
      screen.getByText(/Welcome to CBE Mobile Banking\./),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Mobile Banking PIN input')).toHaveAttribute(
      'type',
      'password',
    );

    // Test mid-flight cancellation aborts signal and blocks stale overwrite
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(ussdService, 'submitInput').mockImplementation(
      (_sid, _inp, signal) => {
        capturedSignal = signal;
        return new Promise(() => {
          // Intentionally unresolved pending server call
        });
      },
    );

    await act(async () => {
      fireEvent.click(screen.getByText('submit-step'));
    });
    expect(screen.getByTestId('loading-state')).toHaveTextContent('true');

    await act(async () => {
      fireEvent.click(screen.getByText('cancel'));
    });
    expect(capturedSignal?.aborted).toBe(true);
    expect(screen.getByTestId('loading-state')).toHaveTextContent('false');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('never fakes success on network failure or server timeout', async () => {
    vi.spyOn(ussdService, 'startSession').mockRejectedValue(
      new Error('Network down'),
    );

    render(<HookHarness loadingDurationMs={3000} />);

    await act(async () => {
      fireEvent.click(screen.getByText('dial'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });

    expect(
      screen.getByText(/Network error\. Unable to reach USSD service/i),
    ).toBeInTheDocument();
    expect(screen.getByText('OK')).toBeInTheDocument();
  });

  it('handles server request timeout safely after configured timeout duration', async () => {
    vi.spyOn(ussdService, 'startSession').mockImplementation(
      () =>
        new Promise(() => {
          // Never resolves
        }),
    );

    render(<HookHarness loadingDurationMs={3000} requestTimeoutMs={4000} />);

    await act(async () => {
      fireEvent.click(screen.getByText('dial'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4100);
    });

    expect(screen.getByText(/Request timed out/i)).toBeInTheDocument();
    expect(screen.getByText('OK')).toBeInTheDocument();
  });

  it('renders USSD options using exact Key:Label format without extra uppercase title', () => {
    vi.useRealTimers();
    render(
      <USSDDialog
        screen={{
          stateId: 'MAIN_MENU',
          title: 'CBE Mobile Banking',
          prompt: '',
          inputMode: 'numeric',
          options: [
            { key: '1', label: 'My Account' },
            { key: '9', label: 'CBEBirr' },
            { key: '10', label: 'Next' },
          ],
        }}
        inputValue=""
        onInputChange={vi.fn()}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText('1:My Account')).toBeInTheDocument();
    expect(screen.getByText('9:CBEBirr')).toBeInTheDocument();
    expect(screen.getByText('10:Next')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  it('supports reference CBE DEMO conversation view, View all full-message scrolling, and receipt expansion', async () => {
    vi.useRealTimers();

    const longBody = [
      'Dear Yabsira H/gorgis Tesema You have successfully transferred ETB 130.00 from account 1**4798 to account 1**8848 (Mekonnen Admas Emirie). Service charge of ETB 0.50 and VAT(15%) of ETB 0.08 and Disaster Recovery(5%) of 0.03 with total of ETB 130.61. Your current balance is ETB 12.24. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxP04ZY0H9fcOzy57  for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6',
      'Verbatim final verification line for bottom scroll inspection.',
    ].join('\n\n');

    vi.spyOn(messagesService, 'listMessages').mockResolvedValue([
      {
        id: 'msg-long-1',
        sender: 'CBE',
        messageBody: longBody,
        messageType: 'TRANSFER_NOTIFICATION',
        isRead: false,
        transactionId: 'tx-1',
        referenceNumber: 'CBE-LONG123',
        createdAt: new Date('2026-12-27T10:15:00Z').toISOString(),
      },
    ]);
    vi.spyOn(messagesService, 'markAsRead').mockResolvedValue({
      id: 'msg-long-1',
      sender: 'CBE',
      messageBody: longBody,
      messageType: 'TRANSFER_NOTIFICATION',
      isRead: true,
      transactionId: 'tx-1',
      referenceNumber: 'CBE-LONG123',
      createdAt: new Date('2026-12-27T10:15:00Z').toISOString(),
    });
    vi.spyOn(transactionsService, 'getReceipt').mockResolvedValue({
      transactionId: 'tx-1',
      referenceNumber: 'CBE-LONG123',
      receiptReference: 'RCP-LONG123',
      createdAt: new Date().toISOString(),
      receiptData: {
        simulatorLabel: 'CBE USSD Simulator (DEMO)',
        destinationType: 'EXTERNAL_DEMO',
        isExternalRecipient: true,
        toDestinationLabel: 'External Demo Recipient (Unregistered)',
        referenceNumber: 'CBE-LONG123',
        receiptReference: 'RCP-LONG123',
        date: new Date().toISOString(),
        fromOwnerName: 'Abebe Updated Owner',
        fromAccountLabel: 'Saving Account-4798',
        fromAccountNumber: '1000000004798',
        toRecipientName: 'Hana Mohammed',
        toAccountNumber: '1000000001234',
        amount: '500.00',
        serviceCharge: '0.00',
        vat: '0.00',
        totalDebit: '500.00',
        currency: 'ETB',
        reason: 'Long message test',
        status: 'Successful',
      },
    });

    const { container } = render(<MessagesScreen />);

    // Inbox shows CBE name only without circular CBE logo circle and opens thread on View
    const viewBtn = await screen.findByRole('button', { name: 'View' });
    expect(container.querySelector('.bg-\\[\\#38609c\\]')).toBeNull();
    fireEvent.click(viewBtn);

    // Thread displays full card with "View all >" trigger and no circular CBE logo circle
    const viewAllBtn = await screen.findByRole('button', {
      name: /View all/i,
    });
    expect(container.querySelector('.bg-\\[\\#38609c\\]')).toBeNull();
    expect(screen.getByTestId('messages-thread-scroll').className).toContain(
      'overflow-y-auto',
    );
    expect(screen.getByTestId('messages-thread-scroll').className).toContain(
      'min-h-0',
    );

    fireEvent.click(viewAllBtn);

    // Detail scroll container renders full text + inline receipt link that expands receipt locally
    const detailScroller = await screen.findByTestId('message-detail-scroll');
    expect(detailScroller.className).toContain('overflow-y-auto');
    expect(detailScroller.className).toContain('min-h-0');
    expect(detailScroller).toHaveTextContent(
      'Verbatim final verification line for bottom scroll inspection.',
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: /https:\/\/mbreciept\.cbe\.com\.et\/v2-/i,
      }),
    );
    const receiptCard = await screen.findByTestId('transaction-receipt-card');
    expect(receiptCard).toHaveTextContent(/RCP-LONG123/);
    expect(receiptCard).toHaveTextContent(/Abebe Updated Owner/);
    expect(receiptCard).toHaveTextContent('Transaction status');
    expect(receiptCard).toHaveTextContent('Service Charge');
    expect(receiptCard).toHaveTextContent('VAT (15%)');
    expect(receiptCard).not.toHaveTextContent('Disaster Recovery (5%)');
    expect(receiptCard.textContent).not.toMatch(
      /Simulator|External Demo Recipient|Unregistered/i,
    );
  });

  it('displays Disaster Recovery (5%) and reconciled Total on digital receipt for tiered fee transfers', async () => {
    vi.useRealTimers();
    const tierSmsBody =
      'Dear Yabsira H/gorgis Tesema You have successfully transferred ETB 130.00 from account 1**4798 to account 1**8848 (Mekonnen Admas Emirie). Service charge of ETB 0.50 and VAT(15%) of ETB 0.08 and Disaster Recovery(5%) of 0.03 with total of ETB 130.61. Your current balance is ETB 12.24. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-tier12345  for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6';
    vi.spyOn(messagesService, 'listMessages').mockResolvedValue([
      {
        id: 'msg-tier-1',
        sender: 'CBE',
        messageBody: tierSmsBody,
        messageType: 'TRANSFER_NOTIFICATION',
        isRead: false,
        transactionId: 'tx-tier-1',
        referenceNumber: 'FT2636180TIER',
        createdAt: new Date('2026-12-27T10:20:00Z').toISOString(),
      },
    ]);
    vi.spyOn(messagesService, 'markAsRead').mockResolvedValue({
      id: 'msg-tier-1',
      sender: 'CBE',
      messageBody: tierSmsBody,
      messageType: 'TRANSFER_NOTIFICATION',
      isRead: true,
      transactionId: 'tx-tier-1',
      referenceNumber: 'FT2636180TIER',
      createdAt: new Date('2026-12-27T10:20:00Z').toISOString(),
    });
    vi.spyOn(transactionsService, 'getReceipt').mockResolvedValue({
      transactionId: 'tx-tier-1',
      referenceNumber: 'FT2636180TIER',
      receiptReference: 'RCP-TIER1',
      createdAt: new Date().toISOString(),
      receiptData: {
        referenceNumber: 'FT2636180TIER',
        receiptReference: 'RCP-TIER1',
        date: new Date().toISOString(),
        fromOwnerName: 'Yabsira H/gorgis Tesema',
        fromAccountLabel: 'Saving Account-4798',
        fromAccountNumber: '1000000004798',
        toRecipientName: 'Mekonnen Admas Emirie',
        toAccountNumber: '1000000008848',
        amount: '130.00',
        serviceCharge: '0.50',
        vat: '0.08',
        disasterRecovery: '0.03',
        totalDebit: '130.61',
        currency: 'ETB',
        reason: 'Invoice',
        status: 'Successful',
      },
    });

    render(<MessagesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'View' }));
    fireEvent.click(await screen.findByRole('button', { name: /View all/i }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: /https:\/\/mbreciept\.cbe\.com\.et\/v2-/i,
      }),
    );

    const receiptCard = await screen.findByTestId('transaction-receipt-card');
    expect(receiptCard).toHaveTextContent('Service Charge');
    expect(receiptCard).toHaveTextContent('ETB 0.50');
    expect(receiptCard).toHaveTextContent('VAT (15%)');
    expect(receiptCard).toHaveTextContent('ETB 0.08');
    expect(receiptCard).toHaveTextContent('Disaster Recovery (5%)');
    expect(receiptCard).toHaveTextContent('ETB 0.03');
    expect(receiptCard).toHaveTextContent('Total');
    expect(receiptCard).toHaveTextContent('ETB 130.61');
  });

  it('renders TRANSFER_PIN_INPUT reference prompt without fee/Back clutter and SERVICE_PLACEHOLDER with 1:Back', () => {
    vi.useRealTimers();
    const { rerender } = render(
      <USSDDialog
        screen={{
          stateId: 'INPUT',
          title: 'Enter PIN to pay',
          prompt:
            'Abebe Kebede ETB Saving Account 4798 to\nHana Mohammed ETB Saving Account 1234\nAmount:500\nRemark:Gift\n\nEnter PIN to pay',
          inputMode: 'pin',
          maxLength: 4,
        }}
        inputValue=""
        onInputChange={vi.fn()}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Mobile Banking PIN input')).toHaveAttribute(
      'type',
      'password',
    );
    expect(screen.getByText(/Remark:Gift/)).toBeInTheDocument();
    expect(screen.getByText(/Enter PIN to pay/)).toBeInTheDocument();

    rerender(
      <USSDDialog
        screen={{
          stateId: 'MESSAGE',
          title: 'Own Account Transfer',
          prompt:
            'Own Account Transfer\n\nThis service is currently unavailable.',
          options: [{ key: '1', label: 'Back' }],
          inputMode: 'numeric',
          maxLength: 2,
        }}
        inputValue=""
        onInputChange={vi.fn()}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/This service is currently unavailable\./),
    ).toBeInTheDocument();
    expect(screen.getByText('1:Back')).toBeInTheDocument();
  });

  it('normalizes legacy CBE DEMO prefix and prototype text inside InAppSmsBanner preview', () => {
    vi.useRealTimers();
    render(
      <InAppSmsBanner
        message={{
          id: 'sms-1',
          sender: 'CBE DEMO',
          messageBody:
            'CBE DEMO\n\nYour simulated transfer of ETB 500.00 to Hana Mohammed was successful.',
          messageType: 'TRANSFER_NOTIFICATION',
          isRead: false,
          transactionId: 'tx-1',
          referenceNumber: 'CBE-1234',
          createdAt: new Date().toISOString(),
        }}
        onOpenMessages={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );

    const banner = screen.getByTestId('in-app-sms-banner');
    const bannerIcon = screen.getByTestId('sms-banner-icon');
    expect(bannerIcon.querySelector('svg')).not.toBeNull();
    expect(banner.querySelector('.bg-\\[\\#38609c\\]')).toBeNull();
    expect(banner).toHaveTextContent(
      /CBE.*You have successfully transferred ETB 500\.00 to Hana Mohammed was successful\./,
    );
    expect(banner.textContent).not.toMatch(/CBE DEMO|simulated/i);
  });

  it('renders amber video-call button on digits, static handset icon without spinner during USSD loading, and bottom invalid MMI notification', () => {
    vi.useRealTimers();
    const onVideoCall = vi.fn();
    const { rerender } = render(
      <DialerActionBar
        hasDigits={false}
        isLoading={false}
        onCall={vi.fn()}
        onVideoCall={onVideoCall}
        onDeleteOne={vi.fn()}
        onClearAll={vi.fn()}
      />,
    );

    const hiddenVideoBtn = screen.getByRole('button', { name: 'Video call' });
    expect(hiddenVideoBtn.className).toContain('pointer-events-none');
    expect(hiddenVideoBtn.className).toContain('opacity-0');

    rerender(
      <DialerActionBar
        hasDigits={true}
        isLoading={false}
        onCall={vi.fn()}
        onVideoCall={onVideoCall}
        onDeleteOne={vi.fn()}
        onClearAll={vi.fn()}
      />,
    );

    const visibleVideoBtn = screen.getByRole('button', { name: 'Video call' });
    expect(visibleVideoBtn.className).toContain('opacity-100');
    fireEvent.click(visibleVideoBtn);
    expect(onVideoCall).toHaveBeenCalledTimes(1);

    rerender(
      <DialerActionBar
        hasDigits={true}
        isLoading={true}
        onCall={vi.fn()}
        onVideoCall={onVideoCall}
        onDeleteOne={vi.fn()}
        onClearAll={vi.fn()}
      />,
    );

    const loadingCallBtn = screen.getByRole('button', {
      name: 'Running USSD code',
    });
    expect(loadingCallBtn).toBeDisabled();
    expect(loadingCallBtn.querySelector('.animate-spin')).toBeNull();
    expect(loadingCallBtn.querySelector('svg')).not.toBeNull();

    const { container } = render(
      <>
        <USSDLoading />
        <USSDDialog
          screen={{
            stateId: 'USSD_ERROR',
            title: 'USSD Error',
            prompt: 'Connection problem or invalid MMI code.',
            inputMode: 'none',
            isTerminal: true,
          }}
          inputValue=""
          onInputChange={vi.fn()}
          onSend={vi.fn()}
          onCancel={vi.fn()}
        />
      </>,
    );

    expect(screen.getByTestId('ussd-loading').className).toContain('bg-black/45');
    const dialogBackdrop = container.querySelector('[role="dialog"]');
    expect(dialogBackdrop?.className).toContain('items-end');
    expect(screen.getByTestId('ussd-error-notification')).toHaveTextContent(
      'Connection problem or invalid MMI code.',
    );
    expect(screen.getByRole('button', { name: 'OK' })).toBeInTheDocument();
    expect(screen.queryByText('Simulated USSD Demo')).not.toBeInTheDocument();
  });
});

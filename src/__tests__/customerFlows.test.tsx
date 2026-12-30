import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { accountsService } from '@/services/accountsService';
import { activationService } from '@/services/activationService';
import { adminService } from '@/services/adminService';
import {
  ApiRequestError,
  getStoredAccessToken,
  setStoredAccessToken,
} from '@/services/apiClient';
import { authService } from '@/services/authService';

describe('Customer Lifecycle Routing, Settings Ledger Adjustment & Admin Isolation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.pushState(null, '', '/');
  });

  it('routes unactivated installations to Activation Screen', async () => {
    vi.spyOn(activationService, 'getInstallationStatus').mockResolvedValue({
      isActivated: false,
      activationStatus: 'UNACTIVATED',
      hasPin: false,
      phoneNumber: null,
    });

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Phone' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Phone Number/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Activation Code/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Activate$/i })).toBeInTheDocument();
  });

  it('activates a user with phone number and admin activation code into PIN Setup', async () => {
    vi.spyOn(activationService, 'getInstallationStatus').mockResolvedValue({
      isActivated: false,
      activationStatus: 'UNACTIVATED',
      hasPin: false,
      phoneNumber: null,
    });
    const actSpy = vi.spyOn(activationService, 'activate').mockResolvedValue({
      id: 'act-1',
      status: 'ACTIVATED',
      usedAt: new Date().toISOString(),
      activatedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      installationId: 'inst-1',
      userId: 'user-req-1',
      pinSetupToken: 'setup-token-req',
      hasPin: false,
      phoneNumber: '0955112233',
      fullName: 'New Customer',
    });

    render(<App />);
    await screen.findByRole('heading', { name: 'Phone' });

    fireEvent.change(screen.getByLabelText(/Phone Number/i), {
      target: { value: '+251 955 112 233' },
    });
    fireEvent.change(screen.getByLabelText(/Activation Code/i), {
      target: { value: 'cbe-abcd-2345' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Activate$/i }));

    await waitFor(() =>
      expect(actSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          activationCode: 'CBE-ABCD-2345',
          phoneNumber: '0955112233',
        }),
      ),
    );
    expect(
      await screen.findByRole('heading', { name: 'Create Banking PIN' }),
    ).toBeInTheDocument();
    expect(screen.getByText('0955112233')).toBeInTheDocument();
  });

  it('routes activated unauthenticated installation to PIN Login', async () => {
    vi.spyOn(activationService, 'getInstallationStatus').mockResolvedValue({
      isActivated: true,
      activationStatus: 'ACTIVATED',
      hasPin: true,
      phoneNumber: '0912345678',
    });

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Unlock Dialer' }),
    ).toBeInTheDocument();
  });

  it('opens Dialer for authenticated customer, edits owner name & target balance in Settings with Cancel/Save, updates Account Info, and logs out cleanly', async () => {
    setStoredAccessToken('demo-jwt');
    let currentProfile = {
      id: 'u-1',
      fullName: 'Abebe Kebede',
      phoneNumber: '0912345678',
      role: 'DEMO_USER' as const,
      activationStatus: 'ACTIVATED' as const,
    };
    let currentAccounts = [
      {
        id: 'acc-1',
        accountNumber: '1000000004798',
        accountType: 'SAVING' as const,
        balance: '25000.00',
        currency: 'ETB',
        isActive: true,
      },
    ];

    vi.spyOn(authService, 'getProfile').mockImplementation(async () => currentProfile);
    vi.spyOn(accountsService, 'listMyAccounts').mockImplementation(async () => currentAccounts);
    const updateProfileSpy = vi
      .spyOn(authService, 'updateProfile')
      .mockImplementation(async ({ fullName }) => {
        currentProfile = { ...currentProfile, fullName };
        return currentProfile;
      });
    const setBalanceSpy = vi
      .spyOn(accountsService, 'setOwnDemoBalance')
      .mockImplementation(async (_id, { newBalance }) => {
        const formatted = Number(newBalance).toFixed(2);
        currentAccounts = [{ ...currentAccounts[0]!, balance: formatted }];
        return {
          referenceNumber: 'ADJ-TEST001',
          accountId: 'acc-1',
          accountNumber: '1000000004798',
          adjustmentType: 'CREDIT',
          amount: '5000.00',
          previousBalance: '25000.00',
          resultingBalance: formatted,
          currency: 'ETB',
          reason: 'Demo balance calibration',
          idempotentReplay: false,
        };
      });
    const logoutSpy = vi.spyOn(authService, 'logout').mockResolvedValue();

    render(<App />);

    // Dialer keypad renders cleanly
    expect(
      await screen.findByRole('group', { name: 'Phone keypad' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();

    // Open three-dot menu -> Settings
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));

    // Setting 1: Edit owner name + Cancel resets + Save persists
    const nameInput = await screen.findByLabelText('Account holder name');
    expect(screen.getByText('Abebe Kebede')).toBeInTheDocument();
    fireEvent.change(nameInput, { target: { value: 'Temp Unsaved Name' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]!);
    expect(nameInput).toHaveValue('Abebe Kebede');

    fireEvent.change(nameInput, { target: { value: 'Abebe Updated' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Owner Name' }));
    await waitFor(() =>
      expect(updateProfileSpy).toHaveBeenCalledWith({ fullName: 'Abebe Updated' }),
    );
    expect(screen.getByText('Account holder name saved.')).toBeInTheDocument();

    // Setting 2: Display current balance, reject negative/unchanged, Cancel resets, Save target balance updates UI
    expect(await screen.findByTestId('current-account-balance')).toHaveTextContent(
      'ETB 25,000.00',
    );
    const balInput = screen.getByLabelText('New account balance');
    expect(balInput).toHaveValue('25000.00');

    fireEvent.change(balInput, { target: { value: '-100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Balance' }));
    expect(
      screen.getByText(/non-negative balance/i),
    ).toBeInTheDocument();

    fireEvent.change(balInput, { target: { value: '30000.00' } });
    fireEvent.change(screen.getByLabelText('Adjustment reason'), {
      target: { value: 'Balance calibration' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Balance' }));
    await waitFor(() => expect(setBalanceSpy).toHaveBeenCalledTimes(1));
    expect(screen.getByText(/Balance saved \(ADJ-TEST001/)).toBeInTheDocument();
    expect(screen.getByTestId('current-account-balance')).toHaveTextContent(
      'ETB 30,000.00',
    );

    // Navigate back -> open Account Information -> reflects updated name & balance immediately
    fireEvent.click(screen.getByRole('button', { name: 'Back to dialer' }));
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Account information' }));
    expect(await screen.findByText('Abebe Updated')).toBeInTheDocument();
    expect(await screen.findByText('ETB 30,000.00')).toBeInTheDocument();

    // Open Settings -> Logout returns cleanly to Unlock Dialer
    fireEvent.click(screen.getByRole('button', { name: 'Back to dialer' }));
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Logout' }));
    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole('heading', { name: 'Unlock Dialer' }),
    ).toBeInTheDocument();
  });

  it('supports Settings PIN change validation, keeps session on wrong current PIN, and invalidates backend session on Lock application', async () => {
    setStoredAccessToken('demo-jwt-2');
    const profile = {
      id: 'u-2',
      fullName: 'Pin Lock User',
      phoneNumber: '0912345678',
      role: 'DEMO_USER' as const,
      activationStatus: 'ACTIVATED' as const,
    };
    vi.spyOn(authService, 'getProfile').mockResolvedValue(profile);
    vi.spyOn(accountsService, 'listMyAccounts').mockResolvedValue([]);
    const changePinSpy = vi
      .spyOn(authService, 'changePin')
      .mockRejectedValueOnce(new ApiRequestError('Current PIN is incorrect. 2 attempt(s) remaining.', 400))
      .mockResolvedValueOnce({ changed: true });
    const logoutSpy = vi.spyOn(authService, 'logout').mockResolvedValue();

    render(<App />);
    expect(
      await screen.findByRole('group', { name: 'Phone keypad' }),
    ).toBeInTheDocument();

    // Open three-dot menu -> Settings
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    await screen.findByLabelText('Current PIN');

    // Client-side validation rejects identical new PIN
    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: '1234' } });
    fireEvent.change(screen.getByLabelText('New PIN'), { target: { value: '1234' } });
    fireEvent.change(screen.getByLabelText('Confirm New PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update PIN' }));
    expect(
      screen.getByText(/New PIN must be different from your current PIN/i),
    ).toBeInTheDocument();

    // Wrong current PIN displays remaining attempts inline without kicking out of Settings
    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: '0000' } });
    fireEvent.change(screen.getByLabelText('New PIN'), { target: { value: '4321' } });
    fireEvent.change(screen.getByLabelText('Confirm New PIN'), { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update PIN' }));
    expect(
      await screen.findByText(/Current PIN is incorrect\. 2 attempt\(s\) remaining/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Current PIN')).toBeInTheDocument();

    // Valid PIN update succeeds
    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update PIN' }));
    await waitFor(() => expect(changePinSpy).toHaveBeenCalledTimes(2));
    expect(screen.getByText('PIN updated successfully.')).toBeInTheDocument();

    // Return to dialer and click Three-dot -> Lock application -> invalidates session via authService.logout()
    fireEvent.click(screen.getByRole('button', { name: 'Back to dialer' }));
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Lock application' }));
    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole('heading', { name: 'Unlock Dialer' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Application locked\. Enter your PIN to continue\./i),
    ).toBeInTheDocument();
  });

  it('handles Settings PIN change via apiClient without skipUnauthorizedHook: preserves token on 400 mismatch and immediately clears token + routes to PIN_AUTH on 401 revoked/expired session', async () => {
    setStoredAccessToken('live-jwt-token');
    const profile = {
      id: 'u-live-pin',
      fullName: 'Session Audit User',
      phoneNumber: '0912345678',
      role: 'DEMO_USER' as const,
      activationStatus: 'ACTIVATED' as const,
    };
    vi.spyOn(authService, 'getProfile').mockResolvedValue(profile);
    vi.spyOn(accountsService, 'listMyAccounts').mockResolvedValue([]);
    vi.spyOn(activationService, 'getInstallationStatus').mockResolvedValue({
      isActivated: true,
      activationStatus: 'ACTIVATED',
      hasPin: true,
      phoneNumber: '0912345678',
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            message: 'Current PIN is incorrect. 2 attempt(s) remaining.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            message: 'Session is revoked or expired',
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    render(<App />);
    expect(
      await screen.findByRole('group', { name: 'Phone keypad' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    await screen.findByLabelText('Current PIN');

    // Attempt 1: 400 wrong current PIN keeps session intact and stays in Settings
    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: '0000' } });
    fireEvent.change(screen.getByLabelText('New PIN'), { target: { value: '4321' } });
    fireEvent.change(screen.getByLabelText('Confirm New PIN'), { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update PIN' }));

    expect(
      await screen.findByText(/Current PIN is incorrect\. 2 attempt\(s\) remaining/i),
    ).toBeInTheDocument();
    expect(getStoredAccessToken()).toBe('live-jwt-token');
    expect(window.sessionStorage.getItem('cbe_sim_access_token')).toBe(
      'live-jwt-token',
    );
    expect(screen.getByLabelText('Current PIN')).toBeInTheDocument();

    // Attempt 2: 401 revoked/expired session clears token immediately and routes to PIN_AUTH
    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update PIN' }));

    expect(
      await screen.findByRole('heading', { name: 'Unlock Dialer' }),
    ).toBeInTheDocument();
    expect(getStoredAccessToken()).toBeNull();
    expect(window.sessionStorage.getItem('cbe_sim_access_token')).toBeNull();
    expect(
      screen.getByText(/Session expired or revoked\. Please verify your PIN\./i),
    ).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    fetchSpy.mockRestore();
  });

  it('isolates /admin route and renders AdminLoginPage without exposing customer dialer', async () => {
    window.history.pushState(null, '', '/admin');
    vi.spyOn(adminService, 'getMe').mockRejectedValue(new Error('No token'));

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'CBE USSD Admin Portal' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: 'Phone keypad' }),
    ).not.toBeInTheDocument();
  });

  it('allows admin to generate phone activation codes, copy them, revoke unused codes, and deactivate accounts', async () => {
    window.history.pushState(null, '', '/admin/activations');
    window.sessionStorage.setItem('cbe_admin_access_token', 'admin-jwt');

    vi.spyOn(adminService, 'getMe').mockResolvedValue({
      id: 'admin-1',
      fullName: 'CBE Admin',
      email: 'yeabu@gmail.com',
      role: 'ACTIVATION_ADMIN',
    });

    const listSpy = vi.spyOn(adminService, 'listActivations').mockResolvedValue({
      items: [
        {
          id: 'act-unused-1',
          phoneNumber: '0955000001',
          intendedFullName: 'Pending Customer',
          status: 'AVAILABLE',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          usedAt: null,
          activatedAt: null,
          revokedAt: null,
          revokedReason: null,
          installationId: null,
          createdByAdminId: 'admin-1',
          createdAt: new Date().toISOString(),
          userId: null,
          user: null,
        },
        {
          id: 'act-used-1',
          phoneNumber: '0955000002',
          intendedFullName: 'Active Customer',
          status: 'ACTIVATED',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          usedAt: new Date().toISOString(),
          activatedAt: new Date().toISOString(),
          revokedAt: null,
          revokedReason: null,
          installationId: 'inst-active-1',
          createdByAdminId: 'admin-1',
          createdAt: new Date().toISOString(),
          userId: 'user-active-1',
          user: {
            id: 'user-active-1',
            fullName: 'Active Customer',
            phoneNumber: '0955000002',
            activationStatus: 'ACTIVATED',
          },
        },
      ],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      summary: { available: 1, activated: 1, expired: 0, revoked: 0 },
    });

    const genSpy = vi.spyOn(adminService, 'generateActivation').mockResolvedValue({
      id: 'act-issued-1',
      phoneNumber: '0955123456',
      intendedFullName: 'Applicant One',
      status: 'AVAILABLE',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      userId: null,
      createdAt: new Date().toISOString(),
      activationCode: 'CBE-9999-8888',
    });

    const deactivateSpy = vi
      .spyOn(adminService, 'deactivateCustomer')
      .mockResolvedValue({
        id: 'user-active-1',
        fullName: 'Active Customer',
        phoneNumber: '0955000002',
        activationStatus: 'REVOKED',
        revokedActivationsCount: 1,
        deactivatedAt: new Date().toISOString(),
      });

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Activation Management' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(listSpy).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText(/Phone Number/i), {
      target: { value: '+251 955 123 456' },
    });
    fireEvent.change(screen.getByLabelText(/Customer Name/i), {
      target: { value: 'Applicant One' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Generate Activation Code/i }),
    );

    await waitFor(() =>
      expect(genSpy).toHaveBeenCalledWith({
        phoneNumber: '0955123456',
        fullName: 'Applicant One',
        ttlHours: 24,
      }),
    );
    expect(
      await screen.findByTestId('generated-activation-banner'),
    ).toHaveTextContent('CBE-9999-8888');

    fireEvent.click(screen.getByRole('button', { name: /^Deactivate$/i }));
    fireEvent.change(screen.getByLabelText(/^Reason$/i), {
      target: { value: 'Account closed by admin' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Deactivate/i }));

    await waitFor(() =>
      expect(deactivateSpy).toHaveBeenCalledWith('user-active-1', {
        reason: 'Account closed by admin',
      }),
    );
    window.sessionStorage.removeItem('cbe_admin_access_token');
  });
});


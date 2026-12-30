import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { accountsService } from '@/services/accountsService';
import { adminService } from '@/services/adminService';
import {
  ApiRequestError,
  getStoredAccessToken,
  setStoredAccessToken,
} from '@/services/apiClient';
import { authService } from '@/services/authService';

describe('Customer Login, Persistent Session, Settings Ledger & Admin Isolation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.pushState(null, '', '/');
  });

  function makeSignedJwt(sub = 'u-1', expOffsetSec = 86400) {
    const b64url = (obj: Record<string, unknown>) =>
      btoa(JSON.stringify(obj))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
      sub,
      sid: 'sess-1',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + expOffsetSec,
    })}.testsig`;
  }

  it('renders clean Email/Password Login Screen with show/hide toggle and inline validation when unauthenticated', async () => {
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Phone' }),
    ).toBeInTheDocument();
    const emailInput = screen.getByLabelText(/Email Address/i);
    const passwordInput = screen.getByLabelText(/^Password$/i);
    const toggleBtn = screen.getByRole('button', { name: /Show password/i });
    const loginBtn = screen.getByRole('button', { name: /^Login$/i });

    expect(emailInput).toBeInTheDocument();
    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(loginBtn).toBeInTheDocument();
    expect(screen.queryByLabelText(/Activation Code/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Phone Number/i)).not.toBeInTheDocument();

    // Toggle show/hide password
    fireEvent.click(toggleBtn);
    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: /Hide password/i })).toBeInTheDocument();

    // Empty email validation
    fireEvent.click(loginBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter your email address.',
    );

    // Invalid email validation
    fireEvent.change(emailInput, { target: { value: 'invalid-email' } });
    fireEvent.click(loginBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a valid email address.',
    );

    // Empty password validation
    fireEvent.change(emailInput, { target: { value: 'professor@gmail.com' } });
    fireEvent.click(loginBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter your password.',
    );
  });

  it('distinguishes invalid credentials from connection failures and signs in directly to Dialer', async () => {
    const token = makeSignedJwt('u-shared');
    const sharedUser = {
      id: 'u-shared',
      fullName: 'Demo User',
      phoneNumber: '0911000999',
      email: 'professor@gmail.com',
      role: 'DEMO_USER' as const,
      activationStatus: 'ACTIVATED' as const,
    };

    const loginSpy = vi
      .spyOn(authService, 'login')
      .mockRejectedValueOnce(
        new ApiRequestError('Invalid email or password. Please try again.', 401),
      )
      .mockRejectedValueOnce(new ApiRequestError('Server unreachable', 0))
      .mockImplementationOnce(async () => {
        setStoredAccessToken(token);
        return {
          accessToken: token,
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          user: sharedUser,
        };
      });
    vi.spyOn(authService, 'getProfile').mockResolvedValue(sharedUser);

    render(<App />);
    await screen.findByRole('heading', { name: 'Phone' });

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'professor@gmail.com' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'wrong-pass' },
    });

    // Invalid credentials error (401)
    fireEvent.click(screen.getByRole('button', { name: /^Login$/i }));
    const credAlert = await screen.findByRole('alert');
    expect(credAlert).toHaveAttribute('data-error-kind', 'validation');
    expect(credAlert).toHaveTextContent(
      'Invalid email or password. Please try again.',
    );

    // Backend unavailable / network error (0)
    fireEvent.click(screen.getByRole('button', { name: /^Login$/i }));
    const connAlert = await screen.findByRole('alert');
    expect(connAlert).toHaveAttribute('data-error-kind', 'connection');
    expect(connAlert).toHaveTextContent(
      'Unable to connect. Please check your internet connection and try again.',
    );

    // Valid credentials -> saves token + user profile and opens Dialer immediately
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'USSD123.321' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Login$/i }));

    await waitFor(() =>
      expect(loginSpy).toHaveBeenLastCalledWith({
        email: 'professor@gmail.com',
        password: 'USSD123.321',
      }),
    );
    expect(
      await screen.findByRole('group', { name: 'Phone keypad' }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem('cbe_sim_access_token')).toBe(token);
  });

  it('restores persistent session automatically across relaunch even offline and returns to Login on logout', async () => {
    const token = makeSignedJwt('u-persist');
    window.localStorage.setItem('cbe_sim_access_token', token);
    window.localStorage.setItem(
      'cbe_sim_cached_user',
      JSON.stringify({
        id: 'u-persist',
        fullName: 'Demo User',
        phoneNumber: '0911000999',
        email: 'professor@gmail.com',
        role: 'DEMO_USER',
        activationStatus: 'ACTIVATED',
      }),
    );

    const profileSpy = vi
      .spyOn(authService, 'getProfile')
      .mockRejectedValueOnce(new ApiRequestError('Offline', 0));
    const logoutSpy = vi.spyOn(authService, 'logout').mockResolvedValue();

    render(<App />);

    // Opens immediately offline without asking for credentials again
    expect(
      await screen.findByRole('group', { name: 'Phone keypad' }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Email Address/i)).not.toBeInTheDocument();
    await waitFor(() => expect(profileSpy).toHaveBeenCalledTimes(1));

    // Three-dot menu -> Logout clears persisted credentials and returns to Login screen
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Logout' }));
    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByLabelText(/Email Address/i)).toBeInTheDocument();
    expect(window.localStorage.getItem('cbe_sim_access_token')).toBeNull();
    expect(window.localStorage.getItem('cbe_sim_cached_user')).toBeNull();
  });

  it('edits owner name & target balance in Settings with Cancel/Save, updates Account Info, and logs out to Login Screen', async () => {
    setStoredAccessToken('demo-jwt');
    let currentProfile = {
      id: 'u-1',
      fullName: 'Abebe Kebede',
      phoneNumber: '0912345678',
      email: 'professor@gmail.com',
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

    expect(
      await screen.findByRole('group', { name: 'Phone keypad' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();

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

    // Setting 2: Display current balance, reject negative/unchanged, Save target balance
    expect(await screen.findByTestId('current-account-balance')).toHaveTextContent(
      'ETB 25,000.00',
    );
    const balInput = screen.getByLabelText('New account balance');
    expect(balInput).toHaveValue('25000.00');

    fireEvent.change(balInput, { target: { value: '-100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Balance' }));
    expect(screen.getByText(/non-negative balance/i)).toBeInTheDocument();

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

    // Navigate back -> open Account Information -> reflects updated name & balance
    fireEvent.click(screen.getByRole('button', { name: 'Back to dialer' }));
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Account information' }));
    expect(await screen.findByText('Abebe Updated')).toBeInTheDocument();
    expect(await screen.findByText('ETB 30,000.00')).toBeInTheDocument();

    // Open Settings -> Logout returns cleanly to Login screen
    fireEvent.click(screen.getByRole('button', { name: 'Back to dialer' }));
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Logout' }));
    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByLabelText(/Email Address/i)).toBeInTheDocument();
  });

  it('handles Settings PIN change validation, keeps session on wrong PIN, and clears session + routes to Login on 401', async () => {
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

    // Client-side validation rejects identical new PIN
    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: '1234' } });
    fireEvent.change(screen.getByLabelText('New PIN'), { target: { value: '1234' } });
    fireEvent.change(screen.getByLabelText('Confirm New PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update PIN' }));
    expect(
      screen.getByText(/New PIN must be different from your current PIN/i),
    ).toBeInTheDocument();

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

    // Attempt 2: 401 revoked/expired session clears token immediately and routes to Login
    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update PIN' }));

    expect(await screen.findByLabelText(/Email Address/i)).toBeInTheDocument();
    expect(getStoredAccessToken()).toBeNull();
    expect(window.sessionStorage.getItem('cbe_sim_access_token')).toBeNull();
    expect(
      screen.getByText(/Session expired or revoked\. Please sign in again\./i),
    ).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    fetchSpy.mockRestore();
  });

  it('isolates /admin route and renders AdminDashboard without Activation Management nav', async () => {
    window.history.pushState(null, '', '/admin');
    vi.spyOn(adminService, 'getMe').mockRejectedValue(new Error('No token'));

    const { unmount } = render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'CBE USSD Admin Portal' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: 'Phone keypad' }),
    ).not.toBeInTheDocument();
    unmount();

    // Authenticated AdminDashboard renders Overview without Activation Management
    window.sessionStorage.setItem('cbe_admin_access_token', 'admin-jwt');
    vi.spyOn(adminService, 'getMe').mockResolvedValue({
      id: 'admin-1',
      fullName: 'CBE Admin',
      email: 'admin@cbe-ussd.local',
      role: 'ACTIVATION_ADMIN',
    });
    vi.spyOn(adminService, 'getDashboard').mockResolvedValue({
      isSimulatedData: true,
      metrics: {
        totalCustomers: 3,
        activeCustomers: 3,
        inactiveCustomers: 0,
        totalAccounts: 3,
        totalSuccessfulTransfers: 0,
        totalTransferValue: '0.00',
        currency: 'ETB',
      },
      recentTransactions: [],
      recentMessages: [],
    });

    render(<App />);
    expect(
      await screen.findByRole('heading', { name: 'Dashboard' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Activation Management/i }),
    ).not.toBeInTheDocument();
    window.sessionStorage.removeItem('cbe_admin_access_token');
  });
});

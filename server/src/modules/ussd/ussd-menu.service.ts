import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  PendingTransferStatus,
  UssdSession,
  UssdSessionStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { AuthenticationService } from '../authentication/authentication.service';
import { BeneficiariesService } from '../beneficiaries/beneficiaries.service';
import {
  formatDecimalMoney,
  TransactionsService,
} from '../transactions/transactions.service';
import { UsersService } from '../users/users.service';
import {
  BENEFICIARY_MENU_OPTIONS,
  formatAccountOptionLabel,
  formatAccountTypeLabel,
  formatEtbAmount,
  formatFeeShort,
  formatPromptAmount,
  INITIAL_MENU_OPTIONS,
  MAIN_MENU_OPTIONS,
  MY_ACCOUNT_OPTIONS,
  OTHER_SERVICES_OPTIONS,
} from './ussd-menu.config';
import {
  UssdDraftData,
  UssdMenuOption,
  UssdScreenPayload,
  UssdStateId,
} from './ussd.types';

export interface MenuStepOutcome {
  nextStateId: UssdStateId;
  history: UssdStateId[];
  draftData: UssdDraftData;
  isPinVerified: boolean;
  status: UssdSessionStatus;
  screen: UssdScreenPayload;
}

function toSpaceAccountLabel(label?: string): string {
  return (label ?? '').replace(/-(\d{4})$/, ' $1');
}

function formatTransferPartyLine(params: {
  name?: string;
  accountLabel?: string;
  accountNumber?: string;
  hasAccountType?: boolean;
  useSpaceSeparator?: boolean;
}): string {
  const displayName = (params.name ?? '').trim();
  const rawLabel = params.accountLabel ?? '';
  const formattedLabel = params.useSpaceSeparator
    ? toSpaceAccountLabel(rawLabel)
    : rawLabel;

  if (formattedLabel) {
    return `${displayName || 'Customer'} ETB ${formattedLabel}`;
  }

  const acctNum = params.accountNumber ?? '';
  if (displayName && displayName !== 'Account') {
    return `${displayName} ${acctNum}`.trim();
  }
  return `Account ${acctNum}`.trim();
}

@Injectable()
export class UssdMenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authenticationService: AuthenticationService,
    private readonly accountsService: AccountsService,
    private readonly transactionsService: TransactionsService,
    private readonly beneficiariesService: BeneficiariesService,
    private readonly usersService: UsersService,
  ) {}

  private parseHistory(raw: unknown): UssdStateId[] {
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter((item): item is UssdStateId => typeof item === 'string');
  }

  private parseDraft(raw: unknown): UssdDraftData {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return {};
    }
    return raw as UssdDraftData;
  }

  private extractErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'string') {
        return response;
      }
      if (
        typeof response === 'object' &&
        response !== null &&
        'message' in response
      ) {
        const msg = (response as { message: string | string[] }).message;
        return Array.isArray(msg) ? msg.join('; ') : msg;
      }
    }
    return fallback;
  }

  private async invalidatePendingIfAny(
    draftData: UssdDraftData,
    userId: string,
  ): Promise<UssdDraftData> {
    if (draftData.pendingTransferId) {
      await this.transactionsService.cancelPendingTransfer(
        draftData.pendingTransferId,
        userId,
      );
    }
    return {
      ...draftData,
      pendingTransferId: undefined,
      pendingIdempotencyKey: undefined,
    };
  }

  async renderScreen(
    stateId: UssdStateId,
    userId: string,
    isPinVerified: boolean,
    draftData: UssdDraftData,
    errorMessage?: string,
  ): Promise<UssdScreenPayload> {
    if (stateId !== 'INITIAL_MENU' && stateId !== 'PIN_INPUT' && !isPinVerified) {
      throw new ForbiddenException('USSD PIN verification required');
    }

    switch (stateId) {
      case 'INITIAL_MENU':
        return {
          type: 'MENU',
          title: 'CBE Mobile Banking',
          message: 'Welcome to CBE Mobile Banking',
          options: [...INITIAL_MENU_OPTIONS],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };

      case 'PIN_INPUT':
        return {
          type: 'INPUT',
          title: 'CBE Mobile Banking',
          message: 'Welcome to CBE Mobile Banking.\nPlease enter your PIN to login:',
          inputType: 'PIN',
          maxLength: 4,
          ...(errorMessage ? { errorMessage } : {}),
        };

      case 'MAIN_MENU':
        return {
          type: 'MENU',
          title: 'CBE Mobile Banking',
          message: '',
          options: [...MAIN_MENU_OPTIONS],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };

      case 'MY_ACCOUNT':
        return {
          type: 'MENU',
          title: 'My Account',
          message: 'My Account',
          options: [...MY_ACCOUNT_OPTIONS],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };

      case 'ACCOUNT_SELECTION': {
        const accounts = await this.accountsService.listActiveUserAccounts(userId);
        if (accounts.length === 0) {
          return {
            type: 'MESSAGE',
            title: 'Select Account',
            message: 'No active accounts found for your profile.',
            options: [{ key: '0', label: 'Back' }],
            inputType: 'NUMERIC',
            maxLength: 2,
            ...(errorMessage ? { errorMessage } : {}),
          };
        }

        const options: UssdMenuOption[] = accounts.map((acc, idx) => ({
          key: String(idx + 1),
          label: formatAccountOptionLabel(acc.accountNumber, acc.accountType),
        }));
        options.push({ key: String(accounts.length + 1), label: 'Back' });

        return {
          type: 'MENU',
          title: 'Select Account',
          message: 'Select Account',
          options,
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'BALANCE_RESULT': {
        if (!draftData.selectedAccountId) {
          return this.renderScreen(
            'ACCOUNT_SELECTION',
            userId,
            isPinVerified,
            draftData,
            'Please select an account.',
          );
        }
        const account = await this.accountsService.getAccountForUser(
          draftData.selectedAccountId,
          userId,
        );
        const balanceFormatted = formatEtbAmount(
          account.balance.toFixed(2),
          account.currency,
        );
        return {
          type: 'MESSAGE',
          title: 'Account Balance',
          message: [
            'Account Balance',
            '',
            `Account: ${account.accountNumber}`,
            `Account Type: ${formatAccountTypeLabel(account.accountType)}`,
            `Available Balance: ${balanceFormatted}`,
          ].join('\n'),
          options: [{ key: '0', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'MINI_STATEMENT': {
        if (!draftData.selectedAccountId) {
          return this.renderScreen(
            'ACCOUNT_SELECTION',
            userId,
            isPinVerified,
            draftData,
            'Please select an account.',
          );
        }
        const statement =
          await this.transactionsService.getMiniStatementForAccount(
            draftData.selectedAccountId,
            userId,
            5,
          );

        const bodyLines =
          statement.entries.length === 0
            ? ['No recent transactions found.']
            : statement.entries.map((entry, idx) => {
                const label = entry.direction === 'CREDIT' ? 'Credit' : 'Debit';
                const prep = entry.direction === 'CREDIT' ? 'From' : 'To';
                return [
                  `${idx + 1}. ${label} ${formatEtbAmount(
                    entry.amount,
                    entry.currency,
                  )}`,
                  `   ${prep} ${entry.counterpartyName}`,
                  `   Ref: ${entry.referenceNumber}`,
                ].join('\n');
              });

        return {
          type: 'MESSAGE',
          title: 'Mini Statement',
          message: [
            'Mini Statement',
            '',
            `Account: ${statement.accountNumber}`,
            '',
            ...bodyLines,
          ].join('\n'),
          options: [{ key: '0', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'ACCOUNT_DETAILS': {
        if (!draftData.selectedAccountId) {
          return this.renderScreen(
            'ACCOUNT_SELECTION',
            userId,
            isPinVerified,
            draftData,
            'Please select an account.',
          );
        }
        const [profile, account] = await Promise.all([
          this.usersService.getMe(userId),
          this.accountsService.getAccountForUser(
            draftData.selectedAccountId,
            userId,
          ),
        ]);

        const balanceFormatted = formatEtbAmount(
          account.balance.toFixed(2),
          account.currency,
        );

        return {
          type: 'MESSAGE',
          title: 'Account Information',
          message: [
            'Account Information',
            '',
            `Name: ${profile.fullName}`,
            `Account: ${account.accountNumber}`,
            `Type: ${formatAccountTypeLabel(account.accountType)}`,
            `Status: ${account.isActive ? 'Active' : 'Inactive'}`,
            `Available Balance: ${balanceFormatted}`,
          ].join('\n'),
          options: [{ key: '0', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'BENEFICIARY_MENU':
        return {
          type: 'MENU',
          title: 'Beneficiary',
          message: 'Beneficiary',
          options: [...BENEFICIARY_MENU_OPTIONS],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };

      case 'BENEFICIARY_LIST': {
        const beneficiaries = await this.beneficiariesService.listForUser(userId);
        if (beneficiaries.length === 0) {
          return {
            type: 'MESSAGE',
            title: 'Beneficiaries',
            message: 'No beneficiaries found.',
            options: [{ key: '0', label: 'Back' }],
            inputType: 'NUMERIC',
            maxLength: 2,
            ...(errorMessage ? { errorMessage } : {}),
          };
        }

        const options: UssdMenuOption[] = beneficiaries.map((b, idx) => ({
          key: String(idx + 1),
          label: b.fullName,
        }));
        options.push({ key: String(beneficiaries.length + 1), label: 'Back' });

        return {
          type: 'MENU',
          title: 'Beneficiaries',
          message: 'Beneficiaries',
          options,
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'BENEFICIARY_DETAILS': {
        if (!draftData.selectedBeneficiaryId) {
          return this.renderScreen(
            'BENEFICIARY_LIST',
            userId,
            isPinVerified,
            draftData,
            'Please select a beneficiary.',
          );
        }
        const beneficiary = await this.beneficiariesService.getForUser(
          draftData.selectedBeneficiaryId,
          userId,
        );
        return {
          type: 'MESSAGE',
          title: 'Beneficiary Details',
          message: [
            'Beneficiary Details',
            '',
            `Name: ${beneficiary.fullName}`,
            `Account: ${beneficiary.accountNumber}`,
          ].join('\n'),
          options: [{ key: '0', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'OTHER_SERVICES':
        return {
          type: 'MENU',
          title: 'Other Services',
          message: 'Other Services',
          options: [...OTHER_SERVICES_OPTIONS],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };

      case 'OTHER_SERVICE_INFO': {
        const isHelp = draftData.otherServiceTopic === 'HELP';
        const title = isHelp ? 'Help' : 'CBE Birr';
        const text = isHelp
          ? 'Help\n\nDial *889# to navigate CBE Mobile Banking menus. Tap Cancel to end the session at any time.'
          : 'CBE Birr\n\nThis service is currently unavailable.';
        return {
          type: 'MESSAGE',
          title,
          message: text,
          options: [{ key: '1', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'SERVICE_PLACEHOLDER': {
        const label = draftData.placeholderTitle ?? 'Service';
        return {
          type: 'MESSAGE',
          title: label,
          message: `${label}\n\nThis service is currently unavailable.`,
          options: [{ key: '1', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'TRANSFER_SOURCE_ACCOUNT': {
        const accounts = await this.accountsService.listActiveUserAccounts(userId);
        if (accounts.length === 0) {
          return {
            type: 'MESSAGE',
            title: 'Transfer to CBE Account',
            message: 'No active source accounts available.',
            options: [{ key: '0', label: 'Back' }],
            inputType: 'NUMERIC',
            maxLength: 2,
            ...(errorMessage ? { errorMessage } : {}),
          };
        }

        const options: UssdMenuOption[] = accounts.map((acc, idx) => ({
          key: String(idx + 1),
          label: formatAccountOptionLabel(acc.accountNumber, acc.accountType),
        }));
        options.push({ key: String(accounts.length + 1), label: 'Back' });

        return {
          type: 'MENU',
          title: 'Transfer from CBE Account',
          message: 'Transfer from CBE Account',
          options,
          inputType: 'NUMERIC',
          maxLength: 2,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'TRANSFER_RECIPIENT_INPUT':
        return {
          type: 'INPUT',
          title: 'Transfer to CBE Account',
          message: 'Please enter Phone OR account you want to transfer',
          inputType: 'TEXT',
          maxLength: 20,
          ...(errorMessage ? { errorMessage } : {}),
        };

      case 'TRANSFER_RECIPIENT_NAME_INPUT':
        return {
          type: 'INPUT',
          title: 'Recipient Full Name',
          message: [
            'Enter recipient full name:',
            `Account: ${draftData.transferRecipientAccountNumber ?? ''}`,
          ].join('\n'),
          inputType: 'TEXT',
          maxLength: 80,
          ...(errorMessage ? { errorMessage } : {}),
        };

      case 'TRANSFER_AMOUNT_INPUT': {
        const hasAccountType = Boolean(
          draftData.transferRecipientHasAccountType ??
            draftData.transferDestinationType === 'REGISTERED',
        );
        const recipientLine = formatTransferPartyLine({
          name: draftData.transferRecipientName,
          accountLabel: draftData.transferRecipientAccountLabel,
          accountNumber: draftData.transferRecipientAccountNumber,
          hasAccountType,
          useSpaceSeparator: false,
        });
        return {
          type: 'INPUT',
          title: 'Enter Amount',
          message: [
            `${draftData.transferSourceOwnerName ?? 'Customer'} ETB ${draftData.transferSourceAccountLabel ?? ''} to`,
            recipientLine,
            'Enter Amount',
          ].join('\n'),
          inputType: 'DECIMAL',
          maxLength: 16,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'TRANSFER_REASON_INPUT': {
        const hasAccountType = Boolean(
          draftData.transferRecipientHasAccountType ??
            draftData.transferDestinationType === 'REGISTERED',
        );
        const recipientLine = formatTransferPartyLine({
          name: draftData.transferRecipientName,
          accountLabel: draftData.transferRecipientAccountLabel,
          accountNumber: draftData.transferRecipientAccountNumber,
          hasAccountType,
          useSpaceSeparator: true,
        });
        return {
          type: 'INPUT',
          title: 'Enter Reason',
          message: [
            `${draftData.transferSourceOwnerName ?? 'Customer'} ETB ${toSpaceAccountLabel(draftData.transferSourceAccountLabel)} to`,
            recipientLine,
            `Amount:${formatPromptAmount(draftData.transferAmount ?? '0')}`,
            'Enter Reason',
          ].join('\n'),
          inputType: 'TEXT',
          maxLength: 100,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'TRANSFER_PIN_INPUT': {
        let amountPlain = formatPromptAmount(draftData.transferAmount ?? '0');
        let reasonText = draftData.transferReason ?? '';

        if (draftData.pendingTransferId) {
          const pending = await this.prisma.pendingTransfer.findUnique({
            where: { id: draftData.pendingTransferId },
            select: {
              userId: true,
              amount: true,
              reason: true,
            },
          });
          if (pending && pending.userId === userId) {
            amountPlain = formatPromptAmount(pending.amount.toFixed(2));
            reasonText = pending.reason;
          }
        }

        const hasAccountType = Boolean(
          draftData.transferRecipientHasAccountType ??
            draftData.transferDestinationType === 'REGISTERED',
        );
        const recipientLine = formatTransferPartyLine({
          name: draftData.transferRecipientName,
          accountLabel: draftData.transferRecipientAccountLabel,
          accountNumber: draftData.transferRecipientAccountNumber,
          hasAccountType,
          useSpaceSeparator: true,
        });

        return {
          type: 'INPUT',
          title: 'Enter PIN to pay',
          message: [
            `${draftData.transferSourceOwnerName ?? 'Customer'} ETB ${toSpaceAccountLabel(draftData.transferSourceAccountLabel)} to`,
            recipientLine,
            `Amount:${amountPlain}`,
            `Remark:${reasonText}`,
            '',
            'Enter PIN to pay',
          ].join('\n'),
          inputType: 'PIN',
          maxLength: 4,
          ...(errorMessage ? { errorMessage } : {}),
        };
      }

      case 'TRANSFER_SUCCESS': {
        const receipt = draftData.lastTransferReceipt;
        if (!receipt) {
          return this.renderScreen('MAIN_MENU', userId, isPinVerified, {});
        }
        const completedText = [
          `Completed ETB${receipt.amountDecimal} transfer From ${receipt.sourceOwnerName} to ${receipt.recipientName}-${receipt.recipientAccountNumber.slice(-4)}. To ${receipt.reason} on ${receipt.dateText} ${receipt.referenceNumber} Service Charge ${formatFeeShort(receipt.serviceChargeDecimal)}`,
          `VAT(15%)${formatFeeShort(receipt.vatDecimal)}`,
        ].join('\n');

        return {
          type: 'MESSAGE',
          title: 'Transfer Completed',
          message: completedText,
          options: [{ key: '1', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
        };
      }

      case 'TRANSFER_FAILED':
        return {
          type: 'MESSAGE',
          title: 'Transfer Failed',
          message: [
            'Transfer Failed',
            '',
            draftData.lastTransferError ?? 'Unable to complete transfer.',
          ].join('\n'),
          options: [{ key: '0', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
        };

      case 'TRANSFER_CANCELLED':
        return {
          type: 'MESSAGE',
          title: 'Transfer Cancelled',
          message: 'Transfer cancelled. No funds were debited.',
          options: [{ key: '0', label: 'Back' }],
          inputType: 'NUMERIC',
          maxLength: 2,
        };
    }
  }

  private async goBack(
    session: UssdSession,
    history: UssdStateId[],
    draftData: UssdDraftData,
    isPinVerified: boolean,
  ): Promise<MenuStepOutcome> {
    const cleanDraft = await this.invalidatePendingIfAny(draftData, session.userId);
    const previousState = history[history.length - 1];
    if (!previousState) {
      return {
        nextStateId: session.currentStateId as UssdStateId,
        history: [],
        draftData: cleanDraft,
        isPinVerified,
        status: UssdSessionStatus.COMPLETED,
        screen: {
          type: 'END',
          title: 'CBE Mobile Banking',
          message: 'Thank you for using CBE Mobile Banking.',
          inputType: 'NONE',
        },
      };
    }

    const nextHistory = history.slice(0, -1);
    const screen = await this.renderScreen(
      previousState,
      session.userId,
      isPinVerified,
      cleanDraft,
    );

    return {
      nextStateId: previousState,
      history: nextHistory,
      draftData: cleanDraft,
      isPinVerified,
      status: UssdSessionStatus.ACTIVE,
      screen,
    };
  }

  private async transitionTo(
    session: UssdSession,
    nextStateId: UssdStateId,
    history: UssdStateId[],
    draftData: UssdDraftData,
    isPinVerified: boolean,
  ): Promise<MenuStepOutcome> {
    const current = session.currentStateId as UssdStateId;
    const nextHistory =
      nextStateId !== current ? [...history, current] : history;

    const screen = await this.renderScreen(
      nextStateId,
      session.userId,
      isPinVerified,
      draftData,
    );

    return {
      nextStateId,
      history: nextHistory,
      draftData,
      isPinVerified,
      status: UssdSessionStatus.ACTIVE,
      screen,
    };
  }

  private async stayWithError(
    session: UssdSession,
    history: UssdStateId[],
    draftData: UssdDraftData,
    isPinVerified: boolean,
    errorMessage: string,
  ): Promise<MenuStepOutcome> {
    const current = session.currentStateId as UssdStateId;
    const screen = await this.renderScreen(
      current,
      session.userId,
      isPinVerified,
      draftData,
      errorMessage,
    );

    return {
      nextStateId: current,
      history,
      draftData,
      isPinVerified,
      status: UssdSessionStatus.ACTIVE,
      screen,
    };
  }

  async processInput(
    session: UssdSession,
    rawInput: string,
  ): Promise<MenuStepOutcome> {
    const input = rawInput.trim();
    const current = session.currentStateId as UssdStateId;
    const history = this.parseHistory(session.history);
    const draftData = this.parseDraft(session.draftData);
    const isPinVerified = session.isPinVerified;

    if (current !== 'INITIAL_MENU' && current !== 'PIN_INPUT' && !isPinVerified) {
      throw new ForbiddenException('USSD PIN verification required');
    }

    switch (current) {
      case 'INITIAL_MENU': {
        if (input === '1') {
          return this.transitionTo(
            session,
            'PIN_INPUT',
            history,
            draftData,
            false,
          );
        }
        if (input === '2') {
          return {
            nextStateId: 'INITIAL_MENU',
            history: [],
            draftData,
            isPinVerified: false,
            status: UssdSessionStatus.COMPLETED,
            screen: {
              type: 'END',
              title: 'CBE Mobile Banking',
              message: 'Thank you for using CBE Mobile Banking.',
              inputType: 'NONE',
            },
          };
        }
        return this.stayWithError(
          session,
          history,
          draftData,
          false,
          'Invalid option. Enter 1 to Login or 2 to Exit.',
        );
      }

      case 'PIN_INPUT': {
        if (!/^\d{4}$/.test(input)) {
          return this.stayWithError(
            session,
            history,
            draftData,
            false,
            'Please enter a valid 4-digit Mobile Banking PIN.',
          );
        }

        await this.authenticationService.verifyBankingPinForUser(
          session.userId,
          input,
        );

        const screen = await this.renderScreen(
          'MAIN_MENU',
          session.userId,
          true,
          {},
        );
        return {
          nextStateId: 'MAIN_MENU',
          history: [],
          draftData: {},
          isPinVerified: true,
          status: UssdSessionStatus.ACTIVE,
          screen,
        };
      }

      case 'MAIN_MENU': {
        if (input === '1') {
          return this.transitionTo(
            session,
            'MY_ACCOUNT',
            history,
            draftData,
            true,
          );
        }
        if (input === '2') {
          return this.transitionTo(
            session,
            'TRANSFER_SOURCE_ACCOUNT',
            history,
            {},
            true,
          );
        }
        if (input === '3') {
          return this.transitionTo(
            session,
            'BENEFICIARY_MENU',
            history,
            draftData,
            true,
          );
        }
        if (input === '10') {
          return this.transitionTo(
            session,
            'OTHER_SERVICES',
            history,
            draftData,
            true,
          );
        }

        const placeholderOption = MAIN_MENU_OPTIONS.find(
          (opt) => opt.key === input,
        );
        if (placeholderOption) {
          return this.transitionTo(
            session,
            'SERVICE_PLACEHOLDER',
            history,
            { ...draftData, placeholderTitle: placeholderOption.label },
            true,
          );
        }

        return this.stayWithError(
          session,
          history,
          draftData,
          true,
          'Invalid menu option. Please select 1 to 10.',
        );
      }

      case 'MY_ACCOUNT': {
        if (input === '1') {
          return this.transitionTo(
            session,
            'ACCOUNT_SELECTION',
            history,
            { ...draftData, accountFlow: 'BALANCE_INQUIRY' },
            true,
          );
        }
        if (input === '2') {
          return this.transitionTo(
            session,
            'ACCOUNT_SELECTION',
            history,
            { ...draftData, accountFlow: 'MINI_STATEMENT' },
            true,
          );
        }
        if (input === '3') {
          return this.transitionTo(
            session,
            'ACCOUNT_SELECTION',
            history,
            { ...draftData, accountFlow: 'ACCOUNT_DETAILS' },
            true,
          );
        }
        if (input === '4' || input === '0') {
          return this.goBack(session, history, draftData, true);
        }
        return this.stayWithError(
          session,
          history,
          draftData,
          true,
          'Invalid option. Please choose 1 to 4.',
        );
      }

      case 'ACCOUNT_SELECTION': {
        const accounts = await this.accountsService.listActiveUserAccounts(
          session.userId,
        );
        const backKey = String(accounts.length + 1);

        if (input === '0' || input === backKey) {
          return this.goBack(session, history, draftData, true);
        }

        const idx = Number(input);
        const selected =
          Number.isInteger(idx) && idx >= 1 && idx <= accounts.length
            ? accounts[idx - 1]
            : undefined;

        if (!selected) {
          return this.stayWithError(
            session,
            history,
            draftData,
            true,
            'Invalid selection. Please select an account or Back.',
          );
        }

        const flow = draftData.accountFlow ?? 'BALANCE_INQUIRY';
        const targetState: UssdStateId =
          flow === 'MINI_STATEMENT'
            ? 'MINI_STATEMENT'
            : flow === 'ACCOUNT_DETAILS'
              ? 'ACCOUNT_DETAILS'
              : 'BALANCE_RESULT';

        return this.transitionTo(
          session,
          targetState,
          history,
          { ...draftData, selectedAccountId: selected.id },
          true,
        );
      }

      case 'BALANCE_RESULT':
      case 'MINI_STATEMENT':
      case 'ACCOUNT_DETAILS':
      case 'BENEFICIARY_DETAILS': {
        if (input === '0') {
          return this.goBack(session, history, draftData, true);
        }
        return this.stayWithError(
          session,
          history,
          draftData,
          true,
          'Enter 0 to go Back.',
        );
      }

      case 'OTHER_SERVICE_INFO':
      case 'SERVICE_PLACEHOLDER': {
        if (input === '1' || input === '0') {
          return this.goBack(session, history, draftData, true);
        }
        return this.stayWithError(
          session,
          history,
          draftData,
          true,
          'Enter 1 to go Back.',
        );
      }

      case 'BENEFICIARY_MENU': {
        if (input === '1') {
          return this.transitionTo(
            session,
            'BENEFICIARY_LIST',
            history,
            draftData,
            true,
          );
        }
        if (input === '2' || input === '0') {
          return this.goBack(session, history, draftData, true);
        }
        return this.stayWithError(
          session,
          history,
          draftData,
          true,
          'Invalid option. Enter 1 to View Beneficiaries or 2 for Back.',
        );
      }

      case 'BENEFICIARY_LIST': {
        const beneficiaries = await this.beneficiariesService.listForUser(
          session.userId,
        );
        const backKey = String(beneficiaries.length + 1);

        if (input === '0' || input === backKey) {
          return this.goBack(session, history, draftData, true);
        }

        const idx = Number(input);
        const selected =
          Number.isInteger(idx) && idx >= 1 && idx <= beneficiaries.length
            ? beneficiaries[idx - 1]
            : undefined;

        if (!selected) {
          return this.stayWithError(
            session,
            history,
            draftData,
            true,
            'Invalid selection. Please select a beneficiary or Back.',
          );
        }

        return this.transitionTo(
          session,
          'BENEFICIARY_DETAILS',
          history,
          { ...draftData, selectedBeneficiaryId: selected.id },
          true,
        );
      }

      case 'OTHER_SERVICES': {
        if (input === '1') {
          return this.transitionTo(
            session,
            'OTHER_SERVICE_INFO',
            history,
            { ...draftData, otherServiceTopic: 'CBE_BIRR' },
            true,
          );
        }
        if (input === '2') {
          return this.transitionTo(
            session,
            'OTHER_SERVICE_INFO',
            history,
            { ...draftData, otherServiceTopic: 'HELP' },
            true,
          );
        }
        if (input === '3' || input === '0') {
          return this.goBack(session, history, draftData, true);
        }
        return this.stayWithError(
          session,
          history,
          draftData,
          true,
          'Invalid option. Please choose 1, 2, or 3.',
        );
      }

      // === PHASE 05: TRANSFER TO CBE ACCOUNT ===

      case 'TRANSFER_SOURCE_ACCOUNT': {
        const [profile, accounts] = await Promise.all([
          this.usersService.getMe(session.userId),
          this.accountsService.listActiveUserAccounts(session.userId),
        ]);
        const backKey = String(accounts.length + 1);

        if (input === '0' || input === backKey) {
          return this.goBack(session, history, draftData, true);
        }

        const idx = Number(input);
        const selected =
          Number.isInteger(idx) && idx >= 1 && idx <= accounts.length
            ? accounts[idx - 1]
            : undefined;

        if (!selected) {
          return this.stayWithError(
            session,
            history,
            draftData,
            true,
            'Invalid selection. Select a source account or Back.',
          );
        }

        const nextDraft = await this.invalidatePendingIfAny(
          {
            ...draftData,
            transferSourceAccountId: selected.id,
            transferSourceOwnerName: profile.fullName,
            transferSourceAccountLabel: formatAccountOptionLabel(
              selected.accountNumber,
              selected.accountType,
            ),
          },
          session.userId,
        );

        return this.transitionTo(
          session,
          'TRANSFER_RECIPIENT_INPUT',
          history,
          nextDraft,
          true,
        );
      }

      case 'TRANSFER_RECIPIENT_INPUT': {
        if (input === '0' || input.toLowerCase() === 'back') {
          return this.goBack(session, history, draftData, true);
        }

        try {
          const destination =
            await this.transactionsService.resolveTransferDestination(
              input,
              draftData.transferSourceAccountId,
              session.userId,
            );
          const recipientAccountLabel = destination.accountType
            ? formatAccountOptionLabel(
                destination.accountNumber,
                destination.accountType,
              )
            : `Account-${destination.accountNumber.slice(-4)}`;

          const nextDraft = await this.invalidatePendingIfAny(
            {
              ...draftData,
              transferRecipientAccountNumber: destination.accountNumber,
              transferRecipientAccountLabel: recipientAccountLabel,
              transferRecipientHasAccountType: Boolean(destination.accountType),
              transferDestinationType: destination.destinationType,
              transferRecipientName: undefined,
            },
            session.userId,
          );
          return this.transitionTo(
            session,
            'TRANSFER_RECIPIENT_NAME_INPUT',
            history,
            nextDraft,
            true,
          );
        } catch (error) {
          if (
            error instanceof BadRequestException ||
            error instanceof NotFoundException
          ) {
            return this.stayWithError(
              session,
              history,
              draftData,
              true,
              this.extractErrorMessage(error, 'Recipient account unavailable.'),
            );
          }
          throw error;
        }
      }

      case 'TRANSFER_RECIPIENT_NAME_INPUT': {
        if (input === '0' || input.toLowerCase() === 'back') {
          return this.goBack(session, history, draftData, true);
        }

        if (!draftData.transferRecipientAccountNumber) {
          return this.stayWithError(
            session,
            history,
            draftData,
            true,
            'Recipient account is missing. Please go back and re-enter it.',
          );
        }

        try {
          const enteredName =
            this.transactionsService.validateRecipientNameInput(input);

          const nextDraft = await this.invalidatePendingIfAny(
            {
              ...draftData,
              transferRecipientName: enteredName,
            },
            session.userId,
          );

          // Phase 08: Proceed directly to Enter Amount without verification screen
          return this.transitionTo(
            session,
            'TRANSFER_AMOUNT_INPUT',
            history,
            nextDraft,
            true,
          );
        } catch (error) {
          if (error instanceof BadRequestException) {
            return this.stayWithError(
              session,
              history,
              draftData,
              true,
              this.extractErrorMessage(
                error,
                'Please enter a valid recipient full name.',
              ),
            );
          }
          throw error;
        }
      }

      case 'TRANSFER_AMOUNT_INPUT': {
        if (input.toLowerCase() === 'back') {
          return this.goBack(session, history, draftData, true);
        }

        try {
          const fees = this.transactionsService.validateAmountAndCalculateFees(input);
          if (!draftData.transferSourceAccountId) {
            return this.stayWithError(
              session,
              history,
              draftData,
              true,
              'Source account missing.',
            );
          }
          const sourceAccount = await this.accountsService.getAccountForUser(
            draftData.transferSourceAccountId,
            session.userId,
          );
          if (!sourceAccount.isActive) {
            return this.stayWithError(
              session,
              history,
              draftData,
              true,
              'Source account is inactive.',
            );
          }
          if (sourceAccount.balance.lt(fees.totalDebit)) {
            return this.stayWithError(
              session,
              history,
              draftData,
              true,
              `Insufficient balance. Available: ${formatDecimalMoney(
                sourceAccount.balance,
                sourceAccount.currency,
              )}.`,
            );
          }

          const nextDraft = await this.invalidatePendingIfAny(
            {
              ...draftData,
              transferAmount: fees.amount.toFixed(2),
            },
            session.userId,
          );

          return this.transitionTo(
            session,
            'TRANSFER_REASON_INPUT',
            history,
            nextDraft,
            true,
          );
        } catch (error) {
          if (error instanceof BadRequestException) {
            return this.stayWithError(
              session,
              history,
              draftData,
              true,
              this.extractErrorMessage(error, 'Invalid transfer amount.'),
            );
          }
          throw error;
        }
      }

      case 'TRANSFER_REASON_INPUT': {
        if (input.toLowerCase() === 'back') {
          return this.goBack(session, history, draftData, true);
        }

        try {
          const cleanReason = this.transactionsService.validateReason(input);
          const cleaned = await this.invalidatePendingIfAny(
            draftData,
            session.userId,
          );

          if (
            !cleaned.transferSourceAccountId ||
            !cleaned.transferRecipientAccountNumber ||
            !cleaned.transferRecipientName ||
            !cleaned.transferAmount
          ) {
            throw new BadRequestException(
              'Incomplete transfer details. Please restart the transfer.',
            );
          }

          const pending = await this.transactionsService.createPendingTransfer({
            userId: session.userId,
            ussdSessionId: session.id,
            sourceAccountId: cleaned.transferSourceAccountId,
            recipientAccountNumber: cleaned.transferRecipientAccountNumber,
            enteredRecipientName: cleaned.transferRecipientName,
            amount: cleaned.transferAmount,
            reason: cleanReason,
          });

          const nextDraft: UssdDraftData = {
            ...cleaned,
            transferReason: cleanReason,
            pendingTransferId: pending.id,
            pendingIdempotencyKey: pending.idempotencyKey,
          };

          return this.transitionTo(
            session,
            'TRANSFER_PIN_INPUT',
            history,
            nextDraft,
            true,
          );
        } catch (error) {
          if (error instanceof ConflictException) {
            const failDraft: UssdDraftData = {
              lastTransferError: this.extractErrorMessage(
                error,
                'Unable to prepare transfer. Please restart transfer.',
              ),
            };
            const screen = await this.renderScreen(
              'TRANSFER_FAILED',
              session.userId,
              true,
              failDraft,
            );
            return {
              nextStateId: 'TRANSFER_FAILED',
              history: [],
              draftData: failDraft,
              isPinVerified: true,
              status: UssdSessionStatus.ACTIVE,
              screen,
            };
          }
          if (
            error instanceof BadRequestException ||
            error instanceof NotFoundException
          ) {
            return this.stayWithError(
              session,
              history,
              draftData,
              true,
              this.extractErrorMessage(error, 'Invalid transfer reason.'),
            );
          }
          throw error;
        }
      }

      case 'TRANSFER_PIN_INPUT': {
        if (input === '0' || input.toLowerCase() === 'back') {
          return this.goBack(session, history, draftData, true);
        }

        if (!/^\d{4}$/.test(input)) {
          return this.stayWithError(
            session,
            history,
            draftData,
            true,
            'Please enter a valid 4-digit Mobile Banking PIN.',
          );
        }

        if (!draftData.pendingTransferId || !draftData.pendingIdempotencyKey) {
          const errDraft: UssdDraftData = {
            lastTransferError: 'Pending transfer is missing or already closed.',
          };
          const screen = await this.renderScreen(
            'TRANSFER_FAILED',
            session.userId,
            true,
            errDraft,
          );
          return {
            nextStateId: 'TRANSFER_FAILED',
            history: [],
            draftData: errDraft,
            isPinVerified: true,
            status: UssdSessionStatus.ACTIVE,
            screen,
          };
        }

        const pendingCheck = await this.prisma.pendingTransfer.findUnique({
          where: { id: draftData.pendingTransferId },
        });
        if (
          !pendingCheck ||
          pendingCheck.userId !== session.userId ||
          (pendingCheck.status !== PendingTransferStatus.PENDING &&
            pendingCheck.status !== PendingTransferStatus.CONFIRMED) ||
          (pendingCheck.status === PendingTransferStatus.PENDING &&
            pendingCheck.expiresAt.getTime() <= Date.now())
        ) {
          if (pendingCheck && pendingCheck.status === PendingTransferStatus.PENDING) {
            await this.prisma.pendingTransfer.update({
              where: { id: pendingCheck.id },
              data: { status: PendingTransferStatus.EXPIRED },
            });
          }
          const expiredDraft: UssdDraftData = {
            lastTransferError: 'Pending transfer has expired. Please start again.',
          };
          const screen = await this.renderScreen(
            'TRANSFER_FAILED',
            session.userId,
            true,
            expiredDraft,
          );
          return {
            nextStateId: 'TRANSFER_FAILED',
            history: [],
            draftData: expiredDraft,
            isPinVerified: true,
            status: UssdSessionStatus.ACTIVE,
            screen,
          };
        }

        try {
          const result = await this.transactionsService.executeTransfer({
            userId: session.userId,
            pendingTransferId: draftData.pendingTransferId,
            idempotencyKey: draftData.pendingIdempotencyKey,
            pin: input,
          });

          const completedDate = new Date(result.completedAt);
          const day = String(completedDate.getDate()).padStart(2, '0');
          const month = String(completedDate.getMonth() + 1).padStart(2, '0');
          const year = completedDate.getFullYear();
          const dateText = `${day}/${month}/${year}`;

          const successDraft: UssdDraftData = {
            lastTransferReceipt: {
              referenceNumber: result.referenceNumber,
              receiptReference: result.receiptReference,
              isExternal: result.isExternal,
              dateText,
              sourceOwnerName: result.sourceOwnerName,
              sourceAccountLabel: result.sourceAccountLabel,
              recipientName: result.recipientName,
              recipientAccountNumber: result.recipientAccountNumber,
              amountDecimal: result.amount,
              serviceChargeDecimal: result.serviceCharge,
              vatDecimal: result.vat,
              amountFormatted: formatDecimalMoney(result.amount, result.currency),
              serviceChargeFormatted: formatDecimalMoney(
                result.serviceCharge,
                result.currency,
              ),
              vatFormatted: formatDecimalMoney(result.vat, result.currency),
              totalDebitFormatted: formatDecimalMoney(
                result.totalDebit,
                result.currency,
              ),
              reason: result.reason,
            },
          };

          const screen = await this.renderScreen(
            'TRANSFER_SUCCESS',
            session.userId,
            true,
            successDraft,
          );

          // Reset transfer history so Back from TRANSFER_SUCCESS goes cleanly to MAIN_MENU
          return {
            nextStateId: 'TRANSFER_SUCCESS',
            history: [],
            draftData: successDraft,
            isPinVerified: true,
            status: UssdSessionStatus.ACTIVE,
            screen,
          };
        } catch (error) {
          if (
            error instanceof UnauthorizedException ||
            (error instanceof HttpException && error.getStatus() === 429)
          ) {
            throw error;
          }

          if (
            error instanceof BadRequestException ||
            error instanceof ConflictException ||
            error instanceof ForbiddenException ||
            error instanceof GoneException ||
            error instanceof NotFoundException
          ) {
            await this.invalidatePendingIfAny(draftData, session.userId);
            const failDraft: UssdDraftData = {
              lastTransferError: this.extractErrorMessage(
                error,
                'Transfer failed. Please try again.',
              ),
            };
            const screen = await this.renderScreen(
              'TRANSFER_FAILED',
              session.userId,
              true,
              failDraft,
            );
            return {
              nextStateId: 'TRANSFER_FAILED',
              history: [],
              draftData: failDraft,
              isPinVerified: true,
              status: UssdSessionStatus.ACTIVE,
              screen,
            };
          }

          throw error;
        }
      }

      case 'TRANSFER_SUCCESS':
      case 'TRANSFER_FAILED':
      case 'TRANSFER_CANCELLED': {
        if (input === '1' || input === '0') {
          const screen = await this.renderScreen(
            'MAIN_MENU',
            session.userId,
            true,
            {},
          );
          return {
            nextStateId: 'MAIN_MENU',
            history: [],
            draftData: {},
            isPinVerified: true,
            status: UssdSessionStatus.ACTIVE,
            screen,
          };
        }
        return this.stayWithError(
          session,
          history,
          draftData,
          true,
          'Enter 1 to return to Main Menu.',
        );
      }
    }
  }
}

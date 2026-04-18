import { getBankList, resolveAccount, sendMoney } from '../interswitch.service';
import type {
  BankTransferInput,
  BankTransferResult,
  BankAccountVerificationResult,
  PayoutBank,
  PayoutCorridor,
  PayoutProvider,
} from './types';

export const interswitchPayoutProvider: PayoutProvider = {
  name: 'interswitch',

  async listBanks(corridor: PayoutCorridor): Promise<PayoutBank[]> {
    const banks = await getBankList({
      countryCode: corridor.countryCode,
      currency: corridor.currency,
    });

    return banks.map((bank) => ({
      code: bank.code,
      name: bank.name,
      countryCode: corridor.countryCode,
      currency: corridor.currency,
    }));
  },

  async verifyBankAccount(
    corridor: PayoutCorridor,
    payload: { bankCode: string; accountNumber: string }
  ): Promise<BankAccountVerificationResult> {
    const verification = await resolveAccount(payload.bankCode, payload.accountNumber, {
      countryCode: corridor.countryCode,
      currency: corridor.currency,
    });

    return {
      accountName: verification.accountName,
      accountNumber: payload.accountNumber,
      bankCode: payload.bankCode,
      bankName: verification.bankName,
      canCredit: verification.canCredit,
      currency: corridor.currency,
      countryCode: corridor.countryCode,
    };
  },

  async transferToBank(input: BankTransferInput): Promise<BankTransferResult> {
    const payoutProviderSystemUser = 'payout-provider-system';
    const transfer = await sendMoney(payoutProviderSystemUser, {
      beneficiaryBankCode: input.bankCode,
      beneficiaryAccountNumber: input.accountNumber,
      beneficiaryAccountName: input.accountName,
      amount: input.amount,
      narration: input.narration,
      senderName: input.senderName,
      senderCurrency: input.currency,
      countryCode: input.countryCode,
    });

    return {
      status: transfer.status,
      reference: input.reference,
      providerReference: transfer.reference,
      raw: transfer,
    };
  },
};

export const SUPPORTED_PAYOUT_CURRENCIES = ['NGN', 'UGX', 'KES', 'GHS', 'ZAR'] as const;
export const SUPPORTED_PAYOUT_COUNTRIES = ['NG', 'UG', 'KE', 'GH', 'SA'] as const;

export type PayoutCurrency = (typeof SUPPORTED_PAYOUT_CURRENCIES)[number];
export type PayoutCountryCode = (typeof SUPPORTED_PAYOUT_COUNTRIES)[number];

export interface PayoutCorridor {
  currency: PayoutCurrency;
  countryCode: PayoutCountryCode;
}

export interface PayoutBank {
  code: string;
  name: string;
  currency: PayoutCurrency;
  countryCode: PayoutCountryCode;
}

export interface BankAccountVerificationResult {
  accountName: string;
  accountNumber: string;
  bankCode: string;
  bankName?: string;
  canCredit: boolean;
  currency: PayoutCurrency;
  countryCode: PayoutCountryCode;
}

export interface BankTransferInput {
  amount: number;
  currency: PayoutCurrency;
  countryCode: PayoutCountryCode;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  narration?: string;
  reference: string;
  senderName: string;
}

export interface BankTransferResult {
  status: 'SUCCESS' | 'FAILED' | 'PROCESSING';
  reference: string;
  providerReference?: string;
  raw?: unknown;
}

export interface PayoutProvider {
  readonly name: string;
  listBanks(corridor: PayoutCorridor): Promise<PayoutBank[]>;
  verifyBankAccount(
    corridor: PayoutCorridor,
    payload: { bankCode: string; accountNumber: string }
  ): Promise<BankAccountVerificationResult>;
  transferToBank(input: BankTransferInput): Promise<BankTransferResult>;
}

export type PayoutProviderResolution =
  | { supported: true; provider: PayoutProvider; corridor: PayoutCorridor }
  | { supported: false; corridor: PayoutCorridor; message: string };

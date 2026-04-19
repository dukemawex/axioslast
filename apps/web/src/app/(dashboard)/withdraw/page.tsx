'use client';

import axios from 'axios';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PINInput } from '@/components/ui/PINInput';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

type TransferCurrency = 'NGN' | 'UGX' | 'KES' | 'GHS' | 'ZAR';

type FlowStep = 1 | 2 | 3 | 4;

type Wallet = {
  id: string;
  currency: TransferCurrency;
  balance: string;
};

type Bank = {
  id: string;
  code: string;
  name: string;
};

type TransferPreview = {
  previewId: string;
  recipientName: string;
  exchangeRate: string;
  youSend: string;
  theyReceive: string;
  fee: string;
  expiresIn: number;
};

const DESTINATIONS: Array<{ code: string; name: string; currency: TransferCurrency; flag: string }> = [
  { code: 'NG', name: 'Nigeria', currency: 'NGN', flag: '🇳🇬' },
  { code: 'KE', name: 'Kenya', currency: 'KES', flag: '🇰🇪' },
  { code: 'GH', name: 'Ghana', currency: 'GHS', flag: '🇬🇭' },
  { code: 'UG', name: 'Uganda', currency: 'UGX', flag: '🇺🇬' },
  { code: 'ZA', name: 'South Africa', currency: 'ZAR', flag: '🇿🇦' },
];

const DECIMALS: Record<TransferCurrency, number> = {
  NGN: 2,
  KES: 2,
  GHS: 2,
  ZAR: 2,
  UGX: 0,
};

function formatMoney(value: number | string, currency: TransferCurrency): string {
  const amount = Number(value || 0);
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: DECIMALS[currency],
    maximumFractionDigits: DECIMALS[currency],
  });
}

function mapTransferError(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) {
    return fallback;
  }

  if (!error.response) {
    return 'Connection failed. Please check your internet.';
  }

  const body = (error.response.data || {}) as { error?: string; message?: string };
  const code = (body.error || '').toUpperCase();
  const message = body.message || fallback;

  if (code === 'INSUFFICIENT_BALANCE') {
    return 'Insufficient balance.';
  }

  if (code === 'PREVIEW_EXPIRED') {
    return 'Rate expired. Please start again.';
  }

  if (code === 'TRANSFER_INITIATION_FAILED') {
    return 'Transfer failed. Your balance has been reversed. Please try again.';
  }

  if (message.toLowerCase().includes('account')) {
    return 'Account not found. Verify details.';
  }

  return message;
}

function pinErrorMessage(error: unknown): string {
  const fallback = mapTransferError(error, 'Incorrect PIN. Please try again.');
  const match = fallback.match(/(\d+)\s*attempt/i);
  if (match?.[1]) {
    return `Incorrect PIN. ${match[1]} attempts remaining.`;
  }
  return fallback;
}

export default function WithdrawPage() {
  const router = useRouter();
  const { user } = useAuthStore();

  const [step, setStep] = useState<FlowStep>(1);
  const [country, setCountry] = useState<string>('NG');
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [amount, setAmount] = useState('1000');
  const [narration, setNarration] = useState('Wallet withdrawal');
  const [sourceCurrency, setSourceCurrency] = useState<TransferCurrency>('NGN');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [preview, setPreview] = useState<TransferPreview | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [transactionPin, setTransactionPin] = useState('');
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [successTransferId, setSuccessTransferId] = useState('');

  const { data: wallets } = useQuery({
    queryKey: ['wallets'],
    queryFn: () => api.wallets.getAll().then((response) => response.data as Wallet[]),
  });

  const destination = useMemo(
    () => DESTINATIONS.find((item) => item.code === country) ?? DESTINATIONS[0],
    [country]
  );

  const selectedAmount = Number(amount || 0);

  const currentWallet = useMemo(
    () => (wallets || []).find((wallet) => wallet.currency === sourceCurrency),
    [wallets, sourceCurrency]
  );

  const bankQuery = useQuery({
    queryKey: ['transfer-banks', country],
    queryFn: async () => {
      const response = await api.transfers.fetchBanks(country);
      const data = response.data as unknown;
      if (Array.isArray(data)) {
        return data as Bank[];
      }
      if (data && typeof data === 'object' && Array.isArray((data as { banks?: Bank[] }).banks)) {
        return (data as { banks: Bank[] }).banks;
      }
      return [] as Bank[];
    },
    enabled: Boolean(country),
  });

  const selectedBankName = useMemo(
    () => bankQuery.data?.find((bank) => bank.code === bankCode)?.name || '',
    [bankQuery.data, bankCode]
  );

  useEffect(() => {
    const walletCurrencies = (wallets || []).map((wallet) => wallet.currency);
    if (!walletCurrencies.length) {
      return;
    }

    const preferredByNationality =
      user?.nationality === 'ZA'
        ? 'ZAR'
        : DESTINATIONS.find((item) => item.code === user?.nationality)?.currency;

    if (preferredByNationality && walletCurrencies.includes(preferredByNationality as TransferCurrency)) {
      setSourceCurrency(preferredByNationality as TransferCurrency);
      return;
    }

    if (!walletCurrencies.includes(sourceCurrency)) {
      setSourceCurrency(walletCurrencies[0]);
    }
  }, [wallets, sourceCurrency, user?.nationality]);

  useEffect(() => {
    if (step !== 3 || !preview) {
      return;
    }

    setSecondsLeft(preview.expiresIn);

    const intervalId = window.setInterval(() => {
      setSecondsLeft((current) => {
        if (current <= 1) {
          window.clearInterval(intervalId);
          setPreview(null);
          setTransactionPin('');
          setStep(2);
          setPreviewError('Rate expired. Please start again.');
          return 0;
        }
        return current - 1;
      });
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [step, preview]);

  async function verifyAccount(): Promise<void> {
    if (!bankCode || accountNumber.trim().length < 6) {
      setVerifyError('Enter your bank and account number first.');
      return;
    }

    setVerifyLoading(true);
    setVerifyError('');
    setRecipientName('');

    try {
      const response = await api.transfers.resolveAccount({
        accountNumber: accountNumber.trim(),
        bankCode,
        country,
      });

      const payload = response.data as { recipientName?: string; accountName?: string };
      const resolvedName = payload.recipientName || payload.accountName;
      if (!resolvedName) {
        setVerifyError('Could not verify account. Check the number and try again.');
        return;
      }

      setRecipientName(resolvedName);
      setStep(2);
    } catch (error) {
      setVerifyError(mapTransferError(error, 'Could not verify account. Check the number and try again.'));
    } finally {
      setVerifyLoading(false);
    }
  }

  async function lockRateAndContinue(): Promise<void> {
    if (!recipientName) {
      setPreviewError('Verify account before continuing.');
      return;
    }

    if (!selectedAmount || selectedAmount <= 0) {
      setPreviewError(`Enter an amount greater than 0 ${sourceCurrency}.`);
      return;
    }

    setPreviewLoading(true);
    setPreviewError('');
    setConfirmError('');

    try {
      const response = await api.transfers.initiateTransfer({
        amount: selectedAmount,
        sourceCurrency,
        destinationCurrency: destination.currency,
        accountNumber: accountNumber.trim(),
        bankCode,
        bankName: selectedBankName || undefined,
        country,
        narration: narration.trim() || undefined,
      });

      setPreview(response.data as TransferPreview);
      setTransactionPin('');
      setStep(3);
    } catch (error) {
      const message = mapTransferError(error, 'Unable to create transfer preview.');
      if (message.toLowerCase().includes('insufficient')) {
        setPreviewError(`Insufficient ${sourceCurrency} balance.`);
        return;
      }
      setPreviewError(message);
    } finally {
      setPreviewLoading(false);
    }
  }

  async function confirmTransfer(): Promise<void> {
    if (!preview) {
      setConfirmError('Rate expired. Please start again.');
      setStep(2);
      return;
    }

    if (transactionPin.length < 4 || transactionPin.length > 6) {
      setConfirmError('Enter a valid PIN.');
      return;
    }

    setConfirmLoading(true);
    setConfirmError('');

    try {
      const response = await api.transfers.confirmTransfer(preview.previewId, transactionPin);
      const payload = response.data as { transferId?: string; status?: string; message?: string };
      setSuccessTransferId(payload.transferId || preview.previewId);
      setStep(4);
    } catch (error) {
      const message = pinErrorMessage(error);
      if (message.toLowerCase().includes('rate expired')) {
        setPreview(null);
        setStep(2);
      }
      if (message.toLowerCase().includes('insufficient')) {
        setConfirmError(`Insufficient ${sourceCurrency} balance.`);
        return;
      }
      setConfirmError(message);
    } finally {
      setConfirmLoading(false);
    }
  }

  function resetFlow(): void {
    setStep(1);
    setBankCode('');
    setAccountNumber('');
    setRecipientName('');
    setAmount('1000');
    setNarration('Wallet withdrawal');
    setVerifyError('');
    setPreviewError('');
    setConfirmError('');
    setPreview(null);
    setTransactionPin('');
    setSuccessTransferId('');
  }

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <p className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">
          Transfer Hub
        </p>
        <h1 className="mt-3 font-display text-[clamp(1.5rem,4vw,2.5rem)] font-bold text-text-primary">Withdraw to Bank</h1>
        <p className="mt-2 text-sm text-text-secondary">
          Complete destination setup, lock your exchange rate, and confirm transfer with your transaction PIN.
        </p>
      </div>

      <Card className="space-y-5 border-slate-200/80 bg-white/90 shadow-[0_20px_60px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="grid grid-cols-4 gap-2 text-xs">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className={`rounded-btn border px-2 py-2 text-center font-medium ${
                step >= item ? 'border-brand-amber bg-brand-bg text-text-primary' : 'border-border text-text-muted'
              }`}
            >
              Step {item}
            </div>
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-text-primary">Step 1 - Destination Setup</h2>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Destination Country</label>
              <select
                value={country}
                onChange={(event) => {
                  setCountry(event.target.value);
                  setBankCode('');
                  setAccountNumber('');
                  setRecipientName('');
                  setVerifyError('');
                }}
                className="w-full rounded-btn border border-border bg-surface px-3 py-2.5 text-text-primary focus:outline-none focus:ring-2 focus:ring-brand-amber"
              >
                {DESTINATIONS.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.flag} {item.name} ({item.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Bank</label>
              <select
                value={bankCode}
                onChange={(event) => setBankCode(event.target.value)}
                className="w-full rounded-btn border border-border bg-surface px-3 py-2.5 text-text-primary focus:outline-none focus:ring-2 focus:ring-brand-amber"
              >
                <option value="">Select bank</option>
                {(bankQuery.data || []).map((bank) => (
                  <option key={bank.id} value={bank.code}>
                    {bank.name} ({bank.code})
                  </option>
                ))}
              </select>
              {bankQuery.isLoading && <p className="text-xs text-text-muted">Loading banks...</p>}
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Account Number</label>
              <input
                value={accountNumber}
                onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 18))}
                placeholder="Enter account number"
                className="w-full rounded-btn border border-border bg-surface px-3 py-2.5 text-text-primary focus:outline-none focus:ring-2 focus:ring-brand-amber"
              />
            </div>

            <Button onClick={verifyAccount} loading={verifyLoading} disabled={verifyLoading || !bankCode || accountNumber.length < 6} className="w-full">
              Verify Account
            </Button>

            {recipientName && (
              <div className="rounded-btn border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                Recipient confirmed: {recipientName}
              </div>
            )}

            {verifyError && (
              <div className="rounded-btn border border-red-200 bg-red-50 px-3 py-2 text-sm text-error">
                {verifyError}
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-text-primary">Step 2 - Transfer Details</h2>

            <div className="rounded-btn border border-border bg-subtle px-3 py-2 text-sm text-text-secondary">
              Recipient: <span className="font-semibold text-text-primary">{recipientName || 'Not verified'}</span>
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Amount to Send ({sourceCurrency})</label>
              <input
                type="number"
                min="1"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="w-full rounded-btn border border-border bg-surface px-3 py-2.5 text-text-primary focus:outline-none focus:ring-2 focus:ring-brand-amber"
              />
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Narration</label>
              <input
                value={narration}
                onChange={(event) => setNarration(event.target.value)}
                className="w-full rounded-btn border border-border bg-surface px-3 py-2.5 text-text-primary focus:outline-none focus:ring-2 focus:ring-brand-amber"
              />
            </div>

            <div className="rounded-btn border border-border bg-page p-4 text-sm">
              <p className="text-text-secondary">You send: <span className="font-semibold text-text-primary">{formatMoney(selectedAmount, sourceCurrency)} {sourceCurrency}</span></p>
              <p className="mt-1 text-text-secondary">Exchange rate: <span className="font-semibold text-text-primary">Locked on continue</span></p>
              <p className="mt-1 text-text-secondary">They receive: <span className="font-semibold text-text-primary">Preview on continue ({destination.currency})</span></p>
              <p className="mt-1 text-text-secondary">Transfer fee: <span className="font-semibold text-text-primary">Calculated on continue</span></p>
              <p className="mt-1 text-text-secondary">Estimated arrival: <span className="font-semibold text-text-primary">Instant - 24 hours</span></p>
            </div>

            <div className="rounded-btn border border-border bg-subtle px-3 py-2 text-sm text-text-secondary">
              Source wallet: <span className="font-semibold text-text-primary">{sourceCurrency}</span>
              <br />
              Available balance: <span className="font-semibold text-text-primary">{formatMoney(currentWallet?.balance || 0, sourceCurrency)} {sourceCurrency}</span>
            </div>

            {previewError && (
              <div className="rounded-btn border border-red-200 bg-red-50 px-3 py-2 text-sm text-error">
                {previewError}
              </div>
            )}

            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setStep(1)} disabled={previewLoading} className="w-1/3">
                Back
              </Button>
              <Button onClick={lockRateAndContinue} loading={previewLoading} disabled={previewLoading || !recipientName} className="w-2/3">
                Continue
              </Button>
            </div>
          </div>
        )}

        {step === 3 && preview && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-text-primary">Step 3 - Confirm with PIN</h2>

            <div className="rounded-btn border border-border bg-page p-4 text-sm">
              <p className="text-text-secondary">Recipient: <span className="font-semibold text-text-primary">{preview.recipientName}</span></p>
              <p className="mt-1 text-text-secondary">Bank: <span className="font-semibold text-text-primary">{selectedBankName || bankCode}</span></p>
              <p className="mt-1 text-text-secondary">You send: <span className="font-semibold text-text-primary">{formatMoney(preview.youSend, sourceCurrency)} {sourceCurrency}</span></p>
              <p className="mt-1 text-text-secondary">Rate: <span className="font-semibold text-text-primary">1 {sourceCurrency} = {preview.exchangeRate} {destination.currency}</span></p>
              <p className="mt-1 text-text-secondary">Fee: <span className="font-semibold text-text-primary">{formatMoney(preview.fee, sourceCurrency)} {sourceCurrency}</span></p>
              <p className="mt-1 text-text-secondary">They receive: <span className="font-semibold text-text-primary">{formatMoney(preview.theyReceive, destination.currency)} {destination.currency}</span></p>
            </div>

            <div className="flex items-center gap-2 rounded-btn border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <Clock className="h-4 w-4" />
              Rate locked for 60 seconds: {secondsLeft}s
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Transaction PIN (4-6 digits)</label>
              <PINInput value={transactionPin} onChange={setTransactionPin} length={4} />
            </div>

            {confirmError && (
              <div className="rounded-btn border border-red-200 bg-red-50 px-3 py-2 text-sm text-error">
                {confirmError}
              </div>
            )}

            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setStep(2)} disabled={confirmLoading} className="w-1/3">
                Back
              </Button>
              <Button onClick={confirmTransfer} loading={confirmLoading} disabled={confirmLoading || transactionPin.length < 4} className="w-2/3">
                {confirmLoading ? 'Sending...' : 'Confirm Transfer'}
              </Button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5 text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-12 w-12 animate-pulse text-emerald-600" />
            </div>

            <div>
              <h2 className="text-2xl font-semibold text-text-primary">Transfer Submitted</h2>
              <p className="mt-2 text-sm text-text-secondary">Your transfer is now processing.</p>
            </div>

            <div className="rounded-btn border border-border bg-page p-4 text-left text-sm">
              <p className="text-text-secondary">Amount: <span className="font-semibold text-text-primary">{formatMoney(preview?.youSend || amount, sourceCurrency)} {sourceCurrency}</span></p>
              <p className="mt-1 text-text-secondary">Recipient: <span className="font-semibold text-text-primary">{preview?.recipientName || recipientName}</span></p>
              <p className="mt-1 text-text-secondary">Bank: <span className="font-semibold text-text-primary">{selectedBankName || bankCode}</span></p>
              <p className="mt-1 text-text-secondary">Reference: <span className="font-semibold text-text-primary">{successTransferId || 'Pending reference'}</span></p>
            </div>

            <div className="flex gap-2">
              <Button variant="ghost" onClick={resetFlow} className="w-1/2">
                Transfer Again
              </Button>
              <Button onClick={() => router.push('/dashboard')} className="w-1/2">
                Go to Dashboard
              </Button>
            </div>
          </div>
        )}

        {(bankQuery.isError || (!preview && step === 3)) && (
          <div className="flex items-center gap-2 rounded-btn border border-red-200 bg-red-50 px-3 py-2 text-sm text-error">
            <AlertCircle className="h-4 w-4" />
            {bankQuery.isError ? 'Connection failed. Please check your internet.' : 'Rate expired. Please start again.'}
          </div>
        )}
      </Card>
    </div>
  );
}
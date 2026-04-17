'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { PINVerifyModal } from '@/components/PINVerifyModal';
import { PILOT_COUNTRIES } from '@/lib/countries';
import { useAuthStore } from '@/store/authStore';

interface Bank {
  code: string;
  name: string;
}

interface Wallet {
  id: string;
  currency: string;
  balance: string;
}

const ACCOUNT_NUMBER_MIN_BY_COUNTRY: Record<string, number> = {
  NG: 10,
  UG: 8,
  KE: 10,
  GH: 10,
  SA: 6,
};

export default function WithdrawPage() {
  const { user } = useAuthStore();
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [amount, setAmount] = useState('1000');
  const [sourceCurrency, setSourceCurrency] = useState('NGN');
  const [destinationCountryCode, setDestinationCountryCode] = useState('NG');
  const [narration, setNarration] = useState('');
  const [recipientUsername, setRecipientUsername] = useState('');
  const [mode, setMode] = useState<'bank' | 'card' | 'axios'>('bank');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [pinOpen, setPinOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [pinToken, setPinToken] = useState<string | null>(null);

  const selectedDestinationCountry = useMemo(() => {
    return PILOT_COUNTRIES.find((country) => country.code === destinationCountryCode) ?? PILOT_COUNTRIES[0];
  }, [destinationCountryCode]);
  const destinationCurrency = selectedDestinationCountry.currency;
  const minAccountLength = ACCOUNT_NUMBER_MIN_BY_COUNTRY[selectedDestinationCountry.code] ?? 10;

  const { data: banks } = useQuery({
    queryKey: ['banks', destinationCountryCode],
    queryFn: () =>
      api.wallets
        .getBanks({ currency: destinationCurrency, countryCode: destinationCountryCode })
        .then((r) => r.data as Bank[]),
    enabled: Boolean(destinationCountryCode),
  });

  const { data: wallets } = useQuery({
    queryKey: ['wallets'],
    queryFn: () => api.wallets.getAll().then((r) => r.data as Wallet[]),
  });

  const walletCurrencies = useMemo(() => {
    const unique = Array.from(new Set((wallets || []).map((w) => w.currency)));
    return unique.filter((curr) => PILOT_COUNTRIES.some((country) => country.currency === curr));
  }, [wallets]);

  useEffect(() => {
    if (!walletCurrencies.length) return;
    if (walletCurrencies.includes(sourceCurrency)) return;

    const preferredCurrency = PILOT_COUNTRIES.find((country) => country.code === user?.nationality)?.currency;
    if (preferredCurrency && walletCurrencies.includes(preferredCurrency)) {
      setSourceCurrency(preferredCurrency);
      return;
    }

    setSourceCurrency(walletCurrencies[0]);
  }, [walletCurrencies, sourceCurrency, user?.nationality]);

  useEffect(() => {
    const preferredCountry = PILOT_COUNTRIES.find((entry) => entry.currency === sourceCurrency)?.code;
    if (preferredCountry && destinationCountryCode === 'NG') {
      setDestinationCountryCode(preferredCountry);
    }
  }, [sourceCurrency, destinationCountryCode]);

  const selectedBalance = useMemo(() => {
    const wallet = (wallets || []).find((w) => w.currency === sourceCurrency);
    return wallet ? Number(wallet.balance) : 0;
  }, [wallets, sourceCurrency]);

  useEffect(() => {
    setAccountName('');
    if (accountNumber.length < minAccountLength || !bankCode || (mode !== 'bank' && mode !== 'card')) return;
    api.wallets
      .resolveBankAccount({
        bankCode,
        accountNumber,
        currency: destinationCurrency,
        countryCode: destinationCountryCode,
      })
      .then((r) => setAccountName(r.data?.accountName || ''))
      .catch(() => setAccountName(''));
  }, [accountNumber, bankCode, destinationCurrency, destinationCountryCode, mode, minAccountLength]);

  useEffect(() => {
    if (!pinToken || !pending) return;
    setLoading(true);
    setMessage('');

    const request =
      mode === 'bank'
        ? api.wallets.sendTransfer(
            {
              bankCode,
              accountNumber,
              accountName,
              amount: Number(amount),
              narration: narration || undefined,
              senderCurrency: sourceCurrency,
              currency: destinationCurrency,
              countryCode: destinationCountryCode,
            },
            pinToken
          )
        : mode === 'card'
          ? api.wallets.sendTransferViaCard({
              bankCode,
              accountNumber,
              accountName,
              amount: Number(amount),
              narration: narration || undefined,
              currency: destinationCurrency,
              countryCode: destinationCountryCode,
            })
          : api.wallets.transferToAxiosUser(
              {
                recipientUsername,
                amount: Number(amount),
                narration: narration || undefined,
                senderCurrency: sourceCurrency,
              },
              pinToken
            );

    request
      .then((r) =>
        setMessage(
          r.data?.status === 'SUCCESS'
            ? mode === 'bank'
              ? `Withdrawal successful (${sourceCurrency} -> ${destinationCurrency})`
              : mode === 'card'
                ? `Card transfer successful (${destinationCurrency})`
                : `Transfer successful (${sourceCurrency})`
            : mode === 'bank'
              ? 'Withdrawal failed'
              : mode === 'card'
                ? 'Card transfer failed'
                : 'Transfer failed'
        )
      )
      .catch((err: unknown) => {
        const e = err as { response?: { data?: { message?: string } }; message?: string };
        setMessage(e?.response?.data?.message || e?.message || 'Withdrawal failed.');
      })
      .finally(() => {
        setLoading(false);
        setPending(false);
        setPinToken(null);
      });
  }, [
    pinToken,
    pending,
    bankCode,
    accountNumber,
    accountName,
    amount,
    narration,
    mode,
    recipientUsername,
    sourceCurrency,
    destinationCurrency,
    destinationCountryCode,
  ]);

  function requestWithdraw() {
    setPending(true);
    setPinOpen(true);
  }

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <p className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">
          Transfer Hub
        </p>
        <h1 className="mt-3 font-display text-[clamp(1.5rem,4vw,2.5rem)] font-bold text-text-primary">Withdraw & Transfer</h1>
        <p className="mt-2 text-sm text-text-secondary">
          Send funds internally to Axios Pay usernames, to external banks from wallet balance, or directly by card via Interswitch.
        </p>
      </div>

      <Card className="space-y-5 border-slate-200/80 bg-white/90 shadow-[0_20px_60px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="flex gap-2 rounded-btn border border-border bg-subtle p-1">
          <button
            type="button"
            onClick={() => setMode('bank')}
            className={`rounded-btn px-3 py-2 text-sm font-medium transition ${mode === 'bank' ? 'bg-white text-slate-900 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
          >
            Wallet to Bank
          </button>
          <button
            type="button"
            onClick={() => setMode('card')}
            className={`rounded-btn px-3 py-2 text-sm font-medium transition ${mode === 'card' ? 'bg-white text-slate-900 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
          >
            Card to Bank
          </button>
          <button
            type="button"
            onClick={() => setMode('axios')}
            className={`rounded-btn px-3 py-2 text-sm font-medium transition ${mode === 'axios' ? 'bg-white text-slate-900 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
          >
            Axios Username
          </button>
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium text-text-primary">Source Wallet Currency</label>
          <select
            value={sourceCurrency}
            onChange={(e) => setSourceCurrency(e.target.value)}
            className="w-full px-3 py-2.5 rounded-btn border border-border text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-brand-amber"
          >
            {walletCurrencies.map((walletCurrency) => {
              const country = PILOT_COUNTRIES.find((entry) => entry.currency === walletCurrency);
              return (
                <option key={walletCurrency} value={walletCurrency}>
                  {country?.flag || '🌍'} {walletCurrency} - {country?.name || 'Wallet'}
                </option>
              );
            })}
          </select>
        </div>

        <p className="text-sm text-text-secondary">
          Available {sourceCurrency} balance: {selectedBalance.toFixed(sourceCurrency === 'UGX' ? 0 : 2)}
        </p>

        {(mode === 'bank' || mode === 'card') ? (
          <>
            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Destination Country</label>
              <select
                value={destinationCountryCode}
                onChange={(e) => setDestinationCountryCode(e.target.value)}
                className="w-full px-3 py-2.5 rounded-btn border border-border text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-brand-amber"
              >
                {PILOT_COUNTRIES.map((country) => (
                  <option key={country.code} value={country.code}>
                    {country.flag} {country.name} ({country.currency})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Bank</label>
              <select
                value={bankCode}
                onChange={(e) => setBankCode(e.target.value)}
                className="w-full px-3 py-2.5 rounded-btn border border-border text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-brand-amber"
              >
                <option value="">Select bank</option>
                {(banks || []).map((bank) => (
                  <option key={bank.code} value={bank.code}>
                    {bank.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Account Number</label>
              <input
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 18))}
                className="w-full px-3 py-2.5 rounded-btn border border-border text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-brand-amber"
                placeholder={`Enter account number (${minAccountLength} - 18 digits)`}
              />
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-text-primary">Account Name</label>
              <input
                value={accountName}
                readOnly
                className="w-full px-3 py-2.5 rounded-btn border border-border text-text-primary bg-subtle focus:outline-none"
                placeholder="Resolved account name"
              />
            </div>
          </>
        ) : (
          <div className="space-y-1">
            <label className="text-sm font-medium text-text-primary">Recipient Axios Pay Username</label>
            <input
              value={recipientUsername}
              onChange={(e) => setRecipientUsername(e.target.value.trim().replace(/^@+/, '').toLowerCase())}
              className="w-full px-3 py-2.5 rounded-btn border border-border text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-brand-amber"
              placeholder="e.g. duke123"
            />
            <p className="text-xs text-text-muted">Use the recipient&apos;s Axios Pay username.</p>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-sm font-medium text-text-primary">Amount ({sourceCurrency})</label>
          <input
            type="number"
            min={1000}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full px-3 py-2.5 rounded-btn border border-border text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-brand-amber"
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium text-text-primary">Narration (optional)</label>
          <input
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            className="w-full px-3 py-2.5 rounded-btn border border-border text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-brand-amber"
          />
        </div>

        <Button
          onClick={requestWithdraw}
          loading={loading}
          disabled={
            (mode === 'bank' || mode === 'card')
              ? (!bankCode || accountNumber.length < minAccountLength || !accountName || Number(amount) < 1000)
              : (!recipientUsername || Number(amount) < 100)
          }
          className="w-full"
        >
          {mode === 'bank' ? 'Withdraw to Bank (Wallet)' : mode === 'card' ? 'Transfer to Bank (Card)' : 'Transfer to Axios Username'}
        </Button>

        {message && <div className="p-3 bg-brand-bg rounded-btn text-sm text-text-primary">{message}</div>}
      </Card>

      <PINVerifyModal
        open={pinOpen}
        onClose={() => {
          if (!loading) {
            setPinOpen(false);
            setPending(false);
          }
        }}
        onVerified={(token) => {
          setPinToken(token);
          setPinOpen(false);
        }}
      />
    </div>
  );
}

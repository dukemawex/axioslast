'use client';

import { useEffect, useMemo, useState } from 'react';
import { BadgeDollarSign, CreditCard, LoaderCircle, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { getCountryByCurrency } from '@/lib/countries';

export default function DepositPage() {
  const user = useAuthStore((state) => state.user);
  const updateUser = useAuthStore((state) => state.updateUser);

  const [amount, setAmount] = useState('1000');
  const [email, setEmail] = useState(user?.email ?? '');
  const [message, setMessage] = useState('');
  const [isLaunching, setIsLaunching] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useState('NGN');

  const walletCurrencies = useMemo(() => {
    const currencies = Array.from(new Set((user?.wallets || []).map((wallet) => wallet.currency)));
    return currencies.length > 0 ? currencies : ['NGN'];
  }, [user?.wallets]);

  useEffect(() => {
    if (!walletCurrencies.includes(selectedCurrency)) {
      setSelectedCurrency(walletCurrencies[0]);
    }
  }, [walletCurrencies, selectedCurrency]);

  useEffect(() => {
    if (user?.email) {
      setEmail(user.email);
    }
  }, [user?.email]);

  const parsedAmount = useMemo(() => {
    const value = Number.parseFloat(amount.replace(/,/g, ''));
    return Number.isFinite(value) ? value : 0;
  }, [amount]);

  const selectedWalletBalance = useMemo(() => {
    const wallet = user?.wallets?.find((entry) => entry.currency === selectedCurrency);
    return wallet ? Number(wallet.balance) : 0;
  }, [user?.wallets, selectedCurrency]);

  const currencyCountry = getCountryByCurrency(selectedCurrency);

  const formattedAmount = useMemo(() => {
    if (parsedAmount <= 0) {
      return '0.00';
    }
    return parsedAmount.toLocaleString('en-NG', {
      minimumFractionDigits: selectedCurrency === 'UGX' ? 0 : 2,
      maximumFractionDigits: selectedCurrency === 'UGX' ? 0 : 2,
    });
  }, [parsedAmount, selectedCurrency]);

  async function handleFundWallet() {
    if (parsedAmount < 100) {
      setMessage(`Enter at least ${selectedCurrency} 100 to continue.`);
      return;
    }

    if (!email.trim()) {
      setMessage('Enter a valid email address for the payment receipt.');
      return;
    }

    setIsLaunching(true);
    setMessage('Preparing secure Interswitch checkout...');

    try {
      const result = await api.payments.initiate({
        amount: parsedAmount,
        email: email.trim(),
        customerId: user?.id || '',
        description: `Wallet funding (${selectedCurrency})`,
      });

      const paymentUrl = result.data?.data?.paymentUrl as string | undefined;
      const reference = result.data?.data?.transactionRef as string | undefined;

      if (!paymentUrl || !reference) {
        throw new Error('Unable to initialize payment with Interswitch.');
      }

      setMessage('Redirecting to Interswitch checkout...');

      // Keep local wallet state unchanged; callback page performs verification and updates balances.
      if (user?.wallets) {
        updateUser({ wallets: user.wallets });
      }

      window.location.href = paymentUrl;
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : 'Failed to initialize payment. Please try again.');
      setIsLaunching(false);
    }
  }

  return (
    <main className="relative mx-auto min-h-screen max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72 rounded-card bg-[radial-gradient(circle_at_top_left,_rgba(34,197,94,0.16),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(59,130,246,0.12),_transparent_38%)]" />

      <section className="overflow-hidden rounded-card border border-border bg-surface p-6 shadow-sm">
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-bg px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-amber">
          <BadgeDollarSign className="h-3.5 w-3.5" />
          Fund Wallet
        </div>

        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-text-primary sm:text-4xl">Fund Wallet via Interswitch</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-secondary">
          Choose the wallet currency you want credited, enter your amount, and continue to secure Interswitch checkout.
        </p>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="rounded-card border border-border bg-page p-4">
              <label htmlFor="depositCurrency" className="mb-2 block text-sm font-medium text-text-secondary">
                Wallet Currency to Credit
              </label>
              <select
                id="depositCurrency"
                value={selectedCurrency}
                onChange={(event) => setSelectedCurrency(event.target.value)}
                className="w-full rounded-2xl border border-border bg-white px-4 py-3 text-text-primary outline-none focus:border-brand-amber"
              >
                {walletCurrencies.map((currency) => {
                  const country = getCountryByCurrency(currency);
                  return (
                    <option key={currency} value={currency}>
                      {country.flag} {currency} - {country.name}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="rounded-card border border-border bg-page p-4">
              <label htmlFor="amount" className="mb-2 block text-sm font-medium text-text-secondary">
                Amount ({selectedCurrency})
              </label>
              <input
                id="amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="1000"
                className="w-full rounded-2xl border border-border bg-white px-4 py-4 font-mono text-2xl text-text-primary outline-none placeholder:text-text-muted focus:border-brand-amber"
              />
              <p className="mt-2 text-xs text-text-muted">
                {selectedCurrency} {formattedAmount}
              </p>
            </div>

            <div className="rounded-card border border-border bg-page p-4">
              <label htmlFor="email" className="mb-2 block text-sm font-medium text-text-secondary">
                Email for receipt
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-2xl border border-border bg-white px-4 py-3 text-text-primary outline-none placeholder:text-text-muted focus:border-brand-amber"
              />
            </div>

            <button
              type="button"
              onClick={handleFundWallet}
              disabled={isLaunching || parsedAmount < 100}
              className="inline-flex w-full items-center justify-center gap-2 rounded-btn bg-navy px-6 py-4 text-base font-semibold text-white transition hover:bg-navy-medium disabled:cursor-not-allowed disabled:bg-navy/40"
            >
              {isLaunching ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5" />}
              {isLaunching ? 'Redirecting to checkout...' : 'Pay with Interswitch'}
            </button>
          </div>

          <aside className="space-y-4">
            <div className="rounded-card border border-border bg-surface p-4 text-sm text-text-secondary">
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Selected wallet balance</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-text-primary">
                {currencyCountry.currencySymbol} {selectedWalletBalance.toLocaleString('en-NG', { maximumFractionDigits: selectedCurrency === 'UGX' ? 0 : 2 })}
              </p>
            </div>
            <div className="rounded-card border border-border bg-brand-bg p-4 text-xs text-text-secondary">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 text-success" />
                <p>
                  Payment is initiated via backend Interswitch APIs and redirects you to secure checkout. Your selected wallet currency is credited after callback verification.
                </p>
              </div>
            </div>
          </aside>
        </div>

        {message && <p className="mt-4 text-sm font-medium text-text-primary">{message}</p>}
      </section>
    </main>
  );
}
